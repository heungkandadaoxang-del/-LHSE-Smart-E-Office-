import crypto from 'crypto';
import { ROLE_DEFINITIONS, RoleCode } from '../phase0/policyEngine.ts';
import { WorkflowAction } from '../phase0/workflowEngine.ts';
import { WORKFLOW_APPROVER_ROLES_LIST } from './domainLogic.ts';

export { WORKFLOW_APPROVER_ROLES_LIST };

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
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  firebase?: {
    sign_in_provider?: string;
    sign_in_second_factor?: string;
  };
}

export interface TokenValidationResult {
  valid: boolean;
  code?:
    | 'TOKEN_MISSING_SUBJECT'
    | 'TOKEN_AUDIENCE_MISMATCH'
    | 'TOKEN_ISSUER_MISMATCH'
    | 'TOKEN_EXPIRED'
    | 'TOKEN_ISSUED_IN_FUTURE'
    | 'TOKEN_MISSING_EMAIL'
    | 'TOKEN_EMAIL_UNVERIFIED'
    | 'TOKEN_REVOKED_ON_LOGOUT';
  error?: string;
}

const MAX_CLOCK_SKEW_SECONDS = 300;
export const MFA_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

/**
 * Defense-in-depth validation of Firebase ID token claims:
 * - subject / uid consistency
 * - project audience & Google securetoken issuer
 * - expiration and issued-at clock skew
 * - verified email requirement (prevents unverified-email owner or HR record hijacking)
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
  if (typeof decoded.iat === 'number' && decoded.iat > nowSeconds + MAX_CLOCK_SKEW_SECONDS) {
    return { valid: false, code: 'TOKEN_ISSUED_IN_FUTURE', error: 'Token issue timestamp is invalid.' };
  }
  if (!decoded.email || typeof decoded.email !== 'string' || !decoded.email.includes('@')) {
    return { valid: false, code: 'TOKEN_MISSING_EMAIL', error: 'Verified enterprise email claim is required.' };
  }
  if (decoded.email_verified !== true) {
    return {
      valid: false,
      code: 'TOKEN_EMAIL_UNVERIFIED',
      error: 'Email address must be verified before accessing enterprise records.',
    };
  }
  return { valid: true };
}

/**
 * Strict Enterprise Sign-In Authorization Policy:
 * - Eliminates First-User Auto-Promotion (empty DB NEVER grants admin to an arbitrary caller)
 * - Disables Automatic Unauthorized User Registration (unknown Google accounts are rejected with 403)
 * - Authorizes ONLY:
 *   1. Existing ACTIVE user matched by Firebase UID
 *   2. Pre-registered ACTIVE enterprise user matched by verified email (binds UID on first sign-in)
 *   3. Explicitly configured bootstrap owner email (verified email only)
 */
