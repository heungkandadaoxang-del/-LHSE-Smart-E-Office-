# LHSE Smart E-Office Enterprise — Verification & Test Report (V3.2)

- **Version:** V3.2 — Release Security Hardening (V4.0 Master Prompt — PART A ONLY)
- **Date:** 2026-11-30
- **Database Verified:** Cloud SQL PostgreSQL (`ai-studio-684f5164`, project `rare-sorter-fsmzh`, region `asia-southeast1`) — **53 live tables**, zero schema resets and zero master records deleted (`organizations`: 1, `offices`: 2, `departments`: 5, `users`: 1).
- **Phase 4 (Part B) Status:** **NOT STARTED (PAUSED)** — stopped cleanly at the Part A Review Gate awaiting explicit owner approval before Phase 4 ERP implementation.
- **Honest Compliance Disclaimer:** This report records actual reproduced command outputs, automated test results, compiled production startup smoke checks, HTTP probes, and browser inspection only. It uses strict 7-state reporting (`CONFIGURED`, `CONNECTED`, `IMPLEMENTED`, `VERIFIED`, `PARTIAL`, `BLOCKED`, `FAILED`) and does **not** claim formal OWASP ASVS, ISO 27001, SOC 2, or third-party penetration-test certification.

---

## 1. Reproduced V3.2 Release Verification Pipeline (`npm run verify:release`)

| Step / Command | Scope | Reproduced Result | Status |
|---|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | Strict TypeScript static analysis across client, server, migrations & scripts | `0` errors | `VERIFIED` |
| `npm run build:client` (`vite build`) | Production React/Vite client SPA bundle (`dist/`) | Clean build (`1760` modules, `dist/index.html` + hashed CSS/JS assets) | `VERIFIED` |
| `npm run build:server` (`esbuild server.ts ...`) | Compiled Node 22 ESM production backend bundle (`dist-server/server.mjs`) | Clean build (`dist-server/server.mjs`, `679.5kb`) | `VERIFIED` |
| `npm run test` (`tsx --test` across all 6 suites) | All 54 prior tests (Phase 0, Phase 1, V2.2, V3.0, V3.1) + **14 new V3.2 security hardening tests** (`V3.2-01`..`V3.2-14`) | **68 / 68 passed, 0 failed** | `VERIFIED` |
| `npm run smoke:prod` (`tsx scripts/smoke-prod-startup.ts`) | Spawns compiled `node dist-server/server.mjs` across 3 fail-closed exit scenarios (incomplete prod config, `APP_ENV=production`+`NODE_ENV=development` conflict, `DB_SSL_REJECT_UNAUTHORIZED=false`) + 1 valid synthetic production boot verifying `/api/health` (`200`, `phase: "3.2"`, `environment: "production"`, 7 domains, `productionBypassAllowed: false`, `CLOUD_SQL_AUTH_PROXY`), security headers (CSP `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Strict-Transport-Security`), `/api/hrm/dashboard` (`503 FEATURE_GATE_LOCKED`), `/api/security/status` (`401`), and static SPA (`200`) | **4 / 4 production smoke checks PASS** | `VERIFIED` |
| Live HTTP & Browser Verification (`http://localhost:3000`) | Live `/api/health` (`phase: "3.2"`), unauthenticated `401` route enforcement, Playwright Chromium render & zero-localStorage-secret check | Verified against restarted V3.2 server | `VERIFIED` |

---

## 2. Automated Test Suite Breakdown (68 / 68 PASS)

1. `src/phase0/architectureRules.test.ts` — Phase 0 13-group navigation, SoD invariants, workflow state machine.
2. `src/phase1/domainLogic.test.ts` — Organization master data, department/office separation, transfer validation.
3. `src/phase1/securityVerification.test.ts` — Firebase fail-closed revocation, MFA AES-256-GCM envelope, TOTP replay, rate limiting, vault magic bytes, signed download tokens, audit hash chain.
4. `src/phase3/hrmPayroll.test.ts` — Attendance processing, leave/OT reconciliation, BigInt LAK payroll calculation, SSO/PIT calculation, 7-state SoD transitions, GL journal balancing, IT Admin exclusion.
5. `src/phase3/v31SecurityHardening.test.ts` — 17 V3.1 security hardening tests (`V3.1-01`..`V3.1-17`).
6. `src/phase3/v32SecurityHardening.test.ts` — **14 new V3.2 release hardening tests (`V3.2-01`..`V3.2-14`)**:
   - `V3.2-01`: Unified `APP_ENV` & `NODE_ENV` validation rejecting unknown/conflicting values while preserving `APP_ENV=staging` + `NODE_ENV=production` -> `'staging'`.
   - `V3.2-02`: Production startup validation rejecting missing domain keys (`HR_PRIVATE_ENCRYPTION_KEY`, `ZKTECO_AGENT_ENCRYPTION_KEY`, etc.) and cross-domain key reuse.
   - `V3.2-03`: Production startup accepting valid `GCP_KMS_KEY_RESOURCE` + 3 HMAC signing keys while rejecting malformed KMS resource paths.
   - `V3.2-04`: Production startup rejecting `FIREBASE_REQUIRE_REVOCATION=false`, deprecated `ZKTECO_AGENT_SHARED_SECRET`, wildcard/HTTP `TRUSTED_ORIGINS`, missing `GCS_VAULT_BUCKET`, and HTTP `MALWARE_SCANNER_ENDPOINT`.
   - `V3.2-05`: Firebase revocation policy unconditionally removing production bypass even when `FIREBASE_REQUIRE_REVOCATION=false` or `strictRequired: false`.
   - `V3.2-06`: Live Firebase revocation IAM probe (`verifyFirebaseRevocationCapability`) distinguishing `VERIFIED` / `BLOCKED` / `FAILED`, and `revokeFirebaseRefreshTokensIfAvailable` failing closed (`503 AUTH_PROVIDER_UNAVAILABLE`) in production.
   - `V3.2-07`: **7-Domain** cryptographic key separation (`mfa`, `hr_private`, `zkteco_agent`, `vault`, `download_token`, `session_binding`, `audit_checkpoint`) isolating HR Private PII and ZKTeco Agent secrets from MFA and Session domains.
   - `V3.2-08`: Backward-compatible legacy read fallback decrypting pre-V3.2 HR Private (`mfa`) and ZKTeco Agent (`session_binding`) envelopes without data loss.
   - `V3.2-09`: Verified domain migration (`migrateSecretEnvelopeDomainAsync`) re-encrypting legacy records to dedicated V3.2 domains with timing-safe round-trip verification and proving old domains can no longer decrypt migrated records.
   - `V3.2-10`: PostgreSQL transport security approving Cloud SQL Unix socket (`/cloudsql/...`), Cloud SQL Auth Proxy loopback (`127.0.0.1`), and verified TLS (`sslmode=verify-full|verify-ca|require`).
   - `V3.2-11`: PostgreSQL transport security blocking `DB_SSL_REJECT_UNAUTHORIZED=false` and `NODE_TLS_REJECT_UNAUTHORIZED=0` in ALL environments and blocking unencrypted remote TCP in production.
   - `V3.2-12`: `buildSecurePgPoolConfig` enforcing `ssl: { rejectUnauthorized: true }` for TLS, Unix socket path for Cloud SQL, and failing closed on unencrypted production TCP.
   - `V3.2-13`: Vault storage & malware scanner honoring unified `APP_ENV=production` (not just `NODE_ENV=production`), rejecting local vault fallback and plaintext `http://` AV endpoints.
   - `V3.2-14`: Feature gate `resolveAppEnvironment` strictly rejecting unknown/conflicting environment strings instead of silently defaulting to `development`.

