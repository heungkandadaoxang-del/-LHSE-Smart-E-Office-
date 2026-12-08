import express, { Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AuthRequest, requireAuth, requireRoles, requireStepUpMfa } from '../middleware/auth.ts';
import { getEmployeeById, writeAuditLog, writeSecurityEvent } from '../db/repository.ts';
import {
  commitEmployeeImportBatchForActor,
  getEmployeeImportBatchDetailForActor,
  listEmployeeImportBatchesForActor,
  resolveStagingRowForActor,
  stageEmployeeImportFile,
} from '../db/employeeImportRepository.ts';
import { generateEmployeeImportTemplateBuffer } from '../phase3/employeeImportEngine.ts';
import {
  adjustDailyAttendance,
  consumeZktecoAgentNonce,
  createAndCalculatePayrollRun,
  createAttendanceDevice,
  createBusinessTripRequest,
  createEmploymentContract,
  createHoliday,
  createLeavePolicy,
  createLeaveRequest,
  createLeaveType,
  createOvertimeRequest,
  createPayrollAdjustment,
  createPayrollPeriod,
  createPerformanceCycle,
  createPerformanceEvaluation,
  createPosition,
  createSalaryStructure,
  createShift,
  createShiftAssignment,
  createTrainingProgram,
  createTrainingRecord,
  createWelfareRequest,
  decideAndReconcileOvertime,
  decideBusinessTripRequest,
  decideLeaveRequest,
  decideWelfareRequest,
  deletePosition,
  findLinkedEmployeeIdByEmail,
  generateHrmReport,
  getAttendanceDeviceById,
  getBusinessTripRequestById,
  getEmployeePrivateProfileForActor,
  getHrmDashboardData,
  getLeaveRequestById,
  getOvertimeRequestById,
  getPayslipDetails,
  getWelfareRequestById,
  ingestAttendanceBatch,
  listAttendanceDevices,
  listBusinessTripRequests,
  listDailyAttendance,
  listDeviceMappings,
  listEmploymentContracts,
  listGpsAttendancePunches,
  listGpsGeofenceZones,
  listHolidays,
  listImportBatches,
  listLeaveBalances,
  listLeavePolicies,
  listLeaveRequests,
  listLeaveTypes,
  listOvertimeRecords,
  listOvertimeRequests,
  listPayrollAdjustments,
  listPayrollPeriods,
  listPayrollRuns,
  listPayslipsForActor,
  listPerformanceCycles,
  listPerformanceEvaluations,
  listPositions,
  listSalaryStructures,
  listShiftAssignments,
  listShifts,
  listTrainingPrograms,
  listTrainingRecords,
  listWelfareRequests,
  listZktecoAgents,
  loadZktecoAgentForVerification,
  recordGpsAttendancePunch,
  registerZktecoAgent,
  revokeZktecoAgent,
  rotateZktecoAgentCredential,
  transitionPayrollRunStatus,
  updateGpsGeofenceZone,
  updatePerformanceEvaluation,
  upsertDeviceMapping,
  upsertEmployeePrivateProfile,
} from '../db/hrmRepository.ts';
import {
  canAccessEmployeeImportCenter,
  canAccessHrmReport,
  canApproveHrmRequest,
  canCommitEmployeeImport,
  canManageAttendanceInfrastructure,
  canMutateEmployeeImport,
  canMutateEmployeePrivateProfile,
  canReadAttendanceInfrastructure,
  canReadEmployeePrivateProfile,
  HrmActorContext,
  isSensitiveCompensationAuthorized,
} from '../phase3/hrmPolicy.ts';
import {
  evaluateFeatureGate,
  requireFeatureGate,
  resolveAppEnvironment,
} from '../lib/featureGates.ts';
import {
  DEFAULT_AGENT_MAX_BATCH_SIZE,
  DEFAULT_AGENT_MAX_SKEW_SECONDS,
  validateAgentPushScope,
  verifyAgentRequestSignature,
} from '../lib/zktecoAgentAuth.ts';
import { createRateLimiter } from '../phase1/securityPolicy.ts';
import { HrmReportCode, PayrollRunStatus } from '../phase3/types.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { leaveRouter } from './leaveRoutes.ts';

export const hrmRouter = express.Router();

// Server-side Phase 3 HRM feature gate (fails closed in APP_ENV=production until UAT approved)
hrmRouter.use(requireFeatureGate('hrm'));
hrmRouter.use('/leave/v42', leaveRouter);

const HR_ADMIN_ROLES: RoleCode[] = ['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER'];
const COMPENSATION_READ_ROLES: RoleCode[] = ['EXECUTIVE_MD', 'HR_MANAGER', 'FINANCE_MANAGER', 'FINANCE_OFFICER', 'PAYROLL_OFFICER', 'INTERNAL_AUDITOR'];
const COMPENSATION_MUTATE_ROLES: RoleCode[] = ['EXECUTIVE_MD', 'HR_MANAGER', 'FINANCE_MANAGER'];
const zktecoAgentPushLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });
const uuidParamSchema = z.string().uuid();

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

async function buildHrmActor(req: AuthRequest): Promise<HrmActorContext> {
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

function handleHrmError(res: Response, error: unknown, fallback: string) {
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
  if (code === 'NOT_FOUND') {
    return res.status(404).json({ code, error: msg, correlationId });
  }
  if (
    code === 'WORKFLOW_VERSION_CONFLICT' ||
    code === 'DB_UNIQUE_VIOLATION' ||
    code === 'PAYROLL_DUPLICATE_RUN' ||
    code === 'PAYROLL_PERIOD_LOCKED' ||
    code === 'AGENT_REPLAY_DETECTED'
  ) {
    return res.status(409).json({ code, error: msg, correlationId });
  }
  if (
    [
      'VALIDATION_ERROR',
      'INVALID_STATE',
      'INVALID_LEAVE_DATES',
      'LEAVE_MIN_NOTICE_VIOLATION',
      'LEAVE_OVERLAP_DETECTED',
      'INSUFFICIENT_LEAVE_BALANCE',
      'INVALID_PAYROLL_TRANSITION',
      'PAYROLL_POLICY_INVALID',
    ].includes(code)
  ) {
    return res.status(400).json({ code, error: msg, correlationId });
  }
  return res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', error: fallback, correlationId });
}

// ============================================================================
// DASHBOARD
// ============================================================================

hrmRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await getHrmDashboardData(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load HRM dashboard');
  }
});

// ============================================================================
// POSITIONS, CONTRACTS & PRIVATE PROFILES
// ============================================================================

hrmRouter.get('/positions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listPositions(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list positions');
  }
});

