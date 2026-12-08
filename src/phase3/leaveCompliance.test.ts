import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultLaoPolicyVersions,
  buildLifecycleLedgerEntries,
  calculateContinuousServiceDays,
  calculatePreciseLeaveDuration,
  canAccessMedicalAttachment,
  canActivateLeavePolicyVersion,
  canPerformLeaveApprovalAction,
  classifyApprovedLeaveForAttendance,
  computeLeavePayrollImpact,
  daysToMinutes,
  detectAttendanceLeaveConflict,
  detectLeaveDateOverlap,
  evaluateEmployeeLeaveEligibility,
  hasReachedOneYearAnniversary,
  LAO_LEAVE_TYPE_CATALOG,
  minutesToDaysDecimal,
  reconcileLeaveBalanceFromLedger,
  resolveActivePolicyVersion,
  resolveRequiredApprovalSteps,
  sanitizeLeaveExportCell,
  sanitizeLeaveNotificationMessage,
  validateLeaveAttachmentUpload,
} from './leaveComplianceEngine.ts';
import { leaveDemoStore } from './leaveDemoStore.ts';
import { HrmActorContext } from './hrmPolicy.ts';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const OFF_VTE = '00000000-0000-4000-8000-000000000101';
const OFF_HSA = '00000000-0000-4000-8000-000000000102';
const DEPT_ADM = '00000000-0000-4000-8000-000000000201';
const DEPT_OPS = '00000000-0000-4000-8000-000000000203';

const LAO_2026_HOLIDAYS = [
  { holidayDate: '2026-01-01', officeId: null, nameLo: 'ວັນຂຶ້ນປີໃໝ່ສາກົນ', isNational: true },
  { holidayDate: '2026-03-08', officeId: null, nameLo: 'ວັນແມ່ຍິງສາກົນ', isNational: true },
  { holidayDate: '2026-03-09', officeId: null, nameLo: 'ວັນພັກຊົດເຊີຍ ວັນແມ່ຍິງສາກົນ', isNational: true },
  { holidayDate: '2026-04-14', officeId: null, nameLo: 'ບຸນປີໃໝ່ລາວ 1', isNational: true },
  { holidayDate: '2026-04-15', officeId: null, nameLo: 'ບຸນປີໃໝ່ລາວ 2', isNational: true },
  { holidayDate: '2026-04-16', officeId: null, nameLo: 'ບຸນປີໃໝ່ລາວ 3', isNational: true },
  { holidayDate: '2026-05-01', officeId: null, nameLo: 'ວັນກຳມະກອນສາກົນ', isNational: true },
  { holidayDate: '2026-12-02', officeId: null, nameLo: 'ວັນຊາດ ສປປ ລາວ', isNational: true },
  { holidayDate: '2026-06-15', officeId: OFF_HSA, nameLo: 'ວັນພັກສະເພາະສຳນັກງານຫົງສາ', isNational: false },
];

const verifiedPolicies = buildDefaultLaoPolicyVersions(
  new Map(LAO_LEAVE_TYPE_CATALOG.map((c) => [c.code, `lt-${c.code}`])),
  true,
);
const unverifiedPolicies = buildDefaultLaoPolicyVersions(
  new Map(LAO_LEAVE_TYPE_CATALOG.map((c) => [c.code, `lt-${c.code}`])),
  false,
);

const actorEmp = (id = 'emp-1', userId = 'u-emp-1', dept = DEPT_ADM): HrmActorContext => ({
  id: userId,
  email: 'staff@lhse.la',
  roleCode: 'EMPLOYEE',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: dept,
  mfaVerified: true,
  stepUpVerified: false,
  linkedEmployeeId: id,
});

const actorDeptMgr = (dept = DEPT_ADM, userId = 'u-mgr-1'): HrmActorContext => ({
  id: userId,
  email: 'mgr@lhse.la',
  roleCode: 'DEPT_MANAGER',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: dept,
  mfaVerified: true,
  stepUpVerified: false,
  linkedEmployeeId: 'emp-mgr-1',
});

const actorHrMgr = (userId = 'u-hr-1'): HrmActorContext => ({
  id: userId,
  email: 'hr.manager@lhse.la',
  roleCode: 'HR_MANAGER',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
  linkedEmployeeId: 'emp-hr-1',
});

const actorSuperAdmin: HrmActorContext = {
  id: 'u-it-1',
  email: 'it.admin@lhse.la',
  roleCode: 'SUPER_ADMIN',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
  linkedEmployeeId: null,
};

const actorAuditor: HrmActorContext = {
  id: 'u-aud-1',
  email: 'auditor@lhse.la',
  roleCode: 'INTERNAL_AUDITOR',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: false,
  linkedEmployeeId: null,
};

