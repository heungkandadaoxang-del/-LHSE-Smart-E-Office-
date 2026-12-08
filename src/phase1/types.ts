import { OrganizationTaxPayrollConfig } from '../db/schema.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { WorkflowAction, WorkflowStatus } from '../phase0/workflowEngine.ts';

export type WorkspaceMode = 'unauthenticated' | 'live' | 'demo';

export type MfaState = 'NOT_ENROLLED' | 'PENDING_ENROLLMENT' | 'ENROLLED' | 'RESET_PENDING' | 'DISABLED';

export interface OrganizationRecord {
  id: string;
  code: string;
  nameLo: string;
  nameEn: string;
  defaultLanguage: string;
  secondaryLanguage: string;
  timezone: string;
  currency: string;
  targetHeadcount: number;
  taxConfigJson: OrganizationTaxPayrollConfig;
  status: string;
  version: number;
  updatedAt: string;
}

export interface OfficeRecord {
  id: string;
  organizationId: string;
  code: string;
  nameLo: string;
  nameEn: string;
  provinceLo: string;
  provinceEn: string;
  addressLo: string;
  addressEn: string;
  roleSummaryLo: string;
  roleSummaryEn: string;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentRecord {
  id: string;
  organizationId: string;
  officeId: string | null;
  code: string;
  nameLo: string;
  nameEn: string;
  focusLo: string;
  focusEn: string;
  headcountTarget: number;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeRecord {
  id: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  employeeCode: string;
  fullNameLo: string;
  fullNameEn: string;
  email: string;
  phone: string;
  positionLo: string;
  positionEn: string;
  employmentType: 'FULL_TIME' | 'CONTRACT' | 'PROBATION';
  reportingManagerId: string | null;
  hireDate: string;
  photoDataUrl?: string | null;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeAssignmentRecord {
  id: string;
  organizationId: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  positionLo: string;
  positionEn: string;
  reportingManagerId: string | null;
  changeType: 'HIRE' | 'OFFICE_TRANSFER' | 'DEPT_REASSIGNMENT' | 'POSITION_CHANGE' | 'MANAGER_CHANGE';
  effectiveDate: string;
  endDate: string | null;
  reason: string;
  isCurrent: boolean;
  status: string;
  version: number;
  createdAt: string;
}

export interface WorkflowRequestRecord {
  id: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  requestCode: string;
  moduleCode: 'HR_LEAVE' | 'PROCUREMENT_PR' | 'EXPENSE_CLAIM' | 'EMPLOYEE_TRANSFER' | 'FLY_ASH_DISPATCH';
  titleLo: string;
  titleEn: string;
  description: string;
  amountLak: string | null;
  requesterUserId: string | null;
  requesterName: string;
  currentApproverRole: RoleCode;
  lastActionReason: string | null;
  status: WorkflowStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserAccountRecord {
  id: string;
  uid: string;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
  email: string;
  displayName: string;
  roleCode: RoleCode;
  mfaVerified: boolean;
  mfaEnabled?: boolean;
  mfaState?: MfaState;
  mfaVerifiedAt?: string | null;
  sessionId?: string | null;
  stepUpVerified?: boolean;
  stepUpExpiresAt?: string | null;
  status: string;
  lastLoginAt: string | null;
  version: number;
}

export interface SessionRecord {
  id: string;
  userId: string;
  firebaseUid: string;
  deviceLabel: string;
  ipAddress: string;
  expiresAt: string;
  lastActivityAt: string;
  mfaVerifiedAt: string | null;
  mfaMethod: 'FIREBASE_2FA' | 'TOTP' | 'NONE';
  stepUpVerifiedAt: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  createdAt: string;
  isCurrent?: boolean;
}

export interface MfaStatusResponse {
  mfaState: MfaState;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  mfaVerifiedAt: string | null;
  method: 'FIREBASE_2FA' | 'TOTP' | 'NONE';
  sessionId: string | null;
  sessionBound: boolean;
  stepUpVerified: boolean;
  stepUpExpiresAt: string | null;
  encryptionMode?: 'GCP_KMS' | 'EXTERNAL_ENV_KEK' | 'DEV_FALLBACK_ONLY';
}

export interface MfaSetupResponse {
  secret: string;
  otpauthUri: string;
  issuer: string;
  accountEmail: string;
  mfaState: MfaState;
  recoveryCode?: string;
}

export interface AuditLogRecord {
  id: string;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  summaryLo: string;
  summaryEn: string;
  metadataJson?: Record<string, unknown> | null;
  status: string;
  createdAt: string;
}

export interface DashboardPayload {
  organization: OrganizationRecord;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  employees: EmployeeRecord[];
  workflows: WorkflowRequestRecord[];
  recentAudits: AuditLogRecord[];
  usersCount: number;
  unreadNotificationsCount?: number;
}

export interface WorkflowTransitionPayload {
  action: WorkflowAction;
  reason?: string;
}

export interface ApprovalActionRecord {
  id: string;
  workflowRequestId: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  fromStatus: string;
  toStatus: string;
  comment: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  chainedCount: number;
  brokenIds: string[];
}

export type CorrespondenceDirection = 'INCOMING' | 'OUTGOING';
export type CorrespondencePriority = 'NORMAL' | 'URGENT' | 'CONFIDENTIAL';
export type CorrespondenceStatus = 'REGISTERED' | 'IN_REVIEW' | 'DISPATCHED' | 'ARCHIVED';

export interface CorrespondenceRecord {
  id: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  documentNo: string;
  direction: CorrespondenceDirection;
  subjectLo: string;
  subjectEn: string;
  senderOrg: string;
  recipientOrg: string;
  referenceNo: string;
  priority: CorrespondencePriority;
  documentDate: string;
  dueDate: string | null;
  assignedToName: string;
  summary: string;
  status: CorrespondenceStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type DocumentClassification = 'PUBLIC' | 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';
export type DocumentCategory = 'POLICY' | 'CONTRACT' | 'FINANCE' | 'HR' | 'OPERATIONS' | 'AUDIT';

export interface VaultDocumentRecord {
  id: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  docCode: string;
  titleLo: string;
  titleEn: string;
  category: DocumentCategory;
  classification: DocumentClassification;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider?: 'GCS_PRIVATE' | 'LOCAL_PRIVATE_ENCRYPTED' | 'METADATA_ONLY' | 'UNAVAILABLE';
  scanStatus?:
    | 'UPLOADING'
    | 'QUARANTINED'
    | 'SCANNING'
    | 'CLEAN'
    | 'INFECTED'
    | 'SCAN_FAILED'
    | 'CLEAN_STATIC_CHECKS'
    | 'EXTERNAL_AV_BLOCKED';
  quarantineReason?: string | null;
  archivedAt?: string | null;
  currentVersionNumber?: number;
  hasBinaryFile?: boolean;
  description: string;
  retentionUntil: string | null;
  ownerUserId: string | null;
  ownerName: string;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface VaultDocumentVersionRecord {
  id: string;
  documentId: string;
  versionNumber: number;
  fileName: string;
  detectedMimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: string;
  storageGeneration?: string | null;
  scanStatus: string;
  scannerEngine?: string;
  scannedAt?: string | null;
  scanNotes: string;
  status: string;
  createdAt: string;
}

export interface VaultDocumentAccessLogRecord {
  id: string;
  documentId: string;
  versionNumber: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  ipAddress: string;
  correlationId: string;
  createdAt: string;
}

export interface VaultInfrastructureStatus {
  gcsBucketConfigured: boolean;
  externalAvConfigured: boolean;
  activeStorageProvider: 'GCS_PRIVATE' | 'LOCAL_PRIVATE_ENCRYPTED' | 'METADATA_ONLY' | 'UNAVAILABLE';
  gcsStatus: 'CONFIGURED' | 'CONNECTED' | 'IMPLEMENTED' | 'VERIFIED' | 'PARTIAL' | 'BLOCKED' | 'FAILED';
  gcsDetail?: string;
  malwareScannerStatus: 'CONFIGURED' | 'CONNECTED' | 'IMPLEMENTED' | 'VERIFIED' | 'PARTIAL' | 'BLOCKED' | 'FAILED';
  malwareScannerDetail?: string;
}

export type MeetingType = 'EXECUTIVE' | 'DEPARTMENT' | 'PROJECT' | 'AUDIT' | 'OPERATIONS';
export type MeetingStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface MeetingActionItem {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  done: boolean;
}

export interface MeetingRecord {
  id: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  meetingCode: string;
  titleLo: string;
  titleEn: string;
  meetingType: MeetingType;
  scheduledStart: string;
  scheduledEnd: string;
  location: string;
  meetingUrl: string;
  chairpersonName: string;
  attendeesText: string;
  agenda: string;
  minutes: string;
  actionItemsJson: MeetingActionItem[];
  organizerUserId: string | null;
  status: MeetingStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type NotificationCategory = 'WORKFLOW' | 'CORRESPONDENCE' | 'DOCUMENT' | 'MEETING' | 'SECURITY' | 'SYSTEM';
export type NotificationSeverity = 'INFO' | 'WARNING' | 'URGENT';

export interface NotificationRecord {
  id: string;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
  recipientUserId: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  titleLo: string;
  titleEn: string;
  messageLo: string;
  messageEn: string;
  targetRoute: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  status: string;
  createdAt: string;
}
