# LHSE Smart E-Office Enterprise — Security Architecture & Hardening Reference (V4.1)

**Version**: `4.1.0-staging` · **Security Posture**: Staging Hardened / Production **NO-GO** (External Infra Pending)

---

## 1. Identity, Authentication & Session-Bound MFA

- **Authentication**: Real Firebase Authentication (Google Sign-In) verified server-side via Firebase Admin SDK. Zero client-side auth bypass, zero auto-promotion of first user, zero automatic registration of unauthorized Google accounts.
- **Session Model**: HttpOnly, SameSite, Secure (in production) session cookies bound to server-side `user_sessions` rows with revocation support (`sessions_revoked_before`). No auth tokens stored in `localStorage`.
- **MFA (RFC 6238 TOTP)**: Real authenticator enrollment (`mfa_state`: `NOT_ENROLLED -> PENDING_ENROLLMENT -> ENROLLED`), AES-256-GCM encrypted TOTP secrets (`mfa_secret_encrypted`), replay protection (`mfa_last_accepted_step`), hashed recovery codes, and per-session `mfa_verified_at` / Step-Up MFA (`stepUpVerified`) enforcement.
- **V4.1 Step-Up Fix**: `evaluateErpAccess` enforces explicit `stepUpVerified === false` even when the session has `mfaVerified === true`, preventing stale MFA sessions from performing high-risk ERP actions (`erp.journal.approve`, `erp.journal.post`, `erp.journal.reverse`, `erp.period.manage`, `erp.payment.approve`, `erp.payment.confirm`, `erp.budget.approve`, `erp.budget.override`, `erp.ap.exception_approve`, `erp.supplier.bank.edit`, `erp.inventory.adjust.approve`, `erp.payroll.post_gl`, `erp.reports.export_sensitive`, `erp.release.approve`, `erp.release.revoke`).

---

## 2. Authorization: RBAC, ABAC, Separation of Duties & Data Minimization

- **Strict `SUPER_ADMIN` Finance Isolation**: `SUPER_ADMIN` is denied access to confidential accounting, treasury, supplier bank details, financial reports, and Customer 360 financial totals (`DENY_SUPER_ADMIN_FINANCE_ISOLATION`).
- **Strict `INTERNAL_AUDITOR` Read-Only Guarantee**: `INTERNAL_AUDITOR` is permitted read-only inspection across ERP/audit datasets and blocked from every write/approval/mutation (`DENY_AUDITOR_READ_ONLY`).
- **ABAC Multi-Tenant & Office/Department Enforcement (`src/phase4/erpPolicy.ts`)**:
  - Every ERP query and mutation is scoped by `actor.organizationId`.
  - Non-org-wide roles (`DEPT_MANAGER`, `PROJECT_MANAGER`, `FLY_ASH_SUPERVISOR`, `EMPLOYEE`) are restricted to their own `officeId`/`departmentId` (`resolveScopedQueryFilters`, `resolveScopedWriteTarget`, `assertRecordWithinScope`), returning `403 DENY_ABAC_SCOPE_MISMATCH` on cross-org, cross-office, or cross-department IDOR attempts.
- **Separation of Duties (SoD)**:
  - Journal lifecycle: `DRAFT -> SUBMITTED -> REVIEWED -> APPROVED -> POSTED`. Preparer cannot review, approve, or post their own journal entry (`DENY_SOD_PREPARER_POSTER_SPLIT`).
  - Manual journals cannot bypass approval via `autoPost: true` (`AUTOPOST_NOT_ALLOWED_FOR_MANUAL_JOURNAL`), and cannot post directly to control accounts (`CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED`).
  - AP 3-way match exception approvals require an independent approver (`DENY_SOD_SELF_APPROVAL`) + Step-Up MFA.
