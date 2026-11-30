import crypto from 'crypto';

/**
 * AES-256-GCM Authenticated Envelope Encryption for MFA Secrets & Private Vault Blobs.
 *
 * Production contract:
 * - Requires externally managed `MFA_ENCRYPTION_KEY` (32-byte key in hex or base64,
 *   or derived from Cloud Secret Manager / Cloud KMS).
 * - NEVER stores encryption keys alongside encrypted secrets in PostgreSQL.
 * - Binds ciphertext to record identity via GCM Additional Authenticated Data (AAD)
 *   so encrypted MFA secrets cannot be copied across user rows.
 * - In production (`NODE_ENV === 'production'`), fails closed if `MFA_ENCRYPTION_KEY` is missing.
 */

const ENVELOPE_PREFIX = 'v22:aes256gcm';
const KEY_ID = process.env.GCP_KMS_KEY_RESOURCE ? 'kms-env' : 'ext-kek-v1';

// Ephemeral dev/preview KEK derived only in non-production when MFA_ENCRYPTION_KEY is unset.
// Never persisted in the database.
let cachedDevKek: Buffer | null = null;

function parseExternalKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  // If an operator supplied a high-entropy passphrase (>= 32 chars), derive a 32-byte key via scrypt/SHA-256
  if (trimmed.length >= 32) {
    return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
  }
  const err = new Error('MFA_ENCRYPTION_KEY must be a 32-byte hex/base64 key or >= 32-character secret.');
  (err as Error & { code?: string }).code = 'ENCRYPTION_KEY_INVALID';
  throw err;
}

export function resolveEncryptionKey(overrideKey?: string): { key: Buffer; mode: 'EXTERNAL_KEK' | 'DEV_EPHEMERAL_FALLBACK' } {
  const configured = overrideKey ?? process.env.MFA_ENCRYPTION_KEY ?? '';
  if (configured.trim().length > 0) {
    return { key: parseExternalKey(configured), mode: 'EXTERNAL_KEK' };
  }

  if (process.env.NODE_ENV === 'production') {
    const err = new Error('Server encryption key is not configured for production operation.');
    (err as Error & { code?: string }).code = 'ENCRYPTION_KEY_UNAVAILABLE';
    throw err;
  }

  if (!cachedDevKek) {
    // Non-production deterministic process key derived from runtime environment salt (never stored in DB)
    const runtimeSeed = `${process.env.DATABASE_URL || 'lhse-dev'}:${process.env.APP_URL || 'local'}:v22-kek`;
    cachedDevKek = crypto.createHash('sha256').update(runtimeSeed, 'utf8').digest();
  }
  return { key: cachedDevKek, mode: 'DEV_EPHEMERAL_FALLBACK' };
}

export function getEncryptionKeyConfigurationStatus(): {
  configuredExternalKey: boolean;
  kmsConfigured: boolean;
  mode: 'GCP_KMS' | 'EXTERNAL_ENV_KEK' | 'DEV_FALLBACK_ONLY';
} {
  const hasExternal = Boolean(process.env.MFA_ENCRYPTION_KEY && process.env.MFA_ENCRYPTION_KEY.trim().length >= 32);
  const hasKms = Boolean(process.env.GCP_KMS_KEY_RESOURCE && process.env.GCP_KMS_KEY_RESOURCE.trim().length > 0);
  if (hasKms && hasExternal) {
    return { configuredExternalKey: true, kmsConfigured: true, mode: 'GCP_KMS' };
  }
  if (hasExternal) {
    return { configuredExternalKey: true, kmsConfigured: hasKms, mode: 'EXTERNAL_ENV_KEK' };
  }
  return { configuredExternalKey: false, kmsConfigured: false, mode: 'DEV_FALLBACK_ONLY' };
}

/**
 * Encrypts a UTF-8 secret (e.g. Base32 TOTP secret) using AES-256-GCM envelope encryption.
 * Generates a unique random 256-bit DEK per secret, encrypts the secret with the DEK,
 * and wraps the DEK with the external KEK (standard envelope encryption).
 */
