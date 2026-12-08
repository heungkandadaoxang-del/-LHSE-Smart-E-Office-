import express, { Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AuthRequest, requireAuth, requireRoles } from '../middleware/auth.ts';
import { findLinkedEmployeeIdByEmail } from '../db/hrmRepository.ts';
import {
  addLeaveAttachmentV42,
  buildLeaveReportExcelBuffer,
  createLeaveAdjustmentRequest,
  createOrSaveLeaveRequestV42,
  createOrVersionLeavePolicy,
  decideLeaveAdjustment,
  generateAnnualEntitlementsForYear,
  generateLeaveReport,
  getLeaveOverviewDashboard,
  listAttendanceLeaveConflicts,
  listDetailedLeaveBalances,
  listDetailedLeaveRequests,
  listEmployeeWorkSchedules,
  listLeaveAdjustmentsForActor,
  listLeaveAttachmentsForRequest,
  listLeaveLedgerEntries,
  listLeaveNotificationOutbox,
  listLeavePayrollImpact,
  listLeavePolicyVersions,
  listLeaveTypesWithCompliance,
  previewLeaveCalculation,
  processMultiStepLeaveDecisionV42,
  updateOrSubmitLeaveDraftV42,
  upsertEmployeeWorkScheduleV42,
  verifyAndActivatePolicyVersion,
  withdrawLeaveRequestV42,
} from '../db/leaveRepository.ts';
import { HrmActorContext } from '../phase3/hrmPolicy.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { LeaveReportCode } from '../phase3/types.ts';
import { createRateLimiter } from '../phase1/securityPolicy.ts';

export const leaveRouter = express.Router();

const HR_POLICY_ROLES: RoleCode[] = ['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER'];
const HR_APPROVAL_ROLES: RoleCode[] = ['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER', 'DEPT_MANAGER'];
const uuidSchema = z.string().uuid();

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB strict limit
    files: 1,
  },
});

const leaveWriteLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });

async function buildActor(req: AuthRequest): Promise<HrmActorContext> {
  const u = req.dbUser!;
  const linkedEmployeeId = await findLinkedEmployeeIdByEmail(u.email);
  return {
    id: u.id,
    email: u.email,
    roleCode: u.roleCode,
    organizationId: u.organizationId,
    officeId: u.officeId,
    departmentId: u.departmentId,
    mfaVerified: u.mfaVerified,
    stepUpVerified: u.stepUpVerified,
    linkedEmployeeId,
  };
}

function handleLeaveError(res: Response, error: unknown, fallback: string) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const statusCode =
    typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number((error as { statusCode?: unknown }).statusCode)
      : 0;
  const msg = error instanceof Error ? error.message : fallback;
  const correlationId = res.getHeader('X-Correlation-Id');

  if (statusCode === 403 || code.startsWith('DENY_')) {
    return res.status(403).json({ code: code || 'FORBIDDEN', error: msg, correlationId });
  }
  if (statusCode === 404 || code === 'NOT_FOUND') {
    return res.status(404).json({ code: code || 'NOT_FOUND', error: msg, correlationId });
  }
  if (statusCode === 409 || code === 'WORKFLOW_VERSION_CONFLICT') {
    return res.status(409).json({ code: code || 'CONFLICT', error: msg, correlationId });
  }
  if (statusCode === 400 || code.startsWith('INVALID_') || code.startsWith('LEAVE_') || code.startsWith('ATTACHMENT_') || code === 'INSUFFICIENT_LEAVE_BALANCE' || code === 'ADJUSTMENT_REASON_REQUIRED') {
    return res.status(400).json({ code: code || 'VALIDATION_ERROR', error: msg, correlationId });
  }
  return res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', error: fallback, correlationId });
}

// ============================================================================
// OVERVIEW, CATALOG, POLICY VERSIONS & WORK SCHEDULES
// ============================================================================

leaveRouter.get('/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(await getLeaveOverviewDashboard(actor, Number.isFinite(year) ? year : undefined));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load leave overview');
  }
});

leaveRouter.get('/types', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listLeaveTypesWithCompliance());
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to list compliant leave types');
  }
});

leaveRouter.get('/policies', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listLeavePolicyVersions());
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to list leave policy versions');
  }
});

