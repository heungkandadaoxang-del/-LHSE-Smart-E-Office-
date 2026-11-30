import {
  ApprovalActionRecord,
  AuditChainVerificationResult,
  AuditLogRecord,
  CorrespondenceDirection,
  CorrespondencePriority,
  CorrespondenceRecord,
  CorrespondenceStatus,
  DashboardPayload,
  DepartmentRecord,
  DocumentCategory,
  DocumentClassification,
  EmployeeAssignmentRecord,
  EmployeeRecord,
  MeetingActionItem,
  MeetingRecord,
  MeetingStatus,
  MeetingType,
  MfaSetupResponse,
  MfaStatusResponse,
  NotificationCategory,
  NotificationRecord,
  NotificationSeverity,
  OfficeRecord,
  OrganizationRecord,
  UserAccountRecord,
  VaultDocumentRecord,
  WorkflowRequestRecord,
  WorkspaceMode,
} from '../phase1/types';
import { demoStore } from '../phase1/demoStore';
import { RoleCode } from '../phase0/policyEngine';
import { WorkflowAction } from '../phase0/workflowEngine';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ApiClientContext {
  mode: WorkspaceMode;
  getToken: (forceRefresh?: boolean) => Promise<string | null>;
  onAuthExpired?: () => void;
}

async function apiFetch<T>(
  ctx: ApiClientContext,
  url: string,
  options: RequestInit = {},
  hasRetried = false,
): Promise<T> {
  const token = await ctx.getToken(hasRetried);
  if (!token) {
    throw new ApiError('Authentication required. Please sign in with Google.', 401, 'AUTH_REQUIRED');
  }

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });

  if (response.status === 401 && !hasRetried) {
    // Force-refresh Firebase ID token once before failing (prevents transient expiry 401s)
    return apiFetch<T>(ctx, url, options, true);
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      ctx.onAuthExpired?.();
    }
    throw new ApiError(
      body.error || `Request failed (${response.status})`,
      response.status,
      typeof body.code === 'string' ? body.code : undefined,
    );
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

    async logout(): Promise<{ signedOut: boolean }> {
      if (isDemo) return { signedOut: true };
      return apiFetch(ctx, '/api/auth/logout', { method: 'POST' });
    },

    async getMfaStatus(): Promise<MfaStatusResponse> {
      if (isDemo) return demoStore.getMfaStatus();
      return apiFetch(ctx, '/api/auth/mfa/status');
    },

    async setupMfa(): Promise<MfaSetupResponse> {
      if (isDemo) return demoStore.setupMfa();
      return apiFetch(ctx, '/api/auth/mfa/setup', { method: 'POST' });
    },

    async verifyMfa(code: string): Promise<{ verified: boolean; user: UserAccountRecord; mfaVerifiedAt: string }> {
      if (isDemo) return demoStore.verifyMfa(code);
      return apiFetch(ctx, '/api/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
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

    async preRegisterUser(data: {
      email: string;
      displayName: string;
      roleCode: RoleCode;
      officeId: string | null;
      departmentId: string | null;
    }): Promise<UserAccountRecord> {
      if (isDemo) return demoStore.preRegisterUser(data);
      return apiFetch(ctx, '/api/users', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateUserRole(
      userId: string,
      data: {
        roleCode: RoleCode;
        officeId: string | null;
        departmentId: string | null;
        status?: 'ACTIVE' | 'INACTIVE';
      },
    ): Promise<UserAccountRecord> {
      if (isDemo) return demoStore.updateUserRole(userId, data);
      return apiFetch(ctx, `/api/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    // --- Phase 2: Official Correspondence ---
    async listCorrespondence(): Promise<CorrespondenceRecord[]> {
      if (isDemo) return demoStore.listCorrespondence();
      return apiFetch(ctx, '/api/correspondence');
    },

    async createCorrespondence(data: {
      officeId: string;
      departmentId: string;
      direction: CorrespondenceDirection;
      subjectLo: string;
      subjectEn: string;
      senderOrg: string;
      recipientOrg: string;
      referenceNo: string;
      priority: CorrespondencePriority;
      documentDate: string;
      dueDate?: string | null;
      assignedToName: string;
      summary: string;
    }): Promise<CorrespondenceRecord> {
      if (isDemo) return demoStore.createCorrespondence(data);
      return apiFetch(ctx, '/api/correspondence', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateCorrespondenceStatus(id: string, status: CorrespondenceStatus): Promise<CorrespondenceRecord> {
      if (isDemo) return demoStore.updateCorrespondenceStatus(id, status);
      return apiFetch(ctx, `/api/correspondence/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
    },

    async deleteCorrespondence(id: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteCorrespondence(id);
        return;
      }
      await apiFetch(ctx, `/api/correspondence/${id}`, { method: 'DELETE' });
    },

    // --- Phase 2: Secure Document Vault ---
    async listVaultDocuments(): Promise<VaultDocumentRecord[]> {
      if (isDemo) return demoStore.listVaultDocuments();
      return apiFetch(ctx, '/api/vault-documents');
    },

    async createVaultDocument(data: {
      officeId: string;
      departmentId: string;
      titleLo: string;
      titleEn: string;
      category: DocumentCategory;
      classification: DocumentClassification;
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      description: string;
      retentionUntil?: string | null;
    }): Promise<VaultDocumentRecord> {
      if (isDemo) return demoStore.createVaultDocument(data);
      return apiFetch(ctx, '/api/vault-documents', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateVaultDocument(
      id: string,
      data: {
        classification?: DocumentClassification;
        description?: string;
        retentionUntil?: string | null;
        status?: 'ACTIVE' | 'ARCHIVED';
      },
    ): Promise<VaultDocumentRecord> {
      if (isDemo) return demoStore.updateVaultDocument(id, data);
      return apiFetch(ctx, `/api/vault-documents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async deleteVaultDocument(id: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteVaultDocument(id);
        return;
      }
      await apiFetch(ctx, `/api/vault-documents/${id}`, { method: 'DELETE' });
    },

    // --- Phase 2: Meeting Management ---
    async listMeetings(): Promise<MeetingRecord[]> {
      if (isDemo) return demoStore.listMeetings();
      return apiFetch(ctx, '/api/meetings');
    },

    async createMeeting(data: {
      officeId: string;
      departmentId: string;
      titleLo: string;
      titleEn: string;
      meetingType: MeetingType;
      scheduledStart: string;
      scheduledEnd: string;
      location: string;
      meetingUrl: string;
      chairpersonName: string;
      attendeesText: string;
      agenda: string;
      minutes?: string;
      actionItemsJson?: MeetingActionItem[];
    }): Promise<MeetingRecord> {
      if (isDemo) return demoStore.createMeeting(data);
      return apiFetch(ctx, '/api/meetings', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateMeeting(
      id: string,
      data: {
        status?: MeetingStatus;
        agenda?: string;
        minutes?: string;
        actionItemsJson?: MeetingActionItem[];
      },
    ): Promise<MeetingRecord> {
      if (isDemo) return demoStore.updateMeeting(id, data);
      return apiFetch(ctx, `/api/meetings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async deleteMeeting(id: string): Promise<void> {
      if (isDemo) {
        demoStore.deleteMeeting(id);
        return;
      }
      await apiFetch(ctx, `/api/meetings/${id}`, { method: 'DELETE' });
    },

    // --- Phase 2: Notification Center ---
    async listNotifications(): Promise<NotificationRecord[]> {
      if (isDemo) return demoStore.listNotifications();
      return apiFetch(ctx, '/api/notifications');
    },

    async createNotification(data: {
      departmentId?: string | null;
      officeId?: string | null;
      category: NotificationCategory;
      severity: NotificationSeverity;
      titleLo: string;
      titleEn: string;
      messageLo: string;
      messageEn: string;
      targetRoute?: string;
    }): Promise<{ sentCount: number }> {
      if (isDemo) return demoStore.createNotification(data);
      return apiFetch(ctx, '/api/notifications', { method: 'POST', body: JSON.stringify(data) });
    },

    async markNotificationRead(id: string): Promise<NotificationRecord> {
      if (isDemo) return demoStore.markNotificationRead(id);
      return apiFetch(ctx, `/api/notifications/${id}/read`, { method: 'PATCH' });
    },

    async markAllNotificationsRead(): Promise<{ updatedCount: number }> {
      if (isDemo) return demoStore.markAllNotificationsRead();
      return apiFetch(ctx, '/api/notifications/read-all', { method: 'POST' });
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
