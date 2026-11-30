# LHSE Smart E-Office — Master Requirements Specification

- **System Name (Lao):** ລະບົບ LHSE Smart E-Office ຄົບວົງຈອນ
- **System Name (English):** LHSE Smart E-Office Enterprise Management System
- **Document Version:** 1.0 (Phase 0 Baseline)
- **Organization:** LHSE Enterprise
- **Status:** WAITING_FOR_USER_APPROVAL

---

## 1. Organization Context & Core Configuration

| Parameter | Specification |
| :--- | :--- |
| **Organization Name** | LHSE Enterprise |
| **Headcount Scale** | ~103 employees (scalable to 1,000+ without schema redesign) |
| **Default Language** | Lao (`lo-LA`) |
| **Secondary Language** | English (`en-US`) |
| **Default Timezone** | `Asia/Vientiane` (UTC+7, configurable per organization) |
| **Base Currency** | `LAK` (Lao Kip, stored as `DECIMAL(18,2)`; multi-currency ready) |
| **Configurable Policies** | Date format, currency display, working hours, tax brackets, social security rates, payroll cut-off cycles |

### 1.1 Organizational Departments (Separate Entity from Office Locations)

| Code | Lao Name | English Name |
| :--- | :--- | :--- |
| `ADM-FIN` | ພະແນກບໍລິຫານບັນຊີການເງິນ | Administration, Accounting & Finance Department |
| `BIZ-PLAN` | ພະແນກທຸລະກິດແຜນການ | Business & Planning Department |
| `FLY-ASH` | ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ | Fly Ash Business Department |
| `DEV` | ພະແນກພັດທະນາ | Development Department |
| `AUDIT` | ຫ້ອງການກວດສອບພາຍໃນ | Internal Audit Office |

### 1.2 Office Locations (Separate Entity from Departments)

| Code | Name | Location |
| :--- | :--- | :--- |
| `VTE-HQ` | Vientiane Head Office | Vientiane Capital, Lao PDR |
| `HSA-OFFICE` | Hongsa Fly Ash Office | Hongsa District, Xayaboury Province, Lao PDR |

### 1.3 Employee Assignment & Historical Integrity Rules
- `departments` and `offices` are independent master entities.
- An employee's department, office location, position, and reporting manager are tracked via effective-dated historical tables (`employee_assignments`, `reporting_relationships`).
- Employee transfers, department reassignments, promotions, and manager changes never overwrite prior historical records.

---

## 2. Engineering & Data Integrity Principles

1. **Modular Monolith:** Clean domain module boundaries inside a single deployable backend + frontend codebase, with isolated domain services, repositories, validation schemas, security middleware, and integration adapters.
2. **Centralized Relational Source of Truth:** PostgreSQL + Prisma ORM with version-controlled migrations. Zero master data duplication across modules.
3. **No Browser-Local Production Storage:** Never use `localStorage` as a database or store authentication tokens/secrets in `localStorage`.
4. **No Hardcoded Production Data:** No hardcoded employee records, passwords, secrets, approval counts, or financial metrics. Demo/seed fixtures must be explicitly labeled and isolated from production environments.
5. **Transactional Integrity:** Atomic database transactions for finance postings, payroll runs, inventory stock movements, and workflow approvals. Posted financial records use controlled reversals/adjustments, never hard deletion.
6. **Honest Infrastructure Adapters:** External services unavailable in preview environments (S3, Redis/BullMQ, ZKTeco LAN devices, OIDC/SSO) must use explicit adapter interfaces with documented configuration—never simulated as live production connections.

---

## 3. Functional Scope — 13 Enterprise Module Groups

### Group 01 — Overview (`ພາບລວມລະບົບ`)
1. Application Center
2. Personal Dashboard
3. Executive Dashboard
4. Analytics
5. Command Center
6. Approval Center
7. Workflow Automation
8. AI Assistant (Server-side Gemini with strict RBAC & data redaction)

### Group 02 — Human Resources (`ຊັບພະຍາກອນມະນຸດ`)
1. Employee Management (with assignment history)
2. Department Management
3. Organization Chart
4. Position Management
5. Attendance Management
6. ZKTeco Device Integration (`LHSE-FSCAN.008` + multi-office fleet)
7. GPS Attendance (geofenced, explicit consent, not sole identity proof)
8. Shift Management
9. Leave Management (types, balances, requests)
10. Overtime Management
11. Employee Performance & KPI
12. Training
13. Payroll (periods, runs, items, configurable tax/deductions)
14. Payslip PDF (Lao-font compliant, authorized access only)

