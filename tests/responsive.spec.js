//tests/responsive.spec.js
import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { name: 'android-360', width: 360, height: 800, layout: 'mobile' },
  { name: 'iphone-390', width: 390, height: 844, layout: 'mobile' },
  { name: 'tablet-768', width: 768, height: 1024, layout: 'tablet' },
  { name: 'laptop-1024', width: 1024, height: 768, layout: 'desktop' },
  { name: 'desktop-1366', width: 1366, height: 768, layout: 'desktop' },
  { name: 'desktop-1920', width: 1920, height: 1080, layout: 'desktop' },
];

const MEMBER = {
  authenticated: true,
  authorized: true,
  user: { id: 'u1', email: 'jyoti@example.com' },
  member: { display_name: 'Jyoti', role: 'admin', household_id: 'h1' },
};
const EXPENSE = {
  id: 'e1',
  expense_date: '2026-12-02',
  category: 'Groceries & Daily Needs',
  sub_category: 'Supermarket & Kirana',
  merchant: 'Tulsi, Grofersgrocery with a deliberately long merchant name to test wrapping',
  amount_inr: 868,
  payment_mode: 'Jyoti - Gpay',
  paid_for: 'Household / Common',
  property_location: 'Bangalore/J402BMP',
  notes: null,
  source_type: 'manual',
};
const TEMPLATES = ['Groceries', 'Auto / cab', 'Dining out', 'Dhobi', 'Medicines', 'Maid', 'Milk recharge', 'Car cleaner'].map(
  (label, i) => ({
    id: `t${i}`,
    label,
    sub_category: 'x',
    payment_mode: 'Jyoti - Gpay',
    default_amount_inr: i % 2 ? 500 : null,
  })
);

async function mockApi(page, { session = MEMBER, status = 200 } = {}) {
  const saved = [];
  await page.route('**/api/v1/auth/session', (r) => r.fulfill({ status, json: session }));
  await page.route('**/api/v1/expenses/quick-add', (r) => r.fulfill({ json: { templates: TEMPLATES } }));
  await page.route('**/api/v1/expenses?**', (r) => r.fulfill({ json: { expenses: [EXPENSE, ...saved], total: 1 + saved.length } }));
  await page.route('**/api/v1/budgets?**', (r) =>
    r.fulfill({
      json: {
        year: 2026,
        has_budget: true,
        rows: [],
        totals: { annual_budget_inr: 1200000, actual_inr: 868, remaining_inr: 1199132, utilization_pct: 0.07 },
      },
    })
  );
  await page.route('**/api/v1/expenses', async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const body = r.request().postDataJSON();
    if (!body.category) {
      return r.fulfill({ status: 422, json: { error: 'Fix the highlighted fields.', fields: { category: 'Choose a category.' } } });
    }
    saved.push({ ...EXPENSE, id: 'new', merchant: body.merchant, amount_inr: body.amount_inr });
    return r.fulfill({ status: 201, json: { expense: saved[0] } });
  });
}

const noHorizontalOverflow = async (page) => {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
};

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('dashboard KPIs and reconciliation layout without horizontal overflow', async ({ page }) => {
      await mockApi(page);
      await page.goto('/');
      await expect(page.getByRole('heading', { name: /Hello, Jyoti/ })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Household KPI analytics' })).toBeVisible();
      await noHorizontalOverflow(page);

      await page.goto('/reconciliation');
      await expect(page.getByRole('heading', { name: 'Bank reconciliation' })).toBeVisible();
      await page.getByRole('button', { name: 'Load sample lines' }).click();
      await expect(page.getByText(/Transfer \/ Settlement \(Excluded\)/).first()).toBeVisible();
      await noHorizontalOverflow(page);
    });

    test('expenses screen layout, navigation and overflow', async ({ page }) => {
      await mockApi(page);
      await page.goto('/expenses');
      await expect(page.getByRole('heading', { name: 'Daily expenses' })).toBeVisible();
      await noHorizontalOverflow(page);

      const sidebar = page.locator('aside.sidebar');
      const bottom = page.locator('nav.bottomnav');
      if (vp.layout === 'mobile') {
        await expect(bottom).toBeVisible();
        await expect(sidebar).toBeHidden();
        await expect(page.locator('ul.exp-cards')).toBeVisible();
        await expect(page.locator('.table-wrap')).toBeHidden();
        await page.getByRole('button', { name: 'More' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByRole('link', { name: 'Budget Planner' })).toBeVisible();
        const box = await dialog.boundingBox();
        expect(box.width).toBeLessThanOrEqual(vp.width);
        expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
        await page.keyboard.press('Escape');
      } else {
        await expect(sidebar).toBeVisible();
        await expect(bottom).toBeHidden();
        await expect(page.locator('.table-wrap')).toBeVisible();
        await expect(page.locator('ul.exp-cards')).toBeHidden();
        const w = (await sidebar.boundingBox()).width;
        vp.layout === 'tablet' ? expect(w).toBeLessThan(100) : expect(w).toBeGreaterThan(200);
        await expect(page.getByRole('link', { name: 'Daily Expenses' }).first()).toHaveAttribute('aria-current', 'page');
      }
      await expect(page.getByRole('heading', { name: 'New expense' })).toBeVisible();
    });

    test('touch targets are at least 44px', async ({ page }) => {
      await mockApi(page);
      await page.goto('/expenses');
      await page.getByRole('heading', { name: 'New expense' }).waitFor();
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('button, a.nav-link, a.bn-link, select, input:not([type=hidden])')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { n: el.outerHTML.slice(0, 70), w: r.width, h: r.height };
          })
          .filter((x) => x.h < 43.5 || x.w < 43.5)
      );
      expect(small, JSON.stringify(small, null, 1)).toEqual([]);
    });

    test('cascading dropdown, validation keeps input, save succeeds', async ({ page }) => {
      await mockApi(page);
      await page.goto('/expenses');
      const form = page.locator('#exp-form');
      await expect(form.getByLabel('Sub-category')).toBeDisabled();
      await form.getByLabel('Amount (₹)').fill('250');
      await form.getByLabel('Merchant / description').fill('Test shop');
      await form.getByRole('button', { name: 'Save expense' }).click();
      await expect(form.getByText('Choose a category.')).toBeVisible();
      await expect(form.getByLabel('Amount (₹)')).toHaveValue('250');
      await form.getByLabel('Category').selectOption('Housing & Utilities');
      await expect(form.getByLabel('Sub-category')).toBeEnabled();
      await expect(form.getByLabel('Sub-category').locator('option')).toHaveCount(9);
      await form.getByLabel('Sub-category').selectOption('Electricity');
      await form.getByRole('button', { name: 'Save expense' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Saved ₹250' })).toBeVisible();
      await noHorizontalOverflow(page);
    });

    test('delete asks for confirmation', async ({ page }) => {
      await mockApi(page);
      await page.goto('/expenses');
      await page.getByRole('button', { name: /^Delete/ }).first().click();
      await expect(page.getByRole('dialog', { name: 'Delete this expense?' })).toBeVisible();
      await page.getByRole('button', { name: 'Keep it' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  });
}

test('sign-in and unauthorized screens fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mockApi(page, { session: { error: 'Sign in to continue.' }, status: 401 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.unroute('**/api/v1/auth/session');
  await page.route('**/api/v1/auth/session', (r) =>
    r.fulfill({ status: 403, json: { authenticated: true, authorized: false, email: 'stranger@example.com' } })
  );
  await page.reload();
  await expect(page.getByText('This account doesn’t have access')).toBeVisible();
  await noHorizontalOverflow(page);
});