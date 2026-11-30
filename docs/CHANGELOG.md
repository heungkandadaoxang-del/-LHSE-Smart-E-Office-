# Changelog — LHSE Smart E-Office Enterprise

## [V3.2] — 2026-11-30 — Release Security Hardening (V4.0 Master Prompt — PART A Review Gate)
### Centralized Security Config & Fail-Closed Production Startup
- Added `src/lib/securityConfig.ts` unifying `APP_ENV` and `NODE_ENV` validation across all security modules (`server.ts`, `featureGates.ts`, `firebase-admin.ts`, `cryptoEnvelope.ts`, `vaultStorage.ts`, `malwareScanner.ts`, `src/db/index.ts`), rejecting unknown/conflicting environment strings (`SECURITY_CONFIG_INVALID_ENV` / `SECURITY_CONFIG_ENV_CONFLICT`).
- Wired `assertStartupSecurityConfig()` into `server.ts` startup to fail closed in production if any required domain key (or Cloud KMS + 3 HMAC keys), `GCS_VAULT_BUCKET`, external AV (`CLAMAV_HOST` or HTTPS `MALWARE_SCANNER_ENDPOINT`), explicit HTTPS `TRUSTED_ORIGINS`, or approved PostgreSQL transport is missing, or if `FIREBASE_REQUIRE_REVOCATION=false` or deprecated `ZKTECO_AGENT_SHARED_SECRET` is configured.

### Mandatory Production Firebase Revocation & Live IAM Probe
- Hardened `src/lib/firebase-admin.ts` to unconditionally enforce `verifyIdToken(token, true)` in production (removing any `FIREBASE_REQUIRE_REVOCATION=false` or `strictRequired: false` production bypass), fail closed (`503 AUTH_PROVIDER_UNAVAILABLE`) on production `revokeFirebaseRefreshTokensIfAvailable` outages, and resolve `firebase-applet-config.json` safely in both `tsx` source execution and compiled `dist-server/server.mjs` bundles.
- Added live `verifyFirebaseRevocationCapability()` IAM probe wired into `GET /api/security/status`.

### 7-Domain Cryptographic Key Separation & Non-Destructive Migration
- Expanded `src/lib/cryptoEnvelope.ts` from 5 to **7 isolated domains** (`mfa`, `hr_private`, `zkteco_agent`, `vault`, `download_token`, `session_binding`, `audit_checkpoint`) with `inspectEnvelopeMetadata()`, `decryptSecretEnvelopeWithLegacyFallbackAsync()`, and timing-safe round-trip verified `migrateSecretEnvelopeDomainAsync()`.
- Updated `src/db/hrmRepository.ts` so Employee Private Profiles encrypt under `hr_private` (with legacy `mfa` read fallback) and ZKTeco Agent secrets encrypt under `zkteco_agent` (with legacy `session_binding` read fallback).

### PostgreSQL Transport Security & Release Verification Pipeline
- Hardened `src/db/index.ts` (`buildSecurePgPoolConfig`, `getDatabaseTransportStatus`) to require Cloud SQL Unix socket (`/cloudsql/...`), Cloud SQL Auth Proxy loopback, or verified TLS (`rejectUnauthorized: true`) in production while blocking `DB_SSL_REJECT_UNAUTHORIZED=false` / `NODE_TLS_REJECT_UNAUTHORIZED=0` in ALL environments.
- Fixed `scanBufferWithHttpAv` in `src/lib/malwareScanner.ts` to propagate explicit `env` so `APP_ENV=production` rejects plaintext `http://` scanner URLs consistently.
- Added release build & verification scripts to `package.json` (`typecheck`, `build:client`, `build:server` -> `dist-server/server.mjs`, `test:unit`, `test:integration`, `smoke:prod`, `verify:release`), created `scripts/smoke-prod-startup.ts`, and added 14 V3.2 regression tests (`src/phase3/v32SecurityHardening.test.ts`), bringing verified automated tests to **68 / 68 PASS** plus **4 / 4 compiled production smoke checks PASS**.
- Updated `GET /api/health`, `GET /api/security/status`, `SecurityVerificationPage.tsx`, `LoginPortal.tsx`, `DocumentVaultPage.tsx`, `navigation.ts`, `.env.example`, and documentation to V3.2 (including honest `BLOCKED` reporting for backup/restore verification). Stopped at Part A review gate before Phase 4 ERP.

---