const positionSchema = z.object({
  officeId: z.string().uuid().nullable().optional(),
  departmentId: z.string().uuid(),
  code: z.string().trim().min(2).max(40),
  titleLo: z.string().trim().min(2).max(200),
  titleEn: z.string().trim().min(2).max(200),
  gradeLevel: z.string().trim().min(1).max(30).default('G1'),
  reportsToPositionId: z.string().uuid().nullable().optional(),
  headcountBudget: z.coerce.number().int().min(1).max(200).default(1),
  description: z.string().trim().max(1000).default(''),
});

hrmRouter.post('/positions', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = positionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid position payload', details: parsed.error.flatten() });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createPosition(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create position');
  }
});

hrmRouter.delete('/positions/:id', requireAuth, requireRoles(['EXECUTIVE_MD', 'HR_MANAGER']), async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const deleted = await deletePosition(req.params.id, actor);
    if (!deleted) return res.status(404).json({ error: 'Position not found' });
    return res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    return handleHrmError(res, error, 'Failed to delete position');
  }
});

hrmRouter.get('/contracts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listEmploymentContracts(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list employment contracts');
  }
});

const contractSchema = z.object({
  employeeId: z.string().uuid(),
  positionId: z.string().uuid().nullable().optional(),
  contractType: z.enum(['PERMANENT', 'FIXED_TERM', 'PROBATION', 'CONSULTANT']).default('PERMANENT'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  probationEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  baseSalaryLak: z.string().trim().min(1).max(30),
  notes: z.string().trim().max(1000).default(''),
});

hrmRouter.post('/contracts', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = contractSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid contract payload', details: parsed.error.flatten() });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createEmploymentContract(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create employment contract');
  }
});

hrmRouter.get('/employees/:id/private-profile', requireAuth, async (req: AuthRequest, res) => {
  if (!uuidParamSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid employee identifier.' });
  }
  try {
    const emp = await getEmployeeById(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    const actor = await buildHrmActor(req);
    const access = canReadEmployeePrivateProfile(actor, emp);
    if (!access.allowed) {
      return res.status(403).json({ code: access.code, error: access.reason });
    }
    const reveal = req.query.reveal === '1' && actor.stepUpVerified && isSensitiveCompensationAuthorized(actor.roleCode);
    const profile = await getEmployeePrivateProfileForActor(emp.id, reveal);
    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HRM_PRIVATE_PROFILE',
      action: reveal ? 'PRIVATE_PROFILE_REVEAL' : 'PRIVATE_PROFILE_READ',
      entityType: 'employee_private_profiles',
      entityId: emp.id,
      summaryLo: `ເຂົ້າເບິ່ງຂໍ້ມູນສ່ວນຕົວພະນັກງານ ${emp.employeeCode} (${reveal ? 'REVEAL' : 'MASKED'})`,
      summaryEn: `Accessed private profile for employee ${emp.employeeCode} (${reveal ? 'UNMASKED_STEP_UP' : 'MASKED'})`,
      metadataJson: { reveal, correlationId: req.correlationId },
    });
    return res.json(profile ?? { employeeId: emp.id, empty: true });
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load private employee profile');
  }
});

const privateProfileSchema = z.object({
  dateOfBirth: z.string().max(20).nullable().optional(),
  gender: z.string().max(20).optional(),
  nationality: z.string().max(60).optional(),
  nationalId: z.string().max(60).optional(),
  passportNo: z.string().max(60).optional(),
  socialSecurityNo: z.string().max(60).optional(),
  taxIdentificationNo: z.string().max(60).optional(),
  bankName: z.string().max(120).optional(),
  bankAccountNo: z.string().max(60).optional(),
  residentialAddress: z.string().max(500).optional(),
  emergencyContactName: z.string().max(160).optional(),
  emergencyContactRelation: z.string().max(60).optional(),
  emergencyContactPhone: z.string().max(40).optional(),
  educationSummary: z.string().max(1000).optional(),
  tradeUnion: z.string().max(160).optional(),
  youthUnion: z.string().max(160).optional(),
  ethnicity: z.string().max(120).optional(),
  partyReserve: z.string().max(160).optional(),
  partyFull: z.string().max(160).optional(),
  religion: z.string().max(120).optional(),
  womenUnion: z.string().max(160).optional(),
});

hrmRouter.put('/employees/:id/private-profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = privateProfileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid private profile payload' });
  try {
    const emp = await getEmployeeById(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    const actor = await buildHrmActor(req);
    const access = canMutateEmployeePrivateProfile(actor, emp);
    if (!access.allowed) {
      return res.status(403).json({ code: access.code, error: access.reason });
    }
    return res.json(await upsertEmployeePrivateProfile(actor, emp.id, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to update employee private profile');
  }
});

// ============================================================================
// ATTENDANCE, ZKTECO K50 DEVICES, OFFICE-SCOPED AGENTS, SHIFTS & HOLIDAYS
// ============================================================================

hrmRouter.get('/attendance/devices', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listAttendanceDevices(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list attendance devices');
  }
});

const deviceSchema = z.object({
  officeId: z.string().uuid(),
  deviceCode: z.string().trim().min(2).max(40),
  deviceName: z.string().trim().min(2).max(160),
  model: z.string().trim().max(60).default('ZKTeco K50'),
  serialNumber: z.string().trim().max(80).default(''),
  lanIpAddress: z.string().trim().max(64).default(''),
  lanPort: z.coerce.number().int().min(1).max(65535).default(4370),
  agentEndpointUrl: z.string().trim().max(300).default(''),
  syncMode: z.enum(['LOCAL_AGENT_PUSH', 'MANUAL_BATCH_IMPORT']).default('LOCAL_AGENT_PUSH'),
});

hrmRouter.post('/attendance/devices', requireAuth, requireRoles([...HR_ADMIN_ROLES, 'SUPER_ADMIN']), async (req: AuthRequest, res) => {
  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid attendance device payload' });
  try {
    const actor = await buildHrmActor(req);
    const authz = canManageAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.status(201).json(await createAttendanceDevice(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to register attendance device');
  }
});

hrmRouter.get('/attendance/device-mappings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listDeviceMappings(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list device mappings');
  }
});

hrmRouter.post(
  '/attendance/device-mappings',
  requireAuth,
  requireRoles([...HR_ADMIN_ROLES, 'SUPER_ADMIN']),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        deviceId: z.string().uuid(),
        employeeId: z.string().uuid(),
        deviceUserPin: z.string().trim().min(1).max(60),
        cardNumber: z.string().trim().max(60).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid mapping payload' });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.status(201).json(await upsertDeviceMapping(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to save device mapping');
    }
  },
);

hrmRouter.get('/attendance/batches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listImportBatches(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list attendance import batches');
  }
});

// V3.1 Office-Scoped ZKTeco Collector Agent Credential Management (Step-Up MFA on mutations)
hrmRouter.get('/attendance/agents', requireAuth, requireFeatureGate('zkteco_agent'), async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listZktecoAgents(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list ZKTeco collector agents');
  }
});

