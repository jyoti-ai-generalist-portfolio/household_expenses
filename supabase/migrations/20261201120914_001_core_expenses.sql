-- 001_core_expenses.sql — Sub-Prompt 1: allowlist auth, expenses, quick-add templates.
-- Isolated in the `household_expenses` schema so it does not collide with `public`.

create extension if not exists pgcrypto;

-- ───────── Custom Schema & Supabase API Grants ─────────
create schema if not exists household_expenses;

grant usage on schema household_expenses to anon, authenticated, service_role;
grant all on all tables in schema household_expenses to anon, authenticated, service_role;
grant all on all routines in schema household_expenses to anon, authenticated, service_role;
grant all on all sequences in schema household_expenses to anon, authenticated, service_role;

alter default privileges for role postgres in schema household_expenses
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema household_expenses
  grant all on routines to anon, authenticated, service_role;
alter default privileges for role postgres in schema household_expenses
  grant all on sequences to anon, authenticated, service_role;

-- ───────── Allowlist ─────────
create table household_expenses.authorized_members (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default gen_random_uuid(),
  email         text not null unique check (email = lower(email)),
  display_name  text,
  role          text not null default 'member' check (role in ('admin', 'member')),
  created_at    timestamptz not null default now()
);
create index authorized_members_household_idx on household_expenses.authorized_members (household_id);

-- SECURITY DEFINER helpers avoid recursive RLS lookups on authorized_members.
create or replace function household_expenses.current_household_ids()
returns setof uuid language sql stable security definer set search_path = household_expenses, public as $$
  select household_id from household_expenses.authorized_members where email = lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function household_expenses.is_household_member(h uuid)
