import { RoleCode } from '../phase0/policyEngine.ts';
import { HrmReportCode, PayrollRunStatus } from './types.ts';

/**
 * LHSE Smart E-Office V3.0 — Phase 3 HRM, Attendance & Payroll Security Policy (RBAC + ABAC + SoD + Field-Level).
 *
 * Critical Security Guarantees (Section 20):
 * 1. IT Administrator (`SUPER_ADMIN`) CANNOT read unrestricted employee salary structures, payroll items,
 *    bank accounts, national IDs, or private HR files unless explicitly granted (denied by default).
 * 2. Employees (`EMPLOYEE`) may view/create ONLY their own attendance, leave, OT, welfare, business trip,
 *    private profile, and payslips.
 * 3. Department Managers (`DEPT_MANAGER`) are strictly isolated to their own department (`departmentId`).
 * 4. Internal Auditors (`INTERNAL_AUDITOR`) have organization-wide READ-ONLY access and are blocked from all mutations (SOD-03).
 * 5. Payroll lifecycle transitions enforce strict Separation of Duties (SoD) and Step-Up MFA.
 */

export interface HrmActorContext {
  id: string;
  email: string;
  roleCode: RoleCode;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
  mfaVerified: boolean;
  stepUpVerified: boolean;
  linkedEmployeeId?: string | null;
}

export interface HrmPolicyDecision {
  allowed: boolean;
  code: string;
  reason: string;
}

const HR_ROLES: RoleCode[] = ['HR_MANAGER', 'HR_OFFICER'];
const FINANCE_ROLES: RoleCode[] = ['FINANCE_MANAGER', 'FINANCE_OFFICER', 'PAYROLL_OFFICER'];
const EXECUTIVE_ROLES: RoleCode[] = ['EXECUTIVE_MD'];

export function isSensitiveCompensationAuthorized(role: RoleCode): boolean {
  return (
    role === 'EXECUTIVE_MD' ||
    role === 'HR_MANAGER' ||
    role === 'FINANCE_MANAGER' ||
    role === 'FINANCE_OFFICER' ||
    role === 'PAYROLL_OFFICER' ||
    role === 'INTERNAL_AUDITOR'
  );
}

/**
 * Evaluates whether an actor may view an employee's CONFIDENTIAL PRIVATE PROFILE (national ID, passport, bank, DOB).
 * Explicitly blocks IT Admin (`SUPER_ADMIN`), cross-department managers, and other employees.
 */
export function canReadEmployeePrivateProfile(
  actor: HrmActorContext,
  targetEmployee: { id: string; email?: string; organizationId: string; officeId: string; departmentId: string },
): HrmPolicyDecision {
  if (actor.organizationId !== targetEmployee.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization access is denied.' };
  }
  // Self access allowed
  const isSelf =
    (actor.linkedEmployeeId && actor.linkedEmployeeId === targetEmployee.id) ||
    (targetEmployee.email && targetEmployee.email.toLowerCase() === actor.email.toLowerCase());
  if (isSelf) {
    return { allowed: true, code: 'ALLOW_SELF', reason: 'Employee viewing own private profile.' };
  }
  // IT Admin explicitly blocked from unrestricted private HR data
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_PRIVATE_HR',
      reason: 'IT Administrator is blocked from accessing confidential employee private profiles and bank records.',
    };
  }
  if (
    HR_ROLES.includes(actor.roleCode) ||
    FINANCE_ROLES.includes(actor.roleCode) ||
    EXECUTIVE_ROLES.includes(actor.roleCode) ||
    actor.roleCode === 'INTERNAL_AUDITOR'
  ) {
    return { allowed: true, code: 'ALLOW_AUTHORIZED_ROLE', reason: 'Authorized HR/Finance/Executive/Audit access.' };
  }
  return {
    allowed: false,
    code: 'DENY_PRIVATE_PROFILE_SCOPE',
    reason: `Role ${actor.roleCode} is not authorized to view another employee's confidential private profile.`,
  };
}

