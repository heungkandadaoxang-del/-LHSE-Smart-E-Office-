import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHaversineDistanceMeters,
  DEFAULT_GEOFENCE_RADIUS_METERS,
  evaluateGpsGeofencePunch,
  formatDecimalToDms,
  LHSE_HQ_DMS_LABEL,
  LHSE_HQ_LAT,
  LHSE_HQ_LNG,
  mergeAttendanceSourceSummary,
  parseDmsPair,
} from './gpsAttendanceEngine.ts';

test('GPS-01: parses LHSE HQ DMS coordinates 17°58\'02.29"N 102°36\'56.93"E accurately', () => {
  const parsed = parseDmsPair(LHSE_HQ_DMS_LABEL);
  assert.ok(parsed, 'Expected valid DMS pair');
  assert.equal(parsed.lat, 17.967303);
  assert.equal(parsed.lng, 102.615814);
  assert.equal(LHSE_HQ_LAT, 17.967303);
  assert.equal(LHSE_HQ_LNG, 102.615814);

  const formatted = formatDecimalToDms(LHSE_HQ_LAT, LHSE_HQ_LNG);
  assert.ok(formatted.startsWith(`17°58'02.29"N`), `Unexpected formatted DMS: ${formatted}`);
  assert.ok(formatted.includes(`102°36'56.93"E`), `Unexpected formatted DMS: ${formatted}`);
});

test('GPS-02: Haversine distance returns 0m at anchor and accurate meters nearby', () => {
  const zero = computeHaversineDistanceMeters(LHSE_HQ_LAT, LHSE_HQ_LNG, LHSE_HQ_LAT, LHSE_HQ_LNG);
  assert.equal(zero, 0);

  // ~0.0005 deg north is ~55.6 meters
  const nearby = computeHaversineDistanceMeters(LHSE_HQ_LAT, LHSE_HQ_LNG, LHSE_HQ_LAT + 0.0005, LHSE_HQ_LNG);
  assert.ok(nearby > 50 && nearby < 62, `Expected ~55.6m, got ${nearby}m`);

  // ~0.01 deg north is ~1,111 meters
  const far = computeHaversineDistanceMeters(LHSE_HQ_LAT, LHSE_HQ_LNG, LHSE_HQ_LAT + 0.01, LHSE_HQ_LNG);
  assert.ok(far > 1050 && far < 1170, `Expected ~1111m, got ${far}m`);
});

test('GPS-03: allows check-in inside 150m geofence and blocks outside strict geofence', () => {
  const strictZone = {
    latitude: LHSE_HQ_LAT,
    longitude: LHSE_HQ_LNG,
    radiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
    maxAccuracyMeters: 250,
    strictGeofence: true,
    allowOutOfRangeWithReason: false,
  };

  const inside = evaluateGpsGeofencePunch({
    latitude: LHSE_HQ_LAT + 0.0003, // ~33m
    longitude: LHSE_HQ_LNG,
    accuracyMeters: 12,
    zone: strictZone,
  });
  assert.equal(inside.allowed, true);
  assert.equal(inside.geofenceStatus, 'IN_GEOFENCE');
  assert.equal(inside.code, 'OK_IN_GEOFENCE');
  assert.ok(inside.distanceMeters < 40);

  const outside = evaluateGpsGeofencePunch({
    latitude: LHSE_HQ_LAT + 0.005, // ~556m
    longitude: LHSE_HQ_LNG,
    accuracyMeters: 15,
    zone: strictZone,
  });
  assert.equal(outside.allowed, false);
  assert.equal(outside.geofenceStatus, 'OUT_OF_RANGE');
  assert.equal(outside.code, 'DENY_OUT_OF_RANGE');
  assert.ok(outside.distanceMeters > 500);
});

test('GPS-04: out-of-range with field reason policy requires >= 10 char justification', () => {
  const fieldReasonZone = {
    latitude: LHSE_HQ_LAT,
    longitude: LHSE_HQ_LNG,
    radiusMeters: 150,
    maxAccuracyMeters: 250,
    strictGeofence: true,
    allowOutOfRangeWithReason: true,
  };

  const blockedWithoutReason = evaluateGpsGeofencePunch({
    latitude: LHSE_HQ_LAT + 0.004,
    longitude: LHSE_HQ_LNG,
    accuracyMeters: 20,
    note: 'short',
    zone: fieldReasonZone,
  });
  assert.equal(blockedWithoutReason.allowed, false);
  assert.equal(blockedWithoutReason.code, 'DENY_OUT_OF_RANGE_REASON_REQUIRED');

  const allowedWithReason = evaluateGpsGeofencePunch({
    latitude: LHSE_HQ_LAT + 0.004,
    longitude: LHSE_HQ_LNG,
    accuracyMeters: 20,
    note: 'ປະຊຸມພາກສະໜາມກັບລູກຄ້າໂຄງການໄຟຟ້າ',
    zone: fieldReasonZone,
  });
  assert.equal(allowedWithReason.allowed, true);
  assert.equal(allowedWithReason.geofenceStatus, 'OUT_OF_RANGE');
  assert.equal(allowedWithReason.code, 'OK_OUT_OF_RANGE_WITH_REASON');
});

test('GPS-05: rejects invalid coordinates and low GPS accuracy, and merges source summary safely', () => {
  const zone = {
    latitude: LHSE_HQ_LAT,
    longitude: LHSE_HQ_LNG,
    radiusMeters: 150,
    maxAccuracyMeters: 250,
    strictGeofence: true,
    allowOutOfRangeWithReason: true,
  };

  const badCoords = evaluateGpsGeofencePunch({
    latitude: 95,
    longitude: 102.6,
    accuracyMeters: 10,
    zone,
  });
  assert.equal(badCoords.valid, false);
  assert.equal(badCoords.allowed, false);
  assert.equal(badCoords.code, 'DENY_INVALID_COORDINATES');

  const poorAccuracy = evaluateGpsGeofencePunch({
    latitude: LHSE_HQ_LAT,
    longitude: LHSE_HQ_LNG,
    accuracyMeters: 600,
    zone,
  });
  assert.equal(poorAccuracy.allowed, false);
  assert.equal(poorAccuracy.geofenceStatus, 'LOW_ACCURACY');
  assert.equal(poorAccuracy.code, 'DENY_LOW_GPS_ACCURACY');

  assert.equal(mergeAttendanceSourceSummary('ZKTECO', 'GPS_LOCATION'), 'ZKTECO+GPS_LOCATION');
  assert.equal(mergeAttendanceSourceSummary('GPS_LOCATION', 'GPS_LOCATION'), 'GPS_LOCATION');
  assert.equal(mergeAttendanceSourceSummary(null, 'GPS_LOCATION'), 'GPS_LOCATION');
});
