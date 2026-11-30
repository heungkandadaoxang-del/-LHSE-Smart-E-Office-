import { initializeApp, getApps } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export const adminAuth = getAuth();

export type RevocationEnforcementMode = 'STRICT_IDENTITY_TOOLKIT' | 'PREVIEW_POSTGRES_SESSION_REVOCATION';

export interface FirebaseVerificationResult {
  decoded: DecodedIdToken;
  enforcementMode: RevocationEnforcementMode;
  identityToolkitChecked: boolean;
}

export function isStrictProductionRevocationRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.FIREBASE_REQUIRE_REVOCATION === 'true') return true;
  if (env.NODE_ENV === 'production' && env.FIREBASE_REQUIRE_REVOCATION !== 'false') return true;
  return false;
}

function isAdminInfrastructureError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : String(error ?? '');
  return (
    code === 'app/invalid-credential' ||
    code === 'auth/insufficient-permission' ||
    code === 'auth/internal-error' ||
    message.includes('Could not load the default credentials') ||
    message.includes('Unable to detect a Project Id') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('ENOTFOUND') ||
    message.includes('EAI_AGAIN') ||
    message.includes('ETIMEDOUT') ||
    message.includes('metadata.google.internal')
  );
}

/**
 * Production-grade Firebase ID token verification:
 * - Always verifies RS256 signature, issuer, audience, and expiration against Firebase project certificates.
 * - Always attempts Identity Toolkit revocation & disabled-user check (`verifyIdToken(token, true)`).
 * - NEVER caches permanent security capability downgrades following transient infrastructure errors.
 * - In production (`NODE_ENV === 'production'` or `FIREBASE_REQUIRE_REVOCATION === 'true'`),
 *   FAILS CLOSED with `AUTH_PROVIDER_UNAVAILABLE` (HTTP 503) if Identity Toolkit credentials/IAM are unavailable.
 * - In non-production preview containers lacking GCP ADC IAM, falls back ONLY to cryptographic RS256 verification
 *   while persistent PostgreSQL `user_sessions` and `users.sessions_revoked_before` STILL enforce server revocation.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options?: {
    strictRequired?: boolean;
    verifier?: { verifyIdToken: (t: string, checkRevoked: boolean) => Promise<DecodedIdToken> };
  },
): Promise<FirebaseVerificationResult> {
  const verifier = options?.verifier ?? adminAuth;
  const strictRequired = options?.strictRequired ?? isStrictProductionRevocationRequired();

  try {
    const decoded = await verifier.verifyIdToken(token, true);
    return {
      decoded,
      enforcementMode: 'STRICT_IDENTITY_TOOLKIT',
      identityToolkitChecked: true,
    };
  } catch (err) {
    if (!isAdminInfrastructureError(err)) {
      // Genuine token error (expired, revoked, disabled, forged signature, malformed) — propagate immediately
      throw err;
    }

    if (strictRequired) {
      // Production fail-closed: never silently downgrade revocation checks
      const unavailableErr = new Error(
        'Authentication revocation service is temporarily unavailable. Protected access is fail-closed.',
      );
      (unavailableErr as Error & { code?: string; statusCode?: number }).code = 'AUTH_PROVIDER_UNAVAILABLE';
      (unavailableErr as Error & { code?: string; statusCode?: number }).statusCode = 503;
      throw unavailableErr;
    }

    // Non-production preview fallback only: enforce full cryptographic RS256 check;
    // persistent PostgreSQL session revocation remains enforced on every request.
    const decoded = await verifier.verifyIdToken(token, false);
    return {
      decoded,
      enforcementMode: 'PREVIEW_POSTGRES_SESSION_REVOCATION',
      identityToolkitChecked: false,
    };
  }
}

/**
 * Attempts upstream Firebase refresh-token revocation when ADC IAM permissions are configured.
 * Persistent PostgreSQL session revocation is always executed in addition to this call.
 */
export async function revokeFirebaseRefreshTokensIfAvailable(uid: string): Promise<{
  upstreamRevoked: boolean;
  reason?: string;
}> {
  try {
    await adminAuth.revokeRefreshTokens(uid);
    return { upstreamRevoked: true };
  } catch (err) {
    if (isAdminInfrastructureError(err)) {
      return {
        upstreamRevoked: false,
        reason: 'Identity Toolkit IAM credential unavailable in this runtime; PostgreSQL session revocation enforced.',
      };
    }
    throw err;
  }
}

export function getFirebaseRevocationPolicySummary() {
  const strictRequired = isStrictProductionRevocationRequired();
  return {
    projectId: firebaseConfig.projectId,
    strictRequired,
    nodeEnv: process.env.NODE_ENV || 'development',
    persistentSessionStore: 'POSTGRESQL_CLOUD_SQL',
  };
}
