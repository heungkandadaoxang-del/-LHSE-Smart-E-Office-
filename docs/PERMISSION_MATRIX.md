# LHSE Smart E-Office Enterprise — RBAC, ABAC & Separation of Duties Matrix (V4.1)

**Policy Source of Truth**: `src/phase0/policyEngine.ts` (Phase 1–3) & `src/phase4/erpPolicy.ts` (Phase 4/4.1 ERP)
**DTO Minimization**: `src/phase4/erpDtos.ts`

---

## 1. Enterprise Roles & ABAC Data Scope

| Role Code | ABAC Scope Level | Confidential Finance Read | Supplier Bank Read | Step-Up MFA Required on High-Risk Actions | Notes |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `EXECUTIVE_MD` | `ORG` | YES | YES | YES | Full ERP governance + `erp.release.approve` & `erp.release.revoke` |
| `FINANCE_MANAGER` | `ORG` | YES | YES | YES | Full accounting, treasury, budget, AP/AR, Payroll-to-GL, exception approvals |
| `FINANCE_OFFICER` | `ORG` | YES | YES | YES (where granted) | Journal prepare/review, treasury ops, AR/AP, budget drafting |
| `PROCUREMENT_OFFICER` | `ORG` | NO | NO | N/A | PR/PO/GRN, suppliers (bank details redacted), inventory ops |
| `DEPT_MANAGER` | `OFFICE_DEPT` | YES (own dept/office) | NO | YES (approvals) | Department-scoped CRM/Sales, PR/PO approval, inventory adjustments |
| `PROJECT_MANAGER` | `OFFICE_DEPT` | YES (own dept/office) | NO | N/A | Project/dept-scoped CRM/Sales, PR creation, inventory read |
| `FLY_ASH_SUPERVISOR` | `OFFICE_DEPT` | NO | NO | N/A | Office/dept-scoped Fly Ash sales/inventory ops; financial fields redacted |
| `HR_MANAGER` / `HR_OFFICER` | `ORG` (HRM) / `OFFICE_DEPT` (ERP) | NO | NO | YES (HRM/Payroll) | HRM/Attendance/Leave/OT; no accounting ledger access |
| `PAYROLL_OFFICER` | `ORG` (Payroll) | Payroll Recon Only | NO | YES (`erp.payroll.post_gl`) | Payroll computation & Payroll-to-GL reconciliation |
| `INTERNAL_AUDITOR` | `ORG` | YES (Read-Only) | YES (Read-Only, masked) | N/A | **Strictly Read-Only** (`DENY_AUDITOR_READ_ONLY` on all mutations) |
| `SUPER_ADMIN` | `ORG` (IAM/IT) | **BLOCKED** | **BLOCKED** | YES (IAM) | **Isolated from confidential finance, GL, treasury, supplier bank & Customer 360 financials** (`DENY_SUPER_ADMIN_FINANCE_ISOLATION`) |
| `EMPLOYEE` | `SELF` | NO | NO | N/A | Self-service requests only (`erp.procurement.request` self-scoped) |

---

## 2. V4.1 New & Hardened ERP Permissions (`src/phase4/erpPolicy.ts`)

| Permission | Purpose | Step-Up MFA | SoD Guarded | Granted Roles |
| :--- | :--- | :---: | :---: | :--- |
| `erp.journal.prepare` | Create draft manual journal entry | No | No | `EXECUTIVE_MD`, `FINANCE_MANAGER`, `FINANCE_OFFICER` |
| `erp.journal.review` | Review submitted journal (`SUBMITTED -> REVIEWED`) | No | **Yes (Preparer != Reviewer)** | `EXECUTIVE_MD`, `FINANCE_MANAGER`, `FINANCE_OFFICER` |
| `erp.journal.approve` | Approve reviewed journal (`REVIEWED -> APPROVED`) | **Yes** | **Yes (Preparer != Approver)** | `EXECUTIVE_MD`, `FINANCE_MANAGER` |
| `erp.journal.post` | Post approved journal (`APPROVED -> POSTED`) | **Yes** | **Yes (Preparer != Poster)** | `EXECUTIVE_MD`, `FINANCE_MANAGER` |
| `erp.journal.reverse` | Post mirror reversal of `POSTED` journal | **Yes** | No | `EXECUTIVE_MD`, `FINANCE_MANAGER` |
| `erp.ap.exception_approve` | Approve AP 3-way match / non-PO payment exception | **Yes** | **Yes (Creator != Approver)** | `EXECUTIVE_MD`, `FINANCE_MANAGER` |
| `erp.supplier.bank.read` | View masked supplier bank metadata (`bankAccountEncrypted` NEVER exposed) | No | No | `EXECUTIVE_MD`, `FINANCE_MANAGER`, `FINANCE_OFFICER`, `INTERNAL_AUDITOR` |
| `erp.supplier.bank.edit` | Update encrypted supplier bank details | **Yes** | No | `EXECUTIVE_MD`, `FINANCE_MANAGER` |
| `erp.reports.export_sensitive` | Export ERP reports to CSV (with CWE-1236 neutralization + audit log) | **Yes** | No | `EXECUTIVE_MD`, `FINANCE_MANAGER`, `INTERNAL_AUDITOR` (non-mutating read/export where permitted) |
| `erp.release.approve` | Record DB-backed Phase UAT release approval | **Yes** | No | `EXECUTIVE_MD` |
| `erp.release.revoke` | Revoke an existing `release_approvals` record | **Yes** | No | `EXECUTIVE_MD` |

---

## 3. Report Classification Enforcement (`evaluateReportAccess`)

- **Confidential Financial Reports** (`TRIAL_BALANCE`, `GENERAL_LEDGER`, `JOURNAL_REGISTER`, `BALANCE_SHEET`, `INCOME_STATEMENT`, `CASH_FLOW_STATEMENT`, `CASHBOOK`, `BANKBOOK`, `BUDGET_VS_ACTUAL`, `BUDGET_COMMITMENT`, `AR_AGING`, `AP_AGING`, `CUSTOMER_STATEMENT`, `SUPPLIER_STATEMENT`, `PAYROLL_POSTING_RECONCILIATION`):
  - Require `erp.finance.read` (except `PAYROLL_POSTING_RECONCILIATION` which explicitly allows `EXECUTIVE_MD`, `FINANCE_MANAGER`, `FINANCE_OFFICER`, `PAYROLL_OFFICER`, `INTERNAL_AUDITOR`).
  - Strictly block `SUPER_ADMIN` (`DENY_SUPER_ADMIN_FINANCE_ISOLATION`).
  - CSV exports (`?format=csv`) require `erp.reports.export_sensitive` + explicit Step-Up MFA (`stepUpVerified: true`) and write a `REPORT_EXPORT_CSV` audit log entry.
