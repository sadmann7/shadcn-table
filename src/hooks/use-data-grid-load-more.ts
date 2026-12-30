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
  const { loadMoreRows, rowsKey, isAwaitingRows, status } = table.options;
  const isReplacingRows = isAwaitingRows && status === "refreshing";
  const firstRowId = table.getCoreRowModel().rows[0]?.id;
  const [load, setLoad] = React.useState({
    rowsKey,
    firstRowId,
    loadedRowCount,
    status: "idle",
    emptyPageCount: 0,
  });
  const isStale =
    load.rowsKey !== rowsKey ||
    (load.status === "failed" &&
      (load.firstRowId !== firstRowId || load.loadedRowCount < loadedRowCount));
  const loadStatus = isStale ? "idle" : load.status;
  const pendingKeysRef = React.useRef(new Set<string | undefined>());
  const isMountedRef = React.useRef(false);
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const latestRef = useValueAsRef({
    rowsKey,
    firstRowId,
    loadedRowCount,
    isReplacingRows,
  });

  async function requestPage(emptyPageCount: number) {
    if (!loadMoreRows) return;
    const request = { rowsKey, firstRowId, loadedRowCount, emptyPageCount };
    const pendingKeys = pendingKeysRef.current;
    setLoad({ ...request, status: "loading" });
    if (pendingKeys.has(rowsKey)) return;
    pendingKeys.add(rowsKey);

    let isFailed = false;
    try {
      await loadMoreRows();
      // The rows can render a moment after the promise settles.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    } catch {
      isFailed = true;
    }
    pendingKeys.delete(rowsKey);
    const latest = latestRef.current;
    if (latest.rowsKey !== rowsKey) return;

    const isEmpty = latest.loadedRowCount === loadedRowCount;
    request.loadedRowCount = latest.loadedRowCount;
    request.emptyPageCount = isEmpty ? emptyPageCount + 1 : 0;
    isFailed ||= request.emptyPageCount >= MAX_EMPTY_PAGE_COUNT;
    setLoad({ ...request, status: isFailed ? "failed" : "idle" });
    if (
      isFailed &&
      isMountedRef.current &&
      !latest.isReplacingRows &&
      latest.firstRowId === firstRowId
    ) {
      announce(LOAD_FAILED_TEXT, { assertiveness: "assertive" });
    }
  }

  const requestNextPageRef = useValueAsRef(() => {
    const isSameRows =
      !isStale &&
      load.firstRowId === firstRowId &&
      load.loadedRowCount === loadedRowCount;
    void requestPage(isSameRows ? load.emptyPageCount : 0);
  });
  const keyToLoad =
    loadMoreRows && status === "idle" && isLastScreen && loadStatus === "idle"
      ? (rowsKey ?? "")
      : null;
  React.useEffect(() => {
    if (keyToLoad !== null) requestNextPageRef.current();
  }, [keyToLoad, requestNextPageRef]);

  return {
    isFailed: loadStatus === "failed" && !isReplacingRows,
    onRetry: () => void requestPage(0),
  };
}
