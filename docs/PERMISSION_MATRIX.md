# LHSE Smart E-Office — Authorization & Permission Matrix

- **Security Model:** Deny-by-Default RBAC + ABAC Resource-Level Access Policies + Separation of Duties (SoD)
- **Document Version:** 1.0 (Phase 0 Baseline)
- **Status:** WAITING_FOR_USER_APPROVAL

---

## 1. Eight Authorization Dimensions

Every API endpoint, report, search query, export, WebSocket channel, attachment download, and AI tool call evaluates all 8 dimensions server-side:

1. **User:** Authenticated active account (`users.status = ACTIVE`, valid session, MFA verified for privileged roles).
2. **Role:** Assigned role(s) in `user_roles` (with optional expiry).
3. **Permission:** Explicit atomic permission grant (`role_permissions`) — deny by default if absent.
4. **Department:** Scoped via `access_scopes` and employee's current `employee_assignments.department_id`.
5. **Office Location:** Scoped via `access_scopes` and `employee_assignments.office_id` (`VTE-HQ` vs `HSA-OFFICE`).
6. **Record Ownership:** Self-owned records (`created_by` / `employee_id`) evaluated distinctly from department/org records.
7. **Workflow Stage:** Mutations locked after `SUBMITTED`/`APPROVED`/`POSTED` states unless explicitly authorized for that stage.
8. **Data Sensitivity:** `PUBLIC`, `INTERNAL`, `RESTRICTED`, `CONFIDENTIAL` (payroll, disciplinary HR, internal audit evidence, board documents).

---

## 2. Mandatory Separation of Duties (SoD) Invariants

| Invariant ID | Rule | Enforcement Mechanism |
| :--- | :--- | :--- |
| **SOD-01** | **No Self-Approval on High-Risk Requests:** A requester cannot approve their own payment request, advance, payroll run, purchase order, journal posting, or confidential document release. | Backend policy guard checks `actor.userId !== resource.createdBy` before executing approval action. Audited exception requires dual-exec policy + `security_events` alert. |
| **SOD-02** | **Super Admin Domain Isolation:** `SUPER_ADMIN` manages users, roles, system settings, and infrastructure—and **does NOT automatically receive** `finance.post`, `payroll.prepare`, `payroll.approve`, or `document.read.confidential`. | Hard deny list in policy engine; privilege assignment logged to immutable `audit_logs` & `security_events` and reviewed by Internal Audit. |
| **SOD-03** | **Internal Auditor Independence:** `INTERNAL_AUDITOR` holds organization-wide scoped read access (`audit.read`, read-only business trails) and is **strictly prohibited** from creating, editing, approving, posting, or deleting operational business records. | Read-only enforcement across all operational domain routers; write access restricted strictly to Audit Office working papers (`audit_plans`, `audit_findings`, `corrective_actions`). |
| **SOD-04** | **Payroll Prepare vs Approve Split:** The user who executes `payroll.prepare` for a payroll run cannot execute `payroll.approve` on the same `payroll_run_id`. | Checked against `payroll_runs.prepared_by` inside transaction. |
| **SOD-05** | **Journal Entry Maker vs Poster Split:** High-value manual journal entries require a different approver/poster (`finance.post`) than `created_by`. | Checked against `journal_entries.created_by` + configurable LAK threshold. |
| **SOD-06** | **Procurement Request vs Order vs Goods Receipt Split:** Requisitioner, PO approver (`procurement.approve`), and warehouse receiver are separated above configured thresholds. | Workflow engine validates distinct actors per stage. |

---

## 3. Canonical Permission Catalog

| Permission Code | Module | Sensitivity | Description |
| :--- | :--- | :--- | :--- |
| `employee.read.self` | HR | Internal | View own employee profile and assignment history |
| `employee.read.department` | HR | Restricted | View employees within authorized department/office scope |
| `employee.manage` | HR | Restricted | Create/update employees, transfers, reassignments |
| `attendance.read.self` | HR | Internal | View own attendance punches and GPS submissions |
| `attendance.correct` | HR | Restricted | Reconcile or adjust attendance records (reason required) |
| `leave.create` | HR | Internal | Submit leave and overtime requests |
| `leave.approve.department` | HR | Restricted | Approve/reject leave requests for scoped department |
| `payroll.prepare` | Payroll | Confidential | Calculate and stage payroll run |
| `payroll.approve` | Payroll | Confidential | Finalize payroll run and release payslips (SoD enforced) |
| `finance.read` | Finance | Restricted | View GL, budgets, payment/advance requests in scope |
| `finance.post` | Finance | Confidential | Post balanced journal entries & reversals to General Ledger |
| `procurement.request` | Procurement | Internal | Create purchase requests |
| `procurement.approve` | Procurement | Restricted | Approve purchase requests and purchase orders |
| `flyash.operate` | Fly Ash | Internal | Record receipts, quality tests, weighbridge & dispatches |
| `flyash.approve` | Fly Ash | Restricted | Approve dispatch plans, weight corrections & contracts |
| `document.read.confidential` | E-Document | Confidential | View confidential documents & contracts |
| `audit.read` | Audit | Confidential | Independent cross-module read access & audit trails |
| `audit.manage` | Audit | Confidential | Manage audit plans, engagements, findings & CAPA |
| `system.manage` | System | Confidential | Manage system settings, offices, roles, ZKTeco devices |

---

## 4. Role × Permission Matrix

Legend: `S` = Self Scope | `D` = Dept/Office Scope | `O` = Organization Scope | `—` = Denied (Default) | `X` = Explicitly Blocked by SoD

| Role | `emp.read` | `emp.manage` | `att.correct` | `leave.approve` | `payroll.prepare` | `payroll.approve` | `finance.post` | `proc.approve` | `flyash.op/app` | `doc.conf` | `audit.read` | `sys.manage` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Employee** | S | — | — | — | — | — | — | — | — | — | — | — |
| **Dept Manager** | D | — | D | D | — | — | — | D (limit) | D | — | — | — |
| **HR Officer** | O | O | O | — | — | — | — | — | — | — | — | — |
| **HR Manager** | O | O | O | O | O | — | — | — | — | D | — | — |
| **Payroll Officer** | O (basic) | — | — | — | O | X | — | — | — | — | — | — |
| **Finance Officer** | — | — | — | — | — | — | — (draft) | — | — | — | — | — |
| **Finance Manager** | — | — | — | — | — | O | O | O (limit) | — | D | — | — |
| **Fly Ash Supervisor** | D | — | D (HSA) | D (HSA) | — | — | — | — | O (HSA) | — | — | — |
| **Procurement Officer** | — | — | — | — | — | — | — | — (draft) | — | — | — | — |
| **Project Manager** | D | — | — | — | — | — | — | — | — | — | — | — |
| **Executive / MD** | O | — | — | O | — | O | — | O | O (app) | O | O (summary) | — |
| **Internal Auditor** | O (RO) | X | X | X | X | X | X | X | O (RO) | O (scoped) | O | X |
| **Super Admin** | — | — | — | — | X | X | X | X | — | X | — | O |
