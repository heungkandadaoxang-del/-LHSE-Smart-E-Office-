import { OrganizationTaxPayrollConfig } from '../db/schema.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { WorkflowAction, WorkflowStatus } from '../phase0/workflowEngine.ts';

export type WorkspaceMode = 'unauthenticated' | 'live' | 'demo';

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
  status: string;
  lastLoginAt: string | null;
  version: number;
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
