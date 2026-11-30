import crypto from 'crypto';
import { KeyManagementServiceClient } from '@google-cloud/kms';
import { isProductionEnvironment } from './securityConfig.ts';

/**
 * LHSE Smart E-Office V3.2 — 7-Domain Cryptographic Key Separation & Cloud KMS Envelope Encryption.
 *
 * Production security guarantees:
 * 1. Strict key separation across 7 domains:
 *    - 'mfa'              -> MFA_ENCRYPTION_KEY (+ MFA_ENCRYPTION_KEY_PREVIOUS)
 *    - 'hr_private'       -> HR_PRIVATE_ENCRYPTION_KEY (+ HR_PRIVATE_ENCRYPTION_KEY_PREVIOUS)
 *    - 'zkteco_agent'     -> ZKTECO_AGENT_ENCRYPTION_KEY (+ ZKTECO_AGENT_ENCRYPTION_KEY_PREVIOUS)
 *    - 'vault'            -> VAULT_ENCRYPTION_KEY (+ VAULT_ENCRYPTION_KEY_PREVIOUS)
 *    - 'download_token'   -> DOWNLOAD_TOKEN_SIGNING_KEY (+ DOWNLOAD_TOKEN_SIGNING_KEY_PREVIOUS)
 *    - 'session_binding'  -> SESSION_BINDING_SECRET (+ SESSION_BINDING_SECRET_PREVIOUS)
 *    - 'audit_checkpoint' -> AUDIT_CHECKPOINT_KEY (+ AUDIT_CHECKPOINT_KEY_PREVIOUS)
 * 2. Authentic Google Cloud KMS (`@google-cloud/kms`) DEK wrapping/unwrapping wired directly into
 *    async secret & binary envelope helpers whenever `GCP_KMS_KEY_RESOURCE` is active.
 * 3. Backward-compatible versioned envelopes (`v22`, `v30`, `v31:kms-aes256gcm`, `LHSE22`, `LHSE30`, `LHSE31`)
 *    plus non-destructive round-trip verified migration helpers (`migrateSecretEnvelopeDomainAsync`).
 * 4. Fails closed in production via unified `isProductionEnvironment(env)` — NEVER downgrades to dev keys.
 */

export type CryptoKeyDomain =
  | 'mfa'
  | 'hr_private'
  | 'zkteco_agent'
  | 'vault'
  | 'download_token'
  | 'session_binding'
  | 'audit_checkpoint';

export const ALL_CRYPTO_DOMAINS: readonly CryptoKeyDomain[] = [
  'mfa',
  'hr_private',
  'zkteco_agent',
  'vault',
  'download_token',
  'session_binding',
  'audit_checkpoint',
] as const;

export type SecurityCheckState =
  | 'CONFIGURED'
  | 'CONNECTED'
  | 'IMPLEMENTED'
  | 'VERIFIED'
  | 'PARTIAL'
  | 'BLOCKED'
  | 'FAILED';

export interface KmsClientLike {
  getCryptoKey?: KeyManagementServiceClient['getCryptoKey'];
  encrypt: KeyManagementServiceClient['encrypt'];
  decrypt: KeyManagementServiceClient['decrypt'];
}

const ENVELOPE_PREFIX_V22 = 'v22:aes256gcm';
const ENVELOPE_PREFIX_V30 = 'v30:aes256gcm';
const ENVELOPE_PREFIX_V31_KMS = 'v31:kms-aes256gcm';

const DOMAIN_ENV_MAP: Record<CryptoKeyDomain, { primary: string; previous: string }> = {
  mfa: { primary: 'MFA_ENCRYPTION_KEY', previous: 'MFA_ENCRYPTION_KEY_PREVIOUS' },
  hr_private: { primary: 'HR_PRIVATE_ENCRYPTION_KEY', previous: 'HR_PRIVATE_ENCRYPTION_KEY_PREVIOUS' },
  zkteco_agent: { primary: 'ZKTECO_AGENT_ENCRYPTION_KEY', previous: 'ZKTECO_AGENT_ENCRYPTION_KEY_PREVIOUS' },
  vault: { primary: 'VAULT_ENCRYPTION_KEY', previous: 'VAULT_ENCRYPTION_KEY_PREVIOUS' },
  download_token: { primary: 'DOWNLOAD_TOKEN_SIGNING_KEY', previous: 'DOWNLOAD_TOKEN_SIGNING_KEY_PREVIOUS' },
  session_binding: { primary: 'SESSION_BINDING_SECRET', previous: 'SESSION_BINDING_SECRET_PREVIOUS' },
  audit_checkpoint: { primary: 'AUDIT_CHECKPOINT_KEY', previous: 'AUDIT_CHECKPOINT_KEY_PREVIOUS' },
};

const cachedDevKeys = new Map<CryptoKeyDomain, Buffer>();
let kmsClientSingleton: KeyManagementServiceClient | null = null;

function getKmsClient(): KeyManagementServiceClient {
  if (!kmsClientSingleton) {
    kmsClientSingleton = new KeyManagementServiceClient();
  }
  return kmsClientSingleton;
}

export function getConfiguredKmsResource(env: NodeJS.ProcessEnv = process.env): string {
  return (env.GCP_KMS_KEY_RESOURCE || '').trim();
}

export function isValidKmsResourceFormat(resourceName: string): boolean {
  return /^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/.test(resourceName);
}

export function parseExternalKeyMaterial(raw: string, envVarLabel = 'ENCRYPTION_KEY'): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32 && trimmed.length >= 43) {
    return b64;
  }
  if (trimmed.length >= 32) {
    return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
  }
  const err = new Error(`${envVarLabel} must be a 32-byte hex/base64 key or >= 32-character secret.`);
  (err as Error & { code?: string }).code = 'ENCRYPTION_KEY_INVALID';
  throw err;
}

