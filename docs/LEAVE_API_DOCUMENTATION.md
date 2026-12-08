# LHSE Smart E-Office Enterprise V4.2 — Leave Management REST API Documentation

**Base Path**: `/api/hrm/leave/v42`
**Authentication**: Mandatory Firebase ID Token + Session-Bound TOTP MFA (`requireAuth`, `requireMfa`, `requireFeatureGate('hrm_leave_ot')`).
**Backward Compatibility**: All existing V3.x/V4.1 routes under `/api/hrm/leave/*` remain mounted and untouched.

---

## 1. Endpoints Overview

| Method | Endpoint | Allowed Roles | Description |
| :---: | :--- | :--- | :--- |
| `GET` | `/types` | Authenticated HRM users | Lists all 14 statutory & enterprise leave types enriched with legal references and medical confidentiality flags |
| `GET` | `/policies` | Authenticated HRM users | Lists version-controlled Lao Labour Law policy versions with `legalVerificationStatus` |
| `POST` | `/policies` | `HR_MANAGER`, `EXECUTIVE_MD` | Creates a new draft policy version (`LEGAL_REVIEW_REQUIRED`, `isActive: false`) |
| `POST` | `/policies/:id/verify` | `HR_MANAGER`, `EXECUTIVE_MD` | Records HR/Legal review decision (`HR_LEGAL_APPROVED`, `LEGAL_REVIEW_REQUIRED`, `DEPRECATED`) and activates only verified rules |
| `GET` | `/schedules` | `HR_MANAGER`, `HR_OFFICER`, `EXECUTIVE_MD`, `DEPT_MANAGER` (dept-scoped) | Lists employee work schedules, wage classifications, individual hazard records, and HR verification flags |
| `PUT` | `/schedules/:employeeId` | `HR_MANAGER`, `HR_OFFICER`, `EXECUTIVE_MD` | Updates an employee's individual work schedule and/or individually approved hazardous classification |
| `GET` | `/overview?year=YYYY` | Authenticated HRM users (scope-filtered) | Returns KPIs, monthly trend, breakdown by leave type, compliance alert counts, and ZKTeco conflict count |
| `POST` | `/preview` | Authenticated HRM users | Real-time server-side calculation preview (duration, holidays/weekends excluded, overlap check, balance before/after, approval route) |
| `GET` | `/requests` | Authenticated HRM users (RBAC/ABAC filtered) | Lists detailed leave requests with per-day breakdown, multi-step approval history, and medical-redacted attachments |
| `POST` | `/requests` | Operational HRM roles (not `INTERNAL_AUDITOR` / `SUPER_ADMIN`) | Creates a `DRAFT` (zero balance impact) or `SUBMITTED` (reserves pending ledger balance) leave request |
| `PATCH` | `/requests/:id` | Request owner or HR | Edits a `DRAFT` or `RETURNED` request, with optional `submitNow: true` |
| `POST` | `/requests/:id/withdraw` | Request owner or HR | Withdraws a pending/draft request and releases pending ledger reservation |
| `POST` | `/requests/:id/decision` | `DEPT_MANAGER` (own dept), `HR_OFFICER`, `HR_MANAGER`, `EXECUTIVE_MD` | Processes multi-step workflow actions: `APPROVE`, `REJECT`, `RETURN`, `REQUEST_DOCUMENTS`, `DELEGATE`, `EMERGENCY_APPROVE`, `CANCEL_APPROVED` (full or `partialCancelDates[]`), `COMPLETE` |
| `POST` | `/requests/:id/attachments` | Request owner or HR | Multipart upload (`≤ 10 MB`, PDF/JPEG/PNG/WEBP/DOCX, magic-byte validated, SHA-256 hashed, medical confidentiality tagged) |
| `GET` | `/balances?year=YYYY` | Authenticated HRM users (scope-filtered) | Returns 8-category reconciled balances derived from `leave_balance_ledger` |
| `GET` | `/ledger?year=YYYY` | Authenticated HRM users (scope-filtered) | Lists immutable append-only ledger transactions |
| `POST` | `/entitlements/generate` | `HR_MANAGER`, `EXECUTIVE_MD` | Idempotently generates annual statutory entitlements for verified eligible employees (skips/flags missing HR data) |
| `POST` | `/adjustments` | `HR_MANAGER`, `HR_OFFICER`, `EXECUTIVE_MD` | Submits a governed manual balance adjustment request (`PENDING_APPROVAL`) |
| `POST` | `/adjustments/:id/decision` | `HR_MANAGER`, `EXECUTIVE_MD` (SoD: requester ≠ approver) | Approves or rejects a manual adjustment and posts an append-only ledger entry on approval |
| `GET` | `/conflicts?year=YYYY` | `HR_MANAGER`, `HR_OFFICER`, `EXECUTIVE_MD`, `DEPT_MANAGER` | Lists ZKTeco biometric punch vs approved full-day leave conflicts (raw punches preserved) |
| `GET` | `/payroll-impact?year=YYYY&month=MM` | `HR_MANAGER`, `PAYROLL_OFFICER`, `FINANCE_MANAGER`, `EXECUTIVE_MD` | Computes BigInt LAK unpaid leave deductions, paid protected leave days, and closed-period locks |
| `GET` | `/notifications` | Authenticated HRM users | Lists medical-sanitized leave notification outbox records |
| `GET` | `/reports/:code?year=YYYY` | Scope-filtered by role | Generates any of the 11 leave reports (`ANNUAL_SUMMARY`, `BALANCES_ALL`, `BY_DEPARTMENT`, `BY_OFFICE`, `SICK_MEDICAL`, `PERSONAL_ART58`, `MATERNITY_CHILDCARE`, `UNPAID_PAYROLL`, `PENDING_APPROVALS`, `CANCELLED_REJECTED`, `LEGAL_COMPLIANCE_AUDIT`) |
| `GET` | `/reports/:code/export?year=YYYY` | Scope-filtered by role | Streams ExcelJS `.xlsx` workbook with UTF-8 Lao Unicode support and spreadsheet formula-injection neutralization |
