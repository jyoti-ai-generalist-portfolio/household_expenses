-- 002_subscriptions_and_budgets.sql
-- Sub-Prompt 2: recurring mandates (EMIs / subscriptions / rentals) + annual budgets.
-- household_id values come from household_expenses.authorized_members (there is no households table).
CREATE OR REPLACE FUNCTION household_expenses.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

-- ---------- recurring_mandates ----------
CREATE TABLE IF NOT EXISTS household_expenses.recurring_mandates (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id      uuid NOT NULL,
  service_name      text NOT NULL,
  mandate_type      text NOT NULL DEFAULT 'subscription'
                    CHECK (mandate_type IN ('subscription','emi','rental')),
  category          text NOT NULL,
  sub_category      text,
  billing_cycle     text NOT NULL DEFAULT 'Monthly'
                    CHECK (billing_cycle IN ('Monthly','Quarterly','Half-Yearly','Annual')),
  amount_inr        numeric(12,2) NOT NULL CHECK (amount_inr > 0),
  payment_mode      text NOT NULL,
  paid_for          text,
  property_location text,
  start_date        date NOT NULL,
  end_date          date,                       -- NULL = ongoing
  status            text NOT NULL DEFAULT 'Active'
                    CHECK (status IN ('Active','Paused','Completed')),
  auto_capture      boolean NOT NULL DEFAULT false,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recurring_mandates_dates_ck CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT recurring_mandates_unique_service UNIQUE (household_id, service_name)
);

CREATE INDEX IF NOT EXISTS recurring_mandates_household_status_idx
  ON household_expenses.recurring_mandates (household_id, status);
CREATE INDEX IF NOT EXISTS recurring_mandates_household_dates_idx
  ON household_expenses.recurring_mandates (household_id, start_date, end_date);

DROP TRIGGER IF EXISTS recurring_mandates_updated_at ON household_expenses.recurring_mandates;
CREATE TRIGGER recurring_mandates_updated_at
  BEFORE UPDATE ON household_expenses.recurring_mandates
  FOR EACH ROW EXECUTE FUNCTION household_expenses.set_updated_at();

-- ---------- budgets ----------
-- One row per (year, category, sub_category). sub_category = '' means "category level / no sub-category".
-- Category totals are ALWAYS the sum of their rows, so nothing is double counted.
CREATE TABLE IF NOT EXISTS household_expenses.budgets (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id       uuid NOT NULL,
  budget_year        integer NOT NULL CHECK (budget_year BETWEEN 2000 AND 2100),
  category           text NOT NULL,
  sub_category       text NOT NULL DEFAULT '',
  budget_group       text NOT NULL DEFAULT 'Living & Lifestyle',
  baseline_inr       numeric(14,2) NOT NULL DEFAULT 0,
  annual_budget_inr  numeric(14,2) NOT NULL DEFAULT 0 CHECK (annual_budget_inr >= 0),
  monthly_budget_inr numeric(14,2) NOT NULL DEFAULT 0 CHECK (monthly_budget_inr >= 0),
  notes              text,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT budgets_unique_line UNIQUE (household_id, budget_year, category, sub_category)
);

CREATE INDEX IF NOT EXISTS budgets_household_year_idx
  ON household_expenses.budgets (household_id, budget_year);

DROP TRIGGER IF EXISTS budgets_updated_at ON household_expenses.budgets;
CREATE TRIGGER budgets_updated_at
  BEFORE UPDATE ON household_expenses.budgets
  FOR EACH ROW EXECUTE FUNCTION household_expenses.set_updated_at();

-- ---------- RLS (same helper as household_expenses.expenses) ----------
ALTER TABLE household_expenses.recurring_mandates ENABLE ROW LEVEL SECURITY;
ALTER TABLE household_expenses.budgets            ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members manage mandates" ON household_expenses.recurring_mandates;
CREATE POLICY "members manage mandates" ON household_expenses.recurring_mandates
  FOR ALL TO authenticated
  USING (household_expenses.is_household_member(household_id))
  WITH CHECK (household_expenses.is_household_member(household_id));

