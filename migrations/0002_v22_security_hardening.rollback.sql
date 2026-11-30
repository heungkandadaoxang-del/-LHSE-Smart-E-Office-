-- =============================================================================
-- LHSE Smart E-Office Enterprise — Rollback 0002 (V2.2 Final Security Hardening)
-- Safely reverts ONLY V2.2 additive tables/columns without touching V2.1 data.
-- Execute only after taking a verified Cloud SQL snapshot backup.
-- =============================================================================

BEGIN;

DROP TABLE IF EXISTS vault_document_access_logs;
DROP TABLE IF EXISTS vault_document_versions;
DROP TABLE IF EXISTS security_events;
DROP TABLE IF EXISTS security_rate_limits;
DROP TABLE IF EXISTS user_sessions;

ALTER TABLE vault_documents
  DROP COLUMN IF EXISTS current_version_number,
  DROP COLUMN IF EXISTS archived_at,
  DROP COLUMN IF EXISTS quarantine_reason,
  DROP COLUMN IF EXISTS scan_status,
  DROP COLUMN IF EXISTS storage_object_key,
  DROP COLUMN IF EXISTS storage_provider;

ALTER TABLE users
  DROP COLUMN IF EXISTS sessions_revoked_before,
  DROP COLUMN IF EXISTS mfa_recovery_code_hash,
  DROP COLUMN IF EXISTS mfa_last_accepted_step,
  DROP COLUMN IF EXISTS mfa_pending_secret_encrypted,
  DROP COLUMN IF EXISTS mfa_secret_encrypted,
  DROP COLUMN IF EXISTS mfa_state;

COMMIT;