const policyVersionSchema = z.object({
  leaveTypeId: z.string().uuid(),
  leaveTypeCode: z.string().trim().min(2).max(40),
  category: z.enum(['STATUTORY', 'ENTERPRISE_BENEFIT']),
  policyNameLo: z.string().trim().min(2).max(240),
  policyNameEn: z.string().trim().min(2).max(240),
  legalReference: z.string().trim().min(2).max(400),
  officialSourceUrl: z.string().trim().url().max(500),
  eligibilityCriteriaLo: z.string().trim().max(1000).default(''),
  eligibilityCriteriaEn: z.string().trim().max(1000).default(''),
  minContinuousServiceDays: z.coerce.number().int().min(0).max(3650).default(0),
  dailyWorkerMinServiceDays: z.coerce.number().int().min(0).max(3650).default(0),
  entitlementDays: z.coerce.number().min(0).max(365),
  hazardousEntitlementDays: z.coerce.number().min(0).max(365).nullable().optional(),
  minPostpartumDays: z.coerce.number().int().min(0).max(180).nullable().optional(),
  maxHourlyPerDay: z.coerce.number().min(0).max(8).nullable().optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  employmentClassifications: z.array(z.string().min(2).max(40)).min(1),
  requiredDocumentsLo: z.string().trim().max(600).default(''),
  requiredDocumentsEn: z.string().trim().max(600).default(''),
  requiresMedicalCertificate: z.boolean().default(false),
  isMedicalConfidential: z.boolean().default(false),
  countingMethod: z.enum(['WORKING_DAYS', 'CALENDAR_DAYS', 'HOURLY', 'PER_EVENT']),
  salaryTreatment: z.enum(['FULL_PAY', 'UNPAID', 'SSO_AND_EMPLOYER', 'PARTIAL_PAY']),
  socialSecurityTreatmentLo: z.string().trim().max(600).default(''),
  socialSecurityTreatmentEn: z.string().trim().max(600).default(''),
  approvalWorkflowSteps: z.array(z.string().min(2).max(40)).min(1),
  directorApprovalThresholdDays: z.coerce.number().int().min(1).max(365).nullable().optional(),
  maxCarryForwardDays: z.coerce.number().min(0).max(60).default(0),
  allowEmployerUnusedCompensation: z.boolean().default(false),
  allowAutoExpiry: z.boolean().default(false),
  deductsFromAnnualLeave: z.boolean().default(false),
});

leaveRouter.post('/policies', requireAuth, requireRoles(HR_POLICY_ROLES), async (req: AuthRequest, res) => {
  const parsed = policyVersionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid policy version payload', details: parsed.error.flatten() });
  }
  try {
    const actor = await buildActor(req);
    return res.status(201).json(await createOrVersionLeavePolicy(actor, parsed.data));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to create leave policy version');
  }
});

leaveRouter.post(
  '/policies/:id/verify',
  requireAuth,
  requireRoles(['EXECUTIVE_MD', 'HR_MANAGER']),
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid policy version ID.' });
    }
    const parsed = z
      .object({
        verificationStatus: z.enum(['HR_LEGAL_APPROVED', 'LEGAL_REVIEW_REQUIRED']),
        notes: z.string().trim().min(5).max(800),
        activateNow: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Verification status and notes (>=5 chars) are required.' });
    }
    try {
      const actor = await buildActor(req);
      return res.json(
        await verifyAndActivatePolicyVersion(
          actor,
          req.params.id,
          parsed.data.verificationStatus,
          parsed.data.notes,
          parsed.data.activateNow,
        ),
      );
    } catch (error) {
      return handleLeaveError(res, error, 'Failed to verify leave policy version');
    }
  },
);

leaveRouter.get('/work-schedules', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    return res.json(await listEmployeeWorkSchedules(actor));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to list employee work schedules');
  }
});

leaveRouter.put('/work-schedules/:employeeId', requireAuth, requireRoles(HR_POLICY_ROLES), async (req: AuthRequest, res) => {
  if (!uuidSchema.safeParse(req.params.employeeId).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid employee ID.' });
  }
  const parsed = z
    .object({
      employmentClassification: z.enum(['MONTHLY_SALARIED', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE', 'FIXED_TERM_CONTRACT', 'PROBATION']),
      workDaysMask: z.string().regex(/^[1-7](,[1-7])*$/),
      standardDailyMinutes: z.coerce.number().int().min(120).max(720).default(480),
      hazardClassification: z.enum(['STANDARD', 'HAZARDOUS_APPROVED']),
      gender: z.enum(['FEMALE', 'MALE', 'UNSPECIFIED']).default('UNSPECIFIED'),
      reportingManagerEmployeeId: z.string().uuid().nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid work schedule payload.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await upsertEmployeeWorkScheduleV42(actor, { employeeId: req.params.employeeId, ...parsed.data }));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to update employee work schedule');
  }
});

// ============================================================================
// SERVER-SIDE CALCULATION PREVIEW, REQUEST LIFECYCLE & MULTI-STEP APPROVAL
// ============================================================================

const previewSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationMode: z.enum(['FULL_DAY', 'HALF_DAY_AM', 'HALF_DAY_PM', 'HOURLY']).default('FULL_DAY'),
  hourlyHours: z.coerce.number().min(0.25).max(8).nullable().optional(),
  personalEventType: z
    .enum(['EMPLOYEE_MARRIAGE', 'FAMILY_DEATH', 'FAMILY_HOSPITAL_CARE', 'SPOUSE_CHILDBIRTH_MISCARRIAGE', 'NATURAL_DISASTER'])
    .nullable()
    .optional(),
});

