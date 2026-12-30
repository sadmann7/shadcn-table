"use client";

import type { ReactTable, RowData } from "@tanstack/react-table";

import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { DataGridStatus } from "@/lib/data-grid-types";

import { useDebouncedCallback } from "@/hooks/use-debounced-callback";
import { Button } from "@/registry/bases/ui-sdk/ui/button";
import { Input } from "@/registry/bases/ui-sdk/ui/input";
import { IconPlaceholder } from "@/registry/icons/icon-placeholder";

interface DataGridSearchProps<TData extends RowData> {
  table: ReactTable<DataGridFeatures, TData, unknown>;
}

export function DataGridSearch<TData extends RowData>({
  table,
}: DataGridSearchProps<TData>) {
  return (
    <table.Subscribe
      selector={(state) => ({
        searchOpen: state.searchOpen,
        searchQuery: state.searchQuery,
        matchIndex: state.searchMatchIndex,
        matchCount: table.getSearchMatches().length,
        rowCount: table.getRowModel().rows.length,
        hasMoreRows: !!table.options.hasMoreRows,
        status: table.options.status,
      })}
    >
      {(searchState) => (
        <DataGridSearchContent table={table} {...searchState} />
      )}
    </table.Subscribe>
  );
}

interface DataGridSearchContentProps<
  TData extends RowData,
> extends DataGridSearchProps<TData> {
  searchOpen: boolean;
  searchQuery: string;
  matchIndex: number;
  matchCount: number;
  rowCount: number;
  hasMoreRows: boolean;
  status: DataGridStatus | undefined;
}

const DataGridSearchContent = React.memo(
  DataGridSearchContentImpl,
  (prev, next) => {
    if (prev.table !== next.table) return false;
    if (prev.searchOpen !== next.searchOpen) return false;

    if (!next.searchOpen) return true;

    return (
      prev.matchIndex === next.matchIndex &&
      prev.matchCount === next.matchCount &&
      prev.rowCount === next.rowCount &&
      prev.hasMoreRows === next.hasMoreRows &&
      prev.status === next.status &&
      (!next.table.options.manualSearch ||
        prev.searchQuery === next.searchQuery)
    );
  },
) as typeof DataGridSearchContentImpl;

