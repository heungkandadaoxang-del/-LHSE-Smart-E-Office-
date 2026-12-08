import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCenterCropRect,
  EMPLOYEE_PHOTO_MAX_ENCODED_CHARS,
  validateEmployeePhotoDataUrl,
} from './employeePhoto.ts';

function makeValidPngDataUrl(): string {
  // Minimal 12+ byte buffer with exact PNG signature
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}

function makeValidJpegDataUrl(): string {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00]);
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
}

function makeValidWebpDataUrl(): string {
  const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
  return `data:image/webp;base64,${Buffer.from(bytes).toString('base64')}`;
}

test('accepts empty/null photo and valid JPEG/PNG/WebP data URLs with matching magic bytes', () => {
  assert.deepEqual(validateEmployeePhotoDataUrl(null), { valid: true, normalized: null });
  assert.deepEqual(validateEmployeePhotoDataUrl(''), { valid: true, normalized: null });

  const jpeg = validateEmployeePhotoDataUrl(makeValidJpegDataUrl());
  assert.equal(jpeg.valid, true);
  assert.equal(jpeg.mimeType, 'image/jpeg');

  const png = validateEmployeePhotoDataUrl(makeValidPngDataUrl());
  assert.equal(png.valid, true);
  assert.equal(png.mimeType, 'image/png');

  const webp = validateEmployeePhotoDataUrl(makeValidWebpDataUrl());
  assert.equal(webp.valid, true);
  assert.equal(webp.mimeType, 'image/webp');
});

test('rejects SVG, javascript URLs, spoofed magic bytes, and oversized payloads', () => {
  assert.equal(
    validateEmployeePhotoDataUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+').valid,
    false,
  );
  assert.equal(validateEmployeePhotoDataUrl('javascript:alert(1)').valid, false);
  assert.equal(validateEmployeePhotoDataUrl('https://evil.example.com/pic.jpg').valid, false);

  // PNG declared but JPEG bytes -> rejected
  const spoofed = `data:image/png;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64')}`;
  assert.equal(validateEmployeePhotoDataUrl(spoofed).valid, false);

  // Oversized payload -> rejected
  const huge = `data:image/jpeg;base64,${'A'.repeat(EMPLOYEE_PHOTO_MAX_ENCODED_CHARS + 100)}`;
  assert.equal(validateEmployeePhotoDataUrl(huge).valid, false);
});

test('computes exact 3:4 center crop for landscape, square, and tall portrait photos', () => {
  // Landscape 1200 x 800 -> width cropped to 600, centered at x=300
  assert.deepEqual(computeCenterCropRect(1200, 800), { sx: 300, sy: 0, sw: 600, sh: 800 });

  // Square 800 x 800 -> width cropped to 600, centered at x=100
  assert.deepEqual(computeCenterCropRect(800, 800), { sx: 100, sy: 0, sw: 600, sh: 800 });

  // Already exact 3:4 (600 x 800) -> untouched
  assert.deepEqual(computeCenterCropRect(600, 800), { sx: 0, sy: 0, sw: 600, sh: 800 });

  // Tall 600 x 1200 -> height cropped to 800, upper-portrait offset 35% of 400 = 140
  assert.deepEqual(computeCenterCropRect(600, 1200), { sx: 0, sy: 140, sw: 600, sh: 800 });
});
