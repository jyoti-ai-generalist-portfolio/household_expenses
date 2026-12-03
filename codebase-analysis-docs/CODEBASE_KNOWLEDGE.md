# Household Ledger — Codebase Knowledge

> Repository reference for developers and coding assistants. This describes the checked-in implementation, not intended or planned functionality. Source reviewed: the tracked application, configuration, CI, and Supabase migration files. JavaScript/JSX is used throughout; there is no TypeScript compiler configuration, ORM, or separate `shared/` package.

## 1. Architecture & Directory Overview

### Stack and request flow

- **Application/framework:** Next.js 15 App Router (`next`), React 19, React DOM 19. `app/` contains route pages, root layout, and API route handlers. There is no Express/Koa server; Next.js serves both UI and `/api/v1/*`.
- **Backend/data:** Supabase JavaScript client v2 via `@supabase/ssr`; Supabase Postgres and PostgREST are the persistence/API layer. Database access is performed with `.from(...).select/insert/update/delete/upsert(...)`; no Prisma, Mongoose, Sequelize, or other ORM is installed.
- **Authentication/authorization:** Google OAuth through Supabase Auth. Browser session state is read through the session API and Supabase cookies. `requireMember()` checks the signed-in user's lowercased email against `authorized_members`; handlers scope household records by `household_id`. Postgres RLS adds a database-side membership check for core tables.
- **Server-side helpers:** Next route handlers use `NextResponse`, Supabase server client, validation functions, and pure budget/mandate utilities. Some budget and subscription handlers explicitly set `runtime = 'nodejs'`.
- **Client state:** Local React `useState`, `useEffect`, `useCallback`, `useMemo`, `useRef` and two React contexts; no Redux/Zustand/Context-based global store beyond session/settings. React pages use `fetch` directly; there is no SWR/React Query client.
- **Routing:** Next App Router file routing; `next/link` and `usePathname` drive navigation. API version prefix is `/api/v1`.
- **Styling/UI:** Handwritten CSS in `app/globals.css` and `app/planner.css`, CSS custom properties, mobile-first responsive breakpoints at 768px and 1024px, shared primitives in `components/ui/index.jsx`, and Lucide icons.
- **Validation:** Hand-written JS validation (`validateExpense`, `validateMandate`) and route-specific guards. No Zod/Joi schemas or generated TypeScript database types are checked in.
- **Testing/build:** `npm run build`; Playwright responsive browser tests via `npm run test:responsive`. `playwright.config.js` runs a production build/server and provides fallback Supabase env values. GitHub Actions validates Supabase migration coverage/types and deploys migrations.

### Directory map

```text
app/
  layout.jsx                 Root document, metadata, global CSS, AppShell
  page.jsx                   Dashboard
  account/page.jsx           Profile and household settings editor
  expenses/page.jsx          Expense listing, filters, create/edit/delete, quick-add
  subscriptions/page.jsx     Recurring mandate UI
  budgets/page.jsx           Budget and actuals UI
  reconciliation/page.jsx    Placeholder (not implemented)
  assistant/page.jsx         Placeholder (not implemented)
  auth/callback/route.js     Supabase OAuth callback
  api/v1/
    auth/session/route.js    Session/allowlist status
    settings/route.js        App settings read/write
    expenses/                Expense CRUD and quick-add
    subscriptions/           Mandate handlers; item route currently mis-copied
    budgets/                 Budget CRUD; generate route is currently a fragment
components/
  AppShell.jsx               Auth gate, nav, SessionContext/useSession
  SettingsProvider.jsx       SettingsContext/useSettings
  ExpenseForm.jsx            Reusable manual expense entry form
  ExpenseList.jsx            Responsive expense list
  QuickAdd.jsx               Preset expense action UI
  PageHeader.jsx             Shared page title/header
  ModulePlaceholder.jsx      Placeholder shell for unfinished modules
  ui/index.jsx               Buttons, fields, modal, alerts, display primitives
config/
  household.config.json     Local master lists/defaults and currency config
lib/
  masterData.js              Static config fallback, currency, nav constants
  authGuard.js                Allowlist gate
  routeContext.js             Common authenticated route context / settings fetch
  supabase/                   Browser and server Supabase client factories
  validateExpense.js          Expense request validation and normalization
  validateMandate.js          Recurring mandate validation and normalization
  budgetEngine.js             Budget/actual aggregation
  categoryUtils.js             Category normalization and budget grouping
  mandateSchedule.js           Recurring date and monthly-equivalent helpers
supabase/
  config.toml                 Local Supabase config; exposes household_expenses schema
  migrations/                 Postgres tables, RLS, triggers, and seed helpers
tests/
  responsive.spec.js          Responsive and expense workflow browser coverage
.github/workflows/             Supabase schema/type checks and migration deployment
```

No `server/`, `client/`, `src/`, or `shared/` directory exists. The `app/` directory is both the React UI routing layer and the API route layer. `requirements.txt` lists Python notebook/data dependencies only; Python is not part of the application runtime.

### Authentication/data flow

1. `AppShell` calls `GET /api/v1/auth/session`. The API uses `requireMember()` and returns the user/member details, or the sign-in/blocked state.
2. `requireMember()` creates a server Supabase client, calls `auth.getUser()`, then queries `authorized_members` by lowercase email. Protected API routes should use this first and use the returned household id to scope each table operation.
3. Browser UI fetches settings and domain data from the Next route handlers. Server Supabase clients use cookie-based auth; browser clients use Supabase SSR browser session handling.
4. Postgres RLS is a second line of defense for household records. The migration defines `is_household_member(household_id)` and membership-based policies. **Exception to follow-up:** `app_settings` currently has broad authenticated `FOR ALL USING (true)` policy, and its PUT handler checks only authenticated Supabase user, not `requireMember()`.

## 2. React Shared Components, Custom Hooks & Contexts

### Reusable components

| Component/export | File | Props and reuse contract |
|---|---|---|
| `AppShell` (default) | `components/AppShell.jsx` | `{ children: ReactNode }`. Owns sign-in/blocked/loading gate, global nav, `SettingsProvider`, and session context. Root layout wraps every page with it. |
| `ExpenseForm` (default) | `components/ExpenseForm.jsx` | `{ initial?, onSubmit, submitLabel='Save expense', idPrefix='exp', stickyBar=true }`. `onSubmit(values)` resolves `{ ok: boolean, fields?: object, error?: string }`; form normalizes amount to number before callback. Uses `useSettings()` for choice lists and defaults. |
| `ExpenseList` (default) | `components/ExpenseList.jsx` | `{ expenses, loading, onEdit, onDelete }`. Renders skeletons, empty state, mobile cards and desktop table; callbacks receive the selected expense row. |
| `QuickAdd` (default) | `components/QuickAdd.jsx` | `{ templates, loading, onLog }`; callback is `onLog(template, amountOrUndefined) => Promise<{ ok, error? }>`. Prompts for amount if no `default_amount_inr`. |
| `SettingsProvider` | `components/SettingsProvider.jsx` | `{ children }`. Loads `/api/v1/settings` and exposes merged settings and `refreshSettings`. |
| `PageHeader` (default) | `components/PageHeader.jsx` | `{ title, subtitle?, action? }`. Generic heading and optional action slot. |
| `ModulePlaceholder` (default) | `components/ModulePlaceholder.jsx` | `{ title, subtitle, note }`. Placeholder layout for unfinished modules only. |
| `Button` | `components/ui/index.jsx` | `{ variant='primary', size='md', icon?, loading?, className='', ...buttonProps }`; loading disables the native button. Variants: `primary`, `secondary`, `danger`; sizes include `md`, `lg` (CSS class based). |
| `Card` | same | `{ as='section', title?, action?, children, className='', ...elementProps }`. |
| `Field` | same | `{ label, error?, hint?, children, className='' }`; children must be a render function receiving `{ id, 'aria-invalid'?, 'aria-describedby'? }`. |
| `Input`, `Textarea` | same | Native input/textarea props plus `className=''`; add `control` CSS class. |
| `Select` | same | Native select props plus `{ options, placeholder?, className='' }`; options are strings or `{ value, label }`. |
| `Badge` | same | `{ tone='neutral', children }`; tones include `neutral`, `info`, `success`, `warning`, `danger`. |
| `Alert` | same | `{ tone='info', children, onClose? }`; displays status/error semantics and optional dismiss button. |
| `Skeleton` | same | `{ h=16, w='100%', className='' }`. |
| `EmptyState` | same | `{ icon?, title, children? }`. |
| `Modal` | same | `{ title, onClose, children, footer? }`; Escape/backdrop close, focus handling and body scroll lock. |

`components/ui/index.jsx` is the canonical home for generic controls. Prefer these primitives over new one-off button/form/modal implementations. Feature-specific widgets (budget chart, budget line editor, mandate form) currently remain local to their page files.

### Contexts and hooks

- **SessionContext / `useSession()`** in `components/AppShell.jsx`: Context value is `null` until the authenticated shell renders. The provider value spreads the successful session response (`authenticated`, `authorized`, `user: {id,email}`, `member: {display_name,role,household_id}`) and adds async `signOut()`. The context is only mounted in the ready state.
- **SettingsContext / `useSettings()`** in `components/SettingsProvider.jsx`: Value is the settings object (`currency`, `categories` as category-to-subcategory arrays, `properties`, `payment_modes`, `family_members`, `defaults`) plus derived `categoryNames: string[]` and `refreshSettings(): Promise<void>`. Initial values come from `lib/masterData.js`; provider replaces them after successful GET. On failed request it leaves fallback values unchanged.
- No custom hook other than `useSession` and `useSettings` is exported. Component-local React hooks are state/effect mechanics, not shared APIs.
- No external state store is present. Use page-local state for module-specific UI; do not introduce a store just to share state within one page.

### Existing page-level module boundaries

