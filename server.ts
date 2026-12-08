import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import {
  attachCorrelationId,
  AuthRequest,
  requireAuth,
  requireRoles,
  requireStepUpMfa,
} from './src/middleware/auth.ts';
import {
  getFirebaseRevocationPolicySummary,
  revokeFirebaseRefreshTokensIfAvailable,
  verifyFirebaseRevocationCapability,
} from './src/lib/firebase-admin.ts';
import {
  getEncryptionKeyConfigurationStatus,
  verifyKmsConnectivity,
} from './src/lib/cryptoEnvelope.ts';
import { getDatabaseTransportStatus, probeDatabaseConnectivity } from './src/db/index.ts';
import {
  createReleaseApproval,
  evaluateProductionReleaseApprovals,
  listReleaseApprovals,
  revokeReleaseApproval,
} from './src/db/erpAccountingRepository.ts';
import { evaluateErpAccess } from './src/phase4/erpPolicy.ts';
import { erpRouter } from './src/routes/erpRoutes.ts';
import { assertStartupSecurityConfig } from './src/lib/securityConfig.ts';
import { isScanStatusDownloadable } from './src/lib/malwareScanner.ts';
import {
  checkVaultInfrastructureLive,
  createSignedDownloadToken,
  DEFAULT_VAULT_MAX_FILE_BYTES,
  getVaultInfrastructureStatus,
  readEncryptedPrivateBlob,
  scanUploadedBuffer,
  storeEncryptedPrivateBlob,
  verifySignedDownloadToken,
} from './src/lib/vaultStorage.ts';
import {
  addVaultDocumentVersion,
  adminResetUserMfa,
  beginUserMfaSetup,
  countUnreadNotifications,
  createAuditIntegrityCheckpoint,
  createCorrespondence,
  createDepartment,
  createEmployee,
  createMeeting,
  createNotification,
  createOffice,
  createVaultDocument,
  createVaultDocumentWithBinary,
  createWorkflowRequest,
  deleteCorrespondence,
  deleteDepartment,
  deleteEmployee,
  deleteMeeting,
  deleteOffice,
  deleteVaultDocument,
  deleteWorkflowRequest,
  getCorrespondenceById,
  getDashboardData,
  getEmployeeAssignments,
  getEmployeeById,
  getMeetingById,
  getNextEmployeeCode,
  getPrimaryOrganization,
  getSessionById,
  getUserById,
  getVaultDocumentById,
  getVaultDocumentVersion,
  getWorkflowRequestById,
  inspectAuditDbRoleSeparation,
  listApprovalActions,
  listAuditIntegrityCheckpoints,
  listAuditLogs,
  listCorrespondence,
  listDepartments,
  listEmployees,
  listMeetings,
  listNotificationsForUser,
  listOffices,
  listUsers,
  listUserSessions,
  listVaultDocumentAccessLogs,
  listVaultDocuments,
  listVaultDocumentVersions,
  listWorkflowRequests,
  markAllNotificationsRead,
  markNotificationRead,
  notifyScopedUsers,
  preRegisterAuthorizedUser,
  quarantineOrReleaseVaultDocument,
  recordVaultAccessLog,
  recoverMfaWithCode,
  revokeAllUserSessions,
  revokeSessionById,
  rotatePersistentSession,
  transferEmployee,
  updateCorrespondenceStatus,
  updateDepartment,
  updateEmployeePhoto,
  updateMeeting,
  updateOffice,
  updateOrganizationSettings,
  updateUserRoleAndScope,
  updateVaultDocument,
  updateWorkflowRequestStatus,
  verifyAuditChainInDb,
  verifyUserMfaTotp,
  writeAuditLog,
  writeSecurityEvent,
} from './src/db/repository.ts';
import { listAttendanceDevices, listZktecoAgents } from './src/db/hrmRepository.ts';
import { getFeatureGateSnapshot } from './src/lib/featureGates.ts';
import { hrmRouter } from './src/routes/hrmRoutes.ts';
import {
  buildSafeAiWorkforceContext,
  computeEmployeeIntelligence,
  SafeAiWorkforceContext,
} from './src/phase3/employeeAiAnalytics.ts';
import {
  answerEmployeeAiQuestion,
  GeminiEmployeeAiError,
  generateEmployeeAiBriefing,
} from './src/services/geminiEmployeeAi.ts';
import {
  validateLakAmount,
  validateServerWorkflowAction,
  validateTransferInput,
} from './src/phase1/domainLogic.ts';
import {
  buildProductionSecurityHeaders,
  canActOnWorkflowRecord,
  canChangeDocumentClassification,
  canCreateWorkflowForScope,
  canMutateCorrespondenceRecord,
  canMutateMeetingRecord,
  canMutateVaultDocument,
  canReadCorrespondenceRecord,
  canReadEmployeeRecord,
  canReadMeetingRecord,
  canReadVaultDocument,
  canReadWorkflowRecord,
  createRateLimiter,
  evaluateSessionValidity,
  isMfaSessionActive,
  isTrustedMutationOrigin,
  validateRoleChangeAuthorization,
} from './src/phase1/securityPolicy.ts';
import { ROLE_DEFINITIONS, RoleCode } from './src/phase0/policyEngine.ts';
import { WorkflowAction, WorkflowStatus } from './src/phase0/workflowEngine.ts';
import { SecurityStatusItem, SecurityStatusSnapshot } from './src/phase3/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_ROLE_CODES = ROLE_DEFINITIONS.map((r) => r.code) as [RoleCode, ...RoleCode[]];
const uuidSchema = z.string().uuid();

const AUDIT_READ_ROLES: RoleCode[] = [
  'EXECUTIVE_MD',
  'INTERNAL_AUDITOR',
  'SUPER_ADMIN',
  'HR_MANAGER',
  'FINANCE_MANAGER',
];

const USER_DIRECTORY_READ_ROLES: RoleCode[] = [
  'EXECUTIVE_MD',
  'SUPER_ADMIN',
  'HR_MANAGER',
  'INTERNAL_AUDITOR',
];

const readRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 300 });
const mutationRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 80 });

const vaultUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: DEFAULT_VAULT_MAX_FILE_BYTES + 1024,
    files: 1,
  },
});

function sendSafeServerError(res: Response, error: unknown, fallbackMessage: string) {
  const errCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const errMsg = error instanceof Error ? error.message : fallbackMessage;
  const correlationId = res.getHeader('X-Correlation-Id');

  if (errCode === 'MFA_RATE_LIMITED') {
    const retryAfter =
      typeof error === 'object' && error !== null && 'retryAfterSeconds' in error
        ? Number((error as { retryAfterSeconds?: unknown }).retryAfterSeconds) || 60
        : 60;
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({
      code: 'MFA_RATE_LIMITED',
      error: errMsg,
      retryAfterSeconds: retryAfter,
      correlationId,
    });
  }
  if (
    errCode === 'AUTH_REAUTH_REQUIRED' ||
    errCode === 'MFA_CURRENT_VERIFICATION_REQUIRED' ||
    errCode === 'MFA_DISABLED_BY_ADMIN' ||
    errCode === 'DENY_SELF_MFA_RESET' ||
    errCode === 'VAULT_INFECTED_RELEASE_BLOCKED'
  ) {
    return res.status(403).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === 'DB_UNIQUE_VIOLATION' || errCode === 'WORKFLOW_VERSION_CONFLICT' || errCode === 'LAST_ADMIN_LOCKOUT_PREVENTED') {
    return res.status(409).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === 'DB_FOREIGN_KEY_VIOLATION') {
    return res.status(400).json({ code: 'DB_FOREIGN_KEY_VIOLATION', error: errMsg, correlationId });
  }
  if (
    errCode === 'INVALID_MFA_CODE' ||
    errCode === 'MFA_NOT_ENROLLED' ||
    errCode === 'MFA_CODE_REPLAYED' ||
    errCode === 'INVALID_RECOVERY_CODE'
  ) {
    return res.status(400).json({ code: errCode, error: errMsg, correlationId });
  }
  if (
    errCode === 'ENCRYPTION_KEY_UNAVAILABLE' ||
    errCode === 'ENCRYPTION_KEY_INVALID' ||
    errCode === 'STORAGE_SERVICE_UNAVAILABLE'
  ) {
    return res.status(503).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === 'VAULT_CHECKSUM_MISMATCH') {
    return res.status(500).json({ code: 'VAULT_CHECKSUM_MISMATCH', error: errMsg, correlationId });
  }
  return res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', error: fallbackMessage, correlationId });
}

function validateUuidParam(paramName = 'id') {
  return (req: Request, res: Response, next: NextFunction) => {
    const raw = req.params[paramName];
    if (!uuidSchema.safeParse(raw).success) {
      return res.status(400).json({ code: 'INVALID_UUID', error: `Invalid identifier format for ${paramName}` });
    }
    return next();
  };
}

const officeCreateSchema = z.object({
  code: z.string().trim().min(2).max(30),
  nameLo: z.string().trim().min(2).max(200),
  nameEn: z.string().trim().min(2).max(200),
  provinceLo: z.string().trim().min(2).max(120),
  provinceEn: z.string().trim().min(2).max(120),
  addressLo: z.string().trim().max(300).default(''),
  addressEn: z.string().trim().max(300).default(''),
  roleSummaryLo: z.string().trim().max(400).default(''),
  roleSummaryEn: z.string().trim().max(400).default(''),
});

const departmentCreateSchema = z.object({
  code: z.string().trim().min(2).max(30),
  nameLo: z.string().trim().min(2).max(200),
  nameEn: z.string().trim().min(2).max(200),
  focusLo: z.string().trim().max(400).default(''),
  focusEn: z.string().trim().max(400).default(''),
  headcountTarget: z.coerce.number().int().min(1).max(500),
  officeId: z.string().uuid().nullable().optional(),
});

const employeeCreateSchema = z.object({
  employeeCode: z.union([z.string().trim().min(3).max(30), z.literal('')]).optional(),
  fullNameLo: z.string().trim().min(2).max(160),
  fullNameEn: z.string().trim().min(2).max(160),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).default(''),
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  positionLo: z.string().trim().min(2).max(160),
  positionEn: z.string().trim().min(2).max(160),
  employmentType: z.enum(['FULL_TIME', 'CONTRACT', 'PROBATION']).default('FULL_TIME'),
  reportingManagerId: z.string().uuid().nullable().optional(),
  hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  photoDataUrl: z.string().max(480_000).nullable().optional(),
});

const employeeTransferSchema = z.object({
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  positionLo: z.string().trim().min(2).max(160),
  positionEn: z.string().trim().min(2).max(160),
  reportingManagerId: z.string().uuid().nullable().optional(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(5).max(500),
});

const workflowCreateSchema = z.object({
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  moduleCode: z.enum(['HR_LEAVE', 'PROCUREMENT_PR', 'EXPENSE_CLAIM', 'EMPLOYEE_TRANSFER', 'FLY_ASH_DISPATCH']),
  titleLo: z.string().trim().min(3).max(220),
  titleEn: z.string().trim().min(3).max(220),
  description: z.string().trim().max(1000).default(''),
  amountLak: z.string().trim().nullable().optional(),
  currentApproverRole: z.enum(VALID_ROLE_CODES).default('DEPT_MANAGER'),
});

const workflowTransitionSchema = z.object({
  action: z.enum(['SUBMIT', 'CLAIM_REVIEW', 'APPROVE', 'RETURN', 'REJECT', 'RESUBMIT', 'CANCEL', 'COMPLETE']),
  reason: z.string().trim().max(500).optional(),
});

const userPreRegisterSchema = z.object({
  email: z.string().trim().email().max(200),
  displayName: z.string().trim().min(2).max(160),
  roleCode: z.enum(VALID_ROLE_CODES),
  officeId: z.string().uuid().nullable(),
  departmentId: z.string().uuid().nullable(),
});

const userRoleUpdateSchema = z.object({
  roleCode: z.enum(VALID_ROLE_CODES),
  officeId: z.string().uuid().nullable(),
  departmentId: z.string().uuid().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

const mfaSetupSchema = z.object({
  currentTotpCode: z.string().trim().regex(/^\d{6}$/).optional(),
});

const mfaVerifySchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'MFA code must be a 6-digit number'),
});