- **DTO Data Minimization (`src/phase4/erpDtos.ts`)**:
  - `toBankAccountDto` and `toSupplierDto` unconditionally strip encrypted ciphertext columns (`accountNumberEncrypted`, `bankAccountEncrypted`) before serialization.
  - `toSupplierDto` redacts `bankName`, `bankAccountMasked`, `bankApprovedByUserId`, and `apAccountId` unless the caller holds `erp.supplier.bank.read`.
  - `toCustomerDto` / `toCustomer360Dto` redact `creditLimitBase`, `arAccountId`, invoices, and financial summary totals unless the caller holds `erp.finance.read`.
- **CSV Formula Injection Neutralization (CWE-1236)**: `sanitizeCsvCell` neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r` payloads while preserving strict signed decimal numbers (e.g., `-150000.00`), applied across all ERP report CSV exports alongside `REPORT_EXPORT_CSV` audit logging.

---

## 3. Cryptographic Controls & Transport Security

- **7-Domain Key Separation**: Dedicated key domains for `mfa`, `hr_private`, `zkteco_agent`, `vault`, `download`, `session`, and `audit` with `*_PREVIOUS` key rotation support and fail-closed production validation.
- **PostgreSQL Transport Security**: Production enforces TLS with certificate verification (`DB_SSL_REJECT_UNAUTHORIZED=false` fails startup immediately, verified by `smoke:prod`).
- **Audit Log Integrity**: Transactional `writeAuditLog(params, tx)` acquires `pg_advisory_xact_lock(918273645)` and participates in the caller's PostgreSQL transaction so rolled-back financial transactions leave zero orphan `audit_logs` and preserve an unbroken SHA-256 hash chain (`verifyAuditChainInDb() -> valid: true, brokenIds: []`).

---

## 4. Attack Surface Minimization & Release Gates

- **Minimal Unauthenticated `/api/ready`**: Rate-limited (`60 req/min` per IP) and returns strictly `{ ok, ready, status, timestamp }` — zero leakage of database versions, latency, environment names, or internal topology.
- **DB-Backed Production Feature Gates (`src/lib/featureGates.ts`)**: In `production`, Phase 3 HRM and Phase 4 ERP routes fail closed (`503 FEATURE_GATE_LOCKED`) unless BOTH environment flags AND active unrevoked `release_approvals` rows exist in PostgreSQL. Revoking a release approval (`POST /api/security/release-approvals/:id/revoke`, Step-Up MFA + `erp.release.revoke`) immediately locks production routes.
- **Integration Test Environment Guard (`src/phase4/integrationTestGuard.ts`)**: Write-capable DB integration tests strictly refuse to execute when `APP_ENV=production`, `NODE_ENV=production`, `LHSE_PRODUCTION=true`, any `*_prod*` database name/URL is detected, or `LHSE_ALLOW_INTEGRATION_DB=true` is absent.

---

## 5. Known Open Security/Infrastructure Blockers (Production `NO-GO`)

| Item | Current Status | Required Production Action |
| :--- | :--- | :--- |
| DB-level `audit_logs` immutability triggers (`UPDATE`/`DELETE` block) | `BLOCKED` | Run `migrations/0003_v31_audit_immutability_and_rls.sql` as PostgreSQL table owner (`ai_studio_admin` or DBA) and run app as least-privilege `ai_studio_app_user` |
| Dedicated Cloud KMS keyring | `NOT CONFIGURED` | Provision GCP KMS keyring and set KMS key resource URIs |
| GCS Vault bucket + private IAM | `NOT CONFIGURED` | Provision `GCS_VAULT_BUCKET` with uniform bucket-level access |
| Antivirus malware scanning (ClamAV / Cloud AV) | `NOT CONFIGURED` | Deploy scanner service and enforce `AV_SCAN_MODE=enforced` |
| Committed `package-lock.json` + `npm audit --omit=dev` | `WARNING / BLOCKED` | Generate & commit `package-lock.json` and gate CI on `npm ci && npm audit` |
