import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export interface OrganizationTaxPayrollConfig {
  vatRatePercent: number;
  ssoEmployeePercent: number;
  ssoEmployerPercent: number;
  payrollCutoffDay: number;
  dateFormat: string;
  workingHoursPerDay: number;
  pitBracketsLak: Array<{ upToLak: number | null; ratePercent: number }>;
}

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  defaultLanguage: varchar('default_language', { length: 10 }).notNull().default('lo'),
  secondaryLanguage: varchar('secondary_language', { length: 10 }).notNull().default('en'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Vientiane'),
  currency: varchar('currency', { length: 10 }).notNull().default('LAK'),
  targetHeadcount: integer('target_headcount').notNull().default(103),
  taxConfigJson: jsonb('tax_config_json').$type<OrganizationTaxPayrollConfig>().notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const offices = pgTable('offices', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  provinceLo: text('province_lo').notNull(),
  provinceEn: text('province_en').notNull(),
  addressLo: text('address_lo').notNull().default(''),
  addressEn: text('address_en').notNull().default(''),
  roleSummaryLo: text('role_summary_lo').notNull().default(''),
  roleSummaryEn: text('role_summary_en').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const departments = pgTable('departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id'),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  focusLo: text('focus_lo').notNull().default(''),
  focusEn: text('focus_en').notNull().default(''),
  headcountTarget: integer('headcount_target').notNull().default(20),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  roleCode: varchar('role_code', { length: 40 }).notNull().default('EMPLOYEE'),
  mfaVerified: boolean('mfa_verified').notNull().default(false),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  // Legacy nullable column retained non-destructively; V2.2 stores AES-256-GCM envelope ciphertext in mfa_secret_encrypted
  mfaSecret: text('mfa_secret'),
  mfaState: varchar('mfa_state', { length: 30 }).notNull().default('NOT_ENROLLED'), // NOT_ENROLLED | PENDING_ENROLLMENT | ENROLLED | RESET_PENDING | DISABLED
  mfaSecretEncrypted: text('mfa_secret_encrypted'),
  mfaPendingSecretEncrypted: text('mfa_pending_secret_encrypted'),
  mfaLastAcceptedStep: integer('mfa_last_accepted_step'),
  mfaRecoveryCodeHash: text('mfa_recovery_code_hash'),
  mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
  sessionsRevokedBefore: timestamp('sessions_revoked_before', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  firebaseUid: text('firebase_uid').notNull(),
  tokenAuthTime: integer('token_auth_time').notNull(),
  loginEventId: varchar('login_event_id', { length: 64 }),
  bindingTokenHash: varchar('binding_token_hash', { length: 128 }),
  deviceLabel: text('device_label').notNull().default('Web Browser'),
  ipAddress: varchar('ip_address', { length: 64 }).notNull().default(''),
  userAgent: text('user_agent').notNull().default(''),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).defaultNow().notNull(),
  mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
  mfaMethod: varchar('mfa_method', { length: 30 }).notNull().default('NONE'),
  stepUpVerifiedAt: timestamp('step_up_verified_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revocationReason: varchar('revocation_reason', { length: 80 }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // ACTIVE | REVOKED | EXPIRED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const securityRateLimits = pgTable('security_rate_limits', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  bucketKey: varchar('bucket_key', { length: 180 }).notNull().unique(),
  scopeType: varchar('scope_type', { length: 30 }).notNull().default('MFA_ACCOUNT'),
  failedCount: integer('failed_count').notNull().default(0),
  windowStartedAt: timestamp('window_started_at', { withTimezone: true }).defaultNow().notNull(),
  cooldownUntil: timestamp('cooldown_until', { withTimezone: true }),
  escalationLevel: integer('escalation_level').notNull().default(0),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const securityEvents = pgTable('security_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  actorUserId: uuid('actor_user_id'),
  actorEmail: text('actor_email').notNull().default(''),
  eventType: varchar('event_type', { length: 60 }).notNull(),
  severity: varchar('severity', { length: 20 }).notNull().default('INFO'), // INFO | WARNING | HIGH | CRITICAL
  correlationId: varchar('correlation_id', { length: 64 }).notNull().default(''),
  ipAddress: varchar('ip_address', { length: 64 }).notNull().default(''),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const employees = pgTable('employees', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeCode: varchar('employee_code', { length: 30 }).notNull().unique(),
  fullNameLo: text('full_name_lo').notNull(),
  fullNameEn: text('full_name_en').notNull(),
  email: text('email').notNull(),
  phone: varchar('phone', { length: 40 }).notNull().default(''),
  positionLo: text('position_lo').notNull(),
  positionEn: text('position_en').notNull(),
  employmentType: varchar('employment_type', { length: 30 }).notNull().default('FULL_TIME'),
  reportingManagerId: uuid('reporting_manager_id'),
  hireDate: varchar('hire_date', { length: 20 }).notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const employeeAssignments = pgTable('employee_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  positionLo: text('position_lo').notNull(),
  positionEn: text('position_en').notNull(),
  reportingManagerId: uuid('reporting_manager_id'),
  changeType: varchar('change_type', { length: 40 }).notNull().default('HIRE'),
  effectiveDate: varchar('effective_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }),
  reason: text('reason').notNull().default(''),
  isCurrent: boolean('is_current').notNull().default(true),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const workflowRequests = pgTable('workflow_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  requestCode: varchar('request_code', { length: 40 }).notNull().unique(),
  moduleCode: varchar('module_code', { length: 40 }).notNull(),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  description: text('description').notNull().default(''),
  amountLak: numeric('amount_lak', { precision: 18, scale: 2 }),
  requesterUserId: uuid('requester_user_id').references(() => users.id),
  requesterName: text('requester_name').notNull(),
  currentApproverRole: varchar('current_approver_role', { length: 40 }).notNull().default('DEPT_MANAGER'),
  lastActionReason: text('last_action_reason'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  actorUserId: uuid('actor_user_id'),
  actorEmail: text('actor_email').notNull(),
  actorRole: varchar('actor_role', { length: 40 }).notNull(),
  module: varchar('module', { length: 40 }).notNull(),
  action: varchar('action', { length: 60 }).notNull(),
  entityType: varchar('entity_type', { length: 60 }).notNull(),
  entityId: text('entity_id').notNull(),
  summaryLo: text('summary_lo').notNull(),
  summaryEn: text('summary_en').notNull(),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const approvalActions = pgTable('approval_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  workflowRequestId: uuid('workflow_request_id')
    .references(() => workflowRequests.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: uuid('actor_user_id').references(() => users.id),
  actorEmail: text('actor_email').notNull(),
  actorRole: varchar('actor_role', { length: 40 }).notNull(),
  action: varchar('action', { length: 40 }).notNull(),
  fromStatus: varchar('from_status', { length: 30 }).notNull(),
  toStatus: varchar('to_status', { length: 30 }).notNull(),
  comment: text('comment').notNull().default(''),
  idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull().unique(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export interface MeetingActionItemJson {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  done: boolean;
}

export const correspondenceRecords = pgTable('correspondence_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  documentNo: varchar('document_no', { length: 40 }).notNull().unique(),
  direction: varchar('direction', { length: 20 }).notNull(), // INCOMING | OUTGOING
  subjectLo: text('subject_lo').notNull(),
  subjectEn: text('subject_en').notNull(),
  senderOrg: text('sender_org').notNull(),
  recipientOrg: text('recipient_org').notNull(),
  referenceNo: varchar('reference_no', { length: 80 }).notNull().default(''),
  priority: varchar('priority', { length: 20 }).notNull().default('NORMAL'),
  documentDate: varchar('document_date', { length: 20 }).notNull(),
  dueDate: varchar('due_date', { length: 20 }),
  assignedToName: text('assigned_to_name').notNull().default(''),
  summary: text('summary').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('REGISTERED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const vaultDocuments = pgTable('vault_documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  docCode: varchar('doc_code', { length: 40 }).notNull().unique(),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  category: varchar('category', { length: 30 }).notNull().default('POLICY'),
  classification: varchar('classification', { length: 20 }).notNull().default('INTERNAL'),
  fileName: text('file_name').notNull(),
  mimeType: varchar('mime_type', { length: 120 }).notNull().default('application/pdf'),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  sha256Checksum: varchar('sha256_checksum', { length: 64 }).notNull(),
  storageProvider: varchar('storage_provider', { length: 40 }).notNull().default('METADATA_ONLY'),
  storageObjectKey: text('storage_object_key'),
  scanStatus: varchar('scan_status', { length: 40 }).notNull().default('EXTERNAL_AV_BLOCKED'),
  quarantineReason: text('quarantine_reason'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  currentVersionNumber: integer('current_version_number').notNull().default(1),
  description: text('description').notNull().default(''),
  retentionUntil: varchar('retention_until', { length: 20 }),
  ownerUserId: uuid('owner_user_id').references(() => users.id),
  ownerName: text('owner_name').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // ACTIVE | QUARANTINED | ARCHIVED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const vaultDocumentVersions = pgTable('vault_document_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  documentId: uuid('document_id')
    .references(() => vaultDocuments.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').notNull().default(1),
  fileName: text('file_name').notNull(),
  detectedMimeType: varchar('detected_mime_type', { length: 120 }).notNull(),
  claimedMimeType: varchar('claimed_mime_type', { length: 120 }).notNull().default(''),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  sha256Checksum: varchar('sha256_checksum', { length: 64 }).notNull(),
  storageProvider: varchar('storage_provider', { length: 40 }).notNull().default('LOCAL_PRIVATE_ENCRYPTED'),
  storageObjectKey: text('storage_object_key').notNull(),
  storageGeneration: varchar('storage_generation', { length: 80 }),
  scanStatus: varchar('scan_status', { length: 40 }).notNull().default('QUARANTINED'),
  scannerEngine: varchar('scanner_engine', { length: 40 }).notNull().default('NONE_UNPROVISIONED'),
  scannedAt: timestamp('scanned_at', { withTimezone: true }),
  scannerEvidenceJson: jsonb('scanner_evidence_json').$type<Record<string, unknown>>(),
  scanNotes: text('scan_notes').notNull().default(''),
  uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const vaultDocumentAccessLogs = pgTable('vault_document_access_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  documentId: uuid('document_id')
    .references(() => vaultDocuments.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').notNull().default(1),
  actorUserId: uuid('actor_user_id'),
  actorEmail: text('actor_email').notNull(),
  actorRole: varchar('actor_role', { length: 40 }).notNull(),
  action: varchar('action', { length: 40 }).notNull(), // UPLOAD | PREVIEW | DOWNLOAD | DOWNLOAD_DENIED | QUARANTINE | RELEASE_QUARANTINE | ARCHIVE | CLASSIFICATION_CHANGE
  ipAddress: varchar('ip_address', { length: 64 }).notNull().default(''),
  correlationId: varchar('correlation_id', { length: 64 }).notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const meetings = pgTable('meetings', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  meetingCode: varchar('meeting_code', { length: 40 }).notNull().unique(),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  meetingType: varchar('meeting_type', { length: 30 }).notNull().default('DEPARTMENT'),
  scheduledStart: varchar('scheduled_start', { length: 40 }).notNull(),
  scheduledEnd: varchar('scheduled_end', { length: 40 }).notNull(),
  location: text('location').notNull(),
  meetingUrl: text('meeting_url').notNull().default(''),
  chairpersonName: text('chairperson_name').notNull(),
  attendeesText: text('attendees_text').notNull().default(''),
  agenda: text('agenda').notNull().default(''),
  minutes: text('minutes').notNull().default(''),
  actionItemsJson: jsonb('action_items_json').$type<MeetingActionItemJson[]>().notNull(),
  organizerUserId: uuid('organizer_user_id').references(() => users.id),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SCHEDULED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  recipientUserId: uuid('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  category: varchar('category', { length: 30 }).notNull().default('SYSTEM'),
  severity: varchar('severity', { length: 20 }).notNull().default('INFO'),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  messageLo: text('message_lo').notNull(),
  messageEn: text('message_en').notNull(),
  targetRoute: varchar('target_route', { length: 60 }).notNull().default('dashboard'),
  entityType: varchar('entity_type', { length: 60 }),
  entityId: text('entity_id'),
  isRead: boolean('is_read').notNull().default(false),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const organizationsRelations = relations(organizations, ({ many }) => ({
  offices: many(offices),
  departments: many(departments),
  users: many(users),
  userSessions: many(userSessions),
  securityRateLimits: many(securityRateLimits),
  securityEvents: many(securityEvents),
  employees: many(employees),
  workflowRequests: many(workflowRequests),
  approvalActions: many(approvalActions),
  auditLogs: many(auditLogs),
  correspondenceRecords: many(correspondenceRecords),
  vaultDocuments: many(vaultDocuments),
  vaultDocumentVersions: many(vaultDocumentVersions),
  vaultDocumentAccessLogs: many(vaultDocumentAccessLogs),
  meetings: many(meetings),
  notifications: many(notifications),
}));

export const officesRelations = relations(offices, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [offices.organizationId],
    references: [organizations.id],
  }),
  employees: many(employees),
  assignments: many(employeeAssignments),
}));

export const departmentsRelations = relations(departments, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [departments.organizationId],
    references: [organizations.id],
  }),
  primaryOffice: one(offices, {
    fields: [departments.officeId],
    references: [offices.id],
  }),
  employees: many(employees),
  assignments: many(employeeAssignments),
}));

export const employeesRelations = relations(employees, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [employees.organizationId],
    references: [organizations.id],
  }),
  office: one(offices, {
    fields: [employees.officeId],
    references: [offices.id],
  }),
  department: one(departments, {
    fields: [employees.departmentId],
    references: [departments.id],
  }),
  assignments: many(employeeAssignments),
}));

export const employeeAssignmentsRelations = relations(employeeAssignments, ({ one }) => ({
  employee: one(employees, {
    fields: [employeeAssignments.employeeId],
    references: [employees.id],
  }),
  office: one(offices, {
    fields: [employeeAssignments.officeId],
    references: [offices.id],
  }),
  department: one(departments, {
    fields: [employeeAssignments.departmentId],
    references: [departments.id],
  }),
}));

export const approvalActionsRelations = relations(approvalActions, ({ one }) => ({
  workflowRequest: one(workflowRequests, {
    fields: [approvalActions.workflowRequestId],
    references: [workflowRequests.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  recipient: one(users, {
    fields: [notifications.recipientUserId],
    references: [users.id],
  }),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const vaultDocumentVersionsRelations = relations(vaultDocumentVersions, ({ one }) => ({
  document: one(vaultDocuments, {
    fields: [vaultDocumentVersions.documentId],
    references: [vaultDocuments.id],
  }),
}));

export const vaultDocumentAccessLogsRelations = relations(vaultDocumentAccessLogs, ({ one }) => ({
  document: one(vaultDocuments, {
    fields: [vaultDocumentAccessLogs.documentId],
    references: [vaultDocuments.id],
  }),
}));

// ============================================================================
// V3.0 PART A — AUDIT INTEGRITY CHECKPOINTS (EXTERNAL HMAC VERIFICATION)
// ============================================================================

export const auditIntegrityCheckpoints = pgTable('audit_integrity_checkpoints', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  latestAuditId: uuid('latest_audit_id'),
  latestChainHash: varchar('latest_chain_hash', { length: 128 }).notNull(),
  chainedCount: integer('chained_count').notNull().default(0),
  signature: varchar('signature', { length: 128 }).notNull(),
  keyVersion: varchar('key_version', { length: 80 }).notNull(),
  backupVerificationRef: text('backup_verification_ref').notNull().default(''),
  capturedAt: timestamp('captured_at', { withTimezone: true }).defaultNow().notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('VERIFIED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// ============================================================================
// V3.0 PART B — PHASE 3 HRM, ATTENDANCE, ZKTECO K50 & PAYROLL (32 TABLES)
// ============================================================================

// 1. positions
export const positions = pgTable('positions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  gradeLevel: varchar('grade_level', { length: 30 }).notNull().default('G1'),
  reportsToPositionId: uuid('reports_to_position_id'),
  headcountBudget: integer('headcount_budget').notNull().default(1),
  description: text('description').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 2. employment_contracts
export const employmentContracts = pgTable('employment_contracts', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  positionId: uuid('position_id').references(() => positions.id),
  contractNo: varchar('contract_no', { length: 50 }).notNull().unique(),
  contractType: varchar('contract_type', { length: 30 }).notNull().default('PERMANENT'), // PERMANENT | FIXED_TERM | PROBATION | CONSULTANT
  startDate: varchar('start_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }),
  probationEndDate: varchar('probation_end_date', { length: 20 }),
  baseSalaryLak: numeric('base_salary_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  vaultDocumentId: uuid('vault_document_id').references(() => vaultDocuments.id),
  notes: text('notes').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // DRAFT | ACTIVE | EXPIRING_SOON | EXPIRED | TERMINATED | RENEWED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 3. employee_private_profiles (Strictly field-level restricted; IT Admin blocked)
export const employeePrivateProfiles = pgTable('employee_private_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  dateOfBirth: varchar('date_of_birth', { length: 20 }),
  gender: varchar('gender', { length: 20 }).notNull().default('UNSPECIFIED'),
  nationality: varchar('nationality', { length: 60 }).notNull().default('Lao'),
  nationalIdEncrypted: text('national_id_encrypted'),
  passportNoEncrypted: text('passport_no_encrypted'),
  socialSecurityNo: varchar('social_security_no', { length: 60 }).notNull().default(''),
  taxIdentificationNo: varchar('tax_identification_no', { length: 60 }).notNull().default(''),
  bankName: varchar('bank_name', { length: 120 }).notNull().default(''),
  bankAccountNoEncrypted: text('bank_account_no_encrypted'),
  bankAccountLast4: varchar('bank_account_last4', { length: 8 }).notNull().default(''),
  residentialAddress: text('residential_address').notNull().default(''),
  emergencyContactName: text('emergency_contact_name').notNull().default(''),
  emergencyContactRelation: varchar('emergency_contact_relation', { length: 60 }).notNull().default(''),
  emergencyContactPhone: varchar('emergency_contact_phone', { length: 40 }).notNull().default(''),
  educationSummary: text('education_summary').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 4. attendance_devices (ZKTeco K50 office-local hardware devices)
export const attendanceDevices = pgTable('attendance_devices', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id').references(() => departments.id),
  deviceCode: varchar('device_code', { length: 40 }).notNull().unique(),
  deviceName: text('device_name').notNull(),
  model: varchar('model', { length: 60 }).notNull().default('ZKTeco K50'),
  serialNumber: varchar('serial_number', { length: 80 }).notNull().default(''),
  lanIpAddress: varchar('lan_ip_address', { length: 64 }).notNull().default(''),
  lanPort: integer('lan_port').notNull().default(4370),
  agentEndpointUrl: text('agent_endpoint_url').notNull().default(''),
  syncMode: varchar('sync_mode', { length: 30 }).notNull().default('LOCAL_AGENT_PUSH'), // LOCAL_AGENT_PUSH | MANUAL_BATCH_IMPORT
  connectivityStatus: varchar('connectivity_status', { length: 30 }).notNull().default('BLOCKED'), // CONNECTED | BLOCKED | FAILED | OFFLINE
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }),
  lastError: text('last_error').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 5. attendance_device_mappings (Maps ZKTeco device user PIN/enrollId -> LHSE employeeId)
export const attendanceDeviceMappings = pgTable('attendance_device_mappings', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id').references(() => departments.id),
  deviceId: uuid('device_id')
    .references(() => attendanceDevices.id, { onDelete: 'cascade' })
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  deviceUserPin: varchar('device_user_pin', { length: 60 }).notNull(),
  cardNumber: varchar('card_number', { length: 60 }).notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 6. attendance_import_batches
export const attendanceImportBatches = pgTable('attendance_import_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id').references(() => departments.id),
  deviceId: uuid('device_id').references(() => attendanceDevices.id),
  batchCode: varchar('batch_code', { length: 50 }).notNull().unique(),
  sourceType: varchar('source_type', { length: 40 }).notNull().default('ZKTECO_AGENT'), // ZKTECO_AGENT | CSV_UPLOAD | SYNTHETIC_TEST
  totalRows: integer('total_rows').notNull().default(0),
  importedRows: integer('imported_rows').notNull().default(0),
  duplicateRows: integer('duplicate_rows').notNull().default(0),
  unmappedRows: integer('unmapped_rows').notNull().default(0),
  errorRows: integer('error_rows').notNull().default(0),
  summaryJson: jsonb('summary_json').$type<Record<string, unknown>>(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('COMPLETED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 7. attendance_raw_events (Immutable raw punch logs — never overwritten; deduplicated by sourceEventUid)
export const attendanceRawEvents = pgTable('attendance_raw_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id').references(() => departments.id),
  deviceId: uuid('device_id').references(() => attendanceDevices.id),
  batchId: uuid('batch_id').references(() => attendanceImportBatches.id),
  employeeId: uuid('employee_id').references(() => employees.id),
  deviceUserPin: varchar('device_user_pin', { length: 60 }).notNull(),
  sourceEventUid: varchar('source_event_uid', { length: 160 }).notNull().unique(),
  punchTimestamp: timestamp('punch_timestamp', { withTimezone: true }).notNull(),
  punchType: varchar('punch_type', { length: 20 }).notNull().default('CHECK_IN'), // CHECK_IN | CHECK_OUT | BREAK_OUT | BREAK_IN | OT_IN | OT_OUT
  verifyMethod: varchar('verify_method', { length: 30 }).notNull().default('FINGERPRINT'), // FINGERPRINT | FACE | CARD | PIN | WEB_PORTAL
  rawPayloadJson: jsonb('raw_payload_json').$type<Record<string, unknown>>(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 8. shift_definitions
export const shiftDefinitions = pgTable('shift_definitions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  startTime: varchar('start_time', { length: 10 }).notNull(), // HH:mm in Asia/Vientiane
  endTime: varchar('end_time', { length: 10 }).notNull(), // HH:mm (may be < startTime for overnight)
  isOvernight: boolean('is_overnight').notNull().default(false),
  breakMinutes: integer('break_minutes').notNull().default(60),
  graceLateMinutes: integer('grace_late_minutes').notNull().default(15),
  graceEarlyLeaveMinutes: integer('grace_early_leave_minutes').notNull().default(10),
  standardWorkMinutes: integer('standard_work_minutes').notNull().default(480),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 9. shift_assignments
export const shiftAssignments = pgTable('shift_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  shiftId: uuid('shift_id')
    .references(() => shiftDefinitions.id)
    .notNull(),
  effectiveFrom: varchar('effective_from', { length: 20 }).notNull(),
  effectiveTo: varchar('effective_to', { length: 20 }),
  workDaysMask: varchar('work_days_mask', { length: 30 }).notNull().default('MON,TUE,WED,THU,FRI'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 10. attendance_daily_records
export const attendanceDailyRecords = pgTable('attendance_daily_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  shiftId: uuid('shift_id').references(() => shiftDefinitions.id),
  workDate: varchar('work_date', { length: 20 }).notNull(), // YYYY-MM-DD (Asia/Vientiane)
  firstCheckInAt: timestamp('first_check_in_at', { withTimezone: true }),
  lastCheckOutAt: timestamp('last_check_out_at', { withTimezone: true }),
  workedMinutes: integer('worked_minutes').notNull().default(0),
  lateMinutes: integer('late_minutes').notNull().default(0),
  earlyLeaveMinutes: integer('early_leave_minutes').notNull().default(0),
  overtimeMinutes: integer('overtime_minutes').notNull().default(0),
  attendanceState: varchar('attendance_state', { length: 30 }).notNull().default('PRESENT'), // PRESENT | LATE | EARLY_LEAVE | MISSING_CHECKOUT | ABSENT | ON_LEAVE | HOLIDAY | BUSINESS_TRIP
  sourceSummary: varchar('source_summary', { length: 60 }).notNull().default('ZKTECO'),
  isAdjusted: boolean('is_adjusted').notNull().default(false),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 11. attendance_adjustments (Auditable adjustments — raw events remain immutable)
export const attendanceAdjustments = pgTable('attendance_adjustments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  dailyRecordId: uuid('daily_record_id')
    .references(() => attendanceDailyRecords.id, { onDelete: 'cascade' })
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id)
    .notNull(),
  adjustedCheckInAt: timestamp('adjusted_check_in_at', { withTimezone: true }),
  adjustedCheckOutAt: timestamp('adjusted_check_out_at', { withTimezone: true }),
  adjustedState: varchar('adjusted_state', { length: 30 }).notNull(),
  reason: text('reason').notNull(),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('APPLIED'), // PENDING | APPLIED | REJECTED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 12. holiday_calendars
export const holidayCalendars = pgTable('holiday_calendars', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id'),
  holidayDate: varchar('holiday_date', { length: 20 }).notNull(),
  year: integer('year').notNull(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  isPaidHoliday: boolean('is_paid_holiday').notNull().default(true),
  isNational: boolean('is_national').notNull().default(true),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 13. leave_types
export const leaveTypes = pgTable('leave_types', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  isPaid: boolean('is_paid').notNull().default(true),
  requiresAttachment: boolean('requires_attachment').notNull().default(false),
  allowHalfDay: boolean('allow_half_day').notNull().default(true),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 14. leave_policies (Configurable effective-dated policies — NO hardcoded legal entitlements)
export const leavePolicies = pgTable('leave_policies', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  leaveTypeId: uuid('leave_type_id')
    .references(() => leaveTypes.id, { onDelete: 'cascade' })
    .notNull(),
  policyNameLo: text('policy_name_lo').notNull(),
  policyNameEn: text('policy_name_en').notNull(),
  effectiveFrom: varchar('effective_from', { length: 20 }).notNull(),
  effectiveTo: varchar('effective_to', { length: 20 }),
  annualEntitlementDays: numeric('annual_entitlement_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  accrualMethod: varchar('accrual_method', { length: 30 }).notNull().default('ANNUAL_UPFRONT'), // ANNUAL_UPFRONT | MONTHLY_ACCRUAL | PER_EVENT
  maxCarryForwardDays: numeric('max_carry_forward_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  minNoticeDays: integer('min_notice_days').notNull().default(0),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 15. leave_balances
export const leaveBalances = pgTable('leave_balances', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  leaveTypeId: uuid('leave_type_id')
    .references(() => leaveTypes.id)
    .notNull(),
  leaveYear: integer('leave_year').notNull(),
  entitledDays: numeric('entitled_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  carriedForwardDays: numeric('carried_forward_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  usedDays: numeric('used_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  pendingDays: numeric('pending_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  remainingDays: numeric('remaining_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 16. leave_requests
export const leaveRequests = pgTable('leave_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  requestCode: varchar('request_code', { length: 40 }).notNull().unique(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  requesterUserId: uuid('requester_user_id').references(() => users.id),
  leaveTypeId: uuid('leave_type_id')
    .references(() => leaveTypes.id)
    .notNull(),
  workflowRequestId: uuid('workflow_request_id').references(() => workflowRequests.id),
  startDate: varchar('start_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }).notNull(),
  totalDays: numeric('total_days', { precision: 6, scale: 2 }).notNull(),
  isHalfDay: boolean('is_half_day').notNull().default(false),
  reason: text('reason').notNull(),
  attachmentVaultDocId: uuid('attachment_vault_doc_id').references(() => vaultDocuments.id),
  decisionByUserId: uuid('decision_by_user_id').references(() => users.id),
  decisionReason: text('decision_reason'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'), // DRAFT | SUBMITTED | APPROVED | REJECTED | CANCELLED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 17. leave_transactions (Append-style ledger of leave accruals, usages, reversals, adjustments)
export const leaveTransactions = pgTable('leave_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  leaveTypeId: uuid('leave_type_id')
    .references(() => leaveTypes.id)
    .notNull(),
  leaveRequestId: uuid('leave_request_id').references(() => leaveRequests.id),
  leaveYear: integer('leave_year').notNull(),
  txType: varchar('tx_type', { length: 30 }).notNull(), // ACCRUAL | DEDUCTION | REVERSAL | CARRY_FORWARD | MANUAL_ADJUSTMENT
  deltaDays: numeric('delta_days', { precision: 6, scale: 2 }).notNull(),
  reason: text('reason').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('POSTED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 18. overtime_requests
export const overtimeRequests = pgTable('overtime_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  requestCode: varchar('request_code', { length: 40 }).notNull().unique(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  requesterUserId: uuid('requester_user_id').references(() => users.id),
  workflowRequestId: uuid('workflow_request_id').references(() => workflowRequests.id),
  workDate: varchar('work_date', { length: 20 }).notNull(),
  startTime: varchar('start_time', { length: 10 }).notNull(),
  endTime: varchar('end_time', { length: 10 }).notNull(),
  requestedHours: numeric('requested_hours', { precision: 6, scale: 2 }).notNull(),
  rateCategory: varchar('rate_category', { length: 40 }).notNull().default('WEEKDAY_OT'), // Configurable categories: WEEKDAY_OT | WEEKEND_OT | HOLIDAY_OT | NIGHT_OT
  rateMultiplier: numeric('rate_multiplier', { precision: 5, scale: 2 }).notNull().default('1.50'),
  reason: text('reason').notNull(),
  decisionByUserId: uuid('decision_by_user_id').references(() => users.id),
  decisionReason: text('decision_reason'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'), // SUBMITTED | APPROVED | VERIFIED | REJECTED | CANCELLED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 19. overtime_records (Verified & attendance-reconciled OT eligible for payroll)
export const overtimeRecords = pgTable('overtime_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  overtimeRequestId: uuid('overtime_request_id')
    .references(() => overtimeRequests.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  employeeId: uuid('employee_id')
    .references(() => employees.id)
    .notNull(),
  dailyRecordId: uuid('daily_record_id').references(() => attendanceDailyRecords.id),
  workDate: varchar('work_date', { length: 20 }).notNull(),
  approvedHours: numeric('approved_hours', { precision: 6, scale: 2 }).notNull(),
  actualAttendanceOtHours: numeric('actual_attendance_ot_hours', { precision: 6, scale: 2 }).notNull().default('0.00'),
  verifiedHours: numeric('verified_hours', { precision: 6, scale: 2 }).notNull(),
  rateCategory: varchar('rate_category', { length: 40 }).notNull(),
  rateMultiplier: numeric('rate_multiplier', { precision: 5, scale: 2 }).notNull(),
  verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('VERIFIED'), // VERIFIED | PAID_IN_PAYROLL | VOIDED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 20. salary_structures (Effective-dated employee compensation baseline)
export const salaryStructures = pgTable('salary_structures', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  effectiveFrom: varchar('effective_from', { length: 20 }).notNull(),
  effectiveTo: varchar('effective_to', { length: 20 }),
  baseSalaryLak: numeric('base_salary_lak', { precision: 18, scale: 2 }).notNull(),
  currency: varchar('currency', { length: 10 }).notNull().default('LAK'),
  payFrequency: varchar('pay_frequency', { length: 20 }).notNull().default('MONTHLY'),
  workingDaysPerMonth: integer('working_days_per_month').notNull().default(22),
  workingHoursPerDay: numeric('working_hours_per_day', { precision: 4, scale: 2 }).notNull().default('8.00'),
  ssoCapLak: numeric('sso_cap_lak', { precision: 18, scale: 2 }).notNull().default('4500000.00'),
  ssoEmployeeRatePercent: numeric('sso_employee_rate_percent', { precision: 5, scale: 2 }).notNull().default('5.50'),
  ssoEmployerRatePercent: numeric('sso_employer_rate_percent', { precision: 5, scale: 2 }).notNull().default('6.00'),
  isCurrent: boolean('is_current').notNull().default(true),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 21. salary_components (Configurable allowances, bonuses, deductions per salary structure)
export const salaryComponents = pgTable('salary_components', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  salaryStructureId: uuid('salary_structure_id')
    .references(() => salaryStructures.id, { onDelete: 'cascade' })
    .notNull(),
  componentCode: varchar('component_code', { length: 40 }).notNull(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  componentType: varchar('component_type', { length: 20 }).notNull(), // ALLOWANCE | BONUS | DEDUCTION
  amountLak: numeric('amount_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  isTaxable: boolean('is_taxable').notNull().default(true),
  isSsoEligible: boolean('is_sso_eligible').notNull().default(false),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 22. payroll_periods
export const payrollPeriods = pgTable('payroll_periods', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id'),
  periodCode: varchar('period_code', { length: 20 }).notNull().unique(), // e.g., 2026-11
  periodYear: integer('period_year').notNull(),
  periodMonth: integer('period_month').notNull(),
  startDate: varchar('start_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }).notNull(),
  cutoffDate: varchar('cutoff_date', { length: 20 }).notNull(),
  payDate: varchar('pay_date', { length: 20 }).notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('OPEN'), // OPEN | LOCKED | CLOSED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 23. payroll_runs (7-state lifecycle: DRAFT -> CALCULATED -> HR_REVIEWED -> FINANCE_REVIEWED -> APPROVED -> FINALIZED -> PAID)
export const payrollRuns = pgTable('payroll_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  payrollPeriodId: uuid('payroll_period_id')
    .references(() => payrollPeriods.id)
    .notNull(),
  runCode: varchar('run_code', { length: 40 }).notNull().unique(),
  idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull().unique(),
  employeeCount: integer('employee_count').notNull().default(0),
  totalGrossLak: numeric('total_gross_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  totalDeductionsLak: numeric('total_deductions_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  totalTaxLak: numeric('total_tax_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  totalSsoEmployeeLak: numeric('total_sso_employee_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  totalSsoEmployerLak: numeric('total_sso_employer_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  totalNetLak: numeric('total_net_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  taxPolicySnapshotJson: jsonb('tax_policy_snapshot_json').$type<Record<string, unknown>>(),
  createdByUserId: uuid('created_by_user_id').references(() => users.id),
  hrReviewedByUserId: uuid('hr_reviewed_by_user_id').references(() => users.id),
  hrReviewedAt: timestamp('hr_reviewed_at', { withTimezone: true }),
  financeReviewedByUserId: uuid('finance_reviewed_by_user_id').references(() => users.id),
  financeReviewedAt: timestamp('finance_reviewed_at', { withTimezone: true }),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  finalizedByUserId: uuid('finalized_by_user_id').references(() => users.id),
  finalizedAt: timestamp('finalized_at', { withTimezone: true }),
  paidByUserId: uuid('paid_by_user_id').references(() => users.id),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  financeJournalPayloadJson: jsonb('finance_journal_payload_json').$type<Record<string, unknown>>(),
  notes: text('notes').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 24. payroll_items (Per-employee payslip line inside a payroll run)
export const payrollItems = pgTable('payroll_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  payrollRunId: uuid('payroll_run_id')
    .references(() => payrollRuns.id, { onDelete: 'cascade' })
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id)
    .notNull(),
  payslipNo: varchar('payslip_no', { length: 50 }).notNull().unique(),
  baseSalaryLak: numeric('base_salary_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  allowancesLak: numeric('allowances_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  overtimeLak: numeric('overtime_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  bonusLak: numeric('bonus_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  grossPayLak: numeric('gross_pay_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  absenceDeductionLak: numeric('absence_deduction_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  otherDeductionsLak: numeric('other_deductions_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  ssoEmployeeLak: numeric('sso_employee_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  ssoEmployerLak: numeric('sso_employer_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  taxableIncomeLak: numeric('taxable_income_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  incomeTaxLak: numeric('income_tax_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  totalDeductionsLak: numeric('total_deductions_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  netPayLak: numeric('net_pay_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  workedDays: numeric('worked_days', { precision: 5, scale: 2 }).notNull().default('0.00'),
  unpaidLeaveDays: numeric('unpaid_leave_days', { precision: 5, scale: 2 }).notNull().default('0.00'),
  verifiedOtHours: numeric('verified_ot_hours', { precision: 6, scale: 2 }).notNull().default('0.00'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('CALCULATED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 25. payroll_item_details (Granular breakdown rows per payslip)
export const payrollItemDetails = pgTable('payroll_item_details', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  payrollItemId: uuid('payroll_item_id')
    .references(() => payrollItems.id, { onDelete: 'cascade' })
    .notNull(),
  lineCode: varchar('line_code', { length: 40 }).notNull(),
  labelLo: text('label_lo').notNull(),
  labelEn: text('label_en').notNull(),
  lineType: varchar('line_type', { length: 20 }).notNull(), // EARNING | DEDUCTION | TAX | SSO_EMPLOYEE | SSO_EMPLOYER
  amountLak: numeric('amount_lak', { precision: 18, scale: 2 }).notNull(),
  formulaNotes: text('formula_notes').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 26. payroll_adjustments (Auditable adjustment transactions for finalized/paid runs — never mutates finalized rows)
export const payrollAdjustments = pgTable('payroll_adjustments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  payrollRunId: uuid('payroll_run_id')
    .references(() => payrollRuns.id, { onDelete: 'cascade' })
    .notNull(),
  payrollItemId: uuid('payroll_item_id').references(() => payrollItems.id),
  employeeId: uuid('employee_id')
    .references(() => employees.id)
    .notNull(),
  adjustmentType: varchar('adjustment_type', { length: 30 }).notNull(), // RETRO_EARNING | RETRO_DEDUCTION | TAX_CORRECTION | BONUS_CORRECTION
  deltaAmountLak: numeric('delta_amount_lak', { precision: 18, scale: 2 }).notNull(),
  reason: text('reason').notNull(),
  appliedInPeriodId: uuid('applied_in_period_id').references(() => payrollPeriods.id),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 27. performance_cycles
export const performanceCycles = pgTable('performance_cycles', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id'),
  cycleCode: varchar('cycle_code', { length: 40 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  cycleYear: integer('cycle_year').notNull(),
  startDate: varchar('start_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }).notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('OPEN'), // DRAFT | OPEN | CLOSED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 28. performance_evaluations (Human-driven self -> supervisor -> HR review -> employee acknowledgement; no automated AI decisions)
export const performanceEvaluations = pgTable('performance_evaluations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  cycleId: uuid('cycle_id')
    .references(() => performanceCycles.id, { onDelete: 'cascade' })
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  evaluatorUserId: uuid('evaluator_user_id').references(() => users.id),
  kpiGoalsJson: jsonb('kpi_goals_json').$type<Array<{ title: string; weightPercent: number; selfScore: number; managerScore: number }>>().notNull(),
  selfScore: numeric('self_score', { precision: 5, scale: 2 }),
  supervisorScore: numeric('supervisor_score', { precision: 5, scale: 2 }),
  finalScore: numeric('final_score', { precision: 5, scale: 2 }),
  ratingBand: varchar('rating_band', { length: 30 }).notNull().default('PENDING'),
  selfAssessmentNotes: text('self_assessment_notes').notNull().default(''),
  supervisorComments: text('supervisor_comments').notNull().default(''),
  hrReviewComments: text('hr_review_comments').notNull().default(''),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SELF_ASSESSMENT'), // SELF_ASSESSMENT | SUPERVISOR_REVIEW | HR_REVIEW | ACKNOWLEDGED | COMPLETED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 29. training_programs
export const trainingPrograms = pgTable('training_programs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  programCode: varchar('program_code', { length: 40 }).notNull().unique(),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  provider: text('provider').notNull(),
  category: varchar('category', { length: 40 }).notNull().default('TECHNICAL'), // TECHNICAL | SAFETY | COMPLIANCE | LEADERSHIP | FINANCE
  startDate: varchar('start_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }).notNull(),
  durationHours: numeric('duration_hours', { precision: 6, scale: 2 }).notNull().default('8.00'),
  costPerSeatLak: numeric('cost_per_seat_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  location: text('location').notNull().default('VTE-HQ'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SCHEDULED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 30. training_records
export const trainingRecords = pgTable('training_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  programId: uuid('program_id')
    .references(() => trainingPrograms.id, { onDelete: 'cascade' })
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  completionStatus: varchar('completion_status', { length: 30 }).notNull().default('ENROLLED'), // ENROLLED | IN_PROGRESS | COMPLETED | FAILED | CANCELLED
  scorePercent: numeric('score_percent', { precision: 5, scale: 2 }),
  certificateNo: varchar('certificate_no', { length: 80 }).notNull().default(''),
  certificateVaultDocId: uuid('certificate_vault_doc_id').references(() => vaultDocuments.id),
  completedDate: varchar('completed_date', { length: 20 }),
  expiryDate: varchar('expiry_date', { length: 20 }),
  costLak: numeric('cost_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 31. welfare_requests
export const welfareRequests = pgTable('welfare_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  requestCode: varchar('request_code', { length: 40 }).notNull().unique(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  requesterUserId: uuid('requester_user_id').references(() => users.id),
  workflowRequestId: uuid('workflow_request_id').references(() => workflowRequests.id),
  benefitType: varchar('benefit_type', { length: 40 }).notNull(), // MEDICAL | HOUSING | EDUCATION | EMERGENCY_GRANT | UNIFORM | BEREAVEMENT
  amountLak: numeric('amount_lak', { precision: 18, scale: 2 }).notNull(),
  requestDate: varchar('request_date', { length: 20 }).notNull(),
  description: text('description').notNull(),
  attachmentVaultDocId: uuid('attachment_vault_doc_id').references(() => vaultDocuments.id),
  decisionByUserId: uuid('decision_by_user_id').references(() => users.id),
  decisionReason: text('decision_reason'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'), // SUBMITTED | APPROVED | REJECTED | DISBURSED | CANCELLED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// 32. business_trip_requests
export const businessTripRequests = pgTable('business_trip_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  requestCode: varchar('request_code', { length: 40 }).notNull().unique(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  requesterUserId: uuid('requester_user_id').references(() => users.id),
  workflowRequestId: uuid('workflow_request_id').references(() => workflowRequests.id),
  destination: text('destination').notNull(),
  destinationOfficeId: uuid('destination_office_id').references(() => offices.id),
  purpose: text('purpose').notNull(),
  departureDate: varchar('departure_date', { length: 20 }).notNull(),
  returnDate: varchar('return_date', { length: 20 }).notNull(),
  estimatedExpenseLak: numeric('estimated_expense_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  actualExpenseLak: numeric('actual_expense_lak', { precision: 18, scale: 2 }),
  perDiemLak: numeric('per_diem_lak', { precision: 18, scale: 2 }).notNull().default('0.00'),
  transportMode: varchar('transport_mode', { length: 40 }).notNull().default('COMPANY_VEHICLE'),
  decisionByUserId: uuid('decision_by_user_id').references(() => users.id),
  decisionReason: text('decision_reason'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'), // SUBMITTED | APPROVED | IN_PROGRESS | COMPLETED | REJECTED | CANCELLED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

// ============================================================================
// V3.1 SECURITY HARDENING TABLES (2 TABLES — TOTAL LIVE SCHEMA: 53 TABLES)
// ============================================================================

// 33. zkteco_agents — Office-scoped individual ZKTeco collector agent identities & rotatable credentials
export const zktecoAgents = pgTable(
  'zkteco_agents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    officeId: uuid('office_id')
      .references(() => offices.id)
      .notNull(),
    agentCode: varchar('agent_code', { length: 60 }).notNull().unique(),
    agentName: varchar('agent_name', { length: 160 }).notNull(),
    authorizedDeviceIdsJson: jsonb('authorized_device_ids_json').$type<string[]>().notNull().default([]),
    credentialKeyId: varchar('credential_key_id', { length: 60 }).notNull(),
    secretEncrypted: text('secret_encrypted').notNull(),
    previousCredentialKeyId: varchar('previous_credential_key_id', { length: 60 }),
    previousSecretEncrypted: text('previous_secret_encrypted'),
    previousSecretExpiresAt: timestamp('previous_secret_expires_at', { withTimezone: true }),
    allowedCidr: varchar('allowed_cidr', { length: 120 }).notNull().default(''),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revocationReason: text('revocation_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // ACTIVE | ROTATING | REVOKED | EXPIRED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_zkteco_agents_org_office').on(table.organizationId, table.officeId, table.status)],
);

// 34. zkteco_agent_nonces — Persistent per-agent replay protection nonces
export const zktecoAgentNonces = pgTable(
  'zkteco_agent_nonces',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    agentId: uuid('agent_id')
      .references(() => zktecoAgents.id, { onDelete: 'cascade' })
      .notNull(),
    nonce: varchar('nonce', { length: 128 }).notNull(),
    requestTimestampSec: integer('request_timestamp_sec').notNull(),
    bodySha256: varchar('body_sha256', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_zkteco_agent_nonce').on(table.agentId, table.nonce),
    index('idx_zkteco_agent_nonces_expires_at').on(table.expiresAt),
  ],
);