returns boolean language sql stable security definer set search_path = household_expenses, public as $$
  select exists (select 1 from household_expenses.authorized_members
                 where household_id = h and email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

alter table household_expenses.authorized_members enable row level security;
create policy "members read own household allowlist" on household_expenses.authorized_members
  for select to authenticated using (household_id in (select household_expenses.current_household_ids()));
-- No insert/update/delete policies: manage the allowlist from the Supabase SQL editor (see bottom of file).

-- ───────── Expenses ─────────
create table household_expenses.expenses (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null,
  expense_date      date not null,
  month_num         smallint generated always as (extract(month from expense_date)::smallint) stored,
  category          text not null,
  sub_category      text not null,
  merchant          text,
  amount_inr        numeric(12,2) not null check (amount_inr > 0),
  payment_mode      text not null,
  paid_for          text not null default 'Household / Common',
  property_location text not null default 'General / Travel',
  notes             text,
  source_type       text not null default 'manual' check (source_type in ('manual', 'quick_add', 'import', 'reconciliation')),
  created_by        uuid references auth.users (id) default auth.uid(),
  created_at        timestamptz not null default now(),
  -- Transfers / card settlements are NOT expenses; keep them out at the schema level too.
  constraint expenses_not_a_transfer check (category !~* '(transfer|settlement)')
);
create index expenses_household_date_idx on household_expenses.expenses (household_id, expense_date desc, created_at desc);
create index expenses_household_cat_idx  on household_expenses.expenses (household_id, category, sub_category);
create index expenses_household_month_idx on household_expenses.expenses (household_id, month_num);

alter table household_expenses.expenses enable row level security;
create policy "members read expenses"   on household_expenses.expenses for select to authenticated using (household_expenses.is_household_member(household_id));
create policy "members insert expenses" on household_expenses.expenses for insert to authenticated with check (household_expenses.is_household_member(household_id));
create policy "members update expenses" on household_expenses.expenses for update to authenticated using (household_expenses.is_household_member(household_id)) with check (household_expenses.is_household_member(household_id));
create policy "members delete expenses" on household_expenses.expenses for delete to authenticated using (household_expenses.is_household_member(household_id));

-- ───────── Quick-add presets ─────────
create table household_expenses.quick_add_templates (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null,
  label              text not null,
  category           text not null,
  sub_category       text not null,
  merchant           text,
  default_amount_inr numeric(12,2) check (default_amount_inr is null or default_amount_inr > 0),
  payment_mode       text not null default 'Jyoti - Gpay',
  paid_for           text not null default 'Household / Common',
  property_location  text not null default 'Bangalore/J402BMP',
  sort_order         int  not null default 100,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now()
);
create index quick_add_household_idx on household_expenses.quick_add_templates (household_id, is_active, sort_order);

alter table household_expenses.quick_add_templates enable row level security;
create policy "members read templates"   on household_expenses.quick_add_templates for select to authenticated using (household_expenses.is_household_member(household_id));
create policy "members insert templates" on household_expenses.quick_add_templates for insert to authenticated with check (household_expenses.is_household_member(household_id));
create policy "members update templates" on household_expenses.quick_add_templates for update to authenticated using (household_expenses.is_household_member(household_id)) with check (household_expenses.is_household_member(household_id));
create policy "members delete templates" on household_expenses.quick_add_templates for delete to authenticated using (household_expenses.is_household_member(household_id));

-- ───────── Seed presets (derived from your 2026 Expense_Tracker history) ─────────
-- Fixed amounts are filled only where your history shows one repeating price; the rest ask for the amount on tap.
create or replace function household_expenses.seed_quick_add_templates(h uuid) returns void language sql as $$
  insert into household_expenses.quick_add_templates (household_id, label, category, sub_category, merchant, default_amount_inr, payment_mode, paid_for, property_location, sort_order) values
   (h, 'Groceries',      'Groceries & Daily Needs',  'Supermarket & Kirana',               'Tulsi, Grofersgrocery', null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 10),
   (h, 'Auto / cab',     'Transport & Vehicle',      'Local Commute (Auto/Cab/Metro)',     'Auto',                  null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 20),
   (h, 'Dining out',     'Food & Dining Out',        'Dining Out & Cafes',                 'Food and Entertainment',null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 30),
   (h, 'Dhobi',          'Domestic Help & Services', 'Dhobi & Dry Cleaning',               'Dhobi',                 null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 40),
   (h, 'Medicines',      'Health & Medical',         'Medicines & Pharmacy',               'Medical and Doctor',    null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 50),
   (h, 'Maid',           'Domestic Help & Services', 'Regular Maid',                       null,                    null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 60),
   (h, 'Milk recharge',  'Groceries & Daily Needs',  'Milk & Dairy',                       'Big basket recharge milk', 1750, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 70),
   (h, 'Car cleaner',    'Domestic Help & Services', 'Car Cleaner',                        'Car cleaner',            500, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 80),
   (h, 'Newspaper',      'Domestic Help & Services', 'Newspaper',                          'newspaper',              210, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 90),
   (h, 'Quick commerce', 'Groceries & Daily Needs',  'Quick Commerce (Instamart/Blinkit)', 'instamart',             null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 100),
   (h, 'Piped gas',      'Housing & Utilities',      'Piped Gas',                          'Gas Bill J 0402',       null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 110),
   (h, 'Electricity',    'Housing & Utilities',      'Electricity',                        'Elec Bill J 0402',      null, 'Jyoti - Gpay', 'Household / Common', 'Bangalore/J402BMP', 120),
   (h, 'Netflix',        'Subscriptions & Financial','OTT & Digital Subscriptions',        'netflix',                199, 'Jyoti - Gpay', 'Household / Common', 'General / Travel',  130),
   (h, 'Spotify',        'Subscriptions & Financial','OTT & Digital Subscriptions',        'spotify',                149, 'Jyoti - Gpay', 'Household / Common', 'General / Travel',  140),
   (h, 'Amma allowance', 'Family & Gifting',         'Amma Monthly Allowance',             null,                    null, 'Jyoti - Gpay', 'Amma',               'Bangalore/J402BMP', 150);
$$;


-- Below is for creating the settings table and seeding initial data. 

-- 1. Create the settings table inside your custom schema
CREATE TABLE IF NOT EXISTS household_expenses.app_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  currency JSONB NOT NULL DEFAULT '{"code": "INR", "symbol": "₹", "locale": "en-IN"}'::jsonb,
  categories JSONB NOT NULL DEFAULT '{}'::jsonb,
  properties JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_modes JSONB NOT NULL DEFAULT '[]'::jsonb,
  family_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  defaults JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id)
);

