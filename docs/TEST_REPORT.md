# LHSE Smart E-Office Enterprise — Verification & Test Report (V3.1)

- **Version:** V3.1 — Super Security Hardening, HRM Integration & Phase 3 Final UAT Gate
- **Date:** 2026-11-30
- **Reviewed Baseline Commit:** `29e6e3ec4b351be088e2c648d857eee4edb67339` *(Note: `.git` metadata is not mounted inside the container workspace `/app/applet`; baseline commit hash is cited from the V3.1 engineering specification.)*
- **Database Verified:** Cloud SQL PostgreSQL (`ai-studio-684f5164`, project `rare-sorter-fsmzh`, region `asia-southeast1`) — **53 live tables**, zero existing master records deleted (`organizations`: 1, `offices`: 2, `departments`: 5, `users`: 1).
- **Phase 4 Status:** **PAUSED (NOT STARTED)** — stopped at Phase 3 Final UAT Gate awaiting owner sign-off.
- **Honest Compliance Disclaimer:** This report records actual executed automated, database, HTTP, and browser verification evidence only. It uses strict 7-state reporting (`CONFIGURED`, `CONNECTED`, `IMPLEMENTED`, `VERIFIED`, `PARTIAL`, `BLOCKED`, `FAILED`) and does **not** claim formal OWASP ASVS, ISO 27001, SOC 2, or third-party penetration-test certification.

---

## 1. Automated Verification Summary

| Suite / Command | Scope | Result | Status |
|---|---|---|---|
| `npx --yes tsx --test src/phase0/architectureRules.test.ts src/phase1/domainLogic.test.ts src/phase1/securityVerification.test.ts src/phase3/hrmPayroll.test.ts src/phase3/v31SecurityHardening.test.ts` | 54 automated tests across Phase 0 blueprint/SoD/workflow, Phase 1 domain logic, V2.2 auth/MFA/vault security, V3.0 HRM/BigInt payroll engine, and V3.1 security hardening (`V3.1-01`..`V3.1-17`) | **54 / 54 passed, 0 failed** | `VERIFIED` |
| `npm run build` (`vite build`) | Production client bundle compilation | Clean build (verified on final check) | `VERIFIED` |
| `npm run lint` (`tsc --noEmit`) | Strict TypeScript static type checking | `0` errors (verified on final check) | `VERIFIED` |
| Cloud SQL non-destructive schema rollout (`0004_v31_security_hardening.sql` via `cloudsql.UpdateSchema` + live SQL verification) | Expanded from 51 to **53 live tables** (`zkteco_agents`, `zkteco_agent_nonces`); verified `orgs=1`, `offices=2`, `depts=5`, `users=1` intact | Applied & live-queried | `VERIFIED` |
| Live HTTP Security Probes (`http://localhost:3000`) | `/api/health` (`phase: "3.1"`, `featureGates`), `401` unauthenticated denials on `/api/security/status`, `/api/hrm/*`, `401` on unsigned/forged `POST /api/hrm/attendance/agent-push`, `403` on forged vault download token | Verified live against restarted dev server | `VERIFIED` |
| Playwright Headless Chromium Inspection (`1440x900` & `390x844`) | Rendered entry UI inspection, responsive layout check, browser console & network verification | Verified live | `VERIFIED` |

---

## 2. V3.1 Automated Security & HRM Test Breakdown (54 Tests Total)

- `src/phase0/architectureRules.test.ts` — Phase 0 13-group navigation, SoD invariants, workflow state machine.
- `src/phase1/domainLogic.test.ts` — Organization master data, department/office separation, transfer validation.
- `src/phase1/securityVerification.test.ts` — Firebase fail-closed revocation, MFA AES-256-GCM envelope, TOTP replay, rate limiting, vault magic bytes, signed download tokens, audit hash chain.
- `src/phase3/hrmPayroll.test.ts` — Attendance processing, leave/OT reconciliation, BigInt LAK payroll calculation, SSO/PIT calculation, 7-state SoD transitions, GL journal balancing, IT Admin exclusion.
- `src/phase3/v31SecurityHardening.test.ts` (**17 new V3.1 tests `V3.1-01`..`V3.1-17`**):
  - `V3.1-01`: HRM request submission deny-by-default across Employee, Dept Manager, IT Admin & Auditor.
  - `V3.1-02`: Attendance infrastructure metadata (devices, mappings, batches, agents) blocked for Employee & Dept Manager.
  - `V3.1-03`: Attendance record adjustment cross-dept/office scoping & Dept Manager self-adjustment block.
  - `V3.1-04`: IT Admin (`SUPER_ADMIN`) blocked from private HR profiles, payroll reports & payslips.
  - `V3.1-05` & `V3.1-06`: ZKTeco canonical HMAC-SHA256 signing/verification (case-insensitive headers, skew/tamper/HTTP-in-prod/revoked/expired rejection, grace key rotation, cross-office/unauthorized-device/oversized-batch rejection).
  - `V3.1-07`: Office-local ZKTeco collector `EncryptedOfflineSpool` AES-256-GCM encryption & ack-only batch pruning.
  - `V3.1-08` & `V3.1-09`: Cloud KMS envelope wrap/unwrap across secret & binary call-sites, legacy decrypt compatibility, prod fail-closed, and live `verifyKmsConnectivity()` distinguishing `BLOCKED`/`CONNECTED`/`VERIFIED`/`FAILED`.
  - `V3.1-10` & `V3.1-11`: GCS private vault provider test double (KMS wrap, SHA-256, generation, delete, prod fail-closed) and malware scanner lifecycle (`CLEAN`, EICAR `INFECTED`, `SCAN_FAILED`, download blocked unless `CLEAN`).
  - `V3.1-12`: Audit DB role detector (`evaluateAuditRolePrivilegeSnapshot`) blocking table owner, superuser, inherited migrator roles (`pg_auth_members`), and `TRUNCATE` privilege.
  - `V3.1-13`: Server-side Phase 3 feature gates failing closed (`503 FEATURE_GATE_LOCKED`) in `APP_ENV=production` until UAT flags are approved.
  - `V3.1-14`: Payroll engine strict fail-closed validation rejecting missing/malformed PIT brackets, negative inputs & inverted dates (never silently computing 0 tax).
  - `V3.1-15`: Payslip visibility blocking `DRAFT`/`CALCULATED`/`APPROVED` from regular employees while allowing `FINALIZED`/`PAID` self-service + Step-Up MFA & SoD enforcement.
  - `V3.1-16`: Sensitive HRM report filter scoping pinning Dept Manager to own department/office & enforcing Step-Up MFA on payroll export.
  - `V3.1-17`: Attendance normalization deduplication, invalid timestamp rejection & office-specific holiday filtering (`VTE-HQ` vs `HSA-OFFICE`).

