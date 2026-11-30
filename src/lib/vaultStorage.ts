import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Storage } from '@google-cloud/storage';
import {
  decryptBinaryBufferAsync,
  encryptBinaryBufferAsync,
  KmsClientLike,
  resolveDomainKey,
  SecurityCheckState,
} from './cryptoEnvelope.ts';
import { isProductionEnvironment } from './securityConfig.ts';
import {
  DEFAULT_VAULT_MAX_FILE_BYTES,
  runStaticFileChecks,
  sanitizeUploadFileName,
  scanUploadedBuffer,
  verifyMalwareScannerConnectivity,
  VaultScanLifecycleStatus,
} from './malwareScanner.ts';

export {
  DEFAULT_VAULT_MAX_FILE_BYTES,
  sanitizeUploadFileName,
  scanUploadedBuffer,
  verifyMalwareScannerConnectivity,
};

const PRIVATE_VAULT_DIR = path.resolve(process.cwd(), '.private-vault');

export type VaultStorageProvider = 'GCS_PRIVATE' | 'LOCAL_PRIVATE_ENCRYPTED' | 'UNAVAILABLE' | 'METADATA_ONLY';
export type VaultScanStatus = VaultScanLifecycleStatus;

export interface VaultStorageProviderAdapter {
  providerName: VaultStorageProvider;
  upload(params: {
    objectKey: string;
    encryptedBuffer: Buffer;
    sha256Plaintext: string;
    contentType: string;
  }): Promise<{ storageProvider: VaultStorageProvider; storageObjectKey: string; storageGeneration: string | null }>;
  download(objectKey: string): Promise<Buffer>;
  delete(objectKey: string): Promise<void>;
  getMetadata(objectKey: string): Promise<{ sizeBytes: number; generation: string | null; exists: boolean }>;
  verifyConnectivity(): Promise<StorageConnectivityResult>;
}

export interface StorageConnectivityResult {
  configured: boolean;
  connected: boolean;
  provider: VaultStorageProvider;
  bucketName: string | null;
  uniformBucketLevelAccess: boolean | null;
  publicAccessPrevention: string | null;
  status: SecurityCheckState;
  detail: string;
  checkedAt: string;
}

export interface VaultInfrastructureStatus {
  gcsBucketConfigured: boolean;
  gcsConnected: boolean;
  externalAvConfigured: boolean;
  externalAvConnected: boolean;
  activeStorageProvider: VaultStorageProvider;
  gcsStatus: SecurityCheckState;
  malwareScannerStatus: SecurityCheckState;
  detail?: string;
}

let gcsStorageSingleton: Storage | null = null;
function getGcsClient(): Storage {
  if (!gcsStorageSingleton) {
    gcsStorageSingleton = new Storage();
  }
  return gcsStorageSingleton;
}

/**
 * Genuine Google Cloud Storage private bucket provider using `@google-cloud/storage`.
 * Enforces encrypted-at-rest payloads, SHA-256 metadata tagging, object generation versioning,
 * and live Uniform Bucket-Level Access + Public Access Prevention checks.
 */
export function createGcsPrivateStorageProvider(
  bucketName: string,
  storageClient?: Storage,
): VaultStorageProviderAdapter {
  const client = storageClient ?? getGcsClient();
  const bucket = client.bucket(bucketName);

  return {
    providerName: 'GCS_PRIVATE',
    async upload({ objectKey, encryptedBuffer, sha256Plaintext, contentType }) {
      const file = bucket.file(objectKey);
      await file.save(encryptedBuffer, {
        resumable: false,
        contentType: 'application/octet-stream',
        validation: 'crc32c',
        metadata: {
          cacheControl: 'no-store, private',
          metadata: {
            lhseEncrypted: 'aes-256-gcm-v30',
            lhseSha256Plaintext: sha256Plaintext,
            lhseOriginalContentType: contentType,
          },
        },
      });
      const [meta] = await file.getMetadata();
      return {
        storageProvider: 'GCS_PRIVATE',
        storageObjectKey: objectKey,
        storageGeneration: meta.generation ? String(meta.generation) : null,
      };
    },
    async download(objectKey: string) {
      const file = bucket.file(objectKey);
      const [bytes] = await file.download({ validation: 'crc32c' });
      return bytes;
    },
    async delete(objectKey: string) {
      const file = bucket.file(objectKey);
      await file.delete({ ignoreNotFound: true });
    },
    async getMetadata(objectKey: string) {
      const file = bucket.file(objectKey);
      const [exists] = await file.exists();
      if (!exists) return { sizeBytes: 0, generation: null, exists: false };
      const [meta] = await file.getMetadata();
      return {
        sizeBytes: Number(meta.size || 0),
        generation: meta.generation ? String(meta.generation) : null,
        exists: true,
      };
    },
    async verifyConnectivity(): Promise<StorageConnectivityResult> {
      const checkedAt = new Date().toISOString();
      try {
        const [meta] = await bucket.getMetadata();
        const ubla = Boolean(meta?.iamConfiguration?.uniformBucketLevelAccess?.enabled);
        const pap = String(meta?.iamConfiguration?.publicAccessPrevention || 'unspecified');
        const strictlyPrivate = ubla && pap === 'enforced';
        return {
          configured: true,
          connected: true,
          provider: 'GCS_PRIVATE',
          bucketName,
          uniformBucketLevelAccess: ubla,
          publicAccessPrevention: pap,
          status: strictlyPrivate ? 'CONNECTED' : 'PARTIAL',
          detail: strictlyPrivate
            ? `Private GCS bucket "${bucketName}" verified connected (Uniform Bucket-Level Access + Public Access Prevention enforced).`
            : `GCS bucket "${bucketName}" reachable, but strict private controls incomplete (UBLA=${ubla}, PAP=${pap}).`,
          checkedAt,
        };
      } catch (err: unknown) {
        return {
          configured: true,
          connected: false,
          provider: 'GCS_PRIVATE',
          bucketName,
          uniformBucketLevelAccess: null,
          publicAccessPrevention: null,
          status: 'FAILED',
          detail: `GCS bucket "${bucketName}" verification failed: ${err instanceof Error ? err.message.slice(0, 180) : 'unreachable'}`,
          checkedAt,
        };
      }
    },
  };
}

