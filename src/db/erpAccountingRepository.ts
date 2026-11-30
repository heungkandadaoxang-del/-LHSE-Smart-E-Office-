import crypto from 'crypto';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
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
import { getPrimaryOrganization, writeAuditLog } from './repository.ts';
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

function makeCode(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${rnd}`;
}

function maskAccountNumber(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

function domainError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

// ============================================================================
// 0. VERSIONED RELEASE APPROVALS (V4.0 Section 04)
// ============================================================================

export async function listReleaseApprovals(limit = 50) {
  return db.select().from(releaseApprovals).orderBy(desc(releaseApprovals.approvedAt)).limit(limit);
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
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(releaseApprovals)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      phaseCode: input.phaseCode,
      appVersion: input.appVersion,
      environment: input.environment,
      approvalType: input.approvalType,
      approvedByUserId: actor.id,
      approvedByEmail: actor.email,
      approvedByRole: actor.roleCode,
      evidenceHash: input.evidenceHash ?? '',
      notes: input.notes,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'APPROVED',
    })
    .returning();

  await writeAuditLog({
    organizationId: org.id,
    officeId: actor.officeId,
    departmentId: actor.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'RELEASE_GOVERNANCE',
    action: 'RELEASE_APPROVAL_RECORDED',
    entityType: 'release_approvals',
    entityId: created.id,
    summaryLo: `ບັນທຶກການອະນຸມັດ Release ${input.phaseCode} (${input.appVersion} / ${input.environment})`,
    summaryEn: `Recorded release approval for ${input.phaseCode} (${input.appVersion} / ${input.environment})`,
    metadataJson: { phaseCode: input.phaseCode, appVersion: input.appVersion, environment: input.environment },
  });

  return created;
}

// ============================================================================
// 1. ACCOUNTING FOUNDATION (COA, FISCAL YEARS, PERIODS, COST CENTERS, JOURNALS)
// ============================================================================

export async function listChartOfAccounts() {
  return db.select().from(chartOfAccounts).orderBy(chartOfAccounts.accountCode);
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
  const org = await getPrimaryOrganization();
  const normalBalance =
    input.normalBalance ??
    (input.accountType === 'ASSET' || input.accountType === 'EXPENSE' ? 'DEBIT' : 'CREDIT');

  const [created] = await db
    .insert(chartOfAccounts)
    .values({
      organizationId: org.id,
      officeId: input.officeId ?? null,
      departmentId: input.departmentId ?? null,
      accountCode: input.accountCode.trim(),
      nameLo: input.nameLo.trim(),
      nameEn: input.nameEn.trim(),
      accountType: input.accountType,
      normalBalance,
      parentAccountId: input.parentAccountId ?? null,
      isPosting: input.isPosting ?? true,
      isControlAccount: input.isControlAccount ?? false,
      allowManualPosting: input.allowManualPosting ?? true,
      currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
      description: input.description ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();

  await writeAuditLog({
    organizationId: org.id,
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
  });

  return created;
}

export async function listFiscalYearsAndPeriods() {
  const [years, periods] = await Promise.all([
    db.select().from(fiscalYears).orderBy(desc(fiscalYears.startDate)),
    db.select().from(accountingPeriods).orderBy(accountingPeriods.periodCode),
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
  const org = await getPrimaryOrganization();
  return db.transaction(async (tx) => {
    const [fy] = await tx
      .insert(fiscalYears)
      .values({
        organizationId: org.id,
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
            organizationId: org.id,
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

    await writeAuditLog({
      organizationId: org.id,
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
    });

    return { fiscalYear: fy, periods: createdPeriods };
  });
}

export async function updateAccountingPeriodStatus(
  actor: ErpActor,
  periodId: string,
  nextStatus: PeriodStatus,
  reason = '',
) {
  const [existing] = await db.select().from(accountingPeriods).where(eq(accountingPeriods.id, periodId));
  if (!existing) throw domainError('NOT_FOUND', 'Accounting period not found.');
  if (nextStatus === 'OPEN' && existing.status !== 'OPEN' && reason.trim().length < 5) {
    throw domainError('REASON_REQUIRED', 'Reopening a closed or locked accounting period requires an audit reason.');
  }

  const [updated] = await db
    .update(accountingPeriods)
    .set({
      status: nextStatus,
      closedAt: nextStatus === 'OPEN' ? null : new Date(),
      closedByUserId: nextStatus === 'OPEN' ? null : actor.id,
      reopenReason: nextStatus === 'OPEN' ? reason.trim() : existing.reopenReason,
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: existing.version + 1,
    })
    .where(eq(accountingPeriods.id, periodId))
    .returning();

  await writeAuditLog({
    organizationId: existing.organizationId,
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
  });

  return updated;
}

export async function listCostCenters() {
  return db.select().from(costCenters).orderBy(costCenters.code);
}

export async function createCostCenter(
  actor: ErpActor,
  input: { code: string; nameLo: string; nameEn: string; officeId?: string | null; departmentId?: string | null; projectCode?: string },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(costCenters)
    .values({
      organizationId: org.id,
      officeId: input.officeId ?? null,
      departmentId: input.departmentId ?? null,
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

export async function listJournalEntries(limit = 100) {
  const entries = await db.select().from(journalEntries).orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt)).limit(limit);
  if (entries.length === 0) return [];
  const ids = entries.map((e) => e.id);
  const lines = await db.select().from(journalLines).where(inArray(journalLines.journalEntryId, ids)).orderBy(journalLines.lineNumber);
  const coa = await db.select().from(chartOfAccounts);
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

export async function getJournalEntryById(id: string) {
  const [entry] = await db.select().from(journalEntries).where(eq(journalEntries.id, id));
  if (!entry) return null;
  const [lines, coa] = await Promise.all([
    db.select().from(journalLines).where(eq(journalLines.journalEntryId, id)).orderBy(journalLines.lineNumber),
    db.select().from(chartOfAccounts),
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

/**
 * Transactional double-entry journal creation (DRAFT or direct POSTED for system integrations).
 * Strictly enforces:
 * - Period must be OPEN.
 * - All referenced accounts must exist, be ACTIVE, and have `isPosting = true`.
 * - SUM(debitBase) === SUM(creditBase) > 0 via BigInt validation.
 * - Idempotency protection on `idempotencyKey` and `accounting_source_links`.
 */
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
    lines: JournalValidationLineInput[];
  },
) {
  const org = await getPrimaryOrganization();

  return db.transaction(async (tx) => {
    if (input.idempotencyKey) {
      const [existingByIdem] = await tx
        .select()
        .from(journalEntries)
        .where(and(eq(journalEntries.organizationId, org.id), eq(journalEntries.idempotencyKey, input.idempotencyKey)));
      if (existingByIdem) {
        throw domainError('DUPLICATE_POSTING', `Idempotent posting already exists (${existingByIdem.journalNumber}).`);
      }
    }

    const [period] = await tx
      .select()
      .from(accountingPeriods)
      .where(eq(accountingPeriods.id, input.accountingPeriodId));
    if (!period) throw domainError('NOT_FOUND', 'Accounting period not found.');

    const accountIds = Array.from(new Set(input.lines.map((l) => l.accountId)));
    const accounts = await tx.select().from(chartOfAccounts).where(inArray(chartOfAccounts.id, accountIds));
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    const enrichedLines: JournalValidationLineInput[] = input.lines.map((l) => {
      const acc = accMap.get(l.accountId);
      if (!acc) throw domainError('ACCOUNT_NOT_FOUND', `Account ${l.accountId} does not exist.`);
      return {
        ...l,
        isPostingAccount: acc.isPosting,
        accountActive: acc.status === 'ACTIVE',
      };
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

    const journalNumber = makeCode('JV');
    const isPosted = Boolean(input.autoPost);

    const [entry] = await tx
      .insert(journalEntries)
      .values({
        organizationId: org.id,
        officeId: input.officeId ?? actor.officeId,
        departmentId: input.departmentId ?? actor.departmentId,
        journalNumber,
        accountingPeriodId: period.id,
        entryDate: input.entryDate,
        journalType: input.journalType ?? 'MANUAL',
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
        postedByUserId: isPosted ? actor.id : null,
        postedAt: isPosted ? new Date() : null,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: isPosted ? 'POSTED' : 'DRAFT',
      })
      .returning();

    for (const line of validation.normalizedLines) {
      await tx.insert(journalLines).values({
        organizationId: org.id,
        officeId: line.officeId ?? input.officeId ?? actor.officeId,
        departmentId: line.departmentId ?? input.departmentId ?? actor.departmentId,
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
        organizationId: org.id,
        officeId: input.officeId ?? actor.officeId,
        departmentId: input.departmentId ?? actor.departmentId,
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
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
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

    await writeAuditLog({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ACCOUNTING',
      action: isPosted ? 'JOURNAL_POSTED' : 'JOURNAL_DRAFT_CREATED',
      entityType: 'journal_entries',
      entityId: entry.id,
      summaryLo: `${isPosted ? 'ລົງບັນຊີ' : 'ສ້າງຮ່າງໃບສຳຄັນ'} ${entry.journalNumber} (${entry.totalDebitBase} LAK)`,
      summaryEn: `${isPosted ? 'Posted' : 'Drafted'} journal ${entry.journalNumber} (${entry.totalDebitBase} LAK)`,
    });

    return { ...entry, lines: validation.normalizedLines };
  });
}

export async function postDraftJournalEntry(actor: ErpActor, journalId: string) {
  return db.transaction(async (tx) => {
    const [entry] = await tx.select().from(journalEntries).where(eq(journalEntries.id, journalId));
    if (!entry) throw domainError('NOT_FOUND', 'Journal entry not found.');
    if (entry.status !== 'DRAFT' && entry.status !== 'PENDING_APPROVAL') {
      throw domainError('INVALID_STATUS', `Journal ${entry.journalNumber} is already ${entry.status}.`);
    }
    if (entry.preparedByUserId && entry.preparedByUserId === actor.id) {
      throw domainError('DENY_SOD_PREPARER_POSTER_SPLIT', 'Separation of Duties: preparer cannot post their own journal entry.');
    }

    const [period] = await tx
      .select()
      .from(accountingPeriods)
      .where(eq(accountingPeriods.id, entry.accountingPeriodId));
    if (!period || period.status !== 'OPEN') {
      throw domainError('PERIOD_LOCKED', 'Cannot post journal to a closed or locked accounting period.');
    }

    const lines = await tx.select().from(journalLines).where(eq(journalLines.journalEntryId, entry.id));
    const check = validateDoubleEntryJournal({
      periodStatus: period.status as PeriodStatus,
      currencyCode: entry.currencyCode,
      exchangeRate: entry.exchangeRate,
      lines: lines.map((l) => ({
        accountId: l.accountId,
        debitOriginal: l.debitOriginal,
        creditOriginal: l.creditOriginal,
        exchangeRate: l.exchangeRate,
        currencyCode: l.currencyCode,
        description: l.description,
      })),
    });
    if (!check.valid) {
      throw domainError(check.errorCode ?? 'UNBALANCED_JOURNAL', check.errorMessage ?? 'Journal is unbalanced.');
    }

    const [updated] = await tx
      .update(journalEntries)
      .set({
        status: 'POSTED',
        approvedByUserId: actor.id,
        postedByUserId: actor.id,
        postedAt: new Date(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: entry.version + 1,
      })
      .where(eq(journalEntries.id, entry.id))
      .returning();

    await writeAuditLog({
      organizationId: entry.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ACCOUNTING',
      action: 'JOURNAL_POSTED',
      entityType: 'journal_entries',
      entityId: updated.id,
      summaryLo: `ອະນຸມັດ ແລະ ລົງບັນຊີ ${updated.journalNumber}`,
      summaryEn: `Approved and posted journal ${updated.journalNumber}`,
    });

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
    const [original] = await tx.select().from(journalEntries).where(eq(journalEntries.id, journalId));
    if (!original) throw domainError('NOT_FOUND', 'Journal entry not found.');
    if (original.status !== 'POSTED') {
      throw domainError('INVALID_STATUS', 'Only POSTED journals can be reversed.');
    }
    if (original.reversedByJournalId) {
      throw domainError('ALREADY_REVERSED', `Journal ${original.journalNumber} has already been reversed.`);
    }

    const [period] = await tx
      .select()
      .from(accountingPeriods)
      .where(eq(accountingPeriods.id, original.accountingPeriodId));
    if (!period || period.status !== 'OPEN') {
      throw domainError('PERIOD_LOCKED', 'Cannot post reversal in a closed or locked period.');
    }

    const origLines = await tx
      .select()
      .from(journalLines)
      .where(eq(journalLines.journalEntryId, original.id))
      .orderBy(journalLines.lineNumber);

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
      currencyCode: original.currencyCode,
      exchangeRate: original.exchangeRate,
      lines: revLineInputs,
    });
    if (!validation.valid) {
      throw domainError('REVERSAL_INVALID', validation.errorMessage ?? 'Reversal journal validation failed.');
    }

    const revNumber = makeCode('JVR');
    const [reversal] = await tx
      .insert(journalEntries)
      .values({
        organizationId: original.organizationId,
        officeId: original.officeId,
        departmentId: original.departmentId,
        journalNumber: revNumber,
        accountingPeriodId: original.accountingPeriodId,
        entryDate: reversalDate ?? new Date().toISOString().slice(0, 10),
        journalType: 'REVERSAL',
        currencyCode: original.currencyCode,
        exchangeRate: original.exchangeRate,
        totalDebitBase: formatMinorUnits(validation.totalDebitBaseMinor),
        totalCreditBase: formatMinorUnits(validation.totalCreditBaseMinor),
        referenceNo: original.journalNumber,
        sourceModule: 'ACCOUNTING',
        sourceEntityType: 'JOURNAL_REVERSAL',
        sourceEntityId: original.id,
        idempotencyKey: buildIntegrationIdempotencyKey('JOURNAL_ENTRY', original.id, 'REVERSAL'),
        descriptionLo: `ກັບລາຍການ ${original.journalNumber}: ${reason.trim()}`,
        descriptionEn: `Reversal of ${original.journalNumber}: ${reason.trim()}`,
        reversalOfJournalId: original.id,
        reversalReason: reason.trim(),
        preparedByUserId: actor.id,
        approvedByUserId: actor.id,
        postedByUserId: actor.id,
        postedAt: new Date(),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    for (const l of validation.normalizedLines) {
      await tx.insert(journalLines).values({
        organizationId: original.organizationId,
        officeId: l.officeId ?? original.officeId,
        departmentId: l.departmentId ?? original.departmentId,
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

    await tx
      .update(journalEntries)
      .set({
        status: 'REVERSED',
        reversedByJournalId: reversal.id,
        reversalReason: reason.trim(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: original.version + 1,
      })
      .where(eq(journalEntries.id, original.id));

    await writeAuditLog({
      organizationId: original.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ACCOUNTING',
      action: 'JOURNAL_REVERSED',
      entityType: 'journal_entries',
      entityId: original.id,
      summaryLo: `ກັບລາຍການໃບສຳຄັນ ${original.journalNumber} -> ${reversal.journalNumber}`,
      summaryEn: `Reversed posted journal ${original.journalNumber} via ${reversal.journalNumber}`,
      metadataJson: { reason: reason.trim(), reversalJournalId: reversal.id },
    });

    return reversal;
  });
}

// ============================================================================
// 2. POSTING RULES & PAYROLL-TO-GL IDEMPOTENT INTEGRATION
// ============================================================================

export async function listPostingRules() {
  return db.select().from(postingRules).orderBy(postingRules.ruleCode);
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
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(postingRules)
    .values({
      organizationId: org.id,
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
  return created;
}

export async function postPayrollRunToGlTransactional(
  actor: ErpActor,
  input: {
    payrollRunId: string;
    accountingPeriodId: string;
    accounts: PayrollPostingAccountMapping;
  },
) {
  const org = await getPrimaryOrganization();
  const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, input.payrollRunId));
  if (!run) throw domainError('NOT_FOUND', 'Payroll run not found.');

  const [period] = await db
    .select()
    .from(accountingPeriods)
    .where(eq(accountingPeriods.id, input.accountingPeriodId));
  if (!period) throw domainError('NOT_FOUND', 'Accounting period not found.');

  const otherDeductionsMinor =
    parseMinorUnits(run.totalDeductionsLak) -
    parseMinorUnits(run.totalTaxLak) -
    parseMinorUnits(run.totalSsoEmployeeLak);

  const plan = buildPayrollToGlPostingPlan({
    payrollRunId: run.id,
    runCode: run.runCode,
    payrollStatus: run.status,
    periodStatus: period.status as PeriodStatus,
    totalGrossLak: run.totalGrossLak,
    totalEmployerSsoLak: run.totalSsoEmployerLak,
    totalNetPayLak: run.totalNetLak,
    totalPitLak: run.totalTaxLak,
    totalEmployeeSsoLak: run.totalSsoEmployeeLak,
    totalOtherDeductionsLak: formatMinorUnits(otherDeductionsMinor > 0n ? otherDeductionsMinor : 0n),
    accounts: input.accounts,
  });

  if (!plan.valid) {
    throw domainError(plan.errorCode ?? 'PAYROLL_GL_INVALID', plan.errorMessage ?? 'Payroll GL posting invalid.');
  }

  const entry = await createJournalEntryTransactional(actor, {
    accountingPeriodId: period.id,
    entryDate: new Date().toISOString().slice(0, 10),
    journalType: 'PAYROLL',
    currencyCode: 'LAK',
    exchangeRate: '1.000000',
    referenceNo: run.runCode,
    sourceModule: 'HRM_PAYROLL',
    sourceEntityType: 'PAYROLL_RUN',
    sourceEntityId: run.id,
    idempotencyKey: plan.idempotencyKey,
    descriptionLo: `ລົງບັນຊີເງິນເດືອນລວມ ${run.runCode} (ແຍກຈາກການຢືນຢັນໂອນເງິນທະນາຄານ)`,
    descriptionEn: `Aggregated Payroll GL Posting ${run.runCode} (payment confirmation separate)`,
    autoPost: true,
    lines: plan.lines,
  });

  // Record transactional outbox + idempotency record
  await db
    .insert(transactionalOutbox)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      topic: plan.outboxEvent.topic,
      idempotencyKey: plan.idempotencyKey,
      payloadJson: { ...plan.outboxEvent.payloadJson, journalEntryId: entry.id },
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'PROCESSED',
      processedAt: new Date(),
    })
    .onConflictDoNothing();

  await db
    .insert(idempotencyRecords)
    .values({
      organizationId: org.id,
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
}

// ============================================================================
// 3. FINANCE & TREASURY (BANKS, CASH TX, PAYMENT REQUESTS, PAYMENTS, ADVANCES)
// ============================================================================

export async function listBankAccounts() {
  const rows = await db.select().from(bankAccounts).orderBy(bankAccounts.accountCode);
  // Never return encrypted ciphertext blob in standard list API
  return rows.map(({ accountNumberEncrypted: _omit, ...safe }) => safe);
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
  const org = await getPrimaryOrganization();
  const encrypted = await encryptSecretEnvelopeAsync(input.accountNumberRaw.trim(), `bank:${input.accountCode.trim()}`, {
    domain: 'hr_private',
  });
  const opening = formatMinorUnits(parseMinorUnits(input.openingBalance ?? '0'));
  const [created] = await db
    .insert(bankAccounts)
    .values({
      organizationId: org.id,
      officeId: input.officeId ?? actor.officeId,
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

  const { accountNumberEncrypted: _omit, ...safe } = created;
  return safe;
}

export async function listCashTransactions(limit = 100) {
  return db.select().from(cashTransactions).orderBy(desc(cashTransactions.transactionDate), desc(cashTransactions.createdAt)).limit(limit);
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
  const org = await getPrimaryOrganization();
  return db.transaction(async (tx) => {
    const [bank] = await tx.select().from(bankAccounts).where(eq(bankAccounts.id, input.bankAccountId));
    if (!bank) throw domainError('NOT_FOUND', 'Bank or cash account not found.');

    const rate = input.exchangeRate ?? '1.000000';
    const amtOrigMinor = parseMinorUnits(input.amountOriginal);
    if (amtOrigMinor <= 0n) throw domainError('INVALID_AMOUNT', 'Transaction amount must be positive.');
    const amtBaseMinor = convertToBaseMinorUnits(formatMinorUnits(amtOrigMinor), rate);

    const isInflow = input.transactionType === 'RECEIPT' || input.transactionType === 'TRANSFER_IN';
    const nextBalance = parseMinorUnits(bank.currentBalance) + (isInflow ? amtBaseMinor : -amtBaseMinor);

    const [created] = await tx
      .insert(cashTransactions)
      .values({
        organizationId: org.id,
        officeId: input.officeId ?? bank.officeId ?? actor.officeId,
        departmentId: input.departmentId ?? actor.departmentId,
        voucherNumber: makeCode(isInflow ? 'RV' : 'PV'),
        transactionType: input.transactionType,
        bankAccountId: bank.id,
        counterpartyBankAccountId: input.counterpartyBankAccountId ?? null,
        transactionDate: input.transactionDate,
        currencyCode: (input.currencyCode ?? bank.currencyCode).toUpperCase(),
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

    await tx
      .update(bankAccounts)
      .set({ currentBalance: formatMinorUnits(nextBalance), updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(bankAccounts.id, bank.id));

    await writeAuditLog({
      organizationId: org.id,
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
    });

    return created;
  });
}

export async function listPaymentRequests(limit = 100) {
  return db.select().from(paymentRequests).orderBy(desc(paymentRequests.createdAt)).limit(limit);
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
  const org = await getPrimaryOrganization();
  const rate = input.exchangeRate ?? '1.000000';
  const reqOrig = parseMinorUnits(input.requestedAmount);
  if (reqOrig <= 0n) throw domainError('INVALID_AMOUNT', 'Requested payment amount must be positive.');
  const reqBase = convertToBaseMinorUnits(formatMinorUnits(reqOrig), rate);

  const [created] = await db
    .insert(paymentRequests)
    .values({
      organizationId: org.id,
      officeId: input.officeId ?? actor.officeId,
      departmentId: input.departmentId ?? actor.departmentId,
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

  await writeAuditLog({
    organizationId: org.id,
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
  });

  return created;
}

export async function decidePaymentRequest(
  actor: ErpActor,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  reason = '',
) {
  const [existing] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, id));
  if (!existing) throw domainError('NOT_FOUND', 'Payment request not found.');
  if (existing.requestedByUserId === actor.id) {
    throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: requester cannot approve their own payment request.');
  }
  if (existing.status !== 'SUBMITTED' && existing.status !== 'DRAFT') {
    throw domainError('INVALID_STATUS', `Payment request is already ${existing.status}.`);
  }
  if (decision === 'REJECTED' && reason.trim().length < 3) {
    throw domainError('REASON_REQUIRED', 'Rejection reason is required.');
  }

  const [updated] = await db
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
    .where(eq(paymentRequests.id, id))
    .returning();

  await writeAuditLog({
    organizationId: existing.organizationId,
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
  });

  return updated;
}

export async function listPayments(limit = 100) {
  return db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.createdAt)).limit(limit);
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
  return db.transaction(async (tx) => {
    const [reqRow] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, input.paymentRequestId));
    if (!reqRow) throw domainError('NOT_FOUND', 'Payment request not found.');
    if (reqRow.status !== 'APPROVED') {
      throw domainError('INVALID_STATUS', 'Only APPROVED payment requests can be confirmed as paid.');
    }
    if (reqRow.requestedByUserId === actor.id) {
      throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: requester cannot confirm payment for their own request.');
    }

    const [bank] = await tx.select().from(bankAccounts).where(eq(bankAccounts.id, input.bankAccountId));
    if (!bank) throw domainError('NOT_FOUND', 'Bank account not found.');

    const paidBase = parseMinorUnits(reqRow.requestedAmountBase);
    const nextBalance = parseMinorUnits(bank.currentBalance) - paidBase;

    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId: reqRow.organizationId,
        officeId: reqRow.officeId ?? actor.officeId,
        departmentId: reqRow.departmentId ?? actor.departmentId,
        paymentNumber: makeCode('PAY'),
        paymentRequestId: reqRow.id,
        bankAccountId: bank.id,
        paymentMethod: input.paymentMethod ?? 'BANK_TRANSFER',
        paymentDate: input.paymentDate,
        currencyCode: reqRow.currencyCode,
        exchangeRate: reqRow.exchangeRate,
        paidAmount: reqRow.requestedAmount,
        paidAmountBase: reqRow.requestedAmountBase,
        bankReferenceNo: input.bankReferenceNo.trim(),
        confirmedByUserId: actor.id,
        notes: input.notes?.trim() ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'CONFIRMED',
      })
      .returning();

    await tx
      .update(paymentRequests)
      .set({ status: 'PAID', updatedBy: actor.id, updatedAt: new Date(), version: reqRow.version + 1 })
      .where(eq(paymentRequests.id, reqRow.id));

    await tx
      .update(bankAccounts)
      .set({ currentBalance: formatMinorUnits(nextBalance), updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(bankAccounts.id, bank.id));

    await writeAuditLog({
      organizationId: reqRow.organizationId,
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
    });

    return payment;
  });
}

export async function listCashAdvances() {
  return db.select().from(cashAdvances).orderBy(desc(cashAdvances.advanceDate));
}

export async function createCashAdvance(
  actor: ErpActor,
  input: { advanceDate: string; expectedSettlementDate?: string | null; amountBase: string; purpose: string; officeId?: string | null; departmentId?: string | null },
) {
  const org = await getPrimaryOrganization();
  const amt = parseMinorUnits(input.amountBase);
  if (amt <= 0n) throw domainError('INVALID_AMOUNT', 'Cash advance amount must be positive.');
  const [created] = await db
    .insert(cashAdvances)
    .values({
      organizationId: org.id,
      officeId: input.officeId ?? actor.officeId,
      departmentId: input.departmentId ?? actor.departmentId,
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
  return created;
}

export async function createBankReconciliation(
  actor: ErpActor,
  input: { bankAccountId: string; statementDate: string; statementClosingBalance: string; matchedTransactionIds?: string[]; notes?: string },
) {
  const [bank] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, input.bankAccountId));
  if (!bank) throw domainError('NOT_FOUND', 'Bank account not found.');
  const stmt = parseMinorUnits(input.statementClosingBalance);
  const book = parseMinorUnits(bank.currentBalance);
  const variance = stmt - book;

  const [created] = await db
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

  return created;
}

export async function listBankReconciliations() {
  return db.select().from(bankReconciliations).orderBy(desc(bankReconciliations.statementDate));
}

// ============================================================================
// 4. BUDGET MANAGEMENT (TRANSACTIONAL RESERVATIONS, RELEASES, REVISIONS)
// ============================================================================

export async function listBudgetsWithLines() {
  const [allBudgets, allLines] = await Promise.all([
    db.select().from(budgets).orderBy(desc(budgets.createdAt)),
    db.select().from(budgetLines).orderBy(budgetLines.createdAt),
  ]);
  const lineMap = new Map<string, Array<typeof allLines[number] & { availableBase: string }>>();
  for (const l of allLines) {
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
  return allBudgets.map((b) => ({ ...b, lines: lineMap.get(b.id) ?? [] }));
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
  const org = await getPrimaryOrganization();
  return db.transaction(async (tx) => {
    let totalMinor = 0n;
    for (const l of input.lines) {
      totalMinor += parseMinorUnits(l.allocatedBase);
    }

    const [budget] = await tx
      .insert(budgets)
      .values({
        organizationId: org.id,
        officeId: input.officeId ?? actor.officeId,
        departmentId: input.departmentId ?? actor.departmentId,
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
          organizationId: org.id,
          officeId: input.officeId ?? actor.officeId,
          departmentId: input.departmentId ?? actor.departmentId,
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

    await writeAuditLog({
      organizationId: org.id,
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
    });

    return { ...budget, lines: createdLines };
  });
}

/**
 * Concurrency-safe PostgreSQL transactional budget reservation (`SELECT ... FOR UPDATE`).
 * Prevents concurrent overcommitment race conditions.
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
) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      allocated_base: string;
      revised_base: string;
      reserved_base: string;
      committed_base: string;
      actual_base: string;
      version: number;
    }>(sql`SELECT id, organization_id, allocated_base, revised_base, reserved_base, committed_base, actual_base, version FROM budget_lines WHERE id = ${input.budgetLineId} FOR UPDATE`);

    const row = locked.rows[0];
    if (!row) throw domainError('NOT_FOUND', 'Budget line not found.');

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
      throw domainError('BUDGET_EXCEEDED', evalRes.reason);
    }

    const [reservation] = await tx
      .insert(budgetReservations)
      .values({
        organizationId: row.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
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

    await tx
      .update(budgetLines)
      .set({
        reservedBase: evalRes.newReservedBase,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: row.version + 1,
      })
      .where(eq(budgetLines.id, row.id));

    return { reservation, availableAfterBase: evalRes.availableAfterBase };
  });
}

export async function releaseOrTransitionBudgetReservation(
  actor: ErpActor,
  sourceEntityType: string,
  sourceEntityId: string,
  action: 'RELEASE' | 'COMMIT' | 'CONSUME',
) {
  return db.transaction(async (tx) => {
    const [resRow] = await tx
      .select()
      .from(budgetReservations)
      .where(
        and(
          eq(budgetReservations.sourceEntityType, sourceEntityType),
          eq(budgetReservations.sourceEntityId, sourceEntityId),
          eq(budgetReservations.status, 'ACTIVE'),
        ),
      );
    if (!resRow) return null;

    const locked = await tx.execute<{
      id: string;
      allocated_base: string;
      revised_base: string;
      reserved_base: string;
      committed_base: string;
      actual_base: string;
      version: number;
    }>(sql`SELECT id, allocated_base, revised_base, reserved_base, committed_base, actual_base, version FROM budget_lines WHERE id = ${resRow.budgetLineId} FOR UPDATE`);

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
      resRow.amountBase,
    );

    await tx
      .update(budgetLines)
      .set({
        reservedBase: nextState.reservedBase,
        committedBase: nextState.committedBase,
        actualBase: nextState.actualBase,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: line.version + 1,
      })
      .where(eq(budgetLines.id, line.id));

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
      .where(eq(budgetReservations.id, resRow.id))
      .returning();

    return updatedRes;
  });
}

export async function reviseBudgetLine(
  actor: ErpActor,
  budgetLineId: string,
  deltaAmountBase: string,
  reason: string,
) {
  if (!reason || reason.trim().length < 5) throw domainError('REASON_REQUIRED', 'Budget revision reason is required.');
  return db.transaction(async (tx) => {
    const [line] = await tx.select().from(budgetLines).where(eq(budgetLines.id, budgetLineId));
    if (!line) throw domainError('NOT_FOUND', 'Budget line not found.');
    const prev = parseMinorUnits(line.revisedBase) > 0n ? parseMinorUnits(line.revisedBase) : parseMinorUnits(line.allocatedBase);
    const delta = parseMinorUnits(deltaAmountBase);
    const nextAmt = prev + delta;
    if (nextAmt < 0n) throw domainError('INVALID_AMOUNT', 'Revised budget cannot be negative.');

    const [rev] = await tx
      .insert(budgetRevisions)
      .values({
        organizationId: line.organizationId,
        officeId: line.officeId,
        departmentId: line.departmentId,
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

    await tx
      .update(budgetLines)
      .set({ revisedBase: formatMinorUnits(nextAmt), updatedBy: actor.id, updatedAt: new Date(), version: line.version + 1 })
      .where(eq(budgetLines.id, line.id));

    return rev;
  });
}

// ============================================================================
// 5. FINANCIAL EXECUTIVE DASHBOARD (100% REAL DATABASE AGGREGATION)
// ============================================================================

export async function getFinanceDashboardData(viewerRole: RoleCode): Promise<FinanceDashboardPayload> {
  const [
    banks,
    arInvoices,
    apInvoices,
    coa,
    postedJournals,
    allJournalLines,
    allBudgetLines,
    payReqs,
    prs,
    draftJournals,
    allPayrollRuns,
    payrollLinks,
    allStockBalances,
    allProducts,
    allDepts,
    allOffices,
    allSuppliers,
    allWarehouses,
  ] = await Promise.all([
    db.select().from(bankAccounts),
    db.select().from(invoices),
    db.select().from(supplierInvoices),
    db.select().from(chartOfAccounts),
    db.select().from(journalEntries).where(eq(journalEntries.status, 'POSTED')),
    db.select().from(journalLines),
    db.select().from(budgetLines),
    db.select().from(paymentRequests).where(eq(paymentRequests.status, 'SUBMITTED')),
    db.select().from(purchaseRequests).where(eq(purchaseRequests.status, 'SUBMITTED')),
    db.select().from(journalEntries).where(eq(journalEntries.status, 'DRAFT')),
    db.select().from(payrollRuns),
    db.select().from(accountingSourceLinks).where(eq(accountingSourceLinks.sourceEntityType, 'PAYROLL_RUN')),
    db.select().from(stockBalances),
    db.select().from(products),
    db.select().from(departments),
    db.select().from(offices),
    db.select().from(suppliers),
    db.select().from(warehouses),
  ]);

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
  const unpostedPayrollRunsCount = allPayrollRuns.filter(
    (r) => ['APPROVED', 'FINALIZED'].includes(r.status) && !postedPayrollIds.has(r.id),
  ).length;

  const prodMap = new Map(allProducts.map((p) => [p.id, p]));
  let lowStockItemsCount = 0;
  for (const sb of allStockBalances) {
    const p = prodMap.get(sb.productId);
    if (p && Number(sb.onHandQuantity) <= Number(p.reorderPoint) && Number(p.reorderPoint) > 0) {
      lowStockItemsCount += 1;
    }
  }

  const deptSpendSummary = allDepts.map((d) => {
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

  const whOfficeMap = new Map(allWarehouses.map((w) => [w.id, w.officeId]));
  const officeSummary = allOffices.map((o) => {
    let oCash = 0n;
    for (const b of banks) if (b.officeId === o.id) oCash += parseMinorUnits(b.currentBalance);
    let oInv = 0n;
    for (const sb of allStockBalances) {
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
    viewerRole,
  };
}

// ============================================================================
// 6. ALL 19 FINANCIAL & OPERATIONAL ERP REPORTS (REAL DATABASE AGGREGATION)
// ============================================================================

export async function generateErpReport(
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

  const [coa, postedJournals, allLines] = await Promise.all([
    db.select().from(chartOfAccounts).orderBy(chartOfAccounts.accountCode),
    db.select().from(journalEntries).where(eq(journalEntries.status, 'POSTED')).orderBy(journalEntries.entryDate),
    db.select().from(journalLines),
  ]);

  const filteredJournals = postedJournals.filter((j) => {
    if (filters.startDate && j.entryDate < filters.startDate) return false;
    if (filters.endDate && j.entryDate > filters.endDate) return false;
    if (filters.officeId && j.officeId !== filters.officeId) return false;
    if (filters.departmentId && j.departmentId !== filters.departmentId) return false;
    return true;
  });
  const filteredJournalMap = new Map(filteredJournals.map((j) => [j.id, j]));
  const filteredLines = allLines.filter((l) => filteredJournalMap.has(l.journalEntryId));
  const coaMap = new Map(coa.map((c) => [c.id, c]));

  const tb = computeTrialBalance(
    coa.map((c) => ({
      id: c.id,
      accountCode: c.accountCode,
      nameLo: c.nameLo,
      nameEn: c.nameEn,
      accountType: c.accountType as AccountType,
      normalBalance: c.normalBalance as 'DEBIT' | 'CREDIT',
    })),
    filteredLines.map((l) => ({ accountId: l.accountId, debitBase: l.debitBase, creditBase: l.creditBase })),
  );

  switch (reportCode) {
    case 'TRIAL_BALANCE':
      return {
        reportCode,
        titleLo: 'ໃບດຸ່ນດ່ຽງ (Trial Balance)',
        titleEn: 'Trial Balance',
        generatedAt,
        filtersApplied: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
        columns: [
          { key: 'accountCode', labelLo: 'ເລກບັນຊີ', labelEn: 'Account Code' },
          { key: 'nameLo', labelLo: 'ຊື່ບັນຊີ (ລາວ)', labelEn: 'Account Name (Lao)' },
          { key: 'accountType', labelLo: 'ໝວດບັນຊີ', labelEn: 'Type' },
          { key: 'totalDebitBase', labelLo: 'ລວມເດບິດ (LAK)', labelEn: 'Total Debit' },
          { key: 'totalCreditBase', labelLo: 'ລວມເຄຣດິດ (LAK)', labelEn: 'Total Credit' },
          { key: 'closingDebitBase', labelLo: 'ຍອດຄົງເຫຼືອ ເດບິດ', labelEn: 'Closing Debit' },
          { key: 'closingCreditBase', labelLo: 'ຍອດຄົງເຫຼືອ ເຄຣດິດ', labelEn: 'Closing Credit' },
        ],
        rows: tb.rows.map((r) => ({ ...r })),
        totals: {
          grandTotalDebitBase: tb.grandTotalDebitBase,
          grandTotalCreditBase: tb.grandTotalCreditBase,
          balanced: tb.isBalanced ? 'YES' : 'NO',
        },
      };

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
        filtersApplied: { accountId: filters.accountId ?? null },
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
        filtersApplied: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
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
      const bsRows = tb.rows.filter((r) => ['ASSET', 'LIABILITY', 'EQUITY'].includes(r.accountType));
      let assets = 0n;
      let liabilities = 0n;
      let equity = 0n;
      for (const r of bsRows) {
        const val = parseMinorUnits(r.netBalanceBase);
        if (r.accountType === 'ASSET') assets += val;
        else if (r.accountType === 'LIABILITY') liabilities += val;
        else equity += val;
      }
      return {
        reportCode,
        titleLo: 'ໃບສະຫຼຸບຊັບສົມບັດ (Balance Sheet)',
        titleEn: 'Balance Sheet',
        generatedAt,
        filtersApplied: { endDate: asOfDate },
        columns: [
          { key: 'accountType', labelLo: 'ໝວດ', labelEn: 'Section' },
          { key: 'accountCode', labelLo: 'ເລກບັນຊີ', labelEn: 'Account Code' },
          { key: 'nameLo', labelLo: 'ຊື່ບັນຊີ', labelEn: 'Account Name' },
          { key: 'netBalanceBase', labelLo: 'ຍອດຄົງເຫຼືອ (LAK)', labelEn: 'Balance (LAK)' },
        ],
        rows: bsRows.map((r) => ({ ...r })),
        totals: {
          totalAssetsBase: formatMinorUnits(assets),
          totalLiabilitiesBase: formatMinorUnits(liabilities),
          totalEquityBase: formatMinorUnits(equity),
        },
      };
    }

    case 'INCOME_STATEMENT': {
      const plRows = tb.rows.filter((r) => ['REVENUE', 'EXPENSE'].includes(r.accountType));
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
        filtersApplied: { startDate: filters.startDate ?? null, endDate: asOfDate },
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
        db.select().from(cashTransactions).orderBy(desc(cashTransactions.transactionDate)),
        db.select().from(bankAccounts),
      ]);
      const bankMap = new Map(banks.map((b) => [b.id, b]));
      const filtered = txs.filter((t) => {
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
              : 'ໃບລາຍງານກະແສເງິນສົດ (Cash Flow Statement)',
        titleEn: reportCode.replace(/_/g, ' '),
        generatedAt,
        filtersApplied: { startDate: filters.startDate ?? null, endDate: asOfDate },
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
          totalInflowBase: formatMinorUnits(inflow),
          totalOutflowBase: formatMinorUnits(outflow),
          netCashFlowBase: formatMinorUnits(inflow - outflow),
        },
      };
    }

    case 'BUDGET_VS_ACTUAL':
    case 'BUDGET_COMMITMENT': {
      const [lines, budList] = await Promise.all([db.select().from(budgetLines), db.select().from(budgets)]);
      const bMap = new Map(budList.map((b) => [b.id, b]));
      return {
        reportCode,
        titleLo:
          reportCode === 'BUDGET_VS_ACTUAL'
            ? 'ລາຍງານງົບປະມານ ທຽບກັບ ການໃຊ້ຈ່າຍຕົວຈິງ'
            : 'ລາຍງານການຈອງ ແລະ ຜູກມັດງົບປະມານ (Budget Commitments)',
        titleEn: reportCode === 'BUDGET_VS_ACTUAL' ? 'Budget vs Actual Report' : 'Budget Commitment Report',
        generatedAt,
        filtersApplied: { departmentId: filters.departmentId ?? null },
        columns: [
          { key: 'budgetCode', labelLo: 'ລະຫັດງົບປະມານ', labelEn: 'Budget Code' },
          { key: 'lineNameLo', labelLo: 'ລາຍການງົບປະມານ', labelEn: 'Budget Line' },
          { key: 'revisedBase', labelLo: 'ງົບອະນຸມັດ (LAK)', labelEn: 'Approved Budget' },
          { key: 'reservedBase', labelLo: 'ຈອງແລ້ວ PR', labelEn: 'Reserved (PR)' },
          { key: 'committedBase', labelLo: 'ຜູກມັດ PO', labelEn: 'Committed (PO)' },
          { key: 'actualBase', labelLo: 'ໃຊ້ຈ່າຍຕົວຈິງ', labelEn: 'Actual' },
          { key: 'availableBase', labelLo: 'ຍອດຄົງເຫຼືອ', labelEn: 'Remaining' },
        ],
        rows: lines.map((l) => {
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
      const [invs, custs] = await Promise.all([db.select().from(invoices), db.select().from(customers)]);
      const cMap = new Map(custs.map((c) => [c.id, c]));
      const filtered = invs.filter((i) => !filters.customerId || i.customerId === filters.customerId);
      return {
        reportCode,
        titleLo: reportCode === 'AR_AGING' ? 'ລາຍງານອາຍຸໜີ້ລູກໜີ້ (AR Aging)' : 'ໃບແຈ້ງຍອດລູກຄ້າ (Customer Statement)',
        titleEn: reportCode === 'AR_AGING' ? 'Accounts Receivable Aging' : 'Customer Statement',
        generatedAt,
        filtersApplied: { customerId: filters.customerId ?? null, asOfDate },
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
      const [invs, sups] = await Promise.all([db.select().from(supplierInvoices), db.select().from(suppliers)]);
      const sMap = new Map(sups.map((s) => [s.id, s]));
      const filtered = invs.filter((i) => !filters.supplierId || i.supplierId === filters.supplierId);
      return {
        reportCode,
        titleLo: reportCode === 'AP_AGING' ? 'ລາຍງານອາຍຸໜີ້ເຈົ້າໜີ້ (AP Aging)' : 'ໃບແຈ້ງຍອດຜູ້ສະໜອງ (Supplier Statement)',
        titleEn: reportCode === 'AP_AGING' ? 'Accounts Payable Aging' : 'Supplier Statement',
        generatedAt,
        filtersApplied: { supplierId: filters.supplierId ?? null, asOfDate },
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
      const [orders, custs] = await Promise.all([db.select().from(salesOrders), db.select().from(customers)]);
      const cMap = new Map(custs.map((c) => [c.id, c]));
      return {
        reportCode,
        titleLo: 'ລາຍງານການຂາຍ (Sales Report)',
        titleEn: 'Sales Report',
        generatedAt,
        filtersApplied: {},
        columns: [
          { key: 'orderNumber', labelLo: 'ເລກໃບສັ່ງຂາຍ', labelEn: 'Sales Order' },
          { key: 'customerName', labelLo: 'ລູກຄ້າ', labelEn: 'Customer' },
          { key: 'orderDate', labelLo: 'ວັນທີ', labelEn: 'Order Date' },
          { key: 'deliveryStatus', labelLo: 'ການຈັດສົ່ງ', labelEn: 'Delivery' },
          { key: 'totalBase', labelLo: 'ມູນຄ່າລວມ (LAK)', labelEn: 'Total (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: orders.map((o) => ({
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
      const [pos, sups] = await Promise.all([db.select().from(purchaseOrders), db.select().from(suppliers)]);
      const sMap = new Map(sups.map((s) => [s.id, s]));
      return {
        reportCode,
        titleLo: 'ລາຍງານການຈັດຊື້ (Procurement Report)',
        titleEn: 'Procurement Report',
        generatedAt,
        filtersApplied: {},
        columns: [
          { key: 'poNumber', labelLo: 'ເລກ PO', labelEn: 'PO Number' },
          { key: 'supplierName', labelLo: 'ຜູ້ສະໜອງ', labelEn: 'Supplier' },
          { key: 'orderDate', labelLo: 'ວັນທີ', labelEn: 'Order Date' },
          { key: 'receivingStatus', labelLo: 'ສະຖານະຮັບສິນຄ້າ', labelEn: 'Receiving' },
          { key: 'totalBase', labelLo: 'ມູນຄ່າລວມ (LAK)', labelEn: 'Total (LAK)' },
          { key: 'status', labelLo: 'ສະຖານະ', labelEn: 'Status' },
        ],
        rows: pos.map((p) => ({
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
        db.select().from(stockMovements).orderBy(desc(stockMovements.createdAt)).limit(200),
        db.select().from(products),
        db.select().from(warehouses),
      ]);
      const pMap = new Map(prods.map((p) => [p.id, p]));
      const wMap = new Map(whs.map((w) => [w.id, w]));
      return {
        reportCode,
        titleLo: 'ລາຍງານການເຄື່ອນໄຫວສາງ (Inventory Movement Report)',
        titleEn: 'Inventory Movement Report',
        generatedAt,
        filtersApplied: {},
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
        rows: movs.map((m) => ({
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
        db.select().from(stockBalances),
        db.select().from(products),
        db.select().from(warehouses),
      ]);
      const pMap = new Map(prods.map((p) => [p.id, p]));
      const wMap = new Map(whs.map((w) => [w.id, w]));
      let grandVal = 0n;
      const rows = bals.map((b) => {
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
        filtersApplied: {},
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
        db.select().from(payrollRuns).orderBy(desc(payrollRuns.createdAt)),
        db.select().from(accountingSourceLinks).where(eq(accountingSourceLinks.sourceEntityType, 'PAYROLL_RUN')),
        db.select().from(journalEntries).where(eq(journalEntries.journalType, 'PAYROLL')),
      ]);
      const linkMap = new Map(links.map((l) => [l.sourceEntityId, l]));
      const jMap = new Map(jEntries.map((j) => [j.id, j]));
      return {
        reportCode,
        titleLo: 'ລາຍງານກະທົບຍອດເງິນເດືອນ-ບັນຊີ (Payroll Posting Reconciliation)',
        titleEn: 'Payroll Posting Reconciliation Report',
        generatedAt,
        filtersApplied: {},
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
