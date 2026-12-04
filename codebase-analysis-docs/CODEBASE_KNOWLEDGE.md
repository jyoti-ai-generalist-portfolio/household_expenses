# Household Ledger — Codebase Knowledge

> **Snapshot:** 2026-12-04. This document describes the checked-in implementation, not a roadmap. Source paths are relative to the repository root. File anchors use `[[F:path#line-range#hash8]]`; the hash is the first eight characters of SHA-256 over the complete file at this snapshot. Regenerate anchors when source changes.

## 1. High-Level Overview

Household Ledger is a private household-finance web application. Allowlisted Google users record household spending in INR, organize it by category, subcategory, payer, property and payment mode, track recurring commitments, and plan annual budgets from spreadsheet history. It is not a public self-registration product. The database is partitioned by `household_id`; current UI language and data configuration are household-oriented.

| Feature | Business purpose | UI and implementation |
|---|---|---|
| Sign-in and household access | Restrict household data to allowlisted Google accounts and separate member from administrator capabilities. | `components/AppShell.jsx`, `app/auth/callback/route.js`, `lib/authGuard.js`, `authorized_members` |
| Expense ledger | Capture, search, edit and delete categorized transactions; provide the factual base for reports and budgets. | `app/expenses/page.jsx`, `components/ExpenseForm.jsx`, `components/ExpenseList.jsx`, `/api/v1/expenses` |
| Quick add | Reduce repetitive entry by turning a household preset into a dated expense. | `components/QuickAdd.jsx`, `/api/v1/expenses/quick-add`, `quick_add_templates` |
| Expense export | Download filtered, date-bounded ledger data for records or offline analysis. | `app/expenses/page.jsx`, `/api/v1/expenses/export` |
| Recurring mandates | Track subscriptions, EMIs and rentals, estimate monthly commitments, and manually log a charge into the expense ledger. | `app/subscriptions/page.jsx`, `recurring_mandates`, `/api/v1/subscriptions` |
| Budget planning | Turn a historical spreadsheet into an editable annual budget draft and compare saved lines with ledger actuals. | `app/budgets/page.jsx`, `/api/v1/budgets`, `lib/budgetEngine.js` |
| Household settings and member administration | Maintain shared data-entry lists/defaults and control who can access a household and who can administer it. | `app/account/page.jsx`, `/api/v1/settings`, `/api/v1/household/members` |
| Bank reconciliation | Parse pasted or uploaded statement text, let a member classify/link/ignore lines, and explicitly log selected rows as expenses. | `app/reconciliation/ReconciliationClient.jsx`; parsing and queue state are client-only |
| Ledger Assistant | Answer data questions deterministically or use optional external LLMs for open-ended analysis. | `components/chat/*`, `app/api/v1/chat/route.js`, `lib/aiRouter.js` |
| Dashboard and responsive shell | Show household status and provide navigation across all modules on desktop and mobile. | `app/page.jsx`, `components/AppShell.jsx`, `lib/masterData.js` |

### Business loop and module relationships

Expenses are the canonical facts. Quick add, reconciliation and mandate logging all create ordinary rows in `expenses`; budgets and the assistant read those rows. Budgets are independent targets, not imported expenses. Settings supply the lists used to validate future entries. Member/role management controls the allowlist and administrator-only settings operations.

```mermaid
flowchart LR
  G[Google sign-in] --> S[AppShell session gate]
  S --> UI[Next.js feature pages]
  UI --> API[Next.js /api/v1 handlers]
  API --> A[Supabase Auth + allowlist]
  API --> DB[(Supabase Postgres/PostgREST)]
  DB --> RLS[household and admin RLS]
  DB --> UI
  UI -->|statement text; reviewed locally| REC[Reconciliation queue]
  REC -->|explicit log| API
  UI -->|workbook upload| B[In-memory budget draft]
  B -->|user review and save| API
  API -->|open-ended questions only| LLM[Optional external LLM]
```

### Findings

- Implemented feature pages include the assistant and reconciliation; neither is a placeholder.
- There are no scheduled billing jobs, bank-account connections, automatic statement imports, payment execution, webhooks, emails, or background workers.
- Reconciliation parsing/matching decisions are ephemeral client state. Only an explicitly logged expense is persisted.
- The app has a PWA manifest and responsive UI, but no offline data store or service-worker-backed expense persistence.

## 2. Mid-Level Technical Notes

### Stack and repository layout

- **Runtime:** Next.js 15 App Router, React 19, JavaScript/JSX. No TypeScript compiler configuration, ORM, service framework, or generated database types are checked in.
- **Database/auth:** Supabase Auth and Postgres/PostgREST through `@supabase/ssr` and `@supabase/supabase-js`. The migrations create the custom `household_expenses` schema; set both `DB_SCHEMA` (server) and `NEXT_PUBLIC_DB_SCHEMA` (browser) accordingly. The clients otherwise default to `public`.
- **UI:** Route pages live under `app/`; API handlers are colocated under `app/api/v1/`. Shared controls are in `components/ui/index.jsx`; application CSS is in `app/globals.css`, `app/planner.css`, and `app/chat.css`.
- **State:** React local state plus `SessionContext`, `SettingsContext`, and `ChatContext`; no Redux/Zustand/React Query.
- **Validation:** Handwritten `validateExpense` and `validateMandate` plus endpoint-specific checks; no shared schema-validation package.
- **Other dependencies:** `xlsx` for spreadsheet reading and export, `jspdf`/`jspdf-autotable` for PDF, Lucide icons, Playwright for UI tests.
- **Directory map:** `app/` pages/routes; `components/` shared UI/providers; `lib/` auth, validation and domain utilities; `config/` master-data JSON; `supabase/migrations/` schema/RLS history; `tests/` Playwright specs; `.github/workflows/` database verification/deployment.

### Request and data flow

