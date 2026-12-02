//app/subscriptions/page.jsx
'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Receipt, Pencil, Pause, Play, CircleCheck } from 'lucide-react';
import { formatINR } from '@/lib/masterData';
import { useSettings } from '@/components/SettingsProvider';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Skeleton, Textarea } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import { todayLocal } from '@/components/ExpenseForm';
import { BILLING_CYCLES, MANDATE_STATUSES } from '@/lib/validateMandate';
import '../planner.css';

const TYPE_OPTIONS = [
  { value: 'subscription', label: 'Subscription' },
  { value: 'emi', label: 'EMI' },
  { value: 'rental', label: 'Rental' },
];
const TYPE_LABEL = Object.fromEntries(TYPE_OPTIONS.map((o) => [o.value, o.label]));
const STATUS_TONE = { Active: 'success', Paused: 'warning', Completed: 'neutral' };
const fmtDate = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Ongoing');

const api = async (url, opts) => {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  return { res, body };
};

// ───────── Add / edit ─────────
function MandateForm({ initial, onSaved, onCancel }) {
  const { categories, categoryNames, payment_modes, properties, family_members, defaults } = useSettings();
  const [v, setV] = useState(() =>
    initial
      ? { ...initial, amount_inr: String(initial.amount_inr), sub_category: initial.sub_category ?? '', paid_for: initial.paid_for ?? '', property_location: initial.property_location ?? '', end_date: initial.end_date ?? '', notes: initial.notes ?? '' }
      : {
          service_name: '', mandate_type: 'subscription', category: '', sub_category: '', billing_cycle: 'Monthly', amount_inr: '',
          payment_mode: defaults?.payment_mode || '', paid_for: defaults?.paid_for || '', property_location: defaults?.property_location || '',
          start_date: todayLocal(), end_date: '', status: 'Active', auto_capture: false, notes: '',
        }
  );
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setV((s) => (k === 'category' ? { ...s, category: val, sub_category: '' } : { ...s, [k]: val }));
    setErrors((s) => ({ ...s, [k]: undefined }));
  };
  const subs = categories?.[v.category] ?? [];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setFormError('');
    const payload = { ...v, amount_inr: Number(v.amount_inr), end_date: v.end_date || null };
    const { res, body } = await api('/api/v1/subscriptions', { method: v.id ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
    setBusy(false);
    if (res.ok) return onSaved(body.mandate);
    setErrors(body.fields ?? {});
    setFormError(body.error ?? 'Could not save.');
  };

  return (
    <Modal
      title={v.id ? 'Edit EMI / subscription' : 'Add EMI / subscription'}
      onClose={onCancel}
      footer={<><Button variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" form="mandate-form" loading={busy}>{busy ? 'Saving…' : 'Save'}</Button></>}
    >
      <form id="mandate-form" onSubmit={submit} className="expense-form" noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}
        <Field label="Service / item name" error={errors.service_name}>
          {(a) => <Input {...a} type="text" maxLength={120} autoComplete="off" value={v.service_name} onChange={set('service_name')} />}
        </Field>
        <div className="grid-2">
          <Field label="Type" error={errors.mandate_type}>
            {(a) => <Select {...a} value={v.mandate_type} onChange={set('mandate_type')} options={TYPE_OPTIONS} />}
          </Field>
          <Field label="Amount (₹)" error={errors.amount_inr}>
            {(a) => <Input {...a} type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" autoComplete="off" placeholder="0" value={v.amount_inr}
              onChange={(e) => set('amount_inr')({ target: { value: e.target.value.replace(/[^0-9.]/g, '') } })} className="control-amount" />}
          </Field>
        </div>
        <div className="grid-2">
          <Field label="Category" error={errors.category}>
            {(a) => <Select {...a} value={v.category} onChange={set('category')} options={categoryNames} placeholder="Choose category" />}
          </Field>
          <Field label="Sub-category" error={errors.sub_category}>
            {(a) => <Select {...a} value={v.sub_category} onChange={set('sub_category')} options={subs} disabled={!v.category} placeholder={v.category ? 'Choose sub-category' : 'Pick a category first'} />}
          </Field>
        </div>
        <div className="grid-2">
          <Field label="Billing cycle" error={errors.billing_cycle}>
            {(a) => <Select {...a} value={v.billing_cycle} onChange={set('billing_cycle')} options={BILLING_CYCLES} />}
          </Field>
          <Field label="Status" error={errors.status}>
            {(a) => <Select {...a} value={v.status} onChange={set('status')} options={MANDATE_STATUSES} />}
          </Field>
        </div>
        <div className="grid-2">
          <Field label="Start date" error={errors.start_date}>
            {(a) => <Input {...a} type="date" value={v.start_date} onChange={set('start_date')} />}
          </Field>
          <Field label="End date" hint="Leave blank if ongoing" error={errors.end_date}>
            {(a) => <Input {...a} type="date" min={v.start_date} value={v.end_date} onChange={set('end_date')} />}
          </Field>
        </div>
        <Field label="Payment mode" error={errors.payment_mode}>
          {(a) => <Select {...a} value={v.payment_mode} onChange={set('payment_mode')} options={payment_modes} placeholder="Choose payment mode" />}
        </Field>
        <div className="grid-2">
          <Field label="Paid for" error={errors.paid_for}>
            {(a) => <Select {...a} value={v.paid_for} onChange={set('paid_for')} options={family_members} placeholder="—" />}
          </Field>
          <Field label="Property" error={errors.property_location}>
            {(a) => <Select {...a} value={v.property_location} onChange={set('property_location')} options={properties} placeholder="—" />}
          </Field>
        </div>
        <label className="pl-check">
          <input type="checkbox" checked={!!v.auto_capture} onChange={set('auto_capture')} />
          <span>Auto-debit mandate</span>
        </label>
        <Field label="Notes" error={errors.notes}>
          {(a) => <Textarea {...a} rows={2} maxLength={500} value={v.notes} onChange={set('notes')} />}
        </Field>
      </form>
    </Modal>
  );
}

