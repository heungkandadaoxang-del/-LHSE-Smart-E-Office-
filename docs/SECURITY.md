# LHSE Smart E-Office Enterprise — Security Architecture (V3.2)

- **Version:** V3.2 Release Security Hardening (V4.0 Master Prompt — PART A)
- **Last Updated:** 2026-11-30
- **Compliance Statement:** Controls below reflect actual implemented and tested engineering safeguards. External infrastructure prerequisites not provisioned in the preview runtime are explicitly marked `BLOCKED`. No formal OWASP ASVS, ISO 27001, or third-party penetration-test certification is claimed.

---

## 1. Centralized Startup Validation & Unified Environment Resolution (`src/lib/securityConfig.ts`)
- **Single Source of Truth:** `resolveSecurityEnvironment()` and `isProductionEnvironment()` unify `APP_ENV` and `NODE_ENV` across `server.ts`, `featureGates.ts`, `firebase-admin.ts`, `cryptoEnvelope.ts`, `vaultStorage.ts`, `malwareScanner.ts`, `zktecoAgentAuth.ts`, and `src/db/index.ts`.
- **Fail-Closed Validation:** Unknown tokens in `APP_ENV`/`NODE_ENV` throw `SECURITY_CONFIG_INVALID_ENV`; contradictory pairs (`APP_ENV=production` + `NODE_ENV=development|test`, or `APP_ENV=development|test` + `NODE_ENV=production`) throw `SECURITY_CONFIG_ENV_CONFLICT`. Staging optimization (`APP_ENV=staging` + `NODE_ENV=production`) is explicitly preserved and resolves strictly to `'staging'`.
- **Production Startup Guard (`assertStartupSecurityConfig`):** Blocks server startup with non-zero exit if production lacks 7 unique domain keys (or valid `GCP_KMS_KEY_RESOURCE` + 3 HMAC signing keys), `GCS_VAULT_BUCKET`, external AV (`CLAMAV_HOST` or `https://` `MALWARE_SCANNER_ENDPOINT`), explicit `https://` `TRUSTED_ORIGINS` (no wildcards), approved DB transport, or if `FIREBASE_REQUIRE_REVOCATION=false` or deprecated `ZKTECO_AGENT_SHARED_SECRET` is present.

---

## 2. Authentication, Mandatory Production Firebase Revocation & Sessions
- **Server-Side Verification (`src/lib/firebase-admin.ts`):** Every protected `/api/*` route verifies Firebase ID token signature, `aud`, `iss`, `sub`, `exp`, `iat`, and `email_verified === true`.
- **No Production Revocation Bypass:** In production, `verifyIdToken(token, true)` is unconditionally mandatory (`productionBypassAllowed: false`) — even `FIREBASE_REQUIRE_REVOCATION=false` or caller-passed `strictRequired: false` cannot weaken production enforcement. Upstream IAM failures return sanitized `503 AUTH_PROVIDER_UNAVAILABLE` with `X-Correlation-Id`.
- **Live IAM Capability Probe (`verifyFirebaseRevocationCapability`):** Actively tests Identity Toolkit Admin permissions rather than trusting env flags; truthfully reports `VERIFIED`, `BLOCKED`, or `FAILED` to `GET /api/security/status`.
- **No Auto-Promotion & Persistent PostgreSQL Sessions (`user_sessions`):** Bootstrap uses `BOOTSTRAP_OWNER_EMAIL` only; unauthorized accounts receive `403 UNAUTHORIZED_USER_REGISTRATION_DISABLED`; sessions support logout, logout-all (with fail-closed upstream Firebase revocation in prod), per-session revocation, rotation, and zero `localStorage` secret storage.

---

## 3. Session-Bound TOTP MFA & 15-Minute Step-Up
- **5-State Enrollment Machine:** `NOT_ENROLLED | PENDING_ENROLLMENT | ENROLLED | RESET_PENDING | DISABLED` with 100% local QR generation (`qrcode`) and scrypt-hashed one-time recovery codes.
- **Session Isolation & Step-Up:** MFA is bound to individual `user_sessions` rows; 15-minute `requireStepUpMfa` protects IAM, settings, document classification downgrades, HR private profile reveal, ZKTeco agent create/rotate/revoke, and payroll `APPROVED` / `FINALIZED` / `PAID` transitions.
- **Replay & Brute-Force Protection:** Atomic `users.mfa_last_accepted_step` blocks TOTP code reuse; `security_rate_limits` enforces escalating 60s/300s/900s lockouts.

---

