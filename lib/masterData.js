import rawConfig from '../config/household.config.json';

// Fallback structure ensures the app won't crash if a section is omitted in config
const FALLBACK = {
  currency: { code: 'INR', symbol: '₹', locale: 'en-IN' },
  categories: { General: ['Miscellaneous'] },
  properties: ['General'],
  paymentModes: ['Cash', 'UPI', 'Bank Transfer'],
  familyMembers: ['Household / Common'],
  defaults: {
    payment_mode: 'Cash',
    paid_for: 'Household / Common',
    property_location: 'General',
  },
};

export const CURRENCY = rawConfig.currency ?? FALLBACK.currency;
export const CATEGORIES = rawConfig.categories ?? FALLBACK.categories;
export const CATEGORY_NAMES = Object.keys(CATEGORIES);

export const PROPERTIES = rawConfig.properties ?? FALLBACK.properties;
export const PAYMENT_MODES = rawConfig.paymentModes ?? FALLBACK.paymentModes;
export const FAMILY_MEMBERS = rawConfig.familyMembers ?? FALLBACK.familyMembers;

// Allows overriding defaults via .env.local while falling back to household.config.json
export const DEFAULTS = {
  payment_mode:
    process.env.NEXT_PUBLIC_DEFAULT_PAYMENT_MODE ||
    rawConfig.defaults?.payment_mode ||
    PAYMENT_MODES[0],
  paid_for:
    process.env.NEXT_PUBLIC_DEFAULT_PAID_FOR ||
    rawConfig.defaults?.paid_for ||
    FAMILY_MEMBERS[0],
  property_location:
    process.env.NEXT_PUBLIC_DEFAULT_PROPERTY ||
    rawConfig.defaults?.property_location ||
    PROPERTIES[0],
};

// Canonical default settings object derived from config/household.config.json
export const DEFAULT_SETTINGS = {
  currency: CURRENCY,
  categories: CATEGORIES,
  properties: PROPERTIES,
  payment_modes: PAYMENT_MODES,
  family_members: FAMILY_MEMBERS,
  defaults: DEFAULTS,
};

export const getSubCategories = (category) => CATEGORIES[category] ?? [];

export const formatINR = (n) =>
  new Intl.NumberFormat(CURRENCY.locale, {
    style: 'currency',
    currency: CURRENCY.code,
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
  }).format(Number(n) || 0);

// Navigation contract shared by sidebar, bottom nav and More drawer
export const NAV_ITEMS = [
  { key: 'dashboard', label: 'Dashboard', href: '/', icon: 'LayoutDashboard', mobile: 'bottom' },
  { key: 'expenses', label: 'Daily Expenses', href: '/expenses', icon: 'Receipt', mobile: 'bottom' },
  { key: 'subscriptions', label: 'Subscriptions & EMIs', short: 'Subscriptions', href: '/subscriptions', icon: 'Repeat', mobile: 'more' },
  { key: 'budgets', label: 'Budget Planner', href: '/budgets', icon: 'PiggyBank', mobile: 'more' },
  { key: 'reconciliation', label: 'Bank Reconciliation', short: 'Reconciliation', href: '/reconciliation', icon: 'Landmark', mobile: 'more' },
  { key: 'yearly-upload', label: 'Yearly Expense Upload (One time)', short: 'Yearly Upload', href: '/expenses/yearly-upload', icon: 'Upload', mobile: 'more', adminOnly: true },
  { key: 'assistant', label: 'AI Assistant', href: '/assistant', icon: 'Sparkles', mobile: 'bottom' },
  { key: 'help', label: 'Help', href: '/help', icon: 'HelpCircle', mobile: 'bottom' },
];
