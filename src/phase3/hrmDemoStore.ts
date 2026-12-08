import {
  AttendanceDailyRecord,
  AttendanceDeviceMappingRecord,
  AttendanceDeviceRecord,
  AttendanceImportBatchRecord,
  AuditCheckpointRecord,
  BusinessTripRequestRecord,
  EmployeeImportBatchDetail,
  EmployeeImportBatchRecord,
  EmployeeImportCommitResult,
  EmployeeImportStagingRowRecord,
  EmployeePrivateProfileRecord,
  EmploymentContractRecord,
  GpsAttendancePunchRecord,
  GpsGeofenceZoneRecord,
  GpsPunchSubmissionInput,
  HolidayCalendarRecord,
  HrmDashboardPayload,
  HrmReportCode,
  HrmReportResponse,
  LeaveBalanceRecord,
  LeavePolicyRecord,
  LeaveRequestRecord,
  LeaveTypeRecord,
  OvertimeRecordEntry,
  OvertimeRequestRecord,
  PayrollAdjustmentRecord,
  PayrollItemRecord,
  PayrollPeriodRecord,
  PayrollRunRecord,
  PayrollRunStatus,
  PerformanceCycleRecord,
  PerformanceEvaluationRecord,
  PositionRecord,
  SalaryStructureRecord,
  SecurityStatusSnapshot,
  ShiftAssignmentRecord,
  ShiftDefinitionRecord,
  TrainingProgramRecord,
  TrainingRecordEntry,
  WelfareRequestRecord,
} from './types';
import { demoStore } from '../phase1/demoStore';
import { calculateEmployeePayslip, aggregatePayrollRunTotals, formatCentsToDecimal, parseDecimalToCents } from './payrollEngine';
import { parseZktecoBatchText, normalizeAndDeduplicatePunches, toVientianeParts } from './attendanceEngine';
import {
  DEFAULT_GEOFENCE_RADIUS_METERS,
  DEFAULT_MAX_GPS_ACCURACY_METERS,
  evaluateGpsGeofencePunch,
  formatDecimalToDms,
  LHSE_HQ_DMS_LABEL,
  LHSE_HQ_LAT,
  LHSE_HQ_LNG,
  mergeAttendanceSourceSummary,
} from './gpsAttendanceEngine';
import { calculateLeaveDays, detectLeaveOverlap, reconcileOvertimeWithAttendance } from './leaveAndOtEngine';

/**
 * Isolated In-Memory Demo Mode Store for Phase 3 HRM, Attendance, ZKTeco & Payroll.
 * Strictly active ONLY in Demo Preview Mode (`mode === 'demo'`). Never touches Cloud SQL.
 */

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const NOW = new Date().toISOString();
const TODAY = toVientianeParts(new Date()).date;

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

let gpsZonesState: GpsGeofenceZoneRecord[] = [
  {
    id: 'gps-zone-vte-hq',
    organizationId: ORG_ID,
    officeId: '00000000-0000-4000-8000-000000000101',
    zoneCode: 'GPS-VTE-HQ',
    nameLo: 'ສຳນັກງານໃຫຍ່ ລັດວິສາຫະກິດ LHSE (ວຽງຈັນ)',
    nameEn: 'LHSE Head Office (Vientiane HQ)',
    dmsLabel: LHSE_HQ_DMS_LABEL,
    latitude: LHSE_HQ_LAT,
    longitude: LHSE_HQ_LNG,
    radiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
    maxAccuracyMeters: DEFAULT_MAX_GPS_ACCURACY_METERS,
    strictGeofence: true,
    allowOutOfRangeWithReason: true,
    status: 'ACTIVE',
  },
];

let gpsPunchesState: GpsAttendancePunchRecord[] = [];

let positionsState: PositionRecord[] = [
  {
    id: 'pos-01',
    organizationId: ORG_ID,
    officeId: '00000000-0000-4000-8000-000000000101',
    departmentId: '00000000-0000-4000-8000-000000000201',
    code: 'POS-MD',
    titleLo: 'ຜູ້ອຳນວຍການໃຫຍ່',
    titleEn: 'Managing Director',
    gradeLevel: 'E1',
    reportsToPositionId: null,
    headcountBudget: 1,
    description: 'Executive governance and corporate leadership',
    status: 'ACTIVE',
    version: 1,
    createdAt: NOW,
  },
  {
    id: 'pos-02',
    organizationId: ORG_ID,
    officeId: '00000000-0000-4000-8000-000000000101',
    departmentId: '00000000-0000-4000-8000-000000000201',
    code: 'POS-HRM',
    titleLo: 'ຫົວໜ້າພະແນກບຸກຄະລາກອນ',
    titleEn: 'HR Manager',
    gradeLevel: 'M2',
    reportsToPositionId: 'pos-01',
    headcountBudget: 1,
    description: 'Workforce planning, attendance, leave & payroll governance',
    status: 'ACTIVE',
    version: 1,
    createdAt: NOW,
  },
  {
    id: 'pos-03',
    organizationId: ORG_ID,
    officeId: '00000000-0000-4000-8000-000000000102',
    departmentId: '00000000-0000-4000-8000-000000000203',
    code: 'POS-FA-OPS',
    titleLo: 'ວິຊາການປະຕິບັດງານຂີ້ເທົ່າລອຍ',
    titleEn: 'Fly Ash Operations Officer',
    gradeLevel: 'S3',
    reportsToPositionId: 'pos-01',
    headcountBudget: 12,
    description: 'Hongsa site shift dispatch & quality control',
    status: 'ACTIVE',
    version: 1,
    createdAt: NOW,
  },
];

let contractsState: EmploymentContractRecord[] = [];
let privateProfilesState = new Map<string, EmployeePrivateProfileRecord>();

let devicesState: AttendanceDeviceRecord[] = [
  {
    id: 'zk-vte-01',
    organizationId: ORG_ID,
    officeId: '00000000-0000-4000-8000-000000000101',
    deviceCode: 'ZK-VTE-01',
    deviceName: 'VTE-HQ Lobby ZKTeco K50',
    model: 'ZKTeco K50',
    serialNumber: 'STAGING-UNPROVISIONED-VTE',
    lanIpAddress: '192.168.10.201',
    lanPort: 4370,
    agentEndpointUrl: '',
    syncMode: 'LOCAL_AGENT_PUSH',
    connectivityStatus: 'BLOCKED',
    lastSyncAt: null,
    lastHeartbeatAt: null,
    lastError: 'Physical office LAN ZKTeco K50 collector agent not connected in staging preview.',
    status: 'ACTIVE',
  },
  {
    id: 'zk-hsa-01',
    organizationId: ORG_ID,
    officeId: '00000000-0000-4000-8000-000000000102',
    deviceCode: 'ZK-HSA-01',
    deviceName: 'Hongsa Fly Ash Gate ZKTeco K50',
    model: 'ZKTeco K50',
    serialNumber: 'STAGING-UNPROVISIONED-HSA',
    lanIpAddress: '192.168.20.201',
    lanPort: 4370,
    agentEndpointUrl: '',
    syncMode: 'LOCAL_AGENT_PUSH',
    connectivityStatus: 'BLOCKED',
    lastSyncAt: null,
    lastHeartbeatAt: null,
    lastError: 'Physical office LAN ZKTeco K50 collector agent not connected in staging preview.',
    status: 'ACTIVE',
  },
];

let deviceMappingsState: AttendanceDeviceMappingRecord[] = [];
let importBatchesState: AttendanceImportBatchRecord[] = [];
let seenUids = new Set<string>();

let shiftsState: ShiftDefinitionRecord[] = [
  {
    id: 'shift-day',
    officeId: null,
    departmentId: null,
    code: 'SHF-DAY',
    nameLo: 'ກະປົກກະຕິ (08:00–17:00)',
    nameEn: 'Standard Office Shift (08:00–17:00)',
    startTime: '08:00',
    endTime: '17:00',
    isOvernight: false,
    breakMinutes: 60,
    graceLateMinutes: 15,
    graceEarlyLeaveMinutes: 10,
    standardWorkMinutes: 480,
    status: 'ACTIVE',
  },
  {
    id: 'shift-night',
    officeId: '00000000-0000-4000-8000-000000000102',
    departmentId: '00000000-0000-4000-8000-000000000203',
    code: 'SHF-NIGHT',
    nameLo: 'ກະກາງຄືນຫົງສາ (22:00–06:00)',
    nameEn: 'Hongsa Overnight Shift (22:00–06:00)',
    startTime: '22:00',
    endTime: '06:00',
    isOvernight: true,
    breakMinutes: 60,
    graceLateMinutes: 15,
    graceEarlyLeaveMinutes: 10,
    standardWorkMinutes: 420,
    status: 'ACTIVE',
  },
];

let shiftAssignmentsState: ShiftAssignmentRecord[] = [];
let dailyAttendanceState: AttendanceDailyRecord[] = [];

let holidaysState: HolidayCalendarRecord[] = [
  {
    id: 'hol-01',
    officeId: null,
    holidayDate: '2026-01-01',
    year: 2026,
    nameLo: 'ວັນຂຶ້ນປີໃໝ່ສາກົນ',
    nameEn: 'International New Year Day',
    isPaidHoliday: true,
    isNational: true,
    status: 'ACTIVE',
  },
  {
    id: 'hol-02',
    officeId: null,
    holidayDate: '2026-04-14',
    year: 2026,
    nameLo: 'ບຸນປີໃໝ່ລາວ (ວັນສັງຂານລ່ວງ)',
    nameEn: 'Lao New Year (Pi Mai Lao)',
    isPaidHoliday: true,
    isNational: true,
    status: 'ACTIVE',
  },
  {
    id: 'hol-03',
    officeId: null,
    holidayDate: '2026-12-02',
    year: 2026,
    nameLo: 'ວັນຊາດ ສປປ ລາວ',
    nameEn: 'Lao National Day',
    isPaidHoliday: true,
    isNational: true,
    status: 'ACTIVE',
  },
];

let leaveTypesState: LeaveTypeRecord[] = [
  { id: 'lt-annual', code: 'ANNUAL', nameLo: 'ລາພັກປະຈຳປີ', nameEn: 'Annual Leave', isPaid: true, requiresAttachment: false, allowHalfDay: true, status: 'ACTIVE' },
  { id: 'lt-sick', code: 'SICK', nameLo: 'ລາປ່ວຍ', nameEn: 'Sick Leave', isPaid: true, requiresAttachment: true, allowHalfDay: true, status: 'ACTIVE' },
  { id: 'lt-unpaid', code: 'UNPAID', nameLo: 'ລາພັກບໍ່ຮັບເງິນເດືອນ', nameEn: 'Unpaid Leave', isPaid: false, requiresAttachment: false, allowHalfDay: true, status: 'ACTIVE' },
];

