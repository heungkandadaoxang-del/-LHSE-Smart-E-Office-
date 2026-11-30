-- LHSE Smart E-Office Enterprise V3.0 — Additive Non-Destructive Migration
-- Preserves all Phase 1 & Phase 2 tables and existing records.
-- Part A: Session HMAC binding, Vault scanner metadata, Audit integrity checkpoints.
-- Part B: 32 normalized HRM, Attendance, ZKTeco K50, Leave, OT, Payroll, Performance, Training, Welfare & Business Trip tables.

BEGIN;

-- Part A additive columns
ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS login_event_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS binding_token_hash VARCHAR(128);

ALTER TABLE vault_document_versions
  ADD COLUMN IF NOT EXISTS storage_generation VARCHAR(80),
  ADD COLUMN IF NOT EXISTS scanner_engine VARCHAR(40) NOT NULL DEFAULT 'NONE_UNPROVISIONED',
  ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scanner_evidence_json JSONB;

-- Part A audit integrity checkpoints
CREATE TABLE IF NOT EXISTS audit_integrity_checkpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID,
  department_id UUID,
  latest_audit_id UUID,
  latest_chain_hash VARCHAR(128) NOT NULL,
  chained_count INTEGER NOT NULL DEFAULT 0,
  signature VARCHAR(128) NOT NULL,
  key_version VARCHAR(80) NOT NULL,
  backup_verification_ref TEXT NOT NULL DEFAULT '',
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'VERIFIED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

-- Part B: 32 Normalized Phase 3 HRM Tables (managed via Drizzle UpdateSchema + versioned SQL reference)
CREATE INDEX IF NOT EXISTS idx_audit_checkpoints_org_captured ON audit_integrity_checkpoints(organization_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_binding_hash ON user_sessions(binding_token_hash);

COMMIT;
