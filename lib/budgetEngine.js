// lib/budgetEngine.js
import { createClient } from '@/lib/supabase/server';

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export async function fetchYearExpenses(supabase, householdId, year) {
  const client = supabase ?? (await createClient());
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  const { data, error } = await client
    .from('expenses')
    .select('category, sub_category, amount_inr, expense_date')
    .eq('household_id', householdId)
    .gte('expense_date', startDate)
    .lte('expense_date', endDate);

  if (error) throw new Error(error.message);
  return data ?? [];
}

export function buildBudgetVsActual({ budgetRows = [], expenses = [], year }) {
  const keyOf = (category, subCategory) =>
    `${String(category ?? '').trim()}||${String(subCategory ?? '').trim()}`;

  const lineMap = new Map();
  for (const b of budgetRows) {
    const category = String(b.category ?? '').trim();
    const sub_category = String(b.sub_category ?? '').trim();
    const annual_budget_inr = round2(b.annual_budget_inr);
    lineMap.set(keyOf(category, sub_category), {
      id: b.id,
      budget_year: b.budget_year ?? year,
      category,
      sub_category,
      budget_group: b.budget_group ?? null,
      baseline_inr: round2(b.baseline_inr ?? 0),
      annual_budget_inr,
      monthly_budget_inr: round2(b.monthly_budget_inr ?? annual_budget_inr / 12),
      notes: b.notes ?? null,
      actual_inr: 0,
    });
  }

  const monthlyActuals = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    actual: 0,
    budget: 0,
  }));

  let totalActual = 0;

  for (const exp of expenses) {
    const amt = Number(exp.amount_inr) || 0;
    totalActual += amt;

    if (typeof exp.expense_date === 'string' && exp.expense_date.length >= 7) {
      const mIdx = Number(exp.expense_date.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        monthlyActuals[mIdx].actual = round2(monthlyActuals[mIdx].actual + amt);
      }
    }

    const category = String(exp.category ?? '').trim();
    const sub_category = String(exp.sub_category ?? '').trim();
    const exactKey = keyOf(category, sub_category);
    const catOnlyKey = keyOf(category, '');

    if (lineMap.has(exactKey)) {
      const item = lineMap.get(exactKey);
      item.actual_inr = round2(item.actual_inr + amt);
    } else if (sub_category && lineMap.has(catOnlyKey)) {
      const item = lineMap.get(catOnlyKey);
      item.actual_inr = round2(item.actual_inr + amt);
    } else {
      const existing = lineMap.get(exactKey) ?? {
        budget_year: year,
        category,
        sub_category,
        budget_group: null,
        baseline_inr: 0,
        annual_budget_inr: 0,
        monthly_budget_inr: 0,
        notes: null,
        actual_inr: 0,
      };
      existing.actual_inr = round2(existing.actual_inr + amt);
      lineMap.set(exactKey, existing);
    }
  }

  const rows = [...lineMap.values()].map((r) => {
    const actual_inr = round2(r.actual_inr);
    const annual_budget_inr = round2(r.annual_budget_inr);
    const remaining_inr = round2(annual_budget_inr - actual_inr);
    const utilization_pct = annual_budget_inr > 0 ? (actual_inr / annual_budget_inr) * 100 : null;
    return {
      ...r,
      actual_inr,
      remaining_inr,
      utilization_pct,
    };
  });

  const totalAnnualBudget = round2(rows.reduce((sum, r) => sum + r.annual_budget_inr, 0));
  const totalRemaining = round2(totalAnnualBudget - totalActual);
  const overallUtilPct = totalAnnualBudget > 0 ? (totalActual / totalAnnualBudget) * 100 : null;
  const monthlyBudget = round2(totalAnnualBudget / 12);

  return {
    year,
    rows,
    monthly: monthlyActuals.map((m) => ({ ...m, budget: monthlyBudget })),
    totals: {
      annual_budget_inr: totalAnnualBudget,
      actual_inr: round2(totalActual),
      remaining_inr: totalRemaining,
      utilization_pct: overallUtilPct,
    },
  };
}