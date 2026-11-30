# LHSE Smart E-Office — Enterprise Security Architecture (Super Security Profile)

- **Baseline Standard:** OWASP ASVS Level 2 (All Modules)
- **Elevated Standard:** OWASP ASVS Level 3 Controls for Accounting/Finance, Payroll, Privileged Administration, and Confidential Documents
- **Document Version:** 1.0 (Phase 0 Baseline)
- **Certification / Readiness Notice:** **NOT PRODUCTION-READY OR CERTIFIED IN PHASE 0.** Security controls listed below define the mandatory implementation and verification requirements for Phases 1–8.

---

## 1. Authentication, Session & Access Security

| Control Area | Mandatory Implementation Standard | Target Phase |
| :--- | :--- | :---: |
| **Transport Security** | HTTPS/TLS 1.2+ enforced via reverse proxy, HSTS (`max-age=31536000; includeSubDomains`), secure internal service links. | Phase 1 / Deploy |
| **Identity & MFA** | Managed OIDC/SSO adapter or reviewed local auth with **Argon2id** (`m=65536, t=3, p=4`). Mandatory **TOTP MFA** for privileged roles (Super Admin, Finance Manager, Payroll Approver, Executive, Internal Auditor). | Phase 1 |
| **Session Cookies** | Server-side opaque session token stored hashed (`SHA-256`) in `sessions` table; delivered via `HttpOnly`, `Secure`, `SameSite=Lax` (or `Strict`) cookie. Idle & absolute session timeouts + instant server-side revocation. Never store tokens in `localStorage`. | Phase 1 |
| **CSRF Protection** | Synchronizer / double-submit CSRF token tied to server session on all state-changing `POST`/`PUT`/`PATCH`/`DELETE` requests. | Phase 1 |
| **Authorization & IDOR/BOLA** | Server-side deny-by-default RBAC + ABAC scope verification on every resource lookup (`organization_id`, `office_id`, `department_id`, `owner_id`, `sensitivity`). Same guard applied to reports, exports, search, WebSockets, attachments, and AI tools. | Phase 1+ |
| **Mass Assignment & Input Validation** | Strict Zod schemas with `.strict()` stripping/rejecting unexpected fields on every endpoint; parameterized Prisma queries only (zero raw interpolated SQL). | Phase 1+ |
| **Rate Limiting & Lockout** | Per-IP and per-account sliding window rate limits on `/api/auth/*`, MFA verification, password resets, file uploads, and AI endpoints; exponential account lockout with `security_events` alert. | Phase 1 |

---

## 2. Browser, API, File & Network Defenses

- **Strict CORS Allowlist:** Explicit `APP_URL` allowlist; never `*` with credentials.
- **Security Headers & CSP:** `Content-Security-Policy` (no `unsafe-eval`, strict `script-src`/`frame-ancestors`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restricting geolocation/camera/notifications to explicit origin prompts.
- **XSS Prevention:** React safe JSX bindings; zero `dangerouslySetInnerHTML` on untrusted data; sanitized markdown rendering where used.
- **Private File Storage & Uploads:**
  - Validate MIME type via magic-byte inspection + extension allowlist + strict file size limits.
  - Files land in quarantine prefix for malware scanning adapter (ClamAV / cloud scanner) before marking `CLEAN`.
  - Stored in private object bucket (never public URLs); downloads issued via short-lived (<= 60s) authorized signed URLs after RBAC check.
- **SSRF Protection:** Outbound server HTTP calls (integrations/webhooks) validate target URLs against private RFC1918/link-local/metadata IP blocks (`169.254.169.254`, `127.0.0.1`, `10.0.0.0/8`).

---

## 3. Specialized Domain Security Boundaries

### 3.1 ZKTeco K50 Biometric Boundary (`LHSE-FSCAN.008`)
- Devices remain on isolated office LANs (Vientiane & Hongsa). No public port forwarding.
- Local attendance agent pushes outbound over HTTPS with device-agent mutual/HMAC authentication.
- **Zero Biometric Data in Cloud:** Fingerprint templates and raw biometric vectors are strictly excluded from agent payloads, PostgreSQL tables, logs, and AI prompts.

### 3.2 Gemini AI Assistant Security Boundary
- Invoked exclusively from backend `/api/ai/*` using server-side `GEMINI_API_KEY`.
- **RBAC Pre-Filtering:** Retrieval executes under the requesting user's exact permissions before any context is assembled.
- **Prompt Injection Defense:** User documents and external text are delimited as untrusted data blocks with strict system instructions preventing instruction override or cross-tenant exfiltration.
- **Data Loss Prevention (DLP):** Payroll figures, personal national IDs, bank account numbers, biometric records, and `CONFIDENTIAL` documents are redacted/blocked from external AI requests unless an explicitly approved enterprise data-handling policy is active.
- **Zero Autonomous Mutations:** AI tools are strictly read/draft-only. AI cannot approve workflows, execute payments, alter salaries, delete records, or modify roles.

### 3.3 PWA & Offline Cache Security
- Service worker caches static shell assets ONLY.
- API responses containing HR, Finance, Payroll, Audit, or Confidential documents return `Cache-Control: no-store, private` and are never stored in CacheStorage.
- Logout clears all user-specific IndexedDB/CacheStorage entries and revokes Web Push subscriptions.

---

## 4. Audit Integrity, Secrets & Recovery

- **Immutable Redacted Audit Logs:** Every mutation and sensitive read logs `actor_user_id`, `action`, `resource_type`, `resource_id`, `timestamp`, `request_id`, `reason`, and `before/after` diffs with passwords, tokens, MFA secrets, and bank/salary fields redacted. Each entry chains `prev_hash → entry_hash` (SHA-256) for tamper detection.
- **Secrets Management:** Runtime secrets injected via environment / Secret Manager; `.env.example` contains placeholders only; automated secret scanning in CI.
- **Encryption at Rest & Backups:** Cloud SQL & S3 encryption at rest (AES-256 / KMS); automated daily encrypted database backups with scheduled quarterly restore drills tracked in `backup_records`.
- **Dependency & Vulnerability Governance:** Automated `npm audit` / SCA scanning and OWASP ASVS verification checklist prior to Staging and Production sign-off.
