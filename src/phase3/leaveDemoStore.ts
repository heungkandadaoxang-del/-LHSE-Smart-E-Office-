import { demoStore } from '../phase1/demoStore';
import {
  buildDefaultLaoPolicyVersions,
  buildLifecycleLedgerEntries,
  calculatePreciseLeaveDuration,
  canActivateLeavePolicyVersion,
  classifyApprovedLeaveForAttendance,
  computeLeavePayrollImpact,
  daysToMinutes,
  DEFAULT_STANDARD_DAY_MINUTES,
  detectLeaveDateOverlap,
  evaluateEmployeeLeaveEligibility,
  formatDaysFixed,
  getTodayVientianeIso,
  LAO_LEAVE_TYPE_CATALOG,
  minutesToDaysDecimal,
  reconcileLeaveBalanceFromLedger,
  resolveActivePolicyVersion,
  resolveRequiredApprovalSteps,
  sanitizeLeaveExportCell,
  sanitizeLeaveNotificationMessage,
} from './leaveComplianceEngine';
import {
  EmployeeWorkScheduleRecord,
  HolidayCalendarRecord,
  LeaveAdjustmentRecord,
  LeaveApprovalDecisionAction,
  LeaveApprovalStepRecord,
  LeaveAttachmentRecord,
  LeaveAttendanceConflictRecord,
  LeaveBalanceDetailedRecord,
  LeaveBalanceLedgerRecord,
  LeaveCalculationPreview,
  LeaveDurationMode,
  LeaveNotificationOutboxRecord,
  LeaveOverviewPayload,
  LeavePayrollImpactRow,
  LeavePolicyVersionRecord,
  LeaveReportCode,
  LeaveReportResult,
  LeaveRequestDetailedRecord,
  LeaveRequestWorkflowStatus,
  PersonalLeaveLegalEvent,
} from './types';

/**
 * Isolated In-Memory Demo Store for V4.2 Lao Labour Law Leave Management.
 * Active ONLY in Demo Preview Mode (`mode === 'demo'`). Never touches Cloud SQL.
 */

export interface CompliantLeaveTypeView {
  id: string;
  code: string;
  canonicalCode: string;
  nameLo: string;
  nameEn: string;
  isPaid: boolean;
  requiresAttachment: boolean;
  allowHalfDay: boolean;
  allowHourly: boolean;
  isMedicalConfidential: boolean;
  category: 'STATUTORY' | 'ENTERPRISE_BENEFIT';
  legalReference: string;
  status: string;
}

const DEMO_ACTOR_USER_ID = 'demo-user-md';
const DEMO_ACTOR_EMAIL = 'md.demo@lhse.la';

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

const demoLeaveTypes: CompliantLeaveTypeView[] = LAO_LEAVE_TYPE_CATALOG.map((c) => ({
  id: `lt-${c.code.toLowerCase()}`,
  code: c.code,
  canonicalCode: c.code,
  nameLo: c.nameLo,
  nameEn: c.nameEn,
  isPaid: c.isPaid,
  requiresAttachment: c.requiresAttachment,
  allowHalfDay: c.allowHalfDay,
  allowHourly: c.allowHourly,
  isMedicalConfidential: c.isMedicalConfidential,
  category: c.category,
  legalReference: c.legalReference,
  status: 'ACTIVE',
}));

const typeIdByCode = new Map(demoLeaveTypes.map((t) => [t.code, t.id]));

let demoPolicies: LeavePolicyVersionRecord[] = buildDefaultLaoPolicyVersions(typeIdByCode, false).map((p) => {
  // In Demo Preview, pre-approve Annual, Sick, Personal, Maternity & Unpaid so interactive demo flows work immediately,
  // while leaving enterprise & special statutory rules as LEGAL_REVIEW_REQUIRED to demonstrate governance controls.
  if (['ANNUAL_LEAVE', 'SICK_LEAVE', 'PERSONAL_LEAVE', 'MATERNITY_LEAVE', 'UNPAID_LEAVE'].includes(p.leaveTypeCode)) {
    return {
      ...p,
      legalVerificationStatus: 'HR_LEGAL_APPROVED',
      verifiedByEmail: 'hr.legal.demo@lhse.la',
      verifiedAt: '2026-01-02T02:00:00.000Z',
      verificationNotes: 'Demo Preview baseline verified against Lao Labour Law No. 43/NA (24 Dec 2013).',
      isActive: true,
    };
  }
  return p;
});

