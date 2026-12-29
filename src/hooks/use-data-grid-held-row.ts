import type { RowData } from "@tanstack/react-table";

import * as React from "react";

const MAX_PASS_COUNT = 5;

type GetRowId<TData> = (row: TData, index: number) => string;

interface ActiveRow {
  rowId: string;
  editingColumnId: string | null;
}

interface HeldRow<TData> extends ActiveRow {
  index: number;
  original: TData;
}

interface ShownRows<TData> {
  data: readonly TData[] | undefined;
  rows: readonly TData[] | undefined;
  rowsKey: string;
  isFetched: boolean;
  heldRow: HeldRow<TData> | null;
  passCount: number;
}

interface UseDataGridHeldRowOptions<TData> {
  isEnabled: boolean;
  data: readonly TData[] | undefined;
  pendingData: readonly TData[] | undefined;
  rowsKey: string;
  isFetching: boolean;
  isSettled: boolean;
  isPending: boolean;
  hasError: boolean;
  getRowId: GetRowId<TData> | undefined;
  getActiveRow: () => ActiveRow | null;
}

export function useDataGridHeldRow<TData extends RowData>({
  isEnabled,
  data,
  pendingData,
  rowsKey,
  isFetching,
  isSettled,
  isPending,
  hasError,
  getRowId,
  getActiveRow,
}: UseDataGridHeldRowOptions<TData>) {
  const [shown, setShown] = React.useState<ShownRows<TData>>({
    data,
    rows: data,
    rowsKey,
    isFetched: false,
    heldRow: null,
    passCount: 0,
  });
  const committedRef = React.useRef(shown);
  React.useInsertionEffect(() => {
    committedRef.current = shown;
  });

  // oxlint-disable-next-line react/refs -- rows built during render are new in every pass, which would never end
  const passCount = shown === committedRef.current ? 0 : shown.passCount;
  const isChanged =
    passCount < MAX_PASS_COUNT && !getIsSameRows(data, shown.data);
  const isNewKey = rowsKey !== shown.rowsKey;
  // Cached rows can show long before their refresh ends.
  const isReplaced =
    isChanged &&
    data !== undefined &&
    !pendingData &&
    getFirstRowId(data, getRowId) !== getFirstRowId(shown.data, getRowId);
  const isNewQuery =
    isNewKey &&
    (isReplaced || (isSettled && !hasError && (isChanged || shown.isFetched)));
  const isFetched = isNewKey && !isNewQuery && (shown.isFetched || isFetching);
  if (isEnabled && (isChanged || isNewQuery)) {
    const activeRow = getRowId ? getActiveRow() : null;
    // A failed load keeps the rows, and so does an editor left open.
    if (data !== undefined || !(hasError || activeRow?.editingColumnId)) {
      const heldRow =
        activeRow && (activeRow.editingColumnId || !isNewQuery || !isSettled)
          ? getHeldRow(activeRow, pendingData ?? shown.rows, getRowId)
          : null;
      setShown(
        getShownRows(
          {
            data,
            rowsKey: isNewQuery ? rowsKey : shown.rowsKey,
            isFetched,
            heldRow,
            passCount: passCount + 1,
          },
          getRowId,
        ),
      );
    }
  } else if (isEnabled && isFetched !== shown.isFetched) {
    setShown({ ...shown, isFetched });
  }

  // A request for the new query starts by now, or its rows were there already.
  const isUnfetched =
    isEnabled && isNewKey && isSettled && !isPending && !hasError && !isFetched;
  React.useEffect(() => {
    if (!isUnfetched) return;
    const timer = setTimeout(() => {
      setShown((current) => ({ ...current, isFetched: true, passCount: 0 }));
    });
    return () => clearTimeout(timer);
  }, [isUnfetched]);

  function onEditorClose() {
    if (!committedRef.current.heldRow?.editingColumnId) return;
    setShown((current) =>
      current.heldRow
        ? getShownRows(
            {
              ...current,
              heldRow: { ...current.heldRow, editingColumnId: null },
              passCount: 0,
            },
            getRowId,
          )
        : current,
    );
  }

  function onRowLeave() {
    const { heldRow } = committedRef.current;
    if (!heldRow) return null;
    setShown((current) =>
      getShownRows({ ...current, heldRow: null, passCount: 0 }, getRowId),
    );
    const { rowId } = heldRow;
    const index = getRowIndex(shown.data, rowId, getRowId);
    return (rows: TData[]) => {
      const row = rows[getRowIndex(rows, rowId, getRowId)];
      const isInData = index !== -1 && row !== undefined;
      const otherRows = getOtherRows(rows, rowId, getRowId);
      if (isInData) otherRows.splice(index, 0, row);
      return otherRows;
    };
  }

  return {
    rows: isEnabled ? shown.rows : data,
    rowsKey: shown.rowsKey,
    onEditorClose,
    onRowLeave,
  };
}

function getIsSameRows<TData>(
  rows: readonly TData[] | undefined,
  previousRows: readonly TData[] | undefined,
) {
  return (
    rows === previousRows ||
    (rows?.length === previousRows?.length &&
      !!rows?.every((row, index) => row === previousRows?.[index]))
  );
}

function getHeldRow<TData>(
  { rowId, editingColumnId }: ActiveRow,
  rows: readonly TData[] | undefined,
  getRowId: GetRowId<TData> | undefined,
): HeldRow<TData> | null {
  const index = getRowIndex(rows, rowId, getRowId);
  const original = rows?.[index];
  return original === undefined
    ? null
    : { rowId, editingColumnId, index, original };
}

function getShownRows<TData>(
  shown: Omit<ShownRows<TData>, "rows">,
  getRowId: GetRowId<TData> | undefined,
): ShownRows<TData> {
  const { data, heldRow } = shown;
  if (!data || !heldRow) return { ...shown, rows: data };

  const { index, original, editingColumnId } = heldRow;
  const dataIndex = getRowIndex(data, heldRow.rowId, getRowId);
  const row = getHeldValues(
    data[dataIndex] ?? original,
    original,
    editingColumnId,
  );
  if (dataIndex === index && data[index] === row) {
    return { ...shown, rows: data };
  }
  const rows = getOtherRows(data, heldRow.rowId, getRowId);
  rows.splice(index, 0, row);
  return { ...shown, rows };
}

// An open editor keeps the value it started from.
function getHeldValues<TData>(
  row: TData,
  original: TData,
  columnId: string | null,
): TData {
  if (!columnId) return row;
  const values: Record<string, unknown> = { ...row };
  const originalValues: Record<string, unknown> = { ...original };
  const value = originalValues[columnId];
  return Object.is(values[columnId], value)
    ? row
    : { ...row, [columnId]: value };
}

function getOtherRows<TData>(
  rows: readonly TData[],
  rowId: string,
  getRowId: GetRowId<TData> | undefined,
) {
  const rowIndex = getRowIndex(rows, rowId, getRowId);
  return rows.filter((_, index) => index !== rowIndex);
}

function getFirstRowId<TData>(
  rows: readonly TData[] | undefined,
  getRowId: GetRowId<TData> | undefined,
) {
  const row = rows?.[0];
  return row !== undefined && getRowId ? getRowId(row, 0) : row;
}

function getRowIndex<TData>(
  rows: readonly TData[] | undefined,
  rowId: string,
  getRowId: GetRowId<TData> | undefined,
) {
  if (!rows || !getRowId) return -1;
  return rows.findIndex((row, index) => getRowId(row, index) === rowId);
}
