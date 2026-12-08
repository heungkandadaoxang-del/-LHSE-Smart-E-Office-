# LHSE Smart E-Office Enterprise — Financial Integrity Test Report (V4.1)

**Test Suites Executed**:
- `src/phase4/phase4Erp.test.ts` (16 unit tests)
- `src/phase4/v41FinancialIntegrity.test.ts` (9 policy/DTO/CSV/gate/probe tests)
- `src/phase4/phase4DbIntegration.test.ts` (4 live Cloud SQL tests in `LHSE-TEST-SANDBOX-P4`)
- `src/phase4/v41DbIntegrity.test.ts` (14 live Cloud SQL financial integrity & concurrency tests in `LHSE-TEST-SANDBOX` / `LHSE-TEST-SANDBOX-B`)

**Result**: **43 / 43 Phase 4 & V4.1 Financial Integrity Tests `PASS` (0 failed, 0 skipped)**

---

## 1. Live PostgreSQL Concurrency & Financial Atomicity Matrix

| Control Tested | Concurrency / Failure Injection | Observed PostgreSQL Outcome | Status |
| :--- | :--- | :--- | :---: |
| Control Account Direct Posting | Manual journal debiting `isControlAccount=true` account | Rejected with `CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED` (403) | `PASS` |
| Manual `autoPost` Bypass | Manual journal with `autoPost: true` | Rejected with `AUTOPOST_NOT_ALLOWED_FOR_MANUAL_JOURNAL` (400) | `PASS` |
| Multi-Step Journal SoD | Direct post from `DRAFT`; self-review; self-approve | All blocked (`INVALID_STATUS`, `DENY_SOD_PREPARER_POSTER_SPLIT`) | `PASS` |
| Concurrent Journal Posting Race | 2 independent users posting same `APPROVED` journal simultaneously | Exactly `1` fulfilled, `1` rejected (`FOR UPDATE` + `version`) | `PASS` |
| Concurrent Journal Reversal Race | 2 users reversing same `POSTED` journal simultaneously | Exactly `1` fulfilled, `1` rejected (no double reversal) | `PASS` |
| Period-Lock vs Posting Race | Simultaneous `postDraftJournalEntry` + `updateAccountingPeriodStatus('LOCKED')` | Deterministic lock order (`accounting_periods` -> `journal_entries`); strictly consistent DB state | `PASS` |
| Reversed Journal Netting + TB + BS | Post + reverse 5M, post 3M rev + 1M exp across Period 1 & Period 2 | Reversed pair nets to `0.00`; TB Opening/Period/Closing balanced (`YES`); BS includes unclosed net income (`3999`) & `balanceSheetBalanced === 'YES'` | `PASS` |
| Atomic GRN Rollback | GRN with 1 valid line + 1 invalid PO line | Rolled back completely: `0` orphan GRNs, `0` stock balance changes, `0` orphan `audit_logs` | `PASS` |
| Authoritative PO Unit Price | GRN with spoofed client `unitCostBase = 9,999,999` vs PO `500,000` | Stock balance `weightedAvgCostBase` strictly stored as `500,000.00` | `PASS` |
| Partial Deliveries & Over-Receipt | 4/10 (`PARTIAL`) -> attempt 7/10 (`OVER_RECEIPT_BLOCKED`) -> 6/10 (`RECEIVED`) | All transitions & over-receipt guard enforced atomically | `PASS` |
| Cumulative AP 3-Way Match & Exception | Wrong supplier (`SUPPLIER_MISMATCH`); non-PO (`PENDING`/`DRAFT`); split billing `600k` (`MATCHED`) + `600k` (`MISMATCH`); self-exception blocked; independent exception approved (`EXCEPTION_APPROVED`) | 100% enforced | `PASS` |
| Concurrent AP / AR Allocation Race | 2x `400k` against `600k` AP; 2x `600k` against `1M` AR + duplicate `cashTransactionId` | Exactly `1` winner / `1` loser in each race; duplicate voucher blocked by partial unique index | `PASS` |
| Concurrent Stock Deduction & Staged Transfer | 2x `10 TON` against `15 TON` balance; transfer `REQUESTED -> IN_TRANSIT -> CLOSED` | Exactly `1` winner / `1` loser (zero negative stock); staged transfer preserves inventory conservation | `PASS` |
| Atomic PR/PO Budget Lifecycle | Concurrent `700k` x 2 vs `1M` budget; PR reserve -> PO commit -> PR reject release | Zero overcommitment; clean transitions without double-counting | `PASS` |
| Transactional Audit Rollback | Forced DB transaction rollback after `writeAuditLog(params, tx)` | `0` orphan `audit_logs` persisted; `verifyAuditChainInDb()` remains `valid: true, brokenIds: []` | `PASS` |
| Outbox Retries & `DEAD_LETTER` | Duplicate idempotency key; repeated failing handler (`maxAttempts=2`) | Deduplicated; escalated to `DEAD_LETTER` on attempt 2 with audit entry | `PASS` |

---

## 2. Production Data Isolation Guarantee

- All 18 live DB integration tests executed strictly inside synthetic sandbox tenants (`LHSE-TEST-SANDBOX`, `LHSE-TEST-SANDBOX-B`, `LHSE-TEST-SANDBOX-P4`, `status = 'TEST_SANDBOX'`).
- Post-test verification confirmed `0` leftover synthetic journal entries and `100%` preservation of real `LHSE` org master data (`5` departments, `2` offices, existing users, unbroken `LHSE` audit chain).
