# LHSE Smart E-Office Enterprise — Security Architecture (V2.2)

- **Version:** V2.2 Final Security Hardening
- **Last Updated:** 2026-11-30
- **Baseline Reviewed Commit:** `b18f4acda8e32b590cd0b82711b0d97d17beca28`

## 1. Authentication & Firebase Token Revocation
- **Server-side verification (`src/lib/firebase-admin.ts`):** Every protected `/api/*` request verifies the Firebase ID Token signature, `aud`, `iss`, `sub`, `exp`, `iat`, and `email_verified === true`.
- **Fail-Closed Revocation in Production:** Calls `adminAuth.verifyIdToken(token, true)` directly without any permanent capability-downgrade cache. When `NODE_ENV === 'production'` (or `FIREBASE_STRICT_REVOCATION=true`), any IAM/ADC failure returns **`503 AUTH_PROVIDER_UNAVAILABLE`** with an `X-Correlation-Id` rather than silently downgrading revocation enforcement.
- **No Hardcoded Personal Owner:** Account bootstrap uses `process.env.BOOTSTRAP_OWNER_EMAIL` exclusively. First-user auto-promotion and unauthorized self-registration remain permanently disabled (`403 UNAUTHORIZED_USER_REGISTRATION_DISABLED`).
- **Strict Error Classification:**
  - `401`: Missing, malformed, expired, invalid, or revoked Bearer token / revoked session.
  - `403`: Authenticated identity lacks account pre-registration, account is `INACTIVE`, CSRF origin rejected, RBAC/ABAC/SoD denied, or MFA/step-up required.
  - `429`: Rate limit or persistent MFA brute-force lockout active (`Retry-After` header included).
  - `503`: PostgreSQL Cloud SQL (`DATABASE_UNAVAILABLE`) or identity provider (`AUTH_PROVIDER_UNAVAILABLE`) outage.

## 2. Multi-Instance Persistent Sessions (`user_sessions`)
- Every authenticated login binds to a PostgreSQL `user_sessions` row tracking `user_id`, `firebase_uid`, `device_label`, `ip_address`, `expires_at`, `last_activity_at`, `mfa_verified_at`, `step_up_verified_at`, `revoked_at`, and `status`.
- Supported operations: `GET /api/auth/sessions`, `POST /api/auth/logout`, `POST /api/auth/logout-all` (also triggers Firebase `revokeRefreshTokens` when credentials permit), `POST /api/auth/sessions/:id/revoke`, `POST /api/auth/sessions/rotate`, and admin `POST /api/users/:id/revoke-sessions`.
- **Zero `localStorage` Secrets:** Firebase Auth uses session/in-memory persistence, and `X-LHSE-Session-Id` is held strictly in JavaScript module memory (`src/services/apiClient.ts`).

## 3. Session-Bound TOTP MFA & AES-256-GCM Envelope Encryption
- **Envelope Encryption (`src/lib/cryptoEnvelope.ts`):** TOTP secrets are never stored in plaintext. Each secret is encrypted with a unique 256-bit random DEK via AES-256-GCM bound to user identity via AAD (`mfa:<userId>`), and the DEK is wrapped by external `MFA_ENCRYPTION_KEY`. Production fails closed if `MFA_ENCRYPTION_KEY` is missing.
- **100% Local QR Code Rendering:** Enrollment QR codes are generated locally in the browser using the `qrcode` library (`QRCode.toDataURL`) — secrets are never transmitted to any third-party QR service.
- **5-State Enrollment Lifecycle:** `NOT_ENROLLED | PENDING_ENROLLMENT | ENROLLED | RESET_PENDING | DISABLED`. Pending enrollment secrets are stored in `mfa_pending_secret_encrypted` and promoted only after a valid 6-digit TOTP verification. Rotating an active secret requires recent authentication (15 min) AND valid current TOTP or active step-up MFA.
- **Session-Bound Verification & 15-Min Step-Up:** MFA verification updates `user_sessions.mfa_verified_at` and `user_sessions.step_up_verified_at` — verifying on Browser A never unlocks Browser B. Sensitive IAM, organization settings, and classification downgrade routes require fresh 15-minute step-up verification (`requireStepUpMfa`).
- **Atomic Replay Prevention & Persistent Brute-Force Lockout:** `users.mfa_last_accepted_step` prevents TOTP code reuse across instances. `security_rate_limits` enforces 5 failed attempts per 5 minutes -> escalating 60s / 300s / 900s cooldowns, writes `security_events`, and notifies administrators.