---

## 3. Detailed V3.1 Control Matrix (Honest 7-State Status)

| Control ID | Security / Functional Area | Status | Evidence & Honest Disclosure |
|---|---|---|---|
| `SEC-V31-01` | Server-Side Phase 3 Production Feature Gates (`src/lib/featureGates.ts`) | `VERIFIED` | Fails closed (`503 FEATURE_GATE_LOCKED`) in `APP_ENV=production` unless module flag + `PHASE2_UAT_APPROVED=true` + `PHASE3_UAT_APPROVED=true`. |
| `SEC-V31-02` | Cloud KMS Envelope Call-Site Integration (`src/lib/cryptoEnvelope.ts`) | `IMPLEMENTED` / `BLOCKED` (GCP) | Wired at all 3 call-sites: MFA (`repository.ts`), Private Profile (`hrmRepository.ts`), and Vault Binary (`vaultStorage.ts`). Live KMS key not provisioned in sandbox (`BLOCKED`). |
| `SEC-V31-03` | Office-Scoped ZKTeco Collector HMAC + Persistent Nonce Replay (`zkteco_agents`, `zkteco_agent_nonces`) | `VERIFIED` (Code/DB) / `BLOCKED` (Hardware) | Raw-body SHA-256 canonical HMAC, ±300s skew, atomic `(agent_id, nonce)` `409 AGENT_REPLAY_DETECTED`, key rotation grace window, immediate revoke, `VTE-HQ`/`HSA-OFFICE` isolation. Physical K50 LAN pairing `BLOCKED`. |
| `SEC-V31-04` | Local Collector Encrypted Offline Spool (`scripts/zkteco-local-agent.ts`) | `VERIFIED` (Unit) | AES-256-GCM disk spool + ack-only batch pruning; zero biometric templates. |
| `SEC-V31-05` | Payroll Policy Strict Validation, Duplicate Guard & Locked Period Guard | `VERIFIED` | Throws `400 PAYROLL_POLICY_INVALID` on malformed brackets; enforces `409 PAYROLL_DUPLICATE_RUN` & `409 PAYROLL_PERIOD_LOCKED`. |
| `SEC-V31-06` | HRM RBAC/ABAC, IT Admin Privacy Isolation & Released-Only Payslips | `VERIFIED` | `SUPER_ADMIN` blocked from private profiles/payroll/reports; `EMPLOYEE`/`DEPT_MANAGER` blocked from device/agent endpoints; employees see only `FINALIZED`/`PAID` payslips; private profile reads/reveals audited. |
| `SEC-V31-07` | Scoped & Audited 14 HRM Reports + Formula-Safe Export | `VERIFIED` | Server-side department filter pinning for `DEPT_MANAGER`; `HRM_REPORT_EXPORT` audited; leading `=`, `+`, `-`, `@`, `\t`, `\r` neutralized. |
| `SEC-V31-08` | Audit DB Role Separation & Inherited Privilege Inspection | `IMPLEMENTED` / `BLOCKED` (DBA) | Hardened `0003_audit_roles_provision.sql` (zero literal passwords) + live `pg_auth_members` & `TRUNCATE` inspection. Sandbox runtime DB user is `ai_studio_admin` (owner), so live status truthfully reports `BLOCKED`. |
| `INFRA-01` | Private Google Cloud Storage Bucket (`GCS_VAULT_BUCKET`) | `BLOCKED` | `GcsVaultStorageAdapter` implemented; private GCS bucket with UBLA + PAP not provisioned in sandbox. |
| `INFRA-02` | External Antivirus Engine (ClamAV TCP / HTTP AV) | `BLOCKED` | `ClamAvTcpScanner` & `HttpAntivirusScanner` implemented; external AV daemon not provisioned in sandbox (local static magic-byte & EICAR inspection active). |
| `UAT-HUMAN` | Phase 2 Google OAuth / Multi-Browser MFA & Phase 3 HRM/Payroll Final UAT | `PARTIAL` | Requires human execution with real authorized Google accounts, Authenticator app, and owner sign-off (see `/docs/HRM_UAT_CHECKLIST.md`). |

---

## 4. Phase 3 Final UAT Sign-Off Reference

Human UAT execution checklists are maintained in:
- **Phase 3 Final UAT (Lao + English + Owner Sign-Off Block):** `/docs/HRM_UAT_CHECKLIST.md`
- **Production Infrastructure Cutover Checklist:** `/docs/PRODUCTION_INFRASTRUCTURE_CHECKLIST.md`
- **ZKTeco K50 Office Collector Deployment Guide:** `/docs/ZKTECO_AGENT_SETUP.md`