/**
 * Non-production local encrypted vault provider (NEVER permitted in NODE_ENV === 'production').
 */
export function createLocalDevStorageProvider(): VaultStorageProviderAdapter {
  return {
    providerName: 'LOCAL_PRIVATE_ENCRYPTED',
    async upload({ objectKey, encryptedBuffer }) {
      const fullPath = path.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) {
        throw new Error('Invalid private storage object path.');
      }
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, encryptedBuffer, { mode: 0o600 });
      return {
        storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
        storageObjectKey: objectKey,
        storageGeneration: `local-${Date.now()}`,
      };
    },
    async download(objectKey: string) {
      const fullPath = path.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) {
        throw new Error('Invalid storage object key.');
      }
      return await fs.readFile(fullPath);
    },
    async delete(objectKey: string) {
      const fullPath = path.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) return;
      await fs.unlink(fullPath).catch(() => undefined);
    },
    async getMetadata(objectKey: string) {
      const fullPath = path.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) {
        return { sizeBytes: 0, generation: null, exists: false };
      }
      try {
        const st = await fs.stat(fullPath);
        return { sizeBytes: st.size, generation: String(st.mtimeMs), exists: true };
      } catch {
        return { sizeBytes: 0, generation: null, exists: false };
      }
    },
    async verifyConnectivity(): Promise<StorageConnectivityResult> {
      return {
        configured: false,
        connected: false,
        provider: 'LOCAL_PRIVATE_ENCRYPTED',
        bucketName: null,
        uniformBucketLevelAccess: null,
        publicAccessPrevention: null,
        status: 'BLOCKED',
        detail:
          'GCS_VAULT_BUCKET is not provisioned. Non-production encrypted local storage (.private-vault/) is active for staging/development only.',
        checkedAt: new Date().toISOString(),
      };
    },
  };
}

/**
 * Production fail-closed provider: refuses uploads/downloads when GCS_VAULT_BUCKET is not configured.
 */
export function createUnavailableStorageProvider(): VaultStorageProviderAdapter {
  const failClosed = () => {
    const err = new Error(
      'Private Google Cloud Storage vault bucket (GCS_VAULT_BUCKET) is required in production. Refusing local ephemeral fallback.',
    );
    (err as Error & { code?: string; statusCode?: number }).code = 'STORAGE_SERVICE_UNAVAILABLE';
    (err as Error & { code?: string; statusCode?: number }).statusCode = 503;
    throw err;
  };
  return {
    providerName: 'UNAVAILABLE',
    async upload() {
      return failClosed();
    },
    async download() {
      return failClosed();
    },
    async delete() {
      return failClosed();
    },
    async getMetadata() {
      return failClosed();
    },
    async verifyConnectivity(): Promise<StorageConnectivityResult> {
      return {
        configured: false,
        connected: false,
        provider: 'UNAVAILABLE',
        bucketName: null,
        uniformBucketLevelAccess: null,
        publicAccessPrevention: null,
        status: 'BLOCKED',
        detail: 'Production fail-closed: GCS_VAULT_BUCKET is not configured. Document storage is unavailable.',
        checkedAt: new Date().toISOString(),
      };
    },
  };
}

