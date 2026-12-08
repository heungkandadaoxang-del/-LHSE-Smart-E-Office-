-- Rollback 0009: Drop GPS attendance tables (only if rollback is explicitly authorized)
DROP TABLE IF EXISTS gps_attendance_punches;
DROP TABLE IF EXISTS gps_geofence_zones;