1. `app/layout.jsx` mounts `AppShell` around every route. The shell calls `GET /api/v1/auth/session` and shows loading, Google sign-in, blocked-account, or authenticated navigation states.
2. OAuth starts in the browser through Supabase Google OAuth; `app/auth/callback/route.js` exchanges the callback code for a cookie-backed session and redirects to `/`.
3. Protected API routes use `requireMember()` or `getMemberContext()`. These read the current Supabase user, resolve `user.email.toLowerCase()` against `authorized_members`, and return the member’s `household_id`.
4. Feature handlers explicitly filter/select/update by that household id. Database RLS independently checks household membership; settings writes and allowlist changes additionally require `role='admin'`.
5. Client pages use `fetch('/api/v1/...')`. The server Supabase client in `lib/supabase/server.js` carries Next cookie state; `lib/supabase/client.js` memoizes the browser client.
6. Expense data feeds budget actuals, reconciliation suggestions and assistant responses. There is no separate analytics store or cache.

### Cross-cutting behavior

- **Auth and authorization:** `requireMember()` returns 401 when there is no authenticated email, 403 for an authenticated nonmember, and 500 on allowlist query failure. `requireAdmin()` layers a role check on top. The role and household id come from the allowlist row, not request payloads.
- **RLS:** Core tables use the SQL `is_household_member(household_id)` helper. `authorized_members` uses `current_household_ids()` for reads and `is_household_admin()` for inserts/updates/deletes. `app_settings` is readable by household members but writable only by household admins in the latest migration.
- **Errors/logging:** Routes generally return explicit JSON/status errors. A few routes log provider/insert errors; no general request logger or error middleware exists. Some client loads intentionally retain fallback/empty display state, so UI display alone is not proof that server data loaded.
- **Dates/currency:** Expense dates are date-only ISO strings and validated by UTC round-trip. Mandate schedules use UTC ISO arithmetic, with `todayISO()` anchored to `Asia/Kolkata`. `formatINR()` uses configured currency/locale.
- **Pagination/limits:** Expense list defaults to 25 and clamps requests to 1–100. Assistant expense reads page by 1,000 up to 20,000 rows. Export has no application pagination/row cap; Supabase/PostgREST may impose its own row limit.
- **Caching:** Most data fetches use `cache: 'no-store'`; dynamic API handlers explicitly set `force-dynamic` where needed. No application caching layer is present.
- **Deployment:** `package.json` declares pnpm; `README.md` still gives npm-based setup and refers to a migration filename that is not present. CI checks Supabase migration coverage/types and pushes DB migrations; it does not run Next build or Playwright. Production database migration deployment is workflow-dispatch.

### External integrations and configuration

| Integration | Use | Configuration |
|---|---|---|
| Supabase Auth | Google OAuth and cookie session | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; redirect to `/auth/callback` |
| Supabase PostgREST/Postgres | Data reads/writes, RLS and custom schema | `DB_SCHEMA`, `NEXT_PUBLIC_DB_SCHEMA` |
| Gemini API | Optional first LLM tier | `GEMINI_API_KEY`, `LLM1_MODEL` |
| Groq or OpenRouter (OpenAI-compatible) | Optional alternate/deeper LLM tier | `LLM2_PROVIDER`, `LLM2_API_KEY`, `LLM2_MODEL`, optional `LLM2_BASE_URL` |
| LLM privacy/timeout controls | Per-provider timeout and optional merchant/service-name inclusion in the LLM context | `LLM_TIMEOUT_MS`, `AI_SEND_MERCHANTS` |

LLM keys must remain server-only; none use the `NEXT_PUBLIC_` prefix. `AI_SEND_MERCHANTS` defaults to false. Even with that default, the LLM context includes aggregates keyed by configured property and family-member labels; those labels may themselves identify people/locations. Direct deterministic answers do not call an LLM.

`config/household.config.json` is imported by `lib/masterData.js` as the static fallback and is tracked in this checkout, despite an ignore-pattern entry in `.gitignore`. Its household-specific values are intentionally not reproduced here. The example is `config/household.config.example.json`; do not move real values into shared documentation. `.env.local` is ignored.

## 3. Feature-by-Feature Reference

### 3.1 Authentication, household membership and administration

- The sign-in gate and nav are in `components/AppShell.jsx`; session status is provided by `useSession()`.
- `GET /api/v1/auth/session` returns `{authenticated:true,authorized:true,user:{id,email},member:{display_name,role,household_id}}`; unauthorized responses distinguish unauthenticated 401 from allowlist-denied 403.
- `POST /api/v1/household/members` adds an email (lowercased, regex-validated) to the current household allowlist. It accepts optional display name and `admin`/`member` role; duplicate email is 409.
- `PATCH /api/v1/household/members` changes a member’s role. `DELETE /api/v1/household/members?id=...` removes them. Both are administrator-only, household-scoped and prevent removing/demoting the last admin; self-removal is rejected.
- `GET /api/v1/household/members` is available to any member and returns household rows and `current_user_role`.
- New members are allowlisted only; there is no invite email/registration workflow. They sign in with Google using the allowlisted email.

### 3.2 Expense ledger, presets and export

- `app/expenses/page.jsx` composes `ExpenseForm`, `ExpenseList`, and `QuickAdd`; it owns search/category filters, paging, edit/delete dialogs, export and toast state.
- `GET /api/v1/expenses` supports `limit`, `offset`, `from`, `to`, `category`, `sub_category`, `payment_mode`, `paid_for`, `property_location`, and `q` (merchant/notes). Response: `{expenses,total,limit,offset}`.
- `POST /api/v1/expenses` accepts the expense fields, plus compatibility aliases `date` and `amount`; `DD/MM/YYYY` is normalized to ISO. It validates against settings and writes `source_type:'manual'` and `created_by`.
- `PATCH /api/v1/expenses/:id` validates a complete expense payload and updates only a matching household row. `DELETE` removes the matching row. Missing rows return 404.
- `GET /api/v1/expenses/quick-add` lists active same-household templates ordered by `sort_order`. `POST` takes `{template_id,amount_inr?,expense_date?}`, validates template fields and inserts `source_type:'quick_add'`; a missing/inactive template returns 404.
- `GET /api/v1/expenses/export` requires ISO `from`/`to`, rejects inverted ranges, accepts `format=xlsx|csv|pdf` (default xlsx), plus category and merchant/notes search. CSV/XLSX include property and a total row; PDF’s table omits property. Response is an attachment.
- The database rejects non-positive expense amounts and categories containing `transfer` or `settlement`, independently of client validation.

