/**
 * LHSE Smart E-Office V3.0 — Attendance & ZKTeco K50 Office-Local Integration Engine
 *
 * Key requirements (Sections 15 & 16):
 * - Timezone-accurate calculations strictly in `Asia/Vientiane` (UTC+07:00, no DST).
 * - Full support for standard daytime AND overnight shifts (e.g. 22:00 -> 06:00 next day).
 * - Deduplication of raw punch events by deterministic `sourceEventUid` (deviceCode + pin + timestamp + punchType).
 * - Immutable raw event logs; manual corrections flow through auditable `attendance_adjustments` with mandatory reason.
 * - ZKTeco K50 office-local agent payload normalization & CSV batch parsing for both `VTE-HQ` and `HSA-OFFICE`.
 * - Honest connectivity status: real physical ZKTeco K50 LAN hardware is reported `BLOCKED` unless a live agent heartbeat is confirmed.
 */

export const VIENTIANE_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Vientiane = UTC+07:00 (fixed)

export interface ShiftRuleInput {
  startTime: string; // HH:mm in Asia/Vientiane
  endTime: string; // HH:mm in Asia/Vientiane
  isOvernight: boolean;
  breakMinutes: number;
  graceLateMinutes: number;
  graceEarlyLeaveMinutes: number;
  standardWorkMinutes: number;
}

export interface RawPunchEventInput {
  deviceCode: string;
  deviceUserPin: string;
  punchTimestampIso: string; // ISO-8601 with offset or Z
  punchType?: 'CHECK_IN' | 'CHECK_OUT' | 'BREAK_OUT' | 'BREAK_IN' | 'OT_IN' | 'OT_OUT';
  verifyMethod?: 'FINGERPRINT' | 'FACE' | 'CARD' | 'PIN' | 'WEB_PORTAL';
  sourceEventUid?: string;
}

export interface NormalizedPunchEvent {
  sourceEventUid: string;
  deviceCode: string;
  deviceUserPin: string;
  punchTimestampIso: string;
  punchMs: number;
  vientianeDate: string; // YYYY-MM-DD in Asia/Vientiane
  vientianeTime: string; // HH:mm
  punchType: 'CHECK_IN' | 'CHECK_OUT' | 'BREAK_OUT' | 'BREAK_IN' | 'OT_IN' | 'OT_OUT';
  verifyMethod: 'FINGERPRINT' | 'FACE' | 'CARD' | 'PIN' | 'WEB_PORTAL';
}

export interface DailyAttendanceComputation {
  workDate: string;
  firstCheckInAt: string | null;
  lastCheckOutAt: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  attendanceState:
    | 'PRESENT'
    | 'LATE'
    | 'EARLY_LEAVE'
    | 'MISSING_CHECKOUT'
    | 'ABSENT'
    | 'ON_LEAVE'
    | 'HOLIDAY'
    | 'BUSINESS_TRIP';
}

