import crypto from 'crypto';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  attendanceAdjustments,
  attendanceDailyRecords,
  attendanceDeviceMappings,
  attendanceDevices,
  attendanceImportBatches,
  attendanceRawEvents,
  businessTripRequests,
  departments,
  employeePrivateProfiles,
  employees,
  employmentContracts,
  gpsAttendancePunches,
  gpsGeofenceZones,
  holidayCalendars,
  leaveBalances,
  leavePolicies,
  leaveRequests,
  leaveTransactions,
  leaveTypes,
  offices,
  overtimeRecords,
  overtimeRequests,
  payrollAdjustments,
  payrollItemDetails,
  payrollItems,
  payrollPeriods,
  payrollRuns,
  performanceCycles,
  performanceEvaluations,
  positions,
  salaryComponents,
  salaryStructures,
  shiftAssignments,
  shiftDefinitions,
  trainingPrograms,
  trainingRecords,
  welfareRequests,
  workflowRequests,
  zktecoAgentNonces,
  zktecoAgents,
} from './schema.ts';
import {
  createNotification,
  getPrimaryOrganization,
  notifyScopedUsers,
  writeAuditLog,
} from './repository.ts';
import {
  decryptSecretEnvelopeWithLegacyFallbackAsync,
  encryptSecretEnvelopeAsync,
} from '../lib/cryptoEnvelope.ts';
import { ZktecoAgentCredentialView } from '../lib/zktecoAgentAuth.ts';
import {
  computeDailyAttendance,
  normalizeAndDeduplicatePunches,
  parseZktecoBatchText,
  RawPunchEventInput,
  ShiftRuleInput,
  toVientianeParts,
  validateAttendanceAdjustmentInput,
} from '../phase3/attendanceEngine.ts';
import {
  DEFAULT_GEOFENCE_RADIUS_METERS,
  DEFAULT_MAX_GPS_ACCURACY_METERS,
  evaluateGpsGeofencePunch,
  formatDecimalToDms,
  LHSE_HQ_DMS_LABEL,
  LHSE_HQ_LAT,
  LHSE_HQ_LNG,
  mergeAttendanceSourceSummary,
} from '../phase3/gpsAttendanceEngine.ts';
import {
  computeLeaveBalanceFromLedger,
  reconcileOvertimeWithAttendance,
  resolveEffectiveLeavePolicy,
  validateLeaveSubmission,
} from '../phase3/leaveAndOtEngine.ts';
import {
  aggregatePayrollRunTotals,
  calculateEmployeePayslip,
  formatCentsToDecimal,
  isPayrollRunImmutable,
  parseDecimalToCents,
  validatePayrollPeriodDates,
  validatePayrollPolicyConfig,
} from '../phase3/payrollEngine.ts';
import {
  canAdjustAttendanceRecord,
  canReadAttendanceInfrastructure,
  canReadCompensationOrPayslip,
  canReadHrmOperationalRecord,
  canSubmitHrmRequestForTarget,
  canViewPayslipForRunStatus,
  evaluatePayrollTransitionAuthorization,
  HrmActorContext,
  isSensitiveCompensationAuthorized,
  maskSensitiveString,
  resolveScopedReportFilters,
} from '../phase3/hrmPolicy.ts';
import { HrmDashboardPayload, HrmReportCode, HrmReportResponse, PayrollRunStatus } from '../phase3/types.ts';

function shortCode(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${rnd}`;
}

async function assertDateNotInLockedPayrollPeriod(organizationId: string, dateStr: string): Promise<void> {
  const lockedPeriods = await db
    .select({ id: payrollPeriods.id, periodCode: payrollPeriods.periodCode, status: payrollPeriods.status })
    .from(payrollPeriods)
    .where(
      and(
        eq(payrollPeriods.organizationId, organizationId),
        inArray(payrollPeriods.status, ['LOCKED', 'CLOSED']),
        lte(payrollPeriods.startDate, dateStr),
        gte(payrollPeriods.endDate, dateStr),
      ),
    )
    .limit(1);

  if (lockedPeriods.length > 0) {
    const p = lockedPeriods[0];
    throw Object.assign(
      new Error(`Date ${dateStr} falls within ${p.status} payroll period ${p.periodCode}. Mutations are blocked.`),
      { code: 'PAYROLL_PERIOD_LOCKED', statusCode: 409 },
    );
  }
}

async function createLinkedCentralWorkflow(params: {
  organizationId: string;
  officeId: string;
  departmentId: string;
  actor: HrmActorContext;
  workflowType: string;
  titleLo: string;
  titleEn: string;
  amountLak?: string;
  metadataJson: Record<string, unknown>;
}): Promise<string> {
  const [wf] = await db
    .insert(workflowRequests)
    .values({
      organizationId: params.organizationId,
      officeId: params.officeId,
      departmentId: params.departmentId,
      requestCode: shortCode('WFH'),
      moduleCode: params.workflowType,
      titleLo: params.titleLo,
      titleEn: params.titleEn,
      description: JSON.stringify(params.metadataJson),
      requesterUserId: params.actor.id,
      requesterName: params.actor.email,
      amountLak: params.amountLak ?? '0',
      currentApproverRole: 'DEPT_MANAGER',
      status: 'SUBMITTED',
      createdBy: params.actor.id,
      updatedBy: params.actor.id,
    })
    .returning({ id: workflowRequests.id });
  return wf.id;
}

async function syncLinkedCentralWorkflowStatus(
  workflowRequestId: string | null | undefined,
  status: string,
  actorId: string,
): Promise<void> {
  if (!workflowRequestId) return;
  const mappedStatus =
    status === 'VERIFIED' || status === 'DISBURSED' || status === 'COMPLETED' ? 'APPROVED' : status;
  await db
    .update(workflowRequests)
    .set({
      status: mappedStatus,
      updatedBy: actorId,
      updatedAt: new Date(),
      version: sql`${workflowRequests.version} + 1`,
    })
    .where(eq(workflowRequests.id, workflowRequestId))
    .catch(() => undefined);
}

export async function findLinkedEmployeeIdByEmail(email: string): Promise<string | null> {
  const [emp] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(sql`LOWER(${employees.email}) = LOWER(${email})`)
    .limit(1);
  return emp?.id ?? null;
}

export async function getHrmDashboardData(actor: HrmActorContext): Promise<HrmDashboardPayload> {
  const org = await getPrimaryOrganization();
  const todayVt = toVientianeParts(new Date()).date;
  const in30DaysDate = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

  const [
    allDepts,
    allOffices,
    allEmps,
    todayAtt,
    recentAtt,
    pendingLeaves,
    pendingOts,
    pendingWelfares,
    pendingTrips,
    allContracts,
    devices,
    latestRuns,
  ] = await Promise.all([
    db.select().from(departments).where(eq(departments.organizationId, org.id)),
    db.select().from(offices).where(eq(offices.organizationId, org.id)),
    db.select().from(employees).where(and(eq(employees.organizationId, org.id), eq(employees.status, 'ACTIVE'))),
    db.select().from(attendanceDailyRecords).where(and(eq(attendanceDailyRecords.organizationId, org.id), eq(attendanceDailyRecords.workDate, todayVt))),
    db.select().from(attendanceDailyRecords).where(eq(attendanceDailyRecords.organizationId, org.id)).orderBy(desc(attendanceDailyRecords.workDate)).limit(600),
    db.select().from(leaveRequests).where(and(eq(leaveRequests.organizationId, org.id), eq(leaveRequests.status, 'SUBMITTED'))),
    db.select().from(overtimeRequests).where(and(eq(overtimeRequests.organizationId, org.id), eq(overtimeRequests.status, 'SUBMITTED'))),
    db.select().from(welfareRequests).where(and(eq(welfareRequests.organizationId, org.id), eq(welfareRequests.status, 'SUBMITTED'))),
    db.select().from(businessTripRequests).where(and(eq(businessTripRequests.organizationId, org.id), eq(businessTripRequests.status, 'SUBMITTED'))),
    db.select().from(employmentContracts).where(and(eq(employmentContracts.organizationId, org.id), eq(employmentContracts.status, 'ACTIVE'))),
    db.select().from(attendanceDevices).where(eq(attendanceDevices.organizationId, org.id)),
    db.select().from(payrollRuns).where(eq(payrollRuns.organizationId, org.id)).orderBy(desc(payrollRuns.createdAt)).limit(1),
  ]);

  const scopedEmps = allEmps.filter((e) =>
    canReadHrmOperationalRecord(actor, {
      organizationId: e.organizationId,
      officeId: e.officeId,
      departmentId: e.departmentId,
      employeeId: e.id,
    }).allowed,
  );
  const scopedTodayAtt = todayAtt.filter((a) => canReadHrmOperationalRecord(actor, a).allowed);
  const scopedRecentAtt = recentAtt.filter((a) => canReadHrmOperationalRecord(actor, a).allowed);

  const deptHeadcount = allDepts.map((d) => ({
    departmentId: d.id,
    code: d.code,
    nameLo: d.nameLo,
    nameEn: d.nameEn,
    active: scopedEmps.filter((e) => e.departmentId === d.id).length,
    target: d.headcountTarget,
  }));

  const officeHeadcount = allOffices.map((o) => ({
    officeId: o.id,
    code: o.code,
    nameLo: o.nameLo,
    nameEn: o.nameEn,
    active: scopedEmps.filter((e) => e.officeId === o.id).length,
  }));

  const attendanceToday = {
    date: todayVt,
    present: scopedTodayAtt.filter((a) => a.attendanceState === 'PRESENT').length,
    late: scopedTodayAtt.filter((a) => a.attendanceState === 'LATE').length,
    absent: scopedTodayAtt.filter((a) => a.attendanceState === 'ABSENT').length,
    onLeave: scopedTodayAtt.filter((a) => a.attendanceState === 'ON_LEAVE').length,
    missingCheckout: scopedTodayAtt.filter((a) => a.attendanceState === 'MISSING_CHECKOUT').length,
  };

  const monthMap = new Map<string, { month: string; present: number; late: number; absent: number; leave: number }>();
  for (const row of scopedRecentAtt) {
    const ym = row.workDate.slice(0, 7);
    const cur = monthMap.get(ym) ?? { month: ym, present: 0, late: 0, absent: 0, leave: 0 };
    if (row.attendanceState === 'PRESENT') cur.present += 1;
    else if (row.attendanceState === 'LATE') cur.late += 1;
    else if (row.attendanceState === 'ABSENT') cur.absent += 1;
    else if (row.attendanceState === 'ON_LEAVE') cur.leave += 1;
    monthMap.set(ym, cur);
  }
  const monthlyAttendanceTrend = Array.from(monthMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6);

  const expiringContracts30Days = allContracts.filter(
    (c) => c.endDate && c.endDate >= todayVt && c.endDate <= in30DaysDate && canReadHrmOperationalRecord(actor, c).allowed,
  ).length;

  const canSeePayroll = isSensitiveCompensationAuthorized(actor.roleCode);
  const latestRun = canSeePayroll && latestRuns[0] ? (latestRuns[0] as unknown as HrmDashboardPayload['latestPayrollRun']) : null;

  return {
    plannedWorkforce: org.targetHeadcount,
    activeEmployeesCount: scopedEmps.length,
    departmentHeadcount: deptHeadcount,
    officeHeadcount,
    attendanceToday,
    pendingLeaveRequests: pendingLeaves.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    pendingOvertimeRequests: pendingOts.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    pendingWelfareRequests: pendingWelfares.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    pendingBusinessTrips: pendingTrips.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    expiringContracts30Days,
    zktecoDevicesCount: devices.length,
    zktecoConnectedCount: devices.filter((d) => d.connectivityStatus === 'CONNECTED').length,
    latestPayrollRun: latestRun,
    monthlyAttendanceTrend,
    viewerRole: actor.roleCode,
  };
}

// ============================================================================
// 1. POSITIONS, CONTRACTS & ENCRYPTED PRIVATE PROFILES
// ============================================================================

export async function listPositions(actor?: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(positions).where(eq(positions.organizationId, org.id)).orderBy(positions.code);
  if (!actor) return rows;
  if (actor.roleCode === 'DEPT_MANAGER' && actor.departmentId) {
    return rows.filter((p) => p.departmentId === actor.departmentId);
  }
  return rows;
}

export async function createPosition(
  actor: HrmActorContext,
  data: {
    officeId?: string | null;
    departmentId: string;
    code: string;
    titleLo: string;
    titleEn: string;
    gradeLevel: string;
    reportsToPositionId?: string | null;
    headcountBudget: number;
    description: string;
  },
) {
  const [created] = await db
    .insert(positions)
    .values({
      organizationId: actor.organizationId,
      officeId: data.officeId ?? null,
      departmentId: data.departmentId,
      code: data.code.toUpperCase(),
      titleLo: data.titleLo,
      titleEn: data.titleEn,
      gradeLevel: data.gradeLevel,
      reportsToPositionId: data.reportsToPositionId ?? null,
      headcountBudget: data.headcountBudget,
      description: data.description,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();

  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: created.officeId,
    departmentId: created.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ORG',
    action: 'POSITION_CREATE',
    entityType: 'positions',
    entityId: created.id,
    summaryLo: `ສ້າງຕຳແໜ່ງງານໃໝ່ ${created.code} (${created.titleLo})`,
    summaryEn: `Created position ${created.code} (${created.titleEn})`,
  });
  return created;
}

export async function deletePosition(id: string, actor: HrmActorContext) {
  const [deleted] = await db.delete(positions).where(eq(positions.id, id)).returning();
  if (!deleted) return null;
  await writeAuditLog({
    organizationId: actor.organizationId,
    departmentId: deleted.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ORG',
    action: 'POSITION_DELETE',
    entityType: 'positions',
    entityId: deleted.id,
    summaryLo: `ລຶບຕຳແໜ່ງງານ ${deleted.code}`,
    summaryEn: `Deleted position ${deleted.code}`,
  });
  return deleted;
}

export async function listEmploymentContracts(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(employmentContracts)
    .where(eq(employmentContracts.organizationId, org.id))
    .orderBy(desc(employmentContracts.createdAt));

  return rows
    .filter((row) => canReadHrmOperationalRecord(actor, row).allowed)
    .map((row) => {
      const canSeeSalary = canReadCompensationOrPayslip(actor, {
        employeeId: row.employeeId,
        organizationId: row.organizationId,
        officeId: row.officeId,
        departmentId: row.departmentId,
      }).allowed;
      return {
        ...row,
        baseSalaryLak: canSeeSalary ? row.baseSalaryLak : null,
      };
    });
}

export async function createEmploymentContract(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    positionId?: string | null;
    contractType: 'PERMANENT' | 'FIXED_TERM' | 'PROBATION' | 'CONSULTANT';
    startDate: string;
    endDate?: string | null;
    probationEndDate?: string | null;
    baseSalaryLak: string;
    notes: string;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const [created] = await db
    .insert(employmentContracts)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      positionId: data.positionId ?? null,
      contractNo: shortCode('CTR'),
      contractType: data.contractType,
      startDate: data.startDate,
      endDate: data.endDate ?? null,
      probationEndDate: data.probationEndDate ?? null,
      baseSalaryLak: formatCentsToDecimal(parseDecimalToCents(data.baseSalaryLak)),
      notes: data.notes,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_CONTRACT',
    action: 'CONTRACT_CREATE',
    entityType: 'employment_contracts',
    entityId: created.id,
    summaryLo: `ສ້າງສັນຍາຈ້າງງານ ${created.contractNo} (${created.contractType})`,
    summaryEn: `Created employment contract ${created.contractNo} (${created.contractType})`,
  });

  return created;
}

export async function getEmployeePrivateProfileForActor(employeeId: string, revealSensitive: boolean) {
  const [row] = await db
    .select()
    .from(employeePrivateProfiles)
    .where(eq(employeePrivateProfiles.employeeId, employeeId))
    .limit(1);
  if (!row) return null;

  const decryptSafe = async (enc: string | null) => {
    if (!enc) return '';
    try {
      const res = await decryptSecretEnvelopeWithLegacyFallbackAsync(enc, `emp-private:${employeeId}`, {
        primaryDomain: 'hr_private',
        legacyDomains: ['mfa'],
      });
      return res.plaintext;
    } catch {
      return '';
    }
  };

  const [nationalIdPlain, passportPlain, bankPlain] = await Promise.all([
    decryptSafe(row.nationalIdEncrypted),
    decryptSafe(row.passportNoEncrypted),
    decryptSafe(row.bankAccountNoEncrypted),
  ]);

  return {
    id: row.id,
    employeeId: row.employeeId,
    dateOfBirth: row.dateOfBirth,
    gender: row.gender,
    nationality: row.nationality,
    nationalIdMasked: revealSensitive ? nationalIdPlain || '—' : maskSensitiveString(nationalIdPlain, 4),
    passportNoMasked: revealSensitive ? passportPlain || '—' : maskSensitiveString(passportPlain, 4),
    socialSecurityNo: row.socialSecurityNo,
    taxIdentificationNo: row.taxIdentificationNo,
    bankName: row.bankName,
    bankAccountMasked: revealSensitive
      ? bankPlain || (row.bankAccountLast4 ? `••••${row.bankAccountLast4}` : '—')
      : row.bankAccountLast4
        ? `••••••${row.bankAccountLast4}`
        : maskSensitiveString(bankPlain, 4),
    residentialAddress: row.residentialAddress,
    emergencyContactName: row.emergencyContactName,
    emergencyContactRelation: row.emergencyContactRelation,
    emergencyContactPhone: row.emergencyContactPhone,
    educationSummary: row.educationSummary,
    tradeUnion: row.tradeUnion,
    youthUnion: row.youthUnion,
    ethnicity: row.ethnicity,
    partyReserve: row.partyReserve,
    partyFull: row.partyFull,
    religion: row.religion,
    womenUnion: row.womenUnion,
  };
}

export async function upsertEmployeePrivateProfile(
  actor: HrmActorContext,
  employeeId: string,
  data: {
    dateOfBirth?: string | null;
    gender?: string;
    nationality?: string;
    nationalId?: string;
    passportNo?: string;
    socialSecurityNo?: string;
    taxIdentificationNo?: string;
    bankName?: string;
    bankAccountNo?: string;
    residentialAddress?: string;
    emergencyContactName?: string;
    emergencyContactRelation?: string;
    emergencyContactPhone?: string;
    educationSummary?: string;
    tradeUnion?: string;
    youthUnion?: string;
    ethnicity?: string;
    partyReserve?: string;
    partyFull?: string;
    religion?: string;
    womenUnion?: string;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const [existing] = await db
    .select()
    .from(employeePrivateProfiles)
    .where(eq(employeePrivateProfiles.employeeId, employeeId))
    .limit(1);

  const aad = `emp-private:${employeeId}`;
  const [encNational, encPassport, encBank] = await Promise.all([
    data.nationalId?.trim()
      ? encryptSecretEnvelopeAsync(data.nationalId.trim(), aad, { domain: 'hr_private' })
      : Promise.resolve(existing?.nationalIdEncrypted ?? null),
    data.passportNo?.trim()
      ? encryptSecretEnvelopeAsync(data.passportNo.trim(), aad, { domain: 'hr_private' })
      : Promise.resolve(existing?.passportNoEncrypted ?? null),
    data.bankAccountNo?.trim()
      ? encryptSecretEnvelopeAsync(data.bankAccountNo.trim(), aad, { domain: 'hr_private' })
      : Promise.resolve(existing?.bankAccountNoEncrypted ?? null),
  ]);
  const bankLast4 = data.bankAccountNo?.trim()
    ? data.bankAccountNo.trim().slice(-4)
    : existing?.bankAccountLast4 ?? '';

  if (existing) {
    await db
      .update(employeePrivateProfiles)
      .set({
        dateOfBirth: data.dateOfBirth !== undefined ? data.dateOfBirth : existing.dateOfBirth,
        gender: data.gender ?? existing.gender,
        nationality: data.nationality ?? existing.nationality,
        nationalIdEncrypted: encNational,
        passportNoEncrypted: encPassport,
        socialSecurityNo: data.socialSecurityNo ?? existing.socialSecurityNo,
        taxIdentificationNo: data.taxIdentificationNo ?? existing.taxIdentificationNo,
        bankName: data.bankName ?? existing.bankName,
        bankAccountNoEncrypted: encBank,
        bankAccountLast4: bankLast4,
        residentialAddress: data.residentialAddress ?? existing.residentialAddress,
        emergencyContactName: data.emergencyContactName ?? existing.emergencyContactName,
        emergencyContactRelation: data.emergencyContactRelation ?? existing.emergencyContactRelation,
        emergencyContactPhone: data.emergencyContactPhone ?? existing.emergencyContactPhone,
        educationSummary: data.educationSummary ?? existing.educationSummary,
        tradeUnion: data.tradeUnion ?? existing.tradeUnion,
        youthUnion: data.youthUnion ?? existing.youthUnion,
        ethnicity: data.ethnicity ?? existing.ethnicity,
        partyReserve: data.partyReserve ?? existing.partyReserve,
        partyFull: data.partyFull ?? existing.partyFull,
        religion: data.religion ?? existing.religion,
        womenUnion: data.womenUnion ?? existing.womenUnion,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${employeePrivateProfiles.version} + 1`,
      })
      .where(eq(employeePrivateProfiles.id, existing.id));
  } else {
    await db.insert(employeePrivateProfiles).values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      dateOfBirth: data.dateOfBirth ?? null,
      gender: data.gender ?? 'UNSPECIFIED',
      nationality: data.nationality ?? 'Lao',
      nationalIdEncrypted: encNational,
      passportNoEncrypted: encPassport,
      socialSecurityNo: data.socialSecurityNo ?? '',
      taxIdentificationNo: data.taxIdentificationNo ?? '',
      bankName: data.bankName ?? '',
      bankAccountNoEncrypted: encBank,
      bankAccountLast4: bankLast4,
      residentialAddress: data.residentialAddress ?? '',
      emergencyContactName: data.emergencyContactName ?? '',
      emergencyContactRelation: data.emergencyContactRelation ?? '',
      emergencyContactPhone: data.emergencyContactPhone ?? '',
      educationSummary: data.educationSummary ?? '',
      tradeUnion: data.tradeUnion ?? '',
      youthUnion: data.youthUnion ?? '',
      ethnicity: data.ethnicity ?? '',
      partyReserve: data.partyReserve ?? '',
      partyFull: data.partyFull ?? '',
      religion: data.religion ?? '',
      womenUnion: data.womenUnion ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    });
  }

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_PRIVATE_PROFILE',
    action: 'PRIVATE_PROFILE_UPSERT',
    entityType: 'employee_private_profiles',
    entityId: employeeId,
    summaryLo: `ອັບເດດຂໍ້ມູນສ່ວນຕົວລັບຂອງພະນັກງານ ${emp.employeeCode}`,
    summaryEn: `Updated encrypted private HR profile for employee ${emp.employeeCode}`,
  });

  return getEmployeePrivateProfileForActor(employeeId, false);
}