### 3.3 Household settings

- `app/account/page.jsx` is both the profile/member-admin screen and the editor for categories/subcategories, properties, payment modes, family members, currency and defaults.
- `GET /api/v1/settings` reads the current `household_id`; if there is no override it returns `DEFAULT_SETTINGS` with `is_customized:false`.
- `PUT /api/v1/settings` is admin-only. It trims/deduplicates lists, normalizes category sublists, upserts on `household_id`, records `updated_at` and `updated_by`, and returns `is_customized:true`.
- `DELETE /api/v1/settings` is admin-only and deletes only the current household’s override, causing configured static defaults to be used again.
- `SettingsProvider` loads this endpoint once in `AppShell` and exposes `useSettings()` plus `refreshSettings()`. On network/API failure it silently keeps fallback values.

### 3.4 Recurring mandates

- `app/subscriptions/page.jsx` creates/edits mandates, filters by status/payment mode, displays monthly-equivalent commitment and next due date, and exposes pause/resume/complete/log actions.
- `GET /api/v1/subscriptions` accepts optional `status`, `payment_mode`, `activeOn`, and `q`. It returns `{mandates,summary:{total,active_count,monthly_commitment_inr}}`; each mandate adds `monthly_equivalent` and `next_due`.
- `POST /api/v1/subscriptions` validates a mandate and returns 201; duplicate service name in one household is 409.
- `PATCH /api/v1/subscriptions` accepts `{id,...fields}`, merges changes with the household row and revalidates the full mandate. Transitioning to `Completed` sets `end_date` to today when no explicit end date is provided and the current end is absent/future.
- `POST /api/v1/subscriptions/:id/log` explicitly converts a mandate into an expense (`source_type:'subscription'`). Body includes `expense_date`, optional amount/expense overrides and `force`. Exact same-date/same-merchant match returns 409 unless forced; success returns `{expense}` with 201.
- `auto_capture` is metadata only. There is no scheduler, bank connection or automatic charge capture.
- A separate `GET/PUT /api/v1/subscriptions/:id` file is a copied budget handler, not a mandate item endpoint; it ignores the path id.

### 3.5 Budget planning and actuals

- `app/budgets/page.jsx` shows saved budget vs actual, monthly chart and category/subcategory lines; each line can be edited. The second tab uploads a workbook and holds a reviewable draft before save.
- The page defaults to the next calendar year from October onward, otherwise the current year; this is UI behavior, not a fiscal-year rule.
- `GET /api/v1/budgets?year=YYYY` fetches household budget rows and year expenses, runs `buildBudgetVsActual`, and returns rows/monthly/totals plus `has_budget`.
- `PUT /api/v1/budgets` accepts `{year,rows,replace?}` (max 500). It enforces configured categories/subcategories, unique category/subcategory lines, valid nonnegative annual values, derives monthly budget as annual/12, upserts by household/year/category/subcategory, and deletes omitted year rows when `replace:true`.
- `POST /api/v1/budgets/generate` accepts multipart `file`, `budget_year`, `growth_pct`, optional `baseline_year` and `months_covered`. It reads only the first worksheet, recognizes common date/amount/category headers, estimates a baseline, excludes flagged one-offs and selected statistical outliers, extrapolates partial-year data and applies growth. It returns a draft with warnings and excluded rows; it does not write budgets or expenses.
- `buildBudgetVsActual()` matches exact category/subcategory lines, falls back to a category-only line, and creates actual-only rows for uncategorized budget spend. Its monthly budget series is annual budget divided equally by 12, not a seasonal allocation.
- `budgetGroupFor()` uses a hardcoded category set; current configured category names do not match several of its fixed-name values, so those categories can be labeled `Variable`.

### 3.6 Bank reconciliation

- `app/reconciliation/ReconciliationClient.jsx` accepts CSV/TSV/TXT upload or pasted lines. All parsing, candidate review, status changes, drafts and summaries stay in browser memory; refreshing loses the imported statement and decisions.
- It detects common date/description/withdrawal/deposit columns, parses ISO and day-first dates, recognizes common UPI/IMPS/POS narration shapes, and treats deposits or narration matching transfer/card-settlement keywords as excluded by default.
- For each expense candidate, it offers likely existing ledger rows with an amount difference of at most INR 1; the source expense list is only the latest 100. This is a suggestion, not an automatic match.
- A user can manually link a candidate, mark it ignored, isolate it as a transfer/settlement, or choose category/subcategory and log it. Logging uses the standard expense POST endpoint and persists an ordinary manual expense; no reconciliation record or source identifier is stored.
- Existing-expense links and ignored/isolated states are local-only. There is no bank integration, matching job, duplicate prevention, or reconciliation table.

### 3.7 Ledger Assistant

- The floating widget is mounted by `ChatLauncher` on authenticated routes other than `/assistant`; the full page reuses the same `ChatProvider` state. Conversation is in memory only.
- `POST /api/v1/chat` requires membership, a nonempty message (max 1,000 chars), and sanitizes history to the last six user/assistant messages (max 1,500 chars each). Returns `answer`, `routeUsed`, `modelUsed`, `failover`, and `dataSnapshot` (with additional intent/tier where applicable).
- `classifyQuery()` routes greetings, totals, period filters, breakdowns, top expenses, budget status and active mandates to direct Supabase queries/local aggregation (zero LLM calls). Open-ended questions go to tiered LLM routing.
- `answerQuestion()` scopes expense, budget and mandate queries to `household_id`. It tries the selected provider first, then the alternate configured provider; if none succeeds, it returns a deterministic database overview.
- Gemini is provider 1 when configured; provider 2 defaults to Groq and can be set to OpenRouter/OpenAI-compatible. Default provider timeout is 12s; the API route has `maxDuration=30`.
- The context sent to LLMs contains current/previous year aggregates, current/previous month summaries, budget/mandate summaries and a limited largest-expenses list. Merchants and mandate service names are omitted unless `AI_SEND_MERCHANTS=true`; household property and family-member labels are still included in aggregates.
- The model does not execute mutations or tools. It has only the preassembled data context. `ChatProvider` clears in-flight requests when a user clears the conversation; chat history is not persisted.