export function canMutateEmployeePrivateProfile(
  actor: HrmActorContext,
  targetEmployee: { organizationId: string },
): HrmPolicyDecision {
  if (actor.organizationId !== targetEmployee.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization mutation denied.' };
  }
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor is read-only (SOD-03).' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_PRIVATE_HR',
      reason: 'IT Administrator cannot modify confidential employee private profiles or bank details.',
    };
  }
  if (actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER' || actor.roleCode === 'EXECUTIVE_MD') {
    return { allowed: true, code: 'ALLOW_HR_MUTATE', reason: 'Authorized HR/Executive private profile update.' };
  }
  return { allowed: false, code: 'DENY_ROLE_SCOPE', reason: 'Only authorized HR personnel may update private profiles.' };
}

/**
 * Evaluates access to salary structures, contract salaries, and payroll items.
 * Explicitly blocks IT Admin (`SUPER_ADMIN`), Dept Managers, and other employees.
 */
export function canReadCompensationOrPayslip(
  actor: HrmActorContext,
  target: { employeeId: string; employeeEmail?: string; organizationId: string; officeId?: string; departmentId?: string },
): HrmPolicyDecision {
  if (actor.organizationId !== target.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization payroll access denied.' };
  }
  const isSelf =
    (actor.linkedEmployeeId && actor.linkedEmployeeId === target.employeeId) ||
    (target.employeeEmail && target.employeeEmail.toLowerCase() === actor.email.toLowerCase());
  if (isSelf) {
    return { allowed: true, code: 'ALLOW_SELF_PAYSLIP', reason: 'Employee accessing own payslip/compensation.' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_PAYROLL',
      reason: 'IT Administrator is strictly blocked from accessing employee salary and payroll records.',
    };
  }
  if (isSensitiveCompensationAuthorized(actor.roleCode)) {
    return { allowed: true, code: 'ALLOW_COMPENSATION_ROLE', reason: 'Authorized HR/Finance/Executive/Audit role.' };
  }
  return {
    allowed: false,
    code: 'DENY_PAYROLL_SCOPE',
    reason: `Role ${actor.roleCode} cannot view another employee's salary or payslip.`,
  };
}

/**
 * Evaluates read access to scoped HRM operational records (attendance, leave, OT, performance, training, welfare, trips).
 */
export function canReadHrmOperationalRecord(
  actor: HrmActorContext,
  record: {
    organizationId: string;
    officeId: string;
    departmentId: string;
    employeeId?: string;
    requesterUserId?: string | null;
  },
): HrmPolicyDecision {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization access denied.' };
  }
  if (
    actor.roleCode === 'EXECUTIVE_MD' ||
    actor.roleCode === 'HR_MANAGER' ||
    actor.roleCode === 'HR_OFFICER' ||
    actor.roleCode === 'FINANCE_MANAGER' ||
    actor.roleCode === 'FINANCE_OFFICER' ||
    actor.roleCode === 'PAYROLL_OFFICER' ||
    actor.roleCode === 'INTERNAL_AUDITOR'
  ) {
    return { allowed: true, code: 'ALLOW_ORG_HRM_READ', reason: 'Organization-level HRM read access.' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_HR_RECORDS',
      reason: 'IT Administrator cannot browse personal HR attendance, leave, or evaluation records.',
    };
  }
  if (
    actor.roleCode === 'DEPT_MANAGER' ||
    actor.roleCode === 'PROCUREMENT_OFFICER' ||
    actor.roleCode === 'FLY_ASH_SUPERVISOR'
  ) {
    if (actor.roleCode === 'DEPT_MANAGER') {
      if (actor.departmentId && actor.departmentId === record.departmentId) {
        return { allowed: true, code: 'ALLOW_DEPT_SCOPE', reason: 'Department manager within department scope.' };
      }
      return {
        allowed: false,
        code: 'DENY_CROSS_DEPARTMENT',
        reason: 'Department manager cannot access HRM records outside their assigned department.',
      };
    }
  }
  // Employee self-only
  const isOwner =
    (record.requesterUserId && record.requesterUserId === actor.id) ||
    (actor.linkedEmployeeId && record.employeeId && actor.linkedEmployeeId === record.employeeId);
  if (isOwner) {
    return { allowed: true, code: 'ALLOW_SELF', reason: 'Employee accessing own HRM record.' };
  }
  return {
    allowed: false,
    code: 'DENY_SELF_ONLY',
    reason: 'Employees may only view their own HRM records.',
  };
}

