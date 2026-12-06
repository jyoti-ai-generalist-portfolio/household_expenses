# Household Ledger - Codebase Knowledge

> Snapshot: 2026-12-06. This document describes the checked-in implementation, not a roadmap. Paths are relative to the repository root. Stable anchors use `[[F:path#line-range#hash8]]`; hashes are SHA-256 prefixes of complete files.

## 1. High-Level Overview

Household Ledger is a private, email-allowlisted household-finance application for recording INR expenses, recurring commitments, annual budgets, statement reconciliation results, and household-specific data lists. It is a bring-your-own-Supabase multi-tenant application: the common Next.js deployment resolves an active household in a Control-Plane Supabase project, then creates a tenant-bound Supabase client for that household's own database and schema.

The primary business loop is:

1. An administrator signs in and is routed to a registered household.
2. Members record facts in `expenses`.
3. Quick add, mandate logging, reconciliation, and manual entry all add or point to the same ledger.
4. Budget planning compares persisted budget lines with ledger actuals.
5. Settings provide household-specific categories and dimensions.
6. The assistant answers direct database questions and optionally sends minimized household aggregates to configured LLM providers.

### Feature catalog

| Feature | Business purpose | Main implementation |
|---|---|---|
| Email-first Google sign-in | Route a registered Google identity to exactly one active household and expose only that household's data | `app/api/auth/start/route.js`, `app/auth/callback/route.js`, `lib/controlPlane.js`, `lib/tenantCookie.js`, `middleware.js` |
| Expense ledger | Persist canonical spending facts, search/filter/edit/delete them, and expose CSV/XLSX/PDF exports | `app/expenses/page.jsx`, `app/api/v1/expenses/route.js`, `app/api/v1/expenses/[id]/route.js`, `app/api/v1/expenses/export/route.js` |
| Quick add | Convert a recurring household preset into an expense with minimal input | `components/QuickAdd.jsx`, `app/api/v1/expenses/quick-add/route.js` |
| Recurring mandates | Track subscriptions, EMIs, and rentals; calculate monthly-equivalent commitments and explicitly log charges | `app/subscriptions/page.jsx`, `app/api/v1/subscriptions/route.js`, `lib/mandateSchedule.js` |
| Annual budgets | Store editable annual category/subcategory targets and compare them with ledger actuals | `app/budgets/page.jsx`, `app/api/v1/budgets/route.js`, `lib/budgetEngine.js` |
| Spreadsheet budget draft | Turn a workbook's history into a reviewable, unsaved proposed budget | `app/api/v1/budgets/generate/route.js` |
| Household settings | Customize category lists, properties, payment modes, payees, defaults, and reset to static defaults | `app/account/page.jsx`, `app/api/v1/settings/route.js`, `components/SettingsProvider.jsx` |
| Household membership | Let admins add/remove/demote allowlisted users in both the tenant database and routing control plane | `app/api/v1/household/members/route.js`, `lib/controlPlane.js` |
| BYO LLM configuration | Let each household configure primary/failover providers and privacy controls | `app/account/page.jsx`, `app/api/v1/settings/llm/route.js`, `lib/controlPlane.js` |
| Bank reconciliation | Parse uploaded/pasted statements locally and let a human log reviewed expense candidates | `app/reconciliation/ReconciliationClient.jsx`, standard expense POST |
| Ledger assistant | Answer routine questions directly from database data or open-ended questions through configured LLM providers | `app/api/v1/chat/route.js`, `lib/aiRouter.js`, `lib/chatUsageLogger.js` |
| Assistant analytics | Expose admin-only metadata/token analytics without storing chat text or PII | `app/api/v1/chat/usage/route.js`, `supabase/migrations/20261204112922_006_ai_chat_usage_analytics.sql` |
| Dashboard/navigation | Summarize recent spend, expose module navigation, and host the account/session shell | `app/page.jsx`, `components/AppShell.jsx`, `lib/masterData.js` |

```mermaid
flowchart LR
  U[Google user] --> S[Email sign-in]
  S --> CP[Control-Plane registry]
  CP --> C[Signed tenant cookie]
  C --> CB[Household callback]
  CB --> A[Authorized tenant member]
  A --> UI[Next.js pages]
  UI --> API[Next.js API routes]
  API --> DB[(Household Supabase)]
  DB --> RLS[Household RLS]
  API --> LLM[Optional household BYO LLM]
  DB --> B[Budgets, assistant, reconciliation suggestions]
```

