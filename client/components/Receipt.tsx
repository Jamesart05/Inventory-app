'use client';

import { LocalTx } from '@/lib/offline-db';
import { SHOP_INFO } from '@/lib/shopInfo';

function money(n: number | string) {
  const num = typeof n === 'string' ? parseFloat(n) : n;
  return Number.isFinite(num) ? num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00';
}

export default function Receipt({ tx }: { tx: LocalTx }) {
  const isSale = tx.kind === 'sale';
  const counterparty = isSale ? tx.customerName : tx.supplierName;
  const discountAmount = tx.subtotal - tx.total;

  return (
    <div>
      {tx.status === 'pending' && (
        <div className="receipt-banner receipt-banner-pending">
          Not yet synced — this will upload automatically once you're back online.
        </div>
      )}
      {tx.status === 'error' && (
        <div className="receipt-banner receipt-banner-error">
          Couldn't sync: {tx.error || 'please check this one.'}
        </div>
      )}
      {tx.hasStockConflict && (
        <div className="receipt-banner receipt-banner-error">
          ⚠ One or more items sold more than was in stock — check the Items list for a stock conflict.
        </div>
      )}

      <div className="receipt no-print-shadow">
        <div className="receipt-header">
          <h2>{SHOP_INFO.name}</h2>
          <div className="meta">{SHOP_INFO.address}</div>
          <div className="meta">{SHOP_INFO.contact}</div>
        </div>

        <div className="receipt-meta-row">
          <span>{isSale ? 'Sale receipt' : 'Purchase receipt'}</span>
          <span>{new Date(tx.createdAt).toLocaleString()}</span>
        </div>
        {counterparty && (
          <div className="receipt-meta-row">
            <span>{isSale ? 'Customer' : 'Supplier'}</span>
            <span>{counterparty}</span>
          </div>
        )}

        <table className="receipt-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Price</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {tx.items.map((line, i) => (
              <tr key={i}>
                <td>
                  {line.name}
                  {!!line.shortBy && <div className="meta" style={{ color: '#fca5a5' }}>short by {line.shortBy}</div>}
                </td>
                <td>
                  {line.quantity} {line.unit}
                </td>
                <td>{money(line.unitPrice)}</td>
                <td>{money(line.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="receipt-totals">
          <div className="receipt-total-row">
            <span>Subtotal</span>
            <span>{money(tx.subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="receipt-total-row">
              <span>Discount</span>
              <span>-{money(discountAmount)}</span>
            </div>
          )}
          <div className="receipt-total-row receipt-total-grand">
            <span>Total</span>
            <span>{money(tx.total)}</span>
          </div>
        </div>

        {tx.note && <div className="receipt-note">Note: {tx.note}</div>}

        <div className="receipt-footer">Thank you!</div>
      </div>

      <div className="no-print receipt-actions">
        <button className="btn" onClick={() => window.print()}>
          🖨️ Print / Save as PDF
        </button>
      </div>
    </div>
  );
}