### 3.8 Dashboard, navigation and shared UI

- `app/page.jsx` displays current-month spend, year-to-date budget status, latest expenses and reconciliation links.
- `NAV_ITEMS` in `lib/masterData.js` is the canonical list for sidebar, mobile bottom navigation and More menu. Account navigation is added separately in `AppShell`.
- `AppShell` owns the session gate, nav, `SettingsProvider`, `ChatProvider`, and `ChatLauncher`. Shared UI primitives (`Button`, `Card`, `Field`, `Input`, `Textarea`, `Select`, `Badge`, `Alert`, `Skeleton`, `EmptyState`, `Modal`) are exported by `components/ui/index.jsx`.
- `useSession()` is available only within the authenticated shell. `useSettings()` exposes settings, derived `categoryNames`, and `refreshSettings()`. `useChat()` exposes messages, loading, send/clear/open state; it throws if used outside `ChatProvider`.

### API inventory

| Method and path | Behavior |
|---|---|
| `GET /api/v1/auth/session` | Authenticated/allowlist state for `AppShell`. |
| `GET /api/v1/settings` | Household settings or static defaults. |
| `PUT /api/v1/settings` | Admin-only household settings upsert. |
| `DELETE /api/v1/settings` | Admin-only reset to static defaults. |
| `GET /api/v1/household/members` | List current household allowlist members. |
| `POST /api/v1/household/members` | Admin-only allowlist insertion. |
| `PATCH /api/v1/household/members` | Admin-only role update. |
| `DELETE /api/v1/household/members?id=...` | Admin-only allowlist removal. |
| `GET/POST /api/v1/expenses` | List/filter/page expenses; create a manual expense. |
| `PATCH/DELETE /api/v1/expenses/:id` | Update/delete a household expense. |
| `GET/POST /api/v1/expenses/quick-add` | List presets; log one preset as an expense. |
| `GET /api/v1/expenses/export` | CSV, XLSX or PDF attachment for a date range. |
| `GET/PUT /api/v1/budgets` | Read annual actuals; save/upsert/replace budget lines. |
| `POST /api/v1/budgets/generate` | Parse workbook and return an editable budget draft. |
| `GET/POST/PATCH /api/v1/subscriptions` | List/create/update recurring mandates. |
| `POST /api/v1/subscriptions/:id/log` | Explicitly log a mandate charge as an expense. |
| `GET/PUT /api/v1/subscriptions/:id` | **Misrouted copied budget handlers; do not treat as mandate item API.** |
| `POST /api/v1/chat` | Household finance question; deterministic, LLM or fallback answer. |
| `GET /auth/callback` | Exchange Supabase OAuth code and redirect to `/`. |

## 4. Database and Domain Reference

The custom schema is `household_expenses`, exposed in `supabase/config.toml`. There is no `households` table; the allowlist’s `household_id` is the partition key. Migrations are ordered by timestamp. The first migration file with `init_ecommerce` in its name is an empty placeholder; the substantive schema starts in `20261201120914_001_core_expenses.sql`.

### Entities

| Table | Important fields and rules |
|---|---|
| `authorized_members` | `id` UUID PK; `household_id` UUID; globally unique lowercase `email`; nullable `display_name`; `role` check `admin/member`; `created_at`. One email cannot appear in multiple households under the global unique constraint. |
| `expenses` | `id`, `household_id`, `expense_date`, generated `month_num`, `category`, `sub_category`, nullable `merchant`, positive `amount_inr numeric(12,2)`, `payment_mode`, `paid_for`, `property_location`, nullable `notes`, `source_type`, `created_by`, `created_at`. Transfer/settlement category names are rejected. Current source types include `manual`, `quick_add`, `import`, `reconciliation`, `subscription`. |
| `quick_add_templates` | Household-scoped label/category/subcategory/merchant/default amount/payment mode/payer/property, `sort_order`, `is_active`, `created_at`. |
| `app_settings` | **Current primary key is `household_id`**, not legacy `id=1`. Stores JSONB currency/categories/properties/payment modes/family members/defaults plus update metadata. |
| `recurring_mandates` | Household, service name, type (`subscription/emi/rental`), category/subcategory, cycle (`Monthly/Quarterly/Half-Yearly/Annual`), positive amount, payment/payer/property, start/end dates, status (`Active/Paused/Completed`), `auto_capture`, notes and timestamps. Unique `(household_id,service_name)`; end cannot precede start. |
| `budgets` | Household/year/category/subcategory, group, baseline/annual/monthly values, notes and update timestamp. Unique `(household_id,budget_year,category,sub_category)`; year 2000–2100; budget values nonnegative. Empty subcategory means category-level budget line. |

```mermaid
erDiagram
  AUTHORIZED_MEMBERS }o..|| HOUSEHOLD_KEY : household_id
  EXPENSES }o..|| HOUSEHOLD_KEY : household_id
  QUICK_ADD_TEMPLATES }o..|| HOUSEHOLD_KEY : household_id
  APP_SETTINGS ||--|| HOUSEHOLD_KEY : household_id
  RECURRING_MANDATES }o..|| HOUSEHOLD_KEY : household_id
  BUDGETS }o..|| HOUSEHOLD_KEY : household_id
  EXPENSES ||..o AUTH_USERS : created_by
  APP_SETTINGS ||..o AUTH_USERS : updated_by
```