- Expenses: reuse `ExpenseForm`, `ExpenseList`, `QuickAdd`, `useSettings`, and `formatINR`; API contract is in `app/api/v1/expenses/*`.
- Budgets and subscriptions share CSS in `app/planner.css` and common UI primitives; their page helpers are currently private to their page modules.
- Assistant and reconciliation use `ModulePlaceholder`; their backend/features are not implemented.

## 3. Backend Services, Middleware & Shared Helpers

### Shared backend helpers by path

- `lib/authGuard.js`: `requireMember()` is the common allowlist/auth gate and returns either `{ error: NextResponse }` or `{ supabase, user, member }`.
- `lib/routeContext.js`: `json(data,status?)`, `getMemberContext()`, `getSettings(supabase?)`; reduces duplicate auth/context boilerplate in newer route handlers.
- `lib/supabase/server.js`: async `createClient()` builds a cookie-bound server client. Use in route handlers/server code.
- `lib/supabase/client.js`: `createClient()` memoizes the browser client. Use only in client components.
- `lib/validateExpense.js`: `validateExpense(input,settings?)`; shared by create/edit/quick-add handlers.
- `lib/validateMandate.js`: enum constants and `validateMandate(input,settings?)`; normalizes mandate request data.
- `lib/budgetEngine.js`: `round2`, `fetchYearExpenses`, `buildBudgetVsActual`; budget aggregation and actuals.
- `lib/categoryUtils.js`: `normalizeCategories`, `budgetGroupFor`.
- `lib/mandateSchedule.js`: billing date, active-range, monthly cost, next-due helpers.
- `lib/masterData.js`: configured fallback data, navigation and INR formatting; consumed by client and server modules.

There is no general-purpose logging middleware, error middleware, controller/service directory, or request schema library. Route handlers themselves are the controller/service boundary.

### API routes currently present

All paths below are Next.js route handlers. Most responses are JSON; auth failures come from `requireMember()`. Expense handlers return `{error: string}` for general failures and `{error, fields}` for validation failures.

| Method and URL | Handler file | Behavior / notable contract |
|---|---|---|
| `GET /api/v1/auth/session` | `app/api/v1/auth/session/route.js` | Session and allowlist status. 401 unauthenticated, 403 authenticated but not allowlisted. |
| `GET /api/v1/settings` | `app/api/v1/settings/route.js` | Loads row `id=1` from `app_settings`, or static defaults. Does **not** call `requireMember()`. |
| `PUT /api/v1/settings` | same | Writes the single settings row after checking Supabase authentication and basic object/array shape. Not restricted to allowlisted membership in the handler. |
| `GET /api/v1/expenses` | `app/api/v1/expenses/route.js` | Authenticated, household-scoped expense pagination/filtering. Query `limit` (1–100, default 25), `offset` (0+), `from`, `to`, `category`, `sub_category`, `payment_mode`, `paid_for`, `property_location`, `q`. Response `{expenses,total,limit,offset}`. |
| `POST /api/v1/expenses` | same | Validates expense from live app settings and inserts `source_type: 'manual'`; 201 `{expense}` or 422 `{error,fields}`. |
| `PATCH /api/v1/expenses/:id` | `app/api/v1/expenses/[id]/route.js` | Validates the full expense payload (not a partial patch), updates only this household's row; 404 if absent. |
| `DELETE /api/v1/expenses/:id` | same | Deletes household-scoped row; returns `{deleted:true,id}` or 404. |
| `GET /api/v1/expenses/quick-add` | `app/api/v1/expenses/quick-add/route.js` | Lists active household templates sorted by `sort_order`. |
| `POST /api/v1/expenses/quick-add` | same | Body `{template_id, amount_inr?, expense_date?}`; validates template fields and inserts expense with `source_type: 'quick_add'`. |
| `GET /api/v1/subscriptions` | `app/api/v1/subscriptions/route.js` | Household mandates with optional `status`, `payment_mode`, `activeOn`, `q`; decorates rows with `monthly_equivalent` and `next_due`. Response `{mandates,summary}`. |
| `POST /api/v1/subscriptions` | same | Validates and inserts a mandate; 201 `{mandate}`; duplicate household/service name returns 409. |
| `PATCH /api/v1/subscriptions` | same | Body `{id,...fields}`; merges with stored record, validates, then updates. Completion without explicit end date closes it at today (not before start date). |
| `GET /api/v1/subscriptions/:id` and `PUT /api/v1/subscriptions/:id` | `app/api/v1/subscriptions/[id]/route.js` | **Incorrect implementation:** the checked-in file is a duplicate of the budgets collection route, despite its subscriptions path. It reads/writes `budgets`; do not rely on it or copy it as a valid mandate endpoint. There are no `GET`/`PUT` exports there named for item handling beyond copied budget collection handlers. |
| `GET /api/v1/budgets` | `app/api/v1/budgets/route.js` | Query `year` (valid 2000–2100 or current year); joins budget rows to expense actuals in JS. |
| `PUT /api/v1/budgets` | same | Body `{year, rows, replace?}`; max 500, validates categories/amounts/duplicates, upserts; when `replace` deletes absent lines. |
| `POST /api/v1/budgets/generate` | `app/api/v1/budgets/generate/route.js` | **Not an endpoint implementation:** file contains a fragment referencing undeclared `kept`, `cats`, `catNames`, `round2`, and `warnings`, with no route export/import/response. Budget UI expects a multipart upload here, but generation is not functional in the current source. |
| `POST /api/v1/subscriptions/:id/log` | no working handler | UI posts to `/api/v1/subscriptions/${id}/log`; current dynamic route is the copied budget route and exports no logging handler. Mandate-to-expense logging is therefore not implemented by a functioning route in this source snapshot. |
| `GET /auth/callback` | `app/auth/callback/route.js` | Exchanges OAuth `code` for session then redirects to `/`; on exchange error redirects with `?auth_error=1`. |

### Database/middleware boundaries

- The SQL schema is `household_expenses` (not `public` by default in code); set `DB_SCHEMA` or `NEXT_PUBLIC_DB_SCHEMA` consistently with Supabase configuration. The browser client uses only `NEXT_PUBLIC_DB_SCHEMA`; server client prefers `DB_SCHEMA`, then `NEXT_PUBLIC_DB_SCHEMA`, then `public`.
- Membership helpers in SQL are `current_household_ids()` and `is_household_member(uuid)`; the API selects a household id from allowlist membership and predicates data operations on it.
- Table access errors are mostly converted to JSON route errors; pure helper failures can throw and are caught selectively in budget GET. No shared logger is configured; do not invent a log framework.
- No server-side file upload/parser implementation is present for budget generation despite UI controls and dependency `xlsx`.

## 4. Exhaustive Function & Hook Reference

Types below are inferred from the checked-in JavaScript and call sites (there are no TS/JSDoc declarations). `NextRequest`-style handlers are represented by their actual Web `Request`/Next route arguments; Supabase query return details use the route's actual JSON shape. For UI components, `ReactNode`, native element props, callback contracts, and optional values are described in terms of the JSX implementation.

### Shared React contexts, hooks, and components

#### `useSession()`
- **Name & Signature**: `useSession(): SessionValue | null`
- **File Path**: `components/AppShell.jsx`
- **Purpose**: Reads the session context established by `AppShell`. Use for authenticated member/user display or the shared sign-out callback rather than refetching session state in a page.
- **Parameters / Props**: None.
- **Return Value**: `null` outside the ready-state provider; otherwise response properties `authenticated: true`, `authorized: true`, `user: { id: string, email?: string }`, `member: { display_name?: string, role: string, household_id: string }`, and `signOut: () => Promise<void>`.
- **Side Effects / Dependencies**: React context; provider's sign-out calls Supabase Auth and updates AppShell local state.
- **Usage Example**:
  ```jsx
  import { useSession } from '@/components/AppShell';
  const session = useSession();
  const name = session?.member?.display_name ?? 'Account';
  ```

#### `useSettings()`
- **Name & Signature**: `useSettings(): SettingsContextValue`
- **File Path**: `components/SettingsProvider.jsx`
- **Purpose**: Reads canonical currency, categories, properties, payment modes, family members, defaults, category names, and a refresh function. Reuse it for dropdown values rather than importing a static list into a feature.
- **Parameters / Props**: None.
- **Return Value**: `{ currency, categories, properties, payment_modes, family_members, defaults, categoryNames: string[], refreshSettings: () => Promise<void> }`; values are initialized from `masterData` fallbacks and replaced by successful settings API response. Context's outside-provider fallback has the same keys and no-op async refresh.
- **Side Effects / Dependencies**: Context and provider fetch `GET /api/v1/settings` once on mount; failed requests retain prior fallback/state.
- **Usage Example**:
  ```jsx
  import { useSettings } from '@/components/SettingsProvider';
  const { categories, categoryNames, defaults } = useSettings();
  ```

#### `SettingsProvider({ children })`
- **Name & Signature**: `SettingsProvider({ children: ReactNode }): JSX.Element`
- **File Path**: `components/SettingsProvider.jsx`
- **Purpose**: Owns shared settings state and supplies configured values to child components through SettingsContext.
- **Parameters / Props**: Required `children` React content.
- **Return Value**: Provider element; initial state uses static fallback settings, then successful API payload replaces the object and `categoryNames` is derived from its categories.
- **Side Effects / Dependencies**: Fetches `/api/v1/settings` on mount; `refreshSettings()` repeats the fetch. Non-OK responses and network errors leave prior state intact.
- **Usage Example**:
  ```jsx
  import { SettingsProvider } from '@/components/SettingsProvider';
  <SettingsProvider><ExpensesPage /></SettingsProvider>
  ```

