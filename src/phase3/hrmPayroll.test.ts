import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessHrmReport,
  canMutateEmployeePrivateProfile,
  canReadCompensationOrPayslip,
  canReadEmployeePrivateProfile,
  canReadHrmOperationalRecord,
  evaluatePayrollTransitionAuthorization,
  HrmActorContext,
} from './hrmPolicy.ts';
import {
  computeDailyAttendance,
  normalizeAndDeduplicatePunches,
  parseZktecoBatchText,
  validateAttendanceAdjustmentInput,
} from './attendanceEngine.ts';
import {
  calculateLeaveDays,
  checkOptimisticVersionLock,
  computeLeaveBalanceFromLedger,
  detectLeaveOverlap,
  reconcileOvertimeWithAttendance,
  resolveEffectiveLeavePolicy,
  validateLeaveSubmission,
} from './leaveAndOtEngine.ts';
import {
  aggregatePayrollRunTotals,
  calculateEmployeePayslip,
  calculateProgressiveIncomeTaxCents,
  formatCentsToDecimal,
  isPayrollRunImmutable,
  multiplyCentsByPercent,
  parseDecimalToCents,
} from './payrollEngine.ts';

const ORG_ID = 'org-lhse-01';
const OFF_VTE = 'off-vte-hq';
const OFF_HSA = 'off-hsa-office';
const DEPT_ADM = 'dept-adm-fin';
const DEPT_FLY = 'dept-fly-ash';

const superAdmin: HrmActorContext = {
  id: 'u-admin',
  email: 'itadmin@lhse.la',
  roleCode: 'SUPER_ADMIN',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
  linkedEmployeeId: 'emp-admin',
};

const hrManager: HrmActorContext = {
  id: 'u-hrm',
  email: 'hrm@lhse.la',
  roleCode: 'HR_MANAGER',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
};

const financeManager: HrmActorContext = {
  id: 'u-fin',
  email: 'finance@lhse.la',
  roleCode: 'FINANCE_MANAGER',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
};

const execMd: HrmActorContext = {
  id: 'u-md',
  email: 'md@lhse.la',
  roleCode: 'EXECUTIVE_MD',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
};

const deptManagerFly: HrmActorContext = {
  id: 'u-dm-fly',
  email: 'dm.flyash@lhse.la',
  roleCode: 'DEPT_MANAGER',
  organizationId: ORG_ID,
  officeId: OFF_HSA,
  departmentId: DEPT_FLY,
  mfaVerified: true,
  stepUpVerified: false,
};

const employeeSelf: HrmActorContext = {
  id: 'u-emp-1',
  email: 'staff1@lhse.la',
  roleCode: 'EMPLOYEE',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: false,
  stepUpVerified: false,
  linkedEmployeeId: 'emp-1',
};

const auditor: HrmActorContext = {
  id: 'u-aud',
  email: 'audit@lhse.la',
  roleCode: 'INTERNAL_AUDITOR',
  organizationId: ORG_ID,
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
  stepUpVerified: true,
};

// ============================================================================
// 1. RBAC / ABAC / FIELD-LEVEL & SEPARATION OF DUTIES TESTS
// ============================================================================

