'use client';

import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import TransactionForm from '@/components/TransactionForm';

export default function NewSalePage() {
  return (
    <RequireAuth>
      <TopBar title="New sale" />
      <div className="container">
        <TransactionForm kind="sale" />
      </div>
      <BottomNav />
    </RequireAuth>
  );
}
