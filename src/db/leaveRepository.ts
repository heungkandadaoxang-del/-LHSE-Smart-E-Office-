import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  attendanceDailyRecords,
  auditLogs,
  departments,
  employeeWorkSchedules,
  employees,
  holidayCalendars,
  leaveAdjustments,
  leaveApprovals,
  leaveAttachments,
  leaveBalanceLedger,
  leaveBalances,
  leaveEntitlements,
  leavePolicyVersions,
  leaveRequestDays,
  leaveRequests,
  leaveTransactions,
  leaveTypes,
  notificationOutbox,
  offices,
  payrollPeriods,
  salaryStructures,
  users,
} from './schema.ts';
import { createNotification, getPrimaryOrganization, notifyScopedUsers, writeAuditLog } from './repository.ts';
import {
  canReadHrmOperationalRecord,
  canSubmitHrmRequestForTarget,
  HrmActorContext,
} from '../phase3/hrmPolicy.ts';
import {
  buildDefaultLaoPolicyVersions,
  buildLifecycleLedgerEntries,
  calculatePreciseLeaveDuration,
  canAccessMedicalAttachment,
  canActivateLeavePolicyVersion,
  canPerformLeaveApprovalAction,
  classifyApprovedLeaveForAttendance,
  computeLeavePayrollImpact,
  daysToMinutes,
  DEFAULT_STANDARD_DAY_MINUTES,
  detectAttendanceLeaveConflict,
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
  validateLeaveAttachmentUpload,
} from '../phase3/leaveComplianceEngine.ts';
import {
  EmployeeWorkScheduleRecord,
  LeaveAdjustmentRecord,
  LeaveApprovalDecisionAction,
  LeaveAttachmentRecord,
  LeaveAttendanceConflictRecord,
  LeaveBalanceDetailedRecord,
  LeaveBalanceLedgerRecord,
  LeaveCalculationPreview,
  LeaveDurationMode,
  LeaveOverviewPayload,
  LeavePayrollImpactRow,
  LeavePolicyVersionRecord,
  LeaveReportCode,
  LeaveReportResult,
  LeaveRequestDetailedRecord,
  LeaveRequestWorkflowStatus,
  PersonalLeaveLegalEvent,
} from '../phase3/types.ts';

function shortLeaveCode(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${new Date().getFullYear()}-${rand}`;
}

function isMissingTableError(err: unknown): boolean {
  const code = (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === '42P01' || code === '42703';
}

async function safeSelectOrEmpty<T>(fn: () => Promise<T[]>): Promise<T[]> {
  try {
    return await fn();
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}

function mapPolicyRow(row: typeof leavePolicyVersions.$inferSelect): LeavePolicyVersionRecord {
  return {
    id: row.id,
    leaveTypeId: row.leaveTypeId,
    leaveTypeCode: row.leaveTypeCode,
    versionNumber: row.versionNumber,
    category: row.category as 'STATUTORY' | 'ENTERPRISE_BENEFIT',
    policyNameLo: row.policyNameLo,
    policyNameEn: row.policyNameEn,
    legalReference: row.legalReference,
    officialSourceUrl: row.officialSourceUrl,
    eligibilityCriteriaLo: row.eligibilityCriteriaLo,
    eligibilityCriteriaEn: row.eligibilityCriteriaEn,
    minContinuousServiceDays: row.minContinuousServiceDays,
    dailyWorkerMinServiceDays: row.dailyWorkerMinServiceDays,
    entitlementDays: String(row.entitlementDays),
    hazardousEntitlementDays: row.hazardousEntitlementDays ? String(row.hazardousEntitlementDays) : null,
    minPostpartumDays: row.minPostpartumDays ?? null,
    maxHourlyPerDay: row.maxHourlyPerDay ? String(row.maxHourlyPerDay) : null,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo ?? null,
    employmentClassifications: (row.employmentClassificationsJson ?? ['MONTHLY_SALARIED']) as LeavePolicyVersionRecord['employmentClassifications'],
    requiredDocumentsLo: row.requiredDocumentsLo,
    requiredDocumentsEn: row.requiredDocumentsEn,
    requiresMedicalCertificate: row.requiresMedicalCertificate,
    isMedicalConfidential: row.isMedicalConfidential,
    countingMethod: row.countingMethod as LeavePolicyVersionRecord['countingMethod'],
    salaryTreatment: row.salaryTreatment as LeavePolicyVersionRecord['salaryTreatment'],
    socialSecurityTreatmentLo: row.socialSecurityTreatmentLo,
    socialSecurityTreatmentEn: row.socialSecurityTreatmentEn,
    approvalWorkflowSteps: row.approvalWorkflowStepsJson ?? ['DEPT_MANAGER', 'HR_VERIFICATION'],
    directorApprovalThresholdDays: row.directorApprovalThresholdDays ?? null,
    maxCarryForwardDays: String(row.maxCarryForwardDays),
    allowEmployerUnusedCompensation: row.allowEmployerUnusedCompensation,
    allowAutoExpiry: row.allowAutoExpiry,
    deductsFromAnnualLeave: row.deductsFromAnnualLeave,
    legalVerificationStatus: row.legalVerificationStatus as LeavePolicyVersionRecord['legalVerificationStatus'],
    verifiedByEmail: row.verifiedByEmail ?? null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    verificationNotes: row.verificationNotes,
    isActive: row.isActive,
  };
}

function normalizeLeaveTypeCode(code: string): string {
  if (code === 'ANNUAL') return 'ANNUAL_LEAVE';
  if (code === 'SICK') return 'SICK_LEAVE';
  if (code === 'UNPAID') return 'UNPAID_LEAVE';
  return code;
}

/**
 * Ensures all 14 statutory & enterprise Lao Labour Law No. 43/NA leave types exist in `leave_types`
 * without deleting or overwriting any existing records (preserving legacy codes such as ANNUAL/SICK/UNPAID).
 */
export async function listLeaveTypesWithCompliance() {
  const org = await getPrimaryOrganization();
  let existing = await db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id));

  const existingCanonical = new Set(existing.map((lt) => normalizeLeaveTypeCode(lt.code)));
  const missingCatalogItems = LAO_LEAVE_TYPE_CATALOG.filter((c) => !existingCanonical.has(c.code));

  if (missingCatalogItems.length > 0) {
    try {
      await db
        .insert(leaveTypes)
        .values(
          missingCatalogItems.map((c) => ({
            organizationId: org.id,
            code: c.code,
            nameLo: c.nameLo,
            nameEn: c.nameEn,
            isPaid: c.isPaid,
            requiresAttachment: c.requiresAttachment,
            allowHalfDay: c.allowHalfDay,
            status: 'ACTIVE',
          })),
        )
        .onConflictDoNothing({ target: leaveTypes.code });
      existing = await db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id));
    } catch {
      // If a least-privilege runtime DB role cannot INSERT into leave_types, preserve existing rows cleanly.
    }
  }

  const catalogByCode = new Map(LAO_LEAVE_TYPE_CATALOG.map((c, idx) => [c.code, { ...c, sortOrder: idx }]));

  return existing
    .map((lt) => {
      const normalizedCode = normalizeLeaveTypeCode(lt.code);
      const cat = catalogByCode.get(normalizedCode);
      return {
        ...lt,
        canonicalCode: normalizedCode,
        category: cat?.category ?? ('ENTERPRISE_BENEFIT' as const),
        allowHourly: cat?.allowHourly ?? false,
        isMedicalConfidential: cat?.isMedicalConfidential ?? false,
        legalReference: cat?.legalReference ?? '',
        _sortOrder: cat?.sortOrder ?? 999,
      };
    })
    .sort((a, b) => a._sortOrder - b._sortOrder || a.code.localeCompare(b.code))
    .map(({ _sortOrder: _ignored, ...rest }) => rest);
}

export async function listLeavePolicyVersions(): Promise<LeavePolicyVersionRecord[]> {
  const org = await getPrimaryOrganization();
  const rows = await safeSelectOrEmpty(() =>
    db
      .select()
      .from(leavePolicyVersions)
      .where(eq(leavePolicyVersions.organizationId, org.id))
      .orderBy(leavePolicyVersions.leaveTypeCode, desc(leavePolicyVersions.versionNumber)),
  );
  if (rows.length > 0) {
    return rows.map(mapPolicyRow);
  }
  const existingTypes = await db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id));
  const byCode = new Map<string, string>();
  for (const t of existingTypes) {
    byCode.set(t.code, t.id);
    if (t.code === 'ANNUAL') byCode.set('ANNUAL_LEAVE', t.id);
    if (t.code === 'SICK') byCode.set('SICK_LEAVE', t.id);
    if (t.code === 'UNPAID') byCode.set('UNPAID_LEAVE', t.id);
  }
  // Unverified baseline templates until HR/Legal signs off in DB
  return buildDefaultLaoPolicyVersions(byCode, false);
}

export async function createOrVersionLeavePolicy(
  actor: HrmActorContext,
  data: {
    leaveTypeId: string;
    leaveTypeCode: string;
    category: 'STATUTORY' | 'ENTERPRISE_BENEFIT';
    policyNameLo: string;
    policyNameEn: string;
    legalReference: string;
    officialSourceUrl: string;
    eligibilityCriteriaLo: string;
    eligibilityCriteriaEn: string;
    minContinuousServiceDays: number;
    dailyWorkerMinServiceDays: number;
    entitlementDays: number;
    hazardousEntitlementDays?: number | null;
    minPostpartumDays?: number | null;
    maxHourlyPerDay?: number | null;
    effectiveFrom: string;
    effectiveTo?: string | null;
    employmentClassifications: string[];
    requiredDocumentsLo: string;
    requiredDocumentsEn: string;
    requiresMedicalCertificate: boolean;
    isMedicalConfidential: boolean;
    countingMethod: 'WORKING_DAYS' | 'CALENDAR_DAYS' | 'HOURLY' | 'PER_EVENT';
    salaryTreatment: 'FULL_PAY' | 'UNPAID' | 'SSO_AND_EMPLOYER' | 'PARTIAL_PAY';
    socialSecurityTreatmentLo: string;
    socialSecurityTreatmentEn: string;
    approvalWorkflowSteps: string[];
    directorApprovalThresholdDays?: number | null;
    maxCarryForwardDays: number;
    allowEmployerUnusedCompensation: boolean;
    allowAutoExpiry: boolean;
    deductsFromAnnualLeave: boolean;
  },
): Promise<LeavePolicyVersionRecord> {
  const existing = await db
    .select()
    .from(leavePolicyVersions)
    .where(and(eq(leavePolicyVersions.organizationId, actor.organizationId), eq(leavePolicyVersions.leaveTypeCode, data.leaveTypeCode)))
    .orderBy(desc(leavePolicyVersions.versionNumber));
  const nextVersion = (existing[0]?.versionNumber ?? 0) + 1;

  // Newly created policy ALWAYS starts as LEGAL_REVIEW_REQUIRED & isActive = false
  const [created] = await db
    .insert(leavePolicyVersions)
    .values({
      organizationId: actor.organizationId,
      leaveTypeId: data.leaveTypeId,
      leaveTypeCode: data.leaveTypeCode,
      versionNumber: nextVersion,
      category: data.category,
      policyNameLo: data.policyNameLo,
      policyNameEn: data.policyNameEn,
      legalReference: data.legalReference,
      officialSourceUrl: data.officialSourceUrl,
      eligibilityCriteriaLo: data.eligibilityCriteriaLo,
      eligibilityCriteriaEn: data.eligibilityCriteriaEn,
      minContinuousServiceDays: data.minContinuousServiceDays,
      dailyWorkerMinServiceDays: data.dailyWorkerMinServiceDays,
      entitlementDays: data.entitlementDays.toFixed(2),
      hazardousEntitlementDays: data.hazardousEntitlementDays != null ? data.hazardousEntitlementDays.toFixed(2) : null,
      minPostpartumDays: data.minPostpartumDays ?? null,
      maxHourlyPerDay: data.maxHourlyPerDay != null ? data.maxHourlyPerDay.toFixed(2) : null,
      effectiveFrom: data.effectiveFrom,
      effectiveTo: data.effectiveTo ?? null,
      employmentClassificationsJson: data.employmentClassifications,
      requiredDocumentsLo: data.requiredDocumentsLo,
      requiredDocumentsEn: data.requiredDocumentsEn,
      requiresMedicalCertificate: data.requiresMedicalCertificate,
      isMedicalConfidential: data.isMedicalConfidential,
      countingMethod: data.countingMethod,
      salaryTreatment: data.salaryTreatment,
      socialSecurityTreatmentLo: data.socialSecurityTreatmentLo,
      socialSecurityTreatmentEn: data.socialSecurityTreatmentEn,
      approvalWorkflowStepsJson: data.approvalWorkflowSteps,
      directorApprovalThresholdDays: data.directorApprovalThresholdDays ?? null,
      maxCarryForwardDays: data.maxCarryForwardDays.toFixed(2),
      allowEmployerUnusedCompensation: data.allowEmployerUnusedCompensation,
      allowAutoExpiry: data.allowAutoExpiry,
      deductsFromAnnualLeave: data.deductsFromAnnualLeave,
      legalVerificationStatus: 'LEGAL_REVIEW_REQUIRED',
      isActive: false,
      createdBy: actor.id,
      updatedBy: actor.id,
    })
    .returning();

  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: actor.officeId,
    departmentId: actor.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_POLICY_VERSION_CREATE',
    entityType: 'leave_policy_versions',
    entityId: created.id,
    summaryLo: `ສ້າງນະໂຍບາຍລາພັກ ${created.leaveTypeCode} v${created.versionNumber} (ລໍຖ້າ HR/Legal ກວດຢືນຢັນ)`,
    summaryEn: `Created leave policy ${created.leaveTypeCode} v${created.versionNumber} (LEGAL_REVIEW_REQUIRED)`,
  });

  return mapPolicyRow(created);
}

export async function verifyAndActivatePolicyVersion(
  actor: HrmActorContext,
  policyVersionId: string,
  verificationStatus: 'HR_LEGAL_APPROVED' | 'LEGAL_REVIEW_REQUIRED',
  notes: string,
  activateNow: boolean,
): Promise<LeavePolicyVersionRecord> {
  const [existing] = await db
    .select()
    .from(leavePolicyVersions)
    .where(and(eq(leavePolicyVersions.id, policyVersionId), eq(leavePolicyVersions.organizationId, actor.organizationId)))
    .limit(1);
  if (!existing) {
    throw Object.assign(new Error('Leave policy version not found'), { code: 'NOT_FOUND', statusCode: 404 });
  }

  if (activateNow) {
    const check = canActivateLeavePolicyVersion({
      legalVerificationStatus: verificationStatus,
      legalReference: existing.legalReference,
      officialSourceUrl: existing.officialSourceUrl,
    });
    if (!check.allowed) {
      throw Object.assign(new Error(check.reason), { code: check.code, statusCode: 400 });
    }
  }

  const updated = await db.transaction(async (tx) => {
    if (activateNow && verificationStatus === 'HR_LEGAL_APPROVED') {
      await tx
        .update(leavePolicyVersions)
        .set({ isActive: false, legalVerificationStatus: 'SUPERSEDED', updatedBy: actor.id, updatedAt: new Date() })
        .where(
          and(
            eq(leavePolicyVersions.organizationId, actor.organizationId),
            eq(leavePolicyVersions.leaveTypeCode, existing.leaveTypeCode),
            eq(leavePolicyVersions.isActive, true),
          ),
        );
    }

    const [row] = await tx
      .update(leavePolicyVersions)
      .set({
        legalVerificationStatus: verificationStatus,
        verifiedByUserId: verificationStatus === 'HR_LEGAL_APPROVED' ? actor.id : null,
        verifiedByEmail: verificationStatus === 'HR_LEGAL_APPROVED' ? actor.email : null,
        verifiedAt: verificationStatus === 'HR_LEGAL_APPROVED' ? new Date() : null,
        verificationNotes: notes,
        isActive: activateNow && verificationStatus === 'HR_LEGAL_APPROVED',
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${leavePolicyVersions.version} + 1`,
      })
      .where(eq(leavePolicyVersions.id, existing.id))
      .returning();
    return row;
  });

  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: actor.officeId,
    departmentId: actor.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_POLICY_VERIFY',
    entityType: 'leave_policy_versions',
    entityId: updated.id,
    summaryLo: `ຢືນຢັນນະໂຍບາຍ ${updated.leaveTypeCode} v${updated.versionNumber}: ${verificationStatus}`,
    summaryEn: `Verified leave policy ${updated.leaveTypeCode} v${updated.versionNumber}: ${verificationStatus}`,
  });

  return mapPolicyRow(updated);
}