const actorFinance: HrmActorContext = {
  id: 'u-fin-1',
  email: 'finance@lhse.la',
  roleCode: 'FINANCE_OFFICER',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: false,
  linkedEmployeeId: 'emp-fin-1',
};

// ============================================================================
// 40 AUTOMATED TEST CASES — V4.2 LAO LABOUR LAW LEAVE MANAGEMENT COMPLIANCE
// ============================================================================

test('TC-01: Catalog defines all 14 statutory & enterprise leave types with Lao Labour Law 43/NA refs', () => {
  assert.equal(LAO_LEAVE_TYPE_CATALOG.length, 14);
  const codes = new Set(LAO_LEAVE_TYPE_CATALOG.map((c) => c.code));
  for (const req of ['ANNUAL_LEAVE', 'SICK_LEAVE', 'PERSONAL_LEAVE', 'MATERNITY_LEAVE', 'MULTIPLE_BIRTH_LEAVE', 'MISCARRIAGE_LEAVE', 'NURSING_BREAK', 'CHILD_VACCINATION_LEAVE', 'OCCUPATIONAL_INJURY_LEAVE', 'UNPAID_LEAVE', 'TRAINING_LEAVE', 'STUDY_LEAVE', 'COMPENSATORY_LEAVE', 'SPECIAL_LEAVE']) {
    assert.ok(codes.has(req), `Missing leave type ${req}`);
  }
});

test('TC-02: Unverified legal policy rule is strictly blocked from activation', () => {
  const res = canActivateLeavePolicyVersion({
    legalVerificationStatus: 'LEGAL_REVIEW_REQUIRED',
    legalReference: 'Lao Labour Law No. 43/NA, Art. 57',
    officialSourceUrl: 'https://laoofficialgazette.gov.la/',
  });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'DENY_UNVERIFIED_LEGAL_POLICY');
});

test('TC-03: HR_LEGAL_APPROVED policy with official Gazette/NATLEX URL is permitted to activate', () => {
  const res = canActivateLeavePolicyVersion({
    legalVerificationStatus: 'HR_LEGAL_APPROVED',
    legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 57',
    officialSourceUrl: 'https://laoofficialgazette.gov.la/',
  });
  assert.equal(res.allowed, true);
});

test('TC-04: resolveActivePolicyVersion never returns unverified policies when requireVerified=true', () => {
  const found = resolveActivePolicyVersion(unverifiedPolicies, 'ANNUAL_LEAVE', '2026-06-01', true);
  assert.equal(found, null);
  const verifiedFound = resolveActivePolicyVersion(verifiedPolicies, 'ANNUAL_LEAVE', '2026-06-01', true);
  assert.ok(verifiedFound);
  assert.equal(verifiedFound.leaveTypeCode, 'ANNUAL_LEAVE');
});

test('TC-05: Art. 57 standard employee with >= 1 year service receives 15 working days annual leave', () => {
  const policy = verifiedPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')!;
  const res = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e1', hireDate: '2024-06-01', employmentStatus: 'ACTIVE', employmentClassification: 'MONTHLY_SALARIED', hazardClassification: 'STANDARD', hazardApprovedBy: null, workDaysMask: '1,2,3,4,5', gender: 'MALE' },
    policy,
    asOfDate: '2026-01-01',
  });
  assert.equal(res.eligible, true);
  assert.equal(res.entitledDays, 15);
  assert.equal(res.needsHrVerification, false);
});

test('TC-06: Art. 57 individual HR-approved hazardous employee with >= 1 year service receives 18 working days', () => {
  const policy = verifiedPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')!;
  const res = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e2', hireDate: '2024-01-10', employmentStatus: 'ACTIVE', employmentClassification: 'MONTHLY_SALARIED', hazardClassification: 'HAZARDOUS_APPROVED', hazardApprovedBy: 'hr.manager@lhse.la', workDaysMask: '1,2,3,4,5,6', gender: 'MALE' },
    policy,
    asOfDate: '2026-01-15',
  });
  assert.equal(res.eligible, true);
  assert.equal(res.entitledDays, 18);
});

test('TC-07: Hazardous flag WITHOUT individual HR approver does NOT grant 18 days (prevents dept-wide auto-grant)', () => {
  const policy = verifiedPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')!;
  const res = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e3', hireDate: '2024-01-10', employmentStatus: 'ACTIVE', employmentClassification: 'MONTHLY_SALARIED', hazardClassification: 'HAZARDOUS_APPROVED', hazardApprovedBy: null, workDaysMask: '1,2,3,4,5', gender: 'MALE' },
    policy,
    asOfDate: '2026-01-15',
  });
  assert.equal(res.entitledDays, 15);
  assert.ok(res.issues.includes('UNAPPROVED_HAZARD_CLASSIFICATION'));
});

