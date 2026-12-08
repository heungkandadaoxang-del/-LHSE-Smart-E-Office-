import crypto from 'crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  departments,
  employeeAssignments,
  employeeImportBatches,
  employeeImportStagingRows,
  employeePrivateProfiles,
  employees,
  offices,
} from './schema.ts';
import { writeAuditLog } from './repository.ts';
import {
  decryptSecretEnvelopeWithLegacyFallbackAsync,
  encryptSecretEnvelopeAsync,
} from '../lib/cryptoEnvelope.ts';
import {
  ConfidentialHrPayload,
  ExistingEmployeeReference,
  isIncompleteEmployeeName,
  isValidEmailAddress,
  parseCsvEmployeeBuffer,
  parseDerivedJsonBuffer,
  parseExcelWorkbookBuffer,
  ParsedEmployeeImportResult,
  StagingIssue,
  StagingRowStatus,
} from '../phase3/employeeImportEngine.ts';
import {
  canAccessEmployeeImportCenter,
  canCommitEmployeeImport,
  canMutateEmployeeImport,
  HrmActorContext,
} from '../phase3/hrmPolicy.ts';
import {
  EmployeeImportBatchDetail,
  EmployeeImportBatchRecord,
  EmployeeImportCommitResult,
  EmployeeImportReconciliationSummary,
  EmployeeImportStagingRowRecord,
} from '../phase3/types.ts';

function shortImportCode(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `EMP-IMP-${ymd}-${rnd}`;
}

function throwCodedError(code: string, message: string, statusCode = 400): never {
  const err = new Error(message) as Error & { code?: string; statusCode?: number };
  err.code = code;
  err.statusCode = statusCode;
  throw err;
}

