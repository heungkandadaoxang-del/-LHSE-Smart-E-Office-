# LHSE Smart E-Office Enterprise — Inventory & Warehouse Control Rules (V4.1)

**Primary Operational Sites**: `VTE-HQ` (Vientiane Headquarters) and `HSA-OFFICE` (Hongsa Fly Ash Business Office)

---

## 1. Perpetual Stock Ledger & Negative Stock Prevention

- Every stock quantity change executes inside `db.transaction` locking `(product_id, warehouse_id)` in `stock_balances FOR UPDATE`.
- When `products.allowNegativeStock = false` (default for all controlled goods and fly-ash bulk inventory), any deduction (`ISSUE`, `TRANSFER_OUT`, negative adjustment) exceeding `onHandQuantity` rolls back atomically (`409 NEGATIVE_STOCK_BLOCKED`).
- Weighted Average Cost (`weightedAvgCostBase`) and `totalValueBase` are calculated deterministically in `BigInt` minor units.

---

## 2. Atomic Goods Receipt (GRN) & Authoritative PO Costing

1. **Single Atomic Transaction**: Header creation, GRN lines, PO line `receivedQuantity` increments, PO `receivingStatus` update, `stock_balances` / `stock_movements` postings, and `writeAuditLog(params, tx)` run in one PostgreSQL transaction. Any invalid PO line or over-receipt rolls back 100% of writes (zero orphan GRNs, stock deltas, or audit rows).
2. **Authoritative PO Unit Price**: Server ignores client-supplied `unitCostBase` on PO-linked GRNs and uses the authoritative `purchase_order_lines.unitPrice` to prevent inventory valuation spoofing.
3. **Partial Deliveries & Over-Receipt Protection**:
   - Partial deliveries increment `purchase_order_lines.receivedQuantity` and transition PO `receivingStatus` through `OPEN -> PARTIAL -> RECEIVED`.
   - Accepting more than `orderedQuantity - receivedQuantity` is rejected (`400 OVER_RECEIPT_BLOCKED`).

---

## 3. Staged Two-Step Inter-Office Stock Transfers (`V4.1`)

Inter-office transfers (e.g., `VTE-HQ` <-> `HSA-OFFICE`) follow a strict three-state lifecycle so goods are never double-counted or made prematurely available before physical arrival:

1. **Request (`POST /api/erp/inventory/transfers`)**: Creates transfer in status `REQUESTED` (no stock mutated yet).
2. **Dispatch (`POST /api/erp/inventory/transfers/:id/dispatch`)**: Locks transfer `FOR UPDATE`, verifies `REQUESTED`, atomically deducts source warehouse (`TRANSFER_OUT`), sets `status = 'IN_TRANSIT'`, `dispatchedByUserId`, `dispatchedAt`, and logs audit event.
3. **Receive (`POST /api/erp/inventory/transfers/:id/receive`)**: Locks transfer `FOR UPDATE`, verifies `IN_TRANSIT`, atomically credits destination warehouse (`TRANSFER_IN`) at source weighted average unit cost, sets `status = 'CLOSED'`, `receivedByUserId`, `receivedAt`, and logs audit event.
