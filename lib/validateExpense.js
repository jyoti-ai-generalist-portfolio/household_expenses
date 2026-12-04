//lib/validateExpense.js
import { CATEGORIES, PROPERTIES, PAYMENT_MODES, FAMILY_MEMBERS } from './masterData';

// Non-expense isolation: transfers and card-bill settlements have no category in the master list,
// so they are rejected here and can never reach the `expenses` table.
export function validateExpense(input = {}, settings = {}) {
  const categories = settings.categories || CATEGORIES;
  const properties = settings.properties || PROPERTIES;
  const paymentModes = settings.payment_modes || PAYMENT_MODES;
  const familyMembers = settings.family_members || FAMILY_MEMBERS;

  const errors = {};
  const date = String(input.expense_date ?? '').trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    errors.expense_date = 'Choose a valid date.';
  }

  const amount = Number(input.amount_inr);
  if (!Number.isFinite(amount) || amount <= 0) errors.amount_inr = 'Enter an amount greater than ₹0.';
  else if (amount > 100000000) errors.amount_inr = 'Amount is too large.';

  const category = input.category;
  if (!Object.hasOwn(categories, category)) errors.category = 'Choose a category.';
  const sub = input.sub_category;
  if (!errors.category && !(categories[category] || []).includes(sub)) errors.sub_category = 'Choose a sub-category.';

  if (!paymentModes.includes(input.payment_mode)) errors.payment_mode = 'Choose a payment mode.';
  if (!familyMembers.includes(input.paid_for)) errors.paid_for = 'Choose who this was for.';
  if (!properties.includes(input.property_location)) errors.property_location = 'Choose a property.';

  const merchant = String(input.merchant ?? '').trim();
  const notes = String(input.notes ?? '').trim();
  if (merchant.length > 120) errors.merchant = 'Keep the merchant under 120 characters.';
  if (notes.length > 500) errors.notes = 'Keep notes under 500 characters.';

  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    value: ok
      ? {
          expense_date: date,
          amount_inr: Math.round(amount * 100) / 100,
          category,
          sub_category: sub,
          merchant: merchant || null,
          payment_mode: input.payment_mode,
          paid_for: input.paid_for,
          property_location: input.property_location,
          notes: notes || null,
        }
      : null,
  };
}