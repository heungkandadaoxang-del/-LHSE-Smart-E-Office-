# LHSE Smart E-Office Enterprise — PostgreSQL Database Schema (V4.1)

**Engine**: Google Cloud SQL (PostgreSQL) · **ORM**: Drizzle ORM (`src/db/schema.ts`)
**Verified Live Table Count**: **115 tables** in `public` schema (verified via `information_schema.tables`)
**Database Integrity Policy**: Strictly additive migrations only; zero destructive resets or truncations of `LHSE` enterprise data.

---

## 1. Schema Evolution Summary

| Version | Migration File | Delta | Total Tables | Status |
| :--- | :--- | :--- | :---: | :--- |
| Phase 1–2 (V2.x) | Base schema + V2.2 auth/MFA/docs/meetings | Foundation, IAM, Approvals, Correspondence, Vault, Meetings, Notifications, Audit | 35 | `APPLIED` |
| Phase 3 (V3.0–V3.2) | `0002`–`0004` | HRM, Attendance, ZKTeco, Leave, Overtime, Payroll, Key Metadata | 53 | `APPLIED` |
| Phase 4 (V4.0) | `0005_phase4_enterprise_erp.sql` | 62 additive ERP & Release Governance tables (GL, Treasury, Budgets, CRM, Sales, AR/AP, Procurement, Inventory, Outbox, `release_approvals`) | 115 | `APPLIED` |
| **Phase 4.1 (V4.1)** | **`0006_v41_financial_integrity.sql`** (rollback: `0006_v41_financial_integrity.rollback.sql`) | Additive columns + 3 partial/composite unique indexes (no dropped columns/tables) | **115** | **`APPLIED` & VERIFIED** |

---

## 2. V4.1 Additive Schema Hardening (`0006_v41_financial_integrity.sql`)

### New Columns
1. **`journal_entries`**:
   - `submitted_by_user_id UUID REFERENCES users(id)`
   - `submitted_at TIMESTAMPTZ`
   - `reviewed_by_user_id UUID REFERENCES users(id)`
   - `reviewed_at TIMESTAMPTZ`
   *(Enforces auditable multi-step workflow `DRAFT -> SUBMITTED -> REVIEWED -> APPROVED -> POSTED` with Separation of Duties.)*
2. **`supplier_invoices`**:
   - `exception_approved_by_user_id UUID REFERENCES users(id)`
   - `exception_approved_at TIMESTAMPTZ`
   - `exception_approval_reason TEXT NOT NULL DEFAULT ''`
   *(Supports governed AP 3-way match / non-PO exception approval with independent approver tracking.)*
3. **`stock_transfers`**:
   - `dispatched_by_user_id UUID REFERENCES users(id)`
   - `dispatched_at TIMESTAMPTZ`
   - `received_by_user_id UUID REFERENCES users(id)`
   - `received_at TIMESTAMPTZ`
   *(Supports two-stage inter-office stock transfers: `REQUESTED -> IN_TRANSIT -> CLOSED`.)*
4. **`release_approvals`**:
   - `revoked_at TIMESTAMPTZ`
   - `revoked_by_user_id UUID REFERENCES users(id)`
   - `revocation_reason TEXT NOT NULL DEFAULT ''`
   *(Enables auditable revocation of production release approvals.)*

### New Integrity Unique Indexes
1. `uq_receipt_allocations_cash_tx` on `receipt_allocations (organization_id, cash_transaction_id) WHERE cash_transaction_id IS NOT NULL` — prevents duplicate AR receipt allocation of the same cash receipt voucher.
2. `uq_payable_allocations_cash_tx` on `payable_allocations (organization_id, cash_transaction_id) WHERE cash_transaction_id IS NOT NULL` — prevents duplicate AP payment allocation of the same cash disbursement voucher.
3. `uq_accounting_source_links_idem` on `accounting_source_links (organization_id, idempotency_key)` — guarantees idempotent subledger-to-GL posting links.

---

## 3. Concurrency & Locking Architecture

- **Accounting Periods & Journal Posting**: Deterministic lock ordering `accounting_periods FOR UPDATE` -> `journal_entries FOR UPDATE` prevents deadlocks and closes period-lock vs posting races.
- **Budget Control**: `budget_lines FOR UPDATE` inside `db.transaction` serializes concurrent PR reservations, PO commitments, and PR rejection releases.
- **AR / AP Allocations**: `invoices FOR UPDATE` and `supplier_invoices FOR UPDATE` serialize concurrent payment allocations and prevent over-allocation.
- **Inventory & Transfers**: `stock_balances FOR UPDATE` prevents negative stock under concurrent deductions and protects staged `IN_TRANSIT` dispatches/receipts.
- **Audit Log Hash Chain**: `SELECT pg_advisory_xact_lock(918273645)` inside the caller's transaction serializes SHA-256 chain extension atomically with business state changes.
- **Transactional Outbox**: `SELECT ... FOR UPDATE SKIP LOCKED` claims retryable batches safely across concurrent workers with `attempt_count`, `max_attempts`, `next_retry_at`, and `DEAD_LETTER` escalation.

---

## 4. Database Role & Trigger Reality Check

- Live runtime role: `ai_studio_app_user`
- `audit_logs` table owner: `ai_studio_admin`
- DB-level `UPDATE`/`DELETE` immutability triggers on `audit_logs`: **`BLOCKED`** until DBA executes `migrations/0003_v31_audit_immutability_and_rls.sql` as `ai_studio_admin`.
