import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Circle,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crosshair,
  LogIn,
  LogOut,
  MapPin,
  Navigation,
  RefreshCw,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { EmployeeRecord } from '../../phase1/types';
import {
  evaluateGpsGeofencePunch,
  formatDecimalToDms,
  LHSE_HQ_DMS_LABEL,
  LHSE_HQ_LAT,
  LHSE_HQ_LNG,
  parseDmsPair,
} from '../../phase3/gpsAttendanceEngine';
import { GpsAttendancePunchRecord, GpsGeofenceZoneRecord } from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';
import { SectionCard, StatusText } from '../ui/EnterprisePrimitives';

interface GpsAttendancePanelProps {
  lang: Language;
  employees: EmployeeRecord[];
  zones: GpsGeofenceZoneRecord[];
  punches: GpsAttendancePunchRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

interface CapturedLocation {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  capturedAtIso: string;
  source: 'BROWSER_GPS' | 'MAP_PIN' | 'MANUAL_COORDS';
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

function formatVientianeDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Vientiane',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

function formatVientianeLiveClock(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Vientiane',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function OfficeGeofenceMap({
  lang,
  zone,
  userPosition,
  inGeofence,
  mapPickEnabled,
  onPickLocation,
}: {
  lang: Language;
  zone: GpsGeofenceZoneRecord;
  userPosition: CapturedLocation | null;
  inGeofence: boolean;
  mapPickEnabled: boolean;
  onPickLocation: (lat: number, lng: number) => void;
}) {
  const [officeMarkerRef, officeMarker] = useAdvancedMarkerRef();
  const [officeInfoOpen, setOfficeInfoOpen] = useState(false);

  const center = useMemo(
    () => ({ lat: zone.latitude, lng: zone.longitude }),
    [zone.latitude, zone.longitude],
  );

  if (!MAPS_API_KEY) {
    return (
      <div className="h-[340px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 flex flex-col items-center justify-center p-6 text-center space-y-2">
        <MapPin className="w-8 h-8 text-[#2879C5]" />
        <div className="text-sm font-semibold text-slate-900 dark:text-white">
          {lang === 'lo' ? zone.nameLo : zone.nameEn}
        </div>
        <div className="font-mono text-xs text-[#12365B] dark:text-sky-300">{zone.dmsLabel}</div>
        <div className="font-mono text-[11px] text-slate-500">
          {zone.latitude.toFixed(6)}, {zone.longitude.toFixed(6)} · Radius {zone.radiusMeters}m
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="gps-geofence-map"
      className="h-[340px] w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900"
    >
      <APIProvider
        apiKey={MAPS_API_KEY}
        libraries={['marker']}
        language={lang === 'lo' ? 'lo' : 'en'}
        region="LA"
      >
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={center}
          defaultZoom={17}
          gestureHandling="greedy"
          streetViewControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={(ev) => {
            if (!mapPickEnabled) return;
            const ll = ev.detail?.latLng;
            if (ll && Number.isFinite(ll.lat) && Number.isFinite(ll.lng)) {
              onPickLocation(Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6)));
            }
          }}
          className="w-full h-full"
        >
          <Circle
            center={center}
            radius={zone.radiusMeters}
            strokeColor="#12365B"
            strokeOpacity={0.9}
            strokeWeight={2}
            fillColor="#2879C5"
            fillOpacity={0.18}
          />
          <AdvancedMarker
            ref={officeMarkerRef}
            position={center}
            onClick={() => setOfficeInfoOpen(true)}
            title={`${lang === 'lo' ? zone.nameLo : zone.nameEn} (${zone.dmsLabel})`}
          >
            <Pin background="#12365B" borderColor="#0A223B" glyphColor="#FFFFFF" scale={1.15} />
          </AdvancedMarker>
          {officeInfoOpen && officeMarker && (
            <InfoWindow
              anchor={officeMarker}
              maxWidth={260}
              onCloseClick={() => setOfficeInfoOpen(false)}
            >
              <div className="text-xs text-slate-800 space-y-1 p-0.5">
                <div className="font-semibold text-[#12365B]">
                  {lang === 'lo' ? zone.nameLo : zone.nameEn}
                </div>
                <div className="font-mono text-[11px]">{zone.dmsLabel}</div>
                <div className="font-mono text-[11px] text-slate-600">
                  {zone.latitude.toFixed(6)}, {zone.longitude.toFixed(6)} · R={zone.radiusMeters}m
                </div>
              </div>
            </InfoWindow>
          )}
          {userPosition && (
            <AdvancedMarker
              position={{ lat: userPosition.lat, lng: userPosition.lng }}
              title={lang === 'lo' ? 'ຕຳແໜ່ງ GPS ປັດຈຸບັນຂອງທ່ານ' : 'Your Current GPS Position'}
            >
              <Pin
                background={inGeofence ? '#059669' : '#DC2626'}
                borderColor={inGeofence ? '#065F46' : '#991B1B'}
                glyphColor="#FFFFFF"
                scale={1.05}
              />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </APIProvider>
    </div>
  );
}

export function GpsAttendancePanel({
  lang,
  employees,
  zones,
  punches,
  api,
  onRefresh,
}: GpsAttendancePanelProps) {
  const defaultZone: GpsGeofenceZoneRecord = useMemo(
    () =>
      zones[0] ?? {
        id: 'default-vte-hq',
        organizationId: '',
        officeId: '',
        zoneCode: 'GPS-VTE-HQ',
        nameLo: 'ສຳນັກງານໃຫຍ່ ລັດວິສາຫະກິດ LHSE (ວຽງຈັນ)',
        nameEn: 'LHSE Head Office (Vientiane HQ)',
        dmsLabel: LHSE_HQ_DMS_LABEL,
        latitude: LHSE_HQ_LAT,
        longitude: LHSE_HQ_LNG,
        radiusMeters: 150,
        maxAccuracyMeters: 250,
        strictGeofence: true,
        allowOutOfRangeWithReason: true,
        status: 'ACTIVE',
      },
    [zones],
  );

  const [selectedZoneId, setSelectedZoneId] = useState<string>(defaultZone.id);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(employees[0]?.id ?? '');
  const [captured, setCaptured] = useState<CapturedLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [showFallbackPicker, setShowFallbackPicker] = useState(false);
  const [manualCoordInput, setManualCoordInput] = useState(LHSE_HQ_DMS_LABEL);
  const [manualCoordError, setManualCoordError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState<'CHECK_IN' | 'CHECK_OUT' | null>(null);
  const [liveClock, setLiveClock] = useState<string>(() => formatVientianeLiveClock(new Date()));

  // Zone settings modal
  const [showZoneModal, setShowZoneModal] = useState(false);
  const [zoneRadius, setZoneRadius] = useState(String(defaultZone.radiusMeters));
  const [zoneMaxAcc, setZoneMaxAcc] = useState(String(defaultZone.maxAccuracyMeters));
  const [zoneStrict, setZoneStrict] = useState(defaultZone.strictGeofence);
  const [zoneAllowReason, setZoneAllowReason] = useState(defaultZone.allowOutOfRangeWithReason);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveClock(formatVientianeLiveClock(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (zones.length > 0 && !zones.some((z) => z.id === selectedZoneId)) {
      setSelectedZoneId(zones[0].id);
    }
  }, [zones, selectedZoneId]);

  useEffect(() => {
    if (employees.length > 0 && !selectedEmployeeId) {
      setSelectedEmployeeId(employees[0].id);
    }
  }, [employees, selectedEmployeeId]);

  const activeZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) ?? defaultZone,
    [zones, selectedZoneId, defaultZone],
  );

  const empLookup = useMemo(() => {
    const dict: Record<string, EmployeeRecord> = {};
    for (const emp of employees) {
      dict[emp.id] = emp;
    }
    return dict;
  }, [employees]);

  const evaluation = useMemo(() => {
    if (!captured) return null;
    return evaluateGpsGeofencePunch({
      latitude: captured.lat,
      longitude: captured.lng,
      accuracyMeters: captured.accuracyMeters,
      note,
      zone: activeZone,
    });
  }, [captured, note, activeZone]);

  const applyFallbackLocation = (lat: number, lng: number, source: 'MAP_PIN' | 'MANUAL_COORDS') => {
    setGeoError(null);
    setManualCoordError(null);
    setCaptured({
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      accuracyMeters: 15,
      capturedAtIso: new Date().toISOString(),
      source,
    });
  };

  const handleApplyManualCoords = () => {
    setManualCoordError(null);
    const raw = manualCoordInput.trim();
    if (!raw) {
      setManualCoordError(
        lang === 'lo' ? 'ກະລຸນາປ້ອນພິກັດ DMS ຫຼື Lat, Lng.' : 'Please enter DMS or decimal Lat, Lng coordinates.',
      );
      return;
    }
    // 1. Try decimal pair e.g. "17.967303, 102.615814"
    const decMatch = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (decMatch) {
      const lat = Number(decMatch[1]);
      const lng = Number(decMatch[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        applyFallbackLocation(lat, lng, 'MANUAL_COORDS');
        return;
      }
    }
    // 2. Try DMS pair e.g. 17°58'02.29"N 102°36'56.93"E
    const parsed = parseDmsPair(raw);
    if (parsed) {
      applyFallbackLocation(parsed.lat, parsed.lng, 'MANUAL_COORDS');
      return;
    }
    setManualCoordError(
      lang === 'lo'
        ? 'ຮູບແບບພິກັດບໍ່ຖືກຕ້ອງ — ຕົວຢ່າງ: 17°58\'02.29"N 102°36\'56.93"E ຫຼື 17.967303, 102.615814'
        : 'Invalid coordinate format. Example: 17°58\'02.29"N 102°36\'56.93"E or 17.967303, 102.615814',
    );
  };

  const handleCaptureLocation = () => {
    setGeoError(null);
    if (!('geolocation' in navigator)) {
      setShowFallbackPicker(true);
      setGeoError(
        lang === 'lo'
          ? 'Browser ນີ້ບໍ່ຮອງຮັບ GPS Geolocation — ທ່ານສາມາດເລືອກຈຸດເທິງແຜນທີ່ ຫຼື ປ້ອນພິກັດດ້ານລຸ່ມແທນໄດ້.'
          : 'This browser does not support GPS Geolocation. Use the map pin or manual coordinates below.',
      );
      return;
    }
    setLocating(true);

    const onSuccess = (position: GeolocationPosition) => {
      setCaptured({
        lat: Number(position.coords.latitude.toFixed(6)),
        lng: Number(position.coords.longitude.toFixed(6)),
        accuracyMeters: Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy * 10) / 10
          : null,
        capturedAtIso: new Date().toISOString(),
        source: 'BROWSER_GPS',
      });
      setLocating(false);
    };

    const onFinalError = (err: GeolocationPositionError) => {
      setLocating(false);
      setShowFallbackPicker(true);
      if (err.code === err.PERMISSION_DENIED) {
        setGeoError(
          lang === 'lo'
            ? 'ບໍ່ໄດ້ຮັບອະນຸຍາດເຂົ້າເຖິງ GPS ຈາກ Browser/Preview Frame — ກົດໄອຄອນກະແຈຂ້າງ URL ເພື່ອ Allow Location ແລ້ວໂຫຼດໜ້າໃໝ່, ຫຼື ໃຊ້ປຸ່ມເລືອກພິກັດເທິງແຜນທີ່ດ້ານລຸ່ມ.'
            : 'Location permission denied by Browser or Preview Frame. Allow Location in browser settings and reload, or use the map/manual coordinate picker below.',
        );
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        setGeoError(
          lang === 'lo'
            ? 'ບໍ່ສາມາດຈັບສັນຍານ GPS ໄດ້ — ກະລຸນາເປີດ Location Services ຫຼື ເລືອກພິກັດເທິງແຜນທີ່ດ້ານລຸ່ມ.'
            : 'GPS position unavailable. Enable Location Services or pick your location on the map below.',
        );
      } else {
        setGeoError(
          lang === 'lo'
            ? 'ໝົດເວລາຄົ້ນຫາສັນຍານ GPS — ລອງກົດໃໝ່ ຫຼື ເລືອກພິກັດເທິງແຜນທີ່ດ້ານລຸ່ມ.'
            : 'GPS request timed out. Retry or pick your location on the map below.',
        );
      }
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (firstErr) => {
        if (firstErr.code === firstErr.PERMISSION_DENIED) {
          onFinalError(firstErr);
          return;
        }
        // Fallback retry using network/Wi-Fi positioning for desktops/laptops
        navigator.geolocation.getCurrentPosition(onSuccess, onFinalError, {
          enableHighAccuracy: false,
          timeout: 12000,
          maximumAge: 60000,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      },
    );
  };

  const handleSubmitPunch = async (punchType: 'CHECK_IN' | 'CHECK_OUT') => {
    if (!captured) {
      await alertError(
        lang === 'lo'
          ? 'ກະລຸນາກົດ "ດຶງພິກັດ GPS ປັດຈຸບັນ" ກ່ອນລົງເວລາ.'
          : 'Please capture your current GPS location first.',
        lang,
      );
      return;
    }
    setSubmitting(punchType);
    try {
      const res = await api.recordGpsPunch({
        employeeId: selectedEmployeeId || undefined,
        zoneId: zones.some((z) => z.id === activeZone.id) ? activeZone.id : undefined,
        punchType,
        latitude: captured.lat,
        longitude: captured.lng,
        accuracyMeters: captured.accuracyMeters,
        note: note.trim(),
      });
      setNote('');
      await onRefresh();
      const labelLo = punchType === 'CHECK_IN' ? 'ລົງເວລາເຂົ້າວຽກ (Check-In)' : 'ລົງເວລາອອກວຽກ (Check-Out)';
      const labelEn = punchType === 'CHECK_IN' ? 'GPS Check-In' : 'GPS Check-Out';
      await alertSuccess(
        `${labelLo} ສຳເລັດ · ໄລຍະ ${res.punch.distanceMeters}m (${res.punch.geofenceStatus})`,
        `${labelEn} recorded · Distance ${res.punch.distanceMeters}m (${res.punch.geofenceStatus})`,
        lang,
      );
    } catch (err) {
      await alertError(
        err instanceof Error ? err.message : 'Unable to submit GPS attendance punch',
        lang,
      );
    } finally {
      setSubmitting(null);
    }
  };

  const handleOpenZoneSettings = () => {
    setZoneRadius(String(activeZone.radiusMeters));
    setZoneMaxAcc(String(activeZone.maxAccuracyMeters));
    setZoneStrict(activeZone.strictGeofence);
    setZoneAllowReason(activeZone.allowOutOfRangeWithReason);
    setShowZoneModal(true);
  };

  const handleSaveZoneSettings = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.updateGpsZone(activeZone.id, {
        radiusMeters: Math.max(20, Math.min(5000, Number(zoneRadius) || 150)),
        maxAccuracyMeters: Math.max(20, Math.min(2000, Number(zoneMaxAcc) || 250)),
        strictGeofence: zoneStrict,
        allowOutOfRangeWithReason: zoneAllowReason,
      });
      setShowZoneModal(false);
      await onRefresh();
      await alertSuccess('ບັນທຶກການຕັ້ງຄ່າຂອບເຂດ GPS ສຳເລັດ', 'GPS geofence settings updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update GPS zone', lang);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Interactive Google Map & Official Anchor Details */}
        <div className="xl:col-span-7">
          <SectionCard
            title={
              lang === 'lo'
                ? 'ແຜນທີ່ຂອບເຂດ GPS Location (LHSE Geofence)'
                : 'GPS Location Geofence Map'
            }
            subtitle={
              lang === 'lo'
                ? `ພິກັດສູນກາງຫ້ອງການ: ${activeZone.dmsLabel} (${activeZone.latitude.toFixed(6)}, ${activeZone.longitude.toFixed(6)}) · ລັດສະໝີ ${activeZone.radiusMeters} ແມັດ`
                : `Office Anchor: ${activeZone.dmsLabel} (${activeZone.latitude.toFixed(6)}, ${activeZone.longitude.toFixed(6)}) · Radius ${activeZone.radiusMeters}m`
            }
            action={
              zones.some((z) => z.id === activeZone.id) ? (
                <button
                  type="button"
                  onClick={handleOpenZoneSettings}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ຕັ້ງຄ່າຂອບເຂດ GPS' : 'Geofence Settings'}</span>
                </button>
              ) : undefined
            }
          >
            <div className="space-y-3">
              <OfficeGeofenceMap
                lang={lang}
                zone={activeZone}
                userPosition={captured}
                inGeofence={evaluation?.geofenceStatus === 'IN_GEOFENCE'}
                mapPickEnabled={showFallbackPicker}
                onPickLocation={(lat, lng) => applyFallbackLocation(lat, lng, 'MAP_PIN')}
              />
              {showFallbackPicker && (
                <div className="text-[11px] text-[#12365B] dark:text-sky-300 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/60 rounded-lg px-3 py-2 flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {lang === 'lo'
                      ? 'ໂໝດປັກໝຸດແຜນທີ່ເປີດຢູ່: ທ່ານສາມາດຄລິກເທິງແຜນທີ່ເພື່ອກຳນົດຕຳແໜ່ງຂອງທ່ານໄດ້ທັນທີ.'
                      : 'Map Pin mode active: Click anywhere on the map above to place your location marker.'}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-[11px] text-slate-500">
                    {lang === 'lo' ? 'ພິກັດອ້າງອີງ (DMS)' : 'Anchor (DMS)'}
                  </div>
                  <div className="font-mono font-semibold text-[#12365B] dark:text-sky-300 mt-0.5">
                    {activeZone.dmsLabel}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-[11px] text-slate-500">
                    {lang === 'lo' ? 'ພິກັດທົດສະນິຍົມ (Lat, Lng)' : 'Decimal Coordinates'}
                  </div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {activeZone.latitude.toFixed(6)}, {activeZone.longitude.toFixed(6)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-[11px] text-slate-500">
                    {lang === 'lo' ? 'ລັດສະໝີອະນຸຍາດ / ເວລາລາວ' : 'Allowed Radius / Local Time'}
                  </div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 flex items-center justify-between gap-2">
                    <span>{activeZone.radiusMeters} m</span>
                    <span className="inline-flex items-center gap-1 text-[#2879C5] dark:text-sky-400">
                      <Clock className="w-3 h-3" />
                      {liveClock}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Right: GPS Clock-In / Clock-Out Control Console */}
        <div className="xl:col-span-5">
          <SectionCard
            title={
              lang === 'lo'
                ? 'ລົງເວລາເຂົ້າ-ອອກວຽກດ້ວຍ GPS'
                : 'GPS Location Clock-In / Clock-Out'
            }
            subtitle={
              lang === 'lo'
                ? 'ກວດສອບໄລຍະຫ່າງຈາກຈຸດຫ້ອງການອັດຕະໂນມັດ (Haversine Server Verification)'
                : 'Server-verified Haversine distance against official LHSE HQ coordinates'
            }
          >
            <div className="space-y-4 text-xs">
              {employees.length > 0 && (
                <div>
                  <label htmlFor="gps-employee-select" className="block mb-1 font-medium text-slate-700 dark:text-slate-300">
                    {lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}
                  </label>
                  <select
                    id="gps-employee-select"
                    value={selectedEmployeeId}
                    onChange={(e) => setSelectedEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.employeeCode} — {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Step 1: Capture Current GPS */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Navigation className="w-4 h-4 text-[#2879C5]" />
                    <span>{lang === 'lo' ? 'ຂັ້ນຕອນ 1: ດຶງພິກັດ GPS ປັດຈຸບັນ' : 'Step 1: Capture Live GPS'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCaptureLocation}
                    disabled={locating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#12365B] hover:bg-[#0D2744] disabled:opacity-60 text-white font-medium whitespace-nowrap"
                  >
                    {locating ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Crosshair className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {locating
                        ? lang === 'lo'
                          ? 'ກຳລັງດຶງພິກັດ...'
                          : 'Locating...'
                        : lang === 'lo'
                          ? 'ດຶງພິກັດ GPS ປັດຈຸບັນ'
                          : 'Get Current GPS'}
                    </span>
                  </button>
                </div>

                {geoError && (
                  <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{geoError}</span>
                    </div>
                  </div>
                )}

                {/* Map Pin / Manual Coordinate Fallback Panel */}
                <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowFallbackPicker((prev) => !prev)}
                      className="text-[11px] font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>
                        {showFallbackPicker
                          ? lang === 'lo'
                            ? 'ເຊື່ອງຕົວເລືອກປັກໝຸດ / ປ້ອນພິກັດດ້ວຍຕົນເອງ'
                            : 'Hide Map Pin / Manual Coordinate Fallback'
                          : lang === 'lo'
                            ? 'Browser ບໍ່ອະນຸຍາດ GPS? ປັກໝຸດເທິງແຜນທີ່ / ປ້ອນພິກັດແທນ'
                            : 'GPS blocked? Pick on Map or enter coordinates'}
                      </span>
                    </button>
                  </div>

                  {showFallbackPicker && (
                    <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            applyFallbackLocation(activeZone.latitude, activeZone.longitude, 'MAP_PIN')
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'lo'
                              ? `ໃຊ້ພິກັດຫ້ອງການ LHSE (${activeZone.dmsLabel})`
                              : `Use LHSE HQ Pin (${activeZone.dmsLabel})`}
                          </span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={lang === 'lo' ? 'ປ້ອນພິກັດ GPS (DMS ຫຼື Lat, Lng)' : 'Manual GPS coordinates'}
                          value={manualCoordInput}
                          onChange={(e) => setManualCoordInput(e.target.value)}
                          placeholder={LHSE_HQ_DMS_LABEL}
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={handleApplyManualCoords}
                          className="px-3 py-1.5 rounded-lg border border-[#12365B] text-[#12365B] dark:border-sky-400 dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-medium whitespace-nowrap"
                        >
                          {lang === 'lo' ? 'ຢືນຢັນພິກັດ' : 'Set Coords'}
                        </button>
                      </div>
                      {manualCoordError && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{manualCoordError}</p>
                      )}
                      <p className="text-[11px] text-slate-500">
                        {lang === 'lo'
                          ? 'ຫຼື ຄລິກໂດຍກົງເທິງແຜນທີ່ Google Maps ດ້ານຊ້າຍເພື່ອປັກໝຸດຕຳແໜ່ງ.'
                          : 'Or click directly on the Google Map on the left to drop your location pin.'}
                      </p>
                    </div>
                  )}
                </div>

                {captured && evaluation ? (
                  <div
                    data-testid="gps-evaluation-card"
                    className={`p-3 rounded-lg border space-y-1.5 ${
                      evaluation.geofenceStatus === 'IN_GEOFENCE'
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/80 dark:bg-emerald-950/30'
                        : 'border-amber-200 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          evaluation.geofenceStatus === 'IN_GEOFENCE'
                            ? 'text-emerald-800 dark:text-emerald-300'
                            : 'text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {evaluation.geofenceStatus === 'IN_GEOFENCE' ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <AlertTriangle className="w-4 h-4" />
                        )}
                        <span>
                          {evaluation.geofenceStatus === 'IN_GEOFENCE'
                            ? lang === 'lo'
                              ? 'ຢູ່ໃນຂອບເຂດຫ້ອງການ (IN_GEOFENCE)'
                              : 'Inside Geofence (IN_GEOFENCE)'
                            : lang === 'lo'
                              ? 'ນອກຂອບເຂດຫ້ອງການ (OUT_OF_RANGE)'
                              : 'Outside Geofence (OUT_OF_RANGE)'}
                        </span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {evaluation.distanceMeters} m
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      GPS: {captured.lat.toFixed(6)}, {captured.lng.toFixed(6)} ({formatDecimalToDms(captured.lat, captured.lng)})
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {captured.source === 'BROWSER_GPS'
                        ? 'Live GPS'
                        : captured.source === 'MAP_PIN'
                          ? 'Map Pin'
                          : 'Manual Coords'}
                      {' · '}
                      {captured.accuracyMeters !== null ? `Accuracy ±${captured.accuracyMeters}m · ` : ''}
                      {lang === 'lo' ? evaluation.messageLo : evaluation.messageEn}
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      {lang === 'lo'
                        ? 'ກົດປຸ່ມ "ດຶງພິກັດ GPS ປັດຈຸບັນ" ເພື່ອຢືນຢັນຕຳແໜ່ງຂອງທ່ານກ່ອນລົງເວລາ (ຫຼື ເລືອກປັກໝຸດເທິງແຜນທີ່ຖ້າ Browser ບລັອກ GPS).'
                        : 'Click "Get Current GPS" to verify your position before punching in or out (or pick on map if GPS is blocked).'}
                    </span>
                  </div>
                )}
              </div>

              {/* Optional / Out-of-Range Field Note */}
              <div>
                <label htmlFor="gps-punch-note" className="block mb-1 font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'lo'
                    ? 'ໝາຍເຫດ / ເຫດຜົນພາກສະໜາມ (ບັງຄັບ >= 10 ຕົວອັກສອນ ຖ້ານອກຂອບເຂດ)'
                    : 'Note / Field Justification (required >= 10 chars if outside geofence)'}
                </label>
                <input
                  id="gps-punch-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    lang === 'lo'
                      ? 'ຕົວຢ່າງ: ເຂົ້າວຽກປົກກະຕິ ຫຼື ໄປປະຊຸມພາກສະໜາມ...'
                      : 'e.g. Regular office check-in or client site visit...'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>

              {/* Step 2: Check-In / Check-Out Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={!captured || submitting !== null || (evaluation !== null && !evaluation.allowed)}
                  onClick={() => handleSubmitPunch('CHECK_IN')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs shadow-xs transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {submitting === 'CHECK_IN'
                      ? lang === 'lo'
                        ? 'ກຳລັງບັນທຶກ...'
                        : 'Recording...'
                      : lang === 'lo'
                        ? 'ລົງເວລາເຂົ້າວຽກ (Check-In)'
                        : 'GPS Check-In'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!captured || submitting !== null || (evaluation !== null && !evaluation.allowed)}
                  onClick={() => handleSubmitPunch('CHECK_OUT')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#12365B] hover:bg-[#0D2744] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs shadow-xs transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>
                    {submitting === 'CHECK_OUT'
                      ? lang === 'lo'
                        ? 'ກຳລັງບັນທຶກ...'
                        : 'Recording...'
                      : lang === 'lo'
                        ? 'ລົງເວລາອອກວຽກ (Check-Out)'
                        : 'GPS Check-Out'}
                  </span>
                </button>
              </div>
            </div>
          </SectionCard>
        </div>
      </div>

      {/* GPS Punch History Table */}
      <SectionCard
        title={
          lang === 'lo'
            ? `ປະຫວັດການລົງເວລາດ້ວຍ GPS (${punches.length})`
            : `GPS Location Attendance History (${punches.length})`
        }
        subtitle={
          lang === 'lo'
            ? 'ບັນທຶກພິກັດ GPS, ໄລຍະຫ່າງຈາກສຳນັກງານ ແລະ ຊິ້ງເຂົ້າຕາຕະລາງ Daily Attendance ອັດຕະໂນມັດ'
            : 'Immutable GPS punch audit log synced automatically into Daily Attendance Ledger'
        }
        noPadding
      >
        {punches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {lang === 'lo'
              ? 'ຍັງບໍ່ມີປະຫວັດການລົງເວລາດ້ວຍ GPS — ກົດ "ດຶງພິກັດ GPS ປັດຈຸບັນ" ແລ້ວກົດ Check-In ເພື່ອເລີ່ມຕົ້ນ.'
              : 'No GPS attendance punches recorded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ເວລາ (ລາວ)' : 'Timestamp (Vientiane)'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ປະເພດ' : 'Punch'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພິກັດ GPS' : 'Coordinates'}</th>
                  <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ໄລຍະຫ່າງ' : 'Distance'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຂອບເຂດ' : 'Geofence'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ໝາຍເຫດ' : 'Note'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {punches.map((p) => {
                  const emp = empLookup[p.employeeId];
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 text-xs">
                      <td className="px-4 py-3 font-mono whitespace-nowrap">
                        {formatVientianeDateTime(p.punchedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : p.employeeId}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {emp?.employeeCode ?? '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusText status={p.punchType} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {p.latitude.toFixed(6)}, {p.longitude.toFixed(6)}
                        {p.accuracyMeters !== null ? ` (±${p.accuracyMeters}m)` : ''}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold">
                        {p.distanceMeters} m / {p.geofenceRadiusMeters} m
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusText status={p.geofenceStatus} />
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-[220px] truncate">
                        {p.note || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Geofence Settings Modal (HR / MD) */}
      {showZoneModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowZoneModal(false)}
        >
          <form
            onSubmit={handleSaveZoneSettings}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">
                {lang === 'lo' ? 'ຕັ້ງຄ່າຂອບເຂດ GPS Geofence' : 'Configure GPS Geofence Policy'}
              </h2>
              <button type="button" aria-label="Close" onClick={() => setShowZoneModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 font-mono text-[11px] space-y-0.5">
              <div className="font-semibold text-[#12365B] dark:text-sky-300">{activeZone.zoneCode}</div>
              <div>{activeZone.dmsLabel}</div>
              <div className="text-slate-500">
                {activeZone.latitude.toFixed(6)}, {activeZone.longitude.toFixed(6)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-1 font-medium">
                  {lang === 'lo' ? 'ລັດສະໝີອະນຸຍາດ (ແມັດ) *' : 'Allowed Radius (meters) *'}
                </label>
                <input
                  type="number"
                  min={20}
                  max={5000}
                  required
                  value={zoneRadius}
                  onChange={(e) => setZoneRadius(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block mb-1 font-medium">
                  {lang === 'lo' ? 'ຄວາມຊັດເຈນ GPS ສູງສຸດ (m)' : 'Max Accuracy (meters)'}
                </label>
                <input
                  type="number"
                  min={20}
                  max={2000}
                  required
                  value={zoneMaxAcc}
                  onChange={(e) => setZoneMaxAcc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={zoneStrict}
                onChange={(e) => setZoneStrict(e.target.checked)}
              />
              <span>
                {lang === 'lo'
                  ? 'ບັງຄັບກວດສອບຂອບເຂດ Geofence (Strict Geofence)'
                  : 'Enforce Strict Geofence'}
              </span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={zoneAllowReason}
                onChange={(e) => setZoneAllowReason(e.target.checked)}
              />
              <span>
                {lang === 'lo'
                  ? 'ອະນຸຍາດລົງເວລານອກຂອບເຂດ ເມື່ອລະບຸເຫດຜົນພາກສະໜາມ'
                  : 'Allow out-of-range punch with mandatory justification'}
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowZoneModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium"
              >
                {lang === 'lo' ? 'ບັນທຶກ' : 'Save Policy'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