/**
 * Evaluates approval authorization for Leave, Overtime, Welfare, and Business Trip requests (including SoD).
 */
export function canApproveHrmRequest(
  actor: HrmActorContext,
  record: {
    organizationId: string;
    officeId: string;
    departmentId: string;
    requesterUserId?: string | null;
    employeeId?: string;
  },
): HrmPolicyDecision {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization approval denied.' };
  }
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor is read-only (SOD-03).' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return { allowed: false, code: 'DENY_IT_ADMIN_APPROVAL', reason: 'IT Administrator cannot approve HR requests.' };
  }
  // SoD: Cannot approve own request
  if (
    (record.requesterUserId && record.requesterUserId === actor.id) ||
    (actor.linkedEmployeeId && record.employeeId && actor.linkedEmployeeId === record.employeeId)
  ) {
    return {
      allowed: false,
      code: 'DENY_SOD_SELF_APPROVAL',
      reason: 'Separation of duties violation: requester cannot approve their own HRM request.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER') {
    return { allowed: true, code: 'ALLOW_EXECUTIVE_HR_APPROVAL', reason: 'Authorized executive/HR approval.' };
  }
  if (actor.roleCode === 'DEPT_MANAGER') {
    if (actor.departmentId && actor.departmentId === record.departmentId) {
      return { allowed: true, code: 'ALLOW_DEPT_APPROVAL', reason: 'Department manager within department scope.' };
    }
    return {
      allowed: false,
      code: 'DENY_CROSS_DEPARTMENT',
      reason: 'Department manager cannot approve requests belonging to another department.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_ROLE_SCOPE',
    reason: `Role ${actor.roleCode} is not permitted to approve HRM requests.`,
  };
}

/**
 * Evaluates Payroll Run lifecycle transitions with strict Role, Separation of Duties, and Step-Up MFA enforcement.
 * Lifecycle: DRAFT -> CALCULATED -> HR_REVIEWED -> FINANCE_REVIEWED -> APPROVED -> FINALIZED -> PAID
 */
export function evaluatePayrollTransitionAuthorization(params: {
  actor: HrmActorContext;
  currentStatus: PayrollRunStatus;
  targetStatus: PayrollRunStatus;
  runActors: {
    createdByUserId: string | null;
    hrReviewedByUserId: string | null;
    financeReviewedByUserId: string | null;
    approvedByUserId: string | null;
  };
}): HrmPolicyDecision {
  const { actor, currentStatus, targetStatus, runActors } = params;

  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor cannot modify payroll runs.' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return { allowed: false, code: 'DENY_IT_ADMIN_PAYROLL', reason: 'IT Administrator cannot operate payroll runs.' };
  }

  const ALLOWED_NEXT: Record<PayrollRunStatus, PayrollRunStatus[]> = {
    DRAFT: ['CALCULATED'],
    CALCULATED: ['HR_REVIEWED'],
    HR_REVIEWED: ['FINANCE_REVIEWED'],
    FINANCE_REVIEWED: ['APPROVED'],
    APPROVED: ['FINALIZED'],
    FINALIZED: ['PAID'],
    PAID: [],
  };

  if (!ALLOWED_NEXT[currentStatus]?.includes(targetStatus)) {
    return {
      allowed: false,
      code: 'INVALID_PAYROLL_TRANSITION',
      reason: `Cannot transition payroll run from ${currentStatus} to ${targetStatus}.`,
    };
  }

  if (targetStatus === 'CALCULATED') {
    if (!['HR_MANAGER', 'HR_OFFICER', 'FINANCE_MANAGER', 'EXECUTIVE_MD'].includes(actor.roleCode)) {
      return { allowed: false, code: 'DENY_ROLE_SCOPE', reason: 'Only HR/Finance/Executive may calculate payroll.' };
    }
    return { allowed: true, code: 'ALLOW_PAYROLL_CALCULATE', reason: 'Payroll calculation permitted.' };
  }

  if (targetStatus === 'HR_REVIEWED') {
    if (!['HR_MANAGER', 'EXECUTIVE_MD'].includes(actor.roleCode)) {
      return { allowed: false, code: 'DENY_ROLE_SCOPE', reason: 'Only HR Manager may complete HR payroll review.' };
    }
    if (runActors.createdByUserId && runActors.createdByUserId === actor.id) {
      return {
        allowed: false,
        code: 'DENY_SOD_PAYROLL_CREATOR_REVIEW',
        reason: 'Separation of duties: payroll preparer cannot also sign off HR review.',
      };
    }
    return { allowed: true, code: 'ALLOW_HR_REVIEW', reason: 'HR payroll review authorized.' };
  }

  if (targetStatus === 'FINANCE_REVIEWED') {
    if (!['FINANCE_MANAGER', 'FINANCE_OFFICER', 'PAYROLL_OFFICER', 'EXECUTIVE_MD'].includes(actor.roleCode)) {
      return { allowed: false, code: 'DENY_ROLE_SCOPE', reason: 'Only Finance Manager/Finance Officer/Payroll Officer may complete Finance review.' };
    }
    if (
      (runActors.createdByUserId && runActors.createdByUserId === actor.id) ||
      (runActors.hrReviewedByUserId && runActors.hrReviewedByUserId === actor.id)
    ) {
      return {
        allowed: false,
        code: 'DENY_SOD_PAYROLL_FINANCE_REVIEW',
        reason: 'Separation of duties: Finance reviewer must be independent from payroll creator and HR reviewer.',
      };
    }
    return { allowed: true, code: 'ALLOW_FINANCE_REVIEW', reason: 'Finance payroll review authorized.' };
  }

  if (targetStatus === 'APPROVED') {
    if (actor.roleCode !== 'EXECUTIVE_MD') {
      return { allowed: false, code: 'DENY_ROLE_SCOPE', reason: 'Only Managing Director (EXECUTIVE_MD) may approve payroll.' };
    }
    if (
      runActors.createdByUserId === actor.id ||
      runActors.hrReviewedByUserId === actor.id ||
      runActors.financeReviewedByUserId === actor.id
    ) {
      return {
        allowed: false,
        code: 'DENY_SOD_PAYROLL_APPROVAL',
        reason: 'Separation of duties: final payroll approver must be independent from preparer and reviewers.',
      };
    }
    if (!actor.mfaVerified || !actor.stepUpVerified) {
      return {
        allowed: false,
        code: 'DENY_STEP_UP_MFA_REQUIRED',
        reason: 'Session-bound Step-Up MFA verification (within 15 min) is required to approve payroll.',
      };
    }
    return { allowed: true, code: 'ALLOW_PAYROLL_APPROVE', reason: 'Executive payroll approval authorized.' };
  }

  if (targetStatus === 'FINALIZED' || targetStatus === 'PAID') {
    if (!['FINANCE_MANAGER', 'EXECUTIVE_MD'].includes(actor.roleCode)) {
      return {
        allowed: false,
        code: 'DENY_ROLE_SCOPE',
        reason: 'Only Finance Manager or Managing Director may finalize or mark payroll paid.',
      };
    }
    if (!actor.mfaVerified || !actor.stepUpVerified) {
      return {
        allowed: false,
        code: 'DENY_STEP_UP_MFA_REQUIRED',
        reason: 'Session-bound Step-Up MFA verification is required to finalize or disburse payroll.',
      };
    }
    return { allowed: true, code: `ALLOW_PAYROLL_${targetStatus}`, reason: `Payroll ${targetStatus} authorized.` };
  }

  return { allowed: false, code: 'DENY_ROLE_SCOPE', reason: 'Unauthorized payroll operation.' };
}

