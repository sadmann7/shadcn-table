import type { ColumnDef } from "@tanstack/react-table";

import { act, cleanup, renderHook } from "@testing-library/react";
import * as React from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { CellError, SaveDetails, SaveResult } from "@/lib/data-grid-types";

import { createRandom } from "@/app/lib/random";
import { useDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";

interface Row {
  id: string;
  a: string;
  b: string;
}
type ColumnId = "a" | "b";
type Rows = Map<string, Row>;

const RUN_COUNT = Number(process.env.SAVE_RUNS ?? 40);
const FIRST_SEED = Number(process.env.SAVE_SEED ?? 1);
const COLUMN_IDS: ColumnId[] = ["a", "b"];
const columns: ColumnDef<DataGridFeatures, Row>[] = COLUMN_IDS.map((id) => ({
  id,
  accessorKey: id,
}));
const getRowId = (row: Row) => row.id;
const initialRows: Row[] = ["1", "2", "3"].map((id) => ({
  id,
  a: `a${id}`,
  b: `b${id}`,
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(() => 1),
    info: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe.each([
  ["edits stay on screen and end on what the server has", runEdits],
  [
    "undoing while saving ends on what the server has",
    (seed: number) => runHistory(seed, true),
  ],
  [
    "undoing everything takes the server back to the start",
    (seed: number) => runHistory(seed, false),
  ],
  ["changing pages keeps each page's rows and new rows", runPages],
])("random saves on a failing server: %s", (_name, run) => {
  it.each(Array.from({ length: RUN_COUNT }, (_, index) => FIRST_SEED + index))(
    "seed %i",
    (seed) => run(seed),
  );
});

const getSorted = (rows: Rows) =>
  [...rows.values()].sort((a, b) => a.id.localeCompare(b.id));

const MODES = ["query", "cached", "action"] as const;

async function runEdits(seed: number) {
  const mode = MODES[seed % MODES.length] ?? "query";
  const random = createRandom(seed);
  const pick = <T,>(items: T[]) =>
    items[Math.floor(random() * items.length)] as T;
  const server = createServer(random, 0.3);
  server.refuseRate = 0.08;
  const grid = await renderGrid(server);
  const expected = new Map<string, string>();
  const forget = (rowId: string, columnId: string, value: unknown) => {
    const key = `${rowId}/${columnId}`;
    if (expected.get(key) === value) expected.delete(key);
  };
  const getCells = (rowId: string) => COLUMN_IDS.map((id) => `${rowId}/${id}`);
  server.onRefuse = forget;
  server.onReject = ({ changes, addedRows }) => {
    for (const { rowId, columnId, newValue } of changes) {
      forget(rowId, columnId, newValue);
    }
    for (const { id } of addedRows) {
      for (const key of getCells(id)) expected.delete(key);
    }
  };
  const lateRows: Row[][] = [];
  let fetching: Row[] | null = null;
  server.onSave = () => {
    if (mode === "action") lateRows.push(server.list());
    if (mode === "query" && random() < 0.6) fetching = server.list();
  };

  const check = () => {
    expect(server.problems).toEqual([]);
    const rows = grid.getRows();
    for (const [key, value] of expected) {
      const [rowId, columnId] = key.split("/") as [string, ColumnId];
      const row = rows.get(rowId);
      if (row) expect(`${key}=${row[columnId]}`).toBe(`${key}=${value}`);
    }
  };

  let nextId = 4;
  for (let step = 1; step <= 40; step++) {
    const rowIds = [...grid.getRows().keys()];
    const roll = random();
    if (roll < 0.5 && rowIds.length > 0) {
      const editedIds = random() < 0.2 ? rowIds : [pick(rowIds)];
      const columnId = pick(COLUMN_IDS);
      for (const rowId of editedIds) {
        expected.set(`${rowId}/${columnId}`, String(step));
      }
      grid.edit(editedIds, columnId, String(step));
    } else if (roll < 0.57) {
      const id = String(nextId++);
      const afterRowId = random() < 0.5 ? pick(rowIds) : undefined;
      act(
        () =>
          void grid
            .getTable()
            .addRows([{ id, a: "new", b: "new" }], { afterRowId }),
      );
    } else if (roll < 0.62 && rowIds.length > 0) {
      const rowId = pick(rowIds);
      for (const key of getCells(rowId)) expected.delete(key);
      act(() => grid.getTable().deleteRows([rowId]));
      expect(grid.getRows().has(rowId)).toBe(false);
    } else if (roll < 0.75) {
      if (mode === "query") {
        if (fetching) {
          grid.setData(fetching);
          fetching = null;
        } else {
          fetching = server.list();
        }
      } else if (mode === "action") {
        const rows = lateRows.shift();
        if (rows) grid.setData(rows);
      } else {
        grid.setData([...initialRows]);
      }
    } else if (server.answers.length > 0) {
      await grid.answer(
        mode === "action" ? 0 : Math.floor(random() * server.answers.length),
      );
    }
    check();
  }
  while (server.answers.length > 0) {
    await grid.answer();
    check();
  }
  if (mode === "query") {
    expect([...grid.getRows().keys()]).toEqual([...server.rows.keys()]);
    grid.setData(server.list());
  }
  for (const rows of lateRows) grid.setData(rows);
  check();
  expect(grid.getTable().getIsSaving()).toBe(false);
  expect(getSorted(grid.getRows())).toEqual(getSorted(server.rows));
}

async function runPages(seed: number) {
  const random = createRandom(seed);
  const pick = <T,>(items: T[]) =>
    items[Math.floor(random() * items.length)] as T;
  const server = createServer(random, 0.35);
  server.rows.clear();
  for (const id of ["1-1", "1-2", "1-3", "2-1", "2-2", "2-3"]) {
    server.rows.set(id, { id, a: `a${id}`, b: `b${id}` });
  }
  let page = "1";
  const getIsOnPage = (id: string) => id.startsWith(`${page}-`);
  const list = () => server.list().filter(({ id }) => getIsOnPage(id));
  const grid = await renderGrid(server, seed % 2 === 0, list());
  const newRowIds = new Set<string>();
  let failedRowIds: string[] = [];
  let isPageEmpty = false;
  server.onReject = ({ addedRows }) => {
    failedRowIds = addedRows
      .map(({ id }) => id)
      .filter((id) => newRowIds.delete(id));
  };
  const check = () => {
    expect(server.problems).toEqual([]);
    const rowIds = [...grid.getRows().keys()];
    expect(rowIds.filter((id) => !getIsOnPage(id))).toEqual([]);
    expect(rowIds).toEqual(
      expect.arrayContaining([...newRowIds].filter(getIsOnPage)),
    );
  };

  let nextId = 4;
  for (let step = 1; step <= 50; step++) {
    const rowIds = [...grid.getRows().keys()];
    const roll = random();
    if (roll < 0.15 && rowIds.length > 0) {
      grid.edit([pick(rowIds)], pick(COLUMN_IDS), String(step));
    } else if (roll < 0.3) {
      const id = `${page}-${nextId++}`;
      const afterRowId = random() < 0.5 ? pick(rowIds) : undefined;
      newRowIds.add(id);
      act(
        () =>
          void grid
            .getTable()
            .addRows([{ id, a: "new", b: "new" }], { afterRowId }),
      );
    } else if (roll < 0.38 && rowIds.length > 0) {
      const deletedIds = random() < 0.4 ? rowIds : [pick(rowIds)];
      for (const id of deletedIds) newRowIds.delete(id);
      act(() => grid.getTable().deleteRows(deletedIds));
    } else if (roll < 0.5) {
      const rows = list();
      isPageEmpty = rows.length === 0;
      grid.setData(rows);
    } else if (roll < 0.65 && !isPageEmpty) {
      const previousPage = page;
      page = page === "1" ? "2" : "1";
      const rows = list();
      if (rows.length > 0) grid.setData(rows);
      else page = previousPage;
    } else if (roll < 0.72) {
      grid.retry();
      vi.mocked(toast.error).mockClear();
      for (const id of failedRowIds.filter(getIsOnPage)) newRowIds.add(id);
      failedRowIds = [];
    } else if (server.answers.length > 0) {
      await grid.answer(Math.floor(random() * server.answers.length));
    }
    check();
  }
  while (server.answers.length > 0) {
    await grid.answer();
    check();
  }
  for (page of ["1", "2"]) {
    const rows = list();
    if (rows.length === 0) continue;
    grid.setData(rows);
    expect([...grid.getRows().values()]).toEqual(rows);
  }
}

async function renderGrid(
  server: ReturnType<typeof createServer>,
  isAppOwned = false,
  rows = initialRows,
) {
  const { result } = renderHook(() => {
    const [data, setData] = React.useState<Row[]>(rows);
    const grid = useDataGrid({
      data,
      columns,
      getRowId,
      saveChanges: server.save,
      ...(isAppOwned && { onDataChange: setData }),
    });
    return { table: grid.table, setData };
  });
  await act(() => vi.dynamicImportSettled());
  const getTable = () => result.current.table;
  return {
    getTable,
    setData: (data: Row[]) => act(() => result.current.setData(data)),
    getRows: () =>
      new Map(
        getTable()
          .getCoreRowModel()
          .rows.map(({ original }) => [original.id, original]),
      ),
    edit: (rowIds: string[], columnId: ColumnId, value: string) =>
      act(() => {
        if (rowIds.length === 1) {
          const cells = getTable()
            .getRow(rowIds[0] ?? "")
            .getAllCellsByColumnId();
          cells[columnId]?.setValue(value);
        } else {
          getTable().updateCells(
            rowIds.map((rowId) => ({ rowId, columnId, value })),
          );
        }
      }),
    answer: (index = 0) =>
      act(async () => server.answers.splice(index, 1)[0]?.()),
    retry: () =>
      act(() => {
        const options = vi.mocked(toast.error).mock.lastCall?.[1];
        const action = options?.action;
        if (action && typeof action === "object" && "onClick" in action) {
          action.onClick({} as React.MouseEvent<HTMLButtonElement>);
        }
      }),
  };
}

function createServer(random: () => number, failRate: number) {
  const rows: Rows = new Map(initialRows.map((row) => [row.id, row]));
  const answers: (() => void)[] = [];
  const running = new Set<string>();
  const problems: string[] = [];
  const server = {
    rows,
    answers,
    problems,
    failRate,
    refuseRate: 0,
    onReject: (_details: SaveDetails<Row>) => {},
    onRefuse: (_rowId: string, _columnId: string, _value: unknown) => {},
    onSave: () => {},
    list: () => [...rows.values()].map((row) => ({ ...row })),
    save: (details: SaveDetails<Row>) =>
      new Promise<SaveResult>((resolve, reject) => {
        const { changes, addedRows, addedRowPositions, removedRows } = details;
        const rowIds = new Set([
          ...changes.map(({ rowId }) => rowId),
          ...[...addedRows, ...removedRows].map(({ id }) => id),
        ]);
        for (const rowId of rowIds) {
          if (running.has(rowId)) problems.push(`two saves for row ${rowId}`);
          running.add(rowId);
        }
        for (const { rowId } of changes) {
          if (!rows.has(rowId)) problems.push(`edit to missing row ${rowId}`);
        }
        const addedIds = new Set(addedRows.map(({ id }) => id));
        for (const { afterRowId } of addedRowPositions) {
          if (afterRowId === null || addedIds.has(afterRowId)) continue;
          if (!rows.has(afterRowId))
            problems.push(`new row after missing row ${afterRowId}`);
        }
        answers.push(() => {
          for (const rowId of rowIds) running.delete(rowId);
          if (random() < server.failRate) {
            server.onReject(details);
            reject(new Error("500"));
            return;
          }
          const errors: CellError[] = [];
          for (const [index, row] of addedRows.entries()) {
            const afterRowId = addedRowPositions[index]?.afterRowId;
            const list = [...rows.values()];
            const at = list.findIndex(({ id }) => id === afterRowId) + 1;
            list.splice(at, 0, row);
            rows.clear();
            for (const item of list) {
              rows.set(item.id, item);
            }
          }
          for (const { rowId, columnId, newValue } of changes) {
            const row = rows.get(rowId);
            if (random() < server.refuseRate) {
              server.onRefuse(rowId, columnId, newValue);
              errors.push({ rowId, columnId, message: "No" });
            } else if (row) {
              rows.set(rowId, { ...row, [columnId]: newValue });
            }
          }
          for (const { id } of removedRows) rows.delete(id);
          server.onSave();
          resolve({ cellErrors: errors });
        });
      }),
  };
  return server;
}

async function runHistory(seed: number, isUndoneWhileSaving: boolean) {
  const random = createRandom(seed);
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const pick = <T,>(items: T[]) =>
    items[Math.floor(random() * items.length)] as T;
  const server = createServer(random, 0.35);
  const isAppOwned = seed % 2 === 0;
  const grid = await renderGrid(server, isAppOwned);
  let nextId = 4;
  for (let step = 1; step <= 40; step++) {
    now += random() < 0.3 ? 100 : 1000;
    const rowIds = [...grid.getRows().keys()];
    const roll = random();
    const canUndo = isUndoneWhileSaving || server.answers.length === 0;
    if (roll < 0.35 && rowIds.length > 0) {
      const editedIds = random() < 0.2 ? rowIds : [pick(rowIds)];
      grid.edit(editedIds, pick(COLUMN_IDS), String(step));
    } else if (roll < 0.42) {
      const id = String(nextId++);
      const afterRowId = random() < 0.5 ? pick(rowIds) : undefined;
      act(
        () =>
          void grid
            .getTable()
            .addRows([{ id, a: "new", b: "new" }], { afterRowId }),
      );
    } else if (roll < 0.47 && rowIds.length > 0) {
      act(() => grid.getTable().deleteRows([pick(rowIds)]));
    } else if (roll < 0.57 && canUndo) {
      act(() => void grid.getTable().undo());
    } else if (roll < 0.63 && canUndo) {
      act(() => void grid.getTable().redo());
    } else if (roll < 0.68) {
      grid.retry();
      vi.mocked(toast.error).mockClear();
    } else if (server.answers.length > 0) {
      await grid.answer(Math.floor(random() * server.answers.length));
    }
    expect(server.problems).toEqual([]);
  }
  while (server.answers.length > 0) await grid.answer();
  expect(getSorted(grid.getRows())).toEqual(getSorted(server.rows));

  server.failRate = 0;
  for (let count = 0; grid.getTable().getCanUndo() && count < 100; count++) {
    act(() => void grid.getTable().undo());
    while (server.answers.length > 0) await grid.answer();
  }
  expect(server.problems).toEqual([]);
  expect(getSorted(grid.getRows())).toEqual(getSorted(server.rows));
  if (isUndoneWhileSaving) return;
  expect(getSorted(server.rows)).toEqual(initialRows);
}
