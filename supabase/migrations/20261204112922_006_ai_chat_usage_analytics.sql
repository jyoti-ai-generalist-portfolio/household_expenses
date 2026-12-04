-- Migration: 006_ai_chat_usage_analytics
-- Tracks user-wise, chat-wise, provider/model-wise, daily, and monthly AI Assistant usage.
--
-- DESIGN GUARANTEES:
-- 1. Privacy: Stores usage metadata ONLY. Never stores prompts, responses, conversation history,
--    financial snapshots, or personal information (no email/name columns in the log table).
-- 2. Per-attempt recording: Every provider API attempt gets its own row tied together by
--    `request_id` (per user question) and `chat_id` (per conversation session).
-- 3. DB vs LLM clarity: Direct DB queries (`db_query`) and DB fallbacks (`db_fallback`) are
--    explicitly marked with NULL token counts; token counting applies ONLY to successful LLM calls.
-- 4. Actual vs estimated tokens: Tracks `token_count_source` ('provider' vs 'estimated');
--    never calculates assumed monetary costs.
-- 5. Admin-only household analytics: RLS restricts cross-member reads to household admins.

create table if not exists household_expenses.ai_chat_usage_logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,

  -- Opaque internal identifiers (no email/name PII stored in this table).
  user_id uuid references auth.users(id) on delete set null,
  member_id uuid references household_expenses.authorized_members(id) on delete set null,

  -- Conversation & turn grouping
  chat_id uuid not null,
  request_id uuid not null,
  turn_number integer not null default 1 check (turn_number >= 1 and turn_number <= 10000),
  attempt_number smallint not null default 1 check (attempt_number >= 1 and attempt_number <= 10),

  -- Execution classification
  response_source text not null
    check (response_source in ('db_query', 'llm', 'db_fallback')),
  route_used text not null
    check (route_used in ('direct', 'llm1', 'llm2', 'fallback')),
  attempt_status text not null default 'ok'
    check (attempt_status in ('ok', 'failed')),
  query_intent text,
  requested_tier smallint
    check (requested_tier is null or requested_tier in (1, 2)),

  -- Populated ONLY when response_source = 'llm'
  llm_provider text
    check (llm_provider is null or llm_provider in ('gemini', 'groq', 'openrouter')),
  model_used text,

  -- Failure & fallback telemetry (coarse category codes only; never raw provider error bodies)
  is_fallback_attempt boolean not null default false,
  fallback_from_provider text
    check (fallback_from_provider is null or fallback_from_provider in ('gemini', 'groq', 'openrouter')),
  fallback_reason text,
  error_kind text,
  http_status smallint check (http_status is null or (http_status >= 100 and http_status <= 599)),

  -- Token accounting: ONLY for successful LLM calls (NULL for DB queries, DB fallbacks, and failed attempts)
  prompt_tokens integer check (prompt_tokens is null or prompt_tokens >= 0),
  completion_tokens integer check (completion_tokens is null or completion_tokens >= 0),
  total_tokens integer check (total_tokens is null or total_tokens >= 0),
  token_count_source text
    check (token_count_source is null or token_count_source in ('provider', 'estimated')),

  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default now(),

  constraint chk_attempt_usage_fields check (
    (
      response_source in ('db_query', 'db_fallback')
      and attempt_status = 'ok'
      and llm_provider is null
      and model_used is null
      and prompt_tokens is null
      and completion_tokens is null
      and total_tokens is null
      and token_count_source is null
    )
    or
    (
      response_source = 'llm'
      and attempt_status = 'failed'
      and llm_provider is not null
      and model_used is not null
      and prompt_tokens is null
      and completion_tokens is null
      and total_tokens is null
      and token_count_source is null
    )
    or
    (
      response_source = 'llm'
      and attempt_status = 'ok'
      and llm_provider is not null
      and model_used is not null
      and total_tokens is not null
      and token_count_source is not null
    )
  )
);

comment on table household_expenses.ai_chat_usage_logs is
  'Privacy-preserving, per-attempt analytics log for AI Assistant usage. Stores metadata and LLM token counts only; never stores prompts, responses, or PII.';

-- Indexes for monthly, daily, member-wise, chat-wise, provider/model, and failure queries
create index if not exists idx_ai_usage_household_created
  on household_expenses.ai_chat_usage_logs (household_id, created_at desc);