test('HRM-01: IT Admin (SUPER_ADMIN) strictly blocked from private HR profiles, salaries, payslips & HR/Payroll reports', () => {
  const targetEmp = {
    id: 'emp-1',
    email: 'staff1@lhse.la',
    organizationId: ORG_ID,
    officeId: OFF_VTE,
    departmentId: DEPT_ADM,
  };

  // IT Admin blocked from another employee's private profile
  assert.equal(canReadEmployeePrivateProfile(superAdmin, targetEmp).allowed, false);
  assert.equal(canReadEmployeePrivateProfile(superAdmin, targetEmp).code, 'DENY_IT_ADMIN_PRIVATE_HR');
  assert.equal(canMutateEmployeePrivateProfile(superAdmin, targetEmp).allowed, false);

  // IT Admin blocked from another employee's salary/payslip
  assert.equal(
    canReadCompensationOrPayslip(superAdmin, {
      employeeId: 'emp-1',
      employeeEmail: 'staff1@lhse.la',
      organizationId: ORG_ID,
    }).code,
    'DENY_IT_ADMIN_PAYROLL',
  );

  // IT Admin blocked from HRM & Payroll reports
  assert.equal(canAccessHrmReport(superAdmin, 'MONTHLY_PAYROLL_SUMMARY', false).code, 'DENY_IT_ADMIN_HR_REPORTS');
  assert.equal(canAccessHrmReport(superAdmin, 'EMPLOYEE_DIRECTORY', false).code, 'DENY_IT_ADMIN_HR_REPORTS');

  // Employee self-only access works, other employee blocked
  assert.equal(canReadEmployeePrivateProfile(employeeSelf, targetEmp).allowed, true);
  assert.equal(
    canReadCompensationOrPayslip(employeeSelf, { employeeId: 'emp-1', organizationId: ORG_ID }).allowed,
    true,
  );
  assert.equal(
    canReadCompensationOrPayslip(employeeSelf, { employeeId: 'emp-2', organizationId: ORG_ID }).allowed,
    false,
  );

  // Dept Manager isolated to own department
  assert.equal(
    canReadHrmOperationalRecord(deptManagerFly, {
      organizationId: ORG_ID,
      officeId: OFF_HSA,
      departmentId: DEPT_FLY,
      employeeId: 'emp-fly-1',
    }).allowed,
    true,
  );
  assert.equal(
    canReadHrmOperationalRecord(deptManagerFly, {
      organizationId: ORG_ID,
      officeId: OFF_VTE,
      departmentId: DEPT_ADM,
      employeeId: 'emp-1',
    }).allowed,
    false,
  );

  // Internal Auditor read-only (SOD-03)
  assert.equal(canReadEmployeePrivateProfile(auditor, targetEmp).allowed, true);
  assert.equal(canMutateEmployeePrivateProfile(auditor, targetEmp).code, 'DENY_SOD_AUDITOR_READ_ONLY');
});

// ============================================================================
// 2. ATTENDANCE & ZKTECO K50 ENGINE TESTS (ASIA/VIENTIANE + OVERNIGHT + DEDUP)
// ============================================================================

test('HRM-02: ZKTeco CSV Parsing, Deterministic Deduplication & Overnight Shift Math (Asia/Vientiane UTC+07:00)', () => {
  const csv = [
    'device_user_pin,punch_time,punch_type,verify_mode',
    '1001,2026-11-30 07:55:00,CHECK_IN,FINGERPRINT',
    '1001,2026-11-30 07:55:00,CHECK_IN,FINGERPRINT', // exact duplicate!
    '1001,2026-11-30 18:05:00,CHECK_OUT,FINGERPRINT',
  ].join('\n');

  const parsed = parseZktecoBatchText(csv, 'ZK-VTE-01');
  assert.equal(parsed.length, 3);

  const dedup = normalizeAndDeduplicatePunches(parsed);
  assert.equal(dedup.uniqueEvents.length, 2);
  assert.equal(dedup.duplicateCount, 1);

  // Standard day shift (08:00 - 17:00, 60m break, 10m grace, 480m standard)
  const dayRes = computeDailyAttendance({
    workDate: '2026-11-30',
    shift: {
      startTime: '08:00',
      endTime: '17:00',
      isOvernight: false,
      breakMinutes: 60,
      graceLateMinutes: 10,
      graceEarlyLeaveMinutes: 5,
      standardWorkMinutes: 480,
    },
    punchTimestampsIso: dedup.uniqueEvents.map((e) => e.punchTimestampIso),
  });
  assert.equal(dayRes.attendanceState, 'PRESENT');
  assert.equal(dayRes.lateMinutes, 0);
  assert.equal(dayRes.workedMinutes, 550); // 10h10m - 60m break = 9h10m = 550m
  assert.equal(dayRes.overtimeMinutes, 70);

  // Overnight shift at Hongsa Fly Ash site (22:00 -> 06:00 next morning, 30m break, 450m standard)
  const nightRes = computeDailyAttendance({
    workDate: '2026-11-30',
    shift: {
      startTime: '22:00',
      endTime: '06:00',
      isOvernight: true,
      breakMinutes: 30,
      graceLateMinutes: 10,
      graceEarlyLeaveMinutes: 5,
      standardWorkMinutes: 450,
    },
    punchTimestampsIso: ['2026-11-30T22:20:00+07:00', '2026-12-01T06:05:00+07:00'],
  });
  assert.equal(nightRes.attendanceState, 'LATE');
  assert.equal(nightRes.lateMinutes, 20);
  assert.equal(nightRes.workedMinutes, 435); // 465m gross - 30m break

  // Attendance adjustment requires reason >= 5 chars
  assert.equal(validateAttendanceAdjustmentInput({ adjustedState: 'PRESENT', reason: 'ok' }).valid, false);
  assert.equal(
    validateAttendanceAdjustmentInput({ adjustedState: 'PRESENT', reason: 'Verified power outage on ZKTeco K50' }).valid,
    true,
  );
});

