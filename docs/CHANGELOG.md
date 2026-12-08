# LHSE Smart E-Office Enterprise — Changelog

## V4.2.0-staging — Full Functional Leave Management & Lao Labour Law Compliance System

### Lao Labour Law No. 43/NA Compliance & Policy Engine
- Built pure version-controlled compliance engine (`src/phase3/leaveComplianceEngine.ts`) covering all 14 statutory and enterprise leave categories (Articles 51, 54, 55, 56, 57, 58, 98, 99) with Lao Official Gazette and ILO NATLEX references.
- Enforced HR/Legal verification gate (`LEGAL_REVIEW_REQUIRED` -> `HR_LEGAL_APPROVED`) so unverified legal policies cannot be activated in live environments.
- Added individual employee eligibility engine: 15-day standard vs individually HR-approved 18-day hazardous annual leave (blocking department-wide auto-grants), > 90-day daily-wage sick leave eligibility, missing hire-date HR verification flags, and leap-year anniversary calculation.
- Implemented Asia/Vientiane (`UTC+07:00`) precision duration calculator supporting Full Day, Half-Day AM/PM, Hourly (with Art. 99 1-hour/day nursing cap), custom `workDaysMask` (5-day/6-day), national/substitute/office-specific holidays, cross-year splitting, and calendar-day counting for maternity leave (105/120 days).

### Database, Append-Only Ledger & Secure REST APIs
- Added non-destructive migration `migrations/0007_v42_leave_compliance.sql` (+ paired rollback script) and 9 new Drizzle tables (`leave_policy_versions`, `employee_work_schedules`, `leave_entitlements`, `leave_request_days`, `leave_balance_ledger`, `leave_approvals`, `leave_attachments`, `leave_adjustments`, `notification_outbox`) with PostgreSQL immutability trigger on `leave_balance_ledger`.
- Implemented `src/db/leaveRepository.ts` and `/api/hrm/leave/v42/*` (`src/routes/leaveRoutes.ts`) preserving all existing `/api/hrm/leave/*` endpoints, enforcing RBAC/ABAC/SoD, optimistic locking, medical confidentiality redaction (blocking `SUPER_ADMIN`/Finance/peers), magic-byte attachment validation, ZKTeco punch conflict preservation, BigInt LAK payroll impact & closed-period locks, and ExcelJS `.xlsx` exports with formula-injection neutralization.

### Complete 8-Tab Leave UI, Testing & Documentation
- Rebuilt `HrmLeaveOtPage.tsx` with 8 Lao-first tabs (`ພາບລວມ`, `ສະເໜີຂໍລາພັກ`, `ຍອດການລາພັກ`, `ປະຫວັດການລາພັກ`, `ປະຕິທິນການລາພັກ`, `ລໍຖ້າອະນຸມັດ`, `ຕັ້ງຄ່ານະໂຍບາຍ`, `ລາຍງານ`) plus Printable Lao Unicode Official Leave Confirmation Modal while preserving the `ເຮັດວຽກ OT` tab.
- Added 40-case automated unit test suite (`src/phase3/leaveCompliance.test.ts`), achieving `146/146 PASS` in `npm run test:unit` and `0` CRITICAL findings in `npm run security:scan`.
- Added V4.2 documentation suite (`LEAVE_FUNCTION_AUDIT.md`, `LEAVE_LEGAL_COMPLIANCE_MATRIX.md`, `LEAVE_BALANCE_RECONCILIATION.md`, `LEAVE_API_DOCUMENTATION.md`, `LEAVE_SECURITY_REPORT.md`, `LEAVE_TEST_REPORT.md`, `LEAVE_USER_GUIDE_LO.md`).

---

## V4.1.0-staging — ERP Financial Integrity, Super Security Hardening & Production Readiness

