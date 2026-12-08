# LHSE Smart E-Office Enterprise — Phase 4 / V4.1 Staging UAT Checklist

**Environment**: Isolated Staging (`4.1.0-staging`) · **Production Status**: `NO-GO` (Pending Human UAT + External Infra)

---

## 1. Automated Pre-UAT Verification (Completed in V4.1)

| # | Verification Area | Evidence | Status |
| :---: | :--- | :--- | :---: |
| 1 | Strict TypeScript & Vite production build | `npm run typecheck && npm run build` | `PASS` |
| 2 | Unit & Policy Engine (93 tests: Phase 0–4 + V4.1 RBAC/ABAC/SoD/DTO/CSV/Gates) | `npm run test:unit` (`93/93`) | `PASS` |
| 3 | Live Isolated-Org Cloud SQL Integrity & Concurrency (18 tests) | `npm run test:integration` (`18/18`) | `PASS` |
| 4 | Fail-Closed Production Boot & Minimal `/api/ready` Probe (4 tests) | `npm run smoke:prod` (`4/4`) | `PASS` |
| 5 | Static Secret & Unsafe Sink Scan (116 files) | `npm run security:scan` (`0` critical, `1` lockfile warning) | `PASS` |
| 6 | Staging Concurrency Benchmark (20 concurrent workers / 100 requests) | `npm run load:staging` (`338.3 req/s`, `p95 147.2 ms`, `0` errors) | `PASS` |
| 7 | Live `LHSE` Audit Hash Chain & Master Data Integrity | `verifyAuditChainInDb() -> valid: true, brokenIds: []`; `115` tables intact | `PASS` |
| 8 | Headless Chromium UI Render & Console Check | `playwright-cli` (`http://localhost:3000`, `1440x900`, `0` app errors) | `PASS` |

---

## 2. Human Owner UAT Execution Checklist (Required Before Any Production Sign-Off)

- [ ] **UAT-01 (Auth & MFA)**: Logout and sign in with authorized LHSE Google account; enroll RFC 6238 Authenticator app; verify session-bound Step-Up MFA across two separate browser sessions.
- [ ] **UAT-02 (Accounting SoD)**: As `FINANCE_OFFICER`, prepare & submit manual journal -> confirm self-review/self-approve/self-post are blocked -> as `FINANCE_MANAGER`, review -> as `EXECUTIVE_MD` (with Step-Up MFA), approve -> post -> reverse -> confirm Trial Balance & Balance Sheet net to `0.00` for reversed pair and remain balanced (`YES`).
- [ ] **UAT-03 (Control Account Block)**: Attempt direct manual journal against AR/AP control account -> confirm `403 CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED`.
- [ ] **UAT-04 (Procurement & Inventory)**: Create PR linked to budget line -> confirm budget `reservedBase` increases -> convert to PO (`committedBase`) -> receive partial GRN #1 (`PARTIAL`) -> attempt over-receipt (blocked) -> receive remaining GRN #2 (`RECEIVED`) -> confirm inventory valuation uses PO unit price.
- [ ] **UAT-05 (AP 3-Way Match & Exception)**: Register PO-linked partial invoice (`MATCHED`), over-billed invoice (`MISMATCH` — payment blocked), and non-PO invoice (`PENDING`/`DRAFT`) -> approve exception with independent `FINANCE_MANAGER` + Step-Up MFA -> allocate payment.
- [ ] **UAT-06 (Staged Inter-Office Transfer)**: Request transfer from `VTE-HQ` to `HSA-OFFICE` (`REQUESTED`) -> Dispatch (`IN_TRANSIT`, source deducted) -> Receive at destination (`CLOSED`, destination credited).
- [ ] **UAT-07 (ABAC & DTO Minimization)**: Sign in as `SUPER_ADMIN` -> confirm confidential financial reports, accounting ledger, supplier bank details, and Customer 360 financial totals are blocked/redacted. Sign in as `FLY_ASH_SUPERVISOR` (`HSA-OFFICE`) -> confirm `VTE-HQ` records are blocked (`403`).
- [ ] **UAT-08 (CSV Export Safety & Audit)**: Export Trial Balance CSV with Step-Up MFA -> confirm formula cells are neutralized (`'=...`) and `REPORT_EXPORT_CSV` appears in Immutable Audit Trail with unbroken SHA-256 chain.
- [ ] **UAT-09 (Release Approval & Revocation)**: In `V4.1 Security & Infra Status`, record Phase 4 staging approval as `EXECUTIVE_MD` (Step-Up MFA), verify it appears in DB-backed Release Approvals table, then test `Revoke` with reason and confirm status changes to `REVOKED`.
