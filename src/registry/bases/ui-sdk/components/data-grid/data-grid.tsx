"use client";

import { clamp } from "@base-ui/utils/clamp";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useMergedRefs } from "@base-ui/utils/useMergedRefs";
import { useValueAsRef } from "@base-ui/utils/useValueAsRef";
import {
  type Column,
  flexRender,
  type HeaderGroup,
  type RowData,
  type TableState,
} from "@tanstack/react-table";
import {
  defaultRangeExtractor,
  type Range,
  useVirtualizer,
  type Virtualizer,
} from "@tanstack/react-virtual";
import { cn } from "cn";
import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { ColumnWindow } from "@/lib/data-grid-types";
import type { useDataGrid } from "@/registry/bases/ui-sdk/hooks/use-data-grid";

import {
  getColumnBorderVisibility,
  getColumnPinningStyle,
  getHeaderSizeVar,
  getRowDisplayIndex,
  getRowHeightValue,
  getWindowedColumns,
} from "@/lib/data-grid-utils";
import {
  DataGridEditorLayerContext,
  DataGridPopoverContainerContext,
} from "@/registry/bases/ui-sdk/components/data-grid/data-grid-cell-variants";
import { DataGridColumnHeader } from "@/registry/bases/ui-sdk/components/data-grid/data-grid-column-header";
import {
  DataGridContextMenu,
  type DataGridContextMenuProps,
} from "@/registry/bases/ui-sdk/components/data-grid/data-grid-context-menu";
import { DataGridPasteDialog } from "@/registry/bases/ui-sdk/components/data-grid/data-grid-paste-dialog";
import {
  DataGridRow,
  DataGridRowContext,
} from "@/registry/bases/ui-sdk/components/data-grid/data-grid-row";
import { DataGridSearch } from "@/registry/bases/ui-sdk/components/data-grid/data-grid-search";
import {
  DataGridErrorNotice,
  DataGridLoadMoreRow,
  DataGridPlaceholderRows,
  DataGridSkeletonRows,
} from "@/registry/bases/ui-sdk/components/data-grid/data-grid-status";
import { IconPlaceholder } from "@/registry/icons/icon-placeholder";

const VIEWPORT_OFFSET = 1;
const COLUMN_OVERSCAN = 2;
const SERVER_VIEWPORT_WIDTH = 1920;
const SCROLL_JUMP_EXIT_ROW_COUNT_PER_COMMIT = 2;
const LOAD_AHEAD_SCREEN_COUNT = 4;
const MAX_PLACEHOLDER_ROW_COUNT = 100;
const SETTLE_DURATION_MS = 300;

interface DataGridProps<TData extends RowData>
  extends
    ReturnType<typeof useDataGrid<TData>>,
    Omit<React.ComponentProps<"div">, "dir">,
    Pick<
      DataGridContextMenuProps,
      "contextMenuItems" | "contextMenuHiddenItems"
    > {
  height?: number;
  stretchColumns?: boolean;
  actionBar?: React.ReactNode;
}

export function DataGrid<TData extends RowData>({
  table,
  dataGridRef,
  headerRef,
  footerRef,
  rowMapRef,
  rowVirtualizerRef,
  columnVirtualizerRef,
  rowVirtualizerOptions,
  dataGridBodyProps,
  onColumnPointerDown,
  columnSizeVars,
  dir,
  adjustLayout,
  height = 600,
  stretchColumns = false,
  actionBar,
  contextMenuItems,
  contextMenuHiddenItems,
  onRowAdd,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  ref,
  ...props
}: DataGridProps<TData>) {
  const [popoverContainer, setPopoverContainer] =
    React.useState<HTMLDivElement | null>(null);
  const composedRef = useMergedRefs(ref, setPopoverContainer);

  return (
    <DataGridPopoverContainerContext value={popoverContainer}>
      <div
        data-slot="data-grid-wrapper"
        dir={dir}
        {...props}
        ref={composedRef}
        className={cn("relative flex w-full flex-col", className)}
      >
        <DataGridErrorNotice table={table} dataGridRef={dataGridRef} />
        {table.options.enableSearch && (
          <div
            className={
              table.options.status === "error" ? "relative" : "contents"
            }
          >
            <DataGridSearch table={table} />
          </div>
        )}
        <DataGridContextMenu
          table={table}
          dataGridRef={dataGridRef}
          contextMenuItems={contextMenuItems}
          contextMenuHiddenItems={contextMenuHiddenItems}
        />
        <DataGridPasteDialog table={table} />
        <DataGridViewport
          table={table}
          dataGridRef={dataGridRef}
          headerRef={headerRef}
          footerRef={footerRef}
          rowMapRef={rowMapRef}
          rowVirtualizerRef={rowVirtualizerRef}
          columnVirtualizerRef={columnVirtualizerRef}
          rowVirtualizerOptions={rowVirtualizerOptions}
          dataGridBodyProps={dataGridBodyProps}
          onColumnPointerDown={onColumnPointerDown}
          columnSizeVars={columnSizeVars}
          dir={dir}
          adjustLayout={adjustLayout}
          height={height}
          stretchColumns={stretchColumns}
          onRowAdd={onRowAdd}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
        />
        {actionBar ? (
          <DataGridActionBar table={table} actionBar={actionBar} />
        ) : null}
      </div>
    </DataGridPopoverContainerContext>
  );
}

