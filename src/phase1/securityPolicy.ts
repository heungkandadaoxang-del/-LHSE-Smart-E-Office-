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
  stepUpVerified?: boolean;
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

export type MfaLifecycleState =
  | 'NOT_ENROLLED'
  | 'PENDING_ENROLLMENT'
  | 'ENROLLED'
  | 'RESET_PENDING'
  | 'DISABLED';

const MAX_CLOCK_SKEW_SECONDS = 300;
export const MFA_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours per bound session
export const MFA_STEP_UP_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes for sensitive operations
export const RECENT_AUTH_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes required for MFA enrollment/rotation
export const SESSION_DEFAULT_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours persistent session TTL

/**
 * Defense-in-depth validation of Firebase ID token claims.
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
 * Strict Enterprise Sign-In Authorization Policy (V2.2):
 * - Zero hardcoded personal emails in source code (configuredOwnerEmail comes strictly from deployment env)
 * - Eliminates First-User Auto-Promotion
 * - Disables Automatic Unauthorized User Registration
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
      reason: 'Explicitly configured deployment bootstrap executive verified.',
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
 * Checks whether a token was issued before the user's persistent revocation watermark.
 */
export function isTokenIssuedBeforeRevocation(
  decoded: Pick<DecodedTokenClaimSubset, 'iat' | 'auth_time'>,
  revokedBeforeSeconds: number | undefined,
): boolean {
  if (!revokedBeforeSeconds) return false;
  const authTime = typeof decoded.auth_time === 'number' ? decoded.auth_time : 0;
  const issuedAt = typeof decoded.iat === 'number' ? decoded.iat : authTime;
  return issuedAt <= revokedBeforeSeconds || (authTime > 0 && authTime <= revokedBeforeSeconds);
}

/**
 * Evaluates persistent PostgreSQL session validity across restarts and multi-instance deployments.
 */
export function evaluateSessionValidity(params: {
  session: {
    id: string;
    userId: string;
    firebaseUid: string;
    status: string;
    revokedAt: Date | string | null;
    expiresAt: Date | string;
  };
  expectedUserId: string;
  expectedFirebaseUid: string;
  nowMs?: number;
}): { valid: boolean; code: string; reason: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.session.userId !== params.expectedUserId || params.session.firebaseUid !== params.expectedFirebaseUid) {
    return { valid: false, code: 'SESSION_IDENTITY_MISMATCH', reason: 'Session does not belong to authenticated user.' };
  }
  if (params.session.status === 'REVOKED' || params.session.revokedAt !== null) {
    return { valid: false, code: 'SESSION_REVOKED', reason: 'This session has been revoked. Please sign in again.' };
  }
  const expiresMs =
    params.session.expiresAt instanceof Date
      ? params.session.expiresAt.getTime()
      : Date.parse(params.session.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs || params.session.status === 'EXPIRED') {
    return { valid: false, code: 'SESSION_EXPIRED', reason: 'Your enterprise session has expired. Please sign in again.' };
  }
  if (params.session.status !== 'ACTIVE') {
    return { valid: false, code: 'SESSION_REVOKED', reason: 'Session is not active.' };
  }
  return { valid: true, code: 'ALLOWED', reason: 'Active bound session.' };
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
 * V2.2 STRICT SESSION-BOUND MFA EVALUATION:
 * - Never trusts a global user-level `mfaVerifiedAt` alone.
 * - Requires an ACTIVE, non-revoked session record bound to the caller's session ID.
 * - MFA verified in Session A does NOT grant MFA privileges to Session B.
 * - Also evaluates short-lived step-up authorization (15 min) for sensitive operations.
 */