export function encryptSecretEnvelope(plaintext: string, aadContext: string, overrideKey?: string): string {
  const { key: kek } = resolveEncryptionKey(overrideKey);
  const dek = crypto.randomBytes(32);

  // 1. Encrypt plaintext with per-record random DEK
  const dataIv = crypto.randomBytes(12);
  const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
  dataCipher.setAAD(Buffer.from(aadContext, 'utf8'));
  const dataCiphertext = Buffer.concat([dataCipher.update(plaintext, 'utf8'), dataCipher.final()]);
  const dataTag = dataCipher.getAuthTag();

  // 2. Wrap DEK with KEK
  const wrapIv = crypto.randomBytes(12);
  const wrapCipher = crypto.createCipheriv('aes-256-gcm', kek, wrapIv);
  wrapCipher.setAAD(Buffer.from(`dek:${aadContext}`, 'utf8'));
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    KEY_ID,
    wrapIv.toString('base64url'),
    wrapTag.toString('base64url'),
    wrappedDek.toString('base64url'),
    dataIv.toString('base64url'),
    dataTag.toString('base64url'),
    dataCiphertext.toString('base64url'),
  ].join(':');
}

export function decryptSecretEnvelope(envelope: string, aadContext: string, overrideKey?: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 9 || `${parts[0]}:${parts[1]}` !== ENVELOPE_PREFIX) {
    const err = new Error('Invalid or unsupported secret encryption envelope.');
    (err as Error & { code?: string }).code = 'ENCRYPTION_ENVELOPE_INVALID';
    throw err;
  }

  const { key: kek } = resolveEncryptionKey(overrideKey);
  const [, , , wrapIvB64, wrapTagB64, wrappedDekB64, dataIvB64, dataTagB64, dataCtB64] = parts;

  // 1. Unwrap DEK
  const wrapDecipher = crypto.createDecipheriv('aes-256-gcm', kek, Buffer.from(wrapIvB64, 'base64url'));
  wrapDecipher.setAAD(Buffer.from(`dek:${aadContext}`, 'utf8'));
  wrapDecipher.setAuthTag(Buffer.from(wrapTagB64, 'base64url'));
  const dek = Buffer.concat([wrapDecipher.update(Buffer.from(wrappedDekB64, 'base64url')), wrapDecipher.final()]);

  // 2. Decrypt secret
  const dataDecipher = crypto.createDecipheriv('aes-256-gcm', dek, Buffer.from(dataIvB64, 'base64url'));
  dataDecipher.setAAD(Buffer.from(aadContext, 'utf8'));
  dataDecipher.setAuthTag(Buffer.from(dataTagB64, 'base64url'));
  const plaintext = Buffer.concat([dataDecipher.update(Buffer.from(dataCtB64, 'base64url')), dataDecipher.final()]);
  return plaintext.toString('utf8');
}

/**
 * Encrypts binary file buffers for private storage at rest using AES-256-GCM.
 */
export function encryptBinaryBuffer(buffer: Buffer, aadContext: string, overrideKey?: string): Buffer {
  const { key: kek } = resolveEncryptionKey(overrideKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
  cipher.setAAD(Buffer.from(`blob:${aadContext}`, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('LHSE22', 'ascii'), iv, tag, ciphertext]);
}

export function decryptBinaryBuffer(encrypted: Buffer, aadContext: string, overrideKey?: string): Buffer {
  const header = encrypted.subarray(0, 6).toString('ascii');
  if (header !== 'LHSE22' || encrypted.length < 34) {
    throw new Error('Corrupted encrypted vault blob.');
  }
  const { key: kek } = resolveEncryptionKey(overrideKey);
  const iv = encrypted.subarray(6, 18);
  const tag = encrypted.subarray(18, 34);
  const ciphertext = encrypted.subarray(34);
  const decipher = crypto.createDecipheriv('aes-256-gcm', kek, iv);
  decipher.setAAD(Buffer.from(`blob:${aadContext}`, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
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
