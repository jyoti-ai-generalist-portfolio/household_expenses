// lib/categoryUtils.js
import { CATEGORIES } from '@/lib/masterData';

const FIXED_CATEGORY_NAMES = new Set([
  'Housing',
  'Utilities',
  'Insurance',
  'Loan / EMI',
  'Subscriptions',
  'Childcare & School',
  'Taxes',
]);

/**
 * Converts `app_settings.categories` (or `CATEGORIES` fallback) into `{ [category]: string[] }`.
 */
export function normalizeCategories(rawCategories = CATEGORIES) {
  const normalized = {};
  if (!rawCategories) return normalized;

  if (Array.isArray(rawCategories)) {
    for (const entry of rawCategories) {
      if (typeof entry === 'string') {
        const name = entry.trim();
        if (name && !normalized[name]) normalized[name] = [];
      } else if (entry && typeof entry === 'object') {
        const name = String(entry.name ?? entry.category ?? '').trim();
        if (!name) continue;
        const rawSubs = entry.sub_categories ?? entry.subcategories ?? entry.items ?? [];
        const subs = Array.isArray(rawSubs)
          ? rawSubs.map((s) => String(s ?? '').trim()).filter(Boolean)
          : [];
        normalized[name] = [...new Set([...(normalized[name] ?? []), ...subs])];
      }
    }
    return normalized;
  }

  if (typeof rawCategories === 'object') {
    for (const [rawName, rawSubs] of Object.entries(rawCategories)) {
      const name = String(rawName ?? '').trim();
      if (!name) continue;
      if (Array.isArray(rawSubs)) {
        normalized[name] = [...new Set(rawSubs.map((s) => String(s ?? '').trim()).filter(Boolean))];
      } else if (rawSubs && typeof rawSubs === 'object') {
        normalized[name] = Object.keys(rawSubs)
          .map((s) => String(s ?? '').trim())
          .filter(Boolean);
      } else {
        normalized[name] = [];
      }
    }
  }

  return normalized;
}

/**
 * Returns 'Fixed' or 'Variable' for a given category name.
 */
export function budgetGroupFor(category) {
  return FIXED_CATEGORY_NAMES.has(String(category ?? '').trim()) ? 'Fixed' : 'Variable';
}