## [V3.1] — 2026-11-30 — Super Security Hardening, HRM Integration & Phase 3 Final UAT Gate
### Server-Side Production Feature Gates & Configuration
- Added `src/lib/featureGates.ts` (`resolveAppEnvironment`, `evaluateFeatureGate`, `getFeatureGateSnapshot`, `requireFeatureGate`) enforcing fail-closed `503 FEATURE_GATE_LOCKED` on HRM, Payroll, and ZKTeco Agent routes in `APP_ENV=production` unless module flags plus `PHASE2_UAT_APPROVED=true` and `PHASE3_UAT_APPROVED=true` are enabled.
- Updated `.env.example` with V3.1 feature gate variables, agent batch/skew limits, and deprecation notice for the legacy org-wide `ZKTECO_AGENT_SHARED_SECRET`.

### Cloud KMS Call-Site Integration & Audit DB Role Hardening
- Upgraded `src/lib/cryptoEnvelope.ts` with `v31:kms-aes256gcm` and `LHSE31` binary envelope formats, async KMS wrap/unwrap/rewrap helpers, and live DEK round-trip `verifyKmsConnectivity()`.
- Wired Cloud KMS envelope encryption across all 3 sensitive call-sites: MFA TOTP secrets (`src/db/repository.ts`), Employee Private Profiles (`src/db/hrmRepository.ts`), and Document Vault encrypted binaries (`src/lib/vaultStorage.ts`).
- Hardened `migrations/0003_audit_roles_provision.sql` to remove literal placeholder passwords (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`), document Cloud SQL IAM / Secret Manager setup, and enforce append-only triggers across `audit_logs`, `security_events`, and `audit_integrity_checkpoints`.
- Upgraded `inspectAuditDbRoleSeparation()` and pure `evaluateAuditRolePrivilegeSnapshot()` to inspect `rolsuper`, `TRUNCATE`, table ownership across all 3 audit tables, and inherited roles via `pg_auth_members`.

### Office-Scoped ZKTeco K50 Collector Agent Security
- Added PostgreSQL tables `zkteco_agents` and `zkteco_agent_nonces` via `migrations/0004_v31_security_hardening.sql` (with rollback `0004_v31_security_hardening.rollback.sql`), expanding live Cloud SQL from 51 to **53 tables** with zero data loss.
- Created `src/lib/zktecoAgentAuth.ts` (case-insensitive canonical raw-body SHA-256 HMAC-SHA256 verification, HTTPS-in-prod, `±300s` skew, grace-period key rotation, immediate revocation, office & allowed-device scope enforcement, batch size limits).
- Added Step-Up MFA agent lifecycle endpoints (`GET/POST /api/hrm/attendance/agents`, `POST /api/hrm/attendance/agents/:id/rotate`, `POST /api/hrm/attendance/agents/:id/revoke`) and hardened `POST /api/hrm/attendance/agent-push` with dedicated rate limiting, raw-body verification (`req.rawBody`), and atomic persistent nonce replay lock (`409 AGENT_REPLAY_DETECTED`).
- Created `scripts/zkteco-local-agent.ts` with AES-256-GCM `EncryptedOfflineSpool` and ack-only batch pruning (zero biometric templates).

### HRM, Payroll & Reporting Hardening
- Hardened `src/phase3/payrollEngine.ts` with strict fail-closed `validatePitBrackets`, `validatePayrollPolicyConfig`, `validatePayrollPeriodDates`, and `validateEmployeePayrollInput` (`400 PAYROLL_POLICY_INVALID` — never silently computes 0 tax).
- Enforced atomic duplicate payroll run prevention (`409 PAYROLL_DUPLICATE_RUN`), automatic period locking on `FINALIZED`/`PAID`, locked-period attendance/leave/OT mutation guards (`409 PAYROLL_PERIOD_LOCKED`), office-specific holiday filtering, central `workflow_requests` linking, and released-only employee payslip visibility (`FINALIZED`/`PAID`).
- Enforced `EMPLOYEE`/`DEPT_MANAGER` isolation from ZKTeco device/agent infrastructure, audited private profile reads/reveals (`PRIVATE_PROFILE_READ`/`PRIVATE_PROFILE_REVEAL`), enforced server-side department filter pinning & audit logging (`HRM_REPORT_EXPORT`) for all 14 HRM reports, and expanded CSV/Excel formula injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`).
- Added 17 V3.1 automated unit & security tests (`src/phase3/v31SecurityHardening.test.ts`), bringing total verified automated tests to **54 / 54 PASS**.
- Added V3.1 documentation suite (`ZKTECO_AGENT_SETUP.md`, `HRM_UAT_CHECKLIST.md`, `PAYROLL_POLICY_CONFIGURATION.md`, `PRODUCTION_INFRASTRUCTURE_CHECKLIST.md`) and updated all 8 existing docs.

---