export interface ResolvedDomainKey {
  key: Buffer;
  keyVersion: string;
  previousKeys: Buffer[];
  mode: 'EXTERNAL_KEK' | 'DEV_EPHEMERAL_FALLBACK';
  domain: CryptoKeyDomain;
}

export function resolveDomainKey(
  domain: CryptoKeyDomain,
  options?: { overrideKey?: string; previousOverrideKeys?: string[]; env?: NodeJS.ProcessEnv },
): ResolvedDomainKey {
  const env = options?.env ?? process.env;
  const mapping = DOMAIN_ENV_MAP[domain];
  const configured = options?.overrideKey ?? env[mapping.primary] ?? '';
  const previousList: Buffer[] = [];

  if (options?.previousOverrideKeys?.length) {
    for (const prev of options.previousOverrideKeys) {
      if (prev.trim().length > 0) {
        previousList.push(parseExternalKeyMaterial(prev, `${mapping.previous}`));
      }
    }
  } else if (env[mapping.previous]?.trim()) {
    for (const piece of env[mapping.previous]!.split(',')) {
      if (piece.trim().length > 0) {
        previousList.push(parseExternalKeyMaterial(piece, mapping.previous));
      }
    }
  }

  if (configured.trim().length > 0) {
    const key = parseExternalKeyMaterial(configured, mapping.primary);
    const keyFingerprint = crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
    return {
      key,
      keyVersion: `ext-${domain}-${keyFingerprint}`,
      previousKeys: previousList,
      mode: 'EXTERNAL_KEK',
      domain,
    };
  }

  const isProd = isProductionEnvironment(env);

  // Backward compatibility ONLY in non-production if legacy MFA_ENCRYPTION_KEY is set without separate domain keys
  if (!isProd && domain !== 'mfa' && env.MFA_ENCRYPTION_KEY?.trim()) {
    const base = parseExternalKeyMaterial(env.MFA_ENCRYPTION_KEY, 'MFA_ENCRYPTION_KEY');
    const derived = crypto.createHmac('sha256', base).update(`lhse-domain:${domain}`).digest();
    const fp = crypto.createHash('sha256').update(derived).digest('hex').slice(0, 8);
    return {
      key: derived,
      keyVersion: `derived-${domain}-${fp}`,
      previousKeys: previousList,
      mode: 'EXTERNAL_KEK',
      domain,
    };
  }

  if (isProd) {
    const err = new Error(
      `Production cryptographic key ${mapping.primary} is not configured for domain "${domain}". Failing closed.`,
    );
    (err as Error & { code?: string }).code = 'ENCRYPTION_KEY_UNAVAILABLE';
    throw err;
  }

  let devKey = cachedDevKeys.get(domain);
  if (!devKey) {
    const runtimeSeed = `${env.DATABASE_URL || 'lhse-dev'}:${env.APP_URL || 'local'}:v30-domain:${domain}`;
    devKey = crypto.createHash('sha256').update(runtimeSeed, 'utf8').digest();
    cachedDevKeys.set(domain, devKey);
  }
  if (domain === 'mfa' || domain === 'vault' || domain === 'download_token') {
    const legacySeed = `${env.DATABASE_URL || 'lhse-dev'}:${env.APP_URL || 'local'}:v22-kek`;
    previousList.push(crypto.createHash('sha256').update(legacySeed, 'utf8').digest());
  }

  return {
    key: devKey,
    keyVersion: `dev-${domain}-v30`,
    previousKeys: previousList,
    mode: 'DEV_EPHEMERAL_FALLBACK',
    domain,
  };
}

/** Legacy compatibility export (resolves 'mfa' domain key) */
export function resolveEncryptionKey(overrideKey?: string): {
  key: Buffer;
  mode: 'EXTERNAL_KEK' | 'DEV_EPHEMERAL_FALLBACK';
} {
  const resolved = resolveDomainKey('mfa', { overrideKey });
  return { key: resolved.key, mode: resolved.mode };
}

export interface DomainKeyStatus {
  domain: CryptoKeyDomain;
  envVar: string;
  configured: boolean;
  rotationKeyConfigured: boolean;
  status: SecurityCheckState;
}

export interface KmsConnectivityResult {
  configured: boolean;
  connected: boolean;
  roundTripVerified: boolean;
  resourceName: string | null;
  primaryKeyVersion: string | null;
  status: SecurityCheckState;
  detail: string;
  checkedAt: string;
}

export function getDomainKeyStatuses(env: NodeJS.ProcessEnv = process.env): DomainKeyStatus[] {
  return ALL_CRYPTO_DOMAINS.map((domain) => {
    const mapping = DOMAIN_ENV_MAP[domain];
    const configured = Boolean(env[mapping.primary] && env[mapping.primary]!.trim().length >= 32);
    const rotationKeyConfigured = Boolean(env[mapping.previous] && env[mapping.previous]!.trim().length >= 32);
    return {
      domain,
      envVar: mapping.primary,
      configured,
      rotationKeyConfigured,
      status: configured ? 'CONFIGURED' : 'BLOCKED',
    };
  });
}

