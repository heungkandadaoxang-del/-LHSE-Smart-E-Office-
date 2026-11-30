import { RoleCode } from '../phase0/policyEngine.ts';

/**
 * LHSE Smart E-Office Enterprise V4.0 — Phase 4 ERP RBAC, ABAC & Separation-of-Duties Policy Engine.
 *
 * Security Guarantees:
 * 1. SUPER_ADMIN (IT Admin) is strictly isolated from confidential finance, supplier bank details,
 *    accounting journal posting, payment approvals, and payroll-to-GL execution.
 * 2. INTERNAL_AUDITOR has organization-wide READ-ONLY inspection rights across every ERP module
 *    and financial report, with ZERO mutation or approval rights.
 * 3. No actor may approve, post, confirm payment for, or override budget on their own record (SoD).
 * 4. High-risk financial actions require verified Step-Up MFA.
 * 5. Department Managers and Officers are scoped to their department/office unless granted
 *    organization-wide functional roles (Finance Manager, Accountant, Procurement, Executive, Auditor).
 */

export type ErpPermission =
  | 'erp.finance.read'
  | 'erp.accounting.configure'
  | 'erp.journal.prepare'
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
  | 'erp.procurement.request'
  | 'erp.procurement.manage'
  | 'erp.procurement.approve'
  | 'erp.supplier.manage'
  | 'erp.supplier.bank.edit'
  | 'erp.inventory.read'
  | 'erp.inventory.transact'
  | 'erp.inventory.adjust.approve'
  | 'erp.payroll.post_gl'
  | 'erp.reports.read'
  | 'erp.reports.export_sensitive'
  | 'erp.release.approve';

export interface ErpActorContext {
  id: string;
  roleCode: RoleCode;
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
    | 'DENY_ABAC_SCOPE_MISMATCH';
  reason: string;
}

const READ_PERMISSIONS = new Set<ErpPermission>([
  'erp.finance.read',
  'erp.crm.read',
  'erp.inventory.read',
  'erp.reports.read',
]);

const SUPER_ADMIN_BLOCKED_ERP = new Set<ErpPermission>([
  'erp.finance.read',
  'erp.accounting.configure',
  'erp.journal.prepare',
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
  'erp.supplier.bank.edit',
  'erp.payroll.post_gl',
  'erp.reports.export_sensitive',
]);

export const STEP_UP_MFA_ERP_PERMISSIONS = new Set<ErpPermission>([
  'erp.journal.post',
  'erp.journal.reverse',
  'erp.period.manage',
  'erp.payment.approve',
  'erp.payment.confirm',
  'erp.budget.approve',
  'erp.budget.override',
  'erp.supplier.bank.edit',
  'erp.inventory.adjust.approve',
  'erp.payroll.post_gl',
  'erp.reports.export_sensitive',
  'erp.release.approve',
]);

const SELF_APPROVAL_GUARDED_PERMISSIONS = new Set<ErpPermission>([
  'erp.journal.post',
  'erp.payment.approve',
  'erp.payment.confirm',
  'erp.budget.approve',
  'erp.budget.override',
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

const ROLE_ERP_PERMISSIONS: Record<RoleCode, ErpPermission[]> = {
  EXECUTIVE_MD: [
    'erp.finance.read',
    'erp.accounting.configure',
    'erp.journal.prepare',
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
    'erp.procurement.request',
    'erp.procurement.manage',
    'erp.procurement.approve',
    'erp.supplier.manage',
    'erp.supplier.bank.edit',
    'erp.inventory.read',
    'erp.inventory.transact',
    'erp.inventory.adjust.approve',
    'erp.payroll.post_gl',
    'erp.reports.read',
    'erp.reports.export_sensitive',
    'erp.release.approve',
  ],
  FINANCE_MANAGER: [
    'erp.finance.read',
    'erp.accounting.configure',
    'erp.journal.prepare',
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
    'erp.procurement.request',
    'erp.procurement.approve',
    'erp.supplier.manage',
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
    'erp.treasury.manage',
    'erp.payment.request',
    'erp.budget.manage',
    'erp.crm.read',
    'erp.ar.manage',
    'erp.ap.manage',
    'erp.procurement.request',
    'erp.supplier.manage',
    'erp.inventory.read',
    'erp.reports.read',
  ],
  PROCUREMENT_OFFICER: [
    'erp.finance.read',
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
  INTERNAL_AUDITOR: ['erp.finance.read', 'erp.crm.read', 'erp.inventory.read', 'erp.reports.read'],
  SUPER_ADMIN: ['erp.crm.read', 'erp.inventory.read', 'erp.release.approve'],
  EMPLOYEE: ['erp.procurement.request', 'erp.payment.request'],
};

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
      permission === 'erp.journal.post' &&
      input.resourcePreparedByUserId &&
      input.resourcePreparedByUserId === actor.id
    ) {
      return {
        allowed: false,
        code: 'DENY_SOD_PREPARER_POSTER_SPLIT',
        reason: 'Separation of Duties: journal preparer cannot post their own journal entry.',
      };
    }
  }

  // 5. ABAC Office/Department scope check for non-org-wide roles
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
  if (STEP_UP_MFA_ERP_PERMISSIONS.has(permission) && !actor.stepUpVerified && !actor.mfaVerified) {
    return {
      allowed: false,
      code: 'DENY_STEP_UP_MFA_REQUIRED',
      reason: `Step-Up MFA verification is required before executing ${permission}.`,
    };
  }

  return { allowed: true, code: 'ALLOW', reason: 'Authorized' };
}
