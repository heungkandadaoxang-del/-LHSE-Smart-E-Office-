/**
 * LHSE Smart E-Office Enterprise V3.2 — Centralized Validated Security Configuration.
 *
 * Single source of truth for:
 * 1. Unified `APP_ENV` and `NODE_ENV` validation & conflict rejection (NEVER silently
 *    coerces invalid or conflicting production environments to `development`).
 * 2. Database transport security validation (Cloud SQL Unix socket, Cloud SQL Auth Proxy,
 *    or verified TLS with certificate verification enabled — NEVER `rejectUnauthorized: false`).
 * 3. Production fail-closed startup validation ensuring development encryption, ephemeral
 *    local vault storage, relaxed malware scanning, disabled Firebase revocation, wildcard
 *    origins, or legacy shared ZKTeco secrets can NEVER run in production.
 */

export type ValidatedAppEnvironment = 'development' | 'staging' | 'production';
export type DatabaseTransportMode =
  | 'CLOUD_SQL_UNIX_SOCKET'
  | 'CLOUD_SQL_AUTH_PROXY'
  | 'TLS_VERIFIED'
  | 'UNENCRYPTED_TCP'
  | 'INVALID_INSECURE_TLS';

export interface ResolvedEnvironmentConfig {
  appEnv: ValidatedAppEnvironment;
  isProduction: boolean;
  isStaging: boolean;
  isDevelopment: boolean;
  rawAppEnv: string | null;
  rawNodeEnv: string | null;
}

export interface DatabaseTransportEvaluation {
  mode: DatabaseTransportMode;
  approvedForProduction: boolean;
  tlsEnabled: boolean;
  certificateVerificationEnforced: boolean;
  host: string;
  sslMode: string;
  status: 'VERIFIED' | 'CONNECTED' | 'PARTIAL' | 'BLOCKED' | 'FAILED';
  detail: string;
}

export interface StartupSecurityValidationResult {
  valid: boolean;
  environment: ValidatedAppEnvironment;
  errors: string[];
  warnings: string[];
  databaseTransport: DatabaseTransportEvaluation;
}

export class SecurityConfigurationError extends Error {
  public readonly code: string;
  public readonly violations: string[];

  constructor(code: string, message: string, violations: string[] = []) {
    super(message);
    this.name = 'SecurityConfigurationError';
    this.code = code;
    this.violations = violations;
  }
}

const VALID_APP_ENVS = new Set(['development', 'staging', 'production', 'test']);
const VALID_NODE_ENVS = new Set(['development', 'staging', 'production', 'test']);

