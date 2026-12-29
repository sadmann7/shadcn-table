import type { CellError, SaveDetails, SaveResult } from "@/lib/data-grid-types";

import { generateId } from "@/lib/id";

import { createRandom } from "../../lib/random";

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number | null;
  stock: number | null;
  notes: string;
}

export interface SaveLogEntry {
  id: number;
  summary: string;
  status: "saving" | "saved" | "refused" | "failed";
}

interface ServerState {
  products: Product[];
  delay: number;
  isNextSaveFailing: boolean;
  log: SaveLogEntry[];
}

export const MAX_PRICE = 500;
export const categories = ["Decks", "Trucks", "Wheels", "Bearings", "Shoes"];

const MAX_LOG_LENGTH = 100;
const PRODUCT_COUNT = 200;
const brands = ["Element", "Birdhouse", "Baker", "Spitfire", "Independent"];

const initialState: ServerState = {
  products: createProducts(),
  delay: 1000,
  isNextSaveFailing: false,
  log: [],
};
let state = initialState;
const listeners = new Set<() => void>();

export const fakeServer = {
  saveProducts,
  fetchProducts,
  setState,
  getState: () => state,
  getInitialState: () => initialState,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function createProduct(): Product {
  return {
    id: generateId(),
    name: "",
    category: "Decks",
    price: null,
    stock: 0,
    notes: "",
  };
}

async function saveProducts(
  details: SaveDetails<Product>,
): Promise<SaveResult> {
  const isFailing = state.isNextSaveFailing;
  const id = (state.log[0]?.id ?? 0) + 1;
  const entry = { id, status: "saving" as const, summary: getSummary(details) };
  setState({
    isNextSaveFailing: false,
    log: [entry, ...state.log].slice(0, MAX_LOG_LENGTH),
  });

  await sleep(state.delay);

  if (isFailing) {
    setStatus(id, "failed");
    throw new Error("The server is not responding.");
  }
  const { products, cellErrors } = applySave(state.products, details);
  setState({ products });
  setStatus(id, cellErrors.length > 0 ? "refused" : "saved");
  return { cellErrors };
}

async function fetchProducts() {
  const { products, delay } = state;
  await sleep(delay / 2);
  return products;
}

function setState(updates: Partial<ServerState>) {
  state = { ...state, ...updates };
  for (const listener of listeners) listener();
}

function setStatus(id: number, status: SaveLogEntry["status"]) {
  setState({
    log: state.log.map((entry) =>
      entry.id === id ? { ...entry, status } : entry,
    ),
  });
}

function applySave(
  current: Product[],
  { changes, addedRows, addedRowPositions, removedRows }: SaveDetails<Product>,
) {
  const removedIds = new Set(removedRows.map(({ id }) => id));
  const products = current.filter(({ id }) => !removedIds.has(id));
  const cellErrors: CellError[] = [];

  for (const [order, row] of addedRows.entries()) {
    const afterRowId = addedRowPositions[order]?.afterRowId;
    const index = products.findIndex(({ id }) => id === afterRowId);
    products.splice(index + 1, 0, row);
    if (!getIsTooHigh(row.price)) continue;
    products[index + 1] = { ...row, price: null };
    cellErrors.push(getPriceError(row.id));
  }
  for (const { rowId, columnId, newValue } of changes) {
    const index = products.findIndex(({ id }) => id === rowId);
    const product = products[index];
    if (!product) continue;
    if (columnId === "price" && getIsTooHigh(newValue)) {
      cellErrors.push(getPriceError(rowId));
    } else {
      products[index] = { ...product, [columnId]: newValue };
    }
  }
  return { products, cellErrors };
}

function getIsTooHigh(value: unknown) {
  return typeof value === "number" && value > MAX_PRICE;
}

function getPriceError(rowId: string): CellError {
  return { rowId, columnId: "price", message: `The most is $${MAX_PRICE}.` };
}

function getSummary({
  reason,
  changes,
  addedRows,
  removedRows,
}: SaveDetails<Product>) {
  const parts = [
    changes.length > 0 && getCount(changes.length, "cell"),
    addedRows.length > 0 && `${getCount(addedRows.length, "row")} added`,
    removedRows.length > 0 && `${getCount(removedRows.length, "row")} deleted`,
  ];
  return `${reason}: ${parts.filter(Boolean).join(", ")}`;
}

function getCount(count: number, noun: string) {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

function createProducts() {
  const random = createRandom(7);
  const pick = (items: string[]) =>
    items[Math.floor(random() * items.length)] ?? "";
  return Array.from({ length: PRODUCT_COUNT }, (_, index): Product => {
    const category = pick(categories);
    return {
      id: `product-${index + 1}`,
      name: `${pick(brands)} ${category.toLowerCase()} ${index + 1}`,
      category,
      price: 15 + Math.floor(random() * 120),
      stock: Math.floor(random() * 300),
      notes: "",
    };
  });
}

function sleep(duration: number) {
  return new Promise((resolve) => setTimeout(resolve, duration));
}