export function evaluateUserSignInAuthorization(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  existingByUid: { id: string; status: string } | null;
  existingByEmail: { id: string; uid: string; status: string } | null;
  configuredOwnerEmail: string;
}): {
  allowed: boolean;
  mode?: 'EXISTING_UID' | 'BIND_PREAUTHORIZED_EMAIL' | 'BOOTSTRAP_CONFIGURED_OWNER';
  code: string;
  reason: string;
} {
  if (!params.emailVerified) {
    return {
      allowed: false,
      code: 'TOKEN_EMAIL_UNVERIFIED',
      reason: 'Email address must be verified before signing into LHSE Enterprise.',
    };
  }

  if (params.existingByUid) {
    if (params.existingByUid.status !== 'ACTIVE') {
      return {
        allowed: false,
        code: 'ACCOUNT_INACTIVE',
        reason: 'Your enterprise account is inactive. Contact System Administration.',
      };
    }
    return {
      allowed: true,
      mode: 'EXISTING_UID',
      code: 'ALLOWED',
      reason: 'Authorized existing enterprise account.',
    };
  }

  if (params.existingByEmail) {
    if (params.existingByEmail.status !== 'ACTIVE') {
      return {
        allowed: false,
        code: 'ACCOUNT_INACTIVE',
        reason: 'Your pre-registered enterprise account is currently inactive.',
      };
    }
    return {
      allowed: true,
      mode: 'BIND_PREAUTHORIZED_EMAIL',
      code: 'ALLOWED',
      reason: 'Pre-authorized enterprise account matched by verified email.',
    };
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedOwner = params.configuredOwnerEmail.trim().toLowerCase();
  if (normalizedOwner && normalizedEmail === normalizedOwner) {
    return {
      allowed: true,
      mode: 'BOOTSTRAP_CONFIGURED_OWNER',
      code: 'ALLOWED',
      reason: 'Explicitly configured organization owner verified.',
    };
  }

  return {
    allowed: false,
    code: 'UNAUTHORIZED_USER_REGISTRATION_DISABLED',
    reason:
      'Self-registration is disabled. Your Google account is not pre-authorized in LHSE IAM. Contact System Administration or HR to register your account.',
  };
}

/**
 * Checks whether a token was issued before the user's last server-recorded sign-out / revocation timestamp.
 */
export function isTokenIssuedBeforeRevocation(
  decoded: Pick<DecodedTokenClaimSubset, 'iat' | 'auth_time'>,
  revokedBeforeSeconds: number | undefined,
): boolean {
  if (!revokedBeforeSeconds) return false;
  const issuedAt = typeof decoded.iat === 'number' ? decoded.iat : decoded.auth_time ?? 0;
  return issuedAt <= revokedBeforeSeconds;
}

// --- Real RFC 6238 TOTP Multi-Factor Authentication (pure Node crypto HMAC-SHA1) ---

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(numBytes = 20): string {
  const bytes = crypto.randomBytes(numBytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpCode(
  base32Secret: string,
  timestampMs: number = Date.now(),
  stepSeconds = 30,
  digits = 6,
): string {
  const key = decodeBase32(base32Secret);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, '0');
}

export function verifyTotpCode(
  base32Secret: string,
  submittedCode: string,
  options?: { timestampMs?: number; window?: number; stepSeconds?: number },
): { valid: boolean; matchedStep?: number } {
  const normalized = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized) || !base32Secret) {
    return { valid: false };
  }
  const timestampMs = options?.timestampMs ?? Date.now();
  const stepSeconds = options?.stepSeconds ?? 30;
  const window = options?.window ?? 1;
  const currentStep = Math.floor(timestampMs / 1000 / stepSeconds);
  const submittedBuf = Buffer.from(normalized, 'utf8');

  for (let delta = -window; delta <= window; delta += 1) {
    const candidateMs = (currentStep + delta) * stepSeconds * 1000;
    const expected = generateTotpCode(base32Secret, candidateMs, stepSeconds);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === submittedBuf.length && crypto.timingSafeEqual(expectedBuf, submittedBuf)) {
      return { valid: true, matchedStep: currentStep + delta };
    }
  }
  return { valid: false };
}

export function buildOtpAuthUri(email: string, base32Secret: string, issuer = 'LHSE Smart E-Office'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${base32Secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Evaluates whether a user currently holds a real, active MFA verification:
 * - Either Firebase second factor (`sign_in_second_factor`) is present in the ID token, OR
 * - Server-verified TOTP timestamp (`mfaVerifiedAt`) is valid, recent (within 12h),
 *   and at or after the current session's `auth_time`.
 */
export function isMfaSessionActive(params: {
  firebaseSecondFactor?: string | null;
  mfaEnabled: boolean;
  mfaVerifiedAt: Date | string | null | undefined;
  tokenAuthTimeSec?: number;
  nowMs?: number;
}): { verified: boolean; method: 'FIREBASE_2FA' | 'TOTP' | 'NONE' } {
  if (params.firebaseSecondFactor) {
    return { verified: true, method: 'FIREBASE_2FA' };
  }
  if (!params.mfaEnabled || !params.mfaVerifiedAt) {
    return { verified: false, method: 'NONE' };
  }
  const verifiedMs =
    params.mfaVerifiedAt instanceof Date
      ? params.mfaVerifiedAt.getTime()
      : Date.parse(params.mfaVerifiedAt);
  if (!Number.isFinite(verifiedMs)) {
    return { verified: false, method: 'NONE' };
  }
  const nowMs = params.nowMs ?? Date.now();
  if (nowMs - verifiedMs > MFA_SESSION_MAX_AGE_MS) {
    return { verified: false, method: 'NONE' };
  }
  if (typeof params.tokenAuthTimeSec === 'number') {
    const authTimeMs = params.tokenAuthTimeSec * 1000;
    // Allow 60s clock drift margin
    if (verifiedMs + 60_000 < authTimeMs) {
      return { verified: false, method: 'NONE' };
    }
  }
  return { verified: true, method: 'TOTP' };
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

const ORG_WIDE_WORKFLOW_CREATE_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'HR_MANAGER',
  'HR_OFFICER',
  'FINANCE_MANAGER',
  'FINANCE_OFFICER',
  'PROCUREMENT_OFFICER',
]);

const WORKFLOW_APPROVER_ROLES: ReadonlySet<RoleCode> = new Set(WORKFLOW_APPROVER_ROLES_LIST);

const PRIVILEGED_ADMIN_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'SUPER_ADMIN',
  'INTERNAL_AUDITOR',
]);

