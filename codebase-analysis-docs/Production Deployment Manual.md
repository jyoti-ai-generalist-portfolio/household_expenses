# Household Ledger — Complete Production Deployment Manual & Checklist (BYO Supabase + BYO LLM)

> **Stack:** Next.js 15 App Router (`pnpm`) · Common Vercel App (`production`-branch-only deploys) · Central Control-Plane Supabase (Tenant Registry) · Per-Household Bring Your Own Supabase (`household_expenses` schema) · Per-Household Bring Your Own LLM (AES-256-GCM encrypted)

---

## 0. Architecture Overview & Roles

Before starting, understand the **two distinct roles** and **two types of Supabase projects**:

| Component | Owned By | Purpose | Stores Household Financial Data? |
| :--- | :--- | :--- | :--- |
| **GitHub Repo + Common Vercel App** | Platform Operator (You) | Shared Next.js 15 UI + Server API routes deployed strictly from the `production` branch. | **No** (stateless compute) |
| **Control-Plane Supabase Project** | Platform Operator (You) | Lightweight routing directory (`household_tenants`, `household_member_directory`, encrypted `household_llm_configs`). Never holds any tenant `service_role` keys. | **No** (routing & encrypted LLM keys only) |
| **Household BYO Supabase Project** | Each Household Admin | Dedicated Postgres DB (`household_expenses` schema), Google OAuth session issuer, Row-Level Security (RLS), and zero-PII AI usage logs. | **Yes** (100% isolated per household) |
| **Household BYO LLM Keys** | Each Household Admin | Household's own Gemini / Groq / OpenRouter API keys, entered via `/account`, encrypted at rest with AES-256-GCM. | **No** (server-side inference only) |

### Sign-In & Request Flow (Why Existing RLS Works Unchanged)
1. User visits `https://<your-app>.vercel.app/login` and enters their email.
2. `POST /api/auth/start` looks up the email in your **Control-Plane Supabase**, sets an HMAC-signed `HttpOnly` cookie (`hl_tenant_ctx`), and starts Google OAuth directly against **that household's own Supabase**.
3. Google authenticates → Household Supabase issues a genuine JWT signed by **that household's** JWT secret → redirects to `/auth/callback`.
4. `/auth/callback` exchanges the code, double-verifies email membership in both Control-Plane and the household's `household_expenses.authorized_members`, and lands on `/`.
5. Every subsequent request reads the signed cookie and talks directly to the household's own Supabase using their own JWT — **all Postgres RLS policies and `security_invoker = true` views work natively**.

---

## 1. Pre-Flight Code & GitHub Branch Checklist (Deploy Only on `production`)

Complete these steps in VS Code / your local terminal before connecting Vercel.

- [ ] **1.1 Verify no secrets are committed to Git:**
  - Confirm `.env.local`, `.env`, and `.env*.local` are listed in `.gitignore`.
  - Run `git status` and `git ls-files | grep -E '\.env'` to verify no env file is tracked.
- [ ] **1.2 Verify clean local production build & Docker test:**
  ```bash
  pnpm install --frozen-lockfile
  pnpm build
  pnpm test:responsive
  ```