test('TC-08: Employee with < 1 year continuous service is NOT auto-granted 15 days annual leave', () => {
  const policy = verifiedPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')!;
  const res = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e4', hireDate: '2025-09-01', employmentStatus: 'ACTIVE', employmentClassification: 'MONTHLY_SALARIED', hazardClassification: 'STANDARD', hazardApprovedBy: null, workDaysMask: '1,2,3,4,5', gender: 'FEMALE' },
    policy,
    asOfDate: '2026-01-01',
  });
  assert.equal(res.eligible, false);
  assert.equal(res.entitledDays, 0);
});

test('TC-09: Missing hireDate flags employee for HR verification and grants 0 automatic days', () => {
  const policy = verifiedPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')!;
  const res = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e5', hireDate: null, employmentStatus: 'ACTIVE', employmentClassification: 'MONTHLY_SALARIED', hazardClassification: 'STANDARD', hazardApprovedBy: null, workDaysMask: '1,2,3,4,5', gender: 'UNSPECIFIED' },
    policy,
    asOfDate: '2026-01-01',
  });
  assert.equal(res.needsHrVerification, true);
  assert.equal(res.entitledDays, 0);
  assert.ok(res.issues.includes('MISSING_HIRE_DATE'));
});

test('TC-10: Art. 56 daily-wage worker requires > 90 days service for paid sick leave', () => {
  const sick = verifiedPolicies.find((p) => p.leaveTypeCode === 'SICK_LEAVE')!;
  const under90 = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e6', hireDate: '2026-01-01', employmentStatus: 'ACTIVE', employmentClassification: 'DAILY_WAGE', hazardClassification: 'STANDARD', hazardApprovedBy: null, workDaysMask: '1,2,3,4,5', gender: 'MALE' },
    policy: sick,
    asOfDate: '2026-03-15',
  });
  assert.equal(under90.eligible, false);
  const over90 = evaluateEmployeeLeaveEligibility({
    employee: { employeeId: 'e6', hireDate: '2026-01-01', employmentStatus: 'ACTIVE', employmentClassification: 'DAILY_WAGE', hazardClassification: 'STANDARD', hazardApprovedBy: null, workDaysMask: '1,2,3,4,5', gender: 'MALE' },
    policy: sick,
    asOfDate: '2026-04-15',
  });
  assert.equal(over90.eligible, true);
  assert.equal(over90.entitledDays, 30);
});

test('TC-11: Leap-year anniversary handling (hired 2024-02-29 completes 1 full year on 2025-03-01)', () => {
  assert.equal(hasReachedOneYearAnniversary('2024-02-29', '2025-02-28'), false);
  assert.equal(hasReachedOneYearAnniversary('2024-02-29', '2025-03-01'), true);
  assert.equal(calculateContinuousServiceDays('2024-02-29', '2025-02-28'), 365);
});

test('TC-12: Full-day Mon-Fri working days calculation excludes weekends accurately', () => {
  // 2026-11-02 (Mon) to 2026-11-09 (Mon) = 8 calendar days, 2 weekend days (Sat 7, Sun 8) -> 6 working days
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-11-02',
    endDate: '2026-11-09',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: LAO_2026_HOLIDAYS,
  });
  assert.equal(res.valid, true);
  assert.equal(res.totalDays, 6);
  assert.equal(res.excludedWeekendDays, 2);
  assert.equal(res.excludedHolidayDays, 0);
});

test('TC-13: Pi Mai Lao (Apr 14-16) public holidays excluded from working-day leave calculation', () => {
  // 2026-04-13 (Mon) to 2026-04-17 (Fri): 13 counted, 14-16 holidays, 17 counted => 2 working days
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-04-13',
    endDate: '2026-04-17',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: LAO_2026_HOLIDAYS,
  });
  assert.equal(res.valid, true);
  assert.equal(res.totalDays, 2);
  assert.equal(res.excludedHolidayDays, 3);
});

test('TC-14: Substitute holiday (2026-03-09 for Women’s Day) excluded automatically', () => {
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-03-09',
    endDate: '2026-03-10',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: LAO_2026_HOLIDAYS,
  });
  assert.equal(res.valid, true);
  assert.equal(res.totalDays, 1);
  assert.equal(res.excludedHolidayDays, 1);
});

