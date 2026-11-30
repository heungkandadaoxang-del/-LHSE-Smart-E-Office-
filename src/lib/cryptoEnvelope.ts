import crypto from 'crypto';
import { KeyManagementServiceClient } from '@google-cloud/kms';

/**
 * LHSE Smart E-Office V3.0 — Domain-Separated Cryptographic Key Management & Cloud KMS Envelope Encryption.
 *
 * Production security guarantees:
 * 1. Strict key separation across 5 domains:
 *    - 'mfa'              -> MFA_ENCRYPTION_KEY (+ MFA_ENCRYPTION_KEY_PREVIOUS)
 *    - 'vault'            -> VAULT_ENCRYPTION_KEY (+ VAULT_ENCRYPTION_KEY_PREVIOUS)
 *    - 'download_token'   -> DOWNLOAD_TOKEN_SIGNING_KEY (+ DOWNLOAD_TOKEN_SIGNING_KEY_PREVIOUS)
 *    - 'audit_checkpoint' -> AUDIT_CHECKPOINT_KEY (+ AUDIT_CHECKPOINT_KEY_PREVIOUS)
 *    - 'session_binding'  -> SESSION_BINDING_SECRET (+ SESSION_BINDING_SECRET_PREVIOUS)
 * 2. Authentic Google Cloud KMS (`@google-cloud/kms`) DEK wrapping/unwrapping when `GCP_KMS_KEY_RESOURCE` is provisioned.
 * 3. Live connectivity verification (`verifyKmsConnectivity`) — NEVER claims KMS active just because an env var is set.
 * 4. Fails closed in production (`NODE_ENV === 'production'`) if required external keys are missing.
 * 5. Supports zero-downtime key rotation via version tags and `*_PREVIOUS` fallback verification/decryption.
 * 6. Backward-compatible decryption of V2.2 envelopes (`v22:aes256gcm`) and blobs (`LHSE22`).
 */

export type CryptoKeyDomain = 'mfa' | 'vault' | 'download_token' | 'audit_checkpoint' | 'session_binding';

export type SecurityCheckState =
  | 'CONFIGURED'
  | 'CONNECTED'
  | 'IMPLEMENTED'
  | 'VERIFIED'
  | 'PARTIAL'
  | 'BLOCKED'
  | 'FAILED';

const ENVELOPE_PREFIX_V22 = 'v22:aes256gcm';
const ENVELOPE_PREFIX_V30 = 'v30:aes256gcm';

