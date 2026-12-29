import type { Metadata } from "next";

import { JsonLd } from "@/components/json-ld";
import { PageIntro } from "@/components/page-intro";
import { getPageMetadata } from "@/lib/markdown-pages";

import { ProductsGrid } from "./components/products-grid";

export const metadata: Metadata = getPageMetadata("/data-grid-save");

export default function DataGridSavePage() {
  return (
    <div className="container flex flex-col gap-4 py-4">
      <PageIntro pathname="/data-grid-save" />
      <JsonLd pathname="/data-grid-save" />
      <ProductsGrid />
    </div>
  );
}