### Group 03 — Accounting & Finance (`ບັນຊີ ແລະ ການເງິນ`)
1. Revenue & Expenses
2. Chart of Accounts
3. Double-Entry General Ledger
4. Journal Entries (with reversal workflow)
5. Accounts Payable
6. Accounts Receivable
7. Budget Management & Allocations
8. Payment Requests
9. Advance Requests & Settlements
10. Bank Reconciliation
11. Capital & Shareholders
12. Financial Reports (Trial Balance, P&L, Balance Sheet, Cash Flow)

### Group 04 — Business & Customers (`ທຸລະກິດ ແລະ ລູກຄ້າ`)
1. Customers
2. Prospects
3. Sales Opportunities / Deals
4. Customer Activities
5. Quotations
6. Sales Orders
7. Invoices & Payments
8. Optional POS (disabled by default via system configuration)

### Group 05 — Fly Ash Business (`ທຸລະກິດຂີ້ເທົ່າລອຍ`)
1. Fly Ash Receiving (`ash_receipts`)
2. Product Grade & Quality Records (`ash_grades`, `quality_tests`)
3. Stock Management (silo/yard stock levels)
4. Weighbridge Records (`weighbridge_records`)
5. Gross, Tare & Net Weight Calculation (`DECIMAL` precision)
6. Dispatch Planning (`dispatches`)
7. Delivery Notes (`delivery_notes`)
8. Transportation & Fleet Linking
9. Customer Contracts
10. Sales Volume Reports
11. Revenue & Cost Analysis
12. Site Safety & Operational Incident Reporting

### Group 06 — Procurement & Inventory (`ຈັດຊື້ ແລະ ສາງສິນຄ້າ`)
1. Product Master
2. Suppliers
3. Purchase Requests (PR)
4. Supplier Quotations
5. Quotation Comparison
6. Purchase Orders (PO)
7. Goods Receiving (GRN)
8. Inventory Movements
9. Warehouse Transfer
10. Stock Adjustment
11. Stock Count
12. Reorder Alerts

### Group 07 — Assets & Fleet (`ຊັບສິນ ແລະ ຍານພາຫະນະ`)
1. Fixed Assets
2. Asset Categories
3. Asset Assignment
4. QR Code Asset Identification
5. Asset Transfer
6. Asset Maintenance
7. Depreciation
8. Asset Disposal
9. Vehicle Management
10. Vehicle Booking
11. Driver Assignment
12. Fuel Records
13. Mileage Logs
14. Vehicle Maintenance
15. Insurance & Registration Expiration Alerts

### Group 08 — Planning & Projects (`ແຜນການ ແລະ ໂຄງການ`)
1. Annual Business Plans
2. Projects & Project Members
3. Project Budgets
4. Milestones
5. Tasks & Dependencies
6. Kanban Board
7. Gantt Chart
8. Project Expenses
9. Risk Register
10. Progress Reports

### Group 09 — E-Document (`ເອກະສານອີເລັກໂທຣນິກ`)
1. Incoming Letters
2. Outgoing Letters
3. Internal Documents
4. Document Routing
5. Document Approval
6. Contracts
7. Document Repository
8. Document Version History
9. Document Access Classification (Public, Internal, Restricted, Confidential)
10. Meeting Room Booking
11. Meeting Minutes
12. Corporate Policies
13. Internal Electronic Approval Records

### Group 10 — Internal Audit (`ກວດສອບພາຍໃນ`)
1. Audit Plans
2. Audit Engagements
3. Audit Findings
4. Risk Assessment
5. Corrective Actions (CAPA)
6. Evidence Management
7. Follow-up Tracking
8. Audit Reports
9. Business Audit Trails (read-only cross-module visibility)

### Group 11 — Collaboration (`ການສື່ສານ ແລະ ຮ່ວມມື`)
1. Private Chat
2. Department Group Chat
3. Workplace Channels
4. Announcements
5. Calendar
6. Internal Notifications
7. Web Push Notifications (with feature detection & fallback)
8. AI Translation (Lao ↔ English)
9. IT Helpdesk

### Group 12 — Reporting (`ລາຍງານ`)
1. Executive Reports
2. Department Reports
3. Office Location Reports
4. HR Reports
5. Attendance Reports
6. Finance Reports
7. Procurement Reports
8. Fly Ash Reports
9. Project Reports
10. Asset & Fleet Reports
11. Custom Report Builder (permission-scoped)

### Group 13 — System Administration (`ຄຸ້ມຄອງລະບົບ`)
1. Organization Settings
2. Office Locations
3. User Management
4. Role Management
5. Permission Management
6. Approval Configurations
7. System Settings (including feature flags e.g. POS disabled by default)
8. ZKTeco Devices
9. Integration APIs
10. Security Center
11. Audit Logs
12. Backup & Restore
13. System Monitoring