DROP POLICY IF EXISTS "members manage budgets" ON household_expenses.budgets;
CREATE POLICY "members manage budgets" ON household_expenses.budgets
  FOR ALL TO authenticated
  USING (household_expenses.is_household_member(household_id))
  WITH CHECK (household_expenses.is_household_member(household_id));

-- ---------- allow one-click logging of mandates into expenses ----------
-- 001 only allows ('manual','quick_add','import','reconciliation').
ALTER TABLE household_expenses.expenses DROP CONSTRAINT IF EXISTS expenses_source_type_check;
ALTER TABLE household_expenses.expenses ADD CONSTRAINT expenses_source_type_check
  CHECK (source_type IN ('manual','quick_add','import','reconciliation','subscription'));

-- ---------- grants ----------
GRANT ALL ON TABLE household_expenses.recurring_mandates TO anon, authenticated, service_role;
GRANT ALL ON TABLE household_expenses.budgets            TO anon, authenticated, service_role;

-- ---------- seed reference mandates ----------
-- NOTE: in the dropdown lists "OTT & Digital Subscriptions", "Appliance Rentals (Furlenco)" and
-- "Fitness & Wellness EMIs" are SUB-categories of "Subscriptions & Financial", and
-- "Electronics & Gadgets" is a sub-category of "Shopping & Lifestyle". They are stored that way
-- so budgets / actuals line up with the expenses table.
DO $$
DECLARE hh uuid;
BEGIN
  SELECT household_id INTO hh FROM household_expenses.authorized_members ORDER BY created_at LIMIT 1;
  IF hh IS NULL THEN
    RAISE NOTICE 'No authorized_members row yet - skipping mandate seed (re-run the seed block after adding the allowlist)';
    RETURN;
  END IF;

  INSERT INTO household_expenses.recurring_mandates
    (household_id, service_name, mandate_type, category, sub_category, billing_cycle, amount_inr,
     payment_mode, paid_for, property_location, start_date, end_date, status, auto_capture)
  VALUES
    (hh,'Netflix','subscription','Subscriptions & Financial','OTT & Digital Subscriptions','Monthly',199,
     'Jyoti CC (Axis 7887)','Household / Common','General / Travel','2026-01-02',NULL,'Active',true),
    (hh,'Spotify Duo / Individual','subscription','Subscriptions & Financial','OTT & Digital Subscriptions','Monthly',149,
     'Jyoti - Gpay','Household / Common','General / Travel','2026-01-02',NULL,'Active',true),
    (hh,'Moneycontrol Pro','subscription','Subscriptions & Financial','OTT & Digital Subscriptions','Monthly',79,
     'Jyoti - Gpay','Household / Common','General / Travel','2026-03-09',NULL,'Active',true),
    (hh,'Amazon Prime','subscription','Subscriptions & Financial','OTT & Digital Subscriptions','Annual',1499,
     'Jyoti CC (Axis 7887)','Household / Common','General / Travel','2026-10-04','2027-10-03','Active',true),
    (hh,'Furlenco Washing Machine (S13)','rental','Subscriptions & Financial','Appliance Rentals (Furlenco)','Monthly',972,
     'Jyoti CC (Axis 7887)','Household / Common','Pune/S13','2026-08-19',NULL,'Active',true),
    (hh,'HealthifyMe Plan (12M EMI)','emi','Subscriptions & Financial','Fitness & Wellness EMIs','Monthly',1890,
     'Jyoti CC (Axis 7887)','Jyoti','General / Travel','2026-01-04','2026-12-04','Completed',false),
    (hh,'Jyoti Mobile Phone – Flipkart','emi','Shopping & Lifestyle','Electronics & Gadgets','Monthly',4642.82,
     'Jyoti ICICI CC','Jyoti','General / Travel','2026-11-02','2027-10-02','Active',false)
  ON CONFLICT (household_id, service_name) DO NOTHING;
END $$;
