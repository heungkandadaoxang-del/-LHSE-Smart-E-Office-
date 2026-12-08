/**
 * LHSE Smart E-Office Enterprise
 * Employee 3x4 cm Portrait Photo Validation & Aspect-Ratio Crop Utilities.
 *
 * Standards:
 * - Standard Lao/enterprise ID portrait aspect ratio: 3 x 4 cm (width : height = 3 : 4).
 * - Output target pixel dimensions: 300 x 400 px (254 DPI equivalent for crisp ID printing & UI display).
 * - Strict raster MIME allowlist: image/jpeg, image/png, image/webp (SVG/HTML/script payloads blocked).
 * - Server-side magic-byte inspection ensures declared MIME matches binary header.
 */

export const EMPLOYEE_PHOTO_TARGET_WIDTH = 300;
export const EMPLOYEE_PHOTO_TARGET_HEIGHT = 400;
export const EMPLOYEE_PHOTO_ASPECT_RATIO = 3 / 4;
export const EMPLOYEE_PHOTO_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB raw upload before client resize
export const EMPLOYEE_PHOTO_MAX_ENCODED_CHARS = 480_000; // ~350 KB binary cap
export const EMPLOYEE_PHOTO_MAX_DECODED_BYTES = 350 * 1024;

export const ALLOWED_EMPLOYEE_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedEmployeePhotoMime = (typeof ALLOWED_EMPLOYEE_PHOTO_MIME_TYPES)[number];

export interface CenterCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Computes a centered source crop rectangle matching the exact 3:4 portrait aspect ratio.
 */
export function computeCenterCropRect(
  sourceWidth: number,
  sourceHeight: number,
  targetAspectRatio = EMPLOYEE_PHOTO_ASPECT_RATIO,
): CenterCropRect {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }
  const sourceAspect = sourceWidth / sourceHeight;
  if (sourceAspect > targetAspectRatio) {
    // Source is wider than 3:4 -> crop left/right horizontally
    const sw = Math.round(sourceHeight * targetAspectRatio);
    const sx = Math.round((sourceWidth - sw) / 2);
    return { sx, sy: 0, sw, sh: Math.round(sourceHeight) };
  }
  // Source is taller than 3:4 -> crop top/bottom slightly favoring upper portrait area (35% from top)
  const sh = Math.round(sourceWidth / targetAspectRatio);
  const sy = Math.round((sourceHeight - sh) * 0.35);
  return { sx: 0, sy, sw: Math.round(sourceWidth), sh };
}

export interface PhotoValidationResult {
  valid: boolean;
  normalized: string | null;
  mimeType?: AllowedEmployeePhotoMime;
  byteLength?: number;
  error?: string;
}

function decodeBase64PrefixBytes(base64Payload: string): Uint8Array | null {
  try {
    // Decode in both Node (Buffer) and Browser (atob) environments safely
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(base64Payload, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    const bin = atob(base64Payload);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function matchesMagicBytes(mime: AllowedEmployeePhotoMime, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (mime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === 'image/webp') {
    // RIFF....WEBP
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

/**
 * Validates an employee 3x4 portrait data URL strictly on both client and server.
 */
export function validateEmployeePhotoDataUrl(raw: string | null | undefined): PhotoValidationResult {
  if (raw === null || raw === undefined) {
    return { valid: true, normalized: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, normalized: null };
  }
  if (trimmed.length > EMPLOYEE_PHOTO_MAX_ENCODED_CHARS) {
    return {
      valid: false,
      normalized: null,
      error: 'Employee 3x4 photo exceeds maximum allowed encoded size (350 KB).',
    };
  }

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      normalized: null,
      error: 'Only JPEG, PNG, or WebP 3x4 portrait photos are allowed.',
    };
  }

  const mimeType = match[1] as AllowedEmployeePhotoMime;
  const payload = match[2];
  const bytes = decodeBase64PrefixBytes(payload);
  if (!bytes || bytes.length === 0) {
    return {
      valid: false,
      normalized: null,
      error: 'Invalid base64 image payload.',
    };
  }
  if (bytes.length > EMPLOYEE_PHOTO_MAX_DECODED_BYTES) {
    return {
      valid: false,
      normalized: null,
      error: 'Employee 3x4 photo exceeds maximum allowed file size (350 KB).',
    };
  }
  if (!matchesMagicBytes(mimeType, bytes)) {
    return {
      valid: false,
      normalized: null,
      error: 'Uploaded image file signature does not match declared JPEG/PNG/WebP format.',
    };
  }

  return {
    valid: true,
    normalized: trimmed,
    mimeType,
    byteLength: bytes.length,
  };
}
