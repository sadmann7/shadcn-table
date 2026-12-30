import type { ColumnDef } from "@tanstack/react-table";

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { DataChangeDetails } from "@/lib/data-grid-types";
import type { DataTableQuery } from "@/lib/data-table-types";

import { createDataTableConfig } from "@/lib/data-table-config";
import { DataGrid as BaseDataGrid } from "@/registry/bases/base/components/data-grid/data-grid";
import { DataGridFilterMenu as BaseFilterMenu } from "@/registry/bases/base/components/data-grid/data-grid-filter-menu";
import { useDataGrid as useBaseDataGrid } from "@/registry/bases/base/hooks/use-data-grid";
import { DataGrid as RadixDataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { DataGridFilterMenu as RadixFilterMenu } from "@/registry/bases/radix/components/data-grid/data-grid-filter-menu";
import { useDataGrid as useRadixDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";
import { DataGrid as UiSdkDataGrid } from "@/registry/bases/ui-sdk/components/data-grid/data-grid";
import { DataGridFilterMenu as UiSdkFilterMenu } from "@/registry/bases/ui-sdk/components/data-grid/data-grid-filter-menu";
import { useDataGrid as useUiSdkDataGrid } from "@/registry/bases/ui-sdk/hooks/use-data-grid";

interface Trick {
  id: string;
  name: string;
  notes: string;
  tip?: { text: string };
}

const tricks: Trick[] = Array.from({ length: 50 }, (_, index) => ({
  id: String(index + 1),
  name: `Trick ${index + 1}`,
  notes: `Notes ${index + 1}`,
}));

const columns: ColumnDef<DataGridFeatures, Trick>[] = [
  { id: "name", accessorKey: "name" },
  { id: "notes", accessorKey: "notes", meta: { variant: "long-text" } },
  { id: "tip_text", accessorKey: "tip.text", meta: { variant: "long-text" } },
];

const config = createDataTableConfig<Trick>()({
  columns: { name: { variant: "text" }, notes: {} },
  enableGlobalFilter: true,
});

const reversedTricks = [...tricks].sort((a, b) => Number(b.id) - Number(a.id));

const byNameDesc: typeof config.defaultQuery.sorting = [
  { id: "name", desc: true },
];

const firstNames = {
  anchorRowId: "2",
  anchorColumnId: "name",
  focusRowId: "5",
  focusColumnId: "name",
};

interface Server {
  data: Trick[] | undefined;
  isFetching?: boolean;
  isPlaceholderData?: boolean;
  error?: Error | null;
  buildData?: (data: Trick[]) => Trick[];
  isCopied?: boolean;
}

describe.each([
  ["radix", RadixDataGrid, useRadixDataGrid, RadixFilterMenu],
  ["base", BaseDataGrid, useBaseDataGrid, BaseFilterMenu],
  ["ui-sdk", UiSdkDataGrid, useUiSdkDataGrid, UiSdkFilterMenu],
])(
  "a %s grid with a query on the server",
  (_base, DataGrid, useDataGrid, DataGridFilterMenu) => {
    beforeEach(() => {
      vi.spyOn(
        HTMLElement.prototype,
        "getBoundingClientRect",
      ).mockImplementation(() => new DOMRect(0, 0, 800, 360));
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
        360,
      );
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
        800,
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    function renderGrid(initial: Server = { data: tricks }) {
      const onQueryChange = vi.fn<(query: DataTableQuery) => void>();
      const onDataChange =
        vi.fn<(data: Trick[], details: DataChangeDetails<Trick>) => void>();
      const onRetry = vi.fn();
      const grid: {
        table?: ReturnType<typeof useDataGrid<Trick>>["table"];
        respond?: (server: Server) => void;
        setQuery?: (query: Partial<typeof config.defaultQuery>) => void;
        setIsHidden?: (isHidden: boolean) => void;
      } = {};

      function Grid() {
        const [{ buildData, isCopied, ...server }, setServer] =
          React.useState(initial);
        const [copy, setCopy] = React.useState(initial.data);
        if (isCopied && copy !== server.data) setCopy(server.data);
        const data = isCopied ? copy : server.data;
        const [query, setQuery] = React.useState(config.defaultQuery);
        const dataGrid = useDataGrid({
          ...server,
          data: buildData && data ? buildData(data) : data,
          columns,
          getRowId: (row) => row.id,
          enableSearch: true,
          onDataChange,
          onRetry,
          queryState: {
            config,
            query,
            onQueryChange: (next) => {
              onQueryChange(next);
              setQuery(next);
              setServer((current) => ({
                ...current,
                isFetching: true,
                isPlaceholderData: true,
              }));
            },
          },
        });
        Object.assign(grid, {
          table: dataGrid.table,
          respond: setServer,
          setQuery: (patch: Partial<typeof config.defaultQuery>) =>
            setQuery((current) => ({ ...current, ...patch })),
        });
        return (
          <>
            <button>Outside</button>
            <DataGrid {...dataGrid} />
          </>
        );
      }
      function Tab() {
        const [isHidden, setIsHidden] = React.useState(false);
        grid.setIsHidden = setIsHidden;
        return (
          <React.Activity mode={isHidden ? "hidden" : "visible"}>
            <Grid />
          </React.Activity>
        );
      }
      const { container } = render(<Tab />);
      const table = grid.table;
      if (!table) throw new Error("The grid didn't render");

      return {
        table,
        container,
        onQueryChange,
        onDataChange,
        onRetry,
        respond: (server: Server) =>
          act(() =>
            grid.respond?.({
              isFetching: false,
              isPlaceholderData: false,
              ...server,
            }),
          ),
        setQuery: (patch: Partial<typeof config.defaultQuery>) =>
          act(() => grid.setQuery?.(patch)),
        setIsHidden: (isHidden: boolean) =>
          act(() => grid.setIsHidden?.(isHidden)),
        focus: (rowId: string) => {
          act(() => screen.getByRole("grid").focus());
          act(() => table.setFocusedCell(rowId, "name"));
        },
        startEditing: (rowId: string, columnId: string) => {
          const cells = table.getRow(rowId).getAllCellsByColumnId();
          act(() => cells[columnId]?.startEditing());
        },
        edit: (rowId: string, name: string) => {
          act(() => {
            table.updateCells({ rowId, columnId: "name", value: name });
            table.commitCellUpdates();
          });
        },
        getRowIds: () => table.getRowModel().rows.map((row) => row.id),
        getFocusedRowId: () => table.getFocusedCell()?.row.id,
      };
    }

    it("asks for a sort", () => {
      const grid = renderGrid();

      act(() => grid.table.setSorting(byNameDesc));

      expect(grid.onQueryChange).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sorting: byNameDesc, page: 1 }),
      );
      expect(grid.table.atoms.sorting.get()).toEqual(byNameDesc);
    });

    it("sends the last sort when two come before the answer", () => {
      const grid = renderGrid();

      act(() => grid.table.setSorting(byNameDesc));
      act(() => grid.table.setSorting([{ id: "notes", desc: false }]));

      expect(grid.onQueryChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ sorting: [{ id: "notes", desc: false }] }),
      );
      expect(grid.table.atoms.sorting.get()).toEqual([
        { id: "notes", desc: false },
      ]);
    });

    it("sends a filter once it has a value", () => {
      const grid = renderGrid();

      act(() =>
        grid.table.setColumnFilters([
          { id: "name", value: { operator: "contains", value: "" } },
        ]),
      );
      expect(grid.onQueryChange).not.toHaveBeenCalled();
      expect(grid.table.atoms.columnFilters.get()).toHaveLength(1);

      act(() =>
        grid.table.setColumnFilters([
          { id: "name", value: { operator: "startsWith", value: "Tr" } },
        ]),
      );
      expect(grid.onQueryChange.mock.lastCall?.[0].filters).toEqual([
        expect.objectContaining({
          id: "name",
          operator: "startsWith",
          value: "Tr",
          variant: "text",
        }),
      ]);
    });

    it("shows a filter changed outside the grid", () => {
      const grid = renderGrid();

      grid.setQuery({
        filters: [
          {
            id: "name",
            operator: "iLike",
            value: "9",
            variant: "text",
            filterId: "name",
          },
        ],
      });

      expect(grid.table.atoms.columnFilters.get()).toEqual([
        { id: "name", value: { operator: "contains", value: "9" } },
      ]);
    });

    it("shows a skeleton until the first rows arrive", () => {
      const grid = renderGrid({ data: undefined, isFetching: true });
      const getSkeletonCount = () =>
        grid.container.querySelectorAll('[data-slot="data-grid-skeleton-row"]')
          .length;

      expect(getSkeletonCount()).toBeGreaterThan(0);
      grid.respond({ data: tricks });
      expect(getSkeletonCount()).toBe(0);
    });

    it("shows and announces a failure, keeps the rows and tries again", async () => {
      const grid = renderGrid();

      grid.respond({ data: tricks, error: new Error("The server is down.") });
      expect(screen.getByText("The server is down.")).toBeTruthy();
      await waitFor(() =>
        expect(
          document.querySelector('[data-live-announcer="assertive"]')
            ?.textContent,
        ).toBe("The server is down."),
      );
      expect(grid.getRowIds()).toHaveLength(tricks.length);

      act(() => screen.getByRole("button", { name: "Retry" }).focus());
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      expect(grid.onRetry).toHaveBeenCalledOnce();
      expect(screen.getByRole("grid").contains(document.activeElement)).toBe(
        true,
      );
    });

    it("follows an edited row to its new place", () => {
      const grid = renderGrid();
      grid.focus("3");
      grid.edit("3", "Zebra");

      grid.respond({ data: reversedTricks });
      expect(grid.getRowIds()[47]).toBe("3");
      expect(grid.getFocusedRowId()).toBe("3");

      pressKey("Delete");
      act(() => grid.table.commitCellUpdates());
      expect(grid.onDataChange.mock.lastCall?.[1].changes).toEqual([
        expect.objectContaining({ rowId: "3", newValue: "" }),
      ]);
    });

    it.each(["refetch", "sort"])(
      "edits no other row once a %s removes the focused one",
      async (change) => {
        const grid = renderGrid();
        const readText = vi
          .spyOn(navigator.clipboard, "readText")
          .mockResolvedValue("Pasted");
        grid.focus("3");
        grid.edit("3", "Zebra");
        if (change === "sort") act(() => grid.table.setSorting(byNameDesc));
        grid.respond({ data: tricks.filter((trick) => trick.id !== "3") });
        expect(grid.onDataChange).toHaveBeenCalledOnce();

        expect(document.activeElement).toBe(screen.getByRole("grid"));
        for (const key of ["a", "Enter", "Delete", "F2"]) pressKey(key);
        pressKey("v", { ctrlKey: true });
        await act(async () => grid.table.undo());
        act(() => grid.table.commitCellUpdates());

        expect(readText).not.toHaveBeenCalled();
        expect(grid.table.getEditingCell()).toBeNull();
        expect(grid.onDataChange).toHaveBeenCalledOnce();

        pressKey("ArrowDown");
        expect(grid.getFocusedRowId()).toBeDefined();
      },
    );

    it("reports an edit made just before its row goes away", () => {
      const grid = renderGrid();
      grid.focus("3");
      grid.startEditing("3", "notes");
      grid.respond({ data: tricks.slice(10) });
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "Last words" },
      });
      act(() => {
        fireEvent.blur(screen.getByRole("textbox"));
        grid.table.setFocusedCell("20", "name");
      });

      expect(grid.onDataChange.mock.lastCall?.[1].changes).toEqual([
        expect.objectContaining({ rowId: "3", newValue: "Last words" }),
      ]);
      grid.respond({ data: tricks.slice(9) });
      expect(grid.getRowIds()).not.toContain("3");
    });

    it("keeps the rows when loading others fails", () => {
      const grid = renderGrid();

      grid.respond({
        data: undefined,
        error: new Error("The server is down."),
      });

      expect(grid.getRowIds()).toHaveLength(tricks.length);
    });

    it("moves focus to the next row when a person deletes one", () => {
      const grid = renderGrid();
      grid.focus("3");
      grid.edit("3", "Zebra");
      act(() => grid.table.deleteRows(["3"]));

      grid.respond({ data: tricks.filter((trick) => trick.id !== "3") });

      expect(grid.getRowIds()).not.toContain("3");
      expect(grid.getFocusedRowId()).toBe("4");
    });

    it("moves a focused row that wasn't edited", () => {
      const grid = renderGrid();
      grid.focus("3");

      grid.respond({ data: reversedTricks });

      expect(grid.getRowIds()[47]).toBe("3");
      expect(grid.getFocusedRowId()).toBe("3");
    });

    it("keeps an earlier edit when the same row is edited again before a refetch", () => {
      const grid = renderGrid();
      grid.edit("3", "First");
      grid.startEditing("3", "notes");

      act(() => {
        grid.table.updateCells({
          rowId: "3",
          columnId: "notes",
          value: "Second",
        });
        grid.table.commitCellUpdates();
        grid.table.stopEditing();
      });

      expect(grid.onDataChange.mock.lastCall?.[0][2]).toMatchObject({
        name: "First",
        notes: "Second",
      });
    });

    it("selects one cell when a refetch moves a selected row", () => {
      const grid = renderGrid();
      grid.focus("2");
      act(() => grid.table.setCellSelection([firstNames]));

      grid.respond({
        data: [
          ...tricks.filter(({ id }) => id !== "5"),
          { id: "5", name: "Z", notes: "" },
        ],
      });
      fireEvent.keyDown(screen.getByRole("grid"), { key: "Delete" });

      const changes = grid.onDataChange.mock.lastCall?.[1].changes;
      expect(changes?.map(({ rowId }) => rowId)).toEqual(["2"]);
    });

    it("keeps newer values that arrive while their row is edited", () => {
      const grid = renderGrid();
      grid.startEditing("3", "notes");
      grid.respond({
        data: tricks.map((trick) =>
          trick.id === "3" ? { ...trick, name: "Theirs" } : trick,
        ),
      });

      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "Mine" },
      });
      act(() => {
        fireEvent.blur(screen.getByRole("textbox"));
        grid.table.stopEditing();
      });
      expect(grid.table.getRow("3").original.name).toBe("Theirs");
      grid.startEditing("3", "notes");
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "Mine again" },
      });
      act(() => {
        fireEvent.blur(screen.getByRole("textbox"));
        grid.table.stopEditing();
      });

      expect(grid.onDataChange.mock.calls.map(([rows]) => rows[2])).toEqual([
        { id: "3", name: "Theirs", notes: "Mine" },
        { id: "3", name: "Theirs", notes: "Mine again" },
      ]);
    });

    it("takes back an unsaved edit once a refetch brings the same rows", () => {
      const grid = renderGrid();
      grid.edit("3", "Unsaved");

      grid.respond({ data: tricks, isFetching: true });
      grid.respond({ data: tricks, error: new Error("Down") });
      expect(grid.table.getRow("3").original.name).toBe("Unsaved");

      grid.respond({ data: tricks, isFetching: true });
      expect(grid.table.getRow("3").original.name).toBe("Unsaved");
      grid.respond({ data: tricks });
      expect(grid.table.getRow("3").original.name).toBe("Trick 3");
    });

    it("selects no cell when the focused row leaves while another is checked", () => {
      const grid = renderGrid();
      grid.focus("3");
      act(() => grid.table.setRowSelection({ "10": true }));

      grid.respond({ data: tricks.filter(({ id }) => id !== "3") });
      fireEvent.keyDown(screen.getByRole("grid"), { key: "Delete" });

      expect(grid.getFocusedRowId()).toBeUndefined();
      expect(grid.table.atoms.rowSelection.get()).toEqual({ "10": true });
      expect(grid.onDataChange).not.toHaveBeenCalled();
    });

    it("selects no cell when a row leaves after its delete was undone", () => {
      const grid = renderGrid();
      grid.focus("3");
      act(() => grid.table.deleteRows(["3"]));
      expect(grid.getFocusedRowId()).toBe("4");
      act(() => void grid.table.undo());
      grid.focus("3");

      grid.respond({ data: tricks.filter(({ id }) => id !== "3") });

      expect(grid.getFocusedRowId()).toBeUndefined();
    });

    it("keeps an open editor when its row leaves the results", () => {
      const grid = renderGrid();
      grid.focus("3");
      grid.startEditing("3", "notes");

      grid.respond({ data: undefined, isFetching: true });
      expect(screen.getByRole("textbox")).toBeTruthy();
      grid.respond({ data: tricks.slice(10) });

      expect(screen.getByRole("textbox")).toBeTruthy();
      expect(grid.getRowIds()[2]).toBe("3");
    });

    it("starts at the top when a new sort replaces the rows", () => {
      const grid = renderGrid();
      grid.focus("30");
      screen.getByRole("grid").scrollTop = 900;
      act(() => grid.table.setSorting(byNameDesc));

      grid.respond({
        data: tricks.map((trick) => ({ ...trick, id: `new-${trick.id}` })),
      });

      expect(grid.getFocusedRowId()).toBeUndefined();
      expect(screen.getByRole("grid").scrollTop).toBe(0);
    });

    it("searches on the server and goes to the first match in the answer", async () => {
      const grid = renderGrid();
      act(() => grid.table.openSearch());
      fireEvent.change(screen.getByRole("textbox", { name: "Find in table" }), {
        target: { value: "Trick 4" },
      });
      expect(screen.getByText("Searching…")).toBeTruthy();
      await waitFor(() =>
        expect(grid.onQueryChange).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ globalFilter: "Trick 4" }),
        ),
      );
      expect(grid.getFocusedRowId()).toBeUndefined();

      grid.respond({
        data: tricks.filter((trick) => trick.name.includes("Trick 4")),
      });

      expect(grid.getFocusedRowId()).toBe("4");
      expect(screen.getByText("1 of 11")).toBeTruthy();

      act(() => grid.table.closeSearch());
      expect(grid.onQueryChange.mock.lastCall?.[0].globalFilter).toBe("");
    });

    it("starts at the top once when cached rows show before they refresh", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");

      act(() => grid.table.setSorting(byNameDesc));
      grid.respond({ data: reversedTricks, isFetching: true });
      dataGrid.scrollTop = 900;
      grid.respond({ data: reversedTricks });
      expect(dataGrid.scrollTop).toBe(900);

      grid.respond({
        data: [...reversedTricks, { id: "51", name: "Casper", notes: "" }],
      });
      expect(dataGrid.scrollTop).toBe(900);
    });

    it("starts at the top when the rows go away while others load", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      grid.focus("30");
      dataGrid.scrollTop = 900;

      act(() => grid.table.setSorting(byNameDesc));
      grid.respond({ data: undefined, isFetching: true });
      grid.respond({ data: reversedTricks.slice(0, 10) });

      expect(dataGrid.scrollTop).toBe(0);
    });

    it("waits for the answer when an old row changes first", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      dataGrid.scrollTop = 900;

      act(() => grid.table.setSorting(byNameDesc));
      grid.respond({
        data: tricks.map((trick) => ({ ...trick, notes: "" })),
        isPlaceholderData: true,
      });
      expect(dataGrid.scrollTop).toBe(900);

      grid.respond({ data: reversedTricks });
      expect(dataGrid.scrollTop).toBe(0);
    });

    describe.each([
      ["a new array", (data: Trick[]) => [...data]],
      ["new row objects", (data: Trick[]) => data.map((row) => ({ ...row }))],
      ["the same array", undefined],
    ])("given %s on every render", (_name, buildData) => {
      it("sorts once the answer arrives", () => {
        const grid = renderGrid({ data: tricks, buildData });
        const dataGrid = screen.getByRole("grid");
        dataGrid.scrollTop = 900;

        act(() => grid.table.setSorting(byNameDesc));
        expect(grid.getRowIds()[0]).toBe("1");
        expect(dataGrid.scrollTop).toBe(900);

        grid.respond({ data: reversedTricks, buildData });
        expect(grid.getRowIds()[0]).toBe("50");
        expect(dataGrid.scrollTop).toBe(0);
      });

      it("takes rows the app swaps in while it renders", () => {
        const grid = renderGrid({ data: tricks, buildData, isCopied: true });

        act(() => grid.table.setSorting(byNameDesc));
        grid.respond({ data: reversedTricks, buildData, isCopied: true });

        expect(grid.getRowIds()[0]).toBe("50");
      });

      it("keeps an open editor and its text when rows arrive", () => {
        const grid = renderGrid({ data: tricks, buildData });
        grid.focus("3");
        grid.startEditing("3", "notes");
        fireEvent.change(screen.getByRole("textbox"), {
          target: { value: "Half typed" },
        });

        grid.respond({
          data: reversedTricks.map((trick) => ({ ...trick, notes: "Theirs" })),
          buildData,
        });

        expect(grid.getRowIds()[0]).toBe("50");
        expect(grid.getRowIds()[2]).toBe("3");
        expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe(
          "Half typed",
        );
      });

      it("keeps its place when a sort fails", () => {
        const grid = renderGrid({ data: tricks, buildData });
        const dataGrid = screen.getByRole("grid");
        dataGrid.scrollTop = 900;

        act(() => grid.table.setSorting(byNameDesc));
        grid.respond({
          data: tricks,
          buildData,
          isPlaceholderData: true,
          error: new Error("Down"),
        });

        expect(dataGrid.scrollTop).toBe(900);
      });
    });

    it("doesn't count the old rows as results of a search that failed", () => {
      const grid = renderGrid();
      grid.setQuery({ globalFilter: "ollie" });
      grid.respond({ data: tricks, error: new Error("The rail is wet") });

      expect(screen.getByRole("search").textContent).toContain(
        "Couldn't search",
      );
    });

    it("keeps the search closed after closing it while typing", async () => {
      const grid = renderGrid();
      act(() => grid.table.openSearch());
      fireEvent.change(screen.getByRole("textbox", { name: "Find in table" }), {
        target: { value: "Trick 4" },
      });
      act(() => grid.table.closeSearch());
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));

      expect(grid.table.getSearchOpen()).toBe(false);
      expect(grid.onQueryChange).not.toHaveBeenCalled();
    });

    it("opens the search for a query that already has one", () => {
      const grid = renderGrid();

      grid.setQuery({ globalFilter: "Trick 4" });

      expect(
        screen.getByRole<HTMLInputElement>("textbox", { name: "Find in table" })
          .value,
      ).toBe("Trick 4");
    });

    it.each(["notes", "tip_text"])(
      "keeps the text in an open %s editor and the row's newer values",
      (columnId) => {
        const grid = renderGrid();
        grid.focus("3");
        grid.startEditing("3", columnId);
        const editor = screen.getByRole<HTMLTextAreaElement>("textbox");
        fireEvent.change(editor, { target: { value: "Half typed" } });
        grid.respond({
          data: tricks.map((trick) => ({
            ...trick,
            name: "From the server",
            notes: "Theirs",
            tip: { text: "Theirs" },
          })),
        });
        expect(editor.value).toBe("Half typed");

        act(() => {
          fireEvent.blur(editor);
        });
        act(() => grid.table.commitCellUpdates());
        expect(grid.onDataChange.mock.lastCall?.[0][2]).toEqual({
          id: "3",
          name: "From the server",
          notes: "Theirs",
          tip: { text: "Theirs" },
          [columnId]: "Half typed",
        });
      },
    );

    it("keeps its place after a sort whose rows were there already", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      grid.setQuery({ sorting: byNameDesc });
      grid.focus("3");
      grid.edit("3", "Zebra");
      dataGrid.scrollTop = 900;
      grid.respond({
        data: tricks.map((trick) =>
          trick.id === "3" ? { ...trick, name: "Zebra" } : trick,
        ),
      });
      expect(dataGrid.scrollTop).toBe(900);

      grid.respond({
        data: [...tricks, { id: "51", name: "Casper", notes: "" }],
      });
      expect(dataGrid.scrollTop).toBe(900);
    });

    it("goes to the top on a sort when the app doesn't say its rows are old", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      dataGrid.scrollTop = 900;
      grid.setQuery({ sorting: byNameDesc });
      expect(dataGrid.scrollTop).toBe(0);

      dataGrid.scrollTop = 900;
      grid.respond({ data: reversedTricks });
      expect(dataGrid.scrollTop).toBe(900);
    });

    it("waits for the answer when a deleted first row is still in the data", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      dataGrid.scrollTop = 900;
      act(() => grid.table.setSorting(byNameDesc));
      act(() => grid.table.deleteRows(["1"]));
      grid.respond({
        data: tricks.map((trick) => ({ ...trick })),
        isPlaceholderData: true,
      });
      expect(dataGrid.scrollTop).toBe(900);

      grid.respond({ data: reversedTricks });
      expect(dataGrid.scrollTop).toBe(0);
    });

    it("waits for the rows of a sort made after one that failed", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      dataGrid.scrollTop = 900;
      act(() => grid.table.setSorting(byNameDesc));
      grid.respond({
        data: tricks,
        isPlaceholderData: true,
        error: new Error("Down"),
      });

      grid.setQuery({ sorting: [{ id: "notes", desc: true }] });
      grid.respond({ data: tricks, isPlaceholderData: true });
      expect(dataGrid.scrollTop).toBe(900);

      grid.respond({ data: reversedTricks });
      expect(dataGrid.scrollTop).toBe(0);
    });

    it("goes to the first match when a cached search finds the same rows", () => {
      const grid = renderGrid();
      act(() => grid.table.openSearch());
      grid.setQuery({ globalFilter: "Trick" });
      grid.respond({ data: tricks.map((trick) => ({ ...trick })) });

      expect(screen.getByText("1 of 50")).toBeTruthy();
    });

    it("shows the latest rows after a while in a hidden tab", () => {
      const grid = renderGrid();
      grid.setIsHidden(true);
      for (let count = 10; count < 20; count++) {
        grid.respond({ data: tricks.slice(0, count) });
      }
      grid.setIsHidden(false);

      expect(grid.getRowIds()).toHaveLength(19);
    });

    it("gives the search no space of its own until there's an error", () => {
      const grid = renderGrid();
      act(() => grid.table.openSearch());
      const wrapper = screen.getByRole("search").parentElement;
      expect(wrapper?.className).toBe("contents");

      grid.respond({ data: tricks, error: new Error("Down") });
      expect(wrapper?.className).toBe("relative");
    });

    it("takes the rows that arrive as an editor closes", () => {
      const grid = renderGrid();
      grid.focus("3");
      grid.startEditing("3", "notes");
      grid.respond({ data: reversedTricks });

      act(() => {
        grid.table.stopEditing();
        grid.respond({ data: tricks.slice(0, 10) });
      });

      expect(grid.getRowIds()).toHaveLength(10);
    });

    it.each(["sort", "search"])(
      "covers no other rows when a %s lands on a selected range",
      (change) => {
        const grid = renderGrid();
        const shuffledTricks = [
          ...tricks.filter((_, index) => index % 2),
          ...tricks.filter((_, index) => index % 2 === 0),
        ];
        if (change === "sort") act(() => grid.table.setSorting(byNameDesc));
        act(() => grid.table.selectCellRange(firstNames));
        expect(grid.table.getSelectedCells()).toHaveLength(4);
        if (change === "search") grid.setQuery({ globalFilter: "vert" });

        grid.respond({ data: shuffledTricks });
        expect(grid.table.getSelectedCells().length).toBeLessThanOrEqual(1);
      },
    );

    it("requires getRowId with a query", () => {
      const query = config.defaultQuery;
      const queryState = { config, query, onQueryChange: () => {} };
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(() =>
        renderHook(() =>
          // @ts-expect-error -- getRowId is missing.
          useDataGrid({ data: tricks, columns, queryState }),
        ),
      ).toThrow("getRowId");
    });

    it("takes no sorting or filtering options with a query", () => {
      const query = config.defaultQuery;
      const props = {
        data: tricks,
        columns,
        queryState: { config, query, onQueryChange: () => {} },
        getRowId: (row: Trick) => row.id,
      };
      const { result } = renderHook(() => [
        useDataGrid<Trick>(props),
        // @ts-expect-error -- queryState reports sorts.
        useDataGrid({ ...props, onSortingChange: () => {} }),
        // @ts-expect-error -- queryState reports filters.
        useDataGrid({ ...props, onColumnFiltersChange: () => {} }),
        // @ts-expect-error -- queryState always sorts on the server.
        useDataGrid({ ...props, manualSorting: false }),
        // @ts-expect-error -- queryState holds the sorting.
        useDataGrid({ ...props, state: { sorting: byNameDesc } }),
      ]);

      for (const { table } of result.current) {
        expect(table.atoms.sorting.get()).toEqual([]);
        expect(table.options.manualSorting).toBe(true);
      }
    });

    it("filters by the type in the config when the column gives none", async () => {
      const ageConfig = createDataTableConfig<Trick>()({
        columns: { name: { variant: "number" } },
      });
      const onQueryChange = vi.fn<(query: DataTableQuery) => void>();
      function Menu() {
        const { table } = useDataGrid({
          data: tricks,
          columns,
          getRowId: (row) => row.id,
          queryState: {
            config: ageConfig,
            query: ageConfig.defaultQuery,
            onQueryChange,
          },
        });
        return <DataGridFilterMenu table={table} />;
      }
      render(<Menu />);
      fireEvent.click(screen.getByRole("button", { name: "Filter" }));
      fireEvent.click(
        await screen.findByRole("button", { name: "Add filter" }),
      );
      fireEvent.change(await screen.findByRole("spinbutton"), {
        target: { value: "30" },
      });

      await waitFor(() =>
        expect(onQueryChange.mock.lastCall?.[0].filters).toEqual([
          expect.objectContaining({
            operator: "eq",
            value: "30",
            variant: "number",
          }),
        ]),
      );
    });

    it("leaves focus where it is when the query gets a search", async () => {
      const grid = renderGrid();
      const outside = screen.getByRole("button", { name: "Outside" });
      act(() => outside.focus());
      grid.setQuery({ globalFilter: "Trick 4" });
      grid.respond({ data: tricks.slice(39) });
      await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
      expect(document.activeElement).toBe(outside);

      act(() => grid.table.closeSearch());
      act(() => grid.table.openSearch());
      const input = screen.getByRole("textbox", { name: "Find in table" });
      await waitFor(() => expect(document.activeElement).toBe(input));
    });

    it("shows a search changed outside the grid while its box has focus", async () => {
      const grid = renderGrid();
      act(() => grid.table.openSearch());
      const input = screen.getByRole<HTMLInputElement>("textbox", {
        name: "Find in table",
      });
      act(() => input.focus());
      fireEvent.change(input, { target: { value: "Trick 4" } });
      grid.setQuery({ page: 2 });
      expect(input.value).toBe("Trick 4");
      await waitFor(() => expect(grid.onQueryChange).toHaveBeenCalled());

      grid.setQuery({ globalFilter: "" });
      expect(input.value).toBe("");
    });

    it("starts at the top once when a cached sort keeps the first row", () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      const cachedTricks = [
        ...tricks.slice(0, 1),
        ...reversedTricks.slice(0, 49),
      ];
      dataGrid.scrollTop = 900;
      act(() => grid.table.setSorting(byNameDesc));
      grid.respond({ data: cachedTricks, isFetching: true });
      expect(dataGrid.scrollTop).toBe(0);

      dataGrid.scrollTop = 900;
      grid.respond({ data: cachedTricks.map((trick) => ({ ...trick })) });
      expect(dataGrid.scrollTop).toBe(900);
    });

    it("covers no other rows when the old rows change while a sort loads", () => {
      const grid = renderGrid();
      act(() => grid.table.setSorting(byNameDesc));
      grid.respond({
        data: tricks.filter((trick) => trick.id !== "30"),
        isFetching: true,
      });
      act(() => grid.table.selectCellRange(firstNames));

      grid.respond({
        data: [
          ...tricks.filter((_, index) => index % 2),
          ...tricks.filter((_, index) => index % 2 === 0),
        ],
      });
      expect(grid.table.getSelectedCells().length).toBeLessThanOrEqual(1);
    });

    it("keeps a selected range when a page the app counts as fetching arrives", () => {
      const grid = renderGrid({ data: tricks.slice(0, 20), isFetching: true });
      act(() => grid.table.selectCellRange(firstNames));

      grid.respond({ data: tricks });
      expect(grid.table.getSelectedCells()).toHaveLength(4);
    });

    it("leaves focus alone when it mounts with a search in Strict Mode", async () => {
      const query = { ...config.defaultQuery, globalFilter: "Trick" };
      function Grid() {
        const dataGrid = useDataGrid({
          data: tricks,
          columns,
          getRowId: (row) => row.id,
          enableSearch: true,
          queryState: { config, query, onQueryChange: () => {} },
        });
        return <DataGrid {...dataGrid} />;
      }
      render(
        <React.StrictMode>
          <Grid />
        </React.StrictMode>,
      );
      await act(() => new Promise((resolve) => setTimeout(resolve, 60)));

      expect(screen.getByRole("search")).toBeTruthy();
      expect(document.activeElement).toBe(document.body);
    });

    it("focuses a search box the query opened with Ctrl+F", async () => {
      const grid = renderGrid();
      grid.setQuery({ globalFilter: "Trick 4" });
      grid.focus("3");
      fireEvent.keyDown(screen.getByRole("grid"), { key: "f", ctrlKey: true });

      expect(document.activeElement).toBe(
        screen.getByRole("textbox", { name: "Find in table" }),
      );
      expect(grid.onQueryChange).not.toHaveBeenCalled();
    });

    it("reads no rows on a render that changes none without a query", () => {
      let readCount = 0;
      const data = new Proxy(
        [...tricks.slice(0, 49), { ...tricks[49] } as Trick],
        {
          get: (rows, key, receiver) => {
            readCount++;
            return Reflect.get(rows, key, receiver);
          },
        },
      );
      const { rerender } = renderHook(
        (data: Trick[]) =>
          useDataGrid({ data, columns, getRowId: (row) => row.id }),
        { initialProps: tricks },
      );
      rerender(data);
      readCount = 0;
      rerender(data);

      expect(readCount).toBeLessThan(5);
    });

    it.each([0, 1])(
      "keeps its place when cached rows refresh after a search with %s results",
      (count) => {
        const grid = renderGrid();
        const dataGrid = screen.getByRole("grid");
        grid.setQuery({ globalFilter: "Trick 1" });
        grid.respond({ data: tricks.slice(0, count) });
        grid.setQuery({ globalFilter: "" });
        grid.respond({ data: tricks, isFetching: true });

        dataGrid.scrollTop = 900;
        grid.respond({ data: tricks });

        expect(dataGrid.scrollTop).toBe(900);
      },
    );
  },
);

function pressKey(key: string, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
}
