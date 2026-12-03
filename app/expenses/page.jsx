'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { formatINR } from '@/lib/masterData';
import { useSettings } from '@/components/SettingsProvider';

import { Alert, Button, Card, Field, Input, Modal, Select } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import ExpenseForm, { todayLocal } from '@/components/ExpenseForm';
import ExpenseList from '@/components/ExpenseList';
import QuickAdd from '@/components/QuickAdd';

const PAGE = 25;
const FORMAT_OPTIONS = [
  { value: 'xlsx', label: 'Excel (.xlsx)' },
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'pdf', label: 'PDF (.pdf)' },
];

const api = async (url, opts) => {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  return { res, body };
};

function firstDayOfMonthLocal() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}-01`;
}

function ExportDialog({ currentCat, currentQuery, onDone, onCancel }) {
  const [from, setFrom] = useState(firstDayOfMonthLocal());
  const [to, setTo] = useState(todayLocal());
  const [format, setFormat] = useState('xlsx');
  const [applyActiveFilters, setApplyActiveFilters] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const hasFilters = Boolean(currentCat || currentQuery.trim());

  const handleExport = async (e) => {
    e.preventDefault();
    setError('');
    if (!from || !to) return setError('Please select both From and To dates.');
    if (from > to) return setError('From date cannot be after To date.');

    setBusy(true);
    try {
      const p = new URLSearchParams({ from, to, format });
      if (applyActiveFilters && currentCat) p.set('category', currentCat);
      if (applyActiveFilters && currentQuery.trim()) p.set('q', currentQuery.trim());

      const res = await fetch(`/api/v1/expenses/export?${p.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setBusy(false);
        return setError(body.error || 'Could not export expenses.');
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Expenses_${from}_to_${to}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      setBusy(false);
      onDone(`Exported expenses (${from} to ${to}) as ${format.toUpperCase()}.`);
    } catch {
      setBusy(false);
      setError('Network error while exporting.');
    }
  };

  return (
    <Modal
      title="Export expenses"
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" form="export-expenses-form" icon={Download} loading={busy}>
            {busy ? 'Exporting…' : 'Download'}
          </Button>
        </>
      }
    >
      <form id="export-expenses-form" onSubmit={handleExport} className="expense-form" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid-2">
          <Field label="From date">
            {(a) => <Input {...a} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
          <Field label="To date">
            {(a) => <Input {...a} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />}
          </Field>
        </div>

        <Field label="File format">
          {(a) => (
            <Select
              {...a}
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              options={FORMAT_OPTIONS}
            />
          )}
        </Field>

        {hasFilters && (
          <label className="pl-check">
            <input
              type="checkbox"
              checked={applyActiveFilters}
              onChange={(e) => setApplyActiveFilters(e.target.checked)}
            />
            <span>Apply current search/category filter</span>
          </label>
        )}
      </form>
    </Modal>
  );
}

