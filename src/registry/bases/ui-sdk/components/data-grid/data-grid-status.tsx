"use client";

import type { ReactTable, RowData } from "@tanstack/react-table";

import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { announce } from "@/lib/data-grid-announcer";
import { getCellElement, getCellFocusTarget } from "@/lib/data-grid-utils";
import { getDataTableErrorMessage } from "@/lib/data-table-utils";
import { Button } from "@/registry/bases/ui-sdk/ui/button";
import { Skeleton } from "@/registry/bases/ui-sdk/ui/skeleton";

const LOAD_FAILED_TEXT = "Couldn't load more rows";

interface DataGridErrorNoticeProps<TData extends RowData> {
  table: ReactTable<DataGridFeatures, TData, unknown>;
  dataGridRef: React.RefObject<HTMLDivElement | null>;
}

export function DataGridErrorNotice<TData extends RowData>({
  table,
  dataGridRef,
}: DataGridErrorNoticeProps<TData>) {
  const { error, onRetry, status } = table.options;
  const hasError = error !== undefined && error !== null;
  const message = hasError ? getDataTableErrorMessage(error) : "";

  React.useEffect(() => {
    if (status === "error") announce(message, { assertiveness: "assertive" });
  }, [status, message]);

  if (!hasError) return null;

  function onRetryClick() {
    onRetry?.();
    dataGridRef.current?.focus({ preventScroll: true });
  }

  return (
    <div
      data-slot="data-grid-error"
      className="mb-2.5 flex items-center justify-between gap-2 rounded-md border border-destructive/50 px-3 py-2 text-sm text-destructive"
    >
      <p>{message}</p>
      {onRetry ? (
        <Button
          variant="outline"
          size="sm"
          disabled={status !== "error"}
          onClick={onRetryClick}
        >
          Retry
        </Button>
      ) : null}
    </div>
  );
}

interface DataGridSkeletonRowsProps<TData extends RowData> {
  table: ReactTable<DataGridFeatures, TData, unknown>;
  rowCount: number;
  rowSize: number;
}

export function DataGridSkeletonRows<TData extends RowData>({
  table,
  rowCount,
  rowSize,
}: DataGridSkeletonRowsProps<TData>) {
  return Array.from({ length: rowCount }, (_, index) => (
    <div
      key={index}
      aria-hidden="true"
      data-slot="data-grid-skeleton-row"
      className="flex border-b"
      style={{ height: rowSize }}
    >
      {table.getVisibleLeafColumns().map((column) => (
        <div
          key={column.id}
          className="shrink-0 px-3 py-2"
          style={{ width: column.getSize() }}
        >
          <Skeleton className="h-full w-full" />
        </div>
      ))}
    </div>
  ));
}

interface DataGridLoadMoreRowProps<TData extends RowData> extends Pick<
  React.ComponentProps<"div">,
  "aria-rowindex" | "style"
> {
  table: ReactTable<DataGridFeatures, TData, unknown>;
  dataGridRef: React.RefObject<HTMLDivElement | null>;
}

export function DataGridLoadMoreRow<TData extends RowData>({
  table,
  dataGridRef,
  ...props
}: DataGridLoadMoreRowProps<TData>) {
  const { loadMoreRows, loadMoreStatus } = table.options;
  const isFailed = loadMoreStatus === "failed";

  React.useEffect(() => {
    if (isFailed) announce(LOAD_FAILED_TEXT, { assertiveness: "assertive" });
  }, [isFailed]);

  function onRetryClick() {
    void loadMoreRows?.();
    const dataGrid = dataGridRef.current;
    const cell = table.getFocusedCell();
    const cellElement =
      dataGrid && cell && getCellElement(dataGrid, cell.row.id, cell.column.id);
    const target = cellElement ? getCellFocusTarget(cellElement) : dataGrid;
    target?.focus({ preventScroll: true });
  }

  return (
    <div
      role="row"
      data-slot="data-grid-load-more-row"
      className="absolute inset-s-0 flex w-full"
      {...props}
    >
      <div
        role="gridcell"
        aria-colspan={table.getVisibleLeafColumns().length}
        className="sticky inset-s-0 flex items-center gap-2 px-3 text-sm text-muted-foreground"
      >
        {isFailed ? (
          <>
            <span className="text-destructive">{LOAD_FAILED_TEXT}</span>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2"
              onClick={onRetryClick}
            >
              Retry
            </Button>
          </>
        ) : (
          "Loading more rows"
        )}
      </div>
    </div>
  );
}