// ============================================================================
// 3. CONFIGURABLE LEAVE POLICY, OVERLAP, LEDGER & OT RECONCILIATION TESTS
// ============================================================================

test('HRM-03: Effective-Dated Leave Policies, Holiday Exclusion, Overlap Detection, Optimistic Lock & OT Reconciliation', () => {
  const policy = resolveEffectiveLeavePolicy(
    [
      {
        id: 'pol-2025',
        leaveTypeId: 'lt-annual',
        effectiveFrom: '2025-01-01',
        effectiveTo: '2025-12-31',
        annualEntitlementDays: 12,
        accrualMethod: 'ANNUAL_UPFRONT',
        maxCarryForwardDays: 3,
        minNoticeDays: 2,
      },
      {
        id: 'pol-2026',
        leaveTypeId: 'lt-annual',
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        annualEntitlementDays: 15,
        accrualMethod: 'ANNUAL_UPFRONT',
        maxCarryForwardDays: 5,
        minNoticeDays: 2,
      },
    ],
    'lt-annual',
    '2026-06-15',
  );
  assert.equal(policy?.id, 'pol-2026');

  // Mon 2026-11-30 to Fri 2026-12-04 with Lao National Day (2026-12-02) excluded => 4 working days
  const days = calculateLeaveDays({
    startDate: '2026-11-30',
    endDate: '2026-12-04',
    holidayDates: new Set(['2026-12-02']),
  });
  assert.equal(days.valid, true);
  assert.equal(days.totalDays, 4);

  // Overlap detection catches conflicting approved/submitted dates
  assert.equal(
    detectLeaveOverlap(
      [{ id: 'lr-1', startDate: '2026-12-01', endDate: '2026-12-03', status: 'APPROVED' }],
      '2026-12-03',
      '2026-12-05',
    ).hasOverlap,
    true,
  );

  // Ledger balance computation
  const bal = computeLeaveBalanceFromLedger({
    policy: policy!,
    carriedForwardDays: 8, // capped at 5
    transactions: [
      { txType: 'DEDUCTION', deltaDays: -4 },
      { txType: 'REVERSAL', deltaDays: 1 },
    ],
    pendingRequestDays: 2,
  });
  assert.equal(bal.carriedForwardDays, 5);
  assert.equal(bal.usedDays, 3);
  assert.equal(bal.remainingDays, 15); // 15 + 5 - 3 - 2 = 15

  // Insufficient balance rejected
  const overLimit = validateLeaveSubmission({
    startDate: '2026-12-07',
    endDate: '2026-12-11',
    isPaidLeaveType: true,
    availableRemainingDays: 3,
    existingRequests: [],
  });
  assert.equal(overLimit.valid, false);
  assert.equal(overLimit.code, 'INSUFFICIENT_LEAVE_BALANCE');

  // Optimistic lock prevents concurrent double deduction
  assert.equal(checkOptimisticVersionLock(1, 2).code, 'CONCURRENT_MODIFICATION_CONFLICT');

  // OT reconciliation caps payable OT to actual attendance OT unless explicitly overridden
  const otCapped = reconcileOvertimeWithAttendance({
    approvedHours: 4,
    actualAttendanceOtMinutes: 150, // 2.5h actual
  });
  assert.equal(otCapped.verifiedHours, 2.5);
  assert.equal(otCapped.reconciliationStatus, 'CAPPED_TO_ATTENDANCE');
});

// ============================================================================
// 4. EXACT BIGINT PAYROLL ENGINE, DOUBLE-ENTRY GL & 7-STATE SOD WORKFLOW TESTS
// ============================================================================