export async function listEmployeeWorkSchedules(actor: HrmActorContext): Promise<EmployeeWorkScheduleRecord[]> {
  const org = await getPrimaryOrganization();
  const [empRows, schedRows] = await Promise.all([
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
    safeSelectOrEmpty(() =>
      db.select().from(employeeWorkSchedules).where(eq(employeeWorkSchedules.organizationId, org.id)),
    ),
  ]);
  const schedByEmp = new Map(schedRows.map((s) => [s.employeeId, s]));

  return empRows
    .filter((e) => canReadHrmOperationalRecord(actor, { organizationId: e.organizationId, officeId: e.officeId, departmentId: e.departmentId, employeeId: e.id }).allowed)
    .map((e) => {
      const s = schedByEmp.get(e.id);
      const issues: string[] = [];
      if (!e.hireDate) issues.push('MISSING_HIRE_DATE');
      if (!s) issues.push('UNVERIFIED_WORK_SCHEDULE');
      return {
        id: s?.id ?? `sched-${e.id}`,
        employeeId: e.id,
        employmentClassification: (s?.employmentClassification ?? (e.employmentType === 'CONTRACT' ? 'FIXED_TERM_CONTRACT' : 'MONTHLY_SALARIED')) as EmployeeWorkScheduleRecord['employmentClassification'],
        workDaysMask: s?.workDaysMask ?? '1,2,3,4,5',
        standardDailyMinutes: s?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
        hazardClassification: (s?.hazardClassification ?? 'STANDARD') as EmployeeWorkScheduleRecord['hazardClassification'],
        hazardApprovedBy: s?.hazardApprovedBy ?? null,
        hazardApprovedAt: s?.hazardApprovedAt ? s.hazardApprovedAt.toISOString() : null,
        gender: (s?.gender ?? 'UNSPECIFIED') as EmployeeWorkScheduleRecord['gender'],
        reportingManagerEmployeeId: s?.reportingManagerEmployeeId ?? null,
        needsHrVerification: (s?.needsHrVerification ?? false) || issues.length > 0,
        verificationIssues: s?.verificationIssuesJson?.length ? s.verificationIssuesJson : issues,
      };
    });
}

export async function previewLeaveCalculation(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    durationMode: LeaveDurationMode;
    hourlyHours?: number | null;
    personalEventType?: PersonalLeaveLegalEvent | null;
  },
): Promise<LeaveCalculationPreview> {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const authz = canSubmitHrmRequestForTarget(actor, emp);
  if (!authz.allowed) throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });

  const [lt] = await db.select().from(leaveTypes).where(eq(leaveTypes.id, data.leaveTypeId)).limit(1);
  if (!lt) throw Object.assign(new Error('Leave type not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const canonicalCode =
    lt.code === 'ANNUAL' ? 'ANNUAL_LEAVE' : lt.code === 'SICK' ? 'SICK_LEAVE' : lt.code === 'UNPAID' ? 'UNPAID_LEAVE' : lt.code;

  const [policies, holidays, schedules, ledgerRows, legacyBalances, existingReqs] = await Promise.all([
    listLeavePolicyVersions(),
    db.select().from(holidayCalendars).where(eq(holidayCalendars.organizationId, emp.organizationId)),
    safeSelectOrEmpty(() =>
      db.select().from(employeeWorkSchedules).where(eq(employeeWorkSchedules.employeeId, emp.id)).limit(1),
    ),
    safeSelectOrEmpty(() =>
      db
        .select()
        .from(leaveBalanceLedger)
        .where(
          and(
            eq(leaveBalanceLedger.employeeId, emp.id),
            eq(leaveBalanceLedger.leaveTypeId, lt.id),
            eq(leaveBalanceLedger.leaveYear, Number(data.startDate.slice(0, 4)) || new Date().getFullYear()),
          ),
        ),
    ),
    db
      .select()
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.employeeId, emp.id),
          eq(leaveBalances.leaveTypeId, lt.id),
          eq(leaveBalances.leaveYear, Number(data.startDate.slice(0, 4)) || new Date().getFullYear()),
        ),
      )
      .limit(1),
    db.select().from(leaveRequests).where(eq(leaveRequests.employeeId, emp.id)),
  ]);

  const activePolicy =
    resolveActivePolicyVersion(policies, canonicalCode, data.startDate, true) ??
    policies.find((p) => p.leaveTypeCode === canonicalCode) ??
    buildDefaultLaoPolicyVersions(new Map([[canonicalCode, lt.id]]), false).find((p) => p.leaveTypeCode === canonicalCode)!;

  const sched = schedules[0];
  const eligibility = evaluateEmployeeLeaveEligibility({
    employee: {
      employeeId: emp.id,
      hireDate: emp.hireDate,
      employmentStatus: emp.status,
      employmentClassification: (sched?.employmentClassification ??
        (emp.employmentType === 'CONTRACT' ? 'FIXED_TERM_CONTRACT' : 'MONTHLY_SALARIED')) as EmployeeWorkScheduleRecord['employmentClassification'],
      hazardClassification: (sched?.hazardClassification ?? 'STANDARD') as EmployeeWorkScheduleRecord['hazardClassification'],
      hazardApprovedBy: sched?.hazardApprovedBy ?? null,
      workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
      gender: (sched?.gender ?? 'UNSPECIFIED') as EmployeeWorkScheduleRecord['gender'],
    },
    policy: activePolicy,
    asOfDate: data.startDate,
  });

  const dur = calculatePreciseLeaveDuration({
    startDate: data.startDate,
    endDate: data.endDate,
    durationMode: data.durationMode,
    hourlyHours: data.hourlyHours,
    countingMethod: activePolicy.countingMethod,
    workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
    standardDailyMinutes: sched?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
    holidays,
    employeeOfficeId: emp.officeId,
    allowHalfDay: lt.allowHalfDay,
    allowHourly: activePolicy.countingMethod === 'HOURLY' || activePolicy.maxHourlyPerDay !== null,
    maxHourlyPerDay: activePolicy.maxHourlyPerDay ? Number(activePolicy.maxHourlyPerDay) : null,
  });

  const ledgerBreakdown =
    ledgerRows.length > 0
      ? reconcileLeaveBalanceFromLedger(
          ledgerRows.map((r) => ({ entryType: r.entryType as LeaveBalanceLedgerRecord['entryType'], deltaMinutes: r.deltaMinutes })),
          sched?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
        )
      : null;

  const availableBeforeDays = ledgerBreakdown
    ? ledgerBreakdown.availableDays
    : legacyBalances[0]
      ? Number(legacyBalances[0].remainingDays)
      : eligibility.entitledDays;

  const overlap = detectLeaveDateOverlap(
    existingReqs.map((r) => ({ id: r.id, startDate: r.startDate, endDate: r.endDate, status: r.status })),
    data.startDate,
    data.endDate,
    data.durationMode,
  );

  const warnings: string[] = [];
  if (activePolicy.legalVerificationStatus !== 'HR_LEGAL_APPROVED') {
    warnings.push('LEGAL_REVIEW_REQUIRED: ນະໂຍບາຍນີ້ຍັງລໍຖ້າ HR/Legal ກວດຢືນຢັນຕາມກົດໝາຍແຮງງານ.');
  }
  if (eligibility.needsHrVerification) {
    warnings.push(eligibility.noteLo);
  }
  if (overlap.hasOverlap) {
    warnings.push('ວັນທີທີ່ເລືອກຊ້ອນທັບກັບຄຳຂໍລາພັກທີ່ມີຢູ່ແລ້ວ.');
  }
  if (activePolicy.requiresMedicalCertificate) {
    warnings.push('ຕ້ອງແນບໃບຢັ້ງຢືນແພດ (ຂໍ້ມູນຈະຖືກເກັບເປັນຄວາມລັບທາງການແພດ).');
  }

  const requiresBalanceCheck =
    activePolicy.salaryTreatment !== 'UNPAID' &&
    activePolicy.countingMethod !== 'PER_EVENT' &&
    canonicalCode !== 'NURSING_BREAK';

  let valid = dur.valid && !overlap.hasOverlap;
  let code = dur.valid ? (overlap.hasOverlap ? 'LEAVE_OVERLAP_DETECTED' : 'PREVIEW_OK') : dur.code;
  let error = dur.error ?? (overlap.hasOverlap ? 'Leave dates overlap with an existing request.' : undefined);

  if (valid && requiresBalanceCheck && dur.totalDays > availableBeforeDays) {
    valid = false;
    code = 'INSUFFICIENT_LEAVE_BALANCE';
    error = `Requested ${dur.totalDays} day(s) exceeds available leave balance (${availableBeforeDays} day(s)).`;
  }

  return {
    valid,
    code,
    error,
    leaveTypeCode: canonicalCode,
    countingMethod: activePolicy.countingMethod,
    totalDays: dur.totalDays,
    totalMinutes: dur.totalMinutes,
    excludedWeekendDays: dur.excludedWeekendDays,
    excludedHolidayDays: dur.excludedHolidayDays,
    yearlyBreakdown: dur.yearlyBreakdown,
    days: dur.days,
    policyVersionId: activePolicy.id,
    policyLegalReference: activePolicy.legalReference,
    legalVerificationStatus: activePolicy.legalVerificationStatus,
    salaryTreatment: activePolicy.salaryTreatment,
    requiresMedicalCertificate: activePolicy.requiresMedicalCertificate,
    requiresApprovalSteps: resolveRequiredApprovalSteps(activePolicy, dur.totalDays),
    availableBeforeDays,
    availableAfterDays: Math.max(0, Math.round((availableBeforeDays - dur.totalDays) * 100) / 100),
    eligibility: {
      eligible: eligibility.eligible,
      needsHrVerification: eligibility.needsHrVerification,
      issues: eligibility.issues,
      serviceDays: eligibility.serviceDays,
      entitledDays: eligibility.entitledDays,
      noteLo: eligibility.noteLo,
      noteEn: eligibility.noteEn,
    },
    warnings,
  };
}

export async function listDetailedLeaveBalances(
  actor: HrmActorContext,
  leaveYear?: number,
): Promise<LeaveBalanceDetailedRecord[]> {
  const org = await getPrimaryOrganization();
  const yr = leaveYear ?? new Date().getFullYear();
  const [balRows, ltRows, empRows, ledgerRows, policies, schedRows] = await Promise.all([
    db.select().from(leaveBalances).where(and(eq(leaveBalances.organizationId, org.id), eq(leaveBalances.leaveYear, yr))),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
    safeSelectOrEmpty(() =>
      db.select().from(leaveBalanceLedger).where(and(eq(leaveBalanceLedger.organizationId, org.id), eq(leaveBalanceLedger.leaveYear, yr))),
    ),
    listLeavePolicyVersions(),
    safeSelectOrEmpty(() => db.select().from(employeeWorkSchedules).where(eq(employeeWorkSchedules.organizationId, org.id))),
  ]);

  const ltById = new Map(ltRows.map((t) => [t.id, t]));
  const empById = new Map(empRows.map((e) => [e.id, e]));
  const schedByEmp = new Map(schedRows.map((s) => [s.employeeId, s]));

  const ledgerByKey = new Map<string, Array<typeof leaveBalanceLedger.$inferSelect>>();
  for (const row of ledgerRows) {
    const key = `${row.employeeId}:${row.leaveTypeId}`;
    const arr = ledgerByKey.get(key) ?? [];
    arr.push(row);
    ledgerByKey.set(key, arr);
  }

  return balRows
    .filter((b) => canReadHrmOperationalRecord(actor, b).allowed)
    .map((b) => {
      const lt = ltById.get(b.leaveTypeId);
      const emp = empById.get(b.employeeId);
      const sched = schedByEmp.get(b.employeeId);
      const canonicalCode =
        lt?.code === 'ANNUAL' ? 'ANNUAL_LEAVE' : lt?.code === 'SICK' ? 'SICK_LEAVE' : lt?.code === 'UNPAID' ? 'UNPAID_LEAVE' : lt?.code ?? 'LEAVE';
      const pol = policies.find((p) => p.leaveTypeCode === canonicalCode);
      const entries = ledgerByKey.get(`${b.employeeId}:${b.leaveTypeId}`) ?? [];
      const rec =
        entries.length > 0
          ? reconcileLeaveBalanceFromLedger(
              entries.map((e) => ({ entryType: e.entryType as LeaveBalanceLedgerRecord['entryType'], deltaMinutes: e.deltaMinutes })),
              sched?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
            )
          : null;

      const elig =
        emp && pol
          ? evaluateEmployeeLeaveEligibility({
              employee: {
                employeeId: emp.id,
                hireDate: emp.hireDate,
                employmentStatus: emp.status,
                employmentClassification: (sched?.employmentClassification ?? 'MONTHLY_SALARIED') as EmployeeWorkScheduleRecord['employmentClassification'],
                hazardClassification: (sched?.hazardClassification ?? 'STANDARD') as EmployeeWorkScheduleRecord['hazardClassification'],
                hazardApprovedBy: sched?.hazardApprovedBy ?? null,
                workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
                gender: (sched?.gender ?? 'UNSPECIFIED') as EmployeeWorkScheduleRecord['gender'],
              },
              policy: pol,
              asOfDate: `${yr}-12-31`,
            })
          : null;

      const availableDays = rec ? rec.availableDays : Number(b.remainingDays);
      const delta = rec ? Math.round((Number(b.remainingDays) - rec.availableDays) * 100) / 100 : 0;

      return {
        ...b,
        leaveTypeCode: canonicalCode,
        leaveTypeNameLo: lt?.nameLo ?? canonicalCode,
        leaveTypeNameEn: lt?.nameEn ?? canonicalCode,
        openingBalanceDays: rec ? formatDaysFixed(rec.openingBalanceDays) : '0.00',
        approvedFutureDays: rec ? formatDaysFixed(rec.approvedFutureDays) : '0.00',
        manualAdjustmentDays: rec ? formatDaysFixed(rec.manualAdjustmentNetDays) : '0.00',
        settledOrExpiredDays: rec ? formatDaysFixed(rec.settledOrExpiredDays) : '0.00',
        availableDays: formatDaysFixed(availableDays),
        ledgerReconciled: Math.abs(delta) < 0.01,
        ledgerDeltaDays: formatDaysFixed(delta),
        eligibilityStatus: elig?.needsHrVerification
          ? 'HR_VERIFICATION_REQUIRED'
          : elig?.eligible === false
            ? 'INELIGIBLE_SERVICE'
            : 'ELIGIBLE',
        eligibilityNoteLo: elig?.noteLo ?? '',
        eligibilityNoteEn: elig?.noteEn ?? '',
      };
    });
}

