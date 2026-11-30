/**
 * LHSE Smart E-Office V3.0 — Configurable Leave Policy & Overtime Reconciliation Engine
 *
 * Design guarantees (Sections 17 & 18):
 * - ZERO hardcoded statutory Lao leave entitlements or overtime multipliers — all rules come from
 *   effective-dated `leave_policies` and configurable OT rate tables.
 * - Deterministic overlap detection across SUBMITTED / APPROVED leave requests.
 * - Balance computation directly from policy entitlement + carry-forward + append-only `leave_transactions`.
 * - Optimistic concurrency version check preventing double-deduction under concurrent approvals.
 * - Overtime attendance reconciliation: `verifiedHours = min(approvedHours, actualAttendanceOtHours)` when
 *   reconciled against attendance records (or explicit manager-verified cap).
 */

export interface LeavePolicyConfig {
  id: string;
  leaveTypeId: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  annualEntitlementDays: number;
  accrualMethod: 'ANNUAL_UPFRONT' | 'MONTHLY_ACCRUAL' | 'PER_EVENT';
  maxCarryForwardDays: number;
  minNoticeDays: number;
}

export interface LeaveTransactionInput {
  txType: 'ACCRUAL' | 'DEDUCTION' | 'REVERSAL' | 'CARRY_FORWARD' | 'MANUAL_ADJUSTMENT';
  deltaDays: number; // positive adds balance, negative deducts balance
}

export interface ExistingLeaveSpan {
  id: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: string;
}

export interface OtRateCategoryConfig {
  categoryCode: string;
  labelLo: string;
  labelEn: string;
  multiplier: number;
}

/**
 * Selects the active effective-dated leave policy for a given target date.
 */
