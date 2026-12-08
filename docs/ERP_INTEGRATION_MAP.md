# LHSE Smart E-Office Enterprise — ERP Integration Map (V4.1)

## 1. Subledger-to-GL & Transactional Outbox Architecture

All cross-module ERP flows execute inside atomic PostgreSQL transactions (`db.transaction`) with idempotency keys (`uq_accounting_source_links_idem`, `uq_outbox_idem`) and transactional audit logging (`writeAuditLog(params, tx)`).

| Source Module | Trigger Event | Target Module(s) | Idempotency / Integrity Control |
| :--- | :--- | :--- | :--- |
| **HRM Payroll (Phase 3)** | Finalized Payroll Run -> Post to GL (`POST /api/erp/payroll/post-gl`) | Accounting (`journal_entries`, `accounting_source_links`) + Outbox | Aggregated non-PII posting plan; unique `idempotencyKey`; Step-Up MFA (`erp.payroll.post_gl`) |
| **Procurement PR** | Create PR (`POST /api/erp/procurement/purchase-requests`) | Budgets (`budget_lines.reservedBase`, `budget_reservations`) | `budget_lines FOR UPDATE` prevents overcommitment |
| **Procurement PR Reject** | Reject PR -> Release Budget | Budgets (`reservedBase` decreased, reservation marked `RELEASED`) | Atomic release prevents leaked reservations |
| **Procurement PO** | Create PO from PR | Budgets (`reservedBase -> committedBase`) | Atomic `FOR UPDATE` transition without double-counting |
| **Procurement GRN** | Receive Goods (`POST /api/erp/procurement/goods-receipts`) | PO (`OPEN -> PARTIAL -> RECEIVED`) + Inventory (`stock_balances`, `stock_movements`, WAC) | Single atomic transaction; authoritative PO unit price; over-receipt blocked |
| **AP Supplier Invoice** | Register Invoice (`POST /api/erp/finance/payables`) | Cumulative 3-Way Match (`PO -> GRN -> Cumulative AP Invoices`) | Supplier match + cumulative value/qty/unit-price check; non-PO defaults to `PENDING`/`DRAFT` |
| **AR / AP Allocations** | Allocate Receipt / Payment | `invoices` / `supplier_invoices` + `cash_transactions` | `FOR UPDATE` lock + partial unique indexes (`uq_receipt_allocations_cash_tx`, `uq_payable_allocations_cash_tx`) |
| **Inventory Transfer** | Request -> Dispatch -> Receive (`POST /api/erp/inventory/transfers/:id/{dispatch,receive}`) | Source Warehouse (`TRANSFER_OUT`) -> `IN_TRANSIT` -> Dest Warehouse (`TRANSFER_IN`) | Prevents premature destination availability while goods are in transit |
| **Transactional Outbox** | `GET /api/erp/integration/outbox`, `POST /api/erp/integration/outbox/process` | Downstream consumers / async event processing | `FOR UPDATE SKIP LOCKED`, exponential backoff retries (`attempt_count`/`max_attempts`), `DEAD_LETTER` audit escalation |

---

## 2. External Integrations Status (Honest V4.1 Staging Inventory)

| Integration | Code Implemented | Live Staging Status | Production Readiness |
| :--- | :---: | :--- | :--- |
| Cloud SQL (PostgreSQL) | `YES` | `CONNECTED` (`115` tables, TLS active) | `BLOCKED` (DBA non-owner role + PITR drill) |
| Firebase Auth + Admin SDK | `YES` | `CONFIGURED` | `BLOCKED` (Human OAuth/MFA UAT) |
| ZKTeco Biometric Agent API | `YES` | `IMPLEMENTED` (HMAC tests pass) | `NOT TESTED` (Live site hardware) |
| Google Cloud Storage Vault | `YES` | `LOCAL FALLBACK` | `BLOCKED` (Provision `GCS_VAULT_BUCKET`) |
| Antivirus Engine (ClamAV/AV) | `YES` (adapter) | `DISABLED IN STAGING` | `BLOCKED` (Deploy AV scanner) |
| Google Cloud KMS | `YES` (envelope adapter) | `APP-KEY FALLBACK` | `BLOCKED` (Provision GCP KMS keyring) |