`HOUSEHOLD_KEY` in the diagram is conceptual only; there is no database table or foreign-key constraint by that name. Household equality and auth functions enforce isolation. Expense `created_by` and settings `updated_by` refer to Supabase Auth users.

### RLS policy model

- `authorized_members`: household members can read their household allowlist; admins can insert/update/delete same-household rows.
- `expenses` and `quick_add_templates`: authenticated household members can CRUD only rows with their household id.
- `recurring_mandates` and `budgets`: member-only `FOR ALL` policies using `is_household_member`.
- `app_settings`: members can select their own household settings; only admins can insert, update or delete.
- `current_household_ids()`, `is_household_member(uuid)`, and `is_household_admin(uuid)` are `SECURITY DEFINER` helpers to avoid recursive RLS lookups. `set_updated_at()` is used by mandate/budget triggers.
- SQL RLS does not itself enforce the “at least one admin” rule; the API performs a count-then-write check.

### Domain helpers and contracts

| Export | File | Contract |
|---|---|---|
| `requireMember()` | `lib/authGuard.js` | Async allowlist gate; success `{supabase,user,member,isAdmin}`; failure `{error:NextResponse,...}`. |
| `requireAdmin()` | same | Adds `role === 'admin'` enforcement. |
| `json(data,status=200)` | `lib/routeContext.js` | `NextResponse.json` convenience. |
| `getMemberContext()` / `getAdminContext()` | same | Return `{response}` on auth failure or request context with `householdId`. |
| `getSettings(supabase?,householdId?)` | same | Loads per-household `app_settings`, merges `DEFAULT_SETTINGS`, and falls back to static settings when no row exists. Throws on settings query error. |
| `validateExpense(input,settings?)` | `lib/validateExpense.js` | `{ok,errors,value}`; validates actual calendar date, amount `>0` and `<=100,000,000`, membership in configured category/subcategory/payment/payer/property lists, merchant ≤120 and notes ≤500; normalizes amount to cents and empty merchant/notes to null. |
| `validateMandate(input,settings?)` | `lib/validateMandate.js` | `{ok,value,errors}`; trims and normalizes mandate fields, validates enums, amount and ISO date shape/order. Regex does not reject impossible calendar dates; SQL may reject them. |
| `round2(n)` / `buildBudgetVsActual({budgetRows,expenses,year})` | `lib/budgetEngine.js` | Cent rounding and pure aggregation into rows, 12 monthly totals and annual totals. |
| `fetchYearExpenses(supabase,householdId,year)` | `lib/budgetEngine.server.js` | Server-only date-bounded expense projection; throws on PostgREST error. |
| `normalizeCategories(raw?)` / `budgetGroupFor(category)` | `lib/categoryUtils.js` | Normalize map/list forms; classify as `Fixed` only for a hardcoded exact-name set, otherwise `Variable`. |
| `dueDates(mandate,fromISO,toISO)` | `lib/mandateSchedule.js` | Inclusive recurring schedule dates, max 1,200 iterations, month-end clamp anchored to mandate start day. |
| `isActiveOn(mandate,dateISO)` / `monthlyEquivalent(mandate)` / `nextDue(mandate,fromISO?)` / `todayISO()` | same | Status/date test, cycle-normalized amount, next active date (14-month horizon), and India-local current date. |
| `formatINR(n)` / `getSubCategories(category)` / `NAV_ITEMS` | `lib/masterData.js` | Locale-aware currency formatter, static fallback lookup, canonical navigation list. |
| `resolvePeriod(text,today)` / `classifyQuery(message,settings,today?)` / `answerQuestion(args)` | `lib/aiRouter.js` | Parse common date periods, select deterministic vs LLM intent, and return answer metadata/snapshot. |
| `createClient()` (server/browser) | `lib/supabase/server.js`, `lib/supabase/client.js` | Cookie-bound async server client and memoized browser client respectively. |

## 5. Conventions, Nuances and Things to Know Before Changing Code

### Security and data boundaries

- Every new household data API should call `getMemberContext()` or `requireMember()` before work, take the household id from that result, and include it in every query/write. RLS is defense in depth, not a reason to omit explicit filters.
- Use `getAdminContext()`/`requireAdmin()` for settings or allowlist mutations. UI-only role checks do not authorize a request.
- The custom schema is selected through environment configuration. A client accidentally left on `public` will not see these tables.
- Do not expose service-role keys or LLM API keys in client code. Financial data sent to third-party LLMs should remain minimized and governed by the explicit `AI_SEND_MERCHANTS` behavior.
- `authorized_members.email` is globally unique; current SQL does not model a reusable user with memberships in multiple households.

### Verified migration-era mismatches and behavioral gotchas

