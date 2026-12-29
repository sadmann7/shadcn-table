import type { RowData } from "@tanstack/react-table";

import type {
  CellChange,
  CellError,
  CellUpdate,
  DataChangeReason,
  SaveResult,
} from "@/lib/data-grid-types";

import {
  type CellUpdateStore,
  type DataGridInstance,
  type HistoryEntry,
  type IndexedRow,
  type RecordedSave,
  type SaveChanges,
  saveInternals,
} from "@/lib/data-grid-features";
import { getCellKey, getIsSameCellValue } from "@/lib/data-grid-utils";

const {
  applyRowChanges,
  commitCellUpdates,
  flagPasteCellErrors,
  getCurrentData,
  getDataIndex,
  getIsHistoryReason,
  holdSaves,
  runWithReason,
  setIsSaving,
  setUndoRedoState,
  undoOrRedo,
  updateCells,
} = saveInternals;

type RowValues = Record<string, unknown>;

interface AddedRow {
  row: RowValues;
  createdRow: RowValues;
  afterRowId: string | null;
}

interface PlacedRow {
  rowId: string | null;
  row?: RowValues;
}

interface View {
  data: readonly RowData[];
  rowIds: Set<string>;
  addedRowIds: Set<string>;
}

interface Save {
  reason: DataChangeReason;
  changes: Map<string, CellChange>;
  added: Map<string, AddedRow>;
  removed: Map<string, IndexedRow>;
  entries: Set<HistoryEntry>;
  saveChanges: SaveChanges;
}

interface QueuedSave extends Save {
  rowIds: Set<string>;
  isRunning: boolean;
  view: View;
  dataWhenSent: readonly RowData[];
}

interface SavedRow {
  values: Map<string, { value: unknown; replaced: unknown[] }>;
  added: AddedRow | null;
  isRemoved: boolean;
  wasInData: boolean;
  view: View;
}

interface UnsavedChanges {
  save: QueuedSave;
  isRejected: boolean;
  error: unknown;
  cellErrors: CellError[];
  failedChanges: CellChange[];
  restoredCells: CellUpdate[];
  restoredRows: IndexedRow[];
  removedRowIds: string[];
  queuedEntries: HistoryEntry[];
}

export type DataGridSaves = ReturnType<typeof createSaves>;

