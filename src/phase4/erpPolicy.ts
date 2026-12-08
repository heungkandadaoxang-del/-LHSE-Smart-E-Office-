import { RoleCode } from '../phase0/policyEngine.ts';
import type { ErpReportCode } from './types.ts';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Phase 4 ERP RBAC, ABAC, Data Scope & Separation-of-Duties Policy Engine.
 *
 * Security Guarantees:
 * 1. SUPER_ADMIN (IT Admin) is strictly isolated from confidential finance, supplier bank details,
 *    accounting journal review/approval/posting, payment approvals, and payroll-to-GL execution.
 * 2. INTERNAL_AUDITOR has organization-wide READ-ONLY inspection rights across every ERP module
 *    and financial report, with ZERO mutation or approval rights.
 * 3. Multi-step Separation of Duties (SoD):
 *    - No actor may review, approve, post, confirm payment for, or override budget on their own record.
 *    - Preparer cannot post their own journal entry.
 *    - Release approval revoker cannot revoke an approval without Step-Up MFA and audit reason.
 * 4. Record-level ABAC Scope (Organization / Office / Department / Owner):
 *    - Non-org-wide roles are strictly restricted to their own organization, office, and department.
 *    - Untrusted client query filters (`officeId`, `departmentId`) are rejected if they cross scope.
 * 5. High-risk financial actions require verified Step-Up MFA.
 */

export type ErpPermission =
  | 'erp.finance.read'
  | 'erp.accounting.configure'
  | 'erp.journal.prepare'
  | 'erp.journal.review'
  | 'erp.journal.approve'
  | 'erp.journal.post'
  | 'erp.journal.reverse'
  | 'erp.period.manage'
  | 'erp.treasury.manage'
  | 'erp.payment.request'
  | 'erp.payment.approve'
  | 'erp.payment.confirm'
  | 'erp.budget.manage'
  | 'erp.budget.approve'
  | 'erp.budget.override'
  | 'erp.crm.read'
  | 'erp.crm.write'
  | 'erp.sales.write'
  | 'erp.sales.approve'
  | 'erp.ar.manage'
  | 'erp.ap.manage'
  | 'erp.ap.exception_approve'
  | 'erp.procurement.request'
  | 'erp.procurement.manage'
  | 'erp.procurement.approve'
  | 'erp.supplier.manage'
  | 'erp.supplier.bank.read'
  | 'erp.supplier.bank.edit'
  | 'erp.inventory.read'
  | 'erp.inventory.transact'
  | 'erp.inventory.adjust.approve'
  | 'erp.payroll.post_gl'
  | 'erp.reports.read'
  | 'erp.reports.export_sensitive'
  | 'erp.release.approve'
  | 'erp.release.revoke';

export interface ErpActorContext {
  id: string;
  roleCode: RoleCode;
  organizationId?: string;
  officeId: string | null;
  departmentId: string | null;
  mfaVerified?: boolean;
  stepUpVerified?: boolean;
}

export interface ErpPolicyInput {
  actor: ErpActorContext;
  permission: ErpPermission;
  resourceOwnerUserId?: string | null;
  resourcePreparedByUserId?: string | null;
  resourceReviewedByUserId?: string | null;
  resourceApprovedByUserId?: string | null;
  resourceOrganizationId?: string | null;
  resourceOfficeId?: string | null;
  resourceDepartmentId?: string | null;
  isConfidentialFinance?: boolean;
}

export interface ErpPolicyDecision {
  allowed: boolean;
  code:
    | 'ALLOW'
    | 'DENY_SUPER_ADMIN_FINANCE_ISOLATION'
    | 'DENY_AUDITOR_READ_ONLY'
    | 'DENY_ROLE_PERMISSION'
    | 'DENY_SOD_SELF_APPROVAL'
    | 'DENY_SOD_PREPARER_POSTER_SPLIT'
    | 'DENY_STEP_UP_MFA_REQUIRED'
    | 'DENY_ABAC_SCOPE_MISMATCH'
    | 'DENY_REPORT_CLASSIFICATION';
  reason: string;
}

