-- Rollback for 0008_employee_photo_3x4.sql (only execute with DBA approval)
ALTER TABLE employees
  DROP COLUMN IF EXISTS photo_data_url;