- [ ] **1.3 Add `vercel.json` to restrict deployments strictly to `production` & schedule Control-Plane keep-alive:**
  Create `vercel.json` at the repo root (see the separate code bundle) with:
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "git": {
      "deploymentEnabled": {
        "**": false,
        "production": true
      }
    },
    "crons": [
      {
        "path": "/api/cron/keepalive",
        "schedule": "0 6 */4 * *"
      }
    ]
  }
  ```
  > [!IMPORTANT]
  > Commit `vercel.json` to **`main` first**, then branch `production` from `main`. Because `vercel.json` is evaluated per branch on push, having it on `main` (and every branch cut from `main`) guarantees pushes to `main` or feature branches never trigger Vercel deployments or waste deployment quota. The cron runs every 4 days (days 1, 5, 9, 13, 17, 21, 25, 29 at 06:00 UTC) on Production only — safely inside Supabase's 7-day free-tier auto-pause window and 100% supported on Vercel Hobby.
- [ ] **1.4 Create and push the `production` branch from `main`:**
  ```bash
  git checkout main
  git pull origin main
  git checkout -b production
  git push -u origin production
  git checkout main
  ```
- [ ] **1.5 Configure GitHub Branch Protection on `production` (Recommended):**
  - Open **GitHub Repo → Settings → Branches → Add branch protection rule** (or Rulesets).
  - Branch name pattern: `production`.
  - Enable:
    - [x] **Require a pull request before merging** (so you promote `main` → `production` deliberately).
    - [x] **Block force pushes** and **Do not allow deletions**.

---

## 2. Platform Operator Setup — Control-Plane Supabase Project

This is **your** central registry database. Create it **once** for the entire platform.

### 2A. Create Supabase Account & Project
- [ ] **2.1** Sign up or sign in at [supabase.com](https://supabase.com/) (GitHub or email SSO; enable 2FA on your Supabase account).
- [ ] **2.2** Create an Organization (e.g., `Household Ledger Platform`).
- [ ] **2.3** Click **New Project**:
  - **Name:** `household-ledger-control-plane`
  - **Database Password:** Generate a strong 24+ character password and save it in your password manager.
  - **Region:** Pick the region closest to your primary users and Vercel function region (e.g., `ap-south-1` Mumbai for India/IST users, or `us-east-1`).
  - Wait ~2 minutes for provisioning to finish.

### 2B. Create Registry Schema & Lock Down RLS
- [ ] **2.4** Open **Supabase Dashboard → SQL Editor → New query**.
- [ ] **2.5** Paste and run `supabase/control-plane/001_tenant_registry.sql` (from the separate code bundle).
- [ ] **2.6** Verify in **Database → Tables** (`public` schema) that all four tables exist and show **RLS Enabled**:
  - `public.household_tenants`
  - `public.household_member_directory`
  - `public.household_llm_configs`
  - `public.control_plane_heartbeat`
- [ ] **2.7** Verify **Authentication → Policies** shows **0 policies** on all four tables (this intentionally blocks all `anon` and `authenticated` access; only your Vercel server using `CONTROL_PLANE_SERVICE_ROLE_KEY` can read/write them).

### 2C. Collect Control-Plane Credentials & Generate App Secrets
- [ ] **2.8** In **Control-Plane Supabase → Project Settings → API**, copy:
  - **Project URL** → `CONTROL_PLANE_SUPABASE_URL`
  - **`service_role` secret key** → `CONTROL_PLANE_SERVICE_ROLE_KEY`
  > [!CAUTION]
  > Never prefix `CONTROL_PLANE_SERVICE_ROLE_KEY` with `NEXT_PUBLIC_`. Never commit it to Git.
- [ ] **2.9** Generate three separate 256-bit (32-byte) cryptographic secrets locally:
  ```bash
  openssl rand -hex 32   # Use for TENANT_COOKIE_SECRET
  openssl rand -hex 32   # Use for LLM_CONFIG_ENCRYPTION_KEY
  openssl rand -hex 32   # Use for CRON_SECRET
  ```
  Store all three securely in your password manager — losing `LLM_CONFIG_ENCRYPTION_KEY` makes stored encrypted household LLM keys unreadable (households would need to re-enter them).

---

## 3. Vercel Production Setup (Strictly `production` Branch Only)

- [ ] **3.1** Sign in to [vercel.com](https://vercel.com/) with GitHub → **Add New → Project** → import your `household_expenses` repository.
- [ ] **3.2** Configure **Build & Development Settings** (before clicking Deploy):
  - **Framework Preset:** `Next.js`
  - **Install Command:** `pnpm install --frozen-lockfile`
  - **Build Command:** `pnpm build`
  - **Node.js Version:** `22.x` (in Project Settings → General)
- [ ] **3.3** Configure **Environment Variables** (**Settings → Environment Variables**) — scope to **Production** only:

  | Variable | Scope | Secret? | Example / Value | Purpose |
  | :--- | :--- | :---: | :--- | :--- |
  | `NEXT_PUBLIC_APP_URL` | Production | No | `https://<your-app>.vercel.app` (or custom domain) | Canonical HTTPS origin for OAuth callbacks |
  | `DEFAULT_DB_SCHEMA` | Production | No | `household_expenses` | Default schema in tenant Supabase projects |
  | `CONTROL_PLANE_SUPABASE_URL` | Production | Server | `https://<cp-ref>.supabase.co` | Central registry Supabase URL |
  | `CONTROL_PLANE_SERVICE_ROLE_KEY` | Production | **YES** | `eyJ...` or `sb_secret_...` | Server-only access to registry + encrypted LLM configs |
  | `TENANT_COOKIE_SECRET` | Production | **YES** | 64-char hex from `openssl rand -hex 32` | HMAC-SHA256 signing key for `hl_tenant_ctx` cookie |
  | `LLM_CONFIG_ENCRYPTION_KEY` | Production | **YES** | 64-char hex from `openssl rand -hex 32` | AES-256-GCM encryption key for BYO LLM API keys |
  | `CRON_SECRET` | Production | **YES** | 64-char hex from `openssl rand -hex 32` | Automatically sent by Vercel Cron as `Authorization: Bearer <CRON_SECRET>` to `/api/cron/keepalive` |
  | `ALLOW_PLATFORM_LLM_FALLBACK` | Production | No | `false` | Keep `false` for pure BYO-LLM (`true` enables fallback keys below) |
  | `LLM_TIMEOUT_MS` | Production | No | `12000` | Default per-LLM request timeout (ms) |
  | `AI_SEND_MERCHANTS` | Production | No | `false` | Default privacy setting (exclude merchant names from LLM prompts) |
  | *(Optional)* `GEMINI_API_KEY` | Production | **YES** | *(only if `ALLOW_PLATFORM_LLM_FALLBACK=true`)* | Optional operator fallback LLM #1 |
  | *(Optional)* `LLM1_MODEL` | Production | No | `gemini-2.5-flash-lite` | Optional fallback model #1 |
  | *(Optional)* `LLM2_PROVIDER` | Production | No | `groq` or `openrouter` | Optional fallback provider #2 |
  | *(Optional)* `LLM2_API_KEY` | Production | **YES** | *(only if `ALLOW_PLATFORM_LLM_FALLBACK=true`)* | Optional operator fallback LLM #2 |
  | *(Optional)* `LLM2_MODEL` | Production | No | `openai/gpt-oss-120b` | Optional fallback model #2 |

  > [!NOTE]
  > Notice `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are **no longer static Vercel env vars** in BYO multi-tenant mode — each household's URL and anon key are resolved dynamically from the Control-Plane DB! (Keep them only in local `.env.local` if you still want single-tenant local Docker testing.)

- [ ] **3.4** Complete the initial import/deploy, then immediately lock the Git branch settings:
  1. Go to **Vercel Project → Settings → Git → Production Branch**.
  2. Change Production Branch from `main` to **`production`** → click **Save**.
  3. *(Belt-and-suspenders guardrail)* Go to **Settings → Git → Ignored Build Step** → select **Run my Bash script** → enter:
     ```bash
     if [ "$VERCEL_GIT_COMMIT_REF" = "production" ]; then exit 1; else exit 0; fi
     ```
     *(In Vercel, exit `1` = proceed with build; exit `0` = skip/cancel build.)*
  4. Verify **Vercel Region**: **Settings → Functions → Function Region** → pick the same region as your Control-Plane Supabase (e.g. `bom1` Mumbai or `iad1` US East) to minimize latency.
- [ ] **3.5** *(Optional)* Custom Domain:
  - Go to **Settings → Domains** → add `app.yourdomain.com` → add the DNS `CNAME`/`A` record at your registrar → wait for automatic Let's Encrypt HTTPS certificate.
  - Update `NEXT_PUBLIC_APP_URL` in Vercel to `https://app.yourdomain.com` and redeploy.