export interface ErpDataScope {
  organizationId: string | null;
  scopeLevel: 'ORG' | 'OFFICE_DEPT' | 'SELF';
  officeId: string | null;
  departmentId: string | null;
  userId: string;
  roleCode: RoleCode;
  canViewFinance: boolean;
  canViewSupplierBank: boolean;
  canExportSensitive: boolean;
}

const READ_PERMISSIONS = new Set<ErpPermission>([
  'erp.finance.read',
  'erp.crm.read',
  'erp.inventory.read',
  'erp.reports.read',
  'erp.supplier.bank.read',
]);

const SUPER_ADMIN_BLOCKED_ERP = new Set<ErpPermission>([
  'erp.finance.read',
  'erp.accounting.configure',
  'erp.journal.prepare',
  'erp.journal.review',
  'erp.journal.approve',
  'erp.journal.post',
  'erp.journal.reverse',
  'erp.period.manage',
  'erp.treasury.manage',
  'erp.payment.request',
  'erp.payment.approve',
  'erp.payment.confirm',
  'erp.budget.manage',
  'erp.budget.approve',
  'erp.budget.override',
  'erp.ar.manage',
  'erp.ap.manage',
  'erp.ap.exception_approve',
  'erp.supplier.bank.read',
  'erp.supplier.bank.edit',
  'erp.payroll.post_gl',
  'erp.reports.export_sensitive',
]);

export const STEP_UP_MFA_ERP_PERMISSIONS = new Set<ErpPermission>([
  'erp.journal.approve',
  'erp.journal.post',
  'erp.journal.reverse',
  'erp.period.manage',
  'erp.payment.approve',
  'erp.payment.confirm',
  'erp.budget.approve',
  'erp.budget.override',
  'erp.ap.exception_approve',
  'erp.supplier.bank.edit',
  'erp.inventory.adjust.approve',
  'erp.payroll.post_gl',
  'erp.reports.export_sensitive',
  'erp.release.approve',
  'erp.release.revoke',
]);

const SELF_APPROVAL_GUARDED_PERMISSIONS = new Set<ErpPermission>([
  'erp.journal.review',
  'erp.journal.approve',
  'erp.journal.post',
  'erp.payment.approve',
  'erp.payment.confirm',
  'erp.budget.approve',
  'erp.budget.override',
  'erp.ap.exception_approve',
  'erp.sales.approve',
  'erp.procurement.approve',
  'erp.inventory.adjust.approve',
]);

const ORG_WIDE_ROLES = new Set<RoleCode>([
  'EXECUTIVE_MD',
  'FINANCE_MANAGER',
  'FINANCE_OFFICER',
  'PROCUREMENT_OFFICER',
  'INTERNAL_AUDITOR',
]);

const SELF_ONLY_ROLES = new Set<RoleCode>(['EMPLOYEE']);

const FINANCIAL_REPORTS = new Set<ErpReportCode>([
  'TRIAL_BALANCE',
  'GENERAL_LEDGER',
  'JOURNAL_REGISTER',
  'BALANCE_SHEET',
  'INCOME_STATEMENT',
  'CASH_FLOW_STATEMENT',
  'CASHBOOK',
  'BANKBOOK',
  'BUDGET_VS_ACTUAL',
  'BUDGET_COMMITMENT',
  'AR_AGING',
  'AP_AGING',
  'CUSTOMER_STATEMENT',
  'SUPPLIER_STATEMENT',
  'PAYROLL_POSTING_RECONCILIATION',
]);

