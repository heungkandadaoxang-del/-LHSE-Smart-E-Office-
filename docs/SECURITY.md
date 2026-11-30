# LHSE Smart E-Office Enterprise — Security Architecture (V3.1)

- **Version:** V3.1 Super Security Hardening & Phase 3 Final UAT Gate
- **Last Updated:** 2026-11-30
- **Baseline Reviewed Commit:** `29e6e3ec4b351be088e2c648d857eee4edb67339`
- **Compliance Statement:** Controls below reflect actual implemented and tested engineering safeguards. External infrastructure prerequisites not provisioned in the preview runtime are explicitly marked `BLOCKED`. No formal OWASP ASVS, ISO 27001, or penetration-test certification is claimed.

---

## 1. Authentication, Firebase Token Revocation & Sessions
- **Server-side verification (`src/lib/firebase-admin.ts`):** Every protected `/api/*` route verifies Firebase ID token signature, `aud`, `iss`, `sub`, `exp`, `iat`, and `email_verified === true`.
- **Fail-Closed Revocation in Production:** Calls `adminAuth.verifyIdToken(token, true)` without permanent downgrade caching. In production (`APP_ENV=production` / `NODE_ENV=production` or `FIREBASE_STRICT_REVOCATION=true`), IAM/ADC lookup failures fail closed with `503 AUTH_PROVIDER_UNAVAILABLE` and `X-Correlation-Id`.
- **No Auto-Promotion & No Unauthorized Self-Registration:** Bootstrap uses `process.env.BOOTSTRAP_OWNER_EMAIL` only. Unauthorized Google accounts receive `403 UNAUTHORIZED_USER_REGISTRATION_DISABLED`. Last active Executive/Admin lockout prevention is enforced.
- **Persistent PostgreSQL Sessions (`user_sessions`):** Supports `GET /api/auth/sessions`, `POST /api/auth/logout`, `POST /api/auth/logout-all`, `POST /api/auth/sessions/:id/revoke`, `POST /api/auth/sessions/rotate`, and admin session revocation. Session tokens/IDs (`X-LHSE-Session-Id`) are held strictly in JS memory (zero `localStorage` secrets).

---

## 2. Session-Bound TOTP MFA & 15-Minute Step-Up
- **5-State Enrollment Machine:** `NOT_ENROLLED | PENDING_ENROLLMENT | ENROLLED | RESET_PENDING | DISABLED` with 100% local QR generation (`qrcode` library — zero third-party QR URLs) and scrypt-hashed one-time recovery codes.
- **Session Isolation:** MFA status is recorded per `user_sessions` row (`mfa_verified_at`, `step_up_verified_at`). Verifying MFA in Browser A never authenticates Browser B.
- **15-Min Step-Up MFA (`requireStepUpMfa`):** Mandatory on IAM administration, system settings, document classification downgrades, HR private profile reveal, ZKTeco agent create/rotate/revoke, and payroll `APPROVED` / `FINALIZED` / `PAID` transitions.
- **Replay & Brute-Force Protection:** Atomic `users.mfa_last_accepted_step` blocks TOTP code reuse; PostgreSQL `security_rate_limits` enforces 5 failures / 5 min → 60s / 300s / 900s escalating lockouts + `security_events` + admin alerting.

---

## 3. Five-Domain Key Separation & Cloud KMS Call-Site Integration
- **Domain Key Isolation (`src/lib/cryptoEnvelope.ts`):** Five independent cryptographic domains (`SESSION_SIGNING_KEY`, `MFA_ENCRYPTION_KEY`, `AUDIT_CHECKPOINT_SIGNING_KEY`, `VAULT_DOWNLOAD_TOKEN_SECRET`, `PRIVATE_PROFILE_ENCRYPTION_KEY`).
- **Cloud KMS Envelope Encryption (`v31:kms-aes256gcm` & `LHSE31` Binary):** Per-record 256-bit DEKs are generated locally and wrapped via Google Cloud KMS (`KMS_KEY_RESOURCE_NAME`) when configured, with strict Additional Authenticated Data (AAD) binding.
- **All 3 Call-Sites Wired in V3.1:**
  1. **MFA TOTP Secrets** (`src/db/repository.ts` — AAD `mfa:<userId>`)
  2. **Employee Private Profiles** (`src/db/hrmRepository.ts` — AAD `private-profile:<orgId>:<employeeId>`)
  3. **Document Vault Encrypted Blobs** (`src/lib/vaultStorage.ts` — AAD `vault:<orgId>:<docId>:v<version>`)
- **Live Connectivity & Round-Trip Verification:** `verifyKmsConnectivity()` checks key metadata AND performs a live encrypt/decrypt DEK round-trip with AAD verification, reporting `VERIFIED`, `CONNECTED`, `BLOCKED`, or `FAILED` truthfully to `GET /api/security/status`.

---

