import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { decryptBinaryBuffer, encryptBinaryBuffer, resolveEncryptionKey } from './cryptoEnvelope.ts';

export const DEFAULT_VAULT_MAX_FILE_BYTES = Number(process.env.VAULT_MAX_FILE_BYTES) || 10 * 1024 * 1024; // 10 MB
const PRIVATE_VAULT_DIR = path.resolve(process.cwd(), '.private-vault');

export type VaultStorageProvider = 'GCS_PRIVATE' | 'LOCAL_PRIVATE_ENCRYPTED' | 'METADATA_ONLY';
export type VaultScanStatus = 'CLEAN_STATIC_CHECKS' | 'QUARANTINED' | 'EXTERNAL_AV_BLOCKED';

export interface FileInspectionResult {
  allowed: boolean;
  code: string;
  reason: string;
  sanitizedFileName: string;
  detectedMimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  scanStatus: VaultScanStatus;
  scanNotes: string;
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.docx', '.xlsx', '.txt', '.csv']);
const BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.htm',
  '.svg',
  '.php',
  '.jar',
  '.msi',
  '.scr',
  '.com',
]);

export function sanitizeUploadFileName(rawName: string): string {
  const base = path.basename(rawName || 'document.bin').replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').trim();
  return base.slice(0, 180) || 'document.bin';
}

/**
 * Inspects actual uploaded file bytes (magic numbers + extension + active content heuristics + size).
 * NEVER trusts client-supplied MIME types, file sizes, or checksums.
 */