let leavePoliciesState: LeavePolicyRecord[] = [
  {
    id: 'lp-01',
    leaveTypeId: 'lt-annual',
    officeId: null,
    departmentId: null,
    policyNameLo: 'ນະໂຍບາຍລາພັກປະຈຳປີ 2026 (Configurable)',
    policyNameEn: 'Configurable Annual Leave Policy 2026',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    annualEntitlementDays: '15.00',
    accrualMethod: 'ANNUAL_UPFRONT',
    maxCarryForwardDays: '5.00',
    minNoticeDays: 1,
    status: 'ACTIVE',
  },
  {
    id: 'lp-02',
    leaveTypeId: 'lt-sick',
    officeId: null,
    departmentId: null,
    policyNameLo: 'ນະໂຍບາຍລາປ່ວຍ 2026 (Configurable)',
    policyNameEn: 'Configurable Sick Leave Policy 2026',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    annualEntitlementDays: '30.00',
    accrualMethod: 'ANNUAL_UPFRONT',
    maxCarryForwardDays: '0.00',
    minNoticeDays: 0,
    status: 'ACTIVE',
  },
];

let leaveBalancesState: LeaveBalanceRecord[] = [];
let leaveRequestsState: LeaveRequestRecord[] = [];
let overtimeRequestsState: OvertimeRequestRecord[] = [];
let overtimeRecordsState: OvertimeRecordEntry[] = [];

let salaryStructuresState: SalaryStructureRecord[] = [];
let payrollPeriodsState: PayrollPeriodRecord[] = [
  {
    id: 'pp-2026-11',
    periodCode: '2026-11',
    periodYear: 2026,
    periodMonth: 11,
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    cutoffDate: '2026-11-25',
    payDate: '2026-11-28',
    status: 'OPEN',
  },
];
let payrollRunsState: PayrollRunRecord[] = [];
let payrollItemsState: PayrollItemRecord[] = [];
let payrollAdjustmentsState: PayrollAdjustmentRecord[] = [];

let performanceCyclesState: PerformanceCycleRecord[] = [
  {
    id: 'pc-2026-h2',
    cycleCode: 'PERF-2026-H2',
    nameLo: 'ຮອບປະເມີນຜົນງານ 6 ເດືອນທ້າຍປີ 2026',
    nameEn: '2026 H2 Performance Review Cycle',
    cycleYear: 2026,
    startDate: '2026-07-01',
    endDate: '2026-12-31',
    status: 'OPEN',
  },
];
let performanceEvalsState: PerformanceEvaluationRecord[] = [];

let trainingProgramsState: TrainingProgramRecord[] = [
  {
    id: 'trn-01',
    programCode: 'TRN-2026-SAFE',
    titleLo: 'ຄວາມປອດໄພອຸດສາຫະກຳ ແລະ ການຈັດການຂີ້ເທົ່າລອຍ',
    titleEn: 'Industrial Safety & Fly Ash Handling Compliance',
    provider: 'LHSE Safety Academy',
    category: 'SAFETY',
    startDate: '2026-11-10',
    endDate: '2026-11-12',
    durationHours: '16.00',
    costPerSeatLak: '450000.00',
    location: 'HSA-OFFICE',
    status: 'SCHEDULED',
  },
];
let trainingRecordsState: TrainingRecordEntry[] = [];
let welfareRequestsState: WelfareRequestRecord[] = [];
let businessTripsState: BusinessTripRequestRecord[] = [];
let auditCheckpointsState: AuditCheckpointRecord[] = [];

function ensureDemoSeeded() {
  const emps = demoStore.listEmployees();
  if (emps.length === 0) return;

  if (contractsState.length === 0) {
    contractsState = emps.slice(0, 3).map((e, idx) => ({
      id: `ctr-${idx + 1}`,
      organizationId: ORG_ID,
      officeId: e.officeId,
      departmentId: e.departmentId,
      employeeId: e.id,
      positionId: positionsState[idx]?.id ?? null,
      contractNo: `CTR-DEMO-00${idx + 1}`,
      contractType: idx === 2 ? 'FIXED_TERM' : 'PERMANENT',
      startDate: e.hireDate,
      endDate: idx === 2 ? '2026-12-20' : null,
      probationEndDate: null,
      baseSalaryLak: idx === 0 ? '12000000.00' : idx === 1 ? '8500000.00' : '6200000.00',
      vaultDocumentId: null,
      notes: 'Demo preview synthetic contract',
      status: 'ACTIVE',
      version: 1,
      createdAt: NOW,
    }));
  }

  if (salaryStructuresState.length === 0) {
    salaryStructuresState = emps.slice(0, 3).map((e, idx) => ({
      id: `ss-${idx + 1}`,
      employeeId: e.id,
      officeId: e.officeId,
      departmentId: e.departmentId,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      baseSalaryLak: idx === 0 ? '12000000.00' : idx === 1 ? '8500000.00' : '6200000.00',
      currency: 'LAK',
      payFrequency: 'MONTHLY',
      workingDaysPerMonth: 22,
      workingHoursPerDay: '8.00',
      ssoCapLak: '4500000.00',
      ssoEmployeeRatePercent: '5.50',
      ssoEmployerRatePercent: '6.00',
      isCurrent: true,
      status: 'ACTIVE',
      components: [
        {
          id: `sc-${idx + 1}-a`,
          salaryStructureId: `ss-${idx + 1}`,
          componentCode: 'FUEL_ALLOW',
          nameLo: 'ເງິນອຸດໜູນນ້ຳມັນ',
          nameEn: 'Fuel Allowance',
          componentType: 'ALLOWANCE',
          amountLak: '500000.00',
          isTaxable: true,
          isSsoEligible: false,
        },
      ],
    }));
  }

  if (leaveBalancesState.length === 0) {
    leaveBalancesState = emps.slice(0, 3).map((e, idx) => ({
      id: `lb-${idx + 1}`,
      employeeId: e.id,
      officeId: e.officeId,
      departmentId: e.departmentId,
      leaveTypeId: 'lt-annual',
      leaveYear: 2026,
      entitledDays: '15.00',
      carriedForwardDays: '2.00',
      usedDays: '3.00',
      pendingDays: '0.00',
      remainingDays: '14.00',
    }));
  }

  if (dailyAttendanceState.length === 0) {
    dailyAttendanceState = emps.slice(0, 3).map((e, idx) => ({
      id: `att-${idx + 1}`,
      officeId: e.officeId,
      departmentId: e.departmentId,
      employeeId: e.id,
      shiftId: 'shift-day',
      workDate: TODAY,
      firstCheckInAt: `${TODAY}T01:02:00.000Z`, // 08:02 Asia/Vientiane
      lastCheckOutAt: `${TODAY}T10:05:00.000Z`, // 17:05 Asia/Vientiane
      workedMinutes: 483,
      lateMinutes: idx === 2 ? 22 : 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: idx === 1 ? 90 : 0,
      attendanceState: idx === 2 ? 'LATE' : 'PRESENT',
      sourceSummary: 'SYNTHETIC_DEMO',
      isAdjusted: false,
      status: 'RECORDED',
    }));
  }
}