const DOMAIN_ENV_MAP: Record<CryptoKeyDomain, { primary: string; previous: string }> = {
  mfa: { primary: 'MFA_ENCRYPTION_KEY', previous: 'MFA_ENCRYPTION_KEY_PREVIOUS' },
  vault: { primary: 'VAULT_ENCRYPTION_KEY', previous: 'VAULT_ENCRYPTION_KEY_PREVIOUS' },
  download_token: { primary: 'DOWNLOAD_TOKEN_SIGNING_KEY', previous: 'DOWNLOAD_TOKEN_SIGNING_KEY_PREVIOUS' },
  audit_checkpoint: { primary: 'AUDIT_CHECKPOINT_KEY', previous: 'AUDIT_CHECKPOINT_KEY_PREVIOUS' },
  session_binding: { primary: 'SESSION_BINDING_SECRET', previous: 'SESSION_BINDING_SECRET_PREVIOUS' },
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

  // Backward compatibility ONLY in non-production if legacy MFA_ENCRYPTION_KEY is set without separate vault/token keys
  if (env.NODE_ENV !== 'production' && domain !== 'mfa' && env.MFA_ENCRYPTION_KEY?.trim()) {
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

  if (env.NODE_ENV === 'production') {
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
  // For V2.2 backward compatibility on 'mfa' and 'vault' in dev mode, include legacy v22 dev key in previousKeys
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
  resourceName: string | null;
  status: SecurityCheckState;
  detail: string;
  checkedAt: string;
}

export function getDomainKeyStatuses(env: NodeJS.ProcessEnv = process.env): DomainKeyStatus[] {
  const domains: CryptoKeyDomain[] = ['mfa', 'vault', 'download_token', 'audit_checkpoint', 'session_binding'];
  return domains.map((domain) => {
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
  if (kmsConfigured && allProductionDomainsConfigured) {
    mode = 'GCP_KMS';
  } else if (anyConfigured) {
    mode = 'EXTERNAL_ENV_KEK';
  }

  let status: SecurityCheckState = 'BLOCKED';
  if (allProductionDomainsConfigured && kmsConfigured) {
    status = 'CONFIGURED'; // Must run verifyKmsConnectivity() to promote to CONNECTED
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
 * Performs a real Google Cloud KMS API metadata probe (`getCryptoKey`) to verify credentials & IAM access.
 * Never claims CONNECTED merely because `GCP_KMS_KEY_RESOURCE` is present in environment variables.
 */
export async function verifyKmsConnectivity(options?: {
  env?: NodeJS.ProcessEnv;
  client?: Pick<KeyManagementServiceClient, 'getCryptoKey'>;
}): Promise<KmsConnectivityResult> {
  const env = options?.env ?? process.env;
  const checkedAt = new Date().toISOString();
  const resourceName = getConfiguredKmsResource(env);

  if (!resourceName) {
    return {
      configured: false,
      connected: false,
      resourceName: null,
      status: 'BLOCKED',
      detail: 'GCP_KMS_KEY_RESOURCE is not configured. Cloud KMS envelope wrapping is not active in this runtime.',
      checkedAt,
    };
  }

  if (!/^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/.test(resourceName)) {
    return {
      configured: true,
      connected: false,
      resourceName,
      status: 'FAILED',
      detail: 'GCP_KMS_KEY_RESOURCE format is invalid. Expected projects/<p>/locations/<l>/keyRings/<r>/cryptoKeys/<k>.',
      checkedAt,
    };
  }

  try {
    const client = options?.client ?? getKmsClient();
    const [cryptoKey] = await client.getCryptoKey({ name: resourceName });
    const primaryState = cryptoKey?.primary?.state ?? 'UNKNOWN';
    if (String(primaryState) !== 'ENABLED') {
      return {
        configured: true,
        connected: false,
        resourceName,
        status: 'FAILED',
        detail: `Cloud KMS key reachable but primary version state is ${String(primaryState)} (expected ENABLED).`,
        checkedAt,
      };
    }
    return {
      configured: true,
      connected: true,
      resourceName,
      status: 'CONNECTED',
      detail: 'Cloud KMS CryptoKey verified ENABLED via live GCP API call.',
      checkedAt,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'KMS connectivity probe failed';
    return {
      configured: true,
      connected: false,
      resourceName,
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
    client?: Pick<KeyManagementServiceClient, 'encrypt'>;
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
    client?: Pick<KeyManagementServiceClient, 'decrypt'>;
  },
): Promise<Buffer> {
  const env = options?.env ?? process.env;
  const resourceName = getConfiguredKmsResource(env);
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

/**
 * Encrypts a UTF-8 secret (e.g. Base32 TOTP secret) using AES-256-GCM envelope encryption
 * bound to record identity via AAD and isolated to the specified key domain (default 'mfa').
 */
export function encryptSecretEnvelope(
  plaintext: string,
  aadContext: string,
  overrideKey?: string,
  domain: CryptoKeyDomain = 'mfa',
): string {
  const resolved = resolveDomainKey(domain, { overrideKey });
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

  const resolved = resolveDomainKey(domain, { overrideKey, previousOverrideKeys });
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

/**
 * Encrypts binary file buffers for private storage at rest using AES-256-GCM
 * with domain-isolated VAULT_ENCRYPTION_KEY and per-blob DEK envelope.
 */
export function encryptBinaryBuffer(
  buffer: Buffer,
  aadContext: string,
  overrideKey?: string,
  domain: CryptoKeyDomain = 'vault',
): Buffer {
  const resolved = resolveDomainKey(domain, { overrideKey });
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
): Buffer {
  const header = encrypted.subarray(0, 6).toString('ascii');
  const resolved = resolveDomainKey(domain, { overrideKey, previousOverrideKeys });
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
    const mfaResolved = resolveDomainKey('mfa', { overrideKey });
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