test('TC-15: Office-specific holiday applies ONLY to that office (Hongsa vs Vientiane HQ)', () => {
  const vteRes = calculatePreciseLeaveDuration({
    startDate: '2026-06-15',
    endDate: '2026-06-15',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: LAO_2026_HOLIDAYS,
    employeeOfficeId: OFF_VTE,
  });
  const hsaRes = calculatePreciseLeaveDuration({
    startDate: '2026-06-15',
    endDate: '2026-06-15',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: LAO_2026_HOLIDAYS,
    employeeOfficeId: OFF_HSA,
  });
  assert.equal(vteRes.totalDays, 1);
  assert.equal(hsaRes.valid, false);
  assert.equal(hsaRes.code, 'ZERO_WORKING_DAYS');
});

test('TC-16: Custom 6-day Mon-Sat schedule counts Saturday as a working day', () => {
  // 2026-11-06 (Fri) to 2026-11-08 (Sun) -> Mon-Sat counts Fri + Sat = 2 days, excludes Sun = 1 day
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-11-06',
    endDate: '2026-11-08',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5,6',
    holidays: [],
  });
  assert.equal(res.totalDays, 2);
  assert.equal(res.excludedWeekendDays, 1);
});

test('TC-17: Half-day AM and Half-day PM compute exact 0.50 day (240 minutes)', () => {
  const am = calculatePreciseLeaveDuration({
    startDate: '2026-11-10',
    endDate: '2026-11-10',
    durationMode: 'HALF_DAY_AM',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: [],
  });
  const pm = calculatePreciseLeaveDuration({
    startDate: '2026-11-10',
    endDate: '2026-11-10',
    durationMode: 'HALF_DAY_PM',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: [],
  });
  assert.equal(am.totalDays, 0.5);
  assert.equal(am.totalMinutes, 240);
  assert.equal(pm.totalDays, 0.5);
  assert.equal(pm.totalMinutes, 240);
});

test('TC-18: Hourly leave (Art. 99 Nursing Break 1 hr/day) computes exact 60 minutes (0.125d)', () => {
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-11-10',
    endDate: '2026-11-10',
    durationMode: 'HOURLY',
    hourlyHours: 1,
    countingMethod: 'HOURLY',
    workDaysMask: '1,2,3,4,5',
    holidays: [],
    allowHourly: true,
    maxHourlyPerDay: 1,
  });
  assert.equal(res.valid, true);
  assert.equal(res.totalMinutes, 60);
  assert.equal(res.totalDays, 0.13);
});

test('TC-19: Hourly leave exceeding policy daily cap (e.g. 2h > 1h Art. 99 nursing cap) is rejected', () => {
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-11-10',
    endDate: '2026-11-10',
    durationMode: 'HOURLY',
    hourlyHours: 2,
    countingMethod: 'HOURLY',
    workDaysMask: '1,2,3,4,5',
    holidays: [],
    allowHourly: true,
    maxHourlyPerDay: 1,
  });
  assert.equal(res.valid, false);
  assert.equal(res.code, 'INVALID_HOURLY_DURATION');
});

test('TC-20: Cross-year leave splits yearlyBreakdown accurately across 2026 and 2027 excluding Jan 1 holiday', () => {
  // 2026-12-30 (Wed), 2026-12-31 (Thu), 2027-01-01 (Fri holiday), 2027-01-04 (Mon)
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-12-30',
    endDate: '2027-01-04',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: [{ holidayDate: '2027-01-01', officeId: null, nameLo: 'ປີໃໝ່ 2027', isNational: true }],
  });
  assert.equal(res.valid, true);
  assert.equal(res.yearlyBreakdown[2026], 2);
  assert.equal(res.yearlyBreakdown[2027], 1);
  assert.equal(res.totalDays, 3);
});

test('TC-21: Leap year 2028 includes Feb 29 as a valid countable working day', () => {
  const res = calculatePreciseLeaveDuration({
    startDate: '2028-02-28',
    endDate: '2028-03-01',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: [],
  });
  assert.equal(res.valid, true);
  assert.equal(res.totalDays, 3);
  assert.ok(res.days.some((d) => d.workDate === '2028-02-29' && d.dayStatus === 'COUNTED_LEAVE'));
});

test('TC-22: Art. 98 Maternity Leave uses CALENDAR_DAYS counting (105 consecutive calendar days)', () => {
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-05-01',
    endDate: '2026-08-13', // 105 calendar days inclusive
    durationMode: 'FULL_DAY',
    countingMethod: 'CALENDAR_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: LAO_2026_HOLIDAYS,
  });
  assert.equal(res.valid, true);
  assert.equal(res.totalDays, 105);
  assert.equal(res.excludedWeekendDays, 0);
  assert.equal(res.excludedHolidayDays, 0);
});

test('TC-23: Reversed date range (endDate < startDate) is strictly rejected', () => {
  const res = calculatePreciseLeaveDuration({
    startDate: '2026-11-20',
    endDate: '2026-11-18',
    durationMode: 'FULL_DAY',
    countingMethod: 'WORKING_DAYS',
    workDaysMask: '1,2,3,4,5',
    holidays: [],
  });
  assert.equal(res.valid, false);
  assert.equal(res.code, 'END_BEFORE_START');
});

