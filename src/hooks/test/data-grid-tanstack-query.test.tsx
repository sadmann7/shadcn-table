import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDataTableConfig } from "@/lib/data-table-config";
import { DataGrid as BaseDataGrid } from "@/registry/bases/base/components/data-grid/data-grid";
import { useDataGrid as useBaseDataGrid } from "@/registry/bases/base/hooks/use-data-grid";
import { DataGrid as RadixDataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { useDataGrid as useRadixDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";
import { DataGrid as UiSdkDataGrid } from "@/registry/bases/ui-sdk/components/data-grid/data-grid";
import { useDataGrid as useUiSdkDataGrid } from "@/registry/bases/ui-sdk/hooks/use-data-grid";

interface Trick {
  id: string;
  name: string;
}

const config = createDataTableConfig<Trick>()({
  columns: { name: { variant: "text" } },
});
const columns = [{ id: "name", accessorKey: "name" as const }];
const byName = [{ id: "name", desc: false }];

describe.each([
  { name: "base", useDataGrid: useBaseDataGrid, DataGrid: BaseDataGrid },
  { name: "radix", useDataGrid: useRadixDataGrid, DataGrid: RadixDataGrid },
  { name: "ui-sdk", useDataGrid: useUiSdkDataGrid, DataGrid: UiSdkDataGrid },
] as unknown as {
  name: string;
  useDataGrid: typeof useRadixDataGrid;
  DataGrid: typeof RadixDataGrid;
}[])("$name data grid with TanStack Query", ({ useDataGrid, DataGrid }) => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, 0, 800, 360),
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(800);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function renderGrid({
    pageSize = 100,
    sortedCount = 5,
    stuckRequest = "",
  } = {}) {
    const requests: string[] = [];
    const grid: {
      table?: ReturnType<typeof useDataGrid<Trick>>["table"];
      refetch?: () => Promise<unknown>;
    } = {};

    async function fetchPage(isSorted: boolean, offset: number) {
      const request = `${isSorted ? "sorted" : "all"} ${offset}`;
      const isStuck = request === stuckRequest && !requests.includes(request);
      requests.push(request);
      if (isStuck) await new Promise(() => {});
      await new Promise((resolve) => setTimeout(resolve, 30));
      const count = isSorted ? sortedCount : 150;
      const end = Math.min(offset + (isSorted ? 100 : pageSize), count);
      return {
        rows: Array.from({ length: end - offset }, (_, index) => ({
          id: String(offset + index),
          name: `Trick ${offset + index}`,
        })),
        nextOffset: end < count ? end : undefined,
      };
    }

    function Grid() {
      const [query, setQuery] = React.useState(config.defaultQuery);
      const tricks = useInfiniteQuery({
        queryKey: ["tricks", query],
        queryFn: ({ pageParam }) =>
          fetchPage(query.sorting.length > 0, pageParam),
        initialPageParam: 0,
        getNextPageParam: (page) => page.nextOffset,
        placeholderData: keepPreviousData,
        staleTime: Number.POSITIVE_INFINITY,
      });
      const data = React.useMemo(
        () => tricks.data?.pages.flatMap((page) => page.rows),
        [tricks.data],
      );
      const dataGrid = useDataGrid({
        queryState: { config, query, onQueryChange: setQuery },
        columns,
        data,
        isPlaceholderData: tricks.isPlaceholderData,
        isFetching: tricks.isFetching,
        error: tricks.error,
        loadMoreRows: tricks.hasNextPage
          ? () => tricks.fetchNextPage({ throwOnError: true })
          : undefined,
        getRowId: (row) => row.id,
      });
      Object.assign(grid, { table: dataGrid.table, refetch: tricks.refetch });
      return <DataGrid {...dataGrid} />;
    }

    render(
      <QueryClientProvider client={new QueryClient()}>
        <Grid />
      </QueryClientProvider>,
    );
    const { table, refetch } = grid;
    if (!table || !refetch) throw new Error("The grid didn't render");
    return {
      requests,
      table,
      refetch,
      sort: (sorting: typeof byName) => act(() => table.setSorting(sorting)),
      wait: () => act(() => new Promise((resolve) => setTimeout(resolve, 150))),
      scrollToEnd: () =>
        act(async () => {
          const dataGrid = screen.getByRole("grid");
          dataGrid.scrollTop = 90 * 36;
          fireEvent.scroll(dataGrid);
        }),
    };
  }

  it.each([
    ["with no more pages", 5],
    ["with more pages", 150],
  ])(
    "asks for the next page of a cached query after a sort %s",
    async (_, sortedCount) => {
      const grid = renderGrid({ pageSize: 12, sortedCount });
      grid.sort(byName);
      await grid.wait();
      expect(grid.requests).toEqual(["all 0", "sorted 0"]);

      grid.sort([]);
      await grid.wait();

      expect(grid.requests).toEqual(["all 0", "sorted 0", "all 12"]);
      expect(grid.table.getRowModel().rows).toHaveLength(24);
    },
  );

  it("asks again for a page that a refetch canceled", async () => {
    const grid = renderGrid({ stuckRequest: "all 100" });
    await grid.wait();
    await grid.scrollToEnd();
    await act(async () => void grid.refetch());

    await waitFor(
      () => expect(grid.table.getRowModel().rows).toHaveLength(150),
      { timeout: 3000 },
    );
    expect(grid.requests).toEqual(["all 0", "all 100", "all 0", "all 100"]);
  });

  it("takes back an edit whose save failed once the rows are refetched", async () => {
    const grid = renderGrid();
    await grid.wait();
    act(() => {
      grid.table.updateCells({
        rowId: "3",
        columnId: "name",
        value: "Unsaved",
      });
      grid.table.commitCellUpdates();
    });
    expect(screen.getByText("Unsaved")).toBeTruthy();

    await act(() => grid.refetch());

    await waitFor(() => expect(screen.getByText("Trick 3")).toBeTruthy());
  });
});