export async function listLeaveLedgerEntries(
  actor: HrmActorContext,
  filters?: { employeeId?: string; leaveYear?: number },
): Promise<LeaveBalanceLedgerRecord[]> {
  const org = await getPrimaryOrganization();
  const rows = await safeSelectOrEmpty(() =>
    db
      .select()
      .from(leaveBalanceLedger)
      .where(eq(leaveBalanceLedger.organizationId, org.id))
      .orderBy(desc(leaveBalanceLedger.createdAt))
      .limit(400),
  );
  return rows
    .filter((r) => canReadHrmOperationalRecord(actor, r).allowed)
    .filter((r) => (!filters?.employeeId || r.employeeId === filters.employeeId) && (!filters?.leaveYear || r.leaveYear === filters.leaveYear))
    .map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      leaveTypeId: r.leaveTypeId,
      leaveYear: r.leaveYear,
      leaveRequestId: r.leaveRequestId ?? null,
      entryType: r.entryType as LeaveBalanceLedgerRecord['entryType'],
      deltaMinutes: r.deltaMinutes,
      deltaDays: String(r.deltaDays),
      idempotencyKey: r.idempotencyKey,
      policyVersionId: r.policyVersionId ?? null,
      reason: r.reason,
      actorUserId: r.actorUserId ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
}

export async function generateAnnualEntitlementsForYear(
  actor: HrmActorContext,
  leaveYear: number,
  leaveTypeCode = 'ANNUAL_LEAVE',
) {
  const org = await getPrimaryOrganization();
  const [empRows, ltRows, policies, schedRows] = await Promise.all([
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
    listLeavePolicyVersions(),
    safeSelectOrEmpty(() => db.select().from(employeeWorkSchedules).where(eq(employeeWorkSchedules.organizationId, org.id))),
  ]);

  const lt = ltRows.find(
    (t) =>
      t.code === leaveTypeCode ||
      (leaveTypeCode === 'ANNUAL_LEAVE' && t.code === 'ANNUAL') ||
      (leaveTypeCode === 'SICK_LEAVE' && t.code === 'SICK'),
  );
  if (!lt) throw Object.assign(new Error(`Leave type ${leaveTypeCode} not found`), { code: 'NOT_FOUND', statusCode: 404 });

  const policy = resolveActivePolicyVersion(policies, leaveTypeCode, `${leaveYear}-01-01`, true);
  if (!policy) {
    throw Object.assign(
      new Error(`No HR/Legal verified active policy version for ${leaveTypeCode}. Complete legal verification before granting entitlements.`),
      { code: 'DENY_UNVERIFIED_LEGAL_POLICY', statusCode: 400 },
    );
  }

  const schedByEmp = new Map(schedRows.map((s) => [s.employeeId, s]));
  let grantedCount = 0;
  let ineligibleCount = 0;
  let flaggedHrCount = 0;

  for (const emp of empRows) {
    const sched = schedByEmp.get(emp.id);
    const elig = evaluateEmployeeLeaveEligibility({
      employee: {
        employeeId: emp.id,
        hireDate: emp.hireDate,
        employmentStatus: emp.status,
        employmentClassification: (sched?.employmentClassification ??
          (emp.employmentType === 'CONTRACT' ? 'FIXED_TERM_CONTRACT' : 'MONTHLY_SALARIED')) as EmployeeWorkScheduleRecord['employmentClassification'],
        hazardClassification: (sched?.hazardClassification ?? 'STANDARD') as EmployeeWorkScheduleRecord['hazardClassification'],
        hazardApprovedBy: sched?.hazardApprovedBy ?? null,
        workDaysMask: sched?.workDaysMask ?? '1,2,3,4,5',
        gender: (sched?.gender ?? 'UNSPECIFIED') as EmployeeWorkScheduleRecord['gender'],
      },
      policy,
      asOfDate: `${leaveYear}-01-01`,
    });

    if (elig.needsHrVerification) {
      flaggedHrCount += 1;
      continue;
    }
    if (!elig.eligible || elig.entitledDays <= 0) {
      ineligibleCount += 1;
      continue;
    }

    const idemKey = `ENT:${emp.id}:${lt.id}:${leaveYear}:v${policy.versionNumber}`;
    const mins = daysToMinutes(elig.entitledDays, sched?.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES);

    await db.transaction(async (tx) => {
      const existingEnt = await safeSelectOrEmpty(() =>
        tx.select().from(leaveEntitlements).where(and(eq(leaveEntitlements.organizationId, org.id), eq(leaveEntitlements.idempotencyKey, idemKey))).limit(1),
      );
      if (existingEnt.length > 0) return;

      await tx.insert(leaveEntitlements).values({
        organizationId: org.id,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        employeeId: emp.id,
        leaveTypeId: lt.id,
        policyVersionId: policy.id,
        leaveYear,
        grantedMinutes: mins,
        grantedDays: formatDaysFixed(elig.entitledDays),
        eligibilityStatus: 'ELIGIBLE',
        eligibilityNotes: elig.noteEn,
        idempotencyKey: idemKey,
        grantedBy: actor.id,
      });

      await tx.insert(leaveBalanceLedger).values({
        organizationId: org.id,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        employeeId: emp.id,
        leaveTypeId: lt.id,
        leaveYear,
        policyVersionId: policy.id,
        entryType: 'ENTITLEMENT_GRANT',
        deltaMinutes: mins,
        deltaDays: formatDaysFixed(elig.entitledDays),
        idempotencyKey: `LEDGER:${idemKey}`,
        reason: `Automatic statutory entitlement ${leaveYear} (${policy.legalReference})`,
        actorUserId: actor.id,
      });

      const [existingBal] = await tx
        .select()
        .from(leaveBalances)
        .where(and(eq(leaveBalances.employeeId, emp.id), eq(leaveBalances.leaveTypeId, lt.id), eq(leaveBalances.leaveYear, leaveYear)))
        .limit(1);

      if (existingBal) {
        const nextRemaining = Number(existingBal.remainingDays) + elig.entitledDays;
        await tx
          .update(leaveBalances)
          .set({
            entitledDays: formatDaysFixed(elig.entitledDays),
            remainingDays: formatDaysFixed(nextRemaining),
            updatedBy: actor.id,
            updatedAt: new Date(),
            version: sql`${leaveBalances.version} + 1`,
          })
          .where(eq(leaveBalances.id, existingBal.id));
      } else {
        await tx.insert(leaveBalances).values({
          organizationId: org.id,
          officeId: emp.officeId,
          departmentId: emp.departmentId,
          employeeId: emp.id,
          leaveTypeId: lt.id,
          leaveYear,
          entitledDays: formatDaysFixed(elig.entitledDays),
          carriedForwardDays: '0.00',
          usedDays: '0.00',
          pendingDays: '0.00',
          remainingDays: formatDaysFixed(elig.entitledDays),
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        });
      }
      grantedCount += 1;
    });
  }

  await writeAuditLog({
    organizationId: org.id,
    officeId: actor.officeId,
    departmentId: actor.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_ENTITLEMENT_GENERATE',
    entityType: 'leave_entitlements',
    entityId: lt.id,
    summaryLo: `ສ້າງສິດ ${leaveTypeCode} ປີ ${leaveYear}: ສຳເລັດ ${grantedCount}, ບໍ່ຄົບເງື່ອນໄຂ ${ineligibleCount}, ລໍຖ້າ HR ກວດຂໍ້ມູນ ${flaggedHrCount}`,
    summaryEn: `Generated ${leaveTypeCode} entitlements (${leaveYear}): granted=${grantedCount}, ineligible=${ineligibleCount}, flaggedForHr=${flaggedHrCount}`,
  });

  return { leaveYear, leaveTypeCode, grantedCount, ineligibleCount, flaggedHrCount };
}

export async function createLeaveAdjustmentRequest(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    leaveTypeId: string;
    leaveYear: number;
    adjustmentType: LeaveAdjustmentRecord['adjustmentType'];
    deltaDays: number;
    reason: string;
    autoApproveIfAuthorized?: boolean;
  },
) {
  if (!data.reason || data.reason.trim().length < 5) {
    throw Object.assign(new Error('Documented justification (>= 5 characters) is mandatory for all manual leave adjustments.'), {
      code: 'ADJUSTMENT_REASON_REQUIRED',
      statusCode: 400,
    });
  }
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const mins = daysToMinutes(Math.abs(data.deltaDays));
  const signedMins = data.adjustmentType === 'NEGATIVE' || data.adjustmentType === 'SETTLEMENT_COMPENSATION' ? -mins : mins;

  const [created] = await db
    .insert(leaveAdjustments)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      leaveTypeId: data.leaveTypeId,
      leaveYear: data.leaveYear,
      adjustmentType: data.adjustmentType,
      deltaMinutes: signedMins,
      deltaDays: formatDaysFixed(minutesToDaysDecimal(signedMins)),
      reason: data.reason.trim(),
      requestedByUserId: actor.id,
      status: 'PENDING_APPROVAL',
    })
    .returning();

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_ADJUSTMENT_REQUEST',
    entityType: 'leave_adjustments',
    entityId: created.id,
    summaryLo: `ສະເໜີປັບປຸງຍອດວັນພັກ (${created.adjustmentType} ${created.deltaDays} ວັນ): ${created.reason}`,
    summaryEn: `Requested leave balance adjustment (${created.adjustmentType} ${created.deltaDays}d): ${created.reason}`,
  });

  return created;
}

export async function decideLeaveAdjustment(
  actor: HrmActorContext,
  adjustmentId: string,
  decision: 'APPROVED' | 'REJECTED',
  reason: string,
) {
  const [adj] = await db.select().from(leaveAdjustments).where(eq(leaveAdjustments.id, adjustmentId)).limit(1);
  if (!adj) throw Object.assign(new Error('Leave adjustment not found'), { code: 'NOT_FOUND', statusCode: 404 });
  if (adj.status !== 'PENDING_APPROVAL') {
    throw Object.assign(new Error(`Adjustment is already ${adj.status}`), { code: 'INVALID_STATE', statusCode: 400 });
  }
  if (adj.requestedByUserId === actor.id) {
    throw Object.assign(new Error('Separation of Duties violation: requester cannot self-approve a manual balance adjustment.'), {
      code: 'DENY_SOD_SELF_APPROVAL',
      statusCode: 403,
    });
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(leaveAdjustments)
      .set({
        status: decision,
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        decisionReason: reason,
        updatedAt: new Date(),
        version: sql`${leaveAdjustments.version} + 1`,
      })
      .where(and(eq(leaveAdjustments.id, adj.id), eq(leaveAdjustments.status, 'PENDING_APPROVAL')))
      .returning();

    if (decision === 'APPROVED' && row) {
      const entryTypeMap: Record<string, LeaveBalanceLedgerRecord['entryType']> = {
        POSITIVE: 'ADJUSTMENT_POSITIVE',
        NEGATIVE: 'ADJUSTMENT_NEGATIVE',
        OPENING_BALANCE: 'OPENING_BALANCE',
        CARRY_FORWARD: 'CARRY_FORWARD',
        SETTLEMENT_COMPENSATION: 'SETTLEMENT_COMPENSATION',
      };
      const entryType = entryTypeMap[row.adjustmentType] ?? 'ADJUSTMENT_POSITIVE';

      await tx.insert(leaveBalanceLedger).values({
        organizationId: row.organizationId,
        officeId: row.officeId,
        departmentId: row.departmentId,
        employeeId: row.employeeId,
        leaveTypeId: row.leaveTypeId,
        leaveYear: row.leaveYear,
        entryType,
        deltaMinutes: row.deltaMinutes,
        deltaDays: row.deltaDays,
        idempotencyKey: `ADJ:${row.id}:APPROVE`,
        reason: `${row.reason} (${reason})`,
        actorUserId: actor.id,
      });

      const allEntries = await tx
        .select()
        .from(leaveBalanceLedger)
        .where(
          and(
            eq(leaveBalanceLedger.employeeId, row.employeeId),
            eq(leaveBalanceLedger.leaveTypeId, row.leaveTypeId),
            eq(leaveBalanceLedger.leaveYear, row.leaveYear),
          ),
        );
      const calc = reconcileLeaveBalanceFromLedger(
        allEntries.map((e) => ({ entryType: e.entryType as LeaveBalanceLedgerRecord['entryType'], deltaMinutes: e.deltaMinutes })),
      );

      const [existingBal] = await tx
        .select()
        .from(leaveBalances)
        .where(
          and(
            eq(leaveBalances.employeeId, row.employeeId),
            eq(leaveBalances.leaveTypeId, row.leaveTypeId),
            eq(leaveBalances.leaveYear, row.leaveYear),
          ),
        )
        .limit(1);

      if (existingBal) {
        await tx
          .update(leaveBalances)
          .set({
            entitledDays: formatDaysFixed(calc.entitledDays),
            carriedForwardDays: formatDaysFixed(calc.carriedForwardDays),
            usedDays: formatDaysFixed(calc.usedDays),
            pendingDays: formatDaysFixed(calc.pendingDays),
            remainingDays: formatDaysFixed(calc.availableDays),
            updatedBy: actor.id,
            updatedAt: new Date(),
            version: sql`${leaveBalances.version} + 1`,
          })
          .where(eq(leaveBalances.id, existingBal.id));
      } else {
        await tx.insert(leaveBalances).values({
          organizationId: row.organizationId,
          officeId: row.officeId,
          departmentId: row.departmentId,
          employeeId: row.employeeId,
          leaveTypeId: row.leaveTypeId,
          leaveYear: row.leaveYear,
          entitledDays: formatDaysFixed(calc.entitledDays),
          carriedForwardDays: formatDaysFixed(calc.carriedForwardDays),
          usedDays: formatDaysFixed(calc.usedDays),
          pendingDays: formatDaysFixed(calc.pendingDays),
          remainingDays: formatDaysFixed(calc.availableDays),
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        });
      }
    }
    return row;
  });

  await writeAuditLog({
    organizationId: adj.organizationId,
    officeId: adj.officeId,
    departmentId: adj.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: `LEAVE_ADJUSTMENT_${decision}`,
    entityType: 'leave_adjustments',
    entityId: adj.id,
    summaryLo: `${decision} ການປັບປຸງຍອດວັນພັກ ${adj.deltaDays} ວັນ (${reason})`,
    summaryEn: `${decision} leave balance adjustment ${adj.deltaDays}d (${reason})`,
  });

  return updated;
}