export function getEncryptionKeyConfigurationStatus(env: NodeJS.ProcessEnv = process.env): {
  configuredExternalKey: boolean;
  kmsConfigured: boolean;
  mode: 'GCP_KMS' | 'EXTERNAL_ENV_KEK' | 'DEV_FALLBACK_ONLY';
  domains: DomainKeyStatus[];
  allProductionDomainsConfigured: boolean;
  status: SecurityCheckState;
} {
  const domains = getDomainKeyStatuses(env);
  const allProductionDomainsConfigured = domains.every((d) => d.configured);
  const anyConfigured = domains.some((d) => d.configured);
  const kmsConfigured = getConfiguredKmsResource(env).length > 0;

  let mode: 'GCP_KMS' | 'EXTERNAL_ENV_KEK' | 'DEV_FALLBACK_ONLY' = 'DEV_FALLBACK_ONLY';
  if (kmsConfigured) {
    mode = 'GCP_KMS';
  } else if (anyConfigured) {
    mode = 'EXTERNAL_ENV_KEK';
  }

  let status: SecurityCheckState = 'BLOCKED';
  if (allProductionDomainsConfigured && kmsConfigured) {
    status = 'CONFIGURED'; // Must run verifyKmsConnectivity() to promote to CONNECTED / VERIFIED
  } else if (anyConfigured || kmsConfigured) {
    status = 'PARTIAL';
  }

  return {
    configuredExternalKey: allProductionDomainsConfigured,
    kmsConfigured,
    mode,
    domains,
    allProductionDomainsConfigured,
    status,
  };
}

/**
 * Performs a real Google Cloud KMS API metadata probe (`getCryptoKey`) AND live encrypt/decrypt round-trip probe.
 * Clearly distinguishes:
 * - BLOCKED: GCP_KMS_KEY_RESOURCE not provisioned
 * - FAILED: Invalid resource format or API call/IAM error
 * - CONNECTED: CryptoKey metadata verified ENABLED, round-trip probe skipped or unavailable
 * - VERIFIED: CryptoKey metadata ENABLED AND live KMS encrypt+decrypt round-trip with AAD succeeded
 */
export async function verifyKmsConnectivity(options?: {
  env?: NodeJS.ProcessEnv;
  client?: Partial<KmsClientLike>;
  skipRoundTrip?: boolean;
}): Promise<KmsConnectivityResult> {
  const env = options?.env ?? process.env;
  const checkedAt = new Date().toISOString();
  const resourceName = getConfiguredKmsResource(env);

  if (!resourceName) {
    return {
      configured: false,
      connected: false,
      roundTripVerified: false,
      resourceName: null,
      primaryKeyVersion: null,
      status: 'BLOCKED',
      detail: 'GCP_KMS_KEY_RESOURCE is not configured. Cloud KMS envelope wrapping is not active in this runtime.',
      checkedAt,
    };
  }

  if (!isValidKmsResourceFormat(resourceName)) {
    return {
      configured: true,
      connected: false,
      roundTripVerified: false,
      resourceName,
      primaryKeyVersion: null,
      status: 'FAILED',
      detail: 'GCP_KMS_KEY_RESOURCE format is invalid. Expected projects/<p>/locations/<l>/keyRings/<r>/cryptoKeys/<k>.',
      checkedAt,
    };
  }

  try {
    const client = (options?.client ?? getKmsClient()) as KmsClientLike;
    if (!client.getCryptoKey) {
      throw new Error('KMS client does not implement getCryptoKey.');
    }
    const [cryptoKey] = await client.getCryptoKey({ name: resourceName });
    const primaryState = cryptoKey?.primary?.state ?? 'UNKNOWN';
    const primaryKeyVersion = cryptoKey?.primary?.name ? String(cryptoKey.primary.name) : null;

    if (String(primaryState) !== 'ENABLED') {
      return {
        configured: true,
        connected: false,
        roundTripVerified: false,
        resourceName,
        primaryKeyVersion,
        status: 'FAILED',
        detail: `Cloud KMS key reachable but primary version state is ${String(primaryState)} (expected ENABLED).`,
        checkedAt,
      };
    }

    if (options?.skipRoundTrip || !client.encrypt || !client.decrypt) {
      return {
        configured: true,
        connected: true,
        roundTripVerified: false,
        resourceName,
        primaryKeyVersion,
        status: 'CONNECTED',
        detail: 'Cloud KMS CryptoKey verified ENABLED via metadata API; encrypt/decrypt round-trip not yet executed.',
        checkedAt,
      };
    }

    // Real encrypt/decrypt round-trip probe using a fresh random 32-byte synthetic probe key and AAD
    const probePlaintext = crypto.randomBytes(32);
    const probeAad = `lhse-kms-probe:${checkedAt}`;
    const wrapped = await wrapDekWithCloudKms(probePlaintext, probeAad, { env, client });
    const unwrapped = await unwrapDekWithCloudKms(wrapped.wrappedDek, probeAad, { env, client });
    const matched =
      unwrapped.length === probePlaintext.length && crypto.timingSafeEqual(unwrapped, probePlaintext);

    if (!matched) {
      return {
        configured: true,
        connected: true,
        roundTripVerified: false,
        resourceName,
        primaryKeyVersion: wrapped.keyVersionName || primaryKeyVersion,
        status: 'FAILED',
        detail: 'Cloud KMS round-trip probe returned mismatched plaintext.',
        checkedAt,
      };
    }

    return {
      configured: true,
      connected: true,
      roundTripVerified: true,
      resourceName,
      primaryKeyVersion: wrapped.keyVersionName || primaryKeyVersion,
      status: 'VERIFIED',
      detail: 'Cloud KMS CryptoKey verified ENABLED and live encrypt/decrypt DEK round-trip succeeded.',
      checkedAt,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'KMS connectivity probe failed';
    return {
      configured: true,
      connected: false,
      roundTripVerified: false,
      resourceName,
      primaryKeyVersion: null,
      status: 'FAILED',
      detail: `Cloud KMS live verification failed: ${msg.slice(0, 180)}`,
      checkedAt,
    };
  }
}

/**
 * Wraps a 32-byte DEK using Google Cloud KMS when `GCP_KMS_KEY_RESOURCE` is configured and reachable.
 */
export async function wrapDekWithCloudKms(
  dek: Buffer,
  aadContext: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    client?: Pick<KmsClientLike, 'encrypt'>;
  },
): Promise<{ wrappedDek: Buffer; keyVersionName: string }> {
  const env = options?.env ?? process.env;
  const resourceName = getConfiguredKmsResource(env);
  if (!resourceName) {
    const err = new Error('Cloud KMS key resource is not configured.');
    (err as Error & { code?: string }).code = 'KMS_NOT_CONFIGURED';
    throw err;
  }
  const client = options?.client ?? getKmsClient();
  const [result] = await client.encrypt({
    name: resourceName,
    plaintext: dek,
    additionalAuthenticatedData: Buffer.from(aadContext, 'utf8'),
  });
  if (!result.ciphertext) {
    throw new Error('Cloud KMS encrypt returned empty ciphertext.');
  }
  return {
    wrappedDek: Buffer.from(result.ciphertext as Uint8Array),
    keyVersionName: result.name || resourceName,
  };
}

