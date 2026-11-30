import { initializeApp, getApps } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export const adminAuth = getAuth();

// Server-side revocation registry (records logout timestamps per UID so prior tokens are rejected immediately)
const revokedUsersBeforeSec = new Map<string, number>();
let identityToolkitRevocationAvailable: boolean | null = null;

export function recordUserLogoutRevocation(uid: string, nowSeconds: number = Math.floor(Date.now() / 1000)) {
  revokedUsersBeforeSec.set(uid, nowSeconds);
}

export function getUserRevokedBeforeSec(uid: string): number | undefined {
  return revokedUsersBeforeSec.get(uid);
}

function isMissingAdminCredentialError(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message = error instanceof Error ? error.message : String(error ?? '');
  return (
    code === 'app/invalid-credential' ||
    code === 'auth/insufficient-permission' ||
    code === 'auth/internal-error' ||
    message.includes('Could not load the default credentials') ||
    message.includes('Unable to detect a Project Id') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('ENOTFOUND') ||
    message.includes('metadata.google.internal')
  );
}

/**
 * Cryptographically verifies Firebase ID token using Google's public x509 signing certificates
 * (works reliably in preview & Cloud Run without failing when Identity Toolkit ADC is unavailable),
 * while also checking revocation whenever Identity Toolkit credentials are available.
 */
export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  // Step 1: Always enforce full RS256 cryptographic signature, expiry, audience, and issuer verification
  const decoded = await adminAuth.verifyIdToken(token, false);

  // Step 2: Optional Identity Toolkit revocation & disabled-user check when server ADC has IAM access
  if (process.env.FIREBASE_CHECK_REVOKED !== 'false' && identityToolkitRevocationAvailable !== false) {
    try {
      const userRecord = await adminAuth.getUser(decoded.uid);
      identityToolkitRevocationAvailable = true;

      if (userRecord.disabled) {
        const disabledErr = new Error('User account has been disabled.');
        (disabledErr as Error & { code?: string }).code = 'auth/user-disabled';
        throw disabledErr;
      }

      if (userRecord.tokensValidAfterTime) {
        const validAfterSec = Math.floor(new Date(userRecord.tokensValidAfterTime).getTime() / 1000);
        if (decoded.auth_time < validAfterSec) {
          const revokedErr = new Error('Firebase ID token has been revoked.');
          (revokedErr as Error & { code?: string }).code = 'auth/id-token-revoked';
          throw revokedErr;
        }
      }
    } catch (err) {
      if (isMissingAdminCredentialError(err)) {
        // Cache capability downgrade so valid cryptographically-signed Google sign-ins never fail due to missing ADC
        identityToolkitRevocationAvailable = false;
      } else {
        throw err;
      }
    }
  }

  return decoded;
}
