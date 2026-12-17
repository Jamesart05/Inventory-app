'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import Receipt from '@/components/Receipt';
import { getLocalTransaction, LocalTx } from '@/lib/offline-db';
import { salesApi } from '@/lib/api';

function SaleReceipt() {
  const { id } = useParams<{ id: string }>();
  const [tx, setTx] = useState<LocalTx | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const local = await getLocalTransaction(id);
      if (local) {
        setTx(local);
        return;
      }
      // Not on this device (e.g. a link opened elsewhere) — fall back to
      // treating the id as the server-side sale id.
      try {
        const { sale } = await salesApi.get(id);
        setTx({
          clientId: sale.clientId,
          kind: 'sale',
          customerName: sale.customerName || undefined,
          note: sale.note || undefined,
          priceType: sale.priceType,
          items: sale.items.map((l) => ({
            itemId: l.itemId,
            name: l.name,
            unit: l.unit,
            quantity: l.quantity,
            unitPrice: Number(l.unitPrice),
            lineTotal: Number(l.lineTotal),
            shortBy: l.shortBy,
          })),
          subtotal: Number(sale.subtotal),
          discountType: sale.discountType,
          discountValue: Number(sale.discountValue),
          total: Number(sale.total),
          createdAt: sale.createdAt,
          status: 'synced',
          serverId: sale.id,
          hasStockConflict: sale.hasStockConflict,
        });
      } catch (err: any) {
        setError(err.message || 'Receipt not found');
      }
    })();
  }, [id]);

  return (
    <>
      <TopBar title="Receipt" />
      <div className="container">
        {error && <p className="error-text">{error}</p>}
        {tx && <Receipt tx={tx} />}
        {!tx && !error && <p>Loading…</p>}
      </div>
      <BottomNav />
    </>
  );
}

export default function SaleReceiptPage() {
  return (
    <RequireAuth>
      <SaleReceipt />
    </RequireAuth>
  );
}