## 4. Secure Document Vault Pipeline
- **Real Binary Upload (`multer` memory buffer):** Accepts `.pdf`, `.png`, `.jpg`, `.jpeg`, `.docx`, `.xlsx`, `.txt`, `.csv` up to 10 MB (`VAULT_MAX_FILE_BYTES`).
- **Magic-Byte & Active Content Inspection (`src/lib/vaultStorage.ts`):** Never trusts client MIME types or sizes. Rejects zero-byte, oversized, mismatched extension/magic-byte spoofs, Windows PE (`MZ`), Linux ELF, Mach-O, shebang scripts, HTML/SVG active content, and EICAR antivirus test strings.
- **Raw-Byte Integrity & Private Encrypted Storage:** Computes SHA-256 over the authentic uploaded byte buffer and encrypts blobs with AES-256-GCM inside `.private-vault/` (never exposed via static file middleware).
- **Short-Lived Signed Downloads & Access Auditing:** Issues 60-second HMAC-SHA256 tokens bound to `(docId, versionNumber, userId, sessionId, disposition)`, verifies document quarantine status and active session on download, and records every event in `vault_document_versions` and `vault_document_access_logs`.

## 5. Audit Trail Integrity & HTTP Security Headers
- **Tamper-Evident Audit Hash Chain:** `writeAuditLog` acquires a PostgreSQL transaction advisory lock (`pg_advisory_xact_lock`) to serialize concurrent SHA-256 hash-chain appends and redacts secret keys/tokens from metadata before persistence.
- **Tamper-Evident vs. True Immutability Distinction:** The application-level SHA-256 hash chain makes post-hoc modification **tamper-evident** (`GET /api/audit-logs/verify`). True **storage immutability** in production additionally requires provisioning a dedicated non-owner PostgreSQL role with `REVOKE UPDATE, DELETE ON audit_logs` and exporting immutable audit logs to WORM/Cloud Logging storage.
- **Production Headers:** Sets Firebase-compatible `Content-Security-Policy` with `frame-ancestors`, `Strict-Transport-Security` (HTTPS prod), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Cache-Control: no-store, private` on API responses, and `X-Correlation-Id`.

## 6. Explicit Remaining Production GCP Prerequisites (`BLOCKED` in Sandbox)
1. **GCS Private Bucket (`GCS_VAULT_BUCKET`):** Provision private Google Cloud Storage bucket with Uniform Bucket-Level Access and service-account Workload Identity.
2. **External Antivirus Engine (`MALWARE_SCANNER_ENDPOINT`):** Deploy ClamAV / managed AV scanning worker to complement active static magic-byte & EICAR screening.
3. **Google Cloud KMS (`GCP_KMS_KEY_RESOURCE` & `MFA_ENCRYPTION_KEY`):** Supply externally managed 32-byte KEK via Secret Manager / Cloud KMS before enabling `NODE_ENV=production`.
4. **PostgreSQL Append-Only Audit Role:** Provision non-owner runtime DB credentials that lack `UPDATE`/`DELETE` privileges on `audit_logs` and `security_events`.
5. **Production Environment Variables:** Set `TRUSTED_ORIGINS`, `BOOTSTRAP_OWNER_EMAIL` (only during initial bootstrap), and `FIREBASE_STRICT_REVOCATION=true`.
