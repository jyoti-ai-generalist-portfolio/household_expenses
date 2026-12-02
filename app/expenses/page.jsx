'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
//import { CATEGORY_NAMES, formatINR } from '@/lib/masterData';
import { formatINR } from '@/lib/masterData';
import { useSettings } from '@/components/SettingsProvider';

import { Alert, Button, Card, Input, Modal, Select } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import ExpenseForm from '@/components/ExpenseForm';
import ExpenseList from '@/components/ExpenseList';
import QuickAdd from '@/components/QuickAdd';

const PAGE = 25;
const api = async (url, opts) => {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  return { res, body };
};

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
    if (res.ok) { setLoadErr(''); setTotal(body.total); setExpenses((prev) => (offset ? [...prev, ...body.expenses] : body.expenses)); }
    else setLoadErr(body.error ?? 'Could not load expenses.');
    setLoading(false);
  }, [q, cat]);

  useEffect(() => { const t = setTimeout(() => load(0), q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => {
    api('/api/v1/expenses/quick-add').then(({ res, body }) => { if (res.ok) setTemplates(body.templates); setTplLoading(false); });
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
    const { res, body } = await api('/api/v1/expenses/quick-add', { method: 'POST', body: JSON.stringify({ template_id: t.id, amount_inr: amount }) });
    if (!res.ok) return { ok: false, error: body.error };
    flash(`Logged ${t.label}: ${formatINR(body.expense.amount_inr)}.`);
    load(0);
    return { ok: true };
  };

  const update = async (values) => {
    const { res, body } = await api(`/api/v1/expenses/${editing.id}`, { method: 'PATCH', body: JSON.stringify(values) });
    if (!res.ok) return { ok: false, fields: body.fields, error: body.error };
    setEditing(null); flash('Expense updated.'); load(0);
    return { ok: true };
  };

  const confirmDelete = async () => {
    setDelBusy(true);
    const { res, body } = await api(`/api/v1/expenses/${deleting.id}`, { method: 'DELETE' });
    setDelBusy(false);
    if (res.ok) { setDeleting(null); flash('Expense deleted.'); load(0); } else { setDeleting(null); flash(body.error ?? 'Could not delete.', 'error'); }
  };

  return (
    <>
      <PageHeader title="Daily expenses" subtitle="Log what you spend in a few taps." />
      <div aria-live="polite" className="toast-slot">{toast && <Alert tone={toast.tone} onClose={() => setToast(null)}>{toast.message}</Alert>}</div>

      <div className="expenses-layout">
        <div className="col-entry">
          <Card title="Quick add"><QuickAdd templates={templates} loading={tplLoading} onLog={quickLog} /></Card>
          <Card title="New expense"><ExpenseForm onSubmit={save} /></Card>
        </div>

        <Card title="Recent expenses" className="col-list">
          <div className="filters">
            <div className="search">
              <Search size={18} aria-hidden="true" />
              <Input type="search" aria-label="Search merchant or notes" placeholder="Search merchant or notes" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select aria-label="Filter by category" value={cat} 
              onChange={(e) => setCat(e.target.value)} 
              options={categoryNames}
              placeholder="All categories" />
          </div>
          {loadErr && <Alert tone="error">{loadErr}</Alert>}
          <ExpenseList expenses={expenses} loading={loading} onEdit={setEditing} onDelete={setDeleting} />
          {!loading && expenses.length < total && (
            <div className="load-more"><Button variant="secondary" onClick={() => load(expenses.length)}>Show more ({total - expenses.length} left)</Button></div>
          )}
        </Card>
      </div>

      {editing && (
        <Modal title="Edit expense" onClose={() => setEditing(null)}>
          <ExpenseForm initial={editing} onSubmit={update} submitLabel="Save changes" idPrefix="edit" stickyBar={false} />
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete this expense?" onClose={() => setDeleting(null)}
          footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Keep it</Button><Button variant="danger" loading={delBusy} onClick={confirmDelete}>Delete</Button></>}>
          <p><strong>{deleting.merchant || deleting.sub_category}</strong> · {formatINR(deleting.amount_inr)} on {deleting.expense_date}. This can’t be undone.</p>
        </Modal>
      )}
    </>
  );
}
