# LHSE Smart E-Office — Authorization & Permission Matrix (V3.1)

- **Security Model:** Deny-by-Default RBAC + ABAC Resource-Level Access Policies + Separation of Duties (SoD) + Session-Bound Step-Up MFA
- **Document Version:** V3.1 (Phase 0 Baseline Preserved + Phase 1–3 Live Enforcement)
- **Enforcement Source:** `src/phase1/securityPolicy.ts`, `src/phase3/hrmPolicy.ts`, `src/middleware/auth.ts`, `src/routes/hrmRoutes.ts`

---

## 1. Eight Authorization Dimensions

Every API endpoint, report, search query, export, attachment download, and approval evaluates all 8 dimensions server-side:

1. **User:** Authenticated active account (`users.status = ACTIVE`, valid `user_sessions` row, Firebase revocation checked, MFA/Step-Up verified where required).
2. **Role:** Assigned role (`EMPLOYEE`, `DEPT_MANAGER`, `HR_OFFICER`, `HR_ADMIN`, `PAYROLL_OFFICER`, `FINANCE_MANAGER`, `EXECUTIVE`, `INTERNAL_AUDITOR`, `SUPER_ADMIN`).
3. **Permission:** Explicit policy function evaluation — deny by default if absent.
4. **Department:** Scoped via employee's department (`ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`).
5. **Office Location:** Scoped via physical office (`VTE-HQ` vs `HSA-OFFICE`) — enforced on attendance, holidays, and ZKTeco collector agents.
6. **Record Ownership:** Self-owned records (`userId` / `employeeId` / `createdBy`) evaluated distinctly from department/org records.
7. **Workflow Stage & Period Lock:** Mutations locked after `SUBMITTED` / `APPROVED` / `FINALIZED` / `PAID` or when a payroll period is `LOCKED`.
8. **Data Sensitivity:** `PUBLIC`, `INTERNAL`, `RESTRICTED`, `CONFIDENTIAL` (private HR PII, salaries, payslips, internal audit evidence).

---

## 2. Mandatory Separation of Duties (SoD) Invariants

| Invariant ID | Rule | V3.1 Enforcement Mechanism |
| :--- | :--- | :--- |
| **SOD-01** | **No Self-Approval on High-Risk Requests:** A requester cannot approve their own leave/OT/trip/welfare request, payroll run, payment request, or workflow. | Checked server-side (`actor.userId !== resource.createdBy` and `actor.employeeId !== request.employeeId`). |
| **SOD-02** | **IT Admin (`SUPER_ADMIN`) Privacy & Financial Isolation:** `SUPER_ADMIN` manages users, roles, system settings, and ZKTeco collector infrastructure — and is **explicitly blocked** from reading or modifying HR private profiles, salaries, payroll runs, payslips, and HR/payroll reports. | Hard deny enforced across `src/phase3/hrmPolicy.ts` and `src/routes/hrmRoutes.ts` (verified by automated tests). |
| **SOD-03** | **Internal Auditor Independence:** `INTERNAL_AUDITOR` holds organization-wide read-only oversight (`audit.read`, HR/payroll read-only audit reports) and is strictly prohibited from creating, editing, approving, calculating, finalizing, or deleting operational business records. | Read-only enforcement across all operational routes. |
| **SOD-04** | **7-State Payroll Separation of Duties:** Payroll transitions (`DRAFT → CALCULATED → HR_REVIEWED → FINANCE_REVIEWED → APPROVED → FINALIZED → PAID`) enforce distinct roles and prevent the same user from approving/finalizing consecutive stages. | Enforced in `src/phase3/hrmPolicy.ts` & `src/db/hrmRepository.ts` + 15-min Step-Up MFA on `APPROVED`, `FINALIZED`, `PAID`. |
| **SOD-05** | **Journal Entry Maker vs Poster Split:** High-value manual journal entries require a different poster than creator. | Blueprint invariant for Phase 4 Finance + Payroll GL journal validation. |
| **SOD-06** | **Procurement Request vs Order vs Goods Receipt Split:** Requisitioner, PO approver, and receiver are separated. | Blueprint invariant for Phase 4+ Procurement. |

