//app/page.jsx
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, Card, Button, Badge, Modal, Skeleton } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import ExpenseForm from '@/components/ExpenseForm';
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

  // Edit, delete & toast state
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [delBusy, setDelBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const timer = useRef();

  const currentYear = new Date().getFullYear();
  const currentMonthPrefix = `${currentYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  const flash = useCallback((message, tone = 'success') => {
    setToast({ message, tone });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const loadDashboard = useCallback(
    (isCancelled = () => false) => {
      // Latest expenses list only (no totals are computed from this).
      fetch('/api/v1/expenses?limit=5', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { expenses: [] }))
        .then((b) => {
          if (isCancelled()) return;
          setRows(Array.isArray(b.expenses) ? b.expenses.slice(0, 5) : []);
        })
        .catch(() => {
          if (isCancelled()) return;
          setRows([]);
        });

      // Full-month total computed on the server across ALL records for the month.
      fetch(`/api/v1/expenses/summary?month=${currentMonthPrefix}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((s) => {
          if (isCancelled()) return;
          const n = Number(s?.total_inr);
          setMonthTotal(s && Number.isFinite(n) ? n : null);
        })
        .catch(() => {
          if (isCancelled()) return;
          setMonthTotal(null);
        });

      // Budget and YTD actuals are already computed server-side from the full year.
      fetch(`/api/v1/budgets?year=${currentYear}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => {
          if (isCancelled() || !b) return;
          setBudgetData(b);
        })
        .catch(() => {
          if (isCancelled()) return;
          setBudgetData(null);
        });
    },
    [currentYear, currentMonthPrefix]
  );

  useEffect(() => {
    let active = true;
    loadDashboard(() => !active);
    return () => {
      active = false;
      clearTimeout(timer.current);
    };
  }, [loadDashboard]);

  const updateExpense = async (values) => {
    if (!editing) return { ok: false };
    try {
      const res = await fetch(`/api/v1/expenses/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        return { ok: false, fields: body.fields, error: body.error };
      }

      setEditing(null);
      flash('Expense updated.');
      loadDashboard();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while updating.' };
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDelBusy(true);
    try {
      const res = await fetch(`/api/v1/expenses/${deleting.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = await res.json().catch(() => ({}));
      setDelBusy(false);

      if (res.ok) {
        setDeleting(null);
        flash('Expense deleted.');
        loadDashboard();
      } else {
        setDeleting(null);
        flash(body.error ?? 'Could not delete.', 'error');
      }
    } catch {
      setDelBusy(false);
      setDeleting(null);
      flash('Network error while deleting.', 'error');
    }
  };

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

      <div aria-live="polite" className="toast-slot">
        {toast && (
          <Alert tone={toast.tone} onClose={() => setToast(null)}>
            {toast.message}
          </Alert>
        )}
      </div>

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
          <ExpenseList
            expenses={rows}
            loading={false}
            onEdit={setEditing}
            onDelete={setDeleting}
          />
        )}
      </Card>

      {editing && (
        <Modal title="Edit expense" onClose={() => setEditing(null)}>
          <ExpenseForm
            initial={editing}
            onSubmit={updateExpense}
            submitLabel="Save changes"
            idPrefix="edit"
            stickyBar={false}
          />
        </Modal>
      )}

      {deleting && (
        <Modal
          title="Delete this expense?"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeleting(null)}>
                Keep it
              </Button>
              <Button variant="danger" loading={delBusy} onClick={confirmDelete}>
                Delete
              </Button>
            </>
          }
        >
          <p>
            <strong>{deleting.merchant || deleting.sub_category}</strong> ·{' '}
            {formatINR(deleting.amount_inr)} on {deleting.expense_date}. This can’t be undone.
          </p>
        </Modal>
      )}
    </>
  );
}