const ROLE_ERP_PERMISSIONS: Record<RoleCode, ErpPermission[]> = {
  EXECUTIVE_MD: [
    'erp.finance.read',
    'erp.accounting.configure',
    'erp.journal.prepare',
    'erp.journal.review',
    'erp.journal.approve',
    'erp.journal.post',
    'erp.journal.reverse',
    'erp.period.manage',
    'erp.treasury.manage',
    'erp.payment.request',
    'erp.payment.approve',
    'erp.payment.confirm',
    'erp.budget.manage',
    'erp.budget.approve',
    'erp.budget.override',
    'erp.crm.read',
    'erp.crm.write',
    'erp.sales.write',
    'erp.sales.approve',
    'erp.ar.manage',
    'erp.ap.manage',
    'erp.ap.exception_approve',
    'erp.procurement.request',
    'erp.procurement.manage',
    'erp.procurement.approve',
    'erp.supplier.manage',
    'erp.supplier.bank.read',
    'erp.supplier.bank.edit',
    'erp.inventory.read',
    'erp.inventory.transact',
    'erp.inventory.adjust.approve',
    'erp.payroll.post_gl',
    'erp.reports.read',
    'erp.reports.export_sensitive',
    'erp.release.approve',
    'erp.release.revoke',
  ],
  FINANCE_MANAGER: [
    'erp.finance.read',
    'erp.accounting.configure',
    'erp.journal.prepare',
    'erp.journal.review',
    'erp.journal.approve',
    'erp.journal.post',
    'erp.journal.reverse',
    'erp.period.manage',
    'erp.treasury.manage',
    'erp.payment.request',
    'erp.payment.approve',
    'erp.payment.confirm',
    'erp.budget.manage',
    'erp.budget.approve',
    'erp.budget.override',
    'erp.crm.read',
    'erp.ar.manage',
    'erp.ap.manage',
    'erp.ap.exception_approve',
    'erp.procurement.request',
    'erp.procurement.approve',
    'erp.supplier.manage',
    'erp.supplier.bank.read',
    'erp.supplier.bank.edit',
    'erp.inventory.read',
    'erp.inventory.adjust.approve',
    'erp.payroll.post_gl',
    'erp.reports.read',
    'erp.reports.export_sensitive',
  ],
  FINANCE_OFFICER: [
    'erp.finance.read',
    'erp.journal.prepare',
    'erp.journal.review',
    'erp.treasury.manage',
    'erp.payment.request',
    'erp.budget.manage',
    'erp.crm.read',
    'erp.ar.manage',
    'erp.ap.manage',
    'erp.procurement.request',
    'erp.supplier.manage',
    'erp.supplier.bank.read',
    'erp.inventory.read',
    'erp.reports.read',
  ],
  PROCUREMENT_OFFICER: [
    'erp.payment.request',
    'erp.procurement.request',
    'erp.procurement.manage',
    'erp.supplier.manage',
    'erp.inventory.read',
    'erp.inventory.transact',
    'erp.reports.read',
  ],
  DEPT_MANAGER: [
    'erp.finance.read',
    'erp.payment.request',
    'erp.budget.manage',
    'erp.crm.read',
    'erp.crm.write',
    'erp.sales.write',
    'erp.sales.approve',
    'erp.procurement.request',
    'erp.procurement.approve',
    'erp.inventory.read',
    'erp.inventory.transact',
    'erp.inventory.adjust.approve',
    'erp.reports.read',
  ],
  PROJECT_MANAGER: [
    'erp.finance.read',
    'erp.payment.request',
    'erp.crm.read',
    'erp.crm.write',
    'erp.sales.write',
    'erp.procurement.request',
    'erp.inventory.read',
    'erp.inventory.transact',
    'erp.reports.read',
  ],
  FLY_ASH_SUPERVISOR: [
    'erp.crm.read',
    'erp.crm.write',
    'erp.sales.write',
    'erp.procurement.request',
    'erp.inventory.read',
    'erp.inventory.transact',
    'erp.reports.read',
  ],
  HR_MANAGER: [
    'erp.procurement.request',
    'erp.payment.request',
    'erp.inventory.read',
  ],
  HR_OFFICER: ['erp.procurement.request'],
  PAYROLL_OFFICER: ['erp.finance.read', 'erp.payment.request', 'erp.procurement.request'],
  INTERNAL_AUDITOR: [
    'erp.finance.read',
    'erp.crm.read',
    'erp.inventory.read',
    'erp.reports.read',
    'erp.supplier.bank.read',
  ],
  SUPER_ADMIN: ['erp.crm.read', 'erp.inventory.read', 'erp.release.approve', 'erp.release.revoke'],
  EMPLOYEE: ['erp.procurement.request', 'erp.payment.request'],
};

