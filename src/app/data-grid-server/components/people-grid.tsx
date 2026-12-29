"use client";

import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { useWindowSize } from "@/hooks/use-window-size";
import { getFilterFn } from "@/lib/data-grid-filters";
import { DataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { DataGridFilterMenu } from "@/registry/bases/radix/components/data-grid/data-grid-filter-menu";
import { getDataGridSelectColumn } from "@/registry/bases/radix/components/data-grid/data-grid-select-column";
import { DataGridSortMenu } from "@/registry/bases/radix/components/data-grid/data-grid-sort-menu";
import { useDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";

import { departments, type Person } from "../../data-grid/lib/seeds";
import { fakeServer, peopleConfig, type PeoplePage } from "../lib/fake-server";
import { ServerControls } from "./server-controls";

const columnHelper = createColumnHelper<DataGridFeatures, Person>();
const filterFn = getFilterFn<Person>();
const columns = columnHelper.columns([
  getDataGridSelectColumn<Person>({ enableRowMarkers: true, size: 64 }),
  columnHelper.accessor("name", {
    header: "Name",
    minSize: 180,
    filterFn,
    meta: { label: "Name", variant: "text" },
  }),
  columnHelper.accessor("age", {
    header: "Age",
    minSize: 100,
    filterFn,
    meta: { label: "Age", variant: "number" },
  }),
  columnHelper.accessor("email", {
    header: "Email",
    minSize: 240,
    filterFn,
    meta: { label: "Email", variant: "text" },
  }),
  columnHelper.accessor("department", {
    header: "Department",
    minSize: 160,
    filterFn,
    meta: {
      label: "Department",
      variant: "select",
      options: departments.map((value) => ({ label: value, value })),
    },
  }),
  columnHelper.accessor("salary", {
    header: "Salary",
    minSize: 140,
    filterFn,
    meta: { label: "Salary", variant: "number" },
  }),
  columnHelper.accessor("isActive", {
    header: "Active",
    minSize: 100,
    filterFn,
    meta: { label: "Active", variant: "boolean" },
  }),
  columnHelper.accessor("startDate", {
    header: "Start date",
    minSize: 150,
    filterFn,
    meta: { label: "Start date", variant: "date" },
  }),
  columnHelper.accessor("feedback", {
    header: "Feedback",
    minSize: 220,
    filterFn,
    meta: { label: "Feedback", variant: "long-text" },
  }),
]);

export function PeopleGrid() {
  const windowSize = useWindowSize({ defaultHeight: 760 });
  const [query, setQuery] = React.useState(peopleConfig.defaultQuery);
  const queryClient = useQueryClient();
  const queryKey = ["people", query];
  const people = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fakeServer.fetchPeople(query, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const data = React.useMemo(
    () => people.data?.pages.flatMap((page) => page.rows),
    [people.data],
  );

  const { table, ...dataGridProps } = useDataGrid({
    data,
    columns,
    queryState: { config: peopleConfig, query, onQueryChange: setQuery },
    isFetching: people.isFetching && !people.isFetchingNextPage,
    error: people.isFetchNextPageError ? null : people.error,
    onRetry: () => void people.refetch(),
    rowCount: people.data?.pages[0]?.rowCount,
    loadMoreRows: people.hasNextPage
      ? () => people.fetchNextPage({ throwOnError: true })
      : undefined,
    getRowId: (row) => row.id,
    enableSearch: true,
    enablePaste: true,
    onDataChange: (rows, { changes }) => {
      fakeServer.savePeople(changes);
      const rowsById = new Map(rows.map((row) => [row.id, row]));
      queryClient.setQueryData<InfiniteData<PeoplePage, number>>(
        queryKey,
        (current) =>
          current && {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              rows: page.rows.map((row) => rowsById.get(row.id) ?? row),
            })),
          },
      );
    },
  });

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <ServerControls />
        <div className="ms-auto flex gap-2">
          <DataGridFilterMenu table={table} align="end" />
          <DataGridSortMenu table={table} align="end" />
        </div>
      </div>
      <DataGrid
        {...dataGridProps}
        table={table}
        height={Math.max(400, windowSize.height - 170)}
        stretchColumns
        aria-label="People"
      />
    </div>
  );
}
