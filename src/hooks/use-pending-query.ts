import {
  type ColumnFiltersState,
  functionalUpdate,
  type Updater,
} from "@tanstack/react-table";
import * as React from "react";

import type {
  AnyDataTableConfig,
  DataTableQueryChangeOptions,
  DataTableQueryState,
  InferDataTableQuery,
} from "@/lib/data-table-config";
import type { ColumnFilterItem, DataTableQuery } from "@/lib/data-table-types";

import { getColumnFiltersKey } from "@/lib/data-table-parsers";

const TYPING_DEBOUNCE_MS = 300;
const SETTLE_MS = 800;

interface PendingQuery {
  query: DataTableQuery;
  key: string;
  baseKey: string | null;
  sentQuery: DataTableQuery;
  sentKeys: string[];
  isSent: boolean;
  isAnswered: boolean;
  answer: Promise<unknown> | null;
}

interface FiltersDraft {
  filters: ColumnFiltersState;
  queryFiltersKey: string;
}

interface QueryChangeKind {
  isTyped?: boolean;
  isReorder?: boolean;
  isReplace?: boolean;
}

interface PendingQueryOptions<TConfig extends AnyDataTableConfig> {
  queryState: DataTableQueryState<TConfig> | undefined;
  isFetching: boolean;
}