### Security & Authorization Hardening
- Hardened `src/phase4/erpPolicy.ts` with multi-step journal permissions (`erp.journal.review`, `erp.journal.approve`), AP exception approval (`erp.ap.exception_approve`), supplier bank read (`erp.supplier.bank.read`), release approval revocation (`erp.release.revoke`), ABAC scope helpers (`resolveErpDataScope`, `resolveScopedQueryFilters`, `resolveScopedWriteTarget`, `assertRecordWithinScope`), and report classification (`evaluateReportAccess`).
- Fixed Step-Up MFA evaluation so explicit `stepUpVerified: false` denies high-risk actions even when `mfaVerified: true`.
- Added DTO data minimization (`src/phase4/erpDtos.ts`) stripping `bankAccountEncrypted`/`accountNumberEncrypted` unconditionally and redacting Customer 360 financial totals and Supplier bank metadata for unauthorized roles.
- Added CWE-1236 spreadsheet formula injection neutralization (`sanitizeCsvCell`) across ERP CSV report exports with Step-Up MFA and `REPORT_EXPORT_CSV` audit logging.
- Minimized unauthenticated `GET /api/ready` strictly to `{ ok, ready, status, timestamp }` behind a dedicated `60 req/min` rate limiter (zero version/env/latency/DB-topology disclosure).
- Upgraded `src/lib/featureGates.ts` to enforce DB-backed unrevoked `release_approvals` in `production` (fail-closed on missing, revoked, or DB error) and added `POST /api/security/release-approvals/:id/revoke`.

### Financial Integrity & Concurrency Hardening
- Applied strictly additive migration `migrations/0006_v41_financial_integrity.sql` (with paired rollback script) preserving all 115 tables and all real `LHSE` enterprise data.
- Enforced multi-step manual journal workflow (`DRAFT -> SUBMITTED -> REVIEWED -> APPROVED -> POSTED`) with strict SoD, blocked manual `autoPost` bypass, blocked direct manual posting to control accounts, and enforced deterministic lock ordering (`accounting_periods FOR UPDATE` -> `journal_entries FOR UPDATE`).
- Fixed General Ledger double-reversal defect by aggregating `journal_entries.status IN ('POSTED', 'REVERSED')` across Dashboard and Financial Reports.
- Fixed PostgreSQL `timestamp` coercion bug (`approvedAt`) during journal posting.
- Upgraded `TRIAL_BALANCE` to true Opening / Period / Closing columns, reconciled `BALANCE_SHEET` with unclosed net income (`3999`), and honestly labeled `CASH_FLOW_STATEMENT` as `Direct Cash & Bank Movement Summary (Not Indirect IAS 7)`.
- Hardened atomic GRN receiving (`OPEN -> PARTIAL -> RECEIVED`), authoritative PO unit-price enforcement, over-receipt blocking, cumulative AP 3-way matching with governed exception approval, `FOR UPDATE` AR/AP allocations + duplicate voucher unique indexes, staged inter-office stock transfers (`REQUESTED -> IN_TRANSIT -> CLOSED`), and atomic PR/PO budget lifecycle.
- Integrated transactional audit logging (`writeAuditLog(params, tx)` + `pg_advisory_xact_lock(918273645)`) and outbox retry/backoff/`DEAD_LETTER` processing (`FOR UPDATE SKIP LOCKED`).

### Verification, Testing & Release Gate
- Added `src/phase4/integrationTestGuard.ts` blocking write-capable DB tests in production or against `*_prod*` databases.
- Migrated all live DB integration tests to isolated synthetic sandbox orgs (`LHSE-TEST-SANDBOX`, `LHSE-TEST-SANDBOX-B`, `LHSE-TEST-SANDBOX-P4`), never touching real `LHSE` data.
- Added `v41FinancialIntegrity.test.ts` (9 unit tests), `v41DbIntegrity.test.ts` (14 live DB integrity & concurrency tests), `scripts/security-scan.ts`, and `scripts/staging-load-test.ts`.
- Verified `npm run verify:release` (`93` unit + `18` live DB + `4` prod smoke + static security scan = `PASS`, exit `0`) and `npm run load:staging` (`338.3 req/s`, `p95 147.2 ms`, `0` errors).
- Maintained honest **NO-GO for Production (Staging UAT Ready Only)** verdict pending external GCP/DBA/hardware infrastructure and human UAT sign-off.

---

## V4.0 — Phase 4 Enterprise ERP Core (Staging Baseline)
- Added 62 additive ERP PostgreSQL tables (total 115 tables), 8 Phase 4 ERP frontend modules, ERP REST API router, accounting/operations repositories, and pure BigInt financial engines.

## V3.0 – V3.2 — Security Hardening & Phase 3 HRM / Attendance / ZKTeco / Payroll
- Added HRM, Attendance, ZKTeco agent ingestion, Leave, Overtime, Payroll engine, 7-domain key separation, and fail-closed production startup checks.

## V2.0 – V2.2 — Real Google Sign-In, Session-Bound MFA & Phase 2 E-Office
- Implemented Firebase Auth + Admin SDK verification, RFC 6238 TOTP MFA, RBAC/ABAC/SoD, Correspondence, Document Vault, Meetings, Notifications, and SHA-256 Audit Hash Chain.