test('TC-24: Append-only ledger formula computes exact 8-category balance breakdown', () => {
  const rec = reconcileLeaveBalanceFromLedger([
    { entryType: 'OPENING_BALANCE', deltaMinutes: daysToMinutes(2) },
    { entryType: 'ENTITLEMENT_GRANT', deltaMinutes: daysToMinutes(15) },
    { entryType: 'CARRY_FORWARD', deltaMinutes: daysToMinutes(3) },
    { entryType: 'ADJUSTMENT_POSITIVE', deltaMinutes: daysToMinutes(1) },
    { entryType: 'ADJUSTMENT_NEGATIVE', deltaMinutes: -daysToMinutes(0.5) },
    { entryType: 'PENDING_RESERVATION', deltaMinutes: -daysToMinutes(2) },
    { entryType: 'APPROVAL_COMMITMENT', deltaMinutes: -daysToMinutes(3) },
    { entryType: 'CONSUMPTION', deltaMinutes: -daysToMinutes(4) },
    { entryType: 'SETTLEMENT_COMPENSATION', deltaMinutes: -daysToMinutes(1) },
  ]);
  // 2 + 15 + 3 + 0.5 - 2 - 3 - 4 - 1 = 10.50 available
  assert.equal(rec.openingBalanceDays, 2);
  assert.equal(rec.entitledDays, 15);
  assert.equal(rec.carriedForwardDays, 3);
  assert.equal(rec.manualAdjustmentNetDays, 0.5);
  assert.equal(rec.pendingDays, 2);
  assert.equal(rec.approvedFutureDays, 3);
  assert.equal(rec.usedDays, 4);
  assert.equal(rec.settledOrExpiredDays, 1);
  assert.equal(rec.availableDays, 10.5);
});

test('TC-25: Lifecycle transitions DRAFT -> SUBMIT -> APPROVE -> COMPLETE -> zero duplicate deduction', () => {
  const reqId = 'req-life-1';
  const mins = daysToMinutes(3);
  const baseArgs = {
    leaveRequestId: reqId,
    requestCode: 'LVR-LIFE-1',
    employeeId: 'emp-1',
    leaveTypeId: 'lt-annual',
    leaveYear: 2026,
    requestedMinutes: mins,
    policyVersionId: 'lpv-annual-v1',
    actorUserId: 'u-hr',
  };
  const ledger = [
    { entryType: 'ENTITLEMENT_GRANT' as const, deltaMinutes: daysToMinutes(15) },
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'DRAFT', toStatus: 'SUBMITTED', reason: 'submit' }),
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'SUBMITTED', toStatus: 'APPROVED', reason: 'approve' }),
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'APPROVED', toStatus: 'COMPLETED', reason: 'complete' }),
  ];
  const rec = reconcileLeaveBalanceFromLedger(ledger);
  assert.equal(rec.pendingDays, 0);
  assert.equal(rec.approvedFutureDays, 0);
  assert.equal(rec.usedDays, 3);
  assert.equal(rec.availableDays, 12);
});

test('TC-26: REJECT and WITHDRAW release pending reservation cleanly back to 100% available', () => {
  const reqId = 'req-rej-1';
  const mins = daysToMinutes(4);
  const baseArgs = {
    leaveRequestId: reqId,
    requestCode: 'LVR-REJ-1',
    employeeId: 'emp-1',
    leaveTypeId: 'lt-annual',
    leaveYear: 2026,
    requestedMinutes: mins,
    policyVersionId: 'lpv-annual-v1',
    actorUserId: 'u-hr',
  };
  const ledger = [
    { entryType: 'ENTITLEMENT_GRANT' as const, deltaMinutes: daysToMinutes(15) },
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: null, toStatus: 'SUBMITTED', reason: 'submit' }),
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'SUBMITTED', toStatus: 'REJECTED', reason: 'reject' }),
  ];
  const rec = reconcileLeaveBalanceFromLedger(ledger);
  assert.equal(rec.pendingDays, 0);
  assert.equal(rec.availableDays, 15);
});

