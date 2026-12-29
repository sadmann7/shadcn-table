import {
  type ColumnFiltersState,
  functionalUpdate,
  type PaginationState,
  type RowData,
  type SortingState,
  type TableOptions,
  type TableState,
  type Updater,
  useTable,
} from "@tanstack/react-table";
import * as React from "react";

import type {
  ColumnFilterItem,
  DataTableFacets,
  DataTableQuery,
  DataTableStatus,
  FilterVariant,
  JoinOperator,
} from "@/lib/data-table-types";

import {
  getChangedFilterIds,
  getQueryKey,
  getRowsKey,
  type QueryChangeKind,
  usePendingQuery,
} from "@/hooks/use-pending-query";
import {
  type AnyDataTableConfig,
  applyColumnConfig,
  applyColumnFacet,
  applyLocalColumnRules,
  type DataTableConfigRow,
  type DataTableQueryState,
  getColumnRuleWarnings,
  getResolvedConfig,
  type InferDataTableFacets,
  type ResolvedConfig,
} from "@/lib/data-table-config";
import {
  type DataTableFeatures,
  dataTableFeatures,
} from "@/lib/data-table-features";
import { getColumnFiltersKey } from "@/lib/data-table-parsers";
import {
  asFilterItems,
  DEFAULT_PAGE_SIZE_OPTIONS,
  getActiveFilters,
} from "@/lib/data-table-utils";

// Vite apps have no Node types.
declare const process: { env: { NODE_ENV?: string } };

const TYPED_VARIANTS = new Set<FilterVariant | undefined>(["text", "number"]);
const EMPTY_ROWS: never[] = [];

type InitialTableState = Partial<TableState<DataTableFeatures>>;

type QueryStateKey =
  | "columnFilters"
  | "globalFilter"
  | "sorting"
  | "pagination"
  | "joinOperator";

type ManagedTableOption =
  | "data"
  | "state"
  | "onPaginationChange"
  | "onSortingChange"
  | "onColumnFiltersChange"
  | "onGlobalFilterChange"
  | "onJoinOperatorChange"
  | "pageCount"
  | "rowCount"
  | "features"
  | "initialState"
  | "enableGlobalFilter"
  | "pageSizeOptions"
  | "manualFiltering"
  | "manualPagination"
  | "autoResetPageIndex"
  | "manualSorting"
  | "status";

type DataTableBaseProps<TData extends RowData> = Omit<
  TableOptions<DataTableFeatures, TData>,
  ManagedTableOption
> & {
  data: readonly TData[] | undefined;
};

interface LocalQueryProps {
  queryState?: undefined;
  mode?: undefined;
  rowCount?: undefined;
  facets?: DataTableFacets;
  enableGlobalFilter?: boolean;
  pageSizeOptions?: readonly number[];
  initialState?: InitialTableState;
}

interface ControlledQueryProps<
  TData extends RowData,
  TConfig extends AnyDataTableConfig,
> {
  queryState: DataTableQueryState<TConfig> & {
    config: DataTableConfigRow<NoInfer<TData>>;
  };
  facets?: InferDataTableFacets<TConfig>;
  enableGlobalFilter?: never;
  pageSizeOptions?: never;
  initialState?: Omit<InitialTableState, QueryStateKey>;
}

type UseDataTableProps<
  TData extends RowData,
  TConfig extends AnyDataTableConfig = AnyDataTableConfig<TData>,
> = DataTableBaseProps<TData> &
  (
    | LocalQueryProps
    | (ControlledQueryProps<TData, TConfig> & {
        mode?: "server";
        rowCount?: number;
      })
    | (ControlledQueryProps<TData, TConfig> & {
        mode: "client";
        rowCount?: never;
      })
  );

interface SettledRows {
  data: unknown;
  queryKey: string;
}

interface FiltersDraft {
  filters: ColumnFiltersState;
  queryFiltersKey: string;
}

function useDataTable<
  TData extends RowData,
  TConfig extends AnyDataTableConfig = AnyDataTableConfig<TData>,
