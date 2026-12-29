import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import {
  type ColumnDef,
  type ColumnFiltersState,
  functionalUpdate,
  type RowData,
  type SortingState,
  type TableState,
  type Updater,
} from "@tanstack/react-table";
import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { getRowsKey, usePendingQuery } from "@/hooks/use-pending-query";
import {
  applyQueryConfig,
  toGridFilters,
  toTableFilters,
} from "@/lib/data-grid-query";
import {
  type AnyDataTableConfig,
  type DataTableQueryState,
  getResolvedConfig,
} from "@/lib/data-table-config";
import { getColumnFiltersKey } from "@/lib/data-table-parsers";

interface UseDataGridQueryOptions<
  TData extends RowData,
  TConfig extends AnyDataTableConfig,
> {
  queryState: DataTableQueryState<TConfig> | undefined;
  columns: readonly ColumnDef<DataGridFeatures, TData>[];
  isFetching: boolean;
  enableSearch: boolean | undefined;
  batchUpdateDelay: number | undefined;
  state: Partial<TableState<DataGridFeatures>> | undefined;
  initialState: Partial<TableState<DataGridFeatures>> | undefined;
}

interface FiltersDraft {
  filters: ColumnFiltersState;
  queryFiltersKey: string;
}

export function useDataGridQuery<
  TData extends RowData,
  TConfig extends AnyDataTableConfig,
>({
  queryState,
  columns: columnsProp,
  isFetching,
  enableSearch,
  batchUpdateDelay,
  state: stateProp,
  initialState: initialStateProp,
}: UseDataGridQueryOptions<TData, TConfig>) {
  const {
    query,
    pendingQuery,
    isAwaitingAnswer,
    isAwaitingSend,
    getLatestQuery,
    updateQuery,
  } = usePendingQuery({ queryState, isFetching });
  const resolved = queryState && getResolvedConfig(queryState.config);
  const manualSearch = resolved
    ? !!enableSearch && resolved.enableGlobalFilter
    : undefined;

  const columns = React.useMemo(
    () =>
      resolved
        ? columnsProp.map((column) =>
            applyQueryConfig(column, resolved.columns),
          )
        : columnsProp,
    [columnsProp, resolved],
  );

  const queryFilters = query?.filters;
  const queryFiltersKey = getColumnFiltersKey(queryFilters ?? []);
  const [filtersDraft, setFiltersDraft] = React.useState<FiltersDraft | null>(
    null,
  );
  const latestFiltersRef = React.useRef<ColumnFiltersState | null>(null);
  useIsoLayoutEffect(() => {
    latestFiltersRef.current = null;
  });
  const columnFilters = React.useMemo(
    () =>
      filtersDraft?.queryFiltersKey === queryFiltersKey
        ? filtersDraft.filters
        : toGridFilters(queryFilters ?? []),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the key covers what the filters hold
    [filtersDraft, queryFiltersKey],
  );

  const sorting = query?.sorting;
  const searchQuery = manualSearch ? query?.globalFilter : undefined;
  const state = React.useMemo(
    () =>
      sorting
        ? {
            ...stateProp,
            sorting,
            columnFilters,
            ...(searchQuery !== undefined && { searchQuery }),
          }
        : stateProp,
    [stateProp, sorting, columnFilters, searchQuery],
  );

  const defaultSorting = resolved?.defaultQuery.sorting;
  const initialState = React.useMemo(
    () =>
      defaultSorting
        ? { ...initialStateProp, sorting: defaultSorting, columnFilters: [] }
        : initialStateProp,
    [initialStateProp, defaultSorting],
  );

  function getQueryOptions() {
    if (!query || !resolved) return;
    const { filterVariants } = resolved;
    return {
      state,
      initialState,
      manualSorting: true,
      manualFiltering: true,
      manualSearch,
      // An edit has to be reported before other rows can replace its row.
      batchUpdateDelay: batchUpdateDelay ?? 0,
      onSortingChange: (updater: Updater<SortingState>) => {
        const latest = getLatestQuery(query);
        updateQuery(query, {
          sorting: functionalUpdate(updater, latest.sorting),
        });
      },
      onColumnFiltersChange: (updater: Updater<ColumnFiltersState>) => {
        const filters = functionalUpdate(
          updater,
          latestFiltersRef.current ?? columnFilters,
        );
        latestFiltersRef.current = filters;
        const nextFilters = toTableFilters(filters, filterVariants);
        setFiltersDraft({
          filters,
          queryFiltersKey: getColumnFiltersKey(nextFilters),
        });
        updateQuery(query, { filters: nextFilters });
      },
      ...(manualSearch && {
        onSearchQueryChange: (updater: Updater<string>) => {
          const latest = getLatestQuery(query);
          const globalFilter = functionalUpdate(updater, latest.globalFilter);
          updateQuery(
            query,
            { globalFilter },
            { isTyped: globalFilter !== "" },
          );
        },
      }),
    };
  }

  return {
    columns,
    options: getQueryOptions(),
    rowsKey: query ? getRowsKey(query) : "",
    isRequesting: isFetching || isAwaitingAnswer,
    isAwaitingSend,
    isPending: pendingQuery !== null,
  };
}