test('TC-27: CANCEL_APPROVED full and CANCEL_PARTIAL reverse exact minutes in ledger', () => {
  const reqId = 'req-can-1';
  const mins = daysToMinutes(5);
  const baseArgs = {
    leaveRequestId: reqId,
    requestCode: 'LVR-CAN-1',
    employeeId: 'emp-1',
    leaveTypeId: 'lt-annual',
    leaveYear: 2026,
    requestedMinutes: mins,
    policyVersionId: 'lpv-annual-v1',
    actorUserId: 'u-hr',
  };
  const base = [
    { entryType: 'ENTITLEMENT_GRANT' as const, deltaMinutes: daysToMinutes(15) },
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: null, toStatus: 'SUBMITTED', reason: 'submit' }),
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'SUBMITTED', toStatus: 'APPROVED', reason: 'approve' }),
  ];
  const afterPartial = reconcileLeaveBalanceFromLedger([
    ...base,
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'APPROVED', toStatus: 'CANCELLED', cancelMinutes: daysToMinutes(2), reason: 'partial' }),
  ]);
  assert.equal(afterPartial.approvedFutureDays, 3);
  assert.equal(afterPartial.availableDays, 12);

  const afterFull = reconcileLeaveBalanceFromLedger([
    ...base,
    ...buildLifecycleLedgerEntries({ ...baseArgs, fromStatus: 'APPROVED', toStatus: 'CANCELLED', reason: 'full' }),
  ]);
  assert.equal(afterFull.approvedFutureDays, 0);
  assert.equal(afterFull.availableDays, 15);
});

test('TC-28: Overlap detection blocks overlapping SUBMITTED/APPROVED leave but ignores REJECTED/CANCELLED', () => {
  const existing = [
    { id: 'r1', startDate: '2026-11-10', endDate: '2026-11-12', status: 'APPROVED', durationMode: 'FULL_DAY' as const },
    { id: 'r2', startDate: '2026-11-20', endDate: '2026-11-20', status: 'REJECTED', durationMode: 'FULL_DAY' as const },
  ];
  assert.equal(detectLeaveDateOverlap(existing, '2026-11-11', '2026-11-14', 'FULL_DAY').hasOverlap, true);
  assert.equal(detectLeaveDateOverlap(existing, '2026-11-20', '2026-11-20', 'FULL_DAY').hasOverlap, false);
});

test('TC-29: Complementary HALF_DAY_AM + HALF_DAY_PM on the same day are allowed without false overlap', () => {
  const existing = [{ id: 'r1', startDate: '2026-11-10', endDate: '2026-11-10', status: 'APPROVED', durationMode: 'HALF_DAY_AM' as const }];
  assert.equal(detectLeaveDateOverlap(existing, '2026-11-10', '2026-11-10', 'HALF_DAY_PM').hasOverlap, false);
  assert.equal(detectLeaveDateOverlap(existing, '2026-11-10', '2026-11-10', 'HALF_DAY_AM').hasOverlap, true);
});

test('TC-30: Multi-step approval route adds EXECUTIVE_MD when duration reaches policy threshold (>= 10 days)', () => {
  const annual = verifiedPolicies.find((p) => p.leaveTypeCode === 'ANNUAL_LEAVE')!;
  assert.deepEqual(resolveRequiredApprovalSteps(annual, 3), ['DEPT_MANAGER', 'HR_VERIFICATION']);
  assert.deepEqual(resolveRequiredApprovalSteps(annual, 10), ['DEPT_MANAGER', 'HR_VERIFICATION', 'EXECUTIVE_MD']);
});

test('TC-31: SoD strictly blocks self-approval on leave requests', () => {
  const mgrSelf = actorDeptMgr(DEPT_ADM, 'u-mgr-1');
  const res = canPerformLeaveApprovalAction(
    mgrSelf,
    { organizationId: ORG_ID, officeId: OFF_VTE, departmentId: DEPT_ADM, employeeId: 'emp-mgr-1', requesterUserId: 'u-mgr-1', status: 'SUBMITTED' },
    'APPROVE',
  );
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'DENY_SOD_SELF_APPROVAL');
});

test('TC-32: Cross-department IDOR/BOLA blocked for DEPT_MANAGER attempting to approve another department', () => {
  const mgrAdm = actorDeptMgr(DEPT_ADM, 'u-mgr-adm');
  const res = canPerformLeaveApprovalAction(
    mgrAdm,
    { organizationId: ORG_ID, officeId: OFF_HSA, departmentId: DEPT_OPS, employeeId: 'emp-ops-1', requesterUserId: 'u-ops-1', status: 'SUBMITTED' },
    'APPROVE',
  );
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'DENY_CROSS_DEPARTMENT');
});

test('TC-33: INTERNAL_AUDITOR and SUPER_ADMIN are strictly blocked from operational leave approval mutations', () => {
  const target = { organizationId: ORG_ID, officeId: OFF_VTE, departmentId: DEPT_ADM, employeeId: 'emp-1', requesterUserId: 'u-emp-1', status: 'SUBMITTED' as const };
  assert.equal(canPerformLeaveApprovalAction(actorAuditor, target, 'APPROVE').code, 'DENY_SOD_AUDITOR_READ_ONLY');
  assert.equal(canPerformLeaveApprovalAction(actorSuperAdmin, target, 'APPROVE').code, 'DENY_IT_ADMIN_APPROVAL');
});

