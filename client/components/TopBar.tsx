'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { getPendingCount } from '@/lib/offline-db';
import { onSyncChange } from '@/lib/sync';
import ThemeToggle from './ThemeToggle';

export default function TopBar({ title }: { title: string }) {
  const { user, logout } = useAuth();
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);

    getPendingCount().then(setPending);
    const unsubscribe = onSyncChange(setPending);

    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubscribe();
    };
  }, []);

  return (
    <header className="top-bar">
      <h1>{title}</h1>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        {!online && <span className="badge low">Offline</span>}
        {online && pending > 0 && (
          <Link href="/more" className="badge" style={{ textDecoration: 'none' }}>
            {pending} pending
          </Link>
        )}
        <ThemeToggle />
        {user && (
          <button className="btn btn-secondary btn-sm" onClick={logout}>
            Log out
          </button>
        )}
      </div>
    </header>
  );
}
