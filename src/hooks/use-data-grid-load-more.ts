import type { ReactTable, RowData } from "@tanstack/react-table";

import { useValueAsRef } from "@base-ui/utils/useValueAsRef";
import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { announce } from "@/lib/data-grid-announcer";

export const LOAD_FAILED_TEXT = "Couldn't load more rows";
const SETTLE_MS = 50;
const MAX_EMPTY_PAGE_COUNT = 10;

interface PageRequest {
  rowsKey: string | undefined;
  firstRowId: string | undefined;
  isPending: boolean;
  emptyPageCount: number;
}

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
  const { loadMoreRows, rowsKey, status } = table.options;
  const firstRowId = table.getCoreRowModel().rows[0]?.id;
  const [load, setLoad] = React.useState({
    rowsKey,
    firstRowId,
    status: "idle",
  });
  const isStale =
    load.rowsKey !== rowsKey ||
    (load.status === "failed" && load.firstRowId !== firstRowId);
  const loadStatus = isStale ? "idle" : load.status;
  const requestRef = React.useRef<PageRequest | null>(null);
  const isMountedRef = React.useRef(false);
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const latestRef = useValueAsRef({ rowsKey, firstRowId, loadedRowCount });

  async function requestPage(emptyPageCount: number) {
    const current = requestRef.current;
    if (!loadMoreRows) return;
    if (current?.isPending && current.rowsKey === rowsKey) return;
    const request = { rowsKey, firstRowId, isPending: true, emptyPageCount };
    requestRef.current = request;
    setLoad({ rowsKey, firstRowId, status: "loading" });

    let isFailed = false;
    try {
      await loadMoreRows();
      // The rows can render a moment after the promise settles.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    } catch {
      isFailed = true;
    }
    if (requestRef.current !== request) return;

    const isEmpty = latestRef.current.loadedRowCount === loadedRowCount;
    request.isPending = false;
    request.emptyPageCount = isEmpty ? emptyPageCount + 1 : 0;
    isFailed ||= request.emptyPageCount >= MAX_EMPTY_PAGE_COUNT;
    setLoad({ rowsKey, firstRowId, status: isFailed ? "failed" : "idle" });
    if (
      isFailed &&
      isMountedRef.current &&
      latestRef.current.rowsKey === rowsKey &&
      latestRef.current.firstRowId === firstRowId
    ) {
      announce(LOAD_FAILED_TEXT, { assertiveness: "assertive" });
    }
  }

  const requestNextPageRef = useValueAsRef(() => {
    const previous = requestRef.current;
    void requestPage(
      previous &&
        previous.rowsKey === rowsKey &&
        previous.firstRowId === firstRowId
        ? previous.emptyPageCount
        : 0,
    );
  });
  const keyToLoad =
    loadMoreRows && status === "idle" && isLastScreen && loadStatus === "idle"
      ? (rowsKey ?? "")
      : null;
  React.useEffect(() => {
    if (keyToLoad !== null) requestNextPageRef.current();
  }, [keyToLoad, requestNextPageRef]);

  return {
    isFailed: loadStatus === "failed",
    onRetry: () => void requestPage(0),
  };
}
