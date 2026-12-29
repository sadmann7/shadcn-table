import type {
  ColumnDef,
  ColumnFilter,
  ColumnFiltersState,
  RowData,
} from "@tanstack/react-table";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type {
  FilterValue,
  FilterOperator as GridFilterOperator,
} from "@/lib/data-grid-types";
import type {
  ColumnFilterItem,
  DataTableColumnConfig,
  FilterOperator,
  FilterVariant,
} from "@/lib/data-table-types";

import {
  getActiveFilters,
  getColumnId,
  normalizeColumnFilter,
} from "@/lib/data-table-utils";

const TABLE_OPERATORS: Record<GridFilterOperator, FilterOperator> = {
  contains: "iLike",
  notContains: "notILike",
  startsWith: "startsWith",
  endsWith: "endsWith",
  equals: "eq",
  notEquals: "ne",
  lessThan: "lt",
  lessThanOrEqual: "lte",
  greaterThan: "gt",
  greaterThanOrEqual: "gte",
  before: "lt",
  onOrBefore: "lte",
  after: "gt",
  onOrAfter: "gte",
  isBetween: "isBetween",
  is: "eq",
  isNot: "ne",
  isAnyOf: "inArray",
  isNoneOf: "notInArray",
  isTrue: "eq",
  isFalse: "eq",
  isEmpty: "isEmpty",
  isNotEmpty: "isNotEmpty",
};

const GRID_OPERATORS: Record<FilterOperator, GridFilterOperator> = {
  iLike: "contains",
  notILike: "notContains",
  startsWith: "startsWith",
  endsWith: "endsWith",
  eq: "equals",
  ne: "notEquals",
  lt: "lessThan",
  lte: "lessThanOrEqual",
  gt: "greaterThan",
  gte: "greaterThanOrEqual",
  isBetween: "isBetween",
  inArray: "isAnyOf",
  notInArray: "isNoneOf",
  isEmpty: "isEmpty",
  isNotEmpty: "isNotEmpty",
};

const GRID_OPERATORS_BY_VARIANT: Partial<
  Record<FilterVariant, Partial<Record<FilterOperator, GridFilterOperator>>>
> = {
  date: { lt: "before", lte: "onOrBefore", gt: "after", gte: "onOrAfter" },
  select: { eq: "is", ne: "isNot" },
};

export function applyQueryConfig<TData extends RowData>(
  column: ColumnDef<DataGridFeatures, TData>,
  configs: Record<string, DataTableColumnConfig>,
): ColumnDef<DataGridFeatures, TData> {
  if ("columns" in column && column.columns) {
    return {
      ...column,
      columns: column.columns.map((child) => applyQueryConfig(child, configs)),
    };
  }

  const columnId = getColumnId(column) ?? "";
  const config = Object.hasOwn(configs, columnId) ? configs[columnId] : null;
  return {
    ...column,
    enableSorting:
      !!config &&
      config.enableSorting !== false &&
      column.enableSorting !== false,
    enableColumnFilter:
      !!config?.variant && column.enableColumnFilter !== false,
  };
}

export function toTableFilters(
  filters: ColumnFiltersState,
  variants: Record<string, FilterVariant>,
): ColumnFilterItem[] {
  return getActiveFilters(
    filters.flatMap((filter) => {
      const variant = variants[filter.id];
      return variant ? [toTableFilter(filter, variant)] : [];
    }),
  );
}

export function toGridFilters(filters: ColumnFilterItem[]): ColumnFiltersState {
  return filters.map((filter) => ({
    id: filter.id,
    value: toGridFilterValue(filter),
  }));
}

function toTableFilter(
  { id, value: filterValue }: ColumnFilter,
  variant: FilterVariant,
) {
  const { operator, value, endValue } = filterValue as FilterValue;
  return normalizeColumnFilter(
    { id, operator: TABLE_OPERATORS[operator], value: getTableValue() },
    variant,
  );

  function getTableValue() {
    if (operator === "isTrue") return "true";
    if (operator === "isFalse") return "false";
    if (operator !== "isBetween") return value ?? "";
    const isComplete = (value ?? "") !== "" && (endValue ?? "") !== "";
    return isComplete ? [value, endValue] : "";
  }
}

function toGridFilterValue({
  operator,
  variant,
  value,
}: ColumnFilterItem): FilterValue {
  if (variant === "boolean") {
    const isTrue = (operator === "eq") === (value === "true");
    return { operator: isTrue ? "isTrue" : "isFalse" };
  }

  const gridOperator =
    GRID_OPERATORS_BY_VARIANT[variant]?.[operator] ?? GRID_OPERATORS[operator];
  if (operator === "isEmpty" || operator === "isNotEmpty") {
    return { operator: gridOperator };
  }

  const toValue = (item = "") =>
    variant === "number" && item !== "" ? Number(item) : item;
  if (operator === "isBetween" && Array.isArray(value)) {
    return {
      operator: gridOperator,
      value: toValue(value[0]),
      endValue: toValue(value[1]),
    };
  }
  return {
    operator: gridOperator,
    value: Array.isArray(value) ? value : toValue(value),
  };
}