#### `AppShell({ children })`
- **Name & Signature**: `AppShell({ children: ReactNode }): JSX.Element`
- **File Path**: `components/AppShell.jsx`
- **Purpose**: Provides the application auth gate, desktop/mobile navigation, session context, and settings context for every route. Root layout should continue to use this rather than duplicating shell/auth UI.
- **Parameters / Props**: `children` required React content.
- **Return Value**: Loading skeleton, sign-in screen, unauthorized screen, or authenticated shell wrapping children; no nullable return.
- **Side Effects / Dependencies**: Fetches `/api/v1/auth/session` on mount; reads pathname; creates browser Supabase client on OAuth sign-in/sign-out; installs child SettingsProvider only after session success. Network failure produces signed-out state and notice.
- **Usage Example**:
  ```jsx
  import AppShell from '@/components/AppShell';
  <AppShell>{children}</AppShell>
  ```

#### `ExpenseForm({ initial, onSubmit, submitLabel, idPrefix, stickyBar })`
- **Name & Signature**: `ExpenseForm(props): JSX.Element`; `onSubmit(values: ExpenseInput): Promise<{ok:boolean, fields?: Record<string,string>, error?:string}>`
- **File Path**: `components/ExpenseForm.jsx`
- **Purpose**: Shared create/edit expense form with cascading category/subcategory choices and field-level errors. Use the existing form for expense entry rather than reimplementing its defaults, validation display, and accessibility behavior.
- **Parameters / Props**:
  - `initial?`: expense-like object; when present initializes edit mode, preserving `id` and other initial properties in the submitted values.
  - `onSubmit`: required async parent callback; receives form values with `amount_inr` converted to `Number`; callback must resolve `{ok}` and may provide `fields`/`error`.
  - `submitLabel='Save expense'`: button label.
  - `idPrefix='exp'`: prefix for `<form id>`.
  - `stickyBar=true`: controls sticky action footer styling.
- **Return Value**: JSX form. Its callback result is not returned to component caller; success resets create mode (retaining date and select defaults), failure displays `fields`.
- **Side Effects / Dependencies**: React state/effect; `useSettings`; invokes `onSubmit`. Uses browser-local calendar date via `todayLocal`.
- **Usage Example**:
  ```jsx
  import ExpenseForm from '@/components/ExpenseForm';
  <ExpenseForm onSubmit={saveExpense} />
  <ExpenseForm initial={expense} onSubmit={updateExpense} submitLabel="Save changes" />
  ```

#### `todayLocal()`
- **Name & Signature**: `todayLocal(): string`
- **File Path**: `components/ExpenseForm.jsx`
- **Purpose**: Formats the browser's local calendar date as `YYYY-MM-DD`; used to initialize expense and mandate date inputs.
- **Parameters / Props**: None.
- **Return Value**: ISO-like date string; no null return.
- **Side Effects / Dependencies**: Reads `new Date()` in the local timezone.
- **Usage Example**:
  ```js
  import { todayLocal } from '@/components/ExpenseForm';
  const expense_date = todayLocal();
  ```

#### `ExpenseList({ expenses, loading, onEdit, onDelete })`
- **Name & Signature**: `ExpenseList(props): JSX.Element`
- **File Path**: `components/ExpenseList.jsx`
- **Purpose**: Responsive expense row display, loading skeleton, and empty state. Reuse it for presenting existing expense arrays.
- **Parameters / Props**:
  - `expenses`: required array of expense rows; expected fields include `id`, `expense_date`, `amount_inr`, `merchant`, `category`, `sub_category`, `payment_mode`, optional `source_type`.
  - `loading`: required boolean.
  - `onEdit(expense)`: required callback passed to edit buttons.
  - `onDelete(expense)`: required callback passed to delete buttons.
- **Return Value**: JSX; skeleton stack when loading, empty state for empty rows, otherwise mobile cards plus desktop table (CSS selects visible layout).
- **Side Effects / Dependencies**: Calls callbacks only on user actions; uses `formatINR` and UI `Badge`, `EmptyState`, `Skeleton`.
- **Usage Example**:
  ```jsx
  import ExpenseList from '@/components/ExpenseList';
  <ExpenseList expenses={rows} loading={loading} onEdit={setEditing} onDelete={setDeleting} />
  ```

#### `QuickAdd({ templates, loading, onLog })`
- **Name & Signature**: `QuickAdd(props): JSX.Element`; callback `onLog(template: QuickAddTemplate, amount?: number): Promise<{ok:boolean,error?:string}>`
- **File Path**: `components/QuickAdd.jsx`
- **Purpose**: Displays preset expense actions and asks for an amount when the preset has no fixed amount. Use it with the quick-add API route and preserve its callback result contract.
- **Parameters / Props**:
  - `templates`: required array; each row uses `id`, `label`, `default_amount_inr`, `sub_category`, `payment_mode` and remaining fields used by the API.
  - `loading`: required boolean.
  - `onLog`: required promise-returning callback; receives full template and optional explicit amount.
- **Return Value**: JSX including loading placeholders, empty note, preset buttons, and optionally an amount modal. No value returned from component.
- **Side Effects / Dependencies**: Local state and a 1.8-second success indicator timeout; invokes parent `onLog`. Parent performs network/API behavior.
- **Usage Example**:
  ```jsx
  import QuickAdd from '@/components/QuickAdd';
  <QuickAdd templates={templates} loading={loading} onLog={logPreset} />
  ```

#### `PageHeader({ title, subtitle, action })`
- **Name & Signature**: `PageHeader({ title: string, subtitle?: ReactNode, action?: ReactNode }): JSX.Element`
- **File Path**: `components/PageHeader.jsx`
- **Purpose**: Renders the standard page title, optional subtitle, and action slot.
- **Parameters / Props**: `title` required; `subtitle` and `action` optional.
- **Return Value**: JSX `<div>` header; absent subtitle is omitted.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import PageHeader from '@/components/PageHeader';
  <PageHeader title="Daily expenses" subtitle="Log what you spend." action={<Button>Add</Button>} />
  ```

#### `ModulePlaceholder({ title, subtitle, note })`
- **Name & Signature**: `ModulePlaceholder({ title: string, subtitle: string, note: ReactNode }): JSX.Element`
- **File Path**: `components/ModulePlaceholder.jsx`
- **Purpose**: Standard placeholder view for modules not yet built. Replace the page content when implementing a module; preserve the app shell.
- **Parameters / Props**: `title`, `subtitle`, `note` are passed to PageHeader/EmptyState.
- **Return Value**: Fragment containing header and card/empty state.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import ModulePlaceholder from '@/components/ModulePlaceholder';
  <ModulePlaceholder title="Bank reconciliation" subtitle="Match statements." note="Coming soon." />
  ```

#### `Button({ variant, size, icon, loading, children, className, ...rest })`
- **Name & Signature**: `Button(props): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Standard button with variants, optional Lucide-compatible icon, loading-disabled state, and native button prop passthrough.
- **Parameters / Props**: `variant='primary'`; `size='md'`; `icon?` component; `loading?` boolean; `children`; `className=''`; all remaining native button attributes including `type`, `onClick`, and `disabled`.
- **Return Value**: `<button>` element; disabled when loading or native `disabled` is true; `aria-busy` set while loading.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { Button } from '@/components/ui';
  <Button variant="secondary" loading={saving} onClick={save}>Save</Button>
  ```

#### `Card({ as, title, action, children, className, ...rest })`
- **Name & Signature**: `Card(props): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Standard surface/card container with optional heading/action row.
- **Parameters / Props**: `as='section'` HTML tag; optional `title`, `action`, `children`; `className=''`; remaining props are spread to chosen tag.
- **Return Value**: JSX element with `card` class, optional `.card-head`.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { Card } from '@/components/ui';
  <Card title="Latest expenses" action={<a href="/expenses">See all</a>}>{content}</Card>
  ```

#### `Field({ label, error, hint, children, className })`
- **Name & Signature**: `Field(props): JSX.Element`; `children: (controlProps: {id:string, 'aria-invalid'?:boolean, 'aria-describedby'?:string}) => ReactElement`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Associates a label and validation message/hint with one form control. Use as a render-prop wrapper so the input receives the generated id and accessibility attributes.
- **Parameters / Props**: Required `label`, render-function `children`; optional `error`, `hint`, `className=''`. Error takes precedence over hint.
- **Return Value**: JSX `<div>` containing label, rendered control, and error or hint paragraph.
- **Side Effects / Dependencies**: `useId()` generates unique DOM ids.
- **Usage Example**:
  ```jsx
  import { Field, Input } from '@/components/ui';
  <Field label="Merchant" error={errors.merchant}>
    {(a) => <Input {...a} value={merchant} onChange={handleChange} />}
  </Field>
  ```

#### `Input(props)` and `Textarea(props)`
- **Name & Signature**: `Input({ className='', ...props }): JSX.Element`; `Textarea({ className='', ...props }): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Thin native input/textarea wrappers that apply the shared control class.
- **Parameters / Props**: Native element props; optional `className`.
- **Return Value**: Native `<input>` / `<textarea>` with combined CSS classes.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { Input, Textarea } from '@/components/ui';
  <Input type="text" value={value} onChange={onChange} />
  <Textarea rows={3} value={notes} onChange={onNotesChange} />
  ```

