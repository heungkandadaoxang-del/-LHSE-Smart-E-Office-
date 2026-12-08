-- ============================================================================
-- LHSE Smart E-Office Enterprise V4.2 — Leave Management & Lao Labour Law Compliance
-- Non-Destructive Forward Migration (0007_v42_leave_compliance.sql)
--
-- GUARANTEES:
-- 1. Preserves ALL existing tables, master employee data, leave types, leave balances,
--    leave requests, leave transactions, holidays, and audit logs.
-- 2. Uses ADD COLUMN IF NOT EXISTS and CREATE TABLE IF NOT EXISTS for safe idempotent execution.
-- 3. Enforces append-only immutability on `leave_balance_ledger` via PostgreSQL trigger.
-- 4. Adds unique constraints, idempotency keys, foreign keys, and query indexes.
-- ============================================================================

BEGIN;

-- 1. Extend existing `leave_types` non-destructively
ALTER TABLE leave_types
  ADD COLUMN IF NOT EXISTS category VARCHAR(30) NOT NULL DEFAULT 'STATUTORY',
  ADD COLUMN IF NOT EXISTS allow_hourly BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_medical_confidential BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS legal_reference TEXT NOT NULL DEFAULT '';

-- 2. Extend existing `holiday_calendars` non-destructively (Lao public, substitute, customary & Women's Day scope)
ALTER TABLE holiday_calendars
  ADD COLUMN IF NOT EXISTS holiday_category VARCHAR(40) NOT NULL DEFAULT 'NATIONAL_PUBLIC',
  ADD COLUMN IF NOT EXISTS eligible_gender VARCHAR(20) NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS official_announcement_ref TEXT NOT NULL DEFAULT '';

-- 3. Extend existing `leave_balances` non-destructively with full 8-category ledger reconciliation fields
ALTER TABLE leave_balances
  ADD COLUMN IF NOT EXISTS opening_balance_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS approved_future_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS manual_adjustment_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS settled_or_expired_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS last_reconciled_at TIMESTAMPTZ;

-- 4. Extend existing `leave_requests` non-destructively for V4.2 workflow, AM/PM/hourly, events, idempotency & policy version
ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS duration_mode VARCHAR(20) NOT NULL DEFAULT 'FULL_DAY',
  ADD COLUMN IF NOT EXISTS requested_minutes INTEGER NOT NULL DEFAULT 480,
  ADD COLUMN IF NOT EXISTS hourly_hours NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS personal_event_type VARCHAR(50),
  ADD COLUMN IF NOT EXISTS is_emergency BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS current_approval_step INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS required_approval_steps_json JSONB NOT NULL DEFAULT '["DEPT_MANAGER","HR_VERIFICATION"]'::jsonb,
  ADD COLUMN IF NOT EXISTS policy_version_id UUID,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_requests_idempotency
  ON leave_requests (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Version-controlled Lao Labour Law Policy Versions (`leave_policy_versions`)
CREATE TABLE IF NOT EXISTS leave_policy_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  leave_type_id UUID NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
  leave_type_code VARCHAR(40) NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  category VARCHAR(30) NOT NULL DEFAULT 'STATUTORY',
  policy_name_lo TEXT NOT NULL,
  policy_name_en TEXT NOT NULL,
  legal_reference TEXT NOT NULL,
  official_source_url TEXT NOT NULL,
  eligibility_criteria_lo TEXT NOT NULL DEFAULT '',
  eligibility_criteria_en TEXT NOT NULL DEFAULT '',
  min_continuous_service_days INTEGER NOT NULL DEFAULT 0,
  daily_worker_min_service_days INTEGER NOT NULL DEFAULT 0,
  entitlement_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  hazardous_entitlement_days NUMERIC(6,2),
  min_postpartum_days INTEGER,
  max_hourly_per_day NUMERIC(5,2),
  effective_from VARCHAR(20) NOT NULL,
  effective_to VARCHAR(20),
  employment_classifications_json JSONB NOT NULL DEFAULT '["MONTHLY_SALARIED"]'::jsonb,
  required_documents_lo TEXT NOT NULL DEFAULT '',
  required_documents_en TEXT NOT NULL DEFAULT '',
  requires_medical_certificate BOOLEAN NOT NULL DEFAULT FALSE,
  is_medical_confidential BOOLEAN NOT NULL DEFAULT FALSE,
  counting_method VARCHAR(30) NOT NULL DEFAULT 'WORKING_DAYS',
  salary_treatment VARCHAR(30) NOT NULL DEFAULT 'FULL_PAY',
  social_security_treatment_lo TEXT NOT NULL DEFAULT '',
  social_security_treatment_en TEXT NOT NULL DEFAULT '',
  approval_workflow_steps_json JSONB NOT NULL DEFAULT '["DEPT_MANAGER","HR_VERIFICATION"]'::jsonb,
  director_approval_threshold_days INTEGER,
  max_carry_forward_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  allow_employer_unused_compensation BOOLEAN NOT NULL DEFAULT FALSE,
  allow_auto_expiry BOOLEAN NOT NULL DEFAULT FALSE,
  deducts_from_annual_leave BOOLEAN NOT NULL DEFAULT FALSE,
  legal_verification_status VARCHAR(30) NOT NULL DEFAULT 'LEGAL_REVIEW_REQUIRED',
  verified_by_user_id UUID REFERENCES users(id),
  verified_by_email VARCHAR(255),
  verified_at TIMESTAMPTZ,
  verification_notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT uq_leave_policy_version UNIQUE (organization_id, leave_type_code, version_number)
);

CREATE INDEX IF NOT EXISTS idx_leave_policy_versions_lookup
  ON leave_policy_versions (organization_id, leave_type_code, is_active, effective_from);

-- 6. Employee Work Schedules & Individual Hazard Classification (`employee_work_schedules`)
CREATE TABLE IF NOT EXISTS employee_work_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  department_id UUID NOT NULL REFERENCES departments(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  employment_classification VARCHAR(40) NOT NULL DEFAULT 'MONTHLY_SALARIED',
  work_days_mask VARCHAR(30) NOT NULL DEFAULT '1,2,3,4,5',
  standard_daily_minutes INTEGER NOT NULL DEFAULT 480,
  hazard_classification VARCHAR(30) NOT NULL DEFAULT 'STANDARD',
  hazard_approved_by UUID REFERENCES users(id),
  hazard_approved_at TIMESTAMPTZ,
  hazard_justification TEXT NOT NULL DEFAULT '',
  gender VARCHAR(20) NOT NULL DEFAULT 'UNSPECIFIED',
  reporting_manager_employee_id UUID REFERENCES employees(id),
  needs_hr_verification BOOLEAN NOT NULL DEFAULT FALSE,
  verification_issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  effective_from VARCHAR(20) NOT NULL DEFAULT '2026-01-01',
  effective_to VARCHAR(20),
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT uq_employee_work_schedule UNIQUE (organization_id, employee_id)
);

-- 7. Annual / Event Leave Entitlements (`leave_entitlements`)
CREATE TABLE IF NOT EXISTS leave_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  department_id UUID NOT NULL REFERENCES departments(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES leave_types(id),
  policy_version_id UUID REFERENCES leave_policy_versions(id),
  leave_year INTEGER NOT NULL,
  granted_minutes INTEGER NOT NULL DEFAULT 0,
  granted_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  eligibility_status VARCHAR(40) NOT NULL DEFAULT 'ELIGIBLE',
  eligibility_notes TEXT NOT NULL DEFAULT '',
  idempotency_key VARCHAR(160) NOT NULL,
  granted_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_leave_entitlement_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_leave_entitlements_emp_year
  ON leave_entitlements (organization_id, employee_id, leave_year);

-- 8. Per-Day Breakdown of Leave Requests (`leave_request_days`)
CREATE TABLE IF NOT EXISTS leave_request_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  leave_request_id UUID NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date VARCHAR(20) NOT NULL,
  leave_year INTEGER NOT NULL,
  day_of_week INTEGER NOT NULL,
  day_status VARCHAR(30) NOT NULL DEFAULT 'COUNTED_LEAVE',
  duration_mode VARCHAR(20) NOT NULL DEFAULT 'FULL_DAY',
  counted_minutes INTEGER NOT NULL DEFAULT 0,
  counted_days NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  holiday_name_lo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_leave_request_day UNIQUE (leave_request_id, work_date)
);

CREATE INDEX IF NOT EXISTS idx_leave_request_days_emp_date
  ON leave_request_days (organization_id, employee_id, work_date);

-- 9. Append-Only Leave Balance Ledger (`leave_balance_ledger`)
CREATE TABLE IF NOT EXISTS leave_balance_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  department_id UUID NOT NULL REFERENCES departments(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES leave_types(id),
  leave_year INTEGER NOT NULL,
  leave_request_id UUID REFERENCES leave_requests(id),
  policy_version_id UUID REFERENCES leave_policy_versions(id),
  entry_type VARCHAR(40) NOT NULL,
  delta_minutes INTEGER NOT NULL,
  delta_days NUMERIC(6,2) NOT NULL,
  idempotency_key VARCHAR(180) NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor_user_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_leave_balance_ledger_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_leave_balance_ledger_reconcile
  ON leave_balance_ledger (organization_id, employee_id, leave_type_id, leave_year, created_at);

-- Append-Only Immutability Trigger for `leave_balance_ledger`
CREATE OR REPLACE FUNCTION prevent_leave_ledger_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'leave_balance_ledger is append-only; historical ledger entries cannot be modified or deleted (use a reversal entry instead).';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_leave_balance_ledger_immutable ON leave_balance_ledger;
CREATE TRIGGER trg_leave_balance_ledger_immutable
  BEFORE UPDATE OR DELETE ON leave_balance_ledger
  FOR EACH ROW EXECUTE FUNCTION prevent_leave_ledger_mutation();

-- 10. Multi-Step Leave Approval Decisions (`leave_approvals`)
CREATE TABLE IF NOT EXISTS leave_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  leave_request_id UUID NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL DEFAULT 1,
  step_role VARCHAR(40) NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  actor_email VARCHAR(255) NOT NULL,
  actor_role VARCHAR(40) NOT NULL,
  action VARCHAR(30) NOT NULL,
  delegated_to_user_id UUID REFERENCES users(id),
  comment TEXT NOT NULL DEFAULT '',
  is_emergency_override BOOLEAN NOT NULL DEFAULT FALSE,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leave_approvals_req
  ON leave_approvals (leave_request_id, step_order, decided_at);

-- 11. Protected Supporting & Medical Attachments (`leave_attachments`)
CREATE TABLE IF NOT EXISTS leave_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  leave_request_id UUID NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  vault_document_id UUID REFERENCES vault_documents(id),
  file_name VARCHAR(200) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  document_category VARCHAR(40) NOT NULL DEFAULT 'GENERAL_SUPPORTING',
  is_medical_confidential BOOLEAN NOT NULL DEFAULT FALSE,
  scan_status VARCHAR(20) NOT NULL DEFAULT 'CLEAN',
  uploaded_by_user_id UUID NOT NULL REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leave_attachments_req
  ON leave_attachments (leave_request_id);

-- 12. Auditable Manual Leave Adjustments (`leave_adjustments`)
CREATE TABLE IF NOT EXISTS leave_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  department_id UUID NOT NULL REFERENCES departments(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES leave_types(id),
  leave_year INTEGER NOT NULL,
  adjustment_type VARCHAR(40) NOT NULL,
  delta_minutes INTEGER NOT NULL,
  delta_days NUMERIC(6,2) NOT NULL,
  reason TEXT NOT NULL,
  requested_by_user_id UUID NOT NULL REFERENCES users(id),
  approved_by_user_id UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  decision_reason TEXT NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_leave_adjustments_emp
  ON leave_adjustments (organization_id, employee_id, leave_year, status);

-- 13. Reliable Notification Outbox (`notification_outbox`)
CREATE TABLE IF NOT EXISTS notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  event_type VARCHAR(60) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id UUID NOT NULL,
  recipient_user_id UUID NOT NULL REFERENCES users(id),
  channel VARCHAR(20) NOT NULL DEFAULT 'IN_APP',
  title_lo TEXT NOT NULL,
  title_en TEXT NOT NULL,
  message_lo TEXT NOT NULL,
  message_en TEXT NOT NULL,
  medical_sanitized BOOLEAN NOT NULL DEFAULT TRUE,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_status
  ON notification_outbox (organization_id, status, next_attempt_at);

COMMIT;