## [V3.0] — 2026-11-30 — Production Security Integration + Phase 3 HRM, Attendance, ZKTeco & Payroll
- Expanded Cloud SQL schema from 18 to 51 tables (33 Phase 3 HRM, Attendance, Leave, Overtime, Benefits, Business Trips, Payroll, Payslips, GL Journals, and Security Checkpoint tables).
- Delivered 7 Phase 3 HRM frontend modules (HRM Hub, Employee Profile & Private Records, Attendance & ZKTeco, Leave & Overtime, BigInt Payroll Engine, Employee Payslips, 14 HRM Reports), HRM REST API router (`src/routes/hrmRoutes.ts`), attendance & leave/OT processing engines, and BigInt LAK payroll calculation engine.
- Added real GCS Vault adapter, ClamAV TCP & HTTP antivirus adapters, Cloud KMS envelope adapter, signed audit integrity checkpoints, and Security Verification V3.0 dashboard.

---

## [V2.2] — 2026-11-30 — Final Security Hardening & Phase 2 UAT Gate
### Security & Authentication Hardening
- **Fail-Closed Firebase Token Revocation (`src/lib/firebase-admin.ts`):** Removed permanent revocation downgrade cache; enforces `verifyIdToken(token, true)` and returns `503 AUTH_PROVIDER_UNAVAILABLE` in production if IAM/ADC revocation checks fail.
- **Persistent Multi-Instance Sessions (`user_sessions`):** Replaced volatile in-memory revocation map with PostgreSQL `user_sessions` supporting `GET /api/auth/sessions`, `POST /api/auth/logout`, `POST /api/auth/logout-all`, `POST /api/auth/sessions/:id/revoke`, `POST /api/auth/sessions/rotate`, and admin `POST /api/users/:id/revoke-sessions`.
- **AES-256-GCM MFA Secret Encryption & Local QR (`src/lib/cryptoEnvelope.ts`, `src/components/phase2/MfaModal.tsx`):** Encrypted TOTP secrets using per-record DEKs wrapped by `MFA_ENCRYPTION_KEY` with user-ID AAD; replaced external QR dependencies with local `qrcode` data-URI rendering.
- **Session-Bound MFA, 15-Min Step-Up & Enrollment State Machine:** Bound MFA verification to individual `user_sessions` rows (Browser B never inherits Browser A MFA); added 5-state lifecycle, one-time scrypt-hashed recovery codes, admin MFA reset (`POST /api/users/:id/mfa-reset`), and `requireStepUpMfa` for high-risk IAM/settings/classification actions.
- **Persistent Brute-Force Protection & Atomic Replay Guard:** Added `security_rate_limits` (5 failures / 5 min -> 60s/300s/900s lockout), `security_events`, admin security notifications, and atomic PostgreSQL `users.mfa_last_accepted_step`.
- **Governance & Error Classification:** Removed hardcoded personal owner email in favor of `BOOTSTRAP_OWNER_EMAIL`; prevented last-executive/admin deactivation; separated `401` / `403` / `429` / `503` responses with `X-Correlation-Id`.
- **Production Headers & Audit Serialization:** Added Firebase-compatible CSP, `frame-ancestors`, HSTS on HTTPS prod, `TRUSTED_ORIGINS` CSRF allowlist, and `pg_advisory_xact_lock` on SHA-256 audit hash-chain appends.

### Secure Document Vault Completion
- Added real `multipart/form-data` binary upload (`POST /api/vault-documents/upload`) with progress indicator, magic-byte/extension/EICAR inspection (`src/lib/vaultStorage.ts`), server raw-byte SHA-256 checksums, private AES-256-GCM encrypted blob storage (`.private-vault/`), short-lived 60-second session-bound signed downloads & safe inline preview, versioning (`vault_document_versions`), access history (`vault_document_access_logs`), quarantine/release, archival, and classification downgrade protection (`canChangeDocumentClassification`).
- Added transparent UI & API disclosure marking unprovisioned GCS Private Bucket and External Antivirus Engine as `BLOCKED`.

### Database Migration
- Applied non-destructive migration `migrations/0002_v22_security_hardening.sql` (with rollback `0002_v22_security_hardening.rollback.sql`) to Cloud SQL PostgreSQL (`18` tables live; all existing master data preserved).

---

## [V2.1] — 2026-11-29 — Super Security Hotfix & Phase 2 Completion
- Resolved Google Sign-In 401 ADC mismatch, disabled first-user auto-promotion and automatic unauthorized registration, added RFC 6238 TOTP MFA, and delivered Correspondence, Document Vault, Meetings, and Notification Center.

## [V2.0] — 2026-11-29 — Phase 1 Verification & Phase 2 Core Modules
- Added RBAC/ABAC/SoD verification suite, SHA-256 audit hash chain, reporting, and Phase 2 enterprise shell.
