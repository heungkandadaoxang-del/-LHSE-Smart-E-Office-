import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { verifyFirebaseIdToken } from '../lib/firebase-admin.ts';
import { resolveAuthorizedUser, resolveOrCreatePersistentSession } from '../db/repository.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import {
  evaluateSessionValidity,
  isMfaSessionActive,
  isTokenIssuedBeforeRevocation,
  MfaLifecycleState,
  validateDecodedIdTokenClaims,
} from '../phase1/securityPolicy.ts';

export interface DbUserRecord {
  id: string;
  uid: string;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
  email: string;
  displayName: string;
  roleCode: RoleCode;
  mfaState: MfaLifecycleState;
  mfaVerified: boolean;
  mfaEnabled: boolean;
  mfaVerifiedAt: string | null;
  mfaMethod: 'FIREBASE_2FA' | 'TOTP' | 'NONE';
  sessionId: string;
  stepUpVerified: boolean;
  stepUpExpiresAt: string | null;
  status: string;
}

export interface AuthRequest extends Request {
  correlationId?: string;
  user?: DecodedIdToken;
  dbUser?: DbUserRecord;
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Attaches a unique correlation ID to every incoming request for sanitized audit & error tracing.
 */
export function attachCorrelationId(req: AuthRequest, res: Response, next: NextFunction) {
  const incoming = req.headers['x-correlation-id'];
  const correlationId =
    typeof incoming === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)
      ? incoming
      : crypto.randomUUID();
  req.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  next();
}