export function resolveEffectiveLeavePolicy(
  policies: LeavePolicyConfig[],
  leaveTypeId: string,
  asOfDate: string,
): LeavePolicyConfig | null {
  const matching = policies
    .filter(
      (p) =>
        p.leaveTypeId === leaveTypeId &&
        p.effectiveFrom <= asOfDate &&
        (!p.effectiveTo || p.effectiveTo >= asOfDate),
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return matching[0] ?? null;
}

/**
 * Calculates working leave days between startDate and endDate (inclusive),
 * excluding weekends (Sat/Sun) and configured public holidays.
 */
export function calculateLeaveDays(params: {
  startDate: string;
  endDate: string;
  isHalfDay?: boolean;
  holidayDates?: Set<string>;
}): { valid: boolean; totalDays: number; error?: string } {
  const { startDate, endDate, isHalfDay = false, holidayDates = new Set() } = params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { valid: false, totalDays: 0, error: 'Invalid date format (expected YYYY-MM-DD).' };
  }
  if (endDate < startDate) {
    return { valid: false, totalDays: 0, error: 'Leave end date cannot be earlier than start date.' };
  }
  if (isHalfDay) {
    if (startDate !== endDate) {
      return { valid: false, totalDays: 0, error: 'Half-day leave must start and end on the same calendar date.' };
    }
    return { valid: true, totalDays: 0.5 };
  }

  let count = 0;
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  let safetyDays = 0;

  while (cursor <= end && safetyDays < 366) {
    const dow = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    if (dow !== 0 && dow !== 6 && !holidayDates.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safetyDays += 1;
  }

  if (count <= 0) {
    return { valid: false, totalDays: 0, error: 'Selected date range contains only weekends or public holidays.' };
  }
  return { valid: true, totalDays: count };
}

/**
 * Checks whether a proposed leave request overlaps any existing SUBMITTED or APPROVED leave request.
 */
export function detectLeaveOverlap(
  existingRequests: ExistingLeaveSpan[],
  proposedStart: string,
  proposedEnd: string,
  excludeRequestId?: string,
): { hasOverlap: boolean; conflictingRequestId?: string } {
  for (const req of existingRequests) {
    if (excludeRequestId && req.id === excludeRequestId) continue;
    if (req.status !== 'SUBMITTED' && req.status !== 'APPROVED') continue;
    if (proposedStart <= req.endDate && proposedEnd >= req.startDate) {
      return { hasOverlap: true, conflictingRequestId: req.id };
    }
  }
  return { hasOverlap: false };
}

/**
 * Computes exact leave balance from configurable effective-dated policy + ledger transactions + pending requests.
 */
export function computeLeaveBalanceFromLedger(params: {
  policy: LeavePolicyConfig;
  monthsElapsedInYear?: number;
  carriedForwardDays: number;
  transactions: LeaveTransactionInput[];
  pendingRequestDays: number;
}): {
  entitledDays: number;
  carriedForwardDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
} {
  const { policy, monthsElapsedInYear = 12, transactions, pendingRequestDays } = params;
  const cappedCarry = Math.min(Math.max(0, params.carriedForwardDays), policy.maxCarryForwardDays);

  let entitledDays = policy.annualEntitlementDays;
  if (policy.accrualMethod === 'MONTHLY_ACCRUAL') {
    const months = Math.min(12, Math.max(0, monthsElapsedInYear));
    entitledDays = Number(((policy.annualEntitlementDays * months) / 12).toFixed(2));
  }

  let ledgerNetDelta = 0;
  let usedDays = 0;
  for (const tx of transactions) {
    ledgerNetDelta += tx.deltaDays;
    if (tx.txType === 'DEDUCTION') {
      usedDays += Math.abs(tx.deltaDays);
    } else if (tx.txType === 'REVERSAL') {
      usedDays = Math.max(0, usedDays - Math.abs(tx.deltaDays));
    }
  }

  const remainingDays = Number((entitledDays + cappedCarry + ledgerNetDelta - pendingRequestDays).toFixed(2));
  return {
    entitledDays: Number(entitledDays.toFixed(2)),
    carriedForwardDays: Number(cappedCarry.toFixed(2)),
    usedDays: Number(usedDays.toFixed(2)),
    pendingDays: Number(Math.max(0, pendingRequestDays).toFixed(2)),
    remainingDays,
  };
}

/**
 * Validates leave request submission against balance, overlap, and policy notice days.
 */
export function validateLeaveSubmission(params: {
  startDate: string;
  endDate: string;
  isHalfDay?: boolean;
  isPaidLeaveType: boolean;
  availableRemainingDays: number;
  existingRequests: ExistingLeaveSpan[];
  holidayDates?: Set<string>;
  minNoticeDays?: number;
  todayIso?: string;
}): { valid: boolean; code: string; totalDays: number; error?: string } {
  const days = calculateLeaveDays({
    startDate: params.startDate,
    endDate: params.endDate,
    isHalfDay: params.isHalfDay,
    holidayDates: params.holidayDates,
  });
  if (!days.valid) {
    return { valid: false, code: 'INVALID_LEAVE_DATES', totalDays: 0, error: days.error };
  }

  if (params.minNoticeDays && params.minNoticeDays > 0 && params.todayIso) {
    const diffDays = Math.floor((Date.parse(`${params.startDate}T00:00:00Z`) - Date.parse(`${params.todayIso}T00:00:00Z`)) / 86_400_000);
    if (diffDays < params.minNoticeDays) {
      return {
        valid: false,
        code: 'LEAVE_MIN_NOTICE_VIOLATION',
        totalDays: days.totalDays,
        error: `This leave policy requires at least ${params.minNoticeDays} days advance notice.`,
      };
    }
  }

  const overlap = detectLeaveOverlap(params.existingRequests, params.startDate, params.endDate);
  if (overlap.hasOverlap) {
    return {
      valid: false,
      code: 'LEAVE_OVERLAP_DETECTED',
      totalDays: days.totalDays,
      error: 'Leave dates overlap with an existing submitted or approved leave request.',
    };
  }

  if (params.isPaidLeaveType && days.totalDays > params.availableRemainingDays) {
    return {
      valid: false,
      code: 'INSUFFICIENT_LEAVE_BALANCE',
      totalDays: days.totalDays,
      error: `Requested ${days.totalDays} day(s) exceeds available leave balance (${params.availableRemainingDays} days).`,
    };
  }

  return { valid: true, code: 'LEAVE_VALID', totalDays: days.totalDays };
}

/**
 * Optimistic concurrency guard for concurrent leave approval/rejection (prevents double-deduction).
 */
export function checkOptimisticVersionLock(expectedVersion: number, actualVersion: number): { ok: boolean; code?: string } {
  if (expectedVersion !== actualVersion) {
    return { ok: false, code: 'CONCURRENT_MODIFICATION_CONFLICT' };
  }
  return { ok: true };
}

/**
 * Reconciles approved Overtime Request hours against actual attendance overtime minutes.
 * Ensures payroll only pays verified OT hours (never exceeds approved cap, and flags discrepancy if attendance < approved).
 */
export function reconcileOvertimeWithAttendance(params: {
  approvedHours: number;
  actualAttendanceOtMinutes: number;
  allowAttendanceCapOverride?: boolean;
}): {
  verifiedHours: number;
  actualAttendanceOtHours: number;
  discrepancyHours: number;
  reconciliationStatus: 'MATCHED' | 'CAPPED_TO_ATTENDANCE' | 'NO_ATTENDANCE_LOG';
} {
  const actualHours = Number((Math.max(0, params.actualAttendanceOtMinutes) / 60).toFixed(2));
  const approved = Number(Math.max(0, params.approvedHours).toFixed(2));

  if (actualHours === 0) {
    return {
      verifiedHours: params.allowAttendanceCapOverride ? approved : 0,
      actualAttendanceOtHours: 0,
      discrepancyHours: approved,
      reconciliationStatus: 'NO_ATTENDANCE_LOG',
    };
  }

  const verified = params.allowAttendanceCapOverride ? approved : Math.min(approved, actualHours);
  return {
    verifiedHours: Number(verified.toFixed(2)),
    actualAttendanceOtHours: actualHours,
    discrepancyHours: Number(Math.max(0, approved - actualHours).toFixed(2)),
    reconciliationStatus: actualHours >= approved ? 'MATCHED' : 'CAPPED_TO_ATTENDANCE',
  };
}
