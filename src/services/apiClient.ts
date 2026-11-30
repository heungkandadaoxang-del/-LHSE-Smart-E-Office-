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
  SessionRecord,
  UserAccountRecord,
  VaultDocumentAccessLogRecord,
  VaultDocumentRecord,
  VaultDocumentVersionRecord,
  VaultInfrastructureStatus,
  WorkflowRequestRecord,
  WorkspaceMode,
} from '../phase1/types';
import { demoStore } from '../phase1/demoStore';
import { RoleCode } from '../phase0/policyEngine';
import { WorkflowAction } from '../phase0/workflowEngine';

// In-memory bound session ID only (NEVER stored in localStorage)
let activeMemorySessionId: string | null = null;

export function clearInMemorySessionId() {
  activeMemorySessionId = null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, code?: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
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

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(activeMemorySessionId ? { 'X-LHSE-Session-Id': activeMemorySessionId } : {}),
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const returnedSessionId = response.headers.get('X-LHSE-Session-Id');
  if (returnedSessionId) {
    activeMemorySessionId = returnedSessionId;
  }

  if (response.status === 401 && !hasRetried) {
    // Do NOT silently retry on explicit session revocation — force re-auth cleanly
    const probe = await response.clone().json().catch(() => ({}));
    if (probe?.code !== 'SESSION_REVOKED' && probe?.code !== 'TOKEN_REVOKED') {
      return apiFetch<T>(ctx, url, options, true);
    }
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      activeMemorySessionId = null;
      ctx.onAuthExpired?.();
    }
    throw new ApiError(
      body.error || `Request failed (${response.status})`,
      response.status,
      typeof body.code === 'string' ? body.code : undefined,
      typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : undefined,
    );
  }
  return body as T;
}

