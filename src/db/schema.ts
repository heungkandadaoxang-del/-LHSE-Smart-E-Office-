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
  photoDataUrl: text('photo_data_url'),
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
  tradeUnion: varchar('trade_union', { length: 160 }).notNull().default(''),
  youthUnion: varchar('youth_union', { length: 160 }).notNull().default(''),
  ethnicity: varchar('ethnicity', { length: 120 }).notNull().default(''),
  partyReserve: varchar('party_reserve', { length: 160 }).notNull().default(''),
  partyFull: varchar('party_full', { length: 160 }).notNull().default(''),
  religion: varchar('religion', { length: 120 }).notNull().default(''),
  womenUnion: varchar('women_union', { length: 160 }).notNull().default(''),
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

// ============================================================================
// PHASE 4 — ENTERPRISE ERP & RELEASE GOVERNANCE TABLES (V4.0 — 62 ADDITIVE TABLES)
// Preserves all 53 existing Phase 1-3 tables untouched.
// Every table follows the LHSE 10-column base contract + strict FKs & indexes.
// ============================================================================

// --- 4.0 GOVERNANCE & VERSIONED RELEASE APPROVALS ---

export const releaseApprovals = pgTable(
  'release_approvals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    phaseCode: varchar('phase_code', { length: 40 }).notNull(), // PHASE2_UAT | PHASE3_UAT | PHASE3_PART_A | PHASE4_STAGING_UAT
    appVersion: varchar('app_version', { length: 40 }).notNull(), // e.g. 4.0.0-staging
    environment: varchar('environment', { length: 30 }).notNull(), // development | staging | production
    approvalType: varchar('approval_type', { length: 40 }).notNull().default('OWNER_SIGN_OFF'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id).notNull(),
    approvedByEmail: varchar('approved_by_email', { length: 200 }).notNull(),
    approvedByRole: varchar('approved_by_role', { length: 50 }).notNull(),
    evidenceHash: varchar('evidence_hash', { length: 128 }).notNull().default(''),
    notes: text('notes').notNull().default(''),
    approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id),
    revocationReason: text('revocation_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('APPROVED'), // APPROVED | REVOKED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_release_approvals_phase_ver').on(table.organizationId, table.phaseCode, table.appVersion, table.status),
  ],
);

// --- 4A. ACCOUNTING FOUNDATION (8 TABLES) ---

export const chartOfAccounts = pgTable(
  'chart_of_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    accountCode: varchar('account_code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 220 }).notNull(),
    nameEn: varchar('name_en', { length: 220 }).notNull(),
    accountType: varchar('account_type', { length: 20 }).notNull(), // ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE
    normalBalance: varchar('normal_balance', { length: 10 }).notNull(), // DEBIT | CREDIT
    parentAccountId: uuid('parent_account_id'),
    isPosting: boolean('is_posting').notNull().default(true),
    isControlAccount: boolean('is_control_account').notNull().default(false),
    allowManualPosting: boolean('allow_manual_posting').notNull().default(true),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    description: text('description').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // ACTIVE | INACTIVE
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_coa_org_code').on(table.organizationId, table.accountCode),
    index('idx_coa_type_status').on(table.organizationId, table.accountType, table.status),
  ],
);

export const fiscalYears = pgTable(
  'fiscal_years',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    yearCode: varchar('year_code', { length: 20 }).notNull(), // e.g. FY2026
    nameLo: varchar('name_lo', { length: 140 }).notNull(),
    nameEn: varchar('name_en', { length: 140 }).notNull(),
    startDate: varchar('start_date', { length: 10 }).notNull(),
    endDate: varchar('end_date', { length: 10 }).notNull(),
    isCurrent: boolean('is_current').notNull().default(false),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('OPEN'), // OPEN | CLOSED | LOCKED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_fiscal_years_org_code').on(table.organizationId, table.yearCode)],
);

export const accountingPeriods = pgTable(
  'accounting_periods',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    fiscalYearId: uuid('fiscal_year_id').references(() => fiscalYears.id, { onDelete: 'cascade' }).notNull(),
    periodCode: varchar('period_code', { length: 20 }).notNull(), // e.g. 2026-01
    periodNumber: integer('period_number').notNull(), // 1..12
    nameLo: varchar('name_lo', { length: 120 }).notNull(),
    nameEn: varchar('name_en', { length: 120 }).notNull(),
    startDate: varchar('start_date', { length: 10 }).notNull(),
    endDate: varchar('end_date', { length: 10 }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id),
    reopenReason: text('reopen_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('OPEN'), // OPEN | CLOSED | LOCKED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_acc_periods_org_code').on(table.organizationId, table.periodCode),
    index('idx_acc_periods_fy').on(table.fiscalYearId, table.periodNumber),
  ],
);

export const costCenters = pgTable(
  'cost_centers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    code: varchar('code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 180 }).notNull(),
    nameEn: varchar('name_en', { length: 180 }).notNull(),
    projectCode: varchar('project_code', { length: 60 }).notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_cost_centers_org_code').on(table.organizationId, table.code)],
);

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    journalNumber: varchar('journal_number', { length: 50 }).notNull(),
    accountingPeriodId: uuid('accounting_period_id').references(() => accountingPeriods.id).notNull(),
    entryDate: varchar('entry_date', { length: 10 }).notNull(),
    journalType: varchar('journal_type', { length: 30 }).notNull().default('MANUAL'), // MANUAL | OPENING | ADJUSTMENT | REVERSAL | PAYROLL | PROCUREMENT | SALES | RECEIPT | PAYMENT | INVENTORY
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    totalDebitBase: numeric('total_debit_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalCreditBase: numeric('total_credit_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    referenceNo: varchar('reference_no', { length: 100 }).notNull().default(''),
    sourceModule: varchar('source_module', { length: 40 }).notNull().default('ACCOUNTING'),
    sourceEntityType: varchar('source_entity_type', { length: 60 }).notNull().default(''),
    sourceEntityId: varchar('source_entity_id', { length: 80 }).notNull().default(''),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    descriptionLo: text('description_lo').notNull(),
    descriptionEn: text('description_en').notNull().default(''),
    reversalOfJournalId: uuid('reversal_of_journal_id'),
    reversedByJournalId: uuid('reversed_by_journal_id'),
    reversalReason: text('reversal_reason').notNull().default(''),
    preparedByUserId: uuid('prepared_by_user_id').references(() => users.id),
    submittedByUserId: uuid('submitted_by_user_id').references(() => users.id),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    postedByUserId: uuid('posted_by_user_id').references(() => users.id),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | UNDER_REVIEW | REVIEWED | APPROVED | POSTED | REVERSED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_journal_entries_org_num').on(table.organizationId, table.journalNumber),
    uniqueIndex('uq_journal_entries_idem').on(table.organizationId, table.idempotencyKey),
    uniqueIndex('uq_journal_entries_reversal_of').on(table.organizationId, table.reversalOfJournalId),
    index('idx_journal_entries_period_status').on(table.accountingPeriodId, table.status),
    index('idx_journal_entries_source').on(table.organizationId, table.sourceEntityType, table.sourceEntityId),
  ],
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id, { onDelete: 'cascade' }).notNull(),
    lineNumber: integer('line_number').notNull(),
    accountId: uuid('account_id').references(() => chartOfAccounts.id).notNull(),
    costCenterId: uuid('cost_center_id').references(() => costCenters.id),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    debitOriginal: numeric('debit_original', { precision: 20, scale: 2 }).notNull().default('0.00'),
    creditOriginal: numeric('credit_original', { precision: 20, scale: 2 }).notNull().default('0.00'),
    debitBase: numeric('debit_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    creditBase: numeric('credit_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    description: text('description').notNull().default(''),
    partnerType: varchar('partner_type', { length: 30 }).notNull().default(''), // CUSTOMER | SUPPLIER | EMPLOYEE
    partnerId: varchar('partner_id', { length: 80 }).notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_journal_lines_entry').on(table.journalEntryId, table.lineNumber),
    index('idx_journal_lines_account').on(table.organizationId, table.accountId),
  ],
);

export const postingRules = pgTable(
  'posting_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    ruleCode: varchar('rule_code', { length: 60 }).notNull(),
    sourceEventType: varchar('source_event_type', { length: 60 }).notNull(), // PAYROLL_FINALIZED | SUPPLIER_INVOICE_APPROVED | CUSTOMER_INVOICE_POSTED | RECEIPT_POSTED | PAYMENT_CONFIRMED | STOCK_ADJUSTMENT_APPROVED
    nameLo: varchar('name_lo', { length: 200 }).notNull(),
    nameEn: varchar('name_en', { length: 200 }).notNull(),
    debitAccountId: uuid('debit_account_id').references(() => chartOfAccounts.id),
    creditAccountId: uuid('credit_account_id').references(() => chartOfAccounts.id),
    mappingConfigJson: jsonb('mapping_config_json').$type<Record<string, unknown>>().notNull().default({}),
    requireApprovalBeforePost: boolean('require_approval_before_post').notNull().default(true),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_posting_rules_org_code').on(table.organizationId, table.ruleCode)],
);