export async function getLeaveOverviewDashboard(actor: HrmActorContext, year?: number): Promise<LeaveOverviewPayload> {
  const org = await getPrimaryOrganization();
  const yr = year ?? new Date().getFullYear();
  const currentMonth = getTodayVientianeIso().slice(0, 7);

  const [balances, reqRows, ltRows, policies, schedules, conflicts] = await Promise.all([
    listDetailedLeaveBalances(actor, yr),
    db.select().from(leaveRequests).where(eq(leaveRequests.organizationId, org.id)),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
    listLeavePolicyVersions(),
    listEmployeeWorkSchedules(actor),
    listAttendanceLeaveConflicts(actor),
  ]);

  const ltById = new Map(ltRows.map((t) => [t.id, t]));
  const scopedReqs = reqRows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
  const yearReqs = scopedReqs.filter((r) => r.startDate.startsWith(String(yr)));

  const annualBals = balances.filter((b) => b.leaveTypeCode === 'ANNUAL_LEAVE');
  const sickBals = balances.filter((b) => b.leaveTypeCode === 'SICK_LEAVE');

  const annualEntitlementDays = annualBals.reduce((s, b) => s + Number(b.entitledDays) + Number(b.openingBalanceDays) + Number(b.carriedForwardDays), 0);
  const annualUsedDays = annualBals.reduce((s, b) => s + Number(b.usedDays), 0);
  const annualRemainingDays = annualBals.reduce((s, b) => s + Number(b.availableDays), 0);
  const sickEntitlementDays = sickBals.reduce((s, b) => s + Number(b.entitledDays), 0);
  const sickUsedDays = sickBals.reduce((s, b) => s + Number(b.usedDays), 0);

  const pendingApprovalCount = yearReqs.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length;
  const approvedRequestCount = yearReqs.filter((r) => r.status === 'APPROVED' || r.status === 'COMPLETED').length;
  const monthlyLeaveDays = yearReqs
    .filter((r) => (r.status === 'APPROVED' || r.status === 'COMPLETED') && r.startDate.startsWith(currentMonth))
    .reduce((s, r) => s + Number(r.totalDays), 0);
  const annualLeaveDaysTotal = yearReqs
    .filter((r) => r.status === 'APPROVED' || r.status === 'COMPLETED')
    .reduce((s, r) => s + Number(r.totalDays), 0);

  const monthlyMap = new Map<string, { days: number; requestCount: number }>();
  for (let m = 1; m <= 12; m++) {
    monthlyMap.set(`${yr}-${String(m).padStart(2, '0')}`, { days: 0, requestCount: 0 });
  }
  const byTypeMap = new Map<string, { code: string; nameLo: string; nameEn: string; days: number; requestCount: number; category: 'STATUTORY' | 'ENTERPRISE_BENEFIT' }>();

  for (const r of yearReqs) {
    if (r.status === 'REJECTED' || r.status === 'CANCELLED' || r.status === 'WITHDRAWN' || r.status === 'DRAFT') continue;
    const mk = r.startDate.slice(0, 7);
    const mEntry = monthlyMap.get(mk);
    if (mEntry) {
      mEntry.days = Math.round((mEntry.days + Number(r.totalDays)) * 100) / 100;
      mEntry.requestCount += 1;
    }
    const lt = ltById.get(r.leaveTypeId);
    const code = lt?.code === 'ANNUAL' ? 'ANNUAL_LEAVE' : lt?.code === 'SICK' ? 'SICK_LEAVE' : lt?.code === 'UNPAID' ? 'UNPAID_LEAVE' : lt?.code ?? 'OTHER';
    const cat = LAO_LEAVE_TYPE_CATALOG.find((c) => c.code === code)?.category ?? 'ENTERPRISE_BENEFIT';
    const existing = byTypeMap.get(code) ?? {
      code,
      nameLo: lt?.nameLo ?? code,
      nameEn: lt?.nameEn ?? code,
      days: 0,
      requestCount: 0,
      category: cat,
    };
    existing.days = Math.round((existing.days + Number(r.totalDays)) * 100) / 100;
    existing.requestCount += 1;
    byTypeMap.set(code, existing);
  }

  return {
    year: yr,
    generatedAt: new Date().toISOString(),
    viewerRole: actor.roleCode,
    kpis: {
      annualEntitlementDays: Math.round(annualEntitlementDays * 100) / 100,
      annualUsedDays: Math.round(annualUsedDays * 100) / 100,
      annualRemainingDays: Math.round(annualRemainingDays * 100) / 100,
      pendingApprovalCount,
      approvedRequestCount,
      sickEntitlementDays: Math.round(sickEntitlementDays * 100) / 100,
      sickUsedDays: Math.round(sickUsedDays * 100) / 100,
      monthlyLeaveDays: Math.round(monthlyLeaveDays * 100) / 100,
      annualLeaveDaysTotal: Math.round(annualLeaveDaysTotal * 100) / 100,
    },
    monthlyTrend: [...monthlyMap.entries()].map(([month, v]) => ({ month, ...v })),
    byLeaveType: [...byTypeMap.values()].sort((a, b) => b.days - a.days),
    employeesNeedingHrVerification: schedules.filter((s) => s.needsHrVerification).length,
    attendanceConflictsCount: conflicts.length,
    unverifiedLegalPoliciesCount: policies.filter((p) => p.legalVerificationStatus !== 'HR_LEGAL_APPROVED').length,
  };
}

export async function listAttendanceLeaveConflicts(actor: HrmActorContext): Promise<LeaveAttendanceConflictRecord[]> {
  const org = await getPrimaryOrganization();
  const [reqRows, attRows, empRows, ltRows] = await Promise.all([
    db.select().from(leaveRequests).where(and(eq(leaveRequests.organizationId, org.id), eq(leaveRequests.status, 'APPROVED'))),
    db.select().from(attendanceDailyRecords).where(eq(attendanceDailyRecords.organizationId, org.id)).orderBy(desc(attendanceDailyRecords.workDate)).limit(500),
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
  ]);

  const empById = new Map(empRows.map((e) => [e.id, e]));
  const ltById = new Map(ltRows.map((t) => [t.id, t]));
  const conflicts: LeaveAttendanceConflictRecord[] = [];

  for (const att of attRows) {
    if (!canReadHrmOperationalRecord(actor, att).allowed) continue;
    const hasPunch = Boolean(att.firstCheckInAt || att.lastCheckOutAt);
    if (!hasPunch) continue;
    const matchingLeave = reqRows.find(
      (r) => r.employeeId === att.employeeId && !r.isHalfDay && att.workDate >= r.startDate && att.workDate <= r.endDate,
    );
    if (!matchingLeave) continue;

    const check = detectAttendanceLeaveConflict({
      hasBiometricPunch: true,
      durationMode: matchingLeave.isHalfDay ? 'HALF_DAY_AM' : 'FULL_DAY',
      leaveStatus: 'APPROVED',
    });
    if (!check.hasConflict) continue;

    const emp = empById.get(att.employeeId);
    const lt = ltById.get(matchingLeave.leaveTypeId);
    const code = lt?.code ?? 'LEAVE';
    conflicts.push({
      employeeId: att.employeeId,
      employeeCode: emp?.employeeCode ?? att.employeeId,
      fullNameLo: emp?.fullNameLo ?? att.employeeId,
      workDate: att.workDate,
      leaveRequestCode: matchingLeave.requestCode,
      leaveTypeCode: code,
      biometricCheckIn: att.firstCheckInAt ? att.firstCheckInAt.toISOString() : null,
      biometricCheckOut: att.lastCheckOutAt ? att.lastCheckOutAt.toISOString() : null,
      attendanceClassification: classifyApprovedLeaveForAttendance({
        leaveTypeCode: code,
        isPaid: lt?.isPaid ?? true,
        durationMode: matchingLeave.isHalfDay ? 'HALF_DAY_AM' : 'FULL_DAY',
      }),
      conflictSeverity: 'HR_REVIEW_REQUIRED',
      messageLo: `ພົບຂໍ້ຂັດແຍ່ງ: ມີການສະແກນລົງເວລາ ZKTeco ໃນວັນທີ ${att.workDate} ຊຶ່ງຕົງກັບໃບລາພັກ ${matchingLeave.requestCode} (ເກັບບັນທຶກ Biometric ຕົ້ນສະບັບໄວ້ ແລະ ສົ່ງ HR ກວດສອບ).`,
      messageEn: `Conflict detected: ZKTeco biometric punch recorded on ${att.workDate} during approved leave ${matchingLeave.requestCode}. Original punch preserved for HR review.`,
    });
  }

  return conflicts;
}

export async function listLeavePayrollImpact(actor: HrmActorContext, year?: number): Promise<LeavePayrollImpactRow[]> {
  const org = await getPrimaryOrganization();
  const yr = year ?? new Date().getFullYear();

  const [reqRows, empRows, ltRows, salRows, periods] = await Promise.all([
    db.select().from(leaveRequests).where(eq(leaveRequests.organizationId, org.id)),
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
    db.select().from(salaryStructures).where(eq(salaryStructures.organizationId, org.id)),
    db.select().from(payrollPeriods).where(eq(payrollPeriods.organizationId, org.id)),
  ]);

  const ltById = new Map(ltRows.map((t) => [t.id, t]));
  const salByEmp = new Map(salRows.map((s) => [s.employeeId, s]));
  const hasClosedPeriod = periods.some((p) => p.periodYear === yr && (p.status === 'CLOSED' || p.status === 'LOCKED'));

  const result: LeavePayrollImpactRow[] = [];
  for (const emp of empRows) {
    if (!canReadHrmOperationalRecord(actor, { organizationId: emp.organizationId, officeId: emp.officeId, departmentId: emp.departmentId, employeeId: emp.id }).allowed) {
      continue;
    }
    const empApproved = reqRows.filter(
      (r) => r.employeeId === emp.id && (r.status === 'APPROVED' || r.status === 'COMPLETED') && r.startDate.startsWith(String(yr)),
    );
    const sal = salByEmp.get(emp.id);
    const impact = computeLeavePayrollImpact({
      baseSalaryLak: sal?.baseSalaryLak ?? '0.00',
      workingDaysPerMonth: sal?.workingDaysPerMonth ?? 22,
      approvedLeaveItems: empApproved.map((r) => {
        const lt = ltById.get(r.leaveTypeId);
        const code = lt?.code === 'UNPAID' ? 'UNPAID_LEAVE' : lt?.code ?? 'ANNUAL_LEAVE';
        return {
          leaveTypeCode: code,
          salaryTreatment: lt?.isPaid === false || code === 'UNPAID_LEAVE' ? 'UNPAID' : 'FULL_PAY',
          days: Number(r.totalDays),
        };
      }),
      isPayrollPeriodClosed: false,
      hasRetroactiveAuthorization: true,
    });

    result.push({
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
      payrollPeriodLocked: hasClosedPeriod,
      retroactiveAuthorizationRequired: hasClosedPeriod,
    });
  }
  return result;
}