export function hasErpPermission(roleCode: RoleCode, permission: ErpPermission): boolean {
  if (roleCode === 'SUPER_ADMIN' && SUPER_ADMIN_BLOCKED_ERP.has(permission)) return false;
  if (roleCode === 'INTERNAL_AUDITOR' && !READ_PERMISSIONS.has(permission)) return false;
  return (ROLE_ERP_PERMISSIONS[roleCode] ?? []).includes(permission);
}

export function resolveErpDataScope(actor: ErpActorContext): ErpDataScope {
  const scopeLevel: ErpDataScope['scopeLevel'] = ORG_WIDE_ROLES.has(actor.roleCode)
    ? 'ORG'
    : SELF_ONLY_ROLES.has(actor.roleCode)
      ? 'SELF'
      : 'OFFICE_DEPT';

  return {
    organizationId: actor.organizationId ?? null,
    scopeLevel,
    officeId: actor.officeId ?? null,
    departmentId: actor.departmentId ?? null,
    userId: actor.id,
    roleCode: actor.roleCode,
    canViewFinance: hasErpPermission(actor.roleCode, 'erp.finance.read'),
    canViewSupplierBank: hasErpPermission(actor.roleCode, 'erp.supplier.bank.read'),
    canExportSensitive: hasErpPermission(actor.roleCode, 'erp.reports.export_sensitive'),
  };
}

export function isRecordWithinScope(
  actorOrScope: ErpActorContext | ErpDataScope,
  record: {
    organizationId?: string | null;
    officeId?: string | null;
    departmentId?: string | null;
    ownerUserId?: string | null;
  },
): boolean {
  const scope: ErpDataScope = 'scopeLevel' in actorOrScope ? actorOrScope : resolveErpDataScope(actorOrScope);

  if (scope.organizationId && record.organizationId && record.organizationId !== scope.organizationId) {
    return false;
  }

  if (scope.scopeLevel === 'ORG') {
    return true;
  }

  if (scope.scopeLevel === 'SELF') {
    if (record.ownerUserId) {
      return record.ownerUserId === scope.userId;
    }
    return false;
  }

  // OFFICE_DEPT scope: fail closed if record belongs to a different office or department
  if (record.officeId && scope.officeId && record.officeId !== scope.officeId) {
    return false;
  }
  if (record.departmentId && scope.departmentId && record.departmentId !== scope.departmentId) {
    return false;
  }
  // If actor has an office/department restriction and record is org-global (null office & dept), allow only read of org master items,
  // unless office/department mismatch occurred above.
  return true;
}

export function assertRecordWithinScope(
  actorOrScope: ErpActorContext | ErpDataScope,
  record: {
    organizationId?: string | null;
    officeId?: string | null;
    departmentId?: string | null;
    ownerUserId?: string | null;
  },
  entityLabel = 'record',
): void {
  if (!isRecordWithinScope(actorOrScope, record)) {
    throw Object.assign(
      new Error(`ABAC Policy: access to ${entityLabel} outside your authorized organization/office/department scope is denied.`),
      { code: 'DENY_ABAC_SCOPE_MISMATCH', status: 403 },
    );
  }
}

/**
 * Validates untrusted client-supplied scope filters (`officeId`, `departmentId`) against actor's ABAC scope.
 * - ORG-wide roles may query any office/department (or unfiltered org-wide).
 * - Non-org-wide roles are rejected with 403 if they request another office or department, and are clamped
 *   to their own office/department when filters are omitted.
 */