1. **Several expense creation/edit paths still query the removed `app_settings.id=1`.** The latest migration replaced that column with `household_id`. `POST /api/v1/expenses`, `PATCH /api/v1/expenses/:id`, `POST /api/v1/expenses/quick-add`, and `POST /api/v1/subscriptions/:id/log` filter settings by `id=1` and ignore the resulting query error. Validation then falls back to static `masterData` lists. After household-specific settings diverge from static lists, valid user selections can fail validation or old fallback selections can be accepted unexpectedly. Use `getSettings(supabase,householdId)` consistently when repairing this.
2. **The dynamic subscription item route is copied from budgets.** `app/api/v1/subscriptions/[id]/route.js` exports budget-shaped GET/PUT handlers and ignores `params.id`. The UI uses collection PATCH and nested `/log`, not this route.
3. **Dashboard spend uses a 25-row sample.** `app/page.jsx` requests only 25 expenses, then computes month spend from that response. Month spend can be understated once more than 25 rows fall in scope. Its budget total prefers the separate budget API totals, but its local fallback uses the same limited list.
4. **Budget generation can preserve unknown categories in the draft, while budget PUT rejects categories not in settings.** Review warnings and map those rows to configured category/subcategory values before saving.
5. **`budgetGroupFor()` category literals do not match several current configured categories.** The helper’s exact fixed set is legacy naming; most modern category names become `Variable`.
6. **Reconciliation has no durable import/session model.** Parsed bank rows, links, ignores and isolation decisions disappear on refresh. Its candidate selector loads only 100 recent expenses and treats an amount within INR 1 as a suggestion, not proof of a match.
7. **Reconciliation’s log endpoint is the ordinary manual expense route.** It does not write a reconciliation source marker or external statement id; avoid treating it as an auditable import pipeline.
8. **Mandates are never auto-captured.** `auto_capture` is not acted upon. Paused mandates can still be logged in the UI/API; only Completed is disabled by the UI. Reactivating a completed mandate does not clear an old `end_date`, so it may not become active/receive a next due date.
9. **Budget replacement is destructive for omitted lines.** `PUT /api/v1/budgets` with `replace:true` deletes existing lines for that household/year not represented in the submitted rows; an empty row array with replace enabled deletes every line for that year.
10. **Upload/export resource limits are not explicit.** Budget generation buffers the upload and workbook in memory and has no application-level upload-size cap. Expense export has no application pagination/row cap; check deployment/PostgREST limits for larger ledgers.
11. **Fallback UI values are not authoritative server data.** `SettingsProvider` silently keeps static defaults on failure; dashboard failure paths can display empty/partial numbers. Preserve explicit errors where correctness matters.
12. **Date handling differs by feature.** Expense validator verifies a real calendar date. Mandate validation checks only the `YYYY-MM-DD` shape and lexical ordering; recurrence helpers parse as UTC. Budget-sheet date parsing also accepts implementation-dependent JS date strings.
13. **Household setting changes do not migrate existing facts.** Removing/renaming a category does not rewrite expenses, mandates or budgets; historical labels can become unavailable in future-entry dropdowns.
14. **Member “last admin” guard is not transactional.** The API counts admins before updating/deleting; simultaneous admin changes can race. RLS verifies the caller is an admin but does not enforce a last-admin invariant.
15. **README/setup drift:** `README.md` refers to `supabase/migrations/001_core_expenses.sql`; actual substantive migrations are timestamped. README uses npm although `package.json` declares pnpm. Reconcile developer instructions before relying on them.
16. **Workflow naming anomaly:** `.github/workflows/staging,yaml` has a comma in the extension and may not be discovered as a GitHub Actions workflow. Verify/rename only as an intentional CI change.
17. **Test scope:** Playwright specs mock APIs. They validate browser behavior/responsiveness but do not validate live Supabase auth, RLS, SQL policy behavior or API integration. CI does not currently run the app build or those specs.

### Extension guidelines

- Keep UI under `app/<feature>/page.jsx`, API resources under `app/api/v1/<resource>/...`, shared controls in `components/`, and reusable domain behavior in `lib/`.
- Reuse `components/ui`, `useSettings()`, `getSettings()`, the existing validators, and the budget/mandate helpers instead of duplicating behavior.
- Add database changes as new timestamped SQL migrations. Include grants, constraints, indexes, update triggers, RLS policy changes and generated-type considerations where relevant.
- Keep category/payer/property/payment choices sourced from household settings. Do not fork master-data lists in a new feature.
- Preserve date-only ISO values for expenses, annual budget as the write-time source of truth, and explicit user confirmation before turning imported/predicted data into ledger facts.
- Keep client components marked `'use client'` when they use state/effects/browser APIs. Maintain existing responsive/accessibility conventions and shared CSS tokens.

## 6. Tests, Build and Operations

| Command/config | Behavior |
|---|---|
| `pnpm dev` | Next.js development server. |
| `pnpm build` / `pnpm start` | Production compile / server. |
| `pnpm test:responsive` | Playwright browser specs using `playwright.config.js`. |
| `tests/responsive.spec.js` | Six viewport classes; shell/nav, dashboard/reconciliation layout, expense form validation/save/delete, touch targets and overflow. APIs are mocked. |
| `tests/chat.spec.js` | Assistant widget at six sizes, direct-query response presentation, Escape dismissal and conversation continuity across navigation; APIs mocked. |
| `.github/workflows/ci.yaml` | Starts local Supabase, strict migration coverage check, generated type diff check, then pushes migrations using configured secrets. No Next build/test step. |
| `.github/workflows/production.yaml` | Manual production migration push. |

`playwright.config.js` runs the application build/server for tests and supplies test Supabase environment placeholders. Local Supabase config exposes `household_expenses` and sets PostgREST’s local maximum rows to 1,000. `Dockerfile.dev` chooses a package manager based on lockfiles; `docker-compose.yml` runs the development web service. No application server-side Python dependency is used; `requirements.txt` is not part of the Next.js runtime.

## 7. Glossary

| Term | Meaning in this repository |
|---|---|
| **Household** | Data partition identified by `household_id`; it is not represented by a separate SQL table. |
| **Allowlist member** | Authenticated Google identity whose normalized email has an `authorized_members` row for a household. |
| **Admin** | Member with `role='admin'`; can change household settings and manage the allowlist. |
| **Expense** | Persisted ledger fact with category, date, amount and household dimensions. |
| **Quick-add template** | Household preset that creates a one-time expense when logged. |
| **Mandate** | Recurring subscription/EMI/rental metadata; not a payment instruction or automatic debit. |
| **Monthly equivalent** | Mandate amount divided by the number of months in its billing cycle. |
| **Budget line** | Annual target for one category/subcategory. Empty subcategory denotes a category-level line. |
| **Budget draft** | Spreadsheet-derived, user-editable proposal that is not saved until explicit submission. |
| **Actual** | Expense sum for a year/category/subcategory computed at read time from the ledger. |
| **Reconciliation candidate** | Locally parsed statement line awaiting a human decision; it is not persisted until logged as an expense. |
| **Direct assistant route** | Deterministic Supabase query/local calculation, with no external LLM call. |