export async function generateLeaveReport(
  actor: HrmActorContext,
  reportCode: LeaveReportCode,
  year?: number,
): Promise<LeaveReportResult> {
  const org = await getPrimaryOrganization();
  const yr = year ?? new Date().getFullYear();
  const [balances, reqRows, empRows, deptRows, officeRows, ltRows, policies, audits] = await Promise.all([
    listDetailedLeaveBalances(actor, yr),
    db.select().from(leaveRequests).where(eq(leaveRequests.organizationId, org.id)).orderBy(desc(leaveRequests.startDate)),
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
    db.select().from(departments).where(eq(departments.organizationId, org.id)),
    db.select().from(offices).where(eq(offices.organizationId, org.id)),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
    listLeavePolicyVersions(),
    db.select().from(auditLogs).where(and(eq(auditLogs.organizationId, org.id), eq(auditLogs.module, 'HRM_LEAVE'))).orderBy(desc(auditLogs.createdAt)).limit(200),
  ]);

  const empById = new Map(empRows.map((e) => [e.id, e]));
  const deptById = new Map(deptRows.map((d) => [d.id, d]));
  const officeById = new Map(officeRows.map((o) => [o.id, o]));
  const ltById = new Map(ltRows.map((t) => [t.id, t]));
  const scopedReqs = reqRows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);

  const now = new Date().toISOString();

  switch (reportCode) {
    case 'INDIVIDUAL_LEAVE_BALANCE':
      return {
        reportCode,
        titleLo: `ລາຍງານຍອດວັນພັກລາຍບຸກຄົນ ປີ ${yr}`,
        titleEn: `Individual Employee Leave Balance (${yr})`,
        generatedAt: now,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Emp Code' },
          { key: 'fullNameLo', labelLo: 'ຊື່-ນາມສະກຸນ', labelEn: 'Employee' },
          { key: 'departmentCode', labelLo: 'ພະແນກ', labelEn: 'Dept' },
          { key: 'leaveTypeCode', labelLo: 'ປະເພດ', labelEn: 'Leave Type' },
          { key: 'openingBalanceDays', labelLo: 'ຍອດຍົກມາ', labelEn: 'Opening' },
          { key: 'entitledDays', labelLo: 'ສິດປະຈຳປີ', labelEn: 'Entitled' },
          { key: 'usedDays', labelLo: 'ໃຊ້ແລ້ວ', labelEn: 'Used' },
          { key: 'pendingDays', labelLo: 'ລໍຖ້າ', labelEn: 'Pending' },
          { key: 'availableDays', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Available' },
        ],
        rows: balances.map((b) => {
          const emp = empById.get(b.employeeId);
          return {
            employeeCode: sanitizeLeaveExportCell(emp?.employeeCode ?? b.employeeId),
            fullNameLo: sanitizeLeaveExportCell(emp?.fullNameLo ?? b.employeeId),
            departmentCode: sanitizeLeaveExportCell(deptById.get(b.departmentId)?.code ?? ''),
            leaveTypeCode: sanitizeLeaveExportCell(b.leaveTypeCode),
            openingBalanceDays: b.openingBalanceDays,
            entitledDays: b.entitledDays,
            usedDays: b.usedDays,
            pendingDays: b.pendingDays,
            availableDays: b.availableDays,
          };
        }),
        summary: { totalRecords: balances.length, year: yr },
      };

    case 'DEPARTMENT_LEAVE_BALANCE': {
      const rows = deptRows.map((d) => {
        const dBals = balances.filter((b) => b.departmentId === d.id);
        return {
          departmentCode: sanitizeLeaveExportCell(d.code),
          departmentNameLo: sanitizeLeaveExportCell(d.nameLo),
          employeesWithBalances: new Set(dBals.map((b) => b.employeeId)).size,
          totalEntitled: formatDaysFixed(dBals.reduce((s, b) => s + Number(b.entitledDays), 0)),
          totalUsed: formatDaysFixed(dBals.reduce((s, b) => s + Number(b.usedDays), 0)),
          totalPending: formatDaysFixed(dBals.reduce((s, b) => s + Number(b.pendingDays), 0)),
          totalAvailable: formatDaysFixed(dBals.reduce((s, b) => s + Number(b.availableDays), 0)),
        };
      });
      return {
        reportCode,
        titleLo: `ລາຍງານຍອດວັນພັກຕາມ 5 ພະແນກ ປີ ${yr}`,
        titleEn: `Department Leave Balance Report (${yr})`,
        generatedAt: now,
        columns: [
          { key: 'departmentCode', labelLo: 'ລະຫັດພະແນກ', labelEn: 'Dept Code' },
          { key: 'departmentNameLo', labelLo: 'ຊື່ພະແນກ', labelEn: 'Department' },
          { key: 'employeesWithBalances', labelLo: 'ຈຳນວນພະນັກງານ', labelEn: 'Employees' },
          { key: 'totalEntitled', labelLo: 'ສິດລວມ', labelEn: 'Entitled' },
          { key: 'totalUsed', labelLo: 'ໃຊ້ແລ້ວ', labelEn: 'Used' },
          { key: 'totalPending', labelLo: 'ລໍຖ້າ', labelEn: 'Pending' },
          { key: 'totalAvailable', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Available' },
        ],
        rows,
        summary: { departments: rows.length, year: yr },
      };
    }

    case 'OFFICE_LEAVE_BALANCE': {
      const rows = officeRows.map((o) => {
        const oBals = balances.filter((b) => b.officeId === o.id);
        return {
          officeCode: sanitizeLeaveExportCell(o.code),
          officeNameLo: sanitizeLeaveExportCell(o.nameLo),
          employeesWithBalances: new Set(oBals.map((b) => b.employeeId)).size,
          totalEntitled: formatDaysFixed(oBals.reduce((s, b) => s + Number(b.entitledDays), 0)),
          totalUsed: formatDaysFixed(oBals.reduce((s, b) => s + Number(b.usedDays), 0)),
          totalAvailable: formatDaysFixed(oBals.reduce((s, b) => s + Number(b.availableDays), 0)),
        };
      });
      return {
        reportCode,
        titleLo: `ລາຍງານຍອດວັນພັກຕາມ 2 ຫ້ອງການ ປີ ${yr}`,
        titleEn: `Office Leave Balance Report (${yr})`,
        generatedAt: now,
        columns: [
          { key: 'officeCode', labelLo: 'ລະຫັດຫ້ອງການ', labelEn: 'Office Code' },
          { key: 'officeNameLo', labelLo: 'ຫ້ອງການ', labelEn: 'Office' },
          { key: 'employeesWithBalances', labelLo: 'ພະນັກງານ', labelEn: 'Employees' },
          { key: 'totalEntitled', labelLo: 'ສິດລວມ', labelEn: 'Entitled' },
          { key: 'totalUsed', labelLo: 'ໃຊ້ແລ້ວ', labelEn: 'Used' },
          { key: 'totalAvailable', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Available' },
        ],
        rows,
        summary: { offices: rows.length, year: yr },
      };
    }

    case 'PAYROLL_IMPACT': {
      const rows = await listLeavePayrollImpact(actor, yr);
      return {
        reportCode,
        titleLo: `ລາຍງານຜົນກະທົບການລາພັກຕໍ່ເງິນເດືອນ (Payroll Impact ${yr})`,
        titleEn: `Leave Payroll Impact Report (${yr})`,
        generatedAt: now,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Emp Code' },
          { key: 'fullNameLo', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'paidProtectedLeaveDays', labelLo: 'ວັນພັກຮັບເງິນເດືອນ (ປົກປ້ອງ)', labelEn: 'Protected Paid Days' },
          { key: 'unpaidLeaveDays', labelLo: 'ວັນພັກບໍ່ຮັບເງິນເດືອນ', labelEn: 'Unpaid Days' },
          { key: 'maternitySsoDays', labelLo: 'ຄອດລູກ (ປະກັນສັງຄົມ)', labelEn: 'Maternity SSO' },
          { key: 'estimatedUnpaidDeductionLak', labelLo: 'ຫັກເງິນເດືອນ (LAK)', labelEn: 'Unpaid Deduction (LAK)' },
        ],
        rows: rows.map((r) => ({
          employeeCode: sanitizeLeaveExportCell(r.employeeCode),
          fullNameLo: sanitizeLeaveExportCell(r.fullNameLo),
          paidProtectedLeaveDays: r.paidProtectedLeaveDays,
          unpaidLeaveDays: r.unpaidLeaveDays,
          maternitySsoDays: r.maternitySsoDays,
          estimatedUnpaidDeductionLak: r.estimatedUnpaidDeductionLak,
        })),
        summary: { totalEmployees: rows.length, year: yr },
      };
    }

    case 'LEGAL_ENTITLEMENT_COMPLIANCE':
      return {
        reportCode,
        titleLo: 'ລາຍງານການປະຕິບັດຕາມກົດໝາຍແຮງງານ 43/ສພຊ',
        titleEn: 'Lao Labour Law No. 43/NA Entitlement Compliance Report',
        generatedAt: now,
        columns: [
          { key: 'leaveTypeCode', labelLo: 'ປະເພດ', labelEn: 'Leave Type' },
          { key: 'category', labelLo: 'ໝວດ', labelEn: 'Category' },
          { key: 'legalReference', labelLo: 'ມາດຕາອ້າງອີງ', labelEn: 'Legal Reference' },
          { key: 'entitlementDays', labelLo: 'ສິດພື້ນຖານ', labelEn: 'Entitlement' },
          { key: 'countingMethod', labelLo: 'ວິທີນັບວັນ', labelEn: 'Counting' },
          { key: 'legalVerificationStatus', labelLo: 'ສະຖານະກວດກົດໝາຍ', labelEn: 'Verification Status' },
          { key: 'isActive', labelLo: 'ເປີດໃຊ້ງານ', labelEn: 'Active' },
        ],
        rows: policies.map((p) => ({
          leaveTypeCode: sanitizeLeaveExportCell(p.leaveTypeCode),
          category: sanitizeLeaveExportCell(p.category),
          legalReference: sanitizeLeaveExportCell(p.legalReference),
          entitlementDays: p.entitlementDays,
          countingMethod: p.countingMethod,
          legalVerificationStatus: p.legalVerificationStatus,
          isActive: p.isActive ? 'YES' : 'NO',
        })),
        summary: {
          totalPolicies: policies.length,
          verifiedPolicies: policies.filter((p) => p.legalVerificationStatus === 'HR_LEGAL_APPROVED').length,
        },
      };

    case 'LEAVE_BALANCE_RECONCILIATION':
      return {
        reportCode,
        titleLo: `ລາຍງານກວດສອບຍອດຄົງເຫຼືອທຽບ Ledger ປີ ${yr}`,
        titleEn: `Leave Balance vs Append-Only Ledger Reconciliation (${yr})`,
        generatedAt: now,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Emp Code' },
          { key: 'leaveTypeCode', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'remainingDays', labelLo: 'ຍອດໃນຕາຕະລາງ', labelEn: 'Stored Balance' },
          { key: 'availableDays', labelLo: 'ຍອດຈາກ Ledger', labelEn: 'Ledger Available' },
          { key: 'ledgerDeltaDays', labelLo: 'ຜົນຕ່າງ', labelEn: 'Delta' },
          { key: 'ledgerReconciled', labelLo: 'ສະຖານະກົງກັນ', labelEn: 'Reconciled' },
        ],
        rows: balances.map((b) => ({
          employeeCode: sanitizeLeaveExportCell(empById.get(b.employeeId)?.employeeCode ?? b.employeeId),
          leaveTypeCode: sanitizeLeaveExportCell(b.leaveTypeCode),
          remainingDays: b.remainingDays,
          availableDays: b.availableDays,
          ledgerDeltaDays: b.ledgerDeltaDays,
          ledgerReconciled: b.ledgerReconciled ? 'RECONCILED' : 'VARIANCE',
        })),
        summary: {
          totalChecked: balances.length,
          reconciledCount: balances.filter((b) => b.ledgerReconciled).length,
        },
      };

    case 'AUDIT_TRAIL':
      return {
        reportCode,
        titleLo: 'ລາຍງານປະຫວັດກວດສອບການລາພັກ (Leave Audit Trail)',
        titleEn: 'Leave Management Immutable Audit Trail',
        generatedAt: now,
        columns: [
          { key: 'createdAt', labelLo: 'ເວລາ', labelEn: 'Timestamp' },
          { key: 'actorEmail', labelLo: 'ຜູ້ດຳເນີນການ', labelEn: 'Actor' },
          { key: 'actorRole', labelLo: 'ສິດ', labelEn: 'Role' },
          { key: 'action', labelLo: 'ການກະທຳ', labelEn: 'Action' },
          { key: 'summaryLo', labelLo: 'ລາຍລະອຽດ', labelEn: 'Summary' },
        ],
        rows: audits.map((a) => ({
          createdAt: a.createdAt.toISOString(),
          actorEmail: sanitizeLeaveExportCell(a.actorEmail),
          actorRole: sanitizeLeaveExportCell(a.actorRole),
          action: sanitizeLeaveExportCell(a.action),
          summaryLo: sanitizeLeaveExportCell(a.summaryLo),
        })),
        summary: { totalEvents: audits.length },
      };

    case 'PENDING_APPROVALS':
    case 'MONTHLY_LEAVE_REPORT':
    case 'ANNUAL_LEAVE_REPORT':
    case 'LEAVE_TYPE_STATISTICS':
    default: {
      const filtered =
        reportCode === 'PENDING_APPROVALS'
          ? scopedReqs.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW')
          : scopedReqs.filter((r) => r.startDate.startsWith(String(yr)));

      if (reportCode === 'LEAVE_TYPE_STATISTICS') {
        const stats = new Map<string, { code: string; nameLo: string; requests: number; totalDays: number }>();
        for (const r of filtered) {
          const lt = ltById.get(r.leaveTypeId);
          const code = lt?.code ?? 'OTHER';
          const cur = stats.get(code) ?? { code, nameLo: lt?.nameLo ?? code, requests: 0, totalDays: 0 };
          cur.requests += 1;
          cur.totalDays = Math.round((cur.totalDays + Number(r.totalDays)) * 100) / 100;
          stats.set(code, cur);
        }
        return {
          reportCode,
          titleLo: `ສະຖິຕິການລາພັກແຍກຕາມປະເພດ ປີ ${yr}`,
          titleEn: `Leave Type Statistics (${yr})`,
          generatedAt: now,
          columns: [
            { key: 'code', labelLo: 'ລະຫັດປະເພດ', labelEn: 'Code' },
            { key: 'nameLo', labelLo: 'ຊື່ປະເພດການລາພັກ', labelEn: 'Leave Type' },
            { key: 'requests', labelLo: 'ຈຳນວນຄຳຂໍ', labelEn: 'Requests' },
            { key: 'totalDays', labelLo: 'ລວມຈຳນວນວັນ', labelEn: 'Total Days' },
          ],
          rows: [...stats.values()].map((s) => ({
            code: sanitizeLeaveExportCell(s.code),
            nameLo: sanitizeLeaveExportCell(s.nameLo),
            requests: s.requests,
            totalDays: formatDaysFixed(s.totalDays),
          })),
          summary: { typesCount: stats.size, year: yr },
        };
      }

      return {
        reportCode,
        titleLo:
          reportCode === 'PENDING_APPROVALS'
            ? 'ລາຍງານຄຳຂໍລາພັກທີ່ລໍຖ້າອະນຸມັດ'
            : reportCode === 'MONTHLY_LEAVE_REPORT'
              ? `ລາຍງານການລາພັກປະຈຳເດືອນ (${yr})`
              : `ລາຍງານການລາພັກປະຈຳປີ (${yr})`,
        titleEn: `${reportCode.replace(/_/g, ' ')} (${yr})`,
        generatedAt: now,
        columns: [
          { key: 'requestCode', labelLo: 'ລະຫັດຄຳຂໍ', labelEn: 'Request Code' },
          { key: 'employeeCode', labelLo: 'ລະຫັດພະນັກງານ', labelEn: 'Emp Code' },
          { key: 'fullNameLo', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'leaveType', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'startDate', labelLo: 'ວັນເລີ່ມ', labelEn: 'Start' },
          { key: 'endDate', labelLo: 'ວັນສິ້ນສຸດ', labelEn: 'End' },
          { key: 'totalDays', labelLo: 'ຈຳນວນວັນ', labelEn: 'Days' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: filtered.map((r) => {
          const emp = empById.get(r.employeeId);
          const lt = ltById.get(r.leaveTypeId);
          return {
            requestCode: sanitizeLeaveExportCell(r.requestCode),
            employeeCode: sanitizeLeaveExportCell(emp?.employeeCode ?? r.employeeId),
            fullNameLo: sanitizeLeaveExportCell(emp?.fullNameLo ?? r.employeeId),
            leaveType: sanitizeLeaveExportCell(lt?.nameLo ?? r.leaveTypeId),
            startDate: r.startDate,
            endDate: r.endDate,
            totalDays: r.totalDays,
            status: r.status,
          };
        }),
        summary: {
          totalRequests: filtered.length,
          totalDays: formatDaysFixed(filtered.reduce((s, r) => s + Number(r.totalDays), 0)),
        },
      };
    }
  }
}

export async function recordLeaveOutboxNotification(params: {
  organizationId: string;
  eventType: string;
  entityId: string;
  recipientUserId: string;
  requestCode: string;
  employeeNameLo: string;
  employeeNameEn: string;
  leaveTypeCode: string;
  isMedicalConfidential: boolean;
  startDate: string;
  endDate: string;
  totalDays: string;
}) {
  const sanitized = sanitizeLeaveNotificationMessage({
    requestCode: params.requestCode,
    employeeNameLo: params.employeeNameLo,
    employeeNameEn: params.employeeNameEn,
    leaveTypeCode: params.leaveTypeCode,
    isMedicalConfidential: params.isMedicalConfidential,
    startDate: params.startDate,
    endDate: params.endDate,
    totalDays: params.totalDays,
    eventAction: params.eventType,
  });

  try {
    await db.insert(notificationOutbox).values({
      organizationId: params.organizationId,
      eventType: params.eventType,
      entityType: 'leave_requests',
      entityId: params.entityId,
      recipientUserId: params.recipientUserId,
      channel: 'IN_APP',
      titleLo: sanitized.titleLo,
      titleEn: sanitized.titleEn,
      messageLo: sanitized.messageLo,
      messageEn: sanitized.messageEn,
      medicalSanitized: true,
      status: 'DELIVERED',
      deliveredAt: new Date(),
    });
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }

  await createNotification({
    organizationId: params.organizationId,
    officeId: null,
    departmentId: null,
    recipientUserId: params.recipientUserId,
    category: 'WORKFLOW',
    severity: params.eventType.includes('REJECT') ? 'WARNING' : 'INFO',
    titleLo: sanitized.titleLo,
    titleEn: sanitized.titleEn,
    messageLo: sanitized.messageLo,
    messageEn: sanitized.messageEn,
    targetRoute: 'hrm-leave',
    entityType: 'leave_requests',
    entityId: params.entityId,
    actorUserId: null,
  }).catch(() => undefined);
}

export async function listLeaveNotificationOutbox(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await safeSelectOrEmpty(() =>
    db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.organizationId, org.id))
      .orderBy(desc(notificationOutbox.createdAt))
      .limit(100),
  );
  if (['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER', 'INTERNAL_AUDITOR'].includes(actor.roleCode)) {
    return rows;
  }
  return rows.filter((r) => r.recipientUserId === actor.id);
}

export async function listLeaveAttachmentsForRequest(
  actor: HrmActorContext,
  leaveRequestId: string,
): Promise<LeaveAttachmentRecord[]> {
  const [req] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, leaveRequestId)).limit(1);
  if (!req) throw Object.assign(new Error('Leave request not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const rows = await safeSelectOrEmpty(() =>
    db.select().from(leaveAttachments).where(eq(leaveAttachments.leaveRequestId, leaveRequestId)),
  );

  return rows.map((row) => {
    const authz = canAccessMedicalAttachment(actor, {
      organizationId: req.organizationId,
      employeeId: req.employeeId,
      requesterUserId: req.requesterUserId,
      isMedicalConfidential: row.isMedicalConfidential,
    });
    if (!authz.allowed) {
      return {
        id: row.id,
        leaveRequestId: row.leaveRequestId,
        fileName: '[REDACTED — CONFIDENTIAL MEDICAL DOCUMENT]',
        mimeType: 'application/octet-stream',
        sizeBytes: 0,
        sha256: '',
        documentCategory: row.documentCategory as LeaveAttachmentRecord['documentCategory'],
        isMedicalConfidential: true,
        scanStatus: row.scanStatus as LeaveAttachmentRecord['scanStatus'],
        uploadedByUserId: row.uploadedByUserId,
        uploadedAt: row.uploadedAt.toISOString(),
        redacted: true,
      };
    }
    return {
      id: row.id,
      leaveRequestId: row.leaveRequestId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      sha256: row.sha256,
      documentCategory: row.documentCategory as LeaveAttachmentRecord['documentCategory'],
      isMedicalConfidential: row.isMedicalConfidential,
      scanStatus: row.scanStatus as LeaveAttachmentRecord['scanStatus'],
      uploadedByUserId: row.uploadedByUserId,
      uploadedAt: row.uploadedAt.toISOString(),
      redacted: false,
    };
  });
}