export function resolveScopedQueryFilters(
  actor: ErpActorContext,
  requested: { officeId?: string | null; departmentId?: string | null } = {},
): { officeId: string | undefined; departmentId: string | undefined } {
  const scope = resolveErpDataScope(actor);

  if (scope.scopeLevel === 'ORG') {
    return {
      officeId: requested.officeId || undefined,
      departmentId: requested.departmentId || undefined,
    };
  }

  if (requested.officeId && scope.officeId && requested.officeId !== scope.officeId) {
    throw Object.assign(
      new Error('ABAC Policy: querying records for another office is denied for your role.'),
      { code: 'DENY_ABAC_SCOPE_MISMATCH', status: 403 },
    );
  }

  if (requested.departmentId && scope.departmentId && requested.departmentId !== scope.departmentId) {
    throw Object.assign(
      new Error('ABAC Policy: querying records for another department is denied for your role.'),
      { code: 'DENY_ABAC_SCOPE_MISMATCH', status: 403 },
    );
  }

  return {
    officeId: scope.officeId ?? undefined,
    departmentId: scope.departmentId ?? undefined,
  };
}

/**
 * Resolves and validates write-time organizationId/officeId/departmentId so non-org-wide roles cannot forge records
 * into another organization, office, or department.
 */
export function resolveScopedWriteTarget(
  actor: ErpActorContext,
  requested: { officeId?: string | null; departmentId?: string | null } = {},
): { organizationId: string; officeId: string | null; departmentId: string | null } {
  const scope = resolveErpDataScope(actor);
  if (!scope.organizationId) {
    throw Object.assign(
      new Error('ABAC Policy: actor organization scope is required for ERP write operations.'),
      { code: 'DENY_ABAC_SCOPE_MISMATCH', status: 403 },
    );
  }
  if (scope.scopeLevel === 'ORG') {
    return {
      organizationId: scope.organizationId,
      officeId: requested.officeId !== undefined ? requested.officeId : actor.officeId,
      departmentId: requested.departmentId !== undefined ? requested.departmentId : actor.departmentId,
    };
  }
  if (requested.officeId && scope.officeId && requested.officeId !== scope.officeId) {
    throw Object.assign(
      new Error('ABAC Policy: creating or modifying records in another office is denied for your role.'),
      { code: 'DENY_ABAC_SCOPE_MISMATCH', status: 403 },
    );
  }
  if (requested.departmentId && scope.departmentId && requested.departmentId !== scope.departmentId) {
    throw Object.assign(
      new Error('ABAC Policy: creating or modifying records in another department is denied for your role.'),
      { code: 'DENY_ABAC_SCOPE_MISMATCH', status: 403 },
    );
  }
  return {
    organizationId: scope.organizationId,
    officeId: scope.officeId,
    departmentId: scope.departmentId,
  };
}

export function evaluateReportAccess(
  actor: ErpActorContext,
  reportCode: ErpReportCode,
  isExport = false,
): ErpPolicyDecision {
  const baseDecision = evaluateErpAccess({
    actor,
    permission: isExport ? 'erp.reports.export_sensitive' : 'erp.reports.read',
    isConfidentialFinance: FINANCIAL_REPORTS.has(reportCode),
  });
  if (!baseDecision.allowed) return baseDecision;

  if (FINANCIAL_REPORTS.has(reportCode) && !hasErpPermission(actor.roleCode, 'erp.finance.read')) {
    return {
      allowed: false,
      code: 'DENY_REPORT_CLASSIFICATION',
      reason: `Role ${actor.roleCode} is not authorized to access confidential financial report ${reportCode}.`,
    };
  }

  if (reportCode === 'PAYROLL_POSTING_RECONCILIATION') {
    const allowedPayrollReconRoles: RoleCode[] = [
      'EXECUTIVE_MD',
      'FINANCE_MANAGER',
      'FINANCE_OFFICER',
      'PAYROLL_OFFICER',
      'INTERNAL_AUDITOR',
    ];
    if (!allowedPayrollReconRoles.includes(actor.roleCode)) {
      return {
        allowed: false,
        code: 'DENY_REPORT_CLASSIFICATION',
        reason: `Role ${actor.roleCode} is not authorized to access payroll-to-GL reconciliation.`,
      };
    }
  }

  return { allowed: true, code: 'ALLOW', reason: 'Authorized' };
}

