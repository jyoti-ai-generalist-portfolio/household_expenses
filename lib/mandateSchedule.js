//lib/mandateSchedule.js
// Pure date helpers for recurring mandates. All dates are ISO strings (YYYY-MM-DD), handled in UTC.

export const CYCLE_MONTHS = { Monthly: 1, Quarterly: 3, 'Half-Yearly': 6, Annual: 12 };

const iso = (d) => d.toISOString().slice(0, 10);
// 'today' in India (the server runs in UTC, which is a day behind IST until 05:30).
export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addMonths(date, n, anchorDay) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(anchorDay, lastDay)));
}

/** Billing dates of a mandate that fall inside [fromISO, toISO], bounded by its start/end dates. */
export function dueDates(mandate, fromISO, toISO) {
  const step = CYCLE_MONTHS[mandate.billing_cycle] ?? 1;
  const start = parseISO(mandate.start_date);
  const from = parseISO(fromISO);
  let to = parseISO(toISO);
  if (mandate.end_date) {
    const end = parseISO(mandate.end_date);
    if (end < to) to = end;
  }
  const out = [];
  for (let k = 0; k < 1200; k++) {
    const d = addMonths(start, k * step, start.getUTCDate());
    if (d > to) break;
    if (d >= from) out.push(iso(d));
  }
  return out;
}

/** Status Active AND date within [start_date, end_date]. */
export function isActiveOn(mandate, dateISO) {
  if (mandate.status !== 'Active') return false;
  if (mandate.start_date > dateISO) return false;
  if (mandate.end_date && mandate.end_date < dateISO) return false;
  return true;
}

export function monthlyEquivalent(mandate) {
  const step = CYCLE_MONTHS[mandate.billing_cycle] ?? 1;
  return Math.round((Number(mandate.amount_inr) / step) * 100) / 100;
}

export function nextDue(mandate, fromISO = todayISO()) {
  if (mandate.status !== 'Active') return null;
  const horizon = iso(addMonths(parseISO(fromISO), 14, 1));
  return dueDates(mandate, fromISO, horizon)[0] ?? null;
}