export function createSaves(table: DataGridInstance, store: CellUpdateStore) {
  let saves: QueuedSave[] = [];
  let data: readonly RowData[] = [];
  let view = createView();
  let failedSaves: QueuedSave[] = [];
  let heldSave: QueuedSave | null = null;
  let holdCount = 0;
  const savedRows = new Map<string, SavedRow>();
  const rowsByIdCache = new WeakMap<
    readonly RowData[],
    Map<string, RowValues>
  >();

  function getRow(rows: readonly RowData[], rowId: string) {
    let rowsById = rowsByIdCache.get(rows);
    if (!rowsById) {
      rowsById = new Map(
        rows.map((row, index) => [
          table.getRowId(row, index),
          row as RowValues,
        ]),
      );
      rowsByIdCache.set(rows, rowsById);
    }
    return rowsById.get(rowId);
  }

  function setData(nextData: readonly RowData[]) {
    updateView(nextData);
    data = nextData;
    for (const [rowId, saved] of savedRows) {
      const row = getRow(data, rowId);
      if (row) {
        for (const [columnId, { replaced }] of saved.values) {
          if (!getIncludes(replaced, row[columnId])) {
            saved.values.delete(columnId);
          }
        }
        saved.added = null;
        saved.wasInData = true;
      }
      if (
        saved.isRemoved
          ? !row && saved.wasInData
          : saved.values.size === 0 && !saved.added
      ) {
        savedRows.delete(rowId);
      }
    }
  }

  function getEdits() {
    return [...saves, ...failedSaves, ...savedRows.values()];
  }

  // Rows in common with an earlier `data` tell a refetch from another page or project.
  function getViews(rows: readonly RowData[]) {
    const edits = getEdits();
    if (edits.length === 0) return [];
    if (rows.length === 0) return [view];
    const views = [...new Set([view, ...edits.map((edit) => edit.view)])];
    const matches = views.filter((item) => {
      if (item.data.length === 0) return true;
      const getHasRow = (row: RowData, index: number) => {
        const rowId = table.getRowId(row, index);
        return item.rowIds.has(rowId) || !!getRow(item.data, rowId);
      };
      const getIsAdded = (row: RowData, index: number) =>
        item.addedRowIds.has(table.getRowId(row, index));
      return rows.some(getHasRow) || rows.every(getIsAdded);
    });
    if (matches.length > 0) return matches;
    return rows === store.reported?.data ? [view] : [];
  }

  function updateView(nextData: readonly RowData[]) {
    const matches = getViews(nextData);
    const [match = createView(), ...others] = matches;
    view = match;
    for (const other of others) {
      addRowIds(other);
      for (const rowId of other.rowIds) view.rowIds.add(rowId);
      for (const rowId of other.addedRowIds) view.addedRowIds.add(rowId);
    }
    for (const edit of getEdits()) {
      if (others.includes(edit.view)) edit.view = view;
    }
    if (nextData.length === 0 || nextData === view.data) return;
    if (matches.length > 0 && nextData === store.reported?.data) return;
    addRowIds(view);
    view.data = nextData;
  }

  function addRowIds({ data, rowIds }: View) {
    for (const [index, row] of data.entries()) {
      rowIds.add(table.getRowId(row, index));
    }
  }

  function getData<TData extends RowData>(
    base: readonly TData[],
  ): readonly TData[] {
    if (saves.length === 0 && savedRows.size === 0) return base;

    const baseViews = getViews(base);
    const shownRows = new Map<
      string,
      { added?: AddedRow; values: RowValues; isRemoved: boolean }
    >();
    const getShown = (rowId: string) => {
      let shown = shownRows.get(rowId);
      if (!shown) {
        const saved = savedRows.get(rowId);
        const added =
          saved?.added && baseViews.includes(saved.view)
            ? saved.added
            : undefined;
        shown = { added, values: {}, isRemoved: false };
        shownRows.set(rowId, shown);
      }
      return shown;
    };

    for (const [rowId, { isRemoved }] of savedRows) {
      getShown(rowId).isRemoved = isRemoved;
    }
    for (const { added, changes, removed, view: saveView } of saves) {
      for (const [rowId, addedRow] of added) {
        shownRows.delete(rowId);
        shownRows.set(rowId, {
          added: baseViews.includes(saveView) ? addedRow : undefined,
          values: { ...addedRow.row },
          isRemoved: false,
        });
      }
      for (const { rowId, columnId, newValue } of changes.values()) {
        getShown(rowId).values[columnId] = newValue;
      }
      for (const rowId of removed.keys()) getShown(rowId).isRemoved = true;
    }

    const nextData: RowData[] = [];
    const followers = new Map<string | null, PlacedRow[]>();
    const placeRow = (placedRow: PlacedRow) => {
      const placedRows = [placedRow];
      for (let next = placedRows.pop(); next; next = placedRows.pop()) {
        const { rowId, row } = next;
        if (rowId !== null && row) {
          nextData.push(
            getRowWithValues(row, {
              ...getSavedValues(rowId, row),
              ...shownRows.get(rowId)?.values,
            }),
          );
        }
        placedRows.push(...(followers.get(rowId) ?? []));
        followers.delete(rowId);
      }
    };
    for (const [rowId, { added, isRemoved }] of shownRows) {
      if (!added || getRow(base, rowId)) continue;
      const rows = followers.get(added.afterRowId) ?? [];
      rows.push({ rowId, row: isRemoved ? undefined : added.row });
      followers.set(added.afterRowId, rows);
    }
    placeRow({ rowId: null });
    for (const [index, row] of base.entries()) {
      const rowId = table.getRowId(row, index);
      const isRemoved = shownRows.get(rowId)?.isRemoved;
      placeRow({ rowId, row: isRemoved ? undefined : (row as RowValues) });
    }
    for (const rowId of followers.keys()) placeRow({ rowId });
    return nextData as TData[];
  }

  function getSavedValues(rowId: string, row: RowValues) {
    const values: RowValues = {};
    for (const [columnId, saved] of savedRows.get(rowId)?.values ?? []) {
      if (getIncludes(saved.replaced, row[columnId])) {
        values[columnId] = saved.value;
      }
    }
    return values;
  }

  function add(recorded: RecordedSave) {
    const next = createSave(table, recorded);
    for (const rowId of next.added.keys()) view.addedRowIds.add(rowId);
    const rowIds = new Set([
      ...[...next.changes.values()].map((change) => change.rowId),
      ...next.added.keys(),
      ...next.removed.keys(),
    ]);
    const last = saves
      .filter((save) => getHasSharedRow(save.rowIds, rowIds))
      .at(-1);
    const canMerge =
      last &&
      !last.isRunning &&
      last.reason === "edit" &&
      next.reason === "edit" &&
      last.rowIds.size === rowIds.size &&
      [...rowIds].every((rowId) => last.rowIds.has(rowId)) &&
      ([...next.entries].every((entry) => last.entries.has(entry)) ||
        ![...next.changes.keys()].some((key) => last.changes.has(key)));
    const target = heldSave ?? (canMerge ? last : null);

    if (target) {
      mergeSave(target, next);
      for (const rowId of rowIds) target.rowIds.add(rowId);
    } else {
      const save = {
        ...next,
        rowIds,
        isRunning: false,
        view,
        dataWhenSent: data,
      };
      saves.push(save);
      if (holdCount > 0) heldSave = save;
    }
    sendNext();
  }

  function hold() {
    holdCount++;
  }

  function release() {
    holdCount--;
    if (holdCount > 0) return;
    heldSave = null;
    sendNext();
  }

  function sendNext() {
    saves = saves.filter((save) => save.isRunning || !getIsEmpty(save));
    const busyRowIds = new Set<string>();
    const newRowIds = new Set<string | null>();
    const neighborIds = new Set<string | null>();
    for (const save of saves) {
      const afterRowIds = [...save.added.values()].map(
        ({ afterRowId }) => afterRowId,
      );
      const isBlocked =
        getHasSharedRow(busyRowIds, save.rowIds) ||
        afterRowIds.some(
          (rowId) => newRowIds.has(rowId) || neighborIds.has(rowId),
        ) ||
        [...save.removed.keys()].some((rowId) => neighborIds.has(rowId));
      for (const rowId of save.rowIds) busyRowIds.add(rowId);
      for (const rowId of save.added.keys()) newRowIds.add(rowId);
      for (const rowId of afterRowIds) neighborIds.add(rowId);
      if (save.isRunning || isBlocked || save === heldSave) continue;
      save.isRunning = true;
      save.dataWhenSent = data;
      void send(save);
    }
    setIsSaving(table, saves.length > 0);
  }

  async function send(save: QueuedSave) {
    let result: SaveResult | void;
    try {
      result = await save.saveChanges({
        reason: save.reason,
        changes: [...save.changes.values()],
        addedRows: [...save.added.values()].map(({ row }) => row),
        addedRowPositions: [...save.added].map(([rowId, { afterRowId }]) => ({
          rowId,
          afterRowId,
        })),
        removedRows: [...save.removed.values()].map(({ row }) => row),
      });
    } catch (error) {
      onSettle(save, { isRejected: true, error, cellErrors: [] });
      return;
    }
    const cellErrors = result?.cellErrors ?? [];
    onSettle(save, { isRejected: false, error: null, cellErrors });
  }

  function onSettle(
    save: QueuedSave,
    result: { isRejected: boolean; error: unknown; cellErrors: CellError[] },
  ) {
    if (result.isRejected) leaveFailedRows(save);
    const index = saves.indexOf(save);
    const laterSaves = saves.slice(index + 1);
    if (result.isRejected) moveOffFailedRows(save, laterSaves);
    saves.splice(index, 1);
    const failedChanges: CellChange[] = [];

    if (result.isRejected) {
      failedChanges.push(...save.changes.values());
    } else {
      for (const { rowId, columnId } of result.cellErrors) {
        const added = save.added.get(rowId);
        const change = save.changes.get(getCellKey(rowId, columnId));
        if (change) failedChanges.push(change);
        else if (added) {
          failedChanges.push({
            rowId,
            columnId,
            previousValue: added.createdRow[columnId],
            newValue: added.row[columnId],
          });
        }
      }
    }

    const lastValues = new Map<CellChange, { value: unknown }>();
    for (const failed of failedChanges) {
      const last = revertLaterChanges(failed, laterSaves);
      if (last) lastValues.set(failed, last);
    }
    const currentChanges = failedChanges.filter(
      (change) => !lastValues.has(change),
    );
    const changedKeys = new Set(
      [...lastValues.keys()].map((change) =>
        getCellKey(change.rowId, change.columnId),
      ),
    );
    const cellErrors = result.cellErrors.filter(
      ({ rowId, columnId }) => !changedKeys.has(getCellKey(rowId, columnId)),
    );

    const failedSave = { ...save, added: new Map(save.added) };
    if (result.isRejected) foldLaterSaves(failedSave, laterSaves);
    else keepSaved(save, failedChanges);

    const queuedEntries = saves.flatMap(({ entries }) => [...entries]);
    const removedRowIds: string[] = [];
    const restoredRows: IndexedRow[] = [];
    if (result.isRejected) {
      for (const rowId of save.added.keys()) {
        if (!saves.some(({ added }) => added.has(rowId))) {
          removedRowIds.push(rowId);
        }
      }
      const shownIndexes = new Map(
        (save.removed.size > 0 ? getData(data) : []).map((row, index) => [
          table.getRowId(row, index),
          index,
        ]),
      );
      for (const [rowId, removedRow] of save.removed) {
        if (saves.some(({ removed }) => removed.has(rowId))) continue;
        const row = getRow(data, rowId);
        if (!row && save.view !== view) continue;
        restoredRows.push({
          row: row
            ? getRowWithValues(row, getSavedValues(rowId, row))
            : removedRow.row,
          index: shownIndexes.get(rowId) ?? removedRow.index,
        });
      }
    }

    if (
      result.isRejected ||
      failedChanges.length > 0 ||
      cellErrors.length > 0
    ) {
      onUnsaved({
        ...result,
        cellErrors,
        save: {
          ...failedSave,
          changes: new Map(
            currentChanges.map((change) => [
              getCellKey(change.rowId, change.columnId),
              change,
            ]),
          ),
        },
        failedChanges,
        restoredCells: failedChanges.map((change) => {
          const last = lastValues.get(change);
          return {
            rowId: change.rowId,
            columnId: change.columnId,
            value: last ? last.value : getSavedValue(change),
          };
        }),
        restoredRows,
        removedRowIds,
        queuedEntries,
      });
    }
    sendNext();
  }

  function getSavedValue({ rowId, columnId, previousValue }: CellChange) {
    const saved = savedRows.get(rowId);
    const row = getRow(data, rowId) ?? saved?.added?.row;
    if (!row) return saved?.values.get(columnId)?.value ?? previousValue;
    return { ...row, ...getSavedValues(rowId, row) }[columnId];
  }

  function moveOffFailedRows({ added }: Save, laterSaves: QueuedSave[]) {
    const hasFollowers = laterSaves.some((later) =>
      [...later.added.values()].some(({ afterRowId }) =>
        added.has(afterRowId ?? ""),
      ),
    );
    if (!hasFollowers) return;

    const shownRowIds = getData(data).map((row, index) =>
      table.getRowId(row, index),
    );
    const unsavedRowIds = new Set(added.keys());
    for (let order = laterSaves.length - 1; order >= 0; order--) {
      const laterRows = laterSaves[order]?.added ?? new Map<string, AddedRow>();
      for (const rowId of laterRows.keys()) unsavedRowIds.add(rowId);
      for (const [rowId, addedRow] of laterRows) {
        unsavedRowIds.delete(rowId);
        if (!added.has(addedRow.afterRowId ?? "")) continue;
        let index = shownRowIds.indexOf(rowId) - 1;
        while (unsavedRowIds.has(shownRowIds[index] ?? "")) index--;
        addedRow.afterRowId = shownRowIds[index] ?? null;
      }
      for (const rowId of laterRows.keys()) unsavedRowIds.add(rowId);
    }
  }

  function foldLaterSaves({ added, removed }: Save, laterSaves: QueuedSave[]) {
    const missingRowIds = new Set(added.keys());
    const presentRowIds = new Set(removed.keys());
    for (const later of laterSaves) {
      for (const rowId of presentRowIds) {
        if (later.added.delete(rowId) || later.removed.has(rowId)) {
          presentRowIds.delete(rowId);
        }
      }
      if (missingRowIds.size === 0) continue;
      for (const [key, { rowId, columnId, newValue }] of later.changes) {
        const addedRow = added.get(rowId);
        if (!missingRowIds.has(rowId) || !addedRow) continue;
        const row = { ...addedRow.row, [columnId]: newValue };
        added.set(rowId, { ...addedRow, row });
        later.changes.delete(key);
      }
      for (const rowId of missingRowIds) {
        if (!later.removed.delete(rowId)) continue;
        missingRowIds.delete(rowId);
        added.delete(rowId);
      }
    }
  }

  function keepSaved(save: QueuedSave, failedChanges: CellChange[]) {
    const failedKeys = new Set(
      failedChanges.map(({ rowId, columnId }) => getCellKey(rowId, columnId)),
    );

    for (const [rowId, added] of save.added) {
      const row = { ...added.row };
      for (const change of failedChanges) {
        if (change.rowId === rowId) row[change.columnId] = change.previousValue;
      }
      const dataRow = getRow(data, rowId);
      const saved = createSavedRow(!!dataRow, save.view);
      if (dataRow) {
        for (const columnId in row) {
          if (getIsSameCellValue(dataRow[columnId], row[columnId])) continue;
          saved.values.set(columnId, {
            value: row[columnId],
            replaced: [dataRow[columnId]],
          });
        }
      } else {
        saved.added = { ...added, row };
      }
      savedRows.delete(rowId);
      if (saved.added || saved.values.size > 0) savedRows.set(rowId, saved);
    }

    for (const [key, change] of save.changes) {
      if (failedKeys.has(key)) continue;
      const { rowId, columnId, previousValue, newValue } = change;
      const row = getRow(data, rowId);
      const rowWhenSent = getRow(save.dataWhenSent, rowId);
      const saved = savedRows.get(rowId) ?? createSavedRow(!!row, save.view);
      const replaced = [
        ...(saved.values.get(columnId)?.replaced ?? []),
        previousValue,
        ...(rowWhenSent ? [rowWhenSent[columnId]] : []),
      ].filter((value) => !getIsSameCellValue(value, newValue));
      if (!row || getIncludes(replaced, row[columnId])) {
        saved.values.set(columnId, { value: newValue, replaced });
      } else {
        saved.values.delete(columnId);
      }
      if (saved.values.size > 0 || saved.added) savedRows.set(rowId, saved);
    }

    for (const rowId of save.removed.keys()) {
      const isInData = !!getRow(data, rowId);
      const wasInData = isInData || !!getRow(save.dataWhenSent, rowId);
      if (isInData || !wasInData) {
        savedRows.set(rowId, {
          ...createSavedRow(wasInData, save.view),
          added: savedRows.get(rowId)?.added ?? null,
          isRemoved: true,
        });
      } else {
        savedRows.delete(rowId);
      }
    }
  }

  function revertLaterChanges(failed: CellChange, laterSaves: QueuedSave[]) {
    const { rowId, columnId } = failed;
    const key = getCellKey(rowId, columnId);
    let previousValue = failed.previousValue;
    let last: { value: unknown } | null = null;
    for (const { reason, changes, added, removed } of laterSaves) {
      const removedRow = removed.get(rowId);
      if (removedRow) removedRow.row = getRevertedRow(removedRow.row, failed);
      const addedRow = added.get(rowId);
      if (addedRow) {
        addedRow.row = getRevertedRow(addedRow.row, failed) as RowValues;
        last = { value: addedRow.row[columnId] };
      }

      const change = changes.get(key);
      if (!change) continue;
      const isBackToFailed =
        (reason === "undo" || reason === "redo") &&
        Object.is(change.newValue, failed.newValue);
      const newValue = isBackToFailed ? failed.previousValue : change.newValue;
      if (Object.is(previousValue, newValue)) changes.delete(key);
      else changes.set(key, { ...change, previousValue, newValue });
      previousValue = newValue;
      last = { value: newValue };
    }
    return last;
  }

  function onUnsaved(unsaved: UnsavedChanges) {
    const { save, isRejected, error, cellErrors, failedChanges } = unsaved;

    runWithReason(table, "save-failed", () => {
      updateCells(
        table,
        unsaved.restoredCells.map((cell) => {
          const change = save.changes.get(
            getCellKey(cell.rowId, cell.columnId),
          );
          const isAppCopyUnsaved =
            change &&
            table.options.onDataChange &&
            getIsSameCellValue(cell.value, change.newValue);
          return isAppCopyUnsaved
            ? { ...cell, value: change.previousValue }
            : cell;
        }),
        { history: false },
      );
      applyRowChanges(
        table,
        store,
        getMissingRows(table, store, unsaved.restoredRows),
        unsaved.removedRowIds,
        { history: false },
      );
    });
    revertHistory(table, store, unsaved);
    flagPasteCellErrors(table, cellErrors, new Set());
    if (cellErrors.length > 0) store.savesConnection?.onRefuse(cellErrors);
    if (!isRejected) return;

    for (const { changes } of failedSaves) {
      for (const { rowId, columnId } of failedChanges) {
        changes.delete(getCellKey(rowId, columnId));
      }
    }
    failedSaves.push(save);
    const count = failedSaves.reduce(
      (sum, { changes, added, removed }) =>
        sum + changes.size + added.size + removed.size,
      0,
    );
    if (count === 0) return;
    store.savesConnection?.onFail({
      count,
      error,
      retry: () => retry(),
      dismiss: () => {
        failedSaves = [];
      },
    });
  }

  function retry() {
    const retriedSaves = failedSaves;
    failedSaves = [];
    let count = 0;
    for (const save of retriedSaves) {
      const releaseSaves = holdSaves(table);
      try {
        count += runWithReason(table, save.reason, () =>
          retrySave(table, store, save, save.view === view),
        );
      } finally {
        releaseSaves();
      }
    }
    return count;
  }

  function leaveFailedRows({ added }: Save) {
    const rowId = table.getFocusedCell()?.row.id;
    if (rowId === undefined || !added.has(rowId)) return;
    const { activeElement } = document;
    if (
      activeElement instanceof HTMLElement &&
      (table.getEditingCell() ||
        activeElement.closest<HTMLElement>("[data-row-id]")?.dataset.rowId ===
          rowId)
    ) {
      activeElement.blur();
    }
    table.stopEditing();
    commitCellUpdates(table, store);
    // Focus would move to a neighbor, where text still being typed would replace its value.
    table.resetCellSelection(true);
  }

  return { add, hold, release, getData, setData };
}

