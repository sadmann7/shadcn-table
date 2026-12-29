import type { Metadata } from "next";

import { ProductsQueryGrid } from "../components/products-query-grid";

export const metadata: Metadata = {
  title: "saveChanges prototype with TanStack Query",
  robots: { index: false },
};

export default function SaveChangesQueryPage() {
  return (
    <>
      <h1 className="sr-only">saveChanges prototype with TanStack Query</h1>
      <ProductsQueryGrid />
    </>
  );
}
