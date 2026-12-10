'use client';
import { useState } from 'react';
import { Zap, Check } from 'lucide-react';
import { formatINR } from '@/lib/masterData';
import { Button, Field, Input, Modal, Skeleton } from '@/components/ui';

// onLog(template, amountOrUndefined) -> Promise<{ ok, error? }>
export default function QuickAdd({ templates, loading, onLog }) {
  const [pending, setPending] = useState(null);   // template id being saved
  const [done, setDone] = useState(null);         // template id just saved
  const [ask, setAsk] = useState(null);           // template needing an amount
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState('');

  const log = async (t, amt) => {
    setPending(t.id);
    const res = await onLog(t, amt);
    setPending(null);
    if (res.ok) { setDone(t.id); setTimeout(() => setDone((d) => (d === t.id ? null : d)), 1800); setAsk(null); setAmount(''); setErr(''); }
    else setErr(res.error ?? 'Could not log this expense.');
    return res;
  };

  const tap = (t) => (t.default_amount_inr ? log(t) : (setErr(''), setAmount(''), setAsk(t)));
  const submitAsk = (e) => { e.preventDefault(); if (!Number(amount) > 0) return setErr('Enter an amount greater than ₹0.'); log(ask, Number(amount)); };

  if (loading) return <div className="qa-row">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={64} w={132} />)}</div>;
  if (!templates.length) return <p className="muted">No quick-add presets yet. Run <code>SELECT household_expenses.seed_quick_add_templates('household_id');</code> for your household to add the common ones.</p>;

  return (
    <>
      <ul className="qa-row" aria-label="Quick-add expenses">
        {templates.map((t) => (
          <li key={t.id}>
            <button type="button" className="qa-card" onClick={() => tap(t)} disabled={pending === t.id} aria-label={`Log ${t.label}${t.default_amount_inr ? ` for ${formatINR(t.default_amount_inr)}` : ''}`}>
              <span className="qa-label">{t.label}</span>
              <span className="qa-amt">
                {done === t.id ? <><Check size={14} aria-hidden="true" /> Logged</> : pending === t.id ? 'Saving…' : t.default_amount_inr ? formatINR(t.default_amount_inr) : <><Zap size={13} aria-hidden="true" /> Enter amount</>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {err && !ask && <p className="field-error" role="alert">{err}</p>}
      {ask && (
        <Modal title={`Log ${ask.label}`} onClose={() => setAsk(null)}
          footer={<Button type="submit" form="qa-form" size="lg" className="btn-block" loading={pending === ask.id}>Log expense</Button>}>
          <form id="qa-form" onSubmit={submitAsk} noValidate>
            <Field label="Amount (₹)" error={err}>
              {(a) => <Input {...a} type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, '')); setErr(''); }} className="control-amount" />}
            </Field>
            <p className="muted small">{ask.sub_category} · {ask.payment_mode}</p>
          </form>
        </Modal>
      )}
    </>
  );
}