/**
 * Classifies errors strictly across separated stages:
 * 1. Token extraction & format (401)
 * 2. Firebase cryptographic verification & revocation (401 / 403 / 503)
 * 3. Token claim validation (401)
 * 4. Database account resolution & authorization (403 / 503 — NEVER wrapped as 401 invalid token!)
 * 5. Persistent PostgreSQL session & revocation check (401 / 503)
 * 6. Session-bound MFA & step-up evaluation
 */
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const correlationId = req.correlationId || crypto.randomUUID();
  req.correlationId = correlationId;

  // Stage 1: Bearer token extraction
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      code: 'AUTH_MISSING_TOKEN',
      error: 'Unauthorized: Missing Bearer token',
      correlationId,
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    return res.status(401).json({
      code: 'AUTH_INVALID_TOKEN',
      error: 'Unauthorized: Invalid Bearer token format',
      correlationId,
    });
  }

  // Stage 2: Firebase cryptographic token verification & upstream revocation check
  let decodedToken: DecodedIdToken;
  try {
    const verification = await verifyFirebaseIdToken(token);
    decodedToken = verification.decoded;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : 'AUTH_INVALID_TOKEN';
    console.error(`[LHSE Auth][${correlationId}] Firebase verification failed:`, code);

    if (code === 'AUTH_PROVIDER_UNAVAILABLE') {
      return res.status(503).json({
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        error: 'Authentication revocation service is temporarily unavailable. Please try again shortly.',
        correlationId,
      });
    }
    if (code === 'auth/user-disabled') {
      return res.status(403).json({
        code: 'ACCOUNT_DISABLED',
        error: 'This account has been disabled.',
        correlationId,
      });
    }
    if (code === 'auth/id-token-revoked') {
      return res.status(401).json({
        code: 'TOKEN_REVOKED',
        error: 'Session token has been revoked. Please sign in again.',
        correlationId,
      });
    }
    if (code === 'auth/id-token-expired') {
      return res.status(401).json({
        code: 'TOKEN_EXPIRED',
        error: 'Session token has expired. Please refresh or sign in again.',
        correlationId,
      });
    }
    return res.status(401).json({
      code: 'AUTH_INVALID_TOKEN',
      error: 'Unauthorized: Invalid or expired authentication token.',
      correlationId,
    });
  }

  // Stage 3: Defense-in-depth token claim validation
  const claimCheck = validateDecodedIdTokenClaims(decodedToken, firebaseConfig.projectId);
  if (!claimCheck.valid) {
    return res.status(401).json({
      code: claimCheck.code,
      error: claimCheck.error ?? 'Unauthorized: Invalid token claims',
      correlationId,
    });
  }

  req.user = decodedToken;

  // Stage 4: Database account lookup & enterprise authorization (strictly separated from token 401s)
  let syncedUser;
  try {
    syncedUser = await resolveAuthorizedUser(
      decodedToken.uid,
      decodedToken.email!,
      decodedToken.name ?? decodedToken.email!.split('@')[0] ?? 'LHSE User',
      {
        emailVerified: decodedToken.email_verified === true,
        correlationId,
        ipAddress: getClientIp(req),
      },
    );
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : 'DATABASE_UNAVAILABLE';
    console.error(`[LHSE Auth][${correlationId}] Account authorization stage error:`, code);

    if (code === 'UNAUTHORIZED_USER_REGISTRATION_DISABLED') {
      return res.status(403).json({
        code: 'UNAUTHORIZED_USER_REGISTRATION_DISABLED',
        error:
          'Self-registration is disabled. Your Google account is not pre-authorized in LHSE IAM. Contact System Administration or HR.',
        correlationId,
      });
    }
    if (code === 'ACCOUNT_INACTIVE') {
      return res.status(403).json({
        code: 'ACCOUNT_INACTIVE',
        error: 'Your enterprise account is currently inactive. Contact System Administration.',
        correlationId,
      });
    }
    if (code === 'TOKEN_EMAIL_UNVERIFIED') {
      return res.status(401).json({
        code: 'TOKEN_EMAIL_UNVERIFIED',
        error: 'Email address must be verified before accessing enterprise records.',
        correlationId,
      });
    }
    // Database / infrastructure error MUST return 503, never 401 AUTH_INVALID_TOKEN
    return res.status(503).json({
      code: 'DATABASE_UNAVAILABLE',
      error: 'Enterprise identity service is temporarily unavailable. Please try again shortly.',
      correlationId,
    });
  }

  if (syncedUser.status !== 'ACTIVE') {
    return res.status(403).json({
      code: 'ACCOUNT_INACTIVE',
      error: 'Your enterprise account is currently inactive. Contact System Administration.',
      correlationId,
    });
  }

  // Stage 5: Persistent PostgreSQL revocation watermark & bound session validation
  const revokedBeforeSec = syncedUser.sessionsRevokedBefore
    ? Math.floor(new Date(syncedUser.sessionsRevokedBefore).getTime() / 1000)
    : undefined;
  if (isTokenIssuedBeforeRevocation(decodedToken, revokedBeforeSec)) {
    return res.status(401).json({
      code: 'SESSION_REVOKED',
      error: 'All prior sessions were revoked. Please sign in again.',
      correlationId,
    });
  }

  let sessionRecord;
  let issuedBindingToken: string | null = null;
  try {
    const sessionBindingToken =
      typeof req.headers['x-lhse-session-token'] === 'string'
        ? req.headers['x-lhse-session-token'].trim()
        : undefined;
    const legacyRequestedSessionId =
      !sessionBindingToken && typeof req.headers['x-lhse-session-id'] === 'string'
        ? req.headers['x-lhse-session-id'].trim()
        : undefined;

    const resolved = await resolveOrCreatePersistentSession({
      user: syncedUser,
      firebaseUid: decodedToken.uid,
      tokenAuthTime: decodedToken.auth_time ?? decodedToken.iat ?? Math.floor(Date.now() / 1000),
      sessionBindingToken,
      legacyRequestedSessionId,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 240),
    });
    sessionRecord = resolved.session;
    issuedBindingToken = resolved.issuedBindingToken;
  } catch (error) {
    const errCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : 'SESSION_STORE_UNAVAILABLE';
    if (errCode === 'INVALID_SESSION_BINDING') {
      return res.status(401).json({
        code: 'INVALID_SESSION_BINDING',
        error: 'Session binding credential is invalid or forged. Please sign in again.',
        correlationId,
      });
    }
    console.error(`[LHSE Auth][${correlationId}] Persistent session resolution failed`);
    return res.status(503).json({
      code: 'SESSION_STORE_UNAVAILABLE',
      error: 'Session service is temporarily unavailable. Please try again shortly.',
      correlationId,
    });
  }

  const sessionCheck = evaluateSessionValidity({
    session: sessionRecord,
    expectedUserId: syncedUser.id,
    expectedFirebaseUid: decodedToken.uid,
  });
  if (!sessionCheck.valid) {
    return res.status(401).json({
      code: sessionCheck.code,
      error: sessionCheck.reason,
      correlationId,
    });
  }

  // Stage 6: Strictly Session-Bound MFA & Step-Up Evaluation (never global user-level mfaVerifiedAt)
  const mfaState = (syncedUser.mfaState as MfaLifecycleState) || (syncedUser.mfaEnabled ? 'ENROLLED' : 'NOT_ENROLLED');
  const sessionMfa = isMfaSessionActive({
    firebaseSecondFactor: decodedToken.firebase?.sign_in_second_factor ?? null,
    mfaEnabled: Boolean(syncedUser.mfaEnabled),
    mfaState,
    sessionStatus: sessionRecord.status,
    sessionRevokedAt: sessionRecord.revokedAt,
    sessionMfaVerifiedAt: sessionRecord.mfaVerifiedAt,
    sessionStepUpVerifiedAt: sessionRecord.stepUpVerifiedAt,
    tokenAuthTimeSec: decodedToken.auth_time,
  });

  res.setHeader('X-LHSE-Session-Id', sessionRecord.id);
  if (issuedBindingToken) {
    res.setHeader('X-LHSE-Session-Token', issuedBindingToken);
  }

  req.dbUser = {
    id: syncedUser.id,
    uid: syncedUser.uid,
    organizationId: syncedUser.organizationId,
    officeId: syncedUser.officeId,
    departmentId: syncedUser.departmentId,
    email: syncedUser.email,
    displayName: syncedUser.displayName,
    roleCode: syncedUser.roleCode as RoleCode,
    mfaState,
    mfaVerified: sessionMfa.verified,
    mfaEnabled: mfaState === 'ENROLLED',
    mfaVerifiedAt: sessionRecord.mfaVerifiedAt ? new Date(sessionRecord.mfaVerifiedAt).toISOString() : null,
    mfaMethod: sessionMfa.method,
    sessionId: sessionRecord.id,
    stepUpVerified: sessionMfa.stepUpVerified,
    stepUpExpiresAt: sessionMfa.stepUpExpiresAt,
    status: syncedUser.status,
  };

  return next();
};

