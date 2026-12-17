'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import BarcodeScanner from './BarcodeScanner';
import { Item, itemsApi } from '@/lib/api';
import { getCachedItems } from '@/lib/offline-db';
import { queueOrSendTransaction } from '@/lib/sync';

interface CartLine {
  itemId: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  available: number;
}

interface Props {
  kind: 'sale' | 'purchase';
}

function money(n: number) {
  return Number.isFinite(n) ? n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00';
}

export default function TransactionForm({ kind }: Props) {
  const router = useRouter();
  const isSale = kind === 'sale';

  const [allItems, setAllItems] = useState<Item[]>([]);
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [priceType, setPriceType] = useState<'RETAIL' | 'WHOLESALE'>('RETAIL');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [counterparty, setCounterparty] = useState('');
  const [note, setNote] = useState('');
  const [discountType, setDiscountType] = useState<'AMOUNT' | 'PERCENT'>('AMOUNT');
  const [discountValue, setDiscountValue] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    itemsApi
      .list({ pageSize: 100 })
      .then(({ items }) => setAllItems(items))
      .catch(async () => setAllItems(await getCachedItems()));
  }, []);

  const defaultPrice = (item: Item) => {
    if (kind === 'purchase') return Number(item.costPrice);
    return priceType === 'WHOLESALE' ? Number(item.wholesalePrice) : Number(item.retailPrice);
  };

  const filtered = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return allItems
      .filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          (it.sku && it.sku.toLowerCase().includes(q)) ||
          (it.barcode && it.barcode.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [allItems, query]);

  const addItem = (item: Item) => {
    setCart((c) => {
      const existing = c.find((l) => l.itemId === item.id);
      if (existing) {
        return c.map((l) => (l.itemId === item.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...c,
        {
          itemId: item.id,
          name: item.name,
          unit: item.unit,
          quantity: 1,
          unitPrice: defaultPrice(item),
          available: item.quantity,
        },
      ];
    });
    setQuery('');
    setError('');
  };

  const handleScan = (code: string) => {
    setScanning(false);
    const match = allItems.find((it) => it.barcode === code);
    if (match) addItem(match);
    else setError(`No item found for barcode "${code}"`);
  };

  const updateLine = (itemId: string, patch: Partial<CartLine>) =>
    setCart((c) => c.map((l) => (l.itemId === itemId ? { ...l, ...patch } : l)));

  const removeLine = (itemId: string) => setCart((c) => c.filter((l) => l.itemId !== itemId));

  const togglePriceType = (next: 'RETAIL' | 'WHOLESALE') => {
    setPriceType(next);
    // Re-price lines that are still at the old default so switching the
    // toggle updates the cart, but leave any line the cashier hand-edited.
    setCart((c) =>
      c.map((l) => {
        const item = allItems.find((it) => it.id === l.itemId);
        if (!item) return l;
        const oldDefault = next === 'WHOLESALE' ? Number(item.retailPrice) : Number(item.wholesalePrice);
        if (l.unitPrice !== oldDefault) return l; // was hand-edited, leave it
        return { ...l, unitPrice: next === 'WHOLESALE' ? Number(item.wholesalePrice) : Number(item.retailPrice) };
      })
    );
  };

  const subtotal = cart.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const total = Math.max(
    0,
    discountType === 'PERCENT' ? subtotal - (subtotal * discountValue) / 100 : subtotal - discountValue
  );

  const handleSubmit = async () => {
    setError('');
    if (cart.length === 0) {
      setError('Add at least one item');
      return;
    }
    if (cart.some((l) => l.quantity <= 0)) {
      setError('Quantities must be greater than 0');
      return;
    }
    setSubmitting(true);
    try {
      const clientId = crypto.randomUUID();
      await queueOrSendTransaction(kind, {
        clientId,
        lines: cart.map((l) => ({ itemId: l.itemId, name: l.name, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.quantity * l.unitPrice })),
        discountType,
        discountValue,
        note,
        ...(isSale ? { customerName: counterparty, priceType } : { supplierName: counterparty }),
      });
      router.push(`/${isSale ? 'sales' : 'purchases'}/${clientId}/receipt`);
    } catch (err: any) {
      setError(err.message || 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {isSale && (
        <div className="row" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`btn ${priceType === 'RETAIL' ? '' : 'btn-secondary'}`}
            onClick={() => togglePriceType('RETAIL')}
          >
            Retail price
          </button>
          <button
            type="button"
            className={`btn ${priceType === 'WHOLESALE' ? '' : 'btn-secondary'}`}
            onClick={() => togglePriceType('WHOLESALE')}
          >
            Wholesale price
          </button>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 10 }}>
          <input
            placeholder="Type to find an item by name, SKU, barcode…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              flex: 1,
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: '10px 12px',
              color: 'var(--text)',
              fontSize: 15,
            }}
          />
          <button type="button" className="icon-btn" onClick={() => setScanning((s) => !s)} aria-label="Scan barcode">
            📷
          </button>
        </div>
        {scanning && <BarcodeScanner active={scanning} onDetected={handleScan} />}
        {filtered.length > 0 && (
          <div className="item-list">
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                className="item-row"
                style={{ width: '100%', border: '1px solid var(--border)', textAlign: 'left' }}
                onClick={() => addItem(item)}
              >
                <div>
                  <div>{item.name}</div>
                  <div className="meta">{item.sku || item.barcode || item.category}</div>
                </div>
                <div className="meta">{item.quantity} {item.unit} in stock</div>
              </button>
            ))}
          </div>
        )}
      </div>

      {cart.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Cart</h3>
          <div className="cart-list">
            {cart.map((l) => (
              <div className="cart-line" key={l.itemId}>
                <div className="cart-line-main">
                  <div>{l.name}</div>
                  {isSale && l.quantity > l.available && (
                    <div className="meta" style={{ color: '#fca5a5' }}>
                      Only {l.available} {l.unit} in stock
                    </div>
                  )}
                </div>
                <div className="cart-line-fields">
                  <input
                    type="number"
                    min={1}
                    value={l.quantity}
                    onChange={(e) => updateLine(l.itemId, { quantity: Number(e.target.value) })}
                    aria-label={`Quantity for ${l.name}`}
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={l.unitPrice}
                    onChange={(e) => updateLine(l.itemId, { unitPrice: Number(e.target.value) })}
                    aria-label={`Unit price for ${l.name}`}
                  />
                  <div className="cart-line-total">{money(l.quantity * l.unitPrice)}</div>
                  <button type="button" className="icon-btn" onClick={() => removeLine(l.itemId)} aria-label="Remove">
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="field">
          <label>{isSale ? 'Customer name (optional)' : 'Supplier name (optional)'}</label>
          <input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
        </div>
        <div className="field">
          <label>Note (optional)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label>Discount</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={discountValue}
              onChange={(e) => setDiscountValue(Number(e.target.value))}
            />
          </div>
          <div className="field" style={{ width: 110 }}>
            <label>Type</label>
            <select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'AMOUNT' | 'PERCENT')}>
              <option value="AMOUNT">Amount</option>
              <option value="PERCENT">Percent</option>
            </select>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="totals-row">
          <span>Subtotal</span>
          <span>{money(subtotal)}</span>
        </div>
        <div className="totals-row">
          <span>Discount</span>
          <span>-{money(subtotal - total)}</span>
        </div>
        <div className="totals-row totals-row-grand">
          <span>Total</span>
          <span>{money(total)}</span>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}

      <button className="btn" onClick={handleSubmit} disabled={submitting}>
        {submitting ? 'Recording…' : isSale ? 'Complete sale' : 'Complete purchase'}
      </button>

      <style jsx>{`
        .cart-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .cart-line {
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 10px;
        }
        .cart-line-main {
          margin-bottom: 8px;
          font-weight: 600;
        }
        .cart-line-fields {
          display: grid;
          grid-template-columns: 70px 90px 1fr auto;
          gap: 8px;
          align-items: center;
        }
        .cart-line-fields input {
          background: var(--surface-2);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 8px;
          color: var(--text);
          width: 100%;
        }
        .cart-line-total {
          text-align: right;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }
        .totals-row {
          display: flex;
          justify-content: space-between;
          padding: 4px 0;
          color: var(--text-muted);
        }
        .totals-row-grand {
          color: var(--text);
          font-weight: 700;
          font-size: 18px;
          border-top: 1px solid var(--border);
          margin-top: 8px;
          padding-top: 10px;
        }
        @media (max-width: 420px) {
          .cart-line-fields {
            grid-template-columns: 1fr 1fr;
            grid-template-areas: 'qty price' 'total remove';
          }
          .cart-line-fields input:first-child {
            grid-area: qty;
          }
          .cart-line-fields input:nth-child(2) {
            grid-area: price;
          }
          .cart-line-total {
            grid-area: total;
            text-align: left;
          }
          .cart-line-fields button {
            grid-area: remove;
            justify-self: end;
          }
        }
      `}</style>
    </div>
  );
}
