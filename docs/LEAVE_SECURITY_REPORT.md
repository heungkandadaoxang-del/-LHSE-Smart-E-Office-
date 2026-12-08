# LHSE Smart E-Office Enterprise V4.2 — Leave Management Security & Privacy Report

**Scope**: Leave Management V4.2 (`leaveComplianceEngine.ts`, `leaveRepository.ts`, `leaveRoutes.ts`, `migrations/0007_v42_leave_compliance.sql`, `HrmLeaveOtPage.tsx` & sub-tabs)

---

## 1. Security Controls Implemented & Verified

| Control Area | Safeguard Implemented | Verification Evidence |
| :--- | :--- | :--- |
| **Authentication & Session MFA** | All `/api/hrm/leave/v42/*` endpoints sit behind `hrmRouter`'s mandatory Firebase ID Token verification, revocation check, and session-bound TOTP MFA (`requireAuth`, `requireMfa`, `requireFeatureGate`) | Verified in `src/routes/hrmRoutes.ts` & `src/routes/leaveRoutes.ts` |
| **RBAC / ABAC & Cross-Department Isolation** | `canReadHrmOperationalRecord` and `canPerformLeaveApprovalAction` strictly restrict employees to own records and Department Heads to their assigned `departmentId`, preventing unauthorized cross-department access | Unit Tests **TC-32**, **TC-33** (`PASS`) |
| **Separation of Duties (SoD)** | Blocks self-approval on leave requests (`DENY_SOD_SELF_APPROVAL`) and manual balance adjustments; blocks `INTERNAL_AUDITOR` from all operational writes (`DENY_SOD_AUDITOR_READ_ONLY`); blocks `SUPER_ADMIN` from approving operational leave (`DENY_IT_ADMIN_APPROVAL`) | Unit Tests **TC-31**, **TC-33** (`PASS`) |
| **Medical Data Confidentiality** | Medical leave reasons (`SICK_LEAVE`, `MATERNITY_LEAVE`, `MISCARRIAGE_LEAVE`, `OCCUPATIONAL_INJURY_LEAVE`) and confidential medical certificates are restricted strictly to the employee owner and authorized HR personnel. `SUPER_ADMIN`, Finance, and peer employees receive redacted placeholders (`[REDACTED]`) | Unit Test **TC-34** (`PASS`) |
| **Sanitized Notifications** | `sanitizeLeaveNotificationMessage` strips medical leave subtypes and sensitive diagnosis details before writing to `notification_outbox` | Unit Test **TC-35** (`PASS`) |
| **Safe Attachment Uploads** | Enforces 10 MB upload limit, strict MIME allowlist (PDF/JPEG/PNG/WEBP/DOCX), filename path-traversal rejection, binary magic-byte header verification, and SHA-256 content hashing | Unit Test **TC-36** (`PASS`) |
| **Spreadsheet Export Safety** | `sanitizeLeaveExportCell` prefixes leading `=`, `+`, `-`, `@`, tab, and carriage-return characters with `'` across all ExcelJS `.xlsx` and CSV exports | Unit Test **TC-37** (`PASS`) |
| **Append-Only Ledger & Audit Trail** | Every create, edit, withdraw, approve, reject, return, cancel, policy verification, schedule update, attachment upload, and adjustment emits an entry in `audit_logs`, while `leave_balance_ledger` is protected by a PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger | SQL in `migrations/0007_v42_leave_compliance.sql`; Static Scan `0` CRITICAL |
| **Static Security Scan** | `npm run security:scan` scanned **133** source/migration/script files | `PASS` — **0 CRITICAL findings**, 1 WARNING (`MISSING_PACKAGE_LOCK_JSON`) |

---

## 2. External Infrastructure Items Remaining `BLOCKED` / `NOT TESTED`

- **Live Database Trigger Execution**: `migrations/0007_v42_leave_compliance.sql` must be executed by an authorized DBA (`ai_studio_admin`) on staging/production PostgreSQL.
- **Private GCS Bucket & Antivirus Engine**: Production medical certificate binary storage (`GCS_VAULT_BUCKET`) and enforced ClamAV / Cloud Malware Scanner remain `NOT CONFIGURED` in this container.
- **SMTP Email Delivery**: Leave notifications are persisted to `notification_outbox`; real SMTP transport requires production SMTP credentials.
- **Independent Penetration Test**: External third-party security assessment has not yet been executed.
