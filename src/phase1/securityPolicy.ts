import crypto from 'crypto';
import { ROLE_DEFINITIONS, RoleCode } from '../phase0/policyEngine.ts';
import { WorkflowAction } from '../phase0/workflowEngine.ts';

export interface ScopedActor {
  id: string;
  email: string;
  roleCode: RoleCode;
  officeId: string | null;
  departmentId: string | null;
  mfaVerified: boolean;
}

export interface DecodedTokenClaimSubset {
  uid?: string;
  sub?: string;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean;
}

export interface TokenValidationResult {
  valid: boolean;
  code?: 'TOKEN_MISSING_SUBJECT' | 'TOKEN_AUDIENCE_MISMATCH' | 'TOKEN_ISSUER_MISMATCH' | 'TOKEN_EXPIRED';
  error?: string;
}

/**
 * Defense-in-depth validation of Firebase ID token claims (issuer, audience, expiration, subject).
 */
export function validateDecodedIdTokenClaims(
  decoded: DecodedTokenClaimSubset,
  expectedProjectId: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): TokenValidationResult {
  if (!decoded.uid || !decoded.sub || decoded.uid !== decoded.sub) {
    return { valid: false, code: 'TOKEN_MISSING_SUBJECT', error: 'Token subject mismatch or missing.' };
  }
  if (decoded.aud !== expectedProjectId) {
    return { valid: false, code: 'TOKEN_AUDIENCE_MISMATCH', error: 'Token audience does not match project.' };
  }
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (decoded.iss !== expectedIssuer) {
    return { valid: false, code: 'TOKEN_ISSUER_MISMATCH', error: 'Token issuer is invalid.' };
  }
  if (typeof decoded.exp !== 'number' || decoded.exp <= nowSeconds) {
    return { valid: false, code: 'TOKEN_EXPIRED', error: 'Session token has expired.' };
  }
  return { valid: true };
}

const ORG_WIDE_EMPLOYEE_READ_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'HR_MANAGER',
  'HR_OFFICER',
  'PAYROLL_OFFICER',
  'FINANCE_MANAGER',
  'INTERNAL_AUDITOR',
]);

const ORG_WIDE_WORKFLOW_READ_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'HR_MANAGER',
  'FINANCE_MANAGER',
  'FINANCE_OFFICER',
  'PROCUREMENT_OFFICER',
  'INTERNAL_AUDITOR',
]);

const WORKFLOW_APPROVER_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'DEPT_MANAGER',
  'HR_MANAGER',
  'FINANCE_MANAGER',
  'FLY_ASH_SUPERVISOR',
  'PROJECT_MANAGER',
]);

const PRIVILEGED_ADMIN_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'SUPER_ADMIN',
  'INTERNAL_AUDITOR',
]);

export function getRoleScope(roleCode: RoleCode): 'SELF' | 'DEPT_OFFICE' | 'ORG' {
  const def = ROLE_DEFINITIONS.find((r) => r.code === roleCode);
  return def?.defaultScope ?? 'SELF';
}

/**
 * Object-level authorization (IDOR / BOLA protection) for employee records & assignment timelines.
 * Enforces:
 * - SOD-02: SUPER_ADMIN cannot read other employees' HR records.
 * - SELF roles (EMPLOYEE, SUPER_ADMIN): own email match only.
 * - DEPT_OFFICE roles (DEPT_MANAGER, FLY_ASH_SUPERVISOR, PROJECT_MANAGER): strict department + office match.
 * - ORG-wide HR/Executive/Finance/Auditor roles: organization-wide read access.
 */
export function canReadEmployeeRecord(
  actor: ScopedActor,
  employee: { email: string; departmentId: string; officeId: string },
): { allowed: boolean; code: string; reason: string } {
  const isOwnRecord = actor.email.toLowerCase() === employee.email.toLowerCase();

  if (actor.roleCode === 'SUPER_ADMIN') {
    if (isOwnRecord) {
      return { allowed: true, code: 'ALLOWED', reason: 'Own employee record.' };
    }
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot access confidential HR records of other employees.',
    };
  }

  if (ORG_WIDE_EMPLOYEE_READ_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: 'ALLOWED', reason: 'Authorized org-wide HR/Executive/Audit read scope.' };
  }

  const scope = getRoleScope(actor.roleCode);
  if (scope === 'DEPT_OFFICE') {
    if (isOwnRecord) return { allowed: true, code: 'ALLOWED', reason: 'Own record.' };
    const deptMatches = Boolean(actor.departmentId && actor.departmentId === employee.departmentId);
    const officeMatches = Boolean(actor.officeId && actor.officeId === employee.officeId);
    if (deptMatches && officeMatches) {
      return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
    }
    return {
      allowed: false,
      code: 'DENY_SCOPE_MISMATCH',
      reason: 'Access denied: cross-department or cross-office employee access is blocked.',
    };
  }

  if (isOwnRecord) {
    return { allowed: true, code: 'ALLOWED', reason: 'Own employee record.' };
  }

  return {
    allowed: false,
    code: 'DENY_OWNERSHIP_MISMATCH',
    reason: 'Access denied: employees may only view their own HR profile and assignment history.',
  };
}