export default function ExpensesPage() {
  const { categoryNames } = useSettings();
  const [expenses, setExpenses] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [templates, setTemplates] = useState([]);
  const [tplLoading, setTplLoading] = useState(true);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [toast, setToast] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [delBusy, setDelBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const timer = useRef();

  const flash = useCallback((message, tone = 'success') => {
    setToast({ message, tone });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const load = useCallback(async (offset = 0) => {
    const p = new URLSearchParams({ limit: PAGE, offset });
    if (q.trim()) p.set('q', q.trim());
    if (cat) p.set('category', cat);
    offset === 0 ? setLoading(true) : null;
    const { res, body } = await api(`/api/v1/expenses?${p}`);
    if (res.ok) {
      setLoadErr('');
      setTotal(body.total);
      setExpenses((prev) => (offset ? [...prev, ...body.expenses] : body.expenses));
    } else {
      setLoadErr(body.error ?? 'Could not load expenses.');
    }
    setLoading(false);
  }, [q, cat]);

  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useEffect(() => {
    api('/api/v1/expenses/quick-add').then(({ res, body }) => {
      if (res.ok) setTemplates(body.templates);
      setTplLoading(false);
    });
    return () => clearTimeout(timer.current);
  }, []);

  const save = async (values) => {
    const { res, body } = await api('/api/v1/expenses', { method: 'POST', body: JSON.stringify(values) });
    if (!res.ok) return { ok: false, fields: body.fields, error: body.error };
    flash(`Saved ${formatINR(body.expense.amount_inr)} for ${body.expense.sub_category}.`);
    load(0);
    return { ok: true };
  };

  const quickLog = async (t, amount) => {
    const { res, body } = await api('/api/v1/expenses/quick-add', {
      method: 'POST',
      body: JSON.stringify({ template_id: t.id, amount_inr: amount }),
    });
    if (!res.ok) return { ok: false, error: body.error };
    flash(`Logged ${t.label}: ${formatINR(body.expense.amount_inr)}.`);
    load(0);
    return { ok: true };
  };

  const update = async (values) => {
    const { res, body } = await api(`/api/v1/expenses/${editing.id}`, {
      method: 'PATCH',
      body: JSON.stringify(values),
    });
    if (!res.ok) return { ok: false, fields: body.fields, error: body.error };
    setEditing(null);
    flash('Expense updated.');
    load(0);
    return { ok: true };
  };

  const confirmDelete = async () => {
    setDelBusy(true);
    const { res, body } = await api(`/api/v1/expenses/${deleting.id}`, { method: 'DELETE' });
    setDelBusy(false);
    if (res.ok) {
      setDeleting(null);
      flash('Expense deleted.');
      load(0);
    } else {
      setDeleting(null);
      flash(body.error ?? 'Could not delete.', 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Daily expenses"
        subtitle="Log what you spend in a few taps."
        action={
          <Button variant="secondary" icon={Download} onClick={() => setExportOpen(true)}>
            Export
          </Button>
        }
      />
      <div aria-live="polite" className="toast-slot">
        {toast && <Alert tone={toast.tone} onClose={() => setToast(null)}>{toast.message}</Alert>}
      </div>

      <div className="expenses-layout">
        <div className="col-entry">
          <Card title="Quick add"><QuickAdd templates={templates} loading={tplLoading} onLog={quickLog} /></Card>
          <Card title="New expense"><ExpenseForm onSubmit={save} /></Card>
        </div>

        <Card title="Recent expenses" className="col-list">
          <div className="filters">
            <div className="search">
              <Search size={18} aria-hidden="true" />
              <Input
                type="search"
                aria-label="Search merchant or notes"
                placeholder="Search merchant or notes"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <Select
              aria-label="Filter by category"
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              options={categoryNames}
              placeholder="All categories"
            />
          </div>
          {loadErr && <Alert tone="error">{loadErr}</Alert>}
          <ExpenseList expenses={expenses} loading={loading} onEdit={setEditing} onDelete={setDeleting} />
          {!loading && expenses.length < total && (
            <div className="load-more">
              <Button variant="secondary" onClick={() => load(expenses.length)}>
                Show more ({total - expenses.length} left)
              </Button>
            </div>
          )}
        </Card>
      </div>

      {exportOpen && (
        <ExportDialog
          currentCat={cat}
          currentQuery={q}
          onCancel={() => setExportOpen(false)}
          onDone={(msg) => {
            setExportOpen(false);
            flash(msg);
          }}
        />
      )}

      {editing && (
        <Modal title="Edit expense" onClose={() => setEditing(null)}>
          <ExpenseForm initial={editing} onSubmit={update} submitLabel="Save changes" idPrefix="edit" stickyBar={false} />
        </Modal>
      )}
      {deleting && (
        <Modal
          title="Delete this expense?"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeleting(null)}>Keep it</Button>
              <Button variant="danger" loading={delBusy} onClick={confirmDelete}>Delete</Button>
            </>
          }
        >
          <p><strong>{deleting.merchant || deleting.sub_category}</strong> · {formatINR(deleting.amount_inr)} on {deleting.expense_date}. This can’t be undone.</p>
        </Modal>
      )}
    </>
  );
}