// ============================================================================
// 2. ATTENDANCE, ZKTECO K50 DEVICES, SHIFTS & HOLIDAYS
// ============================================================================

export async function listAttendanceDevices(actor?: HrmActorContext) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  return db.select().from(attendanceDevices).where(eq(attendanceDevices.organizationId, org.id)).orderBy(attendanceDevices.deviceCode);
}

export async function getAttendanceDeviceById(deviceId: string) {
  const [device] = await db.select().from(attendanceDevices).where(eq(attendanceDevices.id, deviceId)).limit(1);
  return device ?? null;
}

export async function createAttendanceDevice(
  actor: HrmActorContext,
  data: {
    officeId: string;
    deviceCode: string;
    deviceName: string;
    model: string;
    serialNumber: string;
    lanIpAddress: string;
    lanPort: number;
    agentEndpointUrl: string;
    syncMode: 'LOCAL_AGENT_PUSH' | 'MANUAL_BATCH_IMPORT';
  },
) {
  const [created] = await db
    .insert(attendanceDevices)
    .values({
      organizationId: actor.organizationId,
      officeId: data.officeId,
      deviceCode: data.deviceCode.toUpperCase(),
      deviceName: data.deviceName,
      model: data.model || 'ZKTeco K50',
      serialNumber: data.serialNumber,
      lanIpAddress: data.lanIpAddress,
      lanPort: data.lanPort || 4370,
      agentEndpointUrl: data.agentEndpointUrl,
      syncMode: data.syncMode,
      connectivityStatus: 'BLOCKED', // Honest default until live local collector heartbeat verifies connectivity
      lastError: 'Awaiting live office-local ZKTeco collector agent heartbeat.',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();

  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: created.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ZKTECO',
    action: 'ZKTECO_DEVICE_CREATE',
    entityType: 'attendance_devices',
    entityId: created.id,
    summaryLo: `ລົງທະບຽນເຄື່ອງສະແກນນິ້ວມື ${created.deviceCode} (${created.model})`,
    summaryEn: `Registered ZKTeco attendance device ${created.deviceCode} (${created.model})`,
  });
  return created;
}

// --- V3.1 Office-Scoped ZKTeco Collector Agents & Persistent Nonce Replay Protection ---

function sanitizeZktecoAgent(row: typeof zktecoAgents.$inferSelect) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    officeId: row.officeId,
    agentCode: row.agentCode,
    agentName: row.agentName,
    authorizedDeviceIds: row.authorizedDeviceIdsJson,
    credentialKeyId: row.credentialKeyId,
    previousCredentialKeyId: row.previousCredentialKeyId,
    previousSecretExpiresAt: row.previousSecretExpiresAt,
    allowedCidr: row.allowedCidr,
    expiresAt: row.expiresAt,
    lastHeartbeatAt: row.lastHeartbeatAt,
    lastSyncAt: row.lastSyncAt,
    revokedAt: row.revokedAt,
    revocationReason: row.revocationReason,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
  };
}

export async function listZktecoAgents(actor?: HrmActorContext) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(zktecoAgents)
    .where(eq(zktecoAgents.organizationId, org.id))
    .orderBy(zktecoAgents.agentCode);
  return rows.map(sanitizeZktecoAgent);
}

export async function registerZktecoAgent(
  actor: HrmActorContext,
  data: {
    officeId: string;
    agentCode: string;
    agentName: string;
    authorizedDeviceIds: string[];
    allowedCidr?: string;
    validityDays?: number;
  },
) {
  const agentCode = data.agentCode.trim().toUpperCase();
  const credentialKeyId = `kid-${crypto.randomBytes(6).toString('hex')}`;
  const oneTimeSecret = crypto.randomBytes(32).toString('hex');
  const secretEncrypted = await encryptSecretEnvelopeAsync(oneTimeSecret, `zkteco-agent:${agentCode}`, {
    domain: 'zkteco_agent',
  });
  const validityDays = Math.min(Math.max(data.validityDays ?? 180, 7), 365);
  const expiresAt = new Date(Date.now() + validityDays * 86_400_000);

  const [created] = await db
    .insert(zktecoAgents)
    .values({
      organizationId: actor.organizationId,
      officeId: data.officeId,
      agentCode,
      agentName: data.agentName.trim(),
      authorizedDeviceIdsJson: data.authorizedDeviceIds,
      credentialKeyId,
      secretEncrypted,
      allowedCidr: (data.allowedCidr || '').trim(),
      expiresAt,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();

  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: created.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ZKTECO',
    action: 'ZKTECO_AGENT_REGISTER',
    entityType: 'zkteco_agents',
    entityId: created.id,
    summaryLo: `ລົງທະບຽນ Agent ປະຈຳສຳນັກງານ ${created.agentCode} (keyId=${credentialKeyId})`,
    summaryEn: `Registered office-scoped ZKTeco agent ${created.agentCode} (keyId=${credentialKeyId})`,
  });

  return { agent: sanitizeZktecoAgent(created), oneTimeSecret };
}

export async function rotateZktecoAgentCredential(
  actor: HrmActorContext,
  agentId: string,
  graceHours = 24,
) {
  const [existing] = await db.select().from(zktecoAgents).where(eq(zktecoAgents.id, agentId)).limit(1);
  if (!existing) throw Object.assign(new Error('ZKTeco agent not found'), { code: 'NOT_FOUND' });
  if (existing.status === 'REVOKED') {
    throw Object.assign(new Error('Cannot rotate a revoked agent. Register a new agent identity.'), { code: 'INVALID_STATE' });
  }

  const nextKeyId = `kid-${crypto.randomBytes(6).toString('hex')}`;
  const oneTimeSecret = crypto.randomBytes(32).toString('hex');
  const nextSecretEncrypted = await encryptSecretEnvelopeAsync(oneTimeSecret, `zkteco-agent:${existing.agentCode}`, {
    domain: 'zkteco_agent',
  });
  const now = new Date();
  const prevExpires = new Date(now.getTime() + Math.min(Math.max(graceHours, 1), 168) * 3600_000);
  const nextExpires = new Date(now.getTime() + 180 * 86_400_000);

  const [updated] = await db
    .update(zktecoAgents)
    .set({
      previousCredentialKeyId: existing.credentialKeyId,
      previousSecretEncrypted: existing.secretEncrypted,
      previousSecretExpiresAt: prevExpires,
      credentialKeyId: nextKeyId,
      secretEncrypted: nextSecretEncrypted,
      expiresAt: nextExpires,
      status: 'ROTATING',
      updatedBy: actor.id,
      updatedAt: now,
      version: sql`${zktecoAgents.version} + 1`,
    })
    .where(eq(zktecoAgents.id, agentId))
    .returning();

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ZKTECO',
    action: 'ZKTECO_AGENT_ROTATE',
    entityType: 'zkteco_agents',
    entityId: updated.id,
    summaryLo: `ໝູນວຽນກະແຈ Agent ${updated.agentCode} → ${nextKeyId}`,
    summaryEn: `Rotated ZKTeco agent ${updated.agentCode} credential to ${nextKeyId} (grace=${graceHours}h)`,
  });

  return { agent: sanitizeZktecoAgent(updated), oneTimeSecret };
}

export async function revokeZktecoAgent(actor: HrmActorContext, agentId: string, reason: string) {
  const [existing] = await db.select().from(zktecoAgents).where(eq(zktecoAgents.id, agentId)).limit(1);
  if (!existing) throw Object.assign(new Error('ZKTeco agent not found'), { code: 'NOT_FOUND' });

  const now = new Date();
  const [updated] = await db
    .update(zktecoAgents)
    .set({
      status: 'REVOKED',
      revokedAt: now,
      revocationReason: reason,
      previousSecretEncrypted: null,
      previousCredentialKeyId: null,
      previousSecretExpiresAt: null,
      updatedBy: actor.id,
      updatedAt: now,
      version: sql`${zktecoAgents.version} + 1`,
    })
    .where(eq(zktecoAgents.id, agentId))
    .returning();

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ZKTECO',
    action: 'ZKTECO_AGENT_REVOKE',
    entityType: 'zkteco_agents',
    entityId: updated.id,
    summaryLo: `ຖອນສິດ Agent ${updated.agentCode}: ${reason}`,
    summaryEn: `Revoked ZKTeco collector agent ${updated.agentCode}: ${reason}`,
  });

  return sanitizeZktecoAgent(updated);
}

export async function loadZktecoAgentForVerification(agentIdOrCode: string): Promise<ZktecoAgentCredentialView | null> {
  const trimmed = agentIdOrCode.trim();
  if (!trimmed) return null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
  const [row] = await db
    .select()
    .from(zktecoAgents)
    .where(isUuid ? eq(zktecoAgents.id, trimmed) : eq(zktecoAgents.agentCode, trimmed.toUpperCase()))
    .limit(1);
  if (!row) return null;

  const primaryRes = await decryptSecretEnvelopeWithLegacyFallbackAsync(
    row.secretEncrypted,
    `zkteco-agent:${row.agentCode}`,
    {
      primaryDomain: 'zkteco_agent',
      legacyDomains: ['session_binding'],
    },
  );
  const primarySecret = primaryRes.plaintext;
  const previousSecret = row.previousSecretEncrypted
    ? await decryptSecretEnvelopeWithLegacyFallbackAsync(
        row.previousSecretEncrypted,
        `zkteco-agent:${row.agentCode}`,
        {
          primaryDomain: 'zkteco_agent',
          legacyDomains: ['session_binding'],
        },
      )
        .then((r) => r.plaintext)
        .catch(() => null)
    : null;

  return {
    id: row.id,
    organizationId: row.organizationId,
    officeId: row.officeId,
    agentCode: row.agentCode,
    authorizedDeviceIds: row.authorizedDeviceIdsJson ?? [],
    credentialKeyId: row.credentialKeyId,
    primarySecret,
    previousCredentialKeyId: row.previousCredentialKeyId,
    previousSecret,
    previousSecretExpiresAt: row.previousSecretExpiresAt,
    status: row.status,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
  };
}

export async function consumeZktecoAgentNonce(params: {
  organizationId: string;
  agentId: string;
  nonce: string;
  requestTimestampSec: number;
  bodySha256: string;
  ttlSeconds?: number;
}): Promise<{ accepted: boolean; code: string }> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (params.ttlSeconds ?? 900) * 1000);
  try {
    await db.insert(zktecoAgentNonces).values({
      organizationId: params.organizationId,
      agentId: params.agentId,
      nonce: params.nonce,
      requestTimestampSec: params.requestTimestampSec,
      bodySha256: params.bodySha256,
      expiresAt,
    });
    await db
      .update(zktecoAgents)
      .set({ lastHeartbeatAt: now, lastSyncAt: now, updatedAt: now })
      .where(eq(zktecoAgents.id, params.agentId));
    return { accepted: true, code: 'NONCE_ACCEPTED' };
  } catch (err: unknown) {
    const pgCode = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    const causeCode =
      typeof err === 'object' && err !== null && 'cause' in err && typeof (err as { cause?: { code?: unknown } }).cause === 'object'
        ? String((err as { cause?: { code?: unknown } }).cause?.code ?? '')
        : '';
    if (pgCode === '23505' || causeCode === '23505') {
      return { accepted: false, code: 'AGENT_REPLAY_DETECTED' };
    }
    throw err;
  }
}

export async function listDeviceMappings(actor?: HrmActorContext) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  return db.select().from(attendanceDeviceMappings).where(eq(attendanceDeviceMappings.organizationId, org.id));
}

