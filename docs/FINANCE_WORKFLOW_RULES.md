# LHSE Smart E-Office Enterprise — Finance & Accounting Workflow Rules (V4.1)

## 1. Multi-Step Manual Journal Workflow & Separation of Duties

Manual journal entries (`journalType = 'MANUAL'`) strictly follow a 5-state lifecycle:

```
DRAFT ──(submit)──▶ SUBMITTED ──(review)──▶ REVIEWED ──(approve + Step-Up MFA)──▶ APPROVED ──(post + Step-Up MFA)──▶ POSTED
                                                                                                                      │
                                                                                                              (reverse + Step-Up MFA)
                                                                                                                      ▼
                                                                                                            REVERSED (+ mirror POSTED)
```

### Enforced Server-Side Rules
1. **No Manual `autoPost` Bypass**: Passing `autoPost: true` on `MANUAL` journals is rejected (`400 AUTOPOST_NOT_ALLOWED_FOR_MANUAL_JOURNAL`).
2. **No Skipping Approval**: Posting requires `status === 'APPROVED'` (`409 INVALID_STATUS` for `DRAFT`, `SUBMITTED`, or `REVIEWED`).
3. **Strict Preparer Separation of Duties**: The `prepared_by_user_id` cannot `review`, `approve`, or `post` their own journal (`403 DENY_SOD_PREPARER_POSTER_SPLIT`).
4. **Control Account Protection**: Manual lines targeting accounts with `isControlAccount = true` or `allowManualPosting = false` are blocked (`403 CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED`).
5. **Reversal Integrity**: Reversing a `POSTED` journal atomically marks the original `REVERSED`, inserts a balanced mirror `POSTED` entry, and prevents concurrent double-reversals via `FOR UPDATE` + optimistic `version` check.

---

## 2. Accounts Payable (AP) Cumulative 3-Way Match & Exception Rules

1. **PO-Linked Supplier Invoices**:
   - Linked PO is locked via `FOR UPDATE` and must belong to the same `organizationId` and `supplierId` (`400 SUPPLIER_MISMATCH` otherwise).
   - Evaluates **cumulative** prior non-cancelled invoices + current invoice against PO total, GRN accepted value, GRN accepted quantity, and proportional per-unit price (`thisInvoiceMinor * grnQty <= grnVal * invoiceQty`).
   - Valid partial/split invoices within cumulative GRN & PO limits receive `threeWayMatchStatus = 'MATCHED'`, `status = 'POSTED'`.
   - Missing GRN, cumulative over-billing, quantity excess, or unit over-pricing receives `threeWayMatchStatus = 'MISMATCH'`, `status = 'MATCH_EXCEPTION'` and blocks payment allocation (`409 THREE_WAY_MATCH_BLOCKED`).
2. **Non-PO Supplier Invoices**:
   - Default strictly to `threeWayMatchStatus = 'PENDING'` and `status = 'DRAFT'` (never silently auto-matched).
3. **Governed Exception Approval (`POST /api/erp/finance/payables/:id/approve-exception`)**:
   - Requires `erp.ap.exception_approve` (`FINANCE_MANAGER` or `EXECUTIVE_MD`), explicit Step-Up MFA, non-empty reason, and an independent approver (`createdBy !== actor.id`, enforcing `DENY_SOD_SELF_APPROVAL`).
   - Transitions invoice to `threeWayMatchStatus = 'EXCEPTION_APPROVED'`, `status = 'POSTED'` with full audit trail.

---

## 3. Budget Control & AR/AP Payment Allocation Rules

- **Budget Lifecycle**: `PR Created` reserves `budget_lines.reservedBase` -> `PO Created` shifts `reservedBase` to `committedBase` -> `PR Rejected` releases `reservedBase` back to available budget. Concurrent reservations serialize via `budget_lines FOR UPDATE`.
- **AR/AP Allocations**: Lock parent invoice row `FOR UPDATE`, verify `allocated <= outstanding`, update `paidBase`/`outstandingBase`/`status` (`PARTIALLY_PAID` / `PAID`), and enforce uniqueness of `cashTransactionId` via PostgreSQL partial unique indexes.
