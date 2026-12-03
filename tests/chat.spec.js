// Playwright: floating assistant on every size class. Fully mocked API (like tests/responsive.spec.js).
import { test, expect } from '@playwright/test';

const SIZES = [[360, 800], [390, 844], [768, 1024], [1024, 768], [1366, 768], [1920, 1080]];
const MEMBER = { authenticated: true, authorized: true, user: { id: 'u1', email: 'a@b.com' }, member: { display_name: 'Test', role: 'admin', household_id: 'h1' } };

async function mock(page) {
  await page.route('**/api/v1/auth/session', (r) => r.fulfill({ json: MEMBER }));
  await page.route(/\/api\/v1\/expenses(\?.*)?$/, (r) => r.fulfill({ json: { expenses: [], total: 0, limit: 5, offset: 0 } }));
  await page.route('**/api/v1/chat', (r) => r.fulfill({ json: {
    answer: 'You spent **₹12,000** this month.', routeUsed: 'direct', modelUsed: null, failover: null,
    dataSnapshot: { kpis: [{ label: 'Total spent', value: 12000, type: 'inr' }], tables: [] },
  } }));
}

for (const [w, h] of SIZES) {
  test(`assistant widget works at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await mock(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Open AI assistant' }).click();
    const dialog = page.getByRole('dialog', { name: 'AI assistant' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'How much did I spend this month?' }).click();
    await expect(dialog.getByText('Direct DB Query (0 LLM tokens)')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
}

test('conversation persists when navigating in-app to /assistant', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mock(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open AI assistant' }).click();
  await page.getByRole('button', { name: 'Budget remaining this year' }).click();
  await expect(page.getByText('₹12,000')).toBeVisible();
  await page.getByRole('link', { name: /AI Assistant/i }).first().click(); // client-side nav keeps ChatProvider state
  await expect(page).toHaveURL(/\/assistant/);
  await expect(page.getByText('₹12,000')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open AI assistant' })).toHaveCount(0); // launcher hidden on the full page
});
