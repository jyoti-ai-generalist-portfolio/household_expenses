--Run once in the Platform Operator's Control-Plane Supabase SQL Editor:
-- =============================================================================
-- Control-Plane Tenant Registry, Encrypted BYO-LLM Config & Keep-Alive Heartbeat
-- Access model: RLS enabled with ZERO public/authenticated policies.
-- Only Vercel server routes using CONTROL_PLANE_SERVICE_ROLE_KEY may access.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Registered Households (1 row per BYO Supabase project)
create table if not exists public.household_tenants (
  household_id       uuid primary key,
  household_name     text not null check (char_length(trim(household_name)) between 1 and 120),
  admin_email        text not null check (admin_email = lower(trim(admin_email))),
  supabase_url       text not null check (supabase_url ~ '^https://[a-z0-9-]+\.supabase\.co$'),
  supabase_anon_key  text not null check (char_length(supabase_anon_key) >= 20),
  db_schema          text not null default 'household_expenses' check (db_schema ~ '^[a-z_][a-z0-9_]*$'),
  status             text not null default 'active' check (status in ('active', 'suspended')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 2. Email -> Household Routing Directory (1 household per email; includes admins & members)
create table if not exists public.household_member_directory (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.household_tenants(household_id) on delete cascade,
  email         text not null unique check (email = lower(trim(email))),
  role          text not null default 'member' check (role in ('admin', 'member')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_member_directory_household
  on public.household_member_directory(household_id);

-- 3. Per-Household BYO-LLM Configuration (API keys stored as AES-256-GCM ciphertext)
create table if not exists public.household_llm_configs (
  household_id       uuid primary key references public.household_tenants(household_id) on delete cascade,
  llm1_provider      text not null default 'gemini' check (llm1_provider in ('gemini', 'openai', 'anthropic', 'groq', 'openrouter')),
  llm1_model         text not null default 'gemini-2.5-flash-lite',
  llm1_api_key_enc   text,
  llm2_provider      text check (llm2_provider is null or llm2_provider in ('groq', 'openrouter', 'gemini', 'openai', 'anthropic')),
  llm2_model         text,
  llm2_api_key_enc   text,
  llm_timeout_ms     integer not null default 12000 check (llm_timeout_ms between 3000 and 60000),
  ai_send_merchants  boolean not null default false,
  updated_by_email   text,
  updated_at         timestamptz not null default now()
);

-- 4. Single-row Keep-Alive Heartbeat (prevents Supabase free-tier 7-day auto-pause)
create table if not exists public.control_plane_heartbeat (
  id            smallint primary key default 1 check (id = 1),
  last_ping_at  timestamptz not null default now(),
  ping_count    bigint not null default 0
);

insert into public.control_plane_heartbeat (id, last_ping_at, ping_count)
values (1, now(), 0)
on conflict (id) do nothing;

-- Updated-at maintenance trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_household_tenants_updated_at on public.household_tenants;
create trigger trg_household_tenants_updated_at
  before update on public.household_tenants
  for each row execute function public.set_updated_at();

drop trigger if exists trg_member_directory_updated_at on public.household_member_directory;
create trigger trg_member_directory_updated_at
  before update on public.household_member_directory
  for each row execute function public.set_updated_at();

drop trigger if exists trg_llm_configs_updated_at on public.household_llm_configs;
create trigger trg_llm_configs_updated_at
  before update on public.household_llm_configs
  for each row execute function public.set_updated_at();

-- Automatically register admin_email in household_member_directory on tenant insert
create or replace function public.sync_primary_admin_to_directory()
returns trigger
language plpgsql
as $$
begin
  insert into public.household_member_directory (household_id, email, role)
  values (new.household_id, lower(trim(new.admin_email)), 'admin')
  on conflict (email) do update
    set household_id = excluded.household_id,
        role = 'admin',
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_sync_primary_admin on public.household_tenants;
create trigger trg_sync_primary_admin
  after insert or update of admin_email on public.household_tenants
  for each row execute function public.sync_primary_admin_to_directory();

-- Lock down ALL tables: enable RLS with NO anon/authenticated policies
alter table public.household_tenants enable row level security;
alter table public.household_member_directory enable row level security;
alter table public.household_llm_configs enable row level security;
alter table public.control_plane_heartbeat enable row level security;

revoke all on public.household_tenants from anon, authenticated;
revoke all on public.household_member_directory from anon, authenticated;
revoke all on public.household_llm_configs from anon, authenticated;
revoke all on public.control_plane_heartbeat from anon, authenticated;