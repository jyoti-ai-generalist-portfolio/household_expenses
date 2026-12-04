## Table `authorized_members`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `household_id` | `uuid` |  |
| `email` | `text` |  Unique |
| `display_name` | `text` |  Nullable |
| `role` | `text` |  |
| `created_at` | `timestamptz` |  |

## Table `expenses`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `household_id` | `uuid` |  |
| `expense_date` | `date` |  |
| `month_num` | `int2` |  Nullable |
| `category` | `text` |  |
| `sub_category` | `text` |  |
| `merchant` | `text` |  Nullable |
| `amount_inr` | `numeric` |  |
| `payment_mode` | `text` |  |
| `paid_for` | `text` |  |
| `property_location` | `text` |  |
| `notes` | `text` |  Nullable |
| `source_type` | `text` |  |
| `created_by` | `uuid` |  Nullable |
| `created_at` | `timestamptz` |  |

## Table `quick_add_templates`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `household_id` | `uuid` |  |
| `label` | `text` |  |
| `category` | `text` |  |
| `sub_category` | `text` |  |
| `merchant` | `text` |  Nullable |
| `default_amount_inr` | `numeric` |  Nullable |
| `payment_mode` | `text` |  |
| `paid_for` | `text` |  |
| `property_location` | `text` |  |
| `sort_order` | `int4` |  |
| `is_active` | `bool` |  |
| `created_at` | `timestamptz` |  |

## Table `app_settings`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `currency` | `jsonb` |  |
| `categories` | `jsonb` |  |
| `properties` | `jsonb` |  |
| `payment_modes` | `jsonb` |  |
| `family_members` | `jsonb` |  |
| `defaults` | `jsonb` |  |
| `updated_at` | `timestamptz` |  |
| `updated_by` | `uuid` |  Nullable |
| `household_id` | `uuid` | Primary |

## Table `recurring_mandates`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `household_id` | `uuid` |  |
| `service_name` | `text` |  |
| `mandate_type` | `text` |  |
| `category` | `text` |  |
| `sub_category` | `text` |  Nullable |
| `billing_cycle` | `text` |  |
| `amount_inr` | `numeric` |  |
| `payment_mode` | `text` |  |
| `paid_for` | `text` |  Nullable |
| `property_location` | `text` |  Nullable |
| `start_date` | `date` |  |
| `end_date` | `date` |  Nullable |
| `status` | `text` |  |
| `auto_capture` | `bool` |  |
| `notes` | `text` |  Nullable |
| `created_at` | `timestamptz` |  |
| `updated_at` | `timestamptz` |  |

## Table `budgets`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `household_id` | `uuid` |  |
| `budget_year` | `int4` |  |
| `category` | `text` |  |
| `sub_category` | `text` |  |
| `budget_group` | `text` |  |
| `baseline_inr` | `numeric` |  |
| `annual_budget_inr` | `numeric` |  |
| `monthly_budget_inr` | `numeric` |  |
| `notes` | `text` |  Nullable |
| `updated_at` | `timestamptz` |  |

## Table `ai_chat_usage_logs`

Privacy-preserving, per-attempt analytics log for AI Assistant usage. Stores metadata and LLM token counts only; never stores prompts, responses, or PII.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `household_id` | `uuid` |  |
| `user_id` | `uuid` |  Nullable |
| `member_id` | `uuid` |  Nullable |
| `chat_id` | `uuid` |  |
| `request_id` | `uuid` |  |
| `turn_number` | `int4` |  |
| `attempt_number` | `int2` |  |
| `response_source` | `text` |  |
| `route_used` | `text` |  |
| `attempt_status` | `text` |  |
| `query_intent` | `text` |  Nullable |
| `requested_tier` | `int2` |  Nullable |
| `llm_provider` | `text` |  Nullable |
| `model_used` | `text` |  Nullable |
| `is_fallback_attempt` | `bool` |  |
| `fallback_from_provider` | `text` |  Nullable |
| `fallback_reason` | `text` |  Nullable |
| `error_kind` | `text` |  Nullable |
| `http_status` | `int2` |  Nullable |
| `prompt_tokens` | `int4` |  Nullable |
| `completion_tokens` | `int4` |  Nullable |
| `total_tokens` | `int4` |  Nullable |
| `token_count_source` | `text` |  Nullable |
| `latency_ms` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  |

## RLS Policies

### `authorized_members`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `admins insert household allowlist` | INSERT | authenticated | PERMISSIVE | — | `household_expenses.is_household_admin(household_id)` |
| `admins update household allowlist` | UPDATE | authenticated | PERMISSIVE | `household_expenses.is_household_admin(household_id)` | `household_expenses.is_household_admin(household_id)` |
| `members read own household allowlist` | SELECT | authenticated | PERMISSIVE | `(household_id IN ( SELECT household_expenses.current_household_ids() AS current_household_ids))` | — |
| `admins delete household allowlist` | DELETE | authenticated | PERMISSIVE | `household_expenses.is_household_admin(household_id)` | — |

### `expenses`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `members read expenses` | SELECT | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | — |
| `members insert expenses` | INSERT | authenticated | PERMISSIVE | — | `household_expenses.is_household_member(household_id)` |
| `members update expenses` | UPDATE | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | `household_expenses.is_household_member(household_id)` |
| `members delete expenses` | DELETE | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | — |

### `quick_add_templates`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `members read templates` | SELECT | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | — |
| `members insert templates` | INSERT | authenticated | PERMISSIVE | — | `household_expenses.is_household_member(household_id)` |
| `members update templates` | UPDATE | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | `household_expenses.is_household_member(household_id)` |
| `members delete templates` | DELETE | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | — |

### `app_settings`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `members read settings` | SELECT | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | — |
| `admins insert settings` | INSERT | authenticated | PERMISSIVE | — | `household_expenses.is_household_admin(household_id)` |
| `admins update settings` | UPDATE | authenticated | PERMISSIVE | `household_expenses.is_household_admin(household_id)` | `household_expenses.is_household_admin(household_id)` |
| `admins delete settings` | DELETE | authenticated | PERMISSIVE | `household_expenses.is_household_admin(household_id)` | — |

### `ai_chat_usage_logs`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `members insert own chat usage logs` | INSERT | authenticated | PERMISSIVE | — | `(household_expenses.is_household_member(household_id) AND (user_id = auth.uid()) AND ((member_id IS NULL) OR (EXISTS ( SELECT 1    FROM household_expenses.authorized_members m   WHERE ((m.id = ai_chat_usage_logs.member_id) AND (m.household_id = ai_chat_usage_logs.household_id) AND (lower(m.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))))))))` |
| `admins read household chat usage logs` | SELECT | authenticated | PERMISSIVE | `household_expenses.is_household_admin(household_id)` | — |
| `admins delete household chat usage logs` | DELETE | authenticated | PERMISSIVE | `household_expenses.is_household_admin(household_id)` | — |

### `recurring_mandates`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `members manage mandates` | ALL | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | `household_expenses.is_household_member(household_id)` |

### `budgets`

| Policy | Command | Roles | Action | USING | WITH CHECK |
|--------|---------|-------|--------|-------|------------|
| `members manage budgets` | ALL | authenticated | PERMISSIVE | `household_expenses.is_household_member(household_id)` | `household_expenses.is_household_member(household_id)` |

