import {
  ApprovalActionRecord,
  AuditChainVerificationResult,
  AuditLogRecord,
  DashboardPayload,
  DepartmentRecord,
  EmployeeAssignmentRecord,
  EmployeeRecord,
  OfficeRecord,
  OrganizationRecord,
  UserAccountRecord,
  WorkflowRequestRecord,
  WorkspaceMode,
} from '../phase1/types';
import { demoStore } from '../phase1/demoStore';
import { RoleCode } from '../phase0/policyEngine';
import { WorkflowAction } from '../phase0/workflowEngine';

export interface ApiClientContext {
  mode: WorkspaceMode;
  getToken: () => Promise<string | null>;
}

async function apiFetch<T>(
  ctx: ApiClientContext,
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await ctx.getToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in with Google.');
  }
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || `Request failed (${response.status})`);
  }
  return body as T;
}

export function createEnterpriseApi(ctx: ApiClientContext) {
  const isDemo = ctx.mode === 'demo';

  return {
    async getMe(): Promise<{ user: UserAccountRecord; organization: OrganizationRecord }> {
      if (isDemo) {
        return { user: demoStore.listUsers()[0], organization: demoStore.getSettings() };
      }
      return apiFetch(ctx, '/api/me');
    },

    async getDashboard(): Promise<DashboardPayload> {
      if (isDemo) return demoStore.getDashboard();
      return apiFetch(ctx, '/api/dashboard');
    },

    async listOffices(): Promise<OfficeRecord[]> {
      if (isDemo) return demoStore.listOffices();
      return apiFetch(ctx, '/api/offices');
    },

    async createOffice(data: {
      code: string;
      nameLo: string;
      nameEn: string;
      provinceLo: string;
      provinceEn: string;
      addressLo: string;
      addressEn: string;
      roleSummaryLo: string;
      roleSummaryEn: string;
    }): Promise<OfficeRecord> {
      if (isDemo) return demoStore.createOffice(data);
      return apiFetch(ctx, '/api/offices', { method: 'POST', body: JSON.stringify(data) });
    },

    async deleteOffice(id: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteOffice(id);
        return;
      }
      await apiFetch(ctx, `/api/offices/${id}`, { method: 'DELETE' });
    },

    async listDepartments(): Promise<DepartmentRecord[]> {
      if (isDemo) return demoStore.listDepartments();
      return apiFetch(ctx, '/api/departments');
    },

    async createDepartment(data: {
      code: string;
      nameLo: string;
      nameEn: string;
      focusLo: string;
      focusEn: string;
      headcountTarget: number;
      officeId?: string | null;
    }): Promise<DepartmentRecord> {
      if (isDemo) return demoStore.createDepartment(data);
      return apiFetch(ctx, '/api/departments', { method: 'POST', body: JSON.stringify(data) });
    },

    async deleteDepartment(id: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteDepartment(id);
        return;
      }
      await apiFetch(ctx, `/api/departments/${id}`, { method: 'DELETE' });
    },

    async listEmployees(): Promise<EmployeeRecord[]> {
      if (isDemo) return demoStore.listEmployees();
      return apiFetch(ctx, '/api/employees');
    },

    async getEmployeeAssignments(employeeId: string): Promise<EmployeeAssignmentRecord[]> {
      if (isDemo) return demoStore.getAssignments(employeeId);
      return apiFetch(ctx, `/api/employees/${employeeId}/assignments`);
    },

    async createEmployee(data: {
      employeeCode: string;
      fullNameLo: string;
      fullNameEn: string;
      email: string;
      phone: string;
      officeId: string;
      departmentId: string;
      positionLo: string;
      positionEn: string;
      employmentType: 'FULL_TIME' | 'CONTRACT' | 'PROBATION';
      reportingManagerId: string | null;
      hireDate: string;
    }): Promise<EmployeeRecord> {
      if (isDemo) return demoStore.createEmployee(data);
      return apiFetch(ctx, '/api/employees', { method: 'POST', body: JSON.stringify(data) });
    },

    async transferEmployee(
      employeeId: string,
      data: {
        officeId: string;
        departmentId: string;
        positionLo: string;
        positionEn: string;
        reportingManagerId: string | null;
        effectiveDate: string;
        reason: string;
      },
    ): Promise<{ employee: EmployeeRecord; assignment: EmployeeAssignmentRecord }> {
      if (isDemo) return demoStore.transferEmployee(employeeId, data);
      return apiFetch(ctx, `/api/employees/${employeeId}/transfer`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async deleteEmployee(employeeId: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteEmployee(employeeId);
        return;
      }
      await apiFetch(ctx, `/api/employees/${employeeId}`, { method: 'DELETE' });
    },

    async listWorkflows(): Promise<WorkflowRequestRecord[]> {
      if (isDemo) return demoStore.listWorkflows();
      return apiFetch(ctx, '/api/workflows');
    },

    async createWorkflow(data: {
      officeId: string;
      departmentId: string;
      moduleCode: WorkflowRequestRecord['moduleCode'];
      titleLo: string;
      titleEn: string;
      description: string;
      amountLak: string | null;
      currentApproverRole: RoleCode;
    }): Promise<WorkflowRequestRecord> {
      if (isDemo) return demoStore.createWorkflow(data);
      return apiFetch(ctx, '/api/workflows', { method: 'POST', body: JSON.stringify(data) });
    },

    async transitionWorkflow(
      id: string,
      action: WorkflowAction,
      reason?: string,
    ): Promise<WorkflowRequestRecord> {
      if (isDemo) return demoStore.transitionWorkflow(id, action, reason);
      return apiFetch(ctx, `/api/workflows/${id}/transition`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      });
    },

    async listWorkflowActions(id: string): Promise<ApprovalActionRecord[]> {
      if (isDemo) return demoStore.listWorkflowActions(id);
      return apiFetch(ctx, `/api/workflows/${id}/actions`);
    },

    async deleteWorkflow(id: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteWorkflow(id);
        return;
      }
      await apiFetch(ctx, `/api/workflows/${id}`, { method: 'DELETE' });
    },

    async listUsers(): Promise<UserAccountRecord[]> {
      if (isDemo) return demoStore.listUsers();
      return apiFetch(ctx, '/api/users');
    },

    async updateUserRole(
      userId: string,
      data: { roleCode: RoleCode; officeId: string | null; departmentId: string | null },
    ): Promise<UserAccountRecord> {
      if (isDemo) return demoStore.updateUserRole(userId, data);
      return apiFetch(ctx, `/api/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async listAuditLogs(): Promise<AuditLogRecord[]> {
      if (isDemo) return demoStore.listAuditLogs();
      return apiFetch(ctx, '/api/audit-logs?limit=150');
    },

    async verifyAuditChain(): Promise<AuditChainVerificationResult> {
      if (isDemo) return demoStore.verifyAuditChain();
      return apiFetch(ctx, '/api/audit-logs/verify');
    },

    async getSettings(): Promise<OrganizationRecord> {
      if (isDemo) return demoStore.getSettings();
      return apiFetch(ctx, '/api/settings');
    },

    async updateSettings(
      data: Omit<OrganizationRecord, 'id' | 'code' | 'status' | 'version' | 'updatedAt'>,
    ): Promise<OrganizationRecord> {
      if (isDemo) return demoStore.updateSettings(data);
      return apiFetch(ctx, '/api/settings', { method: 'PUT', body: JSON.stringify(data) });
    },
  };
}

export type EnterpriseApi = ReturnType<typeof createEnterpriseApi>;
