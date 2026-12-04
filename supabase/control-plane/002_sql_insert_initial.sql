-- 1. Register your household tenant
-- (The trg_sync_primary_admin trigger automatically adds jyotiaiupskilling@gmail.com as 'admin' in household_member_directory)
insert into public.household_tenants (
  household_id,
  household_name,
  admin_email,
  supabase_url,
  supabase_anon_key,
  db_schema
)
values (
  '1e06f483-33c7-4158-8bdd-c0803f34396f'::uuid,
  'Primary Household',
  'jyotiaiupskilling@gmail.com',
  'https://<YOUR_HOUSEHOLD_PROJECT_REF>.supabase.co',
  '<YOUR_HOUSEHOLD_SUPABASE_ANON_KEY>',
  'household_expenses'
)
on conflict (household_id) do update
  set household_name    = excluded.household_name,
      admin_email       = excluded.admin_email,
      supabase_url      = excluded.supabase_url,
      supabase_anon_key = excluded.supabase_anon_key,
      db_schema         = excluded.db_schema,
      status            = 'active';

-- 2. Backfill the other 2 existing members from household_expenses.authorized_members
insert into public.household_member_directory (household_id, email, role)
values
  ('1e06f483-33c7-4158-8bdd-c0803f34396f'::uuid, 'rishiaiupskilling@gmail.com', 'admin'),
  ('1e06f483-33c7-4158-8bdd-c0803f34396f'::uuid, 'jyotirishikesh@gmail.com',    'member')
on conflict (email) do update
  set household_id = excluded.household_id,
      role         = excluded.role;

-- 3. Verify all 3 accounts are mapped properly
select t.household_name, t.supabase_url, t.db_schema, t.status, m.email, m.role
from public.household_tenants t
join public.household_member_directory m on m.household_id = t.household_id
where t.household_id = '1e06f483-33c7-4158-8bdd-c0803f34396f'::uuid
order by m.role, m.email;