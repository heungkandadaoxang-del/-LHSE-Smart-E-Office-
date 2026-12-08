-- LHSE Smart E-Office Enterprise V4.2.1
-- Non-Destructive Additive Migration: Employee 3x4 cm Portrait Photo Storage
-- Preserves 100% of existing employees and historical records.

ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS photo_data_url TEXT;
