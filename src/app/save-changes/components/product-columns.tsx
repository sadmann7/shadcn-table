import { createColumnHelper } from "@tanstack/react-table";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { getDataGridSelectColumn } from "@/registry/bases/radix/components/data-grid/data-grid-select-column";

import { categories, type Product } from "../lib/fake-server";

const columnHelper = createColumnHelper<DataGridFeatures, Product>();

export const productColumns = columnHelper.columns([
  getDataGridSelectColumn<Product>({ enableRowMarkers: true }),
  columnHelper.accessor("name", {
    id: "name",
    header: "Name",
    minSize: 200,
    meta: { label: "Name", variant: "text" },
  }),
  columnHelper.accessor("category", {
    id: "category",
    header: "Category",
    minSize: 140,
    meta: {
      label: "Category",
      variant: "select",
      options: categories.map((value) => ({ label: value, value })),
    },
  }),
  columnHelper.accessor("price", {
    id: "price",
    header: "Price",
    minSize: 110,
    meta: {
      label: "Price",
      variant: "number",
      min: 0,
      format: {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      },
    },
  }),
  columnHelper.accessor("stock", {
    id: "stock",
    header: "Stock",
    minSize: 110,
    meta: { label: "Stock", variant: "number", min: 0 },
  }),
  columnHelper.accessor("supplier", {
    id: "supplier",
    header: "Supplier",
    minSize: 140,
    meta: { label: "Supplier", variant: "text" },
  }),
  columnHelper.accessor("notes", {
    id: "notes",
    header: "Notes",
    minSize: 200,
    meta: { label: "Notes", variant: "long-text" },
  }),
]);
