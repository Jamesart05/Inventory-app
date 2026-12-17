'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { listLocalTransactions, LocalTx } from '@/lib/offline-db';

function money(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function statusBadge(tx: LocalTx) {
  if (tx.status === 'pending') return <span className="badge">Pending sync</span>;
  if (tx.status === 'error') return <span className="badge low">Needs review</span>;
  if (tx.hasStockConflict) return <span className="badge low">Stock conflict</span>;
  return null;
}

export default function TransactionHistory({ kind }: { kind: 'sale' | 'purchase' }) {
  const [txs, setTxs] = useState<LocalTx[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listLocalTransactions(kind)
      .then(setTxs)
      .finally(() => setLoading(false));
  }, [kind]);

  return (
    <>
      <Link
        href={`/${kind === 'sale' ? 'sales' : 'purchases'}/new`}
        className="btn"
        style={{ display: 'inline-flex', width: 'auto', marginBottom: 16 }}
      >
        + New {kind === 'sale' ? 'sale' : 'purchase'}
      </Link>

      {loading && <p>Loading…</p>}
      {!loading && txs.length === 0 && (
        <p className="empty-state">No {kind === 'sale' ? 'sales' : 'purchases'} recorded on this device yet.</p>
      )}

      <div className="item-list">
        {txs.map((tx) => (
          <Link key={tx.clientId} href={`/${kind === 'sale' ? 'sales' : 'purchases'}/${tx.clientId}/receipt`} className="item-row">
            <div>
              <div>{(kind === 'sale' ? tx.customerName : tx.supplierName) || 'Walk-in'}</div>
              <div className="meta">{new Date(tx.createdAt).toLocaleString()}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div>{money(tx.total)}</div>
              {statusBadge(tx)}
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