function getRevertedRow(
  row: RowData,
  { columnId, previousValue, newValue }: CellChange,
): RowData {
  return Object.is((row as RowValues)[columnId], newValue)
    ? { ...(row as RowValues), [columnId]: previousValue }
    : row;
}

function getRowWithValues(row: RowValues, values: RowValues) {
  const isChanged = Object.keys(values).some(
    (columnId) => !Object.is(row[columnId], values[columnId]),
  );
  return isChanged ? { ...row, ...values } : row;
}

function createView(): View {
  return { data: [], rowIds: new Set(), addedRowIds: new Set() };
}

function createSavedRow(wasInData: boolean, view: View): SavedRow {
  return {
    values: new Map(),
    added: null,
    isRemoved: false,
    wasInData,
    view,
  };
}

function getIncludes(values: unknown[], value: unknown) {
  return values.some((item) => getIsSameCellValue(item, value));
}

function getHasSharedRow(a: Set<string>, b: Set<string>) {
  const [smaller, larger] = a.size < b.size ? [a, b] : [b, a];
  for (const rowId of smaller) if (larger.has(rowId)) return true;
  return false;
}

function getIsEmpty({ changes, added, removed }: Save) {
  return changes.size === 0 && added.size === 0 && removed.size === 0;
}

function mergeSave(target: Save, next: Save) {
  for (const [key, change] of next.changes) {
    const added = target.added.get(change.rowId);
    const existing = target.changes.get(key);
    if (added) {
      added.row = { ...added.row, [change.columnId]: change.newValue };
    } else if (!existing) {
      target.changes.set(key, change);
    } else if (Object.is(existing.previousValue, change.newValue)) {
      target.changes.delete(key);
    } else {
      target.changes.set(key, { ...existing, newValue: change.newValue });
    }
  }
  for (const [rowId, added] of next.added) target.added.set(rowId, added);
  for (const [rowId, removed] of next.removed) {
    if (!target.added.delete(rowId)) target.removed.set(rowId, removed);
  }
  for (const entry of next.entries) target.entries.add(entry);
}

