-- ============================================================================
-- LHSE Smart E-Office Enterprise V4.1
-- Migration 0006: Financial Integrity, Concurrency Constraints & Outbox Hardening
-- STRICTLY ADDITIVE — Preserves all 115 tables and all existing business data.
-- ============================================================================

BEGIN;

-- 1. Release approval revocation reason
ALTER TABLE release_approvals
  ADD COLUMN IF NOT EXISTS revocation_reason TEXT NOT NULL DEFAULT '';

-- 2. Multi-step Journal Entry workflow audit columns + single-reversal uniqueness
ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS submitted_by_user_id UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by_user_id UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_entries_reversal_of
  ON journal_entries (organization_id, reversal_of_journal_id);

-- 3. Prevent duplicate AR receipt & AP payment allocations for the same source transaction + invoice
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_alloc_cash_tx_inv
  ON receipt_allocations (organization_id, cash_transaction_id, invoice_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payable_alloc_pay_inv
  ON payable_allocations (organization_id, payment_id, supplier_invoice_id);

-- 4. Staged inter-office stock transfer governance columns
ALTER TABLE stock_transfers
  ADD COLUMN IF NOT EXISTS approved_by_user_id UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;

-- 5. Transactional Outbox bounded retry & dead-letter tracking columns
ALTER TABLE transactional_outbox
  ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dead_letter_at TIMESTAMPTZ;

COMMIT;
