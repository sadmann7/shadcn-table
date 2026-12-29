import type { Metadata } from "next";

import { ProductsStateGrid } from "./components/products-state-grid";

export const metadata: Metadata = {
  title: "saveChanges prototype",
  robots: { index: false },
};

export default function SaveChangesPage() {
  return (
    <>
      <h1 className="sr-only">saveChanges prototype</h1>
      <ProductsStateGrid />
    </>
  );
}