#### `Select({ options, placeholder, className, ...props })`
- **Name & Signature**: `Select(props): JSX.Element`; option type `string | {value:string,label:string}`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Shared native select rendering string options or value/label options.
- **Parameters / Props**: Required `options: array`; optional `placeholder`, `className=''`; other native select props.
- **Return Value**: `<select>`; includes empty placeholder option only when `placeholder` is truthy.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { Select } from '@/components/ui';
  <Select value={category} onChange={onChange} options={categoryNames} placeholder="Choose category" />
  ```

#### `Badge({ tone, children })`
- **Name & Signature**: `Badge({ tone='neutral', children }): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Compact status/source label with shared tone styles.
- **Parameters / Props**: `tone` optional string; `children` content.
- **Return Value**: `<span class="badge badge-{tone}">`; unrecognized tone has no matching tone-specific styling.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { Badge } from '@/components/ui';
  <Badge tone="success">Active</Badge>
  ```

#### `Alert({ tone, children, onClose })`
- **Name & Signature**: `Alert({ tone='info', children, onClose? }): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Shared feedback banner with icon, semantic `alert` role for errors and `status` role for other tones.
- **Parameters / Props**: `tone` in `error | success | warning | info`; `children`; optional `onClose(): void`.
- **Return Value**: JSX alert/status region.
- **Side Effects / Dependencies**: Invokes `onClose` on dismissal; tone must be a key in its icon map.
- **Usage Example**:
  ```jsx
  import { Alert } from '@/components/ui';
  <Alert tone="error" onClose={clearError}>{message}</Alert>
  ```

#### `Skeleton({ h, w, className })`
- **Name & Signature**: `Skeleton({ h=16, w='100%', className='' }): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Decorative loading placeholder.
- **Parameters / Props**: `h` CSS height value (default numeric 16); `w` CSS width value (default `'100%'`); `className`.
- **Return Value**: `<div>` with inline dimensions and `aria-hidden`.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { Skeleton } from '@/components/ui';
  <Skeleton h={72} />
  ```

#### `EmptyState({ icon, title, children })`
- **Name & Signature**: `EmptyState(props): JSX.Element`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Standard icon/title/description presentation for empty collections.
- **Parameters / Props**: Optional icon component and children; title string.
- **Return Value**: JSX empty-state element.
- **Side Effects / Dependencies**: None.
- **Usage Example**:
  ```jsx
  import { EmptyState } from '@/components/ui';
  <EmptyState title="No expenses">Add your first expense.</EmptyState>
  ```

#### `Modal({ title, onClose, children, footer })`
- **Name & Signature**: `Modal(props): JSX.Element`; `onClose(): void`
- **File Path**: `components/ui/index.jsx`
- **Purpose**: Accessible dialog/bottom sheet with optional footer. Reuse rather than duplicating focus, Escape, backdrop and scroll-lock behavior.
- **Parameters / Props**: Required `title`, `onClose`, `children`; optional `footer`.
- **Return Value**: JSX dialog with `role="dialog"`, `aria-modal`, title association.
- **Side Effects / Dependencies**: `useId`, `useRef`, `useEffect`; installs/removes Escape listener, toggles `body.no-scroll`, focuses first suitable control, restores prior focus on cleanup. Effect depends on `onClose` identity.
- **Usage Example**:
  ```jsx
  import { Modal } from '@/components/ui';
  {open && <Modal title="Confirm" onClose={() => setOpen(false)}>Continue?</Modal>}
  ```

### Frontend page-local functions/components

These are deliberately defined in page modules; they are not exported cross-module APIs. Reuse the exported shared components above before extracting any of these.

Each row below describes a page-local named function/component. They are implementation details, not a shared import surface.

| Name & Signature | File Path | Purpose / contract |
|---|---|---|
| `DashboardPage(): JSX.Element` | `app/page.jsx` | Client page; loads latest five expenses from `GET /api/v1/expenses?limit=5`, reads `useSession()`, and reuses `ExpenseList`. Fetch errors become an empty list. |
| `api(url,opts): Promise<{res:Response,body:object}>` | `app/expenses/page.jsx` | Private fetch helper; sets JSON content type, parses JSON best-effort and substitutes `{}` for invalid response JSON. |
| `flash(message,tone='success'): void` | same | Sets toast and resets a 3.5-second timer; tone is passed to `Alert`. |
| `load(offset=0): Promise<void>` | same | Fetches expense page with current query/category and `PAGE=25`; replaces rows at offset zero or appends for pagination; sets load error/loading/total. |
| `save(values): Promise<{ok:boolean,fields?:object,error?:string}>` | same | POSTs expense JSON; on success flashes formatted receipt and reloads first page; translates API fields/errors into ExpenseForm contract. |
| `quickLog(template,amount): Promise<{ok:boolean,error?:string}>` | same | POSTs template id/optional amount to quick-add endpoint; flashes and reloads on success. |
| `update(values): Promise<{ok:boolean,fields?:object,error?:string}>` | same | PATCHes current editing row; clears edit modal and reloads on success. |
| `confirmDelete(): Promise<void>` | same | DELETEs selected row, clears busy/modal state, flashes success/error and reloads after success. |
| `ExpensesPage(): JSX.Element` | same | Owns expense filters, pagination, editor/deletion dialogs, quick-add and toast; composes `ExpenseForm`, `ExpenseList`, `QuickAdd`, `useSettings`, and shared primitives. |
| `TagListEditor({title,items=[],placeholder,onAdd,onRemove}): JSX.Element` | `app/account/page.jsx` | Private tag editor. `onAdd(value:string)` and `onRemove(value:string)` are called after trimmed nonempty, nonduplicate add or item removal. |
| `AccountPage(): JSX.Element` | same | Loads and saves `/api/v1/settings`, edits defaults/category/subcategory lists, reads session and settings context. |
| `handleSave(): Promise<void>` | same | Guards missing settings/already-saving, PUTs the current settings object, reconciles selected category from response, and stores success/failure status text. |
| `updateList(key,nextList): void` | same | Replaces one settings array property by key; does not persist until `handleSave`. |
| `addCategory(): void` | same | Trims new category; ignores empty/duplicate, adds empty subcategory list and selects the new category. |
| `removeCategory(category:string): void` | same | Removes category locally and selects the first remaining category when needed. Existing expense references are not rewritten. |
| `addSubCategory(): void` | same | Trims and appends a nonempty nonduplicate subcategory to selected category. |
| `removeSubCategory(subCategory:string): void` | same | Removes the named subcategory from the selected category locally. |
| `F({label,hint,error,children}): JSX.Element` | `app/budgets/page.jsx` | Private adapter that uses `Field` and `cloneElement` to apply generated control id/ARIA props to its one child element. |
| `Disclosure({summary,children}): JSX.Element` | same | Local stateful expandable section; starts closed and toggles `aria-expanded`. |
| `UtilBar({pct,label}): JSX.Element` | same | Budget utilization progressbar; clamps bar width to 100%; null percentage displays em dash. |
| `MonthlyChart({monthly}): JSX.Element` | same | SVG chart consuming array entries `{month,actual,budget}`; shows actual bars and a shared monthly budget line. |
| `BudgetLine({row,showActual,onCommit}): JSX.Element` | same | Private editable annual/monthly line. `onCommit(updatedRow)` is awaited; closes edit only when callback resolves truthy. |
| `CategoryList({rows,showActual,onCommit}): JSX.Element` | same | Groups rows by category, computes group totals/utilization and renders expandable budget lines. |
| `round2(n): number`, `keyOf(row): string`, `numeric(text): string` | same | Page-local equivalents for cent rounding, `category||subcategory` identity, and stripping nonnumeric characters. Prefer exported `lib/budgetEngine.js` `round2` when extracting shared behavior. |
| `load(): Promise<void>` | same | GETs selected year's budget report and sets loading/error/data state. |
| `saveRows(rows,replace=false): Promise<boolean>` | same | PUTs `{year,rows,replace}`; reports API error in page state and returns success boolean. |
| `commitSavedRow(row): Promise<boolean>` | same | Saves one existing row, announces success and reloads after save. |
| `generate(event): Promise<void>` | same | Handles upload form, submits `FormData` to `/api/v1/budgets/generate`; that route is only a fragment at present, so this workflow cannot work end-to-end. |
| `commitDraftRow(row): Promise<true>` | same | Replaces matching draft line in local draft state; no server call. |
| `saveDraft(): Promise<void>` | same | Confirms replace when budget exists, saves all draft rows with replace enabled, resets local draft/upload and reloads on success. |
| `BudgetsPage(): JSX.Element` | same | Client budget planner with actuals, upload/generation draft view, line edits, chart, filters and notices. |
| `api(url,opts): Promise<{res:Response,body:object}>` | `app/subscriptions/page.jsx` | Private JSON fetch helper; parses response body best-effort and defaults to `{}`. |
| `fmtDate(s): string` | same | Formats a date in `en-IN`; falsey value becomes `"Ongoing"`. |
| `MandateForm({initial,onSaved,onCancel}): JSX.Element` | same | Private create/edit form. Submits POST for new rows, PATCH to collection for existing row; `onSaved(mandate)` only after successful response. |
| `LogDialog({mandate,onDone,onCancel}): JSX.Element` | same | Private amount/date dialog POSTing `{expense_date,amount_inr,force}` to `/api/v1/subscriptions/:id/log`; route not implemented correctly in current tree. |
| `flash(message,tone='success'): void` | same | Updates toast and 3.5-second timer. |
| `load(): Promise<void>` | same | Applies status/payment-mode filters to GET `/api/v1/subscriptions`, then sets mandate list and summary or load error. |
| `patch(m,changes,msg): Promise<boolean>` | same | PATCHes `{id,...changes}` to collection; flashes and reloads on success, returns response `ok`. |
| `SubscriptionsPage(): JSX.Element` | same | Client mandate list/form/status UI; composes `useSettings`, shared controls and mandate constants. |
| `RootLayout({children}): JSX.Element` | `app/layout.jsx` | Root HTML/body, metadata/viewport, global CSS and `AppShell` wrapper. |
| `Page(): JSX.Element` in assistant/reconciliation | `app/assistant/page.jsx`, `app/reconciliation/page.jsx` | Server pages rendering `ModulePlaceholder`; no client state or API behavior. |
| `manifest(): object` | `app/manifest.js` | Returns PWA manifest (details in constants/contracts section). |

### Backend shared helpers

