# LHSE Smart E-Office Enterprise — Security Audit Report (V4.1)

**Audit Scope**: Full-stack V4.0 -> V4.1 codebase (`116` scanned source/migration/script files, `115` PostgreSQL tables, Express API routes, Firebase Auth/MFA, RBAC/ABAC/SoD, DTO serialization, CSV exports, feature gates, and production startup probes).
**Final Verdict**: **STAGING HARDENED (`PASS`) / PRODUCTION `NO-GO` (External Infrastructure & Human UAT Blockers Remain)**

---

## 1. Remediated Findings in V4.1

| ID | Severity | Finding (V4.0 Baseline) | V4.1 Remediation | Verification |
| :--- | :---: | :--- | :--- | :---: |
| SEC-01 | High | Unscoped ERP repository queries & untrusted client `officeId`/`departmentId` filters enabled cross-office/cross-org IDOR | Scoped all ERP queries/writes by `actor.organizationId` + `resolveScopedQueryFilters` / `resolveScopedWriteTarget` / `assertRecordWithinScope` | `PASS` (Unit + Live DB Test 14) |
| SEC-02 | High | Raw DB rows risked exposing encrypted bank columns or financial totals to non-finance roles (`SUPER_ADMIN`, `FLY_ASH_SUPERVISOR`) | Added `toCustomerDto`, `toCustomer360Dto`, `toSupplierDto`, `toBankAccountDto` in `src/phase4/erpDtos.ts` | `PASS` (Unit Tests 2–3 + Live DB Test 14) |
| SEC-03 | High | Explicit `stepUpVerified: false` could be bypassed if `mfaVerified: true` | Updated `evaluateErpAccess` to enforce explicit `actor.stepUpVerified` boolean before falling back | `PASS` (Unit Test 5) |
| SEC-04 | High | Manual journals could bypass multi-step approval via `autoPost` or post directly to control accounts | Rejected manual `autoPost`, enforced `DRAFT -> SUBMITTED -> REVIEWED -> APPROVED -> POSTED`, blocked manual control-account posting | `PASS` (Live DB Tests 2–3) |
| SEC-05 | High | Production feature gates relied solely on env vars without checking DB `release_approvals` or revocation | Wired async fail-closed `evaluateProductionReleaseApprovals` + `POST /api/security/release-approvals/:id/revoke` | `PASS` (Unit Test 7 + Live DB Test 13 + `smoke:prod`) |
| SEC-06 | Medium | Unauthenticated `/api/ready` exposed latency/env/topology metadata without dedicated rate limiting | Minimized `/api/ready` strictly to `{ ok, ready, status, timestamp }` behind `60 req/min` rate limiter | `PASS` (Unit Test 8 + `smoke:prod`) |
| SEC-07 | Medium | CSV exports vulnerable to CWE-1236 formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) and lacked export audit logging | Enforced `sanitizeCsvCell` + Step-Up MFA + `REPORT_EXPORT_CSV` audit log on `/api/erp/reports/:reportCode?format=csv` | `PASS` (Unit Tests 4–5) |
| SEC-08 | High | Integration tests lacked production DB guard and previously ran against real `LHSE` org | Added `assertIntegrationTestEnvironmentAllowed` (blocks `APP_ENV=production`, `NODE_ENV=production`, `*_prod*` DB names, missing opt-in) + migrated all tests to `TEST_SANDBOX` orgs | `PASS` (Unit Test 9 + Live DB verification) |
| SEC-09 | Medium | Non-transactional audit logs could leave orphan records on rolled-back financial transactions | Updated `writeAuditLog(params, tx)` with `pg_advisory_xact_lock(918273645)` participating in active DB transactions | `PASS` (Live DB Tests 6 & 11) |
| FIN-01 | Critical | General Ledger / Trial Balance / Balance Sheet excluded `REVERSED` original entries while including `POSTED` mirror reversals (double-reversal distortion) | Updated `getErpDashboard` & `generateErpReport` to query `status IN ('POSTED', 'REVERSED')` | `PASS` (Live DB Test 5) |

---

## 2. Static Security & Supply-Chain Scan (`npm run security:scan`)

- **Files Scanned**: `116` (`src/`, `server.ts`, `scripts/`, `migrations/`)
- **Runtime / Dev Dependencies**: `24` runtime, `9` dev
- **CRITICAL Findings**: `0` (zero hardcoded keys/secrets, zero unsafe raw SQL string interpolation, zero `dangerouslySetInnerHTML`, zero dynamic `eval`/`new Function`, zero unguarded `rejectUnauthorized: false`)
- **WARNINGS**: `1` — `MISSING_PACKAGE_LOCK_JSON` (`package-lock.json` is absent in workspace; required before production CI `npm ci && npm audit`)

---

## 3. Open External Blockers (Why Production Remains `NO-GO`)

1. **Database-Level `audit_logs` Immutability Triggers (`BLOCKED`)**: `runtime_role = ai_studio_app_user` vs `audit_owner = ai_studio_admin`; DBA must apply `0003_v31_audit_immutability_and_rls.sql`.
2. **GCS Vault Bucket, Antivirus Scanner & Cloud KMS (`NOT CONFIGURED`)**: Staging uses local/app fallbacks; production boot strictly fails closed without them.
3. **Committed `package-lock.json` (`BLOCKED`)**: Required for deterministic production dependency auditing.
4. **Human OAuth/MFA UAT & Cloud SQL PITR Restore Drill (`NOT TESTED`)**.