hrmRouter.post(
  '/attendance/agents',
  requireAuth,
  requireFeatureGate('zkteco_agent'),
  requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
  requireStepUpMfa('registering an office-scoped ZKTeco collector agent'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        officeId: z.string().uuid(),
        agentCode: z.string().trim().min(3).max(60),
        agentName: z.string().trim().min(3).max(160),
        authorizedDeviceIds: z.array(z.string().uuid()).max(50).default([]),
        allowedCidr: z.string().trim().max(120).optional(),
        validityDays: z.coerce.number().int().min(7).max(365).default(180),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid ZKTeco agent registration payload', details: parsed.error.flatten() });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.status(201).json(await registerZktecoAgent(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to register ZKTeco collector agent');
    }
  },
);

hrmRouter.post(
  '/attendance/agents/:id/rotate',
  requireAuth,
  requireFeatureGate('zkteco_agent'),
  requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
  requireStepUpMfa('rotating a ZKTeco collector agent credential'),
  async (req: AuthRequest, res) => {
    if (!uuidParamSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid agent identifier.' });
    }
    const parsed = z.object({ graceHours: z.coerce.number().int().min(1).max(168).default(24) }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid rotation payload' });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.json(await rotateZktecoAgentCredential(actor, req.params.id, parsed.data.graceHours));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to rotate ZKTeco agent credential');
    }
  },
);

hrmRouter.post(
  '/attendance/agents/:id/revoke',
  requireAuth,
  requireFeatureGate('zkteco_agent'),
  requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
  requireStepUpMfa('revoking a ZKTeco collector agent'),
  async (req: AuthRequest, res) => {
    if (!uuidParamSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid agent identifier.' });
    }
    const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Revocation reason (>= 5 chars) is required.' });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.json(await revokeZktecoAgent(actor, req.params.id, parsed.data.reason));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to revoke ZKTeco collector agent');
    }
  },
);

// V3.1 Office-Scoped ZKTeco K50 Collector Agent Push Endpoint
// Canonical HMAC-SHA256 + Timestamp Skew + Persistent Nonce Replay Protection + Office/Device Isolation
hrmRouter.post(
  '/attendance/agent-push',
  requireFeatureGate('zkteco_agent'),
  async (req: RawBodyRequest, res: Response) => {
    const agentIdHeader = String(req.headers['x-lhse-agent-id'] || '').trim();
    const limitResult = zktecoAgentPushLimiter.consume(`${agentIdHeader || 'anon'}:${req.ip || 'unknown'}`);
    if (!limitResult.allowed) {
      res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
      return res.status(429).json({
        code: 'AGENT_RATE_LIMITED',
        error: 'Too many attendance push requests from this agent.',
      });
    }

    if (!agentIdHeader) {
      return res.status(401).json({
        code: 'AGENT_AUTH_HEADERS_MISSING',
        error: 'Missing X-LHSE-Agent-Id and canonical agent authentication headers.',
      });
    }

    try {
      const agent = await loadZktecoAgentForVerification(agentIdHeader);
      if (!agent) {
        return res.status(401).json({
          code: 'AGENT_UNKNOWN',
          error: 'Unregistered or unknown ZKTeco collector agent identity.',
        });
      }

      const maxSkew = Number(process.env.ZKTECO_AGENT_MAX_SKEW_SECONDS) || DEFAULT_AGENT_MAX_SKEW_SECONDS;
      const maxBatchSize = Number(process.env.ZKTECO_AGENT_MAX_BATCH_SIZE) || DEFAULT_AGENT_MAX_BATCH_SIZE;
      const isProd = resolveAppEnvironment() === 'production';
      const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
      const rawBodyBuf = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
      const normalizedPath = req.originalUrl.split('?')[0];

      const sigResult = verifyAgentRequestSignature({
        method: req.method,
        path: normalizedPath,
        headers: req.headers,
        bodyBuffer: rawBodyBuf,
        agent,
        isProduction: isProd,
        isHttps,
        maxSkewSeconds: maxSkew,
      });

      if (!sigResult.allowed) {
        await writeSecurityEvent({
          organizationId: agent.organizationId,
          eventType: 'ZKTECO_AGENT_AUTH_REJECTED',
          severity: 'WARNING',
          actorEmail: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          ipAddress: req.ip || 'unknown',
          detailsJson: { agentCode: agent.agentCode, code: sigResult.code, reason: sigResult.reason },
        }).catch(() => {});
        return res.status(sigResult.statusCode).json({
          code: sigResult.code,
          error: sigResult.reason,
        });
      }

      const parsed = z
        .object({
          officeId: z.string().uuid(),
          deviceId: z.string().uuid().optional(),
          events: z.array(
            z.object({
              deviceCode: z.string().min(1).max(60),
              deviceUserPin: z.string().min(1).max(60),
              punchTimestampIso: z.string().min(10).max(40),
              punchType: z.enum(['CHECK_IN', 'CHECK_OUT', 'BREAK_OUT', 'BREAK_IN', 'OT_IN', 'OT_OUT']).optional(),
              verifyMethod: z.enum(['FINGERPRINT', 'FACE', 'CARD', 'PIN', 'WEB_PORTAL']).optional(),
            }),
          ),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid ZKTeco agent payload' });
      }

      let deviceOfficeId: string | null = null;
      if (parsed.data.deviceId) {
        const device = await getAttendanceDeviceById(parsed.data.deviceId);
        if (!device) {
          return res.status(404).json({ code: 'NOT_FOUND', error: 'Target attendance device not found.' });
        }
        deviceOfficeId = device.officeId;
      }

      const scopeResult = validateAgentPushScope({
        agent,
        requestedOfficeId: parsed.data.officeId,
        requestedDeviceId: parsed.data.deviceId ?? null,
        deviceOfficeId,
        eventCount: parsed.data.events.length,
        maxBatchSize,
      });

      if (!scopeResult.allowed) {
        await writeSecurityEvent({
          organizationId: agent.organizationId,
          eventType: 'ZKTECO_AGENT_SCOPE_REJECTED',
          severity: 'HIGH',
          actorEmail: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          ipAddress: req.ip || 'unknown',
          detailsJson: {
            agentCode: agent.agentCode,
            code: scopeResult.code,
            requestedOfficeId: parsed.data.officeId,
            agentOfficeId: agent.officeId,
            requestedDeviceId: parsed.data.deviceId ?? null,
          },
        }).catch(() => {});
        return res.status(scopeResult.statusCode).json({
          code: scopeResult.code,
          error: scopeResult.reason,
        });
      }

      const nonceCheck = await consumeZktecoAgentNonce({
        organizationId: agent.organizationId,
        agentId: agent.id,
        nonce: sigResult.nonce!,
        requestTimestampSec: sigResult.timestampSec!,
        bodySha256: sigResult.bodySha256!,
      });

      if (!nonceCheck.accepted) {
        await writeSecurityEvent({
          organizationId: agent.organizationId,
          eventType: 'ZKTECO_AGENT_REPLAY_BLOCKED',
          severity: 'HIGH',
          actorEmail: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          ipAddress: req.ip || 'unknown',
          detailsJson: { agentCode: agent.agentCode, nonce: sigResult.nonce },
        }).catch(() => {});
        return res.status(409).json({
          code: 'AGENT_REPLAY_DETECTED',
          error: 'Replay detected: agent request nonce was already consumed.',
        });
      }

      const batch = await ingestAttendanceBatch({
        organizationId: agent.organizationId,
        officeId: agent.officeId,
        deviceId: parsed.data.deviceId ?? null,
        sourceType: 'ZKTECO_AGENT',
        events: parsed.data.events,
        actor: {
          id: null,
          email: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          roleCode: 'SYSTEM_AGENT',
        },
      });
      return res.status(201).json({
        ...batch,
        verifiedAgentCode: agent.agentCode,
        verifiedKeyId: sigResult.matchedKeyId,
      });
    } catch (error) {
      return handleHrmError(res, error, 'Failed to process ZKTeco agent push');
    }
  },
);

// Authorized HR CSV / Synthetic Staging Attendance Batch Ingestion
hrmRouter.post('/attendance/import', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      officeId: z.string().uuid(),
      deviceId: z.string().uuid().nullable().optional(),
      sourceType: z.enum(['CSV_UPLOAD', 'SYNTHETIC_TEST']).default('CSV_UPLOAD'),
      csvText: z.string().min(5).max(500_000),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid attendance batch CSV payload' });
  try {
    const actor = await buildHrmActor(req);
    const batch = await ingestAttendanceBatch({
      organizationId: actor.organizationId,
      officeId: parsed.data.officeId,
      deviceId: parsed.data.deviceId ?? null,
      sourceType: parsed.data.sourceType,
      csvText: parsed.data.csvText,
      actor: { id: actor.id, email: actor.email, roleCode: actor.roleCode },
    });
    return res.status(201).json(batch);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to import attendance batch');
  }
});