export async function unwrapDekWithCloudKms(
  wrappedDek: Buffer,
  aadContext: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    client?: Pick<KmsClientLike, 'decrypt'>;
    resourceNameOverride?: string;
  },
): Promise<Buffer> {
  const env = options?.env ?? process.env;
  const resourceName = options?.resourceNameOverride || getConfiguredKmsResource(env);
  if (!resourceName) {
    const err = new Error('Cloud KMS key resource is not configured.');
    (err as Error & { code?: string }).code = 'KMS_NOT_CONFIGURED';
    throw err;
  }
  const client = options?.client ?? getKmsClient();
  const [result] = await client.decrypt({
    name: resourceName,
    ciphertext: wrappedDek,
    additionalAuthenticatedData: Buffer.from(aadContext, 'utf8'),
  });
  if (!result.plaintext) {
    throw new Error('Cloud KMS decrypt returned empty plaintext.');
  }
  return Buffer.from(result.plaintext as Uint8Array);
}

// ============================================================================
// SYNCHRONOUS LOCAL KEK ENVELOPE HELPERS (V3.0 / V2.2 COMPATIBLE)
// ============================================================================

export function encryptSecretEnvelope(
  plaintext: string,
  aadContext: string,
  overrideKey?: string,
  domain: CryptoKeyDomain = 'mfa',
  env: NodeJS.ProcessEnv = process.env,
): string {
  const resolved = resolveDomainKey(domain, { overrideKey, env });
  const dek = crypto.randomBytes(32);

  const dataIv = crypto.randomBytes(12);
  const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
  dataCipher.setAAD(Buffer.from(aadContext, 'utf8'));
  const dataCiphertext = Buffer.concat([dataCipher.update(plaintext, 'utf8'), dataCipher.final()]);
  const dataTag = dataCipher.getAuthTag();

  const wrapIv = crypto.randomBytes(12);
  const wrapCipher = crypto.createCipheriv('aes-256-gcm', resolved.key, wrapIv);
  wrapCipher.setAAD(Buffer.from(`dek:${domain}:${aadContext}`, 'utf8'));
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();

  return [
    ENVELOPE_PREFIX_V30,
    resolved.keyVersion,
    wrapIv.toString('base64url'),
    wrapTag.toString('base64url'),
    wrappedDek.toString('base64url'),
    dataIv.toString('base64url'),
    dataTag.toString('base64url'),
    dataCiphertext.toString('base64url'),
  ].join(':');
}

function tryDecryptEnvelopeWithKey(
  kek: Buffer,
  isV30: boolean,
  domain: CryptoKeyDomain,
  aadContext: string,
  parts: string[],
): string {
  const [, , , wrapIvB64, wrapTagB64, wrappedDekB64, dataIvB64, dataTagB64, dataCtB64] = parts;
  const wrapAad = isV30 ? `dek:${domain}:${aadContext}` : `dek:${aadContext}`;

  const wrapDecipher = crypto.createDecipheriv('aes-256-gcm', kek, Buffer.from(wrapIvB64, 'base64url'));
  wrapDecipher.setAAD(Buffer.from(wrapAad, 'utf8'));
  wrapDecipher.setAuthTag(Buffer.from(wrapTagB64, 'base64url'));
  const dek = Buffer.concat([wrapDecipher.update(Buffer.from(wrappedDekB64, 'base64url')), wrapDecipher.final()]);

  const dataDecipher = crypto.createDecipheriv('aes-256-gcm', dek, Buffer.from(dataIvB64, 'base64url'));
  dataDecipher.setAAD(Buffer.from(aadContext, 'utf8'));
  dataDecipher.setAuthTag(Buffer.from(dataTagB64, 'base64url'));
  const plaintext = Buffer.concat([dataDecipher.update(Buffer.from(dataCtB64, 'base64url')), dataDecipher.final()]);
  return plaintext.toString('utf8');
}

