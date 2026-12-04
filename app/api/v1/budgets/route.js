// app/api/v1/budgets/route.js

import { getMemberContext, getSettings, json } from '@/lib/routeContext';
// In both app/api/v1/budgets/route.js and app/api/v1/subscriptions/[id]/route.js:
import { buildBudgetVsActual, round2 } from '@/lib/budgetEngine';
import { fetchYearExpenses } from '@/lib/budgetEngine.server';

//import { buildBudgetVsActual, fetchYearExpenses, round2 } from '@/lib/budgetEngine';
import { budgetGroupFor, normalizeCategories } from '@/lib/categoryUtils';

export const runtime = 'nodejs';

const parseYear = (v) => {
  const y = Number(v);
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
};

// GET /api/v1/budgets?year=2027  → budget rows joined with actuals aggregated from expenses
export async function GET(req) {
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;

  const year = parseYear(new URL(req.url).searchParams.get('year')) ?? new Date().getFullYear();
  try {
    const [{ data: budgetRows, error }, expenses] = await Promise.all([
      supabase.from('budgets').select('*').eq('household_id', householdId).eq('budget_year', year),
      fetchYearExpenses(supabase, householdId, year),
    ]);
    if (error) throw new Error(error.message);
    return json({ ...buildBudgetVsActual({ budgetRows, expenses, year }), has_budget: budgetRows.length > 0 });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}

// PUT /api/v1/budgets   body: { year, rows: [...], replace?: boolean }
// Upserts category / sub-category lines. replace:true also removes lines of that year that are not in `rows`.
export async function PUT(req) {
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;

  const body = await req.json().catch(() => null);
  const year = parseYear(body?.year);
  if (!year || !Array.isArray(body?.rows)) return json({ error: 'year and rows are required' }, 400);
  if (body.rows.length > 500) return json({ error: 'Too many rows' }, 400);

  const settings = await getSettings(supabase);
  const cats = normalizeCategories(settings.categories);
  const errors = [];
  const seen = new Set();
  const clean = [];

  body.rows.forEach((r, i) => {
    const category = String(r.category ?? '').trim();
    const sub = String(r.sub_category ?? '').trim();
    const annual = Number(r.annual_budget_inr);
    if (!category) return errors.push(`Row ${i + 1}: category is required`);
    const hasKnownCat = category in cats;
    if (hasKnownCat && sub && !cats[category].includes(sub)) {
      return errors.push(`Row ${i + 1}: "${sub}" is not a sub-category of ${category}`);
    }
    if (!Number.isFinite(annual) || annual < 0 || annual > 1e10) {
      return errors.push(`Row ${i + 1}: invalid annual budget`);
    }
    const k = `${category}||${sub}`;
    if (seen.has(k)) return errors.push(`Row ${i + 1}: duplicate line ${category} / ${sub || '—'}`);
    seen.add(k);
    clean.push({
      household_id: householdId,
      budget_year: year,
      category,
      sub_category: sub,
      budget_group: r.budget_group || budgetGroupFor(category),
      baseline_inr: round2(Number(r.baseline_inr) || 0),
      annual_budget_inr: round2(annual),
      monthly_budget_inr: round2(annual / 12), // annual is the source of truth
      notes: r.notes ? String(r.notes).slice(0, 500) : null,
    });
  });
  if (errors.length) return json({ error: errors.slice(0, 5).join(' ') }, 400);

  if (clean.length) {
    const { error } = await supabase
      .from('budgets')
      .upsert(clean, { onConflict: 'household_id,budget_year,category,sub_category' });
    if (error) return json({ error: error.message }, 500);
  }

  if (body.replace) {
    const { data: existing } = await supabase
      .from('budgets').select('id, category, sub_category').eq('household_id', householdId).eq('budget_year', year);
    const stale = (existing || []).filter((e) => !seen.has(`${e.category}||${e.sub_category}`)).map((e) => e.id);
    if (stale.length) {
      const { error } = await supabase.from('budgets').delete().in('id', stale).eq('household_id', householdId);
      if (error) return json({ error: error.message }, 500);
    }
  }
  return json({ saved: clean.length });
}
