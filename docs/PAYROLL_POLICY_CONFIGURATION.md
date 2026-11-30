# LHSE Smart E-Office Enterprise — Payroll Policy Configuration Guide (V3.1)

**Document Version:** V3.1  
**Currency:** Lao Kip (`LAK`) — exact integer `BigInt` arithmetic (zero floating-point drift)  
**Target Modules:** `src/phase3/payrollEngine.ts`, `src/db/hrmRepository.ts`, `src/routes/hrmRoutes.ts`

---

## 1. Calculation Architecture & BigInt Integrity

All monetary calculations in LHSE Payroll run on exact integer Lao Kip (`BigInt`):
- No JavaScript `Number` floating-point multiplication or division is used for currency amounts.
- Percentage calculations use integer basis points (`bps`, where `10000 bps = 100.00%`) with deterministic half-up rounding (`mulBpsBigInt`).
- Per-minute/per-day proration uses exact `BigInt` division before aggregating gross pay, deductions, statutory contributions, and net pay.

---

## 2. Configurable Policy Parameters (`payroll_policies` Table)

Policies are stored in PostgreSQL (`payroll_policies`) and selected by effective date for each payroll period. Never hardcode tax brackets or statutory rates in UI code.

| Field | Example / Default Baseline | Validation Rule (V3.1 Fail-Closed) |
| --- | --- | --- |
| `workingDaysPerMonth` | `22` (or `26` per HR policy) | Integer `1..31`; required |
| `workingHoursPerDay` | `8` | Integer `1..24`; required |
| `ssoCeilingLak` | `4500000` (LAK) | Integer `>= 0` (BigInt-parseable) |
| `ssoEmployeeRateBps` | `550` (`5.50%`) | Integer `0..10000` |
| `ssoEmployerRateBps` | `600` (`6.00%`) | Integer `0..10000` |
| `otWeekdayRateBps` | `15000` (`1.50x`) | Integer `>= 10000` |
| `otWeekendRateBps` | `20000` (`2.00x`) | Integer `>= 10000` |
| `otHolidayRateBps` | `25000` (`2.50x`) | Integer `>= 10000` |
| `otNightRateBps` | `20000` (`2.00x`) | Integer `>= 10000` |
| `pitBracketsLak` | Ordered JSON array of progressive brackets | **Strict fail-closed validation** (see Section 3) |

---

## 3. Strict Fail-Closed PIT Bracket Validation (V3.1)

In V3.1, `validatePitBrackets()` and `validatePayrollPolicyConfig()` in `src/phase3/payrollEngine.ts` enforce strict fail-closed integrity before any payroll calculation executes. If any check fails, the engine throws `PAYROLL_POLICY_INVALID` (HTTP `400`) and **NEVER silently computes `0` tax**:

1. **Non-empty Array:** `pitBracketsLak` must contain at least one progressive bracket.
2. **Valid Floor Start:** First bracket must begin at `minLak === 0n` (or valid non-negative contiguous boundary).
3. **Contiguous & Strictly Ascending:** Each subsequent bracket must satisfy `bracket[i].minLak === bracket[i-1].maxLak` (no gaps, no overlapping tiers).
4. **Open Top Bracket:** Final bracket must have `maxLak: null` (unbounded top tier) so high-income earnings cannot escape taxation.
5. **Valid Rate Bounds:** Every bracket `rateBps` must be an integer within `0..10000` (`0%..100%`).
6. **Valid Period & Employee Inputs:** `validatePayrollPeriodDates()` rejects inverted period ranges (`endDate < startDate`); `validateEmployeePayrollInput()` rejects negative base salary, allowances, bonuses, overtime hours, late minutes, or absent days.

### Example Lao Progressive PIT Bracket Structure (Configure per Current Lao Tax Law)
```json
[
  { "minLak": "0", "maxLak": "1300000", "rateBps": 0 },
  { "minLak": "1300000", "maxLak": "5000000", "rateBps": 500 },
  { "minLak": "5000000", "maxLak": "15000000", "rateBps": 1000 },
  { "minLak": "15000000", "maxLak": "25000000", "rateBps": 1500 },
  { "minLak": "25000000", "maxLak": "65000000", "rateBps": 2000 },
  { "minLak": "65000000", "maxLak": null, "rateBps": 2500 }
]
```
> **Governance Note:** HR and Finance must review and verify the active `pitBracketsLak` and `ssoCeilingLak` values against current Lao PDR Ministry of Finance and LSSO directives before approving Phase 3 UAT.

---

## 4. Period Locking, Duplicate Prevention & Immutability

1. **Duplicate Run Prevention:** Only one non-cancelled payroll run may exist per `(organizationId, payrollPeriodId)`. Concurrent or repeat creation returns `409 PAYROLL_DUPLICATE_RUN`.
2. **Automatic Period Locking:** Transitioning a payroll run to `FINALIZED` or `PAID` automatically locks the associated `payroll_periods` record (`status = 'LOCKED'`, `lockedAt`, `lockedBy`).
3. **Attendance / Leave / OT Lock Guard:** Any attempt to adjust attendance (`PATCH /api/hrm/attendance/daily/:id`), submit/approve leave, or submit/approve OT whose dates overlap a locked payroll period is rejected with `409 PAYROLL_PERIOD_LOCKED`.
4. **Immutability & Retroactive Adjustments:** Once finalized, `payroll_run_items` and payslips cannot be edited or deleted. Corrections for prior finalized months MUST be recorded as signed adjustment entries in `payroll_adjustments` (positive or negative LAK delta with reason and approver) and applied in the next open payroll period.

---

## 5. 7-State Approval Separation of Duties & Accounting GL Journal

```text
DRAFT ──► CALCULATED ──► HR_REVIEWED ──► FINANCE_REVIEWED ──► APPROVED (MFA) ──► FINALIZED (MFA) ──► PAID (MFA)
```

- **SoD Enforcement:** No actor may advance consecutive approval steps on the same payroll run, and `SUPER_ADMIN` (IT Admin) is strictly excluded from payroll calculation, review, approval, and payslip access.
- **Employee Payslip Visibility:** Employees can only view or download payslips whose parent run is in `FINALIZED` or `PAID` status.
- **Double-Entry GL Journal:** Finalizing a payroll run generates balanced accounting entries in `payroll_journal_entries` (Salary Expense, OT Expense, Employer SSO Expense vs. Net Salary Payable, PIT Payable, SSO Payable) validated so `SUM(debitLak) === SUM(creditLak)`.
