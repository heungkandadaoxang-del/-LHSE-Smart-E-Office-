-- LHSE Smart E-Office Enterprise V3.0 — Rollback Script (Non-Destructive for Phase 1 & Phase 2 tables)
-- WARNING: Only run on staging if rolling back V3.0 tables before production go-live.

BEGIN;

DROP TABLE IF EXISTS business_trip_requests CASCADE;
DROP TABLE IF EXISTS welfare_requests CASCADE;
DROP TABLE IF EXISTS training_records CASCADE;
DROP TABLE IF EXISTS training_programs CASCADE;
DROP TABLE IF EXISTS performance_evaluations CASCADE;
DROP TABLE IF EXISTS performance_cycles CASCADE;
DROP TABLE IF EXISTS payroll_adjustments CASCADE;
DROP TABLE IF EXISTS payroll_item_details CASCADE;
DROP TABLE IF EXISTS payroll_items CASCADE;
DROP TABLE IF EXISTS payroll_runs CASCADE;
DROP TABLE IF EXISTS payroll_periods CASCADE;
DROP TABLE IF EXISTS salary_components CASCADE;
DROP TABLE IF EXISTS salary_structures CASCADE;
DROP TABLE IF EXISTS overtime_records CASCADE;
DROP TABLE IF EXISTS overtime_requests CASCADE;
DROP TABLE IF EXISTS leave_transactions CASCADE;
DROP TABLE IF EXISTS leave_requests CASCADE;
DROP TABLE IF EXISTS leave_balances CASCADE;
DROP TABLE IF EXISTS leave_policies CASCADE;
DROP TABLE IF EXISTS leave_types CASCADE;
DROP TABLE IF EXISTS holiday_calendars CASCADE;
DROP TABLE IF EXISTS attendance_adjustments CASCADE;
DROP TABLE IF EXISTS attendance_daily_records CASCADE;
DROP TABLE IF EXISTS shift_assignments CASCADE;
DROP TABLE IF EXISTS shift_definitions CASCADE;
DROP TABLE IF EXISTS attendance_raw_events CASCADE;
DROP TABLE IF EXISTS attendance_import_batches CASCADE;
DROP TABLE IF EXISTS attendance_device_mappings CASCADE;
DROP TABLE IF EXISTS attendance_devices CASCADE;
DROP TABLE IF EXISTS employee_private_profiles CASCADE;
DROP TABLE IF EXISTS employment_contracts CASCADE;
DROP TABLE IF EXISTS positions CASCADE;
DROP TABLE IF EXISTS audit_integrity_checkpoints CASCADE;

ALTER TABLE vault_document_versions
  DROP COLUMN IF EXISTS storage_generation,
  DROP COLUMN IF EXISTS scanner_engine,
  DROP COLUMN IF EXISTS scanned_at,
  DROP COLUMN IF EXISTS scanner_evidence_json;

ALTER TABLE user_sessions
  DROP COLUMN IF EXISTS login_event_id,
  DROP COLUMN IF EXISTS binding_token_hash;

COMMIT;