function toBatchRecord(row: typeof employeeImportBatches.$inferSelect): EmployeeImportBatchRecord {
  const rec = (row.reconciliationReportJson ?? {}) as unknown as EmployeeImportReconciliationSummary;
  return {
    id: row.id,
    batchCode: row.batchCode,
    sourceFilename: row.sourceFilename,
    sourceFormat: (row.sourceFormat as 'XLSX' | 'CSV' | 'JSON') || 'XLSX',
    fileSha256: row.fileSha256,
    expectedHeadcount: row.expectedHeadcount,
    worksheetCount: row.worksheetCount,
    totalRawRows: row.totalRawRows,
    uniqueEmployeeCount: row.uniqueEmployeeCount,
    readyCount: row.readyCount,
    pendingReviewCount: row.pendingReviewCount,
    duplicateCount: row.duplicateCount,
    incompleteCount: row.incompleteCount,
    missingEmailCount: row.missingEmailCount,
    invalidEmailCount: row.invalidEmailCount,
    conflictCount: row.conflictCount,
    committedCount: row.committedCount,
    restrictedColumnsBlocked: Array.isArray(row.restrictedColumnsBlockedJson)
      ? row.restrictedColumnsBlockedJson
      : [],
    reconciliationReport: rec,
    status: row.status as EmployeeImportBatchRecord['status'],
    committedAt: row.committedAt ? row.committedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toStagingRowRecord(
  row: typeof employeeImportStagingRows.$inferSelect,
  confidential?: ConfidentialHrPayload | null,
): EmployeeImportStagingRowRecord {
  return {
    id: row.id,
    batchId: row.batchId,
    rowOrder: row.rowOrder,
    worksheetName: row.worksheetName,
    sourceRowNumber: row.sourceRowNumber,
    rowStatus: row.rowStatus as EmployeeImportStagingRowRecord['rowStatus'],
    employeeCode: row.employeeCode,
    fullNameLo: row.fullNameLo,
    fullNameEn: row.fullNameEn,
    rawOrgUnit: row.rawOrgUnit,
    isBoardOfDirectors: row.isBoardOfDirectors,
    mappedDepartmentId: row.mappedDepartmentId ?? null,
    mappedDepartmentCode: row.mappedDepartmentCode,
    mappedOfficeId: row.mappedOfficeId ?? null,
    mappedOfficeCode: row.mappedOfficeCode,
    positionLo: row.positionLo,
    positionEn: row.positionEn,
    officialEmail: row.officialEmail,
    employmentType: row.employmentType,
    employmentStatus: row.employmentStatus,
    hireDate: row.hireDate,
    reportingManagerName: row.reportingManagerName,
    hasConfidentialData: row.hasConfidentialData,
    confidentialSummary: confidential
      ? {
          hasPhone: Boolean(confidential.phone),
          hasDob: Boolean(confidential.dateOfBirth),
          hasAddress: Boolean(confidential.residentialAddress),
          hasNationalId: Boolean(confidential.nationalIdNumber || confidential.passportNumber),
          hasEducation: Boolean(confidential.educationSummary || confidential.qualifications),
        }
      : undefined,
    restrictedFieldsStripped: Array.isArray(row.restrictedFieldsStrippedJson)
      ? row.restrictedFieldsStrippedJson
      : [],
    issues: Array.isArray(row.issuesJson) ? row.issuesJson : [],
    matchedEmployeeId: row.matchedEmployeeId ?? null,
    committedEmployeeId: row.committedEmployeeId ?? null,
    resolutionNotes: row.resolutionNotes,
  };
}

export async function listEmployeeImportBatchesForActor(
  actor: HrmActorContext,
): Promise<EmployeeImportBatchRecord[]> {
  const decision = canAccessEmployeeImportCenter(actor);
  if (!decision.allowed) throwCodedError(decision.code, decision.reason, 403);

  const rows = await db
    .select()
    .from(employeeImportBatches)
    .where(eq(employeeImportBatches.organizationId, actor.organizationId))
    .orderBy(desc(employeeImportBatches.createdAt))
    .limit(50);

  return rows.map(toBatchRecord);
}

export async function stageEmployeeImportFile(params: {
  actor: HrmActorContext;
  filename: string;
  format: 'XLSX' | 'CSV' | 'JSON';
  buffer: Buffer;
  expectedHeadcount?: number;
  correlationId?: string;
}): Promise<EmployeeImportBatchDetail> {
  const decision = canMutateEmployeeImport(params.actor);
  if (!decision.allowed) throwCodedError(decision.code, decision.reason, 403);

  const orgId = params.actor.organizationId;
  const fileSha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  // Load existing departments, offices, and employees for exact reconciliation & zero-duplicate matching
  const [orgDepts, orgOffices, existingDbEmployees] = await Promise.all([
    db.select().from(departments).where(eq(departments.organizationId, orgId)),
    db.select().from(offices).where(eq(offices.organizationId, orgId)),
    db.select().from(employees).where(eq(employees.organizationId, orgId)),
  ]);

  const deptByCode = new Map(orgDepts.map((d) => [d.code.toUpperCase(), d]));
  const deptById = new Map(orgDepts.map((d) => [d.id, d]));
  const officeByCode = new Map(orgOffices.map((o) => [o.code.toUpperCase(), o]));

  const existingRefs: ExistingEmployeeReference[] = existingDbEmployees.map((e) => ({
    id: e.id,
    employeeCode: e.employeeCode,
    email: e.email,
    fullNameLo: e.fullNameLo,
    fullNameEn: e.fullNameEn,
    departmentCode: deptById.get(e.departmentId)?.code,
  }));

  let parsed: ParsedEmployeeImportResult;
  if (params.format === 'XLSX') {
    parsed = await parseExcelWorkbookBuffer(params.buffer, {
      existingEmployees: existingRefs,
      expectedHeadcount: params.expectedHeadcount ?? 103,
    });
  } else if (params.format === 'CSV') {
    parsed = parseCsvEmployeeBuffer(params.buffer, {
      existingEmployees: existingRefs,
      expectedHeadcount: params.expectedHeadcount ?? 103,
    });
  } else {
    parsed = parseDerivedJsonBuffer(params.buffer, {
      existingEmployees: existingRefs,
      expectedHeadcount: params.expectedHeadcount ?? 103,
    });
  }

  const batchCode = shortImportCode();

  // Encrypt CONFIDENTIAL_HR payloads BEFORE persistence using hr_private cryptographic domain
  const preparedRows = await Promise.all(
    parsed.rows.map(async (r) => {
      const mappedDept = r.mappedDepartmentCode ? deptByCode.get(r.mappedDepartmentCode.toUpperCase()) : undefined;
      const mappedOffice = r.mappedOfficeCode ? officeByCode.get(r.mappedOfficeCode.toUpperCase()) : undefined;

      let encryptedConf: string | null = null;
      if (r.hasConfidentialData) {
        encryptedConf = await encryptSecretEnvelopeAsync(
          JSON.stringify(r.confidentialHr),
          `import-staging:${orgId}:${r.dedupKey}`,
          { domain: 'hr_private' },
        );
      }

      return {
        row: r,
        mappedDepartmentId: mappedDept?.id ?? null,
        mappedOfficeId: mappedOffice?.id ?? null,
        encryptedConf,
      };
    }),
  );

  const result = await db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(employeeImportBatches)
      .values({
        organizationId: orgId,
        officeId: params.actor.officeId,
        departmentId: params.actor.departmentId,
        batchCode,
        sourceFilename: params.filename,
        sourceFormat: params.format,
        fileSha256,
        expectedHeadcount: parsed.report.expectedHeadcount,
        worksheetCount: parsed.report.worksheetCount,
        totalRawRows: parsed.report.totalRawRows,
        uniqueEmployeeCount: parsed.report.actualUniqueEmployees,
        readyCount: parsed.report.validReadyRecords,
        pendingReviewCount: parsed.report.pendingHrReviewRecords,
        duplicateCount: parsed.report.duplicateRecords,
        incompleteCount: parsed.report.incompleteRecords,
        missingEmailCount: parsed.report.missingEmailRecords,
        invalidEmailCount: parsed.report.invalidEmailRecords,
        conflictCount: parsed.report.conflictRecords,
        committedCount: 0,
        restrictedColumnsBlockedJson: parsed.report.restrictedColumnsBlocked,
        reconciliationReportJson: parsed.report as unknown as Record<string, unknown>,
        uploadedByUserId: params.actor.id,
        createdBy: params.actor.id,
        updatedBy: params.actor.id,
        status: 'STAGED',
      })
      .returning();

    const insertedRows: Array<typeof employeeImportStagingRows.$inferSelect> = [];
    if (preparedRows.length > 0) {
      const chunkSize = 100;
      for (let i = 0; i < preparedRows.length; i += chunkSize) {
        const chunk = preparedRows.slice(i, i + chunkSize);
        const rows = await tx
          .insert(employeeImportStagingRows)
          .values(
            chunk.map((item) => ({
              organizationId: orgId,
              batchId: batch.id,
              rowOrder: item.row.rowOrder,
              worksheetName: item.row.worksheetName.slice(0, 120),
              sourceRowNumber: item.row.sourceRowNumber,
              dedupKey: item.row.dedupKey.slice(0, 180),
              rowStatus: item.row.rowStatus,
              employeeCode: item.row.employeeCode.slice(0, 40),
              fullNameLo: item.row.fullNameLo,
              fullNameEn: item.row.fullNameEn,
              rawOrgUnit: item.row.rawOrgUnit,
              isBoardOfDirectors: item.row.isBoardOfDirectors,
              mappedDepartmentId: item.mappedDepartmentId,
              mappedDepartmentCode: item.row.mappedDepartmentCode.slice(0, 30),
              mappedOfficeId: item.mappedOfficeId,
              mappedOfficeCode: item.row.mappedOfficeCode.slice(0, 30),
              positionLo: item.row.positionLo,
              positionEn: item.row.positionEn,
              officialEmail: item.row.officialEmail,
              employmentType: item.row.employmentType.slice(0, 30),
              employmentStatus: item.row.employmentStatus.slice(0, 30),
              hireDate: item.row.hireDate.slice(0, 20),
              reportingManagerName: item.row.reportingManagerName,
              confidentialPayloadEncrypted: item.encryptedConf,
              hasConfidentialData: item.row.hasConfidentialData,
              restrictedFieldsStrippedJson: item.row.restrictedFieldsStripped,
              issuesJson: item.row.issues,
              matchedEmployeeId: item.row.matchedExistingEmployeeId ?? null,
              createdBy: params.actor.id,
              updatedBy: params.actor.id,
              status: 'ACTIVE',
            })),
          )
          .returning();
        insertedRows.push(...rows);
      }
    }

    return { batch, insertedRows };
  });

  await writeAuditLog({
    organizationId: orgId,
    officeId: params.actor.officeId,
    departmentId: params.actor.departmentId,
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleCode,
    module: 'HRM_EMPLOYEE_IMPORT',
    action: 'EMPLOYEE_IMPORT_STAGED',
    entityType: 'employee_import_batches',
    entityId: result.batch.id,
    summaryLo: `ນຳເຂົ້າຊຸດຂໍ້ມູນພະນັກງານ ${batchCode} ເຂົ້າ Staging (${parsed.report.actualUniqueEmployees} ລາຍຊື່)`,
    summaryEn: `Staged employee import batch ${batchCode} (${parsed.report.actualUniqueEmployees} unique records)`,
    metadataJson: {
      batchCode,
      sourceFormat: params.format,
      fileSha256,
      worksheetCount: parsed.report.worksheetCount,
      uniqueEmployeeCount: parsed.report.actualUniqueEmployees,
      readyCount: parsed.report.validReadyRecords,
      pendingReviewCount: parsed.report.pendingHrReviewRecords,
      duplicateCount: parsed.report.duplicateRecords,
      restrictedColumnsBlocked: parsed.report.restrictedColumnsBlocked,
      correlationId: params.correlationId,
    },
  });

  return {
    batch: toBatchRecord(result.batch),
    rows: result.insertedRows.map((row, idx) => toStagingRowRecord(row, preparedRows[idx]?.row.confidentialHr)),
  };
}