leaveRouter.post('/preview', requireAuth, async (req: AuthRequest, res) => {
  const parsed = previewSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid leave preview payload.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await previewLeaveCalculation(actor, parsed.data));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to preview leave calculation');
  }
});

leaveRouter.get('/requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(
      await listDetailedLeaveRequests(actor, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        employeeId: typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined,
        departmentId: typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
        officeId: typeof req.query.officeId === 'string' ? req.query.officeId : undefined,
        year: Number.isFinite(year) ? year : undefined,
      }),
    );
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to list leave requests');
  }
});

const createRequestSchema = previewSchema.extend({
  reason: z.string().trim().min(3).max(800),
  saveAsDraft: z.boolean().default(false),
  isEmergency: z.boolean().default(false),
  idempotencyKey: z.string().trim().max(120).optional(),
});

leaveRouter.post('/requests', requireAuth, async (req: AuthRequest, res) => {
  const rate = leaveWriteLimiter.consume(`leave-write:${req.dbUser?.id || req.ip || 'anon'}`);
  if (!rate.allowed) {
    return res.status(429).json({ code: 'RATE_LIMITED', error: 'Too many requests. Please wait.', retryAfterSeconds: rate.retryAfterSeconds });
  }
  const parsed = createRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid leave request payload.', details: parsed.error.flatten() });
  }
  try {
    const actor = await buildActor(req);
    return res.status(201).json(await createOrSaveLeaveRequestV42(actor, parsed.data));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to save/submit leave request');
  }
});

leaveRouter.patch('/requests/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!uuidSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid leave request ID.' });
  }
  const parsed = z
    .object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      durationMode: z.enum(['FULL_DAY', 'HALF_DAY_AM', 'HALF_DAY_PM', 'HOURLY']).optional(),
      hourlyHours: z.coerce.number().min(0.25).max(8).nullable().optional(),
      reason: z.string().trim().min(3).max(800).optional(),
      submitNow: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid draft update payload.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await updateOrSubmitLeaveDraftV42(actor, req.params.id, parsed.data));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to update leave request draft');
  }
});

leaveRouter.post('/requests/:id/withdraw', requireAuth, async (req: AuthRequest, res) => {
  if (!uuidSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid leave request ID.' });
  }
  const parsed = z.object({ reason: z.string().trim().min(3).max(500) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Withdrawal reason (>=3 chars) is required.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await withdrawLeaveRequestV42(actor, req.params.id, parsed.data.reason));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to withdraw leave request');
  }
});

leaveRouter.post('/requests/:id/decision', requireAuth, requireRoles(HR_APPROVAL_ROLES), async (req: AuthRequest, res) => {
  if (!uuidSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid leave request ID.' });
  }
  const parsed = z
    .object({
      action: z.enum(['APPROVE', 'REJECT', 'RETURN', 'REQUEST_DOCUMENTS', 'DELEGATE', 'EMERGENCY_APPROVE', 'CANCEL_APPROVED', 'COMPLETE']),
      comment: z.string().trim().min(3).max(600),
      delegatedToUserId: z.string().uuid().nullable().optional(),
      partialCancelDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(90).optional(),
      expectedVersion: z.coerce.number().int().min(1).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Valid action and comment (>=3 chars) are required.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await processMultiStepLeaveDecisionV42(actor, req.params.id, parsed.data));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to process leave decision');
  }
});

leaveRouter.get('/requests/:id/attachments', requireAuth, async (req: AuthRequest, res) => {
  if (!uuidSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid leave request ID.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await listLeaveAttachmentsForRequest(actor, req.params.id));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to list leave attachments');
  }
});

leaveRouter.post(
  '/requests/:id/attachments',
  requireAuth,
  attachmentUpload.single('file'),
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid leave request ID.' });
    }
    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      return res.status(400).json({ code: 'ATTACHMENT_REQUIRED', error: 'Please upload a valid PDF/JPEG/PNG/DOCX file.' });
    }
    const catParsed = z
      .enum(['MEDICAL_CERTIFICATE', 'FAMILY_EVENT_PROOF', 'PHYSICIAN_ORDER', 'GENERAL_SUPPORTING'])
      .safeParse(req.body?.documentCategory ?? 'GENERAL_SUPPORTING');
    if (!catParsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid document category.' });
    }
    try {
      const actor = await buildActor(req);
      return res.status(201).json(await addLeaveAttachmentV42(actor, req.params.id, file, catParsed.data));
    } catch (error) {
      return handleLeaveError(res, error, 'Failed to upload leave attachment');
    }
  },
);

