# Changelog — LHSE Smart E-Office Enterprise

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
