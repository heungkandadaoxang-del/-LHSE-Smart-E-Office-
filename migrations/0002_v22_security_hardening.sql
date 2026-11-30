-- =============================================================================
-- LHSE Smart E-Office Enterprise — Migration 0002 (V2.2 Final Security Hardening)
-- Non-destructive, idempotent additive migration preserving all 13 V2.1 tables
-- and existing production/master data.
-- =============================================================================

BEGIN;

-- 1. Additive MFA encryption, state machine, replay protection & revocation watermark on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_state VARCHAR(30) NOT NULL DEFAULT 'NOT_ENROLLED',
  ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS mfa_pending_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS mfa_last_accepted_step INTEGER,
  ADD COLUMN IF NOT EXISTS mfa_recovery_code_hash TEXT,
  ADD COLUMN IF NOT EXISTS sessions_revoked_before TIMESTAMPTZ;

-- 2. Persistent multi-instance session management (session-bound MFA & revocation)
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID REFERENCES offices(id),
  department_id UUID REFERENCES departments(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  firebase_uid TEXT NOT NULL,
  token_auth_time INTEGER NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Web Browser',
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mfa_verified_at TIMESTAMPTZ,
  mfa_method VARCHAR(30) NOT NULL DEFAULT 'NONE',
  step_up_verified_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revocation_reason VARCHAR(80),
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_status ON user_sessions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_user_sessions_uid_auth_time ON user_sessions(firebase_uid, token_auth_time);

-- 3. Persistent shared MFA & security rate-limiting buckets
CREATE TABLE IF NOT EXISTS security_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID,
  department_id UUID,
  bucket_key VARCHAR(180) NOT NULL UNIQUE,
  scope_type VARCHAR(30) NOT NULL DEFAULT 'MFA_ACCOUNT',
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cooldown_until TIMESTAMPTZ,
  escalation_level INTEGER NOT NULL DEFAULT 0,
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

-- 4. Dedicated security events log
CREATE TABLE IF NOT EXISTS security_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID,
  department_id UUID,
  actor_user_id UUID,
  actor_email TEXT NOT NULL DEFAULT '',
  event_type VARCHAR(60) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'INFO',
  correlation_id VARCHAR(64) NOT NULL DEFAULT '',
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  details_json JSONB,
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'RECORDED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_security_events_org_created ON security_events(organization_id, created_at DESC);

-- 5. Additive private storage, quarantine & versioning columns on vault_documents
ALTER TABLE vault_documents
  ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(40) NOT NULL DEFAULT 'METADATA_ONLY',
  ADD COLUMN IF NOT EXISTS storage_object_key TEXT,
  ADD COLUMN IF NOT EXISTS scan_status VARCHAR(40) NOT NULL DEFAULT 'EXTERNAL_AV_BLOCKED',
  ADD COLUMN IF NOT EXISTS quarantine_reason TEXT,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS current_version_number INTEGER NOT NULL DEFAULT 1;

-- 6. Normalized vault document versions table
CREATE TABLE IF NOT EXISTS vault_document_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  department_id UUID NOT NULL REFERENCES departments(id),
  document_id UUID NOT NULL REFERENCES vault_documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  file_name TEXT NOT NULL,
  detected_mime_type VARCHAR(120) NOT NULL,
  claimed_mime_type VARCHAR(120) NOT NULL DEFAULT '',
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256_checksum VARCHAR(64) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL DEFAULT 'LOCAL_PRIVATE_ENCRYPTED',
  storage_object_key TEXT NOT NULL,
  scan_status VARCHAR(40) NOT NULL DEFAULT 'EXTERNAL_AV_BLOCKED',
  scan_notes TEXT NOT NULL DEFAULT '',
  uploaded_by_user_id UUID REFERENCES users(id),
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_vault_doc_versions_doc ON vault_document_versions(document_id, version_number DESC);

-- 7. Document vault access, preview, download & quarantine history
CREATE TABLE IF NOT EXISTS vault_document_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID,
  department_id UUID,
  document_id UUID NOT NULL REFERENCES vault_documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  actor_user_id UUID,
  actor_email TEXT NOT NULL,
  actor_role VARCHAR(40) NOT NULL,
  action VARCHAR(40) NOT NULL,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  correlation_id VARCHAR(64) NOT NULL DEFAULT '',
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'RECORDED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_vault_access_logs_doc ON vault_document_access_logs(document_id, created_at DESC);

COMMIT;
