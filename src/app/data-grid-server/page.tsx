import type { Metadata } from "next";

import { JsonLd } from "@/components/json-ld";
import { PageIntro } from "@/components/page-intro";
import { getPageMetadata } from "@/lib/markdown-pages";

import { PeopleGrid } from "./components/people-grid";

export const metadata: Metadata = getPageMetadata("/data-grid-server");

export default function DataGridServerPage() {
  return (
    <div className="container flex flex-col gap-4 py-4">
      <PageIntro pathname="/data-grid-server" />
      <JsonLd pathname="/data-grid-server" />
      <PeopleGrid />
    </div>
  );
}
