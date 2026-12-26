import type { CellError, DataChangeDetails } from "@/lib/data-grid-types";

import { generateId } from "@/lib/id";

import { createRandom } from "../../lib/random";

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number | null;
  stock: number | null;
  supplier: string;
  notes: string;
  createdAt: number;
}

export interface ServerSettings {
  delay: number;
  failRate: number;
  isNextSaveFailing: boolean;
  isRefusingPrices: boolean;
  isRefetchingLate: boolean;
}

export interface SaveLogEntry {
  id: number;
  reason: string;
  summary: string;
  detail: string;
  status: "saving" | "saved" | "refused" | "failed";
  message?: string;
}

interface ServerState {
  products: Product[];
  settings: ServerSettings;
  log: SaveLogEntry[];
}

export const MAX_PRICE = 500;
export const categories = ["Decks", "Trucks", "Wheels", "Bearings", "Shoes"];

const MAX_LOG_LENGTH = 100;
const PRODUCT_COUNT = 200;
const brands = ["Element", "Birdhouse", "Baker", "Spitfire", "Independent"];
const suppliers = ["Tampa", "Eastern", "Blackbox", "Ollie Supply"];

export const fakeServer = createFakeServer();

export function createProduct(): Product {
  return {
    id: generateId(),
    name: "",
    category: "Decks",
    price: null,
    stock: 0,
    supplier: "",
    notes: "",
    createdAt: Date.now(),
  };
}

export function getProductsAsText(count: number) {
  return Array.from({ length: count }, (_, index) =>
    [
      `Pasted ${index + 1}`,
      categories[index % categories.length],
      20 + (index % 80),
      index,
      suppliers[index % suppliers.length],
    ].join("\t"),
  ).join("\n");
}

function createFakeServer() {
  let state: ServerState = {
    products: createProducts(),
    settings: {
      delay: 1000,
      failRate: 0,
      isNextSaveFailing: false,
      isRefusingPrices: true,
      isRefetchingLate: false,
    },
    log: [],
  };
  let lateProducts = state.products;
  let saveCount = 0;
  const initialState = state;
  const listeners = new Set<() => void>();

  function setState(updates: Partial<ServerState>) {
    state = { ...state, ...updates };
    for (const listener of listeners) listener();
  }

  function setSettings(settings: Partial<ServerSettings>) {
    setState({ settings: { ...state.settings, ...settings } });
  }

  function setLogEntry(id: number, updates: Partial<SaveLogEntry>) {
    setState({
      log: state.log.map((entry) =>
        entry.id === id ? { ...entry, ...updates } : entry,
      ),
    });
  }

  async function saveProducts(details: DataChangeDetails<Product>) {
    const { delay, failRate, isNextSaveFailing } = state.settings;
    const isFailing = isNextSaveFailing || Math.random() * 100 < failRate;
    if (isNextSaveFailing) setSettings({ isNextSaveFailing: false });
    const id = ++saveCount;
    setState({
      log: [
        { id, status: "saving" as const, ...describeSave(details) },
        ...state.log,
      ].slice(0, MAX_LOG_LENGTH),
    });

    await sleep(delay);

    if (isFailing) {
      setLogEntry(id, { status: "failed" });
      throw new Error("The server is not responding.");
    }

    const { products, errors } = applySave(
      state.products,
      details,
      state.settings.isRefusingPrices,
    );
    lateProducts = state.products;
    setState({ products });
    setLogEntry(id, {
      status: errors.length > 0 ? "refused" : "saved",
      message:
        errors.length > 0
          ? `Refused ${getCount(errors.length, "cell")}`
          : undefined,
    });
    return errors;
  }

  async function fetchProducts() {
    const { delay, isRefetchingLate } = state.settings;
    const products = isRefetchingLate ? lateProducts : state.products;
    await sleep(delay / 2);
    return products.map((product) => ({ ...product }));
  }

  return {
    saveProducts,
    fetchProducts,
    setSettings,
    clearLog: () => setState({ log: [] }),
    getState: () => state,
    getInitialState: () => initialState,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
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
      supplier: pick(suppliers),
      notes: "",
      createdAt: index,
    };
  });
}

function applySave(
  current: Product[],
  { changes, addedRows, removedRows }: DataChangeDetails<Product>,
  isRefusingPrices: boolean,
) {
  const errors: CellError[] = [];
  const productsById = new Map(
    [...current, ...addedRows].map((product) => [product.id, product]),
  );
  for (const { id } of removedRows) productsById.delete(id);
  for (const { rowId, columnId, newValue } of changes) {
    const product = productsById.get(rowId);
    if (!product) continue;
    if (isRefusingPrices && columnId === "price" && getIsTooHigh(newValue)) {
      errors.push({ rowId, columnId, message: `The most is $${MAX_PRICE}.` });
      continue;
    }
    productsById.set(rowId, { ...product, [columnId]: newValue });
  }
  if (isRefusingPrices) {
    for (const { id, price } of addedRows) {
      if (!getIsTooHigh(price)) continue;
      errors.push({
        rowId: id,
        columnId: "price",
        message: `The most is $${MAX_PRICE}.`,
      });
      const product = productsById.get(id);
      if (product) productsById.set(id, { ...product, price: null });
    }
  }
  const products = [...productsById.values()].sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  return { products, errors };
}

function describeSave({
  reason,
  changes,
  addedRows,
  removedRows,
}: DataChangeDetails<Product>) {
  const summary = [
    changes.length > 0 && getCount(changes.length, "cell"),
    addedRows.length > 0 && `${getCount(addedRows.length, "row")} added`,
    removedRows.length > 0 && `${getCount(removedRows.length, "row")} deleted`,
  ]
    .filter(Boolean)
    .join(", ");
  const detail = changes
    .slice(0, 3)
    .map(
      ({ columnId, previousValue, newValue }) =>
        `${columnId}: ${getText(previousValue)} → ${getText(newValue)}`,
    )
    .join("\n");
  const moreCount = changes.length - 3;
  return {
    reason,
    summary,
    detail: moreCount > 0 ? `${detail}\n${moreCount} more` : detail,
  };
}

function getIsTooHigh(value: unknown) {
  return typeof value === "number" && value > MAX_PRICE;
}

function getCount(count: number, noun: string) {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

function getText(value: unknown) {
  if (value === null || value === "") return "empty";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function sleep(duration: number) {
  return new Promise((resolve) => setTimeout(resolve, duration));
}