## 4. Secure Document Vault, GCS & Antivirus Pipeline
- **Real Binary Upload & Static Inspection:** Accepts allowed office/image extensions up to `VAULT_MAX_FILE_BYTES`; verifies magic bytes vs extension, rejects PE/ELF/Mach-O/shebang/HTML/SVG/EICAR active payloads, computes raw-byte SHA-256 checksums.
- **External Adapters (Fail-Closed in Production):**
  - `GcsVaultStorageAdapter` (`VAULT_STORAGE_BACKEND=gcs`, private bucket with UBLA + PAP).
  - `ClamAvTcpScanner` & `HttpAntivirusScanner` (`ANTIVIRUS_MODE=clamav_tcp|http`) quarantining infected or unscannable blobs.
- **60-Second Session-Bound Signed Downloads:** HMAC-SHA256 tokens bound to `(docId, versionNumber, userId, sessionId, disposition)`, audited in `vault_document_access_logs`.

---

## 5. Office-Scoped ZKTeco K50 Collector Agent Security (V3.1)
- **Zero Public Port 4370 Exposure:** ZKTeco K50 devices remain on private office LANs (`VTE-HQ`, `HSA-OFFICE`). Only outbound HTTPS pushes from office-local collectors (`scripts/zkteco-local-agent.ts`) reach `POST /api/hrm/attendance/agent-push`.
- **Canonical Raw-Body HMAC-SHA256 (`src/lib/zktecoAgentAuth.ts`):** Signs `POST\n/api/hrm/attendance/agent-push\n<timestamp>\n<nonce>\n<sha256_hex(req.rawBody)>` using per-agent secrets stored encrypted in `zkteco_agents` (legacy org-wide `ZKTECO_AGENT_SHARED_SECRET` deprecated).
- **Persistent Replay Lock & Scope Enforcement:** Atomic `zkteco_agent_nonces` unique `(agent_id, nonce)` rejects replays (`409 AGENT_REPLAY_DETECTED`); enforces `±300s` clock skew, HTTPS in production, batch size limit (`ZKTECO_AGENT_MAX_BATCH_SIZE`), per-office & allowed-device isolation (`403`), key rotation with configurable grace window, immediate revocation, and AES-256-GCM encrypted offline disk spool with ack-only pruning.
- **Zero Biometric Templates:** Biometric templates never leave the K50 device.

---

## 6. HRM / Payroll Authorization, IT Admin Isolation & Feature Gates
- **Server-Side Feature Gates (`src/lib/featureGates.ts`):** In `APP_ENV=production`, `/api/hrm/*`, payroll, and ZKTeco agent routes fail closed (`503 FEATURE_GATE_LOCKED`) unless the module flag AND `PHASE2_UAT_APPROVED=true` AND `PHASE3_UAT_APPROVED=true` are enabled.
- **IT Admin (`SUPER_ADMIN`) Privacy Isolation:** Explicitly denied access to HR private profiles, salaries, payroll runs, employee payslips, and HR/payroll reports (`SOD-02`).
- **Attendance Infrastructure Isolation:** `EMPLOYEE` and `DEPT_MANAGER` cannot view or modify ZKTeco device metadata, mappings, batches, or collector agents.
- **Private Profile & Report Auditing:** Every private profile read/reveal (`PRIVATE_PROFILE_READ`, `PRIVATE_PROFILE_REVEAL`) and report export (`HRM_REPORT_EXPORT`) writes an audit log entry.
- **CSV/Excel Formula Injection Prevention:** Neutralizes leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters across all tabular exports.

---

## 7. Tamper-Evident Audit Trail & Database Role Separation
- **Serialized SHA-256 Hash Chain & Signed Checkpoints:** `writeAuditLog` uses `pg_advisory_xact_lock`, redacts secrets, and supports signed `audit_integrity_checkpoints`.
- **Hardened Audit DB Role Provisioning (`migrations/0003_audit_roles_provision.sql`):** Contains zero literal placeholder passwords (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`), documents Cloud SQL IAM / Secret Manager activation, and attaches append-only triggers across `audit_logs`, `security_events`, and `audit_integrity_checkpoints`.
- **Live Role Privilege Audit (`inspectAuditDbRoleSeparation`):** Inspects `pg_roles` (`rolsuper`), table ownership, direct `UPDATE`/`DELETE`/`TRUNCATE` privileges, and inherited roles via `pg_auth_members`. In sandbox preview (`ai_studio_admin`), truthfully reports `BLOCKED`.

---

## 8. Remaining Production Prerequisites (`BLOCKED` in Preview)
See `/docs/PRODUCTION_INFRASTRUCTURE_CHECKLIST.md` for step-by-step GCP provisioning of:
1. Private GCS bucket (UBLA + PAP)
2. External ClamAV / HTTP Antivirus engine
3. Google Cloud KMS key + Secret Manager 5-domain keys
4. Cloud SQL non-owner `lhse_app_runtime` role via `0003_audit_roles_provision.sql`
5. Physical ZKTeco K50 collector deployment at `VTE-HQ` & `HSA-OFFICE`
6. Owner Phase 2 & Phase 3 Final UAT sign-off before flipping production feature gates
