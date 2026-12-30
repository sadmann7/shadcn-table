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

  async function renderGrid({
    pageSize,
    sortedCount,
  }: {
    pageSize: number;
    sortedCount: number;
  }) {
    const requests: string[] = [];
    const grid: {
      table?: ReturnType<typeof useDataGrid<Trick>>["table"];
      refetch?: () => Promise<unknown>;
    } = {};

    async function fetchPage(isSorted: boolean, offset: number) {
      requests.push(`${isSorted ? "sorted" : "all"} ${offset}`);
      await new Promise((resolve) => setTimeout(resolve, 30));
      const count = isSorted ? sortedCount : 150;
      const end = Math.min(offset + pageSize, count);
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
        structuralSharing: false,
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
    await waitFor(() => expect(screen.getByText("Trick 0")).toBeTruthy());
    const { table, refetch } = grid;
    if (!table || !refetch) throw new Error("The grid didn't render");
    return {
      requests,
      table,
      refetch,
      sort: async (sorting: typeof byName) => {
        act(() => table.setSorting(sorting));
        await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
      },
      scrollToEnd: () =>
        act(async () => {
          const dataGrid = screen.getByRole("grid");
          dataGrid.scrollTop = 90 * 36;
          fireEvent.scroll(dataGrid);
        }),
    };
  }

  it("asks for the next page of a cached query after a shorter sort", async () => {
    const grid = await renderGrid({ pageSize: 100, sortedCount: 5 });
    await grid.sort(byName);
    await grid.sort([]);
    await grid.scrollToEnd();

    await waitFor(() =>
      expect(grid.requests).toEqual(["all 0", "sorted 0", "all 100"]),
    );
  });

  it("asks for a page of the new sort, not the old one", async () => {
    const grid = await renderGrid({ pageSize: 24, sortedCount: 30 });
    const { requests } = grid;
    await grid.sort(byName);
    requests.length = 0;
    await grid.sort([]);
    await grid.scrollToEnd();
    await waitFor(() => expect(requests.length).toBeGreaterThan(0));

    expect(requests.every((request) => request.startsWith("all"))).toBe(true);
  });

  it("asks again for a page that a refetch canceled", async () => {
    const grid = await renderGrid({ pageSize: 100, sortedCount: 5 });
    await grid.scrollToEnd();
    await act(async () => void grid.refetch());

    await waitFor(
      () => expect(grid.table.getRowModel().rows).toHaveLength(150),
      { timeout: 3000 },
    );
    expect(grid.requests).toEqual(["all 0", "all 100", "all 0", "all 100"]);
  });

  it("takes back an edit whose save failed once the rows are refetched", async () => {
    const grid = await renderGrid({ pageSize: 100, sortedCount: 5 });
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