hrmRouter.get('/attendance/daily', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(
      await listDailyAttendance(actor, {
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        officeId: typeof req.query.officeId === 'string' ? req.query.officeId : undefined,
        departmentId: typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
        employeeId: typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined,
      }),
    );
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load daily attendance');
  }
});

hrmRouter.post(
  '/attendance/daily/:id/adjust',
  requireAuth,
  requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER', 'DEPT_MANAGER']),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        adjustedCheckInAt: z.string().nullable().optional(),
        adjustedCheckOutAt: z.string().nullable().optional(),
        adjustedState: z.enum(['PRESENT', 'LATE', 'EARLY_LEAVE', 'ABSENT', 'ON_LEAVE', 'HOLIDAY', 'BUSINESS_TRIP']),
        reason: z.string().trim().min(5).max(500),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Adjustment reason (>=5 chars) and valid state are required.' });
    try {
      const actor = await buildHrmActor(req);
      return res.json(await adjustDailyAttendance(actor, req.params.id, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to adjust attendance record');
    }
  },
);

// --- GPS Location Attendance & Geofencing (17°58'02.29"N 102°36'56.93"E) ---

hrmRouter.get('/attendance/gps/zones', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listGpsGeofenceZones());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load GPS geofence zones');
  }
});

hrmRouter.put(
  '/attendance/gps/zones/:id',
  requireAuth,
  requireRoles(['EXECUTIVE_MD', 'HR_MANAGER']),
  async (req: AuthRequest, res) => {
    if (!uuidParamSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid zone ID.' });
    }
    const parsed = z
      .object({
        nameLo: z.string().trim().min(2).max(200).optional(),
        nameEn: z.string().trim().min(2).max(200).optional(),
        dmsLabel: z.string().trim().min(4).max(64).optional(),
        latitude: z.coerce.number().min(-90).max(90).optional(),
        longitude: z.coerce.number().min(-180).max(180).optional(),
        radiusMeters: z.coerce.number().int().min(20).max(5000).optional(),
        maxAccuracyMeters: z.coerce.number().int().min(20).max(2000).optional(),
        strictGeofence: z.boolean().optional(),
        allowOutOfRangeWithReason: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid GPS geofence zone configuration.' });
    }
    try {
      const actor = await buildHrmActor(req);
      return res.json(await updateGpsGeofenceZone(actor, req.params.id, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to update GPS geofence zone');
    }
  },
);

hrmRouter.get('/attendance/gps/punches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(
      await listGpsAttendancePunches(actor, {
        workDate: typeof req.query.workDate === 'string' ? req.query.workDate : undefined,
        employeeId: typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined,
      }),
    );
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load GPS attendance punches');
  }
});

hrmRouter.post('/attendance/gps/punch', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid().optional(),
      zoneId: z.string().uuid().optional(),
      punchType: z.enum(['CHECK_IN', 'CHECK_OUT']),
      latitude: z.coerce.number().min(-90).max(90),
      longitude: z.coerce.number().min(-180).max(180),
      accuracyMeters: z.coerce.number().min(0).max(10000).nullable().optional(),
      note: z.string().trim().max(500).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid GPS attendance punch payload.' });
  }
  try {
    const actor = await buildHrmActor(req);
    const result = await recordGpsAttendancePunch(actor, parsed.data, {
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
      ipAddress: req.ip || '',
    });
    return res.status(201).json(result);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to record GPS attendance punch');
  }
});

hrmRouter.get('/shifts', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listShifts());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list shifts');
  }
});

hrmRouter.post('/shifts', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      officeId: z.string().uuid().nullable().optional(),
      departmentId: z.string().uuid().nullable().optional(),
      code: z.string().trim().min(2).max(30),
      nameLo: z.string().trim().min(2).max(160),
      nameEn: z.string().trim().min(2).max(160),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
      isOvernight: z.boolean().default(false),
      breakMinutes: z.coerce.number().int().min(0).max(240).default(60),
      graceLateMinutes: z.coerce.number().int().min(0).max(120).default(15),
      graceEarlyLeaveMinutes: z.coerce.number().int().min(0).max(120).default(10),
      standardWorkMinutes: z.coerce.number().int().min(60).max(960).default(480),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid shift payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createShift(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create shift');
  }
});

hrmRouter.get('/shift-assignments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listShiftAssignments(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list shift assignments');
  }
});

hrmRouter.post('/shift-assignments', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid(),
      shiftId: z.string().uuid(),
      effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      workDaysMask: z.string().trim().min(3).max(30).default('MON,TUE,WED,THU,FRI'),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid shift assignment payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createShiftAssignment(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to assign shift');
  }
});

hrmRouter.get('/holidays', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listHolidays());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list holidays');
  }
});