#### `requireMember()`
- **Name & Signature**: `requireMember(): Promise<{supabase: SupabaseClient,user: User,member: AuthorizedMember} | {error: NextResponse,user?: User}>`
- **File Path**: `lib/authGuard.js`
- **Purpose**: Authorizes API calls against Supabase identity and `authorized_members`; call first in handlers that require household membership.
- **Parameters / Props**: None.
- **Return Value**: On success, Supabase server client, user, member row (`email`, `display_name`, `role`, `household_id`). Unauthenticated gives `{error}` with 401. Query failure gives 500. Authenticated nonmember gives 403 and includes `user`.
- **Side Effects / Dependencies**: `createClient()` server cookie client; `auth.getUser()`; PostgREST query to `authorized_members`.
- **Usage Example**:
  ```js
  import { requireMember } from '@/lib/authGuard';
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  ```

#### `json(data, status=200)`
- **Name & Signature**: `json(data: unknown, status?: number): NextResponse`
- **File Path**: `lib/routeContext.js`
- **Purpose**: Small standard JSON response helper for route handlers.
- **Parameters / Props**: `data` serializable response body; optional HTTP status default 200.
- **Return Value**: `NextResponse.json(data,{status})`.
- **Side Effects / Dependencies**: Next.js `NextResponse`.
- **Usage Example**:
  ```js
  import { json } from '@/lib/routeContext';
  return json({ error: 'Not found' }, 404);
  ```

#### `getMemberContext()`
- **Name & Signature**: `getMemberContext(): Promise<{response:NextResponse} | {supabase,user,member,householdId:string}>`
- **File Path**: `lib/routeContext.js`
- **Purpose**: Route-friendly member gate that converts `requireMember()`'s error branch into `{response}` and adds the household id.
- **Parameters / Props**: None.
- **Return Value**: Either `{response}` (stop and return that response), or context with `supabase`, `user`, `member`, `householdId`.
- **Side Effects / Dependencies**: Calls `requireMember()`, which reads Supabase auth and allowlist row.
- **Usage Example**:
  ```js
  import { getMemberContext } from '@/lib/routeContext';
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;
  ```

#### `getSettings(supabase?)`
- **Name & Signature**: `getSettings(supabase?: SupabaseClient): Promise<AppSettingsRow>`
- **File Path**: `lib/routeContext.js`
- **Purpose**: Loads dynamic master lists from `app_settings` singleton row `id=1`; use in validated server routes instead of a duplicated settings query.
- **Parameters / Props**: Optional existing Supabase client; if omitted creates a server client.
- **Return Value**: Selected settings row `{categories,properties,payment_modes,family_members,defaults}`; throws `Error("Could not load app_settings: ...")` for query failure/missing single row.
- **Side Effects / Dependencies**: PostgREST `.select().eq('id',1).single()`.
- **Usage Example**:
  ```js
  import { getSettings } from '@/lib/routeContext';
  const settings = await getSettings(supabase);
  ```

#### `createClient()` — server
- **Name & Signature**: `createClient(): Promise<SupabaseClient>`
- **File Path**: `lib/supabase/server.js`
- **Purpose**: Creates an SSR Supabase server client wired to Next cookies. Use for handlers/server contexts; do not use in client components.
- **Parameters / Props**: None.
- **Return Value**: Promise of a Supabase client configured with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and schema from `DB_SCHEMA || NEXT_PUBLIC_DB_SCHEMA || 'public'`.
- **Side Effects / Dependencies**: Awaits `cookies()`; reads/writes session cookies. `setAll` catches errors in Server Component contexts (route handlers can persist refreshed cookies).
- **Usage Example**:
  ```js
  import { createClient } from '@/lib/supabase/server';
  const supabase = await createClient();
  ```

#### `createClient()` — browser
- **Name & Signature**: `createClient(): SupabaseClient`
- **File Path**: `lib/supabase/client.js`
- **Purpose**: Returns the module-memoized Supabase browser client; use for browser auth operations.
- **Parameters / Props**: None.
- **Return Value**: Supabase client configured with public URL/key and schema `NEXT_PUBLIC_DB_SCHEMA || 'public'`.
- **Side Effects / Dependencies**: Creates client once and retains module-level `client`.
- **Usage Example**:
  ```js
  import { createClient } from '@/lib/supabase/client';
  await createClient().auth.signOut();
  ```

#### `validateExpense(input={}, settings={})`
- **Name & Signature**: `validateExpense(input?: ExpenseInput, settings?: Partial<AppSettings>): {ok:boolean,errors:Record<string,string>,value:NormalizedExpense|null}`
- **File Path**: `lib/validateExpense.js`
- **Purpose**: Validates and normalizes expense fields against configurable categories, properties, payment modes, and family members. Reuse for any new expense ingestion path so transfers/non-category values do not enter expenses.
- **Parameters / Props**:
  - `input`: optional object; reads `expense_date`, `amount_inr`, `category`, `sub_category`, `merchant`, `notes`, `payment_mode`, `paid_for`, `property_location`.
  - `settings`: optional object; supported override keys `categories`, `properties`, `payment_modes`, `family_members`; falls back to `masterData`.
- **Return Value**: `{ok,errors,value}`. `value` is `null` on validation failure; otherwise normalized fields: date string, amount rounded to cents, category/subcategory, nullable trimmed merchant/notes, payment/paid-for/property strings. Does not throw intentionally.
- **Side Effects / Dependencies**: Pure function; imports static master data.
- **Usage Example**:
  ```js
  import { validateExpense } from '@/lib/validateExpense';
  const result = validateExpense(body, settings);
  if (!result.ok) return NextResponse.json({ error: 'Fix fields', fields: result.errors }, { status: 422 });
  ```

#### `validateMandate(input={}, settings={})`
- **Name & Signature**: `validateMandate(input?: MandateInput, settings?: Partial<AppSettings>): {ok:boolean,value:NormalizedMandate,errors:Record<string,string>}`
- **File Path**: `lib/validateMandate.js`
- **Purpose**: Normalizes and validates recurring mandate form/API fields.
- **Parameters / Props**:
  - `input`: optional object; supported fields include `service_name`, `mandate_type`, `category`, `sub_category`, `billing_cycle`, `amount_inr`, `payment_mode`, `paid_for`, `property_location`, `start_date`, `end_date`, `status`, `auto_capture`, `notes`.
  - `settings`: optional categories map and optional `payment_modes` array.
- **Return Value**: `{ok,value,errors}`; value is normalized regardless of `ok` (do not persist it unless valid). Defaults mandate type to `subscription`, cycle to `Monthly`, status to `Active`, trims strings, nullable optional text. Date validation checks `YYYY-MM-DD` regex and end >= start lexically; it does not round-trip-check impossible calendar dates.
- **Side Effects / Dependencies**: Pure function; enum constants `MANDATE_TYPES`, `BILLING_CYCLES`, `MANDATE_STATUSES`.
- **Usage Example**:
  ```js
  import { validateMandate } from '@/lib/validateMandate';
  const v = validateMandate(body, settings);
  if (!v.ok) return json({ error: 'Invalid mandate', fields: v.errors }, 400);
  ```

#### `round2(n)`
- **Name & Signature**: `round2(n: number|string): number`
- **File Path**: `lib/budgetEngine.js`
- **Purpose**: Rounds numeric input to two decimal places using `Number.EPSILON`; shared by budget calculations/writes.
- **Parameters / Props**: `n` numeric-convertible.
- **Return Value**: Rounded number; invalid numeric values can produce `NaN`.
- **Side Effects / Dependencies**: Pure.
- **Usage Example**:
  ```js
  import { round2 } from '@/lib/budgetEngine';
  const monthly = round2(annual / 12);
  ```

#### `fetchYearExpenses(supabase, householdId, year)`
- **Name & Signature**: `fetchYearExpenses(supabase?: SupabaseClient, householdId: string, year: number): Promise<ExpenseProjection[]>`
- **File Path**: `lib/budgetEngine.js`
- **Purpose**: Reads expense category/subcategory/amount/date rows for a calendar year and household.
- **Parameters / Props**: Optional supplied client (`null`/`undefined` falls back to a newly created server client); household id; four-digit year.
- **Return Value**: Array of `{category,sub_category,amount_inr,expense_date}`; empty array for null data; throws `Error(error.message)` on query error.
- **Side Effects / Dependencies**: Supabase query on `expenses` with household and inclusive `YYYY-01-01` to `YYYY-12-31` filters.
- **Usage Example**:
  ```js
  import { fetchYearExpenses } from '@/lib/budgetEngine';
  const expenses = await fetchYearExpenses(supabase, householdId, 2027);
  ```

#### `buildBudgetVsActual({budgetRows=[],expenses=[],year})`
- **Name & Signature**: `buildBudgetVsActual({budgetRows?:BudgetRow[],expenses?:ExpenseProjection[],year:number}): BudgetVsActual`
- **File Path**: `lib/budgetEngine.js`
- **Purpose**: Aggregates yearly actuals into budget lines and monthly totals, including expense categories with no matching budget.
- **Parameters / Props**:
  - `budgetRows=[]`: DB budget lines (`id`, year/category/subcategory, group, baseline, annual/monthly budget, notes).
  - `expenses=[]`: expense projections, with `amount_inr` and optional ISO `expense_date`.
  - `year`: result year and fallback year on budget lines.
- **Return Value**: `{year,rows,monthly,totals}`. Each row includes budget metadata plus `actual_inr`, `remaining_inr`, and `utilization_pct` (`null` when budget is zero). `monthly` is 12 records `{month:1..12,actual,budget}`; monthly `budget` is one-twelfth of total annual budget (not line-item seasonal budgets). `totals` is `{annual_budget_inr,actual_inr,remaining_inr,utilization_pct}`.
- **Side Effects / Dependencies**: Pure JS Map aggregation; currency arithmetic rounded to cents.
- **Usage Example**:
  ```js
  import { buildBudgetVsActual } from '@/lib/budgetEngine';
  const report = buildBudgetVsActual({ budgetRows, expenses, year: 2027 });
  ```

