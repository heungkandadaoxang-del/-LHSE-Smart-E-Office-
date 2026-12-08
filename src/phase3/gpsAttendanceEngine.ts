/**
 * LHSE Smart E-Office Enterprise — GPS Location Attendance & Geofencing Engine
 *
 * Pure, deterministic geospatial verification for GPS Clock-In / Clock-Out.
 * Primary anchor: LHSE Head Office (Vientiane Capital, Lao PDR)
 * Official DMS Coordinates: 17°58'02.29"N 102°36'56.93"E
 * Decimal Degrees: 17.967303° N, 102.615814° E
 */

export const LHSE_HQ_DMS_LABEL = `17°58'02.29"N 102°36'56.93"E`;
export const LHSE_HQ_LAT = Number((17 + 58 / 60 + 2.29 / 3600).toFixed(6)); // 17.967303
export const LHSE_HQ_LNG = Number((102 + 36 / 60 + 56.93 / 3600).toFixed(6)); // 102.615814
export const DEFAULT_GEOFENCE_RADIUS_METERS = 150;
export const DEFAULT_MAX_GPS_ACCURACY_METERS = 250;

const EARTH_RADIUS_METERS = 6_371_000;

export type GpsPunchType = 'CHECK_IN' | 'CHECK_OUT';
export type GpsGeofenceStatus = 'IN_GEOFENCE' | 'OUT_OF_RANGE' | 'LOW_ACCURACY';

export interface GpsGeofenceZoneRule {
  id: string;
  zoneCode: string;
  nameLo: string;
  nameEn: string;
  dmsLabel: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  strictGeofence: boolean;
  allowOutOfRangeWithReason: boolean;
}

export interface GpsGeofenceEvaluationInput {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  note?: string;
  zone: Pick<
    GpsGeofenceZoneRule,
    'latitude' | 'longitude' | 'radiusMeters' | 'maxAccuracyMeters' | 'strictGeofence' | 'allowOutOfRangeWithReason'
  >;
}

export interface GpsGeofenceEvaluationResult {
  valid: boolean;
  allowed: boolean;
  geofenceStatus: GpsGeofenceStatus;
  distanceMeters: number;
  radiusMeters: number;
  accuracyMeters: number | null;
  code:
    | 'OK_IN_GEOFENCE'
    | 'OK_OUT_OF_RANGE_WITH_REASON'
    | 'DENY_INVALID_COORDINATES'
    | 'DENY_OUT_OF_RANGE'
    | 'DENY_OUT_OF_RANGE_REASON_REQUIRED'
    | 'DENY_LOW_GPS_ACCURACY';
  messageLo: string;
  messageEn: string;
}

/**
 * Parses a single DMS coordinate token (e.g. `17°58'02.29"N` or `102°36'56.93"E`) to decimal degrees.
 */
