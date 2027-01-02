import type { RowData, Table } from "@tanstack/react-table";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { CellPosition } from "@/lib/data-grid-types";

interface RowSpan {
  start: number;
  end: number;
}

export type RowSpanMap = Map<string, Map<number, RowSpan>>;
const EMPTY_ROW_SPANS: RowSpanMap = new Map();

export function getRowSpans<TData extends RowData>(
  table: Table<DataGridFeatures, TData>,
): RowSpanMap {
  const result: RowSpanMap = new Map();
  const rows = table.getRowModel().rows;
  for (const column of table.getVisibleLeafColumns()) {
    const key = column.columnDef.meta?.rowSpanKey;
    if (!key || column.columnDef.enableCellSelection === false) continue;
    const spans = new Map<number, RowSpan>();
    for (let start = 0; start < rows.length;) {
      const row = rows[start];
      if (!row) break;
      const group = key(row.original);
      if (group == null) {
        start++;
        continue;
      }
      const value = row.getValue(column.id);
      let end = start;
      while (end + 1 < rows.length) {
        const next = rows[end + 1];
        if (
          !next ||
          !Object.is(key(next.original), group) ||
          !Object.is(next.getValue(column.id), value)
        )
          break;
        end++;
      }
      if (end > start) {
        const span = { start, end };
        for (let index = start; index <= end; index++) spans.set(index, span);
      }
      start = end + 1;
    }
    if (spans.size) result.set(column.id, spans);
  }
  return result.size ? result : EMPTY_ROW_SPANS;
}

export function getRowSpanAnchor<TData extends RowData>(
  table: Table<DataGridFeatures, TData>,
  cell: CellPosition,
): CellPosition {
  if (!table.getColumn(cell.columnId)?.columnDef.meta?.rowSpanKey) return cell;
  const { rows, rowsById } = table.getRowModel();
  const index = rowsById[cell.rowId]?.getDisplayIndex() ?? -1;
  if (index < 0) return cell;
  const span = getRowSpans(table).get(cell.columnId)?.get(index);
  const row = span && rows[span.start];
  return row ? { ...cell, rowId: row.id } : cell;
}
