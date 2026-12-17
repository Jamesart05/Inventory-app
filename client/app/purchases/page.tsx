'use client';

import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import TransactionHistory from '@/components/TransactionHistory';

export default function PurchasesPage() {
  return (
    <RequireAuth>
      <TopBar title="Purchases" />
      <div className="container">
        <TransactionHistory kind="purchase" />
      </div>
      <BottomNav />
    </RequireAuth>
  );
}