export async function upsertDeviceMapping(
  actor: HrmActorContext,
  data: { deviceId: string; employeeId: string; deviceUserPin: string; cardNumber: string },
) {
  const [device] = await db.select().from(attendanceDevices).where(eq(attendanceDevices.id, data.deviceId)).limit(1);
  if (!device) throw Object.assign(new Error('Attendance device not found'), { code: 'NOT_FOUND' });

  const [existing] = await db
    .select()
    .from(attendanceDeviceMappings)
    .where(and(eq(attendanceDeviceMappings.deviceId, data.deviceId), eq(attendanceDeviceMappings.deviceUserPin, data.deviceUserPin)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(attendanceDeviceMappings)
      .set({
        employeeId: data.employeeId,
        cardNumber: data.cardNumber,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${attendanceDeviceMappings.version} + 1`,
      })
      .where(eq(attendanceDeviceMappings.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(attendanceDeviceMappings)
    .values({
      organizationId: device.organizationId,
      officeId: device.officeId,
      deviceId: device.id,
      employeeId: data.employeeId,
      deviceUserPin: data.deviceUserPin,
      cardNumber: data.cardNumber,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listImportBatches(actor?: HrmActorContext) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  return db
    .select()
    .from(attendanceImportBatches)
    .where(eq(attendanceImportBatches.organizationId, org.id))
    .orderBy(desc(attendanceImportBatches.createdAt))
    .limit(50);
}

export async function listShifts() {
  const org = await getPrimaryOrganization();
  return db.select().from(shiftDefinitions).where(eq(shiftDefinitions.organizationId, org.id)).orderBy(shiftDefinitions.code);
}

export async function createShift(
  actor: HrmActorContext,
  data: {
    officeId?: string | null;
    departmentId?: string | null;
    code: string;
    nameLo: string;
    nameEn: string;
    startTime: string;
    endTime: string;
    isOvernight: boolean;
    breakMinutes: number;
    graceLateMinutes: number;
    graceEarlyLeaveMinutes: number;
    standardWorkMinutes: number;
  },
) {
  const [created] = await db
    .insert(shiftDefinitions)
    .values({
      organizationId: actor.organizationId,
      officeId: data.officeId ?? null,
      departmentId: data.departmentId ?? null,
      code: data.code.toUpperCase(),
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      startTime: data.startTime,
      endTime: data.endTime,
      isOvernight: data.isOvernight,
      breakMinutes: data.breakMinutes,
      graceLateMinutes: data.graceLateMinutes,
      graceEarlyLeaveMinutes: data.graceEarlyLeaveMinutes,
      standardWorkMinutes: data.standardWorkMinutes,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listShiftAssignments(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(shiftAssignments).where(eq(shiftAssignments.organizationId, org.id));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function createShiftAssignment(
  actor: HrmActorContext,
  data: { employeeId: string; shiftId: string; effectiveFrom: string; effectiveTo?: string | null; workDaysMask: string },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const [created] = await db
    .insert(shiftAssignments)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      shiftId: data.shiftId,
      effectiveFrom: data.effectiveFrom,
      effectiveTo: data.effectiveTo ?? null,
      workDaysMask: data.workDaysMask || 'MON,TUE,WED,THU,FRI',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listHolidays() {
  const org = await getPrimaryOrganization();
  return db
    .select()
    .from(holidayCalendars)
    .where(eq(holidayCalendars.organizationId, org.id))
    .orderBy(holidayCalendars.holidayDate);
}

export async function createHoliday(
  actor: HrmActorContext,
  data: { officeId?: string | null; holidayDate: string; nameLo: string; nameEn: string; isPaidHoliday: boolean; isNational: boolean },
) {
  const year = Number(data.holidayDate.slice(0, 4)) || new Date().getFullYear();
  const [created] = await db
    .insert(holidayCalendars)
    .values({
      organizationId: actor.organizationId,
      officeId: data.officeId ?? null,
      holidayDate: data.holidayDate,
      year,
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      isPaidHoliday: data.isPaidHoliday,
      isNational: data.isNational,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

const DEFAULT_DAY_SHIFT: ShiftRuleInput = {
  startTime: '08:00',
  endTime: '17:00',
  isOvernight: false,
  breakMinutes: 60,
  graceLateMinutes: 15,
  graceEarlyLeaveMinutes: 10,
  standardWorkMinutes: 480,
};

async function recalculateDailyRecordForEmployeeDate(
  organizationId: string,
  employeeId: string,
  workDate: string,
  actorUserId: string | null,
  sourceSummary: string,
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!emp) return null;

  // Resolve assigned shift or default
  const assignments = await db
    .select()
    .from(shiftAssignments)
    .where(and(eq(shiftAssignments.employeeId, employeeId), eq(shiftAssignments.status, 'ACTIVE')));
  const activeAssign = assignments.find((a) => a.effectiveFrom <= workDate && (!a.effectiveTo || a.effectiveTo >= workDate));
  let shiftRule: ShiftRuleInput = DEFAULT_DAY_SHIFT;
  let shiftId: string | null = null;
  if (activeAssign) {
    const [sd] = await db.select().from(shiftDefinitions).where(eq(shiftDefinitions.id, activeAssign.shiftId)).limit(1);
    if (sd) {
      shiftId = sd.id;
      shiftRule = {
        startTime: sd.startTime,
        endTime: sd.endTime,
        isOvernight: sd.isOvernight,
        breakMinutes: sd.breakMinutes,
        graceLateMinutes: sd.graceLateMinutes,
        graceEarlyLeaveMinutes: sd.graceEarlyLeaveMinutes,
        standardWorkMinutes: sd.standardWorkMinutes,
      };
    }
  }

  // Pull raw events +/- 1 day around workDate so overnight punches are captured
  const dayStart = new Date(`${workDate}T00:00:00+07:00`);
  const windowFrom = new Date(dayStart.getTime() - 12 * 3600_000);
  const windowTo = new Date(dayStart.getTime() + 48 * 3600_000);

  const rawPunches = await db
    .select()
    .from(attendanceRawEvents)
    .where(
      and(
        eq(attendanceRawEvents.employeeId, employeeId),
        gte(attendanceRawEvents.punchTimestamp, windowFrom),
        lte(attendanceRawEvents.punchTimestamp, windowTo),
      ),
    );

  const [holidays, approvedLeaves] = await Promise.all([
    db.select().from(holidayCalendars).where(and(eq(holidayCalendars.organizationId, organizationId), eq(holidayCalendars.holidayDate, workDate))),
    db
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.employeeId, employeeId),
          eq(leaveRequests.status, 'APPROVED'),
          lte(leaveRequests.startDate, workDate),
          gte(leaveRequests.endDate, workDate),
        ),
      ),
  ]);

  const applicableHolidays = holidays.filter((h) => !h.officeId || h.officeId === emp.officeId);

  const computed = computeDailyAttendance({
    workDate,
    shift: shiftRule,
    punchTimestampsIso: rawPunches.map((p) => p.punchTimestamp.toISOString()),
    isHoliday: applicableHolidays.length > 0,
    isOnApprovedLeave: approvedLeaves.length > 0,
  });

  const [existing] = await db
    .select()
    .from(attendanceDailyRecords)
    .where(and(eq(attendanceDailyRecords.employeeId, employeeId), eq(attendanceDailyRecords.workDate, workDate)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(attendanceDailyRecords)
      .set({
        shiftId,
        firstCheckInAt: computed.firstCheckInAt ? new Date(computed.firstCheckInAt) : null,
        lastCheckOutAt: computed.lastCheckOutAt ? new Date(computed.lastCheckOutAt) : null,
        workedMinutes: computed.workedMinutes,
        lateMinutes: computed.lateMinutes,
        earlyLeaveMinutes: computed.earlyLeaveMinutes,
        overtimeMinutes: computed.overtimeMinutes,
        attendanceState: computed.attendanceState,
        sourceSummary,
        updatedBy: actorUserId,
        updatedAt: new Date(),
        version: sql`${attendanceDailyRecords.version} + 1`,
      })
      .where(eq(attendanceDailyRecords.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(attendanceDailyRecords)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      shiftId,
      workDate,
      firstCheckInAt: computed.firstCheckInAt ? new Date(computed.firstCheckInAt) : null,
      lastCheckOutAt: computed.lastCheckOutAt ? new Date(computed.lastCheckOutAt) : null,
      workedMinutes: computed.workedMinutes,
      lateMinutes: computed.lateMinutes,
      earlyLeaveMinutes: computed.earlyLeaveMinutes,
      overtimeMinutes: computed.overtimeMinutes,
      attendanceState: computed.attendanceState,
      sourceSummary,
      isAdjusted: false,
      createdBy: actorUserId,
      updatedBy: actorUserId,
      status: 'RECORDED',
    })
    .returning();
  return created;
}

export async function ingestAttendanceBatch(params: {
  organizationId: string;
  officeId: string;
  deviceId?: string | null;
  sourceType: 'ZKTECO_AGENT' | 'CSV_UPLOAD' | 'SYNTHETIC_TEST';
  csvText?: string;
  events?: RawPunchEventInput[];
  actor: { id: string | null; email: string; roleCode: string };
}) {
  const device = params.deviceId
    ? (await db.select().from(attendanceDevices).where(eq(attendanceDevices.id, params.deviceId)).limit(1))[0]
    : null;
  const defaultCode = device?.deviceCode || 'ZK-BATCH';

  const rawInputs: RawPunchEventInput[] =
    params.events && params.events.length > 0
      ? params.events
      : params.csvText
        ? parseZktecoBatchText(params.csvText, defaultCode)
        : [];

  const existingUidsRows = await db
    .select({ sourceEventUid: attendanceRawEvents.sourceEventUid })
    .from(attendanceRawEvents)
    .where(eq(attendanceRawEvents.organizationId, params.organizationId));
  const existingSet = new Set(existingUidsRows.map((r) => r.sourceEventUid));

  const { uniqueEvents, duplicateCount, invalidRows } = normalizeAndDeduplicatePunches(rawInputs, existingSet);

  // Build mapping lookup (deviceUserPin -> employeeId) + fallback employeeCode lookup
  const [mappings, allEmps] = await Promise.all([
    db.select().from(attendanceDeviceMappings).where(eq(attendanceDeviceMappings.organizationId, params.organizationId)),
    db.select().from(employees).where(eq(employees.organizationId, params.organizationId)),
  ]);
  const pinToEmp = new Map<string, typeof allEmps[number]>();
  for (const m of mappings) {
    const emp = allEmps.find((e) => e.id === m.employeeId);
    if (emp) pinToEmp.set(m.deviceUserPin.trim(), emp);
  }
  for (const emp of allEmps) {
    if (!pinToEmp.has(emp.employeeCode)) pinToEmp.set(emp.employeeCode, emp);
  }

  const batchCode = shortCode('ATTB');
  const [batch] = await db
    .insert(attendanceImportBatches)
    .values({
      organizationId: params.organizationId,
      officeId: params.officeId,
      deviceId: device?.id ?? null,
      batchCode,
      sourceType: params.sourceType,
      totalRows: rawInputs.length,
      importedRows: 0,
      duplicateRows: duplicateCount,
      unmappedRows: 0,
      errorRows: invalidRows.length,
      createdBy: params.actor.id,
      updatedBy: params.actor.id,
      status: 'PROCESSING',
    })
    .returning();

  let importedRows = 0;
  let unmappedRows = 0;
  const touchedPairs = new Set<string>();

  for (const ev of uniqueEvents) {
    const emp = pinToEmp.get(ev.deviceUserPin);
    if (!emp) unmappedRows += 1;

    await db.insert(attendanceRawEvents).values({
      organizationId: params.organizationId,
      officeId: emp?.officeId ?? params.officeId,
      departmentId: emp?.departmentId ?? null,
      deviceId: device?.id ?? null,
      batchId: batch.id,
      employeeId: emp?.id ?? null,
      deviceUserPin: ev.deviceUserPin,
      sourceEventUid: ev.sourceEventUid,
      punchTimestamp: new Date(ev.punchTimestampIso),
      punchType: ev.punchType,
      verifyMethod: ev.verifyMethod,
      rawPayloadJson: { deviceCode: ev.deviceCode, vientianeDate: ev.vientianeDate, vientianeTime: ev.vientianeTime },
      createdBy: params.actor.id,
      updatedBy: params.actor.id,
      status: 'RECORDED',
    });
    importedRows += 1;

    if (emp) {
      touchedPairs.add(`${emp.id}::${ev.vientianeDate}`);
    }
  }

  // Recalculate daily attendance for every affected employee/date
  for (const pair of touchedPairs) {
    const [employeeId, workDate] = pair.split('::');
    await recalculateDailyRecordForEmployeeDate(
      params.organizationId,
      employeeId,
      workDate,
      params.actor.id,
      params.sourceType,
    );
  }

  if (device && params.sourceType === 'ZKTECO_AGENT') {
    await db
      .update(attendanceDevices)
      .set({
        connectivityStatus: 'CONNECTED',
        lastSyncAt: new Date(),
        lastHeartbeatAt: new Date(),
        lastError: '',
        updatedAt: new Date(),
      })
      .where(eq(attendanceDevices.id, device.id));
  }

  const [finalBatch] = await db
    .update(attendanceImportBatches)
    .set({
      importedRows,
      unmappedRows,
      summaryJson: { invalidRows: invalidRows.slice(0, 20), recalculatedDays: touchedPairs.size },
      status: 'COMPLETED',
      updatedAt: new Date(),
    })
    .where(eq(attendanceImportBatches.id, batch.id))
    .returning();

  await writeAuditLog({
    organizationId: params.organizationId,
    officeId: params.officeId,
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleCode,
    module: 'HRM_ATTENDANCE',
    action: 'ATTENDANCE_BATCH_INGEST',
    entityType: 'attendance_import_batches',
    entityId: finalBatch.id,
    summaryLo: `ນຳເຂົ້າຂໍ້ມູນລົງເວລາ ${batchCode}: ${importedRows} ລາຍການ (ຊ້ຳ ${duplicateCount}, ບໍ່ພົບລະຫັດ ${unmappedRows})`,
    summaryEn: `Ingested attendance batch ${batchCode} (${params.sourceType}): ${importedRows} imported, ${duplicateCount} duplicates, ${unmappedRows} unmapped`,
  });

  return finalBatch;
}

export async function listDailyAttendance(
  actor: HrmActorContext,
  filters?: { dateFrom?: string; dateTo?: string; officeId?: string; departmentId?: string; employeeId?: string },
) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(attendanceDailyRecords)
    .where(eq(attendanceDailyRecords.organizationId, org.id))
    .orderBy(desc(attendanceDailyRecords.workDate))
    .limit(500);

  return rows.filter((r) => {
    if (!canReadHrmOperationalRecord(actor, r).allowed) return false;
    if (filters?.dateFrom && r.workDate < filters.dateFrom) return false;
    if (filters?.dateTo && r.workDate > filters.dateTo) return false;
    if (filters?.officeId && r.officeId !== filters.officeId) return false;
    if (filters?.departmentId && r.departmentId !== filters.departmentId) return false;
    if (filters?.employeeId && r.employeeId !== filters.employeeId) return false;
    return true;
  });
}

export async function adjustDailyAttendance(
  actor: HrmActorContext,
  dailyRecordId: string,
  data: { adjustedCheckInAt?: string | null; adjustedCheckOutAt?: string | null; adjustedState: string; reason: string },
) {
  const validation = validateAttendanceAdjustmentInput(data);
  if (!validation.valid) {
    throw Object.assign(new Error(validation.error || 'Invalid attendance adjustment'), { code: 'VALIDATION_ERROR' });
  }

  const [existing] = await db
    .select()
    .from(attendanceDailyRecords)
    .where(eq(attendanceDailyRecords.id, dailyRecordId))
    .limit(1);
  if (!existing) throw Object.assign(new Error('Daily attendance record not found'), { code: 'NOT_FOUND' });

  const adjustAuthz = canAdjustAttendanceRecord(actor, existing);
  if (!adjustAuthz.allowed) {
    throw Object.assign(new Error(adjustAuthz.reason), { code: adjustAuthz.code, statusCode: 403 });
  }
  await assertDateNotInLockedPayrollPeriod(existing.organizationId, existing.workDate);

  const [adj] = await db
    .insert(attendanceAdjustments)
    .values({
      organizationId: existing.organizationId,
      officeId: existing.officeId,
      departmentId: existing.departmentId,
      dailyRecordId: existing.id,
      employeeId: existing.employeeId,
      adjustedCheckInAt: data.adjustedCheckInAt ? new Date(data.adjustedCheckInAt) : existing.firstCheckInAt,
      adjustedCheckOutAt: data.adjustedCheckOutAt ? new Date(data.adjustedCheckOutAt) : existing.lastCheckOutAt,
      adjustedState: data.adjustedState,
      reason: data.reason,
      approvedByUserId: actor.id,
      approvedAt: new Date(),
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'APPLIED',
    })
    .returning();

  let workedMinutes = existing.workedMinutes;
  const inDate = adj.adjustedCheckInAt;
  const outDate = adj.adjustedCheckOutAt;
  if (inDate && outDate && outDate.getTime() > inDate.getTime()) {
    const gross = Math.round((outDate.getTime() - inDate.getTime()) / 60_000);
    workedMinutes = gross > 180 ? gross - 60 : gross;
  }

  const [updated] = await db
    .update(attendanceDailyRecords)
    .set({
      firstCheckInAt: inDate,
      lastCheckOutAt: outDate,
      workedMinutes,
      attendanceState: data.adjustedState,
      isAdjusted: true,
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: sql`${attendanceDailyRecords.version} + 1`,
    })
    .where(eq(attendanceDailyRecords.id, existing.id))
    .returning();

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    departmentId: existing.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ATTENDANCE',
    action: 'ATTENDANCE_ADJUSTMENT',
    entityType: 'attendance_adjustments',
    entityId: adj.id,
    summaryLo: `ປັບປຸງບັນທຶກເວລາວັນທີ ${existing.workDate} → ${data.adjustedState} (${data.reason})`,
    summaryEn: `Adjusted daily attendance ${existing.workDate} -> ${data.adjustedState} (Reason: ${data.reason})`,
  });

  return { record: updated, adjustment: adj };
}

// --- GPS Location Attendance & Geofencing (17°58'02.29"N 102°36'56.93"E) ---

function serializeGpsZone(row: typeof gpsGeofenceZones.$inferSelect) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    officeId: row.officeId,
    zoneCode: row.zoneCode,
    nameLo: row.nameLo,
    nameEn: row.nameEn,
    dmsLabel: row.dmsLabel,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    radiusMeters: row.radiusMeters,
    maxAccuracyMeters: row.maxAccuracyMeters,
    strictGeofence: row.strictGeofence,
    allowOutOfRangeWithReason: row.allowOutOfRangeWithReason,
    status: row.status,
  };
}

function serializeGpsPunch(row: typeof gpsAttendancePunches.$inferSelect) {
  return {
    id: row.id,
    officeId: row.officeId,
    departmentId: row.departmentId,
    employeeId: row.employeeId,
    zoneId: row.zoneId,
    dailyRecordId: row.dailyRecordId,
    workDate: row.workDate,
    punchType: row.punchType as 'CHECK_IN' | 'CHECK_OUT',
    punchedAt: row.punchedAt.toISOString(),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    accuracyMeters: row.accuracyMeters !== null ? Number(row.accuracyMeters) : null,
    anchorLatitude: Number(row.anchorLatitude),
    anchorLongitude: Number(row.anchorLongitude),
    geofenceRadiusMeters: row.geofenceRadiusMeters,
    distanceMeters: Number(row.distanceMeters),
    geofenceStatus: row.geofenceStatus as 'IN_GEOFENCE' | 'OUT_OF_RANGE',
    note: row.note,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function ensureDefaultGpsGeofenceZones(organizationId: string) {
  const existing = await db
    .select()
    .from(gpsGeofenceZones)
    .where(and(eq(gpsGeofenceZones.organizationId, organizationId), eq(gpsGeofenceZones.zoneCode, 'GPS-VTE-HQ')))
    .limit(1);

  if (existing.length > 0) return;

  const orgOffices = await db
    .select()
    .from(offices)
    .where(eq(offices.organizationId, organizationId));
  const hqOffice = orgOffices.find((o) => o.code === 'VTE-HQ') ?? orgOffices[0];
  if (!hqOffice) return;

  await db
    .insert(gpsGeofenceZones)
    .values({
      organizationId,
      officeId: hqOffice.id,
      zoneCode: 'GPS-VTE-HQ',
      nameLo: 'ສຳນັກງານໃຫຍ່ ລັດວິສາຫະກິດ LHSE (ວຽງຈັນ)',
      nameEn: 'LHSE Head Office (Vientiane HQ)',
      dmsLabel: LHSE_HQ_DMS_LABEL,
      latitude: LHSE_HQ_LAT.toFixed(6),
      longitude: LHSE_HQ_LNG.toFixed(6),
      radiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
      maxAccuracyMeters: DEFAULT_MAX_GPS_ACCURACY_METERS,
      strictGeofence: true,
      allowOutOfRangeWithReason: true,
      status: 'ACTIVE',
    })
    .onConflictDoNothing();
}

export async function listGpsGeofenceZones() {
  const org = await getPrimaryOrganization();
  await ensureDefaultGpsGeofenceZones(org.id);
  const rows = await db
    .select()
    .from(gpsGeofenceZones)
    .where(eq(gpsGeofenceZones.organizationId, org.id))
    .orderBy(gpsGeofenceZones.zoneCode);
  return rows.map(serializeGpsZone);
}

export async function updateGpsGeofenceZone(
  actor: HrmActorContext,
  zoneId: string,
  data: {
    nameLo?: string;
    nameEn?: string;
    latitude?: number;
    longitude?: number;
    dmsLabel?: string;
    radiusMeters?: number;
    maxAccuracyMeters?: number;
    strictGeofence?: boolean;
    allowOutOfRangeWithReason?: boolean;
  },
) {
  const [existing] = await db
    .select()
    .from(gpsGeofenceZones)
    .where(and(eq(gpsGeofenceZones.id, zoneId), eq(gpsGeofenceZones.organizationId, actor.organizationId)))
    .limit(1);
  if (!existing) {
    throw Object.assign(new Error('GPS geofence zone not found'), { code: 'NOT_FOUND' });
  }

  const nextLat = typeof data.latitude === 'number' ? data.latitude : Number(existing.latitude);
  const nextLng = typeof data.longitude === 'number' ? data.longitude : Number(existing.longitude);
  const nextDms = data.dmsLabel?.trim() || (data.latitude !== undefined || data.longitude !== undefined ? formatDecimalToDms(nextLat, nextLng) : existing.dmsLabel);

  const [updated] = await db
    .update(gpsGeofenceZones)
    .set({
      nameLo: data.nameLo ?? existing.nameLo,
      nameEn: data.nameEn ?? existing.nameEn,
      latitude: nextLat.toFixed(6),
      longitude: nextLng.toFixed(6),
      dmsLabel: nextDms,
      radiusMeters: data.radiusMeters ?? existing.radiusMeters,
      maxAccuracyMeters: data.maxAccuracyMeters ?? existing.maxAccuracyMeters,
      strictGeofence: data.strictGeofence ?? existing.strictGeofence,
      allowOutOfRangeWithReason: data.allowOutOfRangeWithReason ?? existing.allowOutOfRangeWithReason,
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: sql`${gpsGeofenceZones.version} + 1`,
    })
    .where(eq(gpsGeofenceZones.id, existing.id))
    .returning();

  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: updated.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ATTENDANCE',
    action: 'GPS_GEOFENCE_ZONE_UPDATE',
    entityType: 'gps_geofence_zones',
    entityId: updated.id,
    summaryLo: `ອັບເດດຂອບເຂດ GPS ${updated.zoneCode}: ${updated.dmsLabel} (ລັດສະໝີ ${updated.radiusMeters}m)`,
    summaryEn: `Updated GPS geofence zone ${updated.zoneCode}: ${updated.dmsLabel} (radius ${updated.radiusMeters}m)`,
  });

  return serializeGpsZone(updated);
}

export async function listGpsAttendancePunches(
  actor: HrmActorContext,
  filters?: { workDate?: string; employeeId?: string },
) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(gpsAttendancePunches)
    .where(eq(gpsAttendancePunches.organizationId, org.id))
    .orderBy(desc(gpsAttendancePunches.punchedAt))
    .limit(200);

  return rows
    .filter((r) => {
      if (!canReadHrmOperationalRecord(actor, r).allowed) return false;
      if (filters?.workDate && r.workDate !== filters.workDate) return false;
      if (filters?.employeeId && r.employeeId !== filters.employeeId) return false;
      return true;
    })
    .map(serializeGpsPunch);
}

export async function recordGpsAttendancePunch(
  actor: HrmActorContext,
  input: {
    employeeId?: string;
    zoneId?: string;
    punchType: 'CHECK_IN' | 'CHECK_OUT';
    latitude: number;
    longitude: number;
    accuracyMeters?: number | null;
    note?: string;
  },
  reqMeta?: { userAgent?: string; ipAddress?: string },
) {
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    throw Object.assign(new Error('Blocked by SOD-03: Internal Auditor cannot submit attendance punches.'), {
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      statusCode: 403,
    });
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    throw Object.assign(new Error('Blocked by SOD-02: Super Admin cannot submit operational attendance punches.'), {
      code: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      statusCode: 403,
    });
  }

  const org = await getPrimaryOrganization();
  await ensureDefaultGpsGeofenceZones(org.id);

  const canPunchForOthers =
    actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER';
  const targetEmployeeId = input.employeeId && canPunchForOthers ? input.employeeId : actor.linkedEmployeeId;

  if (!targetEmployeeId) {
    throw Object.assign(
      new Error('No employee profile is linked to your account. Contact HR to link your employee record.'),
      { code: 'VALIDATION_ERROR' },
    );
  }

  const [emp] = await db
    .select()
    .from(employees)
    .where(and(eq(employees.id, targetEmployeeId), eq(employees.organizationId, org.id)))
    .limit(1);
  if (!emp) {
    throw Object.assign(new Error('Employee record not found'), { code: 'NOT_FOUND' });
  }

  const zones = await db
    .select()
    .from(gpsGeofenceZones)
    .where(and(eq(gpsGeofenceZones.organizationId, org.id), eq(gpsGeofenceZones.status, 'ACTIVE')));
  const zone =
    (input.zoneId ? zones.find((z) => z.id === input.zoneId) : undefined) ??
    zones.find((z) => z.zoneCode === 'GPS-VTE-HQ') ??
    zones[0];

  if (!zone) {
    throw Object.assign(new Error('No active GPS geofence zone configured'), { code: 'NOT_FOUND' });
  }

  const evaluation = evaluateGpsGeofencePunch({
    latitude: input.latitude,
    longitude: input.longitude,
    accuracyMeters: input.accuracyMeters,
    note: input.note,
    zone: {
      latitude: Number(zone.latitude),
      longitude: Number(zone.longitude),
      radiusMeters: zone.radiusMeters,
      maxAccuracyMeters: zone.maxAccuracyMeters,
      strictGeofence: zone.strictGeofence,
      allowOutOfRangeWithReason: zone.allowOutOfRangeWithReason,
    },
  });

  if (!evaluation.allowed) {
    throw Object.assign(new Error(evaluation.messageLo), {
      code: 'VALIDATION_ERROR',
      details: evaluation,
    });
  }

  const punchedAt = new Date();
  const vt = toVientianeParts(punchedAt);
  await assertDateNotInLockedPayrollPeriod(org.id, vt.date);

  const sourceEventUid = `GPS::${emp.employeeCode}::${Math.floor(punchedAt.getTime() / 1000)}::${input.punchType}::${crypto.randomBytes(3).toString('hex')}`;
  const [rawEvent] = await db
    .insert(attendanceRawEvents)
    .values({
      organizationId: org.id,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      deviceId: null,
      batchId: null,
      employeeId: emp.id,
      deviceUserPin: emp.employeeCode,
      sourceEventUid,
      punchTimestamp: punchedAt,
      punchType: input.punchType,
      verifyMethod: 'GPS_LOCATION',
      rawPayloadJson: {
        source: 'GPS_LOCATION',
        zoneCode: zone.zoneCode,
        dmsLabel: zone.dmsLabel,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyMeters: evaluation.accuracyMeters,
        distanceMeters: evaluation.distanceMeters,
        geofenceStatus: evaluation.geofenceStatus,
      },
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'RECORDED',
    })
    .returning();

  const [existingDaily] = await db
    .select()
    .from(attendanceDailyRecords)
    .where(and(eq(attendanceDailyRecords.employeeId, emp.id), eq(attendanceDailyRecords.workDate, vt.date)))
    .limit(1);

  const mergedSource = mergeAttendanceSourceSummary(existingDaily?.sourceSummary, 'GPS_LOCATION');
  const dailyRecord = await recalculateDailyRecordForEmployeeDate(
    org.id,
    emp.id,
    vt.date,
    actor.id,
    mergedSource,
  );

  const [punch] = await db
    .insert(gpsAttendancePunches)
    .values({
      organizationId: org.id,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      zoneId: zone.id,
      dailyRecordId: dailyRecord?.id ?? null,
      rawEventId: rawEvent.id,
      workDate: vt.date,
      punchType: input.punchType,
      punchedAt,
      latitude: input.latitude.toFixed(6),
      longitude: input.longitude.toFixed(6),
      accuracyMeters: evaluation.accuracyMeters !== null ? evaluation.accuracyMeters.toFixed(1) : null,
      anchorLatitude: zone.latitude,
      anchorLongitude: zone.longitude,
      geofenceRadiusMeters: zone.radiusMeters,
      distanceMeters: evaluation.distanceMeters.toFixed(1),
      geofenceStatus: evaluation.geofenceStatus === 'OUT_OF_RANGE' ? 'OUT_OF_RANGE' : 'IN_GEOFENCE',
      note: (input.note ?? '').trim(),
      deviceUserAgent: (reqMeta?.userAgent ?? '').slice(0, 240),
      ipAddress: (reqMeta?.ipAddress ?? '').slice(0, 64),
      createdBy: actor.id,
      status: 'RECORDED',
    })
    .returning();

  await writeAuditLog({
    organizationId: org.id,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_ATTENDANCE',
    action: 'GPS_ATTENDANCE_PUNCH',
    entityType: 'gps_attendance_punches',
    entityId: punch.id,
    summaryLo: `ລົງເວລາ GPS (${input.punchType}) ລະຫັດ ${emp.employeeCode} ໄລຍະ ${evaluation.distanceMeters}m [${evaluation.geofenceStatus}]`,
    summaryEn: `GPS ${input.punchType} recorded for ${emp.employeeCode} (${evaluation.distanceMeters}m from ${zone.zoneCode}, ${evaluation.geofenceStatus})`,
    metadataJson: {
      zoneCode: zone.zoneCode,
      distanceMeters: evaluation.distanceMeters,
      geofenceStatus: evaluation.geofenceStatus,
      workDate: vt.date,
    },
  });

  return {
    punch: serializeGpsPunch(punch),
    dailyRecord,
    evaluation,
  };
}

// ============================================================================
// 3. LEAVE MANAGEMENT & OVERTIME RECONCILIATION
// ============================================================================

export async function listLeaveTypes() {
  const org = await getPrimaryOrganization();
  return db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)).orderBy(leaveTypes.code);
}

export async function createLeaveType(
  actor: HrmActorContext,
  data: { code: string; nameLo: string; nameEn: string; isPaid: boolean; requiresAttachment: boolean; allowHalfDay: boolean },
) {
  const [created] = await db
    .insert(leaveTypes)
    .values({
      organizationId: actor.organizationId,
      code: data.code.toUpperCase(),
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      isPaid: data.isPaid,
      requiresAttachment: data.requiresAttachment,
      allowHalfDay: data.allowHalfDay,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listLeavePolicies() {
  const org = await getPrimaryOrganization();
  return db.select().from(leavePolicies).where(eq(leavePolicies.organizationId, org.id)).orderBy(desc(leavePolicies.effectiveFrom));
}

export async function createLeavePolicy(
  actor: HrmActorContext,
  data: {
    leaveTypeId: string;
    officeId?: string | null;
    departmentId?: string | null;
    policyNameLo: string;
    policyNameEn: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    annualEntitlementDays: number;
    accrualMethod: 'ANNUAL_UPFRONT' | 'MONTHLY_ACCRUAL' | 'PER_EVENT';
    maxCarryForwardDays: number;
    minNoticeDays: number;
  },
) {
  const [created] = await db
    .insert(leavePolicies)
    .values({
      organizationId: actor.organizationId,
      officeId: data.officeId ?? null,
      departmentId: data.departmentId ?? null,
      leaveTypeId: data.leaveTypeId,
      policyNameLo: data.policyNameLo,
      policyNameEn: data.policyNameEn,
      effectiveFrom: data.effectiveFrom,
      effectiveTo: data.effectiveTo ?? null,
      annualEntitlementDays: data.annualEntitlementDays.toFixed(2),
      accrualMethod: data.accrualMethod,
      maxCarryForwardDays: data.maxCarryForwardDays.toFixed(2),
      minNoticeDays: data.minNoticeDays,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listLeaveBalances(actor: HrmActorContext, leaveYear?: number) {
  const org = await getPrimaryOrganization();
  const yr = leaveYear ?? new Date().getFullYear();
  const rows = await db
    .select()
    .from(leaveBalances)
    .where(and(eq(leaveBalances.organizationId, org.id), eq(leaveBalances.leaveYear, yr)));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function recalculateEmployeeLeaveBalance(employeeId: string, leaveTypeId: string, leaveYear: number, actorUserId: string | null) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!emp) return null;

  const [allPols, txs, pendingReqs] = await Promise.all([
    db.select().from(leavePolicies).where(and(eq(leavePolicies.organizationId, emp.organizationId), eq(leavePolicies.leaveTypeId, leaveTypeId))),
    db
      .select()
      .from(leaveTransactions)
      .where(
        and(
          eq(leaveTransactions.employeeId, employeeId),
          eq(leaveTransactions.leaveTypeId, leaveTypeId),
          eq(leaveTransactions.leaveYear, leaveYear),
        ),
      ),
    db
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.employeeId, employeeId),
          eq(leaveRequests.leaveTypeId, leaveTypeId),
          eq(leaveRequests.status, 'SUBMITTED'),
        ),
      ),
  ]);

  const asOf = `${leaveYear}-06-30`;
  const effective = resolveEffectiveLeavePolicy(
    allPols.map((p) => ({
      id: p.id,
      leaveTypeId: p.leaveTypeId,
      effectiveFrom: p.effectiveFrom,
      effectiveTo: p.effectiveTo,
      annualEntitlementDays: Number(p.annualEntitlementDays),
      accrualMethod: p.accrualMethod as 'ANNUAL_UPFRONT' | 'MONTHLY_ACCRUAL' | 'PER_EVENT',
      maxCarryForwardDays: Number(p.maxCarryForwardDays),
      minNoticeDays: p.minNoticeDays,
    })),
    leaveTypeId,
    asOf,
  );

  const policyConfig = effective ?? {
    id: 'fallback-zero',
    leaveTypeId,
    effectiveFrom: `${leaveYear}-01-01`,
    effectiveTo: null,
    annualEntitlementDays: 0,
    accrualMethod: 'ANNUAL_UPFRONT' as const,
    maxCarryForwardDays: 0,
    minNoticeDays: 0,
  };

  const pendingDays = pendingReqs
    .filter((r) => Number(r.startDate.slice(0, 4)) === leaveYear)
    .reduce((acc, r) => acc + Number(r.totalDays), 0);

  const calc = computeLeaveBalanceFromLedger({
    policy: policyConfig,
    carriedForwardDays: 0,
    transactions: txs.map((t) => ({
      txType: t.txType as 'ACCRUAL' | 'DEDUCTION' | 'REVERSAL' | 'CARRY_FORWARD' | 'MANUAL_ADJUSTMENT',
      deltaDays: Number(t.deltaDays),
    })),
    pendingRequestDays: pendingDays,
  });

  const [existing] = await db
    .select()
    .from(leaveBalances)
    .where(
      and(
        eq(leaveBalances.employeeId, employeeId),
        eq(leaveBalances.leaveTypeId, leaveTypeId),
        eq(leaveBalances.leaveYear, leaveYear),
      ),
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(leaveBalances)
      .set({
        entitledDays: calc.entitledDays.toFixed(2),
        carriedForwardDays: calc.carriedForwardDays.toFixed(2),
        usedDays: calc.usedDays.toFixed(2),
        pendingDays: calc.pendingDays.toFixed(2),
        remainingDays: calc.remainingDays.toFixed(2),
        updatedBy: actorUserId,
        updatedAt: new Date(),
        version: sql`${leaveBalances.version} + 1`,
      })
      .where(eq(leaveBalances.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(leaveBalances)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      leaveTypeId,
      leaveYear,
      entitledDays: calc.entitledDays.toFixed(2),
      carriedForwardDays: calc.carriedForwardDays.toFixed(2),
      usedDays: calc.usedDays.toFixed(2),
      pendingDays: calc.pendingDays.toFixed(2),
      remainingDays: calc.remainingDays.toFixed(2),
      createdBy: actorUserId,
      updatedBy: actorUserId,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listLeaveRequests(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(leaveRequests)
    .where(eq(leaveRequests.organizationId, org.id))
    .orderBy(desc(leaveRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function getLeaveRequestById(id: string) {
  const [row] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
  return row ?? null;
}

export async function createLeaveRequest(
  actor: HrmActorContext,
  data: { employeeId: string; leaveTypeId: string; startDate: string; endDate: string; isHalfDay: boolean; reason: string },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  await assertDateNotInLockedPayrollPeriod(emp.organizationId, data.startDate);
  await assertDateNotInLockedPayrollPeriod(emp.organizationId, data.endDate);

  const [lt] = await db.select().from(leaveTypes).where(eq(leaveTypes.id, data.leaveTypeId)).limit(1);
  if (!lt) throw Object.assign(new Error('Leave type not found'), { code: 'NOT_FOUND' });

  const leaveYear = Number(data.startDate.slice(0, 4)) || new Date().getFullYear();
  const [existingReqs, holidays, balance] = await Promise.all([
    db.select().from(leaveRequests).where(eq(leaveRequests.employeeId, emp.id)),
    db.select().from(holidayCalendars).where(eq(holidayCalendars.organizationId, emp.organizationId)),
    recalculateEmployeeLeaveBalance(emp.id, lt.id, leaveYear, actor.id),
  ]);

  const officeApplicableHolidays = holidays.filter((h) => !h.officeId || h.officeId === emp.officeId);

  const check = validateLeaveSubmission({
    startDate: data.startDate,
    endDate: data.endDate,
    isHalfDay: data.isHalfDay,
    isPaidLeaveType: lt.isPaid,
    availableRemainingDays: Number(balance?.remainingDays ?? 0),
    existingRequests: existingReqs.map((r) => ({ id: r.id, startDate: r.startDate, endDate: r.endDate, status: r.status })),
    holidayDates: new Set(officeApplicableHolidays.map((h) => h.holidayDate)),
  });

  if (!check.valid) {
    throw Object.assign(new Error(check.error || 'Leave validation failed'), { code: check.code });
  }

  const requestCode = shortCode('LVR');
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: 'HRM_LEAVE',
    titleLo: `ຄຳຂໍລາພັກ ${requestCode} — ${emp.fullNameLo}`,
    titleEn: `Leave Request ${requestCode} — ${emp.fullNameEn}`,
    metadataJson: { sourceModule: 'HRM_LEAVE', employeeId: emp.id, leaveTypeId: lt.id, startDate: data.startDate, endDate: data.endDate, totalDays: check.totalDays },
  });

  const [created] = await db
    .insert(leaveRequests)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      requestCode,
      employeeId: emp.id,
      requesterUserId: actor.id,
      leaveTypeId: lt.id,
      workflowRequestId,
      startDate: data.startDate,
      endDate: data.endDate,
      totalDays: check.totalDays.toFixed(2),
      isHalfDay: data.isHalfDay,
      reason: data.reason,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SUBMITTED',
    })
    .returning();

  await recalculateEmployeeLeaveBalance(emp.id, lt.id, leaveYear, actor.id);

  await Promise.all([
    writeAuditLog({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HRM_LEAVE',
      action: 'LEAVE_SUBMIT',
      entityType: 'leave_requests',
      entityId: created.id,
      summaryLo: `ຍື່ນຄຳຂໍລາພັກ ${created.requestCode} (${created.startDate} → ${created.endDate}, ${created.totalDays} ມື້)`,
      summaryEn: `Submitted leave request ${created.requestCode} (${created.startDate} to ${created.endDate}, ${created.totalDays} days)`,
    }),
    notifyScopedUsers({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      category: 'WORKFLOW',
      severity: 'INFO',
      titleLo: `ຄຳຂໍລາພັກໃໝ່ ${created.requestCode}`,
      titleEn: `New Leave Request ${created.requestCode}`,
      messageLo: `${emp.fullNameLo} ຂໍລາພັກ ${created.totalDays} ມື້ (${created.startDate} - ${created.endDate})`,
      messageEn: `${emp.fullNameEn} requested ${created.totalDays} day(s) leave (${created.startDate} - ${created.endDate})`,
      targetRoute: 'hrm-leave',
      entityType: 'leave_requests',
      entityId: created.id,
      actorUserId: actor.id,
    }),
  ]);

  return created;
}

export async function decideLeaveRequest(
  actor: HrmActorContext,
  id: string,
  decision: 'APPROVED' | 'REJECTED' | 'CANCELLED',
  reason: string,
  expectedVersion?: number,
) {
  const [existing] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
  if (!existing) throw Object.assign(new Error('Leave request not found'), { code: 'NOT_FOUND' });
  if (existing.status !== 'SUBMITTED') {
    throw Object.assign(new Error(`Leave request is already ${existing.status}`), { code: 'INVALID_STATE' });
  }
  await assertDateNotInLockedPayrollPeriod(existing.organizationId, existing.startDate);
  const versionToCheck = expectedVersion ?? existing.version;

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(leaveRequests)
      .set({
        status: decision,
        decisionByUserId: actor.id,
        decisionReason: reason,
        decidedAt: new Date(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${leaveRequests.version} + 1`,
      })
      .where(and(eq(leaveRequests.id, id), eq(leaveRequests.version, versionToCheck), eq(leaveRequests.status, 'SUBMITTED')))
      .returning();

    if (!row) {
      throw Object.assign(new Error('Concurrent modification detected. Reload and retry.'), { code: 'WORKFLOW_VERSION_CONFLICT' });
    }

    if (decision === 'APPROVED') {
      const leaveYear = Number(row.startDate.slice(0, 4)) || new Date().getFullYear();
      await tx.insert(leaveTransactions).values({
        organizationId: row.organizationId,
        officeId: row.officeId,
        departmentId: row.departmentId,
        employeeId: row.employeeId,
        leaveTypeId: row.leaveTypeId,
        leaveRequestId: row.id,
        leaveYear,
        txType: 'DEDUCTION',
        deltaDays: (-Math.abs(Number(row.totalDays))).toFixed(2),
        reason: `Approved leave ${row.requestCode}`,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      });
    }
    return row;
  });

  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, decision, actor.id);

  const leaveYear = Number(updated.startDate.slice(0, 4)) || new Date().getFullYear();
  await recalculateEmployeeLeaveBalance(updated.employeeId, updated.leaveTypeId, leaveYear, actor.id);

  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_LEAVE',
    action: `LEAVE_${decision}`,
    entityType: 'leave_requests',
    entityId: updated.id,
    summaryLo: `${decision} ຄຳຂໍລາພັກ ${updated.requestCode} (${reason})`,
    summaryEn: `${decision} leave request ${updated.requestCode}: ${reason}`,
  });

  if (updated.requesterUserId) {
    await createNotification({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      recipientUserId: updated.requesterUserId,
      category: 'WORKFLOW',
      severity: decision === 'REJECTED' ? 'WARNING' : 'INFO',
      titleLo: `ຄຳຂໍລາພັກ ${updated.requestCode} → ${decision}`,
      titleEn: `Leave Request ${updated.requestCode} → ${decision}`,
      messageLo: reason || `ສະຖານະຖືກອັບເດດເປັນ ${decision}`,
      messageEn: reason || `Status updated to ${decision}`,
      targetRoute: 'hrm-leave',
      entityType: 'leave_requests',
      entityId: updated.id,
      actorUserId: actor.id,
    }).catch(() => undefined);
  }

  return updated;
}