hrmRouter.post('/holidays', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      officeId: z.string().uuid().nullable().optional(),
      holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      nameLo: z.string().trim().min(2).max(200),
      nameEn: z.string().trim().min(2).max(200),
      isPaidHoliday: z.boolean().default(true),
      isNational: z.boolean().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid holiday payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createHoliday(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to add holiday');
  }
});

// ============================================================================
// LEAVE & OVERTIME
// ============================================================================

hrmRouter.get('/leave/types', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listLeaveTypes());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list leave types');
  }
});

hrmRouter.post('/leave/types', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      code: z.string().trim().min(2).max(30),
      nameLo: z.string().trim().min(2).max(160),
      nameEn: z.string().trim().min(2).max(160),
      isPaid: z.boolean().default(true),
      requiresAttachment: z.boolean().default(false),
      allowHalfDay: z.boolean().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid leave type payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createLeaveType(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create leave type');
  }
});

hrmRouter.get('/leave/policies', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listLeavePolicies());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list leave policies');
  }
});

hrmRouter.post('/leave/policies', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      leaveTypeId: z.string().uuid(),
      officeId: z.string().uuid().nullable().optional(),
      departmentId: z.string().uuid().nullable().optional(),
      policyNameLo: z.string().trim().min(2).max(200),
      policyNameEn: z.string().trim().min(2).max(200),
      effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      annualEntitlementDays: z.coerce.number().min(0).max(365),
      accrualMethod: z.enum(['ANNUAL_UPFRONT', 'MONTHLY_ACCRUAL', 'PER_EVENT']).default('ANNUAL_UPFRONT'),
      maxCarryForwardDays: z.coerce.number().min(0).max(60).default(0),
      minNoticeDays: z.coerce.number().int().min(0).max(60).default(0),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid leave policy payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createLeavePolicy(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create leave policy');
  }
});

hrmRouter.get('/leave/balances', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const year = req.query.year ? Number(req.query.year) : undefined;
    return res.json(await listLeaveBalances(actor, Number.isFinite(year) ? year : undefined));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load leave balances');
  }
});

hrmRouter.get('/leave/requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listLeaveRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list leave requests');
  }
});

hrmRouter.post('/leave/requests', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid(),
      leaveTypeId: z.string().uuid(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      isHalfDay: z.boolean().default(false),
      reason: z.string().trim().min(3).max(600),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid leave request payload' });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({ code: 'DENY_SOD_AUDITOR_READ_ONLY', error: 'Internal Auditor is read-only.' });
    }
    if (actor.roleCode === 'SUPER_ADMIN') {
      return res.status(403).json({ code: 'DENY_SOD_SUPER_ADMIN_ISOLATION', error: 'IT Admin cannot submit operational HR leave requests.' });
    }
    return res.status(201).json(await createLeaveRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to submit leave request');
  }
});

hrmRouter.post('/leave/requests/:id/decide', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      decision: z.enum(['APPROVED', 'REJECTED', 'CANCELLED']),
      reason: z.string().trim().min(3).max(500),
      expectedVersion: z.coerce.number().int().min(1).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Decision and reason (>= 3 chars) are required.' });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getLeaveRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Leave request not found' });
    if (parsed.data.decision !== 'CANCELLED') {
      const authz = canApproveHrmRequest(actor, existing);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    } else if (existing.requesterUserId !== actor.id && !HR_ADMIN_ROLES.includes(actor.roleCode)) {
      return res.status(403).json({ code: 'DENY_OWNERSHIP_MISMATCH', error: 'Only requester or HR may cancel leave.' });
    }
    return res.json(await decideLeaveRequest(actor, existing.id, parsed.data.decision, parsed.data.reason, parsed.data.expectedVersion));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to process leave decision');
  }
});

hrmRouter.get('/overtime/requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listOvertimeRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list overtime requests');
  }
});

hrmRouter.get('/overtime/records', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listOvertimeRecords(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list verified overtime records');
  }
});

hrmRouter.post('/overtime/requests', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid(),
      workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
      requestedHours: z.coerce.number().min(0.5).max(16),
      rateCategory: z.string().trim().min(2).max(40).default('WEEKDAY_OT'),
      rateMultiplier: z.coerce.number().min(1).max(4).default(1.5),
      reason: z.string().trim().min(3).max(500),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid overtime request payload' });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({ code: 'DENY_SOD_AUDITOR_READ_ONLY', error: 'Internal Auditor is read-only.' });
    }
    if (actor.roleCode === 'SUPER_ADMIN') {
      return res.status(403).json({ code: 'DENY_SOD_SUPER_ADMIN_ISOLATION', error: 'IT Admin cannot submit operational overtime requests.' });
    }
    return res.status(201).json(await createOvertimeRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to submit overtime request');
  }
});

hrmRouter.post('/overtime/requests/:id/decide', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      decision: z.enum(['APPROVED', 'REJECTED']),
      reason: z.string().trim().min(3).max(500),
      allowAttendanceCapOverride: z.boolean().default(false),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Decision and reason are required.' });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getOvertimeRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Overtime request not found' });
    const authz = canApproveHrmRequest(actor, existing);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(
      await decideAndReconcileOvertime(actor, existing.id, parsed.data.decision, parsed.data.reason, parsed.data.allowAttendanceCapOverride),
    );
  } catch (error) {
    return handleHrmError(res, error, 'Failed to decide overtime request');
  }
});

// ============================================================================
// PAYROLL, SALARY STRUCTURES & PAYSLIPS (IT ADMIN BLOCKED + PAYROLL FEATURE GATE)
// ============================================================================

hrmRouter.use('/payroll', requireFeatureGate('payroll'));
hrmRouter.use('/payslips', requireFeatureGate('payroll'));

hrmRouter.get(
  '/payroll/salary-structures',
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (_req: AuthRequest, res) => {
    try {
      return res.json(await listSalaryStructures());
    } catch (error) {
      return handleHrmError(res, error, 'Failed to load salary structures');
    }
  },
);

hrmRouter.post(
  '/payroll/salary-structures',
  requireAuth,
  requireRoles(COMPENSATION_MUTATE_ROLES),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        employeeId: z.string().uuid(),
        effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        baseSalaryLak: z.string().trim().min(1).max(30),
        workingDaysPerMonth: z.coerce.number().int().min(1).max(31).default(22),
        workingHoursPerDay: z.coerce.number().min(4).max(16).default(8),
        ssoCapLak: z.string().trim().default('4500000.00'),
        ssoEmployeeRatePercent: z.coerce.number().min(0).max(30).default(5.5),
        ssoEmployerRatePercent: z.coerce.number().min(0).max(30).default(6.0),
        components: z
          .array(
            z.object({
              componentCode: z.string().trim().min(2).max(40),
              nameLo: z.string().trim().min(1).max(160),
              nameEn: z.string().trim().min(1).max(160),
              componentType: z.enum(['ALLOWANCE', 'BONUS', 'DEDUCTION']),
              amountLak: z.string().trim().min(1).max(30),
              isTaxable: z.boolean().default(true),
              isSsoEligible: z.boolean().default(false),
            }),
          )
          .default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid salary structure payload', details: parsed.error.flatten() });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createSalaryStructure(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to create salary structure');
    }
  },
);

