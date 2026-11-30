# LHSE Smart E-Office — Central Relational Database Schema

- **Database Engine:** PostgreSQL 16+
- **ORM & Migrations:** Prisma ORM with version-controlled SQL migrations (`prisma/migrations/`)
- **Document Version:** 1.0 (Phase 0 Blueprint — Zero Migrations Executed Yet)
- **Status:** WAITING_FOR_USER_APPROVAL

---

## 1. Global Schema Standards & Base Column Contract

Every operational and scoped table adheres to the following canonical 10-column base contract:

| # | Column Name | PostgreSQL Type | Constraint / Default | Purpose |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `id` | `UUID PRIMARY KEY` | `DEFAULT gen_random_uuid()` | Immutable UUID primary key |
| 2 | `organization_id` | `UUID` | `NOT NULL REFERENCES organizations(id)` | Tenant / organization scope boundary |
| 3 | `office_id` | `UUID` | `REFERENCES offices(id)` | Office scope (`VTE-HQ` / `HSA-OFFICE`); `NOT NULL` on office-scoped records |
| 4 | `department_id` | `UUID` | `REFERENCES departments(id)` | Department scope (`ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`); `NOT NULL` on dept-scoped records |
| 5 | `created_by` | `UUID` | `REFERENCES users(id)` | Original actor / record owner for ABAC & SoD checks |
| 6 | `updated_by` | `UUID` | `REFERENCES users(id)` | Last modifying actor |
| 7 | `status` | `VARCHAR(30)` | `NOT NULL DEFAULT 'DRAFT'` (or `'ACTIVE'`) | Lifecycle or workflow state (`DRAFT`, `SUBMITTED`, `ACTIVE`, etc.) |
| 8 | `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | UTC timestamp rendered in `Asia/Vientiane` |
| 9 | `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last modification UTC timestamp |
| 10 | `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Optimistic concurrency locking counter (`WHERE version = :expected`) |

*Root master exceptions:* `organizations` is the tenant root (no `organization_id` self-FK), `offices` omits `department_id`, and `departments` omits `office_id` so physical offices and departments remain strictly separate entities.

### Additional Relational Invariants
1. **Monetary & Weight Precision:** Monetary fields strictly use `DECIMAL(18, 2)` (LAK / FX); weighbridge & fly ash quantities use `DECIMAL(14, 3)` (metric tons / kg); exchange rates use `DECIMAL(18, 6)`. **Never** `FLOAT` or `DOUBLE PRECISION`.
2. **Immutability for Regulated Records:** Posted `journal_entries`, `payroll_runs`, `raw_attendance_events`, and `audit_logs` cannot be hard-deleted. Corrections use reversal entries (`reversed_entry_id`) or audited adjustment rows.
3. **Strict Referential Integrity:** Foreign keys with `ON DELETE RESTRICT` on financial/operational history; explicit composite unique constraints and B-tree/GIN indexes on `(organization_id, office_id, department_id, status, created_at)` for scoped server-side pagination.

---

## 2. Normalized Domain Tables (15 Domains, 122 Core Tables)

### Domain 01 — Organization (7 Tables)
| Table | Purpose & Key Columns | Key Constraints / Indexes |
| :--- | :--- | :--- |
| `organizations` | Tenant root (`code`, `name_lo`, `name_en`, `default_currency`, `timezone`, `tax_id`) | `UNIQUE(code)` |
| `offices` | Separate physical office entity (`VTE-HQ`, `HSA-OFFICE`, `latitude`, `longitude`, `geofence_radius_m`) | `UNIQUE(organization_id, code)` |
| `departments` | Separate org unit (`ADM-FIN`, `BIZ-PLAN`, `FLY-ASH`, `DEV`, `AUDIT`, `parent_department_id`) | `UNIQUE(organization_id, code)` |
| `positions` | Job titles & pay grades (`code`, `title_lo`, `title_en`, `grade_level`, `department_id`) | `UNIQUE(organization_id, code)` |
| `employees` | Master employee record (`employee_code`, `first_name_lo`, `last_name_lo`, `first_name_en`, `last_name_en`, `hire_date`, `employment_status`, `user_id`) | `UNIQUE(organization_id, employee_code)` |
| `employee_assignments` | Effective-dated history of `department_id`, `office_id`, `position_id`, `effective_from`, `effective_to`, `change_reason`, `is_current` | `INDEX(employee_id, is_current)`, exclusion/check `effective_to >= effective_from` |
| `reporting_relationships` | Effective-dated manager hierarchy (`employee_id`, `manager_employee_id`, `relationship_type`, `effective_from`, `effective_to`) | `CHECK(employee_id <> manager_employee_id)` |

### Domain 02 — Security & Audit (9 Tables)
| Table | Purpose & Key Columns | Key Constraints / Indexes |
| :--- | :--- | :--- |
| `users` | Auth identity (`email`, `username`, `password_hash_argon2id`, `oidc_subject`, `mfa_enabled`, `mfa_secret_encrypted`, `status`, `locked_until`) | `UNIQUE(organization_id, email)` |
| `roles` | RBAC role catalog (`code`, `name_lo`, `name_en`, `is_system_role`, `is_privileged`) | `UNIQUE(organization_id, code)` |
| `permissions` | Canonical atomic permissions (`code`, `module`, `action`, `sensitivity_level`) | `UNIQUE(code)` |
| `user_roles` | User-to-role bindings (`user_id`, `role_id`, `assigned_by`, `expires_at`) | `UNIQUE(user_id, role_id)` |
| `role_permissions` | Role-to-permission grants (`role_id`, `permission_id`) | `UNIQUE(role_id, permission_id)` |
| `access_scopes` | ABAC scope filters (`user_id`, `scope_type` [SELF/DEPT/OFFICE/ORG], `department_id`, `office_id`, `max_sensitivity`) | `INDEX(user_id, scope_type)` |
| `sessions` | Server-side session store (`session_token_hash`, `user_id`, `csrf_secret_hash`, `ip_address`, `user_agent`, `expires_at`, `revoked_at`) | `UNIQUE(session_token_hash)` |
| `audit_logs` | Tamper-evident audit ledger (`request_id`, `actor_user_id`, `action`, `resource_type`, `resource_id`, `before_redacted`, `after_redacted`, `reason`, `prev_hash`, `entry_hash`) | Append-only; `INDEX(resource_type, resource_id, created_at)` |
| `security_events` | Auth failures, MFA events, privilege denials, rate-limit triggers (`event_type`, `severity`, `actor_user_id`, `ip_address`, `metadata`) | `INDEX(severity, created_at)` |

### Domain 03 — Human Resources & Payroll (15 Tables)
`attendance_devices` (`asset_code` e.g. `LHSE-FSCAN.008`, `office_id`, `protocol_mode`, `adms_verified`, `last_verified_sync_at`, `status`), `device_user_mappings`, `raw_attendance_events` (immutable raw punch log + reconciliation status), `attendance_records`, `shifts`, `leave_types`, `leave_balances`, `leave_requests`, `overtime_requests`, `payroll_periods`, `payroll_runs`, `payroll_items` (`DECIMAL(18,2)`), `payslips`, `performance_reviews`, `training_records`.

### Domain 04 — Business & Customers (10 Tables)
`customers`, `prospects`, `deals`, `customer_activities`, `quotations`, `sales_orders`, `sales_order_items`, `invoices`, `invoice_items`, `payments`.

### Domain 05 — Fly Ash Business (7 Tables)
`ash_grades`, `ash_receipts`, `quality_tests`, `weighbridge_records` (`gross_weight_kg`, `tare_weight_kg`, `net_weight_kg` as `DECIMAL(14,3)` with `CHECK(gross_weight_kg >= tare_weight_kg)`), `dispatches`, `delivery_notes`, `site_safety_incidents`.

### Domain 06 — Procurement (8 Tables)
`suppliers`, `purchase_requests`, `purchase_request_items`, `supplier_quotations`, `purchase_orders`, `purchase_order_items`, `goods_receipts`, `goods_receipt_items`.

### Domain 07 — Inventory (5 Tables)
`products`, `warehouses` (`office_id`), `stock_movements` (immutable ledger), `stock_reservations`, `stock_counts`.

### Domain 08 — Accounting & Finance (9 Tables)
`accounts` (Chart of Accounts with `account_type`, `normal_balance`), `fiscal_periods` (`is_closed`), `journal_entries` (`status`, `reversed_entry_id`, `posted_at`, `posted_by`), `journal_lines` (`debit DECIMAL(18,2)`, `credit DECIMAL(18,2)` enforced balanced `SUM(debit) = SUM(credit)` per entry), `budgets`, `budget_allocations`, `payment_requests`, `advances` (with settlement tracking), `bank_reconciliations`.

### Domain 09 — Planning & Projects (8 Tables)
`annual_business_plans`, `projects`, `project_members`, `milestones`, `tasks`, `task_dependencies`, `project_budgets`, `project_costs`, `project_risks` (core 8 + annual plans).

### Domain 10 — Assets & Fleet (9 Tables)
`asset_categories`, `assets` (`qr_code_token`, `serial_number`, `acquisition_cost DECIMAL(18,2)`), `asset_assignments`, `asset_movements`, `depreciation_records`, `maintenance_records`, `vehicles` (`insurance_expiry`, `registration_expiry`), `vehicle_bookings`, `fuel_logs`, `mileage_logs`.

### Domain 11 — E-Documents (9 Tables)
`documents` (`classification` [PUBLIC/INTERNAL/RESTRICTED/CONFIDENTIAL]), `document_versions`, `document_permissions`, `document_routes`, `incoming_letters`, `outgoing_letters`, `contracts`, `meetings` (with room bookings & minutes), `attachments` (private storage key, SHA-256 checksum, scan status).

### Domain 12 — Central Workflow Engine (7 Tables)
`workflow_definitions`, `workflow_versions` (immutable snapshots so active instances are never silently altered), `workflow_steps`, `workflow_instances`, `approval_tasks`, `approval_actions` (with idempotency key & mandatory reason on reject/return/cancel), `delegation_rules`.

### Domain 13 — Collaboration (7 Tables)
`channels`, `channel_members`, `messages`, `notifications`, `push_subscriptions`, `announcements`, `helpdesk_tickets`.

### Domain 14 — Internal Audit (5 Tables)
`audit_plans`, `audit_engagements`, `audit_findings`, `corrective_actions`, `audit_evidence`.

### Domain 15 — System Administration (5 Tables)
`system_settings` (typed config including `pos.enabled = false`, payroll/tax rules), `integrations`, `sync_jobs`, `backup_records`, `outbox_events` (transactional outbox for notifications & async jobs).

---

## 3. Core Relationship Summary (ERD Highlights)

- `organizations (1) ──< (N) offices` and `organizations (1) ──< (N) departments` (strictly independent).
- `employees (1) ──< (N) employee_assignments >── (1) departments / offices / positions`.
- `employees (1) ──< (N) reporting_relationships >── (1) employees (manager)`.
- `journal_entries (1) ──< (N) journal_lines >── (1) accounts` (enforced balanced debit/credit in DB transaction).
- `dispatches (1) ──< (N) weighbridge_records` and `dispatches (1) ──< (N) delivery_notes >── (1) customers`.
- `workflow_definitions (1) ──< (N) workflow_versions (1) ──< (N) workflow_instances (1) ──< (N) approval_tasks`.
- `attendance_devices (1) ──< (N) raw_attendance_events` linked via `device_user_mappings` to `employees`.

---

## 4. Incremental Migration Plan

| Migration Batch | Phase | Tables Introduced |
| :--- | :--- | :--- |
| `0001_init_org_security_system` | Phase 1 | Organization (7), Security (9), System (5) |
| `0002_workflow_engine` | Phase 2 | Workflows (7) |
| `0003_hr_attendance_payroll` | Phase 3 | HR & Payroll (15) |
| `0004_finance_ledger` | Phase 4 | Finance (9) |
| `0005_flyash_crm` | Phase 5 | Fly Ash (7), Business/CRM (10) |
| `0006_procurement_inventory_assets` | Phase 6 | Procurement (8), Inventory (5), Assets & Fleet (10) |
| `0007_projects_edocs_audit_collab` | Phase 7–8 | Projects (9), E-Documents (9), Audit (5), Collaboration (7) |