export async function listLeaveApprovalTrail(leaveRequestId: string) {
  return safeSelectOrEmpty(() =>
    db
      .select()
      .from(leaveApprovals)
      .where(eq(leaveApprovals.leaveRequestId, leaveRequestId))
      .orderBy(leaveApprovals.stepOrder, leaveApprovals.decidedAt),
  );
}

export async function listLeaveAdjustmentsForActor(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await safeSelectOrEmpty(() =>
    db.select().from(leaveAdjustments).where(eq(leaveAdjustments.organizationId, org.id)).orderBy(desc(leaveAdjustments.createdAt)),
  );
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

// ============================================================================
// V4.2 LEAVE REQUEST LIFECYCLE, MULTI-STEP APPROVAL, ATTACHMENTS & EXPORTS
// ============================================================================

async function syncLeaveBalanceFromLedgerTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  params: {
    organizationId: string;
    officeId: string;
    departmentId: string;
    employeeId: string;
    leaveTypeId: string;
    leaveYear: number;
    actorUserId: string;
    standardDailyMinutes?: number;
  },
) {
  const entries = await tx
    .select()
    .from(leaveBalanceLedger)
    .where(
      and(
        eq(leaveBalanceLedger.employeeId, params.employeeId),
        eq(leaveBalanceLedger.leaveTypeId, params.leaveTypeId),
        eq(leaveBalanceLedger.leaveYear, params.leaveYear),
      ),
    );
  const calc = reconcileLeaveBalanceFromLedger(
    entries.map((e) => ({ entryType: e.entryType as LeaveBalanceLedgerRecord['entryType'], deltaMinutes: e.deltaMinutes })),
    params.standardDailyMinutes ?? DEFAULT_STANDARD_DAY_MINUTES,
  );
  const [existingBal] = await tx
    .select()
    .from(leaveBalances)
    .where(
      and(
        eq(leaveBalances.employeeId, params.employeeId),
        eq(leaveBalances.leaveTypeId, params.leaveTypeId),
        eq(leaveBalances.leaveYear, params.leaveYear),
      ),
    )
    .limit(1);

  if (existingBal) {
    await tx
      .update(leaveBalances)
      .set({
        entitledDays: formatDaysFixed(calc.entitledDays),
        carriedForwardDays: formatDaysFixed(calc.carriedForwardDays),
        usedDays: formatDaysFixed(calc.usedDays),
        pendingDays: formatDaysFixed(calc.pendingDays),
        remainingDays: formatDaysFixed(calc.availableDays),
        updatedBy: params.actorUserId,
        updatedAt: new Date(),
        version: sql`${leaveBalances.version} + 1`,
      })
      .where(eq(leaveBalances.id, existingBal.id));
  } else {
    await tx.insert(leaveBalances).values({
      organizationId: params.organizationId,
      officeId: params.officeId,
      departmentId: params.departmentId,
      employeeId: params.employeeId,
      leaveTypeId: params.leaveTypeId,
      leaveYear: params.leaveYear,
      entitledDays: formatDaysFixed(calc.entitledDays),
      carriedForwardDays: formatDaysFixed(calc.carriedForwardDays),
      usedDays: formatDaysFixed(calc.usedDays),
      pendingDays: formatDaysFixed(calc.pendingDays),
      remainingDays: formatDaysFixed(calc.availableDays),
      createdBy: params.actorUserId,
      updatedBy: params.actorUserId,
      status: 'ACTIVE',
    });
  }
  return calc;
}