interface ViewportInsets {
  start: number;
  end: number;
  headerHeight: number;
}

const EMPTY_VIEWPORT_INSETS: ViewportInsets = {
  start: 0,
  end: 0,
  headerHeight: 0,
};

type DataGridViewportProps<TData extends RowData> = Pick<
  DataGridProps<TData>,
  | "table"
  | "dataGridRef"
  | "headerRef"
  | "footerRef"
  | "rowMapRef"
  | "rowVirtualizerRef"
  | "columnVirtualizerRef"
  | "rowVirtualizerOptions"
  | "dataGridBodyProps"
  | "onColumnPointerDown"
  | "columnSizeVars"
  | "dir"
  | "adjustLayout"
  | "onRowAdd"
  | "aria-label"
  | "aria-labelledby"
  | "aria-describedby"
> &
  Required<Pick<DataGridProps<TData>, "height" | "stretchColumns">>;

function DataGridViewport<TData extends RowData>({
  table,
  dataGridRef,
  headerRef,
  footerRef,
  rowMapRef,
  rowVirtualizerRef,
  columnVirtualizerRef,
  rowVirtualizerOptions,
  dataGridBodyProps,
  onColumnPointerDown,
  columnSizeVars,
  dir,
  adjustLayout,
  height,
  stretchColumns,
  onRowAdd: onRowAddProp,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
}: DataGridViewportProps<TData>) {
  const isHydrated = React.useSyncExternalStore(
    subscribeToNothing,
    getIsHydrated,
    getIsServer,
  );
  const rows = table.getRowModel().rows;
  // The server can't read the root font size.
  const rowSize = isHydrated
    ? table.getRowSize()
    : getRowHeightValue(table.getRowHeight(), 1);
  const readOnly = table.getIsReadOnly();
  const leafColumns = table.getAllLeafColumns();
  const visibleColumnCount = table.getVisibleLeafColumns().length;
  const headerGroups = table.getHeaderGroups();
  const startColumns = table.getStartVisibleLeafColumns();
  const centerColumns = table.getCenterVisibleLeafColumns();
  const startWidth = getColumnsWidth(startColumns);
  const centerWidth = getColumnsWidth(centerColumns);
  const endWidth = getColumnsWidth(table.getEndVisibleLeafColumns());
  const [insets, setInsets] = React.useState(EMPTY_VIEWPORT_INSETS);
  const [editorLayer, setEditorLayer] = React.useState<HTMLDivElement | null>(
    null,
  );
  const [isEditorBehindPinned, setIsEditorBehindPinned] = React.useState(false);
  const editorLayerContext = React.useMemo(
    () => ({ element: editorLayer, setIsEditorBehindPinned }),
    [editorLayer],
  );

  const isColumnVirtualizationEnabled =
    !stretchColumns && headerGroups.length === 1;
  const canEditCells = table.getCanEditCells();
  const { status, hasMoreRows, rowCount, loadMoreRows, loadMoreStatus } =
    table.options;
  const placeholderRowCount =
    hasMoreRows && status !== "loading"
      ? clamp(
          (rowCount ?? Number.POSITIVE_INFINITY) - rows.length,
          1,
          MAX_PLACEHOLDER_ROW_COUNT,
        )
      : 0;
  const shownRowCount = rows.length + placeholderRowCount;
  const skeletonRowCount =
    status === "loading" && rows.length === 0
      ? Math.floor((height - insets.start - insets.end) / rowSize)
      : 0;
  const hasFooter = !readOnly && !!onRowAddProp;
  const insetsKey =
    rows.length * rowSize > height
      ? `overflow:${hasFooter}`
      : `${rows.length}:${rowSize}:${hasFooter}`;

  useIsoLayoutEffect(() => {
    const dataGrid = dataGridRef.current;
    if (!dataGrid) return;
    const header = headerRef.current;
    const footer = footerRef.current;

    const measure = () => {
      const gridRect = dataGrid.getBoundingClientRect();
      const next: ViewportInsets = {
        start:
          (header?.getBoundingClientRect().bottom ?? gridRect.top) -
          gridRect.top,
        end:
          gridRect.bottom -
          (footer?.getBoundingClientRect().top ?? gridRect.bottom),
        headerHeight: header?.offsetHeight ?? 0,
      };
      setInsets((prev) =>
        prev.start === next.start &&
        prev.end === next.end &&
        prev.headerHeight === next.headerHeight
          ? prev
          : next,
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [dataGrid, header, footer]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [dataGridRef, headerRef, footerRef, insetsKey]);

  const isScrollJumpingRef = React.useRef(false);
  const [jumpEndCount, setJumpEndCount] = React.useState(0);
  const pinnedRowIndexRef = React.useRef<number | null>(null);

  const rowRangeExtractor = React.useCallback(
    ({ startIndex, endIndex, overscan: overscanProp }: Range) => {
      const count = rows.length;
      const overscan = isScrollJumpingRef.current ? 0 : overscanProp;
      const direction = rowVirtualizerRef.current?.scrollDirection ?? null;
      const before =
        direction === "forward"
          ? Math.ceil(overscan / 3)
          : direction === "backward"
            ? overscan * 2 - Math.ceil(overscan / 3)
            : overscan;
      const total = getRowWindowSize({
        viewportHeight: rowVirtualizerRef.current?.scrollRect?.height ?? 0,
        rowSize,
        overscan,
        count,
        fallbackVisibleCount: endIndex - startIndex + 1,
      });
      const start = clamp(startIndex - before, 0, count - total);
      const focusedRowId = table.getFocusedCell()?.row.id;
      const focusedRowIndex =
        focusedRowId === undefined
          ? -1
          : getRowDisplayIndex(table, focusedRowId);
      const indexes: number[] = [];
      pinnedRowIndexRef.current = null;
      if (focusedRowIndex !== -1 && focusedRowIndex < start) {
        pinnedRowIndexRef.current = focusedRowIndex;
        indexes.push(focusedRowIndex);
      }
      for (let index = start; index < start + total; index++) {
        indexes.push(index);
      }
      if (focusedRowIndex >= start + total && focusedRowIndex < count) {
        pinnedRowIndexRef.current = focusedRowIndex;
        indexes.push(focusedRowIndex);
      }
      return indexes;
    },
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- a new row order moves the focused row and a finished jump restores overscan, so `rows` and `jumpEndCount` re-run the extractor
    [table, rowVirtualizerRef, rowSize, rows, jumpEndCount],
  );

  const getRowKey = React.useCallback(
    (index: number) => `${index}:${rowSize}`,
    [rowSize],
  );

  const preHydrationScrollRef = React.useRef<{
    top: number;
    left: number;
  } | null>(null);

  useIsoLayoutEffect(() => {
    const dataGrid = dataGridRef.current;
    if (!dataGrid) return;
    preHydrationScrollRef.current = {
      top: dataGrid.scrollTop,
      left: dataGrid.scrollLeft,
    };
  }, [dataGridRef]);

  const rowVirtualizer = useVirtualizer({
    // The server can't measure the grid.
    initialRect: isHydrated ? undefined : { width: 0, height },
    ...rowVirtualizerOptions,
    rangeExtractor: rowRangeExtractor,
    count: shownRowCount,
    getScrollElement: () => dataGridRef.current,
    getItemKey: getRowKey,
    estimateSize: () => rowSize,
    scrollPaddingStart: VIEWPORT_OFFSET,
    scrollPaddingEnd:
      insets.start +
      insets.end +
      VIEWPORT_OFFSET +
      (placeholderRowCount > 0 ? rowSize : 0),
  });

  const columnRangeExtractor = React.useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      const activeColumnIds = [
        table.getFocusedCell()?.column.id,
        table.atoms.editingCell.get()?.columnId,
      ];
      for (const columnId of activeColumnIds) {
        if (!columnId) continue;
        const index = centerColumns.findIndex(
          (column) => column.id === columnId,
        );
        if (index !== -1 && !indexes.includes(index)) indexes.push(index);
      }
      return indexes.sort((a, b) => a - b);
    },
    [table, centerColumns],
  );

  const columnVirtualizer = useVirtualizer({
    horizontal: true,
    initialRect: isHydrated
      ? undefined
      : { width: SERVER_VIEWPORT_WIDTH, height },
    enabled: isColumnVirtualizationEnabled,
    isRtl: dir === "rtl",
    count: centerColumns.length,
    getScrollElement: () => dataGridRef.current,
    estimateSize: (index) => centerColumns[index]?.getSize() ?? 0,
    getItemKey: (index) => centerColumns[index]?.id ?? index,
    overscan: COLUMN_OVERSCAN,
    paddingStart: startWidth,
    scrollPaddingStart: startWidth + VIEWPORT_OFFSET,
    scrollPaddingEnd: endWidth + VIEWPORT_OFFSET,
    rangeExtractor: columnRangeExtractor,
  });

  // Attaching a virtualizer undoes any scrolling done before hydration.
  useIsoLayoutEffect(() => {
    const dataGrid = dataGridRef.current;
    const scroll = preHydrationScrollRef.current;
    preHydrationScrollRef.current = null;
    if (!dataGrid || !scroll) return;
    if (
      dataGrid.scrollTop === scroll.top &&
      dataGrid.scrollLeft === scroll.left
    ) {
      return;
    }
    dataGrid.scrollTo({ top: scroll.top, left: scroll.left });
    // Scrolling back in the same task fires no event, and a sync one would rerender during the commit.
    queueMicrotask(() => dataGrid.dispatchEvent(new Event("scroll")));
  }, [dataGridRef]);

  const scrollOffset = rowVirtualizer.scrollOffset ?? 0;
  const committedScrollRef = React.useRef({
    offset: scrollOffset,
    isJumping: false,
  });
  const scrollDelta = Math.abs(
    scrollOffset - committedScrollRef.current.offset,
  );
  const isScrolling =
    rowVirtualizer.isScrolling || columnVirtualizer.isScrolling;
  const isScrollJumping =
    rowVirtualizer.isScrolling &&
    scrollDelta >
      rowSize *
        (committedScrollRef.current.isJumping
          ? SCROLL_JUMP_EXIT_ROW_COUNT_PER_COMMIT
          : rowVirtualizer.options.overscan * 2);
  // Pinned rows are transformed, which would put the editor over the pinned cells.
  const isRowsPinned = isScrollJumping && !isEditorBehindPinned;
  const deferredIsScrolling = React.useDeferredValue(isScrolling);

  useIsoLayoutEffect(() => {
    if (isScrollJumpingRef.current && !isScrollJumping) {
      setJumpEndCount((count) => count + 1);
    }
  }, [isScrollJumping]);

  useIsoLayoutEffect(() => {
    committedScrollRef.current = {
      offset: scrollOffset,
      isJumping: isScrollJumping,
    };
    isScrollJumpingRef.current = isScrollJumping;
  });

  const columnWindowKey = isColumnVirtualizationEnabled
    ? getColumnWindowKey({
        virtualizer: columnVirtualizer,
        startCount: startColumns.length,
        centerCount: centerColumns.length,
        centerStart: startWidth,
        centerEnd: startWidth + centerWidth,
      })
    : "";

  const columnWindow = React.useMemo(
    () => parseColumnWindowKey(columnWindowKey),
    [columnWindowKey],
  );

  useIsoLayoutEffect(() => {
    columnVirtualizerRef.current = columnVirtualizer;
    return () => {
      if (columnVirtualizerRef.current === columnVirtualizer) {
        columnVirtualizerRef.current = null;
      }
    };
  }, [columnVirtualizerRef, columnVirtualizer]);

  useIsoLayoutEffect(() => {
    rowVirtualizerRef.current = rowVirtualizer;
    return () => {
      if (rowVirtualizerRef.current === rowVirtualizer) {
        rowVirtualizerRef.current = null;
      }
    };
  }, [rowVirtualizerRef, rowVirtualizer]);

  useIsoLayoutEffect(() => {
    const rafId = requestAnimationFrame(() => {
      rowVirtualizer.measure();
      columnVirtualizer.measure();
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    rowVirtualizer,
    columnVirtualizer,
    table.state.columnFilters,
    table.state.columnOrder,
    table.state.columnPinning,
    table.state.columnSizing,
    table.state.columnVisibility,
    table.state.sorting,
  ]);

  const readOnlyColumnIds = React.useMemo(
    () =>
      new Set(
        leafColumns
          .filter((column) => !column.getCanEdit())
          .map((column) => column.id),
      ),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `getCanEdit` reads this table capability, so it invalidates the set
    [leafColumns, canEditCells],
  );

  const headerRowCount = headerGroups.length;
  const isRowSelectionEnabled =
    table.options.enableRowSelection !== false &&
    leafColumns.some((column) => column.id === "select");

  const locale = String(table.options.locale ?? "");
  const rowContext = React.useMemo(
    () => ({
      stretchColumns,
      adjustLayout: adjustLayout || isEditorBehindPinned,
      readOnlyColumnIds,
      rowMapRef,
      headerRowCount,
      isRowSelectionEnabled,
      rowSize,
      locale,
    }),
    [
      stretchColumns,
      adjustLayout,
      isEditorBehindPinned,
      readOnlyColumnIds,
      rowMapRef,
      headerRowCount,
      isRowSelectionEnabled,
      rowSize,
      locale,
    ],
  );

  const onRowAddRef = useValueAsRef(onRowAddProp);

  const onRowAdd = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      void onRowAddRef.current?.(event);
    },
    [onRowAddRef],
  );

  const virtualRows = rowVirtualizer.getVirtualItems();
  const { startIndex, endIndex } = rowVirtualizer.range ?? {
    startIndex: 0,
    endIndex: 0,
  };
  // Until someone scrolls, only an unfilled screen loads more.
  const loadAheadScreenCount = scrollOffset > 0 ? LOAD_AHEAD_SCREEN_COUNT : 1;
  const isNearEnd =
    !!rowVirtualizer.scrollRect?.height &&
    endIndex + (endIndex - startIndex) * loadAheadScreenCount >=
      rows.length - 1;
  const canLoadMore =
    !!loadMoreRows &&
    isNearEnd &&
    status === "idle" &&
    loadMoreStatus === "idle";
  const loadMoreRowsRef = useValueAsRef(loadMoreRows);
  React.useEffect(() => {
    if (!canLoadMore) return;
    // A new query scrolls to the top before the virtualizer knows.
    if (scrollOffset > 0 && dataGridRef.current?.scrollTop === 0) return;
    void loadMoreRowsRef.current?.();
  }, [canLoadMore, scrollOffset, dataGridRef, loadMoreRowsRef]);
  const totalRowCount = hasMoreRows
    ? Math.max(rowCount ?? rows.length + 1, rows.length)
    : rows.length;

  const bodyRef = React.useRef<HTMLDivElement>(null);
  const prevRowCountsRef = React.useRef({ loaded: 0, shown: 0 });
  useIsoLayoutEffect(() => {
    const prev = prevRowCountsRef.current;
    prevRowCountsRef.current = { loaded: rows.length, shown: shownRowCount };
    const bodySize = shownRowCount * rowSize;
    const viewportEnd =
      scrollOffset +
      (rowVirtualizer.scrollRect?.height ?? 0) -
      insets.start -
      insets.end;
    if (
      rows.length < prev.loaded ||
      shownRowCount >= prev.shown ||
      scrollOffset >= bodySize ||
      viewportEnd <= bodySize ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    // The browser scrolls back by as much as the body shrinks.
    bodyRef.current?.animate(
      { height: [`${viewportEnd}px`, `${bodySize}px`] },
      { duration: SETTLE_DURATION_MS, easing: "ease-in-out" },
    );
  });

  const focusedRowId = table.getFocusedCell()?.row.id;
  const mountedRowKeysRef = React.useRef(new Map<string, number>());
  const pinnedRowIndex = pinnedRowIndexRef.current;
  const focusedRowIndex =
    focusedRowId === undefined ? -1 : getRowDisplayIndex(table, focusedRowId);
  const anchorIndex =
    pinnedRowIndex ??
    (virtualRows.some(({ index }) => index === focusedRowIndex)
      ? focusedRowIndex
      : null);
  const anchorRow = anchorIndex === null ? undefined : rows[anchorIndex];
  const rowSlots = getRowSlots({
    windowLength: virtualRows.length - (pinnedRowIndex === null ? 0 : 1),
    anchorIndex,
    anchorKey: anchorRow && mountedRowKeysRef.current.get(anchorRow.id),
    viewportHeight: rowVirtualizer.scrollRect?.height ?? 0,
    rowSize,
    overscan: rowVirtualizer.options.overscan,
    count: rows.length,
  });

  useIsoLayoutEffect(() => {
    const mountedRowKeys = mountedRowKeysRef.current;
    mountedRowKeys.clear();
    for (const { index } of virtualRows) {
      const row = rows[index];
      if (row) mountedRowKeys.set(row.id, getRowSlotKey(index, rowSlots));
    }
  });

  const onDataGridContextMenu = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
    },
    [],
  );

  const onFooterCellKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!onRowAddRef.current) return;

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        void onRowAddRef.current(event);
      }
    },
    [onRowAddRef],
  );

  return (
    <div
      role="grid"
      aria-label={ariaLabel || (ariaLabelledBy ? undefined : "Data grid")}
      aria-labelledby={ariaLabelledBy || undefined}
      aria-describedby={ariaDescribedBy}
      aria-rowcount={
        hasMoreRows && rowCount === undefined
          ? -1
          : totalRowCount + headerRowCount + (hasFooter ? 1 : 0)
      }
      aria-colcount={visibleColumnCount}
      aria-multiselectable="true"
      data-slot="data-grid"
      tabIndex={0}
      ref={dataGridRef}
      className="relative isolate grid overflow-auto overscroll-x-contain rounded-md border select-none focus:outline-none"
      style={{
        ...columnSizeVars,
        maxHeight: `${height}px`,
      }}
      onPointerDownCapture={onColumnPointerDown}
      onContextMenu={onDataGridContextMenu}
    >
      <DataGridHeader
        table={table}
        headerRef={headerRef}
        headerGroups={headerGroups}
        columnWindow={columnWindow}
        stretchColumns={stretchColumns}
      />
      <div
        ref={bodyRef}
        role="rowgroup"
        data-slot="data-grid-body"
        {...dataGridBodyProps}
        className={cn(
          "relative grid",
          status === "refreshing" &&
            "opacity-60 transition-opacity delay-200 starting:opacity-100",
          status === "error" && "opacity-60",
          isEditorBehindPinned &&
            "[&_[data-pinned]]:shadow-[0_1px_var(--border),0_1px_var(--background)]",
        )}
        style={{
          ...dataGridBodyProps.style,
          ...(isEditorBehindPinned && { contain: "none" }),
          height: `${rowVirtualizer.getTotalSize() + skeletonRowCount * rowSize}px`,
        }}
      >
        {skeletonRowCount > 0 && (
          <DataGridSkeletonRows
            table={table}
            rowCount={skeletonRowCount}
            rowSize={rowSize}
          />
        )}
        <div
          data-slot="data-grid-rows"
          data-pinned={isRowsPinned ? "" : undefined}
          className="relative h-0 data-pinned:sticky"
          style={
            isRowsPinned
              ? {
                  top: insets.headerHeight,
                  transform: `translateY(${-scrollOffset}px)`,
                }
              : undefined
          }
        >
          <DataGridRowContext value={rowContext}>
            <DataGridEditorLayerContext value={editorLayerContext}>
              {virtualRows.map((virtualItem) => {
                const row = rows[virtualItem.index];
                if (!row) return null;

                return (
                  <DataGridRow
                    key={getRowSlotKey(virtualItem.index, rowSlots)}
                    row={row}
                    leafColumns={leafColumns}
                    virtualItem={virtualItem}
                    columnWindow={columnWindow}
                    isScrolling={isScrolling || deferredIsScrolling}
                  />
                );
              })}
            </DataGridEditorLayerContext>
          </DataGridRowContext>
        </div>
        {placeholderRowCount > 0 && (
          <DataGridPlaceholderRows
            table={table}
            columnWindow={columnWindow}
            stretchColumns={stretchColumns}
            rowSize={rowSize}
            isLoading={
              isNearEnd && status !== "error" && loadMoreStatus !== "failed"
            }
            style={{
              top: rows.length * rowSize,
              height: placeholderRowCount * rowSize,
            }}
          />
        )}
      </div>
      {/* Firefox loses track of sticky rows in the contained body. */}
      {placeholderRowCount > 0 && status !== "error" && (
        <div
          className="absolute inset-s-0 min-w-full"
          style={{
            width: table.getTotalSize(),
            top: insets.headerHeight + rows.length * rowSize,
            height: placeholderRowCount * rowSize,
          }}
        >
          <DataGridLoadMoreRow
            table={table}
            dataGridRef={dataGridRef}
            aria-rowindex={headerRowCount + rows.length + 1}
            style={{ top: insets.headerHeight, height: rowSize }}
          />
        </div>
      )}
      <div
        ref={setEditorLayer}
        data-slot="data-grid-editor-layer"
        className={cn(
          "absolute start-0 top-0 w-full will-change-transform select-text",
          isEditorBehindPinned ? "z-10" : "z-20",
        )}
      />
      {hasFooter && (
        <div
          role="rowgroup"
          data-slot="data-grid-footer"
          ref={footerRef}
          className="sticky bottom-0 z-30 grid border-t bg-background"
        >
          <div
            role="row"
            aria-rowindex={headerRowCount + totalRowCount + 1}
            data-slot="data-grid-add-row"
            tabIndex={-1}
            className="flex w-full"
          >
            <div
              role="gridcell"
              tabIndex={0}
              className="relative flex h-9 grow items-center bg-muted/30 transition-colors hover:bg-muted/50 focus:bg-muted/50 focus:outline-none"
              style={{
                width: table.getTotalSize(),
                minWidth: table.getTotalSize(),
              }}
              onClick={onRowAdd}
              onKeyDown={onFooterCellKeyDown}
            >
              <div className="sticky inset-s-0 flex items-center gap-2 px-3 text-muted-foreground">
                <IconPlaceholder
                  lucide="Plus"
                  tabler="IconPlus"
                  hugeicons="PlusSignIcon"
                  phosphor="PlusIcon"
                  remixicon="RiAddLine"
                  className="size-3.5"
                />
                <span className="text-sm">Add row</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function subscribeToNothing() {
  return () => {};
}

function getIsHydrated() {
  return true;
}

function getIsServer() {
  return false;
}

function getColumnsWidth<TData extends RowData>(
  columns: Column<DataGridFeatures, TData>[],
) {
  let width = 0;
  for (const column of columns) width += column.getSize();
  return width;
}

interface RowSlots {
  windowLength: number;
  spareKey: number;
  anchorIndex: number | null;
  anchorKey: number;
}

function getRowWindowSize({
  viewportHeight,
  rowSize,
  overscan,
  count,
  fallbackVisibleCount,
}: {
  viewportHeight: number;
  rowSize: number;
  overscan: number;
  count: number;
  fallbackVisibleCount: number;
}) {
  const visibleCount =
    viewportHeight > 0
      ? Math.ceil(viewportHeight / rowSize) + 1
      : fallbackVisibleCount;
  return Math.min(count, visibleCount + overscan * 2);
}

// Reused keys keep rows mounted through scroll jumps, the focused one included.
function getRowSlots({
  windowLength: rowCount,
  anchorIndex,
  anchorKey,
  ...windowOptions
}: {
  windowLength: number;
  anchorIndex: number | null;
  anchorKey?: number;
} & Omit<
  Parameters<typeof getRowWindowSize>[0],
  "fallbackVisibleCount"
>): RowSlots {
  const windowLength = Math.max(rowCount, 1);
  const spareKey = Math.max(
    windowLength,
    getRowWindowSize({ ...windowOptions, fallbackVisibleCount: windowLength }),
  );
  return {
    windowLength,
    spareKey,
    anchorIndex,
    anchorKey: anchorKey ?? (anchorIndex ?? 0) % spareKey,
  };
}

function getRowSlotKey(
  index: number,
  { windowLength, spareKey, anchorIndex, anchorKey }: RowSlots,
) {
  if (anchorIndex === null) return index % windowLength;
  if (index === anchorIndex) return anchorKey;
  const key = index % windowLength;
  return key === anchorKey ? spareKey : key;
}

function getColumnWindowKey(params: {
  virtualizer: Virtualizer<HTMLDivElement, Element>;
  startCount: number;
  centerCount: number;
  centerStart: number;
  centerEnd: number;
}) {
  const { virtualizer, startCount, centerCount, centerStart, centerEnd } =
    params;
  const items = virtualizer.getVirtualItems();
  if (centerCount > 0 && items.length === 0) return "";
  let key = `${startCount}|${centerCount}|${centerStart}|${centerEnd}|`;
  for (const item of items) {
    key += `${item.index}:${item.start}:${item.end},`;
  }
  return key;
}

function parseColumnWindowKey(key: string): ColumnWindow | null {
  if (!key) return null;
  const [startCount, centerCount, centerStart, centerEnd, items = ""] =
    key.split("|");
  return {
    startCount: Number(startCount),
    centerCount: Number(centerCount),
    centerStart: Number(centerStart),
    centerEnd: Number(centerEnd),
    items: items
      .split(",")
      .filter(Boolean)
      .map((item) => {
        const [index, start, end] = item.split(":").map(Number);
        return { index: index ?? 0, start: start ?? 0, end: end ?? 0 };
      }),
  };
}

interface DataGridActionBarProps<TData extends RowData> extends Pick<
  DataGridProps<TData>,
  "table"
> {
  actionBar: React.ReactNode;
}

function DataGridActionBar<TData extends RowData>({
  table,
  actionBar,
}: DataGridActionBarProps<TData>) {
  return (
    <table.Subscribe
      selector={() =>
        table.getHasRowSelection() || table.getHasCellRangeSelection()
      }
    >
      {(hasSelection) => (hasSelection ? actionBar : null)}
    </table.Subscribe>
  );
}

interface DataGridHeaderProps<TData extends RowData>
  extends
    Pick<DataGridProps<TData>, "table" | "headerRef">,
    Required<Pick<DataGridProps<TData>, "stretchColumns">> {
  headerGroups: HeaderGroup<DataGridFeatures, TData>[];
  columnWindow: ColumnWindow | null;
}

const DataGridHeader = React.memo(
  DataGridHeaderImpl,
  (prev, next) =>
    prev.table.atoms === next.table.atoms &&
    prev.headerGroups === next.headerGroups &&
    prev.columnWindow === next.columnWindow &&
    prev.headerRef === next.headerRef &&
    prev.stretchColumns === next.stretchColumns,
) as typeof DataGridHeaderImpl;

function DataGridHeaderImpl<TData extends RowData>({
  table,
  headerRef,
  headerGroups,
  columnWindow,
  stretchColumns,
}: DataGridHeaderProps<TData>) {
  return (
    <table.Subscribe selector={selectHeaderState}>
      {({ sorting }) => (
        <div
          role="rowgroup"
          data-slot="data-grid-header"
          ref={headerRef}
          className="sticky top-0 z-30 grid border-b bg-background"
        >
          <div
            data-slot="data-grid-column-source"
            aria-hidden="true"
            hidden
            className="pointer-events-none absolute top-0 z-20 bg-foreground/5"
          />
          <div
            data-slot="data-grid-column-ghost"
            aria-hidden="true"
            hidden
            className="pointer-events-none absolute top-0 z-20 bg-foreground/10"
          />
          <div
            data-slot="data-grid-column-drop"
            aria-hidden="true"
            hidden
            className="pointer-events-none absolute top-0 z-30 w-0.5 -translate-x-1/2 bg-muted-foreground"
          />
          {headerGroups.map((headerGroup, rowIndex) => (
            <div
              key={headerGroup.id}
              role="row"
              aria-rowindex={rowIndex + 1}
              data-slot="data-grid-header-row"
              tabIndex={-1}
              className="flex w-full overflow-x-clip"
            >
              {getWindowedColumns(headerGroup.headers, columnWindow).map(
                (entry) => {
                  if (entry.type === "spacer") {
                    return (
                      <div
                        key={entry.key}
                        aria-hidden="true"
                        className="shrink-0"
                        style={{ width: entry.size }}
                      />
                    );
                  }

                  const { item: header, colIndex: columnIndex } = entry;
                  const primarySort =
                    sorting[0]?.id === header.column.id ? sorting[0] : null;

                  const nextHeader = headerGroup.headers[columnIndex + 1];
                  const isLastColumn =
                    columnIndex === headerGroup.headers.length - 1;

                  const { showEndBorder, showStartBorder } =
                    getColumnBorderVisibility({
                      column: header.column,
                      nextColumn: nextHeader?.column,
                    });

                  const cornerClassName = cn(
                    rowIndex === 0 && {
                      "rounded-ss-[calc(var(--radius-md)-1px)]":
                        columnIndex === 0,
                      "rounded-se-[calc(var(--radius-md)-1px)]": isLastColumn,
                    },
                  );

                  return (
                    <div
                      key={header.id}
                      role="columnheader"
                      aria-colindex={columnIndex + 1}
                      aria-sort={
                        primarySort
                          ? primarySort.desc
                            ? "descending"
                            : "ascending"
                          : undefined
                      }
                      data-slot="data-grid-header-cell"
                      data-column-id={header.column.id}
                      data-header-id={header.id}
                      tabIndex={-1}
                      onMouseDown={onHeaderCellMouseDown}
                      className={cn("group/header relative", {
                        grow: stretchColumns && header.column.id !== "select",
                        "border-e":
                          showEndBorder && header.column.id !== "select",
                        "border-s":
                          showStartBorder && header.column.id !== "select",
                      })}
                      style={{
                        ...getColumnPinningStyle(header.column),
                        width: getHeaderSizeVar(header.id),
                      }}
                    >
                      {header.isPlaceholder ? null : header.column.columnDef
                          .header !== undefined &&
                        typeof header.column.columnDef.header !== "string" ? (
                        <div
                          className={cn(
                            "size-full px-3 py-1.5 group-focus-within/header:ring-1 group-focus-within/header:ring-ring group-focus-within/header:ring-inset",
                            cornerClassName,
                          )}
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                        </div>
                      ) : (
                        <DataGridColumnHeader
                          table={table}
                          header={header}
                          className={cornerClassName}
                        />
                      )}
                    </div>
                  );
                },
              )}
            </div>
          ))}
        </div>
      )}
    </table.Subscribe>
  );
}

function selectHeaderState(state: TableState<DataGridFeatures>) {
  return {
    sorting: state.sorting,
    columnVisibility: state.columnVisibility,
    columnPinning: state.columnPinning,
    columnOrder: state.columnOrder,
    columnSizing: state.columnSizing,
    columnResizing: state.columnResizing,
  };
}

function onHeaderCellMouseDown(event: React.MouseEvent<HTMLDivElement>) {
  if (!event.currentTarget.querySelector("button, input, a[href]")) {
    event.preventDefault();
  }
}