## 8. Assumptions, Open Questions and Phase State

### ASSUMPTIONS

| Assumption | Confidence | Evidence / qualification |
|---|---|---|
| Product is intended for private household use rather than public signup. | High | Google allowlist gate and household-oriented UI/API model. |
| A local Supabase/database configuration must expose `household_expenses`. | High | Migrations create the schema; clients default to `public` without env configuration. |
| Spreadsheet headers may vary but should include recognizable date/amount/category data. | High | Header aliases in budget generator; no formal import schema exists. |
| Reconciliation records are intentionally transient for now. | High | All imported line and decision state is held in React state; no reconciliation table/API exists. |
| LLM use is optional and intended for open-ended analysis; deterministic questions should stay local. | High | `classifyQuery()` and configured-provider fallback in `lib/aiRouter.js`. |

### Open questions

- Should the four stale `app_settings.id=1` reads be migrated to `getSettings()` in a follow-up code change?
- Should reconciliation gain persisted import batches/matching decisions and an audit trail?
- What should `/api/v1/subscriptions/:id` represent: a real item endpoint or should it be removed?
- Should admin last-admin protection be enforced atomically in SQL rather than only with API prechecks?
- What are the intended production limits for budget uploads and expense export rows?
- Is the comma-suffixed staging workflow intended to run in GitHub Actions?
- Should dashboard month-spend calculation request a full month or use an aggregate endpoint?

### STATE BLOCK

```text
INDEX_VERSION: 2026-12-04.1
PHASE_STATUS:
  Phase 1 - repository map and product overview: complete
  Phase 2 - architecture, data flow, integrations and security: complete
  Phase 3 - UI/API/database feature analysis: complete
  Phase 4 - gotchas, operational constraints and privacy nuances: complete
  Phase 5 - function/API/schema reference and glossary: complete
  Phase 6 - assembled master knowledge document: complete
FILE_MAP_SUMMARY: 50 prioritized application, component, library, migration and test files indexed below; supporting configuration/workflow references follow.
OPEN_QUESTIONS: See the list above; most notably the household-settings lookup mismatch and intended subscription item route.
KNOWN_RISKS: Legacy id=1 settings reads; copied subscription route; dashboard 25-row calculation; transient reconciliation; upload/export caps; non-transactional last-admin guard; stale setup/workflow names.
GLOSSARY_DELTA: household_id; allowlist member; mandate; monthly equivalent; budget draft; reconciliation candidate; direct assistant route.
DECISIONS_AND_FINDINGS:
  - Documented implemented behavior and clearly separated transient/local workflows from persisted data.
  - Corrected prior stale claims about admin authorization, household settings, assistant and reconciliation.
  - Did not reproduce household-specific configuration values or modify the user-edited schema-format reference.
NEXT_STEPS:
  - Address the legacy app_settings key mismatch with focused tests.
  - Decide whether reconciliation imports/decisions require persistence.
  - Update README and confirm intended GitHub Actions workflow naming.
```

### FILE INDEX — prioritized 50-file snapshot

`P0` denotes runtime-critical routes/data/security; `P1` denotes core UI/shared/domain behavior; `P2` denotes focused feature UI/support. Hashes are SHA-256 prefixes of full files.

