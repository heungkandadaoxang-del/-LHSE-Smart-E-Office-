# LHSE Smart E-Office Enterprise — Accounting Configuration (V4.1)

**Base Currency**: `LAK` (Lao Kip) · **Precision**: BigInt minor units (`100` minor units = `1.00 LAK`, stored in PostgreSQL `NUMERIC` columns)
**Timezone**: `Asia/Vientiane` · **Languages**: Lao (`lo`) primary, English (`en`) secondary

---

## 1. Chart of Accounts (COA) Controls

- **Account Types & Normal Balances**:
  - `ASSET`, `EXPENSE`: Default `DEBIT` normal balance.
  - `LIABILITY`, `EQUITY`, `REVENUE`: Default `CREDIT` normal balance.
- **Posting vs Summary Accounts**: Non-posting header accounts (`isPosting = false`) and inactive accounts (`status != 'ACTIVE'`) are rejected at journal validation time.
- **Control Account Protection (`V4.1`)**:
  - Accounts flagged `isControlAccount = true` or `allowManualPosting = false` (e.g., AR Control `1200`, AP Control `2100`, Inventory Control) reject direct `MANUAL` journal entries with `403 CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED`.
  - Only system-generated subledger postings (AR, AP, Inventory, Payroll-to-GL) may post to control accounts when explicitly authorized by the posting engine.

---

## 2. Fiscal Years & Accounting Periods

- Monthly periods (`OPEN`, `SOFT_CLOSED`, `LOCKED`) are created per `organizationId` and `fiscalYearId`.
- **Period Lock Enforcement**:
  - Posting or reversing into a `SOFT_CLOSED` or `LOCKED` period is rejected (`409 PERIOD_LOCKED`).
  - Deterministic row-locking order (`accounting_periods FOR UPDATE` -> `journal_entries FOR UPDATE`) eliminates period-lock vs posting race conditions.
- **Step-Up MFA**: Opening, soft-closing, or locking periods requires `erp.period.manage` + explicit Step-Up MFA (`stepUpVerified: true`).

---

## 3. Reporting Reconciliation Rules (`V4.1`)

1. **General Ledger & Reversals**: Reports aggregate journals with `status IN ('POSTED', 'REVERSED')` so every reversed original entry and its `POSTED` mirror reversal net cleanly to `0.00` without double-reversal distortion.
2. **Trial Balance (`TRIAL_BALANCE`)**: Computes Opening (`entryDate < startDate`), Period (`startDate <= entryDate <= endDate`), and Closing (`entryDate <= endDate`) debits/credits and verifies `grandTotalDebitBase === grandTotalCreditBase` (`balanced: 'YES'`).
3. **Balance Sheet (`BALANCE_SHEET`)**: Computes cumulative Asset, Liability, and Recorded Equity balances plus synthetic line `3999 — Current Period Unclosed Net Income / (Loss)` (`Revenue - Expense` as of `endDate`) so `Total Assets = Total Liabilities + Total Equity (incl. Unclosed Net Income)` (`balanceSheetBalanced: 'YES'`).
4. **Cash Flow Reporting (`CASH_FLOW_STATEMENT`)**: Explicitly titled `Direct Cash & Bank Movement Summary (Not Indirect IAS 7)` (`methodology: 'DIRECT_CASH_MOVEMENT_SUMMARY'`) to avoid misrepresenting direct cash/bank voucher movement totals as an indirect IAS 7 statement.
