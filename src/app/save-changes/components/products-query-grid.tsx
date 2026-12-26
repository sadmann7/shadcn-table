"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";

import { createProduct, fakeServer, type Product } from "../lib/fake-server";
import { productColumns } from "./product-columns";
import { ProductsGrid } from "./products-grid";

const emptyProducts: Product[] = [];

export function ProductsQueryGrid() {
  const queryClient = useQueryClient();
  const products = useQuery({
    queryKey: ["products"],
    queryFn: fakeServer.fetchProducts,
  });

  const { table, ...dataGridProps } = useDataGrid({
    data: products.data ?? emptyProducts,
    columns: productColumns,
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

  return <ProductsGrid table={table} {...dataGridProps} />;
}