export function toVientianeParts(dateInput: Date | string): { date: string; time: string; minutesOfDay: number } {
  const utcMs = typeof dateInput === 'string' ? Date.parse(dateInput) : dateInput.getTime();
  if (!Number.isFinite(utcMs)) {
    throw new Error(`Invalid timestamp: ${String(dateInput)}`);
  }
  const local = new Date(utcMs + VIENTIANE_OFFSET_MS);
  const yyyy = local.getUTCFullYear();
  const mm = String(local.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(local.getUTCDate()).padStart(2, '0');
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const min = String(local.getUTCMinutes()).padStart(2, '0');
  return {
    date: `${yyyy}-${mm}-${dd}`,
    time: `${hh}:${min}`,
    minutesOfDay: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

export function vientianeLocalToUtcMs(workDate: string, hhmm: string, addDays = 0): number {
  const [y, m, d] = workDate.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const localUtcEpoch = Date.UTC(y, m - 1, d + addDays, h, min, 0, 0);
  return localUtcEpoch - VIENTIANE_OFFSET_MS;
}

export function buildSourceEventUid(
  deviceCode: string,
  deviceUserPin: string,
  punchTimestampIso: string,
  punchType: string,
): string {
  const ms = Date.parse(punchTimestampIso);
  const normalizedTs = Number.isFinite(ms) ? Math.floor(ms / 1000) : punchTimestampIso.trim();
  return `${deviceCode.trim().toUpperCase()}::${deviceUserPin.trim()}::${normalizedTs}::${punchType.trim().toUpperCase()}`;
}

/**
 * Normalizes and deduplicates ZKTeco K50 / agent / synthetic punch logs.
 */
export function normalizeAndDeduplicatePunches(
  inputs: RawPunchEventInput[],
  existingSourceUids: Set<string> = new Set(),
): {
  uniqueEvents: NormalizedPunchEvent[];
  duplicateCount: number;
  invalidRows: Array<{ index: number; reason: string }>;
} {
  const seen = new Set<string>(existingSourceUids);
  const uniqueEvents: NormalizedPunchEvent[] = [];
  const invalidRows: Array<{ index: number; reason: string }> = [];
  let duplicateCount = 0;

  for (let i = 0; i < inputs.length; i++) {
    const raw = inputs[i];
    if (!raw.deviceCode?.trim() || !raw.deviceUserPin?.trim() || !raw.punchTimestampIso?.trim()) {
      invalidRows.push({ index: i, reason: 'Missing deviceCode, deviceUserPin, or punchTimestampIso' });
      continue;
    }
    const punchMs = Date.parse(raw.punchTimestampIso);
    if (!Number.isFinite(punchMs)) {
      invalidRows.push({ index: i, reason: `Invalid punch timestamp: ${raw.punchTimestampIso}` });
      continue;
    }
    const punchType = raw.punchType ?? 'CHECK_IN';
    const verifyMethod = raw.verifyMethod ?? 'FINGERPRINT';
    const uid =
      raw.sourceEventUid?.trim() ||
      buildSourceEventUid(raw.deviceCode, raw.deviceUserPin, new Date(punchMs).toISOString(), punchType);

    if (seen.has(uid)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(uid);

    const vt = toVientianeParts(new Date(punchMs));
    uniqueEvents.push({
      sourceEventUid: uid,
      deviceCode: raw.deviceCode.trim().toUpperCase(),
      deviceUserPin: raw.deviceUserPin.trim(),
      punchTimestampIso: new Date(punchMs).toISOString(),
      punchMs,
      vientianeDate: vt.date,
      vientianeTime: vt.time,
      punchType,
      verifyMethod,
    });
  }

  uniqueEvents.sort((a, b) => a.punchMs - b.punchMs);
  return { uniqueEvents, duplicateCount, invalidRows };
}

/**
 * Parses CSV/TSV attendance logs exported from ZKTeco K50 USB or office collector agent.
 * Expected columns: device_code,pin,timestamp_iso,punch_type,verify_method
 */
export function parseZktecoBatchText(csvText: string, defaultDeviceCode: string): RawPunchEventInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const result: RawPunchEventInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /pin|timestamp|device/i.test(line)) continue; // skip header row
    const cols = line.includes('\t') ? line.split('\t') : line.split(',');
    const trimmed = cols.map((c) => c.trim().replace(/^"|"$/g, ''));
    if (trimmed.length >= 3) {
      // Support both (device_code, pin, timestamp, punch_type?, verify_method?) and (pin, timestamp, punch_type?)
      const looksLikeIso = (val: string) => /^\d{4}-\d{2}-\d{2}/.test(val);
      if (looksLikeIso(trimmed[1])) {
        result.push({
          deviceCode: defaultDeviceCode,
          deviceUserPin: trimmed[0],
          punchTimestampIso: trimmed[1].includes('T') ? trimmed[1] : `${trimmed[1].replace(' ', 'T')}+07:00`,
          punchType: (trimmed[2]?.toUpperCase() as RawPunchEventInput['punchType']) || 'CHECK_IN',
          verifyMethod: (trimmed[3]?.toUpperCase() as RawPunchEventInput['verifyMethod']) || 'FINGERPRINT',
        });
      } else {
        result.push({
          deviceCode: trimmed[0] || defaultDeviceCode,
          deviceUserPin: trimmed[1],
          punchTimestampIso: trimmed[2].includes('T') ? trimmed[2] : `${trimmed[2].replace(' ', 'T')}+07:00`,
          punchType: (trimmed[3]?.toUpperCase() as RawPunchEventInput['punchType']) || 'CHECK_IN',
          verifyMethod: (trimmed[4]?.toUpperCase() as RawPunchEventInput['verifyMethod']) || 'FINGERPRINT',
        });
      }
    }
  }
  return result;
}

/**
 * Computes daily attendance metrics (worked, late, early leave, overtime, status) in `Asia/Vientiane`,
 * handling standard shifts AND overnight shifts spanning midnight cleanly.
 */
export function computeDailyAttendance(params: {
  workDate: string; // YYYY-MM-DD (shift start date in Asia/Vientiane)
  shift: ShiftRuleInput;
  punchTimestampsIso: string[];
  isHoliday?: boolean;
  isOnApprovedLeave?: boolean;
  isOnBusinessTrip?: boolean;
}): DailyAttendanceComputation {
  const { workDate, shift, isHoliday, isOnApprovedLeave, isOnBusinessTrip } = params;

  const shiftStartMs = vientianeLocalToUtcMs(workDate, shift.startTime, 0);
  const shiftEndMs = vientianeLocalToUtcMs(workDate, shift.endTime, shift.isOvernight ? 1 : 0);

  // Valid punch window for this shift: 4 hours before shift start through 8 hours after shift end
  const windowStartMs = shiftStartMs - 4 * 60 * 60 * 1000;
  const windowEndMs = shiftEndMs + 8 * 60 * 60 * 1000;

  const validPunches = params.punchTimestampsIso
    .map((ts) => Date.parse(ts))
    .filter((ms) => Number.isFinite(ms) && ms >= windowStartMs && ms <= windowEndMs)
    .sort((a, b) => a - b);

  if (validPunches.length === 0) {
    const state = isHoliday
      ? 'HOLIDAY'
      : isOnApprovedLeave
        ? 'ON_LEAVE'
        : isOnBusinessTrip
          ? 'BUSINESS_TRIP'
          : 'ABSENT';
    return {
      workDate,
      firstCheckInAt: null,
      lastCheckOutAt: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      attendanceState: state,
    };
  }

  const firstInMs = validPunches[0];
  const lastOutMs = validPunches.length >= 2 ? validPunches[validPunches.length - 1] : null;

  const lateRawMinutes = Math.max(0, Math.round((firstInMs - shiftStartMs) / 60_000));
  const lateMinutes = lateRawMinutes > shift.graceLateMinutes ? lateRawMinutes : 0;

  if (lastOutMs === null || lastOutMs - firstInMs < 60_000) {
    return {
      workDate,
      firstCheckInAt: new Date(firstInMs).toISOString(),
      lastCheckOutAt: null,
      workedMinutes: 0,
      lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      attendanceState: 'MISSING_CHECKOUT',
    };
  }

  const grossMinutes = Math.max(0, Math.round((lastOutMs - firstInMs) / 60_000));
  const appliedBreak = grossMinutes > shift.breakMinutes + 120 ? shift.breakMinutes : 0;
  const workedMinutes = Math.max(0, grossMinutes - appliedBreak);

  const earlyRawMinutes = Math.max(0, Math.round((shiftEndMs - lastOutMs) / 60_000));
  const earlyLeaveMinutes = earlyRawMinutes > shift.graceEarlyLeaveMinutes ? earlyRawMinutes : 0;

  const overtimeMinutes = Math.max(0, workedMinutes - shift.standardWorkMinutes);

  let attendanceState: DailyAttendanceComputation['attendanceState'] = 'PRESENT';
  if (lateMinutes > 0) {
    attendanceState = 'LATE';
  } else if (earlyLeaveMinutes > 0) {
    attendanceState = 'EARLY_LEAVE';
  }

  return {
    workDate,
    firstCheckInAt: new Date(firstInMs).toISOString(),
    lastCheckOutAt: new Date(lastOutMs).toISOString(),
    workedMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    overtimeMinutes,
    attendanceState,
  };
}

/**
 * Validates manual attendance adjustment requests (requires a clear auditable reason >= 5 chars).
 */
export function validateAttendanceAdjustmentInput(params: {
  adjustedState: string;
  reason: string;
  adjustedCheckInAt?: string | null;
  adjustedCheckOutAt?: string | null;
}): { valid: boolean; error?: string } {
  if (!params.reason || params.reason.trim().length < 5) {
    return { valid: false, error: 'A clear audit reason (minimum 5 characters) is mandatory for attendance adjustments.' };
  }
  if (params.adjustedCheckInAt && params.adjustedCheckOutAt) {
    const inMs = Date.parse(params.adjustedCheckInAt);
    const outMs = Date.parse(params.adjustedCheckOutAt);
    if (!Number.isFinite(inMs) || !Number.isFinite(outMs) || outMs <= inMs) {
      return { valid: false, error: 'Adjusted check-out time must be strictly after check-in time.' };
    }
  }
  return { valid: true };
}
