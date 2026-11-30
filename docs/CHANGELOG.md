# LHSE Smart E-Office — Changelog

All notable changes to **ລະບົບ LHSE Smart E-Office ຄົບວົງຈອນ** are documented in this file by development phase.

---

## [0.1.1] — Phase 0 Revision: Base Schema, SweetAlert2 & Monorepo Blueprint (`WAITING_FOR_USER_APPROVAL`)

### Updated
- `docs/DATABASE_SCHEMA.md`, `src/phase0/blueprintData.ts`, `src/components/phase0/SchemaSection.tsx`: Standardized the mandatory 10-column base schema contract (`id UUID PRIMARY KEY`, `organization_id UUID`, `office_id UUID`, `department_id UUID`, `created_by UUID`, `updated_by UUID`, `status VARCHAR(30)`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`, `version INTEGER`) across operational and scoped tables.
- `docs/WORKFLOW_RULES.md`, `src/phase0/workflowEngine.ts`, `src/components/phase0/WorkflowSection.tsx`: Codified the canonical Lao SweetAlert2 `confirmDelete` implementation contract (`focusCancel: true`, `showLoaderOnConfirm: true`, `#DC2626`, `preConfirm` backend validation, post-confirm success timer `1600ms`).
- `docs/ARCHITECTURE.md`, `src/phase0/blueprintData.ts`, `src/components/phase0/SecuritySection.tsx`: Updated target repository architecture to the canonical `lhse-smart-e-office/` monorepo layout (`apps/web`, `apps/api`, `packages`, `database`, `infrastructure`, `tests`, `docs`).
- `docs/PHASE_STATUS.md`, `src/phase0/blueprintData.ts`, `src/components/phase0/OverviewSection.tsx`: Registered the 16-item Enterprise Production Go-Live Acceptance Gate (including Independent Security Review & Penetration Test, 5-department UAT sign-off, cross-browser matrix, Load/Backup drills, and User/Admin Manuals), honestly tracked as `PENDING` during Phase 0.
- `src/phase0/architectureRules.test.ts`, `docs/TEST_REPORT.md`: Expanded Phase 0 unit test suite to 10/10 checks verifying all updated contracts.

---

## [0.1.0] — Phase 0: Requirement Analysis & Architecture (`WAITING_FOR_USER_APPROVAL`)

### Added
- **Governance & Architecture Documentation (`/docs/`):**
  - `docs/MASTER_REQUIREMENTS.md` — Organization profile (LHSE Enterprise, 5 departments, 2 offices), 13 module groups, Universal Module Page Standard, UX/UI, SweetAlert2, ZKTeco K50, AI, PWA, Reporting, and Phase 0–8 roadmap.
  - `docs/ARCHITECTURE.md` — Modular monolith architecture, target directory layout, module boundary rules, AI Studio vs Production integration adapters, ZKTeco K50 local agent architecture, and deployment topology.
  - `docs/DATABASE_SCHEMA.md` — Normalized PostgreSQL + Prisma relational blueprint covering 15 domains (122 tables), UUID PKs, `DECIMAL(18,2)` monetary types, effective-dated employee assignment history, immutable ledger rules, and incremental migration batches.
  - `docs/PERMISSION_MATRIX.md` — Deny-by-default 8-dimension RBAC/ABAC policy model, 19 canonical permissions, 13 enterprise roles, and 6 mandatory Separation of Duties (SoD) invariants.
  - `docs/WORKFLOW_RULES.md` — Central workflow state machine (`Draft → Submitted → Under Review → Approved → Completed` + `Returned/Rejected/Cancelled/Expired`), configurable approval routing, immutable versioning, idempotency, and SweetAlert2 action policy.
  - `docs/SECURITY.md` — OWASP ASVS Level 2 baseline + Level 3 high-risk security architecture, ZKTeco biometric exclusion boundary, Gemini AI DLP/prompt-injection controls, and tamper-evident audit logging.
  - `docs/PHASE_STATUS.md` — Phase gate tracker, Phase 1 blockers/prerequisites, and Phase 0 UAT checklist.
  - `docs/TEST_REPORT.md` — Verified Phase 0 test results and honest `NOT RUN` scope disclosures for Phase 1+ suites.
  - `docs/CHANGELOG.md` — Initial phase-tracked changelog.
- **Executable Phase 0 Domain Rules & Unit Tests (`/src/phase0/`):**
  - `src/phase0/blueprintData.ts` — Structured Phase 0 organization, 13 module groups, 15 database domains, security controls, and UAT checklist metadata.
  - `src/phase0/policyEngine.ts` — Pure RBAC/ABAC + Separation of Duties evaluator used to verify security invariants.
  - `src/phase0/workflowEngine.ts` — Pure Central Workflow Engine state transition & reason validator.
  - `src/phase0/architectureRules.test.ts` — Automated `node:test` unit test suite for RBAC/SoD, workflow state transitions, and blueprint integrity.
- **Phase 0 Interactive Architecture & Blueprint Console (`/src/`):**
  - Bilingual (Lao default / English secondary) enterprise shell with Light/Dark mode, collapsible sidebar, `Ctrl+K` global blueprint search, 13-group module catalog, 15-domain schema inspector, interactive RBAC/SoD simulator, interactive workflow transition validator, live raw Markdown documentation viewer, and interactive Phase 0 UAT review checklist.
- **Metadata & Typography:**
  - Updated `/metadata.json` and `/index.html` with LHSE Smart E-Office branding and `Noto Sans Lao`, `Inter`, and `JetBrains Mono` typography.

### Not Implemented (Deferred by Phase Rule)
- Phase 1+ backend Express server, PostgreSQL/Prisma migrations, user authentication/MFA, CRUD APIs, SweetAlert2 runtime mutations, ZKTeco agent, Gemini AI proxy, and operational dashboards.
