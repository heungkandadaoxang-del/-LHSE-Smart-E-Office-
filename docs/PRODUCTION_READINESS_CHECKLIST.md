# LHSE Smart E-Office Enterprise — Production Readiness Checklist (V4.2)

**Target Organization**: LHSE Enterprise (~103 employees, 5 departments, 2 offices)
**Current Version**: `4.2.0-staging`
**Overall Production Go / No-Go Verdict**: **`NO-GO` — STAGING UAT READY ONLY**

---

## 1. Application & Security Engineering Controls

| Area | Control | Status | Evidence |
| :--- | :--- | :---: | :--- |
| Build & Type Safety | Strict `tsc --noEmit`, `vite build`, `esbuild` server bundle, `lint` | `PASS` | `npm run typecheck` + `compile_applet` + `lint_applet` |
| Automated Unit & Compliance Suite | **146 automated tests** (Auth, MFA, Crypto, HRM, Payroll, Employee Import, **40 V4.2 Leave Compliance tests**, ERP, V4.1) | `PASS` | `146/146 PASS` (`npm run test:unit`) |
| Live DB Financial Integrity (V4.1) | 18 isolated-org Cloud SQL concurrency, SoD, rollback & IDOR tests | `PASS` | `18/18 PASS` (V4.1 verification baseline) |
| Production Fail-Closed Boot | Rejects incomplete prod env, `NODE_ENV` mismatch, TLS bypass; locks gated routes | `PASS` | `npm run smoke:prod` (`4/4 PASS`) |
| Minimal `/api/ready` Probe | Rate-limited (`60/min`), zero env/version/latency/DB topology leak | `PASS` | Unit Test + `smoke:prod` |
| Static Secret & Sink Scan | **133** source/migration/script files scanned | `PASS` | `0` CRITICAL findings (`npm run security:scan`) |
| V4.2 Leave Management 8-Tab UI | Live Chromium browser verification of all 8 Leave tabs, calculation preview, workflow, and Lao Unicode print modal | `VERIFIED` | Headless Chromium verification (`playwright-cli`) |
| DB Schema & Data Preservation | Strictly additive `0006` + `0007_v42_leave_compliance.sql` (+ rollback scripts); zero destructive SQL | `IMPLEMENTED` | Migration & rollback scripts authored; live execution pending DBA |

---

## 2. Mandatory External & Human Pre-Production Blockers (Preventing `GO`)

| # | Blocker | Status | Owner | Required Action Before `GO` |
| :---: | :--- | :---: | :--- | :--- |
| 1 | PostgreSQL DBA Migrations (`0003` audit immutability + `0007_v42_leave_compliance.sql` ledger immutability) | `BLOCKED` | GCP DBA | Connect as `ai_studio_admin` (table owner) and execute `0003` and `0007` migrations; keep runtime on least-privilege `ai_studio_app_user` |
| 2 | HR & Legal Counsel Sign-Off on Lao Labour Law 43/NA Leave Policies | `LEGAL_REVIEW_REQUIRED` | LHSE HR & Legal | Review official Lao Official Gazette / MLWS implementing rules and verify/activate each policy version via Tab 7 (`HR_LEGAL_APPROVED`) |
| 3 | Google Cloud Storage private vault bucket (`GCS_VAULT_BUCKET`) | `NOT CONFIGURED` | Cloud Infra | Provision private GCS bucket with uniform bucket-level access, CMEK/encryption, and IAM least-privilege service account |
| 4 | Antivirus / malware scanner (`AV_SCAN_MODE=enforced`) | `NOT CONFIGURED` | SecOps | Deploy ClamAV / Cloud Malware Scanner and verify malware rejection for leave medical certificates & vault uploads |
| 5 | Google Cloud KMS keyring (`KMS_KEY_URI` / 7-domain secrets in Secret Manager) | `NOT CONFIGURED` | Cloud Infra | Provision GCP KMS keyring & inject 7 distinct 256-bit domain secrets via GCP Secret Manager |
| 6 | Cloud SQL PITR backup & full restore drill | `NOT TESTED` | GCP DBA | Verify automated backups + PITR enabled and execute documented restore-to-clone drill (`docs/BACKUP_RESTORE_REPORT.md`) |
| 7 | Deterministic dependency lockfile (`package-lock.json`) | `BLOCKED` | Release Eng | Commit `package-lock.json` and enforce `npm ci && npm audit --omit=dev` in CI/CD |
| 8 | ZKTeco K50 Hardware Commissioning (`VTE-HQ` & `HSA-OFFICE`) & SMTP Relay | `NOT TESTED` | IT Ops | Provision per-device HMAC keys, verify live K50 punch-vs-leave conflict flow, and configure production SMTP transport for `notification_outbox` |
| 9 | Independent Penetration Test & Human Owner UAT Sign-Off | `NOT TESTED` | SecOps / LHSE Executive MD / HR / Finance | Complete formal penetration test and Owner UAT with real Google OAuth + TOTP MFA and record DB `release_approvals` |

---

## 3. Release Governance Policy

- Production deployment MUST NOT proceed (`NO-GO`) until **all 9 items** in Section 2 reach `VERIFIED` / `PASS`.
- Unverified leave legal policies MUST remain inactive (`isActive = false`) in production until HR/Legal approval is recorded.