export function decryptSecretEnvelope(
  envelope: string,
  aadContext: string,
  overrideKey?: string,
  domain: CryptoKeyDomain = 'mfa',
  previousOverrideKeys?: string[],
  env: NodeJS.ProcessEnv = process.env,
): string {
  const parts = envelope.split(':');
  const prefix = `${parts[0]}:${parts[1]}`;
  const isV30 = prefix === ENVELOPE_PREFIX_V30;
  const isV22 = prefix === ENVELOPE_PREFIX_V22;

  if (parts.length !== 9 || (!isV30 && !isV22)) {
    const err = new Error('Invalid or unsupported secret encryption envelope.');
    (err as Error & { code?: string }).code = 'ENCRYPTION_ENVELOPE_INVALID';
    throw err;
  }

  const resolved = resolveDomainKey(domain, { overrideKey, previousOverrideKeys, env });
  const candidateKeys = [resolved.key, ...resolved.previousKeys];

  let lastError: unknown;
  for (const candidate of candidateKeys) {
    try {
      return tryDecryptEnvelopeWithKey(candidate, isV30, domain, aadContext, parts);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to decrypt secret envelope.');
}

// ============================================================================
// V3.1 ASYNC CLOUD KMS-AWARE SECRET & BINARY ENVELOPE ENCRYPTION
// ============================================================================

export interface EnvelopeEncryptionOptions {
  domain?: CryptoKeyDomain;
  overrideKey?: string;
  previousOverrideKeys?: string[];
  env?: NodeJS.ProcessEnv;
  kmsClient?: Pick<KmsClientLike, 'encrypt' | 'decrypt'>;
}

/**
 * Encrypts a UTF-8 secret with AES-256-GCM using a fresh 32-byte random DEK.
 * When `GCP_KMS_KEY_RESOURCE` is configured, wraps the DEK directly through Google Cloud KMS
 * and emits a versioned `v31:kms-aes256gcm:...` envelope with provider & keyVersion metadata.
 * Otherwise falls back to domain-separated external KEK (`v30:aes256gcm`), failing closed in production.
 */
export async function encryptSecretEnvelopeAsync(
  plaintext: string,
  aadContext: string,
  options?: EnvelopeEncryptionOptions,
): Promise<string> {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? 'mfa';
  const kmsResource = getConfiguredKmsResource(env);

  if (kmsResource) {
    const dek = crypto.randomBytes(32);
    const dataIv = crypto.randomBytes(12);
    const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
    dataCipher.setAAD(Buffer.from(aadContext, 'utf8'));
    const dataCiphertext = Buffer.concat([dataCipher.update(plaintext, 'utf8'), dataCipher.final()]);
    const dataTag = dataCipher.getAuthTag();

    const wrapAad = `dek:${domain}:${aadContext}`;
    const wrapped = await wrapDekWithCloudKms(dek, wrapAad, { env, client: options?.kmsClient });
    const keyVersionB64 = Buffer.from(wrapped.keyVersionName, 'utf8').toString('base64url');

    return [
      ENVELOPE_PREFIX_V31_KMS,
      'gcp-kms',
      keyVersionB64,
      wrapped.wrappedDek.toString('base64url'),
      dataIv.toString('base64url'),
      dataTag.toString('base64url'),
      dataCiphertext.toString('base64url'),
    ].join(':');
  }

  return encryptSecretEnvelope(plaintext, aadContext, options?.overrideKey, domain, env);
}

/**
 * Decrypts `v31:kms-aes256gcm` (via Google Cloud KMS `unwrapDekWithCloudKms`),
 * as well as backward-compatible `v30:aes256gcm` and `v22:aes256gcm` envelopes.
 */
export async function decryptSecretEnvelopeAsync(
  envelope: string,
  aadContext: string,
  options?: EnvelopeEncryptionOptions,
): Promise<string> {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? 'mfa';

  if (envelope.startsWith(`${ENVELOPE_PREFIX_V31_KMS}:`)) {
    const parts = envelope.split(':');
    if (parts.length !== 8) {
      const err = new Error('Malformed v31 KMS encryption envelope.');
      (err as Error & { code?: string }).code = 'ENCRYPTION_ENVELOPE_INVALID';
      throw err;
    }
    const [, , provider, keyVersionB64, wrappedDekB64, dataIvB64, dataTagB64, dataCtB64] = parts;
    if (provider !== 'gcp-kms') {
      const err = new Error(`Unsupported KMS envelope provider: ${provider}`);
      (err as Error & { code?: string }).code = 'ENCRYPTION_ENVELOPE_INVALID';
      throw err;
    }
    const keyVersionName = Buffer.from(keyVersionB64, 'base64url').toString('utf8');
    // Extract CryptoKey resource name (strip optional /cryptoKeyVersions/<n> suffix for KMS decrypt call)
    const cryptoKeyResource = keyVersionName.replace(/\/cryptoKeyVersions\/[^/]+$/, '') || getConfiguredKmsResource(env);
    const wrapAad = `dek:${domain}:${aadContext}`;
    const dek = await unwrapDekWithCloudKms(Buffer.from(wrappedDekB64, 'base64url'), wrapAad, {
      env,
      client: options?.kmsClient,
      resourceNameOverride: cryptoKeyResource,
    });

    const dataDecipher = crypto.createDecipheriv('aes-256-gcm', dek, Buffer.from(dataIvB64, 'base64url'));
    dataDecipher.setAAD(Buffer.from(aadContext, 'utf8'));
    dataDecipher.setAuthTag(Buffer.from(dataTagB64, 'base64url'));
    const plaintext = Buffer.concat([dataDecipher.update(Buffer.from(dataCtB64, 'base64url')), dataDecipher.final()]);
    return plaintext.toString('utf8');
  }

  return decryptSecretEnvelope(
    envelope,
    aadContext,
    options?.overrideKey,
    domain,
    options?.previousOverrideKeys,
    env,
  );
}

/**
 * Safely re-wraps an existing envelope (V2.2 / V3.0 / older KMS key version) to the current active key/KMS version.
 */
export async function rewrapSecretEnvelopeAsync(
  existingEnvelope: string,
  aadContext: string,
  options?: EnvelopeEncryptionOptions,
): Promise<string> {
  const plaintext = await decryptSecretEnvelopeAsync(existingEnvelope, aadContext, options);
  return encryptSecretEnvelopeAsync(plaintext, aadContext, options);
}

export interface EnvelopeMetadataInspection {
  format: 'v31:kms-aes256gcm' | 'v30:aes256gcm' | 'v22:aes256gcm' | 'UNKNOWN';
  provider: 'gcp-kms' | 'local-kek' | 'unknown';
  keyVersion: string | null;
}

/**
 * Inspects non-sensitive envelope versioning headers without exposing plaintext or key material.
 */
export function inspectEnvelopeMetadata(envelope: string): EnvelopeMetadataInspection {
  if (!envelope || typeof envelope !== 'string') {
    return { format: 'UNKNOWN', provider: 'unknown', keyVersion: null };
  }
  const parts = envelope.split(':');
  const prefix = `${parts[0]}:${parts[1]}`;
  if (prefix === ENVELOPE_PREFIX_V31_KMS && parts.length === 8) {
    let keyVersion: string | null = null;
    try {
      keyVersion = Buffer.from(parts[3], 'base64url').toString('utf8');
    } catch {
      keyVersion = null;
    }
    return { format: 'v31:kms-aes256gcm', provider: 'gcp-kms', keyVersion };
  }
  if (prefix === ENVELOPE_PREFIX_V30 && parts.length === 9) {
    return { format: 'v30:aes256gcm', provider: 'local-kek', keyVersion: parts[2] || null };
  }
  if (prefix === ENVELOPE_PREFIX_V22 && parts.length === 9) {
    return { format: 'v22:aes256gcm', provider: 'local-kek', keyVersion: parts[2] || null };
  }
  return { format: 'UNKNOWN', provider: 'unknown', keyVersion: null };
}

/**
 * Backward-compatible read helper for domain migration: tries `primaryDomain` first, then
 * falls back read-only through `legacyDomains` (e.g., `hr_private` -> legacy `mfa`, or
 * `zkteco_agent` -> legacy `session_binding`) so existing encrypted records continue to work
 * without overwriting or deleting historical rows.
 */
export async function decryptSecretEnvelopeWithLegacyFallbackAsync(
  envelope: string,
  aadContext: string,
  options: Omit<EnvelopeEncryptionOptions, 'domain'> & {
    primaryDomain: CryptoKeyDomain;
    legacyDomains?: CryptoKeyDomain[];
  },
): Promise<{ plaintext: string; matchedDomain: CryptoKeyDomain; usedLegacyFallback: boolean }> {
  const domainsToTry: CryptoKeyDomain[] = [
    options.primaryDomain,
    ...(options.legacyDomains ?? []).filter((d) => d !== options.primaryDomain),
  ];

  let lastError: unknown;
  for (let i = 0; i < domainsToTry.length; i += 1) {
    const domain = domainsToTry[i];
    try {
      const plaintext = await decryptSecretEnvelopeAsync(envelope, aadContext, {
        ...options,
        domain,
      });
      return {
        plaintext,
        matchedDomain: domain,
        usedLegacyFallback: i > 0,
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to decrypt secret envelope across configured domains.');
}

/**
 * Non-destructive, round-trip verified domain/KMS envelope migration helper:
 * 1. Decrypts using target domain first or legacy source domain fallback.
 * 2. Re-encrypts under `targetDomain` (or active Cloud KMS key).
 * 3. Immediately decrypts the newly produced envelope under `targetDomain` and verifies
 *    byte-for-byte equality via `crypto.timingSafeEqual` before returning.
 */
export async function migrateSecretEnvelopeDomainAsync(params: {
  existingEnvelope: string;
  aadContext: string;
  sourceDomain: CryptoKeyDomain;
  targetDomain: CryptoKeyDomain;
  env?: NodeJS.ProcessEnv;
  kmsClient?: Pick<KmsClientLike, 'encrypt' | 'decrypt'>;
}): Promise<{
  migratedEnvelope: string;
  previousDomain: CryptoKeyDomain;
  targetDomain: CryptoKeyDomain;
  verifiedRoundTrip: boolean;
  metadata: EnvelopeMetadataInspection;
}> {
  const { plaintext, matchedDomain } = await decryptSecretEnvelopeWithLegacyFallbackAsync(
    params.existingEnvelope,
    params.aadContext,
    {
      primaryDomain: params.targetDomain,
      legacyDomains: [params.sourceDomain],
      env: params.env,
      kmsClient: params.kmsClient,
    },
  );

  const migratedEnvelope = await encryptSecretEnvelopeAsync(plaintext, params.aadContext, {
    domain: params.targetDomain,
    env: params.env,
    kmsClient: params.kmsClient,
  });

  const roundTripPlaintext = await decryptSecretEnvelopeAsync(migratedEnvelope, params.aadContext, {
    domain: params.targetDomain,
    env: params.env,
    kmsClient: params.kmsClient,
  });

  const a = Buffer.from(plaintext, 'utf8');
  const b = Buffer.from(roundTripPlaintext, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('Envelope migration verification failed: decrypted plaintext mismatch.');
  }

  return {
    migratedEnvelope,
    previousDomain: matchedDomain,
    targetDomain: params.targetDomain,
    verifiedRoundTrip: true,
    metadata: inspectEnvelopeMetadata(migratedEnvelope),
  };
}

/**
 * Synchronous binary buffer encryption (V3.0 local KEK fallback).
 */
export function encryptBinaryBuffer(
  buffer: Buffer,
  aadContext: string,
  overrideKey?: string,
  domain: CryptoKeyDomain = 'vault',
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  const resolved = resolveDomainKey(domain, { overrideKey, env });
  const dek = crypto.randomBytes(32);

  const dataIv = crypto.randomBytes(12);
  const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
  dataCipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, 'utf8'));
  const ciphertext = Buffer.concat([dataCipher.update(buffer), dataCipher.final()]);
  const dataTag = dataCipher.getAuthTag();

  const wrapIv = crypto.randomBytes(12);
  const wrapCipher = crypto.createCipheriv('aes-256-gcm', resolved.key, wrapIv);
  wrapCipher.setAAD(Buffer.from(`blob-dek:${domain}:${aadContext}`, 'utf8'));
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();

  // Format: 'LHSE30' (6) + wrapIv (12) + wrapTag (16) + wrappedDek (32) + dataIv (12) + dataTag (16) + ciphertext
  return Buffer.concat([Buffer.from('LHSE30', 'ascii'), wrapIv, wrapTag, wrappedDek, dataIv, dataTag, ciphertext]);
}

export function decryptBinaryBuffer(
  encrypted: Buffer,
  aadContext: string,
  overrideKey?: string,
  domain: CryptoKeyDomain = 'vault',
  previousOverrideKeys?: string[],
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  const header = encrypted.subarray(0, 6).toString('ascii');
  const resolved = resolveDomainKey(domain, { overrideKey, previousOverrideKeys, env });
  const candidateKeys = [resolved.key, ...resolved.previousKeys];

  if (header === 'LHSE30' && encrypted.length >= 94) {
    const wrapIv = encrypted.subarray(6, 18);
    const wrapTag = encrypted.subarray(18, 34);
    const wrappedDek = encrypted.subarray(34, 66);
    const dataIv = encrypted.subarray(66, 78);
    const dataTag = encrypted.subarray(78, 94);
    const ciphertext = encrypted.subarray(94);

    let lastErr: unknown;
    for (const candidate of candidateKeys) {
      try {
        const wrapDecipher = crypto.createDecipheriv('aes-256-gcm', candidate, wrapIv);
        wrapDecipher.setAAD(Buffer.from(`blob-dek:${domain}:${aadContext}`, 'utf8'));
        wrapDecipher.setAuthTag(wrapTag);
        const dek = Buffer.concat([wrapDecipher.update(wrappedDek), wrapDecipher.final()]);

        const dataDecipher = crypto.createDecipheriv('aes-256-gcm', dek, dataIv);
        dataDecipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, 'utf8'));
        dataDecipher.setAuthTag(dataTag);
        return Buffer.concat([dataDecipher.update(ciphertext), dataDecipher.final()]);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Failed to decrypt LHSE30 encrypted vault blob.');
  }

  // Backward compatibility for V2.2 blobs ('LHSE22')
  if (header === 'LHSE22' && encrypted.length >= 34) {
    const iv = encrypted.subarray(6, 18);
    const tag = encrypted.subarray(18, 34);
    const ciphertext = encrypted.subarray(34);
    const mfaResolved = resolveDomainKey('mfa', { overrideKey, env });
    const legacyCandidates = [...candidateKeys, mfaResolved.key, ...mfaResolved.previousKeys];

    let lastErr: unknown;
    for (const candidate of legacyCandidates) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', candidate, iv);
        decipher.setAAD(Buffer.from(`blob:${aadContext}`, 'utf8'));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Failed to decrypt legacy LHSE22 vault blob.');
  }

  throw new Error('Corrupted encrypted vault blob.');
}

/**
 * V3.1 Async KMS-Aware Binary Vault Blob Encryption (`LHSE31` when GCP Cloud KMS active, `LHSE30` otherwise).
 */
export async function encryptBinaryBufferAsync(
  buffer: Buffer,
  aadContext: string,
  options?: EnvelopeEncryptionOptions,
): Promise<Buffer> {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? 'vault';
  const kmsResource = getConfiguredKmsResource(env);

  if (kmsResource) {
    const dek = crypto.randomBytes(32);
    const dataIv = crypto.randomBytes(12);
    const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
    dataCipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, 'utf8'));
    const ciphertext = Buffer.concat([dataCipher.update(buffer), dataCipher.final()]);
    const dataTag = dataCipher.getAuthTag();

    const wrapped = await wrapDekWithCloudKms(dek, `blob-dek:${domain}:${aadContext}`, {
      env,
      client: options?.kmsClient,
    });
    const headerMeta = Buffer.from(
      JSON.stringify({ provider: 'gcp-kms', keyVersion: wrapped.keyVersionName, domain }),
      'utf8',
    );
    const headerLenBuf = Buffer.alloc(2);
    headerLenBuf.writeUInt16BE(headerMeta.length, 0);
    const wrappedLenBuf = Buffer.alloc(2);
    wrappedLenBuf.writeUInt16BE(wrapped.wrappedDek.length, 0);

    return Buffer.concat([
      Buffer.from('LHSE31', 'ascii'),
      headerLenBuf,
      headerMeta,
      wrappedLenBuf,
      wrapped.wrappedDek,
      dataIv,
      dataTag,
      ciphertext,
    ]);
  }

  return encryptBinaryBuffer(buffer, aadContext, options?.overrideKey, domain, env);
}

/**
 * V3.1 Async KMS-Aware Binary Vault Blob Decryption (`LHSE31`, `LHSE30`, `LHSE22`).
 */
export async function decryptBinaryBufferAsync(
  encrypted: Buffer,
  aadContext: string,
  options?: EnvelopeEncryptionOptions,
): Promise<Buffer> {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? 'vault';
  const magic = encrypted.subarray(0, 6).toString('ascii');

  if (magic === 'LHSE31' && encrypted.length >= 38) {
    let offset = 6;
    const headerLen = encrypted.readUInt16BE(offset);
    offset += 2;
    if (offset + headerLen + 2 > encrypted.length) {
      throw new Error('Corrupted LHSE31 header length.');
    }
    const headerMeta = JSON.parse(encrypted.subarray(offset, offset + headerLen).toString('utf8')) as {
      provider?: string;
      keyVersion?: string;
      domain?: string;
    };
    offset += headerLen;
    const wrappedLen = encrypted.readUInt16BE(offset);
    offset += 2;
    if (offset + wrappedLen + 28 > encrypted.length) {
      throw new Error('Corrupted LHSE31 wrapped DEK payload.');
    }
    const wrappedDek = encrypted.subarray(offset, offset + wrappedLen);
    offset += wrappedLen;
    const dataIv = encrypted.subarray(offset, offset + 12);
    offset += 12;
    const dataTag = encrypted.subarray(offset, offset + 16);
    offset += 16;
    const ciphertext = encrypted.subarray(offset);

    if (headerMeta.provider !== 'gcp-kms') {
      throw new Error(`Unsupported LHSE31 provider: ${headerMeta.provider || 'unknown'}`);
    }
    const cryptoKeyResource =
      (headerMeta.keyVersion || '').replace(/\/cryptoKeyVersions\/[^/]+$/, '') || getConfiguredKmsResource(env);
    const dek = await unwrapDekWithCloudKms(wrappedDek, `blob-dek:${domain}:${aadContext}`, {
      env,
      client: options?.kmsClient,
      resourceNameOverride: cryptoKeyResource,
    });

    const dataDecipher = crypto.createDecipheriv('aes-256-gcm', dek, dataIv);
    dataDecipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, 'utf8'));
    dataDecipher.setAuthTag(dataTag);
    return Buffer.concat([dataDecipher.update(ciphertext), dataDecipher.final()]);
  }

  return decryptBinaryBuffer(
    encrypted,
    aadContext,
    options?.overrideKey,
    domain,
    options?.previousOverrideKeys,
    env,
  );
}

