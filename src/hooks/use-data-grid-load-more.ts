import type { ReactTable, RowData } from "@tanstack/react-table";

import { useValueAsRef } from "@base-ui/utils/useValueAsRef";
import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { announce } from "@/lib/data-grid-announcer";

export const LOAD_FAILED_TEXT = "Couldn't load more rows";
const SETTLE_MS = 50;
const MAX_EMPTY_PAGE_COUNT = 10;

interface UseDataGridLoadMoreOptions<TData extends RowData> {
  table: ReactTable<DataGridFeatures, TData, unknown>;
  loadedRowCount: number;
  isLastScreen: boolean;
}

export function useDataGridLoadMore<TData extends RowData>({
  table,
  loadedRowCount,
  isLastScreen,
}: UseDataGridLoadMoreOptions<TData>) {
  const { loadMoreRows, status } = table.options;
  const [loadStatus, setLoadStatus] = React.useState<
    "idle" | "loading" | "failed"
  >("idle");
  const requestRef = React.useRef<object | null>(null);
  const emptyPageCountRef = React.useRef(0);
  const loadedRowCountRef = useValueAsRef(loadedRowCount);

  // Other rows are on their way, so what the last ones waited for no longer counts.
  const isIdle = status === "idle";
  if (!isIdle && loadStatus !== "idle") setLoadStatus("idle");
  React.useEffect(() => {
    if (isIdle) return;
    requestRef.current = null;
    emptyPageCountRef.current = 0;
  }, [isIdle]);

  async function load() {
    if (!loadMoreRows || requestRef.current) return;
    const request = {};
    requestRef.current = request;
    setLoadStatus("loading");

    let isFailed = false;
    try {
      await loadMoreRows();
      // The rows can render a moment after the promise settles.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    } catch {
      isFailed = true;
    }
    if (requestRef.current !== request) return;
    requestRef.current = null;

    const isEmpty = loadedRowCountRef.current === loadedRowCount;
    emptyPageCountRef.current = isEmpty ? emptyPageCountRef.current + 1 : 0;
    isFailed ||= emptyPageCountRef.current >= MAX_EMPTY_PAGE_COUNT;
    setLoadStatus(isFailed ? "failed" : "idle");
    if (isFailed) announce(LOAD_FAILED_TEXT, { assertiveness: "assertive" });
  }

  const loadRef = useValueAsRef(load);
  const shouldLoad =
    !!loadMoreRows && isIdle && isLastScreen && loadStatus === "idle";
  React.useEffect(() => {
    if (shouldLoad) void loadRef.current();
  }, [shouldLoad, loadRef]);

  function onRetry() {
    emptyPageCountRef.current = 0;
    void load();
  }

  return { isFailed: loadStatus === "failed", onRetry };
}