---

## 3. V3.1 Phase 3 HRM, Attendance, Payroll & Reporting Policy Matrix

Legend: `S` = Self Scope | `D` = Department Scope (server-pinned) | `O` = Organization Scope | `RO` = Read-Only | `MFA` = 15-Min Step-Up MFA Required | `—` = Denied | `X` = Explicitly Blocked by SoD

| Capability / Endpoint Family | `EMPLOYEE` | `DEPT_MANAGER` | `HR_OFFICER` | `HR_ADMIN` | `PAYROLL_OFFICER` | `FINANCE_MANAGER` | `EXECUTIVE` | `INTERNAL_AUDITOR` | `SUPER_ADMIN` (IT) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Employee Directory & Profile | S | D | O | O | O (RO) | O (RO) | O (RO) | O (RO) | — |
| **Private HR Profile (ID, Bank, Salary)** | S (masked) | — | — | O + MFA (Audited) | O (RO) + MFA | — | — | O (RO) + MFA | **X** |
| **ZKTeco Devices / Mappings / Import Batches** (`canReadAttendanceInfrastructure`) | **—** | **—** | O | O | — | — | O (RO) | O (RO) | O |
| **ZKTeco Office Agents Create / Rotate / Revoke** (`canManageAttendanceInfrastructure`) | **—** | **—** | — | O + MFA | — | — | — | **X** | O + MFA |
| Attendance Daily Records & Adjustments | S (RO) | D | O | O | O (RO) | — | O (RO) | O (RO) | — |
| Leave / OT / Trip / Welfare Submission (`canSubmitHrmRequestForTarget`) | S | S / D | O | O | S | S | S | **X** | S (own only) |
| Leave / OT / Trip / Welfare Approval | — | D (no self) | — | O (no self) | — | — | O (no self) | **X** | **X** |
| Payroll Calculate (`DRAFT → CALCULATED`) | — | — | — | — | O | — | — | **X** | **X** |
| Payroll HR Review (`CALCULATED → HR_REVIEWED`) | — | — | — | O | — | — | — | **X** | **X** |
| Payroll Finance Review (`HR_REVIEWED → FINANCE_REVIEWED`) | — | — | — | — | — | O | — | **X** | **X** |
| Payroll Approve (`FINANCE_REVIEWED → APPROVED`) | — | — | — | — | — | — | O + MFA | **X** | **X** |
| Payroll Finalize / Mark Paid (`FINALIZED`, `PAID`) | — | — | — | O + MFA (SoD) | — | O + MFA (SoD) | O + MFA (SoD) | **X** | **X** |
| **Employee Payslips** (`canViewPayslipForRunStatus`) | S (**`FINALIZED`/`PAID` only**) | S (**`FINALIZED`/`PAID` only**) | — | O | O | O (RO) | O (RO) | O (RO) | **X** |
| **14 HRM & Payroll Reports** (`resolveScopedReportFilters`) | — | D (server-pinned, non-payroll) | O (HR) | O | O (Payroll) | O (Payroll/GL) | O | O (RO) | **X** |
| IAM Users, Roles, Sessions & Settings | — | — | — | — | — | — | O (RO) | O (RO) | O + MFA |

---

## 4. Preserved Phase 0 Canonical Permission Catalog & Enterprise Role Matrix

All 19 canonical permission codes (`employee.read.self`, `employee.read.department`, `employee.manage`, `attendance.read.self`, `attendance.correct`, `leave.create`, `leave.approve.department`, `payroll.prepare`, `payroll.approve`, `finance.read`, `finance.post`, `procurement.request`, `procurement.approve`, `flyash.operate`, `flyash.approve`, `document.read.confidential`, `audit.read`, `audit.manage`, `system.manage`) remain preserved as the enterprise authorization baseline for Phases 1–8.