/**
 * Object-level authorization for workflow requests (read & action scoping).
 */
export function canReadWorkflowRecord(
  actor: ScopedActor,
  workflow: { requesterUserId: string | null; departmentId: string; officeId: string },
): { allowed: boolean; code: string; reason: string } {
  const isOwner = workflow.requesterUserId !== null && workflow.requesterUserId === actor.id;

  if (actor.roleCode === 'SUPER_ADMIN') {
    if (isOwner) return { allowed: true, code: 'ALLOWED', reason: 'Own workflow request.' };
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot inspect business/finance approval queues of other users.',
    };
  }

  if (ORG_WIDE_WORKFLOW_READ_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: 'ALLOWED', reason: 'Authorized org-wide approval/audit read scope.' };
  }

  const scope = getRoleScope(actor.roleCode);
  if (scope === 'DEPT_OFFICE') {
    if (isOwner) return { allowed: true, code: 'ALLOWED', reason: 'Own workflow request.' };
    const deptMatches = Boolean(actor.departmentId && actor.departmentId === workflow.departmentId);
    const officeMatches = Boolean(actor.officeId && actor.officeId === workflow.officeId);
    if (deptMatches && officeMatches) {
      return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
    }
    return {
      allowed: false,
      code: 'DENY_SCOPE_MISMATCH',
      reason: 'Access denied: cross-department or cross-office workflow access is blocked.',
    };
  }

  if (isOwner) {
    return { allowed: true, code: 'ALLOWED', reason: 'Own workflow request.' };
  }
  return {
    allowed: false,
    code: 'DENY_OWNERSHIP_MISMATCH',
    reason: 'Access denied: you may only view your own submitted workflow requests.',
  };
}

/**
 * Verifies role authority and department/office scope for workflow state transitions.
 */
export function canActOnWorkflowRecord(
  actor: ScopedActor,
  workflow: { requesterUserId: string | null; departmentId: string; officeId: string },
  action: WorkflowAction,
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Blocked by SOD-03: Internal Auditor has read-only access to business workflows.',
    };
  }

  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot approve or mutate business/finance workflow requests.',
    };
  }

  const isOwner = workflow.requesterUserId !== null && workflow.requesterUserId === actor.id;

  // Requester-only lifecycle actions
  if (action === 'SUBMIT' || action === 'RESUBMIT' || action === 'CANCEL') {
    if (isOwner || actor.roleCode === 'EXECUTIVE_MD') {
      return { allowed: true, code: 'ALLOWED', reason: 'Requester lifecycle action permitted.' };
    }
    return {
      allowed: false,
      code: 'DENY_OWNERSHIP_MISMATCH',
      reason: 'Only the requester or Executive MD can submit, resubmit, or cancel this request.',
    };
  }

  // Approver actions: CLAIM_REVIEW, APPROVE, RETURN, REJECT, COMPLETE
  if (!WORKFLOW_APPROVER_ROLES.has(actor.roleCode)) {
    return {
      allowed: false,
      code: 'DENY_ROLE_SCOPE',
      reason: `Forbidden: role ${actor.roleCode} does not hold approval authority for ${action}.`,
    };
  }

  // DEPT_OFFICE approvers cannot approve requests outside their department/office
  const scope = getRoleScope(actor.roleCode);
  if (scope === 'DEPT_OFFICE') {
    const deptMatches = Boolean(actor.departmentId && actor.departmentId === workflow.departmentId);
    const officeMatches = Boolean(actor.officeId && actor.officeId === workflow.officeId);
    if (!deptMatches || !officeMatches) {
      return {
        allowed: false,
        code: 'DENY_SCOPE_MISMATCH',
        reason: 'Forbidden: cannot approve or act on requests from another department or office.',
      };
    }
  }

  return { allowed: true, code: 'ALLOWED', reason: 'Authorized approver within valid scope.' };
}

