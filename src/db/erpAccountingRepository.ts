import crypto from 'crypto';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  accountingPeriods,
  accountingSourceLinks,
  advanceSettlements,
  bankAccounts,
  bankReconciliations,
  budgetLines,
  budgetReservations,
  budgetRevisions,
  budgets,
  cashAdvances,
  cashTransactions,
  chartOfAccounts,
  costCenters,
  customers,
  departments,
  domainEvents,
  fiscalYears,
  idempotencyRecords,
  invoices,
  journalEntries,
  journalLines,
  offices,
  payableAllocations,
  paymentRequests,
  payments,
  payrollRuns,
  postingRules,
  products,
  purchaseOrders,
  purchaseRequests,
  receiptAllocations,
  releaseApprovals,
  salesOrders,
  stockBalances,
  stockMovements,
  supplierInvoices,
  suppliers,
  transactionalOutbox,
  warehouses,
} from './schema.ts';
import { writeAuditLog } from './repository.ts';
import { encryptSecretEnvelopeAsync } from '../lib/cryptoEnvelope.ts';
import {
  buildReversalJournalLines,
  computeAgingBucket,
  computeTrialBalance,
  convertToBaseMinorUnits,
  formatMinorUnits,
  JournalValidationLineInput,
  parseMinorUnits,
  validateDoubleEntryJournal,
} from '../phase4/accountingEngine.ts';
import {
  computeBudgetAvailableMinor,
  evaluateBudgetReservation,
  transitionBudgetStage,
} from '../phase4/budgetProcurementInventoryEngine.ts';
import {
  buildIntegrationIdempotencyKey,
  buildPayloadHash,
  buildPayrollToGlPostingPlan,
  PayrollPostingAccountMapping,
} from '../phase4/accountingIntegrationEngine.ts';
import {
  assertRecordWithinScope,
  isRecordWithinScope,
  resolveErpDataScope,
  resolveScopedQueryFilters,
  resolveScopedWriteTarget,
} from '../phase4/erpPolicy.ts';
import { toBankAccountDto } from '../phase4/erpDtos.ts';
import {
  AccountType,
  ErpReportCode,
  ErpReportResponse,
  FinanceDashboardPayload,
  PeriodStatus,
} from '../phase4/types.ts';
import { RoleCode } from '../phase0/policyEngine.ts';

export interface ErpActor {
  id: string;
  email: string;
  roleCode: RoleCode;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
}

export type DrizzleTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function makeCode(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${rnd}`;
}

function maskAccountNumber(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

function domainError(code: string, message: string, status = 400): Error & { code: string; status: number } {
  return Object.assign(new Error(message), { code, status });
}

const SYSTEM_AUTOPOST_JOURNAL_TYPES = new Set([
  'PAYROLL',
  'REVERSAL',
  'PROCUREMENT',
  'SALES',
  'RECEIPT',
  'PAYMENT',
  'INVENTORY',
]);

// ============================================================================
// 0. VERSIONED RELEASE APPROVALS & GOVERNANCE (V4.1)
// ============================================================================

export async function listReleaseApprovals(actor: ErpActor, limit = 50) {
  return db
    .select()
    .from(releaseApprovals)
    .where(eq(releaseApprovals.organizationId, actor.organizationId))
    .orderBy(desc(releaseApprovals.approvedAt))
    .limit(limit);
}

export async function createReleaseApproval(
  actor: ErpActor,
  input: {
    phaseCode: string;
    appVersion: string;
    environment: string;
    approvalType: string;
    notes: string;
    evidenceHash?: string;
  },
) {
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(releaseApprovals)
      .values({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        phaseCode: input.phaseCode.trim().toUpperCase(),
        appVersion: input.appVersion.trim(),
        environment: input.environment.trim().toLowerCase(),
        approvalType: input.approvalType.trim().toUpperCase(),
        approvedByUserId: actor.id,
        approvedByEmail: actor.email,
        approvedByRole: actor.roleCode,
        evidenceHash: input.evidenceHash?.trim() ?? '',
        notes: input.notes.trim(),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'APPROVED',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'RELEASE_GOVERNANCE',
        action: 'RELEASE_APPROVAL_RECORDED',
        entityType: 'release_approvals',
        entityId: created.id,
        summaryLo: `ບັນທຶກການອະນຸມັດ Release ${created.phaseCode} (${created.appVersion} / ${created.environment})`,
        summaryEn: `Recorded release approval for ${created.phaseCode} (${created.appVersion} / ${created.environment})`,
        metadataJson: { phaseCode: created.phaseCode, appVersion: created.appVersion, environment: created.environment },
      },
      tx,
    );

    return created;
  });
}

export async function revokeReleaseApproval(actor: ErpActor, approvalId: string, reason: string) {
  if (!reason || reason.trim().length < 5) {
    throw domainError('REASON_REQUIRED', 'Release approval revocation requires an audit reason (min 5 characters).');
  }
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      phase_code: string;
      app_version: string;
      environment: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, phase_code, app_version, environment, status, version FROM release_approvals WHERE id = ${approvalId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const existing = locked.rows[0];
    if (!existing) throw domainError('NOT_FOUND', 'Release approval record not found.', 404);
    if (existing.status === 'REVOKED') throw domainError('ALREADY_REVOKED', 'Release approval is already revoked.', 409);

    const [revoked] = await tx
      .update(releaseApprovals)
      .set({
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedByUserId: actor.id,
        revocationReason: reason.trim(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: existing.version + 1,
      })
      .where(and(eq(releaseApprovals.id, approvalId), eq(releaseApprovals.version, existing.version)))
      .returning();

    if (!revoked) throw domainError('CONCURRENT_MODIFICATION', 'Release approval modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'RELEASE_GOVERNANCE',
        action: 'RELEASE_APPROVAL_REVOKED',
        entityType: 'release_approvals',
        entityId: revoked.id,
        summaryLo: `ຍົກເລີກການອະນຸມັດ Release ${revoked.phaseCode} (${revoked.appVersion})`,
        summaryEn: `Revoked release approval ${revoked.phaseCode} (${revoked.appVersion})`,
        metadataJson: { phaseCode: revoked.phaseCode, appVersion: revoked.appVersion, reason: reason.trim() },
      },
      tx,
    );

    return revoked;
  });
}

export interface ProductionReleaseApprovalEvidence {
  appVersion: string;
  phase2Approved: boolean;
  phase3Approved: boolean;
  phase4Approved: boolean;
  activeApprovals: Array<{ id: string; phaseCode: string; appVersion: string; approvedByEmail: string; approvedAt: Date }>;
}

export async function evaluateProductionReleaseApprovals(
  organizationId: string,
  appVersion: string,
): Promise<ProductionReleaseApprovalEvidence> {
  const rows = await db
    .select()
    .from(releaseApprovals)
    .where(
      and(
        eq(releaseApprovals.organizationId, organizationId),
        eq(releaseApprovals.environment, 'production'),
        eq(releaseApprovals.appVersion, appVersion),
        eq(releaseApprovals.status, 'APPROVED'),
      ),
    );
  const nonRevoked = rows.filter((r) => !r.revokedAt && r.status === 'APPROVED');
  const phases = new Set(nonRevoked.map((r) => r.phaseCode.toUpperCase()));
  return {
    appVersion,
    phase2Approved: phases.has('PHASE2_UAT'),
    phase3Approved: phases.has('PHASE3_UAT'),
    phase4Approved: phases.has('PHASE4_UAT') || phases.has('PHASE4_PRODUCTION_UAT'),
    activeApprovals: nonRevoked.map((r) => ({
      id: r.id,
      phaseCode: r.phaseCode,
      appVersion: r.appVersion,
      approvedByEmail: r.approvedByEmail,
      approvedAt: r.approvedAt,
    })),
  };
}

// ============================================================================
// 1. ACCOUNTING FOUNDATION (COA, FISCAL YEARS, PERIODS, COST CENTERS, JOURNALS)
// ============================================================================

export async function listChartOfAccounts(actor: ErpActor) {
  return db
    .select()
    .from(chartOfAccounts)
    .where(eq(chartOfAccounts.organizationId, actor.organizationId))
    .orderBy(chartOfAccounts.accountCode);
}

export async function createChartOfAccount(
  actor: ErpActor,
  input: {
    accountCode: string;
    nameLo: string;
    nameEn: string;
    accountType: AccountType;
    normalBalance?: 'DEBIT' | 'CREDIT';
    parentAccountId?: string | null;
    isPosting?: boolean;
    isControlAccount?: boolean;
    allowManualPosting?: boolean;
    currencyCode?: string;
    description?: string;
    officeId?: string | null;
    departmentId?: string | null;
  },
) {
  const normalBalance =
    input.normalBalance ??
    (input.accountType === 'ASSET' || input.accountType === 'EXPENSE' ? 'DEBIT' : 'CREDIT');
  const scopeTarget = resolveScopedWriteTarget(actor, {
    officeId: input.officeId ?? null,
    departmentId: input.departmentId ?? null,
  });

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(chartOfAccounts)
      .values({
        organizationId: actor.organizationId,
        officeId: scopeTarget.officeId,
        departmentId: scopeTarget.departmentId,
        accountCode: input.accountCode.trim(),
        nameLo: input.nameLo.trim(),
        nameEn: input.nameEn.trim(),
        accountType: input.accountType,
        normalBalance,
        parentAccountId: input.parentAccountId ?? null,
        isPosting: input.isPosting ?? true,
        isControlAccount: input.isControlAccount ?? false,
        allowManualPosting: input.allowManualPosting ?? !(input.isControlAccount ?? false),
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        description: input.description ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'COA_CREATED',
        entityType: 'chart_of_accounts',
        entityId: created.id,
        summaryLo: `ສ້າງບັນຊີ ${created.accountCode} — ${created.nameLo}`,
        summaryEn: `Created Chart of Account ${created.accountCode} — ${created.nameEn}`,
      },
      tx,
    );

    return created;
  });
}

export async function listFiscalYearsAndPeriods(actor: ErpActor) {
  const [years, periods] = await Promise.all([
    db
      .select()
      .from(fiscalYears)
      .where(eq(fiscalYears.organizationId, actor.organizationId))
      .orderBy(desc(fiscalYears.startDate)),
    db
      .select()
      .from(accountingPeriods)
      .where(eq(accountingPeriods.organizationId, actor.organizationId))
      .orderBy(accountingPeriods.periodCode),
  ]);
  return { fiscalYears: years, periods };
}

export async function createFiscalYearWithPeriods(
  actor: ErpActor,
  input: {
    yearCode: string;
    nameLo: string;
    nameEn: string;
    startDate: string;
    endDate: string;
    isCurrent?: boolean;
    generateMonthlyPeriods?: boolean;
  },
) {
  return db.transaction(async (tx) => {
    const [fy] = await tx
      .insert(fiscalYears)
      .values({
        organizationId: actor.organizationId,
        yearCode: input.yearCode.trim().toUpperCase(),
        nameLo: input.nameLo.trim(),
        nameEn: input.nameEn.trim(),
        startDate: input.startDate,
        endDate: input.endDate,
        isCurrent: Boolean(input.isCurrent),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'OPEN',
      })
      .returning();

    const createdPeriods = [];
    if (input.generateMonthlyPeriods !== false) {
      const startYear = Number(input.startDate.slice(0, 4)) || new Date().getUTCFullYear();
      const monthNamesEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (let m = 1; m <= 12; m += 1) {
        const mm = String(m).padStart(2, '0');
        const lastDay = new Date(Date.UTC(startYear, m, 0)).getUTCDate();
        const [p] = await tx
          .insert(accountingPeriods)
          .values({
            organizationId: actor.organizationId,
            fiscalYearId: fy.id,
            periodCode: `${startYear}-${mm}`,
            periodNumber: m,
            nameLo: `ງວດບັນຊີ ເດືອນ ${m}/${startYear}`,
            nameEn: `Period ${monthNamesEn[m - 1]} ${startYear}`,
            startDate: `${startYear}-${mm}-01`,
            endDate: `${startYear}-${mm}-${String(lastDay).padStart(2, '0')}`,
            createdBy: actor.id,
            updatedBy: actor.id,
            status: 'OPEN',
          })
          .returning();
        createdPeriods.push(p);
      }
    }

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'FISCAL_YEAR_CREATED',
        entityType: 'fiscal_years',
        entityId: fy.id,
        summaryLo: `ສ້າງປີງົບປະມານ ${fy.yearCode} (${createdPeriods.length} ງວດ)`,
        summaryEn: `Created fiscal year ${fy.yearCode} with ${createdPeriods.length} periods`,
      },
      tx,
    );

    return { fiscalYear: fy, periods: createdPeriods };
  });
}

export async function updateAccountingPeriodStatus(
  actor: ErpActor,
  periodId: string,
  nextStatus: PeriodStatus,
  reason = '',
) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      period_code: string;
      status: string;
      reopen_reason: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, period_code, status, reopen_reason, version FROM accounting_periods WHERE id = ${periodId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const existing = locked.rows[0];
    if (!existing) throw domainError('NOT_FOUND', 'Accounting period not found.', 404);
    if (nextStatus === 'OPEN' && existing.status !== 'OPEN' && reason.trim().length < 5) {
      throw domainError('REASON_REQUIRED', 'Reopening a closed or locked accounting period requires an audit reason.');
    }

    const [updated] = await tx
      .update(accountingPeriods)
      .set({
        status: nextStatus,
        closedAt: nextStatus === 'OPEN' ? null : new Date(),
        closedByUserId: nextStatus === 'OPEN' ? null : actor.id,
        reopenReason: nextStatus === 'OPEN' ? reason.trim() : existing.reopen_reason,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: existing.version + 1,
      })
      .where(and(eq(accountingPeriods.id, periodId), eq(accountingPeriods.version, existing.version)))
      .returning();

    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Accounting period modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: existing.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: `PERIOD_${nextStatus}`,
        entityType: 'accounting_periods',
        entityId: updated.id,
        summaryLo: `ປ່ຽນສະຖານະງວດບັນຊີ ${updated.periodCode} ເປັນ ${nextStatus}`,
        summaryEn: `Changed accounting period ${updated.periodCode} status to ${nextStatus}`,
        metadataJson: { previousStatus: existing.status, nextStatus, reason },
      },
      tx,
    );

    return updated;
  });
}

export async function listCostCenters(actor: ErpActor) {
  const rows = await db
    .select()
    .from(costCenters)
    .where(eq(costCenters.organizationId, actor.organizationId))
    .orderBy(costCenters.code);
  return rows.filter((r) => isRecordWithinScope(actor, r));
}

export async function createCostCenter(
  actor: ErpActor,
  input: { code: string; nameLo: string; nameEn: string; officeId?: string | null; departmentId?: string | null; projectCode?: string },
) {
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null, departmentId: input.departmentId ?? null });
  const [created] = await db
    .insert(costCenters)
    .values({
      organizationId: actor.organizationId,
      officeId: target.officeId,
      departmentId: target.departmentId,
      code: input.code.trim().toUpperCase(),
      nameLo: input.nameLo.trim(),
      nameEn: input.nameEn.trim(),
      projectCode: input.projectCode ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listJournalEntries(actor: ErpActor, limit = 100) {
  const scope = resolveErpDataScope(actor);
  const conditions = [eq(journalEntries.organizationId, actor.organizationId)];
  if (scope.scopeLevel === 'OFFICE_DEPT') {
    if (scope.officeId) conditions.push(eq(journalEntries.officeId, scope.officeId));
    if (scope.departmentId) conditions.push(eq(journalEntries.departmentId, scope.departmentId));
  } else if (scope.scopeLevel === 'SELF') {
    conditions.push(eq(journalEntries.preparedByUserId, actor.id));
  }

  const entries = await db
    .select()
    .from(journalEntries)
    .where(and(...conditions))
    .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt))
    .limit(limit);
  if (entries.length === 0) return [];
  const ids = entries.map((e) => e.id);
  const [lines, coa] = await Promise.all([
    db.select().from(journalLines).where(inArray(journalLines.journalEntryId, ids)).orderBy(journalLines.lineNumber),
    db.select().from(chartOfAccounts).where(eq(chartOfAccounts.organizationId, actor.organizationId)),
  ]);
  const coaMap = new Map(coa.map((c) => [c.id, c]));

  const lineMap = new Map<string, typeof lines>();
  for (const l of lines) {
    const arr = lineMap.get(l.journalEntryId) ?? [];
    arr.push(l);
    lineMap.set(l.journalEntryId, arr);
  }
  return entries.map((e) => ({
    ...e,
    lines: (lineMap.get(e.id) ?? []).map((l) => ({
      ...l,
      accountCode: coaMap.get(l.accountId)?.accountCode ?? '',
      accountNameLo: coaMap.get(l.accountId)?.nameLo ?? '',
      accountNameEn: coaMap.get(l.accountId)?.nameEn ?? '',
    })),
  }));
}

export async function getJournalEntryById(actor: ErpActor, id: string) {
  const [entry] = await db
    .select()
    .from(journalEntries)
    .where(and(eq(journalEntries.id, id), eq(journalEntries.organizationId, actor.organizationId)));
  if (!entry) return null;
  assertRecordWithinScope(
    actor,
    { organizationId: entry.organizationId, officeId: entry.officeId, departmentId: entry.departmentId, ownerUserId: entry.preparedByUserId },
    'journal entry',
  );
  const [lines, coa] = await Promise.all([
    db.select().from(journalLines).where(eq(journalLines.journalEntryId, id)).orderBy(journalLines.lineNumber),
    db.select().from(chartOfAccounts).where(eq(chartOfAccounts.organizationId, actor.organizationId)),
  ]);
  const coaMap = new Map(coa.map((c) => [c.id, c]));
  return {
    ...entry,
    lines: lines.map((l) => ({
      ...l,
      accountCode: coaMap.get(l.accountId)?.accountCode ?? '',
      accountNameLo: coaMap.get(l.accountId)?.nameLo ?? '',
      accountNameEn: coaMap.get(l.accountId)?.nameEn ?? '',
    })),
  };
}

export async function createJournalEntryTransactional(
  actor: ErpActor,
  input: {
    accountingPeriodId: string;
    entryDate: string;
    journalType?: string;
    currencyCode?: string;
    exchangeRate?: string;
    referenceNo?: string;
    sourceModule?: string;
    sourceEntityType?: string;
    sourceEntityId?: string;
    idempotencyKey?: string;
    descriptionLo: string;
    descriptionEn?: string;
    officeId?: string | null;
    departmentId?: string | null;
    autoPost?: boolean;
    allowControlAccountPosting?: boolean;
    lines: JournalValidationLineInput[];
  },
  existingTx?: DrizzleTx,
) {
  const scopeTarget = resolveScopedWriteTarget(actor, { officeId: input.officeId, departmentId: input.departmentId });
  const journalType = (input.journalType ?? 'MANUAL').toUpperCase();
  // Manual journals cannot self-post via autoPost; must pass through Submit -> Review -> Approve -> Post SoD
  if (input.autoPost && !SYSTEM_AUTOPOST_JOURNAL_TYPES.has(journalType)) {
    throw domainError(
      'AUTOPOST_NOT_ALLOWED_FOR_MANUAL_JOURNAL',
      'Manual journal entries cannot use autoPost; they must go through Submit -> Review -> Approve -> Post workflow.',
      400,
    );
  }
  const isPosted = Boolean(input.autoPost) && SYSTEM_AUTOPOST_JOURNAL_TYPES.has(journalType);

  const run = async (tx: DrizzleTx) => {
    if (input.idempotencyKey) {
      const [existingByIdem] = await tx
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.organizationId, actor.organizationId),
            eq(journalEntries.idempotencyKey, input.idempotencyKey),
          ),
        );
      if (existingByIdem) {
        throw domainError('DUPLICATE_POSTING', `Idempotent posting already exists (${existingByIdem.journalNumber}).`, 409);
      }
    }

    const lockedPeriod = await tx.execute<{ id: string; status: string }>(
      sql`SELECT id, status FROM accounting_periods WHERE id = ${input.accountingPeriodId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const period = lockedPeriod.rows[0];
    if (!period) throw domainError('NOT_FOUND', 'Accounting period not found.', 404);

    const accountIds = Array.from(new Set(input.lines.map((l) => l.accountId)));
    const accounts = await tx
      .select()
      .from(chartOfAccounts)
      .where(and(eq(chartOfAccounts.organizationId, actor.organizationId), inArray(chartOfAccounts.id, accountIds)));
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    const enrichedLines: JournalValidationLineInput[] = input.lines.map((l) => {
      const acc = accMap.get(l.accountId);
      if (!acc) throw domainError('ACCOUNT_NOT_FOUND', `Account ${l.accountId} does not exist in this organization.`);
      if (journalType === 'MANUAL' && !input.allowControlAccountPosting && (!acc.allowManualPosting || acc.isControlAccount)) {
        throw domainError(
          'CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED',
          `Direct manual posting is blocked for control account ${acc.accountCode} (${acc.nameEn}).`,
          403,
        );
      }
      return { ...l, isPostingAccount: acc.isPosting, accountActive: acc.status === 'ACTIVE' };
    });

    const validation = validateDoubleEntryJournal({
      periodStatus: period.status as PeriodStatus,
      currencyCode: input.currencyCode ?? 'LAK',
      exchangeRate: input.exchangeRate ?? '1.000000',
      lines: enrichedLines,
    });
    if (!validation.valid) {
      throw domainError(validation.errorCode ?? 'INVALID_JOURNAL', validation.errorMessage ?? 'Invalid journal entry.');
    }

    const now = new Date();
    const [entry] = await tx
      .insert(journalEntries)
      .values({
        organizationId: actor.organizationId,
        officeId: scopeTarget.officeId,
        departmentId: scopeTarget.departmentId,
        journalNumber: makeCode('JV'),
        accountingPeriodId: period.id,
        entryDate: input.entryDate,
        journalType,
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        exchangeRate: input.exchangeRate ?? '1.000000',
        totalDebitBase: formatMinorUnits(validation.totalDebitBaseMinor),
        totalCreditBase: formatMinorUnits(validation.totalCreditBaseMinor),
        referenceNo: input.referenceNo ?? '',
        sourceModule: input.sourceModule ?? 'ACCOUNTING',
        sourceEntityType: input.sourceEntityType ?? '',
        sourceEntityId: input.sourceEntityId ?? '',
        idempotencyKey: input.idempotencyKey ?? null,
        descriptionLo: input.descriptionLo.trim(),
        descriptionEn: (input.descriptionEn ?? input.descriptionLo).trim(),
        preparedByUserId: actor.id,
        approvedByUserId: isPosted ? actor.id : null,
        approvedAt: isPosted ? now : null,
        postedByUserId: isPosted ? actor.id : null,
        postedAt: isPosted ? now : null,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: isPosted ? 'POSTED' : 'DRAFT',
      })
      .returning();

    for (const line of validation.normalizedLines) {
      await tx.insert(journalLines).values({
        organizationId: actor.organizationId,
        officeId: line.officeId ?? scopeTarget.officeId,
        departmentId: line.departmentId ?? scopeTarget.departmentId,
        journalEntryId: entry.id,
        lineNumber: line.lineNumber,
        accountId: line.accountId,
        costCenterId: line.costCenterId ?? null,
        currencyCode: line.currencyCode,
        exchangeRate: line.exchangeRate,
        debitOriginal: line.debitOriginal,
        creditOriginal: line.creditOriginal,
        debitBase: line.debitBase,
        creditBase: line.creditBase,
        description: line.description,
        partnerType: line.partnerType ?? '',
        partnerId: line.partnerId ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      });
    }

    if (input.sourceEntityType && input.sourceEntityId && input.idempotencyKey) {
      await tx.insert(accountingSourceLinks).values({
        organizationId: actor.organizationId,
        officeId: scopeTarget.officeId,
        departmentId: scopeTarget.departmentId,
        sourceModule: input.sourceModule ?? 'ACCOUNTING',
        sourceEntityType: input.sourceEntityType,
        sourceEntityId: input.sourceEntityId,
        postingPhase: 'PRIMARY',
        journalEntryId: entry.id,
        idempotencyKey: input.idempotencyKey,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: isPosted ? 'POSTED' : 'DRAFT',
      });
    }

    await tx.insert(domainEvents).values({
      organizationId: actor.organizationId,
      officeId: scopeTarget.officeId,
      departmentId: scopeTarget.departmentId,
      eventType: isPosted ? 'JOURNAL_POSTED' : 'JOURNAL_CREATED',
      aggregateType: 'journal_entries',
      aggregateId: entry.id,
      payloadJson: {
        journalNumber: entry.journalNumber,
        totalDebitBase: entry.totalDebitBase,
        totalCreditBase: entry.totalCreditBase,
        sourceEntityType: entry.sourceEntityType,
        sourceEntityId: entry.sourceEntityId,
      },
      createdBy: actor.id,
      updatedBy: actor.id,
    });

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: scopeTarget.officeId,
        departmentId: scopeTarget.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: isPosted ? 'JOURNAL_POSTED' : 'JOURNAL_DRAFT_CREATED',
        entityType: 'journal_entries',
        entityId: entry.id,
        summaryLo: `${isPosted ? 'ລົງບັນຊີ' : 'ສ້າງຮ່າງໃບສຳຄັນ'} ${entry.journalNumber} (${entry.totalDebitBase} LAK)`,
        summaryEn: `${isPosted ? 'Posted' : 'Drafted'} journal ${entry.journalNumber} (${entry.totalDebitBase} LAK)`,
      },
      tx,
    );

    return { ...entry, lines: validation.normalizedLines };
  };

  return existingTx ? run(existingTx) : db.transaction(run);
}

