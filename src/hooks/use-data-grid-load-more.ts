import type { RowData } from "@tanstack/react-table";

import * as React from "react";

const SETTLE_MS = 50;
const MISSING_ROWS_MS = 1000;
const MAX_EMPTY_PAGE_COUNT = 3;

interface PageLoad {
  rowsKey: string;
  data: readonly unknown[] | undefined;
  rowCount: number;
  firstRowId: string | undefined;
  emptyPageCount: number;
  status: "loading" | "settled" | "failed";
  error?: unknown;
}

interface UseDataGridLoadMoreOptions<TData> {
  loadMoreRows: (() => Promise<unknown>) | undefined;
  data: readonly TData[] | undefined;
  rowsKey: string;
  isAwaitingRows: boolean;
  isFetching: boolean;
  isFetchingKnown: boolean;
  error: unknown;
  getRowId: ((row: TData, index: number) => string) | undefined;
}

export function useDataGridLoadMore<TData extends RowData>({
  loadMoreRows,
  data,
  rowsKey,
  isAwaitingRows,
  isFetching,
  isFetchingKnown,
  error,
  getRowId,
}: UseDataGridLoadMoreOptions<TData>) {
  const [load, setLoad] = React.useState<PageLoad | null>(null);
  const pendingKeysRef = React.useRef(new Set<string>());
  const rowCount = data?.length ?? 0;
  const firstRow = loadMoreRows && data?.[0];
  const firstRowId = firstRow && getRowId?.(firstRow, 0);
  const isCurrent = !!load && load.rowsKey === rowsKey && !isAwaitingRows;
  if (load?.status === "settled" && load.rowCount < rowCount) setLoad(null);
  const isEmptyPage =
    load?.status === "settled" &&
    load.data !== data &&
    load.rowCount >= rowCount &&
    load.firstRowId === firstRowId;
  const status = getStatus();

  function getStatus(): "idle" | "loading" | "failed" {
    if (!load || !isCurrent) return "idle";
    if (load.status === "loading") return "loading";
    if (load.rowCount < rowCount || load.firstRowId !== firstRowId) {
      return "idle";
    }
    if (load.status === "failed") return "failed";
    // Some apps resolve a page that failed, and only their error says so.
    if (error !== undefined && error !== null) return "failed";
    if (!isEmptyPage) return "loading";
    return load.emptyPageCount + 1 < MAX_EMPTY_PAGE_COUNT ? "idle" : "failed";
  }

  const isMissingRows =
    status === "loading" && load?.status === "settled" && !isFetching;
  React.useEffect(() => {
    if (!isMissingRows) return;
    const timer = setTimeout(
      () =>
        setLoad(
          (load) =>
            load &&
            // A refetch can cancel the page, and then nothing is loading it.
            (isFetchingKnown
              ? { ...load, data: undefined }
              : { ...load, status: "failed" }),
        ),
      MISSING_ROWS_MS,
    );
    return () => clearTimeout(timer);
  }, [isMissingRows, isFetchingKnown]);

  async function onLoadMore() {
    if (!loadMoreRows) return;
    setLoad({
      rowsKey,
      data,
      rowCount,
      firstRowId,
      emptyPageCount:
        status === "idle" && isCurrent && isEmptyPage
          ? load.emptyPageCount + 1
          : 0,
      status: "loading",
    });
    const pendingKeys = pendingKeysRef.current;
    if (pendingKeys.has(rowsKey)) return;
    pendingKeys.add(rowsKey);

    let result: Pick<PageLoad, "status" | "error"> = { status: "settled" };
    try {
      // The app's query can take a new sort in an effect that runs after the grid's.
      await Promise.resolve();
      await loadMoreRows();
      // An array built on every render is a new one before it has the new rows.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    } catch (error) {
      result = { status: "failed", error };
    }
    pendingKeys.delete(rowsKey);
    setLoad((load) =>
      load?.rowsKey === rowsKey ? { ...load, ...result } : load,
    );
  }

  const isOwnError =
    status === "loading" ||
    (status === "failed" &&
      (load?.status === "settled" || load?.error === error));
  return {
    status,
    onLoadMore,
    isFetching: isFetching && status !== "loading",
    error: isOwnError ? null : error,
  };
}