export function isValidWorkflowApproverRole(role: RoleCode): boolean {
  return WORKFLOW_APPROVER_ROLES.has(role);
}

export function getRoleScope(roleCode: RoleCode): 'SELF' | 'DEPT_OFFICE' | 'ORG' {
  const def = ROLE_DEFINITIONS.find((r) => r.code === roleCode);
  return def?.defaultScope ?? 'SELF';
}

/**
 * Enforces SOD-02, SOD-03, and department/office scope when submitting new workflow requests.
 */
export function canCreateWorkflowForScope(
  actor: ScopedActor,
  target: { departmentId: string; officeId: string; currentApproverRole: RoleCode },
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Blocked by SOD-03: Internal Auditor cannot create operational workflow requests.',
    };
  }

  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot submit operational finance, HR, or procurement requests.',
    };
  }

  if (!isValidWorkflowApproverRole(target.currentApproverRole)) {
    return {
      allowed: false,
      code: 'INVALID_APPROVER_ROLE',
      reason: `Role ${target.currentApproverRole} is not a valid workflow approver role.`,
    };
  }

  if (ORG_WIDE_WORKFLOW_CREATE_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: 'ALLOWED', reason: 'Authorized org-wide submission scope.' };
  }

  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (!deptMatches || !officeMatches) {
    return {
      allowed: false,
      code: 'DENY_SCOPE_MISMATCH',
      reason: 'Forbidden: you may only submit requests for your assigned department and office.',
    };
  }

  return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
}

/**
 * Object-level authorization for employee records & assignment timelines.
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

  if (!WORKFLOW_APPROVER_ROLES.has(actor.roleCode)) {
    return {
      allowed: false,
      code: 'DENY_ROLE_SCOPE',
      reason: `Forbidden: role ${actor.roleCode} does not hold approval authority for ${action}.`,
    };
  }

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
 * Same-origin verification for mutating API requests.
 * Checks Origin first; if Origin is omitted, verifies Referer when present.
 */
export function isTrustedMutationOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  refererHeader?: string | undefined,
): boolean {
  const candidate = originHeader || refererHeader;
  if (!candidate) return true; // Non-browser Bearer API clients omit Origin/Referer
  if (!hostHeader) return false;
  try {
    const parsedUrl = new URL(candidate);
    const normalizedHost = hostHeader.split(',')[0].trim().toLowerCase();
    return parsedUrl.host.toLowerCase() === normalizedHost;
  } catch {
    return false;
  }
}

/**
 * Lightweight in-memory sliding-window rate limiter for API abuse protection.
 */
export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    consume(key: string, nowMs: number = Date.now()): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
      // Periodic prune to avoid unbounded memory growth
      if (buckets.size > 2000) {
        for (const [k, b] of buckets.entries()) {
          if (b.resetAt <= nowMs) buckets.delete(k);
        }
      }

      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= nowMs) {
        buckets.set(key, { count: 1, resetAt: nowMs + options.windowMs });
        return {
          allowed: true,
          remaining: Math.max(0, options.maxRequests - 1),
          retryAfterSeconds: Math.ceil(options.windowMs / 1000),
        };
      }

      if (existing.count >= options.maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, options.maxRequests - existing.count),
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    },
  };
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