// ============================================================================
// BALANCES, APPEND-ONLY LEDGER, ENTITLEMENTS & ADJUSTMENTS
// ============================================================================

leaveRouter.get('/balances', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(await listDetailedLeaveBalances(actor, Number.isFinite(year) ? year : undefined));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load detailed leave balances');
  }
});

leaveRouter.get('/ledger', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(
      await listLeaveLedgerEntries(actor, {
        employeeId: typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined,
        leaveYear: Number.isFinite(year) ? year : undefined,
      }),
    );
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load leave balance ledger');
  }
});

leaveRouter.post('/entitlements/generate', requireAuth, requireRoles(['EXECUTIVE_MD', 'HR_MANAGER']), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      leaveYear: z.coerce.number().int().min(2020).max(2099),
      leaveTypeCode: z.string().trim().min(2).max(40).default('ANNUAL_LEAVE'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Valid leaveYear and leaveTypeCode are required.' });
  }
  try {
    const actor = await buildActor(req);
    return res.status(201).json(await generateAnnualEntitlementsForYear(actor, parsed.data.leaveYear, parsed.data.leaveTypeCode));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to generate annual entitlements');
  }
});

leaveRouter.get('/adjustments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    return res.json(await listLeaveAdjustmentsForActor(actor));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load leave balance adjustments');
  }
});

leaveRouter.post('/adjustments', requireAuth, requireRoles(HR_POLICY_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid(),
      leaveTypeId: z.string().uuid(),
      leaveYear: z.coerce.number().int().min(2020).max(2099),
      adjustmentType: z.enum(['POSITIVE', 'NEGATIVE', 'OPENING_BALANCE', 'CARRY_FORWARD', 'SETTLEMENT_COMPENSATION']),
      deltaDays: z.coerce.number().min(0.25).max(180),
      reason: z.string().trim().min(5).max(600),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'ADJUSTMENT_REASON_REQUIRED', error: 'Valid adjustment details and documented reason (>=5 chars) are required.' });
  }
  try {
    const actor = await buildActor(req);
    return res.status(201).json(await createLeaveAdjustmentRequest(actor, parsed.data));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to create leave adjustment request');
  }
});

leaveRouter.post('/adjustments/:id/decide', requireAuth, requireRoles(['EXECUTIVE_MD', 'HR_MANAGER']), async (req: AuthRequest, res) => {
  if (!uuidSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid adjustment ID.' });
  }
  const parsed = z
    .object({
      decision: z.enum(['APPROVED', 'REJECTED']),
      reason: z.string().trim().min(3).max(500),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Decision and reason are required.' });
  }
  try {
    const actor = await buildActor(req);
    return res.json(await decideLeaveAdjustment(actor, req.params.id, parsed.data.decision, parsed.data.reason));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to decide leave balance adjustment');
  }
});

// ============================================================================
// ATTENDANCE CONFLICTS, PAYROLL IMPACT, NOTIFICATIONS & 11 REPORTS + XLSX
// ============================================================================

leaveRouter.get('/attendance-conflicts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    return res.json(await listAttendanceLeaveConflicts(actor));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load attendance-leave conflicts');
  }
});

leaveRouter.get('/payroll-impact', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(await listLeavePayrollImpact(actor, Number.isFinite(year) ? year : undefined));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load leave payroll impact');
  }
});

leaveRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildActor(req);
    return res.json(await listLeaveNotificationOutbox(actor));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to load leave notifications');
  }
});

const REPORT_CODES: LeaveReportCode[] = [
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
];

leaveRouter.get('/reports/:code', requireAuth, async (req: AuthRequest, res) => {
  const code = req.params.code as LeaveReportCode;
  if (!REPORT_CODES.includes(code)) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Unsupported leave report code.' });
  }
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(await generateLeaveReport(actor, code, Number.isFinite(year) ? year : undefined));
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to generate leave report');
  }
});

leaveRouter.get('/reports/:code/export', requireAuth, async (req: AuthRequest, res) => {
  const code = req.params.code as LeaveReportCode;
  if (!REPORT_CODES.includes(code)) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Unsupported leave report code.' });
  }
  try {
    const actor = await buildActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    const report = await generateLeaveReport(actor, code, Number.isFinite(year) ? year : undefined);
    const buf = await buildLeaveReportExcelBuffer(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="LHSE_Leave_${code}_${year ?? new Date().getFullYear()}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  } catch (error) {
    return handleLeaveError(res, error, 'Failed to export leave report workbook');
  }
});