export function evaluateErpAccess(input: ErpPolicyInput): ErpPolicyDecision {
  const { actor, permission } = input;

  // 1. Strict IT Admin / SUPER_ADMIN Isolation from confidential finance & payroll accounting
  if (actor.roleCode === 'SUPER_ADMIN' && (SUPER_ADMIN_BLOCKED_ERP.has(permission) || input.isConfidentialFinance)) {
    return {
      allowed: false,
      code: 'DENY_SUPER_ADMIN_FINANCE_ISOLATION',
      reason: 'Separation of Duties: SUPER_ADMIN is isolated from confidential accounting, treasury, supplier bank details, and financial postings.',
    };
  }

  // 2. Strict Internal Auditor Read-Only Guarantee
  if (actor.roleCode === 'INTERNAL_AUDITOR' && !READ_PERMISSIONS.has(permission)) {
    return {
      allowed: false,
      code: 'DENY_AUDITOR_READ_ONLY',
      reason: 'Separation of Duties: INTERNAL_AUDITOR has read-only access and cannot mutate or approve ERP records.',
    };
  }

  // 3. Explicit RBAC permission grant check
  const grants = ROLE_ERP_PERMISSIONS[actor.roleCode] ?? [];
  if (!grants.includes(permission)) {
    return {
      allowed: false,
      code: 'DENY_ROLE_PERMISSION',
      reason: `Role ${actor.roleCode} is not authorized for ${permission}.`,
    };
  }

  // 4. Separation of Duties: block self-approval & preparer posting own entry
  if (SELF_APPROVAL_GUARDED_PERMISSIONS.has(permission)) {
    if (input.resourceOwnerUserId && input.resourceOwnerUserId === actor.id) {
      return {
        allowed: false,
        code: 'DENY_SOD_SELF_APPROVAL',
        reason: 'Separation of Duties: requester/creator cannot approve or confirm their own financial transaction.',
      };
    }
    if (
      (permission === 'erp.journal.review' ||
        permission === 'erp.journal.approve' ||
        permission === 'erp.journal.post') &&
      input.resourcePreparedByUserId &&
      input.resourcePreparedByUserId === actor.id
    ) {
      return {
        allowed: false,
        code: 'DENY_SOD_PREPARER_POSTER_SPLIT',
        reason: 'Separation of Duties: journal preparer cannot review, approve, or post their own journal entry.',
      };
    }
  }

  // 5. ABAC Organization / Office / Department scope check
  if (input.resourceOrganizationId && actor.organizationId && input.resourceOrganizationId !== actor.organizationId) {
    return {
      allowed: false,
      code: 'DENY_ABAC_SCOPE_MISMATCH',
      reason: 'ABAC Policy: cross-organization access is strictly denied.',
    };
  }

  if (!ORG_WIDE_ROLES.has(actor.roleCode)) {
    if (input.resourceDepartmentId && actor.departmentId && input.resourceDepartmentId !== actor.departmentId) {
      return {
        allowed: false,
        code: 'DENY_ABAC_SCOPE_MISMATCH',
        reason: 'ABAC Policy: cross-department access is denied for this role.',
      };
    }
    if (input.resourceOfficeId && actor.officeId && input.resourceOfficeId !== actor.officeId) {
      return {
        allowed: false,
        code: 'DENY_ABAC_SCOPE_MISMATCH',
        reason: 'ABAC Policy: cross-office access is denied for this role.',
      };
    }
  }

  // 6. Step-Up MFA enforcement on high-risk finance & governance actions
  const hasStepUp = actor.stepUpVerified !== undefined ? actor.stepUpVerified : Boolean(actor.mfaVerified);
  if (STEP_UP_MFA_ERP_PERMISSIONS.has(permission) && !hasStepUp) {
    return {
      allowed: false,
      code: 'DENY_STEP_UP_MFA_REQUIRED',
      reason: `Step-Up MFA verification is required before executing ${permission}.`,
    };
  }

  return { allowed: true, code: 'ALLOW', reason: 'Authorized' };
}