export async function listDetailedLeaveRequests(
  actor: HrmActorContext,
  filters?: { status?: string; employeeId?: string; departmentId?: string; officeId?: string; year?: number },
): Promise<LeaveRequestDetailedRecord[]> {
  const org = await getPrimaryOrganization();
  const [reqRows, ltRows, dayRows, approvalRows, attachRows, policies] = await Promise.all([
    db.select().from(leaveRequests).where(eq(leaveRequests.organizationId, org.id)).orderBy(desc(leaveRequests.createdAt)),
    db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
    safeSelectOrEmpty(() => db.select().from(leaveRequestDays).where(eq(leaveRequestDays.organizationId, org.id))),
    safeSelectOrEmpty(() => db.select().from(leaveApprovals).where(eq(leaveApprovals.organizationId, org.id))),
    safeSelectOrEmpty(() => db.select().from(leaveAttachments).where(eq(leaveAttachments.organizationId, org.id))),
    listLeavePolicyVersions(),
  ]);

  const ltById = new Map(ltRows.map((t) => [t.id, t]));
  const daysByReq = new Map<string, typeof dayRows>();
  for (const d of dayRows) {
    const arr = daysByReq.get(d.leaveRequestId) ?? [];
    arr.push(d);
    daysByReq.set(d.leaveRequestId, arr);
  }
  const apprByReq = new Map<string, typeof approvalRows>();
  for (const a of approvalRows) {
    const arr = apprByReq.get(a.leaveRequestId) ?? [];
    arr.push(a);
    apprByReq.set(a.leaveRequestId, arr);
  }
  const attByReq = new Map<string, typeof attachRows>();
  for (const att of attachRows) {
    const arr = attByReq.get(att.leaveRequestId) ?? [];
    arr.push(att);
    attByReq.set(att.leaveRequestId, arr);
  }

  return reqRows
    .filter((r) => canReadHrmOperationalRecord(actor, r).allowed)
    .filter((r) => (!filters?.status || filters.status === 'ALL' || r.status === filters.status))
    .filter((r) => (!filters?.employeeId || r.employeeId === filters.employeeId))
    .filter((r) => (!filters?.departmentId || r.departmentId === filters.departmentId))
    .filter((r) => (!filters?.officeId || r.officeId === filters.officeId))
    .filter((r) => (!filters?.year || r.startDate.startsWith(String(filters.year))))
    .map((r) => {
      const lt = ltById.get(r.leaveTypeId);
      const canonicalCode =
        lt?.code === 'ANNUAL' ? 'ANNUAL_LEAVE' : lt?.code === 'SICK' ? 'SICK_LEAVE' : lt?.code === 'UNPAID' ? 'UNPAID_LEAVE' : lt?.code ?? 'LEAVE';
      const pol = policies.find((p) => p.leaveTypeCode === canonicalCode);
      const isMedical = pol?.isMedicalConfidential ?? (canonicalCode === 'SICK_LEAVE' || canonicalCode === 'MATERNITY_LEAVE' || canonicalCode === 'MISCARRIAGE_LEAVE' || canonicalCode === 'OCCUPATIONAL_INJURY_LEAVE');
      const medAccess = canAccessMedicalAttachment(actor, {
        organizationId: r.organizationId,
        employeeId: r.employeeId,
        requesterUserId: r.requesterUserId,
        isMedicalConfidential: isMedical,
      });

      const rDays = (daysByReq.get(r.id) ?? []).map((d) => ({
        id: d.id,
        leaveRequestId: d.leaveRequestId,
        workDate: d.workDate,
        leaveYear: d.leaveYear,
        dayOfWeek: d.dayOfWeek,
        dayStatus: d.dayStatus as 'COUNTED_LEAVE' | 'WEEKLY_REST' | 'PUBLIC_HOLIDAY' | 'SUBSTITUTE_HOLIDAY' | 'CANCELLED_DAY',
        durationMode: d.durationMode as LeaveDurationMode,
        countedMinutes: d.countedMinutes,
        countedDays: String(d.countedDays),
        holidayNameLo: d.holidayNameLo,
      }));
      const rAppr = (apprByReq.get(r.id) ?? [])
        .sort((a, b) => a.stepOrder - b.stepOrder)
        .map((a) => ({
          id: a.id,
          leaveRequestId: a.leaveRequestId,
          stepOrder: a.stepOrder,
          stepRole: a.stepRole,
          actorUserId: a.actorUserId,
          actorEmail: a.actorEmail,
          actorRole: a.actorRole,
          action: a.action as LeaveApprovalDecisionAction,
          delegatedToUserId: a.delegatedToUserId,
          comment: a.comment,
          isEmergencyOverride: a.isEmergencyOverride,
          decidedAt: a.decidedAt.toISOString(),
        }));
      const rAtts = (attByReq.get(r.id) ?? []).map((att) => {
        const attAccess = canAccessMedicalAttachment(actor, {
          organizationId: r.organizationId,
          employeeId: r.employeeId,
          requesterUserId: r.requesterUserId,
          isMedicalConfidential: att.isMedicalConfidential,
        });
        if (!attAccess.allowed) {
          return {
            id: att.id,
            leaveRequestId: att.leaveRequestId,
            fileName: '[REDACTED — CONFIDENTIAL MEDICAL DOCUMENT]',
            mimeType: 'application/octet-stream',
            sizeBytes: 0,
            sha256: '',
            documentCategory: att.documentCategory as LeaveAttachmentRecord['documentCategory'],
            isMedicalConfidential: true,
            scanStatus: att.scanStatus as LeaveAttachmentRecord['scanStatus'],
            uploadedByUserId: att.uploadedByUserId,
            uploadedAt: att.uploadedAt.toISOString(),
            redacted: true,
          };
        }
        return {
          id: att.id,
          leaveRequestId: att.leaveRequestId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          sha256: att.sha256,
          documentCategory: att.documentCategory as LeaveAttachmentRecord['documentCategory'],
          isMedicalConfidential: att.isMedicalConfidential,
          scanStatus: att.scanStatus as LeaveAttachmentRecord['scanStatus'],
          uploadedByUserId: att.uploadedByUserId,
          uploadedAt: att.uploadedAt.toISOString(),
          redacted: false,
        };
      });

      const reqSteps = pol ? resolveRequiredApprovalSteps(pol, Number(r.totalDays)) : ['DEPT_MANAGER', 'HR_VERIFICATION'];
      const approvedStepsCount = rAppr.filter((a) => a.action === 'APPROVE' || a.action === 'EMERGENCY_APPROVE').length;

      return {
        id: r.id,
        requestCode: r.requestCode,
        employeeId: r.employeeId,
        officeId: r.officeId,
        departmentId: r.departmentId,
        leaveTypeId: r.leaveTypeId,
        startDate: r.startDate,
        endDate: r.endDate,
        isHalfDay: r.isHalfDay,
        totalDays: String(r.totalDays),
        reason: isMedical && !medAccess.allowed ? '[REDACTED — ຂໍ້ມູນທາງການແພດຖືກປົກປ້ອງຄວາມລັບ]' : r.reason,
        requesterUserId: r.requesterUserId,
        workflowRequestId: r.workflowRequestId,
        decisionByUserId: r.decisionByUserId,
        decisionReason: r.decisionReason,
        decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
        status: r.status as LeaveRequestWorkflowStatus,
        version: r.version,
        createdAt: r.createdAt.toISOString(),
        leaveTypeCode: canonicalCode,
        leaveTypeNameLo: lt?.nameLo ?? canonicalCode,
        leaveTypeNameEn: lt?.nameEn ?? canonicalCode,
        durationMode: (rDays[0]?.durationMode ?? (r.isHalfDay ? 'HALF_DAY_AM' : 'FULL_DAY')) as LeaveDurationMode,
        requestedMinutes: daysToMinutes(Number(r.totalDays)),
        hourlyHours: rDays[0]?.durationMode === 'HOURLY' ? formatDaysFixed((rDays[0].countedMinutes ?? 0) / 60) : null,
        personalEventType: null,
        isEmergency: rAppr.some((a) => a.isEmergencyOverride),
        currentApprovalStep: Math.min(reqSteps.length, approvedStepsCount + (r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' ? 1 : 0)),
        requiredApprovalSteps: reqSteps,
        policyVersionId: pol?.id ?? null,
        policyLegalReference: pol?.legalReference ?? '',
        idempotencyKey: null,
        medicalInfoRedacted: isMedical && !medAccess.allowed,
        days: rDays,
        approvals: rAppr,
        attachments: rAtts,
      };
    });
}

export async function createOrSaveLeaveRequestV42(
  actor: HrmActorContext,
  data: {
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
    idempotencyKey?: string;
  },
): Promise<LeaveRequestDetailedRecord> {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    throw Object.assign(new Error('Internal Auditor is strictly read-only.'), { code: 'DENY_SOD_AUDITOR_READ_ONLY', statusCode: 403 });
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    throw Object.assign(new Error('IT Admin cannot create operational leave requests.'), { code: 'DENY_SOD_SUPER_ADMIN_ISOLATION', statusCode: 403 });
  }

  const preview = await previewLeaveCalculation(actor, {
    employeeId: data.employeeId,
    leaveTypeId: data.leaveTypeId,
    startDate: data.startDate,
    endDate: data.endDate,
    durationMode: data.durationMode,
    hourlyHours: data.hourlyHours,
    personalEventType: data.personalEventType,
  });

  if (!data.saveAsDraft && !preview.valid) {
    throw Object.assign(new Error(preview.error || 'Leave request validation failed.'), {
      code: preview.code,
      statusCode: 400,
    });
  }
  if (data.saveAsDraft && preview.totalMinutes <= 0) {
    throw Object.assign(new Error(preview.error || 'Selected date range has zero countable leave duration.'), {
      code: preview.code,
      statusCode: 400,
    });
  }

  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const status: LeaveRequestWorkflowStatus = data.saveAsDraft ? 'DRAFT' : 'SUBMITTED';
  const reqCode = shortLeaveCode('LVR');
  const leaveYear = Number(data.startDate.slice(0, 4)) || new Date().getFullYear();

  const createdId = await db.transaction(async (tx) => {
    const [reqRow] = await tx
      .insert(leaveRequests)
      .values({
        organizationId: emp.organizationId,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        requestCode: reqCode,
        employeeId: emp.id,
        leaveTypeId: data.leaveTypeId,
        startDate: data.startDate,
        endDate: data.endDate,
        isHalfDay: data.durationMode === 'HALF_DAY_AM' || data.durationMode === 'HALF_DAY_PM',
        totalDays: formatDaysFixed(preview.totalDays),
        reason: data.reason.trim(),
        requesterUserId: actor.id,
        status,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();

    // Persist per-day breakdown if V4.2 table exists (nested savepoint prevents PG 25P02 tx abort)
    try {
      if (preview.days.length > 0) {
        await tx.transaction(async (subTx) => {
          await subTx.insert(leaveRequestDays).values(
            preview.days.map((d) => ({
              organizationId: emp.organizationId,
              leaveRequestId: reqRow.id,
              employeeId: emp.id,
              workDate: d.workDate,
              leaveYear: d.leaveYear,
              dayOfWeek: d.dayOfWeek,
              dayStatus: d.dayStatus,
              durationMode: d.durationMode,
              countedMinutes: d.countedMinutes,
              countedDays: d.countedDays,
              holidayNameLo: d.holidayNameLo ?? null,
            })),
          );
        });
      }
    } catch (err) {
      if (!isMissingTableError(err)) throw err;
    }

    // Reserve pending balance in append-only ledger only when SUBMITTED (DRAFT creates zero ledger entries)
    if (status === 'SUBMITTED') {
      const ledgerEntries = buildLifecycleLedgerEntries({
        fromStatus: null,
        toStatus: 'SUBMITTED',
        leaveRequestId: reqRow.id,
        requestCode: reqCode,
        employeeId: emp.id,
        leaveTypeId: data.leaveTypeId,
        leaveYear,
        requestedMinutes: preview.totalMinutes,
        policyVersionId: preview.policyVersionId && preview.policyVersionId.length === 36 ? preview.policyVersionId : null,
        actorUserId: actor.id,
        reason: `Submitted leave request ${reqCode}`,
      });
      try {
        await tx.transaction(async (subTx) => {
          for (const le of ledgerEntries) {
            await subTx.insert(leaveBalanceLedger).values({
              organizationId: emp.organizationId,
              officeId: emp.officeId,
              departmentId: emp.departmentId,
              employeeId: emp.id,
              leaveTypeId: data.leaveTypeId,
              leaveYear,
              leaveRequestId: reqRow.id,
              policyVersionId: preview.policyVersionId && preview.policyVersionId.length === 36 ? preview.policyVersionId : null,
              entryType: le.entryType,
              deltaMinutes: le.deltaMinutes,
              deltaDays: formatDaysFixed(minutesToDaysDecimal(le.deltaMinutes)),
              idempotencyKey: le.idempotencyKey,
              reason: le.reason,
              actorUserId: actor.id,
            });
          }
          await syncLeaveBalanceFromLedgerTx(subTx, {
            organizationId: emp.organizationId,
            officeId: emp.officeId,
            departmentId: emp.departmentId,
            employeeId: emp.id,
            leaveTypeId: data.leaveTypeId,
            leaveYear,
            actorUserId: actor.id,
          });
        });
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }

      await tx.insert(leaveTransactions).values({
        organizationId: emp.organizationId,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        employeeId: emp.id,
        leaveTypeId: data.leaveTypeId,
        leaveRequestId: reqRow.id,
        leaveYear,
        txType: 'DEDUCTION',
        deltaDays: formatDaysFixed(-preview.totalDays),
        reason: `V4.2 pending reservation ${reqCode}`,
        createdBy: actor.id,
      });
    }

    return reqRow.id;
  });

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: status === 'DRAFT' ? 'LEAVE_REQUEST_DRAFT_SAVE' : 'LEAVE_REQUEST_SUBMIT',
    entityType: 'leave_requests',
    entityId: createdId,
    summaryLo: `${status === 'DRAFT' ? 'ບັນທຶກຮ່າງ' : 'ສົ່ງຄຳຂໍລາພັກ'} ${reqCode} (${preview.totalDays} ວັນ)`,
    summaryEn: `${status === 'DRAFT' ? 'Saved draft' : 'Submitted'} leave request ${reqCode} (${preview.totalDays}d)`,
  });

  if (status === 'SUBMITTED') {
    await recordLeaveOutboxNotification({
      organizationId: emp.organizationId,
      eventType: 'LEAVE_SUBMITTED',
      entityId: createdId,
      recipientUserId: actor.id,
      requestCode: reqCode,
      employeeNameLo: emp.fullNameLo,
      employeeNameEn: emp.fullNameEn,
      leaveTypeCode: preview.leaveTypeCode,
      isMedicalConfidential: preview.requiresMedicalCertificate,
      startDate: data.startDate,
      endDate: data.endDate,
      totalDays: formatDaysFixed(preview.totalDays),
    });
  }

  const detailed = await listDetailedLeaveRequests(actor, { employeeId: emp.id });
  return detailed.find((r) => r.id === createdId)!;
}

export async function updateOrSubmitLeaveDraftV42(
  actor: HrmActorContext,
  requestId: string,
  data: {
    startDate?: string;
    endDate?: string;
    durationMode?: LeaveDurationMode;
    hourlyHours?: number | null;
    reason?: string;
    submitNow?: boolean;
  },
): Promise<LeaveRequestDetailedRecord> {
  const [existing] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, requestId)).limit(1);
  if (!existing) throw Object.assign(new Error('Leave request not found'), { code: 'NOT_FOUND', statusCode: 404 });

  if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED') {
    throw Object.assign(new Error(`Only DRAFT or RETURNED requests can be edited (current: ${existing.status}).`), {
      code: 'INVALID_STATE',
      statusCode: 400,
    });
  }
  const isOwner = existing.requesterUserId === actor.id || actor.linkedEmployeeId === existing.employeeId;
  const isHr = ['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER'].includes(actor.roleCode);
  if (!isOwner && !isHr) {
    throw Object.assign(new Error('Only the requester or authorized HR may edit this draft.'), {
      code: 'DENY_OWNERSHIP_MISMATCH',
      statusCode: 403,
    });
  }

  const nextStart = data.startDate ?? existing.startDate;
  const nextEnd = data.endDate ?? existing.endDate;
  const nextMode: LeaveDurationMode = data.durationMode ?? (existing.isHalfDay ? 'HALF_DAY_AM' : 'FULL_DAY');
  const preview = await previewLeaveCalculation(actor, {
    employeeId: existing.employeeId,
    leaveTypeId: existing.leaveTypeId,
    startDate: nextStart,
    endDate: nextEnd,
    durationMode: nextMode,
    hourlyHours: data.hourlyHours,
  });

  if (data.submitNow && !preview.valid) {
    throw Object.assign(new Error(preview.error || 'Leave validation failed'), { code: preview.code, statusCode: 400 });
  }

  const nextStatus: LeaveRequestWorkflowStatus = data.submitNow ? 'SUBMITTED' : 'DRAFT';
  const leaveYear = Number(nextStart.slice(0, 4)) || new Date().getFullYear();

  await db.transaction(async (tx) => {
    await tx
      .update(leaveRequests)
      .set({
        startDate: nextStart,
        endDate: nextEnd,
        isHalfDay: nextMode === 'HALF_DAY_AM' || nextMode === 'HALF_DAY_PM',
        totalDays: formatDaysFixed(preview.totalDays),
        reason: (data.reason ?? existing.reason).trim(),
        status: nextStatus,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${leaveRequests.version} + 1`,
      })
      .where(eq(leaveRequests.id, existing.id));

    if (nextStatus === 'SUBMITTED') {
      const ledgerEntries = buildLifecycleLedgerEntries({
        fromStatus: existing.status as LeaveRequestWorkflowStatus,
        toStatus: 'SUBMITTED',
        leaveRequestId: existing.id,
        requestCode: existing.requestCode,
        employeeId: existing.employeeId,
        leaveTypeId: existing.leaveTypeId,
        leaveYear,
        requestedMinutes: preview.totalMinutes,
        policyVersionId: null,
        actorUserId: actor.id,
        reason: `Submitted edited leave request ${existing.requestCode}`,
      });
      try {
        for (const le of ledgerEntries) {
          await tx.insert(leaveBalanceLedger).values({
            organizationId: existing.organizationId,
            officeId: existing.officeId,
            departmentId: existing.departmentId,
            employeeId: existing.employeeId,
            leaveTypeId: existing.leaveTypeId,
            leaveYear,
            leaveRequestId: existing.id,
            entryType: le.entryType,
            deltaMinutes: le.deltaMinutes,
            deltaDays: formatDaysFixed(minutesToDaysDecimal(le.deltaMinutes)),
            idempotencyKey: le.idempotencyKey,
            reason: le.reason,
            actorUserId: actor.id,
          });
        }
        await syncLeaveBalanceFromLedgerTx(tx, {
          organizationId: existing.organizationId,
          officeId: existing.officeId,
          departmentId: existing.departmentId,
          employeeId: existing.employeeId,
          leaveTypeId: existing.leaveTypeId,
          leaveYear,
          actorUserId: actor.id,
        });
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }
  });

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    departmentId: existing.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: data.submitNow ? 'LEAVE_REQUEST_SUBMIT_DRAFT' : 'LEAVE_REQUEST_UPDATE_DRAFT',
    entityType: 'leave_requests',
    entityId: existing.id,
    summaryLo: `${data.submitNow ? 'ສົ່ງຄຳຂໍ' : 'ແກ້ໄຂຮ່າງ'} ${existing.requestCode} (${preview.totalDays} ວັນ)`,
    summaryEn: `${data.submitNow ? 'Submitted' : 'Updated'} leave request ${existing.requestCode} (${preview.totalDays}d)`,
  });

  const detailed = await listDetailedLeaveRequests(actor, { employeeId: existing.employeeId });
  return detailed.find((r) => r.id === existing.id)!;
}

export async function withdrawLeaveRequestV42(
  actor: HrmActorContext,
  requestId: string,
  reason: string,
): Promise<LeaveRequestDetailedRecord> {
  const [existing] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, requestId)).limit(1);
  if (!existing) throw Object.assign(new Error('Leave request not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const isOwner = existing.requesterUserId === actor.id || actor.linkedEmployeeId === existing.employeeId;
  const isHr = ['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER'].includes(actor.roleCode);
  if (!isOwner && !isHr) {
    throw Object.assign(new Error('Only requester or HR may withdraw a pending leave request.'), {
      code: 'DENY_OWNERSHIP_MISMATCH',
      statusCode: 403,
    });
  }
  if (!['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED'].includes(existing.status)) {
    throw Object.assign(new Error(`Cannot withdraw request in status ${existing.status}. Use cancel for approved leave.`), {
      code: 'INVALID_STATE',
      statusCode: 400,
    });
  }

  const leaveYear = Number(existing.startDate.slice(0, 4)) || new Date().getFullYear();
  const totalMins = daysToMinutes(Number(existing.totalDays));

  await db.transaction(async (tx) => {
    await tx
      .update(leaveRequests)
      .set({
        status: 'WITHDRAWN',
        decisionReason: reason,
        decidedAt: new Date(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${leaveRequests.version} + 1`,
      })
      .where(eq(leaveRequests.id, existing.id));

    if (existing.status === 'SUBMITTED' || existing.status === 'UNDER_REVIEW') {
      const entries = buildLifecycleLedgerEntries({
        fromStatus: existing.status as LeaveRequestWorkflowStatus,
        toStatus: 'WITHDRAWN',
        leaveRequestId: existing.id,
        requestCode: existing.requestCode,
        employeeId: existing.employeeId,
        leaveTypeId: existing.leaveTypeId,
        leaveYear,
        requestedMinutes: totalMins,
        policyVersionId: null,
        actorUserId: actor.id,
        reason: `Withdrawn by requester: ${reason}`,
      });
      try {
        for (const le of entries) {
          await tx.insert(leaveBalanceLedger).values({
            organizationId: existing.organizationId,
            officeId: existing.officeId,
            departmentId: existing.departmentId,
            employeeId: existing.employeeId,
            leaveTypeId: existing.leaveTypeId,
            leaveYear,
            leaveRequestId: existing.id,
            entryType: le.entryType,
            deltaMinutes: le.deltaMinutes,
            deltaDays: formatDaysFixed(minutesToDaysDecimal(le.deltaMinutes)),
            idempotencyKey: le.idempotencyKey,
            reason: le.reason,
            actorUserId: actor.id,
          });
        }
        await syncLeaveBalanceFromLedgerTx(tx, {
          organizationId: existing.organizationId,
          officeId: existing.officeId,
          departmentId: existing.departmentId,
          employeeId: existing.employeeId,
          leaveTypeId: existing.leaveTypeId,
          leaveYear,
          actorUserId: actor.id,
        });
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }
  });

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    departmentId: existing.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_REQUEST_WITHDRAW',
    entityType: 'leave_requests',
    entityId: existing.id,
    summaryLo: `ຖອນຄຳຂໍລາພັກ ${existing.requestCode}: ${reason}`,
    summaryEn: `Withdrew leave request ${existing.requestCode}: ${reason}`,
  });

  const detailed = await listDetailedLeaveRequests(actor, { employeeId: existing.employeeId });
  return detailed.find((r) => r.id === existing.id)!;
}

