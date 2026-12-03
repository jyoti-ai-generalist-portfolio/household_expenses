// app/api/v1/budgets/generate/route.js

import * as XLSX from 'xlsx';
import { getMemberContext, getSettings, json } from '@/lib/routeContext';
import { round2 } from '@/lib/budgetEngine';
import { budgetGroupFor, normalizeCategories } from '@/lib/categoryUtils';

export const runtime = 'nodejs';

const parseYear = (v) => {
  const y = Number(v);
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
};

// Normalize spreadsheet header names (case-insensitive, ignoring spaces/underscores)
function pickField(row, candidates) {
  const keys = Object.keys(row);
  for (const c of candidates) {
    const target = c.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = keys.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === target);
    if (found !== undefined && row[found] !== '' && row[found] != null) {
      return row[found];
    }
  }
  return null;
}

// Parse ISO dates, DD/MM/YYYY, DD-MM-YYYY, or Excel serial numbers
function parseExpenseDate(raw) {
  if (raw == null || raw === '') return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, '0');
      const dd = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${mm}-${dd}`;
    }
  }

  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }

  const fallback = new Date(s);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString().slice(0, 10);
  }
  return null;
}

function parseAmount(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw == null) return 0;
  const cleaned = String(raw).replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export async function POST(req) {
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase } = ctx;

  try {
    const fd = await req.formData();
    const file = fd.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return json({ error: 'Please upload a valid .xlsx, .xls, or .csv file.' }, 400);
    }

    const budgetYear = parseYear(fd.get('budget_year')) ?? new Date().getFullYear() + 1;
    const growthPct = Number.isFinite(Number(fd.get('growth_pct'))) ? Number(fd.get('growth_pct')) : 0;
    const requestedBaselineYear = parseYear(fd.get('baseline_year'));
    const requestedMonths = Number(fd.get('months_covered'));

    // 1. Read spreadsheet / CSV
    const buffer = Buffer.from(await file.arrayBuffer());
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

    if (!rawRows.length) {
      return json({ error: 'The uploaded file is empty.' }, 400);
    }

    const settings = await getSettings(supabase);
    const cats = normalizeCategories(settings.categories);
    const catNames = Object.keys(cats);
    const catLookup = new Map(catNames.map((c) => [c.toLowerCase(), c]));
    const warnings = [];

    // 2. Parse rows into normalized expense records
    const parsedItems = [];
    for (const r of rawRows) {
      const amount = parseAmount(
        pickField(r, ['amount_inr', 'amount', 'spend', 'expense', 'debit', 'inr', 'value'])
      );
      if (amount <= 0) continue;

      const date = parseExpenseDate(
        pickField(r, ['expense_date', 'date', 'txn_date', 'transaction_date'])
      );
      const category = String(
        pickField(r, ['category', 'expense_category', 'cat']) || ''
      ).trim();
      const sub_category = String(
        pickField(r, ['sub_category', 'subcategory', 'sub', 'item']) || ''
      ).trim();
      const merchant = String(
        pickField(r, ['merchant', 'payee', 'vendor', 'description', 'notes', 'narration']) || ''
      ).trim();
      const oneOffFlag = String(
        pickField(r, ['is_one_time', 'one_off', 'one_time', 'non_recurring', 'type']) || ''
      )
        .trim()
        .toLowerCase();

      parsedItems.push({
        date,
        year: date ? Number(date.slice(0, 4)) : null,
        month: date ? Number(date.slice(5, 7)) : null,
        category,
        sub_category,
        merchant,
        amount,
        flaggedOneOff: ['true', 'yes', '1', 'one-off', 'one_off', 'one-time'].includes(oneOffFlag),
      });
    }

    if (!parsedItems.length) {
      return json({ error: 'No valid positive expense amounts were found in the file.' }, 400);
    }

    // 3. Determine baseline year
    let baselineYear = requestedBaselineYear;
    if (!baselineYear) {
      const yearCounts = new Map();
      for (const it of parsedItems) {
        if (it.year) yearCounts.set(it.year, (yearCounts.get(it.year) || 0) + 1);
      }
      if (yearCounts.size > 0) {
        baselineYear = [...yearCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      } else {
        baselineYear = budgetYear - 1;
      }
    }

    const yearItems = parsedItems.filter((it) => !it.year || it.year === baselineYear);
    if (!yearItems.length) {
      return json({ error: `No expenses found for baseline year ${baselineYear}.` }, 400);
    }

    
    // 4. Separate one-off / outlier expenses from recurring run-rate
    // Sub-categories & keywords that represent recurring monthly/annual
    // commitments (never outliers)
    const NON_OUTLIER_SUBCATS = new Set([
      'rent & club fees (blr)',
      'rent & club fees',
      'house rent',
      'rent',
      'society maintenance',
      'long-term investments (ppf/ulip)',
      'long-term investments',
    ]);
    const isProtectedRecurring = (it) => {
      const sub = (it.sub_category || '').toLowerCase().trim();
      const cat = (it.category || '').toLowerCase().trim();
      const merch = (it.merchant || '').toLowerCase().trim();

      if (NON_OUTLIER_SUBCATS.has(sub) || NON_OUTLIER_SUBCATS.has(cat)) {
        return true;
      }
      if (
        /\b(rent|society\s*maintenance|maintenance|ppf|ulip|long[- ]term\s*investment)\b/i.test(
          `${sub} ${merch}`
        )
      ) {
        return true;
      }
      return false;
    };
    // Group by Category + Sub-Category so high-value recurring sub-categories aren't compared against small bills
    const byBucketAmounts = new Map();
    for (const it of yearItems) {
      const key = `${it.category || 'Uncategorized'}||${it.sub_category || ''}`;
      if (!byBucketAmounts.has(key)) byBucketAmounts.set(key, []);
      byBucketAmounts.get(key).push(it.amount);
    }

    const bucketMedian = new Map();
    for (const [key, list] of byBucketAmounts.entries()) {
      const sorted = [...list].sort((a, b) => a - b);
      bucketMedian.set(key, sorted[Math.floor(sorted.length / 2)]);
    }

    const kept = [];
    const oneOffExcluded = [];

    for (const it of yearItems) {
      const key = `${it.category || 'Uncategorized'}||${it.sub_category || ''}`;
      const med = bucketMedian.get(key) || 0;
      const count = (byBucketAmounts.get(key) || []).length;

      if (it.flaggedOneOff) {
        oneOffExcluded.push({
          date: it.date || `${baselineYear}`,
          merchant: it.merchant,
          sub_category: it.sub_category || it.category,
          amount: round2(it.amount),
          reason: 'Marked one-off',
        });
      } else if (
        !isProtectedRecurring(it) &&
        count >= 5 &&
        med > 0 &&
        it.amount > med * 5 &&
        it.amount >= 15000
      ) {
        oneOffExcluded.push({
          date: it.date || `${baselineYear}`,
          merchant: it.merchant,
          sub_category: it.sub_category || it.category,
          amount: round2(it.amount),
          reason: 'Outlier spike',
        });
      } else {
        kept.push(it);
      }
    }

    oneOffExcluded.sort((a, b) => b.amount - a.amount);

    // 5. Determine months covered (e.g., 11 months) and extrapolate to 12 months
    let monthsCovered =
      Number.isInteger(requestedMonths) && requestedMonths >= 1 && requestedMonths <= 12
        ? requestedMonths
        : null;

    if (!monthsCovered) {
      const distinctMonths = new Set(kept.map((it) => it.month).filter(Boolean));
      monthsCovered = distinctMonths.size >= 1 ? distinctMonths.size : 12;
    }

    const scaleFactor = 12 / monthsCovered;
    const growthMultiplier = 1 + growthPct / 100;

    if (monthsCovered < 12) {
      warnings.push(
        `Extrapolated ${monthsCovered} months of ${baselineYear} data to 12 months (x${round2(scaleFactor)}).`
      );
    }

    // 6. Match categories against settings and group category-wise & sub-category-wise
    const grouped = new Map();
    const unknownCategories = new Set();

    for (const item of kept) {
      const rawCat = String(item.category || '').trim() || 'Uncategorized';
      let category = rawCat;

      if (!(category in cats)) {
        const matched = catLookup.get(rawCat.toLowerCase());
        if (matched) {
          category = matched;
        } else {
          unknownCategories.add(rawCat);
        }
      }

      let sub = String(item.sub_category || '').trim();
      if (category in cats && sub) {
        const subMatch = cats[category].find((s) => s.toLowerCase() === sub.toLowerCase());
        if (subMatch) {
          sub = subMatch;
        } else {
          warnings.push(`Sub-category "${sub}" is not configured under "${category}".`);
        }
      }

      const key = `${category}||${sub}`;
      const cur = grouped.get(key) || {
        category,
        sub_category: sub,
        observed_inr: 0,
      };
      cur.observed_inr += item.amount;
      grouped.set(key, cur);
    }

    if (unknownCategories.size > 0) {
      warnings.push(
        `Unrecognized categories in file (kept as-is): ${[...unknownCategories].join(', ')}.`
      );
    }

    // 7. Build extrapolated 12-month budget rows
    const rows = [...grouped.values()]
      .map((g) => {
        const baseline_inr = round2(g.observed_inr * scaleFactor);
        const annual_budget_inr = round2(baseline_inr * growthMultiplier);
        const monthly_budget_inr = round2(annual_budget_inr / 12);
        const noteText =
          monthsCovered < 12
            ? `Extrapolated from ${monthsCovered}m (${baselineYear})${growthPct ? ` + ${growthPct}%` : ''}`
            : growthPct
            ? `${baselineYear} actuals + ${growthPct}%`
            : `${baselineYear} actuals`;

                return {
          category: g.category,
          sub_category: g.sub_category,
          budget_group: budgetGroupFor(g.category),
          baseline_inr,
          annual_budget_inr,
          monthly_budget_inr,
          notes: noteText,
        };
      })
      .sort((a, b) => b.annual_budget_inr - a.annual_budget_inr);

    return json({
      budget_year: budgetYear,
      summary: {
        baseline_year: baselineYear,
        months_covered: monthsCovered,
      },
      rows,
      warnings: [...new Set(warnings)],
      one_off_excluded: oneOffExcluded,
    });
  } catch (e) {
    return json({ error: e.message || 'Failed to generate budget draft.' }, 500);
  }
}