export async function submitJournalEntry(actor: ErpActor, journalId: string) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      journal_number: string;
      status: string;
      prepared_by_user_id: string | null;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, journal_number, status, prepared_by_user_id, version FROM journal_entries WHERE id = ${journalId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const entry = locked.rows[0];
    if (!entry) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);
    assertRecordWithinScope(actor, { organizationId: entry.organization_id, officeId: entry.office_id, departmentId: entry.department_id, ownerUserId: entry.prepared_by_user_id }, 'journal entry');
    if (entry.status !== 'DRAFT') throw domainError('INVALID_STATUS', `Only DRAFT journals can be submitted (current: ${entry.status}).`, 409);

    const [updated] = await tx
      .update(journalEntries)
      .set({ status: 'SUBMITTED', submittedByUserId: actor.id, submittedAt: new Date(), updatedBy: actor.id, updatedAt: new Date(), version: entry.version + 1 })
      .where(and(eq(journalEntries.id, entry.id), eq(journalEntries.version, entry.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Journal modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: entry.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'JOURNAL_SUBMITTED',
        entityType: 'journal_entries',
        entityId: updated.id,
        summaryLo: `ສົ່ງໃບສຳຄັນ ${updated.journalNumber} ເພື່ອກວດສອບ`,
        summaryEn: `Submitted journal ${updated.journalNumber} for review`,
      },
      tx,
    );
    return updated;
  });
}

export async function reviewJournalEntry(actor: ErpActor, journalId: string) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      journal_number: string;
      status: string;
      prepared_by_user_id: string | null;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, journal_number, status, prepared_by_user_id, version FROM journal_entries WHERE id = ${journalId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const entry = locked.rows[0];
    if (!entry) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);
    assertRecordWithinScope(actor, { organizationId: entry.organization_id, officeId: entry.office_id, departmentId: entry.department_id, ownerUserId: entry.prepared_by_user_id }, 'journal entry');
    if (!['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'].includes(entry.status)) {
      throw domainError('INVALID_STATUS', `Journal ${entry.journal_number} cannot be reviewed from ${entry.status}.`, 409);
    }
    if (entry.prepared_by_user_id && entry.prepared_by_user_id === actor.id) {
      throw domainError('DENY_SOD_PREPARER_POSTER_SPLIT', 'Separation of Duties: preparer cannot review their own journal entry.', 403);
    }

    const [updated] = await tx
      .update(journalEntries)
      .set({ status: 'REVIEWED', reviewedByUserId: actor.id, reviewedAt: new Date(), updatedBy: actor.id, updatedAt: new Date(), version: entry.version + 1 })
      .where(and(eq(journalEntries.id, entry.id), eq(journalEntries.version, entry.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Journal modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: entry.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'JOURNAL_REVIEWED',
        entityType: 'journal_entries',
        entityId: updated.id,
        summaryLo: `ກວດສອບໃບສຳຄັນ ${updated.journalNumber}`,
        summaryEn: `Reviewed journal ${updated.journalNumber}`,
      },
      tx,
    );
    return updated;
  });
}

export async function approveJournalEntry(actor: ErpActor, journalId: string) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      journal_number: string;
      status: string;
      prepared_by_user_id: string | null;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, journal_number, status, prepared_by_user_id, version FROM journal_entries WHERE id = ${journalId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const entry = locked.rows[0];
    if (!entry) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);
    assertRecordWithinScope(actor, { organizationId: entry.organization_id, officeId: entry.office_id, departmentId: entry.department_id, ownerUserId: entry.prepared_by_user_id }, 'journal entry');
    if (!['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'REVIEWED'].includes(entry.status)) {
      throw domainError('INVALID_STATUS', `Journal ${entry.journal_number} cannot be approved from ${entry.status}.`, 409);
    }
    if (entry.prepared_by_user_id && entry.prepared_by_user_id === actor.id) {
      throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: preparer cannot approve their own journal entry.', 403);
    }

    const [updated] = await tx
      .update(journalEntries)
      .set({ status: 'APPROVED', approvedByUserId: actor.id, approvedAt: new Date(), updatedBy: actor.id, updatedAt: new Date(), version: entry.version + 1 })
      .where(and(eq(journalEntries.id, entry.id), eq(journalEntries.version, entry.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Journal modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: entry.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'JOURNAL_APPROVED',
        entityType: 'journal_entries',
        entityId: updated.id,
        summaryLo: `ອະນຸມັດໃບສຳຄັນ ${updated.journalNumber}`,
        summaryEn: `Approved journal ${updated.journalNumber}`,
      },
      tx,
    );
    return updated;
  });
}

