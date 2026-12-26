"use client";

import { Subscribe, type Table } from "@tanstack/react-table";
import { ClipboardCopy, Redo2, Trash2, Undo2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { useWindowSize } from "@/hooks/use-window-size";
import { getIsSameCellValue } from "@/lib/data-grid-utils";
import { DataGrid } from "@/registry/bases/radix/components/data-grid/data-grid";
import { Button } from "@/registry/bases/radix/ui/button";

import {
  fakeServer,
  getProductsAsText,
  type Product,
} from "../lib/fake-server";
import { ServerPanel } from "./server-panel";

interface ProductsGridProps extends Omit<
  React.ComponentProps<typeof DataGrid<Product>>,
  "table"
> {
  table: Table<DataGridFeatures, Product>;
}

export function ProductsGrid({ table, ...props }: ProductsGridProps) {
  const windowSize = useWindowSize({ defaultHeight: 760 });
  const height = Math.max(400, windowSize.height - 150);

  return (
    <div className="container grid gap-4 py-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Subscribe source={table.store}>
            {() => (
              <>
                <Button
                  variant="outline"
                  disabled={!table.getCanUndo()}
                  onClick={() => table.undo()}
                >
                  <Undo2 />
                  Undo
                </Button>
                <Button
                  variant="outline"
                  disabled={!table.getCanRedo()}
                  onClick={() => table.redo()}
                >
                  <Redo2 />
                  Redo
                </Button>
                <Button
                  variant="outline"
                  disabled={!table.getIsSomeRowsSelected()}
                  onClick={() =>
                    table.deleteRows(
                      table.getSelectedRowModel().rows.map((row) => row.id),
                    )
                  }
                >
                  <Trash2 />
                  Delete selected
                </Button>
              </>
            )}
          </Subscribe>
          <Button variant="outline" onClick={() => void onCopy()}>
            <ClipboardCopy />
            Copy 500 cells
          </Button>
          <div className="ms-auto">
            <SaveStatus table={table} />
          </div>
        </div>
        <DataGrid
          {...props}
          table={table}
          height={height}
          stretchColumns
          aria-label="Products"
        />
      </div>
      <ServerPanel height={height + 52} />
    </div>
  );
}

async function onCopy() {
  await navigator.clipboard.writeText(getProductsAsText(100));
  toast.success("Copied 500 cells. Select a Name cell and paste.");
}

function SaveStatus({ table }: Pick<ProductsGridProps, "table">) {
  return (
    <Subscribe source={table.store} selector={() => table.getIsSaving()}>
      {(isSaving) => (
        <output className="text-sm text-muted-foreground">
          {isSaving
            ? "Saving…"
            : getIsSameAsServer(table)
              ? "Saved"
              : "The screen differs from the server"}
        </output>
      )}
    </Subscribe>
  );
}

function getIsSameAsServer(table: Table<DataGridFeatures, Product>) {
  const { rows } = table.getCoreRowModel();
  const { products } = fakeServer.getState();
  const productsById = new Map(
    products.map((product) => [product.id, product]),
  );
  return (
    rows.length === products.length &&
    rows.every(({ id, original }) =>
      getIsSameCellValue(original, productsById.get(id)),
    )
  );
}