## 4. Seven-Domain Cryptographic Key Separation & Cloud KMS (`src/lib/cryptoEnvelope.ts`)
- **7 Independent Security Domains (V3.2):**
  1. `mfa` (`MFA_ENCRYPTION_KEY`) — User TOTP secrets
  2. `hr_private` (`HR_PRIVATE_ENCRYPTION_KEY`) — Employee National ID, Passport, Bank Account PII
  3. `zkteco_agent` (`ZKTECO_AGENT_ENCRYPTION_KEY`) — Per-office ZKTeco collector HMAC credentials
  4. `vault` (`VAULT_ENCRYPTION_KEY`) — Encrypted Secure Document Vault binary blobs
  5. `download_token` (`DOWNLOAD_TOKEN_SIGNING_KEY`) — 60-second session-bound download HMAC tokens
  6. `session_binding` (`SESSION_BINDING_SECRET`) — HMAC-SHA256 session binding tokens
  7. `audit_checkpoint` (`AUDIT_CHECKPOINT_KEY`) — Signed audit hash-chain checkpoints
- **Zero Key Reuse & Rotation:** Production startup rejects key reuse across domains; every domain supports `*_PREVIOUS` zero-downtime key rotation.
- **Backward-Compatible Read & Verified Domain Migration:** `decryptSecretEnvelopeWithLegacyFallbackAsync` preserves non-destructive read compatibility for pre-V3.2 HR Private (`mfa`) and ZKTeco Agent (`session_binding`) rows; `migrateSecretEnvelopeDomainAsync` re-encrypts with timing-safe round-trip proof.
- **Cloud KMS Envelope Wrapping (`v31:kms-aes256gcm` & `LHSE31`):** Wired across MFA, HR Private Profile, ZKTeco Agent Secret, and Vault Binary with live DEK round-trip probe (`verifyKmsConnectivity`).

---

## 5. PostgreSQL Transport Security & Audit DB Role Separation
- **Database Transport Hardening (`src/db/index.ts`, `src/lib/securityConfig.ts`):**
  - Production permits ONLY Cloud SQL Unix socket (`/cloudsql/...`), Cloud SQL Auth Proxy loopback (`DB_TRANSPORT_MODE=cloud_sql_proxy` + `127.0.0.1`), or verified TLS (`DB_SSL_MODE=require|verify-ca|verify-full` with `rejectUnauthorized: true` and optional custom CA via `DB_SSL_CA_CERT`/`DB_SSL_CA_FILE`).
  - `DB_SSL_REJECT_UNAUTHORIZED=false` and `NODE_TLS_REJECT_UNAUTHORIZED=0` are strictly rejected in ALL environments.
- **Tamper-Evident Audit Trail & Non-Owner Role:** Serialized SHA-256 hash chain (`pg_advisory_xact_lock`), signed checkpoints, zero-password `migrations/0003_audit_roles_provision.sql`, and live `pg_auth_members` / `TRUNCATE` inspection (`inspectAuditDbRoleSeparation`).

---

## 6. Secure Document Vault, ZKTeco Collector Agents & Feature Gates
- **Vault & Malware Pipeline (`src/lib/vaultStorage.ts`, `src/lib/malwareScanner.ts`):** Magic-byte/extension/EICAR/archive-bomb checks, raw-byte SHA-256, `GcsVaultStorageAdapter` (UBLA + PAP), `ClamAvTcpScanner` & HTTPS-enforced `HttpAntivirusScanner`; downloads strictly require `scanStatus === 'CLEAN'`.
- **Office-Scoped ZKTeco K50 Collectors (`src/lib/zktecoAgentAuth.ts`, `scripts/zkteco-local-agent.ts`):** Canonical raw-body SHA-256 HMAC, atomic `zkteco_agent_nonces` replay lock (`409`), `±300s` skew, per-office & device allowlist, encrypted offline spool, zero public port 4370 exposure, zero biometric templates.
- **Server-Side Phase 3 Feature Gates (`src/lib/featureGates.ts`):** Production fails closed (`503 FEATURE_GATE_LOCKED`) on HRM, Payroll, and ZKTeco Agent routes until module flags plus `PHASE2_UAT_APPROVED=true` and `PHASE3_UAT_APPROVED=true` are enabled.

---

## 7. Remaining Production Prerequisites (`BLOCKED` in Preview)
See `/docs/PRODUCTION_INFRASTRUCTURE_CHECKLIST.md`:
1. Private GCS bucket (`GCS_VAULT_BUCKET`)
2. External ClamAV / HTTPS Antivirus engine (`CLAMAV_HOST` / `MALWARE_SCANNER_ENDPOINT`)
3. Google Cloud KMS key (`GCP_KMS_KEY_RESOURCE`) + Secret Manager 7-domain keys
4. Cloud SQL non-owner `lhse_app_runtime` role & verified TLS / Cloud SQL Unix socket cutover
5. Physical ZKTeco K50 collector deployment at `VTE-HQ` & `HSA-OFFICE`
6. Cloud SQL & GCS backup/restore verification drill
7. Owner Phase 2 & Phase 3 Final UAT sign-off before production cutover