/**
 * Privilege escalation guard for IAM role updates.
 */
export function validateRoleChangeAuthorization(params: {
  actorUserId: string;
  actorRole: RoleCode;
  targetUserId: string;
  targetCurrentRole: RoleCode;
  nextRole: RoleCode;
}): { allowed: boolean; code: string; reason: string } {
  if (params.actorRole === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Blocked by SOD-03: Internal Auditor cannot modify user roles.',
    };
  }

  if (params.actorUserId === params.targetUserId) {
    return {
      allowed: false,
      code: 'DENY_SELF_ROLE_CHANGE',
      reason: 'Blocked: users cannot modify or escalate their own RBAC role.',
    };
  }

  const canManagePrivileged = params.actorRole === 'EXECUTIVE_MD' || params.actorRole === 'SUPER_ADMIN';

  if (
    !canManagePrivileged &&
    (PRIVILEGED_ADMIN_ROLES.has(params.nextRole) || PRIVILEGED_ADMIN_ROLES.has(params.targetCurrentRole))
  ) {
    return {
      allowed: false,
      code: 'DENY_PRIVILEGE_ESCALATION',
      reason: 'Blocked: only Executive MD or Super Admin may assign or modify Executive, Super Admin, or Internal Auditor roles.',
    };
  }

  if (params.actorRole !== 'EXECUTIVE_MD' && params.actorRole !== 'SUPER_ADMIN' && params.actorRole !== 'HR_MANAGER') {
    return {
      allowed: false,
      code: 'DENY_ROLE_SCOPE',
      reason: `Forbidden: role ${params.actorRole} cannot manage user roles.`,
    };
  }

  return { allowed: true, code: 'ALLOWED', reason: 'Role update authorized.' };
}

/**
 * Same-origin CSRF verification for mutating API requests when Origin header is present.
 */
export function isTrustedMutationOrigin(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser/same-origin requests without Origin header use Bearer auth
  if (!hostHeader) return false;
  try {
    const originUrl = new URL(originHeader);
    const normalizedHost = hostHeader.split(',')[0].trim().toLowerCase();
    return originUrl.host.toLowerCase() === normalizedHost;
  } catch {
    return false;
  }
}

const SENSITIVE_KEY_RE = /(pass(word|code)?|secret|token|authorization|cookie|credential|api[-_]?key|biometric)/i;

export function redactSensitiveMetadata(input: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!input) return {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      result[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = redactSensitiveMetadata(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function computeAuditChainHash(
  prevHash: string,
  entry: {
    organizationId: string;
    actorEmail: string;
    actorRole: string;
    module: string;
    action: string;
    entityType: string;
    entityId: string;
    summaryEn: string;
  },
): string {
  const canonical = JSON.stringify({
    prevHash,
    organizationId: entry.organizationId,
    actorEmail: entry.actorEmail,
    actorRole: entry.actorRole,
    module: entry.module,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    summaryEn: entry.summaryEn,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function verifyAuditHashChain(
  orderedOldestFirst: Array<{
    id: string;
    organizationId: string;
    actorEmail: string;
    actorRole: string;
    module: string;
    action: string;
    entityType: string;
    entityId: string;
    summaryEn: string;
    metadataJson?: Record<string, unknown> | null;
  }>,
): { valid: boolean; checkedCount: number; chainedCount: number; brokenIds: string[] } {
  let prevHash = 'GENESIS';
  let chainedCount = 0;
  const brokenIds: string[] = [];

  for (const row of orderedOldestFirst) {
    const meta = row.metadataJson ?? {};
    const storedHash = typeof meta.chainHash === 'string' ? meta.chainHash : null;
    const storedPrev = typeof meta.prevHash === 'string' ? meta.prevHash : null;

    if (!storedHash) {
      // Legacy Phase 1 row before hash-chaining was enabled — preserved safely
      continue;
    }

    chainedCount += 1;
    const expected = computeAuditChainHash(storedPrev ?? prevHash, row);
    if (storedHash !== expected || (chainedCount > 1 && storedPrev !== prevHash)) {
      brokenIds.push(row.id);
    }
    prevHash = storedHash;
  }

  return {
    valid: brokenIds.length === 0,
    checkedCount: orderedOldestFirst.length,
    chainedCount,
    brokenIds,
  };
}
