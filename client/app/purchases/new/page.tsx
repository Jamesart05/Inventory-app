'use client';

import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import TransactionForm from '@/components/TransactionForm';

export default function NewPurchasePage() {
  return (
    <RequireAuth>
      <TopBar title="New purchase" />
      <div className="container">
        <TransactionForm kind="purchase" />
      </div>
      <BottomNav />
    </RequireAuth>
  );
}
