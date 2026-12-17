'use client';

import { useEffect, useMemo, useState } from 'react';
import RequireAuth from '@/components/RequireAuth';
import TopBar from '@/components/TopBar';
import BottomNav from '@/components/BottomNav';
import { Movement, MovementsSummary, movementsApi } from '@/lib/api';
import { listLocalTransactions } from '@/lib/offline-db';

type Period = 'day' | 'week' | 'month' | 'year';
type Category = '' | 'sale' | 'purchase' | 'adjustment';

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
function startOfWeek(d: Date) {
  // Monday as the first day of the week.
  const x = startOfDay(d);
  const day = (x.getDay() + 6) % 7; // 0 = Monday ... 6 = Sunday
  x.setDate(x.getDate() - day);
  return x;
}
function endOfWeek(d: Date) {
  const x = startOfWeek(d);
  x.setDate(x.getDate() + 6);
  return endOfDay(x);
}
function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}
function endOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}
function startOfYear(d: Date) {
  return new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0);
}
function endOfYear(d: Date) {
  return new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999);
}

function getRange(period: Period, anchor: Date) {
  switch (period) {
    case 'day':
      return { from: startOfDay(anchor), to: endOfDay(anchor) };
    case 'week':
      return { from: startOfWeek(anchor), to: endOfWeek(anchor) };
    case 'month':
      return { from: startOfMonth(anchor), to: endOfMonth(anchor) };
    case 'year':
    default:
      return { from: startOfYear(anchor), to: endOfYear(anchor) };
  }
}

function shiftAnchor(period: Period, anchor: Date, dir: 1 | -1) {
  const x = new Date(anchor);
  if (period === 'day') x.setDate(x.getDate() + dir);
  else if (period === 'week') x.setDate(x.getDate() + dir * 7);
  else if (period === 'month') x.setMonth(x.getMonth() + dir);
  else x.setFullYear(x.getFullYear() + dir);
  return x;
}