export const hrmDemoStore = {
  getSecurityStatus(): SecurityStatusSnapshot {
    const checkedAt = new Date().toISOString();
    return {
      version: '3.0.0-staging',
      environment: 'demo-preview',
      checkedAt,
      overallProductionReady: false,
      phase2OwnerUatStatus: 'PENDING',
      phase3StagingUatStatus: 'PENDING',
      items: [
        {
          id: 'gcs-private-vault',
          category: 'STORAGE',
          titleLo: 'Google Cloud Storage ຄັງເອກະສານສ່ວນຕົວ',
          titleEn: 'Private Google Cloud Storage Vault Bucket',
          status: 'BLOCKED',
          detail: 'GCS_VAULT_BUCKET is not provisioned. Staging/Demo uses local encrypted fallback; production fails closed.',
          checkedAt,
        },
        {
          id: 'malware-scanner',
          category: 'MALWARE',
          titleLo: 'ລະບົບສະແກນໄວຣັດພາຍນອກ (ClamAV / HTTP AV)',
          titleEn: 'External Malware Scanning Engine (ClamAV / HTTP AV)',
          status: 'BLOCKED',
          detail: 'Neither CLAMAV_HOST nor MALWARE_SCANNER_ENDPOINT is connected. Unscanned files remain quarantined and blocked from download.',
          checkedAt,
        },
        {
          id: 'kms-and-domain-keys',
          category: 'CRYPTO_KMS',
          titleLo: 'Cloud KMS ແລະ ການແຍກກະແຈເຂົ້າລະຫັດ 5 ໂດເມນ',
          titleEn: 'Google Cloud KMS & 5-Domain Key Separation',
          status: 'BLOCKED',
          detail: '5-domain key architecture & @google-cloud/kms wrapper implemented; awaiting GCP_KMS_KEY_RESOURCE & Secret Manager env injection.',
          checkedAt,
        },
        {
          id: 'session-binding-revocation',
          category: 'AUTH_SESSION',
          titleLo: 'ການຜູກມັດ Session ດ້ວຍ HMAC ແລະ ການຖອນສິດ Firebase',
          titleEn: 'HMAC Session Binding & Firebase Revocation',
          status: 'IMPLEMENTED',
          detail: 'HMAC-SHA256 X-LHSE-Session-Token binding enforced; Firebase upstream revocation verified in server code.',
          checkedAt,
        },
        {
          id: 'audit-db-role-separation',
          category: 'AUDIT_DB',
          titleLo: 'ການແຍກສິດຖານຂໍ້ມູນ Audit (Non-Owner Append-Only Role)',
          titleEn: 'PostgreSQL Audit Table Role Separation',
          status: 'BLOCKED',
          detail: 'Cloud SQL connects as ai_studio_admin (table owner). Run migrations/0003_audit_roles_provision.sql as DBA to enforce non-owner lhse_app_runtime.',
          checkedAt,
        },
        {
          id: 'zkteco-k50-hardware',
          category: 'ZKTECO',
          titleLo: 'ເຄື່ອງສະແກນນິ້ວມື ZKTeco K50 (VTE-HQ & HSA-OFFICE)',
          titleEn: 'ZKTeco K50 Office-Local Biometric Integration',
          status: 'BLOCKED',
          detail: 'Agent push API, deduplication & CSV batch ingestion implemented; physical LAN ZKTeco K50 devices require office collector deployment.',
          checkedAt,
        },
        {
          id: 'phase2-owner-uat',
          category: 'UAT_GATE',
          titleLo: 'ການຢືນຢັນ UAT ໄລຍະ 2 ໂດຍເຈົ້າຂອງລະບົບ (Live Google OAuth)',
          titleEn: 'Phase 2 Owner Live Google OAuth UAT Gate',
          status: 'PARTIAL',
          detail: 'PENDING — Awaiting human sign-in test with real Google OAuth + MFA authenticator.',
          checkedAt,
        },
        {
          id: 'phase3-staging-uat',
          category: 'UAT_GATE',
          titleLo: 'ການທົດສອບ UAT ໄລຍະ 3 HRM & Payroll (Staging)',
          titleEn: 'Phase 3 HRM, Attendance & Payroll Staging UAT Gate',
          status: 'IMPLEMENTED',
          detail: 'PENDING — Phase 3 Staging UAT gate active; Phase 4 blocked until sign-off.',
          checkedAt,
        },
      ],
      auditDbRole: {
        runtimeRole: 'ai_studio_admin',
        expectedRuntimeRole: 'lhse_app_runtime',
        auditTableOwner: 'ai_studio_admin',
        runtimeIsOwner: true,
        canUpdateAuditLogs: true,
        canDeleteAuditLogs: true,
        immutableTriggersInstalled: false,
        trueDbImmutabilityEnforced: false,
        status: 'BLOCKED',
      },
      cryptoDomains: [
        { domain: 'mfa', envVar: 'MFA_ENCRYPTION_KEY', configured: false, rotationKeyConfigured: false, status: 'BLOCKED' },
        { domain: 'vault', envVar: 'VAULT_ENCRYPTION_KEY', configured: false, rotationKeyConfigured: false, status: 'BLOCKED' },
        { domain: 'download_token', envVar: 'DOWNLOAD_TOKEN_SIGNING_KEY', configured: false, rotationKeyConfigured: false, status: 'BLOCKED' },
        { domain: 'audit_checkpoint', envVar: 'AUDIT_CHECKPOINT_KEY', configured: false, rotationKeyConfigured: false, status: 'BLOCKED' },
        { domain: 'session_binding', envVar: 'SESSION_BINDING_SECRET', configured: false, rotationKeyConfigured: false, status: 'BLOCKED' },
      ],
    };
  },

  listAuditCheckpoints(): AuditCheckpointRecord[] {
    return [...auditCheckpointsState];
  },

  createAuditCheckpoint(ref: string) {
    const logs = demoStore.listAuditLogs();
    const cp: AuditCheckpointRecord = {
      id: uid('cp'),
      organizationId: ORG_ID,
      latestAuditId: logs[0]?.id ?? null,
      latestChainHash: 'DEMO-SIGNED-CHAIN-HEAD',
      chainedCount: logs.length,
      signature: `demo-hmac-${Date.now()}`,
      keyVersion: 'dev-audit_checkpoint-v30',
      backupVerificationRef: ref,
      capturedAt: new Date().toISOString(),
      status: 'VERIFIED',
      signatureValid: true,
    };
    auditCheckpointsState = [cp, ...auditCheckpointsState];
    demoStore.recordAuditEvent({
      module: 'SECURITY',
      action: 'AUDIT_CHECKPOINT_CREATED',
      entityType: 'audit_integrity_checkpoints',
      entityId: cp.id,
      summaryLo: `ສ້າງຈຸດຢັ້ງຢືນ Audit Integrity Checkpoint (${logs.length} ລາຍການ)`,
      summaryEn: `Captured signed audit integrity checkpoint (${logs.length} chained events)`,
      metadataJson: {
        backupVerificationRef: ref || 'N/A',
        chainedCount: logs.length,
        keyVersion: cp.keyVersion,
      },
    });
    return { checkpoint: cp, chainVerification: demoStore.verifyAuditChain() };
  },

  getDashboard(): HrmDashboardPayload {
    ensureDemoSeeded();
    const emps = demoStore.listEmployees();
    const depts = demoStore.listDepartments();
    const offs = demoStore.listOffices();
    return {
      plannedWorkforce: 103,
      activeEmployeesCount: emps.length,
      departmentHeadcount: depts.map((d) => ({
        departmentId: d.id,
        code: d.code,
        nameLo: d.nameLo,
        nameEn: d.nameEn,
        active: emps.filter((e) => e.departmentId === d.id).length,
        target: d.headcountTarget,
      })),
      officeHeadcount: offs.map((o) => ({
        officeId: o.id,
        code: o.code,
        nameLo: o.nameLo,
        nameEn: o.nameEn,
        active: emps.filter((e) => e.officeId === o.id).length,
      })),
      attendanceToday: {
        date: TODAY,
        present: dailyAttendanceState.filter((a) => a.attendanceState === 'PRESENT').length,
        late: dailyAttendanceState.filter((a) => a.attendanceState === 'LATE').length,
        absent: dailyAttendanceState.filter((a) => a.attendanceState === 'ABSENT').length,
        onLeave: dailyAttendanceState.filter((a) => a.attendanceState === 'ON_LEAVE').length,
        missingCheckout: dailyAttendanceState.filter((a) => a.attendanceState === 'MISSING_CHECKOUT').length,
      },
      pendingLeaveRequests: leaveRequestsState.filter((r) => r.status === 'SUBMITTED').length,
      pendingOvertimeRequests: overtimeRequestsState.filter((r) => r.status === 'SUBMITTED').length,
      pendingWelfareRequests: welfareRequestsState.filter((r) => r.status === 'SUBMITTED').length,
      pendingBusinessTrips: businessTripsState.filter((r) => r.status === 'SUBMITTED').length,
      expiringContracts30Days: contractsState.filter((c) => Boolean(c.endDate)).length,
      zktecoDevicesCount: devicesState.length,
      zktecoConnectedCount: devicesState.filter((d) => d.connectivityStatus === 'CONNECTED').length,
      latestPayrollRun: payrollRunsState[0] ?? null,
      monthlyAttendanceTrend: [
        { month: TODAY.slice(0, 7), present: dailyAttendanceState.filter((a) => a.attendanceState === 'PRESENT').length, late: dailyAttendanceState.filter((a) => a.attendanceState === 'LATE').length, absent: 0, leave: 0 },
      ],
      viewerRole: 'EXECUTIVE_MD',
    };
  },

  listPositions: () => { ensureDemoSeeded(); return [...positionsState]; },
  createPosition: (data: Omit<PositionRecord, 'id' | 'organizationId' | 'status' | 'version' | 'createdAt'>) => {
    const created: PositionRecord = { ...data, id: uid('pos'), organizationId: ORG_ID, status: 'ACTIVE', version: 1, createdAt: new Date().toISOString() };
    positionsState = [created, ...positionsState];
    return created;
  },
  deletePosition: (id: string) => { positionsState = positionsState.filter((p) => p.id !== id); },

  listContracts: () => { ensureDemoSeeded(); return [...contractsState]; },
  createContract: (data: { employeeId: string; positionId?: string | null; contractType: EmploymentContractRecord['contractType']; startDate: string; endDate?: string | null; probationEndDate?: string | null; baseSalaryLak: string; notes: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const created: EmploymentContractRecord = {
      id: uid('ctr'),
      organizationId: ORG_ID,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      employeeId: data.employeeId,
      positionId: data.positionId ?? null,
      contractNo: `CTR-${Date.now().toString().slice(-6)}`,
      contractType: data.contractType,
      startDate: data.startDate,
      endDate: data.endDate ?? null,
      probationEndDate: data.probationEndDate ?? null,
      baseSalaryLak: formatCentsToDecimal(parseDecimalToCents(data.baseSalaryLak)),
      vaultDocumentId: null,
      notes: data.notes,
      status: 'ACTIVE',
      version: 1,
      createdAt: new Date().toISOString(),
    };
    contractsState = [created, ...contractsState];
    return created;
  },

  getPrivateProfile: (employeeId: string): EmployeePrivateProfileRecord => {
    return (
      privateProfilesState.get(employeeId) ?? {
        id: `priv-${employeeId}`,
        employeeId,
        dateOfBirth: '1990-05-15',
        gender: 'UNSPECIFIED',
        nationality: 'Lao',
        nationalIdMasked: '••••••4821',
        passportNoMasked: '••••••9012',
        socialSecurityNo: 'SSO-LA-DEMO',
        taxIdentificationNo: 'TIN-LA-DEMO',
        bankName: 'BCEL (Demo Preview)',
        bankAccountMasked: '••••••7741',
        residentialAddress: 'Vientiane Capital, Lao PDR',
        emergencyContactName: 'Emergency Contact (Demo)',
        emergencyContactRelation: 'Family',
        emergencyContactPhone: '020-5555-0000',
        educationSummary: 'Bachelor Degree',
        tradeUnion: 'ສະມາຊິກກຳມະບານ (2021)',
        youthUnion: 'ສະມາຊິກຊາວໜຸ່ມ (2019)',
        ethnicity: 'ລາວລຸ່ມ',
        partyReserve: '2022-04-01',
        partyFull: '2023-04-01',
        religion: 'ພຸດ',
        womenUnion: employeeId === 'emp-demo-3' || employeeId === 'emp-demo-5' || employeeId === 'emp-demo-6' ? 'ສະມາຊິກແມ່ຍິງ (2020)' : '—',
      }
    );
  },

  upsertPrivateProfile: (employeeId: string, data: Record<string, string | null | undefined>): EmployeePrivateProfileRecord => {
    const cur = hrmDemoStore.getPrivateProfile(employeeId);
    const next: EmployeePrivateProfileRecord = {
      ...cur,
      dateOfBirth: data.dateOfBirth !== undefined ? data.dateOfBirth : cur.dateOfBirth,
      gender: data.gender ?? cur.gender,
      nationality: data.nationality ?? cur.nationality,
      nationalIdMasked: data.nationalId ? `••••••${data.nationalId.slice(-4)}` : cur.nationalIdMasked,
      passportNoMasked: data.passportNo ? `••••••${data.passportNo.slice(-4)}` : cur.passportNoMasked,
      socialSecurityNo: data.socialSecurityNo ?? cur.socialSecurityNo,
      taxIdentificationNo: data.taxIdentificationNo ?? cur.taxIdentificationNo,
      bankName: data.bankName ?? cur.bankName,
      bankAccountMasked: data.bankAccountNo ? `••••••${data.bankAccountNo.slice(-4)}` : cur.bankAccountMasked,
      residentialAddress: data.residentialAddress ?? cur.residentialAddress,
      emergencyContactName: data.emergencyContactName ?? cur.emergencyContactName,
      emergencyContactRelation: data.emergencyContactRelation ?? cur.emergencyContactRelation,
      emergencyContactPhone: data.emergencyContactPhone ?? cur.emergencyContactPhone,
      educationSummary: data.educationSummary ?? cur.educationSummary,
      tradeUnion: data.tradeUnion ?? cur.tradeUnion,
      youthUnion: data.youthUnion ?? cur.youthUnion,
      ethnicity: data.ethnicity ?? cur.ethnicity,
      partyReserve: data.partyReserve ?? cur.partyReserve,
      partyFull: data.partyFull ?? cur.partyFull,
      religion: data.religion ?? cur.religion,
      womenUnion: data.womenUnion ?? cur.womenUnion,
    };
    privateProfilesState.set(employeeId, next);
    return next;
  },

  listDevices: () => [...devicesState],
  createDevice: (data: Omit<AttendanceDeviceRecord, 'id' | 'organizationId' | 'connectivityStatus' | 'lastSyncAt' | 'lastHeartbeatAt' | 'lastError' | 'status'>) => {
    const created: AttendanceDeviceRecord = {
      ...data,
      id: uid('zk'),
      organizationId: ORG_ID,
      connectivityStatus: 'BLOCKED',
      lastSyncAt: null,
      lastHeartbeatAt: null,
      lastError: 'Awaiting physical ZKTeco K50 office-local agent heartbeat.',
      status: 'ACTIVE',
    };
    devicesState = [created, ...devicesState];
    return created;
  },
  listDeviceMappings: () => [...deviceMappingsState],
  upsertDeviceMapping: (data: { deviceId: string; employeeId: string; deviceUserPin: string; cardNumber: string }) => {
    const dev = devicesState.find((d) => d.id === data.deviceId);
    const created: AttendanceDeviceMappingRecord = {
      id: uid('zkm'),
      deviceId: data.deviceId,
      employeeId: data.employeeId,
      officeId: dev?.officeId ?? '00000000-0000-4000-8000-000000000101',
      deviceUserPin: data.deviceUserPin,
      cardNumber: data.cardNumber,
      status: 'ACTIVE',
    };
    deviceMappingsState = [created, ...deviceMappingsState.filter((m) => !(m.deviceId === data.deviceId && m.deviceUserPin === data.deviceUserPin))];
    return created;
  },
  listImportBatches: () => [...importBatchesState],
  importAttendanceBatch: (data: { officeId: string; deviceId?: string | null; sourceType: 'CSV_UPLOAD' | 'SYNTHETIC_TEST'; csvText: string }) => {
    const parsed = parseZktecoBatchText(data.csvText, 'ZK-VTE-01');
    const { uniqueEvents, duplicateCount, invalidRows } = normalizeAndDeduplicatePunches(parsed, seenUids);
    uniqueEvents.forEach((e) => seenUids.add(e.sourceEventUid));
    const emps = demoStore.listEmployees();
    let unmapped = 0;
    for (const ev of uniqueEvents) {
      const emp = emps.find((e) => e.employeeCode === ev.deviceUserPin) ?? emps[0];
      if (!emp) { unmapped += 1; continue; }
      const existing = dailyAttendanceState.find((a) => a.employeeId === emp.id && a.workDate === ev.vientianeDate);
      if (!existing) {
        dailyAttendanceState = [
          {
            id: uid('att'),
            officeId: emp.officeId,
            departmentId: emp.departmentId,
            employeeId: emp.id,
            shiftId: 'shift-day',
            workDate: ev.vientianeDate,
            firstCheckInAt: ev.punchTimestampIso,
            lastCheckOutAt: ev.punchTimestampIso,
            workedMinutes: 480,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            overtimeMinutes: 0,
            attendanceState: 'PRESENT',
            sourceSummary: data.sourceType,
            isAdjusted: false,
            status: 'RECORDED',
          },
          ...dailyAttendanceState,
        ];
      }
    }
    const batch: AttendanceImportBatchRecord = {
      id: uid('attb'),
      officeId: data.officeId,
      deviceId: data.deviceId ?? null,
      batchCode: `ATTB-${Date.now().toString().slice(-6)}`,
      sourceType: data.sourceType,
      totalRows: parsed.length,
      importedRows: uniqueEvents.length,
      duplicateRows: duplicateCount,
      unmappedRows: unmapped,
      errorRows: invalidRows.length,
      status: 'COMPLETED',
      createdAt: new Date().toISOString(),
    };
    importBatchesState = [batch, ...importBatchesState];
    return batch;
  },

  listDailyAttendance: () => { ensureDemoSeeded(); return [...dailyAttendanceState]; },
  adjustDailyAttendance: (id: string, data: { adjustedState: AttendanceDailyRecord['attendanceState']; reason: string }) => {
    dailyAttendanceState = dailyAttendanceState.map((r) => (r.id === id ? { ...r, attendanceState: data.adjustedState, isAdjusted: true } : r));
    return { record: dailyAttendanceState.find((r) => r.id === id) };
  },

  listGpsZones: () => [...gpsZonesState],
  updateGpsZone: (
    zoneId: string,
    data: Partial<Pick<GpsGeofenceZoneRecord, 'nameLo' | 'nameEn' | 'dmsLabel' | 'latitude' | 'longitude' | 'radiusMeters' | 'maxAccuracyMeters' | 'strictGeofence' | 'allowOutOfRangeWithReason'>>,
  ) => {
    let updated: GpsGeofenceZoneRecord | null = null;
    gpsZonesState = gpsZonesState.map((z) => {
      if (z.id !== zoneId) return z;
      const nextLat = typeof data.latitude === 'number' ? data.latitude : z.latitude;
      const nextLng = typeof data.longitude === 'number' ? data.longitude : z.longitude;
      const nextDms =
        data.dmsLabel?.trim() ||
        (data.latitude !== undefined || data.longitude !== undefined ? formatDecimalToDms(nextLat, nextLng) : z.dmsLabel);
      updated = {
        ...z,
        ...data,
        latitude: nextLat,
        longitude: nextLng,
        dmsLabel: nextDms,
      };
      return updated;
    });
    if (!updated) throw new Error('GPS geofence zone not found');
    return updated;
  },
  listGpsPunches: () => {
    ensureDemoSeeded();
    return [...gpsPunchesState];
  },
  recordGpsPunch: (data: GpsPunchSubmissionInput) => {
    ensureDemoSeeded();
    const emps = demoStore.listEmployees();
    const emp = (data.employeeId ? emps.find((e) => e.id === data.employeeId) : undefined) ?? emps[0];
    if (!emp) throw new Error('Employee record not found');
    const zone =
      (data.zoneId ? gpsZonesState.find((z) => z.id === data.zoneId) : undefined) ?? gpsZonesState[0];
    if (!zone) throw new Error('No active GPS geofence zone configured');

    const evaluation = evaluateGpsGeofencePunch({
      latitude: data.latitude,
      longitude: data.longitude,
      accuracyMeters: data.accuracyMeters,
      note: data.note,
      zone,
    });
    if (!evaluation.allowed) {
      throw new Error(evaluation.messageLo);
    }

    const nowIso = new Date().toISOString();
    const workDate = toVientianeParts(nowIso).date;
    const existingDaily = dailyAttendanceState.find((d) => d.employeeId === emp.id && d.workDate === workDate);
    let dailyRecord: AttendanceDailyRecord;
    if (existingDaily) {
      const firstIn = existingDaily.firstCheckInAt ?? (data.punchType === 'CHECK_IN' ? nowIso : nowIso);
      const lastOut = data.punchType === 'CHECK_OUT' ? nowIso : existingDaily.lastCheckOutAt;
      let workedMinutes = existingDaily.workedMinutes;
      if (firstIn && lastOut) {
        const gross = Math.max(0, Math.round((Date.parse(lastOut) - Date.parse(firstIn)) / 60_000));
        workedMinutes = gross > 240 ? gross - 60 : gross;
      }
      dailyRecord = {
        ...existingDaily,
        firstCheckInAt: firstIn,
        lastCheckOutAt: lastOut,
        workedMinutes,
        attendanceState: lastOut ? 'PRESENT' : 'MISSING_CHECKOUT',
        sourceSummary: mergeAttendanceSourceSummary(existingDaily.sourceSummary, 'GPS_LOCATION'),
      };
      dailyAttendanceState = dailyAttendanceState.map((d) => (d.id === existingDaily.id ? dailyRecord : d));
    } else {
      dailyRecord = {
        id: uid('att-gps'),
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        employeeId: emp.id,
        shiftId: 'shift-day',
        workDate,
        firstCheckInAt: data.punchType === 'CHECK_IN' ? nowIso : null,
        lastCheckOutAt: data.punchType === 'CHECK_OUT' ? nowIso : null,
        workedMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        attendanceState: data.punchType === 'CHECK_IN' ? 'MISSING_CHECKOUT' : 'PRESENT',
        sourceSummary: 'GPS_LOCATION',
        isAdjusted: false,
        status: 'RECORDED',
      };
      dailyAttendanceState = [dailyRecord, ...dailyAttendanceState];
    }

    const punch: GpsAttendancePunchRecord = {
      id: uid('gpsp'),
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      zoneId: zone.id,
      dailyRecordId: dailyRecord.id,
      workDate,
      punchType: data.punchType,
      punchedAt: nowIso,
      latitude: Number(data.latitude.toFixed(6)),
      longitude: Number(data.longitude.toFixed(6)),
      accuracyMeters: evaluation.accuracyMeters,
      anchorLatitude: zone.latitude,
      anchorLongitude: zone.longitude,
      geofenceRadiusMeters: zone.radiusMeters,
      distanceMeters: evaluation.distanceMeters,
      geofenceStatus: evaluation.geofenceStatus === 'OUT_OF_RANGE' ? 'OUT_OF_RANGE' : 'IN_GEOFENCE',
      note: (data.note ?? '').trim(),
      status: 'RECORDED',
      createdAt: nowIso,
    };
    gpsPunchesState = [punch, ...gpsPunchesState];
    demoStore.recordAuditEvent({
      module: 'HRM',
      action: data.punchType === 'CHECK_IN' ? 'GPS_ATTENDANCE_CHECK_IN' : 'GPS_ATTENDANCE_CHECK_OUT',
      entityType: 'gps_attendance_punches',
      entityId: punch.id,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      summaryLo: `${emp.fullNameLo} ລົງເວລາ${data.punchType === 'CHECK_IN' ? 'ເຂົ້າວຽກ' : 'ອອກວຽກ'}ດ້ວຍ GPS ທີ່ ${zone.nameLo} (${evaluation.distanceMeters} m · ${punch.geofenceStatus})`,
      summaryEn: `${emp.fullNameEn} recorded GPS ${data.punchType} at ${zone.nameEn} (${evaluation.distanceMeters} m · ${punch.geofenceStatus})`,
      metadataJson: {
        employeeCode: emp.employeeCode,
        zoneCode: zone.zoneCode,
        latitude: punch.latitude,
        longitude: punch.longitude,
        distanceMeters: evaluation.distanceMeters,
        geofenceStatus: punch.geofenceStatus,
      },
    });
    return { punch, dailyRecord, evaluation };
  },

  listShifts: () => [...shiftsState],
  createShift: (data: Omit<ShiftDefinitionRecord, 'id' | 'status'>) => {
    const created: ShiftDefinitionRecord = { ...data, id: uid('shf'), status: 'ACTIVE' };
    shiftsState = [created, ...shiftsState];
    return created;
  },
  listShiftAssignments: () => [...shiftAssignmentsState],
  createShiftAssignment: (data: { employeeId: string; shiftId: string; effectiveFrom: string; effectiveTo?: string | null; workDaysMask: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const created: ShiftAssignmentRecord = {
      id: uid('shfa'),
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      shiftId: data.shiftId,
      effectiveFrom: data.effectiveFrom,
      effectiveTo: data.effectiveTo ?? null,
      workDaysMask: data.workDaysMask,
      status: 'ACTIVE',
    };
    shiftAssignmentsState = [created, ...shiftAssignmentsState];
    return created;
  },
  listHolidays: () => [...holidaysState],
  createHoliday: (data: { officeId?: string | null; holidayDate: string; nameLo: string; nameEn: string; isPaidHoliday: boolean; isNational: boolean }) => {
    const created: HolidayCalendarRecord = {
      id: uid('hol'),
      officeId: data.officeId ?? null,
      holidayDate: data.holidayDate,
      year: Number(data.holidayDate.slice(0, 4)) || 2026,
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      isPaidHoliday: data.isPaidHoliday,
      isNational: data.isNational,
      status: 'ACTIVE',
    };
    holidaysState = [...holidaysState, created].sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
    return created;
  },

  listLeaveTypes: () => [...leaveTypesState],
  createLeaveType: (data: Omit<LeaveTypeRecord, 'id' | 'status'>) => {
    const created: LeaveTypeRecord = { ...data, id: uid('lt'), status: 'ACTIVE' };
    leaveTypesState = [...leaveTypesState, created];
    return created;
  },
  listLeavePolicies: () => [...leavePoliciesState],
  createLeavePolicy: (data: Omit<LeavePolicyRecord, 'id' | 'status' | 'annualEntitlementDays' | 'maxCarryForwardDays'> & { annualEntitlementDays: number; maxCarryForwardDays: number }) => {
    const created: LeavePolicyRecord = {
      ...data,
      id: uid('lp'),
      annualEntitlementDays: data.annualEntitlementDays.toFixed(2),
      maxCarryForwardDays: data.maxCarryForwardDays.toFixed(2),
      status: 'ACTIVE',
    };
    leavePoliciesState = [created, ...leavePoliciesState];
    return created;
  },
  listLeaveBalances: () => { ensureDemoSeeded(); return [...leaveBalancesState]; },
  listLeaveRequests: () => { ensureDemoSeeded(); return [...leaveRequestsState]; },
  createLeaveRequest: (data: { employeeId: string; leaveTypeId: string; startDate: string; endDate: string; isHalfDay: boolean; reason: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const days = calculateLeaveDays({ startDate: data.startDate, endDate: data.endDate, isHalfDay: data.isHalfDay, holidayDates: new Set(holidaysState.map((h) => h.holidayDate)) });
    if (!days.valid) throw new Error(days.error || 'Invalid leave dates');
    const overlap = detectLeaveOverlap(leaveRequestsState.filter((r) => r.employeeId === data.employeeId), data.startDate, data.endDate);
    if (overlap.hasOverlap) throw new Error('Leave dates overlap an existing request.');
    const created: LeaveRequestRecord = {
      id: uid('lvr'),
      requestCode: `LVR-${Date.now().toString().slice(-6)}`,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      requesterUserId: 'demo-user-md',
      leaveTypeId: data.leaveTypeId,
      workflowRequestId: null,
      startDate: data.startDate,
      endDate: data.endDate,
      totalDays: days.totalDays.toFixed(2),
      isHalfDay: data.isHalfDay,
      reason: data.reason,
      decisionByUserId: null,
      decisionReason: null,
      decidedAt: null,
      status: 'SUBMITTED',
      version: 1,
      createdAt: new Date().toISOString(),
    };
    leaveRequestsState = [created, ...leaveRequestsState];
    return created;
  },
  decideLeaveRequest: (id: string, decision: 'APPROVED' | 'REJECTED' | 'CANCELLED', reason: string) => {
    leaveRequestsState = leaveRequestsState.map((r) =>
      r.id === id ? { ...r, status: decision, decisionReason: reason, decidedAt: new Date().toISOString(), version: r.version + 1 } : r,
    );
    const updated = leaveRequestsState.find((r) => r.id === id)!;
    if (decision === 'APPROVED') {
      leaveBalancesState = leaveBalancesState.map((b) =>
        b.employeeId === updated.employeeId && b.leaveTypeId === updated.leaveTypeId
          ? {
              ...b,
              usedDays: (Number(b.usedDays) + Number(updated.totalDays)).toFixed(2),
              remainingDays: Math.max(0, Number(b.remainingDays) - Number(updated.totalDays)).toFixed(2),
            }
          : b,
      );
    }
    return updated;
  },

  listOvertimeRequests: () => [...overtimeRequestsState],
  listOvertimeRecords: () => [...overtimeRecordsState],
  createOvertimeRequest: (data: { employeeId: string; workDate: string; startTime: string; endTime: string; requestedHours: number; rateCategory: string; rateMultiplier: number; reason: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const created: OvertimeRequestRecord = {
      id: uid('otr'),
      requestCode: `OTR-${Date.now().toString().slice(-6)}`,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      requesterUserId: 'demo-user-md',
      workDate: data.workDate,
      startTime: data.startTime,
      endTime: data.endTime,
      requestedHours: data.requestedHours.toFixed(2),
      rateCategory: data.rateCategory,
      rateMultiplier: data.rateMultiplier.toFixed(2),
      reason: data.reason,
      decisionByUserId: null,
      decisionReason: null,
      decidedAt: null,
      status: 'SUBMITTED',
      version: 1,
      createdAt: new Date().toISOString(),
    };
    overtimeRequestsState = [created, ...overtimeRequestsState];
    return created;
  },
  decideOvertimeRequest: (id: string, decision: 'APPROVED' | 'REJECTED', reason: string, allowOverride = false) => {
    const req = overtimeRequestsState.find((r) => r.id === id);
    if (!req) throw new Error('Overtime request not found');
    const finalStatus = decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED';
    overtimeRequestsState = overtimeRequestsState.map((r) =>
      r.id === id ? { ...r, status: finalStatus, decisionReason: reason, decidedAt: new Date().toISOString() } : r,
    );
    let rec: OvertimeRecordEntry | null = null;
    if (decision === 'APPROVED') {
      const recon = reconcileOvertimeWithAttendance({ approvedHours: Number(req.requestedHours), actualAttendanceOtMinutes: 120, allowAttendanceCapOverride: allowOverride });
      rec = {
        id: uid('otrec'),
        overtimeRequestId: req.id,
        employeeId: req.employeeId,
        officeId: req.officeId,
        departmentId: req.departmentId,
        workDate: req.workDate,
        approvedHours: req.requestedHours,
        actualAttendanceOtHours: recon.actualAttendanceOtHours.toFixed(2),
        verifiedHours: recon.verifiedHours.toFixed(2),
        rateCategory: req.rateCategory,
        rateMultiplier: req.rateMultiplier,
        status: 'VERIFIED',
      };
      overtimeRecordsState = [rec, ...overtimeRecordsState];
    }
    return { request: overtimeRequestsState.find((r) => r.id === id)!, overtimeRecord: rec };
  },

  listSalaryStructures: () => { ensureDemoSeeded(); return [...salaryStructuresState]; },
  createSalaryStructure: (data: { employeeId: string; effectiveFrom: string; baseSalaryLak: string; workingDaysPerMonth: number; workingHoursPerDay: number; ssoCapLak: string; ssoEmployeeRatePercent: number; ssoEmployerRatePercent: number; components: Array<{ componentCode: string; nameLo: string; nameEn: string; componentType: 'ALLOWANCE' | 'BONUS' | 'DEDUCTION'; amountLak: string; isTaxable: boolean; isSsoEligible: boolean }> }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const id = uid('ss');
    const created: SalaryStructureRecord = {
      id,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      effectiveFrom: data.effectiveFrom,
      effectiveTo: null,
      baseSalaryLak: formatCentsToDecimal(parseDecimalToCents(data.baseSalaryLak)),
      currency: 'LAK',
      payFrequency: 'MONTHLY',
      workingDaysPerMonth: data.workingDaysPerMonth,
      workingHoursPerDay: data.workingHoursPerDay.toFixed(2),
      ssoCapLak: formatCentsToDecimal(parseDecimalToCents(data.ssoCapLak)),
      ssoEmployeeRatePercent: data.ssoEmployeeRatePercent.toFixed(2),
      ssoEmployerRatePercent: data.ssoEmployerRatePercent.toFixed(2),
      isCurrent: true,
      status: 'ACTIVE',
      components: data.components.map((c) => ({ ...c, id: uid('sc'), salaryStructureId: id })),
    };
    salaryStructuresState = [created, ...salaryStructuresState.map((s) => (s.employeeId === data.employeeId ? { ...s, isCurrent: false } : s))];
    return created;
  },

  listPayrollPeriods: () => [...payrollPeriodsState],
  createPayrollPeriod: (data: { periodYear: number; periodMonth: number; startDate: string; endDate: string; cutoffDate: string; payDate: string }) => {
    const created: PayrollPeriodRecord = {
      id: uid('pp'),
      periodCode: `${data.periodYear}-${String(data.periodMonth).padStart(2, '0')}`,
      ...data,
      status: 'OPEN',
    };
    payrollPeriodsState = [created, ...payrollPeriodsState];
    return created;
  },

  listPayrollRuns: () => { ensureDemoSeeded(); return [...payrollRunsState]; },
  createAndCalculatePayrollRun: (data: { payrollPeriodId: string; notes?: string }) => {
    ensureDemoSeeded();
    const period = payrollPeriodsState.find((p) => p.id === data.payrollPeriodId) ?? payrollPeriodsState[0];
    const emps = demoStore.listEmployees();
    const org = demoStore.getSettings();
    const runId = uid('prun');
    const runCode = `PR-${period.periodCode.replace('-', '')}-${Date.now().toString().slice(-4)}`;

    const computedSlips = [];
    const newItems: PayrollItemRecord[] = [];

    for (const ss of salaryStructuresState.filter((s) => s.isCurrent)) {
      const emp = emps.find((e) => e.id === ss.employeeId);
      if (!emp) continue;
      const slip = calculateEmployeePayslip({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        baseSalaryLak: ss.baseSalaryLak,
        workingDaysPerMonth: ss.workingDaysPerMonth,
        workingHoursPerDay: ss.workingHoursPerDay,
        unpaidAbsenceDays: 0,
        workedDays: ss.workingDaysPerMonth,
        ssoCapLak: ss.ssoCapLak,
        ssoEmployeeRatePercent: ss.ssoEmployeeRatePercent,
        ssoEmployerRatePercent: ss.ssoEmployerRatePercent,
        components: (ss.components ?? []).map((c) => ({ ...c })),
        verifiedOvertimes: overtimeRecordsState.filter((o) => o.employeeId === emp.id).map((o) => ({ verifiedHours: o.verifiedHours, rateMultiplier: o.rateMultiplier, rateCategory: o.rateCategory })),
        pitBracketsLak: org.taxConfigJson.pitBracketsLak,
      });
      computedSlips.push(slip);
      newItems.push({
        id: uid('pitem'),
        payrollRunId: runId,
        employeeId: emp.id,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        payslipNo: `${runCode}-${emp.employeeCode}`,
        baseSalaryLak: slip.baseSalaryLak,
        allowancesLak: slip.allowancesLak,
        overtimeLak: slip.overtimeLak,
        bonusLak: slip.bonusLak,
        grossPayLak: slip.grossPayLak,
        absenceDeductionLak: slip.absenceDeductionLak,
        otherDeductionsLak: slip.otherDeductionsLak,
        ssoEmployeeLak: slip.ssoEmployeeLak,
        ssoEmployerLak: slip.ssoEmployerLak,
        taxableIncomeLak: slip.taxableIncomeLak,
        incomeTaxLak: slip.incomeTaxLak,
        totalDeductionsLak: slip.totalDeductionsLak,
        netPayLak: slip.netPayLak,
        workedDays: slip.workedDays,
        unpaidLeaveDays: slip.unpaidLeaveDays,
        verifiedOtHours: slip.verifiedOtHours,
        status: 'CALCULATED',
        createdAt: new Date().toISOString(),
      });
    }

    const totals = aggregatePayrollRunTotals(runCode, period.periodCode, computedSlips);
    const run: PayrollRunRecord = {
      id: runId,
      payrollPeriodId: period.id,
      runCode,
      idempotencyKey: `demo-${runCode}`,
      employeeCount: totals.employeeCount,
      totalGrossLak: totals.totalGrossLak,
      totalDeductionsLak: totals.totalDeductionsLak,
      totalTaxLak: totals.totalTaxLak,
      totalSsoEmployeeLak: totals.totalSsoEmployeeLak,
      totalSsoEmployerLak: totals.totalSsoEmployerLak,
      totalNetLak: totals.totalNetLak,
      createdByUserId: 'demo-user-hr',
      hrReviewedByUserId: null,
      hrReviewedAt: null,
      financeReviewedByUserId: null,
      financeReviewedAt: null,
      approvedByUserId: null,
      approvedAt: null,
      finalizedByUserId: null,
      finalizedAt: null,
      paidByUserId: null,
      paidAt: null,
      financeJournalPayloadJson: totals.financeJournalPayload as unknown as Record<string, unknown>,
      notes: data.notes || '',
      status: 'CALCULATED',
      version: 1,
      createdAt: new Date().toISOString(),
    };
    payrollRunsState = [run, ...payrollRunsState];
    payrollItemsState = [...newItems, ...payrollItemsState];
    return { run, idempotentHit: false };
  },

  transitionPayrollRun: (id: string, targetStatus: PayrollRunStatus, notes?: string) => {
    const now = new Date().toISOString();
    payrollRunsState = payrollRunsState.map((r) =>
      r.id === id
        ? {
            ...r,
            status: targetStatus,
            notes: notes ? `${r.notes ? `${r.notes}\n` : ''}[${targetStatus}] ${notes}` : r.notes,
            ...(targetStatus === 'HR_REVIEWED' ? { hrReviewedAt: now } : {}),
            ...(targetStatus === 'FINANCE_REVIEWED' ? { financeReviewedAt: now } : {}),
            ...(targetStatus === 'APPROVED' ? { approvedAt: now } : {}),
            ...(targetStatus === 'FINALIZED' ? { finalizedAt: now } : {}),
            ...(targetStatus === 'PAID' ? { paidAt: now } : {}),
            version: r.version + 1,
          }
        : r,
    );
    if (targetStatus === 'FINALIZED' || targetStatus === 'PAID') {
      payrollItemsState = payrollItemsState.map((i) => (i.payrollRunId === id ? { ...i, status: targetStatus } : i));
    }
    return payrollRunsState.find((r) => r.id === id)!;
  },

  listPayslips: (runId?: string) => {
    ensureDemoSeeded();
    return runId ? payrollItemsState.filter((i) => i.payrollRunId === runId) : [...payrollItemsState];
  },
  listPayrollAdjustments: () => [...payrollAdjustmentsState],
  createPayrollAdjustment: (runId: string, data: { employeeId: string; adjustmentType: PayrollAdjustmentRecord['adjustmentType']; deltaAmountLak: string; reason: string }) => {
    const created: PayrollAdjustmentRecord = {
      id: uid('padj'),
      payrollRunId: runId,
      payrollItemId: null,
      employeeId: data.employeeId,
      adjustmentType: data.adjustmentType,
      deltaAmountLak: formatCentsToDecimal(parseDecimalToCents(data.deltaAmountLak)),
      reason: data.reason,
      status: 'RECORDED',
      createdAt: new Date().toISOString(),
    };
    payrollAdjustmentsState = [created, ...payrollAdjustmentsState];
    return created;
  },

  listPerformanceCycles: () => [...performanceCyclesState],
  createPerformanceCycle: (data: Omit<PerformanceCycleRecord, 'id' | 'status'>) => {
    const created: PerformanceCycleRecord = { ...data, id: uid('pc'), status: 'OPEN' };
    performanceCyclesState = [created, ...performanceCyclesState];
    return created;
  },
  listPerformanceEvaluations: () => [...performanceEvalsState],
  createPerformanceEvaluation: (data: { cycleId: string; employeeId: string; kpiGoalsJson: PerformanceEvaluationRecord['kpiGoalsJson']; selfAssessmentNotes: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const totalW = data.kpiGoalsJson.reduce((s, g) => s + g.weightPercent, 0) || 100;
    const selfScore = data.kpiGoalsJson.reduce((s, g) => s + (g.selfScore * g.weightPercent) / totalW, 0);
    const created: PerformanceEvaluationRecord = {
      id: uid('pe'),
      cycleId: data.cycleId,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      kpiGoalsJson: data.kpiGoalsJson,
      selfScore: selfScore.toFixed(2),
      supervisorScore: null,
      finalScore: null,
      ratingBand: 'PENDING',
      selfAssessmentNotes: data.selfAssessmentNotes,
      supervisorComments: '',
      hrReviewComments: '',
      acknowledgedAt: null,
      status: 'SUPERVISOR_REVIEW',
    };
    performanceEvalsState = [created, ...performanceEvalsState];
    return created;
  },
  updatePerformanceEvaluation: (id: string, data: Partial<PerformanceEvaluationRecord>) => {
    performanceEvalsState = performanceEvalsState.map((e) => (e.id === id ? { ...e, ...data } : e));
    return performanceEvalsState.find((e) => e.id === id)!;
  },

  listTrainingPrograms: () => [...trainingProgramsState],
  createTrainingProgram: (data: Omit<TrainingProgramRecord, 'id' | 'programCode' | 'status' | 'durationHours'> & { durationHours: number }) => {
    const created: TrainingProgramRecord = {
      ...data,
      id: uid('trn'),
      programCode: `TRN-${Date.now().toString().slice(-5)}`,
      durationHours: data.durationHours.toFixed(2),
      status: 'SCHEDULED',
    };
    trainingProgramsState = [created, ...trainingProgramsState];
    return created;
  },
  listTrainingRecords: () => [...trainingRecordsState],
  createTrainingRecord: (data: { programId: string; employeeId: string; completionStatus: string; scorePercent?: number | null; certificateNo: string; completedDate?: string | null; expiryDate?: string | null; costLak: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const created: TrainingRecordEntry = {
      id: uid('tr'),
      programId: data.programId,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      completionStatus: data.completionStatus,
      scorePercent: data.scorePercent !== null && data.scorePercent !== undefined ? data.scorePercent.toFixed(2) : null,
      certificateNo: data.certificateNo,
      completedDate: data.completedDate ?? null,
      expiryDate: data.expiryDate ?? null,
      costLak: formatCentsToDecimal(parseDecimalToCents(data.costLak)),
    };
    trainingRecordsState = [created, ...trainingRecordsState];
    return created;
  },

  listWelfareRequests: () => [...welfareRequestsState],
  createWelfareRequest: (data: { employeeId: string; benefitType: string; amountLak: string; requestDate: string; description: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const created: WelfareRequestRecord = {
      id: uid('wlf'),
      requestCode: `WLF-${Date.now().toString().slice(-5)}`,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      benefitType: data.benefitType,
      amountLak: formatCentsToDecimal(parseDecimalToCents(data.amountLak)),
      requestDate: data.requestDate,
      description: data.description,
      decisionReason: null,
      status: 'SUBMITTED',
      createdAt: new Date().toISOString(),
    };
    welfareRequestsState = [created, ...welfareRequestsState];
    return created;
  },
  decideWelfareRequest: (id: string, status: string, reason: string) => {
    welfareRequestsState = welfareRequestsState.map((w) => (w.id === id ? { ...w, status, decisionReason: reason } : w));
    return welfareRequestsState.find((w) => w.id === id)!;
  },

  listBusinessTrips: () => [...businessTripsState],
  createBusinessTrip: (data: { employeeId: string; destination: string; purpose: string; departureDate: string; returnDate: string; estimatedExpenseLak: string; perDiemLak: string; transportMode: string }) => {
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId);
    const created: BusinessTripRequestRecord = {
      id: uid('btr'),
      requestCode: `BTR-${Date.now().toString().slice(-5)}`,
      employeeId: data.employeeId,
      officeId: emp?.officeId ?? '00000000-0000-4000-8000-000000000101',
      departmentId: emp?.departmentId ?? '00000000-0000-4000-8000-000000000201',
      destination: data.destination,
      purpose: data.purpose,
      departureDate: data.departureDate,
      returnDate: data.returnDate,
      estimatedExpenseLak: formatCentsToDecimal(parseDecimalToCents(data.estimatedExpenseLak)),
      actualExpenseLak: null,
      perDiemLak: formatCentsToDecimal(parseDecimalToCents(data.perDiemLak)),
      transportMode: data.transportMode,
      decisionReason: null,
      status: 'SUBMITTED',
      createdAt: new Date().toISOString(),
    };
    businessTripsState = [created, ...businessTripsState];
    return created;
  },
  decideBusinessTrip: (id: string, status: string, reason: string, actualExpenseLak?: string) => {
    businessTripsState = businessTripsState.map((b) =>
      b.id === id ? { ...b, status, decisionReason: reason, ...(actualExpenseLak ? { actualExpenseLak } : {}) } : b,
    );
    return businessTripsState.find((b) => b.id === id)!;
  },

  generateReport(reportCode: HrmReportCode): HrmReportResponse {
    ensureDemoSeeded();
    const emps = demoStore.listEmployees();
    const depts = demoStore.listDepartments();
    const offs = demoStore.listOffices();
    const empMap = new Map(emps.map((e) => [e.id, e]));
    const deptMap = new Map(depts.map((d) => [d.id, d]));
    const offMap = new Map(offs.map((o) => [o.id, o]));
    const generatedAt = new Date().toISOString();

    if (reportCode === 'HEADCOUNT_DEPT_OFFICE') {
      return {
        reportCode,
        titleLo: 'ລາຍງານອັດຕາກຳລັງພົນຕາມພະແນກ ແລະ ສຳນັກງານ',
        titleEn: 'Headcount by Department & Office',
        generatedAt,
        filtersApplied: {},
        columns: [
          { key: 'code', labelLo: 'ພະແນກ', labelEn: 'Department' },
          { key: 'nameLo', labelLo: 'ຊື່ພະແນກ', labelEn: 'Name' },
          { key: 'target', labelLo: 'ແຜນ', labelEn: 'Target' },
          { key: 'active', labelLo: 'ປັດຈຸບັນ', labelEn: 'Active' },
        ],
        rows: depts.map((d) => ({
          code: d.code,
          nameLo: d.nameLo,
          target: d.headcountTarget,
          active: emps.filter((e) => e.departmentId === d.id).length,
        })),
      };
    }

    if (reportCode === 'MONTHLY_PAYROLL_SUMMARY' || reportCode === 'PAYROLL_TAX_SSO_REPORT') {
      return {
        reportCode,
        titleLo: reportCode === 'PAYROLL_TAX_SSO_REPORT' ? 'ລາຍງານອາກອນ PIT ແລະ ປະກັນສັງຄົມ' : 'ລາຍງານສະຫຼຸບເງິນເດືອນປະຈຳເດືອນ',
        titleEn: reportCode === 'PAYROLL_TAX_SSO_REPORT' ? 'Payroll Tax & SSO Report' : 'Monthly Payroll Summary',
        generatedAt,
        filtersApplied: {},
        columns: [
          { key: 'payslipNo', labelLo: 'ເລກໃບເງິນເດືອນ', labelEn: 'Payslip' },
          { key: 'employee', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'grossPayLak', labelLo: 'ລາຍຮັບລວມ', labelEn: 'Gross' },
          { key: 'incomeTaxLak', labelLo: 'ອາກອນ PIT', labelEn: 'PIT' },
          { key: 'ssoEmployeeLak', labelLo: 'ປກສ ພະນັກງານ', labelEn: 'SSO Emp' },
          { key: 'netPayLak', labelLo: 'ຮັບສຸດທິ', labelEn: 'Net Pay' },
        ],
        rows: payrollItemsState.map((p) => ({
          payslipNo: p.payslipNo,
          employee: empMap.get(p.employeeId)?.fullNameLo ?? p.employeeId,
          grossPayLak: p.grossPayLak,
          incomeTaxLak: p.incomeTaxLak,
          ssoEmployeeLak: p.ssoEmployeeLak,
          netPayLak: p.netPayLak,
        })),
      };
    }

    return {
      reportCode,
      titleLo: `ລາຍງານ ${reportCode}`,
      titleEn: `HRM Report: ${reportCode}`,
      generatedAt,
      filtersApplied: {},
      columns: [
        { key: 'code', labelLo: 'ລະຫັດ', labelEn: 'Code' },
        { key: 'nameLo', labelLo: 'ຊື່-ນາມສະກຸນ', labelEn: 'Employee' },
        { key: 'office', labelLo: 'ສຳນັກງານ', labelEn: 'Office' },
        { key: 'department', labelLo: 'ພະແນກ', labelEn: 'Department' },
        { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
      ],
      rows: emps.map((e) => ({
        code: e.employeeCode,
        nameLo: e.fullNameLo,
        office: offMap.get(e.officeId)?.code ?? '—',
        department: deptMap.get(e.departmentId)?.code ?? '—',
        status: e.status,
      })),
    };
  },

  // Isolated Demo Mode state for Employee Import Center (strictly separate from Cloud SQL)
  listEmployeeImportBatches(): EmployeeImportBatchRecord[] {
    return demoEmployeeImportBatches.map((b) => ({ ...b.batch }));
  },

  async uploadEmployeeImportFile(file: File, expectedHeadcount = 103): Promise<EmployeeImportBatchDetail> {
    const ext = file.name.toLowerCase();
    const format: 'XLSX' | 'CSV' | 'JSON' = ext.endsWith('.json')
      ? 'JSON'
      : ext.endsWith('.csv')
        ? 'CSV'
        : 'XLSX';
    const batchId = uid('demo-imp');
    const nowIso = new Date().toISOString();
    const depts = demoStore.listDepartments();
    const offs = demoStore.listOffices();
    const deptByCode = new Map(depts.map((d) => [d.code.toUpperCase(), d]));
    const offByCode = new Map(offs.map((o) => [o.code.toUpperCase(), o]));
    const resolveDemoDept = (raw: string) => {
      const clean = raw.trim();
      const compact = clean.toLowerCase().replace(/[\s\-–—_.,/()]+/g, '');
      if (!compact || /ຄະນະອຳນວຍການ|ຄະນະອໍານວຍການ|boardofdirectors|^bod$/.test(compact)) return null;
      const direct = deptByCode.get(clean.toUpperCase());
      if (direct) return direct;
      if (compact.includes('ບໍລິຫານບັນຊີ') || compact.includes('ບັນຊີການເງິນ') || compact === 'admfin') return deptByCode.get('ADM-FIN') ?? null;
      if (compact.includes('ຂີ້ເທົ່າລອຍ') || compact === 'flyash') return deptByCode.get('FLY-ASH') ?? null;
      if (compact.includes('ພະແນກພັດທະນາ') || compact === 'ພັດທະນາ' || compact === 'dev') return deptByCode.get('DEV') ?? null;
      if (compact.includes('ທຸລະກິດແຜນການ') || compact === 'bizplan') return deptByCode.get('BIZ-PLAN') ?? null;
      if (compact.includes('ກວດສອບພາຍໃນ') || compact === 'audit') return deptByCode.get('AUDIT') ?? null;
      return null;
    };
    const isRestrictedHeader = (h: string) =>
      /salary|bank|tax|sso|social security|medical|health|blood|biometric|ເງິນເດືອນ|ບັນຊີທະນາຄານ|ອາກອນ|ປະກັນສັງຄົມ|ສຸຂະພາບ|ລາຍນິ້ວມື/i.test(h);

    const rows: EmployeeImportStagingRowRecord[] = [];
    const restrictedBlocked: string[] = [];

    if (format === 'CSV' || format === 'JSON') {
      const text = await file.text();
      if (format === 'JSON') {
        const parsed = JSON.parse(text) as unknown;
        const arr = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { employees?: unknown[] }).employees)
            ? (parsed as { employees: Record<string, unknown>[] }).employees
            : [];
        arr.forEach((item, idx) => {
          const rec = item as Record<string, unknown>;
          const code = String(rec.employeeCode ?? rec.code ?? '').trim().toUpperCase();
          const nameLo = String(rec.fullNameLo ?? rec.nameLo ?? rec.name ?? '').trim();
          const nameEn = String(rec.fullNameEn ?? rec.nameEn ?? nameLo).trim();
          const email = String(rec.officialEmail ?? rec.email ?? '').trim().toLowerCase();
          const rawDept = String(rec.department ?? rec.orgUnit ?? '').trim();
          const deptObj = resolveDemoDept(rawDept);
          const rawOff = String(rec.office ?? rec.officeLocation ?? '').trim();
          const offObj = offByCode.get(rawOff.toUpperCase()) ?? null;
          const issues: EmployeeImportStagingRowRecord['issues'] = [];
          if (!code) issues.push({ code: 'MISSING_EMPLOYEE_CODE', severity: 'ERROR', field: 'employeeCode', messageLo: 'ຂາດລະຫັດພະນັກງານ', messageEn: 'Missing employee code' });
          if (!email) issues.push({ code: 'MISSING_EMAIL', severity: 'ERROR', field: 'officialEmail', messageLo: 'ຂາດອີເມວທາງການ', messageEn: 'Missing official email' });
          if (!deptObj) issues.push({ code: 'UNMAPPED_DEPARTMENT', severity: 'ERROR', field: 'mappedDepartmentCode', messageLo: 'ບໍ່ສາມາດຈັບຄູ່ພະແນກ', messageEn: 'Unmapped department' });
          if (!offObj) issues.push({ code: 'MISSING_OFFICE', severity: 'ERROR', field: 'mappedOfficeCode', messageLo: 'ບໍ່ລະບຸຫ້ອງການ', messageEn: 'Missing office' });
          const stripped = Object.keys(rec).filter((k) => isRestrictedHeader(k));
          stripped.forEach((s) => { if (!restrictedBlocked.includes(s)) restrictedBlocked.push(s); });
          rows.push({
            id: uid('demo-row'),
            batchId,
            rowOrder: idx + 1,
            worksheetName: 'JSON',
            sourceRowNumber: idx + 1,
            rowStatus: issues.length === 0 ? 'READY' : !deptObj || !offObj ? 'PENDING_HR_REVIEW' : 'INCOMPLETE',
            employeeCode: code,
            fullNameLo: nameLo,
            fullNameEn: nameEn,
            rawOrgUnit: rawDept,
            isBoardOfDirectors: /ຄະນະອຳນວຍການ|board/i.test(rawDept),
            mappedDepartmentId: deptObj?.id ?? null,
            mappedDepartmentCode: deptObj?.code ?? '',
            mappedOfficeId: offObj?.id ?? null,
            mappedOfficeCode: offObj?.code ?? '',
            positionLo: String(rec.positionLo ?? rec.position ?? '').trim(),
            positionEn: String(rec.positionEn ?? rec.position ?? '').trim(),
            officialEmail: email,
            employmentType: 'FULL_TIME',
            employmentStatus: 'ACTIVE',
            hireDate: String(rec.hireDate ?? '').trim(),
            reportingManagerName: '',
            hasConfidentialData: Boolean(
              rec.phone ||
                rec.dateOfBirth ||
                rec.tradeUnion ||
                rec.youthUnion ||
                rec.ethnicity ||
                rec.partyReserve ||
                rec.partyFull ||
                rec.religion ||
                rec.womenUnion ||
                rec['ກຳມະບານ'] ||
                rec['ຊາວໜຸ່ມ'] ||
                rec['ຊົນເຜົ່າ'] ||
                rec['ພັກສຳຮອງ'] ||
                rec['ພັກສົມບູນ'] ||
                rec['ສາສະໜາ'] ||
                rec['ແມ່ຍິງ'],
            ),
            restrictedFieldsStripped: stripped,
            issues,
            matchedEmployeeId: null,
            committedEmployeeId: null,
            resolutionNotes: '',
          });
        });
      } else {
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        const headers = (lines[0] || '').split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
        const restrictedCsvHeaders = headers.filter((h) => isRestrictedHeader(h));
        restrictedCsvHeaders.forEach((h) => { if (!restrictedBlocked.includes(h)) restrictedBlocked.push(h); });
        for (let i = 1; i < lines.length; i++) {
          const vals = lines[i].split(',').map((v) => v.trim().replace(/^"|"$/g, ''));
          const map = new Map(headers.map((h, idx) => [h.toLowerCase(), vals[idx] || '']));
          const code = (map.get('employee code') || map.get('code') || '').toUpperCase();
          const nameLo = map.get('full name (lao)') || map.get('name') || '';
          const nameEn = map.get('full name (english)') || nameLo;
          const email = (map.get('official email') || map.get('email') || '').toLowerCase();
          const rawDept = map.get('department') || '';
          const deptObj = resolveDemoDept(rawDept);
          const rawOff = map.get('office location') || map.get('office') || '';
          const offObj = offByCode.get(rawOff.toUpperCase()) ?? null;
          const issues: EmployeeImportStagingRowRecord['issues'] = [];
          if (!code) issues.push({ code: 'MISSING_EMPLOYEE_CODE', severity: 'ERROR', field: 'employeeCode', messageLo: 'ຂາດລະຫັດພະນັກງານ', messageEn: 'Missing employee code' });
          if (!email) issues.push({ code: 'MISSING_EMAIL', severity: 'ERROR', field: 'officialEmail', messageLo: 'ຂາດອີເມວທາງການ', messageEn: 'Missing official email' });
          if (!deptObj) issues.push({ code: 'UNMAPPED_DEPARTMENT', severity: 'ERROR', field: 'mappedDepartmentCode', messageLo: 'ບໍ່ສາມາດຈັບຄູ່ພະແນກ', messageEn: 'Unmapped department' });
          if (!offObj) issues.push({ code: 'MISSING_OFFICE', severity: 'ERROR', field: 'mappedOfficeCode', messageLo: 'ບໍ່ລະບຸຫ້ອງການ', messageEn: 'Missing office' });
          rows.push({
            id: uid('demo-row'),
            batchId,
            rowOrder: i,
            worksheetName: 'CSV',
            sourceRowNumber: i + 1,
            rowStatus: issues.length === 0 ? 'READY' : !deptObj || !offObj ? 'PENDING_HR_REVIEW' : 'INCOMPLETE',
            employeeCode: code,
            fullNameLo: nameLo,
            fullNameEn: nameEn,
            rawOrgUnit: rawDept,
            isBoardOfDirectors: /ຄະນະອຳນວຍການ|board/i.test(rawDept),
            mappedDepartmentId: deptObj?.id ?? null,
            mappedDepartmentCode: deptObj?.code ?? '',
            mappedOfficeId: offObj?.id ?? null,
            mappedOfficeCode: offObj?.code ?? '',
            positionLo: map.get('position (lao)') || map.get('position') || '',
            positionEn: map.get('position (english)') || map.get('position') || '',
            officialEmail: email,
            employmentType: 'FULL_TIME',
            employmentStatus: 'ACTIVE',
            hireDate: map.get('hire date') || '',
            reportingManagerName: '',
            hasConfidentialData: Boolean(
              map.get('phone') ||
                map.get('date of birth') ||
                map.get('ກຳມະບານ') ||
                map.get('ຊາວໜຸ່ມ') ||
                map.get('ຊົນເຜົ່າ') ||
                map.get('ພັກສຳຮອງ') ||
                map.get('ພັກສົມບູນ') ||
                map.get('ສາສະໜາ') ||
                map.get('ແມ່ຍິງ'),
            ),
            restrictedFieldsStripped: restrictedCsvHeaders,
            issues,
            matchedEmployeeId: null,
            committedEmployeeId: null,
            resolutionNotes: '',
          });
        }
      }
    } else {
      throw new Error(
        'Full server-side Excel (.xlsx) multi-worksheet parsing & KMS encryption requires Live Google Sign-In. In Demo Preview, upload a .csv or .json sample or inspect the Demo Staging Batch.',
      );
    }

    const readyCount = rows.filter((r) => r.rowStatus === 'READY').length;
    const pendingReviewCount = rows.filter((r) => r.rowStatus === 'PENDING_HR_REVIEW').length;
    const incompleteCount = rows.filter((r) => r.rowStatus === 'INCOMPLETE').length;
    const missingEmailCount = rows.filter((r) => !r.officialEmail).length;
    const batch: EmployeeImportBatchRecord = {
      id: batchId,
      batchCode: `DEMO-IMP-${Math.floor(1000 + Math.random() * 9000)}`,
      sourceFilename: file.name,
      sourceFormat: format,
      fileSha256: 'demo-preview-only',
      expectedHeadcount,
      worksheetCount: 1,
      totalRawRows: rows.length + 1,
      uniqueEmployeeCount: rows.length,
      readyCount,
      pendingReviewCount,
      duplicateCount: 0,
      incompleteCount,
      missingEmailCount,
      invalidEmailCount: 0,
      conflictCount: 0,
      committedCount: 0,
      restrictedColumnsBlocked: restrictedBlocked,
      reconciliationReport: {
        expectedHeadcount,
        worksheetCount: 1,
        totalRawRows: rows.length + 1,
        skippedNonEmployeeRows: 1,
        actualUniqueEmployees: rows.length,
        headcountDelta: rows.length - expectedHeadcount,
        validReadyRecords: readyCount,
        pendingHrReviewRecords: pendingReviewCount,
        duplicateRecords: 0,
        incompleteRecords: incompleteCount,
        missingEmailRecords: missingEmailCount,
        invalidEmailRecords: 0,
        conflictRecords: 0,
        missingMandatoryFieldRecords: rows.filter((r) => r.issues.length > 0).length,
        boardOfDirectorsRecords: rows.filter((r) => r.isBoardOfDirectors).length,
        restrictedColumnsBlocked: restrictedBlocked,
        worksheets: [],
        byDepartment: {},
      },
      status: 'STAGED',
      committedAt: null,
      createdAt: nowIso,
    };

    const detail: EmployeeImportBatchDetail = { batch, rows };
    demoEmployeeImportBatches.unshift(detail);
    return detail;
  },

  getEmployeeImportBatchDetail(batchId: string): EmployeeImportBatchDetail {
    const found = demoEmployeeImportBatches.find((b) => b.batch.id === batchId);
    if (!found) throw new Error('Demo import batch not found.');
    return { batch: { ...found.batch }, rows: found.rows.map((r) => ({ ...r })) };
  },

  resolveEmployeeImportRow(
    batchId: string,
    rowId: string,
    patch: {
      employeeCode?: string;
      fullNameLo?: string;
      fullNameEn?: string;
      officialEmail?: string;
      mappedDepartmentId?: string | null;
      mappedOfficeId?: string | null;
      positionLo?: string;
      positionEn?: string;
      hireDate?: string;
      resolutionNotes?: string;
      action?: 'RESOLVE' | 'SKIP';
    },
  ): { batch: EmployeeImportBatchRecord; row: EmployeeImportStagingRowRecord } {
    const found = demoEmployeeImportBatches.find((b) => b.batch.id === batchId);
    if (!found) throw new Error('Demo import batch not found.');
    const row = found.rows.find((r) => r.id === rowId);
    if (!row) throw new Error('Demo staging row not found.');
    const dept = patch.mappedDepartmentId
      ? demoStore.listDepartments().find((d) => d.id === patch.mappedDepartmentId)
      : demoStore.listDepartments().find((d) => d.id === row.mappedDepartmentId);
    const off = patch.mappedOfficeId
      ? demoStore.listOffices().find((o) => o.id === patch.mappedOfficeId)
      : demoStore.listOffices().find((o) => o.id === row.mappedOfficeId);

    if (patch.employeeCode !== undefined) row.employeeCode = patch.employeeCode.trim().toUpperCase();
    if (patch.fullNameLo !== undefined) row.fullNameLo = patch.fullNameLo.trim();
    if (patch.fullNameEn !== undefined) row.fullNameEn = patch.fullNameEn.trim();
    if (patch.officialEmail !== undefined) row.officialEmail = patch.officialEmail.trim().toLowerCase();
    if (patch.positionLo !== undefined) row.positionLo = patch.positionLo.trim();
    if (patch.positionEn !== undefined) row.positionEn = patch.positionEn.trim();
    if (patch.resolutionNotes !== undefined) row.resolutionNotes = patch.resolutionNotes.trim();
    row.mappedDepartmentId = dept?.id ?? null;
    row.mappedDepartmentCode = dept?.code ?? '';
    row.mappedOfficeId = off?.id ?? null;
    row.mappedOfficeCode = off?.code ?? '';

    if (patch.action === 'SKIP') {
      row.rowStatus = 'SKIPPED';
      row.issues = [];
    } else {
      const issues: EmployeeImportStagingRowRecord['issues'] = [];
      if (!row.employeeCode) issues.push({ code: 'MISSING_EMPLOYEE_CODE', severity: 'ERROR', field: 'employeeCode', messageLo: 'ຂາດລະຫັດພະນັກງານ', messageEn: 'Missing employee code' });
      if (!row.officialEmail || !row.officialEmail.includes('@')) issues.push({ code: 'MISSING_EMAIL', severity: 'ERROR', field: 'officialEmail', messageLo: 'ຂາດອີເມວທາງການ', messageEn: 'Valid official email required' });
      if (!row.mappedDepartmentId) issues.push({ code: 'UNMAPPED_DEPARTMENT', severity: 'ERROR', field: 'mappedDepartmentCode', messageLo: 'ກະລຸນາເລືອກພະແນກ', messageEn: 'Select department' });
      if (!row.mappedOfficeId) issues.push({ code: 'MISSING_OFFICE', severity: 'ERROR', field: 'mappedOfficeCode', messageLo: 'ກະລຸນາເລືອກຫ້ອງການ', messageEn: 'Select office' });
      row.issues = issues;
      row.rowStatus = issues.length === 0 ? 'READY' : !row.mappedDepartmentId || !row.mappedOfficeId ? 'PENDING_HR_REVIEW' : 'INCOMPLETE';
    }

    found.batch.readyCount = found.rows.filter((r) => r.rowStatus === 'READY').length;
    found.batch.pendingReviewCount = found.rows.filter((r) => r.rowStatus === 'PENDING_HR_REVIEW').length;
    found.batch.incompleteCount = found.rows.filter((r) => r.rowStatus === 'INCOMPLETE').length;
    found.batch.missingEmailCount = found.rows.filter((r) => !r.officialEmail && r.rowStatus !== 'DUPLICATE' && r.rowStatus !== 'SKIPPED').length;
    return { batch: { ...found.batch }, row: { ...row } };
  },

  commitEmployeeImportBatch(batchId: string, rowIds?: string[]): EmployeeImportCommitResult {
    const found = demoEmployeeImportBatches.find((b) => b.batch.id === batchId);
    if (!found) throw new Error('Demo import batch not found.');
    let createdCount = 0;
    const targetRows = found.rows.filter(
      (r) => r.rowStatus === 'READY' && (!rowIds || rowIds.length === 0 || rowIds.includes(r.id)),
    );
    for (const r of targetRows) {
      if (!r.mappedDepartmentId || !r.mappedOfficeId) continue;
      demoStore.createEmployee({
        employeeCode: r.employeeCode,
        fullNameLo: r.fullNameLo,
        fullNameEn: r.fullNameEn || r.fullNameLo,
        email: r.officialEmail,
        phone: '',
        officeId: r.mappedOfficeId,
        departmentId: r.mappedDepartmentId,
        positionLo: r.positionLo || 'ພະນັກງານ',
        positionEn: r.positionEn || 'Staff',
        employmentType: 'FULL_TIME',
        reportingManagerId: null,
        hireDate: r.hireDate || TODAY,
      });
      r.rowStatus = 'COMMITTED';
      createdCount += 1;
    }
    found.batch.committedCount = found.rows.filter((r) => r.rowStatus === 'COMMITTED').length;
    found.batch.readyCount = found.rows.filter((r) => r.rowStatus === 'READY').length;
    found.batch.status = found.batch.readyCount === 0 && found.batch.pendingReviewCount === 0 ? 'COMMITTED' : 'PARTIALLY_COMMITTED';
    found.batch.committedAt = new Date().toISOString();
    return {
      batch: { ...found.batch },
      createdCount,
      updatedCount: 0,
      skippedCount: 0,
      userAccountsActivated: 0,
      adminRolesAssigned: 0,
    };
  },
};

const demoEmployeeImportBatches: EmployeeImportBatchDetail[] = [];