export async function getEmployeeImportBatchDetailForActor(
  actor: HrmActorContext,
  batchId: string,
): Promise<EmployeeImportBatchDetail> {
  const decision = canAccessEmployeeImportCenter(actor);
  if (!decision.allowed) throwCodedError(decision.code, decision.reason, 403);

  const [batch] = await db
    .select()
    .from(employeeImportBatches)
    .where(and(eq(employeeImportBatches.id, batchId), eq(employeeImportBatches.organizationId, actor.organizationId)));

  if (!batch) throwCodedError('NOT_FOUND', 'Employee import batch not found.', 404);

  const stagingRows = await db
    .select()
    .from(employeeImportStagingRows)
    .where(eq(employeeImportStagingRows.batchId, batch.id))
    .orderBy(asc(employeeImportStagingRows.rowOrder));

  // Only inspect confidential field flags (never return raw national IDs / personal PII in list JSON)
  const hydratedRows = await Promise.all(
    stagingRows.map(async (r) => {
      let conf: ConfidentialHrPayload | null = null;
      if (r.hasConfidentialData && r.confidentialPayloadEncrypted) {
        try {
          const dec = await decryptSecretEnvelopeWithLegacyFallbackAsync(
            r.confidentialPayloadEncrypted,
            `import-staging:${actor.organizationId}:${r.dedupKey}`,
            { primaryDomain: 'hr_private', legacyDomains: ['mfa'] },
          );
          conf = JSON.parse(dec.plaintext) as ConfidentialHrPayload;
        } catch {
          conf = null;
        }
      }
      return toStagingRowRecord(r, conf);
    }),
  );

  return {
    batch: toBatchRecord(batch),
    rows: hydratedRows,
  };
}

