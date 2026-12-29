import type { CellChange } from "@/lib/data-grid-types";
import type { DataTableQuery } from "@/lib/data-table-types";

import { createDataTableConfig } from "@/lib/data-table-config";
import { matchesFilter } from "@/lib/data-table-filters";

import { generatePeople, type Person } from "../../data-grid/lib/seeds";

interface ServerState {
  delay: number;
  isNextLoadFailing: boolean;
}

export interface PeoplePage {
  rows: Person[];
  rowCount: number;
  nextOffset: number | undefined;
}

export const peopleConfig = createDataTableConfig<Person>()({
  columns: {
    name: { variant: "text" },
    age: { variant: "number" },
    email: { variant: "text" },
    department: { variant: "select" },
    salary: { variant: "number" },
    isActive: { variant: "boolean" },
    startDate: { variant: "date" },
    feedback: { variant: "text", enableSorting: false },
  },
  enableGlobalFilter: true,
});

export type PeopleQuery = typeof peopleConfig.defaultQuery;

const PAGE_SIZE = 200;
const ROW_COUNT = 12_000;
const SEARCHED_COLUMNS = ["name", "email", "department", "feedback"] as const;

const initialState: ServerState = { delay: 1000, isNextLoadFailing: false };
let state = initialState;
let people: Person[] | null = null;
const listeners = new Set<() => void>();

export const fakeServer = {
  fetchPeople,
  savePeople,
  setState,
  getState: () => state,
  getInitialState: () => initialState,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

async function fetchPeople(
  query: PeopleQuery,
  offset: number,
): Promise<PeoplePage> {
  const isFailing = state.isNextLoadFailing;
  if (isFailing) setState({ isNextLoadFailing: false });
  await new Promise((resolve) => setTimeout(resolve, state.delay));
  if (isFailing) throw new Error("The server didn't answer.");

  const matches = queryPeople(query);
  const nextOffset = offset + PAGE_SIZE;
  return {
    rows: matches.slice(offset, nextOffset),
    rowCount: matches.length,
    nextOffset: nextOffset < matches.length ? nextOffset : undefined,
  };
}

function savePeople(changes: CellChange[]) {
  const valuesById = new Map<string, Record<string, unknown>>();
  for (const { rowId, columnId, newValue } of changes) {
    valuesById.set(rowId, { ...valuesById.get(rowId), [columnId]: newValue });
  }
  people = getPeople().map((person) => ({
    ...person,
    ...valuesById.get(person.id),
  }));
}

function setState(patch: Partial<ServerState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function queryPeople({
  filters,
  sorting,
  globalFilter,
}: DataTableQuery<keyof Person, keyof Person>) {
  const search = globalFilter.toLowerCase();
  const matches = getPeople().filter(
    (person) =>
      filters.every((filter) => matchesFilter(person[filter.id], filter)) &&
      SEARCHED_COLUMNS.some((id) =>
        (person[id] ?? "").toLowerCase().includes(search),
      ),
  );
  return matches.sort((a, b) => {
    for (const { id, desc } of sorting) {
      const order = compareValues(a[id], b[id]);
      if (order !== 0) return desc ? -order : order;
    }
    return 0;
  });
}

function getPeople() {
  people ??= generatePeople(ROW_COUNT);
  return people;
}

function compareValues(a: unknown, b: unknown) {
  if (typeof a === "string" && typeof b === "string") {
    return a.localeCompare(b);
  }
  return Number(a) - Number(b);
}
