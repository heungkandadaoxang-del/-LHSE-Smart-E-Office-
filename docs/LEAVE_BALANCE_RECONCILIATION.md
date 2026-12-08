# LHSE Smart E-Office Enterprise V4.2 — Leave Balance & Append-Only Ledger Reconciliation

## 1. Exact Mathematical Balance Formula (Zero Float Drift)

All leave balances are computed deterministically from immutable append-only rows in `leave_balance_ledger` using **integer minutes** (`1 standard working day = 480 minutes`, configurable per employee schedule):

```text
Available Balance =
    Verified Opening Balance         (OPENING_BALANCE)
  + Granted Entitlement              (ENTITLEMENT_GRANT)
  + Authorized Carry Forward         (CARRY_FORWARD)
  + Positive Adjustments             (ADJUSTMENT_POSITIVE)
  - Negative Adjustments             (ADJUSTMENT_NEGATIVE)
  - Consumed Leave                   (CONSUMPTION)
  - Approved Future Leave            (APPROVAL_COMMITMENT)
  - Pending Reservations             (PENDING_RESERVATION - RESERVATION_RELEASE)
  - Lawfully Settled / Expired Leave (SETTLEMENT_COMPENSATION + AUTHORIZED_EXPIRY)
```

---

## 2. Lifecycle Ledger State Transitions (Zero Double-Deduction Guarantee)

| Transition | `leave_balance_ledger` Entry Posted | `deltaMinutes` | Balance Effect |
| :--- | :--- | :---: | :--- |
| Save as `DRAFT` | *None* | `0` | Zero balance impact |
| `DRAFT` / `NEW` -> `SUBMITTED` | `PENDING_RESERVATION` | `-requestedMinutes` | `pendingDays += D`, `availableDays -= D` |
| `SUBMITTED` -> `REJECTED` / `RETURNED` / `WITHDRAWN` | `RESERVATION_RELEASE` | `+requestedMinutes` | `pendingDays -= D`, `availableDays += D` |
| `SUBMITTED` / `UNDER_REVIEW` -> `APPROVED` | 1. `RESERVATION_RELEASE`<br>2. `APPROVAL_COMMITMENT` | `+requestedMinutes`<br>`-requestedMinutes` | `pendingDays -= D`, `approvedFutureDays += D`, **`availableDays` net 0 change (no double deduction)** |
| `APPROVED` -> `COMPLETED` | `CONSUMPTION` | `-requestedMinutes` | `approvedFutureDays -= D`, `usedDays += D`, **`availableDays` net 0 change** |
| `APPROVED` -> `CANCELLED` (Full) | `CANCELLATION_REVERSAL` | `+requestedMinutes` | `approvedFutureDays -= D`, `availableDays += D` |
| `APPROVED` -> Partial Cancel (`k` days) | `CANCELLATION_REVERSAL` | `+cancelMinutes` | `approvedFutureDays -= k`, `availableDays += k`, remaining days stay `APPROVED` |

---

## 3. Database Immutability & Idempotency Controls

1. **Idempotency Constraint**: `uq_leave_balance_ledger_idem (organization_id, idempotency_key)` prevents duplicate accrual, reservation, approval, or reversal postings under retries or concurrent clicks.
2. **PostgreSQL Immutability Trigger**: `migrations/0007_v42_leave_compliance.sql` installs `trg_leave_balance_ledger_immutable` (`BEFORE UPDATE OR DELETE ON leave_balance_ledger`) which raises an exception if any application role attempts to mutate or delete historical ledger rows.
3. **Optimistic Concurrency Locking**: `leave_requests.version` is verified inside `UPDATE ... WHERE id = $1 AND version = $2` so concurrent approvals return `409 WORKFLOW_VERSION_CONFLICT`.
4. **Summary Cache Synchronization**: After every ledger insertion inside the same PostgreSQL transaction, `syncLeaveBalanceFromLedgerTx` recomputes and updates `leave_balances` directly from `leave_balance_ledger` so cache and ledger cannot drift.
5. **Governed Manual Adjustments**: Direct manual edits to `leave_balances` are prohibited; HR creates a `leave_adjustments` request which requires a **different** approver (SoD enforced) before posting an `ADJUSTMENT_POSITIVE` or `ADJUSTMENT_NEGATIVE` ledger entry.