async function recalculateBatchCounters(batchId: string, organizationId: string) {
  const rows = await db
    .select()
    .from(employeeImportStagingRows)
    .where(and(eq(employeeImportStagingRows.batchId, batchId), eq(employeeImportStagingRows.organizationId, organizationId)));

  const uniqueRows = rows.filter((r) => r.rowStatus !== 'DUPLICATE' && r.rowStatus !== 'SKIPPED');
  const readyCount = rows.filter((r) => r.rowStatus === 'READY').length;
  const pendingReviewCount = rows.filter((r) => r.rowStatus === 'PENDING_HR_REVIEW').length;
  const duplicateCount = rows.filter((r) => r.rowStatus === 'DUPLICATE').length;
  const incompleteCount = rows.filter((r) => r.rowStatus === 'INCOMPLETE').length;
  const conflictCount = rows.filter((r) => r.rowStatus === 'CONFLICT').length;
  const committedCount = rows.filter((r) => r.rowStatus === 'COMMITTED').length;
  const missingEmailCount = uniqueRows.filter((r) => !r.officialEmail.trim()).length;
  const invalidEmailCount = uniqueRows.filter(
    (r) => r.officialEmail.trim().length > 0 && !isValidEmailAddress(r.officialEmail),
  ).length;

  const [existingBatch] = await db
    .select()
    .from(employeeImportBatches)
    .where(eq(employeeImportBatches.id, batchId));

  let nextStatus = existingBatch?.status ?? 'STAGED';
  if (committedCount > 0 && readyCount === 0 && pendingReviewCount === 0 && incompleteCount === 0 && conflictCount === 0) {
    nextStatus = 'COMMITTED';
  } else if (committedCount > 0) {
    nextStatus = 'PARTIALLY_COMMITTED';
  }

  const prevReport = (existingBatch?.reconciliationReportJson ?? {}) as Record<string, unknown>;
  const byDepartment: Record<string, number> = {};
  for (const r of uniqueRows) {
    const bucket = r.isBoardOfDirectors
      ? r.mappedDepartmentCode
        ? `BOARD/${r.mappedDepartmentCode}`
        : 'BOARD_OF_DIRECTORS'
      : r.mappedDepartmentCode || 'PENDING_HR_REVIEW';
    byDepartment[bucket] = (byDepartment[bucket] ?? 0) + 1;
  }

  const [updated] = await db
    .update(employeeImportBatches)
    .set({
      uniqueEmployeeCount: uniqueRows.length,
      readyCount,
      pendingReviewCount,
      duplicateCount,
      incompleteCount,
      missingEmailCount,
      invalidEmailCount,
      conflictCount,
      committedCount,
      status: nextStatus,
      reconciliationReportJson: {
        ...prevReport,
        actualUniqueEmployees: uniqueRows.length,
        headcountDelta: uniqueRows.length - (existingBatch?.expectedHeadcount ?? 103),
        validReadyRecords: readyCount,
        pendingHrReviewRecords: pendingReviewCount,
        duplicateRecords: duplicateCount,
        incompleteRecords: incompleteCount,
        missingEmailRecords: missingEmailCount,
        invalidEmailRecords: invalidEmailCount,
        conflictRecords: conflictCount,
        byDepartment,
      },
      updatedAt: new Date(),
    })
    .where(eq(employeeImportBatches.id, batchId))
    .returning();

  return updated;
}

