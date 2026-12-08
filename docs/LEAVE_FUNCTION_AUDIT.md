# LHSE Smart E-Office Enterprise V4.2 — Leave Management Function Audit

**Module**: `ການລາພັກ & ຍອດຄົງເຫຼືອ` (`HrmLeaveOtPage.tsx` + `/api/hrm/leave/v42/*`)
**Audit Date**: 2026-12-03
**Baseline Preserved**: Existing LHSE UI layout, `#12365B` / `#2879C5` palette, 13-group sidebar, Overtime tab (`hrm-overtime`), legacy `/api/hrm/leave/*` endpoints, and all existing master & historical data.

---

## 1. Functional Gap Analysis (V4.0/V4.1 Baseline vs V4.2 Implementation)

| # | Module Function / UI Control | Pre-V4.2 Status | V4.2 Implementation & Repair | Verification Status |
| :-: | :--- | :---: | :--- | :---: |
| 1 | **Tab 1: ພາບລວມ (Overview Dashboard)** | Missing (combined single table) | Built `LeaveOverviewTab` with 4 KPI cards, compliance/conflict alert strip, pure SVG 12-month usage trend chart, leave-type breakdown chart, and ZKTeco conflict panel | `VERIFIED` (Unit + Browser) |
| 2 | **Tab 2: ສະເໜີຂໍລາພັກ (Request Leave)** | Basic start/end + simple half-day checkbox | Built `LeaveRequestTab` with 14 leave types (Statutory vs Enterprise optgroups), Art. 58 event selector, Full / Half-AM / Half-PM / Hourly modes, real-time server calculation preview, confidential file upload (≤10 MB), Save Draft, and Submit | `VERIFIED` (Unit + Browser) |
| 3 | **Tab 3: ຍອດການລາພັກ (Leave Balances)** | Flat 5-column table without ledger | Built `LeaveBalancesTab` showing exact 8-category breakdown (Opening, Entitled, Carry Forward, Adjustments, Pending, Approved Future, Used, Settled/Expired, Available), HR Annual Entitlement Generator, Governed Adjustment Form + Dual-Approval Queue, and Append-Only Ledger Viewer | `VERIFIED` (Unit + Browser) |
| 4 | **Tab 4: ປະຫວັດການລາພັກ (Leave History)** | Unfiltered list, no edit/withdraw/partial-cancel | Built `LeaveHistoryTab` with search, status/type filter, Edit/Submit Draft, Withdraw Pending, Full & Partial Approved-Leave Cancellation, Medical Privacy Redaction badge, and Printable Lao Unicode Official Leave Confirmation Modal | `VERIFIED` (Unit + Browser) |
| 5 | **Tab 5: ປະຕິທິນການລາພັກ (Team & Holiday Calendar)** | No team calendar | Built `LeaveCalendarTab` with monthly team leave grid, office/department filters, Lao public/substitute/customary holiday badges, and HR Holiday Calendar Manager | `VERIFIED` (Unit + Browser) |
| 6 | **Tab 6: ລໍຖ້າອະນຸມັດ (Approval Queue)** | Single Approve/Reject only | Built `LeaveApprovalsTab` with multi-step route indicator (`DEPT_MANAGER -> HR_VERIFICATION -> EXECUTIVE_MD`), Approve, Reject, Return for Revision, Request Documents, Delegate, Emergency Approve, and Mark Completed | `VERIFIED` (Unit + Browser) |
| 7 | **Tab 7: ຕັ້ງຄ່ານະໂຍບາຍ (Policy & Schedules)** | Flat annual days only, no legal status | Built `LeavePoliciesTab` with version-controlled Lao Labour Law No. 43/NA Policy Engine, Gazette & ILO NATLEX links, HR/Legal Verification Guard (blocks activating unverified rules), plus Employee Work Schedule & Individual Approved Hazard Classification Manager | `VERIFIED` (Unit + Browser) |
| 8 | **Tab 8: ລາຍງານ (Reports & Payroll/ZKTeco)** | No dedicated leave reporting | Built `LeaveReportsTab` with all 11 reports, ExcelJS `.xlsx` export (with formula-injection neutralization), printable Lao Unicode view, Payroll Impact table (BigInt LAK), and ZKTeco Biometric Conflict log | `VERIFIED` (Unit + Browser) |
| 9 | **Preserved Tab: ເຮັດວຽກ OT (Overtime)** | Existing working OT tab | Fully preserved in `HrmLeaveOtPage.tsx` without breaking OT requests, approvals, or payroll verification | `VERIFIED` |
| 10 | **Database Migration (`0007_v42_leave_compliance.sql`)** | N/A | Non-destructive additive SQL + rollback script written with PostgreSQL `leave_balance_ledger` immutability trigger (`UPDATE`/`DELETE` blocked) | `IMPLEMENTED` / `BLOCKED` (Pending DBA execution on staging/prod DB) |

---

## 2. Non-Negotiable Preservation Verification

- **Zero Destructive DB Actions**: No existing tables dropped, truncated, or recreated.
- **Zero Auto-Activated Unverified Legal Rules**: Default policy seeds start at `LEGAL_REVIEW_REQUIRED` (`isActive: false`) in live PostgreSQL until explicitly verified by HR/Legal (`POST /api/hrm/leave/v42/policies/:id/verify`).
- **Zero Fabricated HR Data**: Employees missing `hireDate` or `employmentClassification` are flagged `needsHrVerification = true` with `0` auto-granted annual days.
- **Zero Department-Wide Hazardous Grants**: 18-day annual entitlement requires individual `hazardClassification = 'HAZARDOUS_APPROVED'` AND `hazardApprovedBy != null`; unapproved flags emit `UNAPPROVED_HAZARD_CLASSIFICATION` and fall back to 15 days.