// --- Domain-Separated HMAC Signing Helpers (Session Binding & Audit Integrity Checkpoints) ---

export function signSessionBindingToken(
  sessionId: string,
  userId: string,
  loginEventId: string,
  overrideKey?: string,
): { token: string; tokenHash: string } {
  const { key } = resolveDomainKey('session_binding', { overrideKey });
  const payload = `${sessionId}.${userId}.${loginEventId}`;
  const sig = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  const token = `${sessionId}.${loginEventId}.${sig}`;
  const tokenHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  return { token, tokenHash };
}

export function verifySessionBindingToken(
  token: string,
  expectedUserId: string,
  overrideKey?: string,
  previousOverrideKeys?: string[],
): { valid: boolean; sessionId?: string; loginEventId?: string; tokenHash?: string } {
  const parts = (token || '').trim().split('.');
  if (parts.length !== 3) return { valid: false };
  const [sessionId, loginEventId, providedSig] = parts;
  if (!sessionId || !loginEventId || !providedSig) return { valid: false };

  const resolved = resolveDomainKey('session_binding', { overrideKey, previousOverrideKeys });
  const payload = `${sessionId}.${expectedUserId}.${loginEventId}`;

  for (const key of [resolved.key, ...resolved.previousKeys]) {
    const expectedSig = crypto.createHmac('sha256', key).update(payload).digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const tokenHash = crypto.createHash('sha256').update(token.trim(), 'utf8').digest('hex');
      return { valid: true, sessionId, loginEventId, tokenHash };
    }
  }
  return { valid: false };
}