hrmRouter.get(
  '/payroll/periods',
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (_req: AuthRequest, res) => {
    try {
      return res.json(await listPayrollPeriods());
    } catch (error) {
      return handleHrmError(res, error, 'Failed to list payroll periods');
    }
  },
);

hrmRouter.post(
  '/payroll/periods',
  requireAuth,
  requireRoles(COMPENSATION_MUTATE_ROLES),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        periodYear: z.coerce.number().int().min(2020).max(2099),
        periodMonth: z.coerce.number().int().min(1).max(12),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        cutoffDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payroll period payload' });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createPayrollPeriod(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to create payroll period');
    }
  },
);

hrmRouter.get(
  '/payroll/runs',
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (_req: AuthRequest, res) => {
    try {
      return res.json(await listPayrollRuns());
    } catch (error) {
      return handleHrmError(res, error, 'Failed to list payroll runs');
    }
  },
);

hrmRouter.post(
  '/payroll/runs',
  requireAuth,
  requireRoles(COMPENSATION_MUTATE_ROLES),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        payrollPeriodId: z.string().uuid(),
        idempotencyKey: z.string().trim().max(120).optional(),
        notes: z.string().trim().max(1000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payroll run payload' });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createAndCalculatePayrollRun(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to calculate payroll run');
    }
  },
);

hrmRouter.post('/payroll/runs/:id/transition', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      targetStatus: z.enum(['CALCULATED', 'HR_REVIEWED', 'FINANCE_REVIEWED', 'APPROVED', 'FINALIZED', 'PAID']),
      notes: z.string().trim().max(500).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid payroll transition payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.json(await transitionPayrollRunStatus(actor, req.params.id, parsed.data.targetStatus as PayrollRunStatus, parsed.data.notes));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to transition payroll run');
  }
});

hrmRouter.get(
  '/payroll/adjustments',
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await listPayrollAdjustments(typeof req.query.payrollRunId === 'string' ? req.query.payrollRunId : undefined));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to list payroll adjustments');
    }
  },
);

hrmRouter.post(
  '/payroll/runs/:id/adjustments',
  requireAuth,
  requireRoles(['EXECUTIVE_MD', 'FINANCE_MANAGER']),
  requireStepUpMfa('recording a finalized payroll adjustment'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        employeeId: z.string().uuid(),
        payrollItemId: z.string().uuid().nullable().optional(),
        adjustmentType: z.enum(['RETRO_EARNING', 'RETRO_DEDUCTION', 'TAX_CORRECTION', 'BONUS_CORRECTION']),
        deltaAmountLak: z.string().trim().min(1).max(30),
        reason: z.string().trim().min(5).max(500),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payroll adjustment payload' });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createPayrollAdjustment(actor, req.params.id, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, 'Failed to record payroll adjustment');
    }
  },
);

// Payslips (Self-service for employees; authorized HR/Finance/Exec/Audit; IT Admin strictly blocked)
hrmRouter.get('/payslips', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'SUPER_ADMIN') {
      return res.status(403).json({
        code: 'DENY_IT_ADMIN_PAYROLL',
        error: 'IT Administrator is strictly blocked from viewing employee payslips.',
      });
    }
    const runId = typeof req.query.payrollRunId === 'string' ? req.query.payrollRunId : undefined;
    return res.json(await listPayslipsForActor(actor, runId));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load payslips');
  }
});

hrmRouter.get('/payslips/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const data = await getPayslipDetails(actor, req.params.id);
    if (!data) return res.status(404).json({ error: 'Payslip not found' });
    return res.json(data);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load payslip details');
  }
});

// ============================================================================
// PERFORMANCE, TRAINING, WELFARE & BUSINESS TRIPS
// ============================================================================

hrmRouter.get('/performance/cycles', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listPerformanceCycles());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list performance cycles');
  }
});

hrmRouter.post('/performance/cycles', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      cycleCode: z.string().trim().min(2).max(40),
      nameLo: z.string().trim().min(2).max(200),
      nameEn: z.string().trim().min(2).max(200),
      cycleYear: z.coerce.number().int().min(2020).max(2099),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid performance cycle payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createPerformanceCycle(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create performance cycle');
  }
});

hrmRouter.get('/performance/evaluations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listPerformanceEvaluations(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list performance evaluations');
  }
});

hrmRouter.post('/performance/evaluations', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      cycleId: z.string().uuid(),
      employeeId: z.string().uuid(),
      kpiGoalsJson: z
        .array(
          z.object({
            title: z.string().min(2).max(200),
            weightPercent: z.coerce.number().min(1).max(100),
            selfScore: z.coerce.number().min(0).max(100),
            managerScore: z.coerce.number().min(0).max(100).default(0),
          }),
        )
        .min(1),
      selfAssessmentNotes: z.string().trim().max(2000).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid performance evaluation payload' });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({ code: 'DENY_SOD_AUDITOR_READ_ONLY', error: 'Internal Auditor is read-only.' });
    }
    if (actor.roleCode === 'SUPER_ADMIN') {
      return res.status(403).json({ code: 'DENY_SOD_SUPER_ADMIN_ISOLATION', error: 'IT Admin cannot create employee performance evaluations.' });
    }
    return res.status(201).json(await createPerformanceEvaluation(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create performance evaluation');
  }
});

hrmRouter.patch('/performance/evaluations/:id', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      supervisorScore: z.coerce.number().min(0).max(100).optional(),
      finalScore: z.coerce.number().min(0).max(100).optional(),
      ratingBand: z.string().trim().max(30).optional(),
      supervisorComments: z.string().trim().max(2000).optional(),
      hrReviewComments: z.string().trim().max(2000).optional(),
      status: z.enum(['SELF_ASSESSMENT', 'SUPERVISOR_REVIEW', 'HR_REVIEW', 'ACKNOWLEDGED', 'COMPLETED']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid evaluation update payload' });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({ code: 'DENY_SOD_AUDITOR_READ_ONLY', error: 'Internal Auditor is read-only.' });
    }
    const updated = await updatePerformanceEvaluation(actor, req.params.id, parsed.data);
    if (!updated) return res.status(404).json({ error: 'Performance evaluation not found' });
    return res.json(updated);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to update performance evaluation');
  }
});

hrmRouter.get('/training/programs', requireAuth, async (_req: AuthRequest, res) => {
  try {
    return res.json(await listTrainingPrograms());
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list training programs');
  }
});