---

## 4. Universal Module Page Standard

Every operational module must implement all 12 standard capabilities:
1. Server-side paginated, searchable, sortable, filterable list view.
2. Accessible Create page or modal with Zod + React Hook Form validation.
3. Edit view with optimistic locking (`version`) and field-level validation.
4. Detail page displaying related records and cross-module links.
5. Approval status & workflow progression indicator (where applicable).
6. Activity history and immutable audit timeline.
7. Private file attachments with validated upload and short-lived authorized download URLs.
8. Role-scoped reports with summary metrics, charts, and drill-down tables.
9. Authorized PDF (Lao-font compatible), Excel, and CSV export.
10. Complete Loading, Empty, Error, and Unauthorized (`403`) states.
11. Responsive Desktop, Tablet, and Mobile layouts (WCAG 2.2 AA).
12. Permission-aware buttons and navigation (zero dead buttons).

---

## 5. UX/UI, SweetAlert2, ZKTeco, AI, PWA & Reporting Policies

- **Brand Palette:** Primary `#123B78`, Secondary `#2563EB`, Dark Navy `#0F172A`, Surface `#F1F5F9`, Success `#059669`, Warning `#D97706`, Danger `#DC2626`.
- **Typography:** `Noto Sans Lao` (Lao default with proper line-height) + `Inter` (Latin) + `JetBrains Mono` (tabular IDs/amounts).
- **Shell:** Collapsible grouped sidebar, top bar with breadcrumbs, `Ctrl+K` global search, office/department scope selector, notification center, user profile menu, quick actions, Light/Dark mode, mobile bottom navigation.
- **SweetAlert2 Action Policy:** Mandatory reusable `alertService` (`confirmCreate`, `confirmUpdate`, `confirmDelete`, `confirmSubmit`, `confirmApprove`, `confirmReject`, `confirmCancel`, `confirmRestore`, `confirmExport`, `showSuccess`, `showError`, `showWarning`, `showLoading`, `showValidationError`). Mandatory reason for rejection, cancellation, corrections, and privileged overrides. Idempotency keys for critical mutations.
- **ZKTeco K50 (`LHSE-FSCAN.008`):** Separate local office attendance agent communicating outbound over HTTPS to central server; LAN pull, verified ADMS push, and USB/Excel import adapters; never expose device ports to public internet; never upload fingerprint templates; unknown employee IDs enter reconciliation queue.
- **AI Assistant:** Server-side Gemini only; RBAC pre-filtering before retrieval; untrusted document isolation against prompt injection; no payroll/biometrics/confidential PII sent without approved policy; zero autonomous approvals/mutations; requires human confirmation.
- **PWA:** Installable manifest, icons, service worker, offline shell, clear user cache on logout, never cache confidential API/payroll responses in shared caches.

---

## 6. Phased Delivery Plan

| Phase | Scope | Gate |
| :--- | :--- | :--- |
| **Phase 0** | Requirement Analysis, Architecture, Schema, RBAC/SoD, Workflows, Security & Blueprint Portal | **Current — WAITING_FOR_USER_APPROVAL** |
| **Phase 1** | Core Platform Foundation: Cloud SQL/PostgreSQL + Prisma Setup, Auth & Sessions, RBAC/SoD Middleware, Audit Logging, Organization/Office/Department Master, AlertService & App Shell | Pending Approval |
| **Phase 2** | Central Workflow Engine, Approval Center, HR Core (Employees, Positions, Historical Assignments, Org Chart) | Planned |
| **Phase 3** | Attendance, Shifts, GPS Geofence, ZKTeco K50 Local Agent & Reconciliation, Leave, Overtime, Performance & Payroll | Planned |
| **Phase 4** | Accounting & Finance (CoA, Double-Entry GL, Journals, Reversals, AP/AR, Budgets, Payment/Advance Requests, Reconciliation) | Planned |
| **Phase 5** | Fly Ash Business (Receiving, Grades/Quality, Weighbridge Gross/Tare/Net, Dispatches, Delivery Notes, Safety Incidents) & Business/CRM | Planned |
| **Phase 6** | Procurement & Inventory + Assets & Fleet (PR/PO/GRN, Stock Movements, Fixed Assets QR, Vehicles, Fuel/Mileage) | Planned |
| **Phase 7** | Planning & Projects (Kanban/Gantt/Risks), E-Document (Letters, Versioning, Classification, Meetings), Internal Audit | Planned |
| **Phase 8** | Collaboration, AI Assistant (Gemini), Enterprise Reporting & Exports (Lao PDF/Excel/CSV), PWA Hardening & Security Verification | Planned |