export function inspectUploadedFile(params: {
  fileName: string;
  claimedMimeType?: string;
  buffer: Buffer;
  maxBytes?: number;
}): FileInspectionResult {
  const maxBytes = params.maxBytes ?? DEFAULT_VAULT_MAX_FILE_BYTES;
  const sanitizedFileName = sanitizeUploadFileName(params.fileName);
  const ext = path.extname(sanitizedFileName).toLowerCase();
  const fileSizeBytes = params.buffer.length;
  const sha256Checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');

  if (fileSizeBytes === 0) {
    return {
      allowed: false,
      code: 'EMPTY_FILE_REJECTED',
      reason: 'Empty files cannot be uploaded to the Secure Document Vault.',
      sanitizedFileName,
      detectedMimeType: 'application/octet-stream',
      fileSizeBytes,
      sha256Checksum,
      scanStatus: 'QUARANTINED',
      scanNotes: 'Zero-byte file rejected.',
    };
  }

  if (fileSizeBytes > maxBytes) {
    return {
      allowed: false,
      code: 'FILE_TOO_LARGE',
      reason: `File exceeds maximum allowed vault upload size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      sanitizedFileName,
      detectedMimeType: 'application/octet-stream',
      fileSizeBytes,
      sha256Checksum,
      scanStatus: 'QUARANTINED',
      scanNotes: 'File size limit exceeded.',
    };
  }

  if (BLOCKED_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      allowed: false,
      code: 'UNSAFE_FILE_REJECTED',
      reason: `File extension "${ext || 'none'}" is blocked. Allowed formats: PDF, PNG, JPG, DOCX, XLSX, TXT, CSV.`,
      sanitizedFileName,
      detectedMimeType: 'application/octet-stream',
      fileSizeBytes,
      sha256Checksum,
      scanStatus: 'QUARANTINED',
      scanNotes: `Disallowed extension: ${ext}`,
    };
  }

  const head = params.buffer.subarray(0, Math.min(params.buffer.length, 64));
  const headAscii = head.toString('latin1');

  // Block executable / binary script signatures regardless of extension spoofing
  const isMzExe = head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a; // MZ (Windows PE/EXE/DLL)
  const isElf = head.length >= 4 && head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46; // ELF
  const isMachO = head.length >= 4 && ((head[0] === 0xcf && head[1] === 0xfa) || (head[0] === 0xfe && head[1] === 0xed));
  const isShebang = headAscii.startsWith('#!');
  const isHtmlOrScript = /<(script|html|svg|iframe|object|embed)\b/i.test(headAscii);

  if (isMzExe || isElf || isMachO || isShebang || isHtmlOrScript) {
    return {
      allowed: false,
      code: 'UNSAFE_FILE_REJECTED',
      reason: 'File binary signature matches an executable, script, or active HTML/SVG payload and was rejected.',
      sanitizedFileName,
      detectedMimeType: 'application/octet-stream',
      fileSizeBytes,
      sha256Checksum,
      scanStatus: 'QUARANTINED',
      scanNotes: 'Blocked executable/script magic-byte signature.',
    };
  }

  // EICAR standard antivirus test signature detection (quarantine trigger)
  const sampleText = params.buffer.subarray(0, Math.min(params.buffer.length, 2048)).toString('latin1');
  if (sampleText.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')) {
    return {
      allowed: false,
      code: 'MALWARE_SIGNATURE_DETECTED',
      reason: 'Malware test signature detected during screening; file rejected/quarantined.',
      sanitizedFileName,
      detectedMimeType: 'application/octet-stream',
      fileSizeBytes,
      sha256Checksum,
      scanStatus: 'QUARANTINED',
      scanNotes: 'EICAR signature matched.',
    };
  }

  // Detect authentic MIME from magic bytes
  let detectedMimeType = '';
  if (headAscii.startsWith('%PDF-')) {
    detectedMimeType = 'application/pdf';
  } else if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    detectedMimeType = 'image/png';
  } else if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    detectedMimeType = 'image/jpeg';
  } else if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    if (ext === '.docx') {
      detectedMimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    } else if (ext === '.xlsx') {
      detectedMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
  } else if (ext === '.txt' || ext === '.csv') {
    // Reject binary NUL bytes in plain text / CSV uploads
    const hasNul = params.buffer.subarray(0, Math.min(params.buffer.length, 4096)).includes(0x00);
    if (!hasNul) {
      detectedMimeType = ext === '.csv' ? 'text/csv' : 'text/plain';
    }
  }

  // Enforce strict magic-byte ↔ extension match (blocks spoofed extensions)
  const expectedByExt: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
  };

  if (!detectedMimeType || detectedMimeType !== expectedByExt[ext]) {
    return {
      allowed: false,
      code: 'UNSAFE_FILE_REJECTED',
      reason: `File content signature does not match extension "${ext}". Spoofed or unsupported file types are blocked.`,
      sanitizedFileName,
      detectedMimeType: detectedMimeType || 'application/octet-stream',
      fileSizeBytes,
      sha256Checksum,
      scanStatus: 'QUARANTINED',
      scanNotes: `Magic-byte mismatch for extension ${ext}.`,
    };
  }

  const externalAvConfigured = Boolean(process.env.MALWARE_SCANNER_ENDPOINT?.trim());
  return {
    allowed: true,
    code: 'ALLOWED',
    reason: 'File passed magic-byte, extension, size, and static signature checks.',
    sanitizedFileName,
    detectedMimeType,
    fileSizeBytes,
    sha256Checksum,
    scanStatus: externalAvConfigured ? 'CLEAN_STATIC_CHECKS' : 'EXTERNAL_AV_BLOCKED',
    scanNotes: externalAvConfigured
      ? 'Static signature checks passed; external AV configured.'
      : 'Static magic-byte & EICAR screening passed. External AV engine (ClamAV/Cloud AV) is not provisioned in this runtime (BLOCKED).',
  };
}

export function getVaultInfrastructureStatus(): {
  gcsBucketConfigured: boolean;
  externalAvConfigured: boolean;
  activeStorageProvider: VaultStorageProvider;
  gcsStatus: 'CONFIGURED' | 'BLOCKED';
  malwareScannerStatus: 'CONFIGURED' | 'BLOCKED';
} {
  const gcsBucketConfigured = Boolean(process.env.GCS_VAULT_BUCKET?.trim());
  const externalAvConfigured = Boolean(process.env.MALWARE_SCANNER_ENDPOINT?.trim());
  return {
    gcsBucketConfigured,
    externalAvConfigured,
    activeStorageProvider: gcsBucketConfigured ? 'GCS_PRIVATE' : 'LOCAL_PRIVATE_ENCRYPTED',
    gcsStatus: gcsBucketConfigured ? 'CONFIGURED' : 'BLOCKED',
    malwareScannerStatus: externalAvConfigured ? 'CONFIGURED' : 'BLOCKED',
  };
}

export async function storeEncryptedPrivateBlob(params: {
  organizationId: string;
  documentId: string;
  versionNumber: number;
  buffer: Buffer;
}): Promise<{ storageProvider: VaultStorageProvider; storageObjectKey: string }> {
  const objectKey = `${params.organizationId}/${params.documentId}/v${params.versionNumber}-${crypto.randomUUID()}.enc`;
  const encrypted = encryptBinaryBuffer(params.buffer, objectKey);

  // Store inside app-private non-public directory (.private-vault), never served via express.static
  const fullPath = path.resolve(PRIVATE_VAULT_DIR, objectKey);
  if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) {
    throw new Error('Invalid private storage object path.');
  }
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, encrypted, { mode: 0o600 });

  return {
    storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
    storageObjectKey: objectKey,
  };
}

export async function readEncryptedPrivateBlob(storageObjectKey: string): Promise<Buffer> {
  const fullPath = path.resolve(PRIVATE_VAULT_DIR, storageObjectKey);
  if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) {
    throw new Error('Invalid storage object key.');
  }
  const encrypted = await fs.readFile(fullPath);
  return decryptBinaryBuffer(encrypted, storageObjectKey);
}

export async function deleteEncryptedPrivateBlob(storageObjectKey: string | null | undefined): Promise<void> {
  if (!storageObjectKey) return;
  const fullPath = path.resolve(PRIVATE_VAULT_DIR, storageObjectKey);
  if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path.sep)) return;
  await fs.unlink(fullPath).catch(() => undefined);
}

// --- Short-Lived Signed Authorized Download Tokens (60 seconds, bound to userId + sessionId + docId) ---

export interface SignedDownloadTokenPayload {
  docId: string;
  versionNumber: number;
  userId: string;
  sessionId: string;
  disposition: 'attachment' | 'inline';
  expMs: number;
  nonce: string;
}

export function createSignedDownloadToken(
  payload: Omit<SignedDownloadTokenPayload, 'expMs' | 'nonce'>,
  ttlMs = 60_000,
  overrideKey?: string,
): { token: string; expiresAt: string } {
  const { key } = resolveEncryptionKey(overrideKey);
  const full: SignedDownloadTokenPayload = {
    ...payload,
    expMs: Date.now() + ttlMs,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const bodyB64 = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', key).update(bodyB64).digest('base64url');
  return {
    token: `${bodyB64}.${sig}`,
    expiresAt: new Date(full.expMs).toISOString(),
  };
}

export function verifySignedDownloadToken(
  token: string,
  nowMs: number = Date.now(),
  overrideKey?: string,
): { valid: boolean; payload?: SignedDownloadTokenPayload; code?: string } {
  const [bodyB64, sigB64] = (token || '').split('.');
  if (!bodyB64 || !sigB64) {
    return { valid: false, code: 'INVALID_DOWNLOAD_TOKEN' };
  }
  try {
    const { key } = resolveEncryptionKey(overrideKey);
    const expectedSig = crypto.createHmac('sha256', key).update(bodyB64).digest('base64url');
    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, code: 'INVALID_DOWNLOAD_TOKEN' };
    }
    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as SignedDownloadTokenPayload;
    if (!parsed.docId || !parsed.userId || !parsed.sessionId || typeof parsed.expMs !== 'number') {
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