create index if not exists idx_ai_usage_household_member_created
  on household_expenses.ai_chat_usage_logs (household_id, member_id, created_at desc);

create index if not exists idx_ai_usage_household_chat
  on household_expenses.ai_chat_usage_logs (household_id, chat_id, created_at asc);

create index if not exists idx_ai_usage_household_request
  on household_expenses.ai_chat_usage_logs (household_id, request_id, attempt_number asc);

create index if not exists idx_ai_usage_household_provider_model
  on household_expenses.ai_chat_usage_logs (household_id, response_source, llm_provider, model_used, created_at desc);

-- Row Level Security
alter table household_expenses.ai_chat_usage_logs enable row level security;

-- Any allowlisted household member can insert their own attempt records for their own household.
drop policy if exists "members insert own chat usage logs" on household_expenses.ai_chat_usage_logs;
create policy "members insert own chat usage logs"
  on household_expenses.ai_chat_usage_logs
  for insert
  to authenticated
  with check (
    household_expenses.is_household_member(household_id)
    and user_id = auth.uid()
    and (
      member_id is null
      or exists (
        select 1
        from household_expenses.authorized_members m
        where m.id = member_id
          and m.household_id = ai_chat_usage_logs.household_id
          and lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
    )
  );

-- Only authorised household administrators can read aggregate household usage across members.
-- Non-admin members cannot read other members' usage.
drop policy if exists "admins read household chat usage logs" on household_expenses.ai_chat_usage_logs;
create policy "admins read household chat usage logs"
  on household_expenses.ai_chat_usage_logs
  for select
  to authenticated
  using (household_expenses.is_household_admin(household_id));

-- Only household administrators can prune old usage logs.
drop policy if exists "admins delete household chat usage logs" on household_expenses.ai_chat_usage_logs;
create policy "admins delete household chat usage logs"
  on household_expenses.ai_chat_usage_logs
  for delete
  to authenticated
  using (household_expenses.is_household_admin(household_id));

-- ───────────────────────── Analytics Views (security_invoker = true enforces admin RLS) ─────────────────────────

-- 1. Monthly statistics query (month-over-month comparison)
create or replace view household_expenses.v_ai_usage_monthly_stats
with (security_invoker = true) as
select
  household_id,
  to_char(date_trunc('month', created_at at time zone 'Asia/Kolkata'), 'YYYY-MM') as usage_month,
  count(distinct chat_id) as total_chats,
  count(distinct request_id) as total_user_turns,
  count(*) filter (where response_source = 'db_query') as db_query_count,
  count(*) filter (where response_source = 'db_fallback') as db_fallback_count,
  count(*) filter (where response_source = 'llm') as total_llm_attempts,
  count(*) filter (where response_source = 'llm' and attempt_status = 'ok') as successful_llm_requests,
  count(*) filter (where response_source = 'llm' and attempt_status = 'failed') as failed_llm_attempts,
  count(*) filter (where is_fallback_attempt) as fallback_attempts,
  coalesce(sum(prompt_tokens) filter (where response_source = 'llm' and attempt_status = 'ok'), 0) as input_tokens,
  coalesce(sum(completion_tokens) filter (where response_source = 'llm' and attempt_status = 'ok'), 0) as output_tokens,
  coalesce(sum(total_tokens) filter (where response_source = 'llm' and attempt_status = 'ok'), 0) as total_tokens,
  coalesce(sum(total_tokens) filter (where token_count_source = 'provider'), 0) as provider_reported_tokens,
  coalesce(sum(total_tokens) filter (where token_count_source = 'estimated'), 0) as estimated_tokens
from household_expenses.ai_chat_usage_logs
group by household_id, 2
order by usage_month desc;

-- 2. Daily usage trends (IST calendar day)
create or replace view household_expenses.v_ai_usage_daily_trends
with (security_invoker = true) as
select
  household_id,
  to_char((created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') as usage_date,
  count(distinct chat_id) as total_chats,
  count(distinct request_id) as total_user_turns,
  count(*) filter (where response_source = 'db_query') as db_query_count,
  count(*) filter (where response_source = 'llm' and attempt_status = 'ok') as successful_llm_requests,
  count(*) filter (where response_source = 'llm' and attempt_status = 'failed') as failed_llm_attempts,
  count(*) filter (where is_fallback_attempt) as fallback_attempts,
  coalesce(sum(prompt_tokens), 0) as input_tokens,
  coalesce(sum(completion_tokens), 0) as output_tokens,
  coalesce(sum(total_tokens), 0) as total_tokens
from household_expenses.ai_chat_usage_logs
group by household_id, 2
order by usage_date desc;

-- 3. Usage by provider and model (monthly)
create or replace view household_expenses.v_ai_usage_by_provider_model
with (security_invoker = true) as
select
  household_id,
  to_char(date_trunc('month', created_at at time zone 'Asia/Kolkata'), 'YYYY-MM') as usage_month,
  response_source,
  llm_provider,
  model_used,
  count(*) as total_attempts,
  count(*) filter (where attempt_status = 'ok') as succeeded,
  count(*) filter (where attempt_status = 'failed') as failed,
  count(*) filter (where is_fallback_attempt) as fallback_attempts,
  coalesce(sum(prompt_tokens), 0) as input_tokens,
  coalesce(sum(completion_tokens), 0) as output_tokens,
  coalesce(sum(total_tokens), 0) as total_tokens,
  round(avg(latency_ms))::integer as avg_latency_ms
from household_expenses.ai_chat_usage_logs
group by household_id, 2, response_source, llm_provider, model_used;

-- 4. Usage by household member (joins display_name at read time; no PII stored in log table)
create or replace view household_expenses.v_ai_usage_by_member
with (security_invoker = true) as
select
  l.household_id,
  to_char(date_trunc('month', l.created_at at time zone 'Asia/Kolkata'), 'YYYY-MM') as usage_month,
  l.member_id,
  coalesce(m.display_name, 'Member ' || left(coalesce(l.member_id::text, l.user_id::text, 'unknown'), 6)) as member_label,
  count(distinct l.chat_id) as total_chats,
  count(distinct l.request_id) as total_user_turns,
  count(*) filter (where l.response_source = 'db_query') as db_query_count,
  count(*) filter (where l.response_source = 'llm' and l.attempt_status = 'ok') as successful_llm_requests,
  count(*) filter (where l.response_source = 'llm' and l.attempt_status = 'failed') as failed_llm_attempts,
  coalesce(sum(l.prompt_tokens), 0) as input_tokens,
  coalesce(sum(l.completion_tokens), 0) as output_tokens,
  coalesce(sum(l.total_tokens), 0) as total_tokens
from household_expenses.ai_chat_usage_logs l
left join household_expenses.authorized_members m
  on m.id = l.member_id
  and m.household_id = l.household_id
group by l.household_id, 2, l.member_id, m.display_name, l.user_id;

-- 5. Chat-wise usage
create or replace view household_expenses.v_ai_usage_by_chat
with (security_invoker = true) as
select
  l.household_id,
  l.chat_id,
  l.member_id,
  coalesce(m.display_name, 'Member ' || left(coalesce(l.member_id::text, l.user_id::text, 'unknown'), 6)) as member_label,
  count(distinct l.request_id) as total_turns,
  count(*) filter (where l.response_source = 'db_query') as db_query_count,
  count(*) filter (where l.response_source = 'db_fallback') as db_fallback_count,
  count(*) filter (where l.response_source = 'llm' and l.attempt_status = 'ok') as successful_llm_requests,
  count(*) filter (where l.response_source = 'llm' and l.attempt_status = 'failed') as failed_llm_attempts,
  array_remove(array_agg(distinct l.model_used), null) as models_used,
  coalesce(sum(l.prompt_tokens), 0) as input_tokens,
  coalesce(sum(l.completion_tokens), 0) as output_tokens,
  coalesce(sum(l.total_tokens), 0) as total_tokens,
  min(l.created_at) as started_at,
  max(l.created_at) as last_activity_at
from household_expenses.ai_chat_usage_logs l
left join household_expenses.authorized_members m
  on m.id = l.member_id
  and m.household_id = l.household_id
group by l.household_id, l.chat_id, l.member_id, m.display_name, l.user_id;

-- Grants for authenticated PostgREST role
grant select, insert, delete on household_expenses.ai_chat_usage_logs to authenticated;
grant select on
  household_expenses.v_ai_usage_monthly_stats,
  household_expenses.v_ai_usage_daily_trends,
  household_expenses.v_ai_usage_by_provider_model,
  household_expenses.v_ai_usage_by_member,
  household_expenses.v_ai_usage_by_chat
to authenticated;
