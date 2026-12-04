-- 003_household_settings_and_admin_roles.sql
-- Task 2:
-- 1. Scope `app_settings` per `household_id` (aligned with BYO per-household Supabase DBs).
-- 2. Enforce `admin` vs `member` role helpers and RLS policies across `app_settings` and `authorized_members`.

-- ───────── 1. Admin Role Helper (SECURITY DEFINER to avoid recursive RLS) ─────────
create or replace function household_expenses.is_household_admin(h uuid)
returns boolean
language sql
stable
security definer
set search_path = household_expenses, public
as $$
  select exists (
    select 1
    from household_expenses.authorized_members
    where household_id = h
      and email = lower(coalesce(auth.jwt() ->> 'email', ''))
      and role = 'admin'
  );
$$;

grant execute on function household_expenses.is_household_admin(uuid) to authenticated, service_role;

-- ───────── 2. Update `authorized_members` RLS (Allow admins to manage allowlist) ─────────
drop policy if exists "admins insert household allowlist" on household_expenses.authorized_members;
create policy "admins insert household allowlist"
  on household_expenses.authorized_members
  for insert
  to authenticated
  with check (household_expenses.is_household_admin(household_id));

drop policy if exists "admins update household allowlist" on household_expenses.authorized_members;
create policy "admins update household allowlist"
  on household_expenses.authorized_members
  for update
  to authenticated
  using (household_expenses.is_household_admin(household_id))
  with check (household_expenses.is_household_admin(household_id));

drop policy if exists "admins delete household allowlist" on household_expenses.authorized_members;
create policy "admins delete household allowlist"
  on household_expenses.authorized_members
  for delete
  to authenticated
  using (household_expenses.is_household_admin(household_id));

-- ───────── 3. Migrate `app_settings` from singleton `id = 1` to `household_id` PK ─────────
create temp table _legacy_app_settings on commit drop as
select currency, categories, properties, payment_modes, family_members, defaults, updated_at, updated_by
from household_expenses.app_settings
where id = 1
limit 1;

alter table household_expenses.app_settings
  add column if not exists household_id uuid;

-- Drop legacy `id` primary key/constraints/column before backfilling so `id = 1` cannot collide
alter table household_expenses.app_settings drop constraint if exists app_settings_pkey;
alter table household_expenses.app_settings drop constraint if exists app_settings_id_check;
alter table household_expenses.app_settings drop column if exists id;

-- Backfill legacy settings for every existing household_id in authorized_members
insert into household_expenses.app_settings (
  household_id, currency, categories, properties, payment_modes, family_members, defaults, updated_at, updated_by
)
select distinct
  am.household_id,
  s.currency,
  s.categories,
  s.properties,
  s.payment_modes,
  s.family_members,
  s.defaults,
  s.updated_at,
  s.updated_by
from household_expenses.authorized_members am
cross join _legacy_app_settings s
where am.household_id is not null
  and not exists (
    select 1 from household_expenses.app_settings existing
    where existing.household_id = am.household_id
  );

-- Remove any remaining rows without a household_id
delete from household_expenses.app_settings where household_id is null;

-- Set `household_id` as the new Primary Key
alter table household_expenses.app_settings
  alter column household_id set not null;

alter table household_expenses.app_settings
  add primary key (household_id);

-- ───────── 4. Enforce Household + Admin RLS on `app_settings` ─────────
drop policy if exists "Authenticated users can read settings" on household_expenses.app_settings;
drop policy if exists "Authenticated users can insert/update settings" on household_expenses.app_settings;
drop policy if exists "members read settings" on household_expenses.app_settings;
drop policy if exists "members write settings" on household_expenses.app_settings;
drop policy if exists "admins write settings" on household_expenses.app_settings;

-- Any allowlisted household member can read their household's settings
create policy "members read settings"
  on household_expenses.app_settings
  for select
  to authenticated
  using (household_expenses.is_household_member(household_id));

-- Only household admins can insert, update, or delete (reset) settings
create policy "admins insert settings"
  on household_expenses.app_settings
  for insert
  to authenticated
  with check (household_expenses.is_household_admin(household_id));

create policy "admins update settings"
  on household_expenses.app_settings
  for update
  to authenticated
  using (household_expenses.is_household_admin(household_id))
  with check (household_expenses.is_household_admin(household_id));

create policy "admins delete settings"
  on household_expenses.app_settings
  for delete
  to authenticated
  using (household_expenses.is_household_admin(household_id));