# LHSE Smart E-Office Enterprise — System Architecture (V4.1)

**Version**: `4.1.0-staging` · **Stack**: React 19, TypeScript, Vite, Express.js, PostgreSQL (Cloud SQL), Drizzle ORM, Firebase Authentication & Admin SDK, Zod, Tailwind CSS, SweetAlert2, Lucide React.

---

## 1. Layered Enterprise Architecture

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Client SPA (React + TypeScript + Tailwind CSS, 13-Group Navigation)        │
│  ├─ Phase 1–2: Auth/MFA Portal, Dashboard, Correspondence, Vault, Meetings │
│  ├─ Phase 3:   HRM, Attendance, ZKTeco Monitor, Leave, Overtime, Payroll   │
│  └─ Phase 4/4.1: Accounting Ledger (Multi-step SoD), Treasury, Budgets,    │
│                  CRM/Sales, AR/AP (3-Way Match Exception), Procurement,    │
│                  Inventory (Staged Transfers), Reports (CSV Safe),         │
│                  V4.1 Security & DB-Backed Release Governance              │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ Session Cookie + CSRF/Origin + Step-Up MFA
┌────────────────────────────────────▼───────────────────────────────────────┐
│ Express.js API Server (`server.ts`, `src/routes/erpRoutes.ts`, etc.)       │
│  ├─ Rate Limiters (incl. dedicated `/api/ready` 60/min minimal probe)      │
│  ├─ Fail-Closed Feature Gate Middleware (`src/lib/featureGates.ts`)        │
│  │    └─ In production: Env flag + live DB `release_approvals` check       │
│  ├─ Policy Engine (`policyEngine.ts` + `erpPolicy.ts`) — RBAC/ABAC/SoD     │
│  └─ DTO Minimizers & CSV Neutralizer (`src/phase4/erpDtos.ts`)             │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ Pure Domain Engines (BigInt minor units)
┌────────────────────────────────────▼───────────────────────────────────────┐
│ Repositories (`repository.ts`, `erpAccountingRepository.ts`,               │
│               `erpOperationsRepository.ts`)                                │
│  ├─ Atomic `db.transaction` + `FOR UPDATE` deterministic row locking       │
│  ├─ Transactional Audit Chain (`writeAuditLog(params, tx)` + advisory lock)│
│  └─ Transactional Outbox (`FOR UPDATE SKIP LOCKED`, retries + DEAD_LETTER) │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ Parameterized Drizzle SQL over TLS
┌────────────────────────────────────▼───────────────────────────────────────┐
│ PostgreSQL Cloud SQL (115 tables in `public` schema, strictly additive)    │
│  ├─ Real Tenant: `organizations.code = 'LHSE'` (5 depts, 2 offices)        │
│  └─ Isolated Synthetic Test Sandboxes (`status = 'TEST_SANDBOX'`)          │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core V4.1 Architectural Improvements

1. **Multi-Tenant & Office/Dept ABAC at Data Layer**: Every accounting and operational repository function accepts the authenticated `ErpActor`, scopes queries by `actor.organizationId`, clamps/rejects untrusted `officeId`/`departmentId` query filters, and validates write targets.
2. **Double-Entry Financial Precision & Reversal Consistency**: All monetary calculations execute in `BigInt` minor units (`100` minor units = `1.00 LAK`). General Ledger, Trial Balance, Balance Sheet, Income Statement, and Dashboard aggregate `status IN ('POSTED', 'REVERSED')` so mirror reversals net strictly to `0.00`.
3. **Trial Balance & Balance Sheet Reconciliation**: `TRIAL_BALANCE` reports Opening (before `startDate`), Period (`startDate..endDate`), and Closing (cumulative `<= endDate`) columns; `BALANCE_SHEET` computes current-period unclosed net income (`3999`) so `Assets = Liabilities + Recorded Equity + Unclosed Net Income` reconciles cleanly (`balanceSheetBalanced: 'YES'`).
4. **Honest Cash Movement Reporting**: `CASH_FLOW_STATEMENT` is explicitly titled and tagged `Direct Cash & Bank Movement Summary (Not Indirect IAS 7)` so financial stakeholders are never misled about methodology.
5. **Transactional Audit Atomicity**: Financial writes pass the active Drizzle `tx` handle into `writeAuditLog(params, tx)`, guaranteeing zero orphan audit rows on transaction rollback while serializing SHA-256 hash chaining via `pg_advisory_xact_lock(918273645)`.
6. **Fail-Closed Release Governance**: `evaluateProductionReleaseApprovals` queries active, unrevoked `release_approvals` rows in PostgreSQL and is enforced asynchronously by production feature gates (`503 FEATURE_GATE_LOCKED` on missing, revoked, or errored DB evidence).