hrmRouter.post('/training/programs', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      titleLo: z.string().trim().min(2).max(200),
      titleEn: z.string().trim().min(2).max(200),
      provider: z.string().trim().min(2).max(200),
      category: z.enum(['TECHNICAL', 'SAFETY', 'COMPLIANCE', 'LEADERSHIP', 'FINANCE']).default('TECHNICAL'),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      durationHours: z.coerce.number().min(1).max(1000).default(8),
      costPerSeatLak: z.string().trim().default('0.00'),
      location: z.string().trim().max(200).default('VTE-HQ'),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid training program payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createTrainingProgram(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to create training program');
  }
});

hrmRouter.get('/training/records', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listTrainingRecords(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list training records');
  }
});

hrmRouter.post('/training/records', requireAuth, requireRoles(HR_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      programId: z.string().uuid(),
      employeeId: z.string().uuid(),
      completionStatus: z.enum(['ENROLLED', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'CANCELLED']).default('ENROLLED'),
      scorePercent: z.coerce.number().min(0).max(100).nullable().optional(),
      certificateNo: z.string().trim().max(80).default(''),
      completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      costLak: z.string().trim().default('0.00'),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid training record payload' });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createTrainingRecord(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to record training participation');
  }
});

hrmRouter.get('/welfare', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listWelfareRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list welfare requests');
  }
});

hrmRouter.post('/welfare', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid(),
      benefitType: z.enum(['MEDICAL', 'HOUSING', 'EDUCATION', 'EMERGENCY_GRANT', 'UNIFORM', 'BEREAVEMENT']),
      amountLak: z.string().trim().min(1).max(30),
      requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      description: z.string().trim().min(3).max(1000),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid welfare request payload' });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({ code: 'DENY_SOD_AUDITOR_READ_ONLY', error: 'Internal Auditor is read-only.' });
    }
    if (actor.roleCode === 'SUPER_ADMIN') {
      return res.status(403).json({ code: 'DENY_SOD_SUPER_ADMIN_ISOLATION', error: 'IT Admin cannot submit employee welfare requests.' });
    }
    return res.status(201).json(await createWelfareRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to submit welfare request');
  }
});

hrmRouter.post('/welfare/:id/decide', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      status: z.enum(['APPROVED', 'REJECTED', 'DISBURSED']),
      reason: z.string().trim().min(3).max(500),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Decision status and reason are required.' });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getWelfareRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Welfare request not found' });
    const authz = canApproveHrmRequest(actor, existing);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await decideWelfareRequest(actor, existing.id, parsed.data.status, parsed.data.reason));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to decide welfare request');
  }
});

hrmRouter.get('/business-trips', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listBusinessTripRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list business trips');
  }
});

hrmRouter.post('/business-trips', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      employeeId: z.string().uuid(),
      destination: z.string().trim().min(2).max(200),
      purpose: z.string().trim().min(3).max(1000),
      departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      estimatedExpenseLak: z.string().trim().default('0.00'),
      perDiemLak: z.string().trim().default('0.00'),
      transportMode: z.enum(['COMPANY_VEHICLE', 'AIR', 'TRAIN', 'PERSONAL_VEHICLE', 'BUS']).default('COMPANY_VEHICLE'),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid business trip payload' });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({ code: 'DENY_SOD_AUDITOR_READ_ONLY', error: 'Internal Auditor is read-only.' });
    }
    if (actor.roleCode === 'SUPER_ADMIN') {
      return res.status(403).json({ code: 'DENY_SOD_SUPER_ADMIN_ISOLATION', error: 'IT Admin cannot submit employee business trip requests.' });
    }
    return res.status(201).json(await createBusinessTripRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, 'Failed to submit business trip request');
  }
});

hrmRouter.post('/business-trips/:id/decide', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      status: z.enum(['APPROVED', 'REJECTED', 'COMPLETED']),
      reason: z.string().trim().min(3).max(500),
      actualExpenseLak: z.string().trim().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Decision status and reason are required.' });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getBusinessTripRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Business trip request not found' });
    const authz = canApproveHrmRequest(actor, existing);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(
      await decideBusinessTripRequest(actor, existing.id, parsed.data.status, parsed.data.reason, parsed.data.actualExpenseLak),
    );
  } catch (error) {
    return handleHrmError(res, error, 'Failed to decide business trip request');
  }
});

// ============================================================================
// ALL 14 ENTERPRISE HRM REPORTS
// ============================================================================

const VALID_REPORTS: [HrmReportCode, ...HrmReportCode[]] = [
  'EMPLOYEE_DIRECTORY',
  'HEADCOUNT_DEPT_OFFICE',
  'CONTRACT_EXPIRATION',
  'DAILY_ATTENDANCE',
  'MONTHLY_ATTENDANCE_SUMMARY',
  'LATE_ABSENCE_REPORT',
  'LEAVE_BALANCE_REPORT',
  'LEAVE_USAGE_REPORT',
  'OVERTIME_SUMMARY_REPORT',
  'MONTHLY_PAYROLL_SUMMARY',
  'PAYROLL_TAX_SSO_REPORT',
  'TRAINING_PARTICIPATION_REPORT',
  'WELFARE_DISBURSEMENT_REPORT',
  'BUSINESS_TRIP_EXPENSE_REPORT',
];

hrmRouter.get('/reports/:reportCode', requireAuth, async (req: AuthRequest, res) => {
  const parsedCode = z.enum(VALID_REPORTS).safeParse(req.params.reportCode);
  if (!parsedCode.success) {
    return res.status(400).json({ code: 'INVALID_REPORT_CODE', error: 'Unknown HRM report code.' });
  }
  if (parsedCode.data === 'MONTHLY_PAYROLL_SUMMARY' || parsedCode.data === 'PAYROLL_TAX_SSO_REPORT') {
    const payrollGate = evaluateFeatureGate('payroll');
    if (!payrollGate.allowed) {
      return res.status(503).json({
        code: payrollGate.code,
        feature: payrollGate.feature,
        environment: payrollGate.appEnv,
        error: payrollGate.reason,
        correlationId: res.getHeader('X-Correlation-Id'),
      });
    }
  }
  try {
    const actor = await buildHrmActor(req);
    const isExport = req.query.export === '1';
    const authz = canAccessHrmReport(actor, parsedCode.data, isExport);
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    const report = await generateHrmReport(
      actor,
      parsedCode.data,
      {
        officeId: typeof req.query.officeId === 'string' && req.query.officeId ? req.query.officeId : null,
        departmentId: typeof req.query.departmentId === 'string' && req.query.departmentId ? req.query.departmentId : null,
        employeeId: typeof req.query.employeeId === 'string' && req.query.employeeId ? req.query.employeeId : null,
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : null,
        dateFrom: typeof req.query.dateFrom === 'string' && req.query.dateFrom ? req.query.dateFrom : null,
        dateTo: typeof req.query.dateTo === 'string' && req.query.dateTo ? req.query.dateTo : null,
        periodId: typeof req.query.periodId === 'string' && req.query.periodId ? req.query.periodId : null,
      },
      isExport,
    );
    return res.json(report);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to generate HRM report');
  }
});