async function apiUploadMultipart<T>(
  ctx: ApiClientContext,
  url: string,
  formData: FormData,
  onProgress?: (percent: number) => void,
): Promise<T> {
  const token = await ctx.getToken(false);
  if (!token) {
    throw new ApiError('Authentication required. Please sign in with Google.', 401, 'AUTH_REQUIRED');
  }

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (activeMemorySessionId) {
      xhr.setRequestHeader('X-LHSE-Session-Id', activeMemorySessionId);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      const returnedSessionId = xhr.getResponseHeader('X-LHSE-Session-Id');
      if (returnedSessionId) activeMemorySessionId = returnedSessionId;

      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}');
      } catch {
        parsed = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(parsed as T);
      } else {
        if (xhr.status === 401) {
          activeMemorySessionId = null;
          ctx.onAuthExpired?.();
        }
        reject(
          new ApiError(
            typeof parsed.error === 'string' ? parsed.error : `Upload failed (${xhr.status})`,
            xhr.status,
            typeof parsed.code === 'string' ? parsed.code : undefined,
          ),
        );
      }
    };

    xhr.onerror = () => reject(new ApiError('Network error while uploading file.', 0, 'NETWORK_ERROR'));
    xhr.send(formData);
  });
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
      const res = await apiFetch<{ signedOut: boolean }>(ctx, '/api/auth/logout', { method: 'POST' });
      activeMemorySessionId = null;
      return res;
    },

    async logoutAll(): Promise<{ signedOutAll: boolean; revokedCount: number; upstreamFirebaseRevoked?: boolean }> {
      if (isDemo) return demoStore.logoutAll();
      const res = await apiFetch<{ signedOutAll: boolean; revokedCount: number; upstreamFirebaseRevoked?: boolean }>(
        ctx,
        '/api/auth/logout-all',
        { method: 'POST' },
      );
      activeMemorySessionId = null;
      return res;
    },

    async listSessions(): Promise<SessionRecord[]> {
      if (isDemo) return demoStore.listSessions();
      return apiFetch(ctx, '/api/auth/sessions');
    },

    async revokeSession(sessionId: string): Promise<{ revoked: boolean; session: SessionRecord }> {
      if (isDemo) return demoStore.revokeSession(sessionId);
      return apiFetch(ctx, `/api/auth/sessions/${sessionId}/revoke`, { method: 'POST' });
    },

    async rotateSession(): Promise<{ rotated: boolean; session: SessionRecord }> {
      if (isDemo) return demoStore.rotateSession();
      return apiFetch(ctx, '/api/auth/sessions/rotate', { method: 'POST' });
    },

    async getMfaStatus(): Promise<MfaStatusResponse> {
      if (isDemo) return demoStore.getMfaStatus();
      return apiFetch(ctx, '/api/auth/mfa/status');
    },

    async setupMfa(currentTotpCode?: string): Promise<MfaSetupResponse> {
      if (isDemo) return demoStore.setupMfa();
      return apiFetch(ctx, '/api/auth/mfa/setup', {
        method: 'POST',
        body: JSON.stringify(currentTotpCode ? { currentTotpCode } : {}),
      });
    },

    async verifyMfa(code: string): Promise<{
      verified: boolean;
      user: UserAccountRecord;
      mfaVerifiedAt: string;
      stepUpVerified?: boolean;
      stepUpExpiresAt?: string;
    }> {
      if (isDemo) return demoStore.verifyMfa(code);
      return apiFetch(ctx, '/api/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
    },

    async recoverMfa(recoveryCode: string): Promise<{ reset: boolean; mfaState: string }> {
      if (isDemo) return demoStore.recoverMfa(recoveryCode);
      const res = await apiFetch<{ reset: boolean; mfaState: string }>(ctx, '/api/auth/mfa/recovery', {
        method: 'POST',
        body: JSON.stringify({ recoveryCode }),
      });
      activeMemorySessionId = null;
      return res;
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

    async adminResetUserMfa(userId: string, reason: string): Promise<{ reset: boolean; mfaState: string }> {
      if (isDemo) return demoStore.adminResetUserMfa(userId, reason);
      return apiFetch(ctx, `/api/users/${userId}/mfa-reset`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    },

    async adminRevokeUserSessions(userId: string): Promise<{ revokedCount: number; upstreamFirebaseRevoked?: boolean }> {
      if (isDemo) return demoStore.adminRevokeUserSessions(userId);
      return apiFetch(ctx, `/api/users/${userId}/revoke-sessions`, { method: 'POST' });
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

    // --- Phase 2: Secure Document Vault (V2.2 Binary Upload, Versioning, Signed Downloads & Quarantine) ---
    async getVaultStatus(): Promise<VaultInfrastructureStatus> {
      if (isDemo) return demoStore.getVaultStatus();
      return apiFetch(ctx, '/api/vault-documents/status');
    },

    async listVaultDocuments(): Promise<VaultDocumentRecord[]> {
      if (isDemo) return demoStore.listVaultDocuments();
      return apiFetch(ctx, '/api/vault-documents');
    },

    async uploadVaultDocument(
      data: {
        file: File;
        officeId: string;
        departmentId: string;
        titleLo: string;
        titleEn: string;
        category: DocumentCategory;
        classification: DocumentClassification;
        description: string;
        retentionUntil?: string | null;
      },
      onProgress?: (percent: number) => void,
    ): Promise<VaultDocumentRecord> {
      if (isDemo) {
        onProgress?.(50);
        const created = demoStore.createVaultDocument({
          officeId: data.officeId,
          departmentId: data.departmentId,
          titleLo: data.titleLo,
          titleEn: data.titleEn,
          category: data.category,
          classification: data.classification,
          fileName: data.file.name,
          mimeType: data.file.type || 'application/pdf',
          fileSizeBytes: data.file.size,
          description: data.description,
          retentionUntil: data.retentionUntil ?? null,
        });
        onProgress?.(100);
        return created;
      }

      const form = new FormData();
      form.append('file', data.file);
      form.append('officeId', data.officeId);
      form.append('departmentId', data.departmentId);
      form.append('titleLo', data.titleLo);
      form.append('titleEn', data.titleEn);
      form.append('category', data.category);
      form.append('classification', data.classification);
      form.append('description', data.description);
      if (data.retentionUntil) form.append('retentionUntil', data.retentionUntil);

      return apiUploadMultipart<VaultDocumentRecord>(ctx, '/api/vault-documents/upload', form, onProgress);
    },

    async uploadVaultDocumentVersion(
      docId: string,
      file: File,
      onProgress?: (percent: number) => void,
    ): Promise<{ document: VaultDocumentRecord; version: VaultDocumentVersionRecord }> {
      if (isDemo) {
        onProgress?.(100);
        return demoStore.uploadVaultDocumentVersion(docId, { name: file.name, type: file.type, size: file.size });
      }
      const form = new FormData();
      form.append('file', file);
      return apiUploadMultipart(ctx, `/api/vault-documents/${docId}/versions`, form, onProgress);
    },

    async listVaultDocumentVersions(docId: string): Promise<VaultDocumentVersionRecord[]> {
      if (isDemo) return demoStore.listVaultDocumentVersions(docId);
      return apiFetch(ctx, `/api/vault-documents/${docId}/versions`);
    },

    async listVaultDocumentAccessLogs(docId: string): Promise<VaultDocumentAccessLogRecord[]> {
      if (isDemo) return demoStore.listVaultDocumentAccessLogs(docId);
      return apiFetch(ctx, `/api/vault-documents/${docId}/access-logs`);
    },

    async requestVaultDownloadToken(
      docId: string,
      disposition: 'attachment' | 'inline' = 'attachment',
      versionNumber?: number,
    ): Promise<{ token: string; downloadUrl: string; expiresAt: string; versionNumber: number }> {
      if (isDemo) return demoStore.recordDemoDownload(docId, disposition);
      return apiFetch(ctx, `/api/vault-documents/${docId}/download-token`, {
        method: 'POST',
        body: JSON.stringify({ disposition, ...(versionNumber ? { versionNumber } : {}) }),
      });
    },

    async quarantineVaultDocument(docId: string, quarantine: boolean, reason: string): Promise<VaultDocumentRecord> {
      if (isDemo) return demoStore.quarantineVaultDocument(docId, quarantine, reason);
      return apiFetch(ctx, `/api/vault-documents/${docId}/quarantine`, {
        method: 'POST',
        body: JSON.stringify({ quarantine, reason }),
      });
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
