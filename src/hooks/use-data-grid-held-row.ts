import type { RowData } from "@tanstack/react-table";

import * as React from "react";

const MAX_PASS_COUNT = 5;

type Rows<TData> = readonly TData[] | undefined;

interface ActiveRow {
  rowId: string;
  isEditing: boolean;
}

interface HeldRow<TData> extends ActiveRow {
  index: number;
  original: TData;
}

interface ShownRows<TData> {
  data: Rows<TData>;
  rows: Rows<TData>;
  rowsKey: string;
  fetchedKey: string | null;
  heldRow: HeldRow<TData> | null;
  passCount: number;
}

interface UseDataGridHeldRowOptions<TData> {
  isEnabled: boolean;
  data: Rows<TData>;
  pendingData: Rows<TData>;
  rowsKey: string;
  isFetching: boolean;
  isSettled: boolean;
  hasError: boolean;
  getRowId: ((row: TData, index: number) => string) | undefined;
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
    fetchedKey: null,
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
    getFirstRowId(data) !== getFirstRowId(shown.data);
  const isAnswer =
    shown.fetchedKey === rowsKey ||
    (isChanged &&
      !getIsContinued(data, shown.data) &&
      !getIsContinued(data, pendingData));
  const isNewQuery =
    isNewKey && (isReplaced || (isSettled && !hasError && isAnswer));
  const fetchedKey =
    isNewKey && !isNewQuery && (shown.fetchedKey === rowsKey || isFetching)
      ? rowsKey
      : null;
  if (isEnabled && (isChanged || isNewQuery)) {
    const activeRow = getRowId ? getActiveRow() : null;
    // A failed load keeps the rows, and so does an editor left open.
    if (data !== undefined || !(hasError || activeRow?.isEditing)) {
      const isHeld = activeRow?.isEditing || !isNewQuery || !isSettled;
      const rows = pendingData ?? shown.rows;
      const index = activeRow ? getRowIndex(rows, activeRow.rowId) : -1;
      const original = rows?.[index];
      setShown(
        getShownRows({
          data,
          rowsKey: isNewQuery ? rowsKey : shown.rowsKey,
          fetchedKey,
          heldRow:
            activeRow && isHeld && original !== undefined
              ? { ...activeRow, index, original }
              : null,
          passCount: passCount + 1,
        }),
      );
    }
  } else if (isEnabled && fetchedKey !== shown.fetchedKey) {
    setShown({ ...shown, fetchedKey });
  }

  function onEditorClose() {
    if (!committedRef.current.heldRow?.isEditing) return;
    setShown((current) =>
      current.heldRow
        ? getShownRows({
            ...current,
            heldRow: { ...current.heldRow, isEditing: false },
            passCount: 0,
          })
        : current,
    );
  }

  function onRowLeave() {
    const { heldRow } = committedRef.current;
    if (!heldRow) return null;
    setShown((current) =>
      getShownRows({ ...current, heldRow: null, passCount: 0 }),
    );
    const { rowId } = heldRow;
    const index = getRowIndex(shown.data, rowId);
    return (rows: TData[]) =>
      placeRow(rows, rowId, index, rows[getRowIndex(rows, rowId)]);
  }

  // An open editor keeps its old row, which mustn't overwrite newer values.
  function getEditedRows(rows: TData[]) {
    const { heldRow, data } = committedRef.current;
    if (!heldRow?.isEditing) return rows;
    const { rowId } = heldRow;
    const newRow = data?.[getRowIndex(data, rowId)];
    if (newRow === undefined || newRow === heldRow.original) return rows;
    const original = heldRow.original as Record<string, unknown>;
    return rows.map((row, index) => {
      if (getRowId?.(row, index) !== rowId) return row;
      const edits = Object.entries(row).filter(
        ([key, value]) => !Object.is(value, original[key]),
      );
      return Object.assign({}, newRow, Object.fromEntries(edits));
    });
  }

  function getShownRows({
    data,
    heldRow,
    ...current
  }: Omit<ShownRows<TData>, "rows">): ShownRows<TData> {
    if (!data || !heldRow) return { ...current, data, heldRow, rows: data };
    const { rowId, index, original, isEditing } = heldRow;
    const dataIndex = getRowIndex(data, rowId);
    const row = isEditing ? original : (data[dataIndex] ?? original);
    const isInPlace = dataIndex === index && data[index] === row;
    const rows = isInPlace ? data : placeRow(data, rowId, index, row);
    return { ...current, data, heldRow, rows };
  }

  function placeRow(
    rows: readonly TData[],
    rowId: string,
    index: number,
    row: TData | undefined,
  ) {
    const rowIndex = getRowIndex(rows, rowId);
    const placedRows = rows.filter((_, index) => index !== rowIndex);
    if (index !== -1 && row !== undefined) placedRows.splice(index, 0, row);
    return placedRows;
  }

  function getIsContinued(rows: Rows<TData>, previousRows: Rows<TData>) {
    if (!rows || !previousRows || !getRowId) return false;
    return (
      previousRows.some((previousRow, index) => previousRow === rows[index]) &&
      previousRows.every((previousRow, index) => {
        const row = rows[index];
        return (
          row !== undefined &&
          getRowId(row, index) === getRowId(previousRow, index)
        );
      })
    );
  }

  function getFirstRowId(rows: Rows<TData>) {
    const row = rows?.[0];
    return row !== undefined && getRowId ? getRowId(row, 0) : row;
  }

  function getRowIndex(rows: Rows<TData>, rowId: string) {
    if (!rows || !getRowId) return -1;
    return rows.findIndex((row, index) => getRowId(row, index) === rowId);
  }

  return {
    rows: isEnabled ? shown.rows : data,
    rowsKey: shown.rowsKey,
    onEditorClose,
    onRowLeave,
    getEditedRows,
  };
}

function getIsSameRows<TData>(rows: Rows<TData>, previousRows: Rows<TData>) {
  return (
    rows === previousRows ||
    (rows?.length === previousRows?.length &&
      !!rows?.every((row, index) => row === previousRows?.[index]))
  );
}
