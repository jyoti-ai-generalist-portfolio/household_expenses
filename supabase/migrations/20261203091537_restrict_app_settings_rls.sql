-- Restrict app_settings to allowlisted household members.
-- Previously any authenticated Supabase user (any Google account) could read and write it.

drop policy if exists "Authenticated users can read settings" on household_expenses.app_settings;
drop policy if exists "Authenticated users can insert/update settings" on household_expenses.app_settings;

-- current_household_ids() is SECURITY DEFINER and keyed on the JWT email, so this is true
-- only when the caller's email is on authorized_members.
create policy "members read settings"
  on household_expenses.app_settings
  for select
  to authenticated
  using (exists (select 1 from household_expenses.current_household_ids()));

create policy "members write settings"
  on household_expenses.app_settings
  for all
  to authenticated
  using (exists (select 1 from household_expenses.current_household_ids()))
  with check (exists (select 1 from household_expenses.current_household_ids()));

-- Defence in depth: anon never needs this table (RLS already blocks it, this removes the grant).
revoke all on table household_expenses.app_settings from anon;