export async function resolveStagingRowForActor(params: {
  actor: HrmActorContext;
  batchId: string;
  rowId: string;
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
  };
  correlationId?: string;
}): Promise<{ batch: EmployeeImportBatchRecord; row: EmployeeImportStagingRowRecord }> {
  const decision = canMutateEmployeeImport(params.actor);
  if (!decision.allowed) throwCodedError(decision.code, decision.reason, 403);

  const orgId = params.actor.organizationId;
  const [row] = await db
    .select()
    .from(employeeImportStagingRows)
    .where(
      and(
        eq(employeeImportStagingRows.id, params.rowId),
        eq(employeeImportStagingRows.batchId, params.batchId),
        eq(employeeImportStagingRows.organizationId, orgId),
      ),
    );

  if (!row) throwCodedError('NOT_FOUND', 'Staging row not found.', 404);
  if (row.rowStatus === 'COMMITTED') {
    throwCodedError('INVALID_STATE', 'Committed staging row is immutable.', 400);
  }

  let nextDeptId = params.patch.mappedDepartmentId !== undefined ? params.patch.mappedDepartmentId : row.mappedDepartmentId;
  let nextDeptCode = row.mappedDepartmentCode;
  if (nextDeptId) {
    const [d] = await db
      .select()
      .from(departments)
      .where(and(eq(departments.id, nextDeptId), eq(departments.organizationId, orgId)));
    if (!d) throwCodedError('VALIDATION_ERROR', 'Selected department does not belong to organization.', 400);
    nextDeptCode = d.code;
  } else {
    nextDeptCode = '';
  }

  let nextOfficeId = params.patch.mappedOfficeId !== undefined ? params.patch.mappedOfficeId : row.mappedOfficeId;
  let nextOfficeCode = row.mappedOfficeCode;
  if (nextOfficeId) {
    const [o] = await db
      .select()
      .from(offices)
      .where(and(eq(offices.id, nextOfficeId), eq(offices.organizationId, orgId)));
    if (!o) throwCodedError('VALIDATION_ERROR', 'Selected office does not belong to organization.', 400);
    nextOfficeCode = o.code;
  } else {
    nextOfficeCode = '';
  }

  const nextCode = (params.patch.employeeCode ?? row.employeeCode).trim().toUpperCase();
  const nextNameLo = (params.patch.fullNameLo ?? row.fullNameLo).trim();
  const nextNameEn = (params.patch.fullNameEn ?? row.fullNameEn).trim();
  const nextEmail = (params.patch.officialEmail ?? row.officialEmail).trim().toLowerCase();
  const nextPosLo = (params.patch.positionLo ?? row.positionLo).trim();
  const nextPosEn = (params.patch.positionEn ?? row.positionEn).trim();
  const nextHireDate = (params.patch.hireDate ?? row.hireDate).trim();
  const nextNotes = (params.patch.resolutionNotes ?? row.resolutionNotes).trim();

  // Re-evaluate issues & status strictly without weakening constraints
  const issues: StagingIssue[] = [];
  let nextStatus: StagingRowStatus;

  if (params.patch.action === 'SKIP') {
    nextStatus = 'SKIPPED';
  } else {
    if (isIncompleteEmployeeName(nextNameLo, nextNameEn)) {
      issues.push({
        code: 'INCOMPLETE_NAME',
        severity: 'ERROR',
        field: 'fullNameLo',
        messageLo: 'ຊື່ ແລະ ນາມສະກຸນບໍ່ຄົບຖ້ວນ',
        messageEn: 'Employee name is incomplete.',
      });
    }
    if (!nextCode) {
      issues.push({
        code: 'MISSING_EMPLOYEE_CODE',
        severity: 'ERROR',
        field: 'employeeCode',
        messageLo: 'ຍັງບໍ່ມີລະຫັດພະນັກງານທາງການ',
        messageEn: 'Official employee code is required.',
      });
    }
    if (!nextEmail) {
      issues.push({
        code: 'MISSING_EMAIL',
        severity: 'ERROR',
        field: 'officialEmail',
        messageLo: 'ຍັງບໍ່ມີອີເມວທາງການ',
        messageEn: 'Official email is required.',
      });
    } else if (!isValidEmailAddress(nextEmail)) {
      issues.push({
        code: 'INVALID_EMAIL',
        severity: 'ERROR',
        field: 'officialEmail',
        messageLo: `ຮູບແບບອີເມວບໍ່ຖືກຕ້ອງ: "${nextEmail}"`,
        messageEn: `Invalid email format: "${nextEmail}".`,
      });
    }
    if (!nextDeptId) {
      issues.push({
        code: 'UNMAPPED_DEPARTMENT',
        severity: 'ERROR',
        field: 'mappedDepartmentCode',
        messageLo: 'ກະລຸນາເລືອກພະແນກທາງການ',
        messageEn: 'Official department mapping is required.',
      });
    }
    if (!nextOfficeId) {
      issues.push({
        code: 'MISSING_OFFICE',
        severity: 'ERROR',
        field: 'mappedOfficeCode',
        messageLo: 'ກະລຸນາເລືອກຫ້ອງການ (VTE-HQ ຫຼື HSA-OFFICE)',
        messageEn: 'Office location (VTE-HQ or HSA-OFFICE) is required.',
      });
    }

    if (issues.length === 0) {
      nextStatus = 'READY';
    } else if (issues.some((i) => i.code === 'UNMAPPED_DEPARTMENT' || i.code === 'MISSING_OFFICE')) {
      nextStatus = 'PENDING_HR_REVIEW';
    } else {
      nextStatus = 'INCOMPLETE';
    }
  }

  const [updatedRow] = await db
    .update(employeeImportStagingRows)
    .set({
      employeeCode: nextCode.slice(0, 40),
      fullNameLo: nextNameLo,
      fullNameEn: nextNameEn,
      officialEmail: nextEmail,
      mappedDepartmentId: nextDeptId,
      mappedDepartmentCode: nextDeptCode.slice(0, 30),
      mappedOfficeId: nextOfficeId,
      mappedOfficeCode: nextOfficeCode.slice(0, 30),
      positionLo: nextPosLo,
      positionEn: nextPosEn,
      hireDate: nextHireDate.slice(0, 20),
      issuesJson: issues,
      rowStatus: nextStatus,
      resolutionNotes: nextNotes,
      updatedBy: params.actor.id,
      updatedAt: new Date(),
    })
    .where(eq(employeeImportStagingRows.id, row.id))
    .returning();

  const updatedBatch = await recalculateBatchCounters(params.batchId, orgId);

  await writeAuditLog({
    organizationId: orgId,
    officeId: params.actor.officeId,
    departmentId: params.actor.departmentId,
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleCode,
    module: 'HRM_EMPLOYEE_IMPORT',
    action: 'EMPLOYEE_IMPORT_ROW_RESOLVED',
    entityType: 'employee_import_staging_rows',
    entityId: updatedRow.id,
    summaryLo: `HR ກວດສອບ ແລະ ປັບປຸງແຖວ Staging ${updatedRow.employeeCode || updatedRow.fullNameLo} (${nextStatus})`,
    summaryEn: `HR resolved staged employee row ${updatedRow.employeeCode || updatedRow.fullNameLo} (${nextStatus})`,
    metadataJson: {
      batchId: params.batchId,
      rowStatus: nextStatus,
      mappedDepartmentCode: nextDeptCode,
      mappedOfficeCode: nextOfficeCode,
      hasEmployeeCode: Boolean(nextCode),
      correlationId: params.correlationId,
    },
  });

  return {
    batch: toBatchRecord(updatedBatch),
    row: toStagingRowRecord(updatedRow),
  };
}