/**
 * Evaluates HRM Report & Export authorization (Section 25).
 * Payroll & Tax/SSO reports strictly require authorized compensation roles + Step-Up MFA for export.
 */
export function canAccessHrmReport(
  actor: HrmActorContext,
  reportCode: HrmReportCode,
  isExport: boolean,
): HrmPolicyDecision {
  const isPayrollReport =
    reportCode === 'MONTHLY_PAYROLL_SUMMARY' || reportCode === 'PAYROLL_TAX_SSO_REPORT';

  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_HR_REPORTS',
      reason: 'IT Administrator is not authorized to view or export confidential HRM/Payroll reports.',
    };
  }

  if (isPayrollReport) {
    if (!isSensitiveCompensationAuthorized(actor.roleCode)) {
      return {
        allowed: false,
        code: 'DENY_PAYROLL_REPORT_SCOPE',
        reason: `Role ${actor.roleCode} is not authorized to access payroll or tax/SSO reports.`,
      };
    }
    if (isExport && (!actor.mfaVerified || !actor.stepUpVerified)) {
      return {
        allowed: false,
        code: 'DENY_STEP_UP_MFA_REQUIRED',
        reason: 'Session-bound Step-Up MFA is required to export payroll or tax/SSO reports.',
      };
    }
    return { allowed: true, code: 'ALLOW_PAYROLL_REPORT', reason: 'Authorized payroll report access.' };
  }

  if (actor.roleCode === 'EMPLOYEE') {
    return {
      allowed: false,
      code: 'DENY_REPORT_ROLE_SCOPE',
      reason: 'Standard employees cannot generate organization-wide HRM reports.',
    };
  }

  return { allowed: true, code: 'ALLOW_HRM_REPORT', reason: 'Authorized HRM report access.' };
}