---

## 3. Honest 7-State Control & Production Infrastructure Blocker Matrix

| Control ID | Security / Infrastructure Area | Current Status | Evidence & Honest Disclosure |
|---|---|---|---|
| `SEC-V32-01` | Centralized Validated Security Config & Fail-Closed Startup (`src/lib/securityConfig.ts`) | `VERIFIED` | Unified `APP_ENV`/`NODE_ENV` across all security modules; compiled `dist-server/server.mjs` exits non-zero on invalid/incomplete prod configs (`smoke:prod` PASS). |
| `SEC-V32-02` | Mandatory Production Firebase Revocation & Live IAM Probe (`src/lib/firebase-admin.ts`) | `VERIFIED` (Code) / `BLOCKED` (Runtime IAM) | Production bypass removed (`productionBypassAllowed: false`); `verifyFirebaseRevocationCapability()` probes actual Identity Toolkit IAM permissions live. |
| `SEC-V32-03` | 7-Domain Cryptographic Separation & Verified Migration (`src/lib/cryptoEnvelope.ts`, `src/db/hrmRepository.ts`) | `VERIFIED` | Dedicated `hr_private` & `zkteco_agent` domains separated from `mfa` & `session_binding` with non-destructive legacy fallback and round-trip verified migration. |
| `SEC-V32-04` | PostgreSQL Transport Security (`src/db/index.ts`, `src/lib/securityConfig.ts`) | `VERIFIED` (Code) / `BLOCKED` (Preview TCP) | Enforces `/cloudsql/...`, Auth Proxy loopback, or verified TLS (`rejectUnauthorized: true`); forbids disabling cert verification in all environments. |
| `SEC-V32-05` | Release Build & Production Smoke Pipeline (`package.json`, `scripts/smoke-prod-startup.ts`) | `VERIFIED` | `npm run verify:release` executes `typecheck`, `build:client`, `build:server`, 68 automated tests, and 4 compiled production smoke checks. |
| `INFRA-01` | Private Google Cloud Storage Bucket (`GCS_VAULT_BUCKET`) | `BLOCKED` | Private GCS bucket (UBLA + PAP) not provisioned in sandbox preview. |
| `INFRA-02` | External Malware Scanner (`CLAMAV_HOST` / `MALWARE_SCANNER_ENDPOINT`) | `BLOCKED` | External ClamAV / HTTPS AV daemon not provisioned in sandbox preview (static binary & EICAR inspection active; unscanned blobs stay quarantined). |
| `INFRA-03` | Google Cloud KMS (`GCP_KMS_KEY_RESOURCE` Live Round-Trip) | `BLOCKED` | Cloud KMS key ring & IAM encrypter/decrypter binding not provisioned in sandbox preview. |
| `INFRA-04` | Cloud SQL Non-Owner Audit DB Role (`lhse_app_runtime`) | `BLOCKED` | Sandbox connects as `ai_studio_admin` (table owner); DBA must apply `0003_audit_roles_provision.sql` and switch runtime connection to `lhse_app_runtime`. |
| `INFRA-05` | Physical ZKTeco K50 Office Collectors (`VTE-HQ` & `HSA-OFFICE`) | `BLOCKED` | Office-scoped HMAC + nonce replay protection verified; physical office LAN K50 pairing not yet deployed. |
| `INFRA-06` | Cloud SQL & GCS Backup/Restore Verification Drill | `BLOCKED` | Automated PITR restore drill and GCS object-version recovery verification not yet executed in target GCP project. |
| `UAT-HUMAN` | Phase 2 Live Google OAuth / Multi-Browser MFA & Phase 3 HRM/Payroll Final UAT | `PARTIAL` / `BLOCKED` | Requires human execution with real authorized Google accounts, authenticator app, and owner sign-off (`/docs/HRM_UAT_CHECKLIST.md`). |