export function signAuditIntegrityCheckpoint(
  payload: {
    organizationId: string;
    latestAuditId: string | null;
    latestChainHash: string;
    chainedCount: number;
    capturedAt: string;
  },
  overrideKey?: string,
): { signature: string; keyVersion: string } {
  const resolved = resolveDomainKey('audit_checkpoint', { overrideKey });
  const canonical = JSON.stringify({
    organizationId: payload.organizationId,
    latestAuditId: payload.latestAuditId,
    latestChainHash: payload.latestChainHash,
    chainedCount: payload.chainedCount,
    capturedAt: payload.capturedAt,
  });
  const signature = crypto.createHmac('sha256', resolved.key).update(canonical).digest('hex');
  return { signature, keyVersion: resolved.keyVersion };
}

export function verifyAuditIntegrityCheckpoint(
  payload: {
    organizationId: string;
    latestAuditId: string | null;
    latestChainHash: string;
    chainedCount: number;
    capturedAt: string;
  },
  signature: string,
  overrideKey?: string,
  previousOverrideKeys?: string[],
): boolean {
  const resolved = resolveDomainKey('audit_checkpoint', { overrideKey, previousOverrideKeys });
  const canonical = JSON.stringify({
    organizationId: payload.organizationId,
    latestAuditId: payload.latestAuditId,
    latestChainHash: payload.latestChainHash,
    chainedCount: payload.chainedCount,
    capturedAt: payload.capturedAt,
  });
  for (const key of [resolved.key, ...resolved.previousKeys]) {
    const expected = crypto.createHmac('sha256', key).update(canonical).digest('hex');
    const a = Buffer.from(signature, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyRecoveryCodeHash(code: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const [, salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const derived = crypto.scryptSync(normalized, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function generateRecoveryCode(): string {
  const raw = crypto.randomBytes(10).toString('hex').toUpperCase();
  return `${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}