// --- Phase 2 Module RBAC / ABAC & Classification Guards ---

const ORG_WIDE_CORRESPONDENCE_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'HR_MANAGER',
  'FINANCE_MANAGER',
  'INTERNAL_AUDITOR',
]);

export function canReadCorrespondenceRecord(
  actor: ScopedActor,
  record: { departmentId: string; officeId: string; priority: string },
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot inspect operational correspondence.',
    };
  }
  if (ORG_WIDE_CORRESPONDENCE_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: 'ALLOWED', reason: 'Authorized org-wide correspondence read scope.' };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === record.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === record.officeId);
  if (record.priority === 'CONFIDENTIAL' && getRoleScope(actor.roleCode) === 'SELF') {
    return {
      allowed: false,
      code: 'DENY_CONFIDENTIAL_CLASSIFICATION',
      reason: 'Confidential correspondence requires management, executive, or audit clearance.',
    };
  }
  if (deptMatches && officeMatches) {
    return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
  }
  return {
    allowed: false,
    code: 'DENY_SCOPE_MISMATCH',
    reason: 'Access denied: cross-department or cross-office correspondence access is blocked.',
  };
}

export function canMutateCorrespondenceRecord(
  actor: ScopedActor,
  target: { departmentId: string; officeId: string },
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Blocked by SOD-03: Internal Auditor has read-only access to correspondence.',
    };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot mutate operational correspondence.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'FINANCE_MANAGER') {
    return { allowed: true, code: 'ALLOWED', reason: 'Org-wide correspondence management role.' };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (deptMatches && officeMatches) {
    return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
  }
  return {
    allowed: false,
    code: 'DENY_SCOPE_MISMATCH',
    reason: 'Forbidden: you may only register or update correspondence for your assigned department and office.',
  };
}

const RESTRICTED_VAULT_ROLES: ReadonlySet<RoleCode> = new Set([
  'EXECUTIVE_MD',
  'INTERNAL_AUDITOR',
  'FINANCE_MANAGER',
  'HR_MANAGER',
]);

export function canReadVaultDocument(
  actor: ScopedActor,
  doc: { departmentId: string; officeId: string; classification: string; ownerUserId: string | null },
): { allowed: boolean; code: string; reason: string } {
  const isOwner = doc.ownerUserId !== null && doc.ownerUserId === actor.id;
  if (actor.roleCode === 'SUPER_ADMIN') {
    if (isOwner || doc.classification === 'PUBLIC') {
      return { allowed: true, code: 'ALLOWED', reason: 'Public or own document.' };
    }
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot access internal/confidential business vault documents.',
    };
  }
  if (doc.classification === 'PUBLIC') {
    return { allowed: true, code: 'ALLOWED', reason: 'Public organization document.' };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: true, code: 'ALLOWED', reason: 'Executive / Internal Audit clearance.' };
  }
  if (isOwner) {
    return { allowed: true, code: 'ALLOWED', reason: 'Document owner.' };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === doc.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === doc.officeId);
  if (doc.classification === 'RESTRICTED') {
    if (RESTRICTED_VAULT_ROLES.has(actor.roleCode) && deptMatches && officeMatches) {
      return { allowed: true, code: 'ALLOWED', reason: 'Department manager clearance for restricted document.' };
    }
    return {
      allowed: false,
      code: 'DENY_RESTRICTED_CLASSIFICATION',
      reason: 'Access denied: RESTRICTED vault documents require Executive, Audit, or scoped Manager clearance.',
    };
  }
  if (doc.classification === 'CONFIDENTIAL') {
    if (getRoleScope(actor.roleCode) !== 'SELF' && deptMatches && officeMatches) {
      return { allowed: true, code: 'ALLOWED', reason: 'Scoped supervisory clearance for confidential document.' };
    }
    return {
      allowed: false,
      code: 'DENY_CONFIDENTIAL_CLASSIFICATION',
      reason: 'Access denied: CONFIDENTIAL vault documents are restricted to authorized department leadership.',
    };
  }
  // INTERNAL classification: same department & office
  if (deptMatches && officeMatches) {
    return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
  }
  return {
    allowed: false,
    code: 'DENY_SCOPE_MISMATCH',
    reason: 'Access denied: cross-department or cross-office vault document access is blocked.',
  };
}