export function isMfaSessionActive(params: {
  firebaseSecondFactor?: string | null;
  mfaEnabled: boolean;
  mfaState?: MfaLifecycleState;
  sessionStatus?: string;
  sessionRevokedAt?: Date | string | null;
  sessionMfaVerifiedAt?: Date | string | null;
  sessionStepUpVerifiedAt?: Date | string | null;
  tokenAuthTimeSec?: number;
  nowMs?: number;
}): {
  verified: boolean;
  method: 'FIREBASE_2FA' | 'TOTP' | 'NONE';
  stepUpVerified: boolean;
  stepUpExpiresAt: string | null;
} {
  const nowMs = params.nowMs ?? Date.now();

  if (params.sessionStatus && params.sessionStatus !== 'ACTIVE') {
    return { verified: false, method: 'NONE', stepUpVerified: false, stepUpExpiresAt: null };
  }
  if (params.sessionRevokedAt) {
    return { verified: false, method: 'NONE', stepUpVerified: false, stepUpExpiresAt: null };
  }

  if (params.firebaseSecondFactor) {
    const authTimeMs = typeof params.tokenAuthTimeSec === 'number' ? params.tokenAuthTimeSec * 1000 : nowMs;
    const stepUpFresh = nowMs - authTimeMs <= MFA_STEP_UP_MAX_AGE_MS;
    return {
      verified: true,
      method: 'FIREBASE_2FA',
      stepUpVerified: stepUpFresh,
      stepUpExpiresAt: stepUpFresh ? new Date(authTimeMs + MFA_STEP_UP_MAX_AGE_MS).toISOString() : null,
    };
  }

  const effectiveEnabled = params.mfaState ? params.mfaState === 'ENROLLED' : params.mfaEnabled;
  if (!effectiveEnabled || !params.sessionMfaVerifiedAt) {
    return { verified: false, method: 'NONE', stepUpVerified: false, stepUpExpiresAt: null };
  }

  const verifiedMs =
    params.sessionMfaVerifiedAt instanceof Date
      ? params.sessionMfaVerifiedAt.getTime()
      : Date.parse(params.sessionMfaVerifiedAt);
  if (!Number.isFinite(verifiedMs) || nowMs - verifiedMs > MFA_SESSION_MAX_AGE_MS) {
    return { verified: false, method: 'NONE', stepUpVerified: false, stepUpExpiresAt: null };
  }

  if (typeof params.tokenAuthTimeSec === 'number') {
    const authTimeMs = params.tokenAuthTimeSec * 1000;
    if (verifiedMs + 60_000 < authTimeMs) {
      return { verified: false, method: 'NONE', stepUpVerified: false, stepUpExpiresAt: null };
    }
  }

  const stepUpSource = params.sessionStepUpVerifiedAt ?? params.sessionMfaVerifiedAt;
  const stepUpMs = stepUpSource instanceof Date ? stepUpSource.getTime() : Date.parse(stepUpSource);
  const stepUpVerified = Number.isFinite(stepUpMs) && nowMs - stepUpMs <= MFA_STEP_UP_MAX_AGE_MS;

  return {
    verified: true,
    method: 'TOTP',
    stepUpVerified,
    stepUpExpiresAt: stepUpVerified ? new Date(stepUpMs + MFA_STEP_UP_MAX_AGE_MS).toISOString() : null,
  };
}

/**
 * V2.2 Secure MFA Enrollment & Rotation Policy Guard:
 * - Requires recent authentication (`auth_time` within 15 minutes) before enrolling or rotating MFA.
 * - NEVER allows an authenticated bearer token alone to overwrite an already `ENROLLED` MFA factor:
 *   rotating an existing enrolled secret requires active session-bound step-up MFA verification OR a valid current TOTP code.
 */
export function evaluateMfaEnrollmentGuard(params: {
  currentMfaState: MfaLifecycleState;
  tokenAuthTimeSec: number | undefined;
  sessionStepUpVerified: boolean;
  currentTotpCodeVerified?: boolean;
  nowMs?: number;
}): { allowed: boolean; code: string; reason: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.currentMfaState === 'DISABLED') {
    return {
      allowed: false,
      code: 'MFA_DISABLED_BY_ADMIN',
      reason: 'MFA enrollment is currently disabled on this account. Contact System Administration.',
    };
  }

  if (typeof params.tokenAuthTimeSec !== 'number') {
    return {
      allowed: false,
      code: 'AUTH_REAUTH_REQUIRED',
      reason: 'Recent authentication timestamp is required before enrolling MFA. Please sign in again.',
    };
  }
  const authAgeMs = nowMs - params.tokenAuthTimeSec * 1000;
  if (authAgeMs > RECENT_AUTH_MAX_AGE_MS) {
    return {
      allowed: false,
      code: 'AUTH_REAUTH_REQUIRED',
      reason: 'Recent sign-in (within 15 minutes) is required before enrolling or rotating MFA. Please sign in again.',
    };
  }

  if (params.currentMfaState === 'ENROLLED') {
    if (!params.sessionStepUpVerified && !params.currentTotpCodeVerified) {
      return {
        allowed: false,
        code: 'MFA_CURRENT_VERIFICATION_REQUIRED',
        reason:
          'This account already has an active MFA factor. Verify your current MFA code (step-up) before rotating to a new secret.',
      };
    }
  }

  return { allowed: true, code: 'ALLOWED', reason: 'Authorized to initiate pending MFA enrollment.' };
}