export const accountingSourceLinks = pgTable(
  'accounting_source_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    sourceModule: varchar('source_module', { length: 40 }).notNull(),
    sourceEntityType: varchar('source_entity_type', { length: 60 }).notNull(),
    sourceEntityId: varchar('source_entity_id', { length: 80 }).notNull(),
    postingPhase: varchar('posting_phase', { length: 40 }).notNull().default('PRIMARY'), // PRIMARY | PAYMENT | REVERSAL
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('POSTED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_acc_source_link_unique').on(
      table.organizationId,
      table.sourceEntityType,
      table.sourceEntityId,
      table.postingPhase,
    ),
  ],
);

// --- 4B. FINANCE, TREASURY & BUDGET (11 TABLES) ---

export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    accountCode: varchar('account_code', { length: 40 }).notNull(),
    bankName: varchar('bank_name', { length: 160 }).notNull(),
    branchName: varchar('branch_name', { length: 160 }).notNull().default(''),
    accountNameLo: varchar('account_name_lo', { length: 200 }).notNull(),
    accountNameEn: varchar('account_name_en', { length: 200 }).notNull().default(''),
    accountNumberMasked: varchar('account_number_masked', { length: 60 }).notNull(),
    accountNumberEncrypted: text('account_number_encrypted').notNull(),
    accountCategory: varchar('account_category', { length: 20 }).notNull().default('BANK'), // BANK | CASH_BOX
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    glAccountId: uuid('gl_account_id').references(() => chartOfAccounts.id),
    openingBalance: numeric('opening_balance', { precision: 20, scale: 2 }).notNull().default('0.00'),
    currentBalance: numeric('current_balance', { precision: 20, scale: 2 }).notNull().default('0.00'),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_bank_accounts_org_code').on(table.organizationId, table.accountCode)],
);

