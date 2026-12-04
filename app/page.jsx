//app/page.jsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Card, Button, Badge, Skeleton } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import ExpenseList from '@/components/ExpenseList';
import { useSession } from '@/components/AppShell';
import { formatINR } from '@/lib/masterData';
import { buildBudgetVsActual, round2 } from '@/lib/budgetEngine';

export default function DashboardPage() {
  const session = useSession();
  const [rows, setRows] = useState(null);
  const [yearExpenses, setYearExpenses] = useState([]);
  const [budgetData, setBudgetData] = useState(null);

  const currentYear = new Date().getFullYear();
  const currentMonthPrefix = `${currentYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  useEffect(() => {
    let active = true;

    fetch('/api/v1/expenses?limit=25', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { expenses: [] }))
      .then((b) => {
        if (!active) return;
        const list = Array.isArray(b.expenses) ? b.expenses : [];
        setRows(list.slice(0, 5));
        setYearExpenses(list.filter((e) => typeof e.expense_date === 'string' && e.expense_date.startsWith(`${currentYear}-`)));
      })
      .catch(() => {
        if (!active) return;
        setRows([]);
        setYearExpenses([]);
      });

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
  }, [currentYear]);

  const kpis = useMemo(() => {
    const monthSpend = round2(
      yearExpenses
        .filter((e) => typeof e.expense_date === 'string' && e.expense_date.startsWith(currentMonthPrefix))
        .reduce((sum, e) => sum + (Number(e.amount_inr) || 0), 0)
    );

    const budgetRows = Array.isArray(budgetData?.rows) ? budgetData.rows : [];
    const engineSummary = buildBudgetVsActual({
      budgetRows,
      expenses: yearExpenses,
      year: currentYear,
    });

    const annualBudget = budgetData?.totals?.annual_budget_inr ?? engineSummary.totals.annual_budget_inr;
    const ytdActual = budgetData?.totals?.actual_inr ?? engineSummary.totals.actual_inr;
    const utilPct =
      annualBudget > 0 ? round2((ytdActual / annualBudget) * 100) : null;

    return {
      monthSpend,
      annualBudget,
      ytdActual,
      utilPct,
      hasBudget: Boolean(budgetData?.has_budget || annualBudget > 0),
    };
  }, [budgetData, currentMonthPrefix, currentYear, yearExpenses]);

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
            {rows === null ? <Skeleton h={24} w="70%" /> : formatINR(kpis.monthSpend)}
          </div>
        </div>

        <div className="pl-stat">
          <div className="pl-stat-label">{currentYear} YTD vs. Budget</div>
          <div className="pl-stat-value">
            {rows === null ? (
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