#### `normalizeCategories(rawCategories=CATEGORIES)`
- **Name & Signature**: `normalizeCategories(rawCategories?: unknown): Record<string,string[]>`
- **File Path**: `lib/categoryUtils.js`
- **Purpose**: Converts configured category formats (array of strings/objects or object map) to `{category: string[]}`.
- **Parameters / Props**: Optional raw category structure; object-shaped subcategory arrays are trimmed/deduplicated; object-shaped nested subcategories use object keys.
- **Return Value**: Normalized map; unsupported/falsy input yields `{}`.
- **Side Effects / Dependencies**: Pure; imports static `CATEGORIES`.
- **Usage Example**:
  ```js
  import { normalizeCategories } from '@/lib/categoryUtils';
  const categories = normalizeCategories(settings.categories);
  ```

#### `budgetGroupFor(category)`
- **Name & Signature**: `budgetGroupFor(category: unknown): 'Fixed' | 'Variable'`
- **File Path**: `lib/categoryUtils.js`
- **Purpose**: Assigns a simple budget group based on hard-coded category name allowlist.
- **Parameters / Props**: Category name (converted to trimmed string).
- **Return Value**: `'Fixed'` for Housing, Utilities, Insurance, Loan / EMI, Subscriptions, Childcare & School, Taxes; `'Variable'` otherwise.
- **Side Effects / Dependencies**: Pure.
- **Usage Example**:
  ```js
  import { budgetGroupFor } from '@/lib/categoryUtils';
  const group = budgetGroupFor(category);
  ```

#### `parseISO(s)`
- **Name & Signature**: `parseISO(s: string): Date`
- **File Path**: `lib/mandateSchedule.js`
- **Purpose**: Parses `YYYY-MM-DD` into UTC midnight. Used by recurrence date calculations.
- **Parameters / Props**: ISO date string; format validity is assumed (no explicit validation).
- **Return Value**: JavaScript `Date`; malformed input may create an invalid date.
- **Side Effects / Dependencies**: Pure.
- **Usage Example**:
  ```js
  import { parseISO } from '@/lib/mandateSchedule';
  const utcDate = parseISO('2027-01-15');
  ```

#### `dueDates(mandate, fromISO, toISO)`
- **Name & Signature**: `dueDates(mandate: Mandate, fromISO: string, toISO: string): string[]`
- **File Path**: `lib/mandateSchedule.js`
- **Purpose**: Lists recurrence dates within the inclusive query window, bounded above by mandate end date, anchored to the start day.
- **Parameters / Props**: Mandate uses `billing_cycle`, `start_date`, optional `end_date`; date bounds are `YYYY-MM-DD`.
- **Return Value**: Ordered ISO date strings; capped to a maximum of 1200 iterations. Unknown billing cycle falls back to monthly.
- **Side Effects / Dependencies**: Pure UTC date calculations; internal helpers `addMonths` and `iso`.
- **Usage Example**:
  ```js
  import { dueDates } from '@/lib/mandateSchedule';
  const dates = dueDates(mandate, '2027-01-01', '2027-12-31');
  ```

#### `isActiveOn(mandate, dateISO)`
- **Name & Signature**: `isActiveOn(mandate: Mandate, dateISO: string): boolean`
- **File Path**: `lib/mandateSchedule.js`
- **Purpose**: Tests active status and inclusive start/end date bounds.
- **Parameters / Props**: Mandate requires `status`, `start_date`, optional `end_date`; date string `YYYY-MM-DD`.
- **Return Value**: Boolean; false unless status is exactly `Active`.
- **Side Effects / Dependencies**: Pure lexical ISO date comparisons.
- **Usage Example**:
  ```js
  import { isActiveOn, todayISO } from '@/lib/mandateSchedule';
  if (isActiveOn(mandate, todayISO())) { /* count it */ }
  ```

#### `monthlyEquivalent(mandate)`
- **Name & Signature**: `monthlyEquivalent(mandate: Mandate): number`
- **File Path**: `lib/mandateSchedule.js`
- **Purpose**: Converts a cycle's charge amount to an equivalent monthly commitment.
- **Parameters / Props**: Mandate requires `amount_inr`, `billing_cycle`.
- **Return Value**: `amount_inr / cycle-month-count`, rounded to cents; unknown cycle treated as monthly.
- **Side Effects / Dependencies**: Pure.
- **Usage Example**:
  ```js
  import { monthlyEquivalent } from '@/lib/mandateSchedule';
  const monthly = monthlyEquivalent(mandate);
  ```

#### `nextDue(mandate, fromISO=todayISO())`
- **Name & Signature**: `nextDue(mandate: Mandate, fromISO?: string): string | null`
- **File Path**: `lib/mandateSchedule.js`
- **Purpose**: Finds the first due date on or after `fromISO`, searching a 14-month horizon; inactive mandate returns null.
- **Parameters / Props**: Mandate uses recurrence fields; optional start date defaults to India-local today.
- **Return Value**: ISO date string or `null` if inactive/no date within horizon.
- **Side Effects / Dependencies**: `dueDates`, `parseISO`, `todayISO`, UTC date arithmetic.
- **Usage Example**:
  ```js
  import { nextDue } from '@/lib/mandateSchedule';
  const next = nextDue(mandate);
  ```

#### `todayISO()`
- **Name & Signature**: `todayISO(): string`
- **File Path**: `lib/mandateSchedule.js`
- **Purpose**: Returns today's calendar date for Asia/Kolkata, correcting server UTC day-boundary differences.
- **Parameters / Props**: None.
- **Return Value**: `YYYY-MM-DD` string.
- **Side Effects / Dependencies**: Reads current time and formats with `Asia/Kolkata`.
- **Usage Example**:
  ```js
  import { todayISO } from '@/lib/mandateSchedule';
  const effectiveDate = todayISO();
  ```

#### `getSubCategories(category)` and `formatINR(n)`
- **Name & Signature**: `getSubCategories(category: string): string[]`; `formatINR(n: number|string): string`
- **File Path**: `lib/masterData.js`
- **Purpose**: `getSubCategories` returns the configured subcategory array or `[]`; `formatINR` renders localized currency using configured locale/code and up to two decimals.
- **Parameters / Props**: Category key; currency-convertible number.
- **Return Value**: Array or formatted currency string. Invalid/falsey amount in formatter becomes zero.
- **Side Effects / Dependencies**: Reads module `CATEGORIES` / `CURRENCY`; formatter uses `Intl.NumberFormat`.
- **Usage Example**:
  ```js
  import { getSubCategories, formatINR } from '@/lib/masterData';
  const choices = getSubCategories(category);
  const label = formatINR(125.5);
  ```

### API route handler reference

Route handler functions are public HTTP contracts. Examples below show the actual method/path; all protected handlers should continue household scoping and preserve current response shapes.

#### `GET(request)` — session
- **Name & Signature**: `GET(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/auth/session/route.js`
- **Purpose**: Reports whether requester is authenticated and allowlisted for AppShell's gate.
- **Parameters / Props**: `request` is accepted but not read.
- **Return Value**: 200 `{authenticated:true,authorized:true,user:{id,email},member:{display_name,role,household_id}}`; otherwise 401/403 `{authenticated,authorized:false,email,error}`.
- **Side Effects / Dependencies**: `requireMember()` and its auth/member database queries.
- **Usage Example**: `const status = await fetch('/api/v1/auth/session').then(r => r.json());`

#### `GET()` / `PUT(request)` — settings
- **Name & Signature**: `GET(): Promise<NextResponse>`; `PUT(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/settings/route.js`
- **Purpose**: Reads or updates singleton household master settings.
- **Parameters / Props**: PUT JSON body expects category object and arrays `properties`, `payment_modes`, `family_members`; optional `currency`, `defaults`.
- **Return Value**: GET row or static fallback; PUT upserted DB row. Error statuses: GET query/catch 500; PUT 401 unauthenticated, 400 malformed shape, 500 DB/catch.
- **Side Effects / Dependencies**: Supabase `app_settings` `id=1`; PUT writes `updated_at`, `updated_by`. Handler only calls `auth.getUser()` (not allowlist). Catch blocks use generic error response, not logs.
- **Usage Example**: `await fetch('/api/v1/settings', {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)});`

#### `GET(request)` / `POST(request)` — expense collection
- **Name & Signature**: `GET(request: Request): Promise<NextResponse>`; `POST(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/expenses/route.js`
- **Purpose**: Lists household expenses with filters or validates and creates a manual expense.
- **Parameters / Props**: GET URL parameters listed in API table. POST JSON expense fields listed under `validateExpense`.
- **Return Value**: GET `{expenses,total,limit,offset}`; POST 201 `{expense}`; auth errors; POST malformed JSON 400, invalid fields 422, DB errors 500.
- **Side Effects / Dependencies**: `requireMember`, settings query, expense select/insert.
- **Usage Example**:
  ```js
  const res = await fetch('/api/v1/expenses', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify(expense),
  });
  ```

#### `PATCH(request,{params})` / `DELETE(request,{params})` — expense item
- **Name & Signature**: `PATCH(request: Request, context: {params: Promise<{id:string}>}): Promise<NextResponse>`; `DELETE(request: Request, context: {params: Promise<{id:string}>}): Promise<NextResponse>`
- **File Path**: `app/api/v1/expenses/[id]/route.js`
- **Purpose**: Updates a fully validated expense row or deletes it, scoped to authenticated household.
- **Parameters / Props**: `params` is awaited; `id` is row id. PATCH body is full expense shape.
- **Return Value**: PATCH `{expense}`; DELETE `{deleted:true,id}`; validation 422, missing 404, query errors 500, auth error as supplied.
- **Side Effects / Dependencies**: `requireMember`, settings query for PATCH, database write.
- **Usage Example**: `await fetch('/api/v1/expenses/'+id,{method:'DELETE'});`