export function canMutateVaultDocument(
  actor: ScopedActor,
  target: { departmentId: string; officeId: string; classification: string },
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Blocked by SOD-03: Internal Auditor cannot upload or modify operational vault documents.',
    };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot upload or alter business vault documents.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'FINANCE_MANAGER') {
    return { allowed: true, code: 'ALLOWED', reason: 'Org-wide document governance role.' };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (target.classification === 'RESTRICTED' && getRoleScope(actor.roleCode) === 'SELF') {
    return {
      allowed: false,
      code: 'DENY_RESTRICTED_CLASSIFICATION',
      reason: 'Only managers or executives may classify documents as RESTRICTED.',
    };
  }
  if (deptMatches && officeMatches) {
    return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
  }
  return {
    allowed: false,
    code: 'DENY_SCOPE_MISMATCH',
    reason: 'Forbidden: cannot store documents for another department or office.',
  };
}

export function canReadMeetingRecord(
  actor: ScopedActor,
  meeting: { departmentId: string; officeId: string; meetingType: string; organizerUserId: string | null },
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'SUPER_ADMIN') {
    if (meeting.organizerUserId === actor.id) {
      return { allowed: true, code: 'ALLOWED', reason: 'Own organized meeting.' };
    }
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot read private executive/departmental meetings.',
    };
  }
  if (
    actor.roleCode === 'EXECUTIVE_MD' ||
    actor.roleCode === 'INTERNAL_AUDITOR' ||
    actor.roleCode === 'HR_MANAGER' ||
    actor.roleCode === 'FINANCE_MANAGER'
  ) {
    return { allowed: true, code: 'ALLOWED', reason: 'Authorized org-wide meeting visibility.' };
  }
  if (meeting.organizerUserId && meeting.organizerUserId === actor.id) {
    return { allowed: true, code: 'ALLOWED', reason: 'Meeting organizer.' };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === meeting.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === meeting.officeId);
  if (deptMatches && officeMatches) {
    return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
  }
  return {
    allowed: false,
    code: 'DENY_SCOPE_MISMATCH',
    reason: 'Access denied: cross-department or cross-office meeting access is blocked.',
  };
}

export function canMutateMeetingRecord(
  actor: ScopedActor,
  target: { departmentId: string; officeId: string },
): { allowed: boolean; code: string; reason: string } {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      reason: 'Blocked by SOD-03: Internal Auditor cannot modify operational meetings.',
    };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      reason: 'Blocked by SOD-02: Super Admin cannot mutate business meetings.',
    };
  }
  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'FINANCE_MANAGER') {
    return { allowed: true, code: 'ALLOWED', reason: 'Org-wide meeting organizer authority.' };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (deptMatches && officeMatches) {
    return { allowed: true, code: 'ALLOWED', reason: 'Within assigned department and office scope.' };
  }
  return {
    allowed: false,
    code: 'DENY_SCOPE_MISMATCH',
    reason: 'Forbidden: cannot schedule or modify meetings for another department or office.',
  };
}

export function canAccessNotification(
  actor: Pick<ScopedActor, 'id'>,
  notification: { recipientUserId: string },
): { allowed: boolean; code: string; reason: string } {
  if (notification.recipientUserId === actor.id) {
    return { allowed: true, code: 'ALLOWED', reason: 'Notification recipient matches actor.' };
  }
  return {
    allowed: false,
    code: 'DENY_OWNERSHIP_MISMATCH',
    reason: 'Forbidden: you may only read or acknowledge your own notifications.',
  };
}

export function computeDocumentSha256(payload: {
  docCode: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  titleEn: string;
  description: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
}
