# LHSE Smart E-Office — Central Workflow Engine & Action Rules

- **Document Version:** 1.0 (Phase 0 Baseline)
- **Status:** WAITING_FOR_USER_APPROVAL

---

## 1. Canonical Workflow State Machine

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
| `APPROVED` | `COMPLETED` | `COMPLETE` | No | Fulfilling Domain Service (e.g. GL Post / Payment / GRN) |
| `APPROVED` | `CANCELLED` | `PRIVILEGED_CANCEL` | **Yes** | Authorized Override Role (Audited) |

*Terminal states (`COMPLETED`, `REJECTED`, `CANCELLED`, `EXPIRED`) accept zero forward transitions. Financial corrections after `COMPLETED` must create a separate Reversal workflow.*

---

## 2. Configurable Approval Rule Dimensions

Approval routing definitions (`workflow_definitions` + `workflow_versions`) evaluate:
1. **Request Type:** Leave, Overtime, Attendance Correction, Payroll Run, Payment Request, Advance Settlement, Purchase Request, Purchase Order, Fly Ash Dispatch Override, Asset Disposal, Confidential Document Release.
2. **Department Scope:** `ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`.
3. **Office Location Scope:** `VTE-HQ`, `HSA-OFFICE`.
4. **Monetary Threshold (LAK):** Configurable brackets (e.g., `< 10,000,000 LAK`, `10M–50M LAK`, `> 50,000,000 LAK` requiring Executive sign-off).
5. **Risk Level:** `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` (triggers parallel review or Internal Audit notification).
6. **Execution Pattern:** Sequential chain, Parallel Quorum (all-of or M-of-N), SLA Escalation after configurable hours, and time-bounded `delegation_rules` (audited, never bypassing SoD).

---

## 3. Concurrency, Versioning & Transactional Integrity

1. **Immutable Workflow Versioning:** Editing an approval rule creates a new `workflow_versions` record (`version + 1`). In-flight `workflow_instances` stay pinned to the exact `workflow_version_id` captured at submission.
2. **Idempotency & Race Condition Guard:** Every approval endpoint requires an `Idempotency-Key` header and checks `workflow_instances.version` (optimistic locking) inside a `SELECT ... FOR UPDATE` PostgreSQL transaction. Duplicate clicks or concurrent approvals fail safely with `409 Conflict`.
3. **Transactional Outbox Notifications:** In-app, email, and Web Push notifications are enqueued into `outbox_events` inside the same database transaction and dispatched **only after** commit succeeds.

---

## 4. SweetAlert2 Enterprise Action Policy (`alertService`)

All business mutations route through a centralized `alertService` supporting Lao default copy with optional English subtitle:

| Function | Usage Context | Reason Input Required | Pending Lock |
| :--- | :--- | :---: | :---: |
| `confirmCreate` | Creating master/transactional record | No | Yes |
| `confirmUpdate` | Saving edits to existing record | Only for sensitive/override edits | Yes |
| `confirmDelete` | Archiving/soft-deleting draft record | Yes for operational records | Yes |
| `confirmSubmit` | `DRAFT → SUBMITTED` workflow action | No | Yes |
| `confirmApprove` | `UNDER_REVIEW → APPROVED` action | Optional note | Yes + Idempotency Key |
| `confirmReject` | `UNDER_REVIEW → REJECTED` action | **Mandatory** | Yes + Idempotency Key |
| `confirmCancel` | Cancelling submitted/approved record | **Mandatory** | Yes + Idempotency Key |
| `confirmRestore` | Restoring archived/returned record | **Mandatory** | Yes |
| `confirmExport` | Exporting authorized PDF/Excel/CSV | No (logs audit export) | Yes |
| `showSuccess` | Displayed **only after** backend HTTP 2xx confirms transaction | — | — |
| `showError` / `showWarning` / `showValidationError` / `showLoading` | Unified error, warning, Zod validation, and pending states | — | — |

*Harmless navigation, searching, pagination, sorting, and filtering NEVER trigger confirmation dialogs.*

### 4.1 Canonical `confirmDelete` Implementation Contract (`apps/web/src/services/alertService.ts`)

All destructive or state-changing confirmations follow the backend-verified `preConfirm` + loader-lock pattern:

```ts
import Swal from 'sweetalert2';

export async function confirmDelete(
  onDelete: () => Promise<void>
) {
  const result = await Swal.fire({
    title: 'ຢືນຢັນການລຶບ?',
    text: 'ກະລຸນາກວດສອບກ່ອນດຳເນີນການ',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ຢືນຢັນລຶບ',
    cancelButtonText: 'ຍົກເລີກ',
    confirmButtonColor: '#DC2626',
    focusCancel: true,
    showLoaderOnConfirm: true,
    preConfirm: async () => {
      try {
        await onDelete();
        return true;
      } catch {
        Swal.showValidationMessage('ບໍ່ສາມາດດຳເນີນການໄດ້');
        return false;
      }
    },
    allowOutsideClick: () => !Swal.isLoading(),
  });

  if (result.isConfirmed) {
    await Swal.fire({
      icon: 'success',
      title: 'ດຳເນີນການສຳເລັດ',
      timer: 1600,
      showConfirmButton: false,
    });
  }
}
```

- **Safety Guarantees Enforced:** `focusCancel: true` prevents accidental Enter-key deletion; `showLoaderOnConfirm: true` + `allowOutsideClick: () => !Swal.isLoading()` prevents duplicate submissions; success modal fires **only after** `await onDelete()` resolves with backend confirmation; rejection/cancellation/override helpers extend this pattern with mandatory reason input validation (`input: 'textarea'`).