#### `GET()` / `POST(request)` — quick-add
- **Name & Signature**: `GET(): Promise<NextResponse>`; `POST(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/expenses/quick-add/route.js`
- **Purpose**: Lists active household templates or inserts an expense from a template.
- **Parameters / Props**: POST JSON `{template_id:string, amount_inr?:number, expense_date?:string}`.
- **Return Value**: GET `{templates}`; POST 201 `{expense}`; missing template id 400, absent template 404, invalid template fields 422, DB errors 500.
- **Side Effects / Dependencies**: `requireMember`, parallel template/settings reads, `validateExpense`, expense insert. Defaults date from a fixed +5.5h offset.
- **Usage Example**: `await fetch('/api/v1/expenses/quick-add',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({template_id:id,amount_inr:250})});`

#### `GET(request)` / `POST(request)` / `PATCH(request)` — subscriptions collection
- **Name & Signature**: `GET(request: Request): Promise<NextResponse>`; `POST(request: Request): Promise<NextResponse>`; `PATCH(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/subscriptions/route.js`
- **Purpose**: Reads, creates, or updates recurring mandate rows and adds monthly/next-due calculations.
- **Parameters / Props**: GET query filters in API table; POST full mandate fields; PATCH requires `id` plus any changed fields and merges with existing row.
- **Return Value**: GET `{mandates,summary:{total,active_count,monthly_commitment_inr}}`; create 201 `{mandate}`; patch `{mandate}`. Bad JSON/missing id/validation/duplicate/not found/database cases return 400/409/404/500 as implemented.
- **Side Effects / Dependencies**: `getMemberContext`, `getSettings`, database `recurring_mandates`; `validateMandate`, `isActiveOn`, `monthlyEquivalent`, `nextDue`, `todayISO`.
- **Usage Example**: `const data = await fetch('/api/v1/subscriptions?status=Active').then(r => r.json());`

#### `GET(request)` / `PUT(request)` — misrouted subscription item file
- **Name & Signature**: `GET(request: Request): Promise<NextResponse>`; `PUT(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/subscriptions/[id]/route.js`
- **Purpose**: These handlers are an accidental copy of the budget collection handlers; they do not read `params.id` or access mandates. Do not treat them as subscription item APIs.
- **Parameters / Props**: GET reads optional `year` query parameter; PUT reads JSON `{year,rows,replace?}`. The dynamic path segment is ignored.
- **Return Value**: GET returns budget-vs-actual for the authenticated household; PUT upserts/replaces budget lines and returns `{saved}`. The bodies duplicate `app/api/v1/budgets/route.js`.
- **Side Effects / Dependencies**: Same budget reads/writes, settings validation, and household auth as the budget collection route; runtime is Node.js.
- **Usage Example**: Do not call `/api/v1/subscriptions/:id` as an API until this file is replaced with intentional item handlers.

#### `GET(request)` / `PUT(request)` — budgets collection
- **Name & Signature**: `GET(request: Request): Promise<NextResponse>`; `PUT(request: Request): Promise<NextResponse>`
- **File Path**: `app/api/v1/budgets/route.js`
- **Purpose**: Returns annual budget actuals or upserts validated lines (optionally replacing all lines for that year).
- **Parameters / Props**: GET optional `year`; PUT JSON `{year:number,rows:BudgetLineInput[],replace?:boolean}`; max 500 rows.
- **Return Value**: GET budget-vs-actual payload and `has_budget`; PUT `{saved:number}`. Invalid body/rows 400, DB failure 500, auth response passthrough.
- **Side Effects / Dependencies**: `getMemberContext`, `getSettings`, budget and expense queries, upsert and optional deletes; `normalizeCategories`, `budgetGroupFor`, budget engine helpers.
- **Usage Example**: `const result = await fetch('/api/v1/budgets?year=2027').then(r => r.json());`

#### `GET(request)` — OAuth callback
- **Name & Signature**: `GET(request: Request): Promise<NextResponse>`
- **File Path**: `app/auth/callback/route.js`
- **Purpose**: Exchanges Supabase OAuth authorization code for a cookie session and redirects to dashboard.
- **Parameters / Props**: Request URL; reads `code` query and origin.
- **Return Value**: Redirect response to `${origin}/`, or `${origin}/?auth_error=1` on exchange error.
- **Side Effects / Dependencies**: Server Supabase client; `auth.exchangeCodeForSession(code)` updates cookies.
- **Usage Example**: Supabase OAuth redirect target is `${window.location.origin}/auth/callback`.

### Additional exported function details

#### `manifest()`
- **Name & Signature**: `manifest(): {name:string,short_name:string,description:string,start_url:string,display:string,background_color:string,theme_color:string,icons:Array<object>}`
- **File Path**: `app/manifest.js`
- **Purpose**: Supplies Next.js's web app manifest for standalone PWA-like presentation.
- **Parameters / Props**: None.
- **Return Value**: Manifest object for Household Ledger; one `/icon.svg` icon with SVG MIME type.
- **Side Effects / Dependencies**: None.
- **Usage Example**: Next.js consumes this route convention automatically; do not import it into page components.

#### `dynamic` and `runtime` route configuration exports
- **Name & Signature**: `dynamic: 'force-dynamic'`; `runtime: 'nodejs'`
- **File Path**: `app/api/v1/auth/session/route.js`, `app/api/v1/expenses/route.js`, `app/api/v1/expenses/quick-add/route.js` export `dynamic`; budget/subscriptions collection handlers and the misrouted subscriptions item handler export `runtime`.
- **Purpose**: Next.js route-segment configuration; selects dynamic rendering and/or Node.js execution for those routes.
- **Parameters / Props**: Not callable; static exported string literals.
- **Return Value**: N/A.
- **Side Effects / Dependencies**: Read by Next.js during route compilation/deployment.
- **Usage Example**: Add route-segment configuration only when required by the route; do not place these exports in utility modules.

#### `RootLayout({children})`
- **Name & Signature**: `RootLayout({children:ReactNode}): JSX.Element`
- **File Path**: `app/layout.jsx`
- **Purpose**: Defines root HTML language, metadata, viewport and app shell.
- **Parameters / Props**: Required page `children`.
- **Return Value**: `<html lang="en-IN"><body>` with skip link and `AppShell`.
- **Side Effects / Dependencies**: Imports global stylesheet and shell; exports static `metadata` and `viewport` objects.
- **Usage Example**: Next.js invokes automatically as the root layout; keep global providers here or inside AppShell.

### Functions exported as values/constants

These are also supported reuse APIs; exact values are described in section 5.

| Name & Signature | File Path | Purpose / Return |
|---|---|---|
| `CURRENCY`, `CATEGORIES`, `CATEGORY_NAMES`, `PROPERTIES`, `PAYMENT_MODES`, `FAMILY_MEMBERS`, `DEFAULTS`, `NAV_ITEMS` | `lib/masterData.js` | Configured static/runtime fallback values and nav list; values are objects/arrays, not functions. `DEFAULTS` may read `NEXT_PUBLIC_DEFAULT_PAYMENT_MODE`, `NEXT_PUBLIC_DEFAULT_PAID_FOR`, `NEXT_PUBLIC_DEFAULT_PROPERTY`. |
| `CYCLE_MONTHS` | `lib/mandateSchedule.js` | Cycle-to-month-count object: Monthly 1, Quarterly 3, Half-Yearly 6, Annual 12. |
| `BILLING_CYCLES`, `MANDATE_STATUSES`, `MANDATE_TYPES` | `lib/validateMandate.js` | Canonical array constants used by validation and mandate UI. |
| `dynamic` / `runtime` | API route files listed in the function reference | Next.js route-segment configuration strings; see route config entry above. |

### Internal-only helpers worth knowing (not importable)

- `components/AppShell.jsx`: `isActive(pathname,href)` is exact match for dashboard root and prefix match for other routes; private `SignIn` and `Blocked` present auth states.
- `components/ExpenseForm.jsx`: `makeBlank(defaults)` constructs form defaults; category changes clear subcategory.
- `components/ExpenseList.jsx`: `fmtDate(d)` uses `en-IN`; `Actions({e,onEdit,onDelete})` calls provided row callbacks.
- `components/ui/index.jsx`: internal `ALERT_ICONS` maps alert tones to Lucide icons.
- `lib/mandateSchedule.js`: `iso(Date)` returns the first ten chars of ISO timestamp; `addMonths(date,n,anchorDay)` clamps to end of month to preserve anchor-day intent.
- `app/api/v1/budgets/route.js`: private `parseYear(v)` accepts only integer years 2000–2100, otherwise null.
- `app/api/v1/subscriptions/route.js`: private `decorate(m)` adds `monthly_equivalent` and `next_due`.
- `app/budgets/page.jsx` / `app/subscriptions/page.jsx`: helpers/components shown above are page-local and should not be imported elsewhere without deliberate extraction.
- `tests/responsive.spec.js`: `mockApi(page,{session=MEMBER,status=200})` installs browser mocks for session and expense APIs and owns a local saved-row array; `noHorizontalOverflow(page)` asserts document scroll width is at most client width. Its viewport/session/expense/template constants are test fixtures, not app configuration.

## 5. Shared Types, API Contracts & Constants

There are no declared TS interfaces/types. The following are the actual inferred object contracts; keep API consumers aligned with these.

### Expense and template records

