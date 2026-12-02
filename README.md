# Household Ledger — Sub-Prompt 1

## Setup
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in your Supabase URL and anon key.
3. Supabase: run `supabase/migrations/001_core_expenses.sql`, then the one-time setup block at the bottom
   (add your two Google emails in lowercase, then call `seed_quick_add_templates`).
4. Supabase → Authentication → Providers → enable Google. Add `http://localhost:3000/auth/callback`
   (and your production URL + `/auth/callback`) to the redirect URLs.
5. `npm run dev`

## Responsive tests
`npx playwright install chromium webkit firefox` then `npm run test:responsive`.
The spec mocks the API, so it needs no Supabase credentials. It covers 360×800, 390×844, 768×1024,
1024×768, 1366×768 and 1920×1080.

## Extension points for Sub-Prompts 2–4
- `lib/masterData.js` holds master lists and `NAV_ITEMS`; the shell, sidebar, bottom nav and More menu all read it.
- `app/subscriptions|budgets|reconciliation|assistant/page.jsx` are placeholders that use `ModulePlaceholder`; replace the page body only.
- Shared UI lives in `components/ui`; add new CSS to `app/globals.css` using the existing tokens.
- API routes are `app/api/v1/<module>/...` and start with `requireMember()` from `lib/authGuard.js`.
- Add new tables in `002_*.sql`; reuse `is_household_member(household_id)` for RLS.