## 2. Mid-Level Technical Notes

### Stack

- Runtime: Next.js 15 App Router, React 19, JavaScript/JSX, Node.js route handlers.
- Database/auth: Supabase Auth and PostgREST in each household's Supabase project.
- Control plane: A separate Supabase project stores household tenant endpoints, routing by email, status, DB schema, and encrypted household LLM configuration.
- UI: route pages in `app/`; shared controls in `components/ui/index.jsx`; contexts in `components/SettingsProvider.jsx`, `components/chat/ChatProvider.jsx`, and `SessionContext` in `components/AppShell.jsx`.
- State: React local state and contexts only. There is no Redux, React Query, ORM, or shared server cache.
- Spreadsheet/PDF: `xlsx`, `jspdf`, and `jspdf-autotable`.
- Tests: Playwright mocks API responses. No unit-test framework is configured in `package.json`.
- Deployment: pnpm is declared, Vercel cron is configured for Control-Plane keepalive, and GitHub Actions can push Supabase migrations.

### Repository layout

- `app/`: route pages and API handlers.
- `components/`: shell, forms, shared UI, settings/chat contexts.
- `lib/`: auth, tenant routing, Supabase clients, validators, domain helpers, assistant routing.
- `config/`: static fallback household configuration and example configuration.
- `supabase/control-plane/`: Control-Plane registry DDL and seed SQL.
- `supabase/migrations/`: household tenant schema, constraints, triggers, RLS, views and AI usage analytics.
- `tests/`: Playwright browser specs and assistant usage unit-style tests.
- `.github/workflows/`: Supabase migration CI/deploy workflows.

### Tenant resolution and sign-in

The email-first flow differs from a normal statically configured Supabase application:

1. `POST /api/auth/start` validates an email and calls `resolveTenantByEmail()`.
2. `resolveTenantByEmail()` queries `household_member_directory` in the Control-Plane database. The row joins to the active `household_tenants` row.
3. A signed `hl_tenant_ctx` HTTP-only cookie is attached by `lib/tenantCookie.js`.
4. `createTenantRouteClient()` creates Supabase SSR OAuth state for the selected tenant.
5. Google redirects to `/auth/callback`; the callback exchanges the PKCE code through the tenant Supabase client.
6. The callback verifies both Control-Plane directory membership and the tenant's `authorized_members` row.
7. Subsequent route handlers call `requireMember()`, which reads the signed cookie, revalidates the tenant against the control plane, creates a tenant-bound client, and verifies `authorized_members`.

Tenant activity is cached for 60 seconds. Login callback resolution bypasses cache. Suspended or removed households yield `NO_ACTIVE_TENANT`.

### Request and data flow

1. `app/layout.jsx` mounts `AppShell`, so the session gate applies to every route.
2. `AppShell` calls `GET /api/v1/auth/session` and renders loading, sign-in, blocked, or authenticated shell states.
3. Protected route handlers use `getMemberContext()` or `requireMember()` to obtain the tenant Supabase client and member/household id.
4. Route handlers explicitly filter every household table by `member.household_id`.
5. Postgres RLS independently checks `is_household_member(household_id)` or `is_household_admin(household_id)`.
6. Client pages send JSON or multipart requests to the same `/api/v1` namespace and render explicit API errors or local fallback state.

### Architecture diagrams

**Runtime sequence**

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js
  participant CP as Control Plane
  participant T as Tenant Supabase
  B->>N: POST email
  N->>CP: resolve email + household
  CP-->>N: tenant URL/schema
  N-->>B: OAuth redirect + signed tenant cookie
  B->>T: Google OAuth callback
  T-->>N: authenticated user
  N->>CP: verify live tenant/directory
  N->>T: verify authorized_members
  N-->>B: redirect /