test('HRM-04: Exact BigInt Decimal Math, Progressive PIT, Capped SSO, Balanced GL Double-Entry & 7-State SoD', () => {
  // Exact decimal math with zero floating-point drift
  assert.equal(parseDecimalToCents('1234567.89'), 123456789n);
  assert.equal(formatCentsToDecimal(multiplyCentsByPercent(parseDecimalToCents('4500000'), 5.5)), '247500.00');

  // Configurable progressive tax brackets (test fixture — NOT hardcoded statutory law)
  const sampleBrackets = [
    { upToLak: 1_300_000, ratePercent: 0 },
    { upToLak: 5_000_000, ratePercent: 5 },
    { upToLak: 15_000_000, ratePercent: 10 },
    { upToLak: null, ratePercent: 15 },
  ];

  // Taxable income 6,000,000 -> 0 on 1.3M + 5% on 3.7M (185,000) + 10% on 1.0M (100,000) = 285,000.00
  const pit = calculateProgressiveIncomeTaxCents(parseDecimalToCents('6000000'), sampleBrackets);
  assert.equal(formatCentsToDecimal(pit), '285000.00');

  // Complete employee payslip with base salary, allowance, verified OT, 1 unpaid absence day, capped SSO
  const slip = calculateEmployeePayslip({
    employeeId: 'emp-1',
    employeeCode: 'LHSE-001',
    officeId: OFF_VTE,
    departmentId: DEPT_ADM,
    baseSalaryLak: '8800000', // 8,800,000 / 22 = 400,000/day; / 176 = 50,000/hr
    workingDaysPerMonth: 22,
    workingHoursPerDay: 8,
    unpaidAbsenceDays: 1, // -400,000.00
    workedDays: 21,
    ssoCapLak: '4500000', // capped at 4.5M -> Emp 5.5% = 247,500; Er 6.0% = 270,000
    ssoEmployeeRatePercent: 5.5,
    ssoEmployerRatePercent: 6.0,
    components: [
      {
        componentCode: 'ALW-POS',
        nameLo: 'ເງິນອຸດໜູນ',
        nameEn: 'Position Allowance',
        componentType: 'ALLOWANCE',
        amountLak: '1000000',
        isTaxable: true,
        isSsoEligible: false,
      },
    ],
    verifiedOvertimes: [{ verifiedHours: 4, rateMultiplier: 1.5, rateCategory: 'WEEKDAY' }], // 4 * 50k * 1.5 = 300,000
    pitBracketsLak: sampleBrackets,
  });

  assert.equal(slip.absenceDeductionLak, '400000.00');
  assert.equal(slip.overtimeLak, '300000.00');
  assert.equal(slip.grossPayLak, '10100000.00'); // 8.8M + 1.0M + 0.3M
  assert.equal(slip.ssoEmployeeLak, '247500.00');
  assert.equal(slip.ssoEmployerLak, '270000.00');

  // Double-entry Finance GL journal MUST balance strictly (totalDebitLak === totalCreditLak)
  const agg = aggregatePayrollRunTotals('PR-2026-11-01', '2026-11', [slip]);
  assert.equal(agg.financeJournalPayload.balanced, true);
  assert.equal(agg.financeJournalPayload.totalDebitLak, agg.financeJournalPayload.totalCreditLak);

  // 7-State Payroll SoD & Step-Up MFA enforcement
  // Creator cannot HR review own payroll run
  const selfReview = evaluatePayrollTransitionAuthorization({
    actor: hrManager,
    currentStatus: 'CALCULATED',
    targetStatus: 'HR_REVIEWED',
    runActors: {
      createdByUserId: hrManager.id,
      hrReviewedByUserId: null,
      financeReviewedByUserId: null,
      approvedByUserId: null,
    },
  });
  assert.equal(selfReview.allowed, false);
  assert.equal(selfReview.code, 'DENY_SOD_PAYROLL_CREATOR_REVIEW');

  // Executive approval requires Step-Up MFA
  const noStepUp = evaluatePayrollTransitionAuthorization({
    actor: { ...execMd, stepUpVerified: false },
    currentStatus: 'FINANCE_REVIEWED',
    targetStatus: 'APPROVED',
    runActors: {
      createdByUserId: 'u-prep',
      hrReviewedByUserId: hrManager.id,
      financeReviewedByUserId: financeManager.id,
      approvedByUserId: null,
    },
  });
  assert.equal(noStepUp.allowed, false);
  assert.equal(noStepUp.code, 'DENY_STEP_UP_MFA_REQUIRED');

  // With Step-Up MFA and distinct actors, approval succeeds
  const approved = evaluatePayrollTransitionAuthorization({
    actor: execMd,
    currentStatus: 'FINANCE_REVIEWED',
    targetStatus: 'APPROVED',
    runActors: {
      createdByUserId: 'u-prep',
      hrReviewedByUserId: hrManager.id,
      financeReviewedByUserId: financeManager.id,
      approvedByUserId: null,
    },
  });
  assert.equal(approved.allowed, true);

  // Finalized & Paid payroll runs are immutable
  assert.equal(isPayrollRunImmutable('APPROVED'), false);
  assert.equal(isPayrollRunImmutable('FINALIZED'), true);
  assert.equal(isPayrollRunImmutable('PAID'), true);
});