-- 2. Enable Row Level Security
ALTER TABLE household_expenses.app_settings ENABLE ROW LEVEL SECURITY;

-- 3. Allow authenticated users to read and update settings
CREATE POLICY "Authenticated users can read settings"
  ON household_expenses.app_settings
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can insert/update settings"
  ON household_expenses.app_settings
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 4. Grant permissions to Supabase API roles
GRANT ALL ON TABLE household_expenses.app_settings TO anon, authenticated, service_role;

-- 5. Seed initial data (id = 1)
INSERT INTO household_expenses.app_settings (
  id, currency, categories, properties, payment_modes, family_members, defaults
) VALUES (
  1,
  '{"code": "INR", "symbol": "₹", "locale": "en-IN"}'::jsonb,
  '{
    "Housing & Utilities": ["Rent & Club Fees (BLR)", "Society Maintenance", "Property Tax", "Electricity", "Piped Gas", "Internet & Mobile", "Moving & Relocation", "Home Repairs & Appliances"],
    "Domestic Help & Services": ["Regular Maid", "On-Demand Help (UC/Pronto)", "Dhobi & Dry Cleaning", "Car Cleaner", "Newspaper"],
    "Groceries & Daily Needs": ["Supermarket & Kirana", "Quick Commerce (Instamart/Blinkit)", "Milk & Dairy"],
    "Food & Dining Out": ["Dining Out & Cafes", "Food Delivery", "Movies & Outings"],
    "Health & Medical": ["Doctor Consultations & Physio", "Diagnostics & Lab Tests", "Medicines & Pharmacy", "Dental & Optical"],
    "Personal Care & Grooming": ["Salon, Haircut & Waxing", "Skincare & Cosmetics"],
    "Shopping & Lifestyle": ["Apparel & Footwear", "Electronics & Gadgets", "Home Decor & Furnishings"],
    "Transport & Vehicle": ["Local Commute (Auto/Cab/Metro)", "Fuel & FASTag", "Car Maintenance & Repairs"],
    "Travel & Outstation": ["Intercity Work/Family Travel", "Vacations & Leisure"],
    "Family & Gifting": ["Amma Monthly Allowance", "Gifts & Festivals", "Temple & Charitable Donations"],
    "Subscriptions & Financial": ["OTT & Digital Subscriptions", "Appliance Rentals (Furlenco)", "Fitness & Wellness EMIs", "Bank Charges, Locker & CA Fees"],
    "Wealth & Protection": ["Life & Health Insurance", "Long-Term Investments (PPF/ULIP)", "Active Trading Capital", "Vehicle Insurance"]
  }'::jsonb,
  '["Pune/S13", "Pune/P18", "Mumbai/602Seawoods", "Mumbai/202BalajiAanchal", "Bangalore/J402BMP", "General / Travel"]'::jsonb,
  '["Jyoti - Gpay", "Rishi - Gpay", "Jyoti CC (Axis 7887)", "Jyoti ICICI CC", "Rishi CC", "Bank Transfer / NEFT", "Amazon Pay Wallet", "Cash"]'::jsonb,
  '["Household / Common", "Jyoti", "Rishi", "Janu", "Amma", "Appa"]'::jsonb,
  '{"payment_mode": "Jyoti - Gpay", "paid_for": "Household / Common", "property_location": "Bangalore/J402BMP"}'::jsonb
)
ON CONFLICT (id) DO NOTHING;



-- ───────── One-time setup (run in the Supabase SQL editor; emails must be lowercase) ─────────
-- with h as (select gen_random_uuid() as id)
-- insert into household_expenses.authorized_members (household_id, email, display_name, role)
--   select h.id, e.email, e.name, e.role from h,
--   (values ('jyoti@example.com','Jyoti','admin'), ('rishi@example.com','Rishi','admin')) as e(email,name,role);
-- select household_expenses.seed_quick_add_templates(household_id) from household_expenses.authorized_members limit 1;