function usePendingQuery<TConfig extends AnyDataTableConfig>({
  queryState,
  isFetching,
}: PendingQueryOptions<TConfig>) {
  const queryProp = queryState?.query;
  const queryKey = queryProp ? getQueryKey(queryProp) : "";
  const [pending, setPending] = React.useState<PendingQuery | null>(null);
  if (pending && queryProp && pending.baseKey !== queryKey) {
    setPending(getCommittedPending(pending, queryProp, queryKey));
  }
  const activePending = pending?.baseKey === queryKey ? pending : null;
  const pendingQuery =
    activePending && activePending.key !== queryKey
      ? activePending.query
      : null;
  const typingQuery =
    activePending && !activePending.isSent ? activePending.query : null;
  const settlingPending =
    activePending?.isSent && activePending.isAnswered && !activePending.answer
      ? activePending
      : null;
  const isAwaitingAnswer =
    pendingQuery !== null &&
    (settlingPending !== null || !!activePending?.answer);
  const isAwaitingSend = pendingQuery !== null && typingQuery !== null;
  const query: DataTableQuery | undefined = pendingQuery ?? queryProp;

  const queryFiltersKey = getColumnFiltersKey(query?.filters ?? []);
  const [draft, setDraft] = React.useState<FiltersDraft | null>(null);
  const filtersDraft =
    draft?.queryFiltersKey === queryFiltersKey ? draft.filters : null;

  const latestPendingRef = React.useRef<PendingQuery | null>(null);
  const latestFiltersRef = React.useRef<ColumnFiltersState | null>(null);

  function sendPending(
    pending: PendingQuery,
    options?: DataTableQueryChangeOptions,
  ) {
    const sentPending = getSentPending(pending);
    latestPendingRef.current = sentPending;
    setPending(sentPending);

    const answer = queryState?.onQueryChange(
      sentPending.query as InferDataTableQuery<TConfig>,
      options,
    );
    if (!(answer instanceof Promise)) return;
    void answer.then();

    const awaitingPending = { ...sentPending, answer };
    if (latestPendingRef.current === sentPending) {
      latestPendingRef.current = awaitingPending;
    }
    setPending((current) =>
      current === sentPending ? awaitingPending : current,
    );
  }

  const syncRef = React.useRef({ sendPending, activePending });
  React.useLayoutEffect(() => {
    syncRef.current = { sendPending, activePending };
    latestPendingRef.current = null;
    latestFiltersRef.current = null;
  });

  React.useEffect(() => {
    if (!typingQuery) return;
    const timer = setTimeout(() => {
      const { sendPending, activePending } = syncRef.current;
      if (latestPendingRef.current) return;
      if (activePending?.query !== typingQuery) return;
      sendPending(activePending);
    }, TYPING_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typingQuery]);

  React.useEffect(() => {
    if (!activePending?.answer) return;
    let isCurrent = true;
    function onSettled() {
      if (!isCurrent) return;
      React.startTransition(() => {
        setPending((current) =>
          current && current === activePending
            ? getSettledPending(current)
            : current,
        );
      });
    }
    activePending.answer.then(onSettled, onSettled);
    return () => {
      isCurrent = false;
    };
  }, [activePending]);

  React.useEffect(() => {
    if (!settlingPending || isFetching) return;
    const timer = setTimeout(() => {
      setPending((current) => (current === settlingPending ? null : current));
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settlingPending, isFetching]);

  function getLatestQuery(current: DataTableQuery) {
    return latestPendingRef.current?.query ?? current;
  }

  function updateFiltersDraft(
    updater: Updater<ColumnFiltersState>,
    columnFilters: ColumnFiltersState,
    getQueryFilters: (filters: ColumnFiltersState) => ColumnFilterItem[],
  ) {
    const filters = functionalUpdate(
      updater,
      latestFiltersRef.current ?? columnFilters,
    );
    latestFiltersRef.current = filters;
    const queryFilters = getQueryFilters(filters);
    setDraft({ filters, queryFiltersKey: getColumnFiltersKey(queryFilters) });
    return queryFilters;
  }

  function updateQuery(
    current: DataTableQuery,
    patch: Partial<DataTableQuery>,
    {
      isTyped = false,
      isReorder = false,
      isReplace = false,
    }: QueryChangeKind = {},
  ) {
    const previous = latestPendingRef.current ?? activePending;
    const latest = getLatestQuery(current);
    const next = mergeQuery(latest, patch);
    const nextKey = getQueryKey(next);
    if (nextKey === getQueryKey(latest) && !isReorder) return;
    const isAtTarget = nextKey === getTargetKey(previous, queryKey);
    const nextPending: PendingQuery = {
      query: next,
      key: nextKey,
      baseKey: queryKey,
      sentQuery: previous?.sentQuery ?? current,
      sentKeys: previous?.sentKeys ?? [],
      isSent: isAtTarget,
      isAnswered: previous?.isAnswered ?? false,
      answer: previous?.answer ?? null,
    };
    if (isReorder || (!isAtTarget && !isTyped)) {
      sendPending(nextPending, isReplace ? { replace: true } : undefined);
    } else {
      latestPendingRef.current = nextPending;
      setPending(nextPending);
    }
  }

  return {
    query,
    queryKey,
    pendingQuery,
    isAwaitingAnswer,
    isAwaitingSend,
    queryFiltersKey,
    filtersDraft,
    updateFiltersDraft,
    getLatestQuery,
    updateQuery,
  };
}

function getQueryKey(query: DataTableQuery) {
  return JSON.stringify([query.page, query.perPage, getRowsKey(query)]);
}

function getRowsKey(query: DataTableQuery) {
  return JSON.stringify([
    query.sorting,
    query.joinOperator,
    query.globalFilter,
    getColumnFiltersKey(query.filters),
  ]);
}

function getChangedFilterIds(
  previous: ColumnFilterItem[],
  next: ColumnFilterItem[],
) {
  const ids = new Set([...previous, ...next].map((filter) => filter.id));
  return [...ids].filter(
    (id) =>
      getColumnFiltersKey(previous.filter((filter) => filter.id === id)) !==
      getColumnFiltersKey(next.filter((filter) => filter.id === id)),
  );
}

function getCommittedPending(
  pending: PendingQuery,
  query: DataTableQuery,
  queryKey: string,
): PendingQuery | null {
  const index = pending.sentKeys.indexOf(queryKey);
  const isSettled = pending.baseKey === null;
  const isOutsideChange =
    index === -1 &&
    !pending.isSent &&
    pending.answer !== null &&
    pending.sentKeys.length === 0;
  if (isSettled || isOutsideChange) {
    return getRebasedPending(pending, query, queryKey);
  }
  const isAtBase = pending.isSent && pending.key === pending.baseKey;
  if (index === -1 && (!pending.answer || isAtBase)) return null;
  const sentKeys = pending.sentKeys.slice(index + 1);
  if (sentKeys.length === 0 && pending.isSent) return null;
  return {
    ...pending,
    baseKey: queryKey,
    sentKeys,
    isAnswered: sentKeys.length > 0,
  };
}

function getRebasedPending(
  pending: PendingQuery,
  query: DataTableQuery,
  queryKey: string,
): PendingQuery | null {
  const { sentQuery, query: typedQuery } = pending;
  const next = mergeQuery(query, {
    filters: getRebasedFilters(sentQuery.filters, typedQuery.filters, query),
    globalFilter:
      typedQuery.globalFilter === sentQuery.globalFilter
        ? query.globalFilter
        : typedQuery.globalFilter,
    ...(typedQuery.page !== sentQuery.page && { page: typedQuery.page }),
  });
  const key = getQueryKey(next);
  if (key === queryKey) return null;
  return {
    ...pending,
    query: next,
    key,
    baseKey: queryKey,
    sentQuery: query,
  };
}

function getRebasedFilters(
  sentFilters: ColumnFilterItem[],
  typedFilters: ColumnFilterItem[],
  { filters }: DataTableQuery,
) {
  if (getColumnFiltersKey(sentFilters) === getColumnFiltersKey(filters)) {
    return typedFilters;
  }
  const typedIds = new Set(getChangedFilterIds(sentFilters, typedFilters));
  return [
    ...filters.filter((filter) => !typedIds.has(filter.id)),
    ...typedFilters.filter((filter) => typedIds.has(filter.id)),
  ];
}

function getSentPending(pending: PendingQuery): PendingQuery {
  return {
    ...pending,
    sentQuery: pending.query,
    sentKeys: [...pending.sentKeys, pending.key],
    isSent: true,
    answer: null,
  };
}

function getSettledPending(pending: PendingQuery): PendingQuery | null {
  if (pending.isSent) return null;
  return {
    ...pending,
    baseKey: null,
    sentKeys: [],
    isAnswered: false,
    answer: null,
  };
}

function mergeQuery(
  query: DataTableQuery,
  patch: Partial<DataTableQuery>,
): DataTableQuery {
  const next = { ...query, ...patch };
  const resetsPage =
    patch.page === undefined && getRowsKey(next) !== getRowsKey(query);
  return resetsPage ? { ...next, page: 1 } : next;
}

function getTargetKey(pending: PendingQuery | null, queryKey: string) {
  return pending?.sentKeys.at(-1) ?? queryKey;
}

export {
  getChangedFilterIds,
  getQueryKey,
  getRowsKey,
  type QueryChangeKind,
  usePendingQuery,
};
