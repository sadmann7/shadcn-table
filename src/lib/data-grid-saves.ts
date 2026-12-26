import type { RowData } from "@tanstack/react-table";

import type {
  CellChange,
  CellError,
  CellUpdate,
  DataChangeDetails,
  DataChangeReason,
} from "@/lib/data-grid-types";

import { getCellKey, getIsSameCellValue } from "@/lib/data-grid-utils";

type RowValues = Record<string, unknown>;

export interface AddedRow {
  row: RowValues;
  createdRow: RowValues;
  afterRowId: string | null;
}

export interface RemovedRow {
  row: RowData;
  index: number;
}

export interface Save<TEntry> {
  reason: DataChangeReason;
  changes: Map<string, CellChange>;
  added: Map<string, AddedRow>;
  removed: Map<string, RemovedRow>;
  entries: Set<TEntry>;
}

interface QueuedSave<TEntry> extends Save<TEntry> {
  rowIds: Set<string>;
  isRunning: boolean;
  dataWhenSent: readonly RowData[];
}

interface SavedRow {
  values: Map<string, { value: unknown; replaced: unknown[] }>;
  added: AddedRow | null;
  isRemoved: boolean;
  wasInData: boolean;
  dataWhenSent: readonly RowData[];
}

export interface UnsavedChanges<TEntry> {
  save: Save<TEntry>;
  isRejected: boolean;
  error: unknown;
  cellErrors: CellError[];
  failedChanges: CellChange[];
  restoredCells: CellUpdate[];
  restoredRows: RemovedRow[];
  removedRowIds: string[];
  queuedEntries: TEntry[];
}

interface SaveQueueOptions<TEntry> {
  getRowId: (row: RowData, index: number) => string;
  saveChanges: (
    details: DataChangeDetails<RowData>,
  ) => Promise<CellError[] | void> | undefined;
  onUnsaved: (unsaved: UnsavedChanges<TEntry>) => void;
  onIsSavingChange: (isSaving: boolean) => void;
}

export type SaveQueue<TEntry> = ReturnType<typeof createSaveQueue<TEntry>>;