export function parseSingleDms(dms: string): number | null {
  const cleaned = dms
    .trim()
    .replace(/[′’]/g, "'")
    .replace(/[″”]/g, '"')
    .toUpperCase();
  const match = cleaned.match(/^(\d{1,3})\s*°\s*(\d{1,2})\s*'\s*(\d{1,2}(?:\.\d+)?)\s*"?\s*([NSEW])$/);
  if (!match) return null;
  const deg = Number(match[1]);
  const min = Number(match[2]);
  const sec = Number(match[3]);
  const hemi = match[4];
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  if (min >= 60 || sec >= 60) return null;
  if ((hemi === 'N' || hemi === 'S') && deg > 90) return null;
  if ((hemi === 'E' || hemi === 'W') && deg > 180) return null;
  const sign = hemi === 'S' || hemi === 'W' ? -1 : 1;
  return Number((sign * (deg + min / 60 + sec / 3600)).toFixed(6));
}

/**
 * Parses a combined DMS string like `17°58'02.29"N 102°36'56.93"E` into `{ lat, lng }`.
 */
export function parseDmsPair(dmsPair: string): { lat: number; lng: number } | null {
  const cleaned = dmsPair
    .trim()
    .replace(/[′’]/g, "'")
    .replace(/[″”]/g, '"')
    .replace(/,/g, ' ')
    .toUpperCase();
  const tokens = cleaned.match(/\d{1,3}\s*°\s*\d{1,2}\s*'\s*\d{1,2}(?:\.\d+)?\s*"?\s*[NSEW]/g);
  if (!tokens || tokens.length !== 2) return null;
  const lat = parseSingleDms(tokens[0]);
  const lng = parseSingleDms(tokens[1]);
  if (lat === null || lng === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/**
 * Formats decimal degrees back to DMS notation (`17°58'02.29"N 102°36'56.93"E`).
 */
export function formatDecimalToDms(lat: number, lng: number): string {
  const fmt = (val: number, posHemi: string, negHemi: string): string => {
    const hemi = val >= 0 ? posHemi : negHemi;
    const abs = Math.abs(val);
    const deg = Math.floor(abs);
    const minFloat = (abs - deg) * 60;
    const min = Math.floor(minFloat);
    const sec = (minFloat - min) * 60;
    return `${deg}°${String(min).padStart(2, '0')}'${sec.toFixed(2).padStart(5, '0')}"${hemi}`;
  };
  return `${fmt(lat, 'N', 'S')} ${fmt(lng, 'E', 'W')}`;
}

export function isValidCoordinatePair(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Computes great-circle distance in meters using the Haversine formula (WGS-84 sphere).
 */
export function computeHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_RADIUS_METERS * c * 10) / 10;
}

/**
 * Evaluates whether a GPS clock-in/out punch falls within the configured office geofence.
 */
export function evaluateGpsGeofencePunch(
  input: GpsGeofenceEvaluationInput,
): GpsGeofenceEvaluationResult {
  const { latitude, longitude, zone } = input;
  const radiusMeters = Math.max(10, Math.min(10_000, Math.round(zone.radiusMeters || DEFAULT_GEOFENCE_RADIUS_METERS)));
  const maxAccuracy = Math.max(10, Math.round(zone.maxAccuracyMeters || DEFAULT_MAX_GPS_ACCURACY_METERS));
  const accuracyMeters =
    typeof input.accuracyMeters === 'number' && Number.isFinite(input.accuracyMeters) && input.accuracyMeters >= 0
      ? Math.round(input.accuracyMeters * 10) / 10
      : null;

  if (!isValidCoordinatePair(latitude, longitude) || !isValidCoordinatePair(zone.latitude, zone.longitude)) {
    return {
      valid: false,
      allowed: false,
      geofenceStatus: 'OUT_OF_RANGE',
      distanceMeters: 0,
      radiusMeters,
      accuracyMeters,
      code: 'DENY_INVALID_COORDINATES',
      messageLo: 'ພິກັດ GPS ບໍ່ຖືກຕ້ອງ — ກະລຸນາເປີດ Location Services ແລ້ວລອງໃໝ່.',
      messageEn: 'Invalid GPS coordinates — please enable Location Services and try again.',
    };
  }

  const distanceMeters = computeHaversineDistanceMeters(
    latitude,
    longitude,
    zone.latitude,
    zone.longitude,
  );

  if (accuracyMeters !== null && accuracyMeters > maxAccuracy) {
    return {
      valid: true,
      allowed: false,
      geofenceStatus: 'LOW_ACCURACY',
      distanceMeters,
      radiusMeters,
      accuracyMeters,
      code: 'DENY_LOW_GPS_ACCURACY',
      messageLo: `ສັນຍານ GPS ບໍ່ຊັດເຈນ (±${accuracyMeters}m > ເກນ ${maxAccuracy}m) — ກະລຸນາລໍຖ້າໃຫ້ GPS ຈັບສັນຍານແລ້ວລອງໃໝ່.`,
      messageEn: `GPS accuracy too low (±${accuracyMeters}m exceeds ${maxAccuracy}m limit). Please wait for a clearer GPS fix.`,
    };
  }

  if (distanceMeters <= radiusMeters) {
    return {
      valid: true,
      allowed: true,
      geofenceStatus: 'IN_GEOFENCE',
      distanceMeters,
      radiusMeters,
      accuracyMeters,
      code: 'OK_IN_GEOFENCE',
      messageLo: `ຢູ່ໃນຂອບເຂດຫ້ອງການ (${distanceMeters}m / ລັດສະໝີ ${radiusMeters}m)`,
      messageEn: `Inside office geofence (${distanceMeters}m / ${radiusMeters}m radius)`,
    };
  }

  const trimmedNote = (input.note ?? '').trim();
  if (!zone.strictGeofence || (zone.allowOutOfRangeWithReason && trimmedNote.length >= 10)) {
    return {
      valid: true,
      allowed: true,
      geofenceStatus: 'OUT_OF_RANGE',
      distanceMeters,
      radiusMeters,
      accuracyMeters,
      code: 'OK_OUT_OF_RANGE_WITH_REASON',
      messageLo: `ນອກຂອບເຂດຫ້ອງການ (${distanceMeters}m > ${radiusMeters}m) — ບັນທຶກພ້ອມເຫດຜົນພາກສະໜາມເພື່ອກວດສອບ`,
      messageEn: `Outside office geofence (${distanceMeters}m > ${radiusMeters}m) — recorded with field justification for HR review`,
    };
  }

  if (zone.allowOutOfRangeWithReason) {
    return {
      valid: true,
      allowed: false,
      geofenceStatus: 'OUT_OF_RANGE',
      distanceMeters,
      radiusMeters,
      accuracyMeters,
      code: 'DENY_OUT_OF_RANGE_REASON_REQUIRED',
      messageLo: `ທ່ານຢູ່ນອກຂອບເຂດຫ້ອງການ (${distanceMeters}m > ${radiusMeters}m) — ກະລຸນາລະບຸເຫດຜົນ (ຢ່າງໜ້ອຍ 10 ຕົວອັກສອນ) ຫຼື ເຂົ້າມາໃນຂອບເຂດ.`,
      messageEn: `Outside geofence (${distanceMeters}m > ${radiusMeters}m) — provide a reason (at least 10 characters) or move within the office zone.`,
    };
  }

  return {
    valid: true,
    allowed: false,
    geofenceStatus: 'OUT_OF_RANGE',
    distanceMeters,
    radiusMeters,
    accuracyMeters,
    code: 'DENY_OUT_OF_RANGE',
    messageLo: `ບໍ່ສາມາດລົງເວລາໄດ້: ທ່ານຢູ່ນອກຂອບເຂດຫ້ອງການ (${distanceMeters}m > ລັດສະໝີອະນຸຍາດ ${radiusMeters}m).`,
    messageEn: `Clock-in blocked: you are outside the authorized geofence (${distanceMeters}m > ${radiusMeters}m radius).`,
  };
}

/**
 * Merges attendance source labels without losing ZKTeco K50 provenance when GPS punches also exist.
 */
export function mergeAttendanceSourceSummary(
  existingSource: string | null | undefined,
  incomingSource: string,
): string {
  const existing = (existingSource ?? '').trim().toUpperCase();
  const incoming = incomingSource.trim().toUpperCase();
  if (!existing || existing === incoming) return incoming;
  const parts = new Set(existing.split('+').filter(Boolean));
  parts.add(incoming);
  return Array.from(parts).join('+').slice(0, 60);
}
