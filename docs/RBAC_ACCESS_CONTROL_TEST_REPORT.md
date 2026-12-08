# LHSE Smart E-Office Enterprise — RBAC, ABAC & Access Control Test Report (V4.1)

**Policy Modules Verified**: `src/phase0/policyEngine.ts`, `src/phase4/erpPolicy.ts`, `src/phase4/erpDtos.ts`, `src/lib/featureGates.ts`
**Test Suites**: `v41FinancialIntegrity.test.ts` (9/9 `PASS`), `phase4Erp.test.ts` (16/16 `PASS`), `v41DbIntegrity.test.ts` Test 14 (`PASS`), Phase 0–3 Security Suites (`68/68 PASS`).

---

## 1. Access Control Verification Matrix

| Control Scenario | Tested Actor / Context | Expected Decision | Observed Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| Cross-Organization IDOR (Live DB) | `orgBActor` (`LHSE-TEST-SANDBOX-B`) querying `LHSE-TEST-SANDBOX` journals & `getCustomer360` | Empty list / `null` (tenant isolated) | `0` Org-A journals returned; `getCustomer360` returned `null` | `PASS` |
| Cross-Office ABAC Query Filter | `FLY_ASH_SUPERVISOR` (`SBX-OFF-2`) requesting `officeId = SBX-OFF-1` | `403 DENY_ABAC_SCOPE_MISMATCH` | Threw `DENY_ABAC_SCOPE_MISMATCH` (403) | `PASS` |
| Cross-Office Write Forgery | `DEPT_MANAGER` (`VTE-HQ`) attempting write to `HSA-OFFICE` | `403 DENY_ABAC_SCOPE_MISMATCH` | Threw `DENY_ABAC_SCOPE_MISMATCH` (403) | `PASS` |
| `SUPER_ADMIN` Finance Isolation | `SUPER_ADMIN` calling `erp.journal.post`, `BALANCE_SHEET`, `toCustomer360Dto`, `toSupplierDto` | Denied / Financial & bank fields redacted | `DENY_SUPER_ADMIN_FINANCE_ISOLATION`; `financialDataRedacted: true`; `bankDetailsRedacted: true` | `PASS` |
| `INTERNAL_AUDITOR` Read-Only | `INTERNAL_AUDITOR` reading `TRIAL_BALANCE` vs mutating `erp.journal.prepare` / `erp.journal.approve` | Read allowed; all mutations denied | Read `ALLOW`; mutations `DENY_AUDITOR_READ_ONLY` | `PASS` |
| Supplier Bank Ciphertext Protection | All roles (`FINANCE_MANAGER`, `PROCUREMENT_OFFICER`, `SUPER_ADMIN`) | `bankAccountEncrypted` NEVER serialized; masked bank info only with `erp.supplier.bank.read` | Ciphertext absent for all; metadata stripped for non-finance | `PASS` |
| Journal Multi-Step SoD | Preparer attempting self-review, self-approve, or self-post | `403 DENY_SOD_PREPARER_POSTER_SPLIT` | Blocked at both policy and live PostgreSQL repository layers | `PASS` |
| AP Exception Approval SoD | Invoice creator attempting `approveSupplierInvoiceException` | `403 DENY_SOD_SELF_APPROVAL` | Rejected; independent `EXECUTIVE_MD` succeeded | `PASS` |
| Explicit Step-Up MFA Gate | `FINANCE_MANAGER` with `mfaVerified: true, stepUpVerified: false` exporting CSV `TRIAL_BALANCE` | `403 DENY_STEP_UP_MFA_REQUIRED` | Denied; succeeded when `stepUpVerified: true` | `PASS` |
| Employee Report Restriction | `EMPLOYEE` requesting `INCOME_STATEMENT` | Denied (`DENY_ROLE_PERMISSION`) | Denied | `PASS` |
| Unauthenticated ERP Access (Load Test) | 25 concurrent unauthenticated requests to `/api/erp/dashboard` | `401 Unauthorized` | `25/25` returned `401` | `PASS` |
| Production Feature Gate Lock | Synthetic prod boot calling `/api/hrm/*` & `/api/erp/*` without DB `release_approvals` | `503 FEATURE_GATE_LOCKED` | Both returned `503 FEATURE_GATE_LOCKED` | `PASS` |
