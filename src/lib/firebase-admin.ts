import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { isProductionEnvironment, resolveSecurityEnvironment } from './securityConfig.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const candidates = [
    path.resolve(__dirname, '../../firebase-applet-config.json'),
    path.resolve(__dirname, '../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  const configPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!configPath) {
    throw new Error('Firebase configuration file firebase-applet-config.json not found.');
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId) {
    throw new Error('Firebase projectId missing from firebase-applet-config.json.');
  }
  return parsed.projectId;
}

export const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

if (!getApps().length) {
  initializeApp({
    projectId: FIREBASE_PROJECT_ID,
  });
}

export const adminAuth = getAuth();

export type RevocationEnforcementMode = 'STRICT_IDENTITY_TOOLKIT' | 'PREVIEW_POSTGRES_SESSION_REVOCATION';

export interface FirebaseVerificationResult {
  decoded: DecodedIdToken;
  enforcementMode: RevocationEnforcementMode;
  identityToolkitChecked: boolean;
}

export interface FirebaseRevocationCapabilityProbe {
  projectId: string;
  environment: string;
  strictRequired: boolean;
  iamRevocationVerified: boolean;
  status: 'VERIFIED' | 'IMPLEMENTED' | 'BLOCKED' | 'FAILED';
  detail: string;
  checkedAt: string;
}

/**
 * V3.2 Hardened Firebase Revocation Policy:
 * - In `production` (resolved via central `securityConfig.ts`), token revocation verification
 *   is UNCONDITIONALLY MANDATORY and CANNOT be disabled via `FIREBASE_REQUIRE_REVOCATION=false`.
 * - In non-production (`development` / `staging`), strict revocation can be opted in via
 *   `FIREBASE_REQUIRE_REVOCATION=true`.
 */
export function isStrictProductionRevocationRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProductionEnvironment(env)) {
    return true;
  }
  return (env.FIREBASE_REQUIRE_REVOCATION || '').trim().toLowerCase() === 'true';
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
 * Production-grade Firebase ID token verification (V3.2):
 * - Always verifies RS256 signature, issuer, audience, and expiration against Firebase project certificates.
 * - Always attempts Identity Toolkit revocation & disabled-user check (`verifyIdToken(token, true)`).
 * - NEVER caches permanent security capability downgrades following transient infrastructure errors.
 * - In production, FAILS CLOSED with sanitized `AUTH_PROVIDER_UNAVAILABLE` (HTTP 503) if Identity
 *   Toolkit credentials or IAM permissions are unavailable.
 * - In non-production preview containers lacking GCP ADC IAM, falls back ONLY to cryptographic RS256
 *   verification while persistent PostgreSQL `user_sessions` and `users.sessions_revoked_before` STILL
 *   enforce server revocation.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options?: {
    strictRequired?: boolean;
    env?: NodeJS.ProcessEnv;
    verifier?: { verifyIdToken: (t: string, checkRevoked: boolean) => Promise<DecodedIdToken> };
  },
): Promise<FirebaseVerificationResult> {
  const verifier = options?.verifier ?? adminAuth;
  const env = options?.env ?? process.env;
  const isProd = isProductionEnvironment(env);
  // In production, even a caller-passed strictRequired=false cannot disable revocation
  const strictRequired = isProd ? true : (options?.strictRequired ?? isStrictProductionRevocationRequired(env));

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
      // Production fail-closed: sanitized 503 response with zero internal credential details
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
 * Live IAM probe verifying whether this runtime actually possesses Firebase Identity Toolkit
 * Admin permissions required for `verifyIdToken(token, true)` and `revokeRefreshTokens(uid)`.
 * An environment variable alone is never treated as proof of revocation capability.
 */
export async function verifyFirebaseRevocationCapability(options?: {
  env?: NodeJS.ProcessEnv;
  adminClient?: { listUsers: (maxResults?: number) => Promise<unknown> };
}): Promise<FirebaseRevocationCapabilityProbe> {
  const env = options?.env ?? process.env;
  const resolved = resolveSecurityEnvironment(env);
  const strictRequired = isStrictProductionRevocationRequired(env);
  const checkedAt = new Date().toISOString();
  const client = options?.adminClient ?? adminAuth;

  try {
    await client.listUsers(1);
    return {
      projectId: FIREBASE_PROJECT_ID,
      environment: resolved.appEnv,
      strictRequired,
      iamRevocationVerified: true,
      status: 'VERIFIED',
      detail: 'Firebase Admin Identity Toolkit IAM permissions verified live (upstream token revocation operational).',
      checkedAt,
    };
  } catch (err) {
    if (isAdminInfrastructureError(err)) {
      return {
        projectId: FIREBASE_PROJECT_ID,
        environment: resolved.appEnv,
        strictRequired,
        iamRevocationVerified: false,
        status: strictRequired ? 'FAILED' : 'BLOCKED',
        detail: strictRequired
          ? 'Mandatory production Firebase Identity Toolkit IAM revocation capability is unavailable; protected routes fail closed (503).'
          : 'Firebase Admin ADC/IAM credentials are not provisioned in this non-production runtime; PostgreSQL persistent session revocation remains enforced.',
        checkedAt,
      };
    }
    return {
      projectId: FIREBASE_PROJECT_ID,
      environment: resolved.appEnv,
      strictRequired,
      iamRevocationVerified: false,
      status: 'FAILED',
      detail: 'Firebase Admin revocation capability check returned an unexpected error.',
      checkedAt,
    };
  }
}

/**
 * Attempts upstream Firebase refresh-token revocation when ADC IAM permissions are configured.
 * Persistent PostgreSQL session revocation is always executed in addition to this call.
 */
export async function revokeFirebaseRefreshTokensIfAvailable(
  uid: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    adminClient?: { revokeRefreshTokens: (targetUid: string) => Promise<void> };
  },
): Promise<{
  upstreamRevoked: boolean;
  reason?: string;
}> {
  const env = options?.env ?? process.env;
  const strictRequired = isStrictProductionRevocationRequired(env);
  const client = options?.adminClient ?? adminAuth;
  try {
    await client.revokeRefreshTokens(uid);
    return { upstreamRevoked: true };
  } catch (err) {
    if (isAdminInfrastructureError(err)) {
      if (strictRequired) {
        const unavailableErr = new Error(
          'Upstream authentication revocation service is unavailable in production.',
        );
        (unavailableErr as Error & { code?: string; statusCode?: number }).code = 'AUTH_PROVIDER_UNAVAILABLE';
        (unavailableErr as Error & { code?: string; statusCode?: number }).statusCode = 503;
        throw unavailableErr;
      }
      return {
        upstreamRevoked: false,
        reason: 'Identity Toolkit IAM credential unavailable in this runtime; PostgreSQL session revocation enforced.',
      };
    }
    throw err;
  }
}

export function getFirebaseRevocationPolicySummary(env: NodeJS.ProcessEnv = process.env) {
  const resolved = resolveSecurityEnvironment(env);
  const strictRequired = isStrictProductionRevocationRequired(env);
  return {
    projectId: FIREBASE_PROJECT_ID,
    strictRequired,
    appEnv: resolved.appEnv,
    nodeEnv: resolved.rawNodeEnv || 'development',
    productionBypassAllowed: false,
    persistentSessionStore: 'POSTGRESQL_CLOUD_SQL',
  };
}
