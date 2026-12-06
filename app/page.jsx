//app/page.jsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Card, Button, Badge, Skeleton } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import ExpenseList from '@/components/ExpenseList';
import { useSession } from '@/components/AppShell';
import { formatINR } from '@/lib/masterData';
import { round2 } from '@/lib/budgetEngine';

export default function DashboardPage() {
  const session = useSession();
  const [rows, setRows] = useState(null);
  // undefined = still loading, null = failed to load, number = full-month total from the server
  const [monthTotal, setMonthTotal] = useState(undefined);
  const [budgetData, setBudgetData] = useState(null);

  const currentYear = new Date().getFullYear();
  const currentMonthPrefix = `${currentYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  useEffect(() => {
    let active = true;

    // Latest expenses list only (no totals are computed from this).
    fetch('/api/v1/expenses?limit=5', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { expenses: [] }))
      .then((b) => {
        if (!active) return;
        setRows(Array.isArray(b.expenses) ? b.expenses.slice(0, 5) : []);
      })
      .catch(() => {
        if (!active) return;
        setRows([]);
      });

    // Full-month total computed on the server across ALL records for the month.
    fetch(`/api/v1/expenses/summary?month=${currentMonthPrefix}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!active) return;
        const n = Number(s?.total_inr);
        setMonthTotal(s && Number.isFinite(n) ? n : null);
      })
      .catch(() => {
        if (!active) return;
        setMonthTotal(null);
      });

    // Budget and YTD actuals are already computed server-side from the full year.
    fetch(`/api/v1/budgets?year=${currentYear}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!active || !b) return;
        setBudgetData(b);
      })
      .catch(() => {
        if (!active) return;
        setBudgetData(null);
      });

    return () => {
      active = false;
    };
  }, [currentYear, currentMonthPrefix]);

  const kpis = useMemo(() => {
    const annualBudget = budgetData?.totals?.annual_budget_inr ?? 0;
    const ytdActual = budgetData?.totals?.actual_inr ?? 0;
    const utilPct = annualBudget > 0 ? round2((ytdActual / annualBudget) * 100) : null;

    return {
      annualBudget,
      ytdActual,
      utilPct,
      hasBudget: Boolean(budgetData?.has_budget || annualBudget > 0),
    };
  }, [budgetData]);

  const name = session?.member?.display_name;

  return (
    <>
      <PageHeader
        title={name ? `Hello, ${name}` : 'Dashboard'}
        subtitle="Your household at a glance."
        action={
          <div className="pl-btn-row">
            <Link href="/reconciliation">
              <Button variant="secondary">Reconcile</Button>
            </Link>
            <Link href="/expenses">
              <Button>Add expense</Button>
            </Link>
          </div>
        }
      />

      <section aria-label="Household KPI analytics" className="pl-stats kpi-grid">
        <div className="pl-stat">
          <div className="pl-stat-label">This month logged ({currentMonthPrefix})</div>
          <div className="pl-stat-value amount">
            {monthTotal === undefined ? (
              <Skeleton h={24} w="70%" />
            ) : monthTotal === null ? (
              <span className="muted small">Unavailable</span>
            ) : (
              formatINR(monthTotal)
            )}
          </div>
        </div>

        <div className="pl-stat">
          <div className="pl-stat-label">{currentYear} YTD vs. Budget</div>
          <div className="pl-stat-value">
            {budgetData === null && rows === null ? (
              <Skeleton h={24} w="70%" />
            ) : kpis.hasBudget ? (
              <>
                {formatINR(kpis.ytdActual)}{' '}
                <span className="muted small">
                  / {formatINR(kpis.annualBudget)} ({kpis.utilPct !== null ? `${kpis.utilPct}%` : '—'})
                </span>
              </>
            ) : (
              <span className="muted small">No budget set for {currentYear}</span>
            )}
          </div>
        </div>

        <div className="pl-stat">
          <div className="pl-stat-label">Reconciliation workflow</div>
          <div className="pl-stat-value kpi-inline">
            <Badge tone="info">Ready</Badge>
            <Link href="/reconciliation" className="link small">
              Open queue
            </Link>
          </div>
        </div>
      </section>

      <Card title="Latest expenses" action={<Link href="/expenses" className="link">See all</Link>}>
        {rows === null ? (
          <Skeleton h={72} />
        ) : (
          <ExpenseList expenses={rows} loading={false} onEdit={() => {}} onDelete={() => {}} />
        )}
      </Card>
    </>
  );
}