export function resolveVaultStorageProvider(
  env: NodeJS.ProcessEnv = process.env,
  storageClient?: Storage,
): VaultStorageProviderAdapter {
  const bucketName = (env.GCS_VAULT_BUCKET || '').trim();
  if (bucketName.length > 0) {
    return createGcsPrivateStorageProvider(bucketName, storageClient);
  }
  if (isProductionEnvironment(env)) {
    return createUnavailableStorageProvider();
  }
  return createLocalDevStorageProvider();
}

/**
 * Backward-compatible synchronous static inspector (used in legacy callers/tests)
 */
export function inspectUploadedFile(params: {
  fileName: string;
  claimedMimeType?: string;
  buffer: Buffer;
  maxBytes?: number;
}) {
  const res = runStaticFileChecks(params);
  return {
    allowed: res.passed,
    code: res.passed ? 'ALLOWED' : res.code,
    reason: res.reason,
    sanitizedFileName: res.sanitizedFileName,
    detectedMimeType: res.detectedMimeType,
    fileSizeBytes: res.fileSizeBytes,
    sha256Checksum: res.sha256Checksum,
    scanStatus: res.passed ? ('QUARANTINED' as VaultScanStatus) : res.scanStatus,
    scanNotes: res.scanNotes,
  };
}

/**
 * Honest live connectivity check for Vault Storage + Malware Scanner.
 */
export async function checkVaultInfrastructureLive(
  env: NodeJS.ProcessEnv = process.env,
): Promise<VaultInfrastructureStatus> {
  const provider = resolveVaultStorageProvider(env);
  const [storageCheck, scannerCheck] = await Promise.all([
    provider.verifyConnectivity(),
    verifyMalwareScannerConnectivity({ env }),
  ]);

  return {
    gcsBucketConfigured: storageCheck.configured,
    gcsConnected: storageCheck.connected,
    externalAvConfigured: scannerCheck.configured,
    externalAvConnected: scannerCheck.connected,
    activeStorageProvider:
      storageCheck.provider === 'GCS_PRIVATE' && !storageCheck.connected
        ? 'UNAVAILABLE'
        : storageCheck.provider,
    gcsStatus: storageCheck.status,
    malwareScannerStatus: scannerCheck.status,
    detail: `${storageCheck.detail} | ${scannerCheck.detail}`,
  };
}

/**
 * Fast synchronous configuration snapshot (never claims CONNECTED without live probe).
 */
export function getVaultInfrastructureStatus(env: NodeJS.ProcessEnv = process.env): VaultInfrastructureStatus {
  const gcsBucketConfigured = Boolean(env.GCS_VAULT_BUCKET?.trim());
  const externalAvConfigured = Boolean(env.CLAMAV_HOST?.trim() || env.MALWARE_SCANNER_ENDPOINT?.trim());
  const activeStorageProvider: VaultStorageProvider = gcsBucketConfigured
    ? 'GCS_PRIVATE'
    : isProductionEnvironment(env)
      ? 'UNAVAILABLE'
      : 'LOCAL_PRIVATE_ENCRYPTED';

  return {
    gcsBucketConfigured,
    gcsConnected: false, // Synchronous snapshot never claims CONNECTED without live verification
    externalAvConfigured,
    externalAvConnected: false,
    activeStorageProvider,
    gcsStatus: gcsBucketConfigured ? 'CONFIGURED' : 'BLOCKED',
    malwareScannerStatus: externalAvConfigured ? 'CONFIGURED' : 'BLOCKED',
  };
}

export async function storeEncryptedPrivateBlob(params: {
  organizationId: string;
  documentId: string;
  versionNumber: number;
  buffer: Buffer;
  contentType?: string;
  env?: NodeJS.ProcessEnv;
  providerOverride?: VaultStorageProviderAdapter;
  kmsClient?: Pick<KmsClientLike, 'encrypt' | 'decrypt'>;
}): Promise<{
  storageProvider: VaultStorageProvider;
  storageObjectKey: string;
  storageGeneration: string | null;
  sha256Checksum: string;
}> {
  const objectKey = `${params.organizationId}/${params.documentId}/v${params.versionNumber}-${crypto.randomUUID()}.enc`;
  const sha256Checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const encrypted = await encryptBinaryBufferAsync(params.buffer, objectKey, {
    domain: 'vault',
    env: params.env,
    kmsClient: params.kmsClient,
  });
  const provider = params.providerOverride ?? resolveVaultStorageProvider(params.env ?? process.env);

  const uploaded = await provider.upload({
    objectKey,
    encryptedBuffer: encrypted,
    sha256Plaintext: sha256Checksum,
    contentType: params.contentType || 'application/octet-stream',
  });

  return {
    ...uploaded,
    sha256Checksum,
  };
}

