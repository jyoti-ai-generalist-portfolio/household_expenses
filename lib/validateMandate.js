// lib/validateMandate.js
export const BILLING_CYCLES = ['Monthly', 'Quarterly', 'Half-Yearly', 'Annual'];
export const MANDATE_STATUSES = ['Active', 'Paused', 'Completed'];
export const MANDATE_TYPES = ['subscription', 'emi', 'rental'];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateMandate(input = {}, settings = {}) {
  const errors = {};
  const value = {
    service_name: String(input.service_name ?? '').trim(),
    mandate_type: MANDATE_TYPES.includes(input.mandate_type) ? input.mandate_type : 'subscription',
    category: String(input.category ?? '').trim(),
    sub_category: String(input.sub_category ?? '').trim() || null,
    billing_cycle: String(input.billing_cycle ?? 'Monthly').trim(),
    amount_inr: Number(input.amount_inr),
    payment_mode: String(input.payment_mode ?? '').trim(),
    paid_for: String(input.paid_for ?? '').trim() || null,
    property_location: String(input.property_location ?? '').trim() || null,
    start_date: String(input.start_date ?? '').trim(),
    end_date: input.end_date ? String(input.end_date).trim() : null,
    status: String(input.status ?? 'Active').trim(),
    auto_capture: Boolean(input.auto_capture),
    notes: String(input.notes ?? '').trim() || null,
  };

  if (!value.service_name) {
    errors.service_name = 'Service / item name is required.';
  } else if (value.service_name.length > 120) {
    errors.service_name = 'Must be 120 characters or fewer.';
  }

  if (!MANDATE_TYPES.includes(input.mandate_type)) {
    errors.mandate_type = 'Choose a valid type.';
  }

  if (!Number.isFinite(value.amount_inr) || value.amount_inr <= 0) {
    errors.amount_inr = 'Enter an amount greater than 0.';
  }

  const categoryMap = settings?.categories;
  if (!value.category) {
    errors.category = 'Category is required.';
  } else if (categoryMap && !Object.prototype.hasOwnProperty.call(categoryMap, value.category)) {
    errors.category = 'Choose a valid category.';
  }

  if (value.sub_category && categoryMap?.[value.category] && !categoryMap[value.category].includes(value.sub_category)) {
    errors.sub_category = 'Choose a valid sub-category.';
  }

  if (!BILLING_CYCLES.includes(value.billing_cycle)) {
    errors.billing_cycle = 'Choose a valid billing cycle.';
  }

  if (!MANDATE_STATUSES.includes(value.status)) {
    errors.status = 'Choose a valid status.';
  }

  if (!ISO_DATE.test(value.start_date)) {
    errors.start_date = 'Start date is required.';
  }

  if (value.end_date) {
    if (!ISO_DATE.test(value.end_date)) {
      errors.end_date = 'End date must be YYYY-MM-DD.';
    } else if (ISO_DATE.test(value.start_date) && value.end_date < value.start_date) {
      errors.end_date = 'End date cannot be before start date.';
    }
  }

  if (!value.payment_mode) {
    errors.payment_mode = 'Payment mode is required.';
  } else if (Array.isArray(settings?.payment_modes) && settings.payment_modes.length && !settings.payment_modes.includes(value.payment_mode)) {
    errors.payment_mode = 'Choose a valid payment mode.';
  }

  if (value.notes && value.notes.length > 500) {
    errors.notes = 'Must be 500 characters or fewer.';
  }

  return { ok: Object.keys(errors).length === 0, value, errors };
}