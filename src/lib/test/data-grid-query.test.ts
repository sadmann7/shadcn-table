import type { ColumnDef } from "@tanstack/react-table";

import { describe, expect, it } from "vitest";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { FilterOperator, FilterValue } from "@/lib/data-grid-types";
import type { FilterVariant } from "@/lib/data-table-types";

import { getOperatorsForVariant } from "@/lib/data-grid-filters";
import {
  applyQueryConfig,
  toGridFilters,
  toTableFilters,
} from "@/lib/data-grid-query";
import { createDataTableConfig } from "@/lib/data-table-config";
import { matchesFilter } from "@/lib/data-table-filters";
import { FILTER_VARIANTS } from "@/lib/data-table-utils";

const VALUES: Record<FilterVariant, FilterValue["value"]> = {
  text: "ollie",
  number: 5,
  date: "2026-05-04",
  boolean: undefined,
  select: "a",
};

function getFilterValue(
  variant: FilterVariant,
  operator: FilterOperator,
): FilterValue {
  if (["isEmpty", "isNotEmpty", "isTrue", "isFalse"].includes(operator)) {
    return { operator };
  }
  if (operator === "isAnyOf" || operator === "isNoneOf") {
    return { operator, value: ["a", "b"] };
  }
  const value = VALUES[variant];
  if (operator !== "isBetween") return { operator, value };
  return {
    operator,
    value,
    endValue: variant === "number" ? 9 : "2026-05-08",
  };
}

describe("data grid query", () => {
  it.each(FILTER_VARIANTS)(
    "keeps every %s filter the grid offers through the query",
    (variant) => {
      for (const { value: operator } of getOperatorsForVariant(variant)) {
        const filters = [
          { id: "field", value: getFilterValue(variant, operator) },
        ];
        const tableFilters = toTableFilters(filters, { field: variant });

        expect(tableFilters).toHaveLength(1);
        expect(toGridFilters(tableFilters)).toEqual(filters);
      }
    },
  );

  it("sends no filter that is still being filled in", () => {
    const variants = { title: "text", score: "number" } as const;

    expect(
      toTableFilters(
        [
          { id: "title", value: { operator: "contains", value: "" } },
          { id: "score", value: { operator: "isBetween", value: 5 } },
        ],
        variants,
      ),
    ).toEqual([]);
  });

  it("matches the start and the end of a text", () => {
    const filter = { variant: "text", value: "OLL" } as const;

    expect(matchesFilter("Ollie", { ...filter, operator: "startsWith" })).toBe(
      true,
    );
    expect(matchesFilter("Ollie", { ...filter, operator: "endsWith" })).toBe(
      false,
    );
  });

  it("keeps a starts with filter through the URL", () => {
    const config = createDataTableConfig<{ title: string }>()({
      columns: { title: { variant: "text" } },
    });
    const filters = toTableFilters(
      [{ id: "title", value: { operator: "startsWith", value: "ol" } }],
      { title: "text" },
    );
    const search = config.serialize({
      filters: filters.map((filter) => ({ ...filter, id: "title" as const })),
    });

    expect(toGridFilters(config.parse(search).filters)).toEqual([
      { id: "title", value: { operator: "startsWith", value: "ol" } },
    ]);
  });

  it("only sorts and filters the columns the config lists", () => {
    const columns: ColumnDef<DataGridFeatures, Record<string, string>>[] = [
      { id: "title", accessorKey: "title", meta: { variant: "long-text" } },
      { id: "notes", accessorKey: "notes" },
    ];

    expect(
      columns.map((column) =>
        applyQueryConfig(column, { title: { variant: "text" } }),
      ),
    ).toEqual([
      { ...columns[0], enableSorting: true, enableColumnFilter: true },
      { ...columns[1], enableSorting: false, enableColumnFilter: false },
    ]);
  });
});