/**
 * V2.2 Persistent MFA Rate Limiting & Escalating Cooldown Policy:
 * - 5 failed attempts within 5 minutes triggers temporary escalating cooldown:
 *   Level 1: 60 seconds, Level 2: 300 seconds (5 min), Level 3+: 900 seconds (15 min)
 * - Emits security event & administrator notification when threshold is crossed.
 */
export const MFA_RATE_WINDOW_MS = 5 * 60 * 1000;
export const MFA_MAX_FAILED_ATTEMPTS = 5;

export function evaluateMfaRateLimitFailure(params: {
  previousFailedCount: number;
  previousWindowStartedAtMs: number;
  previousCooldownUntilMs: number | null;
  previousEscalationLevel: number;
  nowMs?: number;
}): {
  blocked: boolean;
  retryAfterSeconds: number;
  nextFailedCount: number;
  nextWindowStartedAtMs: number;
  nextCooldownUntilMs: number | null;
  nextEscalationLevel: number;
  shouldEmitSecurityEvent: boolean;
  shouldNotifyAdmins: boolean;
} {
  const nowMs = params.nowMs ?? Date.now();

  if (params.previousCooldownUntilMs && params.previousCooldownUntilMs > nowMs) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((params.previousCooldownUntilMs - nowMs) / 1000)),
      nextFailedCount: params.previousFailedCount,
      nextWindowStartedAtMs: params.previousWindowStartedAtMs,
      nextCooldownUntilMs: params.previousCooldownUntilMs,
      nextEscalationLevel: params.previousEscalationLevel,
      shouldEmitSecurityEvent: false,
      shouldNotifyAdmins: false,
    };
  }

  const windowExpired = nowMs - params.previousWindowStartedAtMs > MFA_RATE_WINDOW_MS;
  const nextFailedCount = windowExpired ? 1 : params.previousFailedCount + 1;
  const nextWindowStartedAtMs = windowExpired ? nowMs : params.previousWindowStartedAtMs;

  if (nextFailedCount >= MFA_MAX_FAILED_ATTEMPTS) {
    const nextEscalationLevel = Math.min(params.previousEscalationLevel + 1, 5);
    const cooldownSec = nextEscalationLevel === 1 ? 60 : nextEscalationLevel === 2 ? 300 : 900;
    const nextCooldownUntilMs = nowMs + cooldownSec * 1000;
    return {
      blocked: true,
      retryAfterSeconds: cooldownSec,
      nextFailedCount: 0,
      nextWindowStartedAtMs: nowMs,
      nextCooldownUntilMs,
      nextEscalationLevel,
      shouldEmitSecurityEvent: true,
      shouldNotifyAdmins: nextEscalationLevel >= 1,
    };
  }

  return {
    blocked: false,
    retryAfterSeconds: 0,
    nextFailedCount,
    nextWindowStartedAtMs,
    nextCooldownUntilMs: null,
    nextEscalationLevel: params.previousEscalationLevel,
    shouldEmitSecurityEvent: nextFailedCount >= 3,
    shouldNotifyAdmins: false,
  };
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
 * V2.2 Trusted Origin & CSRF Validation:
 * - When `trustedOrigins` allowlist is configured, strictly matches against the allowlist (never trusts arbitrary forwarded hosts).
 * - Otherwise verifies exact host match against the server Host header.
 */
