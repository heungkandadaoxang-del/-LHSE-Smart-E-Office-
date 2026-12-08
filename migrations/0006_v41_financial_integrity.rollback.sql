-- ============================================================================
-- LHSE Smart E-Office Enterprise V4.1
-- Rollback 0006: Revert V4.1 additive columns and unique indexes ONLY.
-- Preserves all 115 tables and all business records.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS uq_payable_alloc_pay_inv;
DROP INDEX IF EXISTS uq_receipt_alloc_cash_tx_inv;
DROP INDEX IF EXISTS uq_journal_entries_reversal_of;

ALTER TABLE transactional_outbox
  DROP COLUMN IF EXISTS dead_letter_at,
  DROP COLUMN IF EXISTS next_retry_at,
  DROP COLUMN IF EXISTS max_attempts;

ALTER TABLE stock_transfers
  DROP COLUMN IF EXISTS received_at,
  DROP COLUMN IF EXISTS dispatched_at,
  DROP COLUMN IF EXISTS approved_by_user_id;

ALTER TABLE journal_entries
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS reviewed_by_user_id,
  DROP COLUMN IF EXISTS submitted_at,
  DROP COLUMN IF EXISTS submitted_by_user_id;

ALTER TABLE release_approvals
  DROP COLUMN IF EXISTS revocation_reason;

COMMIT;
