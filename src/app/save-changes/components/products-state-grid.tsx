"use client";

import * as React from "react";

import { useDataGrid } from "@/registry/bases/radix/hooks/use-data-grid";

import { createProduct, fakeServer, type Product } from "../lib/fake-server";
import { productColumns } from "./product-columns";
import { ProductsGrid } from "./products-grid";

export function ProductsStateGrid() {
  const [data, setData] = React.useState<Product[]>(
    () => fakeServer.getInitialState().products,
  );
  const lastFetchRef = React.useRef(0);

  async function refetch() {
    const fetchId = ++lastFetchRef.current;
    const products = await fakeServer.fetchProducts();
    if (fetchId === lastFetchRef.current) setData(products);
  }

  const { table, ...dataGridProps } = useDataGrid({
    data,
    columns: productColumns,
    getRowId: (row) => row.id,
    createRow: createProduct,
    enableRowDeletion: true,
    enablePaste: true,
    enableSearch: true,
    initialState: { columnPinning: { start: ["select"], end: [] } },
    saveChanges: async (details) => {
      try {
        return await fakeServer.saveProducts(details);
      } finally {
        void refetch();
      }
    },
  });

  return <ProductsGrid table={table} {...dataGridProps} />;
}