test('TC-34: Medical confidentiality blocks SUPER_ADMIN, Finance & other staff, allows owner & HR Manager', () => {
  const medTarget = { organizationId: ORG_ID, employeeId: 'emp-1', requesterUserId: 'u-emp-1', isMedicalConfidential: true };
  assert.equal(canAccessMedicalAttachment(actorSuperAdmin, medTarget).allowed, false);
  assert.equal(canAccessMedicalAttachment(actorFinance, medTarget).allowed, false);
  assert.equal(canAccessMedicalAttachment(actorEmp('emp-2', 'u-emp-2'), medTarget).allowed, false);
  assert.equal(canAccessMedicalAttachment(actorEmp('emp-1', 'u-emp-1'), medTarget).allowed, true);
  assert.equal(canAccessMedicalAttachment(actorHrMgr(), medTarget).allowed, true);
});

test('TC-35: Medical leave notifications strip confidential medical subtype & diagnosis details', () => {
  const msg = sanitizeLeaveNotificationMessage({
    requestCode: 'LVR-2026-S99',
    employeeNameLo: 'ທ່ານ ສົມຊາຍ',
    employeeNameEn: 'Somchai',
    leaveTypeCode: 'SICK_LEAVE',
    isMedicalConfidential: true,
    startDate: '2026-11-18',
    endDate: '2026-11-19',
    totalDays: '2.00',
    eventAction: 'LEAVE_SUBMITTED',
  });
  assert.ok(!msg.messageEn.includes('SICK_LEAVE'));
  assert.ok(msg.messageEn.includes('Protected Medical Leave (Confidential)'));
});

test('TC-36: Attachment upload validation blocks executables, oversized files, and mismatched PDF magic bytes', () => {
  assert.equal(validateLeaveAttachmentUpload({ fileName: 'malware.exe', mimeType: 'application/octet-stream', sizeBytes: 1024 }).valid, false);
  assert.equal(validateLeaveAttachmentUpload({ fileName: 'huge.pdf', mimeType: 'application/pdf', sizeBytes: 15 * 1024 * 1024, magicHeaderHex: '25504446' }).valid, false);
  assert.equal(validateLeaveAttachmentUpload({ fileName: 'spoofed.pdf', mimeType: 'application/pdf', sizeBytes: 2048, magicHeaderHex: '4d5a9000' }).valid, false);
  assert.equal(validateLeaveAttachmentUpload({ fileName: 'med_cert.pdf', mimeType: 'application/pdf', sizeBytes: 4096, magicHeaderHex: '25504446' }).valid, true);
});

test('TC-37: Spreadsheet export sanitizer neutralizes Excel formula injection (=, +, -, @)', () => {
  assert.equal(sanitizeLeaveExportCell('=HYPERLINK("http://evil")'), `'=HYPERLINK("http://evil")`);
  assert.equal(sanitizeLeaveExportCell('+SUM(A1:A5)'), `'+SUM(A1:A5)`);
  assert.equal(sanitizeLeaveExportCell('@cmd'), `'@cmd`);
  assert.equal(sanitizeLeaveExportCell('ພັກປະຈຳປີ'), 'ພັກປະຈຳປີ');
});

test('TC-38: ZKTeco biometric punch during approved full-day leave triggers HR review without overwriting punch', () => {
  const conflict = detectAttendanceLeaveConflict({ hasBiometricPunch: true, durationMode: 'FULL_DAY', leaveStatus: 'APPROVED' });
  assert.equal(conflict.hasConflict, true);
  assert.equal(conflict.preserveRawBiometric, true);
  assert.equal(conflict.routeToHr, true);
  assert.equal(classifyApprovedLeaveForAttendance({ leaveTypeCode: 'SICK_LEAVE', isPaid: true, durationMode: 'FULL_DAY' }), 'PAID_LEAVE');
  assert.equal(classifyApprovedLeaveForAttendance({ leaveTypeCode: 'UNPAID_LEAVE', isPaid: false, durationMode: 'FULL_DAY' }), 'UNPAID_LEAVE');
});

