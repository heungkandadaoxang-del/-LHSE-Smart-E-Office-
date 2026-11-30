# LHSE Smart E-Office — Central Workflow Engine & Action Rules (V3.1)

- **Document Version:** V3.1 (Phase 0 Baseline Preserved + Phase 1–3 Live Workflow & Payroll SoD Rules)
- **Enforcement Source:** `src/phase1/securityPolicy.ts`, `src/phase3/hrmPolicy.ts`, `src/db/repository.ts`, `src/db/hrmRepository.ts`, `src/services/alertService.ts`

---

## 1. Canonical Workflow State Machine (Phase 0–3 Preserved)

### Primary Lifecycle
`DRAFT` → `SUBMITTED` → `UNDER_REVIEW` → `APPROVED` → `COMPLETED`

### Alternative & Exception States
- `RETURNED`: Sent back to requester for revision; can be edited and resubmitted to `SUBMITTED`.
- `REJECTED`: Terminal denial by an authorized reviewer (mandatory reason required).
- `CANCELLED`: Terminal withdrawal by requester or privileged administrator (mandatory reason required after submission).
- `EXPIRED`: System-triggered SLA expiry when approval deadline lapses without escalation resolution.

### Allowed Backend State Transitions

| From State | To State | Trigger Action | Mandatory Reason | Actor Eligibility |
| :--- | :--- | :--- | :---: | :--- |
| `DRAFT` | `SUBMITTED` | `SUBMIT` | No | Owner / Delegated Creator |
| `DRAFT` | `CANCELLED` | `CANCEL` | No | Owner |
| `SUBMITTED` | `UNDER_REVIEW` | `CLAIM_REVIEW` / Auto | No | Assigned Approver / System |
| `SUBMITTED` | `CANCELLED` | `CANCEL` | **Yes** | Owner (before review completes) |
| `UNDER_REVIEW` | `APPROVED` | `APPROVE` | No (optional note) | Authorized Approver (SoD checked) |
| `UNDER_REVIEW` | `RETURNED` | `RETURN` | **Yes** | Authorized Approver |
| `UNDER_REVIEW` | `REJECTED` | `REJECT` | **Yes** | Authorized Approver |
| `UNDER_REVIEW` | `EXPIRED` | `EXPIRE` | System SLA | Workflow Scheduler |
| `RETURNED` | `SUBMITTED` | `RESUBMIT` | No | Owner |
| `RETURNED` | `CANCELLED` | `CANCEL` | **Yes** | Owner |
| `APPROVED` | `COMPLETED` | `COMPLETE` | No | Fulfilling Domain Service |
| `APPROVED` | `CANCELLED` | `PRIVILEGED_CANCEL` | **Yes** | Authorized Override Role (Audited) |

*Terminal states (`COMPLETED`, `REJECTED`, `CANCELLED`, `EXPIRED`) accept zero forward transitions. Financial or payroll corrections after completion must create a separate reversal or retroactive adjustment record.*

---

## 2. Phase 3 / V3.1 HRM & Payroll Workflow Extensions (Live)

### 2.1 Central Approval Linking (`workflow_requests`)
All HRM employee operational requests automatically create and synchronize a linked record in the Central Approval Center (`workflow_requests` / `workflow_actions`):
- **Leave Requests (`leave_requests`):** Checks remaining leave balance, office-specific holidays (`VTE-HQ` vs `HSA-OFFICE`), and locked payroll period guards (`409 PAYROLL_PERIOD_LOCKED`).
- **Overtime Requests (`overtime_requests`):** Enforces locked payroll period guard, calculates weekday/weekend/holiday/night rate tiers, and prevents self-approval (`SOD-01`).
- **Business Trip Requests (`business_trip_requests`):** Routes through department/executive approval with per-diem/travel justification.
- **Welfare & Benefit Requests (`welfare_benefit_requests`):** Routes through HR & Finance approval with audit linkage.

### 2.2 Seven-State Payroll Separation-of-Duties Lifecycle
Payroll runs follow a dedicated 7-state state machine enforced in `src/phase3/hrmPolicy.ts` and `src/db/hrmRepository.ts`:

```text
DRAFT ──► CALCULATED ──► HR_REVIEWED ──► FINANCE_REVIEWED ──► APPROVED (MFA) ──► FINALIZED (MFA) ──► PAID (MFA)
```

| Transition | Eligible Roles | Additional V3.1 Controls |
| --- | --- | --- |
| Create `DRAFT` | `PAYROLL_OFFICER`, `HR_ADMIN` | Atomic duplicate-run prevention per `(organizationId, payrollPeriodId)` (`409 PAYROLL_DUPLICATE_RUN`) |
| `DRAFT → CALCULATED` | `PAYROLL_OFFICER` | Strict fail-closed `validatePayrollPolicyConfig` & `validatePitBrackets` (`400 PAYROLL_POLICY_INVALID`); BigInt LAK arithmetic |
| `CALCULATED → HR_REVIEWED` | `HR_ADMIN` | SoD check (`actor !== calculatedBy`) |
| `HR_REVIEWED → FINANCE_REVIEWED` | `FINANCE_MANAGER` | SoD check (`actor !== hrReviewedBy`) |
| `FINANCE_REVIEWED → APPROVED` | `EXECUTIVE` | **15-min Step-Up MFA required** + SoD check |
| `APPROVED → FINALIZED` | `HR_ADMIN`, `FINANCE_MANAGER`, `EXECUTIVE` (distinct actor) | **15-min Step-Up MFA required**; automatically locks `payroll_periods` (`status = LOCKED`); releases employee payslips; generates balanced GL journal (`debit === credit`) |
| `FINALIZED → PAID` | `FINANCE_MANAGER`, `EXECUTIVE` | **15-min Step-Up MFA required**; records disbursement timestamp & audit entry |

### 2.3 Locked Payroll Period Guard
Once a payroll period is `LOCKED` (automatically triggered on `FINALIZED`/`PAID`):
- `PATCH /api/hrm/attendance/daily/:id` returns `409 PAYROLL_PERIOD_LOCKED`.
- Leave and Overtime submission or approval overlapping locked period dates returns `409 PAYROLL_PERIOD_LOCKED`.
- Prior-month corrections must be recorded as `payroll_adjustments` applied to the next open payroll period.

---

## 3. Configurable Approval Dimensions & Concurrency Rules (Preserved)

1. **Dimensions:** Request Type, Department (`ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`), Office (`VTE-HQ`, `HSA-OFFICE`), Monetary Threshold (LAK), Risk Level (`LOW`–`CRITICAL`), Sequential/Parallel Quorum & Time-Bounded Delegation (never bypassing SoD).
2. **Concurrency & Audit Integrity:** State transitions execute inside PostgreSQL transactions with serialized `pg_advisory_xact_lock` audit hash-chain appends so concurrent clicks cannot double-approve or corrupt the audit chain.

---

## 4. SweetAlert2 Enterprise Action Policy (`src/services/alertService.ts`)

All business mutations route through centralized `alertService` (never raw `window.alert` / `window.confirm`) using Lao primary copy with English support:

| Function | Usage Context | Reason Input Required | Pending Lock |
| :--- | :--- | :---: | :---: |
| `confirmCreate` | Creating master/transactional record | No | Yes |
| `confirmUpdate` | Saving edits to existing record | Sensitive/override edits | Yes |
| `confirmDelete` | Archiving/soft-deleting draft record | Operational records | Yes |
| `confirmSubmit` | `DRAFT → SUBMITTED` workflow action | No | Yes |
| `confirmApprove` | Approval / Payroll stage advance | Optional note | Yes |
| `confirmReject` | Rejection action | **Mandatory** | Yes |
| `confirmCancel` | Cancelling submitted/approved record | **Mandatory** | Yes |
| `confirmRestore` | Restoring archived/returned record | **Mandatory** | Yes |
| `confirmExport` | Exporting authorized PDF/Excel/CSV | No (logs audit export) | Yes |
| `showSuccess` | Displayed **only after** backend HTTP 2xx confirms transaction | — | — |

- **Safety Guarantees:** `focusCancel: true`, `showLoaderOnConfirm: true`, `allowOutsideClick: () => !Swal.isLoading()`, and zero confirmation dialogs on harmless navigation, search, pagination, or filtering.