/**
 * Atomically commits ONLY `READY` staging rows into production `employees`, `employee_assignments`,
 * and encrypted `employee_private_profiles`.
 *
 * Strictly enforces:
 * - Step-Up MFA + HR/Executive RBAC (`canCommitEmployeeImport`)
 * - Zero duplicate employees (checks existing by employeeCode & email inside transaction)
 * - Zero weakening of production NOT NULL/UNIQUE constraints
 * - Zero automatic activation of login accounts (`users` table is NEVER mutated)
 * - Zero automatic admin privilege assignment
 * - Zero import of RESTRICTED fields
 */
export async function commitEmployeeImportBatchForActor(params: {
  actor: HrmActorContext;
  batchId: string;
  rowIds?: string[];
  correlationId?: string;
}): Promise<EmployeeImportCommitResult> {
  const decision = canCommitEmployeeImport(params.actor);
  if (!decision.allowed) throwCodedError(decision.code, decision.reason, 403);

  const orgId = params.actor.organizationId;
  const [batch] = await db
    .select()
    .from(employeeImportBatches)
    .where(and(eq(employeeImportBatches.id, params.batchId), eq(employeeImportBatches.organizationId, orgId)));

  if (!batch) throwCodedError('NOT_FOUND', 'Employee import batch not found.', 404);

  const whereClause =
    params.rowIds && params.rowIds.length > 0
      ? and(
          eq(employeeImportStagingRows.batchId, batch.id),
          eq(employeeImportStagingRows.rowStatus, 'READY'),
          inArray(employeeImportStagingRows.id, params.rowIds),
        )
      : and(eq(employeeImportStagingRows.batchId, batch.id), eq(employeeImportStagingRows.rowStatus, 'READY'));

  const readyRows = await db
    .select()
    .from(employeeImportStagingRows)
    .where(whereClause)
    .orderBy(asc(employeeImportStagingRows.rowOrder));

  if (readyRows.length === 0) {
    throwCodedError(
      'INVALID_STATE',
      'No READY staging rows are available to commit. Resolve PENDING_HR_REVIEW or INCOMPLETE rows first.',
      400,
    );
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const todayIso = new Date().toISOString().slice(0, 10);

  await db.transaction(async (tx) => {
    const existingEmps = await tx
      .select()
      .from(employees)
      .where(eq(employees.organizationId, orgId));

    const byCode = new Map(existingEmps.map((e) => [e.employeeCode.toUpperCase(), e]));
    const byEmail = new Map(existingEmps.map((e) => [e.email.toLowerCase(), e]));

    for (const r of readyRows) {
      if (
        !r.employeeCode.trim() ||
        !r.officialEmail.trim() ||
        !isValidEmailAddress(r.officialEmail) ||
        !r.mappedDepartmentId ||
        !r.mappedOfficeId ||
        (!r.fullNameLo.trim() && !r.fullNameEn.trim())
      ) {
        skippedCount += 1;
        continue;
      }

      const codeUpper = r.employeeCode.trim().toUpperCase();
      const emailLower = r.officialEmail.trim().toLowerCase();
      const matched = byCode.get(codeUpper) || byEmail.get(emailLower) || null;

      // Decrypt confidential HR payload (if present) so we can store encrypted nationalId/passport in employee_private_profiles
      let conf: ConfidentialHrPayload | null = null;
      if (r.hasConfidentialData && r.confidentialPayloadEncrypted) {
        try {
          const dec = await decryptSecretEnvelopeWithLegacyFallbackAsync(
            r.confidentialPayloadEncrypted,
            `import-staging:${orgId}:${r.dedupKey}`,
            { primaryDomain: 'hr_private', legacyDomains: ['mfa'] },
          );
          conf = JSON.parse(dec.plaintext) as ConfidentialHrPayload;
        } catch {
          conf = null;
        }
      }

      const fullNameLo = r.fullNameLo.trim() || r.fullNameEn.trim();
      const fullNameEn = r.fullNameEn.trim() || r.fullNameLo.trim();
      const positionLo = r.positionLo.trim() || r.positionEn.trim() || (r.isBoardOfDirectors ? 'ຄະນະອຳນວຍການ' : 'ພະນັກງານ');
      const positionEn = r.positionEn.trim() || r.positionLo.trim() || (r.isBoardOfDirectors ? 'Board Member' : 'Staff');
      const hireDate = r.hireDate.trim() || todayIso;

      let targetEmployeeId: string;

      if (matched) {
        // Safe non-destructive update of verified employee master attributes (never creates a duplicate!)
        const [upd] = await tx
          .update(employees)
          .set({
            fullNameLo,
            fullNameEn,
            officeId: r.mappedOfficeId,
            departmentId: r.mappedDepartmentId,
            positionLo,
            positionEn,
            employmentType: r.employmentType || matched.employmentType,
            phone: conf?.phone ? conf.phone.slice(0, 40) : matched.phone,
            updatedBy: params.actor.id,
            updatedAt: new Date(),
            version: matched.version + 1,
          })
          .where(eq(employees.id, matched.id))
          .returning();

        targetEmployeeId = upd.id;
        byCode.set(upd.employeeCode.toUpperCase(), upd);
        byEmail.set(upd.email.toLowerCase(), upd);
        updatedCount += 1;
      } else {
        const [ins] = await tx
          .insert(employees)
          .values({
            organizationId: orgId,
            officeId: r.mappedOfficeId,
            departmentId: r.mappedDepartmentId,
            employeeCode: codeUpper,
            fullNameLo,
            fullNameEn,
            email: emailLower,
            phone: (conf?.phone ?? '').slice(0, 40),
            positionLo,
            positionEn,
            employmentType: r.employmentType || 'FULL_TIME',
            hireDate,
            createdBy: params.actor.id,
            updatedBy: params.actor.id,
            status: r.employmentStatus || 'ACTIVE',
          })
          .returning();

        await tx.insert(employeeAssignments).values({
          organizationId: orgId,
          employeeId: ins.id,
          officeId: r.mappedOfficeId,
          departmentId: r.mappedDepartmentId,
          positionLo,
          positionEn,
          changeType: 'HIRE',
          effectiveDate: hireDate,
          reason: `Master Employee Import Batch ${batch.batchCode}`,
          isCurrent: true,
          createdBy: params.actor.id,
          updatedBy: params.actor.id,
          status: 'ACTIVE',
        });

        targetEmployeeId = ins.id;
        byCode.set(ins.employeeCode.toUpperCase(), ins);
        byEmail.set(ins.email.toLowerCase(), ins);
        createdCount += 1;
      }

      // Upsert CONFIDENTIAL_HR fields into employee_private_profiles (encrypted nationalId/passport; ZERO RESTRICTED fields!)
      if (conf) {
        const encryptedNatId = conf.nationalIdNumber
          ? await encryptSecretEnvelopeAsync(conf.nationalIdNumber, `employee-private:${targetEmployeeId}:national-id`, {
              domain: 'hr_private',
            })
          : undefined;
        const encryptedPassport = conf.passportNumber
          ? await encryptSecretEnvelopeAsync(conf.passportNumber, `employee-private:${targetEmployeeId}:passport`, {
              domain: 'hr_private',
            })
          : undefined;

        const [existingProf] = await tx
          .select()
          .from(employeePrivateProfiles)
          .where(eq(employeePrivateProfiles.employeeId, targetEmployeeId));

        const eduCombined = [conf.educationSummary, conf.qualifications, conf.experienceSummary]
          .filter(Boolean)
          .join(' · ');

        if (existingProf) {
          await tx
            .update(employeePrivateProfiles)
            .set({
              officeId: r.mappedOfficeId,
              departmentId: r.mappedDepartmentId,
              dateOfBirth: conf.dateOfBirth || existingProf.dateOfBirth,
              gender: conf.gender || existingProf.gender,
              nationality: conf.nationality || existingProf.nationality,
              ...(encryptedNatId ? { nationalIdEncrypted: encryptedNatId } : {}),
              ...(encryptedPassport ? { passportNoEncrypted: encryptedPassport } : {}),
              residentialAddress: conf.residentialAddress || existingProf.residentialAddress,
              emergencyContactName: conf.emergencyContactName || existingProf.emergencyContactName,
              emergencyContactPhone: conf.emergencyContactPhone || existingProf.emergencyContactPhone,
              educationSummary: eduCombined || existingProf.educationSummary,
              tradeUnion: conf.tradeUnion || existingProf.tradeUnion,
              youthUnion: conf.youthUnion || existingProf.youthUnion,
              ethnicity: conf.ethnicity || existingProf.ethnicity,
              partyReserve: conf.partyReserve || existingProf.partyReserve,
              partyFull: conf.partyFull || existingProf.partyFull,
              religion: conf.religion || existingProf.religion,
              womenUnion: conf.womenUnion || existingProf.womenUnion,
              updatedBy: params.actor.id,
              updatedAt: new Date(),
              version: existingProf.version + 1,
            })
            .where(eq(employeePrivateProfiles.id, existingProf.id));
        } else {
          await tx.insert(employeePrivateProfiles).values({
            organizationId: orgId,
            officeId: r.mappedOfficeId,
            departmentId: r.mappedDepartmentId,
            employeeId: targetEmployeeId,
            dateOfBirth: conf.dateOfBirth || null,
            gender: conf.gender || 'UNSPECIFIED',
            nationality: conf.nationality || 'Lao',
            nationalIdEncrypted: encryptedNatId ?? null,
            passportNoEncrypted: encryptedPassport ?? null,
            residentialAddress: conf.residentialAddress || '',
            emergencyContactName: conf.emergencyContactName || '',
            emergencyContactPhone: conf.emergencyContactPhone || '',
            educationSummary: eduCombined,
            tradeUnion: conf.tradeUnion || '',
            youthUnion: conf.youthUnion || '',
            ethnicity: conf.ethnicity || '',
            partyReserve: conf.partyReserve || '',
            partyFull: conf.partyFull || '',
            religion: conf.religion || '',
            womenUnion: conf.womenUnion || '',
            createdBy: params.actor.id,
            updatedBy: params.actor.id,
            status: 'ACTIVE',
          });
        }
      }

      await tx
        .update(employeeImportStagingRows)
        .set({
          rowStatus: 'COMMITTED',
          committedEmployeeId: targetEmployeeId,
          updatedBy: params.actor.id,
          updatedAt: new Date(),
        })
        .where(eq(employeeImportStagingRows.id, r.id));
    }

    await tx
      .update(employeeImportBatches)
      .set({
        committedByUserId: params.actor.id,
        committedAt: new Date(),
        updatedBy: params.actor.id,
        updatedAt: new Date(),
      })
      .where(eq(employeeImportBatches.id, batch.id));
  });

  const refreshedBatch = await recalculateBatchCounters(batch.id, orgId);

  await writeAuditLog({
    organizationId: orgId,
    officeId: params.actor.officeId,
    departmentId: params.actor.departmentId,
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleCode,
    module: 'HRM_EMPLOYEE_IMPORT',
    action: 'EMPLOYEE_IMPORT_COMMITTED',
    entityType: 'employee_import_batches',
    entityId: batch.id,
    summaryLo: `ຢືນຢັນນຳເຂົ້າຂໍ້ມູນພະນັກງານຊຸດ ${batch.batchCode} (ສ້າງໃໝ່ ${createdCount}, ອັບເດດ ${updatedCount}, ບໍ່ເປີດບັນຊີ Login)`,
    summaryEn: `Committed employee import batch ${batch.batchCode} (created ${createdCount}, updated ${updatedCount}, zero login accounts activated)`,
    metadataJson: {
      batchCode: batch.batchCode,
      createdCount,
      updatedCount,
      skippedCount,
      userAccountsActivated: 0,
      adminRolesAssigned: 0,
      correlationId: params.correlationId,
    },
  });

  return {
    batch: toBatchRecord(refreshedBatch),
    createdCount,
    updatedCount,
    skippedCount,
    userAccountsActivated: 0,
    adminRolesAssigned: 0,
  };
}