```

**Database partitions**

```mermaid
erDiagram
  AUTHORIZED_MEMBERS ||--o{ EXPENSES : household_id
  AUTHORIZED_MEMBERS ||--o{ QUICK_ADD_TEMPLATES : household_id
  AUTHORIZED_MEMBERS ||--o{ RECURRING_MANDATES : household_id
  AUTHORIZED_MEMBERS ||--o{ BUDGETS : household_id
  AUTHORIZED_MEMBERS ||--o| APP_SETTINGS : household_id
  AUTHORIZED_MEMBERS ||--o{ AI_CHAT_USAGE_LOGS : household_id
```

The Control-Plane stores `household_tenants`, `household_member_directory`, `household_llm_configs`, and `control_plane_heartbeat`. Those tables are separate from the tenant database and are protected with RLS/no public policies.

### Cross-cutting conventions

- **Authorization:** UI role checks are UX only. API route checks and RLS enforce access. Every new household route must start with `getMemberContext()`/`requireMember()` and every mutation should include `household_id` from the member context.
- **Admin:** settings and allowlist mutations require `role='admin'`. The same requirement exists in tenant RLS.
- **Control-plane consistency:** member additions/deletes synchronize tenant `authorized_members` with `household_member_directory`. POST rolls back the tenant insert if control-plane synchronization fails.
- **Custom schema:** tenant clients use `tenant.dbSchema`, validated by `isValidSchemaName()`. Default is `household_expenses`.
- **Secrets:** tenant anon keys, Control-Plane keys, encryption secrets, and LLM keys remain server-only. API keys are AES-256-GCM ciphertext in the control plane.
- **Dates:** expense dates are date-only strings. Mandate recurrence uses IST/UTC date helpers. Budget reads use a calendar year.
- **Currency:** static fallback currency is INR from `config/household.config.json`; format and validation use server settings plus static fallback.
- **Caching:** no application data cache exists in feature routes. Tenant metadata is cached 60 seconds. Feature GETs generally use `cache: 'no-store'` or `force-dynamic`.
- **Logging:** routes log selected provider/database failures. Chat usage stores metadata only and no prompt/response text.
- **Concurrency:** API-level last-admin and control-plane synchronization checks are not fully transactional.

### External integrations

| Integration | Purpose | Configuration |
|---|---|---|
| Google OAuth/Supabase Auth | Tenant identity | configured in each tenant Supabase project |
| Control-Plane Supabase | Tenant registry, email routing, encrypted LLM config | `CONTROL_PLANE_SUPABASE_URL`, `CONTROL_PLANE_SUPABASE_SECRET_KEY` or `CONTROL_PLANE_SERVICE_ROLE_KEY`, `TENANT_COOKIE_SECRET`, `LLM_CONFIG_ENCRYPTION_KEY` |
| Gemini | Primary/default BYO LLM provider | household control-plane config |
| Groq/OpenRouter/OpenAI/Anthropic | Primary or failover LLM provider | household control-plane config |
| Vercel Cron | Control-Plane keepalive | `CRON_SECRET` in vercel configuration |

Platform environment LLM fallback is only enabled when `ALLOW_PLATFORM_LLM_FALLBACK=true`. Direct deterministic chat never requires an LLM.

## 3. Feature-by-Feature Reference

### 3.1 Authentication and household routing

- **Business need:** private product access across multiple household Supabase projects.
- **Entry:** `SignIn` in `components/AppShell.jsx`; `/api/auth/start`; `/auth/callback`.
- **Flow:** email -> Control-Plane tenant lookup -> tenant OAuth -> double allowlist verification -> signed tenant context.
- **Session:** `GET /api/v1/auth/session` returns user/member/household metadata or 401/403.
- **Logout:** `app/api/auth/logout/route.js` signs out from the tenant and clears the tenant cookie.
- **Edge:** a valid Google account is blocked if it is absent from either the control-plane directory or tenant allowlist.

### 3.2 Expense ledger

- **Entry:** `app/expenses/page.jsx`; `ExpenseForm`, `ExpenseList`, `QuickAdd`.
- **GET:** `app/api/v1/expenses/route.js` supports `limit`, `offset`, date range, category, subcategory, payment mode, payer, property, and merchant/notes search. Limits are 1-100; default 25.
- **POST:** validates with `validateExpense`, normalizes DD/MM/YYYY dates, writes `source_type='manual'`, and attaches `created_by`.
- **PATCH/DELETE:** household-scoped `/api/v1/expenses/[id]`; missing rows return 404.
- **Database:** `expenses` stores household id, date, category/subcategory, merchant, amount, payment mode, payer, property, notes, source, creator and timestamp.
- **Constraints:** amount must be positive and schema source_type is constrained. Category names containing `transfer` or `settlement` are rejected by SQL.
- **Interactions:** reconciliation and mandate logging call the ordinary expense POST semantics conceptually, even though reconciliation primarily posts manually from the browser.

### 3.3 Quick add

- `GET /api/v1/expenses/quick-add` lists active household templates ordered by `sort_order`.
- `POST` accepts `template_id`, optional amount/date, resolves the household template, validates it as an expense, and inserts `source_type='quick_add'`.
- `quick_add_templates` is not an expense and no separate batch/preset mutation UI is implemented in the routes.

### 3.4 Recurring mandates

- **GET:** `app/api/v1/subscriptions/route.js` filters status/payment mode and optionally active-on date; decorates each row with `monthly_equivalent` and `next_due`.
- **POST/PATCH:** validates via `validateMandate`; service name is unique per household.
- **Completion:** PATCH to `Completed` sets end date to today if no explicit end date is supplied and existing end date is absent/future.
- **Logging:** `/api/v1/subscriptions/[id]/log` creates an ordinary expense with `source_type='subscription'`, duplicate same-date/merchant guard unless `force=true`.
- **No automation:** `auto_capture` is metadata only. There is no scheduler or bank debit.

### 3.5 Budgets

- **Read:** `/api/v1/budgets?year=YYYY` loads household budget rows and all year expenses, then calls `buildBudgetVsActual()`.
- **Write:** PUT validates settings, line uniqueness, annual amount range, and subcategory membership. `replace=true` deletes omitted year lines.
- **Actual matching:** exact category/subcategory first, category-only fallback, and actual-only rows for uncategorized spending.
- **Monthly values:** annual budget is divided equally by 12. It is not seasonally allocated.
- **Workbook:** `/api/v1/budgets/generate` reads the first worksheet, recognizes common date/amount/category headers, excludes one-offs/statistical outliers, extrapolates partial years, applies growth, and returns a draft only.

### 3.6 Household settings and administration

- `GET /api/v1/settings` reads the `household_id` override and merges static defaults.
- `PUT /api/v1/settings` is admin-only and upserts one settings row keyed by `household_id`.
- `DELETE` deletes that override and restores static config fallback.
- `SettingsProvider` loads settings once and exposes `useSettings(refreshSettings)`. Failure is handled as fallback static values.
- `GET/PATCH/POST/DELETE /api/v1/household/members` provide allowlist administration. POST/PATCH/DELETE require admin. PATCH and DELETE prevent deletion/demotion of the last admin and DELETE rejects self-removal.

### 3.7 Bank reconciliation

- `app/reconciliation/ReconciliationClient.jsx` owns all uploaded/pasted statement parsing and candidate state.
- Parsing supports CSV/TSV/TXT, date/description/withdrawal/deposit columns, UPI/IMPS/POS narration, and transfer/settlement exclusion.
- Candidate review is browser-only and uses at most the latest 100 expenses for a loose amount/date suggestion.
- Logging an expense calls the standard expense POST route. No reconciliation table/import id/matching decision is persisted.
- Refresh loses all parsed lines and decisions.

### 3.8 Ledger assistant

- `POST /api/v1/chat` validates message length/history and calls `answerQuestion()`.
- `classifyQuery()` and direct answer functions use no LLM for greetings, totals, periods, breakdowns, top expenses, budget status, and mandate summaries.
- Open-ended questions call the household resolved provider tier. Failed tier 1 can fall through to tier 2, otherwise a deterministic database overview is returned.
- Chat route logs metadata-only usage for direct, LLM, fallback, and failed attempts.
- `ChatProvider` and `ChatPanel` hold conversation only in React state; no server conversation history is stored.
- Admin-only `/api/v1/chat/usage` reads logs and returns JSON/CSV aggregates with 25,000-row and 1,000-row page limits.

### 3.9 Dashboard and navigation

- `app/page.jsx` reads recent expenses and budget status.
- `NAV_ITEMS` in `lib/masterData.js` is shared by sidebar, bottom navigation and More menu.
- `AppShell` adds account navigation separately and mounts settings/chat providers for all authenticated routes.

## 4. Database and API Reference

### Tenant schema core

#### `authorized_members`

- `id`, `household_id`, `email`, `display_name`, `role`, `created_at`.
- Household allowlist and source of household id/member role.
- Unique email and role constraint (`admin|member`).

#### `expenses`

- `id`, `household_id`, `expense_date`, `month_num`, `category`, `sub_category`, `merchant`, `amount_inr`, `payment_mode`, `paid_for`, `property_location`, `notes`, `source_type`, `created_by`, `created_at`.
- Source values: `manual`, `quick_add`, `import`, `reconciliation`, `subscription`.
- Indexes support household/date, category and month queries.

#### `quick_add_templates`

- `id`, `household_id`, `label`, category/subcategory, merchant, default amount, payment/payer/property, sort order and active flag.

#### `recurring_mandates`

- `id`, household id, service name/type, category/subcategory, billing cycle, amount, payment/payer/property, start/end dates, status, auto-capture flag and notes.
- Unique `(household_id, service_name)`.

#### `budgets`

- `id`, household id, year, category, subcategory, budget group, baseline, annual budget, monthly budget and notes.
- Unique `(household_id,budget_year,category,sub_category)`.

#### `app_settings`

- `household_id` primary key, currency JSON, categories JSON, properties JSON, payment modes JSON, family members JSON, defaults JSON, update metadata.

#### `ai_chat_usage_logs`

- UUID chat/request/attempt identifiers, household/member/user ids, route/source/status, provider/model, fallback/failure fields, token counts, latency and timestamp.
- No prompt, response, merchant, email or note text.

### Control-Plane schema

- `household_tenants`: household id/name/admin, Supabase URL/anon key, DB schema and active/suspended status.
- `household_member_directory`: one household per normalized email plus role.
- `household_llm_configs`: encrypted tier-1/tier-2 provider credentials and privacy/timeout settings.
- `control_plane_heartbeat`: one-row keepalive state.

### API index

| Method and route | Behavior |
|---|---|
| `POST /api/auth/start` | Resolve email to tenant and start Google OAuth |
| `GET /auth/callback` | Exchange OAuth code and verify both allowlists |
| `POST /api/auth/logout` | Sign out tenant Supabase and clear tenant cookie |
| `GET /api/v1/auth/session` | Return session/member state |
| `GET/POST /api/v1/expenses` | Search/create ledger expenses |
| `PATCH/DELETE /api/v1/expenses/[id]` | Update/delete one household expense |
| `GET/POST /api/v1/expenses/quick-add` | List/log quick templates |
| `GET /api/v1/expenses/export` | CSV/XLSX/PDF filtered export |
| `GET/POST/PATCH /api/v1/subscriptions` | List/create/update mandates |
| `POST /api/v1/subscriptions/[id]/log` | Log mandate as expense |
| `GET/PUT /api/v1/budgets` | Read actual-vs-budget/save budget lines |
| `POST /api/v1/budgets/generate` | Generate reviewable spreadsheet draft |
| `GET/PUT/DELETE /api/v1/settings` | Read/update/reset household settings |
| `GET/PUT /api/v1/settings/llm` | Read masked/update encrypted household LLM settings |
| `GET/POST/PATCH/DELETE /api/v1/household/members` | Household allowlist administration |
| `POST /api/v1/chat` | Direct or LLM assistant answer |
| `GET /api/v1/chat/usage` | Admin AI usage analytics JSON/CSV |
| `GET /api/cron/keepalive` | Bearer-authenticated Control-Plane heartbeat |

### Core helper contracts

| Export | File | Contract |
|---|---|---|
| `requireMember()` | `lib/authGuard.js` | Tenant-bound member gate; success includes `supabase, tenant, user, member, isAdmin`; failure includes a `NextResponse` |
| `requireAdmin()` | `lib/authGuard.js` | Member gate plus `role === 'admin'` |
| `getMemberContext()` | `lib/routeContext.js` | API convenience; success includes `householdId` |
| `getAdminContext()` | `lib/routeContext.js` | Admin convenience |
| `getSettings(supabase, householdId)` | `lib/routeContext.js` | Household override merged with static fallback |
| `validateExpense(input, settings)` | `lib/validateExpense.js` | Validates date/amount/category/subcategory/payer/property/payment/length |
| `validateMandate(input, settings)` | `lib/validateMandate.js` | Validates mandate fields, enums, amount and date shape |
| `buildBudgetVsActual(...)` | `lib/budgetEngine.js` | Pure budget/actual aggregation |
| `dueDates/isActiveOn/monthlyEquivalent/nextDue/todayISO` | `lib/mandateSchedule.js` | Mandate recurrence calculations |
| `resolveHouseholdLlmConfig(householdId)` | `lib/llmConfigResolver.js` | BYO config or explicitly allowed platform fallback |
| `answerQuestion(...)` | `lib/aiRouter.js` | Classifies and answers direct or LLM questions |
| `recordChatUsage/aggregateAiUsage/buildUsageCsv` | `lib/chatUsageLogger.js` | Metadata-only analytics |
| `createTenantServerClient()` | `lib/supabase/tenantServer.js` | Resolves active tenant and creates SSR tenant client |

## 5. Things to Know Before Changing Code

### Verified gotchas

1. **Legacy `id=1` settings reads remain.** `POST/PATCH expenses`, quick-add, mandate log, and an expense route still query `app_settings.eq('id',1)`. The current migration removed `id` and made `household_id` the primary key. These reads can fail or return no row and silently fall back to static settings. Use `getSettings(supabase, householdId)`, not `id=1`, for any repair.
2. **The dynamic subscription item route is not a mandate endpoint.** `app/api/v1/subscriptions/[id]/route.js` exports budget-shaped handlers copied from the budgets route and ignores `params.id`. It is not used by the main subscription collection UI.
3. **Tenant and tenant allowlist can disagree.** Login requires both control-plane directory membership and tenant `authorized_members`. Member mutations synchronize, but PATCH currently logs control-plane sync failure and does not roll back; POST explicitly rolls back tenant insertion.
4. **Member email is unique globally in the control plane and tenant allowlist.** An email cannot belong to multiple households in the directory.
5. **Last-admin protection is application-level and race-prone.** PATCH/DELETE count admins before acting; RLS does not enforce a “never remove final admin” invariant.
6. **Dashboard month totals can be incomplete.** The dashboard may request 25 rows, so a month containing more than 25 records may be undercounted by local summation.
7. **Reconciliation is ephemeral.** All parsed state, links, ignore decisions and isolation choices live in React; no import or source id is stored. The log action creates a normal `expenses` row.
8. **Reconciliation candidate matching is weak.** It loads 100 recent expenses and treats an amount difference of up to INR 1 as a suggestion. It does not prove duplicate identity.
9. **Mandates are never auto-captured.** `auto_capture` has no scheduler/worker effect.
10. **Completed mandates can retain stale end dates.** Reactivating a completed mandate does not automatically clear `end_date`, which can make the mandate inactive or change next due behavior.
11. **Budget replacement is destructive.** `replace=true` deletes all household/year budget lines omitted from `rows`; an empty array deletes every line for that year.
12. **Unknown budget categories can fail save.** Workbook drafts may preserve categories outside household settings, but the PUT route rejects subcategories and can leave unknown category handling inconsistent.
13. **Budget annual vs monthly.** `annual_budget_inr` is source of truth and is divided evenly to 12. The UI should not add seasonal monthly allocations behind the route.
14. **Settings changes do not migrate historical facts.** Renaming/removing categories does not rewrite old expenses, mandates or budgets.
15. **LLM context privacy is configurable.** Merchant/service names are omitted unless `AI_SEND_MERCHANTS=true`; property and family labels are still sent in aggregates. Do not add raw PII or prompt text to usage logs.
16. **Chat conversation is transient.** Only usage metadata persists; browser state can be lost on refresh/navigation behavior.
17. **Upload/export limits.** Workbook uploads are buffered without an application-level size cap. Export can return a large unpaginated result; rely on no hidden assumptions about deployment limits.
18. **Static defaults can mask server failures.** `SettingsProvider` retains static fallback values on GET failure, and chat settings fallback is explicit. UI success alone is not a server-data guarantee.
19. **Assistant usage read is max-bounded.** The usage route stops at 25,000 rows and 1,000 rows per page.
20. **README/setup drift.** README may not match current migration names or tenant setup. The developer instructions still need reconciliation with Control-Plane setup.
21. **Test scope is primarily mocked UI.** Playwright specs mock APIs and do not prove live Supabase auth/RLS or Control-Plane routing.
22. **Migration-era SQL may contain legacy seed content.** The core migration originally seeded `app_settings.id=1`; that migration history has been transformed by later migrations and must be read as ordered migration history, not independent setup.

### Extension guidelines

- Reuse `getMemberContext`, `getAdminContext`, `getSettings`, `validateExpense`, `validateMandate`, budget and mandate helpers.
- Put UI in `app/<feature>/page.jsx`, APIs in `app/api/v1/<resource>/...`, and shared domain logic in `lib/`.
- In every household API, include tenant and household checks; do not rely on RLS alone.
- Add new tenant SQL as timestamped migrations with grants, indexes, constraints, triggers and RLS.
- Keep source of truth explicit: expenses persist facts, budgets persist targets, mandates persist schedules, reconciliation stays transient unless a durable model is intentionally added.
- Mark browser-only state components `'use client'`.
- Preserve date-only ISO strings and avoid unsafe raw request identifiers.

## 6. Tests, Build and Operations

| Command/config | Purpose |
|---|---|
| `pnpm dev` | Next development server |
| `pnpm build` / `pnpm start` | Next build and production server |
| `pnpm test:responsive` | Playwright responsive suite |
| `tests/responsive.spec.js` | Six viewport classes, shell/layout, expense validation/save/delete and overflow |
| `tests/chat.spec.js` | Mocked assistant widget/panel behavior and navigation continuity |
| `tests/chatUsage.test.mjs` | Assistant usage/CSV aggregation tests |
| `playwright.config.js` | Browser and placeholder test environment configuration |
| `.github/workflows/ci.yaml` | Start local Supabase, strict migration coverage, generated types, then push migrations |
| `vercel.json` | Vercel cron keepalive schedule |

No package script currently runs a Next build or Playwright suite in GitHub Actions CI. CI checks migrations and deployment, not application behavior.

## 7. Glossary

| Term | Meaning |
|---|---|
| Control-Plane | Separate Supabase database that routes emails to tenant Supabase projects and holds tenant/LLM configuration |
| Household tenant | One registered Supabase project plus DB schema identified by `household_id` |
| Tenant cookie | Signed, HTTP-only seven-day routing cookie holding the selected household id |
| Allowlist member | Email present in both Control-Plane directory and tenant `authorized_members` |
| Admin | Household member with `role='admin'` |
| Expense | Canonical persisted spending fact |
| Mandate | Recurring metadata for subscription/EMI/rental |
| Monthly equivalent | Mandate amount normalized to one monthly value according to billing cycle |
| Budget line | Annual category/subcategory target |
| Actual | Expense sum aggregated from the ledger |
| Direct assistant route | Deterministic database/aggregation answer with no LLM call |
| Reconciliation candidate | Transient parsed statement line awaiting human review |

## 8. Assumptions, Open Questions and State

### Assumptions

| Assumption | Confidence | Evidence |
|---|---|---|
| The product is private and household-scoped | High | Email-first OAuth, control-plane routing and RLS |
| Tenant Supabase projects use custom `household_expenses` or a valid configured schema | High | tenant schema validation and migration DDL |
| Household business lists are static fallback plus optional DB override | High | `masterData.js`, `getSettings`, settings route |
| Reconciliation is intentionally manual/transient | High | browser-only React state and no reconciliation table |
| Mandates do not execute payments | High | no scheduler/job/bank integration; UI only logs expenses |

### Open questions

- Should legacy `id=1` settings reads be replaced across all expense/mandate routes?
- Should reconciliation imports and decisions become durable audit records?
- Should the subscription `[id]` route become a real mandate endpoint or be removed?
- Should final-admin protection be enforced atomically in SQL or a database function?
- Should Control-Plane member PATCH roll back tenant role update when routing sync fails?
- Should dashboard month spend use a server aggregate instead of a 25-row sample?
- How large can budget workbooks and exports safely be in production?
- Should README and deployment docs be rewritten for Control-Plane setup and current migration names?

### STATE BLOCK

```text
INDEX_VERSION: 2026-12-06.1
PHASE_STATUS:
  Phase 1 - repository map and product overview: complete
  Phase 2 - tenant/control-plane architecture: complete
  Phase 3 - feature/API/database analysis: complete
  Phase 4 - nuances, gotchas and risk review: complete
  Phase 5 - technical reference/glossary: complete
  Phase 6 - master knowledge assembly: complete
FILE_MAP_SUMMARY: Runtime entry, auth, tenant resolution, expense/budget/subscription APIs, chat/usage, settings and migrations indexed.
OPEN_QUESTIONS: Legacy id=1 reads; reconciliation durability; copied subscription route; transactional admin guarantees; dashboard aggregation; upload/export limits.
KNOWN_RISKS: Legacy settings reads; control-plane/tenant sync consistency; RLS plus API authorization; destructive budget replacement; ephemeral reconciliation; no mandate automation; limited tests.
GLOSSARY_DELTA: Control-Plane; tenant cookie; household tenant; direct assistant route; reconciliation candidate.
DECISIONS_AND_FINDINGS:
  - Updated the stale snapshot to reflect dynamic BYO tenant routing and control-plane architecture.
  - Documented persistent versus transient workflows.
  - Kept household-specific configuration values out of the master document.
  - Preserved prior features and added AI usage, LLM BYO settings and keepalive behavior.
NEXT_STEPS:
  - Replace stale app_settings id=1 reads and add focused tests.
  - Decide reconciliation persistence and subscription item route semantics.
  - Add live RLS and tenant-routing integration coverage.
  - Update setup/deployment documentation for the control-plane flow.
```

### Prioritized file index

| Priority | Source anchor | Lines | Hash8 | Notes |
|---|---|---:|---|---|
| P0 | [[F:app/layout.jsx#1-24#0af35475]] | 24 | `0af35475` | Root layout and AppShell |
| P0 | [[F:components/AppShell.jsx#1-327#9b02859b]] | 327 | `9b02859b` | Session gate/navigation/providers |
| P0 | [[F:middleware.js#1-81#33bcd4a4]] | 81 | `33bcd4a4` | Edge tenant cookie/auth refresh |
| P0 | [[F:lib/controlPlane.js#1-281#a96d8d91]] | 281 | `a96d8d91` | Tenant/member/LLM control plane |
| P0 | [[F:lib/authGuard.js#1-77#dc227f5f]] | 77 | `dc227f5f` | Member/admin route gates |
| P0 | [[F:lib/supabase/tenantServer.js#1-84#8a4a381e]] | 84 | `8a4a381e` | Dynamic tenant Supabase clients |
| P0 | [[F:lib/routeContext.js#1-79#cb7902b9]] | 79 | `cb7902b9` | Member/admin/settings context helpers |
| P0 | [[F:app/api/auth/start/route.js#1-64#146c5983]] | 64 | `146c5983` | Email to tenant OAuth |
| P0 | [[F:app/auth/callback/route.js#1-52#c2f8849e]] | 52 | `c2f8849e` | OAuth exchange/double allowlist check |
| P0 | [[F:app/api/v1/auth/session/route.js#1-42#5e833978]] | 42 | `5e833978` | Session/member response |
| P0 | [[F:app/api/v1/expenses/route.js#1-78#beb49f75]] | 78 | `beb49f75` | Expense collection |
| P0 | [[F:app/api/v1/expenses/[id]/route.js#1-41#f322f2bc]] | 41 | `f322f2bc` | Expense update/delete |
| P0 | [[F:app/api/v1/expenses/quick-add/route.js#1-61#8789fde2]] | 61 | `8789fde2` | Quick-add presets/logging |
| P0 | [[F:app/api/v1/household/members/route.js#1-243#fd3e065e]] | 243 | `fd3e065e` | Allowlist CRUD/sync |
| P0 | [[F:app/api/v1/settings/route.js#1-165#31a7c034]] | 165 | `31a7c034` | Household settings |
| P0 | [[F:app/api/v1/subscriptions/route.js#1-101#dabe6b80]] | 101 | `dabe6b80` | Mandate collection |
| P0 | [[F:app/api/v1/budgets/route.js#1-101#bc61e61a]] | 101 | `bc61e61a` | Budget read/write |
| P0 | [[F:app/api/v1/chat/route.js#1-121#77f86d72]] | 121 | `77f86d72` | Assistant route |
| P0 | [[F:lib/aiRouter.js#1-1125#fd50c637]] | 1125 | `fd50c637` | Direct/LLM routing |
| P0 | [[F:supabase/control-plane/001_tenant_registry.sql#1-117#74d53bda]] | 117 | `74d53bda` | Control-Plane DDL |
| P0 | [[F:supabase/migrations/20261201120914_001_core_expenses.sql#1-194#634b356b]] | 194 | `634b356b` | Core tenant schema |
| P0 | [[F:supabase/migrations/20261204085019_household_settings_and_admin_roles.sql#1-126#2d24caec]] | 126 | `2d24caec` | Household settings/admin RLS |
| P0 | [[F:supabase/migrations/20261204112922_006_ai_chat_usage_analytics.sql#1-276#1c4eeb01]] | 276 | `1c4eeb01` | AI usage analytics and RLS |