export async function listOvertimeRequests(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(overtimeRequests)
    .where(eq(overtimeRequests.organizationId, org.id))
    .orderBy(desc(overtimeRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function getOvertimeRequestById(id: string) {
  const [row] = await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, id)).limit(1);
  return row ?? null;
}

export async function createOvertimeRequest(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    workDate: string;
    startTime: string;
    endTime: string;
    requestedHours: number;
    rateCategory: string;
    rateMultiplier: number;
    reason: string;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  await assertDateNotInLockedPayrollPeriod(emp.organizationId, data.workDate);

  const requestCode = shortCode('OTR');
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: 'HRM_OVERTIME',
    titleLo: `ຄຳຂໍ OT ${requestCode} — ${emp.fullNameLo}`,
    titleEn: `Overtime Request ${requestCode} — ${emp.fullNameEn}`,
    metadataJson: { sourceModule: 'HRM_OVERTIME', employeeId: emp.id, workDate: data.workDate, requestedHours: data.requestedHours, rateMultiplier: data.rateMultiplier },
  });

  const [created] = await db
    .insert(overtimeRequests)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      requestCode,
      employeeId: emp.id,
      requesterUserId: actor.id,
      workflowRequestId,
      workDate: data.workDate,
      startTime: data.startTime,
      endTime: data.endTime,
      requestedHours: data.requestedHours.toFixed(2),
      rateCategory: data.rateCategory,
      rateMultiplier: data.rateMultiplier.toFixed(2),
      reason: data.reason,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SUBMITTED',
    })
    .returning();

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_OVERTIME',
    action: 'OT_SUBMIT',
    entityType: 'overtime_requests',
    entityId: created.id,
    summaryLo: `ຍື່ນຄຳຂໍເຮັດວຽກລ່ວງເວລາ ${created.requestCode} (${created.requestedHours} ຊົ່ວໂມງ)`,
    summaryEn: `Submitted overtime request ${created.requestCode} (${created.requestedHours} hrs @ ${created.rateMultiplier}x)`,
  });

  return created;
}

