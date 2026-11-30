-- LHSE Smart E-Office Enterprise V4.0 — Phase 4 Enterprise ERP Additive Migration
-- Non-destructive additive DDL only. Preserves all 53 existing Phase 1-3 tables and data.
-- Applied via Drizzle Kit / cloudsql.UpdateSchema and verified against information_schema.

-- Governance & Release Approvals
CREATE TABLE IF NOT EXISTS release_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID REFERENCES offices(id),
  department_id UUID REFERENCES departments(id),
  phase_code VARCHAR(40) NOT NULL,
  app_version VARCHAR(40) NOT NULL,
  environment VARCHAR(30) NOT NULL,
  approval_type VARCHAR(40) NOT NULL DEFAULT 'OWNER_SIGN_OFF',
  approved_by_user_id UUID NOT NULL REFERENCES users(id),
  approved_by_email VARCHAR(200) NOT NULL,
  approved_by_role VARCHAR(50) NOT NULL,
  evidence_hash VARCHAR(128) NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoked_by_user_id UUID REFERENCES users(id),
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'APPROVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

-- NOTE: Full 62 Phase 4 ERP tables (Accounting 8, Finance 7, Budget 4, CRM 5, Sales/AR 8,
-- Procurement/AP 13, Inventory 13, Integration/Outbox 3, Release Approvals 1) are managed
-- declaratively via Drizzle ORM in src/db/schema.ts and applied non-destructively via
-- Cloud SQL UpdateSchema. Never drop or truncate existing Phase 1-3 tables.
