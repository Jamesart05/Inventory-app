'use client';

import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import TransactionHistory from '@/components/TransactionHistory';

export default function SalesPage() {
  return (
    <RequireAuth>
      <TopBar title="Sales" />
      <div className="container">
        <TransactionHistory kind="sale" />
      </div>
      <BottomNav />
    </RequireAuth>
  );
}