function formatRangeLabel(period: Period, anchor: Date) {
  const { from, to } = getRange(period, anchor);
  if (period === 'day') {
    return from.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
  if (period === 'week') {
    const fromStr = from.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const toStr = to.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    return `${fromStr} – ${toStr}`;
  }
  if (period === 'month') return anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return String(anchor.getFullYear());
}

function money(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function MovementsList() {
  const [period, setPeriod] = useState<Period>('day');
  const [anchor, setAnchor] = useState(() => new Date());
  const [category, setCategory] = useState<Category>('');
  const [movements, setMovements] = useState<Movement[]>([]);
  const [summary, setSummary] = useState<MovementsSummary | null>(null);
  const [pendingSales, setPendingSales] = useState({ total: 0, count: 0 });
  const [pendingPurchases, setPendingPurchases] = useState({ total: 0, count: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const { from, to } = useMemo(() => getRange(period, anchor), [period, anchor]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    const fromIso = from.toISOString();
    const toIso = to.toISOString();

    Promise.all([
      movementsApi.list({ category: category || undefined, from: fromIso, to: toIso, pageSize: 100 }),
      movementsApi.summary(fromIso, toIso),
      listLocalTransactions('sale'),
      listLocalTransactions('purchase'),
    ])
      .then(([listRes, summaryRes, localSales, localPurchases]) => {
        if (cancelled) return;
        setMovements(listRes.movements);
        setSummary(summaryRes);

        const inRange = (createdAt: string) => {
          const t = new Date(createdAt).getTime();
          return t >= from.getTime() && t <= to.getTime();
        };

        const pendingSalesInRange = localSales.filter((tx) => tx.status !== 'synced' && inRange(tx.createdAt));
        const pendingPurchasesInRange = localPurchases.filter((tx) => tx.status !== 'synced' && inRange(tx.createdAt));

        setPendingSales({
          total: pendingSalesInRange.reduce((sum, tx) => sum + Number(tx.total || 0), 0),
          count: pendingSalesInRange.length,
        });
        setPendingPurchases({
          total: pendingPurchasesInRange.reduce((sum, tx) => sum + Number(tx.total || 0), 0),
          count: pendingPurchasesInRange.length,
        });
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Failed to load movements');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, anchor, category]);

  const salesTotal = (summary?.sales.total || 0) + pendingSales.total;
  const salesCount = (summary?.sales.count || 0) + pendingSales.count;
  const purchasesTotal = (summary?.purchases.total || 0) + pendingPurchases.total;
  const purchasesCount = (summary?.purchases.count || 0) + pendingPurchases.count;

  return (
    <>
      <TopBar title="Movements" />
      <div className="container">
        {/* Period selector */}
        <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
          {(['day', 'week', 'month', 'year'] as Period[]).map((p) => (
            <button
              key={p}
              className={`btn ${period === p ? '' : 'btn-secondary'}`}
              onClick={() => setPeriod(p)}
              style={{ textTransform: 'capitalize' }}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <button
            className="btn btn-secondary"
            style={{ width: 'auto' }}
            onClick={() => setAnchor((a) => shiftAnchor(period, a, -1))}
            aria-label="Previous period"
          >
            ‹
          </button>
          <div style={{ fontWeight: 600 }}>{formatRangeLabel(period, anchor)}</div>
          <button
            className="btn btn-secondary"
            style={{ width: 'auto' }}
            onClick={() => setAnchor((a) => shiftAnchor(period, a, 1))}
            aria-label="Next period"
          >
            ›
          </button>
        </div>

        {/* Totals for the selected period */}
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <div className="meta">Sales</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--success)' }}>₦{money(salesTotal)}</div>
              <div className="meta">
                {salesCount} sale{salesCount === 1 ? '' : 's'}
                {pendingSales.count > 0 ? ` (${pendingSales.count} pending sync)` : ''}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="meta">Purchases</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>₦{money(purchasesTotal)}</div>
              <div className="meta">
                {purchasesCount} purchase{purchasesCount === 1 ? '' : 's'}
                {pendingPurchases.count > 0 ? ` (${pendingPurchases.count} pending sync)` : ''}
              </div>
            </div>
          </div>
          {summary && (summary.adjustments.stockIn.count > 0 || summary.adjustments.stockOut.count > 0) && (
            <div className="meta" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              Manual adjustments: +{summary.adjustments.stockIn.quantity} in ({summary.adjustments.stockIn.count}), -
              {summary.adjustments.stockOut.quantity} out ({summary.adjustments.stockOut.count})
            </div>
          )}
        </div>

        {/* Category filter */}
        <div className="row" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <button className={`btn ${category === '' ? '' : 'btn-secondary'}`} onClick={() => setCategory('')}>
            All
          </button>
          <button className={`btn ${category === 'sale' ? '' : 'btn-secondary'}`} onClick={() => setCategory('sale')}>
            Sales
          </button>
          <button className={`btn ${category === 'purchase' ? '' : 'btn-secondary'}`} onClick={() => setCategory('purchase')}>
            Purchases
          </button>
          <button className={`btn ${category === 'adjustment' ? '' : 'btn-secondary'}`} onClick={() => setCategory('adjustment')}>
            Adjustments
          </button>
        </div>

        {error && <p className="error-text">{error}</p>}
        {loading && <p>Loading…</p>}
        {!loading && movements.length === 0 && <p className="empty-state">No movements in this period.</p>}
        {!loading && movements.length === 100 && (
          <p className="meta" style={{ marginBottom: 8 }}>
            Showing the latest 100 movements in this period — totals above still cover the whole period.
          </p>
        )}

        <div className="item-list">
          {movements.map((m) => {
            const tag = m.reference?.startsWith('SALE:')
              ? 'Sale'
              : m.reference?.startsWith('PURCHASE:')
              ? 'Purchase'
              : 'Adjustment';
            return (
              <div key={m.id} className="item-row">
                <div>
                  <div>{m.item?.name || 'Unknown item'}</div>
                  <div className="meta">
                    {new Date(m.createdAt).toLocaleString()} · {tag}
                    {m.note ? ` · ${m.note}` : ''}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: m.type === 'STOCK_IN' ? 'var(--success)' : 'var(--danger)' }}>
                    {m.type === 'STOCK_IN' ? '+' : '-'}
                    {m.quantity}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <BottomNav />
    </>
  );
}

export default function MovementsPage() {
  return (
    <RequireAuth>
      <MovementsList />
    </RequireAuth>
  );
}