export async function decideAndReconcileOvertime(
  actor: HrmActorContext,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  reason: string,
  allowAttendanceCapOverride = false,
) {
  const [existing] = await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, id)).limit(1);
  if (!existing) throw Object.assign(new Error('Overtime request not found'), { code: 'NOT_FOUND' });
  if (existing.status !== 'SUBMITTED') {
    throw Object.assign(new Error(`Overtime request is already ${existing.status}`), { code: 'INVALID_STATE' });
  }
  await assertDateNotInLockedPayrollPeriod(existing.organizationId, existing.workDate);

  let verifiedRecord = null;
  let finalStatus: string = decision;

  if (decision === 'APPROVED') {
    const [daily] = await db
      .select()
      .from(attendanceDailyRecords)
      .where(and(eq(attendanceDailyRecords.employeeId, existing.employeeId), eq(attendanceDailyRecords.workDate, existing.workDate)))
      .limit(1);

    const recon = reconcileOvertimeWithAttendance({
      approvedHours: Number(existing.requestedHours),
      actualAttendanceOtMinutes: daily?.overtimeMinutes ?? 0,
      allowAttendanceCapOverride,
    });

    finalStatus = 'VERIFIED';
    const [rec] = await db
      .insert(overtimeRecords)
      .values({
        organizationId: existing.organizationId,
        officeId: existing.officeId,
        departmentId: existing.departmentId,
        overtimeRequestId: existing.id,
        employeeId: existing.employeeId,
        dailyRecordId: daily?.id ?? null,
        workDate: existing.workDate,
        approvedHours: existing.requestedHours,
        actualAttendanceOtHours: recon.actualAttendanceOtHours.toFixed(2),
        verifiedHours: recon.verifiedHours.toFixed(2),
        rateCategory: existing.rateCategory,
        rateMultiplier: existing.rateMultiplier,
        verifiedByUserId: actor.id,
        verifiedAt: new Date(),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'VERIFIED',
      })
      .returning();
    verifiedRecord = rec;
  }

  const [updated] = await db
    .update(overtimeRequests)
    .set({
      status: finalStatus,
      decisionByUserId: actor.id,
      decisionReason: reason,
      decidedAt: new Date(),
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: sql`${overtimeRequests.version} + 1`,
    })
    .where(eq(overtimeRequests.id, id))
    .returning();

  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, finalStatus, actor.id);

  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_OVERTIME',
    action: `OT_${finalStatus}`,
    entityType: 'overtime_requests',
    entityId: updated.id,
    summaryLo: `${finalStatus} ຄຳຂໍ OT ${updated.requestCode}`,
    summaryEn: `${finalStatus} overtime request ${updated.requestCode}`,
  });

  return { request: updated, overtimeRecord: verifiedRecord };
}

