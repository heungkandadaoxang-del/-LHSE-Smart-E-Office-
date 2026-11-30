import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { AuthRequest, requireAuth, requireRoles } from './src/middleware/auth.ts';
import {
  createDepartment,
  createEmployee,
  createOffice,
  createWorkflowRequest,
  deleteDepartment,
  deleteEmployee,
  deleteOffice,
  deleteWorkflowRequest,
  getDashboardData,
  getEmployeeAssignments,
  getEmployeeById,
  getPrimaryOrganization,
  getUserById,
  getWorkflowRequestById,
  listApprovalActions,
  listAuditLogs,
  listDepartments,
  listEmployees,
  listOffices,
  listUsers,
  listWorkflowRequests,
  transferEmployee,
  updateDepartment,
  updateOffice,
  updateOrganizationSettings,
  updateUserRoleAndScope,
  updateWorkflowRequestStatus,
  verifyAuditChainInDb,
} from './src/db/repository.ts';
import {
  validateLakAmount,
  validateServerWorkflowAction,
  validateTransferInput,
} from './src/phase1/domainLogic.ts';
import {
  canActOnWorkflowRecord,
  canReadEmployeeRecord,
  canReadWorkflowRecord,
  isTrustedMutationOrigin,
  validateRoleChangeAuthorization,
} from './src/phase1/securityPolicy.ts';
import { ROLE_DEFINITIONS, RoleCode } from './src/phase0/policyEngine.ts';
import { WorkflowAction, WorkflowStatus } from './src/phase0/workflowEngine.ts';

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
  employeeCode: z.string().trim().min(3).max(30),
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

const userRoleUpdateSchema = z.object({
  roleCode: z.enum(VALID_ROLE_CODES),
  officeId: z.string().uuid().nullable(),
  departmentId: z.string().uuid().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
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

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Baseline security headers (avoid X-Frame-Options so iframe preview works; allow popups for Firebase Auth)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  // Same-origin CSRF protection for mutating API endpoints
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
      if (!isTrustedMutationOrigin(origin, host)) {
        return res.status(403).json({
          code: 'DENY_CSRF_ORIGIN',
          error: 'Cross-origin state-changing API requests are blocked.',
        });
      }
    }
    return next();
  });

  // Liveness endpoint (no DB exposure)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'lhse-smart-e-office', phase: 2 });
  });

  // Current authenticated profile
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const org = await getPrimaryOrganization();
      res.json({ user: req.dbUser, organization: org });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load profile';
      res.status(500).json({ error: msg });
    }
  });

  // Enterprise Dashboard summary (RBAC/ABAC scoped per caller)
  app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const data = await getDashboardData();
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
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load dashboard';
      res.status(500).json({ error: msg });
    }
  });

  // Offices Master Data CRUD
  app.get('/api/offices', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await listOffices());
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to list offices';
      res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to create office';
        return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to update office';
        return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to delete office';
        return res.status(500).json({ error: msg });
      }
    },
  );

  // Departments Master Data CRUD
  app.get('/api/departments', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await listDepartments());
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to list departments';
      res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to create department';
        return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to update department';
        return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to delete department';
        return res.status(500).json({ error: msg });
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
      const msg = error instanceof Error ? error.message : 'Failed to list employees';
      res.status(500).json({ error: msg });
    }
  });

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
      const msg = error instanceof Error ? error.message : 'Failed to load assignment history';
      return res.status(500).json({ error: msg });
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
        });
        return res.status(201).json(created);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to create employee';
        return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to record transfer';
        return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to delete employee';
        return res.status(500).json({ error: msg });
      }
    },
  );

  // Central Workflow Requests (IDOR / BOLA, Department/Office Scope & SoD Protected)
  app.get('/api/workflows', requireAuth, async (req: AuthRequest, res) => {
    try {
      const all = await listWorkflowRequests();
      const actor = req.dbUser!;
      const scoped = all.filter((wf) => canReadWorkflowRecord(actor, wf).allowed);
      res.json(scoped);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to list workflow requests';
      res.status(500).json({ error: msg });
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
      const msg = error instanceof Error ? error.message : 'Failed to load workflow timeline';
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/workflows', requireAuth, async (req: AuthRequest, res) => {
    if (req.dbUser!.roleCode === 'INTERNAL_AUDITOR') {
      return res.status(403).json({
        code: 'DENY_SOD_AUDITOR_READ_ONLY',
        error: 'Blocked by SOD-03: Internal Auditor cannot create operational workflow requests.',
      });
    }
    const parsed = workflowCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid workflow request', details: parsed.error.flatten() });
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
      return res.status(201).json(created);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to create workflow request';
      return res.status(500).json({ error: msg });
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
      );
      return res.json(updated);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to transition workflow request';
      return res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to delete workflow request';
        return res.status(500).json({ error: msg });
      }
    },
  );

  // IAM Users & Role Management (Privilege Escalation Protected)
  app.get(
    '/api/users',
    requireAuth,
    requireRoles(USER_DIRECTORY_READ_ROLES, { allowAuditorRead: true }),
    async (_req: AuthRequest, res) => {
      try {
        res.json(await listUsers());
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to list users';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/users/:id/role',
    requireAuth,
    validateUuidParam('id'),
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN', 'HR_MANAGER']),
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
        return res.json(updated);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to update user role';
        return res.status(500).json({ error: msg });
      }
    },
  );

  // Immutable Audit Logs & Hash-Chain Integrity Verifier (Read-Only, Restricted Roles)
  app.get(
    '/api/audit-logs',
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (req: AuthRequest, res) => {
      try {
        const limit = Number(req.query.limit ?? 100);
        res.json(await listAuditLogs(Number.isFinite(limit) ? limit : 100));
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to load audit logs';
        res.status(500).json({ error: msg });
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
        const msg = error instanceof Error ? error.message : 'Failed to verify audit hash chain';
        res.status(500).json({ error: msg });
      }
    },
  );

  // Configurable Organization Settings (Language, Timezone, Currency, Tax & Payroll)
  app.get('/api/settings', requireAuth, async (_req: AuthRequest, res) => {
    try {
      res.json(await getPrimaryOrganization());
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load settings';
      res.status(500).json({ error: msg });
    }
  });

  app.put(
    '/api/settings',
    requireAuth,
    requireRoles(['EXECUTIVE_MD', 'SUPER_ADMIN', 'FINANCE_MANAGER']),
    async (req: AuthRequest, res) => {
      const parsed = orgSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid organization settings', details: parsed.error.flatten() });
      }
      try {
        const updated = await updateOrganizationSettings(req.dbUser!, parsed.data);
        return res.json(updated);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to update settings';
        return res.status(500).json({ error: msg });
      }
    },
  );

  // Explicit 404 JSON fallback for unknown /api/* paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ code: 'API_NOT_FOUND', error: 'API endpoint not found' });
  });

  // Vite middleware in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`LHSE Smart E-Office server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LHSE server:', err);
  process.exit(1);
});