export function isTrustedMutationOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  refererHeader?: string | undefined,
  trustedOriginsCsv?: string,
): boolean {
  const candidate = originHeader || refererHeader;
  if (!candidate) return true; // Non-browser Bearer API clients omit Origin/Referer

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    return false;
  }

  const allowlist = (trustedOriginsCsv ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (allowlist.length > 0) {
    return allowlist.includes(parsedUrl.origin.toLowerCase());
  }

  if (!hostHeader) return false;
  const normalizedHost = hostHeader.split(',')[0].trim().toLowerCase();
  return parsedUrl.host.toLowerCase() === normalizedHost;
}

/**
 * Builds Firebase-compatible Content-Security-Policy and baseline security headers.
 */
export function buildProductionSecurityHeaders(options: {
  isProduction: boolean;
  isHttps: boolean;
  trustedFrameAncestors?: string;
}): Record<string, string> {
  const frameAncestors = options.trustedFrameAncestors?.trim() || (options.isProduction ? "'none'" : "'self' https://*.google.com https://*.googleusercontent.com");

  const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${frameAncestors}`,
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://www.gstatic.com https://maps.googleapis.com https://maps.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com https://maps.googleapis.com https://maps.gstatic.com https://*.ggpht.com",
    "connect-src 'self' https://*.googleapis.com https://maps.gstatic.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com https://accounts.google.com https://*.firebaseio.com",
    "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://*.web.app",
    "form-action 'self'",
  ];

  const headers: Record<string, string> = {
    'Content-Security-Policy': cspDirectives.join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(self), microphone=(), camera=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  };

  if (options.isProduction && options.isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  return headers;
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    consume(key: string, nowMs: number = Date.now()): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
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

const SENSITIVE_KEY_RE = /(pass(word|code)?|secret|token|authorization|cookie|credential|api[-_]?key|biometric|recovery[-_]?code|dek|kek)/i;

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
    if (!storedHash) continue;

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

const CLASSIFICATION_RANK: Record<string, number> = {
  PUBLIC: 0,
  INTERNAL: 1,
  CONFIDENTIAL: 2,
  RESTRICTED: 3,
};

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

/**
 * V2.2 Classification Downgrade Prevention (validates BOTH current and proposed attributes):
 * - First validates mutation rights on BOTH existing and proposed document scope/classification.
 * - Downgrading CONFIDENTIAL or RESTRICTED to a lower tier requires EXECUTIVE_MD + active step-up MFA.
 */
export function canChangeDocumentClassification(
  actor: ScopedActor,
  existing: { departmentId: string; officeId: string; classification: string; ownerUserId: string | null },
  nextClassification: string,
): { allowed: boolean; code: string; reason: string } {
  const existingRead = canReadVaultDocument(actor, existing);
  if (!existingRead.allowed) return existingRead;

  const existingMutate = canMutateVaultDocument(actor, existing);
  if (!existingMutate.allowed) return existingMutate;

  const proposedMutate = canMutateVaultDocument(actor, {
    departmentId: existing.departmentId,
    officeId: existing.officeId,
    classification: nextClassification,
  });
  if (!proposedMutate.allowed) return proposedMutate;

  const currentRank = CLASSIFICATION_RANK[existing.classification] ?? 1;
  const nextRank = CLASSIFICATION_RANK[nextClassification] ?? 1;

  if (nextRank < currentRank && currentRank >= CLASSIFICATION_RANK.CONFIDENTIAL) {
    if (actor.roleCode !== 'EXECUTIVE_MD') {
      return {
        allowed: false,
        code: 'DENY_CLASSIFICATION_DOWNGRADE',
        reason: 'Blocked: downgrading CONFIDENTIAL or RESTRICTED documents requires Executive MD authority.',
      };
    }
    if (!actor.mfaVerified || actor.stepUpVerified === false) {
      return {
        allowed: false,
        code: 'DENY_STEP_UP_MFA_REQUIRED',
        reason: 'Step-up MFA verification (within 15 minutes) is required to downgrade document classification.',
      };
    }
  }

  return { allowed: true, code: 'ALLOWED', reason: 'Classification transition authorized.' };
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