- [ ] **3.6** Verify Branch-Only Trigger Behavior:
  - Push a minor doc/comment commit to `main` → check **Vercel → Deployments** and confirm **NO deployment was triggered**.
  - Merge `main` into `production` and push `production` → confirm Vercel **automatically builds and deploys to Production**.

---

## 4. Household Onboarding Manual — Bring Your Own Supabase (BYOS)

Repeat this checklist **once for every new household** joining the common Vercel app (starting with your own household as Tenant #1).

### 4A. Household Admin Creates Their Supabase Account & Project
- [ ] **4.1** Household admin signs up at [supabase.com](https://supabase.com/) (free tier supports 2 active projects, 500 MB DB, 50,000 MAU).
- [ ] **4.2** Click **New Project**:
  - **Name:** e.g., `smith-household-expenses`
  - **Database Password:** Strong unique password saved in the household's password manager.
  - **Region:** Closest to the household's location (e.g., `ap-south-1` Mumbai).
- [ ] **4.3** Copy from **Project Settings → API** (you will need these in Step 4G):
  - **Project URL:** `https://<HOUSEHOLD_PROJECT_REF>.supabase.co`
  - **`anon` / publishable key:** `eyJ...` (or `sb_publishable_...`)
  - **Never share the household's `service_role` key** with the platform operator — it is not needed!

### 4B. Apply Database Migrations & Expose Custom Schema
- [ ] **4.4** Run all `household_expenses` SQL migrations in sequence (including the AI usage analytics migration):
  - **Option 1 (Supabase CLI):**
    ```bash
    supabase login
    supabase link --project-ref <HOUSEHOLD_PROJECT_REF>
    supabase db push
    ```
  - **Option 2 (Supabase Dashboard):** Open **SQL Editor**, paste and run each `.sql` migration file in numeric order.
- [ ] **4.5** **CRITICAL — Expose the `household_expenses` schema:**
  - Go to **Household Supabase Dashboard → Project Settings → API → Data API Settings → Exposed schemas**.
  - Add `household_expenses` to the list and click **Save**.
  - *(If skipped, all PostgREST queries return HTTP 404 or empty arrays.)*
- [ ] **4.6** Verify tables & views exist under the `household_expenses` schema (`authorized_members`, `ai_chat_usage_logs`, `v_ai_usage_monthly_stats`, `v_ai_usage_by_provider_model`, `v_ai_usage_by_member`, plus your expenses/budgets tables) and confirm **RLS is enabled** on all tables.

### 4C. Configure Household's Own Google OAuth 2.0 Credentials (BYO Google OAuth)
Each household creates its own isolated Google Cloud OAuth 2.0 Client ID (free, no billing required):

- [ ] **4.7** Household admin opens [Google Cloud Console](https://console.cloud.google.com/) → creates a project (e.g., `Smith Household Ledger`) → **APIs & Services → OAuth consent screen**:
  - User Type: **External** (configure App Name, User Support Email, Developer Contact Email).
  - Add Scopes: `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`.
  - Under **Audience / Test users**: either **Publish** the app to **In production**, OR keep it in **Testing** mode and add every household family member's Gmail address under **Test users** (up to 100 users — ideal for a private family household without Google verification!).
- [ ] **4.8** Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**:
  - **Authorized JavaScript origins:**
    - `https://<your-common-app>.vercel.app` (and your custom domain if configured)
    - `http://localhost:3000` *(only if testing locally against this Supabase project)*
  - **Authorized redirect URIs:**
    - `https://<HOUSEHOLD_PROJECT_REF>.supabase.co/auth/v1/callback`
  - Click **Create** and copy the **Client ID** and **Client Secret** (these stay strictly inside the household's own Supabase project — never shared with the platform operator).

### 4D. Configure Household Supabase Authentication
- [ ] **4.9** **Enable Google Provider:**
  - **Household Supabase → Authentication → Providers → Google** → toggle **Enabled** ON → paste Google **Client ID** and **Client Secret** → **Save**.
- [ ] **4.10** **Configure Auth URLs:**
  - **Household Supabase → Authentication → URL Configuration**:
    - **Site URL:** `https://<your-common-app>.vercel.app`
    - **Redirect URLs:** add:
      - `https://<your-common-app>.vercel.app/auth/callback`
      - `http://localhost:3000/auth/callback` *(only for local dev)*
  - Click **Save**.

### 4E. Seed the First Household Admin in the Household's Supabase
- [ ] **4.11** Run once in the **Household's Supabase SQL Editor** (replace email and display name — **must be lowercase**):
  ```sql
  insert into household_expenses.authorized_members (household_id, email, display_name, role)
  values (
    gen_random_uuid(),
    lower('household.admin@gmail.com'),
    'Primary Admin',
    'admin'
  )
  returning household_id, email, role;
  ```
- [ ] **4.12** **Copy the returned `household_id` UUID** — you MUST use this exact UUID when registering the household in the Control-Plane DB below.

### 4F. Register the Household in the Control-Plane Supabase
- [ ] **4.13** Open the **Platform Operator's Control-Plane Supabase → SQL Editor** and run:
  ```sql
  insert into public.household_tenants (
    household_id,
    household_name,
    admin_email,
    supabase_url,
    supabase_anon_key,
    db_schema
  )
  values (
    '<PASTE_HOUSEHOLD_ID_FROM_STEP_4.11>'::uuid,
    'Smith Household',
    lower('household.admin@gmail.com'),
    'https://<HOUSEHOLD_PROJECT_REF>.supabase.co',
    '<HOUSEHOLD_SUPABASE_ANON_KEY>',
    'household_expenses'
  )
  returning household_id, household_name, admin_email, status;
  ```
  - The database trigger automatically inserts `admin_email` into `public.household_member_directory` with `role = 'admin'`.
- [ ] **4.14** Additional household members:
  - Once the admin logs in, they add family members (`member` or `admin`) from the in-app **Account & Admin (`/account`)** page.
  - The app writes the member to BOTH the household's `household_expenses.authorized_members` AND syncs their email to Control-Plane `public.household_member_directory` so family members can also log in via the common Vercel URL!

---

## 5. Bring Your Own LLM (BYO-LLM) Setup Checklist (Per Household)

Direct database queries (e.g., *"How much did I spend this month?"*) work with **0 LLM tokens** even before any API keys are added. To enable generative AI insights with automatic primary → failover routing:

- [ ] **5.1 Obtain Primary LLM Key (Free Tier — Google Gemini):**
  - Household admin visits [Google AI Studio](https://aistudio.google.com/apikey) → **Create API Key** → copy `GEMINI_API_KEY`.
  - Recommended model: `gemini-2.5-flash-lite` (or `gemini-3.5-flash-lite`).
- [ ] **5.2 Obtain Failover LLM Key (Optional Free Tier — Groq or OpenRouter):**
  - **Groq:** [console.groq.com/keys](https://console.groq.com/keys) → Create API Key → model e.g. `openai/gpt-oss-120b`.
  - **OpenRouter:** [openrouter.ai/keys](https://openrouter.ai/keys) → Create API Key → model e.g. `meta-llama/llama-3.3-70b-instruct:free`.
- [ ] **5.3 Save Keys in the App (`/account` → AI / LLM Configuration):**
  - Sign in as the household `admin` → navigate to `/account` → **AI / LLM Settings**.
  - Select Provider #1 + Model #1 + paste API Key #1 (and optionally Provider #2 + Model #2 + API Key #2).
  - Set `Timeout (ms)` (default `12000`) and `Send Merchant Names to LLM` (`false` recommended for privacy).
  - Click **Save**.
- [ ] **5.4 Verify Encryption at Rest:**
  - In **Control-Plane Supabase → Table Editor → `household_llm_configs`**, confirm `llm1_api_key_enc` and `llm2_api_key_enc` contain `iv:tag:ciphertext` base64 strings — **never plaintext API keys**.
  - Refresh `/account` in the browser and verify the UI shows only a masked preview (e.g. `••••a1b2`) and never returns raw keys in Network responses.

---

## 6. Local Development & Docker Pre-Production Parity

- [ ] **6.1** Copy `.env.example` → `.env.local` and populate:
  - `NEXT_PUBLIC_APP_URL=http://localhost:3000`
  - `CONTROL_PLANE_SUPABASE_URL` & `CONTROL_PLANE_SERVICE_ROLE_KEY` (use a dev/staging Control-Plane project — never point local dev at production!)
  - `TENANT_COOKIE_SECRET` & `LLM_CONFIG_ENCRYPTION_KEY` (local dev random 64-char hex strings)
  - `DEFAULT_DB_SCHEMA=household_expenses`
- [ ] **6.2** Start locally or via Docker and verify end-to-end:
  ```bash
  pnpm install
  pnpm dev
  # Or Docker production-parity check:
  docker compose up --build
  ```
- [ ] **6.3** Ensure `http://localhost:3000/auth/callback` is temporarily listed in your **dev** household Supabase Redirect URLs (remove localhost from real production household Supabase projects).

---

## 7. Reference SQL Queries (Tenant Analytics & Control-Plane Ops)

### A. Monthly AI Usage Analytics (Run in Each Household's Supabase SQL Editor)
The migration creates `security_invoker = true` views that respect admin RLS:

```sql
-- Monthly usage comparison (IST calendar months)
select *
from household_expenses.v_ai_usage_monthly_stats
order by usage_month desc;

-- Usage by provider & model for a specific month
select *
from household_expenses.v_ai_usage_by_provider_model
where usage_month = '2026-12'
order by total_tokens desc;

-- Usage by household member for a specific month
select *
from household_expenses.v_ai_usage_by_member
where usage_month = '2026-12'
order by total_tokens desc;
```

### B. Control-Plane Administration (Run in Platform Operator's Control-Plane Supabase)
```sql
-- List all onboarded households and member counts
select
  t.household_id,
  t.household_name,
  t.admin_email,
  t.supabase_url,
  t.status,
  count(m.id) as member_count,
  (l.household_id is not null) as has_byo_llm
from public.household_tenants t
left join public.household_member_directory m on m.household_id = t.household_id
left join public.household_llm_configs l on l.household_id = t.household_id
group by t.household_id, l.household_id
order by t.created_at desc;

-- Suspend a household (blocks login & API access immediately after cache TTL)
update public.household_tenants
set status = 'suspended'
where household_id = '<HOUSEHOLD_UUID>'::uuid;

-- Update a household's rotated Supabase anon key
update public.household_tenants
set supabase_anon_key = '<NEW_ANON_KEY>'
where household_id = '<HOUSEHOLD_UUID>'::uuid;
```

---

## 8. Production Security, Isolation & Functional Smoke Tests

Run these checks immediately after deploying to `production`:

- [ ] **8.1 Branch-Only Deployment Check:**
  - Push a test commit to `main` → confirm Vercel does **not** start a build.
  - Merge `main` → `production` and push → confirm Vercel builds and promotes to Production.
- [ ] **8.2 Secret Leakage Check (DevTools Audit):**
  - Open `https://<your-app>.vercel.app` → Browser DevTools → **Network** & **Sources**.
  - Confirm NONE of the following appear in JS bundles, HTML, or API responses:
    - `CONTROL_PLANE_SERVICE_ROLE_KEY`
    - `TENANT_COOKIE_SECRET`
    - `LLM_CONFIG_ENCRYPTION_KEY`
    - Any household's plaintext `GEMINI_API_KEY` or `LLM2_API_KEY`
- [ ] **8.3 Multi-Tenant Routing & Cross-Tenant Isolation Check:**
  - Onboard 2 test households (Household A and Household B with separate Supabase projects).
  - Sign in as Admin A → create an expense → verify it appears ONLY in Household A's Supabase.
  - Sign out, sign in as Admin B → verify Household A's expense is completely absent and DevTools network requests target Household B's Supabase URL.
  - **Tamper test:** Attempt to type Admin A's email on `/login`, then authenticate in Google using Admin B's Google account → verify `/auth/callback` rejects with `403 Blocked` and clears cookies.
- [ ] **8.4 Cookie Security Check:**
  - In DevTools → Application → Cookies, confirm `hl_tenant_ctx` has `HttpOnly: ✓`, `Secure: ✓`, `SameSite: Lax`.
- [ ] **8.5 Allowlist & RBAC Check:**
  - Non-allowlisted email on `/login` → generic error (no tenant URL leaked).
  - Household `member` login → `/assistant` shows Chat only (no Admin AI Usage tab); `GET /api/v1/chat/usage` returns HTTP `403`; `GET/PUT /api/v1/settings/llm` returns HTTP `403`.
  - Household `admin` login → AI Usage Dashboard loads KPIs, provider bars, member breakdown, daily trends, failure/fallback counts, monthly comparison, chat-wise breakdown, and **Export CSV** works.
- [ ] **8.6 Tiered AI Router & Zero-PII Check:**
  - Tap **"How much did I spend this month?"** → verify badge says `Direct DB Query (0 LLM tokens)`.
  - Ask **"Why was spending high recently?"** → verify badge says `Free LLM #1` or `Free LLM #2` with token count, using **that household's** BYO API key.
  - Inspect `household_expenses.ai_chat_usage_logs` in the **household's** Supabase:
    - Direct DB row has `response_source = 'db_query'` and `NULL` token columns.
    - LLM row has `response_source = 'llm'`, `llm_provider`, `model_used`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `token_count_source`.
    - On failover, failed row (`attempt_status = 'failed'`) and fallback row (`is_fallback_attempt = true`) share `request_id`.
    - **Zero prompt text, response text, or email addresses** exist in the table.
- [ ] **8.7 Control-Plane Keep-Alive Cron Check:**
  - Verify **Vercel Project → Settings → Cron Jobs** lists `/api/cron/keepalive` on schedule `0 6 */4 * *`.
  - Confirm unauthenticated requests are rejected (`401`):
    ```bash
    curl -i https://<your-app>.vercel.app/api/cron/keepalive
    ```
  - Confirm authenticated ping succeeds (`200`) and increments `ping_count` in Control-Plane `public.control_plane_heartbeat`:
    ```bash
    curl -i -H "Authorization: Bearer <YOUR_CRON_SECRET>" https://<your-app>.vercel.app/api/cron/keepalive
    ```

---

## 9. Cross-Network Mobile Browser Testing Checklist

Test from a physical smartphone on **mobile cellular data (4G/5G)** (disconnected from laptop/home Wi-Fi):

- [ ] **9.1 Android Chrome & iOS Safari Sign-In:**
  - Open `https://<your-app>.vercel.app` over cellular data.
  - Enter household email → tap **Continue with Google** → verify OAuth completes and lands on `/` with no `localhost` redirects or cookie loops.
  - Refresh and navigate across **Dashboard → Expenses → AI Assistant → More → Budgets → Account**; confirm session persists.
- [ ] **9.2 Mobile Keyboard & Responsive Viewport:**
  - On Android Chrome and iOS Safari, tap the `/assistant` input box:
    - iOS Safari does **not** auto-zoom (`font-size >= 16px`).
    - Input box and Send button stay usable above the soft keyboard with no horizontal page overflow.
  - Verify `pnpm test:responsive` passes across `360×800`, `390×844`, `768×1024`, `1024×768`, `1366×768`, and `1920×1080`.
- [ ] **9.3 Mobile Admin CSV Export & BYO-LLM Settings:**
  - Export AI Usage CSV on mobile browser and verify clean file download.
  - Update BYO LLM settings in `/account` on mobile and verify save confirmation.
- [ ] **9.4 Optional PWA Add to Home Screen:**
  - Confirm full usability in standard mobile browser, and optionally test **Add to Home Screen** on Android Chrome / iOS Safari (title, theme color, icon).

---

## 10. Day-2 Operations, Free-Tier Pitfalls & Rollback Runbook

### A. Day-to-Day Release Workflow
```bash
# 1. Develop & test locally/Docker on main (does NOT deploy to Vercel)
git checkout main
# ... make changes, test in Docker, commit & push to main ...
git push origin main

# 2. Promote tested code to production (triggers Vercel Production deploy)
git checkout production
git merge --ff-only main   # Or open & merge a GitHub PR: main -> production
git push origin production
git checkout main
```

### B. Free-Tier Keep-Alive & Auto-Pause Handling
> [!WARNING]
> **Supabase Free-Tier Auto-Pause (7 Days Inactivity):**
> Supabase free-tier projects automatically pause after **7 consecutive days of no database activity**.
> - **Control-Plane DB (Automated):** Protected by the Vercel Cron job (`/api/cron/keepalive`, schedule `0 6 */4 * *` — every 4 days at 06:00 UTC), which performs a lightweight read+write heartbeat on `public.control_plane_heartbeat`. Check **Vercel → Settings → Cron Jobs** (or query `select * from public.control_plane_heartbeat;`) anytime to confirm recent pings. Once you upgrade your Control-Plane Supabase to Pro, you can remove the `"crons"` block from `vercel.json`, delete `app/api/cron/keepalive/route.js`, and remove `CRON_SECRET`.
> - **Household BYO DBs:** Inform each household admin that if nobody in their family opens the app for 7 days, their own free-tier Supabase project will pause and must be unpaused from their Supabase Dashboard (**Restore project**).

### C. Instant Rollback Procedure
- **App Rollback:** Go to **Vercel Dashboard → Project → Deployments** → click `...` on the last known-good `production` deployment → **Instant Rollback** (takes seconds, no rebuild required).
- **Git Sync:** Revert the bad commit on `main` and promote the revert PR to `production`.

### D. Troubleshooting Quick Reference

| Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| PostgREST returns `404` or empty results after login | `household_expenses` schema not exposed in Household Supabase | **Household Supabase → Project Settings → API → Exposed schemas** → add `household_expenses` → Save. |
| Redirected to `localhost:3000` after Google login | Household Supabase **Site URL** still set to `localhost` | Update **Authentication → URL Configuration → Site URL** to `https://<your-app>.vercel.app`. |
| `redirect_uri_mismatch` error from Google | Missing callback URI in the household's Google Cloud Console | Add `https://<HOUSEHOLD_REF>.supabase.co/auth/v1/callback` to Authorized Redirect URIs in the household's OAuth client. |
| `403 Blocked` immediately after Google login | Email mismatch between Google account and `authorized_members`, or uppercase email | Verify lowercase email exists in BOTH `household_expenses.authorized_members` and Control-Plane `public.household_member_directory`. |
| Login succeeds, then redirects back to `/login` loop | `hl_tenant_ctx` cookie rejected (mismatched `TENANT_COOKIE_SECRET` or HTTP instead of HTTPS) | Verify `TENANT_COOKIE_SECRET` is set in Vercel Production env and site is accessed over `https://`. |
| AI Assistant says `LLM not configured` | Household admin hasn't added BYO API keys yet (and `ALLOW_PLATFORM_LLM_FALLBACK=false`) | Admin adds Gemini / Groq / OpenRouter keys in `/account → AI / LLM Settings`. |
| Keep-alive cron returns `401` or `307` in Vercel Logs | Missing `CRON_SECRET` in Vercel Production env, or `/api/cron/keepalive` missing from `middleware.js` `PUBLIC_PATHS` | Set `CRON_SECRET` in Vercel Production env and confirm `/api/cron/keepalive` is in `PUBLIC_PATHS`. |
| Push to `main` still triggered a Vercel build | `vercel.json` not yet on `main`, or Production Branch still set to `main` | Ensure `vercel.json` exists on `main` AND set **Vercel → Settings → Git → Production Branch = `production`**. |