/**
 * V3.1 P0 — Restricts ZKTeco device LAN IPs, ports, serial numbers, agent endpoints,
 * device user PIN mappings, and batch import infrastructure strictly to authorized HR/IT/Exec/Audit.
 * Employees and unrelated department managers are DENIED by default.
 */
export function canReadAttendanceInfrastructure(actor: HrmActorContext): HrmPolicyDecision {
  if (
    actor.roleCode === 'EXECUTIVE_MD' ||
    actor.roleCode === 'HR_MANAGER' ||
    actor.roleCode === 'HR_OFFICER' ||
    actor.roleCode === 'SUPER_ADMIN' ||
    actor.roleCode === 'INTERNAL_AUDITOR'
  ) {
    return {
      allowed: true,
      code: 'ALLOW_ATTENDANCE_INFRA_READ',
      reason: 'Authorized HR/IT/Executive/Auditor access to attendance device infrastructure.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_ATTENDANCE_INFRA_SCOPE',
    reason: `Role ${actor.roleCode} is not authorized to view internal ZKTeco device IPs, ports, agent URLs, or biometric PIN mappings.`,
  };
}

export function canManageAttendanceInfrastructure(actor: HrmActorContext): HrmPolicyDecision {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor is read-only (SOD-03).' };
  }
  if (
    actor.roleCode === 'EXECUTIVE_MD' ||
    actor.roleCode === 'HR_MANAGER' ||
    actor.roleCode === 'HR_OFFICER' ||
    actor.roleCode === 'SUPER_ADMIN'
  ) {
    return {
      allowed: true,
      code: 'ALLOW_ATTENDANCE_INFRA_MANAGE',
      reason: 'Authorized HR/IT/Executive attendance infrastructure administration.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_ATTENDANCE_INFRA_SCOPE',
    reason: `Role ${actor.roleCode} cannot modify ZKTeco attendance devices, collector agents, or device PIN mappings.`,
  };
}

/**
 * V3.1 P0 — Deny-by-default target employee scope check for creating HRM requests
 * (Leave, Overtime, Welfare, Business Trips, Performance Evaluations).
 */
export function canSubmitHrmRequestForTarget(
  actor: HrmActorContext,
  targetEmployee: { id: string; email?: string; organizationId: string; officeId: string; departmentId: string },
): HrmPolicyDecision {
  if (actor.organizationId !== targetEmployee.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization submission is denied.' };
  }
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor is read-only (SOD-03).' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_HR_MUTATION',
      reason: 'IT Administrator cannot submit personal HR requests on behalf of employees.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER') {
    return { allowed: true, code: 'ALLOW_ORG_HR_SUBMIT', reason: 'Authorized HR/Executive submission.' };
  }
  const isSelf =
    (actor.linkedEmployeeId && actor.linkedEmployeeId === targetEmployee.id) ||
    (targetEmployee.email && targetEmployee.email.toLowerCase() === actor.email.toLowerCase());
  if (isSelf) {
    return { allowed: true, code: 'ALLOW_SELF_SUBMIT', reason: 'Employee submitting own HRM request.' };
  }
  if (actor.roleCode === 'DEPT_MANAGER') {
    if (actor.departmentId && actor.departmentId === targetEmployee.departmentId) {
      return {
        allowed: true,
        code: 'ALLOW_DEPT_MANAGER_SUBMIT',
        reason: 'Department Manager submitting request within assigned department.',
      };
    }
    return {
      allowed: false,
      code: 'DENY_CROSS_DEPARTMENT',
      reason: 'Department Manager cannot submit HRM requests for employees outside their department.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_SELF_ONLY',
    reason: 'Users may only submit HRM requests for their own employee profile.',
  };
}

/**
 * V3.1 P0 — Validates scope for manual attendance adjustments (validates both actor role & target department).
 */
export function canAdjustAttendanceRecord(
  actor: HrmActorContext,
  record: { organizationId: string; officeId: string; departmentId: string; employeeId: string },
): HrmPolicyDecision {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization attendance adjustment denied.' };
  }
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor is read-only (SOD-03).' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return { allowed: false, code: 'DENY_IT_ADMIN_HR_MUTATION', reason: 'IT Administrator cannot adjust employee attendance.' };
  }
  if (actor.linkedEmployeeId && actor.linkedEmployeeId === record.employeeId && actor.roleCode !== 'EXECUTIVE_MD') {
    return {
      allowed: false,
      code: 'DENY_SOD_SELF_ATTENDANCE_ADJUST',
      reason: 'Separation of duties: users cannot adjust their own attendance record.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER') {
    return { allowed: true, code: 'ALLOW_HR_ATTENDANCE_ADJUST', reason: 'Authorized HR/Executive attendance adjustment.' };
  }
  if (actor.roleCode === 'DEPT_MANAGER') {
    if (actor.departmentId && actor.departmentId === record.departmentId) {
      return { allowed: true, code: 'ALLOW_DEPT_ATTENDANCE_ADJUST', reason: 'Department Manager within department scope.' };
    }
    return {
      allowed: false,
      code: 'DENY_CROSS_DEPARTMENT',
      reason: 'Department Manager cannot adjust attendance for employees in another department.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_ROLE_SCOPE',
    reason: `Role ${actor.roleCode} is not permitted to adjust attendance records.`,
  };
}

/**
 * V3.1 P0 — Enforces that employees may ONLY view their own payslip AND ONLY after the payroll run is
 * officially released (`FINALIZED` or `PAID`). Authorized compensation roles may review in-flight runs.
 */
export function canViewPayslipForRunStatus(
  actor: HrmActorContext,
  target: { employeeId: string; employeeEmail?: string; organizationId: string; officeId?: string; departmentId?: string },
  runOrItemStatus: string,
): HrmPolicyDecision {
  const base = canReadCompensationOrPayslip(actor, target);
  if (!base.allowed) return base;

  const isCompRole = isSensitiveCompensationAuthorized(actor.roleCode);
  if (!isCompRole) {
    const released = runOrItemStatus === 'FINALIZED' || runOrItemStatus === 'PAID';
    if (!released) {
      return {
        allowed: false,
        code: 'DENY_UNRELEASED_PAYSLIP',
        reason: 'Payslips are only accessible to employees after the payroll run is FINALIZED or PAID.',
      };
    }
  }
  return base;
}

/**
 * V3.1 P0 — Enforces server-side scoping on report filter parameters so DEPT_MANAGER cannot
 * override `departmentId` to inspect another department, and blocks unauthorized roles.
 */
export function resolveScopedReportFilters(
  actor: HrmActorContext,
  reportCode: HrmReportCode,
  isExport: boolean,
  requested: {
    officeId?: string | null;
    departmentId?: string | null;
    employeeId?: string | null;
    status?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    periodId?: string | null;
  },
): {
  allowed: boolean;
  code: string;
  reason: string;
  effectiveFilters: {
    officeId: string | null;
    departmentId: string | null;
    employeeId: string | null;
    status: string | null;
    dateFrom: string | null;
    dateTo: string | null;
    periodId: string | null;
  };
} {
  const base = canAccessHrmReport(actor, reportCode, isExport);
  const effectiveFilters = {
    officeId: requested.officeId ?? null,
    departmentId: requested.departmentId ?? null,
    employeeId: requested.employeeId ?? null,
    status: requested.status ?? null,
    dateFrom: requested.dateFrom ?? null,
    dateTo: requested.dateTo ?? null,
    periodId: requested.periodId ?? null,
  };
  if (!base.allowed) {
    return { allowed: false, code: base.code, reason: base.reason, effectiveFilters };
  }

  if (actor.roleCode === 'DEPT_MANAGER') {
    if (!actor.departmentId) {
      return {
        allowed: false,
        code: 'DENY_DEPT_SCOPE_UNASSIGNED',
        reason: 'Department Manager has no assigned department scope.',
        effectiveFilters,
      };
    }
    if (requested.departmentId && requested.departmentId !== actor.departmentId) {
      return {
        allowed: false,
        code: 'DENY_CROSS_DEPARTMENT',
        reason: 'Department Manager cannot filter HRM reports for another department.',
        effectiveFilters,
      };
    }
    effectiveFilters.departmentId = actor.departmentId;
  }

  return { allowed: true, code: base.code, reason: base.reason, effectiveFilters };
}

export function maskSensitiveString(value: string | null | undefined, visibleTail = 4): string {
  const clean = (value || '').trim();
  if (!clean) return '—';
  if (clean.length <= visibleTail) return '••••';
  return `${'•'.repeat(Math.min(8, clean.length - visibleTail))}${clean.slice(-visibleTail)}`;
}

/**
 * V4.1 Master Employee Import Center Authorization Policy (RBAC + SoD + Privacy Isolation).
 * - Allowed READ: HR_MANAGER, HR_OFFICER, EXECUTIVE_MD, INTERNAL_AUDITOR (read-only).
 * - Denied: SUPER_ADMIN (IT Admin cannot browse confidential HR staging data), DEPT_MANAGER, EMPLOYEE, Finance/Sales.
 */
export function canAccessEmployeeImportCenter(actor: HrmActorContext): HrmPolicyDecision {
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_PRIVATE_HR',
      reason: 'IT Administrator is strictly blocked from accessing Employee Import Center confidential HR staging data.',
    };
  }
  if (
    actor.roleCode === 'EXECUTIVE_MD' ||
    actor.roleCode === 'HR_MANAGER' ||
    actor.roleCode === 'HR_OFFICER' ||
    actor.roleCode === 'INTERNAL_AUDITOR'
  ) {
    return {
      allowed: true,
      code: 'ALLOW_EMPLOYEE_IMPORT_READ',
      reason: 'Authorized HR/Executive/Internal Auditor read access to Employee Import Center.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_EMPLOYEE_IMPORT_SCOPE',
    reason: `Role ${actor.roleCode} is not authorized to access the Employee Import Center.`,
  };
}

