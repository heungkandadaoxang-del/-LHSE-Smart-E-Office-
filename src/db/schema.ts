import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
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
  scanStatus: varchar('scan_status', { length: 40 }).notNull().default('EXTERNAL_AV_BLOCKED'),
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
