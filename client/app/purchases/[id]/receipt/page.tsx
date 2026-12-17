'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import Receipt from '@/components/Receipt';
import { getLocalTransaction, LocalTx } from '@/lib/offline-db';
import { purchasesApi } from '@/lib/api';

function PurchaseReceipt() {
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
      try {
        const { purchase } = await purchasesApi.get(id);
        setTx({
          clientId: purchase.clientId,
          kind: 'purchase',
          supplierName: purchase.supplierName || undefined,
          note: purchase.note || undefined,
          items: purchase.items.map((l) => ({
            itemId: l.itemId,
            name: l.name,
            unit: l.unit,
            quantity: l.quantity,
            unitPrice: Number(l.unitPrice),
            lineTotal: Number(l.lineTotal),
          })),
          subtotal: Number(purchase.subtotal),
          discountType: purchase.discountType,
          discountValue: Number(purchase.discountValue),
          total: Number(purchase.total),
          createdAt: purchase.createdAt,
          status: 'synced',
          serverId: purchase.id,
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

export default function PurchaseReceiptPage() {
  return (
    <RequireAuth>
      <PurchaseReceipt />
    </RequireAuth>
  );
}