export async function postDraftJournalEntry(actor: ErpActor, journalId: string) {
  return db.transaction(async (tx) => {
    const [peek] = await tx
      .select({ id: journalEntries.id, accountingPeriodId: journalEntries.accountingPeriodId })
      .from(journalEntries)
      .where(and(eq(journalEntries.id, journalId), eq(journalEntries.organizationId, actor.organizationId)));
    if (!peek) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);

    // Deterministic lock order: 1) accounting_periods FOR UPDATE, 2) journal_entries FOR UPDATE
    const lockedPeriod = await tx.execute<{ id: string; status: string }>(
      sql`SELECT id, status FROM accounting_periods WHERE id = ${peek.accountingPeriodId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const period = lockedPeriod.rows[0];
    if (!period || period.status !== 'OPEN') {
      throw domainError('PERIOD_LOCKED', 'Cannot post journal to a closed or locked accounting period.', 409);
    }

    const lockedEntry = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      journal_number: string;
      currency_code: string;
      exchange_rate: string;
      prepared_by_user_id: string | null;
      approved_by_user_id: string | null;
      approved_at: Date | null;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, journal_number, currency_code, exchange_rate, prepared_by_user_id, approved_by_user_id, approved_at, status, version FROM journal_entries WHERE id = ${journalId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const entry = lockedEntry.rows[0];
    if (!entry) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);
    assertRecordWithinScope(actor, { organizationId: entry.organization_id, officeId: entry.office_id, departmentId: entry.department_id, ownerUserId: entry.prepared_by_user_id }, 'journal entry');

    if (entry.status !== 'APPROVED') {
      throw domainError(
        'INVALID_STATUS',
        `Journal ${entry.journal_number} must be APPROVED before posting (current status: ${entry.status}).`,
        409,
      );
    }
    if (entry.prepared_by_user_id && entry.prepared_by_user_id === actor.id) {
      throw domainError('DENY_SOD_PREPARER_POSTER_SPLIT', 'Separation of Duties: preparer cannot post their own journal entry.', 403);
    }

    const lines = await tx.select().from(journalLines).where(eq(journalLines.journalEntryId, entry.id));
    const accs = await tx
      .select()
      .from(chartOfAccounts)
      .where(and(eq(chartOfAccounts.organizationId, entry.organization_id), inArray(chartOfAccounts.id, Array.from(new Set(lines.map((l) => l.accountId))))));
    const accMap = new Map(accs.map((a) => [a.id, a]));

    const check = validateDoubleEntryJournal({
      periodStatus: period.status as PeriodStatus,
      currencyCode: entry.currency_code,
      exchangeRate: entry.exchange_rate,
      lines: lines.map((l) => {
        const acc = accMap.get(l.accountId);
        return {
          accountId: l.accountId,
          debitOriginal: l.debitOriginal,
          creditOriginal: l.creditOriginal,
          exchangeRate: l.exchangeRate,
          currencyCode: l.currencyCode,
          description: l.description,
          isPostingAccount: acc?.isPosting ?? false,
          accountActive: acc?.status === 'ACTIVE',
        };
      }),
    });
    if (!check.valid) throw domainError(check.errorCode ?? 'UNBALANCED_JOURNAL', check.errorMessage ?? 'Journal is unbalanced.');

    const now = new Date();
    const [updated] = await tx
      .update(journalEntries)
      .set({
        status: 'POSTED',
        approvedByUserId: entry.approved_by_user_id ?? actor.id,
        approvedAt: entry.approved_at ? new Date(entry.approved_at) : now,
        postedByUserId: actor.id,
        postedAt: now,
        updatedBy: actor.id,
        updatedAt: now,
        version: entry.version + 1,
      })
      .where(and(eq(journalEntries.id, entry.id), eq(journalEntries.version, entry.version)))
      .returning();

    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Journal modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: entry.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'JOURNAL_POSTED',
        entityType: 'journal_entries',
        entityId: updated.id,
        summaryLo: `ລົງບັນຊີ ${updated.journalNumber}`,
        summaryEn: `Posted journal ${updated.journalNumber}`,
        metadataJson: { preparedByUserId: entry.prepared_by_user_id, approvedByUserId: updated.approvedByUserId, postedByUserId: updated.postedByUserId },
      },
      tx,
    );

    return updated;
  });
}

export async function reversePostedJournalEntry(
  actor: ErpActor,
  journalId: string,
  reason: string,
  reversalDate?: string,
) {
  if (!reason || reason.trim().length < 5) {
    throw domainError('REASON_REQUIRED', 'Journal reversal requires an audit reason (min 5 characters).');
  }
  return db.transaction(async (tx) => {
    const [peek] = await tx
      .select({ id: journalEntries.id, accountingPeriodId: journalEntries.accountingPeriodId })
      .from(journalEntries)
      .where(and(eq(journalEntries.id, journalId), eq(journalEntries.organizationId, actor.organizationId)));
    if (!peek) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);

    const lockedPeriod = await tx.execute<{ id: string; status: string }>(
      sql`SELECT id, status FROM accounting_periods WHERE id = ${peek.accountingPeriodId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const period = lockedPeriod.rows[0];
    if (!period || period.status !== 'OPEN') {
      throw domainError('PERIOD_LOCKED', 'Cannot post reversal in a closed or locked period.', 409);
    }

    const lockedOrig = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      journal_number: string;
      accounting_period_id: string;
      currency_code: string;
      exchange_rate: string;
      status: string;
      reversed_by_journal_id: string | null;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, journal_number, accounting_period_id, currency_code, exchange_rate, status, reversed_by_journal_id, version FROM journal_entries WHERE id = ${journalId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const original = lockedOrig.rows[0];
    if (!original) throw domainError('NOT_FOUND', 'Journal entry not found.', 404);
    if (original.status !== 'POSTED') throw domainError('INVALID_STATUS', 'Only POSTED journals can be reversed.', 409);
    if (original.reversed_by_journal_id) throw domainError('ALREADY_REVERSED', `Journal ${original.journal_number} has already been reversed.`, 409);

    const origLines = await tx.select().from(journalLines).where(eq(journalLines.journalEntryId, original.id)).orderBy(journalLines.lineNumber);
    const revLineInputs = buildReversalJournalLines(
      origLines.map((l) => ({
        lineNumber: l.lineNumber,
        accountId: l.accountId,
        costCenterId: l.costCenterId,
        departmentId: l.departmentId,
        officeId: l.officeId,
        currencyCode: l.currencyCode,
        exchangeRate: l.exchangeRate,
        debitOriginal: l.debitOriginal,
        creditOriginal: l.creditOriginal,
        debitBase: l.debitBase,
        creditBase: l.creditBase,
        description: l.description,
        partnerType: l.partnerType,
        partnerId: l.partnerId,
      })),
    );
    const validation = validateDoubleEntryJournal({
      periodStatus: period.status as PeriodStatus,
      currencyCode: original.currency_code,
      exchangeRate: original.exchange_rate,
      lines: revLineInputs,
    });
    if (!validation.valid) throw domainError('REVERSAL_INVALID', validation.errorMessage ?? 'Reversal journal validation failed.');

    const now = new Date();
    const [reversal] = await tx
      .insert(journalEntries)
      .values({
        organizationId: original.organization_id,
        officeId: original.office_id,
        departmentId: original.department_id,
        journalNumber: makeCode('JVR'),
        accountingPeriodId: original.accounting_period_id,
        entryDate: reversalDate ?? now.toISOString().slice(0, 10),
        journalType: 'REVERSAL',
        currencyCode: original.currency_code,
        exchangeRate: original.exchange_rate,
        totalDebitBase: formatMinorUnits(validation.totalDebitBaseMinor),
        totalCreditBase: formatMinorUnits(validation.totalCreditBaseMinor),
        referenceNo: original.journal_number,
        sourceModule: 'ACCOUNTING',
        sourceEntityType: 'JOURNAL_REVERSAL',
        sourceEntityId: original.id,
        idempotencyKey: buildIntegrationIdempotencyKey('JOURNAL_ENTRY', original.id, 'REVERSAL'),
        descriptionLo: `ກັບລາຍການ ${original.journal_number}: ${reason.trim()}`,
        descriptionEn: `Reversal of ${original.journal_number}: ${reason.trim()}`,
        reversalOfJournalId: original.id,
        reversalReason: reason.trim(),
        preparedByUserId: actor.id,
        approvedByUserId: actor.id,
        approvedAt: now,
        postedByUserId: actor.id,
        postedAt: now,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    for (const l of validation.normalizedLines) {
      await tx.insert(journalLines).values({
        organizationId: original.organization_id,
        officeId: l.officeId ?? original.office_id,
        departmentId: l.departmentId ?? original.department_id,
        journalEntryId: reversal.id,
        lineNumber: l.lineNumber,
        accountId: l.accountId,
        costCenterId: l.costCenterId ?? null,
        currencyCode: l.currencyCode,
        exchangeRate: l.exchangeRate,
        debitOriginal: l.debitOriginal,
        creditOriginal: l.creditOriginal,
        debitBase: l.debitBase,
        creditBase: l.creditBase,
        description: l.description,
        partnerType: l.partnerType ?? '',
        partnerId: l.partnerId ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      });
    }

    const [marked] = await tx
      .update(journalEntries)
      .set({
        status: 'REVERSED',
        reversedByJournalId: reversal.id,
        reversalReason: reason.trim(),
        updatedBy: actor.id,
        updatedAt: now,
        version: original.version + 1,
      })
      .where(and(eq(journalEntries.id, original.id), eq(journalEntries.version, original.version), eq(journalEntries.status, 'POSTED')))
      .returning();
    if (!marked) throw domainError('CONCURRENT_MODIFICATION', 'Original journal modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: original.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'JOURNAL_REVERSED',
        entityType: 'journal_entries',
        entityId: original.id,
        summaryLo: `ກັບລາຍການໃບສຳຄັນ ${original.journal_number} -> ${reversal.journalNumber}`,
        summaryEn: `Reversed posted journal ${original.journal_number} via ${reversal.journalNumber}`,
        metadataJson: { reason: reason.trim(), reversalJournalId: reversal.id },
      },
      tx,
    );

    return reversal;
  });
}

// ============================================================================
// 2. POSTING RULES, TRANSACTIONAL OUTBOX & PAYROLL-TO-GL IDEMPOTENT INTEGRATION
// ============================================================================

export async function listPostingRules(actor: ErpActor) {
  return db
    .select()
    .from(postingRules)
    .where(eq(postingRules.organizationId, actor.organizationId))
    .orderBy(postingRules.ruleCode);
}

export async function createPostingRule(
  actor: ErpActor,
  input: {
    ruleCode: string;
    sourceEventType: string;
    nameLo: string;
    nameEn: string;
    debitAccountId?: string | null;
    creditAccountId?: string | null;
    mappingConfigJson?: Record<string, unknown>;
    requireApprovalBeforePost?: boolean;
  },
) {
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(postingRules)
      .values({
        organizationId: actor.organizationId,
        ruleCode: input.ruleCode.trim().toUpperCase(),
        sourceEventType: input.sourceEventType.trim().toUpperCase(),
        nameLo: input.nameLo.trim(),
        nameEn: input.nameEn.trim(),
        debitAccountId: input.debitAccountId ?? null,
        creditAccountId: input.creditAccountId ?? null,
        mappingConfigJson: input.mappingConfigJson ?? {},
        requireApprovalBeforePost: input.requireApprovalBeforePost ?? true,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'ACCOUNTING',
        action: 'POSTING_RULE_CREATED',
        entityType: 'posting_rules',
        entityId: created.id,
        summaryLo: `ສ້າງກົດການລົງບັນຊີ ${created.ruleCode}`,
        summaryEn: `Created posting rule ${created.ruleCode}`,
      },
      tx,
    );

    return created;
  });
}

export async function enqueueTransactionalOutbox(
  tx: DrizzleTx,
  params: {
    organizationId: string;
    officeId?: string | null;
    departmentId?: string | null;
    topic: string;
    idempotencyKey: string;
    payloadJson: Record<string, unknown>;
    actorUserId: string;
    status?: 'PENDING' | 'PROCESSED';
    maxAttempts?: number;
  },
) {
  const now = new Date();
  const [row] = await tx
    .insert(transactionalOutbox)
    .values({
      organizationId: params.organizationId,
      officeId: params.officeId ?? null,
      departmentId: params.departmentId ?? null,
      topic: params.topic,
      idempotencyKey: params.idempotencyKey,
      payloadJson: params.payloadJson,
      attemptCount: params.status === 'PROCESSED' ? 1 : 0,
      maxAttempts: params.maxAttempts ?? 5,
      nextRetryAt: null,
      deadLetterAt: null,
      processedAt: params.status === 'PROCESSED' ? now : null,
      createdBy: params.actorUserId,
      updatedBy: params.actorUserId,
      status: params.status ?? 'PENDING',
    })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}

export async function processTransactionalOutboxBatch(
  actor: ErpActor,
  handler?: (event: {
    id: string;
    topic: string;
    idempotencyKey: string;
    payloadJson: Record<string, unknown>;
    attempts: number;
  }) => Promise<void>,
  limit = 25,
) {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  const now = new Date();

  return db.transaction(async (tx) => {
    const claimed = await tx.execute<{
      id: string;
      organization_id: string;
      topic: string;
      idempotency_key: string;
      payload_json: Record<string, unknown>;
      attempt_count: number;
      max_attempts: number;
      status: string;
    }>(
      sql`SELECT id, organization_id, topic, idempotency_key, payload_json, attempt_count, max_attempts, status
          FROM transactional_outbox
          WHERE organization_id = ${actor.organizationId}
            AND status IN ('PENDING', 'RETRY')
            AND (next_retry_at IS NULL OR next_retry_at <= ${now})
          ORDER BY created_at ASC
          LIMIT ${safeLimit}
          FOR UPDATE SKIP LOCKED`,
    );

    const summary = {
      claimed: claimed.rows.length,
      processed: 0,
      retried: 0,
      deadLettered: 0,
      events: [] as Array<{ id: string; topic: string; status: string; attempts: number; error?: string }>,
    };

    for (const ev of claimed.rows) {
      const nextAttempts = Number(ev.attempt_count ?? 0) + 1;
      const maxAttempts = Math.max(1, Number(ev.max_attempts ?? 5));
      try {
        if (handler) {
          await handler({
            id: ev.id,
            topic: ev.topic,
            idempotencyKey: ev.idempotency_key,
            payloadJson: (ev.payload_json ?? {}) as Record<string, unknown>,
            attempts: nextAttempts,
          });
        }
        await tx
          .update(transactionalOutbox)
          .set({
            status: 'PROCESSED',
            attemptCount: nextAttempts,
            lastError: '',
            nextRetryAt: null,
            processedAt: new Date(),
            updatedBy: actor.id,
            updatedAt: new Date(),
          })
          .where(eq(transactionalOutbox.id, ev.id));

        summary.processed += 1;
        summary.events.push({ id: ev.id, topic: ev.topic, status: 'PROCESSED', attempts: nextAttempts });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Outbox handler error';
        const isDeadLetter = nextAttempts >= maxAttempts;
        const backoffMs = Math.min(60_000 * Math.pow(2, nextAttempts - 1), 3_600_000);
        const retryAt = isDeadLetter ? null : new Date(Date.now() + backoffMs);

        await tx
          .update(transactionalOutbox)
          .set({
            status: isDeadLetter ? 'DEAD_LETTER' : 'RETRY',
            attemptCount: nextAttempts,
            lastError: message.slice(0, 500),
            nextRetryAt: retryAt,
            deadLetterAt: isDeadLetter ? new Date() : null,
            updatedBy: actor.id,
            updatedAt: new Date(),
          })
          .where(eq(transactionalOutbox.id, ev.id));

        if (isDeadLetter) {
          summary.deadLettered += 1;
          await writeAuditLog(
            {
              organizationId: actor.organizationId,
              officeId: actor.officeId,
              departmentId: actor.departmentId,
              actorUserId: actor.id,
              actorEmail: actor.email,
              actorRole: actor.roleCode,
              module: 'ACCOUNTING',
              action: 'OUTBOX_DEAD_LETTERED',
              entityType: 'transactional_outbox',
              entityId: ev.id,
              summaryLo: `Outbox ເຂົ້າ Dead Letter: ${ev.topic}`,
              summaryEn: `Outbox event moved to DEAD_LETTER after ${nextAttempts} attempts (${ev.topic})`,
              metadataJson: { topic: ev.topic, idempotencyKey: ev.idempotency_key, error: message.slice(0, 250) },
            },
            tx,
          );
        } else {
          summary.retried += 1;
        }
        summary.events.push({
          id: ev.id,
          topic: ev.topic,
          status: isDeadLetter ? 'DEAD_LETTER' : 'RETRY',
          attempts: nextAttempts,
          error: message,
        });
      }
    }

    return summary;
  });
}

export async function getOutboxReconciliationSummary(actor: ErpActor) {
  const rows = await db
    .select()
    .from(transactionalOutbox)
    .where(eq(transactionalOutbox.organizationId, actor.organizationId))
    .orderBy(desc(transactionalOutbox.createdAt))
    .limit(100);

  const counts = { PENDING: 0, RETRY: 0, PROCESSED: 0, DEAD_LETTER: 0, OTHER: 0 };
  for (const r of rows) {
    if (r.status === 'PENDING') counts.PENDING += 1;
    else if (r.status === 'RETRY') counts.RETRY += 1;
    else if (r.status === 'PROCESSED') counts.PROCESSED += 1;
    else if (r.status === 'DEAD_LETTER') counts.DEAD_LETTER += 1;
    else counts.OTHER += 1;
  }
  return { counts, recentEvents: rows.slice(0, 30) };
}

export async function postPayrollRunToGlTransactional(
  actor: ErpActor,
  input: {
    payrollRunId: string;
    accountingPeriodId: string;
    accounts: PayrollPostingAccountMapping;
  },
) {
  return db.transaction(async (tx) => {
    const lockedRun = await tx.execute<{
      id: string;
      organization_id: string;
      run_code: string;
      status: string;
      total_gross_lak: string;
      total_sso_employer_lak: string;
      total_net_lak: string;
      total_tax_lak: string;
      total_sso_employee_lak: string;
      total_deductions_lak: string;
    }>(
      sql`SELECT id, organization_id, run_code, status, total_gross_lak, total_sso_employer_lak, total_net_lak, total_tax_lak, total_sso_employee_lak, total_deductions_lak
          FROM payroll_runs
          WHERE id = ${input.payrollRunId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const run = lockedRun.rows[0];
    if (!run) throw domainError('NOT_FOUND', 'Payroll run not found.', 404);

    const lockedPeriod = await tx.execute<{ id: string; status: string }>(
      sql`SELECT id, status FROM accounting_periods WHERE id = ${input.accountingPeriodId} AND organization_id = ${actor.organizationId} FOR UPDATE`,
    );
    const period = lockedPeriod.rows[0];
    if (!period) throw domainError('NOT_FOUND', 'Accounting period not found.', 404);

    const otherDeductionsMinor =
      parseMinorUnits(run.total_deductions_lak) -
      parseMinorUnits(run.total_tax_lak) -
      parseMinorUnits(run.total_sso_employee_lak);

    const plan = buildPayrollToGlPostingPlan({
      payrollRunId: run.id,
      runCode: run.run_code,
      payrollStatus: run.status,
      periodStatus: period.status as PeriodStatus,
      totalGrossLak: run.total_gross_lak,
      totalEmployerSsoLak: run.total_sso_employer_lak,
      totalNetPayLak: run.total_net_lak,
      totalPitLak: run.total_tax_lak,
      totalEmployeeSsoLak: run.total_sso_employee_lak,
      totalOtherDeductionsLak: formatMinorUnits(otherDeductionsMinor > 0n ? otherDeductionsMinor : 0n),
      accounts: input.accounts,
    });

    if (!plan.valid) {
      throw domainError(plan.errorCode ?? 'PAYROLL_GL_INVALID', plan.errorMessage ?? 'Payroll GL posting invalid.');
    }

    const entry = await createJournalEntryTransactional(
      actor,
      {
        accountingPeriodId: period.id,
        entryDate: new Date().toISOString().slice(0, 10),
        journalType: 'PAYROLL',
        currencyCode: 'LAK',
        exchangeRate: '1.000000',
        referenceNo: run.run_code,
        sourceModule: 'HRM_PAYROLL',
        sourceEntityType: 'PAYROLL_RUN',
        sourceEntityId: run.id,
        idempotencyKey: plan.idempotencyKey,
        descriptionLo: `ລົງບັນຊີເງິນເດືອນລວມ ${run.run_code} (ແຍກຈາກການຢືນຢັນໂອນເງິນທະນາຄານ)`,
        descriptionEn: `Aggregated Payroll GL Posting ${run.run_code} (payment confirmation separate)`,
        autoPost: true,
        allowControlAccountPosting: true,
        lines: plan.lines,
      },
      tx,
    );

    await enqueueTransactionalOutbox(tx, {
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      topic: plan.outboxEvent.topic,
      idempotencyKey: plan.idempotencyKey,
      payloadJson: { ...plan.outboxEvent.payloadJson, journalEntryId: entry.id },
      actorUserId: actor.id,
      status: 'PROCESSED',
    });

    await tx
      .insert(idempotencyRecords)
      .values({
        organizationId: actor.organizationId,
        scope: 'PAYROLL_TO_GL',
        idempotencyKey: plan.idempotencyKey,
        requestHash: buildPayloadHash({ payrollRunId: run.id, periodId: period.id }),
        responseStatus: 201,
        responseEntityId: entry.id,
        responsePayloadJson: { journalNumber: entry.journalNumber, totalDebitBase: entry.totalDebitBase },
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .onConflictDoNothing();

    return entry;
  });
}

// ============================================================================
// 3. FINANCE & TREASURY (BANKS, CASH TX, PAYMENT REQUESTS, PAYMENTS, ADVANCES)
// ============================================================================

export async function listBankAccounts(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.organizationId, actor.organizationId))
    .orderBy(bankAccounts.accountCode);
  return rows
    .filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId }))
    .map((r) => toBankAccountDto(r));
}

export async function createBankAccount(
  actor: ErpActor,
  input: {
    accountCode: string;
    bankName: string;
    branchName?: string;
    accountNameLo: string;
    accountNameEn?: string;
    accountNumberRaw: string;
    accountCategory?: 'BANK' | 'CASH_BOX';
    currencyCode?: string;
    glAccountId?: string | null;
    officeId?: string | null;
    openingBalance?: string;
  },
) {
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null });
  const encrypted = await encryptSecretEnvelopeAsync(input.accountNumberRaw.trim(), `bank:${input.accountCode.trim()}`, {
    domain: 'hr_private',
  });
  const opening = formatMinorUnits(parseMinorUnits(input.openingBalance ?? '0'));

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(bankAccounts)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        accountCode: input.accountCode.trim().toUpperCase(),
        bankName: input.bankName.trim(),
        branchName: input.branchName?.trim() ?? '',
        accountNameLo: input.accountNameLo.trim(),
        accountNameEn: (input.accountNameEn ?? input.accountNameLo).trim(),
        accountNumberMasked: maskAccountNumber(input.accountNumberRaw),
        accountNumberEncrypted: encrypted,
        accountCategory: input.accountCategory ?? 'BANK',
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        glAccountId: input.glAccountId ?? null,
        openingBalance: opening,
        currentBalance: opening,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: 'BANK_ACCOUNT_CREATED',
        entityType: 'bank_accounts',
        entityId: created.id,
        summaryLo: `ເພີ່ມບັນຊີທະນາຄານ/ເງິນສົດ ${created.accountCode}`,
        summaryEn: `Created bank/cash account ${created.accountCode}`,
      },
      tx,
    );

    return toBankAccountDto(created);
  });
}

export async function listCashTransactions(actor: ErpActor, limit = 100) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(cashTransactions)
    .where(eq(cashTransactions.organizationId, actor.organizationId))
    .orderBy(desc(cashTransactions.transactionDate), desc(cashTransactions.createdAt))
    .limit(limit);
  return rows.filter((r) =>
    isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }),
  );
}

export async function createCashTransaction(
  actor: ErpActor,
  input: {
    transactionType: 'RECEIPT' | 'PAYMENT' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'PETTY_CASH';
    bankAccountId: string;
    counterpartyBankAccountId?: string | null;
    transactionDate: string;
    currencyCode?: string;
    exchangeRate?: string;
    amountOriginal: string;
    counterpartyName?: string;
    counterAccountId?: string | null;
    description?: string;
    referenceNo?: string;
    officeId?: string | null;
    departmentId?: string | null;
  },
) {
  const scope = resolveErpDataScope(actor);
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null, departmentId: input.departmentId ?? null });

  return db.transaction(async (tx) => {
    const lockedBank = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      currency_code: string;
      current_balance: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, currency_code, current_balance, version
          FROM bank_accounts
          WHERE id = ${input.bankAccountId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const bank = lockedBank.rows[0];
    if (!bank) throw domainError('NOT_FOUND', 'Bank or cash account not found.', 404);
    assertRecordWithinScope(scope, { organizationId: bank.organization_id, officeId: bank.office_id }, 'Bank account');

    const rate = input.exchangeRate ?? '1.000000';
    const amtOrigMinor = parseMinorUnits(input.amountOriginal);
    if (amtOrigMinor <= 0n) throw domainError('INVALID_AMOUNT', 'Transaction amount must be positive.');
    const amtBaseMinor = convertToBaseMinorUnits(formatMinorUnits(amtOrigMinor), rate);

    const isInflow = input.transactionType === 'RECEIPT' || input.transactionType === 'TRANSFER_IN';
    const nextBalance = parseMinorUnits(bank.current_balance) + (isInflow ? amtBaseMinor : -amtBaseMinor);
    if (!isInflow && nextBalance < 0n) {
      throw domainError('INSUFFICIENT_FUNDS', 'Insufficient bank/cash balance for disbursement.', 409);
    }

    const [created] = await tx
      .insert(cashTransactions)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId ?? bank.office_id,
        departmentId: target.departmentId,
        voucherNumber: makeCode(isInflow ? 'RV' : 'PV'),
        transactionType: input.transactionType,
        bankAccountId: bank.id,
        counterpartyBankAccountId: input.counterpartyBankAccountId ?? null,
        transactionDate: input.transactionDate,
        currencyCode: (input.currencyCode ?? bank.currency_code).toUpperCase(),
        exchangeRate: rate,
        amountOriginal: formatMinorUnits(amtOrigMinor),
        amountBase: formatMinorUnits(amtBaseMinor),
        counterpartyName: input.counterpartyName?.trim() ?? '',
        counterAccountId: input.counterAccountId ?? null,
        description: input.description?.trim() ?? '',
        referenceNo: input.referenceNo?.trim() ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    const [updatedBank] = await tx
      .update(bankAccounts)
      .set({
        currentBalance: formatMinorUnits(nextBalance),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: bank.version + 1,
      })
      .where(and(eq(bankAccounts.id, bank.id), eq(bankAccounts.version, bank.version)))
      .returning();
    if (!updatedBank) throw domainError('CONCURRENT_MODIFICATION', 'Bank account modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: `CASH_TX_${input.transactionType}`,
        entityType: 'cash_transactions',
        entityId: created.id,
        summaryLo: `ບັນທຶກ ${created.voucherNumber} (${created.amountBase} LAK)`,
        summaryEn: `Recorded ${input.transactionType} ${created.voucherNumber} (${created.amountBase} LAK)`,
      },
      tx,
    );

    return created;
  });
}

export async function listPaymentRequests(actor: ErpActor, limit = 100) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(paymentRequests)
    .where(eq(paymentRequests.organizationId, actor.organizationId))
    .orderBy(desc(paymentRequests.createdAt))
    .limit(limit);
  return rows.filter((r) =>
    isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }),
  );
}

export async function createPaymentRequest(
  actor: ErpActor,
  input: {
    requestType?: string;
    payeeType?: string;
    payeeId?: string;
    payeeName: string;
    currencyCode?: string;
    exchangeRate?: string;
    requestedAmount: string;
    dueDate?: string | null;
    purpose: string;
    budgetLineId?: string | null;
    sourceEntityType?: string;
    sourceEntityId?: string;
    officeId?: string | null;
    departmentId?: string | null;
  },
) {
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null, departmentId: input.departmentId ?? null });
  const rate = input.exchangeRate ?? '1.000000';
  const reqOrig = parseMinorUnits(input.requestedAmount);
  if (reqOrig <= 0n) throw domainError('INVALID_AMOUNT', 'Requested payment amount must be positive.');
  const reqBase = convertToBaseMinorUnits(formatMinorUnits(reqOrig), rate);

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(paymentRequests)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
        requestNumber: makeCode('PAYREQ'),
        requestType: input.requestType ?? 'SUPPLIER_PAYMENT',
        payeeType: input.payeeType ?? 'SUPPLIER',
        payeeId: input.payeeId ?? '',
        payeeName: input.payeeName.trim(),
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        exchangeRate: rate,
        requestedAmount: formatMinorUnits(reqOrig),
        requestedAmountBase: formatMinorUnits(reqBase),
        dueDate: input.dueDate ?? null,
        purpose: input.purpose.trim(),
        budgetLineId: input.budgetLineId ?? null,
        sourceEntityType: input.sourceEntityType ?? '',
        sourceEntityId: input.sourceEntityId ?? '',
        requestedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'SUBMITTED',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: 'PAYMENT_REQUEST_SUBMITTED',
        entityType: 'payment_requests',
        entityId: created.id,
        summaryLo: `ສ້າງໃບຂໍເບີກຈ່າຍ ${created.requestNumber} (${created.requestedAmountBase} LAK)`,
        summaryEn: `Submitted payment request ${created.requestNumber} (${created.requestedAmountBase} LAK)`,
      },
      tx,
    );

    return created;
  });
}

export async function decidePaymentRequest(
  actor: ErpActor,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  reason = '',
) {
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      requested_by_user_id: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, requested_by_user_id, status, version
          FROM payment_requests
          WHERE id = ${id} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const existing = locked.rows[0];
    if (!existing) throw domainError('NOT_FOUND', 'Payment request not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: existing.organization_id, officeId: existing.office_id, departmentId: existing.department_id },
      'Payment request',
    );
    if (existing.requested_by_user_id === actor.id) {
      throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: requester cannot approve their own payment request.', 403);
    }
    if (existing.status !== 'SUBMITTED' && existing.status !== 'DRAFT') {
      throw domainError('INVALID_STATUS', `Payment request is already ${existing.status}.`, 409);
    }
    if (decision === 'REJECTED' && reason.trim().length < 3) {
      throw domainError('REASON_REQUIRED', 'Rejection reason is required.');
    }

    const [updated] = await tx
      .update(paymentRequests)
      .set({
        status: decision,
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        decisionReason: reason.trim(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: existing.version + 1,
      })
      .where(and(eq(paymentRequests.id, id), eq(paymentRequests.version, existing.version)))
      .returning();

    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Payment request modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: existing.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: `PAYMENT_REQUEST_${decision}`,
        entityType: 'payment_requests',
        entityId: updated.id,
        summaryLo: `${decision === 'APPROVED' ? 'ອະນຸມັດ' : 'ປະຕິເສດ'} ໃບຂໍເບີກຈ່າຍ ${updated.requestNumber}`,
        summaryEn: `${decision} payment request ${updated.requestNumber}`,
      },
      tx,
    );

    return updated;
  });
}

export async function listPayments(actor: ErpActor, limit = 100) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.organizationId, actor.organizationId))
    .orderBy(desc(payments.paymentDate), desc(payments.createdAt))
    .limit(limit);
  return rows.filter((r) =>
    isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }),
  );
}

/**
 * Payment confirmation is strictly separated from payment request approval and NEVER initiates automatic bank transfers.
 */
export async function confirmPaymentDisbursement(
  actor: ErpActor,
  input: {
    paymentRequestId: string;
    bankAccountId: string;
    paymentMethod?: string;
    paymentDate: string;
    bankReferenceNo: string;
    notes?: string;
  },
) {
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const lockedReq = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      currency_code: string;
      exchange_rate: string;
      requested_amount: string;
      requested_amount_base: string;
      requested_by_user_id: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, currency_code, exchange_rate, requested_amount, requested_amount_base, requested_by_user_id, status, version
          FROM payment_requests
          WHERE id = ${input.paymentRequestId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const reqRow = lockedReq.rows[0];
    if (!reqRow) throw domainError('NOT_FOUND', 'Payment request not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: reqRow.organization_id, officeId: reqRow.office_id, departmentId: reqRow.department_id },
      'Payment request',
    );
    if (reqRow.status !== 'APPROVED') {
      throw domainError('INVALID_STATUS', 'Only APPROVED payment requests can be confirmed as paid.', 409);
    }
    if (reqRow.requested_by_user_id === actor.id) {
      throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: requester cannot confirm payment for their own request.', 403);
    }

    const lockedBank = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      current_balance: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, current_balance, version
          FROM bank_accounts
          WHERE id = ${input.bankAccountId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const bank = lockedBank.rows[0];
    if (!bank) throw domainError('NOT_FOUND', 'Bank account not found.', 404);

    const paidBase = parseMinorUnits(reqRow.requested_amount_base);
    const nextBalance = parseMinorUnits(bank.current_balance) - paidBase;
    if (nextBalance < 0n) {
      throw domainError('INSUFFICIENT_FUNDS', 'Insufficient bank balance to confirm disbursement.', 409);
    }

    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId: reqRow.organization_id,
        officeId: reqRow.office_id ?? actor.officeId,
        departmentId: reqRow.department_id ?? actor.departmentId,
        paymentNumber: makeCode('PAY'),
        paymentRequestId: reqRow.id,
        bankAccountId: bank.id,
        paymentMethod: input.paymentMethod ?? 'BANK_TRANSFER',
        paymentDate: input.paymentDate,
        currencyCode: reqRow.currency_code,
        exchangeRate: reqRow.exchange_rate,
        paidAmount: reqRow.requested_amount,
        paidAmountBase: reqRow.requested_amount_base,
        bankReferenceNo: input.bankReferenceNo.trim(),
        confirmedByUserId: actor.id,
        notes: input.notes?.trim() ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'CONFIRMED',
      })
      .returning();

    const [paidReq] = await tx
      .update(paymentRequests)
      .set({ status: 'PAID', updatedBy: actor.id, updatedAt: new Date(), version: reqRow.version + 1 })
      .where(and(eq(paymentRequests.id, reqRow.id), eq(paymentRequests.version, reqRow.version)))
      .returning();
    if (!paidReq) throw domainError('CONCURRENT_MODIFICATION', 'Payment request modified concurrently.', 409);

    const [updBank] = await tx
      .update(bankAccounts)
      .set({ currentBalance: formatMinorUnits(nextBalance), updatedBy: actor.id, updatedAt: new Date(), version: bank.version + 1 })
      .where(and(eq(bankAccounts.id, bank.id), eq(bankAccounts.version, bank.version)))
      .returning();
    if (!updBank) throw domainError('CONCURRENT_MODIFICATION', 'Bank account modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: reqRow.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: 'PAYMENT_CONFIRMED',
        entityType: 'payments',
        entityId: payment.id,
        summaryLo: `ຢືນຢັນການຈ່າຍເງິນ ${payment.paymentNumber} (${payment.paidAmountBase} LAK, Ref: ${payment.bankReferenceNo})`,
        summaryEn: `Confirmed payment ${payment.paymentNumber} (${payment.paidAmountBase} LAK, Ref: ${payment.bankReferenceNo})`,
      },
      tx,
    );

    return payment;
  });
}

export async function listCashAdvances(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(cashAdvances)
    .where(eq(cashAdvances.organizationId, actor.organizationId))
    .orderBy(desc(cashAdvances.advanceDate));
  return rows.filter((r) =>
    isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }),
  );
}

export async function createCashAdvance(
  actor: ErpActor,
  input: { advanceDate: string; expectedSettlementDate?: string | null; amountBase: string; purpose: string; officeId?: string | null; departmentId?: string | null },
) {
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null, departmentId: input.departmentId ?? null });
  const amt = parseMinorUnits(input.amountBase);
  if (amt <= 0n) throw domainError('INVALID_AMOUNT', 'Cash advance amount must be positive.');
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(cashAdvances)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
        advanceNumber: makeCode('ADV'),
        requesterUserId: actor.id,
        advanceDate: input.advanceDate,
        expectedSettlementDate: input.expectedSettlementDate ?? null,
        currencyCode: 'LAK',
        amountBase: formatMinorUnits(amt),
        purpose: input.purpose.trim(),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'SUBMITTED',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: 'CASH_ADVANCE_SUBMITTED',
        entityType: 'cash_advances',
        entityId: created.id,
        summaryLo: `ຂໍເບີກເງິນລ່ວງໜ້າ ${created.advanceNumber}`,
        summaryEn: `Submitted cash advance ${created.advanceNumber}`,
      },
      tx,
    );

    return created;
  });
}

export async function createBankReconciliation(
  actor: ErpActor,
  input: { bankAccountId: string; statementDate: string; statementClosingBalance: string; matchedTransactionIds?: string[]; notes?: string },
) {
  return db.transaction(async (tx) => {
    const [bank] = await tx
      .select()
      .from(bankAccounts)
      .where(and(eq(bankAccounts.id, input.bankAccountId), eq(bankAccounts.organizationId, actor.organizationId)));
    if (!bank) throw domainError('NOT_FOUND', 'Bank account not found.', 404);
    const stmt = parseMinorUnits(input.statementClosingBalance);
    const book = parseMinorUnits(bank.currentBalance);
    const variance = stmt - book;

    const [created] = await tx
      .insert(bankReconciliations)
      .values({
        organizationId: bank.organizationId,
        officeId: bank.officeId ?? actor.officeId,
        bankAccountId: bank.id,
        statementDate: input.statementDate,
        statementClosingBalance: formatMinorUnits(stmt),
        bookClosingBalance: formatMinorUnits(book),
        varianceAmount: formatMinorUnits(variance),
        matchedTransactionIdsJson: input.matchedTransactionIds ?? [],
        reconciledByUserId: actor.id,
        notes: input.notes?.trim() ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: variance === 0n ? 'RECONCILED' : 'DRAFT',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: bank.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'FINANCE',
        action: 'BANK_RECONCILIATION_CREATED',
        entityType: 'bank_reconciliations',
        entityId: created.id,
        summaryLo: `ກະທົບຍອດບັນຊີທະນາຄານ ${bank.accountCode}`,
        summaryEn: `Recorded bank reconciliation for ${bank.accountCode}`,
      },
      tx,
    );

    return created;
  });
}

export async function listBankReconciliations(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(bankReconciliations)
    .where(eq(bankReconciliations.organizationId, actor.organizationId))
    .orderBy(desc(bankReconciliations.statementDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId }));
}

// ============================================================================
// 4. BUDGET MANAGEMENT (TRANSACTIONAL RESERVATIONS, RELEASES, REVISIONS)
// ============================================================================

export async function listBudgetsWithLines(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const [allBudgets, allLines] = await Promise.all([
    db.select().from(budgets).where(eq(budgets.organizationId, actor.organizationId)).orderBy(desc(budgets.createdAt)),
    db.select().from(budgetLines).where(eq(budgetLines.organizationId, actor.organizationId)).orderBy(budgetLines.createdAt),
  ]);
  const scopedBudgets = allBudgets.filter((b) =>
    isRecordWithinScope(scope, { organizationId: b.organizationId, officeId: b.officeId, departmentId: b.departmentId }),
  );
  const lineMap = new Map<string, Array<typeof allLines[number] & { availableBase: string }>>();
  for (const l of allLines) {
    if (!isRecordWithinScope(scope, { organizationId: l.organizationId, officeId: l.officeId, departmentId: l.departmentId })) {
      continue;
    }
    const calc = computeBudgetAvailableMinor({
      allocatedBase: l.allocatedBase,
      revisedBase: l.revisedBase,
      reservedBase: l.reservedBase,
      committedBase: l.committedBase,
      actualBase: l.actualBase,
    });
    const arr = lineMap.get(l.budgetId) ?? [];
    arr.push({ ...l, availableBase: formatMinorUnits(calc.availableMinor) });
    lineMap.set(l.budgetId, arr);
  }
  return scopedBudgets.map((b) => ({ ...b, lines: lineMap.get(b.id) ?? [] }));
}

export async function createBudgetWithLines(
  actor: ErpActor,
  input: {
    budgetCode: string;
    fiscalYearId: string;
    nameLo: string;
    nameEn: string;
    budgetScope?: string;
    officeId?: string | null;
    departmentId?: string | null;
    lines: Array<{ accountId: string; costCenterId?: string | null; lineNameLo: string; lineNameEn?: string; allocatedBase: string }>;
  },
) {
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null, departmentId: input.departmentId ?? null });
  return db.transaction(async (tx) => {
    let totalMinor = 0n;
    for (const l of input.lines) {
      totalMinor += parseMinorUnits(l.allocatedBase);
    }

    const [budget] = await tx
      .insert(budgets)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
        budgetCode: input.budgetCode.trim().toUpperCase(),
        fiscalYearId: input.fiscalYearId,
        nameLo: input.nameLo.trim(),
        nameEn: input.nameEn.trim(),
        budgetScope: input.budgetScope ?? 'DEPARTMENT',
        currencyCode: 'LAK',
        totalBudgetBase: formatMinorUnits(totalMinor),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'APPROVED',
        approvedByUserId: actor.id,
        approvedAt: new Date(),
      })
      .returning();

    const createdLines = [];
    for (const l of input.lines) {
      const alloc = formatMinorUnits(parseMinorUnits(l.allocatedBase));
      const [line] = await tx
        .insert(budgetLines)
        .values({
          organizationId: target.organizationId,
          officeId: target.officeId,
          departmentId: target.departmentId,
          budgetId: budget.id,
          accountId: l.accountId,
          costCenterId: l.costCenterId ?? null,
          lineNameLo: l.lineNameLo.trim(),
          lineNameEn: (l.lineNameEn ?? l.lineNameLo).trim(),
          allocatedBase: alloc,
          revisedBase: alloc,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        })
        .returning();
      createdLines.push(line);
    }

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'BUDGET',
        action: 'BUDGET_CREATED',
        entityType: 'budgets',
        entityId: budget.id,
        summaryLo: `ສ້າງງົບປະມານ ${budget.budgetCode} (${budget.totalBudgetBase} LAK)`,
        summaryEn: `Created budget ${budget.budgetCode} (${budget.totalBudgetBase} LAK)`,
      },
      tx,
    );

    return { ...budget, lines: createdLines };
  });
}

/**
 * Concurrency-safe PostgreSQL transactional budget reservation (`SELECT ... FOR UPDATE`).
 * Supports participating in a parent transaction (`existingTx`) for atomic PR/PO workflows.
 */
export async function reserveBudgetTransactional(
  actor: ErpActor,
  input: {
    budgetLineId: string;
    sourceEntityType: string;
    sourceEntityId: string;
    amountBase: string;
    allowOverride?: boolean;
    overrideReason?: string;
  },
  existingTx?: DrizzleTx,
) {
  const runInTx = async (tx: DrizzleTx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      allocated_base: string;
      revised_base: string;
      reserved_base: string;
      committed_base: string;
      actual_base: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, allocated_base, revised_base, reserved_base, committed_base, actual_base, version
          FROM budget_lines
          WHERE id = ${input.budgetLineId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );

    const row = locked.rows[0];
    if (!row) throw domainError('NOT_FOUND', 'Budget line not found.', 404);

    const evalRes = evaluateBudgetReservation(
      {
        allocatedBase: row.allocated_base,
        revisedBase: row.revised_base,
        reservedBase: row.reserved_base,
        committedBase: row.committed_base,
        actualBase: row.actual_base,
      },
      input.amountBase,
      Boolean(input.allowOverride),
    );

    if (!evalRes.allowed) {
      throw domainError('BUDGET_EXCEEDED', evalRes.reason, 409);
    }

    const [reservation] = await tx
      .insert(budgetReservations)
      .values({
        organizationId: row.organization_id,
        officeId: row.office_id ?? actor.officeId,
        departmentId: row.department_id ?? actor.departmentId,
        budgetLineId: row.id,
        sourceEntityType: input.sourceEntityType,
        sourceEntityId: input.sourceEntityId,
        stage: 'RESERVED',
        amountBase: formatMinorUnits(parseMinorUnits(input.amountBase)),
        isOverride: evalRes.requiresOverride,
        overrideApprovedByUserId: evalRes.requiresOverride ? actor.id : null,
        overrideReason: input.overrideReason?.trim() ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    const [updLine] = await tx
      .update(budgetLines)
      .set({
        reservedBase: evalRes.newReservedBase,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: row.version + 1,
      })
      .where(and(eq(budgetLines.id, row.id), eq(budgetLines.version, row.version)))
      .returning();
    if (!updLine) throw domainError('CONCURRENT_MODIFICATION', 'Budget line modified concurrently.', 409);

    return { reservation, availableAfterBase: evalRes.availableAfterBase };
  };

  if (existingTx) return runInTx(existingTx);
  return db.transaction(runInTx);
}

export async function releaseOrTransitionBudgetReservation(
  actor: ErpActor,
  sourceEntityType: string,
  sourceEntityId: string,
  action: 'RELEASE' | 'COMMIT' | 'CONSUME',
  existingTx?: DrizzleTx,
) {
  const runInTx = async (tx: DrizzleTx) => {
    const lockedRes = await tx.execute<{
      id: string;
      organization_id: string;
      budget_line_id: string;
      stage: string;
      amount_base: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, budget_line_id, stage, amount_base, version
          FROM budget_reservations
          WHERE organization_id = ${actor.organizationId}
            AND source_entity_type = ${sourceEntityType}
            AND source_entity_id = ${sourceEntityId}
            AND status = 'ACTIVE'
          FOR UPDATE`,
    );
    const resRow = lockedRes.rows[0];
    if (!resRow) return null;

    const locked = await tx.execute<{
      id: string;
      allocated_base: string;
      revised_base: string;
      reserved_base: string;
      committed_base: string;
      actual_base: string;
      version: number;
    }>(
      sql`SELECT id, allocated_base, revised_base, reserved_base, committed_base, actual_base, version
          FROM budget_lines
          WHERE id = ${resRow.budget_line_id} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );

    const line = locked.rows[0];
    if (!line) return null;

    const fromStage = resRow.stage === 'COMMITTED' ? 'COMMITTED' : 'RESERVED';
    const nextState = transitionBudgetStage(
      {
        allocatedBase: line.allocated_base,
        revisedBase: line.revised_base,
        reservedBase: line.reserved_base,
        committedBase: line.committed_base,
        actualBase: line.actual_base,
      },
      fromStage,
      action,
      resRow.amount_base,
    );

    const [updLine] = await tx
      .update(budgetLines)
      .set({
        reservedBase: nextState.reservedBase,
        committedBase: nextState.committedBase,
        actualBase: nextState.actualBase,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: line.version + 1,
      })
      .where(and(eq(budgetLines.id, line.id), eq(budgetLines.version, line.version)))
      .returning();
    if (!updLine) throw domainError('CONCURRENT_MODIFICATION', 'Budget line modified concurrently.', 409);

    const nextStage = action === 'RELEASE' ? 'RELEASED' : action === 'COMMIT' ? 'COMMITTED' : 'CONSUMED';
    const nextStatus = action === 'COMMIT' ? 'ACTIVE' : nextStage;

    const [updatedRes] = await tx
      .update(budgetReservations)
      .set({
        stage: nextStage,
        status: nextStatus,
        releasedAt: action === 'RELEASE' ? new Date() : null,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: resRow.version + 1,
      })
      .where(and(eq(budgetReservations.id, resRow.id), eq(budgetReservations.version, resRow.version)))
      .returning();

    return updatedRes;
  };

  if (existingTx) return runInTx(existingTx);
  return db.transaction(runInTx);
}

export async function reviseBudgetLine(
  actor: ErpActor,
  budgetLineId: string,
  deltaAmountBase: string,
  reason: string,
) {
  if (!reason || reason.trim().length < 5) throw domainError('REASON_REQUIRED', 'Budget revision reason is required.');
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      allocated_base: string;
      revised_base: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, allocated_base, revised_base, version
          FROM budget_lines
          WHERE id = ${budgetLineId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const line = locked.rows[0];
    if (!line) throw domainError('NOT_FOUND', 'Budget line not found.', 404);
    const prev = parseMinorUnits(line.revised_base) > 0n ? parseMinorUnits(line.revised_base) : parseMinorUnits(line.allocated_base);
    const delta = parseMinorUnits(deltaAmountBase);
    const nextAmt = prev + delta;
    if (nextAmt < 0n) throw domainError('INVALID_AMOUNT', 'Revised budget cannot be negative.');

    const [rev] = await tx
      .insert(budgetRevisions)
      .values({
        organizationId: line.organization_id,
        officeId: line.office_id,
        departmentId: line.department_id,
        budgetLineId: line.id,
        revisionType: delta >= 0n ? 'INCREASE' : 'DECREASE',
        previousAmountBase: formatMinorUnits(prev),
        deltaAmountBase: formatMinorUnits(delta),
        newAmountBase: formatMinorUnits(nextAmt),
        reason: reason.trim(),
        approvedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'APPROVED',
      })
      .returning();

    const [updLine] = await tx
      .update(budgetLines)
      .set({ revisedBase: formatMinorUnits(nextAmt), updatedBy: actor.id, updatedAt: new Date(), version: line.version + 1 })
      .where(and(eq(budgetLines.id, line.id), eq(budgetLines.version, line.version)))
      .returning();
    if (!updLine) throw domainError('CONCURRENT_MODIFICATION', 'Budget line modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: line.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'BUDGET',
        action: 'BUDGET_LINE_REVISED',
        entityType: 'budget_revisions',
        entityId: rev.id,
        summaryLo: `ປັບປຸງງົບປະມານ ${formatMinorUnits(delta)} LAK`,
        summaryEn: `Revised budget line by ${formatMinorUnits(delta)} LAK`,
        metadataJson: { budgetLineId: line.id, previous: formatMinorUnits(prev), next: formatMinorUnits(nextAmt), reason: reason.trim() },
      },
      tx,
    );

    return rev;
  });
}

// ============================================================================
// 5. FINANCIAL EXECUTIVE DASHBOARD (100% REAL DATABASE AGGREGATION, ABAC SCOPED)
// ============================================================================

export async function getFinanceDashboardData(actor: ErpActor): Promise<FinanceDashboardPayload> {
  const scope = resolveErpDataScope(actor);
  const orgId = actor.organizationId;

  const [
    allBanks,
    allArInvoices,
    allApInvoices,
    coa,
    allPostedJournals,
    allJournalLines,
    rawBudgetLines,
    allPayReqs,
    allPrs,
    allDraftJournals,
    allPayrollRuns,
    payrollLinks,
    allStockBalances,
    allProducts,
    allDepts,
    allOffices,
    allSuppliers,
    allWarehouses,
  ] = await Promise.all([
    db.select().from(bankAccounts).where(eq(bankAccounts.organizationId, orgId)),
    db.select().from(invoices).where(eq(invoices.organizationId, orgId)),
    db.select().from(supplierInvoices).where(eq(supplierInvoices.organizationId, orgId)),
    db.select().from(chartOfAccounts).where(eq(chartOfAccounts.organizationId, orgId)),
    db.select().from(journalEntries).where(and(eq(journalEntries.organizationId, orgId), inArray(journalEntries.status, ['POSTED', 'REVERSED']))),
    db.select().from(journalLines).where(eq(journalLines.organizationId, orgId)),
    db.select().from(budgetLines).where(eq(budgetLines.organizationId, orgId)),
    db.select().from(paymentRequests).where(and(eq(paymentRequests.organizationId, orgId), eq(paymentRequests.status, 'SUBMITTED'))),
    db.select().from(purchaseRequests).where(and(eq(purchaseRequests.organizationId, orgId), eq(purchaseRequests.status, 'SUBMITTED'))),
    db.select().from(journalEntries).where(and(eq(journalEntries.organizationId, orgId), eq(journalEntries.status, 'DRAFT'))),
    db.select().from(payrollRuns).where(eq(payrollRuns.organizationId, orgId)),
    db.select().from(accountingSourceLinks).where(and(eq(accountingSourceLinks.organizationId, orgId), eq(accountingSourceLinks.sourceEntityType, 'PAYROLL_RUN'))),
    db.select().from(stockBalances).where(eq(stockBalances.organizationId, orgId)),
    db.select().from(products).where(eq(products.organizationId, orgId)),
    db.select().from(departments).where(eq(departments.organizationId, orgId)),
    db.select().from(offices).where(eq(offices.organizationId, orgId)),
    db.select().from(suppliers).where(eq(suppliers.organizationId, orgId)),
    db.select().from(warehouses).where(eq(warehouses.organizationId, orgId)),
  ]);

  const banks = allBanks.filter((b) => isRecordWithinScope(scope, { organizationId: b.organizationId, officeId: b.officeId }));
  const arInvoices = allArInvoices.filter((i) => isRecordWithinScope(scope, { organizationId: i.organizationId, officeId: i.officeId, departmentId: i.departmentId }));
  const apInvoices = allApInvoices.filter((i) => isRecordWithinScope(scope, { organizationId: i.organizationId, officeId: i.officeId, departmentId: i.departmentId }));
  const postedJournals = allPostedJournals.filter((j) => isRecordWithinScope(scope, { organizationId: j.organizationId, officeId: j.officeId, departmentId: j.departmentId }));
  const allBudgetLines = rawBudgetLines.filter((b) => isRecordWithinScope(scope, { organizationId: b.organizationId, officeId: b.officeId, departmentId: b.departmentId }));
  const payReqs = allPayReqs.filter((p) => isRecordWithinScope(scope, { organizationId: p.organizationId, officeId: p.officeId, departmentId: p.departmentId }));
  const prs = allPrs.filter((p) => isRecordWithinScope(scope, { organizationId: p.organizationId, officeId: p.officeId, departmentId: p.departmentId }));
  const draftJournals = allDraftJournals.filter((j) => isRecordWithinScope(scope, { organizationId: j.organizationId, officeId: j.officeId, departmentId: j.departmentId }));

  const whOfficeMap = new Map(allWarehouses.map((w) => [w.id, w.officeId]));
  const scopedStockBalances = allStockBalances.filter((sb) =>
    isRecordWithinScope(scope, { organizationId: sb.organizationId, officeId: whOfficeMap.get(sb.warehouseId) ?? null }),
  );

  let cashTotal = 0n;
  for (const b of banks) cashTotal += parseMinorUnits(b.currentBalance);

  let arOutstanding = 0n;
  for (const inv of arInvoices) {
    if (!['CANCELLED', 'DRAFT'].includes(inv.status)) arOutstanding += parseMinorUnits(inv.outstandingBase);
  }

  let apOutstanding = 0n;
  for (const sinv of apInvoices) {
    if (!['CANCELLED', 'DRAFT'].includes(sinv.status)) apOutstanding += parseMinorUnits(sinv.outstandingBase);
  }

  const postedIdSet = new Set(postedJournals.map((j) => j.id));
  const postedEntryMap = new Map(postedJournals.map((j) => [j.id, j]));
  const coaMap = new Map(coa.map((c) => [c.id, c]));

  let revenueYtd = 0n;
  let expenseYtd = 0n;
  const monthlyMap = new Map<string, { rev: bigint; exp: bigint }>();

  for (const l of allJournalLines) {
    if (!postedIdSet.has(l.journalEntryId)) continue;
    const acc = coaMap.get(l.accountId);
    if (!acc) continue;
    const entry = postedEntryMap.get(l.journalEntryId);
    const monthKey = entry?.entryDate?.slice(0, 7) ?? 'N/A';
    const m = monthlyMap.get(monthKey) ?? { rev: 0n, exp: 0n };
    const dr = parseMinorUnits(l.debitBase);
    const cr = parseMinorUnits(l.creditBase);
    if (acc.accountType === 'REVENUE') {
      const net = cr - dr;
      revenueYtd += net;
      m.rev += net;
    } else if (acc.accountType === 'EXPENSE') {
      const net = dr - cr;
      expenseYtd += net;
      m.exp += net;
    }
    monthlyMap.set(monthKey, m);
  }

  let budAlloc = 0n;
  let budRes = 0n;
  let budCom = 0n;
  let budAct = 0n;
  for (const bl of allBudgetLines) {
    const eff = parseMinorUnits(bl.revisedBase) > 0n ? parseMinorUnits(bl.revisedBase) : parseMinorUnits(bl.allocatedBase);
    budAlloc += eff;
    budRes += parseMinorUnits(bl.reservedBase);
    budCom += parseMinorUnits(bl.committedBase);
    budAct += parseMinorUnits(bl.actualBase);
  }

  const postedPayrollIds = new Set(payrollLinks.map((p) => p.sourceEntityId));
  const unpostedPayrollRunsCount = scope.scopeLevel === 'ORG'
    ? allPayrollRuns.filter((r) => ['APPROVED', 'FINALIZED'].includes(r.status) && !postedPayrollIds.has(r.id)).length
    : 0;

  const prodMap = new Map(allProducts.map((p) => [p.id, p]));
  let lowStockItemsCount = 0;
  for (const sb of scopedStockBalances) {
    const p = prodMap.get(sb.productId);
    if (p && Number(sb.onHandQuantity) <= Number(p.reorderPoint) && Number(p.reorderPoint) > 0) {
      lowStockItemsCount += 1;
    }
  }

  const scopedDepts = scope.departmentId ? allDepts.filter((d) => d.id === scope.departmentId) : allDepts;
  const deptSpendSummary = scopedDepts.map((d) => {
    let bSum = 0n;
    let aSum = 0n;
    for (const bl of allBudgetLines) {
      if (bl.departmentId === d.id) {
        bSum += parseMinorUnits(bl.revisedBase) > 0n ? parseMinorUnits(bl.revisedBase) : parseMinorUnits(bl.allocatedBase);
        aSum += parseMinorUnits(bl.actualBase);
      }
    }
    return {
      departmentId: d.id,
      code: d.code,
      nameLo: d.nameLo,
      nameEn: d.nameEn,
      budgetBase: formatMinorUnits(bSum),
      actualBase: formatMinorUnits(aSum),
    };
  });

  const scopedOffices = scope.officeId ? allOffices.filter((o) => o.id === scope.officeId) : allOffices;
  const officeSummary = scopedOffices.map((o) => {
    let oCash = 0n;
    for (const b of banks) if (b.officeId === o.id) oCash += parseMinorUnits(b.currentBalance);
    let oInv = 0n;
    for (const sb of scopedStockBalances) {
      if (whOfficeMap.get(sb.warehouseId) === o.id) oInv += parseMinorUnits(sb.totalValueBase);
    }
    return {
      officeId: o.id,
      code: o.code,
      nameLo: o.nameLo,
      nameEn: o.nameEn,
      cashBase: formatMinorUnits(oCash),
      inventoryValueBase: formatMinorUnits(oInv),
    };
  });

  const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
  const upcomingPayables = apInvoices
    .filter((i) => parseMinorUnits(i.outstandingBase) > 0n && !['CANCELLED', 'DRAFT'].includes(i.status))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 8)
    .map((i) => ({
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      supplierName: supMap.get(i.supplierId)?.nameLo ?? i.supplierId,
      dueDate: i.dueDate,
      outstandingBase: i.outstandingBase,
    }));

  const monthlyRevenueVsExpense = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      revenueBase: formatMinorUnits(v.rev),
      expenseBase: formatMinorUnits(v.exp),
    }));

  return {
    generatedAt: new Date().toISOString(),
    currencyCode: 'LAK',
    cashAndBankTotalBase: formatMinorUnits(cashTotal),
    arOutstandingBase: formatMinorUnits(arOutstanding),
    apOutstandingBase: formatMinorUnits(apOutstanding),
    revenueYtdBase: formatMinorUnits(revenueYtd),
    expenseYtdBase: formatMinorUnits(expenseYtd),
    netResultYtdBase: formatMinorUnits(revenueYtd - expenseYtd),
    budgetAllocatedBase: formatMinorUnits(budAlloc),
    budgetReservedBase: formatMinorUnits(budRes),
    budgetCommittedBase: formatMinorUnits(budCom),
    budgetActualBase: formatMinorUnits(budAct),
    budgetRemainingBase: formatMinorUnits(budAlloc - budRes - budCom - budAct),
    pendingPaymentRequestsCount: payReqs.length,
    pendingPurchaseRequestsCount: prs.length,
    pendingJournalsCount: draftJournals.length,
    unpostedPayrollRunsCount,
    lowStockItemsCount,
    monthlyRevenueVsExpense,
    departmentSpendSummary: deptSpendSummary,
    officeSummary,
    upcomingPayables,
    viewerRole: actor.roleCode,
  };
}

// ============================================================================
// 6. ALL 19 FINANCIAL & OPERATIONAL ERP REPORTS (ABAC SCOPED & RECONCILED)
// ============================================================================

export async function generateErpReport(
  actor: ErpActor,
  reportCode: ErpReportCode,
  filters: {
    startDate?: string;
    endDate?: string;
    officeId?: string;
    departmentId?: string;
    accountId?: string;
    customerId?: string;
    supplierId?: string;
  } = {},
): Promise<ErpReportResponse> {
  const generatedAt = new Date().toISOString();
  const asOfDate = filters.endDate ?? generatedAt.slice(0, 10);
  const scope = resolveErpDataScope(actor);
  const effectiveScope = resolveScopedQueryFilters(actor, {
    officeId: filters.officeId,
    departmentId: filters.departmentId,
  });
  const orgId = actor.organizationId;

  const matchesScope = (rec: { organizationId?: string | null; officeId?: string | null; departmentId?: string | null }) => {
    if (rec.organizationId && rec.organizationId !== orgId) return false;
    if (effectiveScope.officeId && rec.officeId && rec.officeId !== effectiveScope.officeId) return false;
    if (effectiveScope.officeId && !rec.officeId && scope.scopeLevel !== 'ORG') return false;
    if (effectiveScope.departmentId && rec.departmentId && rec.departmentId !== effectiveScope.departmentId) return false;
    if (effectiveScope.departmentId && !rec.departmentId && scope.scopeLevel !== 'ORG') return false;
    return true;
  };

  const [coa, postedJournals, allLines] = await Promise.all([
    db.select().from(chartOfAccounts).where(eq(chartOfAccounts.organizationId, orgId)).orderBy(chartOfAccounts.accountCode),
    db
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.organizationId, orgId), inArray(journalEntries.status, ['POSTED', 'REVERSED'])))
      .orderBy(journalEntries.entryDate),
    db.select().from(journalLines).where(eq(journalLines.organizationId, orgId)),
  ]);

  const scopedJournals = postedJournals.filter((j) => matchesScope(j));

  // Period-filtered journals (for P&L, GL, Journal Register, and Period column of TB)
  const filteredJournals = scopedJournals.filter((j) => {
    if (filters.startDate && j.entryDate < filters.startDate) return false;
    if (filters.endDate && j.entryDate > filters.endDate) return false;
    return true;
  });
  const filteredJournalMap = new Map(filteredJournals.map((j) => [j.id, j]));
  const filteredLines = allLines.filter((l) => filteredJournalMap.has(l.journalEntryId));

  // Cumulative up-to-asOfDate journals (for Balance Sheet & Trial Balance Closing)
  const asOfJournals = scopedJournals.filter((j) => j.entryDate <= asOfDate);
  const asOfJournalIds = new Set(asOfJournals.map((j) => j.id));
  const asOfLines = allLines.filter((l) => asOfJournalIds.has(l.journalEntryId));

  // Opening journals (strictly before startDate, when startDate is supplied)
  const openingJournalIds = new Set(
    filters.startDate ? scopedJournals.filter((j) => j.entryDate < filters.startDate!).map((j) => j.id) : [],
  );
  const openingLines = filters.startDate ? allLines.filter((l) => openingJournalIds.has(l.journalEntryId)) : [];

  const coaMap = new Map(coa.map((c) => [c.id, c]));
  const coaInputs = coa.map((c) => ({
    id: c.id,
    accountCode: c.accountCode,
    nameLo: c.nameLo,
    nameEn: c.nameEn,
    accountType: c.accountType as AccountType,
    normalBalance: c.normalBalance as 'DEBIT' | 'CREDIT',
  }));

  const periodTb = computeTrialBalance(
    coaInputs,
    filteredLines.map((l) => ({ accountId: l.accountId, debitBase: l.debitBase, creditBase: l.creditBase })),
  );
  const openingTb = computeTrialBalance(
    coaInputs,
    openingLines.map((l) => ({ accountId: l.accountId, debitBase: l.debitBase, creditBase: l.creditBase })),
  );
  const closingTb = computeTrialBalance(
    coaInputs,
    asOfLines.map((l) => ({ accountId: l.accountId, debitBase: l.debitBase, creditBase: l.creditBase })),
  );

  switch (reportCode) {
    case 'TRIAL_BALANCE': {
      const openingMap = new Map(openingTb.rows.map((r) => [r.accountId, r]));
      const periodMap = new Map(periodTb.rows.map((r) => [r.accountId, r]));
      const mergedRows = closingTb.rows.map((c) => {
        const o = openingMap.get(c.accountId);
        const p = periodMap.get(c.accountId);
        return {
          accountId: c.accountId,
          accountCode: c.accountCode,
          nameLo: c.nameLo,
          nameEn: c.nameEn,
          accountType: c.accountType,
          openingDebitBase: o?.closingDebitBase ?? '0.00',
          openingCreditBase: o?.closingCreditBase ?? '0.00',
          periodDebitBase: p?.totalDebitBase ?? '0.00',
          periodCreditBase: p?.totalCreditBase ?? '0.00',
          totalDebitBase: p?.totalDebitBase ?? '0.00',
          totalCreditBase: p?.totalCreditBase ?? '0.00',
          closingDebitBase: c.closingDebitBase,
          closingCreditBase: c.closingCreditBase,
        };
      });

      return {
        reportCode,
        titleLo: 'ໃບດຸ່ນດ່ຽງ (Trial Balance — ຍອດຍົກມາ / ເຄື່ອນໄຫວ / ຍອດປິດ)',
        titleEn: 'Trial Balance (Opening / Period / Closing)',
        generatedAt,
        filtersApplied: {
          startDate: filters.startDate ?? null,
          endDate: asOfDate,
          officeId: effectiveScope.officeId ?? null,
          departmentId: effectiveScope.departmentId ?? null,
        },
        columns: [
          { key: 'accountCode', labelLo: 'ເລກບັນຊີ', labelEn: 'Account Code' },
          { key: 'nameLo', labelLo: 'ຊື່ບັນຊີ (ລາວ)', labelEn: 'Account Name (Lao)' },
          { key: 'accountType', labelLo: 'ໝວດບັນຊີ', labelEn: 'Type' },
          { key: 'openingDebitBase', labelLo: 'ຍົກມາ ເດບິດ', labelEn: 'Opening Debit' },
          { key: 'openingCreditBase', labelLo: 'ຍົກມາ ເຄຣດິດ', labelEn: 'Opening Credit' },
          { key: 'periodDebitBase', labelLo: 'ເຄື່ອນໄຫວ ເດບິດ', labelEn: 'Period Debit' },
          { key: 'periodCreditBase', labelLo: 'ເຄື່ອນໄຫວ ເຄຣດິດ', labelEn: 'Period Credit' },
          { key: 'closingDebitBase', labelLo: 'ຍອດປິດ ເດບິດ', labelEn: 'Closing Debit' },
          { key: 'closingCreditBase', labelLo: 'ຍອດປິດ ເຄຣດິດ', labelEn: 'Closing Credit' },
        ],
        rows: mergedRows,
        totals: {
          grandOpeningDebitBase: openingTb.grandTotalDebitBase,
          grandOpeningCreditBase: openingTb.grandTotalCreditBase,
          grandPeriodDebitBase: periodTb.grandTotalDebitBase,
          grandPeriodCreditBase: periodTb.grandTotalCreditBase,
          grandTotalDebitBase: closingTb.grandTotalDebitBase,
          grandTotalCreditBase: closingTb.grandTotalCreditBase,
          balanced: closingTb.isBalanced ? 'YES' : 'NO',
        },
      };
    }

    case 'GENERAL_LEDGER': {
      const glRows = filteredLines
        .filter((l) => !filters.accountId || l.accountId === filters.accountId)
        .map((l) => {
          const j = filteredJournalMap.get(l.journalEntryId);
          const acc = coaMap.get(l.accountId);
          return {
            entryDate: j?.entryDate ?? '',
            journalNumber: j?.journalNumber ?? '',
            accountCode: acc?.accountCode ?? '',
            accountNameLo: acc?.nameLo ?? '',
            description: l.description || j?.descriptionLo || '',
            debitBase: l.debitBase,
            creditBase: l.creditBase,
          };
        });
      return {
        reportCode,
        titleLo: 'ປຶ້ມບັນຊີໃຫຍ່ແຍກປະເພດ (General Ledger)',
        titleEn: 'General Ledger',
        generatedAt,
        filtersApplied: {
          accountId: filters.accountId ?? null,
          startDate: filters.startDate ?? null,
          endDate: asOfDate,
          officeId: effectiveScope.officeId ?? null,
          departmentId: effectiveScope.departmentId ?? null,
        },
        columns: [
          { key: 'entryDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'journalNumber', labelLo: 'ເລກໃບສຳຄັນ', labelEn: 'Journal No' },
          { key: 'accountCode', labelLo: 'ເລກບັນຊີ', labelEn: 'Account' },
          { key: 'accountNameLo', labelLo: 'ຊື່ບັນຊີ', labelEn: 'Account Name' },
          { key: 'description', labelLo: 'ລາຍລະອຽດ', labelEn: 'Description' },
          { key: 'debitBase', labelLo: 'ເດບິດ (LAK)', labelEn: 'Debit' },
          { key: 'creditBase', labelLo: 'ເຄຣດິດ (LAK)', labelEn: 'Credit' },
        ],
        rows: glRows,
      };
    }

    case 'JOURNAL_REGISTER':
      return {
        reportCode,
        titleLo: 'ທະບຽນໃບສຳຄັນລົງບັນຊີ (Journal Register)',
        titleEn: 'Journal Register',
        generatedAt,
        filtersApplied: {
          startDate: filters.startDate ?? null,
          endDate: asOfDate,
          officeId: effectiveScope.officeId ?? null,
          departmentId: effectiveScope.departmentId ?? null,
        },
        columns: [
          { key: 'journalNumber', labelLo: 'ເລກໃບສຳຄັນ', labelEn: 'Journal No' },
          { key: 'entryDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'journalType', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'referenceNo', labelLo: 'ເອກະສານອ້າງອີງ', labelEn: 'Ref' },
          { key: 'descriptionLo', labelLo: 'ເນື້ອໃນ', labelEn: 'Description' },
          { key: 'totalDebitBase', labelLo: 'ມູນຄ່າ (LAK)', labelEn: 'Amount (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: filteredJournals.map((j) => ({
          journalNumber: j.journalNumber,
          entryDate: j.entryDate,
          journalType: j.journalType,
          referenceNo: j.referenceNo,
          descriptionLo: j.descriptionLo,
          totalDebitBase: j.totalDebitBase,
          status: j.status,
        })),
      };

    case 'BALANCE_SHEET': {
      const bsRows = closingTb.rows.filter((r) => ['ASSET', 'LIABILITY', 'EQUITY'].includes(r.accountType));
      const plAsOfRows = closingTb.rows.filter((r) => ['REVENUE', 'EXPENSE'].includes(r.accountType));
      let assets = 0n;
      let liabilities = 0n;
      let equity = 0n;
      for (const r of bsRows) {
        const val = parseMinorUnits(r.netBalanceBase);
        if (r.accountType === 'ASSET') assets += val;
        else if (r.accountType === 'LIABILITY') liabilities += val;
        else equity += val;
      }
      let asOfRev = 0n;
      let asOfExp = 0n;
      for (const r of plAsOfRows) {
        if (r.accountType === 'REVENUE') asOfRev += parseMinorUnits(r.netBalanceBase);
        else asOfExp += parseMinorUnits(r.netBalanceBase);
      }
      const unclosedNetIncome = asOfRev - asOfExp;
      const totalEquityWithNetIncome = equity + unclosedNetIncome;
      const totalLiabilitiesAndEquity = liabilities + totalEquityWithNetIncome;

      const outputRows: Array<Record<string, string | number | null>> = bsRows.map((r) => ({ ...r }));
      if (unclosedNetIncome !== 0n) {
        outputRows.push({
          accountId: 'SYNTHETIC_UNCLOSED_NET_INCOME',
          accountCode: '3999',
          nameLo: 'ຜົນໄດ້ຮັບສຸດທິງວດປັດຈຸບັນ (ຍັງບໍ່ປິດບັນຊີ)',
          nameEn: 'Current Period Unclosed Net Income / (Loss)',
          accountType: 'EQUITY',
          netBalanceBase: formatMinorUnits(unclosedNetIncome),
        });
      }

      return {
        reportCode,
        titleLo: 'ໃບສະຫຼຸບຊັບສົມບັດ (Balance Sheet — ລວມຜົນໄດ້ຮັບງວດປັດຈຸບັນ)',
        titleEn: 'Balance Sheet (Including Unclosed Net Income)',
        generatedAt,
        filtersApplied: {
          endDate: asOfDate,
          officeId: effectiveScope.officeId ?? null,
          departmentId: effectiveScope.departmentId ?? null,
        },
        columns: [
          { key: 'accountType', labelLo: 'ໝວດ', labelEn: 'Section' },
          { key: 'accountCode', labelLo: 'ເລກບັນຊີ', labelEn: 'Account Code' },
          { key: 'nameLo', labelLo: 'ຊື່ບັນຊີ', labelEn: 'Account Name' },
          { key: 'netBalanceBase', labelLo: 'ຍອດຄົງເຫຼືອ (LAK)', labelEn: 'Balance (LAK)' },
        ],
        rows: outputRows,
        totals: {
          totalAssetsBase: formatMinorUnits(assets),
          totalLiabilitiesBase: formatMinorUnits(liabilities),
          totalRecordedEquityBase: formatMinorUnits(equity),
          unclosedNetIncomeBase: formatMinorUnits(unclosedNetIncome),
          totalEquityBase: formatMinorUnits(totalEquityWithNetIncome),
          totalLiabilitiesAndEquityBase: formatMinorUnits(totalLiabilitiesAndEquity),
          balanceSheetBalanced: assets === totalLiabilitiesAndEquity ? 'YES' : 'NO',
        },
      };
    }

    case 'INCOME_STATEMENT': {
      const plRows = periodTb.rows.filter((r) => ['REVENUE', 'EXPENSE'].includes(r.accountType));
      let rev = 0n;
      let exp = 0n;
      for (const r of plRows) {
        if (r.accountType === 'REVENUE') rev += parseMinorUnits(r.netBalanceBase);
        else exp += parseMinorUnits(r.netBalanceBase);
      }
      return {
        reportCode,
        titleLo: 'ໃບລາຍງານຜົນໄດ້ຮັບ (Income Statement)',
        titleEn: 'Income Statement',
        generatedAt,
        filtersApplied: {
          startDate: filters.startDate ?? null,
          endDate: asOfDate,
          officeId: effectiveScope.officeId ?? null,
          departmentId: effectiveScope.departmentId ?? null,
        },
        columns: [
          { key: 'accountType', labelLo: 'ໝວດ', labelEn: 'Category' },
          { key: 'accountCode', labelLo: 'ເລກບັນຊີ', labelEn: 'Code' },
          { key: 'nameLo', labelLo: 'ລາຍການ', labelEn: 'Account' },
          { key: 'netBalanceBase', labelLo: 'ມູນຄ່າ (LAK)', labelEn: 'Amount (LAK)' },
        ],
        rows: plRows.map((r) => ({ ...r })),
        totals: {
          totalRevenueBase: formatMinorUnits(rev),
          totalExpenseBase: formatMinorUnits(exp),
          netProfitLossBase: formatMinorUnits(rev - exp),
        },
      };
    }

    case 'CASH_FLOW_STATEMENT':
    case 'CASHBOOK':
    case 'BANKBOOK': {
      const [txs, banks] = await Promise.all([
        db
          .select()
          .from(cashTransactions)
          .where(eq(cashTransactions.organizationId, orgId))
          .orderBy(desc(cashTransactions.transactionDate)),
        db.select().from(bankAccounts).where(eq(bankAccounts.organizationId, orgId)),
      ]);
      const bankMap = new Map(banks.map((b) => [b.id, b]));
      const filtered = txs.filter((t) => {
        if (!matchesScope(t)) return false;
        if (filters.startDate && t.transactionDate < filters.startDate) return false;
        if (filters.endDate && t.transactionDate > filters.endDate) return false;
        const b = bankMap.get(t.bankAccountId);
        if (reportCode === 'CASHBOOK' && b?.accountCategory !== 'CASH_BOX') return false;
        if (reportCode === 'BANKBOOK' && b?.accountCategory !== 'BANK') return false;
        return true;
      });
      let inflow = 0n;
      let outflow = 0n;
      for (const t of filtered) {
        if (t.transactionType === 'RECEIPT' || t.transactionType === 'TRANSFER_IN') inflow += parseMinorUnits(t.amountBase);
        else outflow += parseMinorUnits(t.amountBase);
      }
      return {
        reportCode,
        titleLo:
          reportCode === 'CASHBOOK'
            ? 'ປຶ້ມເງິນສົດ (Cashbook)'
            : reportCode === 'BANKBOOK'
              ? 'ປຶ້ມເງິນຝາກທະນາຄານ (Bankbook)'
              : 'ສະຫຼຸບການເຄື່ອນໄຫວເງິນສົດ-ທະນາຄານໂດຍກົງ (Direct Cash Movement Summary)',
        titleEn:
          reportCode === 'CASH_FLOW_STATEMENT'
            ? 'Direct Cash & Bank Movement Summary (Not Indirect IAS 7)'
            : reportCode.replace(/_/g, ' '),
        generatedAt,
        filtersApplied: {
          startDate: filters.startDate ?? null,
          endDate: asOfDate,
          officeId: effectiveScope.officeId ?? null,
          departmentId: effectiveScope.departmentId ?? null,
        },
        columns: [
          { key: 'transactionDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'voucherNumber', labelLo: 'ເລກໃບສຳຄັນ', labelEn: 'Voucher' },
          { key: 'accountName', labelLo: 'ບັນຊີເງິນສົດ/ທະນາຄານ', labelEn: 'Account' },
          { key: 'transactionType', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'counterpartyName', labelLo: 'ຄູ່ຄ້າ', labelEn: 'Counterparty' },
          { key: 'amountBase', labelLo: 'ມູນຄ່າ (LAK)', labelEn: 'Amount (LAK)' },
        ],
        rows: filtered.map((t) => ({
          transactionDate: t.transactionDate,
          voucherNumber: t.voucherNumber,
          accountName: bankMap.get(t.bankAccountId)?.accountNameLo ?? '',
          transactionType: t.transactionType,
          counterpartyName: t.counterpartyName,
          amountBase: t.amountBase,
        })),
        totals: {
          methodology: reportCode === 'CASH_FLOW_STATEMENT' ? 'DIRECT_CASH_MOVEMENT_SUMMARY' : reportCode,
          totalInflowBase: formatMinorUnits(inflow),
          totalOutflowBase: formatMinorUnits(outflow),
          netCashFlowBase: formatMinorUnits(inflow - outflow),
        },
      };
    }

    case 'BUDGET_VS_ACTUAL':
    case 'BUDGET_COMMITMENT': {
      const [lines, budList] = await Promise.all([
        db.select().from(budgetLines).where(eq(budgetLines.organizationId, orgId)),
        db.select().from(budgets).where(eq(budgets.organizationId, orgId)),
      ]);
      const bMap = new Map(budList.map((b) => [b.id, b]));
      const scopedLines = lines.filter((l) => matchesScope(l));
      return {
        reportCode,
        titleLo:
          reportCode === 'BUDGET_VS_ACTUAL'
            ? 'ລາຍງານງົບປະມານ ທຽບກັບ ການໃຊ້ຈ່າຍຕົວຈິງ'
            : 'ລາຍງານການຈອງ ແລະ ຜູກມັດງົບປະມານ (Budget Commitments)',
        titleEn: reportCode === 'BUDGET_VS_ACTUAL' ? 'Budget vs Actual Report' : 'Budget Commitment Report',
        generatedAt,
        filtersApplied: { officeId: effectiveScope.officeId ?? null, departmentId: effectiveScope.departmentId ?? null },
        columns: [
          { key: 'budgetCode', labelLo: 'ລະຫັດງົບປະມານ', labelEn: 'Budget Code' },
          { key: 'lineNameLo', labelLo: 'ລາຍການງົບປະມານ', labelEn: 'Budget Line' },
          { key: 'revisedBase', labelLo: 'ງົບອະນຸມັດ (LAK)', labelEn: 'Approved Budget' },
          { key: 'reservedBase', labelLo: 'ຈອງແລ້ວ PR', labelEn: 'Reserved (PR)' },
          { key: 'committedBase', labelLo: 'ຜູກມັດ PO', labelEn: 'Committed (PO)' },
          { key: 'actualBase', labelLo: 'ໃຊ້ຈ່າຍຕົວຈິງ', labelEn: 'Actual' },
          { key: 'availableBase', labelLo: 'ຍອດຄົງເຫຼືອ', labelEn: 'Remaining' },
        ],
        rows: scopedLines.map((l) => {
          const calc = computeBudgetAvailableMinor({
            allocatedBase: l.allocatedBase,
            revisedBase: l.revisedBase,
            reservedBase: l.reservedBase,
            committedBase: l.committedBase,
            actualBase: l.actualBase,
          });
          return {
            budgetCode: bMap.get(l.budgetId)?.budgetCode ?? '',
            lineNameLo: l.lineNameLo,
            revisedBase: formatMinorUnits(calc.effectiveBudgetMinor),
            reservedBase: l.reservedBase,
            committedBase: l.committedBase,
            actualBase: l.actualBase,
            availableBase: formatMinorUnits(calc.availableMinor),
          };
        }),
      };
    }

    case 'AR_AGING':
    case 'CUSTOMER_STATEMENT': {
      const [invs, custs] = await Promise.all([
        db.select().from(invoices).where(eq(invoices.organizationId, orgId)),
        db.select().from(customers).where(eq(customers.organizationId, orgId)),
      ]);
      const cMap = new Map(custs.map((c) => [c.id, c]));
      const filtered = invs.filter((i) => matchesScope(i) && (!filters.customerId || i.customerId === filters.customerId));
      return {
        reportCode,
        titleLo: reportCode === 'AR_AGING' ? 'ລາຍງານອາຍຸໜີ້ລູກໜີ້ (AR Aging)' : 'ໃບແຈ້ງຍອດລູກຄ້າ (Customer Statement)',
        titleEn: reportCode === 'AR_AGING' ? 'Accounts Receivable Aging' : 'Customer Statement',
        generatedAt,
        filtersApplied: { customerId: filters.customerId ?? null, asOfDate, officeId: effectiveScope.officeId ?? null, departmentId: effectiveScope.departmentId ?? null },
        columns: [
          { key: 'invoiceNumber', labelLo: 'ເລກໃບແຈ້ງໜີ້', labelEn: 'Invoice No' },
          { key: 'customerName', labelLo: 'ລູກຄ້າ', labelEn: 'Customer' },
          { key: 'invoiceDate', labelLo: 'ວັນທີອອກ', labelEn: 'Invoice Date' },
          { key: 'dueDate', labelLo: 'ກຳນົດຊຳລະ', labelEn: 'Due Date' },
          { key: 'totalBase', labelLo: 'ມູນຄ່າລວມ', labelEn: 'Total' },
          { key: 'paidBase', labelLo: 'ຮັບແລ້ວ', labelEn: 'Paid' },
          { key: 'outstandingBase', labelLo: 'ຄ້າງຮັບ (LAK)', labelEn: 'Outstanding' },
          { key: 'agingBucket', labelLo: 'ຊ່ວງອາຍຸໜີ້', labelEn: 'Aging Bucket' },
        ],
        rows: filtered.map((i) => ({
          invoiceNumber: i.invoiceNumber,
          customerName: cMap.get(i.customerId)?.nameLo ?? '',
          invoiceDate: i.invoiceDate,
          dueDate: i.dueDate,
          totalBase: i.totalBase,
          paidBase: i.paidBase,
          outstandingBase: i.outstandingBase,
          agingBucket: parseMinorUnits(i.outstandingBase) > 0n ? computeAgingBucket(i.dueDate, asOfDate) : 'PAID',
        })),
      };
    }

    case 'AP_AGING':
    case 'SUPPLIER_STATEMENT': {
      const [invs, sups] = await Promise.all([
        db.select().from(supplierInvoices).where(eq(supplierInvoices.organizationId, orgId)),
        db.select().from(suppliers).where(eq(suppliers.organizationId, orgId)),
      ]);
      const sMap = new Map(sups.map((s) => [s.id, s]));
      const filtered = invs.filter((i) => matchesScope(i) && (!filters.supplierId || i.supplierId === filters.supplierId));
      return {
        reportCode,
        titleLo: reportCode === 'AP_AGING' ? 'ລາຍງານອາຍຸໜີ້ເຈົ້າໜີ້ (AP Aging)' : 'ໃບແຈ້ງຍອດຜູ້ສະໜອງ (Supplier Statement)',
        titleEn: reportCode === 'AP_AGING' ? 'Accounts Payable Aging' : 'Supplier Statement',
        generatedAt,
        filtersApplied: { supplierId: filters.supplierId ?? null, asOfDate, officeId: effectiveScope.officeId ?? null, departmentId: effectiveScope.departmentId ?? null },
        columns: [
          { key: 'invoiceNumber', labelLo: 'ເລກໃບເກັບເງິນ', labelEn: 'Supplier Invoice' },
          { key: 'supplierName', labelLo: 'ຜູ້ສະໜອງ', labelEn: 'Supplier' },
          { key: 'invoiceDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'dueDate', labelLo: 'ກຳນົດຈ່າຍ', labelEn: 'Due Date' },
          { key: 'threeWayMatchStatus', labelLo: '3-Way Match', labelEn: '3-Way Match' },
          { key: 'totalBase', labelLo: 'ມູນຄ່າລວມ', labelEn: 'Total' },
          { key: 'outstandingBase', labelLo: 'ຄ້າງຈ່າຍ (LAK)', labelEn: 'Outstanding' },
          { key: 'agingBucket', labelLo: 'ຊ່ວງອາຍຸໜີ້', labelEn: 'Aging Bucket' },
        ],
        rows: filtered.map((i) => ({
          invoiceNumber: i.invoiceNumber,
          supplierName: sMap.get(i.supplierId)?.nameLo ?? '',
          invoiceDate: i.invoiceDate,
          dueDate: i.dueDate,
          threeWayMatchStatus: i.threeWayMatchStatus,
          totalBase: i.totalBase,
          outstandingBase: i.outstandingBase,
          agingBucket: parseMinorUnits(i.outstandingBase) > 0n ? computeAgingBucket(i.dueDate, asOfDate) : 'PAID',
        })),
      };
    }

    case 'SALES_REPORT': {
      const [orders, custs] = await Promise.all([
        db.select().from(salesOrders).where(eq(salesOrders.organizationId, orgId)),
        db.select().from(customers).where(eq(customers.organizationId, orgId)),
      ]);
      const cMap = new Map(custs.map((c) => [c.id, c]));
      const filtered = orders.filter((o) => matchesScope(o));
      return {
        reportCode,
        titleLo: 'ລາຍງານການຂາຍ (Sales Report)',
        titleEn: 'Sales Report',
        generatedAt,
        filtersApplied: { officeId: effectiveScope.officeId ?? null, departmentId: effectiveScope.departmentId ?? null },
        columns: [
          { key: 'orderNumber', labelLo: 'ເລກໃບສັ່ງຂາຍ', labelEn: 'Sales Order' },
          { key: 'customerName', labelLo: 'ລູກຄ້າ', labelEn: 'Customer' },
          { key: 'orderDate', labelLo: 'ວັນທີ', labelEn: 'Order Date' },
          { key: 'deliveryStatus', labelLo: 'ການຈັດສົ່ງ', labelEn: 'Delivery' },
          { key: 'totalBase', labelLo: 'ມູນຄ່າລວມ (LAK)', labelEn: 'Total (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: filtered.map((o) => ({
          orderNumber: o.orderNumber,
          customerName: cMap.get(o.customerId)?.nameLo ?? '',
          orderDate: o.orderDate,
          deliveryStatus: o.deliveryStatus,
          totalBase: o.totalBase,
          status: o.status,
        })),
      };
    }

    case 'PROCUREMENT_REPORT': {
      const [pos, sups] = await Promise.all([
        db.select().from(purchaseOrders).where(eq(purchaseOrders.organizationId, orgId)),
        db.select().from(suppliers).where(eq(suppliers.organizationId, orgId)),
      ]);
      const sMap = new Map(sups.map((s) => [s.id, s]));
      const filtered = pos.filter((p) => matchesScope(p));
      return {
        reportCode,
        titleLo: 'ລາຍງານການຈັດຊື້ (Procurement Report)',
        titleEn: 'Procurement Report',
        generatedAt,
        filtersApplied: { officeId: effectiveScope.officeId ?? null, departmentId: effectiveScope.departmentId ?? null },
        columns: [
          { key: 'poNumber', labelLo: 'ເລກ PO', labelEn: 'PO Number' },
          { key: 'supplierName', labelLo: 'ຜູ້ສະໜອງ', labelEn: 'Supplier' },
          { key: 'orderDate', labelLo: 'ວັນທີ', labelEn: 'Order Date' },
          { key: 'receivingStatus', labelLo: 'ສະຖານະຮັບສິນຄ້າ', labelEn: 'Receiving' },
          { key: 'totalBase', labelLo: 'ມູນຄ່າລວມ (LAK)', labelEn: 'Total (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: filtered.map((p) => ({
          poNumber: p.poNumber,
          supplierName: sMap.get(p.supplierId)?.nameLo ?? '',
          orderDate: p.orderDate,
          receivingStatus: p.receivingStatus,
          totalBase: p.totalBase,
          status: p.status,
        })),
      };
    }

    case 'INVENTORY_MOVEMENT': {
      const [movs, prods, whs] = await Promise.all([
        db
          .select()
          .from(stockMovements)
          .where(eq(stockMovements.organizationId, orgId))
          .orderBy(desc(stockMovements.createdAt))
          .limit(200),
        db.select().from(products).where(eq(products.organizationId, orgId)),
        db.select().from(warehouses).where(eq(warehouses.organizationId, orgId)),
      ]);
      const pMap = new Map(prods.map((p) => [p.id, p]));
      const wMap = new Map(whs.map((w) => [w.id, w]));
      const filtered = movs.filter((m) => matchesScope({ organizationId: m.organizationId, officeId: m.officeId ?? wMap.get(m.warehouseId)?.officeId ?? null }));
      return {
        reportCode,
        titleLo: 'ລາຍງານການເຄື່ອນໄຫວສາງ (Inventory Movement Report)',
        titleEn: 'Inventory Movement Report',
        generatedAt,
        filtersApplied: { officeId: effectiveScope.officeId ?? null },
        columns: [
          { key: 'movementDate', labelLo: 'ວັນທີ', labelEn: 'Date' },
          { key: 'movementNumber', labelLo: 'ເລກເຄື່ອນໄຫວ', labelEn: 'Movement No' },
          { key: 'movementType', labelLo: 'ປະເພດ', labelEn: 'Type' },
          { key: 'sku', labelLo: 'ລະຫັດສິນຄ້າ', labelEn: 'SKU' },
          { key: 'warehouseCode', labelLo: 'ສາງ', labelEn: 'Warehouse' },
          { key: 'quantityDelta', labelLo: 'ຈຳນວນ (+/-)', labelEn: 'Qty Delta' },
          { key: 'balanceAfter', labelLo: 'ຄົງເຫຼືອຫຼັງລາຍການ', labelEn: 'Balance After' },
          { key: 'totalCostBase', labelLo: 'ມູນຄ່າ (LAK)', labelEn: 'Total Cost' },
        ],
        rows: filtered.map((m) => ({
          movementDate: m.movementDate,
          movementNumber: m.movementNumber,
          movementType: m.movementType,
          sku: pMap.get(m.productId)?.sku ?? '',
          warehouseCode: wMap.get(m.warehouseId)?.code ?? '',
          quantityDelta: m.quantityDelta,
          balanceAfter: m.balanceAfter,
          totalCostBase: m.totalCostBase,
        })),
      };
    }

    case 'INVENTORY_VALUATION': {
      const [bals, prods, whs] = await Promise.all([
        db.select().from(stockBalances).where(eq(stockBalances.organizationId, orgId)),
        db.select().from(products).where(eq(products.organizationId, orgId)),
        db.select().from(warehouses).where(eq(warehouses.organizationId, orgId)),
      ]);
      const pMap = new Map(prods.map((p) => [p.id, p]));
      const wMap = new Map(whs.map((w) => [w.id, w]));
      const filtered = bals.filter((b) => matchesScope({ organizationId: b.organizationId, officeId: wMap.get(b.warehouseId)?.officeId ?? null }));
      let grandVal = 0n;
      const rows = filtered.map((b) => {
        grandVal += parseMinorUnits(b.totalValueBase);
        const p = pMap.get(b.productId);
        return {
          sku: p?.sku ?? '',
          productNameLo: p?.nameLo ?? '',
          warehouseCode: wMap.get(b.warehouseId)?.code ?? '',
          valuationMethod: p?.valuationMethod ?? 'WEIGHTED_AVERAGE',
          onHandQuantity: b.onHandQuantity,
          weightedAvgCostBase: b.weightedAvgCostBase,
          totalValueBase: b.totalValueBase,
        };
      });
      return {
        reportCode,
        titleLo: 'ລາຍງານມູນຄ່າສິນຄ້າຄົງຄັງ (Inventory Valuation)',
        titleEn: 'Inventory Valuation Report',
        generatedAt,
        filtersApplied: { officeId: effectiveScope.officeId ?? null },
        columns: [
          { key: 'sku', labelLo: 'SKU', labelEn: 'SKU' },
          { key: 'productNameLo', labelLo: 'ສິນຄ້າ/ວັດສະດຸ', labelEn: 'Product' },
          { key: 'warehouseCode', labelLo: 'ສາງ', labelEn: 'Warehouse' },
          { key: 'valuationMethod', labelLo: 'ວິທີຄິດໄລ່ຕົ້ນທຶນ', labelEn: 'Valuation Method' },
          { key: 'onHandQuantity', labelLo: 'ຄົງເຫຼືອ', labelEn: 'On Hand' },
          { key: 'weightedAvgCostBase', labelLo: 'ຕົ້ນທຶນສະເລ່ຍ', labelEn: 'Avg Unit Cost' },
          { key: 'totalValueBase', labelLo: 'ມູນຄ່າລວມ (LAK)', labelEn: 'Total Value' },
        ],
        rows,
        totals: { grandInventoryValueBase: formatMinorUnits(grandVal) },
      };
    }

    case 'PAYROLL_POSTING_RECONCILIATION': {
      const [runs, links, jEntries] = await Promise.all([
        db.select().from(payrollRuns).where(eq(payrollRuns.organizationId, orgId)).orderBy(desc(payrollRuns.createdAt)),
        db
          .select()
          .from(accountingSourceLinks)
          .where(and(eq(accountingSourceLinks.organizationId, orgId), eq(accountingSourceLinks.sourceEntityType, 'PAYROLL_RUN'))),
        db
          .select()
          .from(journalEntries)
          .where(and(eq(journalEntries.organizationId, orgId), eq(journalEntries.journalType, 'PAYROLL'))),
      ]);
      const linkMap = new Map(links.map((l) => [l.sourceEntityId, l]));
      const jMap = new Map(jEntries.map((j) => [j.id, j]));
      return {
        reportCode,
        titleLo: 'ລາຍງານກະທົບຍອດເງິນເດືອນ-ບັນຊີ (Payroll Posting Reconciliation)',
        titleEn: 'Payroll Posting Reconciliation Report',
        generatedAt,
        filtersApplied: { organizationId: orgId },
        columns: [
          { key: 'runCode', labelLo: 'ລະຫັດງວດເງິນເດືອນ', labelEn: 'Payroll Run' },
          { key: 'payrollStatus', labelLo: 'ສະຖານະ HRM', labelEn: 'HRM Status' },
          { key: 'totalGrossLak', labelLo: 'ເງິນເດືອນລວມ (Gross)', labelEn: 'Total Gross' },
          { key: 'totalNetPayLak', labelLo: 'ສຸດທິ (Net Pay)', labelEn: 'Total Net Pay' },
          { key: 'glJournalNumber', labelLo: 'ເລກໃບສຳຄັນ GL', labelEn: 'GL Journal No' },
          { key: 'glPostedAmountBase', labelLo: 'ຍອດລົງບັນຊີ GL', labelEn: 'GL Posted Amount' },
          { key: 'reconciliationStatus', labelLo: 'ສະຖານະກະທົບຍອດ', labelEn: 'Reconciliation' },
        ],
        rows: runs.map((r) => {
          const link = linkMap.get(r.id);
          const j = link ? jMap.get(link.journalEntryId) : undefined;
          const expectedDebit = parseMinorUnits(r.totalGrossLak) + parseMinorUnits(r.totalSsoEmployerLak);
          const postedDebit = j ? parseMinorUnits(j.totalDebitBase) : 0n;
          const reconStatus = !j ? 'UNPOSTED' : expectedDebit === postedDebit ? 'RECONCILED' : 'VARIANCE';
          return {
            runCode: r.runCode,
            payrollStatus: r.status,
            totalGrossLak: r.totalGrossLak,
            totalNetPayLak: r.totalNetLak,
            glJournalNumber: j?.journalNumber ?? '—',
            glPostedAmountBase: j?.totalDebitBase ?? '0.00',
            reconciliationStatus: reconStatus,
          };
        }),
      };
    }
  }
}
