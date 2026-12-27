import type { ColumnDef } from "@tanstack/react-table";

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { DataGrid as BaseDataGrid } from "@/registry/bases/base/components/data-grid/data-grid";
import { useDataGrid as useBaseDataGrid } from "@/registry/bases/base/hooks/use-data-grid";
import { DataGrid as RadixDataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { useDataGrid as useRadixDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";
import { DataGrid as UiSdkDataGrid } from "@/registry/bases/ui-sdk/components/data-grid/data-grid";
import { useDataGrid as useUiSdkDataGrid } from "@/registry/bases/ui-sdk/hooks/use-data-grid";

interface Skater {
  id: string;
  name: string;
}

const skaters: Skater[] = Array.from({ length: 100 }, (_, index) => ({
  id: String(index + 1),
  name: `Skater ${index + 1}`,
}));

const columns: ColumnDef<DataGridFeatures, Skater>[] = [
  {
    id: "name",
    accessorKey: "name",
    filterFn: (row, columnId, value) => row.getValue(columnId) !== value,
  },
  {
    id: "rank",
    accessorKey: "id",
    meta: {
      label: "Rank",
      editor: ({ onValueChange }) => (
        <button onClick={() => onValueChange("typed")}>Pick</button>
      ),
    },
  },
];

describe.each([
  ["radix", RadixDataGrid, useRadixDataGrid],
  ["base", BaseDataGrid, useBaseDataGrid],
  ["ui-sdk", UiSdkDataGrid, useUiSdkDataGrid],
])("rows changing in a %s grid", (_base, DataGrid, useDataGrid) => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const index = this.closest<HTMLElement>("[data-index]")?.dataset.index;
        return index === undefined
          ? new DOMRect(0, 0, 800, 360)
          : new DOMRect(0, Number(index) * 36, 800, 36);
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(800);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function renderGrid({ hasRowIds = true } = {}) {
    const onDataChange = vi.fn();
    const grid: {
      table?: ReturnType<typeof useDataGrid<Skater>>["table"];
      setData?: React.Dispatch<React.SetStateAction<Skater[]>>;
    } = {};

    function Grid() {
      const [data, setData] = React.useState(skaters);
      const dataGrid = useDataGrid({
        data,
        columns,
        onDataChange,
        ...(hasRowIds && { getRowId: (row: Skater) => row.id }),
      });
      Object.assign(grid, { table: dataGrid.table, setData });
      return (
        <>
          <button>Outside</button>
          <DataGrid {...dataGrid} />
        </>
      );
    }
    const { container } = render(<Grid />);
    const table = grid.table;
    if (!table) throw new Error("The grid didn't render");

    return {
      table,
      setData: (update: (data: Skater[]) => Skater[]) =>
        act(() => grid.setData?.(update)),
      edit: (rowId: string, columnId: string) =>
        act(() =>
          table.getRow(rowId).getAllCellsByColumnId()[columnId]?.startEditing(),
        ),
      focus: (rowId: string) => {
        act(() => screen.getByRole("grid").focus());
        act(() => table.setFocusedCell(rowId, "name"));
        expect(document.activeElement).toBe(
          container.querySelector(
            `[data-row-id="${rowId}"][data-column-id="name"]`,
          ),
        );
      },
      type: (rowId: string, text: string) => {
        act(() =>
          table.getRow(rowId).getAllCellsByColumnId().name?.startEditing(),
        );
        const editor = screen.getByRole("textbox");
        editor.textContent = text;
        fireEvent.input(editor);
        return editor;
      },
      press: (key: string) =>
        fireEvent.keyDown(document.activeElement ?? document.body, { key }),
      getChanges: () =>
        onDataChange.mock.calls.flatMap(([, details]) => details.changes),
      getFocusedRowId: () =>
        document.activeElement?.closest<HTMLElement>("[data-row-id]")?.dataset
          .rowId,
      getMountedRowCount: () =>
        container.querySelectorAll('[data-slot="data-grid-row"]').length,
      getRowElements: () =>
        new Map(
          Array.from(
            container.querySelectorAll<HTMLElement>(
              '[data-slot="data-grid-cell"][data-column-id="name"]',
            ),
            (cell) => [cell.dataset.rowId, cell],
          ),
        ),
      scrollTo: (top: number) => {
        const dataGrid = screen.getByRole("grid");
        act(() => {
          dataGrid.scrollTop = top;
          fireEvent.scroll(dataGrid);
        });
      },
    };
  }

  function moveRow(rowId: string, index: number) {
    return (data: Skater[]) => {
      const others = data.filter(({ id }) => id !== rowId);
      others.splice(index, 0, ...data.filter(({ id }) => id === rowId));
      return others;
    };
  }

  it.each([
    ["down", 7],
    ["up", 0],
    ["out of view", 90],
  ])("keeps typed text when its row moves %s", (_direction, index) => {
    const grid = renderGrid();
    const editor = grid.type("3", "typed");

    grid.setData(moveRow("3", index));

    expect(screen.getByRole("textbox")).toBe(editor);
    expect(editor.textContent).toBe("typed");
    expect(document.activeElement).toBe(editor);
    grid.press("Enter");
    expect(grid.getChanges()).toMatchObject([
      { rowId: "3", columnId: "name", newValue: "typed" },
    ]);
  });

  it("keeps each row mounted once as the focused row moves around", () => {
    const grid = renderGrid();
    const rowCount = grid.getMountedRowCount();
    grid.type("3", "typed");

    for (const index of [20, 1, 60, 5]) {
      grid.setData(moveRow("3", index));
      act(() => grid.table.setFocusedCell("2", "name"));
      act(() => grid.table.setFocusedCell("3", "name"));
    }

    expect(grid.getMountedRowCount()).toBe(rowCount);
  });

  it("keeps the first and last rows mounted at each end of the scroll", () => {
    const grid = renderGrid();

    for (const { id } of skaters) {
      act(() => grid.table.setFocusedCell(id, "name"));
      grid.scrollTo(3600 - 360);
      expect([...grid.getRowElements().keys()]).toEqual(
        expect.arrayContaining([id, "100"]),
      );
      grid.scrollTo(0);
      expect([...grid.getRowElements().keys()]).toEqual(
        expect.arrayContaining(["1", id]),
      );
    }
  });

  it.each([
    ["77", 90, 1],
    ["24", 10, -1],
  ])(
    "keeps every row's element as row %s scrolls next to the last window",
    (focusedRowId, firstRow, step) => {
      const grid = renderGrid();
      act(() => grid.table.setFocusedCell(focusedRowId, "name"));
      for (let index = 5; index > 0; index--) {
        grid.scrollTo((firstRow - step * index) * 36);
      }
      let elements = grid.getRowElements();

      for (let index = 0; index <= 10; index++) {
        grid.scrollTo((firstRow + step * Math.min(index, 10 - index)) * 36);
        const nextElements = grid.getRowElements();
        for (const [rowId, element] of nextElements) {
          expect(elements.get(rowId) ?? element).toBe(element);
        }
        elements = nextElements;
      }
    },
  );

  it.each([
    ["77", "85"],
    ["76", "85"],
    ["50", "85"],
  ])(
    "keeps the text being typed as focus moves from row %s to row %s",
    async (focusedRowId, editedRowId) => {
      const grid = renderGrid();
      act(() => grid.table.setFocusedCell(focusedRowId, "name"));
      for (let top = 3006; top <= 3222; top += 36) grid.scrollTo(top);
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
      const editor = grid.type(editedRowId, "typed");
      let elements = grid.getRowElements();

      for (const top of [3220, 3142]) {
        grid.scrollTo(top);
        const nextElements = grid.getRowElements();
        const remountedRows = [...nextElements].filter(
          ([rowId, element]) => (elements.get(rowId) ?? element) !== element,
        );
        expect(remountedRows.length).toBeLessThanOrEqual(1);
        elements = nextElements;
      }

      expect(screen.getByRole("textbox")).toBe(editor);
      expect(editor.textContent).toBe("typed");
    },
  );

  it("opens an editor after a scroll away from the focused row", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return new DOMRect(0, 0, this.dataset.pinned ? 100 : 800, 36);
      },
    );
    const grid = renderGrid();
    act(() => grid.table.getColumn("name")?.pin("start"));
    act(() => grid.table.setFocusedCell("1", "rank"));
    grid.scrollTo(1800);
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    act(() => grid.table.setFocusedCell("55", "rank"));

    grid.edit("55", "rank");

    fireEvent.click(screen.getByText("Pick"));
    expect(grid.table.getEditingCell()?.rowId).toBe("55");
  });

  it("keeps the text being typed when the grid gets a little shorter", () => {
    const observers = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      vi.fn(function (callback: (entries: unknown[]) => void) {
        const notify = () => callback([]);
        return {
          observe: () => observers.add(notify),
          unobserve: () => {},
          disconnect: () => observers.delete(notify),
        };
      }),
    );
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(361);
    const grid = renderGrid();
    for (let top = 1386; top <= 1458; top += 36) grid.scrollTo(top);
    const editor = grid.type("45", "typed");
    const elements = grid.getRowElements();

    height.mockReturnValue(360);
    act(() => {
      for (const notify of observers) notify();
    });

    expect(screen.getByRole("textbox")).toBe(editor);
    expect(editor.textContent).toBe("typed");
    expect(grid.getRowElements()).toEqual(elements);
  });

  it("moves on to the next row when the edited row is removed", () => {
    const grid = renderGrid();
    grid.type("3", "typed");

    grid.setData((data) => data.filter(({ id }) => id !== "3" && id !== "4"));

    expect(grid.table.getEditingCell()).toBeNull();
    expect(grid.getFocusedRowId()).toBe("5");
    expect(grid.getChanges()).toEqual([]);
    grid.press("ArrowDown");
    expect(grid.getFocusedRowId()).toBe("6");
  });

  it("moves back a row when the edited row was the last one", () => {
    const grid = renderGrid();
    grid.type("3", "typed");

    grid.setData((data) => data.slice(0, 2));

    expect(grid.getFocusedRowId()).toBe("2");
    grid.press("ArrowUp");
    expect(grid.getFocusedRowId()).toBe("1");
  });

  it("moves on when a filter hides the edited row", () => {
    const grid = renderGrid();
    grid.type("3", "typed");

    act(() => grid.table.setColumnFilters([{ id: "name", value: "Skater 3" }]));

    expect(grid.table.getEditingCell()).toBeNull();
    expect(grid.getFocusedRowId()).toBe("4");
  });

  it("drops a custom editor's draft when a filter hides its row", () => {
    const grid = renderGrid();
    grid.edit("3", "rank");
    fireEvent.click(screen.getByText("Pick"));

    act(() => grid.table.setColumnFilters([{ id: "name", value: "Skater 3" }]));

    expect(grid.table.getEditingCell()).toBeNull();
    expect(grid.getChanges()).toEqual([]);
  });

  it("opens an editor the other way when its row moves to the bottom", async () => {
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
      configurable: true,
      get: () => document.body,
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.matches("[data-grid-cell-editor]") ? 100 : 360;
      },
    );
    const grid = renderGrid();
    const header = document.querySelector("[data-slot=data-grid-header]");
    if (!header) throw new Error("Missing the grid's header");
    header.getBoundingClientRect = () => new DOMRect(0, 0, 800, 36);
    grid.edit("1", "rank");
    const editor = document.querySelector<HTMLElement>(
      "[data-grid-cell-editor]",
    );
    const getRowTop = () =>
      document.querySelector('[data-row-id="1"]')?.getBoundingClientRect().top;
    const getSide = () =>
      editor?.dataset.side ??
      (Number.parseFloat(editor?.style.top ?? "") < Number(getRowTop())
        ? "top"
        : "bottom");
    await waitFor(() => expect(getSide()).toBe("bottom"));

    grid.setData(moveRow("1", 9));

    await waitFor(() => expect(getSide()).toBe("top"));
    expect(document.contains(editor)).toBe(true);
  });

  it("stops editing when every row is removed", () => {
    const grid = renderGrid();
    grid.type("3", "typed");

    grid.setData(() => []);
    expect(grid.table.getEditingCell()).toBeNull();

    grid.setData(() => skaters);
    grid.press("ArrowDown");
    expect(grid.getFocusedRowId()).toBe("4");
  });

  it("moves on when the edited row is removed without row ids", () => {
    const grid = renderGrid({ hasRowIds: false });
    grid.type("2", "typed");

    grid.setData((data) => data.slice(0, 2));

    expect(grid.table.getEditingCell()).toBeNull();
    expect(grid.getFocusedRowId()).toBe("1");
  });

  it("moves on to the next row when the focused row is removed", () => {
    const grid = renderGrid();
    grid.focus("3");

    grid.setData((data) => data.filter(({ id }) => id !== "3" && id !== "4"));

    expect(grid.getFocusedRowId()).toBe("5");
    grid.press("ArrowDown");
    expect(grid.getFocusedRowId()).toBe("6");
  });

  it.each([true, false])(
    "moves back a row when the focused row was the last one (row ids: %s)",
    (hasRowIds) => {
      const grid = renderGrid({ hasRowIds });
      const lastRowId = hasRowIds ? "3" : "2";
      const previousRowId = hasRowIds ? "2" : "1";
      grid.focus(lastRowId);

      grid.setData((data) => data.slice(0, 2));

      expect(grid.getFocusedRowId()).toBe(previousRowId);
      grid.press("ArrowUp");
      expect(grid.getFocusedRowId()).toBe(hasRowIds ? "1" : "0");
    },
  );

  it("moves on when a filter hides the focused row", () => {
    const grid = renderGrid();
    grid.focus("3");

    act(() => grid.table.setColumnFilters([{ id: "name", value: "Skater 3" }]));

    expect(grid.getFocusedRowId()).toBe("4");
    grid.press("ArrowDown");
    expect(grid.getFocusedRowId()).toBe("5");
  });

  it("moves on when a focused row scrolled out of view is removed", () => {
    const grid = renderGrid();
    grid.focus("3");
    const dataGrid = screen.getByRole("grid");
    grid.scrollTo(2000);

    grid.setData((data) => data.filter(({ id }) => id !== "3"));

    expect(dataGrid.scrollTop).toBe(2000);
    expect(dataGrid.contains(document.activeElement)).toBe(true);
    expect(grid.table.getFocusedCell()?.row.id).toBe("4");
    grid.press("ArrowDown");
    expect(grid.table.getFocusedCell()?.row.id).toBe("5");
  });

  it("goes back to the focused row when every row leaves and returns", () => {
    const grid = renderGrid();
    grid.focus("3");

    grid.setData(() => []);
    expect(document.activeElement).toBe(screen.getByRole("grid"));

    grid.setData(() => skaters);
    expect(grid.getFocusedRowId()).toBe("3");
  });

  it("goes to the first row when other rows replace every row", () => {
    const grid = renderGrid();
    grid.focus("3");

    grid.setData(() => []);
    grid.setData(() => skaters.slice(50));

    expect(grid.getFocusedRowId()).toBe("51");
    grid.press("ArrowDown");
    expect(grid.getFocusedRowId()).toBe("52");
  });

  it("keeps the keyboard in the grid when every row is deleted", () => {
    const grid = renderGrid();
    grid.focus("3");

    act(() => grid.table.deleteRows(skaters.map(({ id }) => id)));
    grid.setData(() => []);
    expect(document.activeElement).toBe(screen.getByRole("grid"));

    grid.setData(() => skaters);
    grid.press("ArrowDown");
    expect(grid.getFocusedRowId()).toBeDefined();
  });

  it("leaves focus outside the grid when the focused row is removed", () => {
    const grid = renderGrid();
    grid.focus("3");
    const button = screen.getByText("Outside");
    act(() => button.focus());

    grid.setData((data) => data.filter(({ id }) => id !== "3"));
    expect(document.activeElement).toBe(button);
    expect(grid.table.getFocusedCell()?.row.id).toBe("4");

    act(() => button.blur());
    grid.setData((data) => data.filter(({ id }) => id !== "4"));
    expect(document.activeElement).toBe(document.body);
    expect(grid.table.getFocusedCell()?.row.id).toBe("5");

    grid.setData(() => []);
    grid.setData(() => skaters);
    expect(document.activeElement).toBe(document.body);

    act(() => screen.getByRole("grid").focus());
    act(() => grid.table.setFocusedCell("7", "name"));
    expect(grid.getFocusedRowId()).toBe("7");
  });

  it("moves on when every selected row is removed", () => {
    const grid = renderGrid();
    grid.focus("3");
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "ArrowDown",
      shiftKey: true,
    });
    expect(grid.table.getSelectedCells()).toHaveLength(2);

    grid.setData((data) => data.filter(({ id }) => id !== "3" && id !== "4"));

    expect(grid.getFocusedRowId()).toBe("5");
    expect(grid.table.getSelectedCells()).toHaveLength(1);
  });

  it("moves on after a press outside that kept focus in the grid", () => {
    const grid = renderGrid();
    grid.focus("3");
    document.elementsFromPoint = () => [];
    fireEvent.mouseDown(screen.getByText("Outside"));
    Reflect.deleteProperty(document, "elementsFromPoint");
    act(() => grid.table.setFocusedCell("3", "name"));

    grid.setData((data) => data.filter(({ id }) => id !== "3"));

    expect(grid.getFocusedRowId()).toBe("4");
  });

  it("doesn't take focus after a dialog outside the grid closes", () => {
    const grid = renderGrid();
    const dialog = document.createElement("div");
    dialog.role = "dialog";
    dialog.tabIndex = -1;
    document.body.append(dialog);
    act(() => dialog.focus());
    dialog.remove();

    grid.setData((data) => data.slice(1));

    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ["another selection", undefined, ["2", "3", "4"], "7"],
    ["a deselected cell", "exclude" as const, ["2", "3"], "4"],
  ])(
    "selects no new cell when the row of %s is removed",
    (_range, operation, remainingIds, removedId) => {
      const grid = renderGrid();
      grid.focus("2");
      const column = { anchorColumnId: "name", focusColumnId: "name" };
      act(() =>
        grid.table.setCellSelection([
          { ...column, anchorRowId: "2", focusRowId: "4" },
          {
            ...column,
            anchorRowId: removedId,
            focusRowId: removedId,
            operation,
          },
        ]),
      );

      grid.setData((data) => data.filter(({ id }) => id !== removedId));

      expect(grid.table.getSelectedCells().map(({ rowId }) => rowId)).toEqual(
        remainingIds,
      );
      expect(grid.getFocusedRowId()).toBe("2");

      const previousIds = operation ? remainingIds : [...remainingIds, "7"];
      grid.setData(() => skaters);
      expect(grid.table.getSelectedCells().map(({ rowId }) => rowId)).toEqual(
        previousIds,
      );
    },
  );

  it("moves on when the only selection left is removed", () => {
    const grid = renderGrid();
    grid.focus("2");
    const column = { anchorColumnId: "name", focusColumnId: "name" };
    act(() =>
      grid.table.setCellSelection([
        { ...column, anchorRowId: "6", focusRowId: "6" },
        { ...column, anchorRowId: "2", focusRowId: "2" },
      ]),
    );

    grid.setData((data) => data.filter(({ id }) => id !== "6"));
    grid.setData((data) => data.filter(({ id }) => id !== "2"));

    expect(grid.getFocusedRowId()).toBe("3");
  });
});