const mfaRecoverySchema = z.object({
  recoveryCode: z.string().trim().min(10).max(40),
});

const adminMfaResetSchema = z.object({
  reason: z.string().trim().min(5).max(300).default('Administrator security reset'),
});

const orgSettingsSchema = z.object({
  nameLo: z.string().trim().min(2).max(200),
  nameEn: z.string().trim().min(2).max(200),
  defaultLanguage: z.enum(['lo', 'en']),
  secondaryLanguage: z.enum(['lo', 'en']),
  timezone: z.string().trim().min(3).max(64),
  currency: z.enum(['LAK', 'USD', 'THB']),
  targetHeadcount: z.coerce.number().int().min(1).max(10000),
  taxConfigJson: z.object({
    vatRatePercent: z.coerce.number().min(0).max(50),
    ssoEmployeePercent: z.coerce.number().min(0).max(30),
    ssoEmployerPercent: z.coerce.number().min(0).max(30),
    payrollCutoffDay: z.coerce.number().int().min(1).max(31),
    dateFormat: z.string().trim().min(6).max(20),
    workingHoursPerDay: z.coerce.number().min(4).max(16),
    pitBracketsLak: z.array(
      z.object({
        upToLak: z.number().nullable(),
        ratePercent: z.number().min(0).max(60),
      }),
    ),
  }),
});

const correspondenceCreateSchema = z.object({
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  direction: z.enum(['INCOMING', 'OUTGOING']),
  subjectLo: z.string().trim().min(3).max(260),
  subjectEn: z.string().trim().min(3).max(260),
  senderOrg: z.string().trim().min(2).max(200),
  recipientOrg: z.string().trim().min(2).max(200),
  referenceNo: z.string().trim().max(80).default(''),
  priority: z.enum(['NORMAL', 'URGENT', 'CONFIDENTIAL']).default('NORMAL'),
  documentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  assignedToName: z.string().trim().max(160).default(''),
  summary: z.string().trim().max(1500).default(''),
});

const correspondenceStatusSchema = z.object({
  status: z.enum(['REGISTERED', 'IN_REVIEW', 'DISPATCHED', 'ARCHIVED']),
});