// ───────── One-click log ─────────
function LogDialog({ mandate, onDone, onCancel }) {
  const [date, setDate] = useState(todayLocal());
  const [amount, setAmount] = useState(String(mandate.amount_inr));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsForce, setNeedsForce] = useState(false);

  const submit = async (force = false) => {
    setBusy(true); setError('');
    const { res, body } = await api(`/api/v1/subscriptions/${mandate.id}/log`, {
      method: 'POST', body: JSON.stringify({ expense_date: date, amount_inr: Number(amount), force }),
    });
    setBusy(false);
    if (res.ok) return onDone(`Logged ${formatINR(body.expense.amount_inr)} for ${mandate.service_name}.`);
    setNeedsForce(res.status === 409);
    setError(body.error ?? 'Could not log expense.');
  };

  return (
    <Modal
      title={`Log ${mandate.service_name}`}
      onClose={onCancel}
      footer={<>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button loading={busy} onClick={() => submit(needsForce)}>{needsForce ? 'Log anyway' : 'Log expense'}</Button>
      </>}
    >
      <div className="expense-form">
        {error && <Alert tone={needsForce ? 'warning' : 'error'}>{error}</Alert>}
        <div className="grid-2">
          <Field label="Amount (₹)">
            {(a) => <Input {...a} type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} className="control-amount" />}
          </Field>
          <Field label="Date">{(a) => <Input {...a} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>
        <p className="muted pl-wrap">{mandate.category}{mandate.sub_category ? ` › ${mandate.sub_category}` : ''} · {mandate.payment_mode}</p>
      </div>
    </Modal>
  );
}

