import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Clock,
  Edit3,
  Fingerprint,
  Link2,
  MapPin,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../../phase1/types';
import {
  AttendanceDailyRecord,
  AttendanceDeviceMappingRecord,
  AttendanceDeviceRecord,
  AttendanceImportBatchRecord,
  GpsAttendancePunchRecord,
  GpsGeofenceZoneRecord,
  HolidayCalendarRecord,
  ShiftAssignmentRecord,
  ShiftDefinitionRecord,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import { GpsAttendancePanel } from './GpsAttendancePanel';

export type AttendanceSubTab = 'attendance' | 'gps' | 'shifts' | 'holidays';

interface HrmAttendancePageProps {
  lang: Language;
  initialTab?: AttendanceSubTab;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  employees: EmployeeRecord[];
  api: EnterpriseApi;
}

function formatVientianeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Vientiane',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function HrmAttendancePage({
  lang,
  initialTab = 'attendance',
  offices,
  employees,
  api,
}: HrmAttendancePageProps) {
  const [activeTab, setActiveTab] = useState<AttendanceSubTab>(initialTab);
  const [devices, setDevices] = useState<AttendanceDeviceRecord[]>([]);
  const [mappings, setMappings] = useState<AttendanceDeviceMappingRecord[]>([]);
  const [batches, setBatches] = useState<AttendanceImportBatchRecord[]>([]);
  const [daily, setDaily] = useState<AttendanceDailyRecord[]>([]);
  const [shifts, setShifts] = useState<ShiftDefinitionRecord[]>([]);
  const [assignments, setAssignments] = useState<ShiftAssignmentRecord[]>([]);
  const [holidays, setHolidays] = useState<HolidayCalendarRecord[]>([]);
  const [gpsZones, setGpsZones] = useState<GpsGeofenceZoneRecord[]>([]);
  const [gpsPunches, setGpsPunches] = useState<GpsAttendancePunchRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [devOfficeId, setDevOfficeId] = useState(offices[0]?.id ?? '');
  const [devCode, setDevCode] = useState('');
  const [devName, setDevName] = useState('');
  const [devSerial, setDevSerial] = useState('');
  const [devIp, setDevIp] = useState('192.168.1.201');
  const [devPort, setDevPort] = useState('4370');

  const [showMapModal, setShowMapModal] = useState(false);
  const [mapDeviceId, setMapDeviceId] = useState('');
  const [mapEmployeeId, setMapEmployeeId] = useState(employees[0]?.id ?? '');
  const [mapPin, setMapPin] = useState('');
  const [mapCard, setMapCard] = useState('');

  const [showImportModal, setShowImportModal] = useState(false);
  const [impOfficeId, setImpOfficeId] = useState(offices[0]?.id ?? '');
  const [impDeviceId, setImpDeviceId] = useState('');
  const [impSource, setImpSource] = useState<'CSV_UPLOAD' | 'SYNTHETIC_TEST'>('CSV_UPLOAD');
  const [impCsv, setImpCsv] = useState(
    'device_user_pin,punch_time,punch_type,verify_mode\n1001,2026-11-30 07:56:00,IN,FINGERPRINT\n1001,2026-11-30 17:04:00,OUT,FINGERPRINT',
  );

  const [showShiftModal, setShowShiftModal] = useState(false);
  const [shCode, setShCode] = useState('');
  const [shNameLo, setShNameLo] = useState('');
  const [shNameEn, setShNameEn] = useState('');
  const [shStart, setShStart] = useState('08:00');
  const [shEnd, setShEnd] = useState('17:00');
  const [shOvernight, setShOvernight] = useState(false);
  const [shBreak, setShBreak] = useState('60');
  const [shGrace, setShGrace] = useState('10');

  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [holDate, setHolDate] = useState('');
  const [holNameLo, setHolNameLo] = useState('');
  const [holNameEn, setHolNameEn] = useState('');
  const [holPaid, setHolPaid] = useState(true);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const shiftMap = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        api.listAttendanceDevices(),
        api.listDeviceMappings(),
        api.listAttendanceBatches(),
        api.listDailyAttendance(),
        api.listShifts(),
        api.listShiftAssignments(),
        api.listHolidays(),
        api.listGpsZones(),
        api.listGpsPunches(),
      ]);
      if (results[0].status === 'fulfilled') setDevices(results[0].value);
      if (results[1].status === 'fulfilled') setMappings(results[1].value);
      if (results[2].status === 'fulfilled') setBatches(results[2].value);
      if (results[3].status === 'fulfilled') setDaily(results[3].value);
      if (results[4].status === 'fulfilled') setShifts(results[4].value);
      if (results[5].status === 'fulfilled') setAssignments(results[5].value);
      if (results[6].status === 'fulfilled') setHolidays(results[6].value);
      if (results[7].status === 'fulfilled') setGpsZones(results[7].value);
      if (results[8].status === 'fulfilled') setGpsPunches(results[8].value);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRegisterDevice = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createAttendanceDevice({
        officeId: devOfficeId || offices[0]?.id,
        deviceCode: devCode.trim().toUpperCase(),
        deviceName: devName.trim(),
        model: 'ZKTeco K50',
        serialNumber: devSerial.trim(),
        lanIpAddress: devIp.trim(),
        lanPort: Number(devPort) || 4370,
        agentEndpointUrl: '',
        syncMode: 'LOCAL_AGENT_PUSH',
      });
      setShowDeviceModal(false);
      setDevCode('');
      setDevName('');
      setDevSerial('');
      await load();
      await alertSuccess('ລົງທະບຽນເຄື່ອງ ZKTeco K50 ສຳເລັດ', 'ZKTeco K50 device registered', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to register device', lang);
    }
  };

  const handleMapEmployee = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.upsertDeviceMapping({
        deviceId: mapDeviceId || devices[0]?.id,
        employeeId: mapEmployeeId || employees[0]?.id,
        deviceUserPin: mapPin.trim(),
        cardNumber: mapCard.trim(),
      });
      setShowMapModal(false);
      setMapPin('');
      setMapCard('');
      await load();
      await alertSuccess('ຜູກລະຫັດ PIN ພະນັກງານກັບ ZKTeco ສຳເລັດ', 'Employee ZKTeco PIN mapping saved', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save mapping', lang);
    }
  };

  const handleImportBatch = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const batch = await api.importAttendanceBatch({
        officeId: impOfficeId || offices[0]?.id,
        deviceId: impDeviceId || devices[0]?.id || null,
        sourceType: impSource,
        csvText: impCsv,
      });
      setShowImportModal(false);
      await load();
      await alertSuccess(
        `ນຳເຂົ້າສຳເລັດ: ${batch.importedRows} ໃໝ່ · ${batch.duplicateRows} ຊ້ຳ (Dedup)`,
        `Imported ${batch.importedRows} new punches (${batch.duplicateRows} duplicates skipped)`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Attendance import failed', lang);
    }
  };

  const handleAdjustDaily = async (rec: AttendanceDailyRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ປັບປຸງບັນທຶກການລົງເວລາ (${rec.workDate})?`,
      titleEn: `Adjust Daily Attendance (${rec.workDate})?`,
      textLo: 'ລະບຸເຫດຜົນການປັບປຸງ (ບັງຄັບ) — ລະບົບຈະບັນທຶກ Audit Trail ແລະ ປ່ຽນສະຖານະເປັນ PRESENT.',
      textEn: 'Provide a mandatory reason to adjust this attendance record to PRESENT with full audit trail.',
      confirmLo: 'ຢືນຢັນປັບປຸງ',
      confirmEn: 'Approve Adjustment',
      requireReason: true,
      onConfirm: async (reason) => {
        await api.adjustDailyAttendance(rec.id, {
          adjustedState: 'PRESENT',
          reason: reason ?? 'Supervisor verified attendance',
        });
        await load();
      },
    });
  };

  const handleCreateShift = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createShift({
        officeId: null,
        departmentId: null,
        code: shCode.trim().toUpperCase(),
        nameLo: shNameLo.trim(),
        nameEn: shNameEn.trim() || shNameLo.trim(),
        startTime: shStart,
        endTime: shEnd,
        isOvernight: shOvernight,
        breakMinutes: Number(shBreak) || 60,
        graceLateMinutes: Number(shGrace) || 10,
        graceEarlyLeaveMinutes: 5,
        standardWorkMinutes: 480,
      });
      setShowShiftModal(false);
      setShCode('');
      setShNameLo('');
      setShNameEn('');
      await load();
      await alertSuccess('ເພີ່ມກະເຮັດວຽກສຳເລັດ', 'Work shift created', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create shift', lang);
    }
  };

  const handleCreateHoliday = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createHoliday({
        officeId: null,
        holidayDate: holDate,
        nameLo: holNameLo.trim(),
        nameEn: holNameEn.trim() || holNameLo.trim(),
        isPaidHoliday: holPaid,
        isNational: true,
      });
      setShowHolidayModal(false);
      setHolDate('');
      setHolNameLo('');
      setHolNameEn('');
      await load();
      await alertSuccess('ເພີ່ມວັນພັກລັດຖະການສຳເລັດ', 'Holiday added to calendar', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to add holiday', lang);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · ການລົງເວລາ, ZKTeco K50, ກະເຮັດວຽກ & ວັນພັກ' : 'GROUP 02 · ATTENDANCE, ZKTECO K50, SHIFTS & HOLIDAYS'}
        title={lang === 'lo' ? 'ລະບົບການລົງເວລາ, ເຄື່ອງສະແກນ ZKTeco K50 & ຕາຕະລາງກະ' : 'Attendance, ZKTeco K50 Sync & Shift Schedules'}
        description={
          lang === 'lo'
            ? 'ຮອງຮັບເວລາ Asia/Vientiane (UTC+07:00), ລົງເວລາດ້ວຍ GPS Location (17°58\'02.29"N 102°36\'56.93"E), ກະກາງຄືນ (Overnight Shift ຫົງສາ), ການນຳເຂົ້າ ZKTeco K50 ແບບປ້ອງກັນຂໍ້ມູນຊ້ຳ ແລະ Audit Trail.'
            : 'Asia/Vientiane attendance computation with GPS Location Geofencing (17°58\'02.29"N 102°36\'56.93"E), overnight shift support, ZKTeco K50 sync with deterministic deduplication, and audited manual adjustments.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('gps')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ລົງເວລາດ້ວຍ GPS' : 'GPS Clock-In'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDevOfficeId(offices[0]?.id ?? '');
                setShowDeviceModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເພີ່ມເຄື່ອງ ZKTeco' : 'Add ZKTeco'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMapDeviceId(devices[0]?.id ?? '');
                setMapEmployeeId(employees[0]?.id ?? '');
                setShowMapModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຜູກ PIN ພະນັກງານ' : 'Map Employee PIN'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setImpOfficeId(offices[0]?.id ?? '');
                setImpDeviceId(devices[0]?.id ?? '');
                setShowImportModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ນຳເຂົ້າ ZKTeco Batch' : 'Import ZKTeco Batch'}</span>
            </button>
          </div>
        }
        footer={
          <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'gps', icon: MapPin, lo: `ລົງເວລາດ້ວຍ GPS (${gpsPunches.length})`, en: `GPS Check-In/Out (${gpsPunches.length})` },
                { id: 'attendance', icon: Fingerprint, lo: `ລົງເວລາ & ZKTeco (${daily.length})`, en: `Attendance & ZKTeco (${daily.length})` },
                { id: 'shifts', icon: Clock, lo: `ຕາຕະລາງກະ (${shifts.length})`, en: `Shifts (${shifts.length})` },
                { id: 'holidays', icon: CalendarDays, lo: `ປະຕິທິນວັນພັກ (${holidays.length})`, en: `Holidays (${holidays.length})` },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? tab.lo : tab.en}</span>
                </button>
              );
            })}
          </div>
        }
      />

      {activeTab === 'gps' && (
        <GpsAttendancePanel
          lang={lang}
          employees={employees}
          zones={gpsZones}
          punches={gpsPunches}
          api={api}
          onRefresh={load}
        />
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-6">
          {/* ZKTeco K50 Devices & Import Batches */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard
              title={lang === 'lo' ? 'ເຄື່ອງສະແກນນິ້ວມື ZKTeco K50 (VTE-HQ & HSA-OFFICE)' : 'Registered ZKTeco K50 Terminals'}
              subtitle={lang === 'lo' ? 'ສະຖານະ BLOCKED ຈົນກວ່າຈະເຊື່ອມຕໍ່ Local LAN Sync Agent ຕົວຈິງ' : 'Honest connectivity status — BLOCKED until Local LAN Sync Agent pushes live heartbeat'}
            >
              {devices.length === 0 ? (
                <div className="text-xs text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີເຄື່ອງ ZKTeco ລົງທະບຽນ' : 'No ZKTeco devices registered.'}</div>
              ) : (
                <div className="space-y-2.5">
                  {devices.map((dev) => (
                    <div
                      key={dev.id}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          <span className="font-mono text-[#2879C5] mr-1.5">{dev.deviceCode}</span>
                          {dev.deviceName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {dev.model} · {dev.lanIpAddress}:{dev.lanPort} · {officeMap.get(dev.officeId)?.code ?? '—'} · {dev.syncMode}
                        </div>
                        {dev.lastError && <div className="text-[11px] text-amber-700 dark:text-amber-400">{dev.lastError}</div>}
                      </div>
                      <StatusText status={dev.connectivityStatus} />
                    </div>
                  ))}
                </div>
              )}
              {mappings.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div className="font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    {lang === 'lo' ? `ການຜູກ PIN ພະນັກງານ (${mappings.length})` : `Employee Device PIN Mappings (${mappings.length})`}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mappings.map((m) => (
                      <span
                        key={m.id}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono text-[11px] bg-white dark:bg-slate-900"
                      >
                        PIN {m.deviceUserPin} → {empMap.get(m.employeeId)?.employeeCode ?? m.employeeId.slice(0, 8)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title={lang === 'lo' ? 'ປະຫວັດການນຳເຂົ້າຂໍ້ມູນລົງເວລາ (Import Batches)' : 'Attendance Import Batches (Deduplicated)'}
            >
              {batches.length === 0 ? (
                <div className="text-xs text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີປະຫວັດການນຳເຂົ້າ' : 'No import batches recorded yet.'}</div>
              ) : (
                <div className="space-y-2">
                  {batches.slice(0, 6).map((b) => (
                    <div
                      key={b.id}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">{b.batchCode}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {b.sourceType} · New: {b.importedRows} · Dup: {b.duplicateRows} · Unmapped: {b.unmappedRows}
                        </div>
                      </div>
                      <StatusText status={b.status} />
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>

          {/* Daily Attendance Table */}
          <SectionCard
            title={lang === 'lo' ? 'ບັນທຶກການລົງເວລາປະຈຳວັນ (Daily Attendance Ledger)' : 'Daily Attendance Records'}
            noPadding
          >
            {loading ? (
              <div className="p-6 text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
            ) : daily.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {lang === 'lo' ? 'ຍັງບໍ່ມີບັນທຶກການລົງເວລາ' : 'No daily attendance records yet.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ' : 'Date'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ເຂົ້າ / ອອກ' : 'Check-In / Out'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຊົ່ວໂມງ / ຊ້າ / OT' : 'Worked / Late / OT'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'State'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ປັບປຸງ' : 'Adjust'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {daily.map((rec) => {
                      const emp = empMap.get(rec.employeeId);
                      return (
                        <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{rec.workDate}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : rec.employeeId}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">{rec.sourceSummary}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                            {formatVientianeTime(rec.firstCheckInAt)} → {formatVientianeTime(rec.lastCheckOutAt)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            {(rec.workedMinutes / 60).toFixed(1)}h · L:{rec.lateMinutes}m · OT:{rec.overtimeMinutes}m
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <StatusText status={rec.attendanceState} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleAdjustDaily(rec)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>{lang === 'lo' ? 'ປັບປຸງ' : 'Adjust'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 2: Shifts */}
      {activeTab === 'shifts' && (
        <SectionCard
          title={lang === 'lo' ? 'ຕາຕະລາງກະເຮັດວຽກ (Shift Definitions & Overnight Support)' : 'Work Shift Schedules'}
          action={
            <button
              type="button"
              onClick={() => setShowShiftModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເພີ່ມກະເຮັດວຽກ' : 'Add Shift'}</span>
            </button>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {shifts.map((sh) => (
              <div key={sh.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#2879C5]">{sh.code}</span>
                  <StatusText status={sh.isOvernight ? 'OVERNIGHT' : 'DAY_SHIFT'} />
                </div>
                <div className="font-semibold text-sm text-slate-900 dark:text-white">
                  {lang === 'lo' ? sh.nameLo : sh.nameEn}
                </div>
                <div className="font-mono text-xs text-slate-600 dark:text-slate-300">
                  {sh.startTime} – {sh.endTime} · Break {sh.breakMinutes}m · Grace {sh.graceLateMinutes}m
                </div>
              </div>
            ))}
          </div>
          {assignments.length > 0 && (
            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {lang === 'lo' ? `ການມອບໝາຍກະພະນັກງານ (${assignments.length})` : `Active Shift Assignments (${assignments.length})`}
              </div>
              <div className="space-y-1.5 text-xs font-mono">
                {assignments.map((sa) => (
                  <div key={sa.id} className="flex justify-between p-2 rounded border border-slate-200/80 dark:border-slate-800">
                    <span>{empMap.get(sa.employeeId)?.employeeCode ?? sa.employeeId}</span>
                    <span>{shiftMap.get(sa.shiftId)?.code ?? sa.shiftId}</span>
                    <span className="text-slate-500">{sa.effectiveFrom} ({sa.workDaysMask})</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 3: Holiday Calendar */}
      {activeTab === 'holidays' && (
        <SectionCard
          title={lang === 'lo' ? 'ປະຕິທິນວັນພັກລັດຖະການ (Lao PDR & LHSE Holidays)' : 'Holiday Calendar'}
          action={
            <button
              type="button"
              onClick={() => setShowHolidayModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເພີ່ມວັນພັກ' : 'Add Holiday'}</span>
            </button>
          }
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ' : 'Date'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ວັນພັກ' : 'Holiday Name'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ປະເພດ' : 'Type'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {holidays.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400 whitespace-nowrap">
                      {h.holidayDate}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{lang === 'lo' ? h.nameLo : h.nameEn}</div>
                      <div className="text-xs text-slate-500">{lang === 'lo' ? h.nameEn : h.nameLo}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {h.isPaidHoliday ? 'PAID_HOLIDAY' : 'UNPAID'} · {h.isNational ? 'NATIONAL' : 'OFFICE'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Register ZKTeco Device Modal */}
      {showDeviceModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowDeviceModal(false)}>
          <form onSubmit={handleRegisterDevice} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ລົງທະບຽນເຄື່ອງ ZKTeco K50' : 'Register ZKTeco K50'}</h2>
              <button type="button" onClick={() => setShowDeviceModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ຫ້ອງການ *' : 'Office *'}</label>
              <select value={devOfficeId} onChange={(e) => setDevOfficeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {offices.map((o) => <option key={o.id} value={o.id}>{o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Device Code *</label>
                <input required value={devCode} onChange={(e) => setDevCode(e.target.value)} placeholder="ZK-VTE-02" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Serial Number</label>
                <input value={devSerial} onChange={(e) => setDevSerial(e.target.value)} placeholder="K50-SN-..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">Device Name *</label>
              <input required value={devName} onChange={(e) => setDevName(e.target.value)} placeholder="Vientiane HQ Reception K50" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">LAN IP *</label>
                <input required value={devIp} onChange={(e) => setDevIp(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">TCP Port *</label>
                <input required type="number" value={devPort} onChange={(e) => setDevPort(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowDeviceModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ບັນທຶກ' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Map Employee PIN Modal */}
      {showMapModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowMapModal(false)}>
          <form onSubmit={handleMapEmployee} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ຜູກລະຫັດ PIN ພະນັກງານກັບ ZKTeco' : 'Map Employee to ZKTeco PIN'}</h2>
              <button type="button" onClick={() => setShowMapModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Device *</label>
              <select value={mapDeviceId} onChange={(e) => setMapDeviceId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {devices.map((d) => <option key={d.id} value={d.id}>{d.deviceCode} — {d.deviceName}</option>)}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">Employee *</label>
              <select value={mapEmployeeId} onChange={(e) => setMapEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.employeeCode} — {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">ZKTeco User PIN *</label>
                <input required value={mapPin} onChange={(e) => setMapPin(e.target.value)} placeholder="1001" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">RFID Card (Optional)</label>
                <input value={mapCard} onChange={(e) => setMapCard(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowMapModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ບັນທຶກ' : 'Save Mapping'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Import ZKTeco CSV Batch Modal */}
      {showImportModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowImportModal(false)}>
          <form onSubmit={handleImportBatch} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ນຳເຂົ້າຂໍ້ມູນ ZKTeco K50 (CSV Batch)' : 'Import ZKTeco K50 Attendance Batch'}</h2>
              <button type="button" onClick={() => setShowImportModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Office *</label>
                <select value={impOfficeId} onChange={(e) => setImpOfficeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {offices.map((o) => <option key={o.id} value={o.id}>{o.code}</option>)}
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Source Type</label>
                <select value={impSource} onChange={(e) => setImpSource(e.target.value as 'CSV_UPLOAD' | 'SYNTHETIC_TEST')} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="CSV_UPLOAD">CSV_UPLOAD</option>
                  <option value="SYNTHETIC_TEST">SYNTHETIC_TEST</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">CSV Payload (device_user_pin,punch_time,punch_type,verify_mode)</label>
              <textarea required rows={6} value={impCsv} onChange={(e) => setImpCsv(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowImportModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ນຳເຂົ້າ & ຄຳນວນ' : 'Import & Compute'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Shift Modal */}
      {showShiftModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowShiftModal(false)}>
          <form onSubmit={handleCreateShift} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ເພີ່ມກະເຮັດວຽກ' : 'Create Work Shift'}</h2>
              <button type="button" onClick={() => setShowShiftModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Code *</label>
                <input required value={shCode} onChange={(e) => setShCode(e.target.value)} placeholder="HSA-NIGHT" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={shOvernight} onChange={(e) => setShOvernight(e.target.checked)} />
                  <span>Overnight Shift</span>
                </label>
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ຊື່ກະ (ລາວ) *' : 'Name (Lao) *'}</label>
              <input required value={shNameLo} onChange={(e) => setShNameLo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Start Time *</label>
                <input required type="time" value={shStart} onChange={(e) => setShStart(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">End Time *</label>
                <input required type="time" value={shEnd} onChange={(e) => setShEnd(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowShiftModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ບັນທຶກ' : 'Save Shift'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Holiday Modal */}
      {showHolidayModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowHolidayModal(false)}>
          <form onSubmit={handleCreateHoliday} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ເພີ່ມວັນພັກລັດຖະການ' : 'Add Holiday'}</h2>
              <button type="button" onClick={() => setShowHolidayModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Date *</label>
              <input required type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ຊື່ວັນພັກ (ລາວ) *' : 'Holiday Name (Lao) *'}</label>
              <input required value={holNameLo} onChange={(e) => setHolNameLo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ຊື່ວັນພັກ (ອັງກິດ)' : 'Holiday Name (English)'}</label>
              <input value={holNameEn} onChange={(e) => setHolNameEn(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={holPaid} onChange={(e) => setHolPaid(e.target.checked)} />
              <span>{lang === 'lo' ? 'ວັນພັກໄດ້ຮັບຄ່າຈ້າງ (Paid Holiday)' : 'Paid Holiday'}</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowHolidayModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ບັນທຶກ' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