/**
 * Evaluates upload, staging, and HR review mutation privileges.
 * Blocks INTERNAL_AUDITOR (SOD-03 read-only) and IT Admin (`SUPER_ADMIN`).
 */
export function canMutateEmployeeImport(actor: HrmActorContext): HrmPolicyDecision {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Internal Auditor is read-only and cannot upload or modify employee import staging batches (SOD-03).',
    };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_PRIVATE_HR',
      reason: 'IT Administrator cannot upload or modify HR employee master imports.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER') {
    return {
      allowed: true,
      code: 'ALLOW_EMPLOYEE_IMPORT_MUTATE',
      reason: 'Authorized HR/Executive employee import staging operation.',
    };
  }
  return {
    allowed: false,
    code: 'DENY_EMPLOYEE_IMPORT_SCOPE',
    reason: `Role ${actor.roleCode} is not permitted to stage or edit employee imports.`,
  };
}

/**
 * Evaluates final commit into production `employees` master table.
 * Enforces RBAC + Step-Up MFA + zero auto-activation of user login accounts.
 */
export function canCommitEmployeeImport(actor: HrmActorContext): HrmPolicyDecision {
  const base = canMutateEmployeeImport(actor);
  if (!base.allowed) return base;
  if (!actor.mfaVerified || !actor.stepUpVerified) {
    return {
      allowed: false,
      code: 'DENY_STEP_UP_MFA_REQUIRED',
      reason: 'Session-bound Step-Up MFA verification is required to commit staged employees into master records.',
    };
  }
  return {
    allowed: true,
    code: 'ALLOW_EMPLOYEE_IMPORT_COMMIT',
    reason: 'Authorized HR/Executive commit with verified Step-Up MFA.',
  };
}