| Priority | Source anchor | Type | Lines | Hash8 | Notes |
|---|---|---|---:|---|---|
| P0 | [[F:app/layout.jsx#1-21#882f0bca]] | UI entry | 21 | `882f0bca` | Root metadata, CSS and shell |
| P0 | [[F:app/page.jsx#1-147#ef40a2f9]] | UI | 147 | `ef40a2f9` | Dashboard |
| P0 | [[F:app/account/page.jsx#1-1275#a350cf49]] | UI | 1275 | `a350cf49` | Settings and member administration |
| P1 | [[F:app/assistant/page.jsx#1-12#a23fc36a]] | UI | 12 | `a23fc36a` | Full-page shared assistant |
| P0 | [[F:app/budgets/page.jsx#1-366#451a352f]] | UI | 366 | `451a352f` | Budget actuals and draft flow |
| P0 | [[F:app/expenses/page.jsx#1-314#5a9c331b]] | UI | 314 | `5a9c331b` | Ledger UI |
| P0 | [[F:app/reconciliation/ReconciliationClient.jsx#1-733#0f774aaf]] | UI | 733 | `0f774aaf` | Client-only statement workflow |
| P1 | [[F:app/reconciliation/page.jsx#1-6#002306eb]] | UI | 6 | `002306eb` | Reconciliation route |
| P0 | [[F:app/subscriptions/page.jsx#1-296#b4a959db]] | UI | 296 | `b4a959db` | Mandate UI |
| P1 | [[F:app/auth/callback/route.js#1-13#c973d53a]] | Auth route | 13 | `c973d53a` | OAuth callback |
| P0 | [[F:app/api/v1/auth/session/route.js#1-23#367c4376]] | API | 23 | `367c4376` | Session gate |
| P0 | [[F:app/api/v1/budgets/generate/route.js#1-345#b1b37d5e]] | API | 345 | `b1b37d5e` | Sheet parser/draft |
| P0 | [[F:app/api/v1/budgets/route.js#1-101#bc61e61a]] | API | 101 | `bc61e61a` | Budget read/write |
| P0 | [[F:app/api/v1/chat/route.js#1-43#ddb62cfe]] | API | 43 | `ddb62cfe` | Assistant endpoint |
| P0 | [[F:app/api/v1/expenses/[id]/route.js#1-41#f322f2bc]] | API | 41 | `f322f2bc` | Expense update/delete |
| P0 | [[F:app/api/v1/expenses/export/route.js#1-203#82d910ed]] | API | 203 | `82d910ed` | CSV/XLSX/PDF export |
| P0 | [[F:app/api/v1/expenses/quick-add/route.js#1-61#8789fde2]] | API | 61 | `8789fde2` | Presets |
| P0 | [[F:app/api/v1/expenses/route.js#1-78#beb49f75]] | API | 78 | `beb49f75` | Expense list/create |
| P0 | [[F:app/api/v1/household/members/route.js#1-191#5373bb12]] | API | 191 | `5373bb12` | Household allowlist CRUD |
| P0 | [[F:app/api/v1/settings/route.js#1-165#31a7c034]] | API | 165 | `31a7c034` | Per-household settings |
| P0 | [[F:app/api/v1/subscriptions/[id]/log/route.js#1-125#32570295]] | API | 125 | `32570295` | Mandate charge logging |
| P0 | [[F:app/api/v1/subscriptions/[id]/route.js#1-95#144486e9]] | API | 95 | `144486e9` | Copied budget handler |
| P0 | [[F:app/api/v1/subscriptions/route.js#1-101#dabe6b80]] | API | 101 | `dabe6b80` | Mandate collection |
| P0 | [[F:components/AppShell.jsx#1-179#e3735d3a]] | Shared UI/auth | 179 | `e3735d3a` | Gate, nav, providers |
| P1 | [[F:components/ExpenseForm.jsx#1-181#9a2f27e5]] | Shared UI | 181 | `9a2f27e5` | Expense editor |
| P1 | [[F:components/ExpenseList.jsx#1-59#11675085]] | Shared UI | 59 | `11675085` | Responsive listing |
| P1 | [[F:components/QuickAdd.jsx#1-58#986de7b6]] | Shared UI | 58 | `986de7b6` | Preset controls |
| P0 | [[F:components/SettingsProvider.jsx#1-55#0fda3457]] | Shared state | 55 | `0fda3457` | Runtime settings context |
| P1 | [[F:components/ui/index.jsx#1-141#9f0dc08e]] | Shared UI | 141 | `9f0dc08e` | Reusable UI primitives |
| P1 | [[F:components/chat/ChatLauncher.jsx#1-80#15a11c0b]] | Shared UI | 80 | `15a11c0b` | Floating assistant |
| P1 | [[F:components/chat/ChatPanel.jsx#1-194#16e0e1e6]] | Shared UI | 194 | `16e0e1e6` | Assistant presentation |
| P1 | [[F:components/chat/ChatProvider.jsx#1-81#f8d513be]] | Shared state | 81 | `f8d513be` | In-memory conversation |
| P0 | [[F:lib/aiRouter.js#1-880#1540a96a]] | Domain/integration | 880 | `1540a96a` | Deterministic and LLM routing |
| P0 | [[F:lib/authGuard.js#1-45#d93b007c]] | Auth | 45 | `d93b007c` | Member/admin gates |
| P0 | [[F:lib/budgetEngine.js#1-102#31d58bc7]] | Domain | 102 | `31d58bc7` | Budget aggregation |
| P1 | [[F:lib/budgetEngine.server.js#1-18#55028f6d]] | Domain/server | 18 | `55028f6d` | Year-expense query |
| P1 | [[F:lib/categoryUtils.js#1-62#67b1bd5f]] | Domain | 62 | `67b1bd5f` | Category/group helpers |
| P0 | [[F:lib/mandateSchedule.js#1-58#c2f03d6f]] | Domain | 58 | `c2f03d6f` | Recurrence helpers |
| P0 | [[F:lib/masterData.js#1-69#7d048054]] | Config/domain | 69 | `7d048054` | Fallback master data/nav |
| P0 | [[F:lib/routeContext.js#1-79#cb7902b9]] | API helper | 79 | `cb7902b9` | Auth context/settings |
| P1 | [[F:lib/supabase/client.js#1-17#1d9ee770]] | Integration | 17 | `1d9ee770` | Browser Supabase client |
| P1 | [[F:lib/supabase/server.js#1-25#34e3aa44]] | Integration | 25 | `34e3aa44` | Cookie-bound server client |
| P0 | [[F:lib/validateExpense.js#1-54#86de5996]] | Validation | 54 | `86de5996` | Expense rules |
| P0 | [[F:lib/validateMandate.js#1-82#40d208f4]] | Validation | 82 | `40d208f4` | Mandate rules |
| P0 | [[F:supabase/migrations/20261201120914_001_core_expenses.sql#1-194#634b356b]] | Schema | 194 | `634b356b` | Members, expenses, presets, legacy settings |
| P0 | [[F:supabase/migrations/20261202080123_subscriptions_and_budgets.sql#1-133#17636998]] | Schema | 133 | `17636998` | Mandates, budgets, source constraint |
| P0 | [[F:supabase/migrations/20261203091537_restrict_app_settings_rls.sql#1-23#bb194333]] | Schema/RLS | 23 | `bb194333` | Intermediate settings RLS tightening |
| P0 | [[F:supabase/migrations/20261204085019_household_settings_and_admin_roles.sql#1-126#2d24caec]] | Schema/RLS | 126 | `2d24caec` | Current per-household settings/admin policies |
| P1 | [[F:tests/chat.spec.js#1-43#c76c32ec]] | Browser tests | 43 | `c76c32ec` | Assistant behavior at six sizes |
| P1 | [[F:tests/responsive.spec.js#1-181#28604ec2]] | Browser tests | 181 | `28604ec2` | Responsive screens and expense flow |

### Supporting runtime/configuration references

These are not included in the 50 application-file index above: `package.json` (scripts/dependencies), `pnpm-lock.yaml` (lockfile), `next.config.mjs`, `jsconfig.json` (`@/*` alias), `playwright.config.js`, `.env.example`, `config/household.config.example.json`, `supabase/config.toml`, `Dockerfile.dev`, `docker-compose.yml`, `README.md`, `.github/workflows/ci.yaml`, `.github/workflows/production.yaml`, and `.github/workflows/staging,yaml`. `codebase-analysis-docs/schema markdown format.md` is a user-provided schema-format reference; this master document does not modify or rely on its mutable contents as the current schema source.
