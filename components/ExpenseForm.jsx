//components/ExpenseForm.jsx
'use client';
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useSettings } from '@/components/SettingsProvider';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';

export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const makeBlank = (defaults) => ({
  expense_date: todayLocal(),
  amount_inr: '',
  category: '',
  sub_category: '',
  merchant: '',
  notes: '',
  payment_mode: defaults?.payment_mode || '',
  paid_for: defaults?.paid_for || '',
  property_location: defaults?.property_location || '',
});

export default function ExpenseForm({ initial, onSubmit, submitLabel = 'Save expense', idPrefix = 'exp', stickyBar = true }) {
  const { categories, categoryNames, payment_modes, properties, family_members, defaults } = useSettings();

  const [v, setV] = useState(() =>
    initial
      ? {
          ...makeBlank(defaults),
          ...initial,
          amount_inr: String(initial.amount_inr ?? ''),
          merchant: initial.merchant ?? '',
          notes: initial.notes ?? '',
        }
      : makeBlank(defaults)
  );
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(Boolean(initial?.notes));
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!initial && !touched && defaults) {
      setV((s) => ({
        ...s,
        payment_mode: defaults.payment_mode || s.payment_mode,
        paid_for: defaults.paid_for || s.paid_for,
        property_location: defaults.property_location || s.property_location,
      }));
    }
  }, [defaults, initial, touched]);

  const set = (k) => (e) => {
    const val = e.target.value;
    setTouched(true);
    setV((s) => (k === 'category' ? { ...s, category: val, sub_category: '' } : { ...s, [k]: val }));
    setErrors((s) => ({ ...s, [k]: undefined }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await onSubmit({ ...v, amount_inr: Number(v.amount_inr) });
    setBusy(false);
    if (res.ok) {
      setErrors({});
      setTouched(false);
      if (!initial) {
        setV((s) => ({
          ...makeBlank(defaults),
          expense_date: s.expense_date,
          payment_mode: s.payment_mode,
          paid_for: s.paid_for,
          property_location: s.property_location,
        }));
      }
    } else {
      setErrors(res.fields ?? {});
    }
  };

  const subCategories = categories?.[v.category] ?? [];

  return (
    <form onSubmit={submit} className="expense-form" noValidate id={`${idPrefix}-form`}>
      <div className="grid-2">
        <Field label="Amount (₹)" error={errors.amount_inr}>
          {(a) => (
            <Input
              {...a}
              name="amount_inr"
              type="text"
              inputMode="decimal"
              pattern="[0-9]*[.]?[0-9]*"
              autoComplete="off"
              placeholder="0"
              value={v.amount_inr}
              onChange={(e) => set('amount_inr')({ target: { value: e.target.value.replace(/[^0-9.]/g, '') } })}
              className="control-amount"
            />
          )}
        </Field>
        <Field label="Date" error={errors.expense_date}>
          {(a) => <Input {...a} name="expense_date" type="date" value={v.expense_date} onChange={set('expense_date')} />}
        </Field>
      </div>
      <div className="grid-2">
        <Field label="Category" error={errors.category}>
          {(a) => (
            <Select
              {...a}
              name="category"
              value={v.category}
              onChange={set('category')}
              options={categoryNames}
              placeholder="Choose category"
            />
          )}
        </Field>
        <Field label="Sub-category" error={errors.sub_category}>
          {(a) => (
            <Select
              {...a}
              name="sub_category"
              value={v.sub_category}
              onChange={set('sub_category')}
              options={subCategories}
              placeholder={v.category ? 'Choose sub-category' : 'Pick a category first'}
              disabled={!v.category}
            />
          )}
        </Field>
      </div>
      <Field label="Payment mode" error={errors.payment_mode}>
        {(a) => <Select {...a} name="payment_mode" value={v.payment_mode} onChange={set('payment_mode')} options={payment_modes} />}
      </Field>
      <Field label="Merchant / description" error={errors.merchant}>
        {(a) => (
          <Input
            {...a}
            name="merchant"
            type="text"
            maxLength={120}
            autoComplete="off"
            placeholder="e.g. Tulsi, auto, Dhobi"
            value={v.merchant}
            onChange={set('merchant')}
          />
        )}
      </Field>

      <button type="button" className="disclosure" aria-expanded={more} onClick={() => setMore((m) => !m)}>
        {more ? 'Hide details' : 'More details: paid for, property, notes'}
      </button>
      {more && (
        <div className="disclosure-body">
          <div className="grid-2">
            <Field label="Paid for" error={errors.paid_for}>
              {(a) => <Select {...a} name="paid_for" value={v.paid_for} onChange={set('paid_for')} options={family_members} />}
            </Field>
            <Field label="Property" error={errors.property_location}>
              {(a) => (
                <Select {...a} name="property_location" value={v.property_location} onChange={set('property_location')} options={properties} />
              )}
            </Field>
          </div>
          <Field label="Notes" error={errors.notes}>
            {(a) => <Textarea {...a} name="notes" rows={2} maxLength={500} value={v.notes} onChange={set('notes')} />}
          </Field>
        </div>
      )}

      <div className={stickyBar ? 'form-actions sticky' : 'form-actions'}>
        <Button type="submit" size="lg" icon={Check} loading={busy} className="btn-block">
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}