>({
  queryState,
  mode,
  rowCount,
  facets,
  data,
  isFetching: isFetchingProp,
  error,
  onRetry,
  columns,
  initialState,
  enableGlobalFilter = false,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  ...props
}: UseDataTableProps<TData, TConfig>) {
  const isFetching = isFetchingProp ?? queryState?.isPending ?? false;
  const resolved = queryState
    ? getResolvedConfig(queryState.config)
    : undefined;
  const isManual = resolved !== undefined && mode !== "client";
  const configColumns = resolved?.columns;

  const tableColumns = React.useMemo(() => {
    const ruledColumns = configColumns
      ? columns.map((column) => applyColumnConfig(column, configColumns))
      : columns.map(applyLocalColumnRules);
    return facets
      ? ruledColumns.map((column) => applyColumnFacet(column, facets))
      : ruledColumns;
  }, [columns, configColumns, facets]);

  const warnedKeysRef = React.useRef(new Set<string>());
  React.useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    for (const { key, message } of getColumnRuleWarnings(
      columns,
      configColumns,
    )) {
      if (warnedKeysRef.current.has(key)) continue;
      warnedKeysRef.current.add(key);
      console.warn(message);
    }
  }, [columns, configColumns]);

  const initialTableState: InitialTableState | undefined = resolved
    ? {
        ...initialState,
        sorting: resolved.defaultQuery.sorting,
        pagination: { pageIndex: 0, pageSize: resolved.defaultQuery.perPage },
        joinOperator: resolved.defaultQuery.joinOperator,
      }
    : initialState;

  const {
    query,
    queryKey,
    pendingQuery,
    isAwaitingAnswer,
    isAwaitingSend,
    getLatestQuery,
    updateQuery,
  } = usePendingQuery({ queryState, isFetching });

  const latestFiltersRef = React.useRef<ColumnFiltersState | null>(null);
  const movedFromRef = React.useRef<string | null>(null);
  const settledRowsRef = React.useRef<SettledRows | null>(null);

  React.useLayoutEffect(() => {
    latestFiltersRef.current = null;
  });

  const hasError = error !== undefined && error !== null;
  const isRequesting = isFetching || (isManual && isAwaitingAnswer);
  const status = getDataTableStatus({
    hasData: data !== undefined,
    isFetching: isRequesting || (isManual && isAwaitingSend),
    hasError,
  });

  const perPage = query?.perPage ?? 0;
  const page = query?.page ?? 1;
  const pagination = React.useMemo<PaginationState>(
    () => ({ pageIndex: page - 1, pageSize: perPage }),
    [page, perPage],
  );

  const queryFilters = query?.filters ?? [];
  const queryFiltersKey = getColumnFiltersKey(queryFilters);
  const [filtersDraft, setFiltersDraft] = React.useState<FiltersDraft | null>(
    null,
  );
  const columnFilters =
    filtersDraft?.queryFiltersKey === queryFiltersKey
      ? filtersDraft.filters
      : queryFilters;

  function changeQuery(
    current: DataTableQuery,
    patch: Partial<DataTableQuery>,
    kind?: QueryChangeKind,
  ) {
    movedFromRef.current = null;
    updateQuery(current, patch, kind);
  }

  function getControlledOptions(
    current: DataTableQuery,
    { filterVariants, enableGlobalFilter }: ResolvedConfig,
  ) {
    const globalFilter = enableGlobalFilter ? current.globalFilter : "";

    function onPaginationChange(updater: Updater<PaginationState>) {
      const latest = getLatestQuery(current);
      const next = functionalUpdate(updater, {
        pageIndex: latest.page - 1,
        pageSize: latest.perPage,
      });
      const isRowCountCurrent =
        rowCount !== undefined && getRowsKey(latest) === getRowsKey(current);
      const lastPage = isRowCountCurrent
        ? Math.max(Math.ceil(rowCount / next.pageSize), 1)
        : Number.POSITIVE_INFINITY;
      changeQuery(current, {
        page: Math.min(next.pageIndex + 1, lastPage),
        perPage: next.pageSize,
      });
    }

    function onSortingChange(updater: Updater<SortingState>) {
      const { sorting } = getLatestQuery(current);
      changeQuery(current, { sorting: functionalUpdate(updater, sorting) });
    }

    function onJoinOperatorChange(updater: Updater<JoinOperator>) {
      const { joinOperator } = getLatestQuery(current);
      changeQuery(current, {
        joinOperator: functionalUpdate(updater, joinOperator),
      });
    }

    function onGlobalFilterChange(updater: Updater<unknown>) {
      if (!enableGlobalFilter) return;
      const latest = getLatestQuery(current);
      const value = getGlobalFilterValue(
        functionalUpdate(updater, latest.globalFilter),
      );
      changeQuery(current, { globalFilter: value }, { isTyped: value !== "" });
    }

    function onColumnFiltersChange(updater: Updater<ColumnFiltersState>) {
      const filters = functionalUpdate(
        updater,
        latestFiltersRef.current ?? columnFilters,
      );
      latestFiltersRef.current = filters;
      const activeFilters = getActiveFilters(asFilterItems(filters)).filter(
        (filter) => Object.hasOwn(filterVariants, filter.id),
      );
      const nextFiltersKey = getColumnFiltersKey(activeFilters);
      setFiltersDraft({ filters, queryFiltersKey: nextFiltersKey });

      const latestFilters = getLatestQuery(current).filters;
      const changedIds = getChangedFilterIds(latestFilters, activeFilters);
      const isReorder = changedIds.length === 0;
      if (
        isReorder &&
        getFilterColumnOrder(activeFilters) ===
          getFilterColumnOrder(latestFilters)
      ) {
        return;
      }

      const isTyped =
        !isReorder &&
        activeFilters.length >= latestFilters.length &&
        changedIds.every(
          (id) =>
            TYPED_VARIANTS.has(filterVariants[id]) &&
            getHasSameOperators(latestFilters, activeFilters, id),
        );
      changeQuery(current, { filters: activeFilters }, { isTyped, isReorder });
    }

    return {
      state: {
        pagination,
        sorting: current.sorting,
        columnFilters,
        joinOperator: current.joinOperator,
        globalFilter,
      },
      onPaginationChange,
      onSortingChange,
      onColumnFiltersChange,
      onJoinOperatorChange,
      onGlobalFilterChange,
    };
  }

  const table = useTable(
    {
      ...props,
      data: data ?? EMPTY_ROWS,
      features: dataTableFeatures,
      columns: tableColumns,
      enableGlobalFilter: resolved
        ? resolved.enableGlobalFilter
        : enableGlobalFilter,
      pageSizeOptions: resolved ? resolved.pageSizeOptions : pageSizeOptions,
      initialState: initialTableState,
      status,
      isFetching: isRequesting,
      error: hasError ? error : undefined,
      onRetry,
      ...(resolved && query
        ? getControlledOptions(query, resolved)
        : undefined),
      pageCount: isManual
        ? getUnknownTotalPageCount(
            data?.length ?? 0,
            rowCount,
            page,
            perPage,
            status,
          )
        : undefined,
      rowCount: isManual ? rowCount : undefined,
      autoResetPageIndex: false,
      manualPagination: isManual,
      manualSorting: isManual,
      manualFiltering: isManual,
    },
    selectTableState,
  );

  React.useLayoutEffect(() => {
    if (isManual) {
      if (status !== "idle") {
        settledRowsRef.current = null;
        return;
      }
      // `query` can change before `isFetching` does.
      const shownKey = query ? getQueryKey(query) : "";
      if (settledRowsRef.current?.data !== data) {
        settledRowsRef.current = { data, queryKey: shownKey };
      }
      if (settledRowsRef.current?.queryKey !== shownKey) return;
      if (rowCount === undefined) return;
    } else if (data === undefined || isFetching) return;
    const lastPageIndex = Math.max(table.getPageCount() - 1, 0);
    const hasServerRows = isManual && data?.length !== 0;
    if (hasServerRows || table.state.pagination.pageIndex <= lastPageIndex) {
      if (!pendingQuery) movedFromRef.current = null;
      return;
    }
    if (!query) {
      table.setPageIndex(lastPageIndex);
      return;
    }
    // An app that refuses the move isn't asked again until something changes.
    const moveKey = `${queryKey}:${lastPageIndex}`;
    if (movedFromRef.current === moveKey) return;
    movedFromRef.current = moveKey;
    updateQuery(query, { page: lastPageIndex + 1 }, { isReplace: true });
  });

  return { table };
}