export function createSaveQueue<TEntry>({
  getRowId,
  saveChanges,
  onUnsaved,
  onIsSavingChange,
}: SaveQueueOptions<TEntry>) {
  let saves: QueuedSave<TEntry>[] = [];
  let data: readonly RowData[] = [];
  let heldSave: QueuedSave<TEntry> | null = null;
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
        rows.map((row, index) => [getRowId(row, index), row as RowValues]),
      );
      rowsByIdCache.set(rows, rowsById);
    }
    return rowsById.get(rowId);
  }

  function setData(nextData: readonly RowData[]) {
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

  // With no row in common, `data` shows another page or project.
  function getIsOtherView(from: readonly RowData[], to: readonly RowData[]) {
    if (from.length === 0 || to.length === 0) return false;
    return !to.some((row, index) => getRow(from, getRowId(row, index)));
  }

  function getData(base: readonly RowData[]) {
    if (saves.length === 0 && savedRows.size === 0) return base;

    const shownRows = new Map<
      string,
      { added?: AddedRow; values: RowValues; isRemoved: boolean }
    >();
    const getShown = (rowId: string) => {
      let shown = shownRows.get(rowId);
      if (!shown) {
        const saved = savedRows.get(rowId);
        const added =
          saved?.added && !getIsOtherView(saved.dataWhenSent, base)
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
    for (const { added, changes, removed, dataWhenSent } of saves) {
      const isOtherView = added.size > 0 && getIsOtherView(dataWhenSent, base);
      for (const [rowId, addedRow] of added) {
        shownRows.set(rowId, {
          added: isOtherView ? undefined : addedRow,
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
    const addedRows = new Map<string | null, [string, RowValues][]>();
    const placeRow = (rowId: string | null, row?: RowValues) => {
      if (rowId !== null && row)
        nextData.push(
          getRowWithValues(row, {
            ...getSavedValues(rowId, row),
            ...shownRows.get(rowId)?.values,
          }),
        );
      const followers = addedRows.get(rowId);
      addedRows.delete(rowId);
      for (const [id, follower] of followers ?? []) placeRow(id, follower);
    };
    for (const [rowId, { added, isRemoved }] of shownRows) {
      if (!added || isRemoved || getRow(base, rowId)) continue;
      const followers = addedRows.get(added.afterRowId) ?? [];
      followers.push([rowId, added.row]);
      addedRows.set(added.afterRowId, followers);
    }
    placeRow(null);
    for (const [index, row] of base.entries()) {
      const rowId = getRowId(row, index);
      if (shownRows.get(rowId)?.isRemoved) placeRow(rowId);
      else placeRow(rowId, row as RowValues);
    }
    for (const rowId of addedRows.keys()) placeRow(rowId);
    return nextData;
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

  function add(next: Save<TEntry>) {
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
      const save = { ...next, rowIds, isRunning: false, dataWhenSent: data };
      saves.push(save);
      if (holdCount > 0) heldSave = save;
    }
    sendNext();
  }

  function hold() {
    holdCount++;
    let isHeld = true;
    return () => {
      if (!isHeld) return;
      isHeld = false;
      holdCount--;
      if (holdCount > 0) return;
      heldSave = null;
      sendNext();
    };
  }

  function sendNext() {
    saves = saves.filter((save) => save.isRunning || !getIsEmpty(save));
    const busyRowIds = new Set<string>();
    for (const save of saves) {
      const isBlocked = getHasSharedRow(busyRowIds, save.rowIds);
      for (const rowId of save.rowIds) busyRowIds.add(rowId);
      if (save.isRunning || isBlocked || save === heldSave) continue;
      save.isRunning = true;
      save.dataWhenSent = data;
      void send(save);
    }
    onIsSavingChange(saves.length > 0);
  }

  async function send(save: QueuedSave<TEntry>) {
    let cellErrors: CellError[];
    try {
      const result = await saveChanges({
        reason: save.reason,
        changes: [...save.changes.values()],
        addedRows: [...save.added.values()].map(({ row }) => row),
        removedRows: [...save.removed.values()].map(({ row }) => row),
      });
      cellErrors = Array.isArray(result) ? result : [];
    } catch (error) {
      onSettle(save, { isRejected: true, error, cellErrors: [] });
      return;
    }
    onSettle(save, { isRejected: false, error: null, cellErrors });
  }

  function onSettle(
    save: QueuedSave<TEntry>,
    result: { isRejected: boolean; error: unknown; cellErrors: CellError[] },
  ) {
    const index = saves.indexOf(save);
    saves.splice(index, 1);
    const laterSaves = saves.slice(index);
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
    const restoredRows: RemovedRow[] = [];
    if (result.isRejected) {
      for (const rowId of save.added.keys()) {
        if (!saves.some(({ added }) => added.has(rowId))) {
          removedRowIds.push(rowId);
        }
      }
      for (const [rowId, removedRow] of save.removed) {
        if (saves.some(({ removed }) => removed.has(rowId))) continue;
        const row = getRow(data, rowId);
        restoredRows.push(
          row
            ? {
                ...removedRow,
                row: getRowWithValues(row, getSavedValues(rowId, row)),
              }
            : removedRow,
        );
      }
    }

    if (failedChanges.length > 0 || result.isRejected) {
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
    } else if (result.cellErrors.length > 0) {
      onUnsaved({
        ...result,
        cellErrors,
        save,
        failedChanges,
        restoredCells: [],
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

  function foldLaterSaves(
    { added, removed }: Save<TEntry>,
    laterSaves: QueuedSave<TEntry>[],
  ) {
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

  function keepSaved(save: QueuedSave<TEntry>, failedChanges: CellChange[]) {
    const failedKeys = new Set(
      failedChanges.map(({ rowId, columnId }) => getCellKey(rowId, columnId)),
    );

    for (const [rowId, added] of save.added) {
      const row = { ...added.row };
      for (const change of failedChanges) {
        if (change.rowId === rowId) row[change.columnId] = change.previousValue;
      }
      const dataRow = getRow(data, rowId);
      const saved = createSavedRow(!!dataRow, save.dataWhenSent);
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
      if (saved.added || saved.values.size > 0) savedRows.set(rowId, saved);
      else savedRows.delete(rowId);
    }

    for (const [key, change] of save.changes) {
      if (failedKeys.has(key)) continue;
      const { rowId, columnId, previousValue, newValue } = change;
      const row = getRow(data, rowId);
      const rowWhenSent = getRow(save.dataWhenSent, rowId);
      const saved =
        savedRows.get(rowId) ?? createSavedRow(!!row, save.dataWhenSent);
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
          ...createSavedRow(wasInData, save.dataWhenSent),
          isRemoved: true,
        });
      } else {
        savedRows.delete(rowId);
      }
    }
  }

  function revertLaterChanges(
    failed: CellChange,
    laterSaves: QueuedSave<TEntry>[],
  ) {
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

  return { add, hold, getData, setData };
}

export function getRevertedRow(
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

function createSavedRow(
  wasInData: boolean,
  dataWhenSent: readonly RowData[],
): SavedRow {
  return {
    values: new Map(),
    added: null,
    isRemoved: false,
    wasInData,
    dataWhenSent,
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

function getIsEmpty({ changes, added, removed }: Save<unknown>) {
  return changes.size === 0 && added.size === 0 && removed.size === 0;
}

function mergeSave<TEntry>(target: Save<TEntry>, next: Save<TEntry>) {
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