function DataGridSearchContentImpl<TData extends RowData>({
  table,
  searchOpen,
  searchQuery,
  matchIndex,
  matchCount,
  rowCount,
  hasMoreRows,
  status,
}: DataGridSearchContentProps<TData>) {
  const manualSearch = table.options.manualSearch;
  const inputRef = React.useRef<HTMLInputElement>(null);
  const isComposingRef = React.useRef(false);
  const isOpenedByQueryRef = React.useRef(false);
  const [hasQuery, setHasQuery] = React.useState(searchQuery.length > 0);
  const [isTyping, setIsTyping] = React.useState(false);
  const [prevSearchOpen, setPrevSearchOpen] = React.useState(searchOpen);
  if (searchOpen !== prevSearchOpen) {
    setPrevSearchOpen(searchOpen);
    if (!searchOpen) {
      setHasQuery(false);
      setIsTyping(false);
    }
  }

  const debouncedSearch = useDebouncedCallback((query: string) => {
    setIsTyping(false);
    table.setSearchQuery(query);
  }, 150);

  React.useEffect(() => {
    if (searchOpen) {
      if (isOpenedByQueryRef.current) return;
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return;
    }

    isComposingRef.current = false;
    if (!table.getSearchOpen()) isOpenedByQueryRef.current = false;
    if (manualSearch) debouncedSearch.cancel();
  }, [searchOpen, manualSearch, debouncedSearch, table]);

  React.useEffect(() => {
    if (!searchOpen) return;

    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        table.closeSearch();
      }
    }

    document.addEventListener("keydown", onEscape);

    return () => document.removeEventListener("keydown", onEscape);
  }, [searchOpen, table]);

  React.useEffect(() => {
    if (!manualSearch) return;
    if (searchQuery && !table.getSearchOpen()) {
      isOpenedByQueryRef.current = true;
      table.openSearch();
    }
    const input = inputRef.current;
    if (!input || isTyping || isComposingRef.current) return;
    if (input.value !== searchQuery) input.value = searchQuery;
    setHasQuery(searchQuery.length > 0);
  }, [manualSearch, searchQuery, isTyping, table]);

  function onQueryChange(query: string) {
    setHasQuery(query.length > 0);
    setIsTyping(true);
    debouncedSearch(query);
  }

  function onCompositionStart() {
    isComposingRef.current = true;
  }

  function onCompositionEnd(event: React.CompositionEvent<HTMLInputElement>) {
    isComposingRef.current = false;
    onQueryChange(event.currentTarget.value);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    event.stopPropagation();

    if (event.key === "Enter") {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (event.shiftKey) {
        table.goToPrevSearchMatch();
      } else {
        table.goToNextSearchMatch();
      }
    }
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (isComposingRef.current) return;
    onQueryChange(event.target.value);
  }

  function onClose() {
    table.closeSearch();
  }

  function onPrevMatch() {
    table.goToPrevSearchMatch();
  }

  function onNextMatch() {
    table.goToNextSearchMatch();
  }

  const loadedRowsText =
    hasMoreRows && !manualSearch
      ? ` in ${rowCount.toLocaleString()} loaded rows`
      : "";

  if (!searchOpen) return null;

  return (
    <div
      role="search"
      data-slot="data-grid-search"
      className="absolute inset-e-4 top-4 z-50 flex animate-in flex-col gap-2 rounded-lg border bg-background p-2 shadow-lg fade-in-0 slide-in-from-top-2"
    >
      <div className="flex items-center gap-2">
        <Input
          aria-label="Find in table"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Find in table..."
          className="w-64"
          ref={inputRef}
          defaultValue={searchQuery}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
        />
        <div className="flex items-center gap-1">
          <Button
            aria-label="Previous match"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onPrevMatch}
            onPointerDown={onTriggerPointerDown}
            disabled={matchCount === 0}
          >
            <IconPlaceholder
              lucide="ChevronUp"
              tabler="IconChevronUp"
              hugeicons="ArrowUp01Icon"
              phosphor="CaretUpIcon"
              remixicon="RiArrowUpSLine"
            />
          </Button>
          <Button
            aria-label="Next match"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onNextMatch}
            onPointerDown={onTriggerPointerDown}
            disabled={matchCount === 0}
          >
            <IconPlaceholder
              lucide="ChevronDown"
              tabler="IconChevronDown"
              hugeicons="ArrowDown01Icon"
              phosphor="CaretDownIcon"
              remixicon="RiArrowDownSLine"
            />
          </Button>
          <Button
            aria-label="Close search"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onClose}
          >
            <IconPlaceholder
              lucide="X"
              tabler="IconX"
              hugeicons="Cancel01Icon"
              phosphor="XIcon"
              remixicon="RiCloseLine"
            />
          </Button>
        </div>
      </div>
      <div
        role="status"
        className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground"
      >
        {hasQuery && manualSearch && (isTyping || status === "refreshing") ? (
          <span>Searching…</span>
        ) : hasQuery && manualSearch && status === "error" ? (
          <span>Couldn't search</span>
        ) : matchCount > 0 ? (
          <span>{`${matchIndex + 1} of ${matchCount}${manualSearch && hasMoreRows ? "+" : ""}${loadedRowsText}`}</span>
        ) : hasQuery && manualSearch && rowCount > 0 ? (
          <span>{`${rowCount.toLocaleString()}${hasMoreRows ? "+" : ""} ${rowCount === 1 ? "row" : "rows"} found`}</span>
        ) : hasQuery ? (
          <span>{`No results${loadedRowsText}`}</span>
        ) : (
          <span>Type to search</span>
        )}
      </div>
    </div>
  );
}

function onTriggerPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId);
  }

  // Keeps the trigger from taking focus from the input.
  if (event.button === 0 && !event.ctrlKey && event.pointerType === "mouse") {
    event.preventDefault();
  }
}
