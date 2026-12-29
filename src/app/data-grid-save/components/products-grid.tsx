"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { useWindowSize } from "@/hooks/use-window-size";
import { DataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { getDataGridSelectColumn } from "@/registry/bases/radix/components/data-grid/data-grid-select-column";
import { useDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";

import {
  categories,
  createProduct,
  fakeServer,
  type Product,
} from "../lib/fake-server";
import { ServerPanel } from "./server-panel";

const columnHelper = createColumnHelper<DataGridFeatures, Product>();
const columns = columnHelper.columns([
  getDataGridSelectColumn<Product>({ enableRowMarkers: true }),
  columnHelper.accessor("name", {
    header: "Name",
    minSize: 200,
    meta: { label: "Name", variant: "text" },
  }),
  columnHelper.accessor("price", {
    header: "Price",
    minSize: 110,
    meta: {
      label: "Price",
      variant: "number",
      min: 0,
      format: { style: "currency", currency: "USD", maximumFractionDigits: 0 },
    },
  }),
  columnHelper.accessor("stock", {
    header: "Stock",
    minSize: 110,
    meta: { label: "Stock", variant: "number", min: 0 },
  }),
  columnHelper.accessor("notes", {
    header: "Notes",
    minSize: 200,
    meta: { label: "Notes", variant: "long-text" },
  }),
  columnHelper.accessor("category", {
    header: "Category",
    minSize: 140,
    meta: {
      label: "Category",
      variant: "select",
      options: categories.map((value) => ({ label: value, value })),
    },
  }),
]);
const emptyProducts: Product[] = [];

export function ProductsGrid() {
  const windowSize = useWindowSize({ defaultHeight: 760 });
  const height = Math.max(400, windowSize.height - 130);
  const queryClient = useQueryClient();
  const products = useQuery({
    queryKey: ["products"],
    queryFn: fakeServer.fetchProducts,
  });

  const { table, ...dataGridProps } = useDataGrid({
    data: products.data ?? emptyProducts,
    columns,
    getRowId: (row) => row.id,
    createRow: createProduct,
    enableRowDeletion: true,
    enablePaste: true,
    saveChanges: async (details) => {
      try {
        return await fakeServer.saveProducts(details);
      } finally {
        void queryClient.invalidateQueries({ queryKey: ["products"] });
      }
    },
  });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <DataGrid
        {...dataGridProps}
        table={table}
        height={height}
        stretchColumns
        aria-label="Products"
      />
      <ServerPanel height={height} isSaving={table.getIsSaving()} />
    </div>
  );
}