// ============================================================================
// V4.1 MASTER EMPLOYEE DATA IMPORT CENTER (XLSX / CSV / JSON + HR STAGING)
// ============================================================================

const employeeImportUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB strict ceiling
    files: 1,
  },
});

const employeeImportRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });

function detectSafeImportFormat(
  filename: string,
  buffer: Buffer,
): { format: 'XLSX' | 'CSV' | 'JSON' } | { error: string } {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.xlsm') || lower.endsWith('.xlsb') || lower.endsWith('.exe') || lower.endsWith('.js')) {
    return { error: 'Macro-enabled workbooks (.xlsm/.xlsb) and executable files are strictly blocked.' };
  }
  if (lower.endsWith('.xlsx')) {
    // Verify ZIP/OOXML magic bytes PK\x03\x04
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
      return { error: 'Invalid .xlsx binary signature. Please upload a valid Excel (.xlsx) workbook.' };
    }
    return { format: 'XLSX' };
  }
  if (lower.endsWith('.csv')) {
    return { format: 'CSV' };
  }
  if (lower.endsWith('.json')) {
    return { format: 'JSON' };
  }
  return { error: 'Unsupported file type. Allowed formats: .xlsx, .csv, or .json.' };
}

hrmRouter.get('/employee-imports/template', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canAccessEmployeeImportCenter(actor);
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    const buf = await generateEmployeeImportTemplateBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="LHSE_Employee_Master_Import_Template_V4.1.xlsx"',
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to generate employee import template');
  }
});

hrmRouter.get('/employee-imports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = await buildHrmActor(req);
    const batches = await listEmployeeImportBatchesForActor(actor);
    return res.json(batches);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to list employee import batches');
  }
});

hrmRouter.post(
  '/employee-imports/upload',
  requireAuth,
  (req: AuthRequest, res, next) => {
    const key = `emp-import:${req.dbUser?.id || req.ip || 'anon'}`;
    const rate = employeeImportRateLimiter.consume(key);
    if (!rate.allowed) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Too many import uploads. Please retry shortly.',
        retryAfterSeconds: rate.retryAfterSeconds,
      });
    }
    return next();
  },
  employeeImportUpload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const actor = await buildHrmActor(req);
      const authz = canMutateEmployeeImport(actor);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please upload a valid .xlsx, .csv, or .json employee workbook.',
        });
      }

      const safeFilename = (file.originalname || 'employee_import.xlsx')
        .replace(/[\r\n<>:"/\\|?*\x00-\x1f]+/g, '_')
        .slice(0, 180);
      const detected = detectSafeImportFormat(safeFilename, file.buffer);
      if ('error' in detected) {
        return res.status(400).json({ code: 'INVALID_FILE_FORMAT', error: detected.error });
      }

      const expectedHeadcountRaw = Number(req.body?.expectedHeadcount);
      const expectedHeadcount =
        Number.isInteger(expectedHeadcountRaw) && expectedHeadcountRaw >= 1 && expectedHeadcountRaw <= 10_000
          ? expectedHeadcountRaw
          : 103;

      const detail = await stageEmployeeImportFile({
        actor,
        filename: safeFilename,
        format: detected.format,
        buffer: file.buffer,
        expectedHeadcount,
        correlationId: String(res.getHeader('X-Correlation-Id') || ''),
      });
      return res.status(201).json(detail);
    } catch (error) {
      return handleHrmError(res, error, 'Failed to parse and stage employee workbook');
    }
  },
);

hrmRouter.get('/employee-imports/:batchId', requireAuth, async (req: AuthRequest, res) => {
  const idCheck = uuidParamSchema.safeParse(req.params.batchId);
  if (!idCheck.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid import batch ID.' });
  }
  try {
    const actor = await buildHrmActor(req);
    const detail = await getEmployeeImportBatchDetailForActor(actor, idCheck.data);
    return res.json(detail);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to load employee import batch detail');
  }
});

const resolveStagingRowSchema = z.object({
  employeeCode: z.string().trim().max(40).optional(),
  fullNameLo: z.string().trim().max(200).optional(),
  fullNameEn: z.string().trim().max(200).optional(),
  officialEmail: z.string().trim().max(254).optional(),
  mappedDepartmentId: z.string().uuid().nullable().optional(),
  mappedOfficeId: z.string().uuid().nullable().optional(),
  positionLo: z.string().trim().max(200).optional(),
  positionEn: z.string().trim().max(200).optional(),
  hireDate: z.string().trim().max(20).optional(),
  resolutionNotes: z.string().trim().max(500).optional(),
  action: z.enum(['RESOLVE', 'SKIP']).optional(),
});

hrmRouter.patch('/employee-imports/:batchId/rows/:rowId', requireAuth, async (req: AuthRequest, res) => {
  const batchCheck = uuidParamSchema.safeParse(req.params.batchId);
  const rowCheck = uuidParamSchema.safeParse(req.params.rowId);
  if (!batchCheck.success || !rowCheck.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid batch or row ID.' });
  }
  const parsed = resolveStagingRowSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid staging row update payload.' });
  }
  try {
    const actor = await buildHrmActor(req);
    const updated = await resolveStagingRowForActor({
      actor,
      batchId: batchCheck.data,
      rowId: rowCheck.data,
      patch: parsed.data,
      correlationId: String(res.getHeader('X-Correlation-Id') || ''),
    });
    return res.json(updated);
  } catch (error) {
    return handleHrmError(res, error, 'Failed to resolve staging row');
  }
});

const commitImportSchema = z.object({
  rowIds: z.array(z.string().uuid()).max(500).optional(),
});

hrmRouter.post(
  '/employee-imports/:batchId/commit',
  requireAuth,
  requireStepUpMfa,
  async (req: AuthRequest, res: Response) => {
    const batchCheck = uuidParamSchema.safeParse(req.params.batchId);
    if (!batchCheck.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid import batch ID.' });
    }
    const parsed = commitImportSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid commit request payload.' });
    }
    try {
      const actor = await buildHrmActor(req);
      const authz = canCommitEmployeeImport(actor);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const result = await commitEmployeeImportBatchForActor({
        actor,
        batchId: batchCheck.data,
        rowIds: parsed.data.rowIds,
        correlationId: String(res.getHeader('X-Correlation-Id') || ''),
      });
      return res.json(result);
    } catch (error) {
      return handleHrmError(res, error, 'Failed to commit staged employee records');
    }
  },
);