// ───────── Page ─────────
export default function SubscriptionsPage() {
  const { payment_modes } = useSettings();
  const [mandates, setMandates] = useState([]);
  const [summary, setSummary] = useState(null);
  const [filters, setFilters] = useState({ status: '', payment_mode: '' });
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [toast, setToast] = useState(null);
  const [editing, setEditing] = useState(null); // {} = new
  const [logging, setLogging] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const timer = useRef();

  const flash = useCallback((message, tone = 'success') => {
    setToast({ message, tone });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams();
    if (filters.status) p.set('status', filters.status);
    if (filters.payment_mode) p.set('payment_mode', filters.payment_mode);
    const { res, body } = await api(`/api/v1/subscriptions?${p}`);
    if (res.ok) { setLoadErr(''); setMandates(body.mandates); setSummary(body.summary); }
    else setLoadErr(body.error ?? 'Could not load subscriptions.');
    setLoading(false);
  }, [filters]);
  useEffect(() => { load(); }, [load]);

  const patch = async (m, changes, msg) => {
    setBusyId(m.id);
    const { res, body } = await api('/api/v1/subscriptions', { method: 'PATCH', body: JSON.stringify({ id: m.id, ...changes }) });
    setBusyId(null);
    if (res.ok) { flash(msg); load(); } else flash(body.error ?? 'Update failed.', 'error');
    return res.ok;
  };

  const statusOptions = useMemo(() => MANDATE_STATUSES, []);

  return (
    <>
      <PageHeader
        title="Subscriptions & EMIs"
        subtitle="Recurring mandates. Log each charge as an expense in one tap."
        action={<Button icon={Plus} onClick={() => setEditing({})}>Add</Button>}
      />
      <div aria-live="polite" className="toast-slot">{toast && <Alert tone={toast.tone} onClose={() => setToast(null)}>{toast.message}</Alert>}</div>

      <div className="pl-page">
        {summary && (
          <div className="pl-stats">
            <div className="pl-stat"><div className="pl-stat-label">Active mandates</div><div className="pl-stat-value">{summary.active_count}</div></div>
            <div className="pl-stat"><div className="pl-stat-label">Monthly commitment</div><div className="pl-stat-value">{formatINR(summary.monthly_commitment_inr)}</div></div>
          </div>
        )}

        <Card>
          <div className="pl-filters">
            <Field label="Status">{(a) => <Select {...a} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} options={statusOptions} placeholder="All statuses" />}</Field>
            <Field label="Payment mode">{(a) => <Select {...a} value={filters.payment_mode} onChange={(e) => setFilters((f) => ({ ...f, payment_mode: e.target.value }))} options={payment_modes} placeholder="All payment modes" />}</Field>
          </div>
        </Card>

        {loadErr && <Alert tone="error">{loadErr}</Alert>}
        {loading && <div className="pl-grid"><Skeleton h={190} /><Skeleton h={190} /></div>}
        {!loading && !loadErr && !mandates.length && (
          <EmptyState icon={Receipt} title="Nothing here yet">Add an EMI or subscription, or change the filters.</EmptyState>
        )}

        {!loading && (
          <div className="pl-grid">
            {mandates.map((m) => (
              <Card as="article" key={m.id}>
                <div className="pl-card-top">
                  <h3 className="pl-title pl-wrap">{m.service_name}</h3>
                  <Badge tone={STATUS_TONE[m.status]}>{m.status}</Badge>
                </div>
                <div className="pl-amount">{formatINR(m.amount_inr)}</div>
                <dl className="pl-meta">
                  <dt>Type</dt><dd>{TYPE_LABEL[m.mandate_type]}</dd>
                  <dt>Billing</dt><dd>{m.billing_cycle}</dd>
                  <dt>Payment</dt><dd className="pl-wrap">{m.payment_mode}</dd>
                  <dt>Period</dt><dd>{fmtDate(m.start_date)} → {fmtDate(m.end_date)}</dd>
                  {m.next_due && (<><dt>Next due</dt><dd>{fmtDate(m.next_due)}</dd></>)}
                </dl>
                <div className="pl-actions">
                  <Button className="pl-wide" icon={Receipt} onClick={() => setLogging(m)} disabled={m.status === 'Completed'}>Log expense</Button>
                  <Button variant="secondary" icon={Pencil} onClick={() => setEditing(m)}>Edit</Button>
                  {m.status === 'Completed' ? (
                    <Button variant="secondary" icon={Play} loading={busyId === m.id} onClick={() => patch(m, { status: 'Active' }, `${m.service_name} reactivated.`)}>Reactivate</Button>
                  ) : (
                    <Button variant="secondary" icon={m.status === 'Paused' ? Play : Pause} loading={busyId === m.id}
                      onClick={() => patch(m, { status: m.status === 'Paused' ? 'Active' : 'Paused' }, m.status === 'Paused' ? `${m.service_name} resumed.` : `${m.service_name} paused.`)}>
                      {m.status === 'Paused' ? 'Resume' : 'Pause'}
                    </Button>
                  )}
                  {m.status !== 'Completed' && (
                    <Button className="pl-wide" variant="secondary" icon={CircleCheck} onClick={() => setCompleting(m)}>Mark completed</Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <MandateForm initial={editing.id ? editing : null} onCancel={() => setEditing(null)}
          onSaved={(m) => { setEditing(null); flash(`${m.service_name} saved.`); load(); }} />
      )}
      {logging && <LogDialog mandate={logging} onCancel={() => setLogging(null)} onDone={(msg) => { setLogging(null); flash(msg); }} />}
      {completing && (
        <Modal title="Mark as completed?" onClose={() => setCompleting(null)}
          footer={<><Button variant="secondary" onClick={() => setCompleting(null)}>Keep active</Button>
            <Button onClick={async () => { const m = completing; setCompleting(null); await patch(m, { status: 'Completed' }, `${m.service_name} marked completed.`); }}>Mark completed</Button></>}>
          <p><strong>{completing.service_name}</strong> will stop counting towards future budgets. Its end date is set to today if it is later.</p>
        </Modal>
      )}
    </>
  );
}