let demoHolidays: HolidayCalendarRecord[] = [
  { id: 'hol-2026-01', officeId: null, holidayDate: '2026-01-01', year: 2026, nameLo: 'ວັນຂຶ້ນປີໃໝ່ສາກົນ', nameEn: 'International New Year Day', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-02', officeId: null, holidayDate: '2026-03-08', year: 2026, nameLo: 'ວັນແມ່ຍິງສາກົນ', nameEn: 'International Women’s Day', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-03', officeId: null, holidayDate: '2026-03-09', year: 2026, nameLo: 'ວັນພັກຊົດເຊີຍ ວັນແມ່ຍິງສາກົນ', nameEn: 'Substitute Holiday (Women’s Day)', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-04', officeId: null, holidayDate: '2026-04-14', year: 2026, nameLo: 'ບຸນປີໃໝ່ລາວ (ວັນສັງຂານລ່ວງ)', nameEn: 'Lao New Year (Day 1)', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-05', officeId: null, holidayDate: '2026-04-15', year: 2026, nameLo: 'ບຸນປີໃໝ່ລາວ (ວັນເນົາ)', nameEn: 'Lao New Year (Day 2)', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-06', officeId: null, holidayDate: '2026-04-16', year: 2026, nameLo: 'ບຸນປີໃໝ່ລາວ (ວັນສັງຂານຂຶ້ນ)', nameEn: 'Lao New Year (Day 3)', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-07', officeId: null, holidayDate: '2026-05-01', year: 2026, nameLo: 'ວັນກຳມະກອນສາກົນ', nameEn: 'International Labour Day', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
  { id: 'hol-2026-08', officeId: null, holidayDate: '2026-10-27', year: 2026, nameLo: 'ບຸນອອກພັນສາ (ພັກປະເພນີ/ອົງກອນ)', nameEn: 'Boun Ok Phansa (Customary)', isPaidHoliday: true, isNational: false, status: 'ACTIVE' },
  { id: 'hol-2026-09', officeId: null, holidayDate: '2026-12-02', year: 2026, nameLo: 'ວັນຊາດ ສປປ ລາວ', nameEn: 'Lao National Day', isPaidHoliday: true, isNational: true, status: 'ACTIVE' },
];

let demoSchedules: EmployeeWorkScheduleRecord[] = [];
let demoLedger: LeaveBalanceLedgerRecord[] = [];
let demoRequests: LeaveRequestDetailedRecord[] = [];
let demoAdjustments: LeaveAdjustmentRecord[] = [];
let demoOutbox: LeaveNotificationOutboxRecord[] = [];
let seeded = false;

function ensureSeeded() {
  if (seeded) return;
  const emps = demoStore.listEmployees();
  if (emps.length === 0) return;
  seeded = true;

  demoSchedules = emps.map((e, idx) => ({
    id: `sched-${e.id}`,
    employeeId: e.id,
    employmentClassification: e.employmentType === 'CONTRACT' ? 'FIXED_TERM_CONTRACT' : 'MONTHLY_SALARIED',
    workDaysMask: idx === 2 ? '1,2,3,4,5,6' : '1,2,3,4,5',
    standardDailyMinutes: DEFAULT_STANDARD_DAY_MINUTES,
    hazardClassification: idx === 2 ? 'HAZARDOUS_APPROVED' : 'STANDARD',
    hazardApprovedBy: idx === 2 ? 'hr.manager@lhse.la' : null,
    hazardApprovedAt: idx === 2 ? '2026-01-05T03:00:00.000Z' : null,
    gender: idx === 1 ? 'FEMALE' : 'MALE',
    reportingManagerEmployeeId: idx > 0 ? emps[0].id : null,
    needsHrVerification: !e.hireDate,
    verificationIssues: !e.hireDate ? ['MISSING_HIRE_DATE'] : [],
  }));

  const annualId = typeIdByCode.get('ANNUAL_LEAVE')!;
  const sickId = typeIdByCode.get('SICK_LEAVE')!;
  const personalId = typeIdByCode.get('PERSONAL_LEAVE')!;

  // Seed opening + annual entitlements in append-only ledger
  emps.forEach((e, idx) => {
    const sched = demoSchedules[idx];
    const entitledAnnual = sched.hazardClassification === 'HAZARDOUS_APPROVED' ? 18 : 15;
    demoLedger.push(
      {
        id: uid('led'),
        employeeId: e.id,
        leaveTypeId: annualId,
        leaveYear: 2026,
        leaveRequestId: null,
        entryType: 'ENTITLEMENT_GRANT',
        deltaMinutes: daysToMinutes(entitledAnnual),
        deltaDays: formatDaysFixed(entitledAnnual),
        idempotencyKey: `SEED:ENT:${e.id}:ANNUAL:2026`,
        policyVersionId: demoPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')?.id ?? null,
        reason: `ສິດພັກປະຈຳປີ 2026 ຕາມມາດຕາ 57 (${entitledAnnual} ວັນ)`,
        actorUserId: DEMO_ACTOR_USER_ID,
        createdAt: '2026-01-02T02:00:00.000Z',
      },
      {
        id: uid('led'),
        employeeId: e.id,
        leaveTypeId: annualId,
        leaveYear: 2026,
        leaveRequestId: null,
        entryType: 'CARRY_FORWARD',
        deltaMinutes: daysToMinutes(idx === 0 ? 3 : 2),
        deltaDays: formatDaysFixed(idx === 0 ? 3 : 2),
        idempotencyKey: `SEED:CF:${e.id}:ANNUAL:2026`,
        policyVersionId: null,
        reason: 'ຍອດຍົກມາຈາກປີ 2025 (HR Approved)',
        actorUserId: DEMO_ACTOR_USER_ID,
        createdAt: '2026-01-02T02:05:00.000Z',
      },
      {
        id: uid('led'),
        employeeId: e.id,
        leaveTypeId: sickId,
        leaveYear: 2026,
        leaveRequestId: null,
        entryType: 'ENTITLEMENT_GRANT',
        deltaMinutes: daysToMinutes(30),
        deltaDays: '30.00',
        idempotencyKey: `SEED:ENT:${e.id}:SICK:2026`,
        policyVersionId: demoPolicies.find((p) => p.leaveTypeCode === 'SICK_LEAVE')?.id ?? null,
        reason: 'ສິດລາປ່ວຍ 30 ວັນ ຕາມມາດຕາ 56',
        actorUserId: DEMO_ACTOR_USER_ID,
        createdAt: '2026-01-02T02:00:00.000Z',
      },
    );
  });

  // Seed realistic leave requests across statuses
  const emp0 = emps[0];
  const emp1 = emps[1] ?? emps[0];
  const emp2 = emps[2] ?? emps[0];

  const req1Id = 'lvr-demo-01';
  const req1Dur = calculatePreciseLeaveDuration({
    startDate: '2026-04-13',
    endDate: '2026-04-20',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: demoHolidays,
  });
  demoRequests.push({
    id: req1Id,
    requestCode: 'LVR-2026-A101',
    employeeId: emp0.id,
    officeId: emp0.officeId,
    departmentId: emp0.departmentId,
    leaveTypeId: annualId,
    leaveTypeCode: 'ANNUAL_LEAVE',
    leaveTypeNameLo: 'ພັກປະຈຳປີ',
    leaveTypeNameEn: 'Annual Leave',
    startDate: '2026-04-13',
    endDate: '2026-04-20',
    isHalfDay: false,
    durationMode: 'FULL_DAY',
    totalDays: formatDaysFixed(req1Dur.totalDays),
    requestedMinutes: req1Dur.totalMinutes,
    hourlyHours: null,
    personalEventType: null,
    reason: 'ພັກຜ່ອນຄອບຄົວຊ່ວງບຸນປີໃໝ່ລາວ (ຕັດວັນພັກລັດຖະການ 14–16 ເມສາ ອັດຕະໂນມັດ)',
    requesterUserId: 'demo-user-emp0',
    workflowRequestId: null,
    decisionByUserId: DEMO_ACTOR_USER_ID,
    decisionReason: 'ອະນຸມັດຕາມແຜນງານພະແນກ',
    decidedAt: '2026-04-08T04:15:00.000Z',
    status: 'COMPLETED',
    version: 2,
    createdAt: '2026-04-05T02:10:00.000Z',
    isEmergency: false,
    currentApprovalStep: 2,
    requiredApprovalSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
    policyVersionId: demoPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')?.id ?? null,
    policyLegalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 57',
    idempotencyKey: 'SEED-REQ-1',
    days: req1Dur.days,
    approvals: [
      {
        id: 'apr-demo-01',
        leaveRequestId: req1Id,
        stepOrder: 1,
        stepRole: 'DEPT_MANAGER',
        actorUserId: 'demo-mgr-01',
        actorEmail: 'dept.manager@lhse.la',
        actorRole: 'DEPT_MANAGER',
        action: 'APPROVE',
        delegatedToUserId: null,
        comment: 'ເຫັນດີອະນຸມັດ',
        isEmergencyOverride: false,
        decidedAt: '2026-04-06T03:00:00.000Z',
      },
      {
        id: 'apr-demo-02',
        leaveRequestId: req1Id,
        stepOrder: 2,
        stepRole: 'HR_VERIFICATION',
        actorUserId: 'demo-hr-01',
        actorEmail: 'hr.manager@lhse.la',
        actorRole: 'HR_MANAGER',
        action: 'APPROVE',
        delegatedToUserId: null,
        comment: 'ກວດສອບຍອດ ແລະ ອະນຸມັດຄົບຖ້ວນ',
        isEmergencyOverride: false,
        decidedAt: '2026-04-08T04:15:00.000Z',
      },
    ],
    attachments: [],
  });
  demoLedger.push({
    id: uid('led'),
    employeeId: emp0.id,
    leaveTypeId: annualId,
    leaveYear: 2026,
    leaveRequestId: req1Id,
    entryType: 'CONSUMPTION',
    deltaMinutes: -req1Dur.totalMinutes,
    deltaDays: formatDaysFixed(-req1Dur.totalDays),
    idempotencyKey: `SEED:CONSUME:${req1Id}`,
    policyVersionId: null,
    reason: 'ຕັດຍອດພັກປະຈຳປີທີ່ໃຊ້ແລ້ວ LVR-2026-A101',
    actorUserId: 'demo-hr-01',
    createdAt: '2026-04-21T02:00:00.000Z',
  });

  // Pending request for Approval Queue testing
  const req2Id = 'lvr-demo-02';
  const todayIso = getTodayVientianeIso();
  const futureStart = '2026-12-07';
  const futureEnd = '2026-12-09';
  const req2Dur = calculatePreciseLeaveDuration({
    startDate: futureStart,
    endDate: futureEnd,
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: demoHolidays,
  });
  demoRequests.push({
    id: req2Id,
    requestCode: 'LVR-2026-B204',
    employeeId: emp1.id,
    officeId: emp1.officeId,
    departmentId: emp1.departmentId,
    leaveTypeId: annualId,
    leaveTypeCode: 'ANNUAL_LEAVE',
    leaveTypeNameLo: 'ພັກປະຈຳປີ',
    leaveTypeNameEn: 'Annual Leave',
    startDate: futureStart,
    endDate: futureEnd,
    isHalfDay: false,
    durationMode: 'FULL_DAY',
    totalDays: formatDaysFixed(req2Dur.totalDays),
    requestedMinutes: req2Dur.totalMinutes,
    hourlyHours: null,
    personalEventType: null,
    reason: 'ຂໍລາພັກປະຈຳປີ 3 ວັນ ເພື່ອເດີນທາງໄປຕ່າງແຂວງ (ມອບໝາຍວຽກແລ້ວ)',
    requesterUserId: 'demo-user-emp1',
    workflowRequestId: null,
    decisionByUserId: null,
    decisionReason: null,
    decidedAt: null,
    status: 'SUBMITTED',
    version: 1,
    createdAt: `${todayIso}T02:30:00.000Z`,
    isEmergency: false,
    currentApprovalStep: 1,
    requiredApprovalSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
    policyVersionId: demoPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')?.id ?? null,
    policyLegalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 57',
    idempotencyKey: 'SEED-REQ-2',
    days: req2Dur.days,
    approvals: [],
    attachments: [],
  });
  demoLedger.push({
    id: uid('led'),
    employeeId: emp1.id,
    leaveTypeId: annualId,
    leaveYear: 2026,
    leaveRequestId: req2Id,
    entryType: 'PENDING_RESERVATION',
    deltaMinutes: -req2Dur.totalMinutes,
    deltaDays: formatDaysFixed(-req2Dur.totalDays),
    idempotencyKey: `SEED:PENDING:${req2Id}`,
    policyVersionId: null,
    reason: 'ຈອງຍອດລໍຖ້າອະນຸມັດ LVR-2026-B204',
    actorUserId: 'demo-user-emp1',
    createdAt: `${todayIso}T02:30:00.000Z`,
  });

  // Approved Sick Leave with Confidential Medical Certificate
  const req3Id = 'lvr-demo-03';
  const req3Dur = calculatePreciseLeaveDuration({
    startDate: '2026-11-18',
    endDate: '2026-11-19',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5,6',
    holidays: demoHolidays,
  });
  demoRequests.push({
    id: req3Id,
    requestCode: 'LVR-2026-S309',
    employeeId: emp2.id,
    officeId: emp2.officeId,
    departmentId: emp2.departmentId,
    leaveTypeId: sickId,
    leaveTypeCode: 'SICK_LEAVE',
    leaveTypeNameLo: 'ລາປ່ວຍ',
    leaveTypeNameEn: 'Sick Leave',
    startDate: '2026-11-18',
    endDate: '2026-11-19',
    isHalfDay: false,
    durationMode: 'FULL_DAY',
    totalDays: formatDaysFixed(req3Dur.totalDays),
    requestedMinutes: req3Dur.totalMinutes,
    hourlyHours: null,
    personalEventType: null,
    reason: 'ລາປ່ວຍພັກຟື້ນຕາມໃບສັ່ງແພດໂຮງໝໍມິດຕະພາບ',
    requesterUserId: 'demo-user-emp2',
    workflowRequestId: null,
    decisionByUserId: 'demo-hr-01',
    decisionReason: 'ໄດ້ຮັບໃບຢັ້ງຢືນແພດຄົບຖ້ວນ — ອະນຸມັດ',
    decidedAt: '2026-11-18T03:00:00.000Z',
    status: 'APPROVED',
    version: 2,
    createdAt: '2026-11-18T01:45:00.000Z',
    isEmergency: false,
    currentApprovalStep: 2,
    requiredApprovalSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
    policyVersionId: demoPolicies.find((p) => p.leaveTypeCode === 'SICK_LEAVE')?.id ?? null,
    policyLegalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 56',
    idempotencyKey: 'SEED-REQ-3',
    days: req3Dur.days,
    approvals: [
      {
        id: 'apr-demo-03',
        leaveRequestId: req3Id,
        stepOrder: 1,
        stepRole: 'HR_VERIFICATION',
        actorUserId: 'demo-hr-01',
        actorEmail: 'hr.manager@lhse.la',
        actorRole: 'HR_MANAGER',
        action: 'APPROVE',
        delegatedToUserId: null,
        comment: 'ກວດສອບໃບຢັ້ງຢືນແພດແລ້ວ',
        isEmergencyOverride: false,
        decidedAt: '2026-11-18T03:00:00.000Z',
      },
    ],
    attachments: [
      {
        id: 'att-demo-01',
        leaveRequestId: req3Id,
        fileName: 'medical_certificate_mittaphab_20261118.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 184320,
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        documentCategory: 'MEDICAL_CERTIFICATE',
        isMedicalConfidential: true,
        scanStatus: 'CLEAN',
        uploadedByUserId: 'demo-user-emp2',
        uploadedAt: '2026-11-18T01:46:00.000Z',
        redacted: false,
      },
    ],
  });
  demoLedger.push({
    id: uid('led'),
    employeeId: emp2.id,
    leaveTypeId: sickId,
    leaveYear: 2026,
    leaveRequestId: req3Id,
    entryType: 'APPROVAL_COMMITMENT',
    deltaMinutes: -req3Dur.totalMinutes,
    deltaDays: formatDaysFixed(-req3Dur.totalDays),
    idempotencyKey: `SEED:APPROVE:${req3Id}`,
    policyVersionId: null,
    reason: 'ອະນຸມັດລາປ່ວຍ LVR-2026-S309',
    actorUserId: 'demo-hr-01',
    createdAt: '2026-11-18T03:00:00.000Z',
  });

  // Draft Personal Leave (Art. 58)
  const req4Id = 'lvr-demo-04';
  const req4Dur = calculatePreciseLeaveDuration({
    startDate: '2026-12-14',
    endDate: '2026-12-16',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: demoHolidays,
  });
  demoRequests.push({
    id: req4Id,
    requestCode: 'LVR-2026-P405',
    employeeId: emp0.id,
    officeId: emp0.officeId,
    departmentId: emp0.departmentId,
    leaveTypeId: personalId,
    leaveTypeCode: 'PERSONAL_LEAVE',
    leaveTypeNameLo: 'ລາກິດສ່ວນຕົວ (ມາດຕາ 58)',
    leaveTypeNameEn: 'Personal / Compassionate Leave (Art. 58)',
    startDate: '2026-12-14',
    endDate: '2026-12-16',
    isHalfDay: false,
    durationMode: 'FULL_DAY',
    totalDays: formatDaysFixed(req4Dur.totalDays),
    requestedMinutes: req4Dur.totalMinutes,
    hourlyHours: null,
    personalEventType: 'EMPLOYEE_MARRIAGE',
    reason: 'ຮ່າງຄຳຂໍລາກິດແຕ່ງດອງ 3 ວັນ (ມາດຕາ 58 — ບໍ່ຫັກຈາກພັກປະຈຳປີ)',
    requesterUserId: DEMO_ACTOR_USER_ID,
    workflowRequestId: null,
    decisionByUserId: null,
    decisionReason: null,
    decidedAt: null,
    status: 'DRAFT',
    version: 1,
    createdAt: `${todayIso}T03:00:00.000Z`,
    isEmergency: false,
    currentApprovalStep: 0,
    requiredApprovalSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
    policyVersionId: demoPolicies.find((p) => p.leaveTypeCode === 'PERSONAL_LEAVE')?.id ?? null,
    policyLegalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 58',
    idempotencyKey: 'SEED-REQ-4',
    days: req4Dur.days,
    approvals: [],
    attachments: [],
  });
}

function pushNotification(req: LeaveRequestDetailedRecord, eventType: string) {
  const emp = demoStore.listEmployees().find((e) => e.id === req.employeeId);
  const pol = demoPolicies.find((p) => p.leaveTypeCode === req.leaveTypeCode);
  const msg = sanitizeLeaveNotificationMessage({
    requestCode: req.requestCode,
    employeeNameLo: emp?.fullNameLo ?? req.employeeId,
    employeeNameEn: emp?.fullNameEn ?? req.employeeId,
    leaveTypeCode: req.leaveTypeCode,
    isMedicalConfidential: pol?.isMedicalConfidential ?? false,
    startDate: req.startDate,
    endDate: req.endDate,
    totalDays: req.totalDays,
    eventAction: eventType,
  });
  demoOutbox = [
    {
      id: uid('ntf'),
      eventType,
      recipientUserId: req.requesterUserId ?? DEMO_ACTOR_USER_ID,
      channel: 'IN_APP',
      titleLo: msg.titleLo,
      titleEn: msg.titleEn,
      messageLo: msg.messageLo,
      messageEn: msg.messageEn,
      medicalSanitized: true,
      retryCount: 0,
      status: 'DELIVERED',
      createdAt: new Date().toISOString(),
    },
    ...demoOutbox,
  ];
}

export const leaveDemoStore = {
  listCompliantTypes(): CompliantLeaveTypeView[] {
    ensureSeeded();
    return [...demoLeaveTypes];
  },

  listHolidays(): HolidayCalendarRecord[] {
    ensureSeeded();
    return [...demoHolidays].sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
  },

  addHoliday(data: { officeId?: string | null; holidayDate: string; nameLo: string; nameEn: string; isPaidHoliday: boolean; isNational: boolean }): HolidayCalendarRecord {
    ensureSeeded();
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
    demoHolidays = [...demoHolidays, created].sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
    return created;
  },

  listPolicies(): LeavePolicyVersionRecord[] {
    ensureSeeded();
    return [...demoPolicies];
  },

  createPolicyVersion(data: Partial<LeavePolicyVersionRecord> & { leaveTypeId: string; leaveTypeCode: string }): LeavePolicyVersionRecord {
    ensureSeeded();
    const prev = demoPolicies.filter((p) => p.leaveTypeCode === data.leaveTypeCode);
    const nextVer = Math.max(0, ...prev.map((p) => p.versionNumber)) + 1;
    const base = prev[0];
    const created: LeavePolicyVersionRecord = {
      ...(base ?? demoPolicies[0]),
      ...data,
      id: uid('lpv'),
      versionNumber: nextVer,
      entitlementDays: formatDaysFixed(Number(data.entitlementDays ?? 15)),
      maxCarryForwardDays: formatDaysFixed(Number(data.maxCarryForwardDays ?? 0)),
      legalVerificationStatus: 'LEGAL_REVIEW_REQUIRED',
      verifiedByEmail: null,
      verifiedAt: null,
      verificationNotes: 'Pending HR & Legal verification against Lao Official Gazette.',
      isActive: false,
    };
    demoPolicies = [created, ...demoPolicies];
    return created;
  },

  verifyPolicyVersion(id: string, verificationStatus: 'HR_LEGAL_APPROVED' | 'LEGAL_REVIEW_REQUIRED', notes: string, activateNow: boolean): LeavePolicyVersionRecord {
    ensureSeeded();
    const target = demoPolicies.find((p) => p.id === id);
    if (!target) throw new Error('Leave policy version not found');
    if (activateNow) {
      const check = canActivateLeavePolicyVersion({
        legalVerificationStatus: verificationStatus,
        legalReference: target.legalReference,
        officialSourceUrl: target.officialSourceUrl,
      });
      if (!check.allowed) throw new Error(check.reason);
    }
    demoPolicies = demoPolicies.map((p) => {
      if (activateNow && verificationStatus === 'HR_LEGAL_APPROVED' && p.leaveTypeCode === target.leaveTypeCode && p.id !== target.id && p.isActive) {
        return { ...p, isActive: false, legalVerificationStatus: 'SUPERSEDED' };
      }
      if (p.id === id) {
        return {
          ...p,
          legalVerificationStatus: verificationStatus,
          verifiedByEmail: verificationStatus === 'HR_LEGAL_APPROVED' ? DEMO_ACTOR_EMAIL : null,
          verifiedAt: verificationStatus === 'HR_LEGAL_APPROVED' ? new Date().toISOString() : null,
          verificationNotes: notes,
          isActive: activateNow && verificationStatus === 'HR_LEGAL_APPROVED',
        };
      }
      return p;
    });
    return demoPolicies.find((p) => p.id === id)!;
  },

  listWorkSchedules(): EmployeeWorkScheduleRecord[] {
    ensureSeeded();
    return [...demoSchedules];
  },

  upsertWorkSchedule(employeeId: string, patch: Partial<EmployeeWorkScheduleRecord>): EmployeeWorkScheduleRecord {
    ensureSeeded();
    const idx = demoSchedules.findIndex((s) => s.employeeId === employeeId);
    const cur: EmployeeWorkScheduleRecord =
      idx >= 0
        ? demoSchedules[idx]
        : {
            id: `sched-${employeeId}`,
            employeeId,
            employmentClassification: 'MONTHLY_SALARIED',
            workDaysMask: '1,2,3,4,5',
            standardDailyMinutes: DEFAULT_STANDARD_DAY_MINUTES,
            hazardClassification: 'STANDARD',
            hazardApprovedBy: null,
            hazardApprovedAt: null,
            gender: 'UNSPECIFIED',
            reportingManagerEmployeeId: null,
            needsHrVerification: false,
            verificationIssues: [],
          };
    const next: EmployeeWorkScheduleRecord = {
      ...cur,
      ...patch,
      hazardApprovedBy: patch.hazardClassification === 'HAZARDOUS_APPROVED' ? DEMO_ACTOR_EMAIL : patch.hazardClassification === 'STANDARD' ? null : cur.hazardApprovedBy,
      hazardApprovedAt: patch.hazardClassification === 'HAZARDOUS_APPROVED' ? new Date().toISOString() : patch.hazardClassification === 'STANDARD' ? null : cur.hazardApprovedAt,
    };
    if (idx >= 0) demoSchedules[idx] = next;
    else demoSchedules = [next, ...demoSchedules];
    return next;
  },

  listBalances(year = 2026): LeaveBalanceDetailedRecord[] {
    ensureSeeded();
    const emps = demoStore.listEmployees();
    const trackedTypeIds = [typeIdByCode.get('ANNUAL_LEAVE')!, typeIdByCode.get('SICK_LEAVE')!];
    const rows: LeaveBalanceDetailedRecord[] = [];

    for (const emp of emps) {
      const sched = demoSchedules.find((s) => s.employeeId === emp.id);
      for (const ltId of trackedTypeIds) {
        const lt = demoLeaveTypes.find((t) => t.id === ltId)!;
        const pol = demoPolicies.find((p) => p.leaveTypeCode === lt.code && p.isActive) ?? demoPolicies.find((p) => p.leaveTypeCode === lt.code)!;
        const entries = demoLedger.filter((e) => e.employeeId === emp.id && e.leaveTypeId === ltId && e.leaveYear === year);
        const rec = reconcileLeaveBalanceFromLedger(
          entries.map((e) => ({ entryType: e.entryType, deltaMinutes: e.deltaMinutes })),
          sched?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
        );
        const elig = evaluateEmployeeLeaveEligibility({
          employee: {
            employeeId: emp.id,
            hireDate: emp.hireDate,
            employmentStatus: emp.status,
            employmentClassification: sched?.employmentClassification ?? 'MONTHLY_SALARIED',
            hazardClassification: sched?.hazardClassification ?? 'STANDARD',
            hazardApprovedBy: sched?.hazardApprovedBy ?? null,
            workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
            gender: sched?.gender ?? 'UNSPECIFIED',
          },
          policy: pol,
          asOfDate: `${year}-12-31`,
        });

        rows.push({
          id: `bal-${emp.id}-${lt.code}-${year}`,
          employeeId: emp.id,
          officeId: emp.officeId,
          departmentId: emp.departmentId,
          leaveTypeId: ltId,
          leaveYear: year,
          entitledDays: formatDaysFixed(rec.entitledDays),
          carriedForwardDays: formatDaysFixed(rec.carriedForwardDays),
          usedDays: formatDaysFixed(rec.usedDays),
          pendingDays: formatDaysFixed(rec.pendingDays),
          remainingDays: formatDaysFixed(rec.availableDays),
          leaveTypeCode: lt.code,
          leaveTypeNameLo: lt.nameLo,
          leaveTypeNameEn: lt.nameEn,
          openingBalanceDays: formatDaysFixed(rec.openingBalanceDays),
          approvedFutureDays: formatDaysFixed(rec.approvedFutureDays),
          manualAdjustmentDays: formatDaysFixed(rec.manualAdjustmentNetDays),
          settledOrExpiredDays: formatDaysFixed(rec.settledOrExpiredDays),
          availableDays: formatDaysFixed(rec.availableDays),
          ledgerReconciled: true,
          ledgerDeltaDays: '0.00',
          eligibilityStatus: elig.needsHrVerification ? 'HR_VERIFICATION_REQUIRED' : elig.eligible ? 'ELIGIBLE' : 'INELIGIBLE_SERVICE',
          eligibilityNoteLo: elig.noteLo,
          eligibilityNoteEn: elig.noteEn,
        });
      }
    }
    return rows;
  },

  listLedger(filters?: { employeeId?: string; leaveYear?: number }): LeaveBalanceLedgerRecord[] {
    ensureSeeded();
    return demoLedger
      .filter((r) => (!filters?.employeeId || r.employeeId === filters.employeeId) && (!filters?.leaveYear || r.leaveYear === filters.leaveYear))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  previewLeave(data: {
    employeeId: string;
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    durationMode: LeaveDurationMode;
    hourlyHours?: number | null;
    personalEventType?: PersonalLeaveLegalEvent | null;
    excludeRequestId?: string;
  }): LeaveCalculationPreview {
    ensureSeeded();
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId) ?? demoStore.listEmployees()[0];
    const lt = demoLeaveTypes.find((t) => t.id === data.leaveTypeId) ?? demoLeaveTypes[0];
    const pol =
      resolveActivePolicyVersion(demoPolicies, lt.code, data.startDate, true) ??
      demoPolicies.find((p) => p.leaveTypeCode === lt.code) ??
      demoPolicies[0];
    const sched = demoSchedules.find((s) => s.employeeId === emp.id);

    const elig = evaluateEmployeeLeaveEligibility({
      employee: {
        employeeId: emp.id,
        hireDate: emp.hireDate,
        employmentStatus: emp.status,
        employmentClassification: sched?.employmentClassification ?? 'MONTHLY_SALARIED',
        hazardClassification: sched?.hazardClassification ?? 'STANDARD',
        hazardApprovedBy: sched?.hazardApprovedBy ?? null,
        workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
        gender: sched?.gender ?? 'UNSPECIFIED',
      },
      policy: pol,
      asOfDate: data.startDate,
    });

    const dur = calculatePreciseLeaveDuration({
      startDate: data.startDate,
      endDate: data.endDate,
      durationMode: data.durationMode,
      hourlyHours: data.hourlyHours,
      countingMethod: pol.countingMethod,
      workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
      standardDailyMinutes: sched?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
      holidays: demoHolidays,
      employeeOfficeId: emp.officeId,
      allowHalfDay: lt.allowHalfDay,
      allowHourly: lt.allowHourly,
      maxHourlyPerDay: pol.maxHourlyPerDay ? Number(pol.maxHourlyPerDay) : null,
    });

    const year = Number(data.startDate.slice(0, 4)) || 2026;
    const entries = demoLedger.filter((e) => e.employeeId === emp.id && e.leaveTypeId === lt.id && e.leaveYear === year);
    const availableBeforeDays =
      entries.length > 0
        ? reconcileLeaveBalanceFromLedger(entries.map((e) => ({ entryType: e.entryType, deltaMinutes: e.deltaMinutes }))).availableDays
        : elig.entitledDays;

    const overlap = detectLeaveDateOverlap(
      demoRequests
        .filter((r) => r.employeeId === emp.id)
        .map((r) => ({ id: r.id, startDate: r.startDate, endDate: r.endDate, status: r.status, durationMode: r.durationMode })),
      data.startDate,
      data.endDate,
      data.durationMode,
      data.excludeRequestId,
    );

    const warnings: string[] = [];
    if (pol.legalVerificationStatus !== 'HR_LEGAL_APPROVED') {
      warnings.push('LEGAL_REVIEW_REQUIRED: ນະໂຍບາຍນີ້ຍັງລໍຖ້າ HR/Legal ຢືນຢັນໃນແຖບຕັ້ງຄ່ານະໂຍບາຍ.');
    }
    if (elig.needsHrVerification) warnings.push(elig.noteLo);
    if (overlap.hasOverlap) warnings.push('ວັນທີທີ່ເລືອກຊ້ອນທັບກັບຄຳຂໍລາພັກທີ່ມີຢູ່ແລ້ວ.');
    if (pol.requiresMedicalCertificate) warnings.push('ປະເພດການລາພັກນີ້ຕ້ອງແນບໃບຢັ້ງຢືນແພດ (ປົກປ້ອງຄວາມລັບທາງການແພດ).');

    const requiresBalanceCheck =
      pol.salaryTreatment !== 'UNPAID' && pol.countingMethod !== 'PER_EVENT' && lt.code !== 'NURSING_BREAK' && lt.code !== 'CHILD_VACCINATION_LEAVE';

    let valid = dur.valid && !overlap.hasOverlap;
    let code = dur.valid ? (overlap.hasOverlap ? 'LEAVE_OVERLAP_DETECTED' : 'PREVIEW_OK') : dur.code;
    let error = dur.error ?? (overlap.hasOverlap ? 'ວັນທີຊ້ອນທັບກັບໃບລາພັກທີ່ມີຢູ່ແລ້ວ.' : undefined);

    if (valid && requiresBalanceCheck && dur.totalDays > availableBeforeDays) {
      valid = false;
      code = 'INSUFFICIENT_LEAVE_BALANCE';
      error = `ຈຳນວນວັນທີ່ຂໍ (${dur.totalDays} ວັນ) ເກີນຍອດຄົງເຫຼືອທີ່ໃຊ້ໄດ້ (${availableBeforeDays} ວັນ).`;
    }

    return {
      valid,
      code,
      error,
      leaveTypeCode: lt.code,
      countingMethod: pol.countingMethod,
      totalDays: dur.totalDays,
      totalMinutes: dur.totalMinutes,
      excludedWeekendDays: dur.excludedWeekendDays,
      excludedHolidayDays: dur.excludedHolidayDays,
      yearlyBreakdown: dur.yearlyBreakdown,
      days: dur.days,
      policyVersionId: pol.id,
      policyLegalReference: pol.legalReference,
      legalVerificationStatus: pol.legalVerificationStatus,
      salaryTreatment: pol.salaryTreatment,
      requiresMedicalCertificate: pol.requiresMedicalCertificate,
      requiresApprovalSteps: resolveRequiredApprovalSteps(pol, dur.totalDays),
      availableBeforeDays,
      availableAfterDays: Math.max(0, Math.round((availableBeforeDays - dur.totalDays) * 100) / 100),
      eligibility: {
        eligible: elig.eligible,
        needsHrVerification: elig.needsHrVerification,
        issues: elig.issues,
        serviceDays: elig.serviceDays,
        entitledDays: elig.entitledDays,
        noteLo: elig.noteLo,
        noteEn: elig.noteEn,
      },
      warnings,
    };
  },

  listRequests(): LeaveRequestDetailedRecord[] {
    ensureSeeded();
    return [...demoRequests];
  },

  createRequest(data: {
    employeeId: string;
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    durationMode: LeaveDurationMode;
    hourlyHours?: number | null;
    personalEventType?: PersonalLeaveLegalEvent | null;
    reason: string;
    saveAsDraft: boolean;
    isEmergency?: boolean;
  }): LeaveRequestDetailedRecord {
    ensureSeeded();
    const preview = leaveDemoStore.previewLeave(data);
    if (!data.saveAsDraft && !preview.valid) {
      throw new Error(preview.error || 'Leave request validation failed');
    }
    const emp = demoStore.listEmployees().find((e) => e.id === data.employeeId) ?? demoStore.listEmployees()[0];
    const lt = demoLeaveTypes.find((t) => t.id === data.leaveTypeId) ?? demoLeaveTypes[0];
    const id = uid('lvr');
    const code = `LVR-2026-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const status: LeaveRequestWorkflowStatus = data.saveAsDraft ? 'DRAFT' : 'SUBMITTED';

    const created: LeaveRequestDetailedRecord = {
      id,
      requestCode: code,
      employeeId: emp.id,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      leaveTypeId: lt.id,
      leaveTypeCode: lt.code,
      leaveTypeNameLo: lt.nameLo,
      leaveTypeNameEn: lt.nameEn,
      startDate: data.startDate,
      endDate: data.endDate,
      isHalfDay: data.durationMode === 'HALF_DAY_AM' || data.durationMode === 'HALF_DAY_PM',
      durationMode: data.durationMode,
      totalDays: formatDaysFixed(preview.totalDays),
      requestedMinutes: preview.totalMinutes,
      hourlyHours: data.durationMode === 'HOURLY' && data.hourlyHours ? formatDaysFixed(data.hourlyHours) : null,
      personalEventType: data.personalEventType ?? null,
      reason: data.reason.trim(),
      requesterUserId: 'demo-requester-staff',
      workflowRequestId: null,
      decisionByUserId: null,
      decisionReason: null,
      decidedAt: null,
      status,
      version: 1,
      createdAt: new Date().toISOString(),
      isEmergency: Boolean(data.isEmergency),
      currentApprovalStep: status === 'SUBMITTED' ? 1 : 0,
      requiredApprovalSteps: preview.requiresApprovalSteps,
      policyVersionId: preview.policyVersionId,
      policyLegalReference: preview.policyLegalReference,
      idempotencyKey: `DEMO:${id}`,
      days: preview.days,
      approvals: [],
      attachments: [],
    };

    demoRequests = [created, ...demoRequests];

    if (status === 'SUBMITTED') {
      const yr = Number(data.startDate.slice(0, 4)) || 2026;
      const entries = buildLifecycleLedgerEntries({
        fromStatus: null,
        toStatus: 'SUBMITTED',
        leaveRequestId: id,
        requestCode: code,
        employeeId: emp.id,
        leaveTypeId: lt.id,
        leaveYear: yr,
        requestedMinutes: preview.totalMinutes,
        policyVersionId: preview.policyVersionId,
        actorUserId: DEMO_ACTOR_USER_ID,
        reason: `Submitted ${code}`,
      });
      for (const e of entries) {
        demoLedger.push({
          ...e,
          id: uid('led'),
          createdAt: new Date().toISOString(),
        });
      }
      pushNotification(created, 'LEAVE_SUBMITTED');
    }
    return created;
  },

  updateDraft(id: string, patch: { startDate?: string; endDate?: string; durationMode?: LeaveDurationMode; reason?: string; submitNow?: boolean }): LeaveRequestDetailedRecord {
    ensureSeeded();
    const cur = demoRequests.find((r) => r.id === id);
    if (!cur) throw new Error('Leave request not found');
    if (cur.status !== 'DRAFT' && cur.status !== 'RETURNED') throw new Error('Only DRAFT or RETURNED requests can be edited.');

    const nextStart = patch.startDate ?? cur.startDate;
    const nextEnd = patch.endDate ?? cur.endDate;
    const nextMode = patch.durationMode ?? cur.durationMode;
    const preview = leaveDemoStore.previewLeave({
      employeeId: cur.employeeId,
      leaveTypeId: cur.leaveTypeId,
      startDate: nextStart,
      endDate: nextEnd,
      durationMode: nextMode,
      excludeRequestId: cur.id,
    });
    if (patch.submitNow && !preview.valid) throw new Error(preview.error || 'Leave validation failed');

    const nextStatus: LeaveRequestWorkflowStatus = patch.submitNow ? 'SUBMITTED' : 'DRAFT';
    const updated: LeaveRequestDetailedRecord = {
      ...cur,
      startDate: nextStart,
      endDate: nextEnd,
      durationMode: nextMode,
      isHalfDay: nextMode === 'HALF_DAY_AM' || nextMode === 'HALF_DAY_PM',
      totalDays: formatDaysFixed(preview.totalDays),
      requestedMinutes: preview.totalMinutes,
      reason: (patch.reason ?? cur.reason).trim(),
      status: nextStatus,
      currentApprovalStep: nextStatus === 'SUBMITTED' ? 1 : 0,
      version: cur.version + 1,
      days: preview.days,
    };
    demoRequests = demoRequests.map((r) => (r.id === id ? updated : r));

    if (nextStatus === 'SUBMITTED') {
      const yr = Number(nextStart.slice(0, 4)) || 2026;
      const entries = buildLifecycleLedgerEntries({
        fromStatus: cur.status,
        toStatus: 'SUBMITTED',
        leaveRequestId: cur.id,
        requestCode: cur.requestCode,
        employeeId: cur.employeeId,
        leaveTypeId: cur.leaveTypeId,
        leaveYear: yr,
        requestedMinutes: preview.totalMinutes,
        policyVersionId: cur.policyVersionId,
        actorUserId: DEMO_ACTOR_USER_ID,
        reason: `Submitted edited draft ${cur.requestCode}`,
      });
      for (const e of entries) {
        demoLedger.push({
          ...e,
          id: uid('led'),
          createdAt: new Date().toISOString(),
        });
      }
      pushNotification(updated, 'LEAVE_SUBMITTED');
    }
    return updated;
  },

  withdrawRequest(id: string, reason: string): LeaveRequestDetailedRecord {
    ensureSeeded();
    const cur = demoRequests.find((r) => r.id === id);
    if (!cur) throw new Error('Leave request not found');
    const wasPending = cur.status === 'SUBMITTED' || cur.status === 'UNDER_REVIEW';
    const updated: LeaveRequestDetailedRecord = {
      ...cur,
      status: 'WITHDRAWN',
      decisionReason: reason,
      decidedAt: new Date().toISOString(),
      version: cur.version + 1,
    };
    demoRequests = demoRequests.map((r) => (r.id === id ? updated : r));
    if (wasPending) {
      const yr = Number(cur.startDate.slice(0, 4)) || 2026;
      const entries = buildLifecycleLedgerEntries({
        fromStatus: cur.status,
        toStatus: 'WITHDRAWN',
        leaveRequestId: cur.id,
        requestCode: cur.requestCode,
        employeeId: cur.employeeId,
        leaveTypeId: cur.leaveTypeId,
        leaveYear: yr,
        requestedMinutes: cur.requestedMinutes,
        policyVersionId: cur.policyVersionId,
        actorUserId: DEMO_ACTOR_USER_ID,
        reason: `Withdrawn: ${reason}`,
      });
      for (const e of entries) {
        demoLedger.push({
          ...e,
          id: uid('led'),
          createdAt: new Date().toISOString(),
        });
      }
    }
    return updated;
  },

  decideRequest(id: string, action: LeaveApprovalDecisionAction, comment: string, partialCancelDates?: string[]): LeaveRequestDetailedRecord {
    ensureSeeded();
    const cur = demoRequests.find((r) => r.id === id);
    if (!cur) throw new Error('Leave request not found');
    const yr = Number(cur.startDate.slice(0, 4)) || 2026;
    let nextStatus: LeaveRequestWorkflowStatus = cur.status;
    let nextTotalDays = cur.totalDays;
    let nextMinutes = cur.requestedMinutes;
    let nextDays = cur.days ?? [];
    let transition: 'APPROVE' | 'COMPLETE' | 'REJECT' | 'RETURN' | 'CANCEL_APPROVED' | 'CANCEL_PARTIAL' | null = null;
    let cancelMins = 0;

    if (action === 'APPROVE' || action === 'EMERGENCY_APPROVE') {
      nextStatus = 'APPROVED';
      transition = 'APPROVE';
    } else if (action === 'REJECT') {
      nextStatus = 'REJECTED';
      transition = 'REJECT';
    } else if (action === 'RETURN' || action === 'REQUEST_DOCUMENTS') {
      nextStatus = 'RETURNED';
      transition = 'RETURN';
    } else if (action === 'DELEGATE') {
      nextStatus = 'UNDER_REVIEW';
    } else if (action === 'COMPLETE') {
      nextStatus = 'COMPLETED';
      transition = 'COMPLETE';
    } else if (action === 'CANCEL_APPROVED') {
      if (partialCancelDates && partialCancelDates.length > 0) {
        const set = new Set(partialCancelDates);
        cancelMins = nextDays.filter((d) => set.has(d.workDate) && d.dayStatus === 'COUNTED_LEAVE').reduce((s, d) => s + d.countedMinutes, 0);
        if (cancelMins <= 0) cancelMins = daysToMinutes(partialCancelDates.length);
        nextDays = nextDays.map((d) => (set.has(d.workDate) ? { ...d, dayStatus: 'CANCELLED_DAY', countedMinutes: 0, countedDays: '0.00' } : d));
        if (cancelMins >= cur.requestedMinutes) {
          nextStatus = 'CANCELLED';
          transition = 'CANCEL_APPROVED';
        } else {
          nextMinutes = cur.requestedMinutes - cancelMins;
          nextTotalDays = formatDaysFixed(minutesToDaysDecimal(nextMinutes));
          nextStatus = 'APPROVED';
          transition = 'CANCEL_PARTIAL';
        }
      } else {
        nextStatus = 'CANCELLED';
        transition = 'CANCEL_APPROVED';
      }
    }

    const step: LeaveApprovalStepRecord = {
      id: uid('apr'),
      leaveRequestId: cur.id,
      stepOrder: (cur.approvals?.length ?? 0) + 1,
      stepRole: action === 'EMERGENCY_APPROVE' ? 'EXECUTIVE_MD' : 'HR_VERIFICATION',
      actorUserId: DEMO_ACTOR_USER_ID,
      actorEmail: DEMO_ACTOR_EMAIL,
      actorRole: 'EXECUTIVE_MD',
      action,
      delegatedToUserId: null,
      comment,
      isEmergencyOverride: action === 'EMERGENCY_APPROVE',
      decidedAt: new Date().toISOString(),
    };

    const updated: LeaveRequestDetailedRecord = {
      ...cur,
      status: nextStatus,
      totalDays: nextTotalDays,
      requestedMinutes: nextMinutes,
      decisionReason: comment,
      decidedAt: new Date().toISOString(),
      version: cur.version + 1,
      days: nextDays,
      approvals: [...(cur.approvals ?? []), step],
    };
    demoRequests = demoRequests.map((r) => (r.id === id ? updated : r));

    if (transition) {
      const ledgerToStatus: LeaveRequestWorkflowStatus =
        transition === 'CANCEL_PARTIAL' || transition === 'CANCEL_APPROVED' ? 'CANCELLED' : nextStatus;
      const entries = buildLifecycleLedgerEntries({
        fromStatus: cur.status,
        toStatus: ledgerToStatus,
        leaveRequestId: cur.id,
        requestCode: cur.requestCode,
        employeeId: cur.employeeId,
        leaveTypeId: cur.leaveTypeId,
        leaveYear: yr,
        requestedMinutes: cur.requestedMinutes,
        cancelMinutes: transition === 'CANCEL_PARTIAL' ? cancelMins : undefined,
        policyVersionId: cur.policyVersionId,
        actorUserId: DEMO_ACTOR_USER_ID,
        reason: `${action}: ${comment}`,
      });
      for (const e of entries) {
        demoLedger.push({
          ...e,
          id: uid('led'),
          createdAt: new Date().toISOString(),
        });
      }
    }
    pushNotification(updated, `LEAVE_${action}`);
    return updated;
  },

  uploadAttachment(requestId: string, file: File, documentCategory: LeaveAttachmentRecord['documentCategory']): LeaveAttachmentRecord {
    ensureSeeded();
    const att: LeaveAttachmentRecord = {
      id: uid('att'),
      leaveRequestId: requestId,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      sizeBytes: file.size,
      sha256: `demo-sha256-${Date.now()}`,
      documentCategory,
      isMedicalConfidential: documentCategory === 'MEDICAL_CERTIFICATE' || documentCategory === 'PHYSICIAN_ORDER',
      scanStatus: 'CLEAN',
      uploadedByUserId: DEMO_ACTOR_USER_ID,
      uploadedAt: new Date().toISOString(),
      redacted: false,
    };
    demoRequests = demoRequests.map((r) => (r.id === requestId ? { ...r, attachments: [...(r.attachments ?? []), att] } : r));
    return att;
  },

  generateEntitlements(leaveYear: number, leaveTypeCode = 'ANNUAL_LEAVE') {
    ensureSeeded();
    const ltId = typeIdByCode.get(leaveTypeCode);
    const pol = resolveActivePolicyVersion(demoPolicies, leaveTypeCode, `${leaveYear}-01-01`, true);
    if (!ltId || !pol) throw new Error(`No verified active policy found for ${leaveTypeCode}`);

    const emps = demoStore.listEmployees();
    let grantedCount = 0;
    let ineligibleCount = 0;
    let flaggedHrCount = 0;

    for (const emp of emps) {
      const sched = demoSchedules.find((s) => s.employeeId === emp.id);
      const elig = evaluateEmployeeLeaveEligibility({
        employee: {
          employeeId: emp.id,
          hireDate: emp.hireDate,
          employmentStatus: emp.status,
          employmentClassification: sched?.employmentClassification ?? 'MONTHLY_SALARIED',
          hazardClassification: sched?.hazardClassification ?? 'STANDARD',
          hazardApprovedBy: sched?.hazardApprovedBy ?? null,
          workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
          gender: sched?.gender ?? 'UNSPECIFIED',
        },
        policy: pol,
        asOfDate: `${leaveYear}-01-01`,
      });
      if (elig.needsHrVerification) { flaggedHrCount += 1; continue; }
      if (!elig.eligible || elig.entitledDays <= 0) { ineligibleCount += 1; continue; }

      const key = `ENT:${emp.id}:${ltId}:${leaveYear}:v${pol.versionNumber}`;
      if (demoLedger.some((l) => l.idempotencyKey === key)) continue;

      demoLedger.push({
        id: uid('led'),
        employeeId: emp.id,
        leaveTypeId: ltId,
        leaveYear,
        leaveRequestId: null,
        entryType: 'ENTITLEMENT_GRANT',
        deltaMinutes: daysToMinutes(elig.entitledDays),
        deltaDays: formatDaysFixed(elig.entitledDays),
        idempotencyKey: key,
        policyVersionId: pol.id,
        reason: `Auto statutory grant ${leaveYear} (${pol.legalReference})`,
        actorUserId: DEMO_ACTOR_USER_ID,
        createdAt: new Date().toISOString(),
      });
      grantedCount += 1;
    }
    return { leaveYear, leaveTypeCode, grantedCount, ineligibleCount, flaggedHrCount };
  },

  listAdjustments(): LeaveAdjustmentRecord[] {
    ensureSeeded();
    return [...demoAdjustments];
  },

  createAdjustment(data: { employeeId: string; leaveTypeId: string; leaveYear: number; adjustmentType: LeaveAdjustmentRecord['adjustmentType']; deltaDays: number; reason: string }): LeaveAdjustmentRecord {
    ensureSeeded();
    if (!data.reason || data.reason.trim().length < 5) throw new Error('Documented justification (>=5 chars) is required.');
    const signed = data.adjustmentType === 'NEGATIVE' || data.adjustmentType === 'SETTLEMENT_COMPENSATION' ? -Math.abs(data.deltaDays) : Math.abs(data.deltaDays);
    const created: LeaveAdjustmentRecord = {
      id: uid('adj'),
      employeeId: data.employeeId,
      leaveTypeId: data.leaveTypeId,
      leaveYear: data.leaveYear,
      adjustmentType: data.adjustmentType,
      deltaDays: formatDaysFixed(signed),
      reason: data.reason.trim(),
      requestedByUserId: 'demo-hr-officer',
      approvedByUserId: null,
      approvedAt: null,
      status: 'PENDING_APPROVAL',
      createdAt: new Date().toISOString(),
    };
    demoAdjustments = [created, ...demoAdjustments];
    return created;
  },

  decideAdjustment(id: string, decision: 'APPROVED' | 'REJECTED', reason: string): LeaveAdjustmentRecord {
    ensureSeeded();
    const cur = demoAdjustments.find((a) => a.id === id);
    if (!cur) throw new Error('Adjustment not found');
    const updated: LeaveAdjustmentRecord = {
      ...cur,
      status: decision,
      approvedByUserId: DEMO_ACTOR_USER_ID,
      approvedAt: new Date().toISOString(),
    };
    demoAdjustments = demoAdjustments.map((a) => (a.id === id ? updated : a));

    if (decision === 'APPROVED') {
      const map: Record<LeaveAdjustmentRecord['adjustmentType'], LeaveBalanceLedgerRecord['entryType']> = {
        POSITIVE: 'ADJUSTMENT_POSITIVE',
        NEGATIVE: 'ADJUSTMENT_NEGATIVE',
        OPENING_BALANCE: 'OPENING_BALANCE',
        CARRY_FORWARD: 'CARRY_FORWARD',
        SETTLEMENT_COMPENSATION: 'SETTLEMENT_COMPENSATION',
      };
      demoLedger.push({
        id: uid('led'),
        employeeId: cur.employeeId,
        leaveTypeId: cur.leaveTypeId,
        leaveYear: cur.leaveYear,
        leaveRequestId: null,
        entryType: map[cur.adjustmentType],
        deltaMinutes: daysToMinutes(Number(cur.deltaDays)),
        deltaDays: cur.deltaDays,
        idempotencyKey: `ADJ:${cur.id}:APPROVE`,
        policyVersionId: null,
        reason: `${cur.reason} (${reason})`,
        actorUserId: DEMO_ACTOR_USER_ID,
        createdAt: new Date().toISOString(),
      });
    }
    return updated;
  },

  listAttendanceConflicts(): LeaveAttendanceConflictRecord[] {
    ensureSeeded();
    const emps = demoStore.listEmployees();
    const emp2 = emps[2] ?? emps[0];
    if (!emp2) return [];
    return [
      {
        employeeId: emp2.id,
        employeeCode: emp2.employeeCode,
        fullNameLo: emp2.fullNameLo,
        workDate: '2026-11-18',
        leaveRequestCode: 'LVR-2026-S309',
        leaveTypeCode: 'SICK_LEAVE',
        biometricCheckIn: '2026-11-18T01:05:00.000Z',
        biometricCheckOut: null,
        attendanceClassification: classifyApprovedLeaveForAttendance({ leaveTypeCode: 'SICK_LEAVE', isPaid: true, durationMode: 'FULL_DAY' }),
        conflictSeverity: 'HR_REVIEW_REQUIRED',
        messageLo: 'ພົບການສະແກນລົງເວລາ ZKTeco ໃນວັນທີ 2026-11-18 ຊຶ່ງຕົງກັບໃບລາປ່ວຍ LVR-2026-S309 (ເກັບບັນທຶກຕົ້ນສະບັບໄວ້ ແລະ ສົ່ງ HR ກວດສອບ).',
        messageEn: 'Biometric punch on 2026-11-18 overlaps approved sick leave LVR-2026-S309. Original punch preserved for HR review.',
      },
    ];
  },

  listPayrollImpact(year = 2026): LeavePayrollImpactRow[] {
    ensureSeeded();
    const emps = demoStore.listEmployees();
    return emps.map((emp, idx) => {
      const approved = demoRequests.filter((r) => r.employeeId === emp.id && (r.status === 'APPROVED' || r.status === 'COMPLETED') && r.startDate.startsWith(String(year)));
      const baseSalary = idx === 0 ? '12000000.00' : idx === 1 ? '8500000.00' : '6200000.00';
      const impact = computeLeavePayrollImpact({
        baseSalaryLak: baseSalary,
        workingDaysPerMonth: 22,
        approvedLeaveItems: approved.map((r) => ({
          leaveTypeCode: r.leaveTypeCode,
          salaryTreatment: r.leaveTypeCode === 'UNPAID_LEAVE' ? 'UNPAID' : r.leaveTypeCode === 'MATERNITY_LEAVE' ? 'SSO_AND_EMPLOYER' : 'FULL_PAY',
          days: Number(r.totalDays),
        })),
        isPayrollPeriodClosed: false,
        hasRetroactiveAuthorization: true,
      });
      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullNameLo: emp.fullNameLo,
        departmentId: emp.departmentId,
        paidProtectedLeaveDays: impact.paidProtectedLeaveDays,
        unpaidLeaveDays: impact.unpaidLeaveDays,
        maternitySsoDays: impact.maternitySsoDays,
        occupationalInjuryDays: impact.occupationalInjuryDays,
        unusedAnnualCompensationDays: 0,
        estimatedUnpaidDeductionLak: impact.unpaidDeductionLak,
        estimatedCompensationLak: impact.unusedAnnualCompensationLak,
        payrollPeriodLocked: false,
        retroactiveAuthorizationRequired: false,
      };
    });
  },

  listNotifications(): LeaveNotificationOutboxRecord[] {
    ensureSeeded();
    return [...demoOutbox];
  },

  getOverview(year = 2026): LeaveOverviewPayload {
    ensureSeeded();
    const balances = leaveDemoStore.listBalances(year);
    const annualBals = balances.filter((b) => b.leaveTypeCode === 'ANNUAL_LEAVE');
    const sickBals = balances.filter((b) => b.leaveTypeCode === 'SICK_LEAVE');
    const yearReqs = demoRequests.filter((r) => r.startDate.startsWith(String(year)));
    const curMonth = getTodayVientianeIso().slice(0, 7);

    const monthlyMap = new Map<string, { days: number; requestCount: number }>();
    for (let m = 1; m <= 12; m++) monthlyMap.set(`${year}-${String(m).padStart(2, '0')}`, { days: 0, requestCount: 0 });
    const byTypeMap = new Map<string, { code: string; nameLo: string; nameEn: string; days: number; requestCount: number; category: 'STATUTORY' | 'ENTERPRISE_BENEFIT' }>();

    for (const r of yearReqs) {
      if (['REJECTED', 'CANCELLED', 'WITHDRAWN', 'DRAFT'].includes(r.status)) continue;
      const m = monthlyMap.get(r.startDate.slice(0, 7));
      if (m) {
        m.days = Math.round((m.days + Number(r.totalDays)) * 100) / 100;
        m.requestCount += 1;
      }
      const cat = LAO_LEAVE_TYPE_CATALOG.find((c) => c.code === r.leaveTypeCode)?.category ?? 'ENTERPRISE_BENEFIT';
      const cur = byTypeMap.get(r.leaveTypeCode) ?? { code: r.leaveTypeCode, nameLo: r.leaveTypeNameLo, nameEn: r.leaveTypeNameEn, days: 0, requestCount: 0, category: cat };
      cur.days = Math.round((cur.days + Number(r.totalDays)) * 100) / 100;
      cur.requestCount += 1;
      byTypeMap.set(r.leaveTypeCode, cur);
    }

    return {
      year,
      generatedAt: new Date().toISOString(),
      viewerRole: 'EXECUTIVE_MD',
      kpis: {
        annualEntitlementDays: Math.round(annualBals.reduce((s, b) => s + Number(b.entitledDays) + Number(b.carriedForwardDays) + Number(b.openingBalanceDays), 0) * 100) / 100,
        annualUsedDays: Math.round(annualBals.reduce((s, b) => s + Number(b.usedDays), 0) * 100) / 100,
        annualRemainingDays: Math.round(annualBals.reduce((s, b) => s + Number(b.availableDays), 0) * 100) / 100,
        pendingApprovalCount: yearReqs.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length,
        approvedRequestCount: yearReqs.filter((r) => r.status === 'APPROVED' || r.status === 'COMPLETED').length,
        sickEntitlementDays: Math.round(sickBals.reduce((s, b) => s + Number(b.entitledDays), 0) * 100) / 100,
        sickUsedDays: Math.round(sickBals.reduce((s, b) => s + Number(b.usedDays) + Number(b.approvedFutureDays), 0) * 100) / 100,
        monthlyLeaveDays: Math.round(yearReqs.filter((r) => (r.status === 'APPROVED' || r.status === 'COMPLETED') && r.startDate.startsWith(curMonth)).reduce((s, r) => s + Number(r.totalDays), 0) * 100) / 100,
        annualLeaveDaysTotal: Math.round(yearReqs.filter((r) => r.status === 'APPROVED' || r.status === 'COMPLETED').reduce((s, r) => s + Number(r.totalDays), 0) * 100) / 100,
      },
      monthlyTrend: [...monthlyMap.entries()].map(([month, v]) => ({ month, ...v })),
      byLeaveType: [...byTypeMap.values()].sort((a, b) => b.days - a.days),
      employeesNeedingHrVerification: demoSchedules.filter((s) => s.needsHrVerification).length,
      attendanceConflictsCount: leaveDemoStore.listAttendanceConflicts().length,
      unverifiedLegalPoliciesCount: demoPolicies.filter((p) => p.legalVerificationStatus !== 'HR_LEGAL_APPROVED').length,
    };
  },

  generateReport(reportCode: LeaveReportCode, year = 2026): LeaveReportResult {
    ensureSeeded();
    const emps = demoStore.listEmployees();
    const depts = demoStore.listDepartments();
    const offs = demoStore.listOffices();
    const empById = new Map(emps.map((e) => [e.id, e]));
    const deptById = new Map(depts.map((d) => [d.id, d]));
    const balances = leaveDemoStore.listBalances(year);
    const now = new Date().toISOString();

    if (reportCode === 'INDIVIDUAL_LEAVE_BALANCE') {
      return {
        reportCode,
        titleLo: `ລາຍງານຍອດວັນພັກລາຍບຸກຄົນ ປີ ${year}`,
        titleEn: `Individual Employee Leave Balance (${year})`,
        generatedAt: now,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'fullNameLo', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'departmentCode', labelLo: 'ພະແນກ', labelEn: 'Dept' },
          { key: 'leaveTypeCode', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'entitledDays', labelLo: 'ສິດປະຈຳປີ', labelEn: 'Entitled' },
          { key: 'carriedForwardDays', labelLo: 'ຍົກມາ', labelEn: 'Carry Fwd' },
          { key: 'usedDays', labelLo: 'ໃຊ້ແລ້ວ', labelEn: 'Used' },
          { key: 'pendingDays', labelLo: 'ລໍຖ້າ', labelEn: 'Pending' },
          { key: 'availableDays', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Available' },
        ],
        rows: balances.map((b) => ({
          employeeCode: sanitizeLeaveExportCell(empById.get(b.employeeId)?.employeeCode ?? b.employeeId),
          fullNameLo: sanitizeLeaveExportCell(empById.get(b.employeeId)?.fullNameLo ?? b.employeeId),
          departmentCode: sanitizeLeaveExportCell(deptById.get(b.departmentId)?.code ?? ''),
          leaveTypeCode: b.leaveTypeCode,
          entitledDays: b.entitledDays,
          carriedForwardDays: b.carriedForwardDays,
          usedDays: b.usedDays,
          pendingDays: b.pendingDays,
          availableDays: b.availableDays,
        })),
        summary: { records: balances.length, year },
      };
    }

    if (reportCode === 'DEPARTMENT_LEAVE_BALANCE') {
      return {
        reportCode,
        titleLo: `ລາຍງານຍອດວັນພັກຕາມ 5 ພະແນກ ປີ ${year}`,
        titleEn: `Department Leave Balance (${year})`,
        generatedAt: now,
        columns: [
          { key: 'departmentCode', labelLo: 'ລະຫັດພະແນກ', labelEn: 'Dept Code' },
          { key: 'departmentNameLo', labelLo: 'ຊື່ພະແນກ', labelEn: 'Department' },
          { key: 'employees', labelLo: 'ພະນັກງານ', labelEn: 'Employees' },
          { key: 'entitled', labelLo: 'ສິດລວມ', labelEn: 'Entitled' },
          { key: 'used', labelLo: 'ໃຊ້ແລ້ວ', labelEn: 'Used' },
          { key: 'available', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Available' },
        ],
        rows: depts.map((d) => {
          const dbals = balances.filter((b) => b.departmentId === d.id);
          return {
            departmentCode: d.code,
            departmentNameLo: d.nameLo,
            employees: new Set(dbals.map((b) => b.employeeId)).size,
            entitled: formatDaysFixed(dbals.reduce((s, b) => s + Number(b.entitledDays), 0)),
            used: formatDaysFixed(dbals.reduce((s, b) => s + Number(b.usedDays), 0)),
            available: formatDaysFixed(dbals.reduce((s, b) => s + Number(b.availableDays), 0)),
          };
        }),
        summary: { departments: depts.length, year },
      };
    }

    if (reportCode === 'OFFICE_LEAVE_BALANCE') {
      return {
        reportCode,
        titleLo: `ລາຍງານຍອດວັນພັກຕາມ 2 ຫ້ອງການ ປີ ${year}`,
        titleEn: `Office Leave Balance (${year})`,
        generatedAt: now,
        columns: [
          { key: 'officeCode', labelLo: 'ລະຫັດຫ້ອງການ', labelEn: 'Office Code' },
          { key: 'officeNameLo', labelLo: 'ຊື່ຫ້ອງການ', labelEn: 'Office' },
          { key: 'employees', labelLo: 'ພະນັກງານ', labelEn: 'Employees' },
          { key: 'entitled', labelLo: 'ສິດລວມ', labelEn: 'Entitled' },
          { key: 'available', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Available' },
        ],
        rows: offs.map((o) => {
          const obals = balances.filter((b) => b.officeId === o.id);
          return {
            officeCode: o.code,
            officeNameLo: o.nameLo,
            employees: new Set(obals.map((b) => b.employeeId)).size,
            entitled: formatDaysFixed(obals.reduce((s, b) => s + Number(b.entitledDays), 0)),
            available: formatDaysFixed(obals.reduce((s, b) => s + Number(b.availableDays), 0)),
          };
        }),
        summary: { offices: offs.length, year },
      };
    }

    if (reportCode === 'PAYROLL_IMPACT') {
      const rows = leaveDemoStore.listPayrollImpact(year);
      return {
        reportCode,
        titleLo: `ລາຍງານຜົນກະທົບຕໍ່ເງິນເດືອນ (Payroll Impact ${year})`,
        titleEn: `Leave Payroll Impact (${year})`,
        generatedAt: now,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'fullNameLo', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'paidProtectedLeaveDays', labelLo: 'ວັນພັກປົກປ້ອງເງິນເດືອນ', labelEn: 'Paid Protected' },
          { key: 'unpaidLeaveDays', labelLo: 'ລາບໍ່ຮັບເງິນເດືອນ', labelEn: 'Unpaid Days' },
          { key: 'estimatedUnpaidDeductionLak', labelLo: 'ຫັກເງິນເດືອນ (LAK)', labelEn: 'Deduction LAK' },
        ],
        rows: rows.map((r) => ({ ...r })),
        summary: { employees: rows.length, year },
      };
    }

    if (reportCode === 'LEGAL_ENTITLEMENT_COMPLIANCE') {
      return {
        reportCode,
        titleLo: 'ລາຍງານຄວາມສອດຄ່ອງກົດໝາຍແຮງງານ 43/ສພຊ',
        titleEn: 'Lao Labour Law No. 43/NA Compliance Matrix',
        generatedAt: now,
        columns: [
          { key: 'leaveTypeCode', labelLo: 'ປະເພດ', labelEn: 'Leave Type' },
          { key: 'category', labelLo: 'ໝວດ', labelEn: 'Category' },
          { key: 'legalReference', labelLo: 'ມາດຕາອ້າງອີງ', labelEn: 'Legal Ref' },
          { key: 'entitlementDays', labelLo: 'ສິດ', labelEn: 'Days' },
          { key: 'legalVerificationStatus', labelLo: 'ສະຖານະກວດກົດໝາຍ', labelEn: 'Verification' },
          { key: 'isActive', labelLo: 'ເປີດໃຊ້ງານ', labelEn: 'Active' },
        ],
        rows: demoPolicies.map((p) => ({
          leaveTypeCode: p.leaveTypeCode,
          category: p.category,
          legalReference: p.legalReference,
          entitlementDays: p.entitlementDays,
          legalVerificationStatus: p.legalVerificationStatus,
          isActive: p.isActive ? 'YES' : 'NO',
        })),
        summary: { total: demoPolicies.length, verified: demoPolicies.filter((p) => p.legalVerificationStatus === 'HR_LEGAL_APPROVED').length },
      };
    }

    if (reportCode === 'LEAVE_BALANCE_RECONCILIATION') {
      return {
        reportCode,
        titleLo: `ລາຍງານກວດສອບຍອດຄົງເຫຼືອທຽບ Ledger ປີ ${year}`,
        titleEn: `Leave Balance vs Append-Only Ledger Reconciliation (${year})`,
        generatedAt: now,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'leaveTypeCode', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'remainingDays', labelLo: 'ຍອດຕາຕະລາງ', labelEn: 'Stored' },
          { key: 'availableDays', labelLo: 'ຍອດ Ledger', labelEn: 'Ledger' },
          { key: 'ledgerDeltaDays', labelLo: 'ຜົນຕ່າງ', labelEn: 'Delta' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: balances.map((b) => ({
          employeeCode: empById.get(b.employeeId)?.employeeCode ?? b.employeeId,
          leaveTypeCode: b.leaveTypeCode,
          remainingDays: b.remainingDays,
          availableDays: b.availableDays,
          ledgerDeltaDays: b.ledgerDeltaDays,
          status: b.ledgerReconciled ? 'RECONCILED' : 'VARIANCE',
        })),
        summary: { checked: balances.length, reconciled: balances.filter((b) => b.ledgerReconciled).length },
      };
    }

    if (reportCode === 'AUDIT_TRAIL') {
      return {
        reportCode,
        titleLo: 'ລາຍງານປະຫວັດກວດສອບການລາພັກ (Ledger & Audit Trail)',
        titleEn: 'Leave Management Immutable Ledger & Audit Trail',
        generatedAt: now,
        columns: [
          { key: 'createdAt', labelLo: 'ເວລາ', labelEn: 'Timestamp' },
          { key: 'employeeCode', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'entryType', labelLo: 'ປະເພດທຸລະກຳ', labelEn: 'Entry Type' },
          { key: 'deltaDays', labelLo: 'ປ່ຽນແປງ (ວັນ)', labelEn: 'Delta Days' },
          { key: 'reason', labelLo: 'ເຫດຜົນ', labelEn: 'Reason' },
        ],
        rows: demoLedger.slice(0, 100).map((l) => ({
          createdAt: l.createdAt,
          employeeCode: empById.get(l.employeeId)?.employeeCode ?? l.employeeId,
          entryType: l.entryType,
          deltaDays: l.deltaDays,
          reason: sanitizeLeaveExportCell(l.reason),
        })),
        summary: { events: demoLedger.length },
      };
    }

    const filteredReqs =
      reportCode === 'PENDING_APPROVALS'
        ? demoRequests.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW')
        : demoRequests.filter((r) => r.startDate.startsWith(String(year)));

    if (reportCode === 'LEAVE_TYPE_STATISTICS') {
      const agg = new Map<string, { code: string; nameLo: string; requests: number; totalDays: number }>();
      for (const r of filteredReqs) {
        const cur = agg.get(r.leaveTypeCode) ?? { code: r.leaveTypeCode, nameLo: r.leaveTypeNameLo, requests: 0, totalDays: 0 };
        cur.requests += 1;
        cur.totalDays = Math.round((cur.totalDays + Number(r.totalDays)) * 100) / 100;
        agg.set(r.leaveTypeCode, cur);
      }
      return {
        reportCode,
        titleLo: `ສະຖິຕິການລາພັກຕາມປະເພດ ປີ ${year}`,
        titleEn: `Leave Type Statistics (${year})`,
        generatedAt: now,
        columns: [
          { key: 'code', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'nameLo', labelLo: 'ປະເພດການລາພັກ', labelEn: 'Leave Type' },
          { key: 'requests', labelLo: 'ຈຳນວນຄຳຂໍ', labelEn: 'Requests' },
          { key: 'totalDays', labelLo: 'ລວມວັນພັກ', labelEn: 'Total Days' },
        ],
        rows: [...agg.values()].map((s) => ({ ...s, totalDays: formatDaysFixed(s.totalDays) })),
        summary: { leaveTypes: agg.size, year },
      };
    }

    return {
      reportCode,
      titleLo:
        reportCode === 'PENDING_APPROVALS'
          ? 'ລາຍງານຄຳຂໍລໍຖ້າອະນຸມັດ'
          : reportCode === 'MONTHLY_LEAVE_REPORT'
            ? `ລາຍງານການລາພັກປະຈຳເດືອນ (${year})`
            : `ລາຍງານການລາພັກປະຈຳປີ (${year})`,
      titleEn: `${reportCode.replace(/_/g, ' ')} (${year})`,
      generatedAt: now,
      columns: [
        { key: 'requestCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
        { key: 'fullNameLo', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
        { key: 'leaveTypeNameLo', labelLo: 'ປະເພດ', labelEn: 'Leave Type' },
        { key: 'startDate', labelLo: 'ວັນເລີ່ມ', labelEn: 'Start' },
        { key: 'endDate', labelLo: 'ວັນສິ້ນສຸດ', labelEn: 'End' },
        { key: 'totalDays', labelLo: 'ຈຳນວນວັນ', labelEn: 'Days' },
        { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
      ],
      rows: filteredReqs.map((r) => ({
        requestCode: r.requestCode,
        fullNameLo: sanitizeLeaveExportCell(empById.get(r.employeeId)?.fullNameLo ?? r.employeeId),
        leaveTypeNameLo: r.leaveTypeNameLo,
        startDate: r.startDate,
        endDate: r.endDate,
        totalDays: r.totalDays,
        status: r.status,
      })),
      summary: { totalRequests: filteredReqs.length, totalDays: formatDaysFixed(filteredReqs.reduce((s, r) => s + Number(r.totalDays), 0)) },
    };
  },
};