test('TC-39: Payroll impact protects paid statutory leave (0 LAK deduction), computes exact BigInt unpaid deduction, and locks closed periods', () => {
  const impact = computeLeavePayrollImpact({
    baseSalaryLak: '11000000.00',
    workingDaysPerMonth: 22, // 500,000 LAK/day
    approvedLeaveItems: [
      { leaveTypeCode: 'ANNUAL_LEAVE', salaryTreatment: 'FULL_PAY', days: 3 },
      { leaveTypeCode: 'UNPAID_LEAVE', salaryTreatment: 'UNPAID', days: 2 },
    ],
    employerCausedUnusedAnnualDays: 1,
    isPayrollPeriodClosed: false,
    hasRetroactiveAuthorization: true,
  });
  assert.equal(impact.allowed, true);
  assert.equal(impact.paidProtectedLeaveDays, 3);
  assert.equal(impact.unpaidLeaveDays, 2);
  assert.equal(impact.unpaidDeductionLak, '1000000.00');
  assert.equal(impact.unusedAnnualCompensationLak, '500000.00');

  const locked = computeLeavePayrollImpact({
    baseSalaryLak: '11000000.00',
    workingDaysPerMonth: 22,
    approvedLeaveItems: [{ leaveTypeCode: 'UNPAID_LEAVE', salaryTreatment: 'UNPAID', days: 1 }],
    isPayrollPeriodClosed: true,
    hasRetroactiveAuthorization: false,
  });
  assert.equal(locked.allowed, false);
  assert.equal(locked.code, 'DENY_CLOSED_PAYROLL_PERIOD');
});

test('TC-40: End-to-end V4.2 Demo Store lifecycle (Draft -> Submit -> Approve -> Partial Cancel) and all 11 reports', () => {
  const types = leaveDemoStore.listCompliantTypes();
  const annual = types.find((t) => t.canonicalCode === 'ANNUAL_LEAVE')!;
  const balancesBefore = leaveDemoStore.listBalances(2026);
  const empId = balancesBefore[0].employeeId;
  const availBefore = Number(balancesBefore.find((b) => b.employeeId === empId && b.leaveTypeCode === 'ANNUAL_LEAVE')!.availableDays);

  // 1. Save Draft (zero balance impact)
  const draft = leaveDemoStore.createRequest({
    employeeId: empId,
    leaveTypeId: annual.id,
    startDate: '2026-10-12',
    endDate: '2026-10-14', // 3 working days
    durationMode: 'FULL_DAY',
    reason: 'Unit test draft leave request',
    saveAsDraft: true,
  });
  assert.equal(draft.status, 'DRAFT');
  const availAfterDraft = Number(leaveDemoStore.listBalances(2026).find((b) => b.employeeId === empId && b.leaveTypeCode === 'ANNUAL_LEAVE')!.availableDays);
  assert.equal(availAfterDraft, availBefore);

  // 2. Submit Draft -> reserves 3 days
  const submitted = leaveDemoStore.updateDraft(draft.id, { submitNow: true });
  assert.equal(submitted.status, 'SUBMITTED');
  const availAfterSubmit = Number(leaveDemoStore.listBalances(2026).find((b) => b.employeeId === empId && b.leaveTypeCode === 'ANNUAL_LEAVE')!.availableDays);
  assert.equal(availAfterSubmit, Math.round((availBefore - 3) * 100) / 100);

  // 3. Approve -> commits 3 days
  const approved = leaveDemoStore.decideRequest(draft.id, 'APPROVE', 'Approved in TC-40');
  assert.equal(approved.status, 'APPROVED');

  // 4. Partial Cancel 1 day (2026-10-14) -> restores 1 day
  const partiallyCancelled = leaveDemoStore.decideRequest(draft.id, 'CANCEL_APPROVED', 'Returning early', ['2026-10-14']);
  assert.equal(partiallyCancelled.status, 'APPROVED');
  assert.equal(partiallyCancelled.totalDays, '2.00');
  const availAfterPartial = Number(leaveDemoStore.listBalances(2026).find((b) => b.employeeId === empId && b.leaveTypeCode === 'ANNUAL_LEAVE')!.availableDays);
  assert.equal(availAfterPartial, Math.round((availBefore - 2) * 100) / 100);

  // 5. All 11 enterprise reports generate cleanly
  const reportCodes = [
    'INDIVIDUAL_LEAVE_BALANCE',
    'DEPARTMENT_LEAVE_BALANCE',
    'OFFICE_LEAVE_BALANCE',
    'MONTHLY_LEAVE_REPORT',
    'ANNUAL_LEAVE_REPORT',
    'LEAVE_TYPE_STATISTICS',
    'PENDING_APPROVALS',
    'LEAVE_BALANCE_RECONCILIATION',
    'PAYROLL_IMPACT',
    'LEGAL_ENTITLEMENT_COMPLIANCE',
    'AUDIT_TRAIL',
  ] as const;
  for (const code of reportCodes) {
    const rep = leaveDemoStore.generateReport(code, 2026);
    assert.equal(rep.reportCode, code);
    assert.ok(rep.columns.length >= 4);
  }
  assert.equal(minutesToDaysDecimal(daysToMinutes(2.5)), 2.5);
});
