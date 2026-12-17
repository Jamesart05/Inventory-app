// A small, dependency-free IndexedDB wrapper. It holds two things so the
// app stays usable with a poor or absent network connection:
//   1. A cache of the item list, so items/page.tsx has something to show
//      when the network fetch fails.
//   2. A queue of "local transactions" (sales/purchases) — every sale or
//      purchase is written here first, then synced to the server when
//      possible. The receipt pages always read from here, so a receipt
//      looks and behaves the same whether it's synced yet or not.

import { Item } from './api';

const DB_NAME = 'inventory-offline';
const DB_VERSION = 1;
const STORE_ITEMS = 'items_cache';
const STORE_TX = 'transactions';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TX)) {
        db.createObjectStore(STORE_TX, { keyPath: 'clientId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

// ---- Item cache ----

export async function cacheItems(items: Item[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readwrite');
      const store = tx.objectStore(STORE_ITEMS);
      items.forEach((item) => store.put(item));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Offline caching is a convenience, not critical — fail silently.
  }
}

export async function getCachedItems(): Promise<Item[]> {
  try {
    const items = await withStore<Item[]>(STORE_ITEMS, 'readonly', (s) => s.getAll());
    return items.sort((a, b) => {
      const diffA = a.quantity - a.reorderLevel;
      const diffB = b.quantity - b.reorderLevel;
      if (diffA !== diffB) return diffA - diffB;
      return a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
}

export async function patchCachedItemQuantity(itemId: string, delta: number): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readwrite');
      const store = tx.objectStore(STORE_ITEMS);
      const getReq = store.get(itemId);
      getReq.onsuccess = () => {
        const item = getReq.result as Item | undefined;
        if (item) {
          item.quantity = (item.quantity || 0) + delta;
          store.put(item);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // best-effort
  }
}

// ---- Local transaction queue (sales & purchases) ----

export interface LocalTxItem {
  itemId: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  shortBy?: number;
}

export interface LocalTx {
  clientId: string;
  kind: 'sale' | 'purchase';
  customerName?: string;
  supplierName?: string;
  note?: string;
  priceType?: 'RETAIL' | 'WHOLESALE';
  items: LocalTxItem[];
  subtotal: number;
  discountType: 'AMOUNT' | 'PERCENT';
  discountValue: number;
  total: number;
  createdAt: string;
  status: 'pending' | 'synced' | 'error';
  serverId?: string;
  hasStockConflict?: boolean;
  error?: string;
}

export async function saveLocalTransaction(tx: LocalTx): Promise<void> {
  await withStore(STORE_TX, 'readwrite', (s) => s.put(tx));
}

export async function updateLocalTransaction(clientId: string, patch: Partial<LocalTx>): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_TX, 'readwrite');
    const store = tx.objectStore(STORE_TX);
    const getReq = store.get(clientId);
    getReq.onsuccess = () => {
      const existing = getReq.result as LocalTx | undefined;
      if (existing) store.put({ ...existing, ...patch });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalTransaction(clientId: string): Promise<LocalTx | undefined> {
  return withStore<LocalTx | undefined>(STORE_TX, 'readonly', (s) => s.get(clientId));
}

export async function listLocalTransactions(kind?: 'sale' | 'purchase'): Promise<LocalTx[]> {
  const all = await withStore<LocalTx[]>(STORE_TX, 'readonly', (s) => s.getAll());
  const filtered = kind ? all.filter((t) => t.kind === kind) : all;
  return filtered.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getPendingCount(): Promise<number> {
  const all = await withStore<LocalTx[]>(STORE_TX, 'readonly', (s) => s.getAll());
  return all.filter((t) => t.status !== 'synced').length;
}
