# Household Ledger — Setup, AI Usage Analytics & Deployment Guide

> Aligned with the checked-in Next.js 15 App Router + Supabase (`household_expenses` schema) + `pnpm` codebase.

---

## 1. Local Setup

1. **Install dependencies:**
   ```bash
   pnpm install
   ```
2. **Create `.env.local`** from [`.env.example`](.env.example) and populate your Supabase URL, anon key, custom schema (`household_expenses`), and optional free-tier LLM keys (`GEMINI_API_KEY`, `LLM2_API_KEY`).
   - Keep `GEMINI_API_KEY` and `LLM2_API_KEY` **server-only** (never add `NEXT_PUBLIC_`).
3. **Run database migrations** (including the new AI usage analytics migration):
   - Via Supabase CLI:
     ```bash
     supabase db push
     ```
   - Or run all the sql files in sequence in the **Supabase SQL Editor**.
4. **Expose the custom schema in Supabase:**
   - Go to **Supabase Dashboard → Project Settings → API → Exposed schemas**.
   - Ensure `household_expenses` is listed and saved (otherwise PostgREST queries return 404/empty).
5. **Start local dev server:**
   ```bash
   pnpm dev
   ```

---

## 2. Supabase Google OAuth & `authorized_members` Allowlist Setup

### A. Google Cloud Console (OAuth 2.0 Credentials)
1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
2. Add **Authorized JavaScript origins**:
   - `http://localhost:3000`
   - `https://<your-app>.vercel.app` (and your custom domain if used)
3. Add **Authorized redirect URI**:
   - `https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
4. Copy the generated **Client ID** and **Client Secret**.

### B. Supabase Authentication Configuration
1. **Enable Google Provider:**
   - **Supabase Dashboard → Authentication → Providers → Google** → Enable → paste Google **Client ID** and **Client Secret** → Save.
2. **Configure Redirect URLs (Local + Production):**
   - **Supabase Dashboard → Authentication → URL Configuration**:
     - **Site URL:** `https://<your-app>.vercel.app`
     - **Redirect URLs:** add all of:
       - `http://localhost:3000/auth/callback`
       - `https://<your-app>.vercel.app/auth/callback`
       - `https://*-<your-vercel-scope>.vercel.app/auth/callback` (optional, for Vercel preview deployments)

### C. Seed the First Household Admin in `authorized_members`
Run once in the **Supabase SQL Editor** (replace the email and display name with your own lowercase Gmail address):

```sql
insert into household_expenses.authorized_members (household_id, email, display_name, role)
values (
  gen_random_uuid(),
  lower('your.admin.email@gmail.com'),
  'Primary Admin',
  'admin'
);
```

- Additional family members can be added from the in-app **Account & Admin** (`/account`) page with role `member` or `admin`.
- Regular `member` accounts can use the AI Assistant normally, and their anonymized attempt metadata is logged — **only `admin` accounts** can view the aggregate **AI Usage Dashboard** or export usage CSVs (enforced by both `requireAdmin()` in `lib/authGuard.js` and Postgres RLS).

---

## 3. Monthly Statistics SQL Query (Reference)

The migration creates `security_invoker = true` views that respect admin RLS. You can query monthly household statistics directly in SQL Editor or via Supabase:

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

---

## 4. Free-Tier Production Deployment on Vercel (HTTPS)

1. Push your repository to GitHub (ensure `.env.local` is **not** committed).
2. Open [Vercel](https://vercel.com/) → **Add New → Project** → import your GitHub repo.
3. Verify build settings:
   - **Framework Preset:** Next.js
   - **Install Command:** `pnpm install`
   - **Build Command:** `pnpm build`
4. Add **Environment Variables** in Vercel (**Settings → Environment Variables**) for Production (and Preview if desired):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `DB_SCHEMA=household_expenses`
   - `NEXT_PUBLIC_DB_SCHEMA=household_expenses`
   - `GEMINI_API_KEY` (server-only)
   - `LLM1_MODEL` (e.g. `gemini-3.5-flash-lite`)
   - `LLM2_PROVIDER` (`groq` or `openrouter`)
   - `LLM2_API_KEY` (server-only)
   - `LLM2_MODEL` (e.g. `openai/gpt-oss-120b` for Groq or `meta-llama/llama-3.3-70b-instruct:free` for OpenRouter)
   - `LLM_TIMEOUT_MS=12000`
   - `AI_SEND_MERCHANTS=false`
5. Click **Deploy**. Vercel automatically provisions a public **HTTPS** URL (`https://<your-app>.vercel.app`).
6. Confirm that exact production HTTPS URL is set in **Supabase Auth → URL Configuration** (`Site URL` and `Redirect URLs`) and **Google Cloud Console → Authorized JavaScript origins**.
7. **Security sanity check:** Open browser DevTools → Sources / Network on the deployed site and verify neither `GEMINI_API_KEY` nor `LLM2_API_KEY` appears in any client bundle or response payload.

---

## 5. Cross-Network Mobile Browser Testing Checklist

Perform these checks from a physical phone connected to **mobile cellular data (4G/5G)** — i.e., a completely different network from your laptop/Wi-Fi:

1. **Android Chrome & iOS Safari Sign-In:**
   - Open `https://<your-app>.vercel.app` over cellular data.
   - Tap **Continue with Google** → verify OAuth completes and returns to `/` without localhost redirects or cookie loops.
   - Refresh the page and navigate between **Dashboard → Expenses → AI Assistant → More → Budgets**; verify the session persists.
2. **Allowlist & Admin Access Control:**
   - Sign in with a non-allowlisted Google account → verify the **403 Blocked** screen renders cleanly.
   - Sign in with a regular `member` account → verify `/assistant` shows Chat only (no Admin AI Usage tab) and `GET /api/v1/chat/usage` returns HTTP `403`.
   - Sign in with an `admin` account → verify the **AI Usage (Admin)** tab loads monthly KPIs, provider bars, member breakdown, daily trends, failure/fallback counts, monthly comparison, chat-wise breakdown, and **Export CSV** downloads cleanly on mobile.
3. **Tiered AI Router & Zero-PII Usage Verification:**
   - Tap quick prompt **"How much did I spend this month?"** → verify badge says `Direct DB Query (0 LLM tokens)`.
   - Ask **"Why was spending high recently?"** → verify badge says `Free LLM #1` or `Free LLM #2` with token count.
   - Verify in Supabase Table Editor (`household_expenses.ai_chat_usage_logs`):
     - Direct DB query row has `response_source = 'db_query'` and `NULL` token columns.
     - LLM row has `response_source = 'llm'`, `llm_provider`, `model_used`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `token_count_source`.
     - If failover occurs, both the failed attempt (`attempt_status = 'failed'`) and the fallback attempt (`is_fallback_attempt = true`) have separate rows sharing `request_id`.
     - **No prompt text, response text, or email addresses** exist in the table.
4. **Mobile Keyboard & Responsive Viewport Verification:**
   - On Android Chrome and iOS Safari, tap the `/assistant` input box:
     - Confirm iOS Safari does **not** zoom in (`font-size: 16px`).
     - Confirm the input and Send button remain accessible above the on-screen keyboard and messages scroll smoothly without horizontal page overflow.
   - Run Playwright responsive checks locally:
     ```bash
     pnpm test:responsive
     ```
     (Covers `360×800`, `390×844`, `768×1024`, `1024×768`, `1366×768`, and `1920×1080`.)
5. **Optional Add to Home Screen (PWA-ready):**
   - Confirm the app works fully in the normal mobile browser without installation, and optionally test **Add to Home Screen** on Android Chrome / iOS Safari to verify the app title, theme color, and icon.
