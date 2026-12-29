import type { ColumnDef } from "@tanstack/react-table";

import { act, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type {
  AddRowsOptions,
  CellError,
  DataChangeReason,
  SaveDetails,
  SaveResult,
} from "@/lib/data-grid-types";

import { DataGrid as BaseDataGrid } from "@/registry/bases/base/components/data-grid/data-grid";
import { useDataGrid as useBaseDataGrid } from "@/registry/bases/base/hooks/use-data-grid";
import { DataGrid as RadixDataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import {
  type UseDataGridProps,
  useDataGrid as useRadixDataGrid,
} from "@/registry/bases/radix/hooks/use-data-grid";
import { DataGrid as UiSdkDataGrid } from "@/registry/bases/ui-sdk/components/data-grid/data-grid";
import { useDataGrid as useUiSdkDataGrid } from "@/registry/bases/ui-sdk/hooks/use-data-grid";

interface Skater {
  id: string;
  name: string;
  notes: string;
}

const skaters: Skater[] = [
  { id: "1", name: "Tony", notes: "" },
  { id: "2", name: "Nyjah", notes: "" },
  { id: "3", name: "Leticia", notes: "" },
];

const clipboard = { readText: vi.fn<() => Promise<string>>() };

const loading = vi.hoisted(() => ({ isOffline: false, count: 0 }));

vi.mock("@/lib/data-grid-saves", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/data-grid-saves")>();
  return {
    get createSaves() {
      loading.count++;
      if (loading.isOffline) throw new Error("Offline");
      return actual.createSaves;
    },
  };
});

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(() => 1),
    info: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

type Options = Partial<UseDataGridProps<Skater>>;

const columns: ColumnDef<DataGridFeatures, Skater>[] = [
  { id: "name", accessorKey: "name", meta: { variant: "text" } },
  { id: "notes", accessorKey: "notes", meta: { variant: "long-text" } },
];

const bases = [
  ["radix", RadixDataGrid, useRadixDataGrid],
  ["base", BaseDataGrid, useBaseDataGrid],
  ["ui-sdk", UiSdkDataGrid, useUiSdkDataGrid],
] as const;

describe.each(bases)("saveChanges (%s)", (_, DataGrid, useDataGrid) => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 800, 360),
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(800);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: clipboard,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("loads the save code only for grids that save", async () => {
    loading.count = 0;
    const grid = await renderGrid({ saveChanges: undefined });
    grid.edit("1", "Rodney");
    expect(grid.getTable().getIsSaving()).toBe(false);
    expect(loading.count).toBe(0);
    await renderGrid();
    expect(loading.count).toBe(1);
  });

  it("saves edits made before the save code loads", async () => {
    loading.isOffline = true;
    const grid = await renderGrid();
    expect(toast.error).not.toHaveBeenCalled();
    grid.edit("1", "Rodney");
    grid.edit("2", "Bob");
    await act(() => vi.dynamicImportSettled());
    expect(toast.error).toHaveBeenLastCalledWith(
      "Couldn't save 2 changes",
      expect.anything(),
    );
    expect(grid.getTable().getIsSaving()).toBe(true);
    grid.setData([...skaters]);
    expect(grid.getName("1")).toBe("Tony");

    loading.isOffline = false;
    grid.retry();
    await act(() => vi.dynamicImportSettled());
    expect([grid.getName("1"), grid.getName("2")]).toEqual(["Rodney", "Bob"]);
    expect(grid.saves).toHaveLength(2);
    await grid.resolve();
    await grid.resolve();
    expect(grid.getTable().getIsSaving()).toBe(false);
  });

  it("keeps failed deletes and new rows out of another page", async () => {
    const pageTwo = [{ id: "9", name: "Page 2", notes: "" }];
    const grid = await renderGrid();
    act(() => grid.getTable().deleteRows(["1"]));
    act(
      () => void grid.getTable().addRows([{ id: "4", name: "Bob", notes: "" }]),
    );
    grid.setData(pageTwo);
    await grid.reject();
    await grid.reject();
    expect(grid.getRowIds()).toEqual(["9"]);
    grid.retry();
    expect(grid.getRowIds()).toEqual(["9"]);
    expect(grid.saves).toHaveLength(0);
    expect(toast.info).toHaveBeenCalledOnce();
  });

  it("keeps saves that waited on the page they were made on", async () => {
    const pageTwo = [
      { id: "4", name: "Bob", notes: "" },
      { id: "9", name: "Page 2", notes: "" },
    ];
    const add = (id: string) =>
      act(() => void grid.getTable().addRows([{ id, name: "Bob", notes: "" }]));
    const grid = await renderGrid();
    add("4");
    add("5");
    grid.edit("1", "Rodney");
    act(() => grid.getTable().deleteRows(["1"]));
    grid.setData(pageTwo);
    await grid.resolve();
    await grid.resolve();
    grid.setData([...pageTwo]);
    expect(grid.getRowIds()).toEqual(["4", "9"]);
    await grid.reject();
    await grid.reject();
    expect(grid.getRowIds()).toEqual(["4", "9"]);
    grid.retry();
    expect(grid.getRowIds()).toEqual(["4", "9"]);
    expect(grid.saves).toHaveLength(0);
    grid.setData([...skaters]);
    expect(grid.getName("1")).toBe("Rodney");
  });

  it("doesn't retry an undo on another page", async () => {
    const grid = await renderGrid();
    act(() => grid.getTable().deleteRows(["1"]));
    await grid.resolve();
    act(() => void grid.getTable().undo());
    grid.setData([{ id: "9", name: "Page 2", notes: "" }]);
    await grid.reject();
    grid.retry();
    expect(grid.getRowIds()).toEqual(["9"]);
  });

  it("keeps a row added before the first rows load", async () => {
    const grid = await renderGrid({}, []);
    act(
      () => void grid.getTable().addRows([{ id: "4", name: "Bob", notes: "" }]),
    );
    grid.setData(skaters);
    expect(grid.getRowIds()).toEqual(["4", "1", "2", "3"]);
    await grid.reject();
    expect(grid.getRowIds()).toEqual(["1", "2", "3"]);
    grid.retry();
    expect(grid.getRowIds()).toEqual(["4", "1", "2", "3"]);
  });

  it("keeps a waiting new row when an emptied table gets rows again", async () => {
    const [tony] = skaters;
    const add = (id: string) =>
      act(() => void grid.getTable().addRows([{ id, name: "Bob", notes: "" }]));
    const grid = await renderGrid({}, tony ? [tony] : []);
    act(() => grid.getTable().deleteRows(["1"]));
    await grid.resolve();
    grid.setData([]);
    add("4");
    add("5");
    await grid.resolve();
    grid.setData([{ id: "4", name: "Bob", notes: "" }]);
    expect(grid.getRowIds()).toEqual(["4", "5"]);
    await grid.reject();
    grid.retry();
    expect(grid.getRowIds()).toEqual(["4", "5"]);
  });

  it("keeps a new row through several filters", async () => {
    const other = { id: "9", name: "Page 2", notes: "" };
    const grid = await renderGrid();
    act(
      () => void grid.getTable().addRows([{ id: "4", name: "Bob", notes: "" }]),
    );
    for (const id of ["1", "2"]) {
      grid.setData(skaters.filter((skater) => skater.id === id));
      expect(grid.getRowIds()).toEqual([id, "4"]);
    }
    grid.setData([other]);
    expect(grid.getRowIds()).toEqual(["9"]);
    grid.edit("9", "Rodney");
    grid.setData([...skaters, other]);
    expect(grid.getRowIds()).toContain("4");
    await grid.reject();
    grid.retry();
    expect(grid.getRowIds()).toContain("4");
  });

  it.each([[[]], [skaters.slice(0, 1)]])(
    "keeps failed new rows of an empty table the app keeps (%#)",
    async (initialData) => {
      let reported: Skater[] = [];
      const grid = await renderGrid(
        {
          onDataChange: (data) => {
            reported = data;
            grid.setData(data);
          },
        },
        initialData,
      );
      if (initialData.length > 0) {
        act(() => grid.getTable().deleteRows(["1"]));
      }
      for (const id of ["4", "5", "6"]) {
        act(
          () => void grid.getTable().addRows([{ id, name: "Bob", notes: "" }]),
        );
      }
      expect(reported.map(({ id }) => id)).toEqual(["4", "5", "6"]);
      if (initialData.length > 0) await grid.resolve();
      await grid.reject();
      await grid.resolve();
      grid.setData([{ id: "5", name: "Bob", notes: "" }]);
      expect(grid.getRowIds()).toEqual(["5", "6"]);
      grid.retry();
      expect(grid.getRowIds()).toHaveLength(3);
      expect(grid.getRowIds()).toContain("4");
    },
  );

  it.each([false, true])(
    "keeps a page the app emptied out of the next page (new row: %s)",
    async (hasNewRow) => {
      const grid = await renderGrid({
        onDataChange: (data) => grid.setData(data),
      });
      act(() => grid.getTable().deleteRows(["1", "2", "3"]));
      if (hasNewRow) {
        act(
          () =>
            void grid.getTable().addRows([{ id: "4", name: "Bob", notes: "" }]),
        );
      }
      grid.setData([{ id: "9", name: "Page 2", notes: "" }]);
      await grid.reject();
      if (hasNewRow) await grid.reject();
      expect(grid.getRowIds()).toEqual(["9"]);
      grid.retry();
      expect(grid.getRowIds()).toEqual(["9"]);
      expect(grid.saves).toHaveLength(0);
    },
  );

  it("brings a failed delete back on a page kept by the app", async () => {
    let reported: Skater[] = [];
    const grid = await renderGrid({
      onDataChange: (data) => {
        reported = data;
      },
    });
    act(() => grid.getTable().deleteRows(["1"]));
    const pageOne = reported;
    grid.setData(pageOne);
    grid.setData([{ id: "9", name: "Page 2", notes: "" }]);
    grid.setData(pageOne);
    await grid.reject();
    expect(reported.map(({ id }) => id)).toEqual(["1", "2", "3"]);
  });

  it("sends a waiting edit through the function it was made with", async () => {
    const sent: string[] = [];
    const resolvers: (() => void)[] = [];
    const getSave = (project: string) => () =>
      new Promise<void>((resolve) => {
        sent.push(project);
        resolvers.push(resolve);
      });
    const options: Options = { saveChanges: getSave("A") };
    const grid = await renderGrid(options);
    grid.edit("1", "Rodney");
    grid.edit("1", "Bob");
    options.saveChanges = getSave("B");
    grid.setData([...skaters]);
    await act(async () => resolvers.shift()?.());
    expect(sent).toEqual(["A", "A"]);
    grid.edit("2", "Bob");
    expect(sent).toEqual(["A", "A", "B"]);
  });

  it("doesn't send a failed long text again on Escape", async () => {
    const grid = await renderGrid();
    grid.edit("1", "tall", "notes");
    act(() => grid.getCell("1", "notes")?.startEditing());
    const input = await screen.findByRole("textbox");
    await grid.reject();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(grid.getTable().getEditingCell()).toBeNull();
    expect(grid.getTable().getRow("1").original.notes).toBe("");
    expect(grid.saves).toHaveLength(0);
  });

  it("leaves focus in another input when a new row fails", async () => {
    const grid = await renderGrid();
    act(() => {
      grid.getTable().addRows([{ id: "4", name: "", notes: "" }]);
    });
    act(() => grid.getTable().setFocusedCell("4", "name"));
    const input = document.body.appendChild(document.createElement("input"));
    act(() => input.focus());
    await grid.reject();
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it("treats a result without errors as saved", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    await grid.resolveWith({ ok: true });
    expect(grid.getTable().getIsSaving()).toBe(false);
    expect(grid.getName("1")).toBe("Rodney");
  });

  it("doesn't carry a saved new row over to another page", async () => {
    const grid = await renderGrid();
    act(
      () => void grid.getTable().addRows([{ id: "4", name: "Bob", notes: "" }]),
    );
    await grid.resolve();
    grid.setData([...skaters]);
    expect(grid.getRowIds()).toEqual(["1", "2", "3", "4"]);
    grid.setData([{ id: "9", name: "Page 2", notes: "" }]);
    expect(grid.getRowIds()).toEqual(["9"]);
  });

  it("doesn't mark a cell fixed before its refusal arrived", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodny");
    grid.edit("1", "Rodney");
    await grid.resolve([{ rowId: "1", columnId: "name", message: "Typo" }]);
    expect(grid.getName("1")).toBe("Rodney");
    expect(grid.getTable().getCellErrors()).toEqual([]);
    expect(grid.saves).toHaveLength(1);
  });

  it("needs getRowId", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(renderGrid({ getRowId: undefined })).rejects.toThrow(
      "getRowId",
    );
  });

  it("shows an edit at once and keeps it when old data arrives", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    expect(grid.getName("1")).toBe("Rodney");
    expect(grid.saves[0]?.details).toMatchObject({
      reason: "edit",
      changes: [
        {
          rowId: "1",
          columnId: "name",
          previousValue: "Tony",
          newValue: "Rodney",
        },
      ],
    });

    grid.setData(skaters.map((skater) => ({ ...skater })));
    expect(grid.getName("1")).toBe("Rodney");
    await grid.resolve();
    grid.setData(skaters.map((skater) => ({ ...skater })));
    expect(grid.getName("1")).toBe("Rodney");

    grid.setData([{ id: "1", name: "Rodney M.", notes: "" }]);
    expect(grid.getName("1")).toBe("Rodney M.");
  });

  it("reports whether it is saving", async () => {
    const grid = await renderGrid();
    expect(grid.getTable().getIsSaving()).toBe(false);
    grid.edit("1", "Rodney");
    expect(grid.getTable().getIsSaving()).toBe(true);
    expect(screen.getByRole("status", { name: "Save" }).textContent).toBe(
      "Saving",
    );
    grid.setData([{ id: "1", name: "Rodney", notes: "" }]);
    await grid.resolve();
    expect(screen.getByRole("status", { name: "Save" }).textContent).toBe(
      "Saved",
    );
    expect(grid.getTable().getIsSaving()).toBe(false);
  });

  it("saves one row at a time and joins the edits that wait", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    grid.edit("2", "Bob");
    grid.edit("1", "tall", "notes");
    grid.edit("1", "Rodney M.");
    expect(grid.saves).toHaveLength(2);

    await grid.resolve();
    expect(grid.saves).toHaveLength(2);
    expect(grid.saves[1]?.details.changes).toEqual([
      { rowId: "1", columnId: "notes", previousValue: "", newValue: "tall" },
      {
        rowId: "1",
        columnId: "name",
        previousValue: "Rodney",
        newValue: "Rodney M.",
      },
    ]);
  });

  it("keeps a waiting edit over someone else's change it replaced", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    grid.edit("1", "tall", "notes");
    const theirs = [{ id: "1", name: "Rodney", notes: "theirs" }];
    grid.setData(theirs);
    await grid.resolve();
    await grid.resolve();
    grid.setData([...theirs]);
    expect(grid.getTable().getRow("1").original.notes).toBe("tall");
  });

  it("puts a refused cell back with its message and keeps the rest", async () => {
    const grid = await renderGrid();
    act(() =>
      grid.getTable().updateCells([
        { rowId: "1", columnId: "name", value: "Rodney" },
        { rowId: "2", columnId: "name", value: "Bob" },
      ]),
    );
    await grid.resolve([{ rowId: "2", columnId: "name", message: "Taken" }]);
    expect(grid.getName("1")).toBe("Rodney");
    expect(grid.getName("2")).toBe("Nyjah");
    expect(grid.getTable().getCellErrors()).toEqual([
      { rowId: "2", columnId: "name", message: "Taken" },
    ]);
    await screen.findByText("Couldn't save the cell: Taken");
    expect(toast.error).not.toHaveBeenCalled();

    act(() => void grid.getTable().undo());
    expect(grid.saves[0]?.details).toMatchObject({
      reason: "undo",
      changes: [{ rowId: "1", newValue: "Tony" }],
    });
  });

  it("puts a failed edit back, says why once, and retries it", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    grid.edit("2", "Bob");
    await grid.reject();
    await grid.reject();
    expect([grid.getName("1"), grid.getName("2")]).toEqual(["Tony", "Nyjah"]);
    expect(toast.error).toHaveBeenLastCalledWith(
      "Couldn't save 2 changes",
      expect.objectContaining({ id: 1, description: "Offline" }),
    );
    expect(grid.getTable().getCanUndo()).toBe(false);

    grid.retry();
    expect([grid.getName("1"), grid.getName("2")]).toEqual(["Rodney", "Bob"]);
    expect(grid.saves.map(({ details }) => details.reason)).toEqual([
      "edit",
      "edit",
    ]);
    await grid.resolve();
    await grid.resolve();
    expect(grid.getTable().getCanUndo()).toBe(true);
  });

  it("keeps a newer edit when an older one fails", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    grid.edit("1", "Bob");
    await grid.reject();
    expect(grid.getName("1")).toBe("Bob");
    expect(toast.error).not.toHaveBeenCalled();
    expect(grid.saves[0]?.details.changes).toMatchObject([
      { previousValue: "Tony", newValue: "Bob" },
    ]);
  });

  it("doesn't retry over a cell changed since", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    await grid.reject();
    grid.setData([{ id: "1", name: "Someone", notes: "" }]);
    grid.retry();
    expect(grid.getName("1")).toBe("Someone");
    expect(grid.saves).toHaveLength(0);
    expect(toast.info).toHaveBeenCalledOnce();
  });

  it("sends a 500-cell paste with its new rows as one save", async () => {
    let nextId = 4;
    const onDataChange = vi.fn();
    const grid = await renderGrid({
      enablePaste: true,
      onDataChange,
      createRow: () => ({ id: String(nextId++), name: "", notes: "" }),
    });
    act(() => grid.getTable().setFocusedCell("1", "name"));
    clipboard.readText.mockResolvedValue(
      Array.from({ length: 250 }, (_, index) => `n${index}\tx`).join("\n"),
    );
    await act(() => grid.getTable().pasteCells({ expandRows: true }));
    expect(grid.getRowIds().length).toBe(250);
    expect(grid.saves).toHaveLength(1);
    const { details } = grid.saves[0] ?? {};
    expect(details?.reason).toBe("paste");
    expect(details?.changes).toHaveLength(6);
    expect(details?.addedRows).toHaveLength(247);
    expect(details?.addedRows.at(-1)).toMatchObject({ name: "n249" });

    await grid.reject();
    expect(grid.getRowIds().length).toBe(3);
    expect(grid.getName("1")).toBe("Tony");
    grid.retry();
    expect(grid.saves).toHaveLength(1);
    expect(grid.getRowIds().length).toBe(250);
    expect(grid.getName("250")).toBe("n249");
    await grid.resolve();
    expect(grid.getTable().getIsSaving()).toBe(false);
  });

  it("takes a failed new row away with its edits and retries both", async () => {
    const grid = await renderGrid();
    act(() => void grid.getTable().addRows([{ id: "4", name: "", notes: "" }]));
    grid.edit("4", "Bob");
    await grid.reject();
    expect(grid.getRowIds().length).toBe(3);
    grid.retry();
    expect(grid.getName("4")).toBe("Bob");
    expect(grid.saves[0]?.details.addedRows).toMatchObject([
      { id: "4", name: "Bob" },
    ]);
  });

  it("keeps open text with a new row that fails to save", async () => {
    const grid = await renderGrid();
    act(() => void grid.getTable().addRows([{ id: "4", name: "", notes: "" }]));
    act(() => grid.getCell("4", "notes")?.startEditing());
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "half" } });
    await grid.reject();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(grid.getTable().getEditingCell()).toBeNull();
    expect(grid.getTable().getFocusedCell()).toBeUndefined();
    grid.retry();
    expect(grid.getTable().getRow("4").original.notes).toBe("half");
    expect(grid.saves[0]?.details.addedRows).toMatchObject([{ notes: "half" }]);
  });

  it("says which row each new row comes after", async () => {
    const grid = await renderGrid();
    const add = (id: string, options: AddRowsOptions, count = 1) =>
      act(() => {
        const rows = Array.from({ length: count }, (_, index) => ({
          id: id + "abc".slice(index, index + 1),
          name: "",
          notes: "",
        }));
        grid.getTable().addRows(rows, options);
      });
    const getPositions = () =>
      grid.saves.map(({ details }) =>
        details.addedRowPositions.map(
          ({ rowId, afterRowId }) => `${afterRowId}>${rowId}`,
        ),
      );
    add("4", { afterRowId: "1" }, 3);
    add("5", { beforeRowId: "1" });
    add("6", { afterRowId: "4b" });
    expect(getPositions()).toEqual([["1>4a", "4a>4b", "4b>4c"], ["null>5a"]]);
    await grid.reject();
    expect(getPositions()).toEqual([["null>5a"], ["1>6a"]]);
    grid.retry();
    await grid.resolve();
    await grid.resolve();
    expect(getPositions()).toEqual([["1>4a", "4a>4b", "4b>4c"]]);
    expect(grid.getRowIds()).toEqual([
      "5a",
      "1",
      "4a",
      "4b",
      "4c",
      "6a",
      "2",
      "3",
    ]);
  });

  it("saves rows added at the same place in order", async () => {
    const grid = await renderGrid();
    const add = (id: string) =>
      act(
        () =>
          void grid
            .getTable()
            .addRows([{ id, name: "", notes: "" }], { afterRowId: "1" }),
      );
    add("4");
    add("5");
    expect(grid.saves).toHaveLength(1);
    await grid.resolve();
    expect(grid.saves).toHaveLength(1);
    await grid.resolve();
    act(() => grid.getTable().deleteRows(["4"]));
    await grid.resolve();
    add("4");
    grid.setData([...skaters]);
    expect(grid.getRowIds()).toEqual(["1", "4", "5", "2", "3"]);
  });

  it("deletes a row only once a new row after it is saved", async () => {
    const grid = await renderGrid();
    act(() => {
      grid
        .getTable()
        .addRows([{ id: "4", name: "", notes: "" }], { afterRowId: "1" });
      grid.getTable().deleteRows(["1"]);
    });
    expect(grid.saves).toHaveLength(1);
    await grid.resolve();
    expect(grid.saves[0]?.details.removedRows).toMatchObject([{ id: "1" }]);
    expect(grid.getRowIds()).toEqual(["4", "2", "3"]);
  });

  it("brings a row back when deleting it fails", async () => {
    const grid = await renderGrid();
    act(() => grid.getTable().deleteRows(["2"]));
    grid.setData([...skaters]);
    expect(grid.getRowIds().length).toBe(2);
    await grid.reject();
    expect(grid.getRowIds()).toEqual(["1", "2", "3"]);
  });

  it("waits to save an undo until the edit it undoes is saved", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    act(() => void grid.getTable().undo());
    expect(grid.getName("1")).toBe("Tony");
    expect(grid.saves).toHaveLength(1);
    await grid.resolve();
    expect(grid.saves[0]?.details).toMatchObject({
      reason: "undo",
      changes: [{ previousValue: "Rodney", newValue: "Tony" }],
    });
  });

  it("drops an undo when the edit it undoes fails", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    act(() => void grid.getTable().undo());
    await grid.reject();
    expect(grid.getName("1")).toBe("Tony");
    expect(grid.saves).toHaveLength(0);
    expect(grid.getTable().getCanUndo()).toBe(false);
    expect(grid.getTable().getCanRedo()).toBe(false);
  });

  it("puts back a failed undo so it can be undone again", async () => {
    const grid = await renderGrid();
    grid.edit("1", "Rodney");
    await grid.resolve();
    act(() => void grid.getTable().undo());
    await grid.reject();
    expect(grid.getName("1")).toBe("Rodney");
    expect(grid.getTable().getCanUndo()).toBe(true);
    expect(grid.getTable().getCanRedo()).toBe(false);
  });

  it("doesn't save changes that undo doesn't record", async () => {
    const grid = await renderGrid();
    act(() =>
      grid
        .getTable()
        .updateCells([{ rowId: "1", columnId: "name", value: "Live" }], {
          history: false,
        }),
    );
    expect(grid.getName("1")).toBe("Live");
    expect(grid.saves).toHaveLength(0);
  });

  it("tells an app with its own state about a failed save", async () => {
    const reasons: DataChangeReason[] = [];
    const onDataChange = vi.fn((_data, { reason }) => reasons.push(reason));
    const grid = await renderGrid({ onDataChange });
    grid.edit("1", "Rodney");
    await grid.reject();
    expect(reasons).toEqual(["edit", "save-failed"]);
    expect(onDataChange.mock.lastCall?.[0]).toEqual(skaters);
  });

  it("keeps typed text when a save for the same cell settles", async () => {
    const grid = await renderGrid();
    grid.edit("1", "tall", "notes");
    act(() => grid.getCell("1", "notes")?.startEditing());
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "taller" } });
    await grid.reject();
    expect(screen.getByRole("textbox")).toHaveProperty("value", "taller");
  });

  async function renderGrid(options: Options = {}, initialData = skaters) {
    const saves: {
      details: SaveDetails<Skater>;
      resolve: (result: SaveResult | void) => void;
      reject: (error: Error) => void;
    }[] = [];
    const current: {
      grid?: ReturnType<typeof useRadixDataGrid<Skater>>;
      setData?: (data: Skater[]) => void;
    } = {};

    function Grid() {
      const [data, setData] = React.useState(initialData);
      const { onDataChange } = options;
      const grid = useDataGrid<Skater>({
        data,
        columns,
        getRowId: (row) => row.id,
        saveChanges: (details) =>
          new Promise<SaveResult | void>((resolve, reject) => {
            saves.push({ details, resolve, reject });
          }),
        ...options,
        ...(onDataChange && {
          onDataChange: (nextData, details) => {
            setData(nextData);
            onDataChange(nextData, details);
          },
        }),
      });
      React.useLayoutEffect(() => {
        Object.assign(current, { grid, setData });
      }, [grid]);
      const { table, ...props } = grid;
      return (
        <>
          <output aria-label="Save">
            {table.getIsSaving() ? "Saving" : "Saved"}
          </output>
          <DataGrid {...props} table={table} />
        </>
      );
    }
    render(<Grid />);
    await act(() => vi.dynamicImportSettled());
    const getTable = () => {
      if (!current.grid) throw new Error("The grid didn't render.");
      return current.grid.table;
    };

    const getCell = (rowId: string, columnId: string) =>
      getTable()
        .getRow(rowId)
        .getAllCells()
        .find((cell) => cell.column.id === columnId);

    return {
      saves,
      getTable,
      getCell,
      setData: (data: Skater[]) => act(() => current.setData?.(data)),
      getRowIds: () =>
        getTable()
          .getCoreRowModel()
          .rows.map(({ id }) => id),
      getName: (rowId: string) => getTable().getRow(rowId).original.name,
      edit: (rowId: string, value: string, columnId = "name") =>
        act(() => getCell(rowId, columnId)?.setValue(value)),
      resolve: (cellErrors?: CellError[]) =>
        act(async () => saves.shift()?.resolve(cellErrors && { cellErrors })),
      resolveWith: (result: object) =>
        act(async () => saves.shift()?.resolve(result)),
      reject: () =>
        act(async () => saves.shift()?.reject(new Error("Offline"))),
      retry: () =>
        act(() => {
          const action = vi.mocked(toast.error).mock.lastCall?.[1]?.action;
          if (action && typeof action === "object" && "onClick" in action) {
            action.onClick({} as React.MouseEvent<HTMLButtonElement>);
          }
        }),
    };
  }
});
