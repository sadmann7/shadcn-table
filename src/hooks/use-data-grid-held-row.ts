import type { RowData } from "@tanstack/react-table";

import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import * as React from "react";

type GetRowId<TData> = (row: TData, index: number) => string;

interface ActiveRow {
  rowId: string;
  isEditing: boolean;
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
  isFromRender: boolean;
}

interface UseDataGridHeldRowOptions<TData> {
  isEnabled: boolean;
  data: readonly TData[] | undefined;
  pendingData: readonly TData[] | undefined;
  rowsKey: string;
  isFetching: boolean;
  isSettled: boolean;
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
    isFromRender: false,
  });
  const committedRef = React.useRef(shown);
  useIsoLayoutEffect(() => {
    committedRef.current = shown;
  });

  // oxlint-disable-next-line react/refs -- rows built during render are new in every pass, so one render takes them once
  const isTaken = shown.isFromRender && shown !== committedRef.current;
  const isChanged = !isTaken && !getIsSameRows(data, shown.data);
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
    if (data !== undefined || !(hasError || activeRow?.isEditing)) {
      const heldRow =
        activeRow && (activeRow.isEditing || !isNewQuery || !isSettled)
          ? getHeldRow(activeRow, pendingData ?? shown.rows, getRowId)
          : null;
      setShown(
        getShownRows(
          {
            data,
            rowsKey: isNewQuery ? rowsKey : shown.rowsKey,
            isFetched,
            heldRow,
            isFromRender: true,
          },
          getRowId,
        ),
      );
    }
  } else if (isEnabled && isFetched !== shown.isFetched) {
    setShown({ ...shown, isFetched });
  }

  function onEditorClose() {
    if (!committedRef.current.heldRow?.isEditing) return;
    setShown((current) =>
      current.heldRow
        ? getShownRows(
            {
              ...current,
              heldRow: { ...current.heldRow, isEditing: false },
              isFromRender: false,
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
      getShownRows(
        { ...current, heldRow: null, isFromRender: false },
        getRowId,
      ),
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
  { rowId, isEditing }: ActiveRow,
  rows: readonly TData[] | undefined,
  getRowId: GetRowId<TData> | undefined,
): HeldRow<TData> | null {
  const index = getRowIndex(rows, rowId, getRowId);
  const original = rows?.[index];
  return original === undefined ? null : { rowId, isEditing, index, original };
}

function getShownRows<TData>(
  shown: Omit<ShownRows<TData>, "rows">,
  getRowId: GetRowId<TData> | undefined,
): ShownRows<TData> {
  const { data, heldRow } = shown;
  if (!data || !heldRow) return { ...shown, rows: data };

  const { index, original, isEditing } = heldRow;
  const dataIndex = getRowIndex(data, heldRow.rowId, getRowId);
  // An open editor keeps the values it started from.
  const row = isEditing ? original : (data[dataIndex] ?? original);
  if (dataIndex === index && data[index] === row) {
    return { ...shown, rows: data };
  }
  const rows = getOtherRows(data, heldRow.rowId, getRowId);
  rows.splice(index, 0, row);
  return { ...shown, rows };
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