export async function listOvertimeRecords(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(overtimeRecords)
    .where(eq(overtimeRecords.organizationId, org.id))
    .orderBy(desc(overtimeRecords.workDate));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

// ============================================================================
// 4. PAYROLL ENGINE, SALARY STRUCTURES, 7-STATE WORKFLOW & PAYSLIPS
// ============================================================================

export async function listSalaryStructures() {
  const org = await getPrimaryOrganization();
  const [structures, comps] = await Promise.all([
    db.select().from(salaryStructures).where(eq(salaryStructures.organizationId, org.id)).orderBy(desc(salaryStructures.effectiveFrom)),
    db.select().from(salaryComponents).where(eq(salaryComponents.organizationId, org.id)),
  ]);
  return structures.map((s) => ({
    ...s,
    components: comps.filter((c) => c.salaryStructureId === s.id),
  }));
}

export async function createSalaryStructure(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    effectiveFrom: string;
    baseSalaryLak: string;
    workingDaysPerMonth: number;
    workingHoursPerDay: number;
    ssoCapLak: string;
    ssoEmployeeRatePercent: number;
    ssoEmployerRatePercent: number;
    components: Array<{
      componentCode: string;
      nameLo: string;
      nameEn: string;
      componentType: 'ALLOWANCE' | 'BONUS' | 'DEDUCTION';
      amountLak: string;
      isTaxable: boolean;
      isSsoEligible: boolean;
    }>;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const created = await db.transaction(async (tx) => {
    await tx
      .update(salaryStructures)
      .set({ isCurrent: false, updatedBy: actor.id, updatedAt: new Date() })
      .where(and(eq(salaryStructures.employeeId, emp.id), eq(salaryStructures.isCurrent, true)));

    const [ss] = await tx
      .insert(salaryStructures)
      .values({
        organizationId: emp.organizationId,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        employeeId: emp.id,
        effectiveFrom: data.effectiveFrom,
        baseSalaryLak: formatCentsToDecimal(parseDecimalToCents(data.baseSalaryLak)),
        currency: 'LAK',
        payFrequency: 'MONTHLY',
        workingDaysPerMonth: data.workingDaysPerMonth || 22,
        workingHoursPerDay: (data.workingHoursPerDay || 8).toFixed(2),
        ssoCapLak: formatCentsToDecimal(parseDecimalToCents(data.ssoCapLak)),
        ssoEmployeeRatePercent: data.ssoEmployeeRatePercent.toFixed(2),
        ssoEmployerRatePercent: data.ssoEmployerRatePercent.toFixed(2),
        isCurrent: true,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    const insertedComps = [];
    for (const c of data.components) {
      const [comp] = await tx
        .insert(salaryComponents)
        .values({
          organizationId: emp.organizationId,
          officeId: emp.officeId,
          departmentId: emp.departmentId,
          salaryStructureId: ss.id,
          componentCode: c.componentCode.toUpperCase(),
          nameLo: c.nameLo,
          nameEn: c.nameEn,
          componentType: c.componentType,
          amountLak: formatCentsToDecimal(parseDecimalToCents(c.amountLak)),
          isTaxable: c.isTaxable,
          isSsoEligible: c.isSsoEligible,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        })
        .returning();
      insertedComps.push(comp);
    }

    return { ...ss, components: insertedComps };
  });

  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_PAYROLL',
    action: 'SALARY_STRUCTURE_CREATE',
    entityType: 'salary_structures',
    entityId: created.id,
    summaryLo: `ກຳນົດໂຄງສ້າງເງິນເດືອນໃໝ່ສຳລັບ ${emp.employeeCode} (ມີຜົນ ${created.effectiveFrom})`,
    summaryEn: `Configured salary structure for ${emp.employeeCode} effective ${created.effectiveFrom}`,
  });

  return created;
}

export async function listPayrollPeriods() {
  const org = await getPrimaryOrganization();
  return db
    .select()
    .from(payrollPeriods)
    .where(eq(payrollPeriods.organizationId, org.id))
    .orderBy(desc(payrollPeriods.periodCode));
}

export async function createPayrollPeriod(
  actor: HrmActorContext,
  data: { periodYear: number; periodMonth: number; startDate: string; endDate: string; cutoffDate: string; payDate: string },
) {
  const periodCheck = validatePayrollPeriodDates(data);
  if (!periodCheck.valid) {
    throw Object.assign(new Error(periodCheck.errors.join(' ')), { code: 'PAYROLL_POLICY_INVALID' });
  }
  const periodCode = `${data.periodYear}-${String(data.periodMonth).padStart(2, '0')}`;
  const [created] = await db
    .insert(payrollPeriods)
    .values({
      organizationId: actor.organizationId,
      periodCode,
      periodYear: data.periodYear,
      periodMonth: data.periodMonth,
      startDate: data.startDate,
      endDate: data.endDate,
      cutoffDate: data.cutoffDate,
      payDate: data.payDate,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'OPEN',
    })
    .returning();
  return created;
}

export async function listPayrollRuns() {
  const org = await getPrimaryOrganization();
  return db.select().from(payrollRuns).where(eq(payrollRuns.organizationId, org.id)).orderBy(desc(payrollRuns.createdAt));
}

export async function createAndCalculatePayrollRun(
  actor: HrmActorContext,
  data: { payrollPeriodId: string; idempotencyKey?: string; notes?: string },
) {
  const org = await getPrimaryOrganization();
  const policyCheck = validatePayrollPolicyConfig(org.taxConfigJson);
  if (!policyCheck.valid) {
    throw Object.assign(
      new Error(`Organization payroll/tax policy is invalid: ${policyCheck.errors.join(' ')}`),
      { code: 'PAYROLL_POLICY_INVALID' },
    );
  }

  const [period] = await db.select().from(payrollPeriods).where(eq(payrollPeriods.id, data.payrollPeriodId)).limit(1);
  if (!period) throw Object.assign(new Error('Payroll period not found'), { code: 'NOT_FOUND' });
  if (period.status === 'LOCKED' || period.status === 'CLOSED') {
    throw Object.assign(new Error(`Payroll period ${period.periodCode} is already ${period.status}.`), {
      code: 'PAYROLL_PERIOD_LOCKED',
      statusCode: 409,
    });
  }
  const periodDatesCheck = validatePayrollPeriodDates(period);
  if (!periodDatesCheck.valid) {
    throw Object.assign(new Error(periodDatesCheck.errors.join(' ')), { code: 'PAYROLL_POLICY_INVALID' });
  }

  const idempotencyKey = (data.idempotencyKey?.trim() || `${period.periodCode}-${crypto.randomUUID()}`).slice(0, 120);
  const [existingRun] = await db
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.idempotencyKey, idempotencyKey))
    .limit(1);
  if (existingRun) {
    return { run: existingRun, idempotentHit: true };
  }

  const [activeEmps, activeStructures, allComps, periodAtt, periodOts] = await Promise.all([
    db.select().from(employees).where(and(eq(employees.organizationId, org.id), eq(employees.status, 'ACTIVE'))),
    db.select().from(salaryStructures).where(and(eq(salaryStructures.organizationId, org.id), eq(salaryStructures.isCurrent, true))),
    db.select().from(salaryComponents).where(eq(salaryComponents.organizationId, org.id)),
    db
      .select()
      .from(attendanceDailyRecords)
      .where(
        and(
          eq(attendanceDailyRecords.organizationId, org.id),
          gte(attendanceDailyRecords.workDate, period.startDate),
          lte(attendanceDailyRecords.workDate, period.endDate),
        ),
      ),
    db
      .select()
      .from(overtimeRecords)
      .where(
        and(
          eq(overtimeRecords.organizationId, org.id),
          eq(overtimeRecords.status, 'VERIFIED'),
          gte(overtimeRecords.workDate, period.startDate),
          lte(overtimeRecords.workDate, period.endDate),
        ),
      ),
  ]);

  const runCode = shortCode(`PR-${period.periodCode.replace('-', '')}`);
  const pitBrackets = org.taxConfigJson?.pitBracketsLak ?? [];

  const computedList: Array<{ emp: typeof activeEmps[number]; slip: ReturnType<typeof calculateEmployeePayslip> }> = [];

  for (const emp of activeEmps) {
    const ss = activeStructures.find((s) => s.employeeId === emp.id);
    if (!ss) continue;

    const comps = allComps.filter((c) => c.salaryStructureId === ss.id);
    const empAtt = periodAtt.filter((a) => a.employeeId === emp.id);
    const absentDays = empAtt.filter((a) => a.attendanceState === 'ABSENT').length;
    const workedDays = empAtt.filter((a) => ['PRESENT', 'LATE', 'EARLY_LEAVE', 'BUSINESS_TRIP'].includes(a.attendanceState)).length || ss.workingDaysPerMonth;
    const empOts = periodOts.filter((o) => o.employeeId === emp.id);

    const slip = calculateEmployeePayslip({
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      baseSalaryLak: ss.baseSalaryLak,
      workingDaysPerMonth: ss.workingDaysPerMonth,
      workingHoursPerDay: ss.workingHoursPerDay,
      unpaidAbsenceDays: absentDays,
      workedDays,
      ssoCapLak: ss.ssoCapLak,
      ssoEmployeeRatePercent: ss.ssoEmployeeRatePercent,
      ssoEmployerRatePercent: ss.ssoEmployerRatePercent,
      components: comps.map((c) => ({
        componentCode: c.componentCode,
        nameLo: c.nameLo,
        nameEn: c.nameEn,
        componentType: c.componentType as 'ALLOWANCE' | 'BONUS' | 'DEDUCTION',
        amountLak: c.amountLak,
        isTaxable: c.isTaxable,
        isSsoEligible: c.isSsoEligible,
      })),
      verifiedOvertimes: empOts.map((o) => ({
        verifiedHours: o.verifiedHours,
        rateMultiplier: o.rateMultiplier,
        rateCategory: o.rateCategory,
      })),
      pitBracketsLak: pitBrackets,
    });

    computedList.push({ emp, slip });
  }

  const totals = aggregatePayrollRunTotals(
    runCode,
    period.periodCode,
    computedList.map((c) => c.slip),
  );

  const createdRun = await db.transaction(async (tx) => {
    // Prevent duplicate active payroll run for the same organization + period inside transaction
    const existingPeriodRuns = await tx
      .select({ id: payrollRuns.id, runCode: payrollRuns.runCode, status: payrollRuns.status })
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.organizationId, org.id),
          eq(payrollRuns.payrollPeriodId, period.id),
          inArray(payrollRuns.status, ['DRAFT', 'CALCULATED', 'HR_REVIEWED', 'FINANCE_REVIEWED', 'APPROVED', 'FINALIZED', 'PAID']),
        ),
      )
      .limit(1);

    if (existingPeriodRuns.length > 0) {
      throw Object.assign(
        new Error(
          `A payroll run (${existingPeriodRuns[0].runCode}, status=${existingPeriodRuns[0].status}) already exists for period ${period.periodCode}. Use auditable payroll adjustments for finalized runs.`,
        ),
        { code: 'PAYROLL_DUPLICATE_RUN', statusCode: 409 },
      );
    }

    const [run] = await tx
      .insert(payrollRuns)
      .values({
        organizationId: org.id,
        payrollPeriodId: period.id,
        runCode,
        idempotencyKey,
        employeeCount: totals.employeeCount,
        totalGrossLak: totals.totalGrossLak,
        totalDeductionsLak: totals.totalDeductionsLak,
        totalTaxLak: totals.totalTaxLak,
        totalSsoEmployeeLak: totals.totalSsoEmployeeLak,
        totalSsoEmployerLak: totals.totalSsoEmployerLak,
        totalNetLak: totals.totalNetLak,
        taxPolicySnapshotJson: {
          version: 'v3.1',
          capturedAt: new Date().toISOString(),
          ...(org.taxConfigJson as unknown as Record<string, unknown>),
        },
        createdByUserId: actor.id,
        financeJournalPayloadJson: totals.financeJournalPayload as unknown as Record<string, unknown>,
        notes: data.notes || '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'CALCULATED',
      })
      .returning();

    for (const { emp, slip } of computedList) {
      const [item] = await tx
        .insert(payrollItems)
        .values({
          organizationId: org.id,
          officeId: emp.officeId,
          departmentId: emp.departmentId,
          payrollRunId: run.id,
          employeeId: emp.id,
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
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'CALCULATED',
        })
        .returning();

      for (const det of slip.details) {
        await tx.insert(payrollItemDetails).values({
          organizationId: org.id,
          officeId: emp.officeId,
          departmentId: emp.departmentId,
          payrollItemId: item.id,
          lineCode: det.lineCode,
          labelLo: det.labelLo,
          labelEn: det.labelEn,
          lineType: det.lineType,
          amountLak: det.amountLak,
          formulaNotes: det.formulaNotes,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'RECORDED',
        });
      }
    }

    return run;
  });

  await writeAuditLog({
    organizationId: org.id,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_PAYROLL',
    action: 'PAYROLL_RUN_CALCULATED',
    entityType: 'payroll_runs',
    entityId: createdRun.id,
    summaryLo: `ຄຳນວນງວດເງິນເດືອນ ${createdRun.runCode} (${createdRun.employeeCount} ຄົນ, ຍອດສຸດທິ ${createdRun.totalNetLak} LAK)`,
    summaryEn: `Calculated payroll run ${createdRun.runCode} (${createdRun.employeeCount} employees, Net ${createdRun.totalNetLak} LAK)`,
  });

  return { run: createdRun, idempotentHit: false };
}

export async function transitionPayrollRunStatus(
  actor: HrmActorContext,
  runId: string,
  targetStatus: PayrollRunStatus,
  notes?: string,
) {
  const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId)).limit(1);
  if (!run) throw Object.assign(new Error('Payroll run not found'), { code: 'NOT_FOUND' });

  const authz = evaluatePayrollTransitionAuthorization({
    actor,
    currentStatus: run.status as PayrollRunStatus,
    targetStatus,
    runActors: {
      createdByUserId: run.createdByUserId,
      hrReviewedByUserId: run.hrReviewedByUserId,
      financeReviewedByUserId: run.financeReviewedByUserId,
      approvedByUserId: run.approvedByUserId,
    },
  });

  if (!authz.allowed) {
    throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
  }

  if (targetStatus === 'FINALIZED') {
    const snapCheck = validatePayrollPolicyConfig(
      run.taxPolicySnapshotJson as Parameters<typeof validatePayrollPolicyConfig>[0],
    );
    if (!snapCheck.valid) {
      throw Object.assign(
        new Error(`Cannot finalize payroll run without a valid versioned tax policy snapshot: ${snapCheck.errors.join(' ')}`),
        { code: 'PAYROLL_POLICY_INVALID' },
      );
    }
  }

  const now = new Date();
  const patch: Record<string, unknown> = {
    status: targetStatus,
    updatedBy: actor.id,
    updatedAt: now,
    notes: notes ? `${run.notes ? `${run.notes}\n` : ''}[${targetStatus}] ${notes}` : run.notes,
  };
  if (targetStatus === 'HR_REVIEWED') {
    patch.hrReviewedByUserId = actor.id;
    patch.hrReviewedAt = now;
  } else if (targetStatus === 'FINANCE_REVIEWED') {
    patch.financeReviewedByUserId = actor.id;
    patch.financeReviewedAt = now;
  } else if (targetStatus === 'APPROVED') {
    patch.approvedByUserId = actor.id;
    patch.approvedAt = now;
  } else if (targetStatus === 'FINALIZED') {
    patch.finalizedByUserId = actor.id;
    patch.finalizedAt = now;
  } else if (targetStatus === 'PAID') {
    patch.paidByUserId = actor.id;
    patch.paidAt = now;
  }

  const [updated] = await db
    .update(payrollRuns)
    .set({ ...patch, version: sql`${payrollRuns.version} + 1` })
    .where(and(eq(payrollRuns.id, runId), eq(payrollRuns.version, run.version)))
    .returning();

  if (!updated) {
    throw Object.assign(new Error('Concurrent payroll update conflict. Reload and retry.'), { code: 'WORKFLOW_VERSION_CONFLICT' });
  }

  if (targetStatus === 'FINALIZED' || targetStatus === 'PAID') {
    await Promise.all([
      db
        .update(payrollItems)
        .set({ status: targetStatus, updatedBy: actor.id, updatedAt: now })
        .where(eq(payrollItems.payrollRunId, runId)),
      db
        .update(payrollPeriods)
        .set({
          status: targetStatus === 'PAID' ? 'CLOSED' : 'LOCKED',
          updatedBy: actor.id,
          updatedAt: now,
        })
        .where(eq(payrollPeriods.id, updated.payrollPeriodId)),
    ]);
  }

  await writeAuditLog({
    organizationId: updated.organizationId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_PAYROLL',
    action: `PAYROLL_${targetStatus}`,
    entityType: 'payroll_runs',
    entityId: updated.id,
    summaryLo: `ປ່ຽນສະຖານະງວດເງິນເດືອນ ${updated.runCode} → ${targetStatus}`,
    summaryEn: `Transitioned payroll run ${updated.runCode} from ${run.status} to ${targetStatus}`,
  });

  return updated;
}

export async function listPayslipsForActor(actor: HrmActorContext, payrollRunId?: string) {
  const org = await getPrimaryOrganization();
  const rows = payrollRunId
    ? await db
        .select()
        .from(payrollItems)
        .where(and(eq(payrollItems.organizationId, org.id), eq(payrollItems.payrollRunId, payrollRunId)))
        .orderBy(payrollItems.payslipNo)
    : await db
        .select()
        .from(payrollItems)
        .where(eq(payrollItems.organizationId, org.id))
        .orderBy(desc(payrollItems.createdAt))
        .limit(200);

  return rows.filter((item) =>
    canViewPayslipForRunStatus(
      actor,
      {
        employeeId: item.employeeId,
        organizationId: item.organizationId,
        officeId: item.officeId,
        departmentId: item.departmentId,
      },
      item.status,
    ).allowed,
  );
}

export async function getPayslipDetails(actor: HrmActorContext, payrollItemId: string) {
  const [item] = await db.select().from(payrollItems).where(eq(payrollItems.id, payrollItemId)).limit(1);
  if (!item) return null;

  const authz = canViewPayslipForRunStatus(
    actor,
    {
      employeeId: item.employeeId,
      organizationId: item.organizationId,
      officeId: item.officeId,
      departmentId: item.departmentId,
    },
    item.status,
  );
  if (!authz.allowed) {
    throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
  }

  const details = await db
    .select()
    .from(payrollItemDetails)
    .where(eq(payrollItemDetails.payrollItemId, item.id));
  return { item, details };
}

export async function createPayrollAdjustment(
  actor: HrmActorContext,
  runId: string,
  data: {
    employeeId: string;
    payrollItemId?: string | null;
    adjustmentType: 'RETRO_EARNING' | 'RETRO_DEDUCTION' | 'TAX_CORRECTION' | 'BONUS_CORRECTION';
    deltaAmountLak: string;
    reason: string;
  },
) {
  const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId)).limit(1);
  if (!run) throw Object.assign(new Error('Payroll run not found'), { code: 'NOT_FOUND' });
  if (!isPayrollRunImmutable(run.status as PayrollRunStatus)) {
    throw Object.assign(new Error('Adjustments are recorded for FINALIZED or PAID payroll runs only.'), { code: 'INVALID_STATE' });
  }

  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const [created] = await db
    .insert(payrollAdjustments)
    .values({
      organizationId: run.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      payrollRunId: run.id,
      payrollItemId: data.payrollItemId ?? null,
      employeeId: emp.id,
      adjustmentType: data.adjustmentType,
      deltaAmountLak: formatCentsToDecimal(parseDecimalToCents(data.deltaAmountLak)),
      reason: data.reason,
      approvedByUserId: actor.id,
      approvedAt: new Date(),
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'RECORDED',
    })
    .returning();

  await writeAuditLog({
    organizationId: run.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_PAYROLL',
    action: 'PAYROLL_ADJUSTMENT_CREATE',
    entityType: 'payroll_adjustments',
    entityId: created.id,
    summaryLo: `ບັນທຶກລາຍການປັບປຸງເງິນເດືອນຍ້ອນຫຼັງ ${created.adjustmentType} (${created.deltaAmountLak} LAK)`,
    summaryEn: `Recorded auditable payroll adjustment ${created.adjustmentType} (${created.deltaAmountLak} LAK) against immutable run ${run.runCode}`,
  });

  return created;
}

export async function listPayrollAdjustments(payrollRunId?: string) {
  const org = await getPrimaryOrganization();
  return payrollRunId
    ? db
        .select()
        .from(payrollAdjustments)
        .where(and(eq(payrollAdjustments.organizationId, org.id), eq(payrollAdjustments.payrollRunId, payrollRunId)))
        .orderBy(desc(payrollAdjustments.createdAt))
    : db
        .select()
        .from(payrollAdjustments)
        .where(eq(payrollAdjustments.organizationId, org.id))
        .orderBy(desc(payrollAdjustments.createdAt));
}

// ============================================================================
// 5. PERFORMANCE, TRAINING, WELFARE & BUSINESS TRIPS
// ============================================================================

export async function listPerformanceCycles() {
  const org = await getPrimaryOrganization();
  return db.select().from(performanceCycles).where(eq(performanceCycles.organizationId, org.id)).orderBy(desc(performanceCycles.cycleYear));
}

export async function createPerformanceCycle(
  actor: HrmActorContext,
  data: { cycleCode: string; nameLo: string; nameEn: string; cycleYear: number; startDate: string; endDate: string },
) {
  const [created] = await db
    .insert(performanceCycles)
    .values({
      organizationId: actor.organizationId,
      cycleCode: data.cycleCode.toUpperCase(),
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      cycleYear: data.cycleYear,
      startDate: data.startDate,
      endDate: data.endDate,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'OPEN',
    })
    .returning();
  return created;
}

