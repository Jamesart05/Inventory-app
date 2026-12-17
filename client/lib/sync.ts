// Pushes queued offline sales/purchases to the server whenever a connection
// is available, and lets UI components (TopBar's pending badge, the
// Sales/Purchases history pages) react to the pending count changing.

import { salesApi, purchasesApi } from './api';
import {
  LocalTx,
  LocalTxItem,
  getPendingCount,
  listLocalTransactions,
  patchCachedItemQuantity,
  saveLocalTransaction,
  updateLocalTransaction,
} from './offline-db';

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

type Listener = (pendingCount: number) => void;
const listeners = new Set<Listener>();

export function onSyncChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function notify() {
  const count = await getPendingCount();
  listeners.forEach((fn) => fn(count));
}

function isNetworkError(err: any) {
  // A fetch() that never reached the server (offline, DNS failure, etc.)
  // throws a TypeError — anything else (4xx/5xx) is a real server response
  // and should be recorded as a sync error, not retried forever.
  return err instanceof TypeError || err?.message === 'Failed to fetch' || err?.message === 'Network request failed';
}

let syncing = false;

export async function syncPending(): Promise<void> {
  if (syncing) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  syncing = true;
  try {
    const pending = (await listLocalTransactions()).filter((t) => t.status !== 'synced');
    for (const tx of pending) {
      try {
        if (tx.kind === 'sale') {
          const { sale } = await salesApi.create({
            clientId: tx.clientId,
            customerName: tx.customerName,
            note: tx.note,
            priceType: tx.priceType as 'RETAIL' | 'WHOLESALE',
            discountType: tx.discountType,
            discountValue: tx.discountValue,
            items: tx.items.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitPrice: l.unitPrice })),
          });
          await updateLocalTransaction(tx.clientId, {
            status: 'synced',
            serverId: sale.id,
            hasStockConflict: sale.hasStockConflict,
            items: sale.items.map((l) => ({
              itemId: l.itemId,
              name: l.name,
              unit: l.unit,
              quantity: l.quantity,
              unitPrice: Number(l.unitPrice),
              lineTotal: Number(l.lineTotal),
              shortBy: l.shortBy,
            })),
          });
        } else {
          const { purchase } = await purchasesApi.create({
            clientId: tx.clientId,
            supplierName: tx.supplierName,
            note: tx.note,
            discountType: tx.discountType,
            discountValue: tx.discountValue,
            items: tx.items.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitPrice: l.unitPrice })),
          });
          await updateLocalTransaction(tx.clientId, {
            status: 'synced',
            serverId: purchase.id,
            items: purchase.items.map((l) => ({
              itemId: l.itemId,
              name: l.name,
              unit: l.unit,
              quantity: l.quantity,
              unitPrice: Number(l.unitPrice),
              lineTotal: Number(l.lineTotal),
            })),
          });
        }
      } catch (err: any) {
        if (isNetworkError(err)) {
          // Still offline (or the request just failed in flight) — stop for
          // now, the 'online' listener or the next interval tick will retry.
          break;
        }
        await updateLocalTransaction(tx.clientId, {
          status: 'error',
          error: err?.message || 'Sync failed — check this transaction',
        });
      }
    }
  } finally {
    syncing = false;
    await notify();
  }
}

export interface QueueInput {
  clientId: string;
  lines: LocalTxItem[];
  discountType: 'AMOUNT' | 'PERCENT';
  discountValue: number;
  note?: string;
  customerName?: string;
  supplierName?: string;
  priceType?: 'RETAIL' | 'WHOLESALE';
}

// Called by the Sales/Purchases forms on submit. Always writes locally first
// (so a receipt can render immediately, online or not), applies an
// optimistic stock adjustment to the cached item list, then tries to sync
// right away — which, when online, makes the whole thing feel instant.
export async function queueOrSendTransaction(kind: 'sale' | 'purchase', input: QueueInput): Promise<LocalTx> {
  const subtotal = round2(input.lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0));
  const discounted =
    input.discountType === 'PERCENT'
      ? subtotal - (subtotal * input.discountValue) / 100
      : subtotal - input.discountValue;
  const total = round2(Math.max(0, discounted));

  const tx: LocalTx = {
    clientId: input.clientId,
    kind,
    customerName: input.customerName,
    supplierName: input.supplierName,
    note: input.note,
    priceType: input.priceType,
    items: input.lines.map((l) => ({ ...l, lineTotal: round2(l.quantity * l.unitPrice) })),
    subtotal,
    discountType: input.discountType,
    discountValue: input.discountValue,
    total,
    createdAt: new Date().toISOString(),
    status: 'pending',
  };

  await saveLocalTransaction(tx);

  for (const line of input.lines) {
    await patchCachedItemQuantity(line.itemId, kind === 'sale' ? -line.quantity : line.quantity);
  }

  await notify();
  await syncPending();

  return tx;
}

let started = false;

export function initSync(): () => void {
  if (started) return () => {};
  started = true;

  const handleOnline = () => syncPending();
  window.addEventListener('online', handleOnline);
  const interval = setInterval(syncPending, 30000);
  syncPending();

  return () => {
    window.removeEventListener('online', handleOnline);
    clearInterval(interval);
    started = false;
  };
}
