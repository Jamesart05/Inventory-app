'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import { getPendingCount } from '@/lib/offline-db';
import { onSyncChange, syncPending } from '@/lib/sync';
import { SHOP_INFO } from '@/lib/shopInfo';

function MoreMenu() {
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    getPendingCount().then(setPending);
    return onSyncChange(setPending);
  }, []);

  const handleSyncNow = async () => {
    setSyncing(true);
    await syncPending();
    setSyncing(false);
  };

  return (
    <>
      <TopBar title="More" />
      <div className="container">
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Sync</h3>
          <p className="meta" style={{ marginBottom: 12 }}>
            {pending === 0 ? 'Everything is synced.' : `${pending} sale/purchase${pending === 1 ? '' : 's'} waiting to sync.`}
          </p>
          <button className="btn btn-secondary" onClick={handleSyncNow} disabled={syncing}>
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        </div>

        <div className="item-list" style={{ marginBottom: 16 }}>
          <Link href="/search" className="item-row">
            <div>🔍 Search &amp; scan</div>
          </Link>
          <Link href="/items/new" className="item-row">
            <div>➕ Add item</div>
          </Link>
          <Link href="/items/import" className="item-row">
            <div>📄 Bulk import</div>
          </Link>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>{SHOP_INFO.name}</h3>
          <p className="meta">{SHOP_INFO.address}</p>
          <p className="meta">{SHOP_INFO.contact}</p>
        </div>
      </div>
      <BottomNav />
    </>
  );
}

export default function MorePage() {
  return (
    <RequireAuth>
      <MoreMenu />
    </RequireAuth>
  );
}
