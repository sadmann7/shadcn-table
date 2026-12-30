import type { ColumnDef } from "@tanstack/react-table";

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { ClipboardNotice } from "@/lib/data-grid-types";

import { createDataTableConfig } from "@/lib/data-table-config";
import { DataGrid as BaseDataGrid } from "@/registry/bases/base/components/data-grid/data-grid";
import { getDataGridSelectColumn as getBaseSelectColumn } from "@/registry/bases/base/components/data-grid/data-grid-select-column";
import { useDataGrid as useBaseDataGrid } from "@/registry/bases/base/hooks/use-data-grid";
import { DataGrid as RadixDataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { getDataGridSelectColumn as getRadixSelectColumn } from "@/registry/bases/radix/components/data-grid/data-grid-select-column";
import { useDataGrid as useRadixDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";
import { DataGrid as UiSdkDataGrid } from "@/registry/bases/ui-sdk/components/data-grid/data-grid";
import { getDataGridSelectColumn as getUiSdkSelectColumn } from "@/registry/bases/ui-sdk/components/data-grid/data-grid-select-column";
import { useDataGrid as useUiSdkDataGrid } from "@/registry/bases/ui-sdk/hooks/use-data-grid";

interface Trick {
  id: string;
  name: string;
}

const PAGE_SIZE = 100;
const ROW_COUNT = 1000;

const config = createDataTableConfig<Trick>()({
  columns: { name: { variant: "text" } },
});

interface GridProps {
  data: Trick[] | undefined;
  hasMoreRows?: boolean;
  rowCount?: number;
  isFetching?: boolean;
  isPlaceholderData?: boolean;
  error?: Error | null;
  isLocal?: boolean;
  buildData?: (data: Trick[]) => Trick[];
}

describe.each([
  ["radix", RadixDataGrid, useRadixDataGrid, getRadixSelectColumn],
  ["base", BaseDataGrid, useBaseDataGrid, getBaseSelectColumn],
  ["ui-sdk", UiSdkDataGrid, useUiSdkDataGrid, getUiSdkSelectColumn],
])(
  "a %s grid that loads more rows",
  (_base, DataGrid, useDataGrid, getSelectColumn) => {
    beforeEach(() => {
      // Browsers fire this event and happy-dom doesn't.
      vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(function (
        this: HTMLElement,
        options?: ScrollToOptions | number,
      ) {
        if (typeof options === "object") this.scrollTop = options.top ?? 0;
        queueMicrotask(() => fireEvent.scroll(this));
      });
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
    });

    const columns: ColumnDef<DataGridFeatures, Trick>[] = [
      getSelectColumn<Trick>(),
      { id: "name", accessorKey: "name" },
    ];

    function renderGrid(initialProps: Partial<GridProps> = {}) {
      const requests: {
        resolve: () => void;
        reject: (error: Error) => void;
      }[] = [];
      const loadMoreRows = vi.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            requests.push({ resolve, reject });
          }),
      );
      const createRow = vi.fn(() => ({ id: "new", name: "" }));
      const onClipboardNotice = vi.fn<(notice: ClipboardNotice) => void>();
      const grid: {
        table?: ReturnType<typeof useDataGrid<Trick>>["table"];
        setProps?: React.Dispatch<React.SetStateAction<GridProps>>;
      } = {};

      function Grid() {
        const [{ hasMoreRows = true, isLocal, buildData, ...props }, setProps] =
          React.useState<GridProps>({ data: undefined, hasMoreRows: false });
        const [query, setQuery] = React.useState(config.defaultQuery);
        const dataGrid = useDataGrid({
          ...props,
          data: buildData && props.data ? buildData(props.data) : props.data,
          columns,
          getRowId: (row) => row.id,
          enableSearch: true,
          enablePaste: true,
          createRow,
          onClipboardNotice,
          queryState: isLocal
            ? undefined
            : { config, query, onQueryChange: setQuery },
          loadMoreRows: hasMoreRows ? loadMoreRows : undefined,
        });
        Object.assign(grid, { table: dataGrid.table, setProps });
        return <DataGrid {...dataGrid} />;
      }
      const { unmount } = render(
        <React.StrictMode>
          <Grid />
        </React.StrictMode>,
      );
      const table = grid.table;
      if (!table) throw new Error("The grid didn't render");

      const setProps = (patch: Partial<GridProps>) =>
        act(() => grid.setProps?.((props) => ({ ...props, ...patch })));

      setProps({
        data: getTricks(0),
        hasMoreRows: true,
        rowCount: ROW_COUNT,
        ...initialProps,
      });
      return {
        table,
        unmount,
        loadMoreRows,
        createRow,
        onClipboardNotice,
        setProps,
        sort: (patch: Partial<GridProps>) =>
          act(() => {
            table.setSorting([{ id: "name", desc: true }]);
            grid.setProps?.((props) => ({ ...props, ...patch }));
          }),
        scrollToRow: async (index: number) => {
          const dataGrid = screen.getByRole("grid");
          await act(async () => {
            dataGrid.scrollTop = index * 36;
            fireEvent.scroll(dataGrid);
          });
        },
        focus: (rowId: string) => {
          act(() => screen.getByRole("grid").focus());
          act(() => table.setFocusedCell(rowId, "name"));
        },
        resolve: async (index: number, patch: Partial<GridProps> = {}) => {
          setProps(patch);
          await act(async () => {
            requests[index]?.resolve();
            await new Promise((resolve) => setTimeout(resolve, 60));
          });
        },
        reject: async (index: number, error = new Error("Down")) => {
          await act(async () => requests[index]?.reject(error));
        },
      };
    }

    function getBody() {
      const body = document.querySelector<HTMLElement>(
        '[data-slot="data-grid-body"]',
      );
      if (!body) throw new Error("The grid has no body");
      return body;
    }

    function getShownRowCount() {
      return Number.parseFloat(getBody().style.height) / 36;
    }

    function getPlaceholderRows() {
      return document.querySelector('[data-slot="data-grid-placeholder-rows"]');
    }

    function getIsDimmed() {
      const body = document.querySelector('[data-slot="data-grid-body"]');
      return !!body?.className.includes("opacity-60");
    }

    function getLoadMoreRow() {
      return document.querySelector<HTMLElement>(
        '[data-slot="data-grid-load-more-row"]',
      );
    }

    it("asks once when the last row is four screens away", async () => {
      const grid = renderGrid();
      expect(grid.loadMoreRows).not.toHaveBeenCalled();

      await grid.scrollToRow(50);
      expect(grid.loadMoreRows).not.toHaveBeenCalled();

      await grid.scrollToRow(60);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();
      await grid.scrollToRow(90);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");

      await grid.resolve(0, { data: getTricks(0, 200) });
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      await grid.scrollToRow(190);
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
    });

    it("keeps asking until the rows fill the screen", async () => {
      const grid = renderGrid({ data: getTricks(0, 5) });
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledOnce());

      await grid.resolve(0, { data: getTricks(0, 10) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);

      await grid.resolve(1, { data: getTricks(0, 100) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
    });

    it("fills only the screen and one more until someone scrolls", async () => {
      const grid = renderGrid({ data: getTricks(0, 30) });
      expect(grid.loadMoreRows).not.toHaveBeenCalled();

      await grid.scrollToRow(1);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      await grid.resolve(0, { data: getTricks(0, 40) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
    });

    it("shows placeholders for the rows still to come", async () => {
      const grid = renderGrid();
      expect(getShownRowCount()).toBe(200);
      const placeholderRows = getPlaceholderRows();
      expect(placeholderRows?.getAttribute("aria-hidden")).toBe("true");
      expect(placeholderRows?.querySelector("[role], [tabindex]")).toBeNull();

      await grid.scrollToRow(190);
      await grid.resolve(0, { data: getTricks(0, 200) });
      expect(getShownRowCount()).toBe(300);
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);

      grid.setProps({ rowCount: 230 });
      expect(getShownRowCount()).toBe(230);
      grid.setProps({ rowCount: undefined });
      expect(getShownRowCount()).toBe(300);
      grid.setProps({ rowCount: 150 });
      expect(getShownRowCount()).toBe(201);

      grid.setProps({ hasMoreRows: false });
      expect(getShownRowCount()).toBe(200);
      expect(getPlaceholderRows()).toBeNull();
    });

    it("doesn't load ahead for a new sort from where the last one was", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(60);
      await grid.resolve(0, { data: getTricks(0, 200) });
      grid.sort({ data: getTricks(500) });
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.getByRole("grid").scrollTop).toBe(0);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();
    });

    it("keeps the placeholders still, and the view in place, on a failure", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(150);
      const getStillCount = () =>
        getPlaceholderRows()?.querySelectorAll(".animate-none").length;
      expect(getStillCount()).toBe(0);

      await grid.reject(0);
      expect(getStillCount()).toBe(2);
      expect(getShownRowCount()).toBe(200);
      expect(getLoadMoreRow()?.className).toContain("sticky");

      grid.setProps({ error: new Error("The refresh failed") });
      expect(screen.getByText("The refresh failed")).toBeTruthy();
      expect(getStillCount()).toBe(2);
      expect(getShownRowCount()).toBe(200);
      expect(getLoadMoreRow()).toBeNull();
    });

    it("eases back to the last row when fewer rows arrive than expected", async () => {
      vi.spyOn(
        HTMLElement.prototype,
        "getBoundingClientRect",
      ).mockImplementation(() => new DOMRect(0, 0, 800, 0));
      const animate = vi.fn();
      HTMLElement.prototype.animate = animate;
      const grid = renderGrid({ rowCount: undefined });
      await grid.scrollToRow(100);
      await grid.resolve(0, { data: getTricks(0, 105), hasMoreRows: false });

      expect(animate).toHaveBeenCalledOnce();
      expect(animate.mock.calls[0]?.[0].height[1]).toBe(`${105 * 36}px`);
    });

    it("waits for the first rows before asking for more", () => {
      const grid = renderGrid({ data: undefined });
      expect(grid.loadMoreRows).not.toHaveBeenCalled();
      expect(getLoadMoreRow()).toBeNull();
    });

    it("shows a failure and asks again on Retry", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      grid.focus("95");
      await grid.reject(0);

      const row = getLoadMoreRow();
      if (!row) throw new Error("The last row is missing");
      expect(row.textContent).toContain("Couldn't load more rows");
      await waitFor(() =>
        expect(
          document.querySelector('[data-live-announcer="assertive"]')
            ?.textContent,
        ).toBe("Couldn't load more rows"),
      );
      await grid.scrollToRow(88);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      fireEvent.click(within(row).getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));
      expect(row.textContent).toContain("Loading more rows");
      expect(document.activeElement?.textContent).toContain("Trick 95");
    });

    it("asks again after an empty page, but not forever", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);

      await grid.resolve(0, { data: getTricks(0) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);

      await grid.resolve(1, { data: getTricks(0) });
      await grid.resolve(2, { data: getTricks(0) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(3);
      expect(getLoadMoreRow()?.textContent).toContain(
        "Couldn't load more rows",
      );
    });

    it("forgets a page still loading when a new sort comes in", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      act(() => grid.table.setSorting([{ id: "name", desc: true }]));
      grid.setProps({ isFetching: true });
      grid.setProps({ isFetching: false, data: getTricks(500, 5) });
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));

      await grid.reject(0);
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");

      await grid.resolve(1, { data: getTricks(500, 10) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(3);
    });

    it("asks for a page once when its sort comes back while it loads", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      act(() => grid.table.setSorting([{ id: "name", desc: true }]));
      grid.setProps({ data: getTricks(500, 5) });
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));
      act(() => grid.table.setSorting([]));
      grid.setProps({ data: getTricks(0) });
      await grid.scrollToRow(90);
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");

      await grid.resolve(0, { data: getTricks(0, 200) });
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
      await grid.scrollToRow(190);
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(3);
    });

    it("keeps loading when rows render long after the promise settles", async () => {
      const grid = renderGrid();
      for (let page = 1; page <= 4; page++) {
        await grid.scrollToRow(page * PAGE_SIZE - 5);
        grid.setProps({ isFetching: true });
        await grid.resolve(page - 1);
        grid.setProps({
          isFetching: false,
          data: getTricks(0, (page + 1) * PAGE_SIZE),
        });
      }
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it("asks for a page once when its rows render late or never", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      await grid.resolve(0);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");

      await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();
      expect(getLoadMoreRow()?.textContent).toContain("Couldn't load");

      grid.setProps({ data: getTricks(0, 200) });
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it("asks once more pages turn up while the last row is in view", async () => {
      const grid = renderGrid({ data: getTricks(0, 5), hasMoreRows: false });

      grid.setProps({ hasMoreRows: true });

      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledOnce());
    });

    it("doesn't count a reset to the first page as an empty page", async () => {
      const grid = renderGrid({ data: getTricks(0, 5) });
      for (let index = 0; index < 4; index++) {
        await waitFor(() =>
          expect(grid.loadMoreRows).toHaveBeenCalledTimes(index + 1),
        );
        await grid.resolve(index, { data: getTricks(0, 100) });
        grid.setProps({ data: getTricks(0, 5) });
      }
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it("asks for a page of a new sort with the same rows after a failure", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      await grid.reject(0);
      grid.sort({});
      await grid.scrollToRow(80);

      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it("shows a failed page once given every fetch and error", async () => {
      const grid = renderGrid();
      const error = new Error("Page 2 is down");
      await grid.scrollToRow(90);
      grid.setProps({ isFetching: true });
      expect(getIsDimmed()).toBe(false);

      await grid.reject(0, error);
      grid.setProps({ isFetching: false, error });
      expect(getLoadMoreRow()?.textContent).toContain("Couldn't load");
      expect(document.body.textContent).not.toContain("Page 2 is down");

      grid.setProps({ error: new Error("The refresh failed") });
      expect(screen.getByText("The refresh failed")).toBeTruthy();
    });

    it("stops after one page that fails without rejecting", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      await grid.resolve(0);
      grid.setProps({ error: new Error("Page 2 is down") });

      expect(getLoadMoreRow()?.textContent).toContain("Couldn't load");
      expect(document.body.textContent).not.toContain("Page 2 is down");
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));
      await grid.resolve(1, { data: getTricks(0, 200), error: null });
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it("shows that a new sort is loading while a page still loads", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      grid.sort({ isPlaceholderData: true, isFetching: true });
      expect(getIsDimmed()).toBe(true);

      grid.setProps({ isFetching: false, error: new Error("The sort failed") });
      expect(screen.getByText("The sort failed")).toBeTruthy();
    });

    it("holds back a page that fails while a new sort loads", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      grid.sort({ isPlaceholderData: true });
      await grid.reject(0);
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
      expect(document.body.textContent).not.toContain("Couldn't load");

      act(() => grid.table.setSorting([]));
      grid.setProps({ isPlaceholderData: false });
      expect(getLoadMoreRow()?.textContent).toContain("Couldn't load");
    });

    it("still counts unloaded rows while a new sort loads", async () => {
      const grid = renderGrid();
      grid.sort({ isPlaceholderData: true, hasMoreRows: false });
      expect(screen.getByRole("grid").getAttribute("aria-rowcount")).toBe(
        String(ROW_COUNT + 2),
      );
      expect(getLoadMoreRow()).not.toBeNull();

      grid.focus("99");
      vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("A\nB\nC");
      await act(() => grid.table.pasteCells());
      expect(grid.table.atoms.pasteDialog.get().open).toBe(false);

      grid.setProps({ isPlaceholderData: false, data: getTricks(500, 5) });
      expect(getLoadMoreRow()).toBeNull();
      expect(grid.loadMoreRows).not.toHaveBeenCalled();
    });

    it("ends once every row is loaded after a sort that changed no rows", () => {
      const grid = renderGrid();
      act(() => grid.table.setSorting([{ id: "name", desc: true }]));
      grid.setProps({ hasMoreRows: false });
      expect(getLoadMoreRow()).toBeNull();
    });

    it("starts over for rows of a new sort that need no wait", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      await grid.reject(0);

      act(() => grid.table.setSorting([{ id: "name", desc: true }]));
      grid.setProps({ data: getTricks(500, 5) });
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it("stays quiet about a page that fails for the previous sort", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      await grid.scrollToRow(0);
      act(() => grid.table.setSorting([{ id: "name", desc: true }]));
      grid.setProps({ data: getTricks(500) });
      await grid.reject(0);
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));

      expect(document.body.textContent).not.toContain(
        "Couldn't load more rows",
      );
    });

    it("stays quiet about a page that fails after the grid is gone", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      grid.unmount();
      await grid.reject(0);
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));

      expect(document.body.textContent).not.toContain(
        "Couldn't load more rows",
      );
    });

    it("stops at a failure when the app counts page loads as fetching", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      grid.setProps({ isFetching: true });
      await grid.reject(0);
      grid.setProps({ isFetching: false });

      expect(grid.loadMoreRows).toHaveBeenCalledOnce();
      expect(getLoadMoreRow()?.textContent).toContain(
        "Couldn't load more rows",
      );
    });

    it("forgets a failure when the app swaps in other rows itself", async () => {
      const grid = renderGrid({ isLocal: true });
      await grid.scrollToRow(90);
      await grid.reject(0);
      grid.setProps({ rowCount: 900 });
      expect(getLoadMoreRow()?.textContent).toContain(
        "Couldn't load more rows",
      );
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      grid.setProps({ data: getTricks(500) });
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
      await waitFor(() => expect(grid.loadMoreRows).toHaveBeenCalledTimes(2));
    });

    it("asks again when the rows it was loading for are swapped out", async () => {
      const grid = renderGrid({ isLocal: true });
      await grid.scrollToRow(90);
      grid.setProps({ data: getTricks(500) });
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      await grid.reject(0);
      expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
      expect(getLoadMoreRow()?.textContent).toContain("Loading more rows");
    });

    it.each([false, true])(
      "loads each page once given new row objects on every render, with isLocal %s",
      async (isLocal) => {
        const buildData = (data: Trick[]) => data.map((row) => ({ ...row }));
        const grid = renderGrid({ isLocal, buildData });
        await grid.scrollToRow(90);
        expect(grid.loadMoreRows).toHaveBeenCalledOnce();

        await grid.resolve(0, { data: getTricks(0, 200) });
        expect(grid.table.getRowModel().rows).toHaveLength(200);
        expect(grid.loadMoreRows).toHaveBeenCalledOnce();

        await grid.scrollToRow(190);
        await grid.reject(1);
        expect(grid.loadMoreRows).toHaveBeenCalledTimes(2);
        expect(getLoadMoreRow()?.textContent).toContain(
          "Couldn't load more rows",
        );
      },
    );

    it("keeps an open editor and its text while rows arrive", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      act(() =>
        grid.table.getRow("92").getAllCellsByColumnId().name?.startEditing(),
      );
      const editor = document.activeElement;
      if (!(editor instanceof HTMLElement)) throw new Error("No editor");
      editor.textContent = "Kickfl";
      fireEvent.input(editor);

      await grid.resolve(0, { data: getTricks(0, 200) });

      expect(document.activeElement).toBe(editor);
      expect(editor.textContent).toBe("Kickfl");
    });

    it("tells assistive tech how many rows there are", async () => {
      const grid = renderGrid();
      const dataGrid = screen.getByRole("grid");
      // The header and the footer are rows too.
      expect(dataGrid.getAttribute("aria-rowcount")).toBe(
        String(ROW_COUNT + 2),
      );
      expect(getLoadMoreRow()?.getAttribute("aria-rowindex")).toBe("102");
      expect(dataGrid.hasAttribute("aria-busy")).toBe(false);

      grid.setProps({ rowCount: undefined });
      expect(dataGrid.getAttribute("aria-rowcount")).toBe("-1");

      grid.setProps({ hasMoreRows: false });
      expect(dataGrid.getAttribute("aria-rowcount")).toBe("102");
      expect(getLoadMoreRow()).toBeNull();
    });

    it("selects the loaded rows and says so", async () => {
      const grid = renderGrid();
      const checkbox = screen.getByLabelText("Select all", {
        selector: "[role=checkbox]",
      });
      fireEvent.click(checkbox);

      expect(grid.table.getSelectedRowModel().rows).toHaveLength(PAGE_SIZE);
      expect(checkbox.getAttribute("aria-checked")).toBe("mixed");
      await waitFor(() =>
        expect(document.body.textContent).toContain(
          "100 of 1,000 rows selected",
        ),
      );

      fireEvent.click(checkbox);
      expect(grid.table.getSelectedRowModel().rows).toHaveLength(0);

      grid.setProps({ hasMoreRows: false });
      fireEvent.click(checkbox);
      expect(checkbox.getAttribute("aria-checked")).toBe("true");
    });

    it("pastes into loaded rows and reports the ones it skipped", async () => {
      const grid = renderGrid();
      await grid.scrollToRow(90);
      grid.focus("99");
      vi.spyOn(navigator.clipboard, "readText").mockResolvedValue(
        "A\nB\nC\nD\nE",
      );
      await act(() => grid.table.pasteCells());

      expect(grid.createRow).not.toHaveBeenCalled();
      expect(grid.table.atoms.pasteDialog.get().open).toBe(false);
      expect(grid.onClipboardNotice).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          message: "2 cells pasted, 3 rows skipped because they aren't loaded",
          paste: expect.objectContaining({ skippedRowCount: 3 }),
        }),
      );
    });

    it("goes to the last loaded row with Ctrl+End and loads the next page", async () => {
      const grid = renderGrid();
      grid.focus("1");
      fireEvent.keyDown(screen.getByRole("grid"), {
        key: "End",
        ctrlKey: true,
      });
      expect(grid.table.getFocusedCell()?.row.id).toBe("100");
      await grid.scrollToRow(90);
      expect(grid.loadMoreRows).toHaveBeenCalledOnce();

      await grid.resolve(0, { data: getTricks(0, 200) });
      expect(grid.table.getFocusedCell()?.row.id).toBe("100");
      await waitFor(() =>
        expect(document.body.textContent).toContain("200 of 1,000 rows loaded"),
      );
    });

    it("says a search in the browser covers only loaded rows", () => {
      const grid = renderGrid();
      act(() => grid.table.openSearch());
      act(() => grid.table.setSearchQuery("Trick 5"));
      expect(screen.getByRole("search").textContent).toContain(
        "of 11 in 100 loaded rows",
      );
    });
  },
);

function getTricks(start: number, count = PAGE_SIZE): Trick[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(start + index + 1),
    name: `Trick ${start + index + 1}`,
  }));
}
