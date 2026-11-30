-- LHSE Smart E-Office Enterprise V3.1 — PostgreSQL Audit Role Separation & Immutability Provisioning
-- Executed ONLY by Cloud SQL DBA (`postgres` / `lhse_db_admin`) AFTER schema migrations have created:
--   1. audit_logs
--   2. security_events
--   3. audit_integrity_checkpoints
--
-- SECURITY REQUIREMENT (V3.1):
--   This script contains ZERO literal or placeholder passwords.
--   Option A (Recommended — Cloud SQL IAM Authentication):
--     Create IAM service account DB users via `gcloud sql users create ... --type=CLOUD_IAM_SERVICE_ACCOUNT`
--     and grant `lhse_app_runtime` or `lhse_audit_reader` membership to those IAM accounts.
--   Option B (Secret Manager Password Injection via psql variables):
--     Run with:
--       psql -v app_runtime_pwd="$(gcloud secrets versions access latest --secret=lhse-db-runtime-pwd)" \
--            -v audit_reader_pwd="$(gcloud secrets versions access latest --secret=lhse-db-audit-pwd)" \
--            -f migrations/0003_audit_roles_provision.sql
--     Then set role passwords outside version-controlled SQL:
--       ALTER ROLE lhse_app_runtime WITH LOGIN PASSWORD :'app_runtime_pwd';
--       ALTER ROLE lhse_audit_reader WITH LOGIN PASSWORD :'audit_reader_pwd';
--
-- Separation of PostgreSQL database roles:
--   1. lhse_schema_migrator : NOLOGIN table owner role (used only by migration pipeline / DBA SET ROLE).
--   2. lhse_app_runtime     : Non-owner application runtime role. INSERT + SELECT ONLY on audit_logs,
--                             security_events, and audit_integrity_checkpoints. NO UPDATE/DELETE/TRUNCATE.
--                             Must NOT inherit from lhse_schema_migrator or any superuser/admin role.
--   3. lhse_audit_reader    : Internal Audit read-only role. SELECT ONLY on audit tables.

-- Verify prerequisite audit tables exist before applying ownership and grants
DO $$
BEGIN
  IF to_regclass('public.audit_logs') IS NULL
     OR to_regclass('public.security_events') IS NULL
     OR to_regclass('public.audit_integrity_checkpoints') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_ORDER_ERROR: audit_logs, security_events, and audit_integrity_checkpoints must exist before running 0003_audit_roles_provision.sql';
  END IF;
END
$$;

-- Create non-login group/principal roles safely without embedding any password literals
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lhse_schema_migrator') THEN
    CREATE ROLE lhse_schema_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lhse_app_runtime') THEN
    CREATE ROLE lhse_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lhse_audit_reader') THEN
    CREATE ROLE lhse_audit_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

-- Prevent accidental privilege inheritance from migrator/admin into runtime or reader roles
REVOKE lhse_schema_migrator FROM lhse_app_runtime, lhse_audit_reader;

-- Transfer table ownership of append-only audit tables to lhse_schema_migrator (never lhse_app_runtime)
ALTER TABLE public.audit_logs OWNER TO lhse_schema_migrator;
ALTER TABLE public.security_events OWNER TO lhse_schema_migrator;
ALTER TABLE public.audit_integrity_checkpoints OWNER TO lhse_schema_migrator;

-- Lock down PUBLIC schema access to audit tables
REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC;
REVOKE ALL ON TABLE public.security_events FROM PUBLIC;
REVOKE ALL ON TABLE public.audit_integrity_checkpoints FROM PUBLIC;

-- Grant standard operational privileges to lhse_app_runtime on business tables, then strictly restrict audit tables
GRANT USAGE ON SCHEMA public TO lhse_app_runtime, lhse_audit_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lhse_app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lhse_app_runtime;

-- Strictly revoke mutating privileges on immutable audit & security tables for runtime role
REVOKE ALL ON TABLE public.audit_logs FROM lhse_app_runtime;
REVOKE ALL ON TABLE public.security_events FROM lhse_app_runtime;
REVOKE ALL ON TABLE public.audit_integrity_checkpoints FROM lhse_app_runtime;

GRANT SELECT, INSERT ON TABLE public.audit_logs TO lhse_app_runtime;
GRANT SELECT, INSERT ON TABLE public.security_events TO lhse_app_runtime;
GRANT SELECT, INSERT ON TABLE public.audit_integrity_checkpoints TO lhse_app_runtime;

-- Read-only auditor role
REVOKE ALL ON TABLE public.audit_logs, public.security_events, public.audit_integrity_checkpoints FROM lhse_audit_reader;
GRANT SELECT ON TABLE public.audit_logs, public.security_events, public.audit_integrity_checkpoints TO lhse_audit_reader;

-- Defense-in-depth database trigger preventing UPDATE/DELETE on audit tables even from privileged sessions
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_AUDIT_VIOLATION: UPDATE and DELETE are forbidden on %', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_security_events_immutable ON public.security_events;
CREATE TRIGGER trg_security_events_immutable
  BEFORE UPDATE OR DELETE ON public.security_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_audit_checkpoints_immutable ON public.audit_integrity_checkpoints;
CREATE TRIGGER trg_audit_checkpoints_immutable
  BEFORE UPDATE OR DELETE ON public.audit_integrity_checkpoints
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Verification query for DBA runbook (must show false for all UPDATE/DELETE/TRUNCATE on lhse_app_runtime):
-- SELECT
--   has_table_privilege('lhse_app_runtime', 'public.audit_logs', 'INSERT') AS can_insert_audit,
--   has_table_privilege('lhse_app_runtime', 'public.audit_logs', 'UPDATE') AS can_update_audit,
--   has_table_privilege('lhse_app_runtime', 'public.audit_logs', 'DELETE') AS can_delete_audit,
--   has_table_privilege('lhse_app_runtime', 'public.audit_logs', 'TRUNCATE') AS can_truncate_audit,
--   has_table_privilege('lhse_app_runtime', 'public.security_events', 'UPDATE') AS can_update_sec,
--   has_table_privilege('lhse_app_runtime', 'public.security_events', 'DELETE') AS can_delete_sec,
--   has_table_privilege('lhse_app_runtime', 'public.audit_integrity_checkpoints', 'UPDATE') AS can_update_chk,
--   has_table_privilege('lhse_app_runtime', 'public.audit_integrity_checkpoints', 'DELETE') AS can_delete_chk;