- **Expense row** (migration-backed): `{id: uuid, household_id: uuid, expense_date: date, month_num: generated smallint, category: string, sub_category: string, merchant: string|null, amount_inr: numeric(12,2), payment_mode: string, paid_for: string, property_location: string, notes: string|null, source_type: 'manual'|'quick_add'|'import'|'reconciliation'|'subscription', created_by: uuid|null, created_at: timestamptz}`. Migration 003 allows `subscription` in addition to original source types.
- **Expense create/update payload**: `expense_date`, `amount_inr`, `category`, `sub_category`, `merchant?`, `payment_mode`, `paid_for`, `property_location`, `notes?`. Validator normalizes nullable merchant/notes and rounds amount.
- **Quick-add template**: `{id,household_id,label,category,sub_category,merchant?,default_amount_inr:number|null,payment_mode,paid_for,property_location,sort_order,is_active,created_at}`.
- **Expense list response**: `{expenses: ExpenseRow[], total: number, limit: number, offset: number}`.
- **Validation errors**: keyed by field name; API returns `{error:string,fields:Record<string,string>}`.

### Settings and membership

- **Settings response/row**: `{id?,currency:{code,symbol,locale},categories:Record<string,string[]>,properties:string[],payment_modes:string[],family_members:string[],defaults:{payment_mode:string,paid_for:string,property_location:string},updated_at?,updated_by?}`. Fallback constants come from `config/household.config.json`.
- **Authorized member**: `{id,household_id,email,display_name,role:'admin'|'member',created_at}`. Auth lookup projects email/name/role/household id.
- **Session API**: success `{authenticated:true,authorized:true,user:{id,email},member:{display_name,role,household_id}}`; failure body includes `authenticated`, `authorized:false`, `email|null`, `error`.

### Mandates

- **Mandate row**: `{id,household_id,service_name,mandate_type:'subscription'|'emi'|'rental',category,sub_category:string|null,billing_cycle:'Monthly'|'Quarterly'|'Half-Yearly'|'Annual',amount_inr:number,payment_mode,paid_for:string|null,property_location:string|null,start_date:date,end_date:date|null,status:'Active'|'Paused'|'Completed',auto_capture:boolean,notes:string|null,created_at,updated_at}`.
- **Decorated mandate**: mandate row plus `monthly_equivalent:number` and `next_due:string|null`.
- **GET response**: `{mandates:DecoratedMandate[],summary:{total:number,active_count:number,monthly_commitment_inr:number}}`.
- **Supported validation enums**: `MANDATE_TYPES=['subscription','emi','rental']`; `BILLING_CYCLES=['Monthly','Quarterly','Half-Yearly','Annual']`; `MANDATE_STATUSES=['Active','Paused','Completed']`.
- `auto_capture` is stored as data; no automatic transaction/import job is implemented.

### Budget records and calculated response

- **Budget row**: `{id,household_id,budget_year:integer,category,sub_category:string,budget_group,baseline_inr:number,annual_budget_inr:number,monthly_budget_inr:number,notes:string|null,updated_at}`. Empty `sub_category` denotes category-level line; annual amount is the write-time source of truth and route recalculates monthly amount as annual / 12.
- **PUT input**: `{year,rows:[{category,sub_category?,budget_group?,baseline_inr?,annual_budget_inr,notes?}],replace?:boolean}`.
- **GET response**: `{year,rows:[budget line plus actual_inr,remaining_inr,utilization_pct],monthly:[{month,actual,budget}],totals:{annual_budget_inr,actual_inr,remaining_inr,utilization_pct},has_budget:boolean}`.
- **Potential drift:** the SQL migration's `budget_group` default is `"Living & Lifestyle"`, while `budgetGroupFor()` chooses `"Fixed"`/`"Variable"` on writes.

### Constants, config, environment

- `CURRENCY`: JSON config currency (default INR, `₹`, `en-IN`); used by `formatINR`.
- `CATEGORIES`: object mapping category names to subcategory arrays. `CATEGORY_NAMES` is `Object.keys(CATEGORIES)` at module initialization.
- Current `CATEGORIES` keys from `config/household.config.json`: `Housing & Utilities`, `Domestic Help & Services`, `Groceries & Daily Needs`, `Food & Dining Out`, `Health & Medical`, `Personal Care & Grooming`, `Shopping & Lifestyle`, `Transport & Vehicle`, `Travel & Outstation`, `Family & Gifting`, `Subscriptions & Financial`, `Wealth & Protection`. Use the config or live settings API as the source for exact subcategory arrays instead of copying lists into a feature.
- `PROPERTIES`, `PAYMENT_MODES`, `FAMILY_MEMBERS`: configured arrays; fallback lists in `masterData.js` used only if config section absent.
- `DEFAULTS`: per-field precedence is `NEXT_PUBLIC_DEFAULT_*` environment variable → JSON config value → first corresponding list item.
- `NAV_ITEMS`: six routes (`dashboard`, `expenses`, `subscriptions`, `budgets`, `reconciliation`, `assistant`) with label/href/icon/mobile layout. Account nav is added directly by AppShell, not this constant.
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`: required public Supabase config (see `.env.example`); these are anon/public credentials, never service-role secrets.
- `NEXT_PUBLIC_DB_SCHEMA`: browser DB schema fallback. `DB_SCHEMA`: server preferred schema.
- `NEXT_PUBLIC_DEFAULT_PAYMENT_MODE`, `NEXT_PUBLIC_DEFAULT_PAID_FOR`, `NEXT_PUBLIC_DEFAULT_PROPERTY`: optional master default overrides.
- `CYCLE_MONTHS`: cycle months map.
- `formatINR`: uses `Intl.NumberFormat(CURRENCY.locale,{style:'currency',currency:CURRENCY.code,...})`; fraction digits 0 for integer input, otherwise 2.

### Database entities, functions, and policies

Migrations reside in `supabase/migrations/`; the file `20261127061212_20261126000000_init_ecommerce.sql` is empty.

- `authorized_members`: email allowlist and household association, unique lower-case email, role check admin/member.
- `expenses`: household expense facts, positive amount, transfer/settlement exclusion constraint, household/date/category indexes, RLS CRUD membership policies.
- `quick_add_templates`: household presets with active/sort order indexes, RLS CRUD membership policies. `seed_quick_add_templates(h uuid)` inserts presets; one-time seed SQL is commented with setup instructions.
- `app_settings`: singleton `id=1` containing JSONB currency/categories/lists/defaults and update metadata. Current SQL grants `FOR ALL` to authenticated using `true`, unlike household membership policies.
- `recurring_mandates`: one unique service name per household, enum-like checks, positive amount, date range constraint, indexes, update timestamp trigger, membership RLS.
- `budgets`: unique household/year/category/subcategory line, 2000–2100 range, nonnegative amounts, household/year index, update timestamp trigger, membership RLS.
- SQL functions `current_household_ids()` and `is_household_member(h uuid)` are `SECURITY DEFINER` helpers used by RLS; `set_updated_at()` is a trigger function.
- Expense source check is expanded by subscriptions/budgets migration to include `subscription`.

## 6. Conventions & Extension Guidelines

- **Naming/layout:** App Router URLs follow directory/file names. API resources live below `app/api/v1/<resource>/route.js`; nested `[id]` segments are dynamic parameters. Keep resource-specific UI in `app/<resource>/page.jsx`, shared UI in `components/`, reusable domain helpers in `lib/`.
- **Imports:** `@/*` aliases repository root via `jsconfig.json`; prefer this alias for project modules. Generic primitives should be imported from `@/components/ui`.
- **Components/hooks:** React client components must start with `'use client'` when they use state/effects, browser APIs, or client hooks. Keep reusable hooks in shared components/provider modules and export them by name (`useSession`, `useSettings`). Avoid creating a second context or duplicate data-list source.
- **Settings/master lists:** Read editable settings through `useSettings()` on UI and `getSettings(supabase)` in protected server routes. Static `masterData.js` is the fallback/constants source, not a second live settings store.
- **API security:** Protected feature handlers should call `getMemberContext()` or `requireMember()` first, return its response immediately, and apply `household_id` to every query/mutation. Do not copy the unauthenticated settings route pattern for household-private data. Verify RLS policy scope when adding tables.
- **Validation/errors:** Validate on the server even when UI validates. Use shared `validateExpense` / `validateMandate` and preserve `{error,fields}` field errors. The expenses list query clamps pagination; maintain explicit status codes and generic user-safe database messages. No standard logger is configured.
- **Date/money rules:** Expense input is date-only `YYYY-MM-DD`; mandates use UTC ISO helpers for recurrence but `todayISO()` reports Asia/Kolkata date. Currency is INR-configurable; round monetary aggregates via `round2` and treat annual budget as source of truth.
- **CSS:** Shared variables and base styles in `app/globals.css`; subscriptions/budget-specific classes use `pl-` prefix in `app/planner.css`. Maintain mobile-first layouts, accessible labels/ARIA, visible focus, and existing 44px touch-target intention.
- **Tests:** Add/extend Playwright checks in `tests/responsive.spec.js`; existing tests mock session and expense APIs and cover six viewport classes, no horizontal overflow, navigation, touch targets, expense validation/save, and delete confirmation. Run `npm run test:responsive`; `npm run build` checks Next compilation.
- **Migrations/deploy:** Add schema changes as new timestamped SQL migrations; define indexes, constraints, grants, RLS policies and update triggers where appropriate. CI runs Supabase local DB startup, strict migration coverage, type generation comparison; staging deploys from `develop`, production is workflow-dispatch.
- **Dependency discipline:** Existing npm dependencies include Next/React/Supabase/Lucide/xlsx/Playwright. Do not add a framework, ORM, global state package, or validation dependency where current patterns suffice.
- **Known implementation gaps to account for:** `/api/v1/subscriptions/[id]` contains copied budget handlers; `budgets/generate/route.js` is a top-level fragment, not a POST handler; the subscriptions UI calls an unimplemented `/log` endpoint; the account settings handler is auth-only and SQL settings RLS is broadly authenticated. Fix and test these as separate feature/bug work before relying on them.
