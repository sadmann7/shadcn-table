import type { RowData } from "@tanstack/react-table";

import * as React from "react";

type Rows<TData> = readonly TData[] | undefined;

interface HeldRow<TData> {
  rowId: string;
  index: number;
  original: TData;
  dataRow: TData | undefined;
}

interface UseDataGridHeldRowOptions<TData> {
  isEnabled: boolean;
  data: Rows<TData>;
  rowsKey: string;
  isPlaceholderData: boolean;
  hasError: boolean;
  getRowId: ((row: TData, index: number) => string) | undefined;
}

export function useDataGridHeldRow<TData extends RowData>({
  isEnabled,
  data,
  rowsKey,
  isPlaceholderData,
  hasError,
  getRowId,
}: UseDataGridHeldRowOptions<TData>) {
  const [shownRowsKey, setShownRowsKey] = React.useState(rowsKey);
  const isAnswer = !isEnabled || (!isPlaceholderData && data !== undefined);
  if (isAnswer && shownRowsKey !== rowsKey) setShownRowsKey(rowsKey);

  const [heldRow, setHeldRow] = React.useState<HeldRow<TData> | null>(null);
  const lastRowsRef = React.useRef<Rows<TData>>(undefined);
  // A failed load keeps the rows, and so does an open editor.
  const isKept = isEnabled && (hasError || heldRow !== null);
  // oxlint-disable-next-line react/refs -- arrays built during render would never settle in state
  const currentRows = data ?? (isKept ? lastRowsRef.current : undefined);

  const rows = React.useMemo(() => {
    if (!currentRows || !heldRow) return currentRows;
    const { rowId, index, original } = heldRow;
    const rowIndex = getRowIndex(currentRows, rowId);
    if (rowIndex === index && currentRows[index] === original) {
      return currentRows;
    }
    const placedRows = currentRows.filter((_, index) => index !== rowIndex);
    placedRows.splice(index, 0, original);
    return placedRows;
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- an inline getRowId is new on every render
  }, [currentRows, heldRow]);

  React.useInsertionEffect(() => {
    if (isEnabled) lastRowsRef.current = rows;
  });

  function holdRow(row: Omit<HeldRow<TData>, "dataRow"> | null) {
    setHeldRow(row && { ...row, dataRow: getDataRow(row.rowId) });
  }

  function updateHeldRow(rows: TData[]) {
    setHeldRow((current) => {
      const original = current && rows[getRowIndex(rows, current.rowId)];
      return original
        ? { ...current, original, dataRow: getDataRow(current.rowId) }
        : current;
    });
  }

  // The held row is the one from before the edit, so it mustn't overwrite newer values.
  function getEditedRows(rows: TData[]) {
    if (!heldRow) return rows;
    const { rowId, original, dataRow } = heldRow;
    const newRow = getDataRow(rowId);
    if (!newRow || newRow === dataRow) return rows;
    const previousValues = original as Record<string, unknown>;
    return rows.map((row, index) => {
      if (getRowId?.(row, index) !== rowId) return row;
      const edits = Object.entries(row).filter(
        ([key, value]) => !Object.is(value, previousValues[key]),
      );
      return Object.assign({}, newRow, Object.fromEntries(edits));
    });
  }

  function getDataRow(rowId: string) {
    return data?.[getRowIndex(data, rowId)];
  }

  function getRowIndex(rows: readonly TData[], rowId: string) {
    return rows.findIndex((row, index) => getRowId?.(row, index) === rowId);
  }

  return {
    rows,
    rowsKey: shownRowsKey,
    holdRow,
    updateHeldRow,
    getEditedRows,
  };
}