export async function listPerformanceEvaluations(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(performanceEvaluations)
    .where(eq(performanceEvaluations.organizationId, org.id))
    .orderBy(desc(performanceEvaluations.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function createPerformanceEvaluation(
  actor: HrmActorContext,
  data: {
    cycleId: string;
    employeeId: string;
    kpiGoalsJson: Array<{ title: string; weightPercent: number; selfScore: number; managerScore: number }>;
    selfAssessmentNotes: string;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }

  const totalWeight = data.kpiGoalsJson.reduce((s, g) => s + g.weightPercent, 0) || 100;
  const selfScore = data.kpiGoalsJson.reduce((s, g) => s + (g.selfScore * g.weightPercent) / totalWeight, 0);

  const [created] = await db
    .insert(performanceEvaluations)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      cycleId: data.cycleId,
      employeeId: emp.id,
      evaluatorUserId: actor.id,
      kpiGoalsJson: data.kpiGoalsJson,
      selfScore: selfScore.toFixed(2),
      selfAssessmentNotes: data.selfAssessmentNotes,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SUPERVISOR_REVIEW',
    })
    .returning();
  return created;
}

export async function updatePerformanceEvaluation(
  actor: HrmActorContext,
  id: string,
  data: {
    supervisorScore?: number;
    finalScore?: number;
    ratingBand?: string;
    supervisorComments?: string;
    hrReviewComments?: string;
    status?: string;
  },
) {
  const [existing] = await db.select().from(performanceEvaluations).where(eq(performanceEvaluations.id, id)).limit(1);
  if (!existing) return null;

  const readAuthz = canReadHrmOperationalRecord(actor, existing);
  if (!readAuthz.allowed || actor.roleCode === 'SUPER_ADMIN' || actor.roleCode === 'INTERNAL_AUDITOR') {
    throw Object.assign(new Error('Not authorized to update this performance evaluation.'), {
      code: 'DENY_EVALUATION_UPDATE',
      statusCode: 403,
    });
  }
  const isSelf = actor.linkedEmployeeId && actor.linkedEmployeeId === existing.employeeId;
  if (isSelf && data.status !== 'ACKNOWLEDGED') {
    throw Object.assign(new Error('Employees may only acknowledge their own completed performance evaluation.'), {
      code: 'DENY_SOD_SELF_EVALUATION_SCORE',
      statusCode: 403,
    });
  }

  const [updated] = await db
    .update(performanceEvaluations)
    .set({
      supervisorScore: data.supervisorScore !== undefined ? data.supervisorScore.toFixed(2) : existing.supervisorScore,
      finalScore: data.finalScore !== undefined ? data.finalScore.toFixed(2) : existing.finalScore,
      ratingBand: data.ratingBand ?? existing.ratingBand,
      supervisorComments: data.supervisorComments ?? existing.supervisorComments,
      hrReviewComments: data.hrReviewComments ?? existing.hrReviewComments,
      acknowledgedAt: data.status === 'ACKNOWLEDGED' ? new Date() : existing.acknowledgedAt,
      status: data.status ?? existing.status,
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: sql`${performanceEvaluations.version} + 1`,
    })
    .where(eq(performanceEvaluations.id, id))
    .returning();
  return updated;
}

export async function listTrainingPrograms() {
  const org = await getPrimaryOrganization();
  return db.select().from(trainingPrograms).where(eq(trainingPrograms.organizationId, org.id)).orderBy(desc(trainingPrograms.startDate));
}

export async function createTrainingProgram(
  actor: HrmActorContext,
  data: {
    titleLo: string;
    titleEn: string;
    provider: string;
    category: string;
    startDate: string;
    endDate: string;
    durationHours: number;
    costPerSeatLak: string;
    location: string;
  },
) {
  const [created] = await db
    .insert(trainingPrograms)
    .values({
      organizationId: actor.organizationId,
      programCode: shortCode('TRN'),
      titleLo: data.titleLo,
      titleEn: data.titleEn,
      provider: data.provider,
      category: data.category,
      startDate: data.startDate,
      endDate: data.endDate,
      durationHours: data.durationHours.toFixed(2),
      costPerSeatLak: formatCentsToDecimal(parseDecimalToCents(data.costPerSeatLak)),
      location: data.location,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SCHEDULED',
    })
    .returning();
  return created;
}

export async function listTrainingRecords(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(trainingRecords)
    .where(eq(trainingRecords.organizationId, org.id))
    .orderBy(desc(trainingRecords.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function createTrainingRecord(
  actor: HrmActorContext,
  data: {
    programId: string;
    employeeId: string;
    completionStatus: string;
    scorePercent?: number | null;
    certificateNo: string;
    completedDate?: string | null;
    expiryDate?: string | null;
    costLak: string;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const [created] = await db
    .insert(trainingRecords)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      programId: data.programId,
      employeeId: emp.id,
      completionStatus: data.completionStatus,
      scorePercent: data.scorePercent !== null && data.scorePercent !== undefined ? data.scorePercent.toFixed(2) : null,
      certificateNo: data.certificateNo,
      completedDate: data.completedDate ?? null,
      expiryDate: data.expiryDate ?? null,
      costLak: formatCentsToDecimal(parseDecimalToCents(data.costLak)),
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listWelfareRequests(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(welfareRequests)
    .where(eq(welfareRequests.organizationId, org.id))
    .orderBy(desc(welfareRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function getWelfareRequestById(id: string) {
  const [row] = await db.select().from(welfareRequests).where(eq(welfareRequests.id, id)).limit(1);
  return row ?? null;
}

export async function createWelfareRequest(
  actor: HrmActorContext,
  data: { employeeId: string; benefitType: string; amountLak: string; requestDate: string; description: string },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }

  const requestCode = shortCode('WLF');
  const amountLak = formatCentsToDecimal(parseDecimalToCents(data.amountLak));
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: 'HRM_WELFARE',
    titleLo: `ຄຳຂໍສະຫວັດດີການ ${requestCode} (${data.benefitType})`,
    titleEn: `Welfare Request ${requestCode} (${data.benefitType})`,
    amountLak,
    metadataJson: { sourceModule: 'HRM_WELFARE', employeeId: emp.id, benefitType: data.benefitType },
  });

  const [created] = await db
    .insert(welfareRequests)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      requestCode,
      employeeId: emp.id,
      requesterUserId: actor.id,
      workflowRequestId,
      benefitType: data.benefitType,
      amountLak,
      requestDate: data.requestDate,
      description: data.description,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SUBMITTED',
    })
    .returning();
  return created;
}

export async function decideWelfareRequest(actor: HrmActorContext, id: string, status: 'APPROVED' | 'REJECTED' | 'DISBURSED', reason: string) {
  const [updated] = await db
    .update(welfareRequests)
    .set({
      status,
      decisionByUserId: actor.id,
      decisionReason: reason,
      decidedAt: new Date(),
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: sql`${welfareRequests.version} + 1`,
    })
    .where(eq(welfareRequests.id, id))
    .returning();
  if (!updated) return null;

  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, status, actor.id);

  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_WELFARE',
    action: `WELFARE_${status}`,
    entityType: 'welfare_requests',
    entityId: updated.id,
    summaryLo: `${status} ຄຳຂໍສະຫວັດດີການ ${updated.requestCode} (${updated.amountLak} LAK)`,
    summaryEn: `${status} welfare request ${updated.requestCode} (${updated.amountLak} LAK)`,
  });
  return updated;
}

export async function listBusinessTripRequests(actor: HrmActorContext) {
  const org = await getPrimaryOrganization();
  const rows = await db
    .select()
    .from(businessTripRequests)
    .where(eq(businessTripRequests.organizationId, org.id))
    .orderBy(desc(businessTripRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}

export async function getBusinessTripRequestById(id: string) {
  const [row] = await db.select().from(businessTripRequests).where(eq(businessTripRequests.id, id)).limit(1);
  return row ?? null;
}

export async function createBusinessTripRequest(
  actor: HrmActorContext,
  data: {
    employeeId: string;
    destination: string;
    purpose: string;
    departureDate: string;
    returnDate: string;
    estimatedExpenseLak: string;
    perDiemLak: string;
    transportMode: string;
  },
) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND' });

  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }

  const requestCode = shortCode('BTR');
  const estimatedExpenseLak = formatCentsToDecimal(parseDecimalToCents(data.estimatedExpenseLak));
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: 'HRM_BUSINESS_TRIP',
    titleLo: `ການເດີນທາງວຽກ ${requestCode} (${data.destination})`,
    titleEn: `Business Trip ${requestCode} (${data.destination})`,
    amountLak: estimatedExpenseLak,
    metadataJson: { sourceModule: 'HRM_TRIPS', employeeId: emp.id, destination: data.destination, departureDate: data.departureDate, returnDate: data.returnDate },
  });

  const [created] = await db
    .insert(businessTripRequests)
    .values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      requestCode,
      employeeId: emp.id,
      requesterUserId: actor.id,
      workflowRequestId,
      destination: data.destination,
      purpose: data.purpose,
      departureDate: data.departureDate,
      returnDate: data.returnDate,
      estimatedExpenseLak,
      perDiemLak: formatCentsToDecimal(parseDecimalToCents(data.perDiemLak)),
      transportMode: data.transportMode,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SUBMITTED',
    })
    .returning();
  return created;
}

export async function decideBusinessTripRequest(
  actor: HrmActorContext,
  id: string,
  status: 'APPROVED' | 'REJECTED' | 'COMPLETED',
  reason: string,
  actualExpenseLak?: string,
) {
  const [updated] = await db
    .update(businessTripRequests)
    .set({
      status,
      decisionByUserId: actor.id,
      decisionReason: reason,
      decidedAt: new Date(),
      ...(actualExpenseLak !== undefined
        ? { actualExpenseLak: formatCentsToDecimal(parseDecimalToCents(actualExpenseLak)) }
        : {}),
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: sql`${businessTripRequests.version} + 1`,
    })
    .where(eq(businessTripRequests.id, id))
    .returning();
  if (!updated) return null;

  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, status, actor.id);

  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'HRM_TRIPS',
    action: `TRIP_${status}`,
    entityType: 'business_trip_requests',
    entityId: updated.id,
    summaryLo: `${status} ການເດີນທາງວຽກ ${updated.requestCode} (${updated.destination})`,
    summaryEn: `${status} business trip ${updated.requestCode} (${updated.destination})`,
  });
  return updated;
}

// ============================================================================
// 6. ALL 14 ENTERPRISE HRM & PAYROLL REPORTS (RBAC/ABAC SCOPED)
// ============================================================================

