import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  getUserRevokedBeforeSec,
  verifyFirebaseIdToken,
} from '../lib/firebase-admin.ts';
import { resolveAuthorizedUser } from '../db/repository.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import {
  isMfaSessionActive,
  isTokenIssuedBeforeRevocation,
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
  mfaVerified: boolean;
  mfaEnabled: boolean;
  mfaVerifiedAt: string | null;
  mfaMethod: 'FIREBASE_2FA' | 'TOTP' | 'NONE';
  status: string;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserRecord;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ code: 'AUTH_MISSING_TOKEN', error: 'Unauthorized: Missing Bearer token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    return res.status(401).json({ code: 'AUTH_INVALID_TOKEN', error: 'Unauthorized: Invalid Bearer token' });
  }

  try {
    const decodedToken = await verifyFirebaseIdToken(token);
    const claimCheck = validateDecodedIdTokenClaims(decodedToken, firebaseConfig.projectId);
    if (!claimCheck.valid) {
      return res.status(401).json({
        code: claimCheck.code,
        error: claimCheck.error ?? 'Unauthorized: Invalid token claims',
      });
    }

    const revokedBefore = getUserRevokedBeforeSec(decodedToken.uid);
    if (isTokenIssuedBeforeRevocation(decodedToken, revokedBefore)) {
      return res.status(401).json({
        code: 'TOKEN_REVOKED_ON_LOGOUT',
        error: 'Session has been signed out. Please sign in again.',
      });
    }

    req.user = decodedToken;

    const syncedUser = await resolveAuthorizedUser(
      decodedToken.uid,
      decodedToken.email!,
      decodedToken.name ?? decodedToken.email!.split('@')[0] ?? 'LHSE User',
      {
        emailVerified: decodedToken.email_verified === true,
      },
    );

    if (syncedUser.status !== 'ACTIVE') {
      return res.status(403).json({
        code: 'ACCOUNT_INACTIVE',
        error: 'Your enterprise account is currently inactive. Contact System Administration.',
      });
    }

    // Real MFA verification check: Firebase second factor OR active RFC 6238 TOTP session
    const mfaState = isMfaSessionActive({
      firebaseSecondFactor: decodedToken.firebase?.sign_in_second_factor ?? null,
      mfaEnabled: Boolean(syncedUser.mfaEnabled),
      mfaVerifiedAt: syncedUser.mfaVerifiedAt,
      tokenAuthTimeSec: decodedToken.auth_time,
    });

    req.dbUser = {
      id: syncedUser.id,
      uid: syncedUser.uid,
      organizationId: syncedUser.organizationId,
      officeId: syncedUser.officeId,
      departmentId: syncedUser.departmentId,
      email: syncedUser.email,
      displayName: syncedUser.displayName,
      roleCode: syncedUser.roleCode as RoleCode,
      mfaVerified: mfaState.verified,
      mfaEnabled: Boolean(syncedUser.mfaEnabled),
      mfaVerifiedAt: syncedUser.mfaVerifiedAt ? new Date(syncedUser.mfaVerifiedAt).toISOString() : null,
      mfaMethod: mfaState.method,
      status: syncedUser.status,
    };

    return next();
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : 'AUTH_VERIFICATION_FAILED';
    console.error('[LHSE Auth] Token verification rejected:', code);
    if (code === 'UNAUTHORIZED_USER_REGISTRATION_DISABLED') {
      return res.status(403).json({
        code: 'UNAUTHORIZED_USER_REGISTRATION_DISABLED',
        error:
          'Self-registration is disabled. Your Google account is not pre-authorized in LHSE IAM. Contact System Administration or HR.',
      });
    }
    if (code === 'ACCOUNT_INACTIVE' || code === 'auth/user-disabled') {
      return res.status(403).json({
        code: code === 'auth/user-disabled' ? 'ACCOUNT_DISABLED' : 'ACCOUNT_INACTIVE',
        error: 'Account is disabled or inactive.',
      });
    }
    if (code === 'auth/id-token-revoked') {
      return res.status(401).json({ code: 'TOKEN_REVOKED', error: 'Session token has been revoked.' });
    }
    if (code === 'auth/id-token-expired') {
      return res.status(401).json({ code: 'TOKEN_EXPIRED', error: 'Session token has expired.' });
    }
    return res.status(401).json({
      code: 'AUTH_INVALID_TOKEN',
      error: 'Unauthorized: Invalid, revoked, or expired token',
    });
  }
};

export function requireRoles(
  allowedRoles: RoleCode[],
  options?: { allowAuditorRead?: boolean },
) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.dbUser?.roleCode;
    if (!role) {
      return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Unauthorized' });
    }

    const isReadMethod = req.method === 'GET' || req.method === 'HEAD';
    if (role === 'INTERNAL_AUDITOR') {
      if (isReadMethod && options?.allowAuditorRead && allowedRoles.includes('INTERNAL_AUDITOR')) {
        return next();
      }
      return res.status(403).json({
        code: 'DENY_SOD_AUDITOR_READ_ONLY',
        error: 'Blocked by SOD-03: Internal Auditor has read-only access to business records.',
      });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        code: 'DENY_ROLE_SCOPE',
        error: `Forbidden: role ${role} is not authorized for this action.`,
      });
    }
    return next();
  };
}