export async function readEncryptedPrivateBlob(
  storageObjectKey: string,
  options?: {
    storageProvider?: string;
    expectedSha256?: string;
    env?: NodeJS.ProcessEnv;
    providerOverride?: VaultStorageProviderAdapter;
    kmsClient?: Pick<KmsClientLike, 'encrypt' | 'decrypt'>;
  },
): Promise<Buffer> {
  const env = options?.env ?? process.env;
  const provider =
    options?.providerOverride ??
    (options?.storageProvider === 'LOCAL_PRIVATE_ENCRYPTED' && !isProductionEnvironment(env)
      ? createLocalDevStorageProvider()
      : resolveVaultStorageProvider(env));

  const encrypted = await provider.download(storageObjectKey);
  const plaintext = await decryptBinaryBufferAsync(encrypted, storageObjectKey, {
    domain: 'vault',
    env,
    kmsClient: options?.kmsClient,
  });

  if (options?.expectedSha256) {
    const actualSha = crypto.createHash('sha256').update(plaintext).digest('hex');
    if (actualSha !== options.expectedSha256) {
      const err = new Error('Vault blob SHA-256 integrity mismatch.');
      (err as Error & { code?: string }).code = 'VAULT_CHECKSUM_MISMATCH';
      throw err;
    }
  }
  return plaintext;
}

export async function deleteEncryptedPrivateBlob(
  storageObjectKey: string | null | undefined,
  options?: { storageProvider?: string; env?: NodeJS.ProcessEnv; providerOverride?: VaultStorageProviderAdapter },
): Promise<void> {
  if (!storageObjectKey) return;
  const env = options?.env ?? process.env;
  const provider =
    options?.providerOverride ??
    (options?.storageProvider === 'LOCAL_PRIVATE_ENCRYPTED' && !isProductionEnvironment(env)
      ? createLocalDevStorageProvider()
      : resolveVaultStorageProvider(env));
  await provider.delete(storageObjectKey).catch(() => undefined);
}

// --- Short-Lived Signed Authorized Download Tokens (60s, domain-separated DOWNLOAD_TOKEN_SIGNING_KEY) ---

export interface SignedDownloadTokenPayload {
  docId: string;
  versionNumber: number;
  userId: string;
  sessionId: string;
  disposition: 'attachment' | 'inline';
  expMs: number;
  nonce: string;
  keyVersion?: string;
}

export function createSignedDownloadToken(
  payload: Omit<SignedDownloadTokenPayload, 'expMs' | 'nonce' | 'keyVersion'>,
  ttlMs = 60_000,
  overrideKey?: string,
): { token: string; expiresAt: string } {
  const resolved = resolveDomainKey('download_token', { overrideKey });
  const full: SignedDownloadTokenPayload = {
    ...payload,
    expMs: Date.now() + ttlMs,
    nonce: crypto.randomBytes(12).toString('hex'),
    keyVersion: resolved.keyVersion,
  };
  const bodyB64 = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', resolved.key).update(bodyB64).digest('base64url');
  return {
    token: `${bodyB64}.${sig}`,
    expiresAt: new Date(full.expMs).toISOString(),
  };
}

export function verifySignedDownloadToken(
  token: string,
  nowMs: number = Date.now(),
  overrideKey?: string,
  previousOverrideKeys?: string[],
): { valid: boolean; payload?: SignedDownloadTokenPayload; code?: string } {
  const [bodyB64, sigB64] = (token || '').split('.');
  if (!bodyB64 || !sigB64) {
    return { valid: false, code: 'INVALID_DOWNLOAD_TOKEN' };
  }
  try {
    const resolved = resolveDomainKey('download_token', { overrideKey, previousOverrideKeys });
    const sigBuf = Buffer.from(sigB64, 'utf8');
    let signatureMatched = false;

    for (const candidate of [resolved.key, ...resolved.previousKeys]) {
      const expectedSig = crypto.createHmac('sha256', candidate).update(bodyB64).digest('base64url');
      const expBuf = Buffer.from(expectedSig, 'utf8');
      if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
        signatureMatched = true;
        break;
      }
    }

    if (!signatureMatched) {
      return { valid: false, code: 'INVALID_DOWNLOAD_TOKEN' };
    }

    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as SignedDownloadTokenPayload;
    if (
      !parsed.docId ||
      !parsed.userId ||
      !parsed.sessionId ||
      typeof parsed.versionNumber !== 'number' ||
      typeof parsed.expMs !== 'number'
    ) {
      return { valid: false, code: 'INVALID_DOWNLOAD_TOKEN' };
    }
    if (parsed.expMs <= nowMs) {
      return { valid: false, code: 'DOWNLOAD_TOKEN_EXPIRED' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, code: 'INVALID_DOWNLOAD_TOKEN' };
  }
}
