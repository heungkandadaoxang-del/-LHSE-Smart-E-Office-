-- Migration 0009: Non-destructive GPS Location Attendance & Geofencing Tables
-- Official LHSE HQ Anchor: 17°58'02.29"N 102°36'56.93"E (17.967303, 102.615814)

CREATE TABLE IF NOT EXISTS gps_geofence_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  zone_code VARCHAR(40) NOT NULL UNIQUE,
  name_lo TEXT NOT NULL,
  name_en TEXT NOT NULL,
  dms_label VARCHAR(64) NOT NULL,
  latitude NUMERIC(10, 6) NOT NULL,
  longitude NUMERIC(10, 6) NOT NULL,
  radius_meters INTEGER NOT NULL DEFAULT 150,
  max_accuracy_meters INTEGER NOT NULL DEFAULT 250,
  strict_geofence BOOLEAN NOT NULL DEFAULT TRUE,
  allow_out_of_range_with_reason BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID,
  updated_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_gps_geofence_zones_org_office
  ON gps_geofence_zones (organization_id, office_id, status);

CREATE TABLE IF NOT EXISTS gps_attendance_punches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  office_id UUID NOT NULL REFERENCES offices(id),
  department_id UUID NOT NULL REFERENCES departments(id),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  zone_id UUID REFERENCES gps_geofence_zones(id),
  daily_record_id UUID REFERENCES attendance_daily_records(id),
  raw_event_id UUID REFERENCES attendance_raw_events(id),
  work_date VARCHAR(20) NOT NULL,
  punch_type VARCHAR(20) NOT NULL DEFAULT 'CHECK_IN',
  punched_at TIMESTAMPTZ NOT NULL,
  latitude NUMERIC(10, 6) NOT NULL,
  longitude NUMERIC(10, 6) NOT NULL,
  accuracy_meters NUMERIC(8, 1),
  anchor_latitude NUMERIC(10, 6) NOT NULL,
  anchor_longitude NUMERIC(10, 6) NOT NULL,
  geofence_radius_meters INTEGER NOT NULL DEFAULT 150,
  distance_meters NUMERIC(10, 1) NOT NULL,
  geofence_status VARCHAR(30) NOT NULL DEFAULT 'IN_GEOFENCE',
  note TEXT NOT NULL DEFAULT '',
  device_user_agent TEXT NOT NULL DEFAULT '',
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  created_by UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'RECORDED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gps_attendance_punches_emp_date
  ON gps_attendance_punches (organization_id, employee_id, work_date);

CREATE INDEX IF NOT EXISTS idx_gps_attendance_punches_punched_at
  ON gps_attendance_punches (organization_id, punched_at);
