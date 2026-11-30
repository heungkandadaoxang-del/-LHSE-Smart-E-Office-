import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/repository.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { validateDecodedIdTokenClaims } from '../phase1/securityPolicy.ts';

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
  status: string;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserRecord;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty Bearer token' });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token, true);
    const claimCheck = validateDecodedIdTokenClaims(decodedToken, firebaseConfig.projectId);
    if (!claimCheck.valid) {
      return res.status(401).json({
        code: claimCheck.code,
        error: claimCheck.error ?? 'Unauthorized: Invalid token claims',
      });
    }

    req.user = decodedToken;

    const syncedUser = await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email ?? `${decodedToken.uid}@lhse.local`,
      decodedToken.name ?? decodedToken.email?.split('@')[0] ?? 'LHSE User',
    );

    if (syncedUser.status !== 'ACTIVE') {
      return res.status(403).json({ code: 'ACCOUNT_INACTIVE', error: 'Account is inactive' });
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
      mfaVerified: syncedUser.mfaVerified,
      status: syncedUser.status,
    };

    return next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid, revoked, or expired token' });
  }
};

export function requireRoles(
  allowedRoles: RoleCode[],
  options?: { allowAuditorRead?: boolean },
) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.dbUser?.roleCode;
    if (!role) {
      return res.status(401).json({ error: 'Unauthorized' });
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
