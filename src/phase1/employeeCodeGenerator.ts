/**
 * LHSE Smart E-Office Enterprise
 * Deterministic Auto-Increment Employee Code Generator (`LHSE-001` onwards).
 *
 * Rules:
 * - Scans all existing organization employee codes matching `<PREFIX>-<digits>` (case-insensitive).
 * - Starts at `LHSE-001` when no matching codes exist yet.
 * - Increments from the highest existing numeric suffix (`max + 1`), zero-padded to at least 3 digits
 *   (e.g., `LHSE-001`, `LHSE-002`, ..., `LHSE-099`, `LHSE-100`, `LHSE-1000`).
 * - Ignores non-matching legacy codes safely and guarantees no collision with any existing code.
 */

export const DEFAULT_EMPLOYEE_CODE_PREFIX = 'LHSE';
export const EMPLOYEE_CODE_MIN_DIGITS = 3;

export function formatEmployeeCode(sequenceNumber: number, prefix = DEFAULT_EMPLOYEE_CODE_PREFIX): string {
  const safeNum = Number.isFinite(sequenceNumber) && sequenceNumber >= 1 ? Math.floor(sequenceNumber) : 1;
  const cleanPrefix = prefix.trim().toUpperCase() || DEFAULT_EMPLOYEE_CODE_PREFIX;
  return `${cleanPrefix}-${String(safeNum).padStart(EMPLOYEE_CODE_MIN_DIGITS, '0')}`;
}

export function computeNextEmployeeCode(
  existingCodes: Iterable<string | null | undefined>,
  prefix = DEFAULT_EMPLOYEE_CODE_PREFIX,
): string {
  const cleanPrefix = prefix.trim().toUpperCase() || DEFAULT_EMPLOYEE_CODE_PREFIX;
  const escapedPrefix = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escapedPrefix}-(\\d+)$`, 'i');

  const existingNormalized = new Set<string>();
  let maxNumber = 0;

  for (const raw of existingCodes) {
    if (!raw) continue;
    const trimmed = raw.trim().toUpperCase();
    if (!trimmed) continue;
    existingNormalized.add(trimmed);
    const match = pattern.exec(trimmed);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isSafeInteger(parsed) && parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }

  let candidateNumber = maxNumber + 1;
  let candidate = formatEmployeeCode(candidateNumber, cleanPrefix);
  while (existingNormalized.has(candidate)) {
    candidateNumber += 1;
    candidate = formatEmployeeCode(candidateNumber, cleanPrefix);
  }

  return candidate;
}