const vaultDocCreateSchema = z.object({
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  titleLo: z.string().trim().min(3).max(240),
  titleEn: z.string().trim().min(3).max(240),
  category: z.enum(['POLICY', 'CONTRACT', 'FINANCE', 'HR', 'OPERATIONS', 'AUDIT']).default('POLICY'),
  classification: z.enum(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']).default('INTERNAL'),
  fileName: z.string().trim().min(3).max(220),
  mimeType: z.string().trim().min(3).max(120).default('application/pdf'),
  fileSizeBytes: z.coerce.number().int().min(0).max(200_000_000).default(0),
  description: z.string().trim().max(1500).default(''),
  retentionUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const vaultUploadMetaSchema = z.object({
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  titleLo: z.string().trim().min(3).max(240),
  titleEn: z.string().trim().min(3).max(240),
  category: z.enum(['POLICY', 'CONTRACT', 'FINANCE', 'HR', 'OPERATIONS', 'AUDIT']).default('POLICY'),
  classification: z.enum(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']).default('INTERNAL'),
  description: z.string().trim().max(1500).default(''),
  retentionUntil: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)),
});

const vaultDocUpdateSchema = z.object({
  classification: z.enum(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']).optional(),
  description: z.string().trim().max(1500).optional(),
  retentionUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
});

const vaultDownloadTokenSchema = z.object({
  disposition: z.enum(['attachment', 'inline']).default('attachment'),
  versionNumber: z.coerce.number().int().min(1).optional(),
});

const vaultQuarantineSchema = z.object({
  quarantine: z.boolean(),
  reason: z.string().trim().min(3).max(400).default('Security review quarantine'),
});

const safeUrlSchema = z
  .string()
  .trim()
  .max(400)
  .refine(
    (val) => val === '' || /^https:\/\//i.test(val),
    'Meeting URL must be empty or use https://',
  );

const meetingActionItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  task: z.string().trim().min(2).max(300),
  owner: z.string().trim().min(1).max(140),
  dueDate: z.string().trim().max(20).default(''),
  done: z.boolean().default(false),
});

const meetingCreateSchema = z.object({
  officeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  titleLo: z.string().trim().min(3).max(240),
  titleEn: z.string().trim().min(3).max(240),
  meetingType: z.enum(['EXECUTIVE', 'DEPARTMENT', 'PROJECT', 'AUDIT', 'OPERATIONS']).default('DEPARTMENT'),
  scheduledStart: z.string().trim().min(10).max(40),
  scheduledEnd: z.string().trim().min(10).max(40),
  location: z.string().trim().min(2).max(200),
  meetingUrl: safeUrlSchema.default(''),
  chairpersonName: z.string().trim().min(2).max(160),
  attendeesText: z.string().trim().max(600).default(''),
  agenda: z.string().trim().max(2000).default(''),
  minutes: z.string().trim().max(4000).default(''),
  actionItemsJson: z.array(meetingActionItemSchema).max(50).default([]),
});

const meetingUpdateSchema = z.object({
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  agenda: z.string().trim().max(2000).optional(),
  minutes: z.string().trim().max(4000).optional(),
  actionItemsJson: z.array(meetingActionItemSchema).max(50).optional(),
});

const notificationCreateSchema = z.object({
  departmentId: z.string().uuid().nullable().optional(),
  officeId: z.string().uuid().nullable().optional(),
  category: z.enum(['WORKFLOW', 'CORRESPONDENCE', 'DOCUMENT', 'MEETING', 'SECURITY', 'SYSTEM']).default('SYSTEM'),
  severity: z.enum(['INFO', 'WARNING', 'URGENT']).default('INFO'),
  titleLo: z.string().trim().min(3).max(200),
  titleEn: z.string().trim().min(3).max(200),
  messageLo: z.string().trim().min(3).max(1000),
  messageEn: z.string().trim().min(3).max(1000),
  targetRoute: z.string().trim().min(2).max(60).default('notifications'),
});

async function startServer() {
  // V3.2 Fail-Closed Startup Security Configuration Validation
  const startupSecurity = assertStartupSecurityConfig();
  const isProd = startupSecurity.environment === 'production';
  if (startupSecurity.warnings.length > 0 && !isProd) {
    console.warn(
      `[LHSE V3.2 Security] Non-production startup (${startupSecurity.environment}): ${startupSecurity.warnings.length} production readiness warning(s).`,
    );
  }

  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(attachCorrelationId);
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );

  // Production security headers & Firebase-compatible Content-Security-Policy
  app.use((req, res, next) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const headers = buildProductionSecurityHeaders({
      isProduction: isProd,
      isHttps,
      trustedFrameAncestors: process.env.TRUSTED_FRAME_ANCESTORS,
    });
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
    next();
  });

  // Strict no-cache, rate-limiting, and trusted-origin CSRF enforcement on all /api/* routes
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');

    const isMutation =
      req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';

    const clientKey = `${req.ip || 'unknown'}:${isMutation ? 'mut' : 'read'}`;
    const limitResult = isMutation
      ? mutationRateLimiter.consume(clientKey)
      : readRateLimiter.consume(clientKey);
    if (!limitResult.allowed) {
      res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
      return res.status(429).json({
        code: 'RATE_LIMIT_EXCEEDED',
        error: 'Too many requests. Please slow down and try again shortly.',
        correlationId: res.getHeader('X-Correlation-Id'),
      });
    }

    if (isMutation) {
      const origin = req.headers.origin;
      const referer = req.headers.referer;
      const trustedOriginsCsv = process.env.TRUSTED_ORIGINS;
      // Never blindly trust arbitrary x-forwarded-host in production or when TRUSTED_ORIGINS is configured
      const effectiveHost =
        isProd || (trustedOriginsCsv && trustedOriginsCsv.trim().length > 0)
          ? req.headers.host
          : ((req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host);
      if (!isTrustedMutationOrigin(origin, effectiveHost, referer, trustedOriginsCsv)) {
        return res.status(403).json({
          code: 'DENY_CSRF_ORIGIN',
          error: 'Cross-origin state-changing API requests are blocked.',
          correlationId: res.getHeader('X-Correlation-Id'),
        });
      }
    }
    return next();
  });

  const APP_VERSION = process.env.APP_VERSION?.trim() || '4.1.0-staging';
  const readyRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });

  // Minimal public liveness endpoint (no detailed infra/security internals exposed publicly)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'lhse-smart-e-office',
      version: APP_VERSION,
      phase: '4.1',
      status: 'LIVE',
      timestamp: new Date().toISOString(),
    });
  });

  // Minimal rate-limited readiness endpoint (V4.1: never leak topology, env, latency, or transport internals publicly)
  app.get('/api/ready', async (req, res) => {
    const readyLimit = readyRateLimiter.consume(`ready:${req.ip || 'unknown'}`);
    if (!readyLimit.allowed) {
      res.setHeader('Retry-After', String(readyLimit.retryAfterSeconds));
      return res.status(429).json({
        ok: false,
        ready: false,
        status: 'RATE_LIMITED',
        timestamp: new Date().toISOString(),
      });
    }
    const dbConnectivity = await probeDatabaseConnectivity();
    const ready = startupSecurity.valid && dbConnectivity.connected;
    return res.status(ready ? 200 : 503).json({
      ok: ready,
      ready,
      status: ready ? 'READY' : 'NOT_READY',
      timestamp: new Date().toISOString(),
    });
  });

  // Versioned auditable release approvals (V4.1 org-scoped + revocation)
  app.get(
    '/api/security/release-approvals',
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (req: AuthRequest, res) => {
      try {
        return res.json(await listReleaseApprovals(req.dbUser!, 50));
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to load release approvals');
      }
    },
  );

  app.post(
    '/api/security/release-approvals',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN']),
    requireStepUpMfa('recording a formal versioned release approval sign-off'),
    async (req: AuthRequest, res) => {
      const schema = z.object({
        phaseCode: z.enum(['PHASE2_UAT', 'PHASE3_PART_A', 'PHASE3_UAT', 'PHASE4_STAGING_UAT', 'PHASE4_UAT']),
        appVersion: z.string().trim().min(3).max(40),
        environment: z.enum(['development', 'staging', 'production']),
        approvalType: z.string().trim().min(3).max(40).default('OWNER_SIGN_OFF'),
        notes: z.string().trim().min(5).max(800),
        evidenceHash: z.string().trim().max(128).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid release approval payload', details: parsed.error.flatten() });
      }
      try {
        const created = await createReleaseApproval(req.dbUser!, parsed.data);
        return res.status(201).json(created);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to record release approval');
      }
    },
  );

  app.post(
    '/api/security/release-approvals/:id/revoke',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN']),
    requireStepUpMfa('revoking a recorded release approval sign-off'),
    async (req: AuthRequest, res) => {
      const idCheck = z.string().uuid().safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid release approval identifier.' });
      }
      const perm = evaluateErpAccess({
        actor: {
          id: req.dbUser!.id,
          roleCode: req.dbUser!.roleCode,
          organizationId: req.dbUser!.organizationId,
          officeId: req.dbUser!.officeId,
          departmentId: req.dbUser!.departmentId,
          mfaVerified: req.dbUser!.mfaVerified,
          stepUpVerified: req.dbUser!.stepUpVerified,
        },
        permission: 'erp.release.revoke',
        isConfidentialFinance: false,
      });
      if (!perm.allowed) {
        return res.status(403).json({ code: perm.code, error: perm.reason });
      }
      const schema = z.object({ reason: z.string().trim().min(5).max(500) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ code: 'REASON_REQUIRED', error: 'Revocation reason (min 5 chars) is required.' });
      }
      try {
        const revoked = await revokeReleaseApproval(req.dbUser!, req.params.id, parsed.data.reason);
        return res.json(revoked);
      } catch (error: unknown) {
        const errCode = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
        const errStatus = typeof error === 'object' && error !== null && 'status' in error ? Number((error as { status?: unknown }).status) : 500;
        if (errStatus === 404 || errStatus === 409 || errStatus === 400) {
          return res.status(errStatus).json({ code: errCode, error: error instanceof Error ? error.message : 'Revocation failed' });
        }
        return sendSafeServerError(res, error, 'Failed to revoke release approval');
      }
    },
  );

  // V4.1 Honest Live Production Security Readiness & Infrastructure Status Probe (restricted to authorized roles)
  app.get(
    '/api/security/status',
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (req: AuthRequest, res) => {
      try {
        const checkedAt = new Date().toISOString();
        const [
          vaultLive,
          kmsLive,
          auditRoleLive,
          revocationLive,
          dbLive,
          zktecoDevices,
          zktecoAgentsList,
          releaseApprovalRows,
          dbReleaseEvidence,
        ] = await Promise.all([
          checkVaultInfrastructureLive(),
          verifyKmsConnectivity(),
          inspectAuditDbRoleSeparation(),
          verifyFirebaseRevocationCapability(),
          probeDatabaseConnectivity(),
          listAttendanceDevices().catch(() => []),
          listZktecoAgents().catch(() => []),
          listReleaseApprovals(req.dbUser!, 20).catch(() => []),
          evaluateProductionReleaseApprovals(req.dbUser!.organizationId, APP_VERSION).catch(() => ({
            appVersion: APP_VERSION,
            phase2Approved: false,
            phase3Approved: false,
            phase4Approved: false,
            activeApprovals: [],
          })),
        ]);

        const encCfg = getEncryptionKeyConfigurationStatus();
        const revocation = getFirebaseRevocationPolicySummary();
        const dbTransport = getDatabaseTransportStatus();
        const featureGates = getFeatureGateSnapshot(process.env, {
          phase2Approved: dbReleaseEvidence.phase2Approved,
          phase3Approved: dbReleaseEvidence.phase3Approved,
          phase4Approved: dbReleaseEvidence.phase4Approved,
        });
        const zktecoConnected = zktecoDevices.filter((d) => d.connectivityStatus === 'CONNECTED').length;
        const activeAgents = zktecoAgentsList.filter((a) => a.status === 'ACTIVE' || a.status === 'ROTATING').length;

        const kmsItemStatus =
          kmsLive.roundTripVerified && encCfg.allProductionDomainsConfigured
            ? 'VERIFIED'
            : kmsLive.connected && encCfg.allProductionDomainsConfigured
              ? 'CONNECTED'
              : kmsLive.configured || encCfg.configuredExternalKey
                ? 'PARTIAL'
                : 'BLOCKED';

        const dbTransportStatus = dbTransport.status;

        const items: SecurityStatusItem[] = [
          {
            id: 'gcs-private-vault',
            category: 'STORAGE',
            titleLo: 'Google Cloud Storage ຄັງເອກະສານສ່ວນຕົວ',
            titleEn: 'Private Google Cloud Storage Vault Bucket',
            status: vaultLive.gcsStatus,
            detail: vaultLive.detail || `Active provider: ${vaultLive.activeStorageProvider}`,
            checkedAt,
            evidence: {
              activeStorageProvider: vaultLive.activeStorageProvider,
              gcsBucketConfigured: vaultLive.gcsBucketConfigured,
              gcsConnected: vaultLive.gcsConnected,
            },
          },
          {
            id: 'malware-scanner',
            category: 'MALWARE',
            titleLo: 'ລະບົບສະແກນໄວຣັດພາຍນອກ (ClamAV / HTTP AV)',
            titleEn: 'External Malware Scanning Engine (ClamAV / HTTP AV)',
            status: vaultLive.malwareScannerStatus,
            detail: vaultLive.externalAvConnected
              ? 'External AV engine verified connected; only verified CLEAN files may be downloaded.'
              : 'External malware scanner is not provisioned/connected. Static binary checks active; unscanned files stay quarantined and blocked from download.',
            checkedAt,
            evidence: {
              externalAvConfigured: vaultLive.externalAvConfigured,
              externalAvConnected: vaultLive.externalAvConnected,
            },
          },
          {
            id: 'kms-and-domain-keys',
            category: 'CRYPTO_KMS',
            titleLo: 'Cloud KMS & ການແຍກກະແຈ 7 ໂດເມນ (MFA · HR Private · ZKTeco · Vault · Download · Session · Audit)',
            titleEn: 'Google Cloud KMS Envelope Wrapping & 7-Domain Key Separation',
            status: kmsItemStatus,
            detail: `${kmsLive.detail} | Call-sites wired: MFA, HR Private, Supplier Bank, ZKTeco Agent Secret, Vault Binary. Domain keys configured: ${encCfg.domains.filter((d) => d.configured).length}/${encCfg.domains.length}.`,
            checkedAt,
            evidence: {
              kmsConfigured: kmsLive.configured,
              kmsConnected: kmsLive.connected,
              kmsRoundTripVerified: kmsLive.roundTripVerified,
              primaryKeyVersion: kmsLive.primaryKeyVersion,
              mode: encCfg.mode,
              domainCount: encCfg.domains.length,
            },
          },
          {
            id: 'session-binding-revocation',
            category: 'AUTH_SESSION',
            titleLo: 'ການຜູກມັດ Session ດ້ວຍ HMAC & Live Firebase Revocation IAM Probe',
            titleEn: 'HMAC Session Binding & Live Firebase Revocation Capability',
            status: revocationLive.status,
            detail: `${revocationLive.detail} | Production bypass allowed: ${revocation.productionBypassAllowed} (${revocation.persistentSessionStore}).`,
            checkedAt: revocationLive.checkedAt,
            evidence: {
              projectId: revocation.projectId,
              strictRequired: revocation.strictRequired,
              productionBypassAllowed: revocation.productionBypassAllowed,
              iamRevocationVerified: revocationLive.iamRevocationVerified,
              persistentSessionStore: revocation.persistentSessionStore,
            },
          },
          {
            id: 'database-transport-security',
            category: 'DB_TRANSPORT',
            titleLo: 'ຄວາມປອດໄພການເຊື່ອມຕໍ່ PostgreSQL (Config Transport vs Live SELECT 1)',
            titleEn: 'PostgreSQL Transport Security & Live Connectivity Probe',
            status: dbLive.connected ? dbTransportStatus : 'FAILED',
            detail: `Config transport: ${dbTransport.detail} | Live probe: ${dbLive.detail}`,
            checkedAt,
            evidence: {
              mode: dbTransport.mode,
              tlsEnabled: dbTransport.tlsEnabled,
              rejectUnauthorized: dbTransport.certificateVerificationEnforced,
              approvedForProduction: dbTransport.approvedForProduction,
              liveConnected: dbLive.connected,
              liveLatencyMs: dbLive.latencyMs,
            },
          },
          {
            id: 'audit-db-role-separation',
            category: 'AUDIT_DB',
            titleLo: 'ການແຍກສິດຖານຂໍ້ມູນ Audit (Non-Owner Append-Only Role)',
            titleEn: 'PostgreSQL Audit Table Role Separation',
            status: auditRoleLive.status,
            detail: auditRoleLive.detail,
            checkedAt: auditRoleLive.checkedAt,
            evidence: {
              runtimeRole: auditRoleLive.runtimeRole,
              auditTableOwner: auditRoleLive.auditTableOwner,
              runtimeIsSuperuser: auditRoleLive.runtimeIsSuperuser,
              inheritedRoles: auditRoleLive.inheritedRoles,
              canUpdateAuditLogs: auditRoleLive.canUpdateAuditLogs,
              canDeleteAuditLogs: auditRoleLive.canDeleteAuditLogs,
              canTruncateAuditLogs: auditRoleLive.canTruncateAuditLogs,
              immutableTriggersInstalled: auditRoleLive.immutableTriggersInstalled,
            },
          },
          {
            id: 'zkteco-k50-hardware',
            category: 'ZKTECO',
            titleLo: 'ເຄື່ອງ ZKTeco K50 & Office-Scoped Signed Agents (VTE-HQ & HSA-OFFICE)',
            titleEn: 'ZKTeco K50 Office-Local Biometric & Signed Collector Agents',
            status: zktecoConnected > 0 ? 'CONNECTED' : 'BLOCKED',
            detail:
              zktecoConnected > 0
                ? `${zktecoConnected}/${zktecoDevices.length} office-local ZKTeco K50 terminals connected (${activeAgents} active signed collector agents).`
                : `Office-scoped canonical HMAC + nonce replay protection implemented (${zktecoDevices.length} devices, ${activeAgents} active signed agents); physical office LAN ZKTeco K50 connectivity is BLOCKED until local collector connects.`,
            checkedAt,
            evidence: {
              registeredDevices: zktecoDevices.length,
              connectedDevices: zktecoConnected,
              registeredAgents: zktecoAgentsList.length,
              activeAgents,
            },
          },
          {
            id: 'backup-restore-verification',
            category: 'BACKUP_RESTORE',
            titleLo: 'ການທົດສອບສຳຮອງ ແລະ ກູ້ຄືນ Cloud SQL & GCS Vault',
            titleEn: 'Cloud SQL Point-in-Time Recovery & GCS Backup Restore Drill',
            status: 'BLOCKED',
            detail:
              'Automated Cloud SQL backup/restore drill and GCS object-versioning recovery verification have not yet been executed in target GCP production project.',
            checkedAt,
          },
          {
            id: 'phase4-feature-gates',
            category: 'FEATURE_GATE',
            titleLo: 'Server-Side Phase 3 & Phase 4 ERP Feature Gates',
            titleEn: 'Server-Side Phase 3 & Phase 4 ERP Fail-Closed Feature Gates',
            status: 'VERIFIED',
            detail: `APP_ENV=${featureGates.appEnv} · ACCOUNTING=${featureGates.gates.accounting.status} · FINANCE=${featureGates.gates.finance.status} · BUDGET=${featureGates.gates.budget.status} · CRM=${featureGates.gates.crm.status} · PROCUREMENT=${featureGates.gates.procurement.status} · INVENTORY=${featureGates.gates.inventory.status}. Production fails closed until PHASE4_UAT_APPROVED=true.`,
            checkedAt,
            evidence: {
              appEnv: featureGates.appEnv,
              accounting: featureGates.gates.accounting.status,
              finance: featureGates.gates.finance.status,
              budget: featureGates.gates.budget.status,
              crm: featureGates.gates.crm.status,
              procurement: featureGates.gates.procurement.status,
              inventory: featureGates.gates.inventory.status,
            },
          },
          {
            id: 'phase4-staging-uat',
            category: 'UAT_GATE',
            titleLo: 'ການທົດສອບ UAT ໄລຍະ 4 Enterprise ERP (Staging Gate)',
            titleEn: 'Phase 4 Enterprise ERP Staging UAT Gate',
            status: featureGates.phase4UatApproved ? 'VERIFIED' : 'IMPLEMENTED',
            detail: featureGates.phase4UatApproved
              ? 'APPROVED — Phase 4 ERP UAT sign-off enabled.'
              : 'PENDING — Phase 4 Enterprise ERP complete in staging; awaiting Owner Phase 4 Staging UAT sign-off (production remains blocked).',
            checkedAt,
          },
        ];

        const overallProductionReady =
          dbLive.connected &&
          vaultLive.gcsConnected &&
          vaultLive.externalAvConnected &&
          kmsLive.roundTripVerified &&
          encCfg.allProductionDomainsConfigured &&
          revocationLive.iamRevocationVerified &&
          dbTransport.approvedForProduction &&
          auditRoleLive.trueDbImmutabilityEnforced &&
          featureGates.phase2UatApproved &&
          featureGates.phase3UatApproved &&
          featureGates.phase4UatApproved &&
          dbReleaseEvidence.phase2Approved &&
          dbReleaseEvidence.phase3Approved &&
          dbReleaseEvidence.phase4Approved;

        const snapshot: SecurityStatusSnapshot = {
          version: APP_VERSION,
          environment: featureGates.appEnv,
          checkedAt,
          overallProductionReady,
          phase2OwnerUatStatus: featureGates.phase2UatApproved && dbReleaseEvidence.phase2Approved ? 'APPROVED' : 'PENDING',
          phase3StagingUatStatus: featureGates.phase3UatApproved && dbReleaseEvidence.phase3Approved ? 'APPROVED' : 'PENDING',
          phase4StagingUatStatus: featureGates.phase4UatApproved && dbReleaseEvidence.phase4Approved ? 'APPROVED' : 'PENDING',
          items,
          featureGates,
          databaseTransport: {
            mode: dbTransport.mode,
            tlsEnabled: dbTransport.tlsEnabled,
            rejectUnauthorized: dbTransport.certificateVerificationEnforced,
            approvedForProduction: dbTransport.approvedForProduction,
            status: dbTransportStatus,
            detail: dbTransport.detail,
          },
          databaseConnectivity: {
            connected: dbLive.connected,
            latencyMs: dbLive.latencyMs,
            checkedAt: dbLive.checkedAt,
            status: dbLive.status,
            detail: dbLive.detail,
          },
          releaseApprovals: releaseApprovalRows.map((r) => ({
            id: r.id,
            phaseCode: r.phaseCode,
            appVersion: r.appVersion,
            environment: r.environment,
            approvalType: r.approvalType,
            approvedByEmail: r.approvedByEmail,
            approvedAt: r.approvedAt instanceof Date ? r.approvedAt.toISOString() : String(r.approvedAt),
            notes: r.notes,
            status: r.status,
          })),
          auditDbRole: {
            runtimeRole: auditRoleLive.runtimeRole,
            expectedRuntimeRole: auditRoleLive.expectedRuntimeRole,
            auditTableOwner: auditRoleLive.auditTableOwner,
            runtimeIsOwner: auditRoleLive.runtimeIsOwner,
            runtimeIsSuperuser: auditRoleLive.runtimeIsSuperuser,
            inheritedRoles: auditRoleLive.inheritedRoles,
            canUpdateAuditLogs: auditRoleLive.canUpdateAuditLogs,
            canDeleteAuditLogs: auditRoleLive.canDeleteAuditLogs,
            canTruncateAuditLogs: auditRoleLive.canTruncateAuditLogs,
            canUpdateCheckpoints: auditRoleLive.canUpdateCheckpoints,
            canDeleteCheckpoints: auditRoleLive.canDeleteCheckpoints,
            immutableTriggersInstalled: auditRoleLive.immutableTriggersInstalled,
            trueDbImmutabilityEnforced: auditRoleLive.trueDbImmutabilityEnforced,
            status: auditRoleLive.status,
          },
          cryptoDomains: encCfg.domains,
        };

        return res.json(snapshot);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to evaluate live security status');
      }
    },
  );

  // Current authenticated profile
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const org = await getPrimaryOrganization();
      res.json({ user: req.dbUser, organization: org });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load profile');
    }
  });

  // --- V2.2 Persistent PostgreSQL Session Management ---

  app.get('/api/auth/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessions = await listUserSessions(req.dbUser!.id);
      res.json(
        sessions.map((s) => ({
          ...s,
          isCurrent: s.id === req.dbUser!.sessionId,
        })),
      );
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list active sessions');
    }
  });

  // Server-side current-session logout revocation (PostgreSQL durable across restarts)
  app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      await revokeSessionById(actor.sessionId, actor, 'USER_LOGOUT', req.correlationId);
      await writeAuditLog({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AUTH',
        action: 'AUTH_LOGOUT',
        entityType: 'user_sessions',
        entityId: actor.sessionId,
        summaryLo: `ອອກຈາກລະບົບ ແລະ ຖອນສິດ Session ${actor.sessionId.slice(0, 8)} ຂອງ ${actor.email}`,
        summaryEn: `Signed out and persistently revoked session ${actor.sessionId.slice(0, 8)} for ${actor.email}`,
        metadataJson: { correlationId: req.correlationId },
      });
      return res.json({ signedOut: true, revokedSessionId: actor.sessionId });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to process logout');
    }
  });

  // Logout all devices (PostgreSQL revoke all + upstream Firebase refresh token revocation when available)
  app.post('/api/auth/logout-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const [dbRevoked, upstream] = await Promise.all([
        revokeAllUserSessions(actor.id, actor, 'USER_LOGOUT_ALL', req.correlationId),
        revokeFirebaseRefreshTokensIfAvailable(req.user!.uid),
      ]);
      return res.json({
        signedOutAll: true,
        revokedCount: dbRevoked.revokedCount,
        revokedBefore: dbRevoked.revokedBefore,
        upstreamFirebaseRevoked: upstream.upstreamRevoked,
      });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to revoke all sessions');
    }
  });

  app.post('/api/auth/sessions/:id/revoke', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const targetSession = await getSessionById(req.params.id);
      if (!targetSession) {
        return res.status(404).json({ error: 'Session not found' });
      }
      const actor = req.dbUser!;
      const isSelf = targetSession.userId === actor.id;
      const isAdmin = actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'SUPER_ADMIN';
      if (!isSelf && !isAdmin) {
        return res.status(403).json({
          code: 'DENY_OWNERSHIP_MISMATCH',
          error: 'Forbidden: you can only revoke your own sessions.',
        });
      }
      const revoked = await revokeSessionById(
        targetSession.id,
        actor,
        isSelf ? 'USER_REVOKED_SESSION' : 'ADMIN_REVOKED_SESSION',
        req.correlationId,
      );
      return res.json({ revoked: true, session: revoked });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to revoke session');
    }
  });

  app.post('/api/auth/sessions/rotate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const { session: rotated, issuedBindingToken } = await rotatePersistentSession(
        actor.sessionId,
        actor,
        req.user?.auth_time ?? req.user?.iat ?? Math.floor(Date.now() / 1000),
        req.ip || 'unknown',
        String(req.headers['user-agent'] ?? ''),
        req.correlationId,
      );
      res.setHeader('X-LHSE-Session-Id', rotated.id);
      res.setHeader('X-LHSE-Session-Token', issuedBindingToken);
      return res.json({ rotated: true, session: { ...rotated, isCurrent: true } });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to rotate session');
    }
  });

  // --- V2.2 Encrypted, Session-Bound RFC 6238 TOTP MFA Endpoints ---

  app.get('/api/auth/mfa/status', requireAuth, (req: AuthRequest, res) => {
    const u = req.dbUser!;
    const enc = getEncryptionKeyConfigurationStatus();
    res.json({
      mfaState: u.mfaState,
      mfaEnabled: u.mfaEnabled,
      mfaVerified: u.mfaVerified,
      mfaVerifiedAt: u.mfaVerifiedAt,
      method: u.mfaMethod,
      sessionId: u.sessionId,
      sessionBound: true,
      stepUpVerified: u.stepUpVerified,
      stepUpExpiresAt: u.stepUpExpiresAt,
      encryptionMode: enc.mode,
    });
  });

  app.post('/api/auth/mfa/setup', requireAuth, async (req: AuthRequest, res) => {
    const parsed = mfaSetupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ code: 'INVALID_MFA_CODE', error: 'Invalid current MFA code format.' });
    }
    try {
      const setup = await beginUserMfaSetup(req.dbUser!, {
        tokenAuthTimeSec: req.user?.auth_time,
        currentTotpCode: parsed.data.currentTotpCode,
        correlationId: req.correlationId,
        ipAddress: req.ip || 'unknown',
      });
      return res.json(setup);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to initialize MFA setup');
    }
  });

  app.post('/api/auth/mfa/verify', requireAuth, async (req: AuthRequest, res) => {
    const parsed = mfaVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'INVALID_MFA_CODE', error: 'Please enter a valid 6-digit code.' });
    }
    try {
      const result = await verifyUserMfaTotp(req.dbUser!, {
        sessionId: req.dbUser!.sessionId,
        code: parsed.data.code,
        ipAddress: req.ip || 'unknown',
        correlationId: req.correlationId,
      });
      return res.json({
        verified: true,
        user: result.user,
        sessionId: req.dbUser!.sessionId,
        mfaVerifiedAt: result.verifiedAt,
        stepUpVerified: true,
        stepUpExpiresAt: new Date(Date.parse(result.verifiedAt) + 15 * 60 * 1000).toISOString(),
      });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to verify MFA code');
    }
  });

  app.post('/api/auth/mfa/recovery', requireAuth, async (req: AuthRequest, res) => {
    const parsed = mfaRecoverySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'INVALID_RECOVERY_CODE', error: 'Please provide a valid MFA recovery code.' });
    }
    try {
      const result = await recoverMfaWithCode(req.dbUser!, {
        recoveryCode: parsed.data.recoveryCode,
        tokenAuthTimeSec: req.user?.auth_time,
        correlationId: req.correlationId,
        ipAddress: req.ip || 'unknown',
      });
      await revokeFirebaseRefreshTokensIfAvailable(req.user!.uid);
      return res.json(result);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to process MFA recovery');
    }
  });

  // Enterprise Dashboard summary (RBAC/ABAC scoped per caller)
  app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const [data, unreadCount] = await Promise.all([
        getDashboardData(),
        countUnreadNotifications(actor.id),
      ]);
      const scopedEmployees = data.employees.filter((emp) => canReadEmployeeRecord(actor, emp).allowed);
      const scopedWorkflows = data.workflows.filter((wf) => canReadWorkflowRecord(actor, wf).allowed);
      const scopedAudits = AUDIT_READ_ROLES.includes(actor.roleCode) ? data.recentAudits : [];

      res.json({
        organization: data.organization,
        offices: data.offices,
        departments: data.departments,
        employees: scopedEmployees,
        workflows: scopedWorkflows,
        recentAudits: scopedAudits,
        usersCount: USER_DIRECTORY_READ_ROLES.includes(actor.roleCode) ? data.usersCount : 0,
        unreadNotificationsCount: unreadCount,
      });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load dashboard');
    }
  });

  // Offices Master Data CRUD
  app.get('/api/offices', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await listOffices());
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list offices');
    }
  });

  app.post(
    '/api/offices',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = officeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid office payload', details: parsed.error.flatten() });
      }
      try {
        const created = await createOffice(req.dbUser!, parsed.data);
        return res.status(201).json(created);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to create office');
      }
    },
  );

  app.patch(
    '/api/offices/:id',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = officeCreateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid office update payload' });
      }
      try {
        const updated = await updateOffice(req.params.id, req.dbUser!, parsed.data);
        if (!updated) return res.status(404).json({ error: 'Office not found' });
        return res.json(updated);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to update office');
      }
    },
  );

  app.delete(
    '/api/offices/:id',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN']),
    async (req: AuthRequest, res) => {
      try {
        const deleted = await deleteOffice(req.params.id, req.dbUser!);
        if (!deleted) return res.status(404).json({ error: 'Office not found' });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error: unknown) {
        if (error instanceof Error && error.message === 'OFFICE_HAS_EMPLOYEES') {
          return res.status(409).json({
            error: 'Cannot delete an office with active employee assignments. Transfer employees first.',
          });
        }
        return sendSafeServerError(res, error, 'Failed to delete office');
      }
    },
  );

  // Departments Master Data CRUD
  app.get('/api/departments', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await listDepartments());
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list departments');
    }
  });

  app.post(
    '/api/departments',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = departmentCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid department payload', details: parsed.error.flatten() });
      }
      try {
        const created = await createDepartment(req.dbUser!, parsed.data);
        return res.status(201).json(created);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to create department');
      }
    },
  );

  app.patch(
    '/api/departments/:id',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'SUPER_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = departmentCreateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid department update payload' });
      }
      try {
        const updated = await updateDepartment(req.params.id, req.dbUser!, parsed.data);
        if (!updated) return res.status(404).json({ error: 'Department not found' });
        return res.json(updated);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to update department');
      }
    },
  );

  app.delete(
    '/api/departments/:id',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN']),
    async (req: AuthRequest, res) => {
      try {
        const deleted = await deleteDepartment(req.params.id, req.dbUser!);
        if (!deleted) return res.status(404).json({ error: 'Department not found' });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error: unknown) {
        if (error instanceof Error && error.message === 'DEPARTMENT_HAS_EMPLOYEES') {
          return res.status(409).json({
            error: 'Cannot delete a department with assigned employees. Reassign employees first.',
          });
        }
        return sendSafeServerError(res, error, 'Failed to delete department');
      }
    },
  );

  // Employees & Historical Assignment Transfers (IDOR / BOLA & Cross-Dept/Office Protected)
  app.get('/api/employees', requireAuth, async (req: AuthRequest, res) => {
    try {
      const all = await listEmployees();
      const actor = req.dbUser!;
      const scoped = all.filter((emp) => canReadEmployeeRecord(actor, emp).allowed);
      res.json(scoped);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list employees');
    }
  });

  app.get(
    '/api/employees/next-code',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER']),
    async (_req: AuthRequest, res) => {
      try {
        const nextCode = await getNextEmployeeCode();
        return res.json({ nextCode });
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to compute next employee code');
      }
    },
  );

  app.get('/api/employees/:id/assignments', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const employee = await getEmployeeById(req.params.id);
      if (!employee) {
        return res.status(404).json({ error: 'Employee not found' });
      }
      const access = canReadEmployeeRecord(req.dbUser!, employee);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await getEmployeeAssignments(req.params.id));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load assignment history');
    }
  });

  app.post(
    '/api/employees',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER']),
    async (req: AuthRequest, res) => {
      const parsed = employeeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid employee payload', details: parsed.error.flatten() });
      }
      try {
        const created = await createEmployee(req.dbUser!, {
          ...parsed.data,
          reportingManagerId: parsed.data.reportingManagerId ?? null,
          photoDataUrl: parsed.data.photoDataUrl ?? null,
        });
        return res.status(201).json(created);
      } catch (error: unknown) {
        if ((error as { statusCode?: number })?.statusCode === 400) {
          return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid employee photo' });
        }
        return sendSafeServerError(res, error, 'Failed to create employee');
      }
    },
  );

  app.patch(
    '/api/employees/:id/photo',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER']),
    async (req: AuthRequest, res) => {
      const parsed = z
        .object({ photoDataUrl: z.string().max(480_000).nullable() })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid photo payload.' });
      }
      try {
        const updated = await updateEmployeePhoto(req.params.id, req.dbUser!, parsed.data.photoDataUrl);
        return res.json(updated);
      } catch (error: unknown) {
        const status = (error as { statusCode?: number })?.statusCode;
        if (status === 400 || status === 404) {
          return res.status(status).json({ error: error instanceof Error ? error.message : 'Failed to update employee photo' });
        }
        return sendSafeServerError(res, error, 'Failed to update employee photo');
      }
    },
  );

  app.post(
    '/api/employees/:id/transfer',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'HR_OFFICER']),
    async (req: AuthRequest, res) => {
      const parsed = employeeTransferSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid transfer payload', details: parsed.error.flatten() });
      }
      if (parsed.data.reportingManagerId && parsed.data.reportingManagerId === req.params.id) {
        return res.status(400).json({
          code: 'INVALID_MANAGER_CYCLE',
          error: 'An employee cannot be assigned as their own reporting manager.',
        });
      }
      try {
        const current = await getEmployeeById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Employee not found' });

        const check = validateTransferInput({
          currentOfficeId: current.officeId,
          currentDepartmentId: current.departmentId,
          currentPositionLo: current.positionLo,
          currentPositionEn: current.positionEn,
          currentReportingManagerId: current.reportingManagerId,
          nextOfficeId: parsed.data.officeId,
          nextDepartmentId: parsed.data.departmentId,
          nextPositionLo: parsed.data.positionLo,
          nextPositionEn: parsed.data.positionEn,
          nextReportingManagerId: parsed.data.reportingManagerId ?? null,
          effectiveDate: parsed.data.effectiveDate,
          reason: parsed.data.reason,
        });

        if (!check.valid || !check.changeType) {
          return res.status(400).json({ error: check.errorEn, errorLo: check.errorLo });
        }

        const result = await transferEmployee(req.params.id, req.dbUser!, {
          officeId: parsed.data.officeId,
          departmentId: parsed.data.departmentId,
          positionLo: parsed.data.positionLo,
          positionEn: parsed.data.positionEn,
          reportingManagerId: parsed.data.reportingManagerId ?? null,
          changeType: check.changeType,
          effectiveDate: parsed.data.effectiveDate,
          reason: parsed.data.reason,
        });
        return res.json(result);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to record transfer');
      }
    },
  );

  app.delete(
    '/api/employees/:id',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER']),
    async (req: AuthRequest, res) => {
      try {
        const deleted = await deleteEmployee(req.params.id, req.dbUser!);
        if (!deleted) return res.status(404).json({ error: 'Employee not found' });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to delete employee');
      }
    },
  );

  // Central Workflow Requests (IDOR / BOLA, Scope, Real MFA, Optimistic Concurrency & SoD Protected)
  app.get('/api/workflows', requireAuth, async (req: AuthRequest, res) => {
    try {
      const all = await listWorkflowRequests();
      const actor = req.dbUser!;
      const scoped = all.filter((wf) => canReadWorkflowRecord(actor, wf).allowed);
      res.json(scoped);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list workflow requests');
    }
  });

  app.get('/api/workflows/:id/actions', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const existing = await getWorkflowRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Workflow request not found' });
      const access = canReadWorkflowRecord(req.dbUser!, existing);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await listApprovalActions(req.params.id));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load workflow timeline');
    }
  });

  app.post('/api/workflows', requireAuth, async (req: AuthRequest, res) => {
    const parsed = workflowCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid workflow request', details: parsed.error.flatten() });
    }
    const scopeCheck = canCreateWorkflowForScope(req.dbUser!, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
      currentApproverRole: parsed.data.currentApproverRole,
    });
    if (!scopeCheck.allowed) {
      return res.status(403).json({ code: scopeCheck.code, error: scopeCheck.reason });
    }
    const lakCheck = validateLakAmount(parsed.data.amountLak);
    if (!lakCheck.valid) {
      return res.status(400).json({ error: 'Amount must be a non-negative LAK decimal (max 2 decimals).' });
    }
    try {
      const created = await createWorkflowRequest(req.dbUser!, {
        officeId: parsed.data.officeId,
        departmentId: parsed.data.departmentId,
        moduleCode: parsed.data.moduleCode,
        titleLo: parsed.data.titleLo,
        titleEn: parsed.data.titleEn,
        description: parsed.data.description,
        amountLak: lakCheck.normalized,
        currentApproverRole: parsed.data.currentApproverRole,
      });

      await notifyScopedUsers({
        organizationId: created.organizationId,
        officeId: created.officeId,
        departmentId: created.departmentId,
        category: 'WORKFLOW',
        severity: 'INFO',
        titleLo: `ຄຳຂໍອະນຸມັດໃໝ່ ${created.requestCode}`,
        titleEn: `New Approval Request ${created.requestCode}`,
        messageLo: `${req.dbUser!.displayName} ໄດ້ສົ່ງຄຳຂໍ: ${created.titleLo}`,
        messageEn: `${req.dbUser!.displayName} submitted: ${created.titleEn}`,
        targetRoute: 'workflows',
        entityType: 'workflow_requests',
        entityId: created.id,
        actorUserId: req.dbUser!.id,
      });

      return res.status(201).json(created);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to create workflow request');
    }
  });

  app.post('/api/workflows/:id/transition', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    const parsed = workflowTransitionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid workflow transition payload' });
    }
    try {
      const existing = await getWorkflowRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Workflow request not found' });

      const scopeAndAuth = canActOnWorkflowRecord(
        req.dbUser!,
        existing,
        parsed.data.action as WorkflowAction,
      );
      if (!scopeAndAuth.allowed) {
        return res.status(403).json({
          code: scopeAndAuth.code,
          error: scopeAndAuth.reason,
        });
      }

      const check = validateServerWorkflowAction({
        role: req.dbUser!.roleCode,
        actorUserId: req.dbUser!.id,
        requesterUserId: existing.requesterUserId,
        currentStatus: existing.status as WorkflowStatus,
        action: parsed.data.action as WorkflowAction,
        reason: parsed.data.reason,
        mfaVerified: req.dbUser!.mfaVerified,
      });

      if (!check.allowed || !check.nextStatus) {
        return res.status(403).json({
          code: check.code,
          error: check.messageEn,
          errorLo: check.messageLo,
        });
      }

      const updated = await updateWorkflowRequestStatus(
        req.params.id,
        req.dbUser!,
        existing.status,
        check.nextStatus,
        parsed.data.action,
        parsed.data.reason,
        existing.version,
      );

      if (updated && existing.requesterUserId) {
        await createNotification({
          organizationId: updated.organizationId,
          officeId: updated.officeId,
          departmentId: updated.departmentId,
          recipientUserId: existing.requesterUserId,
          category: 'WORKFLOW',
          severity: check.nextStatus === 'REJECTED' ? 'WARNING' : 'INFO',
          titleLo: `ຄຳຂໍ ${updated.requestCode} → ${check.nextStatus}`,
          titleEn: `Request ${updated.requestCode} → ${check.nextStatus}`,
          messageLo: `${req.dbUser!.displayName} ໄດ້ດຳເນີນການ ${parsed.data.action} ຕໍ່ຄຳຂໍຂອງທ່ານ.`,
          messageEn: `${req.dbUser!.displayName} performed ${parsed.data.action} on your request.`,
          targetRoute: 'workflows',
          entityType: 'workflow_requests',
          entityId: updated.id,
          actorUserId: req.dbUser!.id,
        }).catch(() => undefined);
      }

      return res.json(updated);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to transition workflow request');
    }
  });

  app.delete(
    '/api/workflows/:id',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'DEPT_MANAGER', 'HR_MANAGER', 'FINANCE_MANAGER']),
    async (req: AuthRequest, res) => {
      try {
        const existing = await getWorkflowRequestById(req.params.id);
        if (!existing) return res.status(404).json({ error: 'Workflow request not found' });
        const access = canReadWorkflowRecord(req.dbUser!, existing);
        if (!access.allowed) {
          return res.status(403).json({ code: access.code, error: access.reason });
        }
        const deleted = await deleteWorkflowRequest(req.params.id, req.dbUser!);
        if (!deleted) return res.status(404).json({ error: 'Workflow request not found' });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to delete workflow request');
      }
    },
  );

  // IAM Users & Role Management (Pre-Registration + Privilege Escalation Protected)
  app.get(
    '/api/users',
    requireAuth,
    requireRoles(USER_DIRECTORY_READ_ROLES, { allowAuditorRead: true }),
    async (_req: AuthRequest, res) => {
      try {
        res.json(await listUsers());
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to list users');
      }
    },
  );

  app.post(
    '/api/users',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN', 'HR_MANAGER']),
    requireStepUpMfa('pre-registering enterprise accounts'),
    async (req: AuthRequest, res) => {
      const parsed = userPreRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid user pre-registration payload', details: parsed.error.flatten() });
      }
      const authz = validateRoleChangeAuthorization({
        actorUserId: req.dbUser!.id,
        actorRole: req.dbUser!.roleCode,
        targetUserId: 'new-user',
        targetCurrentRole: 'EMPLOYEE',
        nextRole: parsed.data.roleCode,
      });
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      try {
        const created = await preRegisterAuthorizedUser(req.dbUser!, parsed.data);
        return res.status(201).json(created);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to pre-register user');
      }
    },
  );

  app.patch(
    '/api/users/:id/role',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN', 'HR_MANAGER']),
    requireStepUpMfa('changing user roles or account status'),
    async (req: AuthRequest, res) => {
      const parsed = userRoleUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid user role payload' });
      }
      try {
        const target = await getUserById(req.params.id);
        if (!target) return res.status(404).json({ error: 'User not found' });

        const authz = validateRoleChangeAuthorization({
          actorUserId: req.dbUser!.id,
          actorRole: req.dbUser!.roleCode,
          targetUserId: target.id,
          targetCurrentRole: target.roleCode as RoleCode,
          nextRole: parsed.data.roleCode,
        });
        if (!authz.allowed) {
          return res.status(403).json({ code: authz.code, error: authz.reason });
        }

        const updated = await updateUserRoleAndScope(req.params.id, req.dbUser!, parsed.data);
        if (!updated) return res.status(404).json({ error: 'User not found' });
        if (parsed.data.status === 'INACTIVE' && target.uid && !target.uid.startsWith('pending:')) {
          await revokeFirebaseRefreshTokensIfAvailable(target.uid);
        }
        return res.json(updated);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to update user role');
      }
    },
  );

  app.post(
    '/api/users/:id/mfa-reset',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN']),
    requireStepUpMfa('resetting user MFA'),
    async (req: AuthRequest, res) => {
      const parsed = adminMfaResetSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Please provide a valid MFA reset reason.' });
      }
      try {
        const result = await adminResetUserMfa(req.params.id, req.dbUser!, {
          reason: parsed.data.reason,
          correlationId: req.correlationId,
          ipAddress: req.ip || 'unknown',
        });
        if (!result) return res.status(404).json({ error: 'User not found' });
        if (result.targetUid && !result.targetUid.startsWith('pending:')) {
          await revokeFirebaseRefreshTokensIfAvailable(result.targetUid);
        }
        return res.json(result);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to reset user MFA');
      }
    },
  );

  app.post(
    '/api/users/:id/revoke-sessions',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN']),
    requireStepUpMfa('revoking user sessions'),
    async (req: AuthRequest, res) => {
      try {
        const target = await getUserById(req.params.id);
        if (!target) return res.status(404).json({ error: 'User not found' });
        const dbRes = await revokeAllUserSessions(target.id, req.dbUser!, 'ADMIN_FORCE_LOGOUT', req.correlationId);
        let upstreamRevoked = false;
        if (target.uid && !target.uid.startsWith('pending:')) {
          const up = await revokeFirebaseRefreshTokensIfAvailable(target.uid);
          upstreamRevoked = up.upstreamRevoked;
        }
        return res.json({ ...dbRes, upstreamFirebaseRevoked: upstreamRevoked });
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to revoke user sessions');
      }
    },
  );

  // --- Phase 2 Module 1: Official Correspondence (Incoming / Outgoing Letters) ---
  app.get('/api/correspondence', requireAuth, async (req: AuthRequest, res) => {
    try {
      const all = await listCorrespondence();
      const actor = req.dbUser!;
      res.json(all.filter((rec) => canReadCorrespondenceRecord(actor, rec).allowed));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list correspondence records');
    }
  });

  app.post('/api/correspondence', requireAuth, async (req: AuthRequest, res) => {
    const parsed = correspondenceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid correspondence payload', details: parsed.error.flatten() });
    }
    const authz = canMutateCorrespondenceRecord(req.dbUser!, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
    });
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    try {
      const created = await createCorrespondence(req.dbUser!, {
        ...parsed.data,
        dueDate: parsed.data.dueDate ?? null,
      });

      await notifyScopedUsers({
        organizationId: created.organizationId,
        officeId: created.officeId,
        departmentId: created.departmentId,
        category: 'CORRESPONDENCE',
        severity: created.priority === 'URGENT' ? 'URGENT' : 'INFO',
        titleLo: `ໜັງສື ${created.documentNo} (${created.direction})`,
        titleEn: `${created.direction} Correspondence ${created.documentNo}`,
        messageLo: `${created.subjectLo} — ${created.senderOrg} → ${created.recipientOrg}`,
        messageEn: `${created.subjectEn} — ${created.senderOrg} → ${created.recipientOrg}`,
        targetRoute: 'correspondence',
        entityType: 'correspondence_records',
        entityId: created.id,
        actorUserId: req.dbUser!.id,
      });

      return res.status(201).json(created);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to register correspondence');
    }
  });

  app.patch('/api/correspondence/:id/status', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    const parsed = correspondenceStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid correspondence status payload' });
    }
    try {
      const existing = await getCorrespondenceById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Correspondence record not found' });
      const authz = canMutateCorrespondenceRecord(req.dbUser!, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const updated = await updateCorrespondenceStatus(req.params.id, req.dbUser!, parsed.data.status);
      return res.json(updated);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to update correspondence status');
    }
  });

  app.delete('/api/correspondence/:id', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const existing = await getCorrespondenceById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Correspondence record not found' });
      const authz = canMutateCorrespondenceRecord(req.dbUser!, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const deleted = await deleteCorrespondence(req.params.id, req.dbUser!);
      if (!deleted) return res.status(404).json({ error: 'Correspondence record not found' });
      return res.json({ deleted: true, id: deleted.id });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to delete correspondence record');
    }
  });

  // --- Phase 2 Module 2: Secure Enterprise Document Vault (V2.2 Binary Upload, Versioning, Signed Downloads & Quarantine) ---

  app.get('/api/vault-documents/status', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await checkVaultInfrastructureLive());
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to inspect vault infrastructure');
    }
  });

  app.get('/api/vault-documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const all = await listVaultDocuments();
      const actor = req.dbUser!;
      res.json(all.filter((doc) => canReadVaultDocument(actor, doc).allowed));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list vault documents');
    }
  });

  // Real multipart/form-data binary file upload with V3.0 full malware scanning pipeline & private GCS encrypted storage
  app.post('/api/vault-documents/upload', requireAuth, (req: AuthRequest, res: Response) => {
    vaultUploadMiddleware.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        const isLimit = uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE';
        return res.status(400).json({
          code: isLimit ? 'FILE_TOO_LARGE' : 'UPLOAD_PARSE_ERROR',
          error: isLimit
            ? `File exceeds maximum allowed vault upload size (${Math.round(DEFAULT_VAULT_MAX_FILE_BYTES / (1024 * 1024))} MB).`
            : 'Invalid multipart upload request.',
        });
      }
      if (!req.file) {
        return res.status(400).json({ code: 'MISSING_FILE', error: 'A binary document file is required.' });
      }
      const parsed = vaultUploadMetaSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid vault document metadata', details: parsed.error.flatten() });
      }

      const actor = req.dbUser!;
      const authz = canMutateVaultDocument(actor, {
        departmentId: parsed.data.departmentId,
        officeId: parsed.data.officeId,
        classification: parsed.data.classification,
      });
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }

      const scan = await scanUploadedBuffer({
        fileName: req.file.originalname,
        claimedMimeType: req.file.mimetype,
        buffer: req.file.buffer,
      });

      if (!scan.allowedToStore || scan.scanStatus === 'INFECTED') {
        await writeSecurityEvent({
          organizationId: actor.organizationId,
          officeId: parsed.data.officeId,
          departmentId: parsed.data.departmentId,
          actorUserId: actor.id,
          actorEmail: actor.email,
          eventType: scan.scanStatus === 'INFECTED' ? 'VAULT_MALWARE_BLOCKED' : 'VAULT_UNSAFE_UPLOAD_BLOCKED',
          severity: 'HIGH',
          correlationId: req.correlationId,
          ipAddress: req.ip || 'unknown',
          detailsJson: {
            code: scan.code,
            fileName: scan.sanitizedFileName,
            fileSizeBytes: scan.fileSizeBytes,
            scanStatus: scan.scanStatus,
            scannerEngine: scan.scannerEngine,
            scanNotes: scan.scanNotes,
          },
        });
        return res.status(400).json({
          code: scan.code,
          error: scan.reason,
          scanStatus: scan.scanStatus,
          scannerEngine: scan.scannerEngine,
        });
      }

      try {
        const docId = crypto.randomUUID();
        const stored = await storeEncryptedPrivateBlob({
          organizationId: actor.organizationId,
          documentId: docId,
          versionNumber: 1,
          buffer: req.file.buffer,
          contentType: scan.detectedMimeType,
        });

        const created = await createVaultDocumentWithBinary(actor, {
          id: docId,
          officeId: parsed.data.officeId,
          departmentId: parsed.data.departmentId,
          titleLo: parsed.data.titleLo,
          titleEn: parsed.data.titleEn,
          category: parsed.data.category,
          classification: parsed.data.classification,
          fileName: scan.sanitizedFileName,
          detectedMimeType: scan.detectedMimeType,
          claimedMimeType: req.file.mimetype || '',
          fileSizeBytes: scan.fileSizeBytes,
          sha256Checksum: scan.sha256Checksum,
          storageProvider: stored.storageProvider,
          storageObjectKey: stored.storageObjectKey,
          storageGeneration: stored.storageGeneration,
          scanStatus: scan.scanStatus,
          scannerEngine: scan.scannerEngine,
          scannedAt: scan.scannedAt,
          scannerEvidenceJson: scan.scannerEvidenceJson,
          scanNotes: scan.scanNotes,
          description: parsed.data.description,
          retentionUntil: parsed.data.retentionUntil,
          ipAddress: req.ip || 'unknown',
          correlationId: req.correlationId || '',
        });

        return res.status(201).json(created);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to store encrypted vault file');
      }
    });
  });

  // Upload a new encrypted binary version for an existing vault document
  app.post(
    '/api/vault-documents/:id/versions',
    requireAuth,
    validateUuidParam('id'),
    (req: AuthRequest, res: Response) => {
      vaultUploadMiddleware.single('file')(req, res, async (uploadErr: unknown) => {
        if (uploadErr || !req.file) {
          return res.status(400).json({
            code: 'UPLOAD_ERROR',
            error: 'A valid file within the size limit is required to upload a new version.',
          });
        }
        try {
          const existing = await getVaultDocumentById(req.params.id);
          if (!existing) return res.status(404).json({ error: 'Vault document not found' });
          const actor = req.dbUser!;
          const authz = canMutateVaultDocument(actor, existing);
          if (!authz.allowed) {
            return res.status(403).json({ code: authz.code, error: authz.reason });
          }

          const scan = await scanUploadedBuffer({
            fileName: req.file.originalname,
            claimedMimeType: req.file.mimetype,
            buffer: req.file.buffer,
          });
          if (!scan.allowedToStore || scan.scanStatus === 'INFECTED') {
            return res.status(400).json({ code: scan.code, error: scan.reason, scanStatus: scan.scanStatus });
          }

          const nextVersionNum = (existing.currentVersionNumber ?? 1) + 1;
          const stored = await storeEncryptedPrivateBlob({
            organizationId: actor.organizationId,
            documentId: existing.id,
            versionNumber: nextVersionNum,
            buffer: req.file.buffer,
            contentType: scan.detectedMimeType,
          });

          const updated = await addVaultDocumentVersion(existing.id, actor, {
            fileName: scan.sanitizedFileName,
            detectedMimeType: scan.detectedMimeType,
            claimedMimeType: req.file.mimetype || '',
            fileSizeBytes: scan.fileSizeBytes,
            sha256Checksum: scan.sha256Checksum,
            storageProvider: stored.storageProvider,
            storageObjectKey: stored.storageObjectKey,
            storageGeneration: stored.storageGeneration,
            scanStatus: scan.scanStatus,
            scannerEngine: scan.scannerEngine,
            scannedAt: scan.scannedAt,
            scannerEvidenceJson: scan.scannerEvidenceJson,
            scanNotes: scan.scanNotes,
            ipAddress: req.ip || 'unknown',
            correlationId: req.correlationId || '',
          });
          return res.status(201).json(updated);
        } catch (error: unknown) {
          return sendSafeServerError(res, error, 'Failed to upload new document version');
        }
      });
    },
  );

  app.get('/api/vault-documents/:id/versions', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Vault document not found' });
      const access = canReadVaultDocument(req.dbUser!, existing);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await listVaultDocumentVersions(existing.id));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list document versions');
    }
  });

  app.get('/api/vault-documents/:id/access-logs', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Vault document not found' });
      const access = canReadVaultDocument(req.dbUser!, existing);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await listVaultDocumentAccessLogs(existing.id));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load document access history');
    }
  });

  // Issue a short-lived (60s) signed authorized download/preview token (strict version + CLEAN scan enforcement)
  app.post(
    '/api/vault-documents/:id/download-token',
    requireAuth,
    validateUuidParam('id'),
    async (req: AuthRequest, res) => {
      const parsed = vaultDownloadTokenSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid download token request' });
      }
      try {
        const actor = req.dbUser!;
        const existing = await getVaultDocumentById(req.params.id);
        if (!existing) return res.status(404).json({ error: 'Vault document not found' });

        const access = canReadVaultDocument(actor, existing);
        if (!access.allowed) {
          await recordVaultAccessLog({
            organizationId: existing.organizationId,
            officeId: existing.officeId,
            departmentId: existing.departmentId,
            documentId: existing.id,
            versionNumber: existing.currentVersionNumber,
            actorUserId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.roleCode,
            action: 'DOWNLOAD_DENIED',
            ipAddress: req.ip || 'unknown',
            correlationId: req.correlationId || '',
          });
          return res.status(403).json({ code: access.code, error: access.reason });
        }

        const targetVersionNumber = parsed.data.versionNumber ?? existing.currentVersionNumber ?? 1;
        const versionRow = await getVaultDocumentVersion(existing.id, targetVersionNumber);
        if (!versionRow || !versionRow.storageObjectKey) {
          return res.status(404).json({
            code: 'VAULT_VERSION_NOT_FOUND',
            error: `Requested version v${targetVersionNumber} binary does not exist.`,
          });
        }

        if (existing.status === 'QUARANTINED' || !isScanStatusDownloadable(versionRow.scanStatus)) {
          return res.status(403).json({
            code: 'VAULT_SCAN_NOT_CLEAN',
            error: `Download blocked: file scan status is "${versionRow.scanStatus}". Only files verified CLEAN by an active malware scanner may be downloaded.`,
            scanStatus: versionRow.scanStatus,
          });
        }

        if (existing.classification === 'RESTRICTED' && (!actor.mfaVerified || !actor.stepUpVerified)) {
          return res.status(403).json({
            code: 'DENY_STEP_UP_MFA_REQUIRED',
            error: 'Downloading RESTRICTED vault documents requires recent (15-minute) session-bound MFA verification.',
          });
        }

        const signed = createSignedDownloadToken({
          docId: existing.id,
          versionNumber: targetVersionNumber,
          userId: actor.id,
          sessionId: actor.sessionId,
          disposition: parsed.data.disposition,
        });

        return res.json({
          token: signed.token,
          downloadUrl: `/api/vault-documents/download/${encodeURIComponent(signed.token)}`,
          expiresAt: signed.expiresAt,
          versionNumber: targetVersionNumber,
        });
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to issue signed download token');
      }
    },
  );

  // Authorized decrypted binary download / safe inline preview via short-lived HMAC token (V3.0 Full Revalidation!)
  app.get('/api/vault-documents/download/:token', async (req: AuthRequest, res) => {
    try {
      const check = verifySignedDownloadToken(req.params.token);
      if (!check.valid || !check.payload) {
        return res.status(check.code === 'DOWNLOAD_TOKEN_EXPIRED' ? 401 : 403).json({
          code: check.code || 'INVALID_DOWNLOAD_TOKEN',
          error: 'Download link is invalid or has expired. Request a new authorized download.',
        });
      }

      const { docId, versionNumber, userId, sessionId, disposition } = check.payload;
      const session = await getSessionById(sessionId);
      if (!session) {
        return res.status(401).json({ code: 'SESSION_REVOKED', error: 'Bound session is no longer active.' });
      }
      const sessionCheck = evaluateSessionValidity({
        session,
        expectedUserId: userId,
        expectedFirebaseUid: session.firebaseUid,
      });
      if (!sessionCheck.valid) {
        return res.status(401).json({ code: sessionCheck.code, error: sessionCheck.reason });
      }

      const [doc, user, ver] = await Promise.all([
        getVaultDocumentById(docId),
        getUserById(userId),
        getVaultDocumentVersion(docId, versionNumber),
      ]);
      if (!doc || !user || user.status !== 'ACTIVE') {
        return res.status(404).json({ error: 'Document or authorized account not found.' });
      }

      // Live revalidation immediately before streaming (Section 06)
      if (user.organizationId !== doc.organizationId) {
        return res.status(403).json({ code: 'DENY_ORG_MISMATCH', error: 'Cross-organization download blocked.' });
      }

      const mfaEval = isMfaSessionActive({
        mfaEnabled: Boolean(user.mfaEnabled),
        sessionStatus: session.status,
        sessionRevokedAt: session.revokedAt,
        sessionMfaVerifiedAt: session.mfaVerifiedAt,
        sessionStepUpVerifiedAt: session.stepUpVerifiedAt,
      });

      const liveAccess = canReadVaultDocument(
        {
          id: user.id,
          email: user.email,
          roleCode: user.roleCode as RoleCode,
          officeId: user.officeId,
          departmentId: user.departmentId,
          mfaVerified: mfaEval.verified,
        },
        doc,
      );
      if (!liveAccess.allowed) {
        await recordVaultAccessLog({
          organizationId: doc.organizationId,
          officeId: doc.officeId,
          departmentId: doc.departmentId,
          documentId: doc.id,
          versionNumber,
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.roleCode,
          action: 'DOWNLOAD_DENIED',
          ipAddress: req.ip || 'unknown',
          correlationId: req.correlationId || '',
        });
        return res.status(403).json({ code: liveAccess.code, error: liveAccess.reason });
      }

      // Strictly require exact requested version row — never substitute current version
      if (!ver || !ver.storageObjectKey) {
        return res.status(404).json({
          code: 'VAULT_VERSION_NOT_FOUND',
          error: `Requested version v${versionNumber} binary was not found.`,
        });
      }

      if (doc.status === 'QUARANTINED' || !isScanStatusDownloadable(ver.scanStatus)) {
        return res.status(403).json({
          code: 'VAULT_SCAN_NOT_CLEAN',
          error: `Download blocked: file scan status is "${ver.scanStatus}".`,
        });
      }

      if (doc.classification === 'RESTRICTED') {
        if (!mfaEval.verified || !mfaEval.stepUpVerified) {
          return res.status(403).json({
            code: 'DENY_STEP_UP_MFA_REQUIRED',
            error: 'Active session-bound Step-Up MFA verification is required immediately before downloading RESTRICTED documents.',
          });
        }
      }

      const decryptedBytes = await readEncryptedPrivateBlob(ver.storageObjectKey, {
        storageProvider: ver.storageProvider,
        expectedSha256: ver.sha256Checksum || undefined,
      });

      const fileName = ver.fileName || doc.fileName;
      const mimeType = ver.detectedMimeType || doc.mimeType || 'application/octet-stream';

      await recordVaultAccessLog({
        organizationId: doc.organizationId,
        officeId: doc.officeId,
        departmentId: doc.departmentId,
        documentId: doc.id,
        versionNumber,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.roleCode,
        action: disposition === 'inline' ? 'PREVIEW' : 'DOWNLOAD',
        ipAddress: req.ip || 'unknown',
        correlationId: req.correlationId || '',
      });

      const safeFileName = fileName.replace(/["\\\r\n]/g, '_');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      return res.send(decryptedBytes);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to stream authorized document');
    }
  });

  app.post(
    '/api/vault-documents/:id/quarantine',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'FINANCE_MANAGER', 'DEPT_MANAGER']),
    async (req: AuthRequest, res) => {
      const parsed = vaultQuarantineSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid quarantine payload' });
      }
      try {
        const existing = await getVaultDocumentById(req.params.id);
        if (!existing) return res.status(404).json({ error: 'Vault document not found' });
        const authz = canMutateVaultDocument(req.dbUser!, existing);
        if (!authz.allowed) {
          return res.status(403).json({ code: authz.code, error: authz.reason });
        }
        const updated = await quarantineOrReleaseVaultDocument(existing.id, req.dbUser!, {
          quarantine: parsed.data.quarantine,
          reason: parsed.data.reason,
          ipAddress: req.ip || 'unknown',
          correlationId: req.correlationId || '',
        });
        return res.json(updated);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to update quarantine status');
      }
    },
  );

  // Legacy metadata-only creation endpoint preserved for backward compatibility
  app.post('/api/vault-documents', requireAuth, async (req: AuthRequest, res) => {
    const parsed = vaultDocCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid vault document payload', details: parsed.error.flatten() });
    }
    const authz = canMutateVaultDocument(req.dbUser!, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
      classification: parsed.data.classification,
    });
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    try {
      const created = await createVaultDocument(req.dbUser!, {
        ...parsed.data,
        retentionUntil: parsed.data.retentionUntil ?? null,
      });
      return res.status(201).json(created);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to store vault document');
    }
  });

  app.patch('/api/vault-documents/:id', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    const parsed = vaultDocUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid vault document update payload' });
    }
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Vault document not found' });

      if (parsed.data.classification && parsed.data.classification !== existing.classification) {
        const classAuth = canChangeDocumentClassification(req.dbUser!, existing, parsed.data.classification);
        if (!classAuth.allowed) {
          return res.status(403).json({ code: classAuth.code, error: classAuth.reason });
        }
      } else {
        const authz = canMutateVaultDocument(req.dbUser!, existing);
        if (!authz.allowed) {
          return res.status(403).json({ code: authz.code, error: authz.reason });
        }
      }

      const updated = await updateVaultDocument(req.params.id, req.dbUser!, parsed.data, {
        ipAddress: req.ip || 'unknown',
        correlationId: req.correlationId || '',
      });
      return res.json(updated);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to update vault document');
    }
  });

  app.delete('/api/vault-documents/:id', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Vault document not found' });
      const authz = canMutateVaultDocument(req.dbUser!, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const deleted = await deleteVaultDocument(req.params.id, req.dbUser!);
      if (!deleted) return res.status(404).json({ error: 'Vault document not found' });
      return res.json({ deleted: true, id: deleted.id });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to delete vault document');
    }
  });

  // --- Phase 2 Module 3: Meeting Management ---
  app.get('/api/meetings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const all = await listMeetings();
      const actor = req.dbUser!;
      res.json(all.filter((m) => canReadMeetingRecord(actor, m).allowed));
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to list meetings');
    }
  });

  app.post('/api/meetings', requireAuth, async (req: AuthRequest, res) => {
    const parsed = meetingCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid meeting payload', details: parsed.error.flatten() });
    }
    const authz = canMutateMeetingRecord(req.dbUser!, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
    });
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    try {
      const created = await createMeeting(req.dbUser!, parsed.data);

      await notifyScopedUsers({
        organizationId: created.organizationId,
        officeId: created.officeId,
        departmentId: created.departmentId,
        category: 'MEETING',
        severity: 'INFO',
        titleLo: `ນັດໝາຍກອງປະຊຸມ ${created.meetingCode}`,
        titleEn: `Meeting Scheduled ${created.meetingCode}`,
        messageLo: `${created.titleLo} — ${created.scheduledStart} (${created.location})`,
        messageEn: `${created.titleEn} — ${created.scheduledStart} (${created.location})`,
        targetRoute: 'meetings',
        entityType: 'meetings',
        entityId: created.id,
        actorUserId: req.dbUser!.id,
      });

      return res.status(201).json(created);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to schedule meeting');
    }
  });

  app.patch('/api/meetings/:id', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    const parsed = meetingUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid meeting update payload' });
    }
    try {
      const existing = await getMeetingById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Meeting not found' });
      const authz = canMutateMeetingRecord(req.dbUser!, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const updated = await updateMeeting(req.params.id, req.dbUser!, parsed.data);
      return res.json(updated);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to update meeting');
    }
  });

  app.delete('/api/meetings/:id', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const existing = await getMeetingById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Meeting not found' });
      const authz = canMutateMeetingRecord(req.dbUser!, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const deleted = await deleteMeeting(req.params.id, req.dbUser!);
      if (!deleted) return res.status(404).json({ error: 'Meeting not found' });
      return res.json({ deleted: true, id: deleted.id });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to delete meeting');
    }
  });

  // --- Phase 2 Module 4: Enterprise Notification Center (Strict Ownership Enforced) ---
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await listNotificationsForUser(req.dbUser!.id, 100);
      res.json(list);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load notifications');
    }
  });

  app.post(
    '/api/notifications',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'HR_MANAGER', 'FINANCE_MANAGER', 'DEPT_MANAGER']),
    async (req: AuthRequest, res) => {
      const parsed = notificationCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid notification payload', details: parsed.error.flatten() });
      }
      try {
        const count = await notifyScopedUsers({
          organizationId: req.dbUser!.organizationId,
          officeId: parsed.data.officeId ?? req.dbUser!.officeId,
          departmentId: parsed.data.departmentId ?? null,
          category: parsed.data.category,
          severity: parsed.data.severity,
          titleLo: parsed.data.titleLo,
          titleEn: parsed.data.titleEn,
          messageLo: parsed.data.messageLo,
          messageEn: parsed.data.messageEn,
          targetRoute: parsed.data.targetRoute,
          actorUserId: req.dbUser!.id,
        });
        return res.status(201).json({ sentCount: count });
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to send notification');
      }
    },
  );

  app.patch('/api/notifications/:id/read', requireAuth, validateUuidParam('id'), async (req: AuthRequest, res) => {
    try {
      const result = await markNotificationRead(req.params.id, req.dbUser!.id);
      if (!result.found) return res.status(404).json({ error: 'Notification not found' });
      if (result.forbidden) {
        return res.status(403).json({
          code: 'DENY_OWNERSHIP_MISMATCH',
          error: 'Forbidden: you may only acknowledge your own notifications.',
        });
      }
      return res.json(result.row);
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to mark notification read');
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updatedCount = await markAllNotificationsRead(req.dbUser!.id);
      return res.json({ updatedCount });
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to mark notifications read');
    }
  });

  // Immutable Audit Logs & Hash-Chain Integrity Verifier (Read-Only, Restricted Roles)
  app.get(
    '/api/audit-logs',
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (req: AuthRequest, res) => {
      try {
        const limit = Number(req.query.limit ?? 200);
        const pickQuery = (val: unknown) => (typeof val === 'string' ? val.trim() : undefined);
        res.json(
          await listAuditLogs({
            limit: Number.isFinite(limit) ? limit : 200,
            module: pickQuery(req.query.module),
            action: pickQuery(req.query.action),
            actorRole: pickQuery(req.query.actorRole),
            dateFrom: pickQuery(req.query.dateFrom),
            dateTo: pickQuery(req.query.dateTo),
            q: pickQuery(req.query.q),
          }),
        );
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to load audit logs');
      }
    },
  );

  app.get(
    '/api/audit-logs/verify',
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (_req: AuthRequest, res) => {
      try {
        res.json(await verifyAuditChainInDb());
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to verify audit hash chain');
      }
    },
  );

  // V3.0 Signed Audit Integrity Checkpoints
  app.get(
    '/api/audit-logs/checkpoints',
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (_req: AuthRequest, res) => {
      try {
        res.json(await listAuditIntegrityCheckpoints(25));
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to list audit integrity checkpoints');
      }
    },
  );

  app.post(
    '/api/audit-logs/checkpoints',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN', 'FINANCE_MANAGER']),
    requireStepUpMfa('capturing a signed audit integrity checkpoint'),
    async (req: AuthRequest, res) => {
      try {
        const ref = typeof req.body?.backupVerificationRef === 'string' ? req.body.backupVerificationRef.trim() : '';
        const result = await createAuditIntegrityCheckpoint(req.dbUser!, ref);
        return res.status(201).json(result);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to create audit integrity checkpoint');
      }
    },
  );

  // Configurable Organization Settings (Language, Timezone, Currency, Tax & Payroll)
  app.get('/api/settings', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await getPrimaryOrganization());
    } catch (error: unknown) {
      return sendSafeServerError(res, error, 'Failed to load settings');
    }
  });

  app.put(
    '/api/settings',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN', 'FINANCE_MANAGER']),
    requireStepUpMfa('modifying enterprise tax and system settings'),
    async (req: AuthRequest, res) => {
      const parsed = orgSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid organization settings', details: parsed.error.flatten() });
      }
      try {
        const updated = await updateOrganizationSettings(req.dbUser!, parsed.data);
        return res.json(updated);
      } catch (error: unknown) {
        return sendSafeServerError(res, error, 'Failed to update settings');
      }
    },
  );

  // Server-Side Gemini AI Workforce Analytics (DLP-Safe Aggregated Context)
  const aiWorkforceRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });
  const safeAiContextSchema = z.object({
    targetHeadcount: z.number().int().min(1).max(10000),
    totalEmployees: z.number().int().min(0).max(10000),
    activeEmployees: z.number().int().min(0).max(10000),
    fillRatePercent: z.number().min(0).max(1000),
    avgCompletenessPercent: z.number().min(0).max(100),
    completeProfilesCount: z.number().int().min(0),
    needsUpdateCount: z.number().int().min(0),
    avgTenureYears: z.number().min(0).max(80),
    eligibleAnnualLeaveCount: z.number().int().min(0),
    departments: z.array(
      z.object({
        code: z.string().max(40),
        nameLo: z.string().max(120),
        nameEn: z.string().max(120),
        actual: z.number().int().min(0),
        target: z.number().int().min(0),
        gap: z.number().int().min(0),
        fillPercent: z.number().min(0).max(1000),
      }),
    ).max(30),
    offices: z.array(
      z.object({
        code: z.string().max(40),
        nameLo: z.string().max(120),
        nameEn: z.string().max(120),
        count: z.number().int().min(0),
        percentage: z.number().min(0).max(100),
      }),
    ).max(20),
    employmentTypes: z.array(
      z.object({
        type: z.string().max(30),
        count: z.number().int().min(0),
        percentage: z.number().min(0).max(100),
      }),
    ).max(10),
    tenureBands: z.array(
      z.object({
        band: z.string().max(40),
        count: z.number().int().min(0),
        percentage: z.number().min(0).max(100),
      }),
    ).max(10),
    dataQualityGaps: z.object({
      missingEmail: z.number().int().min(0),
      missingPhone: z.number().int().min(0),
      missingPhoto: z.number().int().min(0),
      missingManager: z.number().int().min(0),
      missingHireDate: z.number().int().min(0),
    }),
    topPositions: z.array(
      z.object({
        positionLo: z.string().max(120),
        positionEn: z.string().max(120),
        count: z.number().int().min(0),
      }),
    ).max(20),
  });

  const requireAuthUnlessNonProdPreview = (
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) => {
    const hasAuthHeader = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
    if (isProd || hasAuthHeader) {
      return requireAuth(req, res, next);
    }
    return next();
  };

  async function resolveEmployeeAiContext(req: AuthRequest): Promise<SafeAiWorkforceContext> {
    if (req.dbUser) {
      const [org, emps, offs, depts] = await Promise.all([
        getPrimaryOrganization(),
        listEmployees(),
        listOffices(),
        listDepartments(),
      ]);
      const scopedEmps = emps.filter((emp) => canReadEmployeeRecord(req.dbUser!, emp));
      const summary = computeEmployeeIntelligence(
        scopedEmps as unknown as import('./src/phase1/types.ts').EmployeeRecord[],
        offs as unknown as import('./src/phase1/types.ts').OfficeRecord[],
        depts as unknown as import('./src/phase1/types.ts').DepartmentRecord[],
        org.targetHeadcount ?? 103,
      );
      return buildSafeAiWorkforceContext(
        summary,
        scopedEmps as unknown as import('./src/phase1/types.ts').EmployeeRecord[],
        offs as unknown as import('./src/phase1/types.ts').OfficeRecord[],
      );
    }
    const parsedCtx = safeAiContextSchema.safeParse(req.body?.previewContext);
    if (!parsedCtx.success) {
      throw new GeminiEmployeeAiError('Valid workforce analytics context is required.', 400);
    }
    return parsedCtx.data;
  }

  app.post('/api/ai/employees/analyze', requireAuthUnlessNonProdPreview, async (req: AuthRequest, res) => {
    const rateKey = req.dbUser?.id || req.ip || 'preview';
    if (!aiWorkforceRateLimiter.consume(rateKey).allowed) {
      return res.status(429).json({ error: 'Too many AI analysis requests. Please wait a moment.' });
    }
    try {
      const lang = req.body?.lang === 'en' ? 'en' : 'lo';
      const context = await resolveEmployeeAiContext(req);
      const result = await generateEmployeeAiBriefing(context, lang);
      return res.json(result);
    } catch (error: unknown) {
      if (error instanceof GeminiEmployeeAiError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      return sendSafeServerError(res, error, 'Failed to generate AI employee analysis');
    }
  });

  app.post('/api/ai/employees/ask', requireAuthUnlessNonProdPreview, async (req: AuthRequest, res) => {
    const rateKey = req.dbUser?.id || req.ip || 'preview';
    if (!aiWorkforceRateLimiter.consume(rateKey).allowed) {
      return res.status(429).json({ error: 'Too many AI queries. Please wait a moment.' });
    }
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 2 || question.length > 500) {
      return res.status(400).json({ error: 'Question must be between 2 and 500 characters.' });
    }
    try {
      const lang = req.body?.lang === 'en' ? 'en' : 'lo';
      const context = await resolveEmployeeAiContext(req);
      const result = await answerEmployeeAiQuestion(context, question, lang);
      return res.json(result);
    } catch (error: unknown) {
      if (error instanceof GeminiEmployeeAiError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      return sendSafeServerError(res, error, 'Failed to answer AI workforce question');
    }
  });

  // Phase 3 HRM, Attendance, ZKTeco K50, Leave, Overtime, Payroll, Talent, Welfare & 14 Reports
  app.use('/api/hrm', hrmRouter);

  // Phase 4 Enterprise ERP (Accounting, Treasury, Budget, CRM, Sales, AR, AP, Procurement, Inventory, 19 Reports)
  app.use('/api/erp', erpRouter);

  // Explicit 404 JSON fallback for unknown /api/* paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ code: 'API_NOT_FOUND', error: 'API endpoint not found' });
  });

  // Vite middleware in development/staging, static dist in production (works for both tsx server.ts and dist-server/server.mjs)
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const candidateDistPaths = [
      path.resolve(__dirname, 'dist'),
      path.resolve(__dirname, '../dist'),
      path.resolve(process.cwd(), 'dist'),
    ];
    const distPath = candidateDistPaths.find((candidate) => fs.existsSync(candidate)) ?? candidateDistPaths[0];
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`LHSE Smart E-Office V4.0 server listening on http://0.0.0.0:${port} (env=${startupSecurity.environment})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LHSE server:', err);
  process.exit(1);
});