/**
 * Short-lived Step-Up MFA enforcement (15 minutes, session-bound) for high-risk executive/security operations.
 */
export function requireStepUpMfa(operationLabel: string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const user = req.dbUser;
    if (!user) {
      return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Unauthorized', correlationId: req.correlationId });
    }
    if (!user.mfaVerified || !user.stepUpVerified) {
      return res.status(403).json({
        code: 'DENY_STEP_UP_MFA_REQUIRED',
        error: `Recent session-bound MFA verification (within 15 minutes) is required for ${operationLabel}.`,
        correlationId: req.correlationId,
      });
    }
    return next();
  };
}

export function requireRoles(
  allowedRoles: RoleCode[],
  options?: { allowAuditorRead?: boolean },
) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.dbUser?.roleCode;
    if (!role) {
      return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Unauthorized', correlationId: req.correlationId });
    }

    const isReadMethod = req.method === 'GET' || req.method === 'HEAD';
    if (role === 'INTERNAL_AUDITOR') {
      if (isReadMethod && options?.allowAuditorRead && allowedRoles.includes('INTERNAL_AUDITOR')) {
        return next();
      }
      return res.status(403).json({
        code: 'DENY_SOD_AUDITOR_READ_ONLY',
        error: 'Blocked by SOD-03: Internal Auditor has read-only access to business records.',
        correlationId: req.correlationId,
      });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        code: 'DENY_ROLE_SCOPE',
        error: `Forbidden: role ${role} is not authorized for this action.`,
        correlationId: req.correlationId,
      });
    }
    return next();
  };
}