export async function generateHrmReport(
  actor: HrmActorContext,
  reportCode: HrmReportCode,
  rawFilters: {
    officeId?: string | null;
    departmentId?: string | null;
    employeeId?: string | null;
    status?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    periodId?: string | null;
  },
  isExport = false,
): Promise<HrmReportResponse> {
  const scopeDecision = resolveScopedReportFilters(actor, reportCode, isExport, rawFilters);
  if (!scopeDecision.allowed) {
    throw Object.assign(new Error(scopeDecision.reason), { code: scopeDecision.code, statusCode: 403 });
  }
  const filters = scopeDecision.effectiveFilters;

  const org = await getPrimaryOrganization();
  if (isExport) {
    await writeAuditLog({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HRM_REPORTS',
      action: 'HRM_REPORT_EXPORT',
      entityType: 'hrm_reports',
      entityId: reportCode,
      summaryLo: `ສົ່ງອອກລາຍງານ HRM ${reportCode}`,
      summaryEn: `Exported HRM report ${reportCode} with server-enforced scope filters`,
      metadataJson: { reportCode, filters },
    });
  }

  const [allOffices, allDepts, allEmps] = await Promise.all([
    db.select().from(offices).where(eq(offices.organizationId, org.id)),
    db.select().from(departments).where(eq(departments.organizationId, org.id)),
    db.select().from(employees).where(eq(employees.organizationId, org.id)),
  ]);

  const officeMap = new Map(allOffices.map((o) => [o.id, o]));
  const deptMap = new Map(allDepts.map((d) => [d.id, d]));
  const empMap = new Map(allEmps.map((e) => [e.id, e]));

  const matchScope = (r: { organizationId: string; officeId: string; departmentId: string; employeeId?: string }) => {
    if (!canReadHrmOperationalRecord(actor, r).allowed) return false;
    if (filters.officeId && r.officeId !== filters.officeId) return false;
    if (filters.departmentId && r.departmentId !== filters.departmentId) return false;
    if (filters.employeeId && r.employeeId && r.employeeId !== filters.employeeId) return false;
    return true;
  };

  const generatedAt = new Date().toISOString();
  const filtersApplied: Record<string, string | null> = {
    officeId: filters.officeId ?? null,
    departmentId: filters.departmentId ?? null,
    employeeId: filters.employeeId ?? null,
    status: filters.status ?? null,
    dateFrom: filters.dateFrom ?? null,
    dateTo: filters.dateTo ?? null,
    periodId: filters.periodId ?? null,
  };

  switch (reportCode) {
    case 'EMPLOYEE_DIRECTORY': {
      const rows = allEmps
        .filter((e) => matchScope({ organizationId: e.organizationId, officeId: e.officeId, departmentId: e.departmentId, employeeId: e.id }))
        .filter((e) => !filters.status || e.status === filters.status)
        .map((e) => ({
          employeeCode: e.employeeCode,
          fullNameLo: e.fullNameLo,
          fullNameEn: e.fullNameEn,
          office: officeMap.get(e.officeId)?.code ?? '—',
          department: deptMap.get(e.departmentId)?.code ?? '—',
          positionLo: e.positionLo,
          employmentType: e.employmentType,
          hireDate: e.hireDate,
          status: e.status,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານທະບຽນພະນັກງານທັງໝົດ',
        titleEn: 'Employee Directory Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'fullNameLo', labelLo: 'ຊື່-ນາມສະກຸນ (ລາວ)', labelEn: 'Full Name (Lao)' },
          { key: 'fullNameEn', labelLo: 'ຊື່-ນາມສະກຸນ (EN)', labelEn: 'Full Name (EN)' },
          { key: 'office', labelLo: 'ສຳນັກງານ', labelEn: 'Office' },
          { key: 'department', labelLo: 'ພະແນກ', labelEn: 'Department' },
          { key: 'positionLo', labelLo: 'ຕຳແໜ່ງ', labelEn: 'Position' },
          { key: 'employmentType', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'hireDate', labelLo: 'ວັນເລີ່ມວຽກ', labelEn: 'Hire Date' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
        totals: { totalEmployees: rows.length },
      };
    }

    case 'HEADCOUNT_DEPT_OFFICE': {
      const scoped = allEmps.filter((e) =>
        matchScope({ organizationId: e.organizationId, officeId: e.officeId, departmentId: e.departmentId, employeeId: e.id }),
      );
      const visibleDepts = filters.departmentId ? allDepts.filter((d) => d.id === filters.departmentId) : allDepts;
      const rows = visibleDepts.map((d) => {
        const dEmps = scoped.filter((e) => e.departmentId === d.id);
        const vteCount = dEmps.filter((e) => officeMap.get(e.officeId)?.code === 'VTE-HQ').length;
        const hsaCount = dEmps.filter((e) => officeMap.get(e.officeId)?.code === 'HSA-OFFICE').length;
        return {
          departmentCode: d.code,
          departmentNameLo: d.nameLo,
          plannedTarget: d.headcountTarget,
          activeTotal: dEmps.length,
          vteHq: vteCount,
          hsaOffice: hsaCount,
          vacancyGap: Math.max(0, d.headcountTarget - dEmps.length),
        };
      });
      return {
        reportCode,
        titleLo: 'ລາຍງານອັດຕາກຳລັງພົນຕາມພະແນກ ແລະ ສຳນັກງານ',
        titleEn: 'Headcount by Department & Office Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'departmentCode', labelLo: 'ລະຫັດພະແນກ', labelEn: 'Dept Code' },
          { key: 'departmentNameLo', labelLo: 'ຊື່ພະແນກ', labelEn: 'Department' },
          { key: 'plannedTarget', labelLo: 'ແຜນກຳລັງພົນ', labelEn: 'Planned Target' },
          { key: 'activeTotal', labelLo: 'ພະນັກງານປັດຈຸບັນ', labelEn: 'Active Total' },
          { key: 'vteHq', labelLo: 'VTE-HQ', labelEn: 'VTE-HQ' },
          { key: 'hsaOffice', labelLo: 'HSA-OFFICE', labelEn: 'HSA-OFFICE' },
          { key: 'vacancyGap', labelLo: 'ຕຳແໜ່ງຫວ່າງ', labelEn: 'Vacancy Gap' },
        ],
        rows,
        totals: { plannedWorkforce: visibleDepts.reduce((s, d) => s + d.headcountTarget, 0), totalActive: scoped.length },
      };
    }

    case 'CONTRACT_EXPIRATION': {
      const contracts = await db.select().from(employmentContracts).where(eq(employmentContracts.organizationId, org.id));
      const rows = contracts
        .filter((c) => matchScope(c))
        .filter((c) => !filters.status || c.status === filters.status)
        .map((c) => ({
          contractNo: c.contractNo,
          employeeCode: empMap.get(c.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(c.employeeId)?.fullNameLo ?? '—',
          department: deptMap.get(c.departmentId)?.code ?? '—',
          contractType: c.contractType,
          startDate: c.startDate,
          endDate: c.endDate ?? 'PERMANENT',
          status: c.status,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານສັນຍາຈ້າງງານ ແລະ ການໝົດອາຍຸ',
        titleEn: 'Contract Expiration Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'contractNo', labelLo: 'ເລກສັນຍາ', labelEn: 'Contract No' },
          { key: 'employeeCode', labelLo: 'ລະຫັດພະນັກງານ', labelEn: 'Emp Code' },
          { key: 'employeeName', labelLo: 'ຊື່ພະນັກງານ', labelEn: 'Employee' },
          { key: 'department', labelLo: 'ພະແນກ', labelEn: 'Dept' },
          { key: 'contractType', labelLo: 'ປະເພດສັນຍາ', labelEn: 'Type' },
          { key: 'startDate', labelLo: 'ວັນເລີ່ມ', labelEn: 'Start' },
          { key: 'endDate', labelLo: 'ວັນໝົດອາຍຸ', labelEn: 'End Date' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
        totals: { totalContracts: rows.length },
      };
    }

    case 'DAILY_ATTENDANCE':
    case 'LATE_ABSENCE_REPORT': {
      const att = await db
        .select()
        .from(attendanceDailyRecords)
        .where(eq(attendanceDailyRecords.organizationId, org.id))
        .orderBy(desc(attendanceDailyRecords.workDate))
        .limit(500);
      const filtered = att.filter((a) => {
        if (!matchScope(a)) return false;
        if (filters.dateFrom && a.workDate < filters.dateFrom) return false;
        if (filters.dateTo && a.workDate > filters.dateTo) return false;
        if (reportCode === 'LATE_ABSENCE_REPORT' && !['LATE', 'ABSENT', 'EARLY_LEAVE', 'MISSING_CHECKOUT'].includes(a.attendanceState)) {
          return false;
        }
        return true;
      });
      const rows = filtered.map((a) => ({
        workDate: a.workDate,
        employeeCode: empMap.get(a.employeeId)?.employeeCode ?? '—',
        employeeName: empMap.get(a.employeeId)?.fullNameLo ?? '—',
        office: officeMap.get(a.officeId)?.code ?? '—',
        department: deptMap.get(a.departmentId)?.code ?? '—',
        checkIn: a.firstCheckInAt ? toVientianeParts(a.firstCheckInAt).time : '—',
        checkOut: a.lastCheckOutAt ? toVientianeParts(a.lastCheckOutAt).time : '—',
        workedMinutes: a.workedMinutes,
        lateMinutes: a.lateMinutes,
        attendanceState: a.attendanceState,
      }));
      return {
        reportCode,
        titleLo: reportCode === 'LATE_ABSENCE_REPORT' ? 'ລາຍງານມາຊ້າ ແລະ ຂາດວຽກ' : 'ລາຍງານລົງເວລາປະຈຳວັນ',
        titleEn: reportCode === 'LATE_ABSENCE_REPORT' ? 'Late & Absence Report' : 'Daily Attendance Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'workDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'office', labelLo: 'ສຳນັກງານ', labelEn: 'Office' },
          { key: 'department', labelLo: 'ພະແນກ', labelEn: 'Dept' },
          { key: 'checkIn', labelLo: 'ເຂົ້າ', labelEn: 'In' },
          { key: 'checkOut', labelLo: 'ອອກ', labelEn: 'Out' },
          { key: 'workedMinutes', labelLo: 'ນາທີເຮັດວຽກ', labelEn: 'Worked Min' },
          { key: 'lateMinutes', labelLo: 'ຊ້າ (ນາທີ)', labelEn: 'Late Min' },
          { key: 'attendanceState', labelLo: 'ສະຖານະ', labelEn: 'State' },
        ],
        rows,
        totals: { totalRecords: rows.length },
      };
    }

    case 'MONTHLY_ATTENDANCE_SUMMARY': {
      const att = await db.select().from(attendanceDailyRecords).where(eq(attendanceDailyRecords.organizationId, org.id));
      const scoped = att.filter((a) => {
        if (!matchScope(a)) return false;
        if (filters.dateFrom && a.workDate < filters.dateFrom) return false;
        if (filters.dateTo && a.workDate > filters.dateTo) return false;
        return true;
      });
      const byEmp = new Map<string, { present: number; late: number; absent: number; leave: number; otMin: number }>();
      for (const a of scoped) {
        const cur = byEmp.get(a.employeeId) ?? { present: 0, late: 0, absent: 0, leave: 0, otMin: 0 };
        if (a.attendanceState === 'PRESENT') cur.present += 1;
        else if (a.attendanceState === 'LATE') cur.late += 1;
        else if (a.attendanceState === 'ABSENT') cur.absent += 1;
        else if (a.attendanceState === 'ON_LEAVE') cur.leave += 1;
        cur.otMin += a.overtimeMinutes;
        byEmp.set(a.employeeId, cur);
      }
      const rows = Array.from(byEmp.entries()).map(([empId, stats]) => ({
        employeeCode: empMap.get(empId)?.employeeCode ?? '—',
        employeeName: empMap.get(empId)?.fullNameLo ?? '—',
        department: deptMap.get(empMap.get(empId)?.departmentId ?? '')?.code ?? '—',
        presentDays: stats.present,
        lateDays: stats.late,
        absentDays: stats.absent,
        leaveDays: stats.leave,
        otHours: (stats.otMin / 60).toFixed(2),
      }));
      return {
        reportCode,
        titleLo: 'ລາຍງານສະຫຼຸບລົງເວລາປະຈຳເດືອນ',
        titleEn: 'Monthly Attendance Summary Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'department', labelLo: 'ພະແນກ', labelEn: 'Dept' },
          { key: 'presentDays', labelLo: 'ມາປົກກະຕິ', labelEn: 'Present' },
          { key: 'lateDays', labelLo: 'ມາຊ້າ', labelEn: 'Late' },
          { key: 'absentDays', labelLo: 'ຂາດ', labelEn: 'Absent' },
          { key: 'leaveDays', labelLo: 'ລາພັກ', labelEn: 'Leave' },
          { key: 'otHours', labelLo: 'ຊົ່ວໂມງ OT', labelEn: 'OT Hrs' },
        ],
        rows,
      };
    }

    case 'LEAVE_BALANCE_REPORT': {
      const [balances, types] = await Promise.all([
        db.select().from(leaveBalances).where(eq(leaveBalances.organizationId, org.id)),
        db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
      ]);
      const typeMap = new Map(types.map((t) => [t.id, t]));
      const rows = balances
        .filter((b) => matchScope(b))
        .map((b) => ({
          employeeCode: empMap.get(b.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(b.employeeId)?.fullNameLo ?? '—',
          leaveType: typeMap.get(b.leaveTypeId)?.nameLo ?? '—',
          leaveYear: b.leaveYear,
          entitledDays: b.entitledDays,
          usedDays: b.usedDays,
          pendingDays: b.pendingDays,
          remainingDays: b.remainingDays,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານຍອດວັນລາພັກຄົງເຫຼືອ',
        titleEn: 'Leave Balance Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'leaveType', labelLo: 'ປະເພດລາພັກ', labelEn: 'Leave Type' },
          { key: 'leaveYear', labelLo: 'ປີ', labelEn: 'Year' },
          { key: 'entitledDays', labelLo: 'ສິດທິ', labelEn: 'Entitled' },
          { key: 'usedDays', labelLo: 'ໃຊ້ແລ້ວ', labelEn: 'Used' },
          { key: 'pendingDays', labelLo: 'ລໍຖ້າ', labelEn: 'Pending' },
          { key: 'remainingDays', labelLo: 'ຄົງເຫຼືອ', labelEn: 'Remaining' },
        ],
        rows,
      };
    }

    case 'LEAVE_USAGE_REPORT': {
      const [reqs, types] = await Promise.all([
        db.select().from(leaveRequests).where(eq(leaveRequests.organizationId, org.id)).orderBy(desc(leaveRequests.startDate)),
        db.select().from(leaveTypes).where(eq(leaveTypes.organizationId, org.id)),
      ]);
      const typeMap = new Map(types.map((t) => [t.id, t]));
      const rows = reqs
        .filter((r) => matchScope(r))
        .filter((r) => (!filters.status || r.status === filters.status) && (!filters.dateFrom || r.startDate >= filters.dateFrom))
        .map((r) => ({
          requestCode: r.requestCode,
          employeeCode: empMap.get(r.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(r.employeeId)?.fullNameLo ?? '—',
          leaveType: typeMap.get(r.leaveTypeId)?.nameLo ?? '—',
          startDate: r.startDate,
          endDate: r.endDate,
          totalDays: r.totalDays,
          status: r.status,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານການໃຊ້ສິດລາພັກ',
        titleEn: 'Leave Usage Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'requestCode', labelLo: 'ເລກຄຳຂໍ', labelEn: 'Request' },
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'leaveType', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'startDate', labelLo: 'ເລີ່ມ', labelEn: 'Start' },
          { key: 'endDate', labelLo: 'ສິ້ນສຸດ', labelEn: 'End' },
          { key: 'totalDays', labelLo: 'ຈຳນວນມື້', labelEn: 'Days' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
      };
    }

    case 'OVERTIME_SUMMARY_REPORT': {
      const recs = await db.select().from(overtimeRecords).where(eq(overtimeRecords.organizationId, org.id)).orderBy(desc(overtimeRecords.workDate));
      const rows = recs
        .filter((r) => matchScope(r))
        .filter((r) => (!filters.dateFrom || r.workDate >= filters.dateFrom) && (!filters.dateTo || r.workDate <= filters.dateTo))
        .map((r) => ({
          workDate: r.workDate,
          employeeCode: empMap.get(r.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(r.employeeId)?.fullNameLo ?? '—',
          rateCategory: r.rateCategory,
          approvedHours: r.approvedHours,
          actualAttendanceOtHours: r.actualAttendanceOtHours,
          verifiedHours: r.verifiedHours,
          rateMultiplier: r.rateMultiplier,
          status: r.status,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານສະຫຼຸບເຮັດວຽກລ່ວງເວລາ (OT)',
        titleEn: 'Overtime Summary Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'workDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'rateCategory', labelLo: 'ໝວດອັດຕາ', labelEn: 'Category' },
          { key: 'approvedHours', labelLo: 'ອະນຸມັດ (ຊມ)', labelEn: 'Approved Hrs' },
          { key: 'actualAttendanceOtHours', labelLo: 'ເວລາຈິງ (ຊມ)', labelEn: 'Actual Hrs' },
          { key: 'verifiedHours', labelLo: 'ຢືນຢັນຈ່າຍ (ຊມ)', labelEn: 'Verified Hrs' },
          { key: 'rateMultiplier', labelLo: 'ຕົວຄູນ', labelEn: 'Multiplier' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
      };
    }

    case 'MONTHLY_PAYROLL_SUMMARY':
    case 'PAYROLL_TAX_SSO_REPORT': {
      const items = await db.select().from(payrollItems).where(eq(payrollItems.organizationId, org.id)).orderBy(desc(payrollItems.createdAt));
      const scoped = items.filter((i) =>
        canReadCompensationOrPayslip(actor, {
          employeeId: i.employeeId,
          organizationId: i.organizationId,
          officeId: i.officeId,
          departmentId: i.departmentId,
        }).allowed,
      );
      let grossCents = 0n;
      let taxCents = 0n;
      let ssoEmpCents = 0n;
      let ssoErCents = 0n;
      let netCents = 0n;
      for (const i of scoped) {
        grossCents += parseDecimalToCents(i.grossPayLak);
        taxCents += parseDecimalToCents(i.incomeTaxLak);
        ssoEmpCents += parseDecimalToCents(i.ssoEmployeeLak);
        ssoErCents += parseDecimalToCents(i.ssoEmployerLak);
        netCents += parseDecimalToCents(i.netPayLak);
      }

      if (reportCode === 'PAYROLL_TAX_SSO_REPORT') {
        const rows = scoped.map((i) => ({
          payslipNo: i.payslipNo,
          employeeCode: empMap.get(i.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(i.employeeId)?.fullNameLo ?? '—',
          taxableIncomeLak: i.taxableIncomeLak,
          incomeTaxLak: i.incomeTaxLak,
          ssoEmployeeLak: i.ssoEmployeeLak,
          ssoEmployerLak: i.ssoEmployerLak,
          status: i.status,
        }));
        return {
          reportCode,
          titleLo: 'ລາຍງານອາກອນລາຍໄດ້ (PIT) ແລະ ປະກັນສັງຄົມ (SSO)',
          titleEn: 'Payroll Income Tax & Social Security Report',
          generatedAt,
          filtersApplied,
          columns: [
            { key: 'payslipNo', labelLo: 'ເລກໃບເງິນເດືອນ', labelEn: 'Payslip No' },
            { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
            { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
            { key: 'taxableIncomeLak', labelLo: 'ຖານອາກອນ (LAK)', labelEn: 'Taxable (LAK)' },
            { key: 'incomeTaxLak', labelLo: 'ອາກອນ PIT (LAK)', labelEn: 'Income Tax (LAK)' },
            { key: 'ssoEmployeeLak', labelLo: 'ປກສ ພະນັກງານ', labelEn: 'SSO Employee' },
            { key: 'ssoEmployerLak', labelLo: 'ປກສ ນາຍຈ້າງ', labelEn: 'SSO Employer' },
            { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
          ],
          rows,
          totals: {
            totalTaxLak: formatCentsToDecimal(taxCents),
            totalSsoEmployeeLak: formatCentsToDecimal(ssoEmpCents),
            totalSsoEmployerLak: formatCentsToDecimal(ssoErCents),
          },
        };
      }

      const rows = scoped.map((i) => ({
        payslipNo: i.payslipNo,
        employeeCode: empMap.get(i.employeeId)?.employeeCode ?? '—',
        employeeName: empMap.get(i.employeeId)?.fullNameLo ?? '—',
        baseSalaryLak: i.baseSalaryLak,
        allowancesLak: i.allowancesLak,
        overtimeLak: i.overtimeLak,
        grossPayLak: i.grossPayLak,
        totalDeductionsLak: i.totalDeductionsLak,
        netPayLak: i.netPayLak,
        status: i.status,
      }));
      return {
        reportCode,
        titleLo: 'ລາຍງານສະຫຼຸບເງິນເດືອນປະຈຳເດືອນ',
        titleEn: 'Monthly Payroll Summary Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'payslipNo', labelLo: 'ເລກໃບເງິນເດືອນ', labelEn: 'Payslip No' },
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'baseSalaryLak', labelLo: 'ເງິນເດືອນພື້ນຖານ', labelEn: 'Base Salary' },
          { key: 'allowancesLak', labelLo: 'ເງິນອຸດໜູນ', labelEn: 'Allowances' },
          { key: 'overtimeLak', labelLo: 'ຄ່າ OT', labelEn: 'OT' },
          { key: 'grossPayLak', labelLo: 'ລວມລາຍຮັບ', labelEn: 'Gross Pay' },
          { key: 'totalDeductionsLak', labelLo: 'ລວມຫັກ', labelEn: 'Deductions' },
          { key: 'netPayLak', labelLo: 'ຮັບສຸດທິ (LAK)', labelEn: 'Net Pay (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
        totals: {
          totalGrossLak: formatCentsToDecimal(grossCents),
          totalNetLak: formatCentsToDecimal(netCents),
        },
      };
    }

    case 'TRAINING_PARTICIPATION_REPORT': {
      const [recs, progs] = await Promise.all([
        db.select().from(trainingRecords).where(eq(trainingRecords.organizationId, org.id)),
        db.select().from(trainingPrograms).where(eq(trainingPrograms.organizationId, org.id)),
      ]);
      const progMap = new Map(progs.map((p) => [p.id, p]));
      const rows = recs
        .filter((r) => matchScope(r))
        .map((r) => ({
          employeeCode: empMap.get(r.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(r.employeeId)?.fullNameLo ?? '—',
          program: progMap.get(r.programId)?.titleLo ?? '—',
          completionStatus: r.completionStatus,
          scorePercent: r.scorePercent ?? '—',
          certificateNo: r.certificateNo || '—',
          costLak: r.costLak,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານການເຂົ້າຮ່ວມຝຶກອົບຮົມ',
        titleEn: 'Training Participation Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'program', labelLo: 'ຫຼັກສູດ', labelEn: 'Program' },
          { key: 'completionStatus', labelLo: 'ຜົນການອົບຮົມ', labelEn: 'Status' },
          { key: 'scorePercent', labelLo: 'ຄະແນນ %', labelEn: 'Score %' },
          { key: 'certificateNo', labelLo: 'ໃບຢັ້ງຢືນ', labelEn: 'Certificate' },
          { key: 'costLak', labelLo: 'ຄ່າໃຊ້ຈ່າຍ (LAK)', labelEn: 'Cost (LAK)' },
        ],
        rows,
      };
    }

    case 'WELFARE_DISBURSEMENT_REPORT': {
      const reqs = await db.select().from(welfareRequests).where(eq(welfareRequests.organizationId, org.id));
      const rows = reqs
        .filter((r) => matchScope(r))
        .map((r) => ({
          requestCode: r.requestCode,
          employeeCode: empMap.get(r.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(r.employeeId)?.fullNameLo ?? '—',
          benefitType: r.benefitType,
          requestDate: r.requestDate,
          amountLak: r.amountLak,
          status: r.status,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານການເບີກຈ່າຍສະຫວັດດີການພະນັກງານ',
        titleEn: 'Welfare Disbursement Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'requestCode', labelLo: 'ເລກຄຳຂໍ', labelEn: 'Request' },
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'benefitType', labelLo: 'ປະເພດ', labelEn: 'Benefit Type' },
          { key: 'requestDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'amountLak', labelLo: 'ຈຳນວນເງິນ (LAK)', labelEn: 'Amount (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
      };
    }

    case 'BUSINESS_TRIP_EXPENSE_REPORT': {
      const trips = await db.select().from(businessTripRequests).where(eq(businessTripRequests.organizationId, org.id));
      const rows = trips
        .filter((r) => matchScope(r))
        .map((r) => ({
          requestCode: r.requestCode,
          employeeCode: empMap.get(r.employeeId)?.employeeCode ?? '—',
          employeeName: empMap.get(r.employeeId)?.fullNameLo ?? '—',
          destination: r.destination,
          departureDate: r.departureDate,
          returnDate: r.returnDate,
          estimatedExpenseLak: r.estimatedExpenseLak,
          actualExpenseLak: r.actualExpenseLak ?? '—',
          status: r.status,
        }));
      return {
        reportCode,
        titleLo: 'ລາຍງານຄ່າໃຊ້ຈ່າຍການເດີນທາງໄປວຽກ',
        titleEn: 'Business Trip Expense Report',
        generatedAt,
        filtersApplied,
        columns: [
          { key: 'requestCode', labelLo: 'ເລກຄຳຂໍ', labelEn: 'Request' },
          { key: 'employeeCode', labelLo: 'ລະຫັດ', labelEn: 'Code' },
          { key: 'employeeName', labelLo: 'ພະນັກງານ', labelEn: 'Employee' },
          { key: 'destination', labelLo: 'ປາຍທາງ', labelEn: 'Destination' },
          { key: 'departureDate', labelLo: 'ວັນໄປ', labelEn: 'Departure' },
          { key: 'returnDate', labelLo: 'ວັນກັບ', labelEn: 'Return' },
          { key: 'estimatedExpenseLak', labelLo: 'ຄາດຄະເນ (LAK)', labelEn: 'Est. Expense' },
          { key: 'actualExpenseLak', labelLo: 'ຈ່າຍຈິງ (LAK)', labelEn: 'Actual Expense' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows,
      };
    }
  }
}