interface DataTableStatusInput {
  hasData: boolean;
  isFetching: boolean;
  hasError: boolean;
}

function getDataTableStatus({
  hasData,
  isFetching,
  hasError,
}: DataTableStatusInput): DataTableStatus {
  if (hasError && !isFetching) return "error";
  if (!hasData) return "loading";
  if (isFetching) return "refreshing";
  return "idle";
}

function getUnknownTotalPageCount(
  rowsOnPage: number,
  rowCount: number | undefined,
  page: number,
  perPage: number,
  status: DataTableStatus,
) {
  if (rowCount !== undefined) return undefined;
  return status === "idle" && rowsOnPage < perPage ? page : -1;
}

function getHasSameOperators(
  previous: ColumnFilterItem[],
  next: ColumnFilterItem[],
  id: string,
) {
  const previousOperators = previous
    .filter((filter) => filter.id === id)
    .map((filter) => filter.operator);
  if (previousOperators.length === 0) return true;
  const nextOperators = next
    .filter((filter) => filter.id === id)
    .map((filter) => filter.operator);
  return JSON.stringify(previousOperators) === JSON.stringify(nextOperators);
}

function getFilterColumnOrder(filters: ColumnFilterItem[]) {
  return JSON.stringify([...new Set(filters.map((filter) => filter.id))]);
}

function getGlobalFilterValue(value: unknown) {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
}

function selectTableState(state: TableState<DataTableFeatures>) {
  return {
    columnFilters: state.columnFilters,
    globalFilter: state.globalFilter,
    joinOperator: state.joinOperator,
    pagination: state.pagination,
    sorting: state.sorting,
  };
}

export { useDataTable, type UseDataTableProps };
