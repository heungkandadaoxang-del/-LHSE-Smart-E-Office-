-- ============================================================================
-- LHSE Smart E-Office Enterprise V4.2 — Rollback Script for 0007_v42_leave_compliance.sql
--
-- WARNING: Only execute under DBA supervision when rolling back V4.2 Leave Compliance
-- schema extensions before production go-live. Preserves all V1–V4.1 base tables.
-- ============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_leave_balance_ledger_immutable ON leave_balance_ledger;
DROP FUNCTION IF EXISTS prevent_leave_ledger_mutation();

DROP TABLE IF EXISTS notification_outbox;
DROP TABLE IF EXISTS leave_adjustments;
DROP TABLE IF EXISTS leave_attachments;
DROP TABLE IF EXISTS leave_approvals;
DROP TABLE IF EXISTS leave_balance_ledger;
DROP TABLE IF EXISTS leave_request_days;
DROP TABLE IF EXISTS leave_entitlements;
DROP TABLE IF EXISTS employee_work_schedules;
DROP TABLE IF EXISTS leave_policy_versions;

DROP INDEX IF EXISTS uq_leave_requests_idempotency;

ALTER TABLE leave_requests
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS policy_version_id,
  DROP COLUMN IF EXISTS required_approval_steps_json,
  DROP COLUMN IF EXISTS current_approval_step,
  DROP COLUMN IF EXISTS is_emergency,
  DROP COLUMN IF EXISTS personal_event_type,
  DROP COLUMN IF EXISTS hourly_hours,
  DROP COLUMN IF EXISTS requested_minutes,
  DROP COLUMN IF EXISTS duration_mode;

ALTER TABLE leave_balances
  DROP COLUMN IF EXISTS last_reconciled_at,
  DROP COLUMN IF EXISTS settled_or_expired_days,
  DROP COLUMN IF EXISTS manual_adjustment_days,
  DROP COLUMN IF EXISTS approved_future_days,
  DROP COLUMN IF EXISTS opening_balance_days;

ALTER TABLE holiday_calendars
  DROP COLUMN IF EXISTS official_announcement_ref,
  DROP COLUMN IF EXISTS eligible_gender,
  DROP COLUMN IF EXISTS holiday_category;

ALTER TABLE leave_types
  DROP COLUMN IF EXISTS legal_reference,
  DROP COLUMN IF EXISTS is_medical_confidential,
  DROP COLUMN IF EXISTS allow_hourly,
  DROP COLUMN IF EXISTS category;

COMMIT;