function createSave(
  table: DataGridInstance,
  {
    reason,
    changes,
    addedRows,
    removedRows,
    nextData,
    entry,
    saveChanges,
  }: RecordedSave,
): Save {
  return {
    reason,
    changes: new Map(
      changes.map((change) => [
        getCellKey(change.rowId, change.columnId),
        change,
      ]),
    ),
    added: new Map(
      addedRows.map(({ row, index }) => {
        const createdRow = row as RowValues;
        const previousRow = nextData[index - 1];
        return [
          table.getRowId(row, index),
          {
            row: createdRow,
            createdRow,
            afterRowId:
              previousRow === undefined
                ? null
                : table.getRowId(previousRow, index - 1),
          },
        ];
      }),
    ),
    removed: new Map(
      removedRows.map(({ row, index }) => [
        table.getRowId(row, index),
        { row, index },
      ]),
    ),
    entries: new Set(entry ? [entry] : []),
    saveChanges,
  };
}

function getMissingRows(
  table: DataGridInstance,
  store: CellUpdateStore,
  rows: IndexedRow[],
) {
  const data = getCurrentData(table, store);
  return rows.filter(
    ({ row, index }) =>
      getDataIndex(table, data, table.getRowId(row, index)) === -1,
  );
}

function revertHistory(
  table: DataGridInstance,
  store: CellUpdateStore,
  {
    save,
    isRejected,
    failedChanges,
    removedRowIds,
    queuedEntries,
  }: UnsavedChanges,
) {
  const isHistory = getIsHistoryReason(save.reason);
  if (isHistory && !isRejected) return;

  const removedRowIdSet = new Set(removedRowIds);
  const failedByKey = new Map(
    failedChanges.map((change) => [
      getCellKey(change.rowId, change.columnId),
      change,
    ]),
  );
  if (isHistory) returnHistoryEntries(store, save, failedByKey);
  const nextKeys = new Set<string>();
  let isAfterSave = false;
  const currentEntries = new Set([...store.undoStack, ...store.redoStack]);
  const entries = [...new Set([...currentEntries, ...queuedEntries])].sort(
    (a, b) => a.timestamp - b.timestamp,
  );
  for (const entry of entries) {
    const isSaved = save.entries.has(entry);
    isAfterSave ||= isSaved;
    if (!isAfterSave || (isHistory && isSaved)) continue;

    for (const removedRow of entry.removedRows) {
      const rowId = table.getRowId(removedRow.row, removedRow.index);
      for (const failed of failedChanges) {
        if (failed.rowId !== rowId) continue;
        removedRow.row = getRevertedRow(removedRow.row, failed);
      }
    }
    if (!isHistory) {
      const getIsKept = ({ row, index }: IndexedRow) => {
        const rowId = table.getRowId(row, index);
        return (
          !removedRowIdSet.has(rowId) &&
          !(isRejected && isSaved && save.removed.has(rowId))
        );
      };
      entry.addedRows = entry.addedRows.filter(getIsKept);
      entry.removedRows = entry.removedRows.filter(getIsKept);
    }
    if (!currentEntries.has(entry)) continue;
    entry.changes = entry.changes.flatMap((change) => {
      if (removedRowIdSet.has(change.rowId)) return [];
      const key = getCellKey(change.rowId, change.columnId);
      const failed = failedByKey.get(key);
      if (!failed) return [change];

      let { previousValue, newValue } = change;
      if (isSaved) {
        if (Object.is(newValue, failed.newValue)) {
          newValue = failed.previousValue;
        }
      } else if (!nextKeys.has(key)) {
        nextKeys.add(key);
        if (Object.is(previousValue, failed.newValue)) {
          previousValue = failed.previousValue;
        }
      }
      return Object.is(previousValue, newValue)
        ? []
        : [{ ...change, previousValue, newValue }];
    });
  }

  store.undoStack = store.undoStack.filter(getIsLeft);
  store.redoStack = store.redoStack.filter(getIsLeft);
  store.isHistorySealed = true;
  setUndoRedoState(table, store);
}

