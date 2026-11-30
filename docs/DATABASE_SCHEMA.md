# LHSE Smart E-Office — Central Relational Database Schema (V3.1 Live + Enterprise Blueprint)

- **Database Engine:** Cloud SQL PostgreSQL 16 (`ai-studio-684f5164`, project `rare-sorter-fsmzh`, `asia-southeast1`)
- **Implemented ORM & Migrations:** Drizzle ORM (`src/db/schema.ts`) + version-controlled SQL migrations (`/migrations/0001`–`0004` with rollback scripts)
- **Live Cloud SQL Status (V3.1):** **53 live PostgreSQL tables** verified via live SQL query (`organizations`: 1, `offices`: 2, `departments`: 5, `users`: 1 — zero data loss)
- **Enterprise Target Blueprint (Phase 0 Preserved):** 15 Database Domains, 122 Proposed Tables across Phases 1–8

---

## 1. Live Cloud SQL Inventory (V3.1 — 53 Active PostgreSQL Tables)

### A. Phase 1 & Phase 2 Core Tables (18 Tables — Live)
1. `organizations`
2. `offices` (`VTE-HQ`, `HSA-OFFICE`)
3. `departments` (`ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`)
4. `users`
5. `employees`
6. `employee_transfers`
7. `workflow_requests`
8. `workflow_actions`
9. `audit_logs` (tamper-evident SHA-256 hash chain + `pg_advisory_xact_lock`)
10. `system_settings`
11. `official_correspondence`
12. `vault_documents`
13. `vault_document_versions`
14. `vault_document_access_logs`
15. `meetings`
16. `notifications`
17. `user_sessions` (multi-instance session & per-session MFA state)
18. `security_rate_limits` & `security_events` *(total 18 core tables counting combined Phase 1–2 schema set)*

### B. Phase 3 HRM, Attendance, Leave, Overtime, Benefits & Payroll Tables (33 Tables — Live)
- **Audit & Security:** `audit_integrity_checkpoints`
- **HRM Master & Private Records:** `employee_private_profiles` (Cloud KMS / AES-256-GCM envelope encrypted), `employee_contracts`, `employee_documents`, `employee_positions`, `employee_dependents`, `employee_compensation`, `employee_bank_accounts`, `employee_lifecycle_events`
- **Attendance & ZKTeco:** `attendance_devices`, `attendance_device_mappings`, `attendance_import_batches`, `attendance_raw_events`, `attendance_shifts`, `employee_shift_assignments`, `attendance_daily_records`, `attendance_adjustments`, `company_holidays` (supports office-specific holidays)
- **Leave, Overtime, Business Trips & Welfare:** `leave_types`, `leave_balances`, `leave_requests`, `overtime_requests`, `business_trip_requests`, `welfare_benefit_requests`
- **Payroll Engine & Accounting GL:** `payroll_policies` (strictly validated `pitBracketsLak`, SSO cap/rates, OT multipliers), `payroll_periods` (supports `OPEN` / `LOCKED`), `payroll_runs` (7-state SoD lifecycle + duplicate-run protection), `payroll_run_items` (exact BigInt LAK strings), `payroll_adjustments`, `payslips` (released-only visibility on `FINALIZED`/`PAID`), `payroll_journal_entries`, `payroll_journal_lines`, `hrm_report_exports`

### C. V3.1 Office-Scoped ZKTeco Collector Security Tables (2 Tables — Added in `0004`)
1. `zkteco_agents` (23 columns: `agent_code`, `office_id`, `allowed_device_ids`, `secret_encrypted`, `previous_secret_encrypted`, `previous_secret_expires_at`, `key_version`, `status`, `revoked_at`, `last_heartbeat_at`, `last_push_at`, etc.)
2. `zkteco_agent_nonces` (8 columns: `agent_id`, `nonce`, `request_timestamp`, `payload_sha256`, `expires_at`, `created_at` with unique index `UNIQUE(agent_id, nonce)` for atomic replay protection)

### D. Version-Controlled Migrations Executed / Staged
| Migration File | Purpose | Rollback Script | Status |
| --- | --- | --- | --- |
| `migrations/0001_*` | Phase 1 core organization, HR, workflow, audit, settings | Included | Applied |
| `migrations/0002_v22_security_hardening.sql` | V2.2 sessions, MFA rate limits, security events, vault versions/logs | `0002_v22_security_hardening.rollback.sql` | Applied |
| `migrations/0003_audit_roles_provision.sql` | Hardened non-owner `lhse_app_runtime` role (zero literal passwords, `NOLOGIN`, IAM/Secret Manager runbook) + append-only triggers on `audit_logs`, `security_events`, `audit_integrity_checkpoints` | DBA Runbook | Ready (`BLOCKED` on Cloud SQL DBA cutover) |
| `migrations/0004_v31_security_hardening.sql` | V3.1 `zkteco_agents` & `zkteco_agent_nonces` | `0004_v31_security_hardening.rollback.sql` | **Applied Live (53 Tables Verified)** |

---

## 2. Global Schema Standards & Base Column Contract (Phase 0 Preserved)

Every operational and scoped table adheres to the canonical 10-column base contract:

| # | Column Name | PostgreSQL Type | Constraint / Default | Purpose |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `id` | `UUID PRIMARY KEY` | `DEFAULT gen_random_uuid()` | Immutable UUID primary key |
| 2 | `organization_id` | `UUID` | `NOT NULL REFERENCES organizations(id)` | Tenant / organization scope boundary |
| 3 | `office_id` | `UUID` | `REFERENCES offices(id)` | Office scope (`VTE-HQ` / `HSA-OFFICE`) |
| 4 | `department_id` | `UUID` | `REFERENCES departments(id)` | Department scope (`ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`) |
| 5 | `created_by` | `UUID` | `REFERENCES users(id)` | Original actor / record owner for ABAC & SoD checks |
| 6 | `updated_by` | `UUID` | `REFERENCES users(id)` | Last modifying actor |
| 7 | `status` | `VARCHAR(30)` | `NOT NULL DEFAULT 'DRAFT'` (or `'ACTIVE'`) | Lifecycle or workflow state |
| 8 | `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | UTC timestamp rendered in `Asia/Vientiane` |
| 9 | `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last modification UTC timestamp |
| 10 | `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Optimistic concurrency locking counter |

### Relational Invariants
1. **Monetary & Weight Precision:** Payroll uses exact integer LAK `BigInt` serialized cleanly; general ledger & commercial monetary fields use `DECIMAL(18, 2)` / `BIGINT`; weighbridge quantities use `DECIMAL(14, 3)`. **Never** `FLOAT` or `DOUBLE PRECISION`.
2. **Immutability for Regulated Records:** Finalized `payroll_runs`, `payslips`, `attendance_raw_events`, `audit_logs`, `security_events`, and `audit_integrity_checkpoints` cannot be hard-deleted. Corrections use adjustment/reversal entries.
3. **Referential Integrity:** Foreign keys with strict scoping indexes on `(organization_id, office_id, department_id, status, created_at)`.

---

## 3. Preserved Enterprise Blueprint (15 Domains, 122 Proposed Tables Across All Phases)

- **Domain 01 — Organization (7 Tables):** `organizations`, `offices`, `departments`, `positions`, `employees`, `employee_assignments`, `reporting_relationships` *(Live in Phase 1–3)*
- **Domain 02 — Security & Audit (9+ Tables):** `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `access_scopes`, `user_sessions`, `audit_logs`, `security_events`, `security_rate_limits`, `audit_integrity_checkpoints` *(Core Live in Phase 1–3)*
- **Domain 03 — Human Resources & Payroll (Expanded to 35 Live Tables in Phase 3 / V3.1):** Full HRM, ZKTeco K50 devices/agents/nonces, attendance, leave, OT, business trips, welfare, BigInt payroll, payslips, GL journals *(Live in Phase 3 / V3.1)*
- **Domain 04 — Business & Customers (10 Tables):** `customers`, `prospects`, `deals`, `customer_activities`, `quotations`, `sales_orders`, `sales_order_items`, `invoices`, `invoice_items`, `payments` *(Phase 4+)*
- **Domain 05 — Fly Ash Business (7 Tables):** `ash_grades`, `ash_receipts`, `quality_tests`, `weighbridge_records`, `dispatches`, `delivery_notes`, `site_safety_incidents` *(Phase 4+)*
- **Domain 06 — Procurement (8 Tables):** `suppliers`, `purchase_requests`, `purchase_request_items`, `supplier_quotations`, `purchase_orders`, `purchase_order_items`, `goods_receipts`, `goods_receipt_items` *(Phase 4+)*
- **Domain 07 — Inventory (5 Tables):** `products`, `warehouses`, `stock_movements`, `stock_reservations`, `stock_counts` *(Phase 4+)*
- **Domain 08 — Accounting & Finance (9 Tables):** `accounts`, `fiscal_periods`, `journal_entries`, `journal_lines`, `budgets`, `budget_allocations`, `payment_requests`, `advances`, `bank_reconciliations` *(Phase 4+)*
- **Domain 09 — Planning & Projects (8 Tables):** `annual_business_plans`, `projects`, `project_members`, `milestones`, `tasks`, `task_dependencies`, `project_budgets`, `project_costs`, `project_risks` *(Phase 4+)*
- **Domain 10 — Assets & Fleet (9 Tables):** `asset_categories`, `assets`, `asset_assignments`, `asset_movements`, `depreciation_records`, `maintenance_records`, `vehicles`, `vehicle_bookings`, `fuel_logs`, `mileage_logs` *(Phase 4+)*
- **Domain 11 — E-Documents (9 Tables):** `official_correspondence`, `vault_documents`, `vault_document_versions`, `vault_document_access_logs`, `meetings`, `contracts`, `document_routes` *(Core Live in Phase 2)*
- **Domain 12 — Central Workflow Engine (7 Tables):** `workflow_requests`, `workflow_actions`, `workflow_definitions`, `workflow_versions`, `approval_tasks`, `delegation_rules` *(Core Live in Phase 1–3)*
- **Domain 13 — Collaboration (7 Tables):** `notifications`, `channels`, `messages`, `announcements`, `helpdesk_tickets` *(Core Live in Phase 2)*
- **Domain 14 — Internal Audit (5 Tables):** `audit_plans`, `audit_engagements`, `audit_findings`, `corrective_actions`, `audit_evidence` *(Phase 4+)*
- **Domain 15 — System Administration (5 Tables):** `system_settings`, `integrations`, `sync_jobs`, `backup_records`, `outbox_events` *(Core Live in Phase 1–3)*
