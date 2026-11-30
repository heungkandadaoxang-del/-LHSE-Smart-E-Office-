-- LHSE Smart E-Office Enterprise V3.0 — PostgreSQL Audit Role Separation & Immutability Provisioning
-- Run by Cloud SQL DBA (`lhse_db_admin` / `postgres`) in staging/production before claiming true DB-enforced audit immutability.
--
-- Separation of PostgreSQL database roles:
--   1. lhse_app_runtime     : Non-owner application runtime role. INSERT + SELECT ONLY on audit_logs & security_events. NO UPDATE/DELETE/TRUNCATE.
--   2. lhse_schema_migrator : Schema migration role owning DDL & tables. Not used by web server runtime.
--   3. lhse_audit_reader    : Internal Audit read-only role. SELECT ONLY on audit_logs, security_events, audit_integrity_checkpoints.
--   4. lhse_db_admin        : Break-glass Cloud SQL administrator (never used by app runtime).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lhse_schema_migrator') THEN
    CREATE ROLE lhse_schema_migrator NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lhse_app_runtime') THEN
    CREATE ROLE lhse_app_runtime LOGIN PASSWORD 'REPLACE_WITH_SECRET_MANAGER_PASSWORD';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lhse_audit_reader') THEN
    CREATE ROLE lhse_audit_reader LOGIN PASSWORD 'REPLACE_WITH_SECRET_MANAGER_PASSWORD';
  END IF;
END
$$;

-- Transfer table ownership of append-only audit tables to lhse_schema_migrator (never lhse_app_runtime)
ALTER TABLE audit_logs OWNER TO lhse_schema_migrator;
ALTER TABLE security_events OWNER TO lhse_schema_migrator;
ALTER TABLE audit_integrity_checkpoints OWNER TO lhse_schema_migrator;

-- Grant standard operational privileges to lhse_app_runtime on business tables, then strictly restrict audit tables
GRANT USAGE ON SCHEMA public TO lhse_app_runtime, lhse_audit_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lhse_app_runtime;

-- Strictly revoke mutating privileges on immutable audit & security tables for runtime role
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM lhse_app_runtime;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE security_events FROM lhse_app_runtime;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_integrity_checkpoints FROM lhse_app_runtime;

GRANT SELECT, INSERT ON TABLE audit_logs TO lhse_app_runtime;
GRANT SELECT, INSERT ON TABLE security_events TO lhse_app_runtime;
GRANT SELECT, INSERT ON TABLE audit_integrity_checkpoints TO lhse_app_runtime;

-- Read-only auditor role
REVOKE ALL ON TABLE audit_logs, security_events, audit_integrity_checkpoints FROM lhse_audit_reader;
GRANT SELECT ON TABLE audit_logs, security_events, audit_integrity_checkpoints TO lhse_audit_reader;

-- Defense-in-depth database trigger preventing UPDATE/DELETE on audit_logs even from privileged sessions
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_AUDIT_VIOLATION: UPDATE and DELETE are forbidden on %', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_security_events_immutable ON security_events;
CREATE TRIGGER trg_security_events_immutable
  BEFORE UPDATE OR DELETE ON security_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_audit_checkpoints_immutable ON audit_integrity_checkpoints;
CREATE TRIGGER trg_audit_checkpoints_immutable
  BEFORE UPDATE OR DELETE ON audit_integrity_checkpoints
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