function normalizeEnvToken(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Unifies and strictly validates `APP_ENV` and `NODE_ENV`.
 *
 * Rules:
 * - Unknown values in `APP_ENV` or `NODE_ENV` throw `SECURITY_CONFIG_INVALID_ENV` (never default to dev).
 * - Conflicting production signals throw `SECURITY_CONFIG_ENV_CONFLICT`:
 *     * `APP_ENV=production` with `NODE_ENV=development` or `NODE_ENV=test` -> REJECTED
 *     * `APP_ENV=development` with `NODE_ENV=production` -> REJECTED
 * - `APP_ENV=staging` with `NODE_ENV=production` is permitted and resolves strictly to `'staging'`
 *   (common Cloud Run / Vite staging build optimization pattern).
 * - `NODE_ENV=test` (without `APP_ENV=production`) resolves to `'development'` for unit test harnesses.
 */
export function resolveSecurityEnvironment(env: NodeJS.ProcessEnv = process.env): ResolvedEnvironmentConfig {
  const rawAppEnv = normalizeEnvToken(env.APP_ENV);
  const rawNodeEnv = normalizeEnvToken(env.NODE_ENV);

  if (rawAppEnv !== null && !VALID_APP_ENVS.has(rawAppEnv)) {
    throw new SecurityConfigurationError(
      'SECURITY_CONFIG_INVALID_ENV',
      `Invalid APP_ENV value "${env.APP_ENV}". Allowed values: development, staging, production.`,
      [`Invalid APP_ENV="${env.APP_ENV}"`],
    );
  }

  if (rawNodeEnv !== null && !VALID_NODE_ENVS.has(rawNodeEnv)) {
    throw new SecurityConfigurationError(
      'SECURITY_CONFIG_INVALID_ENV',
      `Invalid NODE_ENV value "${env.NODE_ENV}". Allowed values: development, staging, production, test.`,
      [`Invalid NODE_ENV="${env.NODE_ENV}"`],
    );
  }

  // Reject dangerous production/development contradictions
  if (rawAppEnv === 'production' && rawNodeEnv !== null && rawNodeEnv !== 'production') {
    throw new SecurityConfigurationError(
      'SECURITY_CONFIG_ENV_CONFLICT',
      `Inconsistent environment configuration: APP_ENV=production cannot be combined with NODE_ENV=${rawNodeEnv}.`,
      [`APP_ENV=production conflicts with NODE_ENV=${rawNodeEnv}`],
    );
  }

  if (rawAppEnv === 'development' && rawNodeEnv === 'production') {
    throw new SecurityConfigurationError(
      'SECURITY_CONFIG_ENV_CONFLICT',
      'Inconsistent environment configuration: APP_ENV=development cannot be combined with NODE_ENV=production.',
      ['APP_ENV=development conflicts with NODE_ENV=production'],
    );
  }

  if (rawAppEnv === 'test' && rawNodeEnv === 'production') {
    throw new SecurityConfigurationError(
      'SECURITY_CONFIG_ENV_CONFLICT',
      'Inconsistent environment configuration: APP_ENV=test cannot be combined with NODE_ENV=production.',
      ['APP_ENV=test conflicts with NODE_ENV=production'],
    );
  }

  let appEnv: ValidatedAppEnvironment = 'development';
  if (rawAppEnv === 'production' || (rawAppEnv === null && rawNodeEnv === 'production')) {
    appEnv = 'production';
  } else if (rawAppEnv === 'staging' || (rawAppEnv === null && rawNodeEnv === 'staging')) {
    appEnv = 'staging';
  } else {
    appEnv = 'development';
  }

  return {
    appEnv,
    isProduction: appEnv === 'production',
    isStaging: appEnv === 'staging',
    isDevelopment: appEnv === 'development',
    rawAppEnv,
    rawNodeEnv,
  };
}

export function isProductionEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveSecurityEnvironment(env).isProduction;
}

function isLoopbackHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1';
}

/**
 * Evaluates PostgreSQL / Cloud SQL connection transport security without opening a socket.
 * Production requires one of:
 *   1. Authorized Cloud SQL Unix socket (`/cloudsql/...`)
 *   2. Cloud SQL Auth Proxy on loopback (`DB_TRANSPORT_MODE=cloud_sql_proxy` + `127.0.0.1`/`localhost`)
 *   3. Verified TLS (`DB_SSL_MODE=require|verify-ca|verify-full` with `rejectUnauthorized=true`)
 * Never permits `DB_SSL_REJECT_UNAUTHORIZED=false` or `NODE_TLS_REJECT_UNAUTHORIZED=0`.
 */