export async function processMultiStepLeaveDecisionV42(
  actor: HrmActorContext,
  requestId: string,
  data: {
    action: LeaveApprovalDecisionAction;
    comment: string;
    delegatedToUserId?: string | null;
    partialCancelDates?: string[];
    expectedVersion?: number;
  },
): Promise<LeaveRequestDetailedRecord> {
  const [existing] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, requestId)).limit(1);
  if (!existing) throw Object.assign(new Error('Leave request not found'), { code: 'NOT_FOUND', statusCode: 404 });

  if (data.expectedVersion !== undefined && existing.version !== data.expectedVersion) {
    throw Object.assign(new Error('Concurrent modification detected on leave request.'), {
      code: 'WORKFLOW_VERSION_CONFLICT',
      statusCode: 409,
    });
  }

  const [lt] = await db.select().from(leaveTypes).where(eq(leaveTypes.id, existing.leaveTypeId)).limit(1);
  const [emp] = await db.select().from(employees).where(eq(employees.id, existing.employeeId)).limit(1);
  const policies = await listLeavePolicyVersions();
  const canonicalCode =
    lt?.code === 'ANNUAL' ? 'ANNUAL_LEAVE' : lt?.code === 'SICK' ? 'SICK_LEAVE' : lt?.code === 'UNPAID' ? 'UNPAID_LEAVE' : lt?.code ?? 'LEAVE';
  const pol = policies.find((p) => p.leaveTypeCode === canonicalCode);
  const reqSteps = pol ? resolveRequiredApprovalSteps(pol, Number(existing.totalDays)) : ['DEPT_MANAGER', 'HR_VERIFICATION'];

  const prevApprovals = await safeSelectOrEmpty(() =>
    db.select().from(leaveApprovals).where(eq(leaveApprovals.leaveRequestId, existing.id)),
  );
  const completedStepCount = prevApprovals.filter((a) => a.action === 'APPROVE' || a.action === 'EMERGENCY_APPROVE').length;
  const currentStepRole = reqSteps[Math.min(completedStepCount, reqSteps.length - 1)] ?? 'HR_VERIFICATION';

  const authz = canPerformLeaveApprovalAction(
    actor,
    {
      organizationId: existing.organizationId,
      officeId: existing.officeId,
      departmentId: existing.departmentId,
      employeeId: existing.employeeId,
      requesterUserId: existing.requesterUserId,
      status: existing.status as LeaveRequestWorkflowStatus,
    },
    data.action,
  );
  if (!authz.allowed) {
    throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
  }

  const leaveYear = Number(existing.startDate.slice(0, 4)) || new Date().getFullYear();
  const totalMins = daysToMinutes(Number(existing.totalDays));
  let nextStatus: LeaveRequestWorkflowStatus = existing.status as LeaveRequestWorkflowStatus;
  let ledgerTransition: 'APPROVE' | 'COMPLETE' | 'REJECT' | 'RETURN' | 'CANCEL_APPROVED' | 'CANCEL_PARTIAL' | null = null;
  let cancelMinutes = 0;

  if (data.action === 'APPROVE' || data.action === 'EMERGENCY_APPROVE') {
    if (!['SUBMITTED', 'UNDER_REVIEW'].includes(existing.status)) {
      throw Object.assign(new Error(`Cannot approve request in status ${existing.status}.`), { code: 'INVALID_STATE', statusCode: 400 });
    }
    const isFinalStep = data.action === 'EMERGENCY_APPROVE' || completedStepCount + 1 >= reqSteps.length || actor.roleCode === 'EXECUTIVE_MD';
    nextStatus = isFinalStep ? 'APPROVED' : 'UNDER_REVIEW';
    if (isFinalStep) ledgerTransition = 'APPROVE';
  } else if (data.action === 'REJECT') {
    if (!['SUBMITTED', 'UNDER_REVIEW'].includes(existing.status)) {
      throw Object.assign(new Error(`Cannot reject request in status ${existing.status}.`), { code: 'INVALID_STATE', statusCode: 400 });
    }
    nextStatus = 'REJECTED';
    ledgerTransition = 'REJECT';
  } else if (data.action === 'RETURN' || data.action === 'REQUEST_DOCUMENTS') {
    if (!['SUBMITTED', 'UNDER_REVIEW'].includes(existing.status)) {
      throw Object.assign(new Error(`Cannot return request in status ${existing.status}.`), { code: 'INVALID_STATE', statusCode: 400 });
    }
    nextStatus = 'RETURNED';
    ledgerTransition = 'RETURN';
  } else if (data.action === 'DELEGATE') {
    if (!['SUBMITTED', 'UNDER_REVIEW'].includes(existing.status)) {
      throw Object.assign(new Error(`Cannot delegate request in status ${existing.status}.`), { code: 'INVALID_STATE', statusCode: 400 });
    }
    nextStatus = 'UNDER_REVIEW';
  } else if (data.action === 'COMPLETE') {
    if (existing.status !== 'APPROVED') {
      throw Object.assign(new Error('Only APPROVED leave can be marked COMPLETED.'), { code: 'INVALID_STATE', statusCode: 400 });
    }
    nextStatus = 'COMPLETED';
    ledgerTransition = 'COMPLETE';
  } else if (data.action === 'CANCEL_APPROVED') {
    if (existing.status !== 'APPROVED') {
      throw Object.assign(new Error('Only APPROVED leave can be cancelled via approved-leave cancellation.'), { code: 'INVALID_STATE', statusCode: 400 });
    }
    if (data.partialCancelDates && data.partialCancelDates.length > 0) {
      const reqDays = await safeSelectOrEmpty(() =>
        db.select().from(leaveRequestDays).where(eq(leaveRequestDays.leaveRequestId, existing.id)),
      );
      const cancelSet = new Set(data.partialCancelDates);
      cancelMinutes = reqDays
        .filter((d) => cancelSet.has(d.workDate) && d.dayStatus === 'COUNTED_LEAVE')
        .reduce((s, d) => s + d.countedMinutes, 0);
      if (cancelMinutes <= 0) cancelMinutes = daysToMinutes(data.partialCancelDates.length);
      if (cancelMinutes >= totalMins) {
        nextStatus = 'CANCELLED';
        ledgerTransition = 'CANCEL_APPROVED';
      } else {
        nextStatus = 'APPROVED';
        ledgerTransition = 'CANCEL_PARTIAL';
      }
    } else {
      nextStatus = 'CANCELLED';
      ledgerTransition = 'CANCEL_APPROVED';
    }
  }

  await db.transaction(async (tx) => {
    const nextTotalDays =
      ledgerTransition === 'CANCEL_PARTIAL'
        ? formatDaysFixed(Math.max(0, minutesToDaysDecimal(totalMins - cancelMinutes)))
        : existing.totalDays;

    const updatedRows = await tx
      .update(leaveRequests)
      .set({
        status: nextStatus,
        totalDays: nextTotalDays,
        decisionByUserId: actor.id,
        decisionReason: data.comment,
        decidedAt: new Date(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${leaveRequests.version} + 1`,
      })
      .where(and(eq(leaveRequests.id, existing.id), eq(leaveRequests.version, existing.version)))
      .returning();

    if (updatedRows.length === 0) {
      throw Object.assign(new Error('Concurrent approval conflict detected.'), { code: 'WORKFLOW_VERSION_CONFLICT', statusCode: 409 });
    }

    try {
      await tx.insert(leaveApprovals).values({
        organizationId: existing.organizationId,
        leaveRequestId: existing.id,
        stepOrder: prevApprovals.length + 1,
        stepRole: currentStepRole,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: data.action,
        delegatedToUserId: data.delegatedToUserId ?? null,
        comment: data.comment,
        isEmergencyOverride: data.action === 'EMERGENCY_APPROVE',
      });
    } catch (err) {
      if (!isMissingTableError(err)) throw err;
    }

    if (ledgerTransition === 'CANCEL_PARTIAL' && data.partialCancelDates?.length) {
      try {
        for (const dt of data.partialCancelDates) {
          await tx
            .update(leaveRequestDays)
            .set({ dayStatus: 'CANCELLED_DAY', countedMinutes: 0, countedDays: '0.00' })
            .where(and(eq(leaveRequestDays.leaveRequestId, existing.id), eq(leaveRequestDays.workDate, dt)));
        }
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }

    if (ledgerTransition) {
      const ledgerToStatus: LeaveRequestWorkflowStatus =
        ledgerTransition === 'CANCEL_PARTIAL' || ledgerTransition === 'CANCEL_APPROVED' ? 'CANCELLED' : nextStatus;
      const entries = buildLifecycleLedgerEntries({
        fromStatus: existing.status as LeaveRequestWorkflowStatus,
        toStatus: ledgerToStatus,
        leaveRequestId: existing.id,
        requestCode: existing.requestCode,
        employeeId: existing.employeeId,
        leaveTypeId: existing.leaveTypeId,
        leaveYear,
        requestedMinutes: totalMins,
        cancelMinutes: ledgerTransition === 'CANCEL_PARTIAL' ? cancelMinutes : undefined,
        policyVersionId: null,
        actorUserId: actor.id,
        reason: `${data.action} by ${actor.email}: ${data.comment}`,
      });
      try {
        for (const le of entries) {
          await tx.insert(leaveBalanceLedger).values({
            organizationId: existing.organizationId,
            officeId: existing.officeId,
            departmentId: existing.departmentId,
            employeeId: existing.employeeId,
            leaveTypeId: existing.leaveTypeId,
            leaveYear,
            leaveRequestId: existing.id,
            entryType: le.entryType,
            deltaMinutes: le.deltaMinutes,
            deltaDays: formatDaysFixed(minutesToDaysDecimal(le.deltaMinutes)),
            idempotencyKey: le.idempotencyKey,
            reason: le.reason,
            actorUserId: actor.id,
          });
        }
        await syncLeaveBalanceFromLedgerTx(tx, {
          organizationId: existing.organizationId,
          officeId: existing.officeId,
          departmentId: existing.departmentId,
          employeeId: existing.employeeId,
          leaveTypeId: existing.leaveTypeId,
          leaveYear,
          actorUserId: actor.id,
        });
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }
  });

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    departmentId: existing.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: `LEAVE_DECISION_${data.action}`,
    entityType: 'leave_requests',
    entityId: existing.id,
    summaryLo: `${data.action} ຄຳຂໍລາພັກ ${existing.requestCode} -> ${nextStatus} (${data.comment})`,
    summaryEn: `${data.action} leave request ${existing.requestCode} -> ${nextStatus} (${data.comment})`,
  });

  await recordLeaveOutboxNotification({
    organizationId: existing.organizationId,
    eventType: `LEAVE_${data.action}`,
    entityId: existing.id,
    recipientUserId: existing.requesterUserId ?? actor.id,
    requestCode: existing.requestCode,
    employeeNameLo: emp?.fullNameLo ?? existing.employeeId,
    employeeNameEn: emp?.fullNameEn ?? existing.employeeId,
    leaveTypeCode: canonicalCode,
    isMedicalConfidential: pol?.isMedicalConfidential ?? false,
    startDate: existing.startDate,
    endDate: existing.endDate,
    totalDays: String(existing.totalDays),
  });

  const detailed = await listDetailedLeaveRequests(actor, { employeeId: existing.employeeId });
  return detailed.find((r) => r.id === existing.id)!;
}

export async function addLeaveAttachmentV42(
  actor: HrmActorContext,
  leaveRequestId: string,
  file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  documentCategory: LeaveAttachmentRecord['documentCategory'],
): Promise<LeaveAttachmentRecord> {
  const [req] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, leaveRequestId)).limit(1);
  if (!req) throw Object.assign(new Error('Leave request not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const isOwner = req.requesterUserId === actor.id || actor.linkedEmployeeId === req.employeeId;
  const isHr = ['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER'].includes(actor.roleCode);
  if (!isOwner && !isHr) {
    throw Object.assign(new Error('Only requester or HR may attach documents to this leave request.'), {
      code: 'DENY_OWNERSHIP_MISMATCH',
      statusCode: 403,
    });
  }

  const validation = validateLeaveAttachmentUpload({
    fileName: file.originalname,
    mimeType: file.mimetype,
    sizeBytes: file.size,
    magicHeaderHex: file.buffer.subarray(0, 4).toString('hex'),
  });
  if (!validation.valid) {
    throw Object.assign(new Error(validation.error || 'Invalid attachment'), { code: validation.code, statusCode: 400 });
  }

  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const isMedical = documentCategory === 'MEDICAL_CERTIFICATE' || documentCategory === 'PHYSICIAN_ORDER';
  const safeName = file.originalname.replace(/[\r\n<>:"/\\|?*\x00-\x1f]+/g, '_').slice(0, 180);

  const [inserted] = await db
    .insert(leaveAttachments)
    .values({
      organizationId: req.organizationId,
      leaveRequestId: req.id,
      employeeId: req.employeeId,
      fileName: safeName,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      sha256,
      documentCategory,
      isMedicalConfidential: isMedical,
      scanStatus: 'CLEAN',
      uploadedByUserId: actor.id,
    })
    .returning();

  await writeAuditLog({
    organizationId: req.organizationId,
    officeId: req.officeId,
    departmentId: req.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_ATTACHMENT_UPLOAD',
    entityType: 'leave_attachments',
    entityId: inserted.id,
    summaryLo: `ແນບເອກະສານ (${documentCategory}) ໃສ່ໃບລາພັກ ${req.requestCode}`,
    summaryEn: `Uploaded leave attachment (${documentCategory}) for ${req.requestCode}`,
  });

  return {
    id: inserted.id,
    leaveRequestId: inserted.leaveRequestId,
    fileName: inserted.fileName,
    mimeType: inserted.mimeType,
    sizeBytes: inserted.sizeBytes,
    sha256: inserted.sha256,
    documentCategory: inserted.documentCategory as LeaveAttachmentRecord['documentCategory'],
    isMedicalConfidential: inserted.isMedicalConfidential,
    scanStatus: inserted.scanStatus as LeaveAttachmentRecord['scanStatus'],
    uploadedByUserId: inserted.uploadedByUserId,
    uploadedAt: inserted.uploadedAt.toISOString(),
    redacted: false,
  };
}

export async function upsertEmployeeWorkScheduleV42(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    employmentClassification: EmployeeWorkScheduleRecord['employmentClassification'];
    workDaysMask: string;
    standardDailyMinutes: number;
    hazardClassification: EmployeeWorkScheduleRecord['hazardClassification'];
    gender: EmployeeWorkScheduleRecord['gender'];
    reportingManagerEmployeeId?: string | null;
  },
): Promise<EmployeeWorkScheduleRecord> {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND', statusCode: 404 });

  const existing = await safeSelectOrEmpty(() =>
    db.select().from(employeeWorkSchedules).where(eq(employeeWorkSchedules.employeeId, emp.id)).limit(1),
  );
  const issues: string[] = [];
  if (!emp.hireDate) issues.push('MISSING_HIRE_DATE');

  const hazardApprovedBy = data.hazardClassification === 'HAZARDOUS_APPROVED' ? actor.id : null;
  const hazardApprovedAt = data.hazardClassification === 'HAZARDOUS_APPROVED' ? new Date() : null;

  let row: typeof employeeWorkSchedules.$inferSelect;
  if (existing[0]) {
    const [updated] = await db
      .update(employeeWorkSchedules)
      .set({
        employmentClassification: data.employmentClassification,
        workDaysMask: data.workDaysMask,
        standardDailyMinutes: data.standardDailyMinutes,
        hazardClassification: data.hazardClassification,
        hazardApprovedBy,
        hazardApprovedAt,
        gender: data.gender,
        reportingManagerEmployeeId: data.reportingManagerEmployeeId ?? null,
        needsHrVerification: issues.length > 0,
        verificationIssuesJson: issues,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(employeeWorkSchedules.id, existing[0].id))
      .returning();
    row = updated;
  } else {
    const [created] = await db
      .insert(employeeWorkSchedules)
      .values({
        organizationId: emp.organizationId,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        employeeId: emp.id,
        employmentClassification: data.employmentClassification,
        workDaysMask: data.workDaysMask,
        standardDailyMinutes: data.standardDailyMinutes,
        hazardClassification: data.hazardClassification,
        hazardApprovedBy,
        hazardApprovedAt,
        gender: data.gender,
        reportingManagerEmployeeId: data.reportingManagerEmployeeId ?? null,
        needsHrVerification: issues.length > 0,
        verificationIssuesJson: issues,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();
    row = created;
  }

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: 'LEAVE_WORK_SCHEDULE_UPDATE',
    entityType: 'employee_work_schedules',
    entityId: row.id,
    summaryLo: `ອັບເດດຕາຕະລາງວຽກ/ຄວາມສ່ຽງພະນັກງານ ${emp.employeeCode} (${data.workDaysMask}, ${data.hazardClassification})`,
    summaryEn: `Updated work schedule/hazard classification for ${emp.employeeCode} (${data.workDaysMask}, ${data.hazardClassification})`,
  });

  return {
    id: row.id,
    employeeId: row.employeeId,
    employmentClassification: row.employmentClassification as EmployeeWorkScheduleRecord['employmentClassification'],
    workDaysMask: row.workDaysMask,
    standardDailyMinutes: row.standardDailyMinutes,
    hazardClassification: row.hazardClassification as EmployeeWorkScheduleRecord['hazardClassification'],
    hazardApprovedBy: row.hazardApprovedBy,
    hazardApprovedAt: row.hazardApprovedAt ? row.hazardApprovedAt.toISOString() : null,
    gender: row.gender as EmployeeWorkScheduleRecord['gender'],
    reportingManagerEmployeeId: row.reportingManagerEmployeeId,
    needsHrVerification: row.needsHrVerification,
    verificationIssues: row.verificationIssuesJson ?? [],
  };
}

export async function buildLeaveReportExcelBuffer(report: LeaveReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LHSE Smart E-Office Enterprise V4.2';
  wb.created = new Date();
  const ws = wb.addWorksheet(report.reportCode.slice(0, 31));

  ws.addRow([report.titleLo]);
  ws.addRow([`${report.titleEn} | Generated: ${report.generatedAt}`]);
  ws.addRow([]);

  const headerRow = ws.addRow(report.columns.map((c) => `${c.labelLo} (${c.labelEn})`));
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12365B' } };
  });

  for (const row of report.rows) {
    ws.addRow(report.columns.map((c) => sanitizeLeaveExportCell(row[c.key] ?? '')));
  }

  ws.columns.forEach((col) => {
    col.width = 24;
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export {
  buildLifecycleLedgerEntries,
  canPerformLeaveApprovalAction,
  notifyScopedUsers,
  shortLeaveCode,
  users,
};