export const cashTransactions = pgTable(
  'cash_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    voucherNumber: varchar('voucher_number', { length: 50 }).notNull(),
    transactionType: varchar('transaction_type', { length: 30 }).notNull(), // RECEIPT | PAYMENT | TRANSFER_OUT | TRANSFER_IN | PETTY_CASH
    bankAccountId: uuid('bank_account_id').references(() => bankAccounts.id).notNull(),
    counterpartyBankAccountId: uuid('counterparty_bank_account_id').references(() => bankAccounts.id),
    transactionDate: varchar('transaction_date', { length: 10 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    amountOriginal: numeric('amount_original', { precision: 20, scale: 2 }).notNull(),
    amountBase: numeric('amount_base', { precision: 20, scale: 2 }).notNull(),
    counterpartyName: varchar('counterparty_name', { length: 200 }).notNull().default(''),
    counterAccountId: uuid('counter_account_id').references(() => chartOfAccounts.id),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    description: text('description').notNull().default(''),
    referenceNo: varchar('reference_no', { length: 100 }).notNull().default(''),
    isReconciled: boolean('is_reconciled').notNull().default(false),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | APPROVED | POSTED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_cash_tx_org_voucher').on(table.organizationId, table.voucherNumber),
    index('idx_cash_tx_bank_date').on(table.bankAccountId, table.transactionDate),
  ],
);

export const paymentRequests = pgTable(
  'payment_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    requestNumber: varchar('request_number', { length: 50 }).notNull(),
    requestType: varchar('request_type', { length: 30 }).notNull().default('SUPPLIER_PAYMENT'), // SUPPLIER_PAYMENT | EXPENSE_DISBURSEMENT | ADVANCE | PAYROLL_DISBURSEMENT
    payeeType: varchar('payee_type', { length: 30 }).notNull().default('SUPPLIER'),
    payeeId: varchar('payee_id', { length: 80 }).notNull().default(''),
    payeeName: varchar('payee_name', { length: 200 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    requestedAmount: numeric('requested_amount', { precision: 20, scale: 2 }).notNull(),
    requestedAmountBase: numeric('requested_amount_base', { precision: 20, scale: 2 }).notNull(),
    dueDate: varchar('due_date', { length: 10 }),
    purpose: text('purpose').notNull(),
    budgetLineId: uuid('budget_line_id'),
    sourceEntityType: varchar('source_entity_type', { length: 60 }).notNull().default(''),
    sourceEntityId: varchar('source_entity_id', { length: 80 }).notNull().default(''),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id).notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    decisionReason: text('decision_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | REJECTED | PAID | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_payment_req_org_num').on(table.organizationId, table.requestNumber)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    paymentNumber: varchar('payment_number', { length: 50 }).notNull(),
    paymentRequestId: uuid('payment_request_id').references(() => paymentRequests.id),
    bankAccountId: uuid('bank_account_id').references(() => bankAccounts.id).notNull(),
    paymentMethod: varchar('payment_method', { length: 30 }).notNull().default('BANK_TRANSFER'), // BANK_TRANSFER | CASH | CHEQUE
    paymentDate: varchar('payment_date', { length: 10 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    paidAmount: numeric('paid_amount', { precision: 20, scale: 2 }).notNull(),
    paidAmountBase: numeric('paid_amount_base', { precision: 20, scale: 2 }).notNull(),
    bankReferenceNo: varchar('bank_reference_no', { length: 120 }).notNull().default(''),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    confirmedByUserId: uuid('confirmed_by_user_id').references(() => users.id).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).defaultNow().notNull(),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('CONFIRMED'), // CONFIRMED | REVERSED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_payments_org_num').on(table.organizationId, table.paymentNumber)],
);

export const bankReconciliations = pgTable(
  'bank_reconciliations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    bankAccountId: uuid('bank_account_id').references(() => bankAccounts.id).notNull(),
    statementDate: varchar('statement_date', { length: 10 }).notNull(),
    statementClosingBalance: numeric('statement_closing_balance', { precision: 20, scale: 2 }).notNull(),
    bookClosingBalance: numeric('book_closing_balance', { precision: 20, scale: 2 }).notNull(),
    varianceAmount: numeric('variance_amount', { precision: 20, scale: 2 }).notNull().default('0.00'),
    matchedTransactionIdsJson: jsonb('matched_transaction_ids_json').$type<string[]>().notNull().default([]),
    reconciledByUserId: uuid('reconciled_by_user_id').references(() => users.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | RECONCILED | APPROVED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_bank_recon_account_date').on(table.bankAccountId, table.statementDate)],
);

export const cashAdvances = pgTable(
  'cash_advances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    advanceNumber: varchar('advance_number', { length: 50 }).notNull(),
    employeeId: uuid('employee_id').references(() => employees.id),
    requesterUserId: uuid('requester_user_id').references(() => users.id).notNull(),
    advanceDate: varchar('advance_date', { length: 10 }).notNull(),
    expectedSettlementDate: varchar('expected_settlement_date', { length: 10 }),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    amountBase: numeric('amount_base', { precision: 20, scale: 2 }).notNull(),
    settledAmountBase: numeric('settled_amount_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    purpose: text('purpose').notNull(),
    paymentId: uuid('payment_id').references(() => payments.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | DISBURSED | PARTIALLY_SETTLED | SETTLED | REJECTED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_cash_advances_org_num').on(table.organizationId, table.advanceNumber)],
);

export const advanceSettlements = pgTable(
  'advance_settlements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    cashAdvanceId: uuid('cash_advance_id').references(() => cashAdvances.id, { onDelete: 'cascade' }).notNull(),
    settlementNumber: varchar('settlement_number', { length: 50 }).notNull(),
    settlementDate: varchar('settlement_date', { length: 10 }).notNull(),
    actualSpentBase: numeric('actual_spent_base', { precision: 20, scale: 2 }).notNull(),
    refundedBase: numeric('refunded_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    reimburseExtraBase: numeric('reimburse_extra_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    expenseAccountId: uuid('expense_account_id').references(() => chartOfAccounts.id),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    notes: text('notes').notNull().default(''),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'), // SUBMITTED | APPROVED | POSTED | REJECTED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_adv_settle_org_num').on(table.organizationId, table.settlementNumber)],
);

export const budgets = pgTable(
  'budgets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    budgetCode: varchar('budget_code', { length: 50 }).notNull(),
    fiscalYearId: uuid('fiscal_year_id').references(() => fiscalYears.id).notNull(),
    nameLo: varchar('name_lo', { length: 220 }).notNull(),
    nameEn: varchar('name_en', { length: 220 }).notNull(),
    budgetScope: varchar('budget_scope', { length: 30 }).notNull().default('DEPARTMENT'), // ANNUAL | DEPARTMENT | OFFICE | PROJECT
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    totalBudgetBase: numeric('total_budget_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | LOCKED | CLOSED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_budgets_org_code').on(table.organizationId, table.budgetCode)],
);

export const budgetLines = pgTable(
  'budget_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    budgetId: uuid('budget_id').references(() => budgets.id, { onDelete: 'cascade' }).notNull(),
    accountId: uuid('account_id').references(() => chartOfAccounts.id).notNull(),
    costCenterId: uuid('cost_center_id').references(() => costCenters.id),
    lineNameLo: varchar('line_name_lo', { length: 200 }).notNull(),
    lineNameEn: varchar('line_name_en', { length: 200 }).notNull().default(''),
    allocatedBase: numeric('allocated_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    revisedBase: numeric('revised_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    reservedBase: numeric('reserved_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    committedBase: numeric('committed_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    actualBase: numeric('actual_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_budget_lines_budget').on(table.budgetId, table.accountId)],
);

export const budgetRevisions = pgTable(
  'budget_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    budgetLineId: uuid('budget_line_id').references(() => budgetLines.id, { onDelete: 'cascade' }).notNull(),
    revisionType: varchar('revision_type', { length: 30 }).notNull().default('INCREASE'), // INCREASE | DECREASE | TRANSFER | OVERRIDE
    previousAmountBase: numeric('previous_amount_base', { precision: 20, scale: 2 }).notNull(),
    deltaAmountBase: numeric('delta_amount_base', { precision: 20, scale: 2 }).notNull(),
    newAmountBase: numeric('new_amount_base', { precision: 20, scale: 2 }).notNull(),
    reason: text('reason').notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('APPROVED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_budget_rev_line').on(table.budgetLineId)],
);

export const budgetReservations = pgTable(
  'budget_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    budgetLineId: uuid('budget_line_id').references(() => budgetLines.id).notNull(),
    sourceEntityType: varchar('source_entity_type', { length: 50 }).notNull(), // PURCHASE_REQUEST | PURCHASE_ORDER | PAYMENT_REQUEST
    sourceEntityId: varchar('source_entity_id', { length: 80 }).notNull(),
    stage: varchar('stage', { length: 30 }).notNull().default('RESERVED'), // RESERVED | COMMITTED | CONSUMED | RELEASED
    amountBase: numeric('amount_base', { precision: 20, scale: 2 }).notNull(),
    isOverride: boolean('is_override').notNull().default(false),
    overrideApprovedByUserId: uuid('override_approved_by_user_id').references(() => users.id),
    overrideReason: text('override_reason').notNull().default(''),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // ACTIVE | CONSUMED | RELEASED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_budget_res_source').on(table.organizationId, table.sourceEntityType, table.sourceEntityId),
    index('idx_budget_res_line_status').on(table.budgetLineId, table.status),
  ],
);

// --- 4C. CRM, SALES & ACCOUNTS RECEIVABLE (13 TABLES) ---

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    customerCode: varchar('customer_code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 220 }).notNull(),
    nameEn: varchar('name_en', { length: 220 }).notNull().default(''),
    customerType: varchar('customer_type', { length: 30 }).notNull().default('CORPORATE'), // CORPORATE | GOVERNMENT | CONSTRUCTION | FLY_ASH_BUYER | INDIVIDUAL
    taxId: varchar('tax_id', { length: 60 }).notNull().default(''),
    phone: varchar('phone', { length: 60 }).notNull().default(''),
    email: varchar('email', { length: 160 }).notNull().default(''),
    address: text('address').notNull().default(''),
    creditLimitBase: numeric('credit_limit_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    paymentTermsDays: integer('payment_terms_days').notNull().default(30),
    arAccountId: uuid('ar_account_id').references(() => chartOfAccounts.id),
    accountManagerUserId: uuid('account_manager_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_customers_org_code').on(table.organizationId, table.customerCode)],
);

export const customerContacts = pgTable(
  'customer_contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
    fullName: varchar('full_name', { length: 180 }).notNull(),
    jobTitle: varchar('job_title', { length: 120 }).notNull().default(''),
    phone: varchar('phone', { length: 60 }).notNull().default(''),
    email: varchar('email', { length: 160 }).notNull().default(''),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_customer_contacts_cust').on(table.customerId)],
);

export const prospects = pgTable(
  'prospects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    prospectCode: varchar('prospect_code', { length: 40 }).notNull(),
    companyName: varchar('company_name', { length: 220 }).notNull(),
    contactName: varchar('contact_name', { length: 160 }).notNull().default(''),
    phone: varchar('phone', { length: 60 }).notNull().default(''),
    email: varchar('email', { length: 160 }).notNull().default(''),
    source: varchar('source', { length: 60 }).notNull().default('DIRECT'),
    estimatedValueBase: numeric('estimated_value_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    convertedCustomerId: uuid('converted_customer_id').references(() => customers.id),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('NEW'), // NEW | QUALIFIED | CONVERTED | DISQUALIFIED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_prospects_org_code').on(table.organizationId, table.prospectCode)],
);

export const salesOpportunities = pgTable(
  'sales_opportunities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    opportunityCode: varchar('opportunity_code', { length: 40 }).notNull(),
    customerId: uuid('customer_id').references(() => customers.id),
    prospectId: uuid('prospect_id').references(() => prospects.id),
    titleLo: varchar('title_lo', { length: 220 }).notNull(),
    titleEn: varchar('title_en', { length: 220 }).notNull().default(''),
    stage: varchar('stage', { length: 30 }).notNull().default('LEAD'), // LEAD | QUALIFIED | PROPOSAL | NEGOTIATION | WON | LOST
    probabilityPercent: integer('probability_percent').notNull().default(20),
    expectedValueBase: numeric('expected_value_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    expectedCloseDate: varchar('expected_close_date', { length: 10 }),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    lossReason: text('loss_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('OPEN'), // OPEN | WON | LOST
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_sales_opp_org_code').on(table.organizationId, table.opportunityCode),
    index('idx_sales_opp_stage').on(table.organizationId, table.stage),
  ],
);

export const salesActivities = pgTable(
  'sales_activities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    customerId: uuid('customer_id').references(() => customers.id),
    opportunityId: uuid('opportunity_id').references(() => salesOpportunities.id),
    activityType: varchar('activity_type', { length: 30 }).notNull().default('CALL'), // CALL | MEETING | SITE_VISIT | EMAIL | FOLLOW_UP
    subject: varchar('subject', { length: 220 }).notNull(),
    activityDate: varchar('activity_date', { length: 10 }).notNull(),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    notes: text('notes').notNull().default(''),
    nextFollowUpDate: varchar('next_follow_up_date', { length: 10 }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('PLANNED'), // PLANNED | COMPLETED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_sales_activities_cust').on(table.customerId, table.activityDate)],
);

export const quotations = pgTable(
  'quotations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    quotationNumber: varchar('quotation_number', { length: 50 }).notNull(),
    customerId: uuid('customer_id').references(() => customers.id).notNull(),
    opportunityId: uuid('opportunity_id').references(() => salesOpportunities.id),
    quotationDate: varchar('quotation_date', { length: 10 }).notNull(),
    validUntil: varchar('valid_until', { length: 10 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    subtotalBase: numeric('subtotal_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    taxBase: numeric('tax_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalBase: numeric('total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    termsNotes: text('terms_notes').notNull().default(''),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | ACCEPTED | CONVERTED | REJECTED | EXPIRED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_quotations_org_num').on(table.organizationId, table.quotationNumber)],
);

export const quotationLines = pgTable(
  'quotation_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    quotationId: uuid('quotation_id').references(() => quotations.id, { onDelete: 'cascade' }).notNull(),
    lineNumber: integer('line_number').notNull(),
    productId: uuid('product_id'),
    description: varchar('description', { length: 240 }).notNull(),
    uomCode: varchar('uom_code', { length: 20 }).notNull().default('UNIT'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 2 }).notNull(),
    taxRatePercent: numeric('tax_rate_percent', { precision: 6, scale: 2 }).notNull().default('0.00'),
    lineTotalBase: numeric('line_total_base', { precision: 20, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_quotation_lines_q').on(table.quotationId)],
);

export const salesOrders = pgTable(
  'sales_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    orderNumber: varchar('order_number', { length: 50 }).notNull(),
    customerId: uuid('customer_id').references(() => customers.id).notNull(),
    quotationId: uuid('quotation_id').references(() => quotations.id),
    orderDate: varchar('order_date', { length: 10 }).notNull(),
    expectedDeliveryDate: varchar('expected_delivery_date', { length: 10 }),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    subtotalBase: numeric('subtotal_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    taxBase: numeric('tax_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalBase: numeric('total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    deliveryStatus: varchar('delivery_status', { length: 30 }).notNull().default('PENDING'), // PENDING | PARTIAL | DELIVERED
    flyAshDispatchRef: varchar('fly_ash_dispatch_ref', { length: 80 }).notNull().default(''),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | APPROVED | IN_PROGRESS | DELIVERED | INVOICED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_sales_orders_org_num').on(table.organizationId, table.orderNumber)],
);

export const salesOrderLines = pgTable(
  'sales_order_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    salesOrderId: uuid('sales_order_id').references(() => salesOrders.id, { onDelete: 'cascade' }).notNull(),
    lineNumber: integer('line_number').notNull(),
    productId: uuid('product_id'),
    warehouseId: uuid('warehouse_id'),
    description: varchar('description', { length: 240 }).notNull(),
    uomCode: varchar('uom_code', { length: 20 }).notNull().default('UNIT'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    deliveredQuantity: numeric('delivered_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    unitPrice: numeric('unit_price', { precision: 20, scale: 2 }).notNull(),
    taxRatePercent: numeric('tax_rate_percent', { precision: 6, scale: 2 }).notNull().default('0.00'),
    lineTotalBase: numeric('line_total_base', { precision: 20, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_so_lines_order').on(table.salesOrderId)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    invoiceNumber: varchar('invoice_number', { length: 50 }).notNull(),
    customerId: uuid('customer_id').references(() => customers.id).notNull(),
    salesOrderId: uuid('sales_order_id').references(() => salesOrders.id),
    invoiceDate: varchar('invoice_date', { length: 10 }).notNull(),
    dueDate: varchar('due_date', { length: 10 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    subtotalBase: numeric('subtotal_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    taxBase: numeric('tax_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalBase: numeric('total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    paidBase: numeric('paid_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    outstandingBase: numeric('outstanding_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    revenueAccountId: uuid('revenue_account_id').references(() => chartOfAccounts.id),
    arAccountId: uuid('ar_account_id').references(() => chartOfAccounts.id),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    notes: text('notes').notNull().default(''),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | POSTED | PARTIALLY_PAID | PAID | OVERDUE | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_invoices_org_num').on(table.organizationId, table.invoiceNumber),
    index('idx_invoices_customer_status').on(table.customerId, table.status),
  ],
);

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'cascade' }).notNull(),
    lineNumber: integer('line_number').notNull(),
    productId: uuid('product_id'),
    description: varchar('description', { length: 240 }).notNull(),
    uomCode: varchar('uom_code', { length: 20 }).notNull().default('UNIT'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 2 }).notNull(),
    taxRatePercent: numeric('tax_rate_percent', { precision: 6, scale: 2 }).notNull().default('0.00'),
    lineTotalBase: numeric('line_total_base', { precision: 20, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_invoice_lines_inv').on(table.invoiceId)],
);

export const receiptAllocations = pgTable(
  'receipt_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    invoiceId: uuid('invoice_id').references(() => invoices.id).notNull(),
    cashTransactionId: uuid('cash_transaction_id').references(() => cashTransactions.id),
    allocationDate: varchar('allocation_date', { length: 10 }).notNull(),
    allocatedAmountBase: numeric('allocated_amount_base', { precision: 20, scale: 2 }).notNull(),
    referenceNo: varchar('reference_no', { length: 100 }).notNull().default(''),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('POSTED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_receipt_alloc_invoice').on(table.invoiceId),
    uniqueIndex('uq_receipt_alloc_cash_tx_inv').on(table.organizationId, table.cashTransactionId, table.invoiceId),
  ],
);

export const creditNotes = pgTable(
  'credit_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    creditNoteNumber: varchar('credit_note_number', { length: 50 }).notNull(),
    invoiceId: uuid('invoice_id').references(() => invoices.id).notNull(),
    customerId: uuid('customer_id').references(() => customers.id).notNull(),
    issueDate: varchar('issue_date', { length: 10 }).notNull(),
    amountBase: numeric('amount_base', { precision: 20, scale: 2 }).notNull(),
    reason: text('reason').notNull(),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('POSTED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_credit_notes_org_num').on(table.organizationId, table.creditNoteNumber)],
);

// --- 4D. PROCUREMENT, SUPPLIERS & ACCOUNTS PAYABLE (13 TABLES) ---

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    supplierCode: varchar('supplier_code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 220 }).notNull(),
    nameEn: varchar('name_en', { length: 220 }).notNull().default(''),
    category: varchar('category', { length: 60 }).notNull().default('GENERAL'),
    taxId: varchar('tax_id', { length: 60 }).notNull().default(''),
    phone: varchar('phone', { length: 60 }).notNull().default(''),
    email: varchar('email', { length: 160 }).notNull().default(''),
    address: text('address').notNull().default(''),
    paymentTermsDays: integer('payment_terms_days').notNull().default(30),
    bankName: varchar('bank_name', { length: 140 }).notNull().default(''),
    bankAccountMasked: varchar('bank_account_masked', { length: 60 }).notNull().default(''),
    bankAccountEncrypted: text('bank_account_encrypted').notNull().default(''),
    bankApprovedByUserId: uuid('bank_approved_by_user_id').references(() => users.id),
    qualificationStatus: varchar('qualification_status', { length: 30 }).notNull().default('APPROVED'), // PENDING | APPROVED | SUSPENDED | BLACKLISTED
    performanceScore: numeric('performance_score', { precision: 5, scale: 2 }).notNull().default('0.00'),
    apAccountId: uuid('ap_account_id').references(() => chartOfAccounts.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_suppliers_org_code').on(table.organizationId, table.supplierCode)],
);

export const supplierContacts = pgTable(
  'supplier_contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'cascade' }).notNull(),
    fullName: varchar('full_name', { length: 180 }).notNull(),
    jobTitle: varchar('job_title', { length: 120 }).notNull().default(''),
    phone: varchar('phone', { length: 60 }).notNull().default(''),
    email: varchar('email', { length: 160 }).notNull().default(''),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_supplier_contacts_sup').on(table.supplierId)],
);

export const purchaseRequests = pgTable(
  'purchase_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    prNumber: varchar('pr_number', { length: 50 }).notNull(),
    requestDate: varchar('request_date', { length: 10 }).notNull(),
    neededByDate: varchar('needed_by_date', { length: 10 }),
    titleLo: varchar('title_lo', { length: 220 }).notNull(),
    titleEn: varchar('title_en', { length: 220 }).notNull().default(''),
    justification: text('justification').notNull(),
    budgetLineId: uuid('budget_line_id').references(() => budgetLines.id),
    estimatedTotalBase: numeric('estimated_total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    budgetCheckStatus: varchar('budget_check_status', { length: 30 }).notNull().default('NOT_CHECKED'), // NOT_CHECKED | RESERVED | OVERRIDE_APPROVED | INSUFFICIENT | RELEASED
    requesterUserId: uuid('requester_user_id').references(() => users.id).notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    decisionReason: text('decision_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | REJECTED | CONVERTED_TO_PO | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_pr_org_num').on(table.organizationId, table.prNumber)],
);

export const purchaseRequestLines = pgTable(
  'purchase_request_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    purchaseRequestId: uuid('purchase_request_id').references(() => purchaseRequests.id, { onDelete: 'cascade' }).notNull(),
    lineNumber: integer('line_number').notNull(),
    productId: uuid('product_id'),
    description: varchar('description', { length: 240 }).notNull(),
    uomCode: varchar('uom_code', { length: 20 }).notNull().default('UNIT'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    estimatedUnitPrice: numeric('estimated_unit_price', { precision: 20, scale: 2 }).notNull(),
    lineTotalBase: numeric('line_total_base', { precision: 20, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_pr_lines_pr').on(table.purchaseRequestId)],
);

export const rfqs = pgTable(
  'rfqs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    rfqNumber: varchar('rfq_number', { length: 50 }).notNull(),
    purchaseRequestId: uuid('purchase_request_id').references(() => purchaseRequests.id),
    issueDate: varchar('issue_date', { length: 10 }).notNull(),
    closingDate: varchar('closing_date', { length: 10 }).notNull(),
    titleLo: varchar('title_lo', { length: 220 }).notNull(),
    titleEn: varchar('title_en', { length: 220 }).notNull().default(''),
    invitedSupplierIdsJson: jsonb('invited_supplier_ids_json').$type<string[]>().notNull().default([]),
    awardedSupplierId: uuid('awarded_supplier_id').references(() => suppliers.id),
    comparisonNotes: text('comparison_notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('OPEN'), // OPEN | EVALUATING | AWARDED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_rfqs_org_num').on(table.organizationId, table.rfqNumber)],
);

export const supplierQuotations = pgTable(
  'supplier_quotations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    rfqId: uuid('rfq_id').references(() => rfqs.id, { onDelete: 'cascade' }).notNull(),
    supplierId: uuid('supplier_id').references(() => suppliers.id).notNull(),
    quoteNumber: varchar('quote_number', { length: 60 }).notNull(),
    quoteDate: varchar('quote_date', { length: 10 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    quotedTotalBase: numeric('quoted_total_base', { precision: 20, scale: 2 }).notNull(),
    deliveryDays: integer('delivery_days').notNull().default(7),
    technicalScore: numeric('technical_score', { precision: 5, scale: 2 }).notNull().default('0.00'),
    commercialScore: numeric('commercial_score', { precision: 5, scale: 2 }).notNull().default('0.00'),
    isSelected: boolean('is_selected').notNull().default(false),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('RECEIVED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_sup_quotations_rfq').on(table.rfqId, table.supplierId)],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    poNumber: varchar('po_number', { length: 50 }).notNull(),
    supplierId: uuid('supplier_id').references(() => suppliers.id).notNull(),
    purchaseRequestId: uuid('purchase_request_id').references(() => purchaseRequests.id),
    rfqId: uuid('rfq_id').references(() => rfqs.id),
    budgetLineId: uuid('budget_line_id').references(() => budgetLines.id),
    orderDate: varchar('order_date', { length: 10 }).notNull(),
    expectedDeliveryDate: varchar('expected_delivery_date', { length: 10 }),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    subtotalBase: numeric('subtotal_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    taxBase: numeric('tax_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalBase: numeric('total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    receivingStatus: varchar('receiving_status', { length: 30 }).notNull().default('OPEN'), // OPEN | PARTIAL | RECEIVED
    notes: text('notes').notNull().default(''),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | ISSUED | PARTIALLY_RECEIVED | RECEIVED | CLOSED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_po_org_num').on(table.organizationId, table.poNumber)],
);

export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id, { onDelete: 'cascade' }).notNull(),
    lineNumber: integer('line_number').notNull(),
    productId: uuid('product_id'),
    warehouseId: uuid('warehouse_id'),
    description: varchar('description', { length: 240 }).notNull(),
    uomCode: varchar('uom_code', { length: 20 }).notNull().default('UNIT'),
    orderedQuantity: numeric('ordered_quantity', { precision: 18, scale: 4 }).notNull(),
    receivedQuantity: numeric('received_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    unitPrice: numeric('unit_price', { precision: 20, scale: 2 }).notNull(),
    taxRatePercent: numeric('tax_rate_percent', { precision: 6, scale: 2 }).notNull().default('0.00'),
    lineTotalBase: numeric('line_total_base', { precision: 20, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_po_lines_po').on(table.purchaseOrderId)],
);

export const goodsReceipts = pgTable(
  'goods_receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    grnNumber: varchar('grn_number', { length: 50 }).notNull(),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id).notNull(),
    supplierId: uuid('supplier_id').references(() => suppliers.id).notNull(),
    warehouseId: uuid('warehouse_id'),
    receiptDate: varchar('receipt_date', { length: 10 }).notNull(),
    inspectionStatus: varchar('inspection_status', { length: 30 }).notNull().default('PASSED'), // PENDING | PASSED | PARTIAL_REJECT | REJECTED
    receivedByUserId: uuid('received_by_user_id').references(() => users.id).notNull(),
    inspectedByUserId: uuid('inspected_by_user_id').references(() => users.id),
    deliveryNoteRef: varchar('delivery_note_ref', { length: 100 }).notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('POSTED'), // DRAFT | POSTED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_grn_org_num').on(table.organizationId, table.grnNumber)],
);

export const goodsReceiptLines = pgTable(
  'goods_receipt_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    goodsReceiptId: uuid('goods_receipt_id').references(() => goodsReceipts.id, { onDelete: 'cascade' }).notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').references(() => purchaseOrderLines.id),
    productId: uuid('product_id'),
    acceptedQuantity: numeric('accepted_quantity', { precision: 18, scale: 4 }).notNull(),
    rejectedQuantity: numeric('rejected_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    unitCostBase: numeric('unit_cost_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    batchNumber: varchar('batch_number', { length: 80 }).notNull().default(''),
    rejectionReason: text('rejection_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_grn_lines_grn').on(table.goodsReceiptId)],
);

export const supplierInvoices = pgTable(
  'supplier_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    invoiceNumber: varchar('invoice_number', { length: 60 }).notNull(),
    supplierId: uuid('supplier_id').references(() => suppliers.id).notNull(),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id),
    goodsReceiptId: uuid('goods_receipt_id').references(() => goodsReceipts.id),
    budgetLineId: uuid('budget_line_id').references(() => budgetLines.id),
    invoiceDate: varchar('invoice_date', { length: 10 }).notNull(),
    dueDate: varchar('due_date', { length: 10 }).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('LAK'),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6 }).notNull().default('1.000000'),
    subtotalBase: numeric('subtotal_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    taxBase: numeric('tax_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalBase: numeric('total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    paidBase: numeric('paid_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    outstandingBase: numeric('outstanding_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    threeWayMatchStatus: varchar('three_way_match_status', { length: 30 }).notNull().default('PENDING'), // PENDING | MATCHED | VARIANCE_BLOCKED | EXCEPTION_APPROVED
    expenseAccountId: uuid('expense_account_id').references(() => chartOfAccounts.id),
    apAccountId: uuid('ap_account_id').references(() => chartOfAccounts.id),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | MATCH_EXCEPTION | APPROVED | POSTED | PARTIALLY_PAID | PAID | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_sup_inv_org_sup_num').on(table.organizationId, table.supplierId, table.invoiceNumber),
    index('idx_sup_inv_status').on(table.organizationId, table.status),
  ],
);

export const invoiceMatchingRecords = pgTable(
  'invoice_matching_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    supplierInvoiceId: uuid('supplier_invoice_id').references(() => supplierInvoices.id, { onDelete: 'cascade' }).notNull(),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id),
    goodsReceiptId: uuid('goods_receipt_id').references(() => goodsReceipts.id),
    poTotalBase: numeric('po_total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    grnTotalBase: numeric('grn_total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    invoiceTotalBase: numeric('invoice_total_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    quantityVariance: numeric('quantity_variance', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    amountVarianceBase: numeric('amount_variance_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    matchResult: varchar('match_result', { length: 30 }).notNull(), // MATCHED | QUANTITY_MISMATCH | PRICE_MISMATCH | MISSING_GRN | EXCEPTION_APPROVED
    exceptionReason: text('exception_reason').notNull().default(''),
    exceptionApprovedByUserId: uuid('exception_approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_inv_match_sup_inv').on(table.supplierInvoiceId)],
);

export const payableAllocations = pgTable(
  'payable_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    supplierInvoiceId: uuid('supplier_invoice_id').references(() => supplierInvoices.id).notNull(),
    paymentId: uuid('payment_id').references(() => payments.id),
    allocationDate: varchar('allocation_date', { length: 10 }).notNull(),
    allocatedAmountBase: numeric('allocated_amount_base', { precision: 20, scale: 2 }).notNull(),
    referenceNo: varchar('reference_no', { length: 100 }).notNull().default(''),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('POSTED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_payable_alloc_inv').on(table.supplierInvoiceId),
    uniqueIndex('uq_payable_alloc_pay_inv').on(table.organizationId, table.paymentId, table.supplierInvoiceId),
  ],
);

// --- 4E. INVENTORY & WAREHOUSE MANAGEMENT (13 TABLES) ---

export const productCategories = pgTable(
  'product_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    code: varchar('code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 180 }).notNull(),
    nameEn: varchar('name_en', { length: 180 }).notNull(),
    parentCategoryId: uuid('parent_category_id'),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_prod_cat_org_code').on(table.organizationId, table.code)],
);

export const unitsOfMeasure = pgTable(
  'units_of_measure',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    code: varchar('code', { length: 20 }).notNull(), // TON, KG, UNIT, BOX, LITER, BAG
    nameLo: varchar('name_lo', { length: 120 }).notNull(),
    nameEn: varchar('name_en', { length: 120 }).notNull(),
    category: varchar('category', { length: 30 }).notNull().default('COUNT'), // WEIGHT | VOLUME | COUNT | LENGTH
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_uom_org_code').on(table.organizationId, table.code)],
);

export const unitConversions = pgTable(
  'unit_conversions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    fromUomId: uuid('from_uom_id').references(() => unitsOfMeasure.id).notNull(),
    toUomId: uuid('to_uom_id').references(() => unitsOfMeasure.id).notNull(),
    factor: numeric('factor', { precision: 18, scale: 6 }).notNull(), // e.g., 1 TON = 1000 KG
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_uom_conv').on(table.organizationId, table.fromUomId, table.toUomId)],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    sku: varchar('sku', { length: 60 }).notNull(),
    nameLo: varchar('name_lo', { length: 220 }).notNull(),
    nameEn: varchar('name_en', { length: 220 }).notNull(),
    categoryId: uuid('category_id').references(() => productCategories.id),
    baseUomId: uuid('base_uom_id').references(() => unitsOfMeasure.id),
    baseUomCode: varchar('base_uom_code', { length: 20 }).notNull().default('UNIT'),
    itemType: varchar('item_type', { length: 30 }).notNull().default('INVENTORY'), // INVENTORY | SERVICE | BULK_MATERIAL | CONSUMABLE | SPARE_PART
    valuationMethod: varchar('valuation_method', { length: 30 }).notNull().default('WEIGHTED_AVERAGE'), // WEIGHTED_AVERAGE | FIFO
    trackBatchLot: boolean('track_batch_lot').notNull().default(false),
    allowNegativeStock: boolean('allow_negative_stock').notNull().default(false),
    minStockLevel: numeric('min_stock_level', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    reorderPoint: numeric('reorder_point', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    inventoryAccountId: uuid('inventory_account_id').references(() => chartOfAccounts.id),
    cogsAccountId: uuid('cogs_account_id').references(() => chartOfAccounts.id),
    revenueAccountId: uuid('revenue_account_id').references(() => chartOfAccounts.id),
    description: text('description').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_products_org_sku').on(table.organizationId, table.sku)],
);

export const warehouses = pgTable(
  'warehouses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id).notNull(),
    departmentId: uuid('department_id').references(() => departments.id),
    code: varchar('code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 200 }).notNull(),
    nameEn: varchar('name_en', { length: 200 }).notNull(),
    warehouseType: varchar('warehouse_type', { length: 30 }).notNull().default('GENERAL'), // GENERAL | BULK_SILO | SPARE_PARTS | OFFICE_SUPPLY
    address: text('address').notNull().default(''),
    managerUserId: uuid('manager_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_warehouses_org_code').on(table.organizationId, table.code)],
);

export const warehouseLocations = pgTable(
  'warehouse_locations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'cascade' }).notNull(),
    locationCode: varchar('location_code', { length: 40 }).notNull(),
    nameLo: varchar('name_lo', { length: 160 }).notNull(),
    nameEn: varchar('name_en', { length: 160 }).notNull().default(''),
    zoneType: varchar('zone_type', { length: 30 }).notNull().default('STORAGE'), // STORAGE | RECEIVING | DISPATCH | QUARANTINE
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_wh_loc_code').on(table.warehouseId, table.locationCode)],
);

export const inventoryBatches = pgTable(
  'inventory_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    productId: uuid('product_id').references(() => products.id).notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id).notNull(),
    batchNumber: varchar('batch_number', { length: 80 }).notNull(),
    manufactureDate: varchar('manufacture_date', { length: 10 }),
    expiryDate: varchar('expiry_date', { length: 10 }),
    unitCostBase: numeric('unit_cost_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    remainingQuantity: numeric('remaining_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_inv_batch').on(table.organizationId, table.productId, table.warehouseId, table.batchNumber)],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    movementNumber: varchar('movement_number', { length: 50 }).notNull(),
    movementType: varchar('movement_type', { length: 30 }).notNull(), // RECEIPT | ISSUE | TRANSFER_OUT | TRANSFER_IN | ADJUSTMENT_IN | ADJUSTMENT_OUT | RETURN_IN | RETURN_OUT
    productId: uuid('product_id').references(() => products.id).notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id).notNull(),
    locationId: uuid('location_id').references(() => warehouseLocations.id),
    batchId: uuid('batch_id').references(() => inventoryBatches.id),
    movementDate: varchar('movement_date', { length: 10 }).notNull(),
    quantityDelta: numeric('quantity_delta', { precision: 18, scale: 4 }).notNull(), // + for inbound, - for outbound
    unitCostBase: numeric('unit_cost_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalCostBase: numeric('total_cost_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    balanceAfter: numeric('balance_after', { precision: 18, scale: 4 }).notNull(),
    sourceEntityType: varchar('source_entity_type', { length: 60 }).notNull().default(''),
    sourceEntityId: varchar('source_entity_id', { length: 80 }).notNull().default(''),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    reason: text('reason').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('POSTED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_stock_mov_org_num').on(table.organizationId, table.movementNumber),
    index('idx_stock_mov_prod_wh').on(table.productId, table.warehouseId, table.movementDate),
  ],
);

export const stockBalances = pgTable(
  'stock_balances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    productId: uuid('product_id').references(() => products.id).notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id).notNull(),
    onHandQuantity: numeric('on_hand_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    reservedQuantity: numeric('reserved_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    availableQuantity: numeric('available_quantity', { precision: 18, scale: 4 }).notNull().default('0.0000'),
    weightedAvgCostBase: numeric('weighted_avg_cost_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    totalValueBase: numeric('total_value_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    lastMovementAt: timestamp('last_movement_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_stock_bal_prod_wh').on(table.organizationId, table.productId, table.warehouseId)],
);

export const stockReservations = pgTable(
  'stock_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    productId: uuid('product_id').references(() => products.id).notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id).notNull(),
    sourceEntityType: varchar('source_entity_type', { length: 50 }).notNull(), // SALES_ORDER | STOCK_TRANSFER
    sourceEntityId: varchar('source_entity_id', { length: 80 }).notNull(),
    reservedQuantity: numeric('reserved_quantity', { precision: 18, scale: 4 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'), // ACTIVE | FULFILLED | RELEASED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_stock_res_prod_wh').on(table.productId, table.warehouseId, table.status)],
);

export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    transferNumber: varchar('transfer_number', { length: 50 }).notNull(),
    fromWarehouseId: uuid('from_warehouse_id').references(() => warehouses.id).notNull(),
    toWarehouseId: uuid('to_warehouse_id').references(() => warehouses.id).notNull(),
    productId: uuid('product_id').references(() => products.id).notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitCostBase: numeric('unit_cost_base', { precision: 20, scale: 2 }).notNull().default('0.00'),
    transferDate: varchar('transfer_date', { length: 10 }).notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    dispatchedByUserId: uuid('dispatched_by_user_id').references(() => users.id),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    receivedByUserId: uuid('received_by_user_id').references(() => users.id),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    outMovementId: uuid('out_movement_id').references(() => stockMovements.id),
    inMovementId: uuid('in_movement_id').references(() => stockMovements.id),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('REQUESTED'), // REQUESTED | APPROVED | DISPATCHED | IN_TRANSIT | RECEIVED | CLOSED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_stock_transfers_org_num').on(table.organizationId, table.transferNumber)],
);

export const stockCounts = pgTable(
  'stock_counts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    countNumber: varchar('count_number', { length: 50 }).notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id).notNull(),
    productId: uuid('product_id').references(() => products.id).notNull(),
    countDate: varchar('count_date', { length: 10 }).notNull(),
    systemQuantity: numeric('system_quantity', { precision: 18, scale: 4 }).notNull(),
    countedQuantity: numeric('counted_quantity', { precision: 18, scale: 4 }).notNull(),
    varianceQuantity: numeric('variance_quantity', { precision: 18, scale: 4 }).notNull(),
    adjustmentMovementId: uuid('adjustment_movement_id').references(() => stockMovements.id),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    reason: text('reason').notNull().default(''),
    countedByUserId: uuid('counted_by_user_id').references(() => users.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'), // DRAFT | SUBMITTED | APPROVED | POSTED | REJECTED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_stock_counts_org_num').on(table.organizationId, table.countNumber)],
);

export const inventoryValuations = pgTable(
  'inventory_valuations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    valuationDate: varchar('valuation_date', { length: 10 }).notNull(),
    productId: uuid('product_id').references(() => products.id).notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id).notNull(),
    valuationMethod: varchar('valuation_method', { length: 30 }).notNull(),
    quantityOnHand: numeric('quantity_on_hand', { precision: 18, scale: 4 }).notNull(),
    unitCostBase: numeric('unit_cost_base', { precision: 20, scale: 2 }).notNull(),
    totalValuationBase: numeric('total_valuation_base', { precision: 20, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('SNAPSHOT'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_inv_val_date').on(table.organizationId, table.valuationDate)],
);

// --- 4F. INTEGRATION EVENTS, TRANSACTIONAL OUTBOX & IDEMPOTENCY (3 TABLES) ---

export const domainEvents = pgTable(
  'domain_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    eventType: varchar('event_type', { length: 80 }).notNull(),
    aggregateType: varchar('aggregate_type', { length: 60 }).notNull(),
    aggregateId: varchar('aggregate_id', { length: 80 }).notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    correlationId: varchar('correlation_id', { length: 128 }).notNull().default(''),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_domain_events_type').on(table.organizationId, table.eventType, table.occurredAt)],
);

export const transactionalOutbox = pgTable(
  'transactional_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    topic: varchar('topic', { length: 80 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    deadLetterAt: timestamp('dead_letter_at', { withTimezone: true }),
    lastError: text('last_error').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('PENDING'), // PENDING | PROCESSED | FAILED | DEAD_LETTER
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_outbox_idem').on(table.organizationId, table.idempotencyKey),
    index('idx_outbox_status').on(table.status, table.createdAt),
  ],
);

export const idempotencyRecords = pgTable(
  'idempotency_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    scope: varchar('scope', { length: 60 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    responseStatus: integer('response_status').notNull().default(200),
    responseEntityId: varchar('response_entity_id', { length: 80 }).notNull().default(''),
    responsePayloadJson: jsonb('response_payload_json').$type<Record<string, unknown>>().notNull().default({}),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('COMPLETED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_idempotency_scope_key').on(table.organizationId, table.scope, table.idempotencyKey)],
);

// ============================================================================
// V4.1 ADDITIVE TABLES: MASTER EMPLOYEE DATA IMPORT & HR STAGING CENTER
// ============================================================================

export const employeeImportBatches = pgTable(
  'employee_import_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    officeId: uuid('office_id').references(() => offices.id),
    departmentId: uuid('department_id').references(() => departments.id),
    batchCode: varchar('batch_code', { length: 40 }).notNull().unique(),
    sourceFilename: text('source_filename').notNull(),
    sourceFormat: varchar('source_format', { length: 20 }).notNull().default('XLSX'), // XLSX | CSV | JSON
    fileSha256: varchar('file_sha256', { length: 64 }).notNull(),
    expectedHeadcount: integer('expected_headcount').notNull().default(103),
    worksheetCount: integer('worksheet_count').notNull().default(1),
    totalRawRows: integer('total_raw_rows').notNull().default(0),
    uniqueEmployeeCount: integer('unique_employee_count').notNull().default(0),
    readyCount: integer('ready_count').notNull().default(0),
    pendingReviewCount: integer('pending_review_count').notNull().default(0),
    duplicateCount: integer('duplicate_count').notNull().default(0),
    incompleteCount: integer('incomplete_count').notNull().default(0),
    missingEmailCount: integer('missing_email_count').notNull().default(0),
    invalidEmailCount: integer('invalid_email_count').notNull().default(0),
    conflictCount: integer('conflict_count').notNull().default(0),
    committedCount: integer('committed_count').notNull().default(0),
    restrictedColumnsBlockedJson: jsonb('restricted_columns_blocked_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    reconciliationReportJson: jsonb('reconciliation_report_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    uploadedByUserId: uuid('uploaded_by_user_id'),
    committedByUserId: uuid('committed_by_user_id'),
    committedAt: timestamp('committed_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('STAGED'), // STAGED | PARTIALLY_COMMITTED | COMMITTED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_emp_import_batches_org_status').on(table.organizationId, table.status, table.createdAt),
  ],
);

export const employeeImportStagingRows = pgTable(
  'employee_import_staging_rows',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    batchId: uuid('batch_id')
      .references(() => employeeImportBatches.id, { onDelete: 'cascade' })
      .notNull(),
    rowOrder: integer('row_order').notNull().default(0),
    worksheetName: varchar('worksheet_name', { length: 120 }).notNull().default('Sheet1'),
    sourceRowNumber: integer('source_row_number').notNull().default(0),
    dedupKey: varchar('dedup_key', { length: 180 }).notNull().default(''),
    rowStatus: varchar('row_status', { length: 30 }).notNull().default('PENDING_HR_REVIEW'), // READY | PENDING_HR_REVIEW | DUPLICATE | INCOMPLETE | CONFLICT | COMMITTED | SKIPPED
    employeeCode: varchar('employee_code', { length: 40 }).notNull().default(''),
    fullNameLo: text('full_name_lo').notNull().default(''),
    fullNameEn: text('full_name_en').notNull().default(''),
    rawOrgUnit: text('raw_org_unit').notNull().default(''),
    isBoardOfDirectors: boolean('is_board_of_directors').notNull().default(false),
    mappedDepartmentId: uuid('mapped_department_id').references(() => departments.id),
    mappedDepartmentCode: varchar('mapped_department_code', { length: 30 }).notNull().default(''),
    mappedOfficeId: uuid('mapped_office_id').references(() => offices.id),
    mappedOfficeCode: varchar('mapped_office_code', { length: 30 }).notNull().default(''),
    positionLo: text('position_lo').notNull().default(''),
    positionEn: text('position_en').notNull().default(''),
    officialEmail: text('official_email').notNull().default(''),
    employmentType: varchar('employment_type', { length: 30 }).notNull().default('FULL_TIME'),
    employmentStatus: varchar('employment_status', { length: 30 }).notNull().default('ACTIVE'),
    hireDate: varchar('hire_date', { length: 20 }).notNull().default(''),
    reportingManagerName: text('reporting_manager_name').notNull().default(''),
    confidentialPayloadEncrypted: text('confidential_payload_encrypted'),
    hasConfidentialData: boolean('has_confidential_data').notNull().default(false),
    restrictedFieldsStrippedJson: jsonb('restricted_fields_stripped_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    issuesJson: jsonb('issues_json')
      .$type<Array<{ code: string; severity: 'ERROR' | 'WARNING'; field?: string; messageLo: string; messageEn: string }>>()
      .notNull()
      .default([]),
    matchedEmployeeId: uuid('matched_employee_id').references(() => employees.id),
    committedEmployeeId: uuid('committed_employee_id').references(() => employees.id),
    resolutionNotes: text('resolution_notes').notNull().default(''),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_emp_import_rows_batch_status').on(table.batchId, table.rowStatus, table.rowOrder),
    index('idx_emp_import_rows_org_code').on(table.organizationId, table.employeeCode),
  ],
);

// ============================================================================
// V4.2 LAO LABOUR LAW LEAVE MANAGEMENT & APPEND-ONLY LEDGER TABLES
// (Backed by non-destructive migration 0007_v42_leave_compliance.sql)
// ============================================================================

export const leavePolicyVersions = pgTable(
  'leave_policy_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    leaveTypeId: uuid('leave_type_id')
      .references(() => leaveTypes.id, { onDelete: 'cascade' })
      .notNull(),
    leaveTypeCode: varchar('leave_type_code', { length: 40 }).notNull(),
    versionNumber: integer('version_number').notNull().default(1),
    category: varchar('category', { length: 30 }).notNull().default('STATUTORY'),
    policyNameLo: text('policy_name_lo').notNull(),
    policyNameEn: text('policy_name_en').notNull(),
    legalReference: text('legal_reference').notNull(),
    officialSourceUrl: text('official_source_url').notNull(),
    eligibilityCriteriaLo: text('eligibility_criteria_lo').notNull().default(''),
    eligibilityCriteriaEn: text('eligibility_criteria_en').notNull().default(''),
    minContinuousServiceDays: integer('min_continuous_service_days').notNull().default(0),
    dailyWorkerMinServiceDays: integer('daily_worker_min_service_days').notNull().default(0),
    entitlementDays: numeric('entitlement_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
    hazardousEntitlementDays: numeric('hazardous_entitlement_days', { precision: 6, scale: 2 }),
    minPostpartumDays: integer('min_postpartum_days'),
    maxHourlyPerDay: numeric('max_hourly_per_day', { precision: 5, scale: 2 }),
    effectiveFrom: varchar('effective_from', { length: 20 }).notNull(),
    effectiveTo: varchar('effective_to', { length: 20 }),
    employmentClassificationsJson: jsonb('employment_classifications_json')
      .$type<string[]>()
      .notNull()
      .default(['MONTHLY_SALARIED']),
    requiredDocumentsLo: text('required_documents_lo').notNull().default(''),
    requiredDocumentsEn: text('required_documents_en').notNull().default(''),
    requiresMedicalCertificate: boolean('requires_medical_certificate').notNull().default(false),
    isMedicalConfidential: boolean('is_medical_confidential').notNull().default(false),
    countingMethod: varchar('counting_method', { length: 30 }).notNull().default('WORKING_DAYS'),
    salaryTreatment: varchar('salary_treatment', { length: 30 }).notNull().default('FULL_PAY'),
    socialSecurityTreatmentLo: text('social_security_treatment_lo').notNull().default(''),
    socialSecurityTreatmentEn: text('social_security_treatment_en').notNull().default(''),
    approvalWorkflowStepsJson: jsonb('approval_workflow_steps_json')
      .$type<string[]>()
      .notNull()
      .default(['DEPT_MANAGER', 'HR_VERIFICATION']),
    directorApprovalThresholdDays: integer('director_approval_threshold_days'),
    maxCarryForwardDays: numeric('max_carry_forward_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
    allowEmployerUnusedCompensation: boolean('allow_employer_unused_compensation').notNull().default(false),
    allowAutoExpiry: boolean('allow_auto_expiry').notNull().default(false),
    deductsFromAnnualLeave: boolean('deducts_from_annual_leave').notNull().default(false),
    legalVerificationStatus: varchar('legal_verification_status', { length: 30 })
      .notNull()
      .default('LEGAL_REVIEW_REQUIRED'),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedByEmail: varchar('verified_by_email', { length: 255 }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    verificationNotes: text('verification_notes').notNull().default(''),
    isActive: boolean('is_active').notNull().default(false),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_leave_policy_version').on(table.organizationId, table.leaveTypeCode, table.versionNumber),
    index('idx_leave_policy_versions_lookup').on(
      table.organizationId,
      table.leaveTypeCode,
      table.isActive,
      table.effectiveFrom,
    ),
  ],
);

export const employeeWorkSchedules = pgTable(
  'employee_work_schedules',
  {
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
    employmentClassification: varchar('employment_classification', { length: 40 })
      .notNull()
      .default('MONTHLY_SALARIED'),
    workDaysMask: varchar('work_days_mask', { length: 30 }).notNull().default('1,2,3,4,5'),
    standardDailyMinutes: integer('standard_daily_minutes').notNull().default(480),
    hazardClassification: varchar('hazard_classification', { length: 30 }).notNull().default('STANDARD'),
    hazardApprovedBy: uuid('hazard_approved_by').references(() => users.id),
    hazardApprovedAt: timestamp('hazard_approved_at', { withTimezone: true }),
    hazardJustification: text('hazard_justification').notNull().default(''),
    gender: varchar('gender', { length: 20 }).notNull().default('UNSPECIFIED'),
    reportingManagerEmployeeId: uuid('reporting_manager_employee_id').references(() => employees.id),
    needsHrVerification: boolean('needs_hr_verification').notNull().default(false),
    verificationIssuesJson: jsonb('verification_issues_json').$type<string[]>().notNull().default([]),
    effectiveFrom: varchar('effective_from', { length: 20 }).notNull().default('2026-01-01'),
    effectiveTo: varchar('effective_to', { length: 20 }),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [uniqueIndex('uq_employee_work_schedule').on(table.organizationId, table.employeeId)],
);

export const leaveEntitlements = pgTable(
  'leave_entitlements',
  {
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
    policyVersionId: uuid('policy_version_id').references(() => leavePolicyVersions.id),
    leaveYear: integer('leave_year').notNull(),
    grantedMinutes: integer('granted_minutes').notNull().default(0),
    grantedDays: numeric('granted_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
    eligibilityStatus: varchar('eligibility_status', { length: 40 }).notNull().default('ELIGIBLE'),
    eligibilityNotes: text('eligibility_notes').notNull().default(''),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    grantedBy: uuid('granted_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_leave_entitlement_idempotency').on(table.organizationId, table.idempotencyKey),
    index('idx_leave_entitlements_emp_year').on(table.organizationId, table.employeeId, table.leaveYear),
  ],
);

export const leaveRequestDays = pgTable(
  'leave_request_days',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    leaveRequestId: uuid('leave_request_id')
      .references(() => leaveRequests.id, { onDelete: 'cascade' })
      .notNull(),
    employeeId: uuid('employee_id')
      .references(() => employees.id, { onDelete: 'cascade' })
      .notNull(),
    workDate: varchar('work_date', { length: 20 }).notNull(),
    leaveYear: integer('leave_year').notNull(),
    dayOfWeek: integer('day_of_week').notNull(),
    dayStatus: varchar('day_status', { length: 30 }).notNull().default('COUNTED_LEAVE'),
    durationMode: varchar('duration_mode', { length: 20 }).notNull().default('FULL_DAY'),
    countedMinutes: integer('counted_minutes').notNull().default(0),
    countedDays: numeric('counted_days', { precision: 6, scale: 2 }).notNull().default('0.00'),
    holidayNameLo: text('holiday_name_lo'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_leave_request_day').on(table.leaveRequestId, table.workDate),
    index('idx_leave_request_days_emp_date').on(table.organizationId, table.employeeId, table.workDate),
  ],
);

export const leaveBalanceLedger = pgTable(
  'leave_balance_ledger',
  {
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
    leaveRequestId: uuid('leave_request_id').references(() => leaveRequests.id),
    policyVersionId: uuid('policy_version_id').references(() => leavePolicyVersions.id),
    entryType: varchar('entry_type', { length: 40 }).notNull(),
    deltaMinutes: integer('delta_minutes').notNull(),
    deltaDays: numeric('delta_days', { precision: 6, scale: 2 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 180 }).notNull(),
    reason: text('reason').notNull().default(''),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_leave_balance_ledger_idem').on(table.organizationId, table.idempotencyKey),
    index('idx_leave_balance_ledger_reconcile').on(
      table.organizationId,
      table.employeeId,
      table.leaveTypeId,
      table.leaveYear,
      table.createdAt,
    ),
  ],
);

export const leaveApprovals = pgTable(
  'leave_approvals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    leaveRequestId: uuid('leave_request_id')
      .references(() => leaveRequests.id, { onDelete: 'cascade' })
      .notNull(),
    stepOrder: integer('step_order').notNull().default(1),
    stepRole: varchar('step_role', { length: 40 }).notNull(),
    actorUserId: uuid('actor_user_id')
      .references(() => users.id)
      .notNull(),
    actorEmail: varchar('actor_email', { length: 255 }).notNull(),
    actorRole: varchar('actor_role', { length: 40 }).notNull(),
    action: varchar('action', { length: 30 }).notNull(),
    delegatedToUserId: uuid('delegated_to_user_id').references(() => users.id),
    comment: text('comment').notNull().default(''),
    isEmergencyOverride: boolean('is_emergency_override').notNull().default(false),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_leave_approvals_req').on(table.leaveRequestId, table.stepOrder, table.decidedAt)],
);

export const leaveAttachments = pgTable(
  'leave_attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    leaveRequestId: uuid('leave_request_id')
      .references(() => leaveRequests.id, { onDelete: 'cascade' })
      .notNull(),
    employeeId: uuid('employee_id')
      .references(() => employees.id, { onDelete: 'cascade' })
      .notNull(),
    vaultDocumentId: uuid('vault_document_id').references(() => vaultDocuments.id),
    fileName: varchar('file_name', { length: 200 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    documentCategory: varchar('document_category', { length: 40 }).notNull().default('GENERAL_SUPPORTING'),
    isMedicalConfidential: boolean('is_medical_confidential').notNull().default(false),
    scanStatus: varchar('scan_status', { length: 20 }).notNull().default('CLEAN'),
    uploadedByUserId: uuid('uploaded_by_user_id')
      .references(() => users.id)
      .notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_leave_attachments_req').on(table.leaveRequestId)],
);

export const leaveAdjustments = pgTable(
  'leave_adjustments',
  {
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
    adjustmentType: varchar('adjustment_type', { length: 40 }).notNull(),
    deltaMinutes: integer('delta_minutes').notNull(),
    deltaDays: numeric('delta_days', { precision: 6, scale: 2 }).notNull(),
    reason: text('reason').notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .references(() => users.id)
      .notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    decisionReason: text('decision_reason').notNull().default(''),
    status: varchar('status', { length: 30 }).notNull().default('PENDING_APPROVAL'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_leave_adjustments_emp').on(table.organizationId, table.employeeId, table.leaveYear, table.status),
  ],
);

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    entityType: varchar('entity_type', { length: 60 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    recipientUserId: uuid('recipient_user_id')
      .references(() => users.id)
      .notNull(),
    channel: varchar('channel', { length: 20 }).notNull().default('IN_APP'),
    titleLo: text('title_lo').notNull(),
    titleEn: text('title_en').notNull(),
    messageLo: text('message_lo').notNull(),
    messageEn: text('message_en').notNull(),
    medicalSanitized: boolean('medical_sanitized').notNull().default(true),
    retryCount: integer('retry_count').notNull().default(0),
    maxRetries: integer('max_retries').notNull().default(3),
    lastError: text('last_error'),
    status: varchar('status', { length: 20 }).notNull().default('QUEUED'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_notification_outbox_status').on(table.organizationId, table.status, table.nextAttemptAt)],
);

// ============================================================================
// GPS LOCATION ATTENDANCE & GEOFENCING (V4.2 — 17°58'02.29"N 102°36'56.93"E)
// ============================================================================

export const gpsGeofenceZones = pgTable(
  'gps_geofence_zones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id)
      .notNull(),
    officeId: uuid('office_id')
      .references(() => offices.id)
      .notNull(),
    zoneCode: varchar('zone_code', { length: 40 }).notNull().unique(),
    nameLo: text('name_lo').notNull(),
    nameEn: text('name_en').notNull(),
    dmsLabel: varchar('dms_label', { length: 64 }).notNull(),
    latitude: numeric('latitude', { precision: 10, scale: 6 }).notNull(),
    longitude: numeric('longitude', { precision: 10, scale: 6 }).notNull(),
    radiusMeters: integer('radius_meters').notNull().default(150),
    maxAccuracyMeters: integer('max_accuracy_meters').notNull().default(250),
    strictGeofence: boolean('strict_geofence').notNull().default(true),
    allowOutOfRangeWithReason: boolean('allow_out_of_range_with_reason').notNull().default(true),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_gps_geofence_zones_org_office').on(table.organizationId, table.officeId, table.status)],
);

export const gpsAttendancePunches = pgTable(
  'gps_attendance_punches',
  {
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
    zoneId: uuid('zone_id').references(() => gpsGeofenceZones.id),
    dailyRecordId: uuid('daily_record_id').references(() => attendanceDailyRecords.id),
    rawEventId: uuid('raw_event_id').references(() => attendanceRawEvents.id),
    workDate: varchar('work_date', { length: 20 }).notNull(),
    punchType: varchar('punch_type', { length: 20 }).notNull().default('CHECK_IN'),
    punchedAt: timestamp('punched_at', { withTimezone: true }).notNull(),
    latitude: numeric('latitude', { precision: 10, scale: 6 }).notNull(),
    longitude: numeric('longitude', { precision: 10, scale: 6 }).notNull(),
    accuracyMeters: numeric('accuracy_meters', { precision: 8, scale: 1 }),
    anchorLatitude: numeric('anchor_latitude', { precision: 10, scale: 6 }).notNull(),
    anchorLongitude: numeric('anchor_longitude', { precision: 10, scale: 6 }).notNull(),
    geofenceRadiusMeters: integer('geofence_radius_meters').notNull().default(150),
    distanceMeters: numeric('distance_meters', { precision: 10, scale: 1 }).notNull(),
    geofenceStatus: varchar('geofence_status', { length: 30 }).notNull().default('IN_GEOFENCE'),
    note: text('note').notNull().default(''),
    deviceUserAgent: text('device_user_agent').notNull().default(''),
    ipAddress: varchar('ip_address', { length: 64 }).notNull().default(''),
    createdBy: uuid('created_by'),
    status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_gps_attendance_punches_emp_date').on(table.organizationId, table.employeeId, table.workDate),
    index('idx_gps_attendance_punches_punched_at').on(table.organizationId, table.punchedAt),
  ],
);