export function evaluateDatabaseTransportSecurity(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseTransportEvaluation {
  const host = (env.DB_SOCKET_PATH || env.SQL_HOST || '').trim();
  const transportModeRaw = (env.DB_TRANSPORT_MODE || '').trim().toLowerCase();
  const sslModeRaw = (env.DB_SSL_MODE || '').trim().toLowerCase();
  const rejectUnauthorizedDisabled =
    (env.DB_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase() === 'false' ||
    (env.NODE_TLS_REJECT_UNAUTHORIZED || '').trim() === '0';

  if (rejectUnauthorizedDisabled) {
    return {
      mode: 'INVALID_INSECURE_TLS',
      approvedForProduction: false,
      tlsEnabled: false,
      certificateVerificationEnforced: false,
      host: host || '(unset)',
      sslMode: sslModeRaw || 'disabled',
      status: 'FAILED',
      detail:
        'TLS certificate verification is explicitly disabled (DB_SSL_REJECT_UNAUTHORIZED=false or NODE_TLS_REJECT_UNAUTHORIZED=0). Refused.',
    };
  }

  const isCloudSqlUnixSocket =
    host.startsWith('/cloudsql/') ||
    /^\/app\/cloudsql\/[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$/i.test(host);

  if (isCloudSqlUnixSocket) {
    return {
      mode: 'CLOUD_SQL_UNIX_SOCKET',
      approvedForProduction: true,
      tlsEnabled: true,
      certificateVerificationEnforced: true,
      host,
      sslMode: 'unix-socket-iam',
      status: 'VERIFIED',
      detail: 'Connected via authorized Cloud SQL Unix domain socket.',
    };
  }

  if (transportModeRaw === 'cloud_sql_proxy' || transportModeRaw === 'cloud_sql_connector') {
    if (!host || !isLoopbackHost(host)) {
      return {
        mode: 'INVALID_INSECURE_TLS',
        approvedForProduction: false,
        tlsEnabled: false,
        certificateVerificationEnforced: false,
        host: host || '(unset)',
        sslMode: sslModeRaw || 'proxy-invalid-host',
        status: 'FAILED',
        detail: `DB_TRANSPORT_MODE=${transportModeRaw} requires a loopback host (127.0.0.1/localhost), got "${host || '(unset)'}".`,
      };
    }
    return {
      mode: 'CLOUD_SQL_AUTH_PROXY',
      approvedForProduction: true,
      tlsEnabled: true,
      certificateVerificationEnforced: true,
      host,
      sslMode: 'cloud-sql-auth-proxy',
      status: 'VERIFIED',
      detail: `Approved Cloud SQL Auth Proxy / Connector loopback transport (${host}).`,
    };
  }

  const verifiedTlsModes = new Set(['require', 'verify-ca', 'verify-full']);
  if (verifiedTlsModes.has(sslModeRaw)) {
    const hasCustomCa = Boolean((env.DB_SSL_CA_CERT || '').trim() || (env.DB_SSL_CA_FILE || '').trim());
    return {
      mode: 'TLS_VERIFIED',
      approvedForProduction: true,
      tlsEnabled: true,
      certificateVerificationEnforced: true,
      host: host || '(unset)',
      sslMode: sslModeRaw,
      status: 'VERIFIED',
      detail: hasCustomCa
        ? `PostgreSQL TCP connection configured with verified TLS (${sslModeRaw}, custom CA pinned, rejectUnauthorized=true).`
        : `PostgreSQL TCP connection configured with verified TLS (${sslModeRaw}, system trust store, rejectUnauthorized=true).`,
    };
  }

  if (sslModeRaw === 'disable' || sslModeRaw === 'allow' || sslModeRaw === 'prefer') {
    return {
      mode: 'UNENCRYPTED_TCP',
      approvedForProduction: false,
      tlsEnabled: false,
      certificateVerificationEnforced: false,
      host: host || '(unset)',
      sslMode: sslModeRaw,
      status: 'BLOCKED',
      detail: `DB_SSL_MODE=${sslModeRaw} permits unencrypted or unverified PostgreSQL TCP transport. Production requires /cloudsql socket, Cloud SQL Auth Proxy, or verified TLS.`,
    };
  }

  return {
    mode: 'UNENCRYPTED_TCP',
    approvedForProduction: false,
    tlsEnabled: false,
    certificateVerificationEnforced: false,
    host: host || '(unset)',
    sslMode: 'unset',
    status: 'BLOCKED',
    detail:
      'PostgreSQL TCP transport lacks verified TLS (DB_SSL_MODE=verify-full|verify-ca|require), Cloud SQL Auth Proxy, or /cloudsql Unix socket.',
  };
}

const REQUIRED_CRYPTO_ENV_VARS = [
  'MFA_ENCRYPTION_KEY',
  'HR_PRIVATE_ENCRYPTION_KEY',
  'ZKTECO_AGENT_ENCRYPTION_KEY',
  'VAULT_ENCRYPTION_KEY',
  'DOWNLOAD_TOKEN_SIGNING_KEY',
  'SESSION_BINDING_SECRET',
  'AUDIT_CHECKPOINT_KEY',
] as const;

const SIGNING_ONLY_CRYPTO_ENV_VARS = [
  'DOWNLOAD_TOKEN_SIGNING_KEY',
  'SESSION_BINDING_SECRET',
  'AUDIT_CHECKPOINT_KEY',
] as const;

const KMS_RESOURCE_REGEX = /^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/;

function isValidSecretStrength(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.length >= 32;
}

/**
 * Validates all production security invariants before server startup or release smoke verification.
 * In `production`, returns `valid: false` (and `assertStartupSecurityConfig` throws) on ANY violation.
 * In `development` / `staging`, records non-blocking warnings while still rejecting invalid env tokens or
 * explicitly disabled TLS verification.
 */
export function validateStartupSecurityConfig(
  env: NodeJS.ProcessEnv = process.env,
): StartupSecurityValidationResult {
  const resolved = resolveSecurityEnvironment(env);
  const databaseTransport = evaluateDatabaseTransportSecurity(env);
  const errors: string[] = [];
  const warnings: string[] = [];

  // Never permit disabled TLS certificate verification in any environment
  if (databaseTransport.mode === 'INVALID_INSECURE_TLS') {
    errors.push(databaseTransport.detail);
  }

  // Validate KMS resource format if supplied in any environment
  const kmsResource = (env.GCP_KMS_KEY_RESOURCE || '').trim();
  if (kmsResource && !KMS_RESOURCE_REGEX.test(kmsResource)) {
    errors.push(
      'GCP_KMS_KEY_RESOURCE format is invalid. Expected projects/<project>/locations/<region>/keyRings/<ring>/cryptoKeys/<key>.',
    );
  }

  // Validate HTTP malware scanner URL if supplied
  const httpAvUrl = (env.MALWARE_SCANNER_ENDPOINT || '').trim();
  if (httpAvUrl) {
    try {
      const parsed = new URL(httpAvUrl);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        errors.push('MALWARE_SCANNER_ENDPOINT must use http:// or https://.');
      }
      if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === 'metadata') {
        errors.push('MALWARE_SCANNER_ENDPOINT cannot target cloud metadata endpoints.');
      }
      if (resolved.isProduction && parsed.protocol !== 'https:') {
        errors.push('MALWARE_SCANNER_ENDPOINT must use https:// in production.');
      }
    } catch {
      errors.push('MALWARE_SCANNER_ENDPOINT is not a valid URL.');
    }
  }

  if (resolved.isProduction) {
    // 1. Firebase revocation cannot be disabled in production
    if ((env.FIREBASE_REQUIRE_REVOCATION || '').trim().toLowerCase() === 'false') {
      errors.push('FIREBASE_REQUIRE_REVOCATION=false is forbidden in production. Token revocation is mandatory.');
    }

    // 2. Cryptographic domain separation (either all 7 keys, or KMS + 3 HMAC signing keys)
    const keysToRequire = kmsResource ? SIGNING_ONLY_CRYPTO_ENV_VARS : REQUIRED_CRYPTO_ENV_VARS;
    const seenValues = new Map<string, string>();
    for (const keyName of keysToRequire) {
      const raw = env[keyName];
      if (!isValidSecretStrength(raw)) {
        errors.push(`Missing or weak production secret ${keyName} (minimum 32 characters / 256-bit key required).`);
      }
    }
    for (const keyName of REQUIRED_CRYPTO_ENV_VARS) {
      const raw = (env[keyName] || '').trim();
      if (raw.length >= 32) {
        const existing = seenValues.get(raw);
        if (existing) {
          errors.push(`Cryptographic key reuse detected between ${existing} and ${keyName}. Each domain must have a unique key.`);
        } else {
          seenValues.set(raw, keyName);
        }
      }
    }

    // 3. Private Google Cloud Storage bucket mandatory (no local ephemeral .private-vault fallback)
    if (!(env.GCS_VAULT_BUCKET || '').trim()) {
      errors.push('GCS_VAULT_BUCKET is required in production. Ephemeral local vault storage is prohibited.');
    }

    // 4. External malware scanner mandatory (no relaxed scanning rules)
    const hasClamAv = Boolean((env.CLAMAV_HOST || '').trim());
    const hasHttpAv = Boolean(httpAvUrl);
    if (!hasClamAv && !hasHttpAv) {
      errors.push('External malware scanner (CLAMAV_HOST or MALWARE_SCANNER_ENDPOINT) is required in production.');
    }

    // 5. Explicit HTTPS TRUSTED_ORIGINS mandatory (no wildcard CORS/CSRF)
    const trustedOrigins = (env.TRUSTED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (trustedOrigins.length === 0) {
      errors.push('TRUSTED_ORIGINS must be explicitly configured with HTTPS origins in production.');
    } else {
      for (const origin of trustedOrigins) {
        if (origin === '*' || !origin.startsWith('https://')) {
          errors.push(`Invalid production TRUSTED_ORIGINS entry "${origin}". Only explicit https:// origins are allowed.`);
        }
      }
    }

    // 6. Approved Cloud SQL secure transport mandatory
    if (!databaseTransport.approvedForProduction) {
      errors.push(`Database transport is not approved for production: ${databaseTransport.detail}`);
    }

    // 7. Legacy org-wide ZKTeco shared secret forbidden in production
    if ((env.ZKTECO_AGENT_SHARED_SECRET || '').trim().length > 0) {
      errors.push('Deprecated ZKTECO_AGENT_SHARED_SECRET is forbidden in production. Use office-scoped zkteco_agents credentials.');
    }
  } else {
    // Non-production advisory warnings (honest visibility without blocking preview/staging startup)
    if (!databaseTransport.approvedForProduction) {
      warnings.push(`Non-production DB transport (${databaseTransport.mode}): ${databaseTransport.detail}`);
    }
    if (!(env.GCS_VAULT_BUCKET || '').trim()) {
      warnings.push('GCS_VAULT_BUCKET unset: using non-production encrypted local vault (.private-vault/).');
    }
    if (!(env.CLAMAV_HOST || '').trim() && !httpAvUrl) {
      warnings.push('External malware scanner unset: uploaded files stay QUARANTINED until external AV is provisioned.');
    }
  }

  return {
    valid: errors.length === 0,
    environment: resolved.appEnv,
    errors,
    warnings,
    databaseTransport,
  };
}

/**
 * Enforces fail-closed startup validation. Throws `SecurityConfigurationError` if any hard
 * error is present (invalid environment, conflicting APP_ENV/NODE_ENV, disabled TLS verify,
 * or incomplete production security prerequisites).
 */
export function assertStartupSecurityConfig(
  env: NodeJS.ProcessEnv = process.env,
): StartupSecurityValidationResult {
  const result = validateStartupSecurityConfig(env);
  if (!result.valid) {
    throw new SecurityConfigurationError(
      'SECURITY_STARTUP_VALIDATION_FAILED',
      `LHSE startup blocked (${result.environment}): ${result.errors.join(' | ')}`,
      result.errors,
    );
  }
  return result;
}