function getIsLeft({ changes, addedRows, removedRows }: HistoryEntry) {
  return changes.length + addedRows.length + removedRows.length > 0;
}

function returnHistoryEntries(
  store: CellUpdateStore,
  { reason, entries }: Save,
  failedByKey: Map<string, CellChange>,
) {
  const isUndo = reason === "undo";
  const from = isUndo ? store.redoStack : store.undoStack;
  const to = isUndo ? store.undoStack : store.redoStack;
  for (const entry of entries) {
    const index = from.indexOf(entry);
    if (index !== -1) from.splice(index, 1);
    const nextIndex = to.findIndex(({ timestamp }) =>
      isUndo ? timestamp > entry.timestamp : timestamp < entry.timestamp,
    );
    to.splice(nextIndex === -1 ? to.length : nextIndex, 0, entry);
    entry.changes = entry.changes.map((change) => {
      const failed = failedByKey.get(getCellKey(change.rowId, change.columnId));
      if (!failed) return change;
      const { previousValue, newValue } = failed;
      return isUndo
        ? { ...change, previousValue: newValue, newValue: previousValue }
        : { ...change, previousValue, newValue };
    });
  }
}

function retrySave(
  table: DataGridInstance,
  store: CellUpdateStore,
  { reason, changes, added, removed, entries }: Save,
  isSameView: boolean,
) {
  if (getIsHistoryReason(reason)) {
    if (!isSameView) return 0;
    const stack = reason === "undo" ? store.undoStack : store.redoStack;
    const entry = stack.at(-1);
    return entry && entries.has(entry) ? undoOrRedo(table, reason) : 0;
  }

  const data = getCurrentData(table, store);
  let insertIndex = data.length;
  const inserts = getMissingRows(
    table,
    store,
    [...(isSameView ? added.values() : [])].map(({ row, afterRowId }) => {
      const index =
        afterRowId === null ? -1 : getDataIndex(table, data, afterRowId);
      if (afterRowId === null || index !== -1) insertIndex = index + 1;
      return { row, index: insertIndex };
    }),
  ).map(({ row, index }, offset) => ({ row, index: index + offset }));
  const removedRowIds = [...removed.keys()].filter(
    (rowId) => getDataIndex(table, data, rowId) !== -1,
  );
  const cells = [...changes.values()].filter(
    ({ rowId, columnId, previousValue }) => {
      const row = data[getDataIndex(table, data, rowId)] as
        | RowValues
        | undefined;
      return !!row && getIsSameCellValue(row[columnId], previousValue);
    },
  );

  applyRowChanges(table, store, inserts, removedRowIds);
  if (inserts.length > 0) {
    store.addedRowsEntry = store.undoStack.at(-1) ?? null;
  }
  updateCells(
    table,
    cells.map(({ rowId, columnId, newValue }) => ({
      rowId,
      columnId,
      value: newValue,
    })),
  );
  return inserts.length + removedRowIds.length + cells.length;
}
