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
import { hrmDemoStore } from '../phase3/hrmDemoStore';
import { EmployeeAiInsightPayload, SafeAiWorkforceContext } from '../phase3/employeeAiAnalytics';
import { CompliantLeaveTypeView, leaveDemoStore } from '../phase3/leaveDemoStore';
import {
  AttendanceDailyRecord,
  AttendanceDeviceMappingRecord,
  AttendanceDeviceRecord,
  AttendanceImportBatchRecord,
  AuditCheckpointRecord,
  BusinessTripRequestRecord,
  EmployeeImportBatchDetail,
  EmployeeImportBatchRecord,
  EmployeeImportCommitResult,
  EmployeeImportStagingRowRecord,
  EmployeePrivateProfileRecord,
  EmploymentContractRecord,
  EmployeeWorkScheduleRecord,
  GpsAttendancePunchRecord,
  GpsGeofenceZoneRecord,
  GpsPunchSubmissionInput,
  HolidayCalendarRecord,
  HrmDashboardPayload,
  HrmReportCode,
  HrmReportResponse,
  LeaveAdjustmentRecord,
  LeaveApprovalDecisionAction,
  LeaveAttachmentRecord,
  LeaveAttendanceConflictRecord,
  LeaveBalanceDetailedRecord,
  LeaveBalanceLedgerRecord,
  LeaveBalanceRecord,
  LeaveCalculationPreview,
  LeaveDurationMode,
  LeaveNotificationOutboxRecord,
  LeaveOverviewPayload,
  LeavePayrollImpactRow,
  LeavePolicyRecord,
  LeavePolicyVersionRecord,
  LeaveReportCode,
  LeaveReportResult,
  LeaveRequestDetailedRecord,
  LeaveRequestRecord,
  LeaveTypeRecord,
  OvertimeRecordEntry,
  OvertimeRequestRecord,
  PersonalLeaveLegalEvent,
  PayrollAdjustmentRecord,
  PayrollItemRecord,
  PayrollPeriodRecord,
  PayrollRunRecord,
  PayrollRunStatus,
  PerformanceCycleRecord,
  PerformanceEvaluationRecord,
  PositionRecord,
  ReleaseApprovalSummaryView,
  SalaryStructureRecord,
  SecurityStatusSnapshot,
  ShiftAssignmentRecord,
  ShiftDefinitionRecord,
  TrainingProgramRecord,
  TrainingRecordEntry,
  WelfareRequestRecord,
} from '../phase3/types';
import {
  AccountingPeriodRecord,
  BankAccountRecord,
  BudgetRecord,
  CashAdvanceRecord,
  CashTransactionRecord,
  ChartOfAccountRecord,
  CostCenterRecord,
  CustomerInvoiceRecord,
  CustomerRecord,
  ErpReportCode,
  ErpReportResponse,
  FinanceDashboardPayload,
  FiscalYearRecord,
  GoodsReceiptRecord,
  JournalEntryRecord,
  PaymentRecord,
  PaymentRequestRecord,
  PostingRuleRecord,
  ProductRecord,
  ProspectRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  QuotationRecord,
  RfqRecord,
  SalesActivityRecord,
  SalesOpportunityRecord,
  SalesOrderRecord,
  StockBalanceRecord,
  StockCountRecord,
  StockMovementRecord,
  StockTransferRecord,
  SupplierInvoiceRecord,
  SupplierRecord,
  WarehouseRecord,
} from '../phase4/types';
import { erpDemoStore } from '../phase4/erpDemoStore';
import { RoleCode } from '../phase0/policyEngine';
import { WorkflowAction } from '../phase0/workflowEngine';

// In-memory bound session ID + HMAC session binding token (NEVER stored in localStorage)
let activeMemorySessionId: string | null = null;
let activeMemorySessionToken: string | null = null;

export function clearInMemorySessionId() {
  activeMemorySessionId = null;
  activeMemorySessionToken = null;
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
    ...(activeMemorySessionToken ? { 'X-LHSE-Session-Token': activeMemorySessionToken } : {}),
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const returnedSessionId = response.headers.get('X-LHSE-Session-Id');
  const returnedSessionToken = response.headers.get('X-LHSE-Session-Token');
  if (returnedSessionId) {
    activeMemorySessionId = returnedSessionId;
  }
  if (returnedSessionToken) {
    activeMemorySessionToken = returnedSessionToken;
  }

  if (response.status === 401 && !hasRetried) {
    // Do NOT silently retry on explicit session revocation or invalid binding — force re-auth cleanly
    const probe = await response.clone().json().catch(() => ({}));
    if (
      probe?.code !== 'SESSION_REVOKED' &&
      probe?.code !== 'TOKEN_REVOKED' &&
      probe?.code !== 'INVALID_SESSION_BINDING'
    ) {
      return apiFetch<T>(ctx, url, options, true);
    }
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      activeMemorySessionId = null;
      activeMemorySessionToken = null;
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
    if (activeMemorySessionToken) {
      xhr.setRequestHeader('X-LHSE-Session-Token', activeMemorySessionToken);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      const returnedSessionId = xhr.getResponseHeader('X-LHSE-Session-Id');
      const returnedSessionToken = xhr.getResponseHeader('X-LHSE-Session-Token');
      if (returnedSessionId) activeMemorySessionId = returnedSessionId;
      if (returnedSessionToken) activeMemorySessionToken = returnedSessionToken;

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
          activeMemorySessionToken = null;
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

    async getNextEmployeeCode(): Promise<string> {
      if (isDemo) return demoStore.getNextEmployeeCode();
      const res = await apiFetch<{ nextCode: string }>(ctx, '/api/employees/next-code');
      return res.nextCode;
    },

    async createEmployee(data: {
      employeeCode?: string;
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
      photoDataUrl?: string | null;
    }): Promise<EmployeeRecord> {
      if (isDemo) return demoStore.createEmployee(data);
      return apiFetch(ctx, '/api/employees', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateEmployeePhoto(employeeId: string, photoDataUrl: string | null): Promise<EmployeeRecord> {
      if (isDemo) return demoStore.updateEmployeePhoto(employeeId, photoDataUrl);
      return apiFetch(ctx, `/api/employees/${employeeId}/photo`, {
        method: 'PATCH',
        body: JSON.stringify({ photoDataUrl }),
      });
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

    async listAuditLogs(filters?: {
      limit?: number;
      module?: string;
      action?: string;
      actorRole?: string;
      dateFrom?: string;
      dateTo?: string;
      q?: string;
    }): Promise<AuditLogRecord[]> {
      if (isDemo) return demoStore.listAuditLogs();
      const params = new URLSearchParams();
      params.set('limit', String(filters?.limit ?? 300));
      if (filters?.module && filters.module !== 'ALL') params.set('module', filters.module);
      if (filters?.action && filters.action !== 'ALL') params.set('action', filters.action);
      if (filters?.actorRole && filters.actorRole !== 'ALL') params.set('actorRole', filters.actorRole);
      if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) params.set('dateTo', filters.dateTo);
      if (filters?.q) params.set('q', filters.q);
      return apiFetch(ctx, `/api/audit-logs?${params.toString()}`);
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

    // --- V3.0 Part A: Live Security Status & Signed Audit Integrity Checkpoints ---
    async getSecurityStatus(): Promise<SecurityStatusSnapshot> {
      if (isDemo) return hrmDemoStore.getSecurityStatus();
      return apiFetch(ctx, '/api/security/status');
    },

    async listAuditCheckpoints(): Promise<AuditCheckpointRecord[]> {
      if (isDemo) return hrmDemoStore.listAuditCheckpoints();
      return apiFetch(ctx, '/api/audit-logs/checkpoints');
    },

    async createAuditCheckpoint(backupVerificationRef = ''): Promise<{ checkpoint: AuditCheckpointRecord; chainVerification: AuditChainVerificationResult }> {
      if (isDemo) return hrmDemoStore.createAuditCheckpoint(backupVerificationRef);
      return apiFetch(ctx, '/api/audit-logs/checkpoints', {
        method: 'POST',
        body: JSON.stringify({ backupVerificationRef }),
      });
    },

    // --- V3.0 Part B: Phase 3 HRM, Attendance, ZKTeco K50, Leave, OT, Payroll, Talent, Welfare & 14 Reports ---
    async getHrmDashboard(): Promise<HrmDashboardPayload> {
      if (isDemo) return hrmDemoStore.getDashboard();
      return apiFetch(ctx, '/api/hrm/dashboard');
    },

    async listPositions(): Promise<PositionRecord[]> {
      if (isDemo) return hrmDemoStore.listPositions();
      return apiFetch(ctx, '/api/hrm/positions');
    },

    async createPosition(data: {
      officeId?: string | null;
      departmentId: string;
      code: string;
      titleLo: string;
      titleEn: string;
      gradeLevel: string;
      reportsToPositionId?: string | null;
      headcountBudget: number;
      description: string;
    }): Promise<PositionRecord> {
      if (isDemo) return hrmDemoStore.createPosition({ ...data, officeId: data.officeId ?? null, reportsToPositionId: data.reportsToPositionId ?? null });
      return apiFetch(ctx, '/api/hrm/positions', { method: 'POST', body: JSON.stringify(data) });
    },

    async deletePosition(id: string): Promise<void> {
      if (isDemo) { hrmDemoStore.deletePosition(id); return; }
      await apiFetch(ctx, `/api/hrm/positions/${id}`, { method: 'DELETE' });
    },

    async listEmploymentContracts(): Promise<EmploymentContractRecord[]> {
      if (isDemo) return hrmDemoStore.listContracts();
      return apiFetch(ctx, '/api/hrm/contracts');
    },

    async createEmploymentContract(data: {
      employeeId: string;
      positionId?: string | null;
      contractType: EmploymentContractRecord['contractType'];
      startDate: string;
      endDate?: string | null;
      probationEndDate?: string | null;
      baseSalaryLak: string;
      notes: string;
    }): Promise<EmploymentContractRecord> {
      if (isDemo) return hrmDemoStore.createContract(data);
      return apiFetch(ctx, '/api/hrm/contracts', { method: 'POST', body: JSON.stringify(data) });
    },

    async getEmployeePrivateProfile(employeeId: string, reveal = false): Promise<EmployeePrivateProfileRecord> {
      if (isDemo) return hrmDemoStore.getPrivateProfile(employeeId);
      return apiFetch(ctx, `/api/hrm/employees/${employeeId}/private-profile${reveal ? '?reveal=1' : ''}`);
    },

    async upsertEmployeePrivateProfile(employeeId: string, data: Record<string, string | null | undefined>): Promise<EmployeePrivateProfileRecord> {
      if (isDemo) return hrmDemoStore.upsertPrivateProfile(employeeId, data);
      return apiFetch(ctx, `/api/hrm/employees/${employeeId}/private-profile`, { method: 'PUT', body: JSON.stringify(data) });
    },

    async listAttendanceDevices(): Promise<AttendanceDeviceRecord[]> {
      if (isDemo) return hrmDemoStore.listDevices();
      return apiFetch(ctx, '/api/hrm/attendance/devices');
    },

    async createAttendanceDevice(data: Omit<AttendanceDeviceRecord, 'id' | 'organizationId' | 'connectivityStatus' | 'lastSyncAt' | 'lastHeartbeatAt' | 'lastError' | 'status'>): Promise<AttendanceDeviceRecord> {
      if (isDemo) return hrmDemoStore.createDevice(data);
      return apiFetch(ctx, '/api/hrm/attendance/devices', { method: 'POST', body: JSON.stringify(data) });
    },

    async listDeviceMappings(): Promise<AttendanceDeviceMappingRecord[]> {
      if (isDemo) return hrmDemoStore.listDeviceMappings();
      return apiFetch(ctx, '/api/hrm/attendance/device-mappings');
    },

    async upsertDeviceMapping(data: { deviceId: string; employeeId: string; deviceUserPin: string; cardNumber: string }): Promise<AttendanceDeviceMappingRecord> {
      if (isDemo) return hrmDemoStore.upsertDeviceMapping(data);
      return apiFetch(ctx, '/api/hrm/attendance/device-mappings', { method: 'POST', body: JSON.stringify(data) });
    },

    async listAttendanceBatches(): Promise<AttendanceImportBatchRecord[]> {
      if (isDemo) return hrmDemoStore.listImportBatches();
      return apiFetch(ctx, '/api/hrm/attendance/batches');
    },

    async importAttendanceBatch(data: { officeId: string; deviceId?: string | null; sourceType: 'CSV_UPLOAD' | 'SYNTHETIC_TEST'; csvText: string }): Promise<AttendanceImportBatchRecord> {
      if (isDemo) return hrmDemoStore.importAttendanceBatch(data);
      return apiFetch(ctx, '/api/hrm/attendance/import', { method: 'POST', body: JSON.stringify(data) });
    },

    async listDailyAttendance(): Promise<AttendanceDailyRecord[]> {
      if (isDemo) return hrmDemoStore.listDailyAttendance();
      return apiFetch(ctx, '/api/hrm/attendance/daily');
    },

    async adjustDailyAttendance(id: string, data: { adjustedState: AttendanceDailyRecord['attendanceState']; reason: string; adjustedCheckInAt?: string | null; adjustedCheckOutAt?: string | null }) {
      if (isDemo) return hrmDemoStore.adjustDailyAttendance(id, data);
      return apiFetch(ctx, `/api/hrm/attendance/daily/${id}/adjust`, { method: 'POST', body: JSON.stringify(data) });
    },

    async listGpsZones(): Promise<GpsGeofenceZoneRecord[]> {
      if (isDemo) return hrmDemoStore.listGpsZones();
      return apiFetch(ctx, '/api/hrm/attendance/gps/zones');
    },

    async updateGpsZone(
      id: string,
      data: Partial<Pick<GpsGeofenceZoneRecord, 'nameLo' | 'nameEn' | 'dmsLabel' | 'latitude' | 'longitude' | 'radiusMeters' | 'maxAccuracyMeters' | 'strictGeofence' | 'allowOutOfRangeWithReason'>>,
    ): Promise<GpsGeofenceZoneRecord> {
      if (isDemo) return hrmDemoStore.updateGpsZone(id, data);
      return apiFetch(ctx, `/api/hrm/attendance/gps/zones/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    },

    async listGpsPunches(filters?: { workDate?: string; employeeId?: string }): Promise<GpsAttendancePunchRecord[]> {
      if (isDemo) return hrmDemoStore.listGpsPunches();
      const params = new URLSearchParams();
      if (filters?.workDate) params.set('workDate', filters.workDate);
      if (filters?.employeeId) params.set('employeeId', filters.employeeId);
      const qs = params.toString();
      return apiFetch(ctx, `/api/hrm/attendance/gps/punches${qs ? `?${qs}` : ''}`);
    },

    async recordGpsPunch(data: GpsPunchSubmissionInput): Promise<{ punch: GpsAttendancePunchRecord; dailyRecord?: AttendanceDailyRecord }> {
      if (isDemo) return hrmDemoStore.recordGpsPunch(data);
      return apiFetch(ctx, '/api/hrm/attendance/gps/punch', { method: 'POST', body: JSON.stringify(data) });
    },

    async listShifts(): Promise<ShiftDefinitionRecord[]> {
      if (isDemo) return hrmDemoStore.listShifts();
      return apiFetch(ctx, '/api/hrm/shifts');
    },

    async createShift(data: Omit<ShiftDefinitionRecord, 'id' | 'status'>): Promise<ShiftDefinitionRecord> {
      if (isDemo) return hrmDemoStore.createShift(data);
      return apiFetch(ctx, '/api/hrm/shifts', { method: 'POST', body: JSON.stringify(data) });
    },

    async listShiftAssignments(): Promise<ShiftAssignmentRecord[]> {
      if (isDemo) return hrmDemoStore.listShiftAssignments();
      return apiFetch(ctx, '/api/hrm/shift-assignments');
    },

    async createShiftAssignment(data: { employeeId: string; shiftId: string; effectiveFrom: string; effectiveTo?: string | null; workDaysMask: string }): Promise<ShiftAssignmentRecord> {
      if (isDemo) return hrmDemoStore.createShiftAssignment(data);
      return apiFetch(ctx, '/api/hrm/shift-assignments', { method: 'POST', body: JSON.stringify(data) });
    },

    async listHolidays(): Promise<HolidayCalendarRecord[]> {
      if (isDemo) return leaveDemoStore.listHolidays();
      return apiFetch(ctx, '/api/hrm/holidays');
    },

    async createHoliday(data: { officeId?: string | null; holidayDate: string; nameLo: string; nameEn: string; isPaidHoliday: boolean; isNational: boolean }): Promise<HolidayCalendarRecord> {
      if (isDemo) return leaveDemoStore.addHoliday(data);
      return apiFetch(ctx, '/api/hrm/holidays', { method: 'POST', body: JSON.stringify(data) });
    },

    async listLeaveTypes(): Promise<LeaveTypeRecord[]> {
      if (isDemo) return hrmDemoStore.listLeaveTypes();
      return apiFetch(ctx, '/api/hrm/leave/types');
    },

    async createLeaveType(data: Omit<LeaveTypeRecord, 'id' | 'status'>): Promise<LeaveTypeRecord> {
      if (isDemo) return hrmDemoStore.createLeaveType(data);
      return apiFetch(ctx, '/api/hrm/leave/types', { method: 'POST', body: JSON.stringify(data) });
    },

    async listLeavePolicies(): Promise<LeavePolicyRecord[]> {
      if (isDemo) return hrmDemoStore.listLeavePolicies();
      return apiFetch(ctx, '/api/hrm/leave/policies');
    },

    async createLeavePolicy(data: Omit<LeavePolicyRecord, 'id' | 'status' | 'annualEntitlementDays' | 'maxCarryForwardDays'> & { annualEntitlementDays: number; maxCarryForwardDays: number }): Promise<LeavePolicyRecord> {
      if (isDemo) return hrmDemoStore.createLeavePolicy(data);
      return apiFetch(ctx, '/api/hrm/leave/policies', { method: 'POST', body: JSON.stringify(data) });
    },

    async listLeaveBalances(year?: number): Promise<LeaveBalanceRecord[]> {
      if (isDemo) return hrmDemoStore.listLeaveBalances();
      return apiFetch(ctx, `/api/hrm/leave/balances${year ? `?year=${year}` : ''}`);
    },

    async listLeaveRequests(): Promise<LeaveRequestRecord[]> {
      if (isDemo) return hrmDemoStore.listLeaveRequests();
      return apiFetch(ctx, '/api/hrm/leave/requests');
    },

    async createLeaveRequest(data: { employeeId: string; leaveTypeId: string; startDate: string; endDate: string; isHalfDay: boolean; reason: string }): Promise<LeaveRequestRecord> {
      if (isDemo) return hrmDemoStore.createLeaveRequest(data);
      return apiFetch(ctx, '/api/hrm/leave/requests', { method: 'POST', body: JSON.stringify(data) });
    },

    async decideLeaveRequest(id: string, decision: 'APPROVED' | 'REJECTED' | 'CANCELLED', reason: string, expectedVersion?: number): Promise<LeaveRequestRecord> {
      if (isDemo) return hrmDemoStore.decideLeaveRequest(id, decision, reason);
      return apiFetch(ctx, `/api/hrm/leave/requests/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason, expectedVersion }) });
    },

    async listOvertimeRequests(): Promise<OvertimeRequestRecord[]> {
      if (isDemo) return hrmDemoStore.listOvertimeRequests();
      return apiFetch(ctx, '/api/hrm/overtime/requests');
    },

    async listOvertimeRecords(): Promise<OvertimeRecordEntry[]> {
      if (isDemo) return hrmDemoStore.listOvertimeRecords();
      return apiFetch(ctx, '/api/hrm/overtime/records');
    },

    async createOvertimeRequest(data: { employeeId: string; workDate: string; startTime: string; endTime: string; requestedHours: number; rateCategory: string; rateMultiplier: number; reason: string }): Promise<OvertimeRequestRecord> {
      if (isDemo) return hrmDemoStore.createOvertimeRequest(data);
      return apiFetch(ctx, '/api/hrm/overtime/requests', { method: 'POST', body: JSON.stringify(data) });
    },

    async decideOvertimeRequest(id: string, decision: 'APPROVED' | 'REJECTED', reason: string, allowAttendanceCapOverride = false) {
      if (isDemo) return hrmDemoStore.decideOvertimeRequest(id, decision, reason, allowAttendanceCapOverride);
      return apiFetch(ctx, `/api/hrm/overtime/requests/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason, allowAttendanceCapOverride }),
      });
    },

    async listSalaryStructures(): Promise<SalaryStructureRecord[]> {
      if (isDemo) return hrmDemoStore.listSalaryStructures();
      return apiFetch(ctx, '/api/hrm/payroll/salary-structures');
    },

    async createSalaryStructure(data: {
      employeeId: string;
      effectiveFrom: string;
      baseSalaryLak: string;
      workingDaysPerMonth: number;
      workingHoursPerDay: number;
      ssoCapLak: string;
      ssoEmployeeRatePercent: number;
      ssoEmployerRatePercent: number;
      components: Array<{ componentCode: string; nameLo: string; nameEn: string; componentType: 'ALLOWANCE' | 'BONUS' | 'DEDUCTION'; amountLak: string; isTaxable: boolean; isSsoEligible: boolean }>;
    }): Promise<SalaryStructureRecord> {
      if (isDemo) return hrmDemoStore.createSalaryStructure(data);
      return apiFetch(ctx, '/api/hrm/payroll/salary-structures', { method: 'POST', body: JSON.stringify(data) });
    },

    async listPayrollPeriods(): Promise<PayrollPeriodRecord[]> {
      if (isDemo) return hrmDemoStore.listPayrollPeriods();
      return apiFetch(ctx, '/api/hrm/payroll/periods');
    },

    async createPayrollPeriod(data: { periodYear: number; periodMonth: number; startDate: string; endDate: string; cutoffDate: string; payDate: string }): Promise<PayrollPeriodRecord> {
      if (isDemo) return hrmDemoStore.createPayrollPeriod(data);
      return apiFetch(ctx, '/api/hrm/payroll/periods', { method: 'POST', body: JSON.stringify(data) });
    },

    async listPayrollRuns(): Promise<PayrollRunRecord[]> {
      if (isDemo) return hrmDemoStore.listPayrollRuns();
      return apiFetch(ctx, '/api/hrm/payroll/runs');
    },

    async createPayrollRun(data: { payrollPeriodId: string; idempotencyKey?: string; notes?: string }): Promise<{ run: PayrollRunRecord; idempotentHit: boolean }> {
      if (isDemo) return hrmDemoStore.createAndCalculatePayrollRun(data);
      return apiFetch(ctx, '/api/hrm/payroll/runs', { method: 'POST', body: JSON.stringify(data) });
    },

    async transitionPayrollRun(id: string, targetStatus: PayrollRunStatus, notes?: string): Promise<PayrollRunRecord> {
      if (isDemo) return hrmDemoStore.transitionPayrollRun(id, targetStatus, notes);
      return apiFetch(ctx, `/api/hrm/payroll/runs/${id}/transition`, { method: 'POST', body: JSON.stringify({ targetStatus, notes }) });
    },

    async listPayrollAdjustments(payrollRunId?: string): Promise<PayrollAdjustmentRecord[]> {
      if (isDemo) return hrmDemoStore.listPayrollAdjustments();
      return apiFetch(ctx, `/api/hrm/payroll/adjustments${payrollRunId ? `?payrollRunId=${payrollRunId}` : ''}`);
    },

    async createPayrollAdjustment(runId: string, data: { employeeId: string; adjustmentType: PayrollAdjustmentRecord['adjustmentType']; deltaAmountLak: string; reason: string }): Promise<PayrollAdjustmentRecord> {
      if (isDemo) return hrmDemoStore.createPayrollAdjustment(runId, data);
      return apiFetch(ctx, `/api/hrm/payroll/runs/${runId}/adjustments`, { method: 'POST', body: JSON.stringify(data) });
    },

    async listPayslips(payrollRunId?: string): Promise<PayrollItemRecord[]> {
      if (isDemo) return hrmDemoStore.listPayslips(payrollRunId);
      return apiFetch(ctx, `/api/hrm/payslips${payrollRunId ? `?payrollRunId=${payrollRunId}` : ''}`);
    },

    async listPerformanceCycles(): Promise<PerformanceCycleRecord[]> {
      if (isDemo) return hrmDemoStore.listPerformanceCycles();
      return apiFetch(ctx, '/api/hrm/performance/cycles');
    },

    async createPerformanceCycle(data: Omit<PerformanceCycleRecord, 'id' | 'status'>): Promise<PerformanceCycleRecord> {
      if (isDemo) return hrmDemoStore.createPerformanceCycle(data);
      return apiFetch(ctx, '/api/hrm/performance/cycles', { method: 'POST', body: JSON.stringify(data) });
    },

    async listPerformanceEvaluations(): Promise<PerformanceEvaluationRecord[]> {
      if (isDemo) return hrmDemoStore.listPerformanceEvaluations();
      return apiFetch(ctx, '/api/hrm/performance/evaluations');
    },

    async createPerformanceEvaluation(data: { cycleId: string; employeeId: string; kpiGoalsJson: PerformanceEvaluationRecord['kpiGoalsJson']; selfAssessmentNotes: string }): Promise<PerformanceEvaluationRecord> {
      if (isDemo) return hrmDemoStore.createPerformanceEvaluation(data);
      return apiFetch(ctx, '/api/hrm/performance/evaluations', { method: 'POST', body: JSON.stringify(data) });
    },

    async updatePerformanceEvaluation(id: string, data: Partial<PerformanceEvaluationRecord>): Promise<PerformanceEvaluationRecord> {
      if (isDemo) return hrmDemoStore.updatePerformanceEvaluation(id, data);
      return apiFetch(ctx, `/api/hrm/performance/evaluations/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
    },

    async listTrainingPrograms(): Promise<TrainingProgramRecord[]> {
      if (isDemo) return hrmDemoStore.listTrainingPrograms();
      return apiFetch(ctx, '/api/hrm/training/programs');
    },

    async createTrainingProgram(data: Omit<TrainingProgramRecord, 'id' | 'programCode' | 'status' | 'durationHours'> & { durationHours: number }): Promise<TrainingProgramRecord> {
      if (isDemo) return hrmDemoStore.createTrainingProgram(data);
      return apiFetch(ctx, '/api/hrm/training/programs', { method: 'POST', body: JSON.stringify(data) });
    },

    async listTrainingRecords(): Promise<TrainingRecordEntry[]> {
      if (isDemo) return hrmDemoStore.listTrainingRecords();
      return apiFetch(ctx, '/api/hrm/training/records');
    },

    async createTrainingRecord(data: { programId: string; employeeId: string; completionStatus: string; scorePercent?: number | null; certificateNo: string; completedDate?: string | null; expiryDate?: string | null; costLak: string }): Promise<TrainingRecordEntry> {
      if (isDemo) return hrmDemoStore.createTrainingRecord(data);
      return apiFetch(ctx, '/api/hrm/training/records', { method: 'POST', body: JSON.stringify(data) });
    },

    async listWelfareRequests(): Promise<WelfareRequestRecord[]> {
      if (isDemo) return hrmDemoStore.listWelfareRequests();
      return apiFetch(ctx, '/api/hrm/welfare');
    },

    async createWelfareRequest(data: { employeeId: string; benefitType: string; amountLak: string; requestDate: string; description: string }): Promise<WelfareRequestRecord> {
      if (isDemo) return hrmDemoStore.createWelfareRequest(data);
      return apiFetch(ctx, '/api/hrm/welfare', { method: 'POST', body: JSON.stringify(data) });
    },

    async decideWelfareRequest(id: string, status: 'APPROVED' | 'REJECTED' | 'DISBURSED', reason: string): Promise<WelfareRequestRecord> {
      if (isDemo) return hrmDemoStore.decideWelfareRequest(id, status, reason);
      return apiFetch(ctx, `/api/hrm/welfare/${id}/decide`, { method: 'POST', body: JSON.stringify({ status, reason }) });
    },

    async listBusinessTrips(): Promise<BusinessTripRequestRecord[]> {
      if (isDemo) return hrmDemoStore.listBusinessTrips();
      return apiFetch(ctx, '/api/hrm/business-trips');
    },

    async createBusinessTrip(data: { employeeId: string; destination: string; purpose: string; departureDate: string; returnDate: string; estimatedExpenseLak: string; perDiemLak: string; transportMode: string }): Promise<BusinessTripRequestRecord> {
      if (isDemo) return hrmDemoStore.createBusinessTrip(data);
      return apiFetch(ctx, '/api/hrm/business-trips', { method: 'POST', body: JSON.stringify(data) });
    },

    async decideBusinessTrip(id: string, status: 'APPROVED' | 'REJECTED' | 'COMPLETED', reason: string, actualExpenseLak?: string): Promise<BusinessTripRequestRecord> {
      if (isDemo) return hrmDemoStore.decideBusinessTrip(id, status, reason, actualExpenseLak);
      return apiFetch(ctx, `/api/hrm/business-trips/${id}/decide`, { method: 'POST', body: JSON.stringify({ status, reason, actualExpenseLak }) });
    },

    async generateHrmReport(
      reportCode: HrmReportCode,
      filters?: { officeId?: string; departmentId?: string; status?: string; dateFrom?: string; dateTo?: string; export?: boolean },
    ): Promise<HrmReportResponse> {
      if (isDemo) return hrmDemoStore.generateReport(reportCode);
      const q = new URLSearchParams();
      if (filters?.officeId) q.set('officeId', filters.officeId);
      if (filters?.departmentId) q.set('departmentId', filters.departmentId);
      if (filters?.status) q.set('status', filters.status);
      if (filters?.dateFrom) q.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) q.set('dateTo', filters.dateTo);
      if (filters?.export) q.set('export', '1');
      const qs = q.toString();
      return apiFetch(ctx, `/api/hrm/reports/${reportCode}${qs ? `?${qs}` : ''}`);
    },

    // =========================================================================
    // V4.0 RELEASE APPROVAL GOVERNANCE & PHASE 4 ENTERPRISE ERP API
    // =========================================================================

    async listReleaseApprovals(): Promise<ReleaseApprovalSummaryView[]> {
      if (isDemo) return erpDemoStore.listReleaseApprovals();
      return apiFetch(ctx, '/api/security/release-approvals');
    },

    async createReleaseApproval(data: {
      phaseCode: 'PHASE2_UAT' | 'PHASE3_PART_A' | 'PHASE3_UAT' | 'PHASE4_STAGING_UAT' | 'PHASE4_UAT';
      appVersion: string;
      environment: 'development' | 'staging' | 'production';
      approvalType?: string;
      notes: string;
      evidenceHash?: string;
    }): Promise<ReleaseApprovalSummaryView> {
      if (isDemo) return erpDemoStore.createReleaseApproval(data);
      return apiFetch(ctx, '/api/security/release-approvals', { method: 'POST', body: JSON.stringify(data) });
    },

    async revokeReleaseApproval(id: string, reason: string): Promise<ReleaseApprovalSummaryView> {
      if (isDemo) throw new Error('Release approval revocation requires live sign-in with Step-Up MFA.');
      return apiFetch(ctx, `/api/security/release-approvals/${id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });
    },

    async getFinanceDashboard(): Promise<FinanceDashboardPayload> {
      if (isDemo) return erpDemoStore.getFinanceDashboard();
      return apiFetch(ctx, '/api/erp/finance/dashboard');
    },

    async listChartOfAccounts(): Promise<ChartOfAccountRecord[]> {
      if (isDemo) return erpDemoStore.listAccounts();
      return apiFetch(ctx, '/api/erp/accounting/accounts');
    },

    async createChartOfAccount(data: {
      accountCode: string;
      nameLo: string;
      nameEn: string;
      accountType: ChartOfAccountRecord['accountType'];
      normalBalance?: ChartOfAccountRecord['normalBalance'];
      isPosting?: boolean;
      allowManualPosting?: boolean;
      currencyCode?: string;
      description?: string;
    }): Promise<ChartOfAccountRecord> {
      if (isDemo) return erpDemoStore.createAccount(data);
      return apiFetch(ctx, '/api/erp/accounting/accounts', { method: 'POST', body: JSON.stringify(data) });
    },

    async listAccountingPeriods(): Promise<{ fiscalYears: FiscalYearRecord[]; periods: AccountingPeriodRecord[] }> {
      if (isDemo) return erpDemoStore.listPeriods();
      return apiFetch(ctx, '/api/erp/accounting/periods');
    },

    async createFiscalYear(data: {
      yearCode: string;
      nameLo: string;
      nameEn: string;
      startDate: string;
      endDate: string;
      isCurrent?: boolean;
      generateMonthlyPeriods?: boolean;
    }): Promise<{ fiscalYear: FiscalYearRecord; periods: AccountingPeriodRecord[] }> {
      if (isDemo) return erpDemoStore.createFiscalYear(data);
      return apiFetch(ctx, '/api/erp/accounting/fiscal-years', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateAccountingPeriodStatus(
      id: string,
      status: AccountingPeriodRecord['status'],
      reason?: string,
    ): Promise<AccountingPeriodRecord> {
      if (isDemo) return erpDemoStore.updatePeriodStatus(id, status, reason);
      return apiFetch(ctx, `/api/erp/accounting/periods/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) });
    },

    async listCostCenters(): Promise<CostCenterRecord[]> {
      if (isDemo) return erpDemoStore.listCostCenters();
      return apiFetch(ctx, '/api/erp/accounting/cost-centers');
    },

    async createCostCenter(data: { code: string; nameLo: string; nameEn: string; officeId?: string | null; departmentId?: string | null; projectCode?: string }): Promise<CostCenterRecord> {
      if (isDemo) return erpDemoStore.createCostCenter(data);
      return apiFetch(ctx, '/api/erp/accounting/cost-centers', { method: 'POST', body: JSON.stringify(data) });
    },

    async listJournalEntries(): Promise<JournalEntryRecord[]> {
      if (isDemo) return erpDemoStore.listJournals();
      return apiFetch(ctx, '/api/erp/accounting/journals');
    },

    async getJournalEntryById(id: string): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.getJournalById(id);
      return apiFetch(ctx, `/api/erp/accounting/journals/${id}`);
    },

    async createJournalEntry(data: {
      accountingPeriodId: string;
      entryDate: string;
      journalType?: string;
      currencyCode?: string;
      exchangeRate?: string;
      referenceNo?: string;
      descriptionLo: string;
      descriptionEn?: string;
      lines: Array<{ accountId: string; costCenterId?: string | null; debitOriginal: string; creditOriginal: string; description?: string }>;
    }): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.createJournal(data);
      return apiFetch(ctx, '/api/erp/accounting/journals', { method: 'POST', body: JSON.stringify(data) });
    },

    async submitJournalEntry(id: string): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.getJournalById(id);
      return apiFetch(ctx, `/api/erp/accounting/journals/${id}/submit`, { method: 'POST' });
    },

    async reviewJournalEntry(id: string, notes?: string): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.getJournalById(id);
      return apiFetch(ctx, `/api/erp/accounting/journals/${id}/review`, { method: 'POST', body: JSON.stringify({ notes }) });
    },

    async approveJournalEntry(id: string, notes?: string): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.getJournalById(id);
      return apiFetch(ctx, `/api/erp/accounting/journals/${id}/approve`, { method: 'POST', body: JSON.stringify({ notes }) });
    },

    async postJournalEntry(id: string): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.postJournal(id);
      return apiFetch(ctx, `/api/erp/accounting/journals/${id}/post`, { method: 'POST' });
    },

    async reverseJournalEntry(id: string, reason: string, reversalDate?: string): Promise<JournalEntryRecord> {
      if (isDemo) return erpDemoStore.reverseJournal(id, reason);
      return apiFetch(ctx, `/api/erp/accounting/journals/${id}/reverse`, { method: 'POST', body: JSON.stringify({ reason, reversalDate }) });
    },

    async getOutboxSummary(): Promise<Record<string, unknown>> {
      if (isDemo) return { pendingCount: 0, processedCount: 0, failedCount: 0, deadLetterCount: 0, recent: [] };
      return apiFetch(ctx, '/api/erp/integration/outbox');
    },

    async processOutboxBatch(limit = 25): Promise<Record<string, unknown>> {
      if (isDemo) return { processed: 0, failed: 0, deadLettered: 0 };
      return apiFetch(ctx, '/api/erp/integration/outbox/process', { method: 'POST', body: JSON.stringify({ limit }) });
    },

    async listPostingRules(): Promise<PostingRuleRecord[]> {
      if (isDemo) return erpDemoStore.listPostingRules();
      return apiFetch(ctx, '/api/erp/accounting/posting-rules');
    },

    async createPostingRule(data: {
      ruleCode: string;
      sourceEventType: string;
      nameLo: string;
      nameEn: string;
      debitAccountId?: string | null;
      creditAccountId?: string | null;
    }): Promise<PostingRuleRecord> {
      if (isDemo) return erpDemoStore.createPostingRule(data);
      return apiFetch(ctx, '/api/erp/accounting/posting-rules', { method: 'POST', body: JSON.stringify(data) });
    },

    async postPayrollRunToGl(data: {
      payrollRunId: string;
      accountingPeriodId: string;
      accounts: {
        salaryExpenseAccountId: string;
        employerSsoExpenseAccountId: string;
        netPayLiabilityAccountId: string;
        pitPayableAccountId: string;
        ssoPayableAccountId: string;
        otherDeductionsPayableAccountId?: string;
      };
    }): Promise<unknown> {
      if (isDemo) return { idempotentHit: false, message: 'Demo payroll GL posting preview' };
      return apiFetch(ctx, '/api/erp/accounting/payroll-post', { method: 'POST', body: JSON.stringify(data) });
    },

    async listBankAccounts(): Promise<BankAccountRecord[]> {
      if (isDemo) return erpDemoStore.listBanks();
      return apiFetch(ctx, '/api/erp/finance/banks');
    },

    async createBankAccount(data: {
      accountCode: string;
      bankName: string;
      branchName?: string;
      accountNameLo: string;
      accountNameEn?: string;
      accountNumberRaw: string;
      accountCategory?: 'BANK' | 'CASH_BOX';
      currencyCode?: string;
      officeId?: string | null;
      openingBalance?: string;
    }): Promise<BankAccountRecord> {
      if (isDemo) return erpDemoStore.createBank(data);
      return apiFetch(ctx, '/api/erp/finance/banks', { method: 'POST', body: JSON.stringify(data) });
    },

    async listCashTransactions(): Promise<CashTransactionRecord[]> {
      if (isDemo) return erpDemoStore.listCashTransactions();
      return apiFetch(ctx, '/api/erp/finance/cash-transactions');
    },

    async createCashTransaction(data: {
      transactionType: CashTransactionRecord['transactionType'];
      bankAccountId: string;
      transactionDate: string;
      amountOriginal: string;
      counterpartyName?: string;
      description?: string;
      referenceNo?: string;
    }): Promise<CashTransactionRecord> {
      if (isDemo) return erpDemoStore.createCashTransaction(data);
      return apiFetch(ctx, '/api/erp/finance/cash-transactions', { method: 'POST', body: JSON.stringify(data) });
    },

    async listPaymentRequests(): Promise<PaymentRequestRecord[]> {
      if (isDemo) return erpDemoStore.listPaymentRequests();
      return apiFetch(ctx, '/api/erp/finance/payment-requests');
    },

    async createPaymentRequest(data: {
      payeeName: string;
      requestedAmount: string;
      dueDate?: string | null;
      purpose: string;
      budgetLineId?: string | null;
    }): Promise<PaymentRequestRecord> {
      if (isDemo) return erpDemoStore.createPaymentRequest(data);
      return apiFetch(ctx, '/api/erp/finance/payment-requests', { method: 'POST', body: JSON.stringify(data) });
    },

    async decidePaymentRequest(id: string, decision: 'APPROVED' | 'REJECTED', reason?: string): Promise<PaymentRequestRecord> {
      if (isDemo) return erpDemoStore.decidePaymentRequest(id, decision, reason);
      return apiFetch(ctx, `/api/erp/finance/payment-requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
    },

    async listPayments(): Promise<PaymentRecord[]> {
      if (isDemo) return erpDemoStore.listPayments();
      return apiFetch(ctx, '/api/erp/finance/payments');
    },

    async confirmPaymentDisbursement(data: {
      paymentRequestId: string;
      bankAccountId: string;
      paymentMethod?: 'BANK_TRANSFER' | 'CASH' | 'CHEQUE';
      paymentDate: string;
      bankReferenceNo: string;
      notes?: string;
    }): Promise<PaymentRecord> {
      if (isDemo) return erpDemoStore.confirmPayment(data);
      return apiFetch(ctx, '/api/erp/finance/payments/confirm', { method: 'POST', body: JSON.stringify(data) });
    },

    async listCashAdvances(): Promise<CashAdvanceRecord[]> {
      if (isDemo) return erpDemoStore.listAdvances();
      return apiFetch(ctx, '/api/erp/finance/advances');
    },

    async createCashAdvance(data: { advanceDate: string; expectedSettlementDate?: string | null; amountBase: string; purpose: string }): Promise<CashAdvanceRecord> {
      if (isDemo) return erpDemoStore.createAdvance(data);
      return apiFetch(ctx, '/api/erp/finance/advances', { method: 'POST', body: JSON.stringify(data) });
    },

    async listBankReconciliations(): Promise<Array<Record<string, unknown>>> {
      if (isDemo) return erpDemoStore.listReconciliations();
      return apiFetch(ctx, '/api/erp/finance/reconciliations');
    },

    async createBankReconciliation(data: { bankAccountId: string; statementDate: string; statementClosingBalance: string; notes?: string }): Promise<unknown> {
      if (isDemo) return erpDemoStore.createReconciliation(data);
      return apiFetch(ctx, '/api/erp/finance/reconciliations', { method: 'POST', body: JSON.stringify(data) });
    },

    async listBudgets(): Promise<BudgetRecord[]> {
      if (isDemo) return erpDemoStore.listBudgets();
      return apiFetch(ctx, '/api/erp/budgets');
    },

    async createBudget(data: {
      budgetCode: string;
      fiscalYearId: string;
      nameLo: string;
      nameEn: string;
      budgetScope?: 'ANNUAL' | 'DEPARTMENT' | 'OFFICE' | 'PROJECT';
      officeId?: string | null;
      departmentId?: string | null;
      lines: Array<{ accountId: string; lineNameLo: string; lineNameEn?: string; allocatedBase: string }>;
    }): Promise<BudgetRecord> {
      if (isDemo) return erpDemoStore.createBudget(data);
      return apiFetch(ctx, '/api/erp/budgets', { method: 'POST', body: JSON.stringify(data) });
    },

    async reviseBudgetLine(lineId: string, deltaAmountBase: string, reason: string): Promise<unknown> {
      if (isDemo) return { ok: true };
      return apiFetch(ctx, `/api/erp/budgets/lines/${lineId}/revise`, { method: 'POST', body: JSON.stringify({ deltaAmountBase, reason }) });
    },

    async listCustomers(): Promise<CustomerRecord[]> {
      if (isDemo) return erpDemoStore.listCustomers();
      return apiFetch(ctx, '/api/erp/crm/customers');
    },

    async getCustomer360(id: string): Promise<{
      customer: CustomerRecord;
      contacts: Array<Record<string, unknown>>;
      opportunities: SalesOpportunityRecord[];
      activities: SalesActivityRecord[];
      quotations: QuotationRecord[];
      salesOrders: SalesOrderRecord[];
      invoices: CustomerInvoiceRecord[];
    }> {
      if (isDemo) return erpDemoStore.getCustomer360(id);
      return apiFetch(ctx, `/api/erp/crm/customers/${id}`);
    },

    async createCustomer(data: { customerCode: string; nameLo: string; nameEn?: string; customerType?: string; taxId?: string; phone?: string; email?: string; address?: string; creditLimitBase?: string; paymentTermsDays?: number }): Promise<CustomerRecord> {
      if (isDemo) return erpDemoStore.createCustomer(data);
      return apiFetch(ctx, '/api/erp/crm/customers', { method: 'POST', body: JSON.stringify(data) });
    },

    async listProspects(): Promise<ProspectRecord[]> {
      if (isDemo) return erpDemoStore.listProspects();
      return apiFetch(ctx, '/api/erp/crm/prospects');
    },

    async createProspect(data: { companyName: string; contactName?: string; phone?: string; email?: string; source?: string; estimatedValueBase?: string; notes?: string }): Promise<ProspectRecord> {
      if (isDemo) return erpDemoStore.createProspect(data);
      return apiFetch(ctx, '/api/erp/crm/prospects', { method: 'POST', body: JSON.stringify(data) });
    },

    async convertProspectToCustomer(id: string): Promise<CustomerRecord> {
      if (isDemo) return erpDemoStore.convertProspect(id);
      return apiFetch(ctx, `/api/erp/crm/prospects/${id}/convert`, { method: 'POST' });
    },

    async listOpportunities(): Promise<SalesOpportunityRecord[]> {
      if (isDemo) return erpDemoStore.listOpportunities();
      return apiFetch(ctx, '/api/erp/crm/opportunities');
    },

    async createOpportunity(data: { customerId?: string | null; prospectId?: string | null; titleLo: string; titleEn?: string; stage?: SalesOpportunityRecord['stage']; probabilityPercent?: number; expectedValueBase?: string; expectedCloseDate?: string | null }): Promise<SalesOpportunityRecord> {
      if (isDemo) return erpDemoStore.createOpportunity(data);
      return apiFetch(ctx, '/api/erp/crm/opportunities', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateOpportunityStage(id: string, stage: SalesOpportunityRecord['stage'], lossReason?: string): Promise<SalesOpportunityRecord> {
      if (isDemo) return erpDemoStore.updateOpportunityStage(id, stage);
      return apiFetch(ctx, `/api/erp/crm/opportunities/${id}/stage`, { method: 'PATCH', body: JSON.stringify({ stage, lossReason }) });
    },

    async listSalesActivities(): Promise<SalesActivityRecord[]> {
      if (isDemo) return erpDemoStore.listActivities();
      return apiFetch(ctx, '/api/erp/crm/activities');
    },

    async createSalesActivity(data: { customerId?: string | null; opportunityId?: string | null; activityType?: 'CALL' | 'MEETING' | 'SITE_VISIT' | 'EMAIL' | 'FOLLOW_UP'; subject: string; activityDate: string; notes?: string; nextFollowUpDate?: string | null }): Promise<SalesActivityRecord> {
      if (isDemo) return erpDemoStore.createActivity(data);
      return apiFetch(ctx, '/api/erp/crm/activities', { method: 'POST', body: JSON.stringify(data) });
    },

    async listQuotations(): Promise<QuotationRecord[]> {
      if (isDemo) return erpDemoStore.listQuotations();
      return apiFetch(ctx, '/api/erp/sales/quotations');
    },

    async createQuotation(data: { customerId: string; quotationDate: string; validUntil: string; termsNotes?: string; lines: Array<{ description: string; uomCode?: string; quantity: string; unitPrice: string; taxRatePercent?: string }> }): Promise<QuotationRecord> {
      if (isDemo) return erpDemoStore.createQuotation(data);
      return apiFetch(ctx, '/api/erp/sales/quotations', { method: 'POST', body: JSON.stringify(data) });
    },

    async listSalesOrders(): Promise<SalesOrderRecord[]> {
      if (isDemo) return erpDemoStore.listSalesOrders();
      return apiFetch(ctx, '/api/erp/sales/orders');
    },

    async createSalesOrder(data: { customerId: string; quotationId?: string | null; orderDate: string; expectedDeliveryDate?: string | null; flyAshDispatchRef?: string; lines: Array<{ description: string; uomCode?: string; quantity: string; unitPrice: string; taxRatePercent?: string }> }): Promise<SalesOrderRecord> {
      if (isDemo) return erpDemoStore.createSalesOrder(data);
      return apiFetch(ctx, '/api/erp/sales/orders', { method: 'POST', body: JSON.stringify(data) });
    },

    async listCustomerInvoices(): Promise<CustomerInvoiceRecord[]> {
      if (isDemo) return erpDemoStore.listCustomerInvoices();
      return apiFetch(ctx, '/api/erp/sales/invoices');
    },

    async createCustomerInvoice(data: { customerId: string; salesOrderId?: string | null; invoiceDate: string; dueDate: string; notes?: string; lines: Array<{ description: string; uomCode?: string; quantity: string; unitPrice: string; taxRatePercent?: string }> }): Promise<CustomerInvoiceRecord> {
      if (isDemo) return erpDemoStore.createCustomerInvoice(data);
      return apiFetch(ctx, '/api/erp/sales/invoices', { method: 'POST', body: JSON.stringify(data) });
    },

    async allocateCustomerReceipt(invoiceId: string, data: { allocationDate: string; allocatedAmountBase: string; referenceNo?: string }): Promise<unknown> {
      if (isDemo) return erpDemoStore.allocateReceipt(invoiceId, data.allocatedAmountBase);
      return apiFetch(ctx, `/api/erp/sales/invoices/${invoiceId}/receipt`, { method: 'POST', body: JSON.stringify(data) });
    },

    async createCreditNote(invoiceId: string, data: { issueDate: string; amountBase: string; reason: string }): Promise<unknown> {
      if (isDemo) return { ok: true };
      return apiFetch(ctx, `/api/erp/sales/invoices/${invoiceId}/credit-note`, { method: 'POST', body: JSON.stringify(data) });
    },

    async listSuppliers(): Promise<SupplierRecord[]> {
      if (isDemo) return erpDemoStore.listSuppliers();
      return apiFetch(ctx, '/api/erp/procurement/suppliers');
    },

    async createSupplier(data: { supplierCode: string; nameLo: string; nameEn?: string; category?: string; taxId?: string; phone?: string; email?: string; paymentTermsDays?: number; bankName?: string; bankAccountRaw?: string }): Promise<SupplierRecord> {
      if (isDemo) return erpDemoStore.createSupplier(data);
      return apiFetch(ctx, '/api/erp/procurement/suppliers', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateSupplierBankDetails(id: string, bankName: string, bankAccountRaw: string): Promise<SupplierRecord> {
      if (isDemo) throw new Error('Step-Up MFA protected supplier bank editing requires live sign-in.');
      return apiFetch(ctx, `/api/erp/procurement/suppliers/${id}/bank`, { method: 'PATCH', body: JSON.stringify({ bankName, bankAccountRaw }) });
    },

    async listPurchaseRequests(): Promise<PurchaseRequestRecord[]> {
      if (isDemo) return erpDemoStore.listPurchaseRequests();
      return apiFetch(ctx, '/api/erp/procurement/requests');
    },

    async createPurchaseRequest(data: { requestDate: string; neededByDate?: string | null; titleLo: string; titleEn?: string; justification: string; budgetLineId?: string | null; lines: Array<{ description: string; uomCode?: string; quantity: string; estimatedUnitPrice: string }> }): Promise<PurchaseRequestRecord> {
      if (isDemo) return erpDemoStore.createPurchaseRequest(data);
      return apiFetch(ctx, '/api/erp/procurement/requests', { method: 'POST', body: JSON.stringify(data) });
    },

    async decidePurchaseRequest(id: string, decision: 'APPROVED' | 'REJECTED', reason?: string): Promise<PurchaseRequestRecord> {
      if (isDemo) return erpDemoStore.decidePurchaseRequest(id, decision);
      return apiFetch(ctx, `/api/erp/procurement/requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
    },

    async listRfqs(): Promise<RfqRecord[]> {
      if (isDemo) return erpDemoStore.listRfqs();
      return apiFetch(ctx, '/api/erp/procurement/rfqs');
    },

    async createRfq(data: { purchaseRequestId?: string | null; issueDate: string; closingDate: string; titleLo: string; titleEn?: string; invitedSupplierIds?: string[] }): Promise<RfqRecord> {
      if (isDemo) return erpDemoStore.createRfq(data);
      return apiFetch(ctx, '/api/erp/procurement/rfqs', { method: 'POST', body: JSON.stringify(data) });
    },

    async listPurchaseOrders(): Promise<PurchaseOrderRecord[]> {
      if (isDemo) return erpDemoStore.listPurchaseOrders();
      return apiFetch(ctx, '/api/erp/procurement/orders');
    },

    async createPurchaseOrder(data: { supplierId: string; purchaseRequestId?: string | null; budgetLineId?: string | null; orderDate: string; expectedDeliveryDate?: string | null; notes?: string; lines: Array<{ productId?: string | null; description: string; uomCode?: string; orderedQuantity: string; unitPrice: string; taxRatePercent?: string }> }): Promise<PurchaseOrderRecord> {
      if (isDemo) return erpDemoStore.createPurchaseOrder(data);
      return apiFetch(ctx, '/api/erp/procurement/orders', { method: 'POST', body: JSON.stringify(data) });
    },

    async listGoodsReceipts(): Promise<GoodsReceiptRecord[]> {
      if (isDemo) return erpDemoStore.listGoodsReceipts();
      return apiFetch(ctx, '/api/erp/procurement/receipts');
    },

    async createGoodsReceipt(data: { purchaseOrderId: string; warehouseId?: string | null; receiptDate: string; deliveryNoteRef?: string; inspectionStatus?: 'PENDING' | 'PASSED' | 'PARTIAL_REJECT' | 'REJECTED'; notes?: string; lines: Array<{ productId?: string | null; acceptedQuantity: string; rejectedQuantity?: string; unitCostBase: string }> }): Promise<GoodsReceiptRecord> {
      if (isDemo) return erpDemoStore.createGoodsReceipt(data);
      return apiFetch(ctx, '/api/erp/procurement/receipts', { method: 'POST', body: JSON.stringify(data) });
    },

    async listSupplierInvoices(): Promise<SupplierInvoiceRecord[]> {
      if (isDemo) return erpDemoStore.listSupplierInvoices();
      return apiFetch(ctx, '/api/erp/finance/payables');
    },

    async createSupplierInvoice(data: { invoiceNumber: string; supplierId: string; purchaseOrderId?: string | null; goodsReceiptId?: string | null; budgetLineId?: string | null; invoiceDate: string; dueDate: string; subtotalBase: string; taxBase?: string; invoicedQuantity?: string; notes?: string }): Promise<SupplierInvoiceRecord> {
      if (isDemo) return erpDemoStore.createSupplierInvoice(data);
      return apiFetch(ctx, '/api/erp/finance/payables', { method: 'POST', body: JSON.stringify(data) });
    },

    async approveSupplierInvoiceException(invoiceId: string, reason: string): Promise<SupplierInvoiceRecord> {
      if (isDemo) throw new Error('AP exception approval requires live sign-in with Step-Up MFA.');
      return apiFetch(ctx, `/api/erp/finance/payables/${invoiceId}/approve-exception`, { method: 'POST', body: JSON.stringify({ reason }) });
    },

    async allocateSupplierPayment(invoiceId: string, data: { allocationDate: string; allocatedAmountBase: string; referenceNo?: string }): Promise<unknown> {
      if (isDemo) return erpDemoStore.allocatePayable(invoiceId, data.allocatedAmountBase);
      return apiFetch(ctx, `/api/erp/finance/payables/${invoiceId}/allocate`, { method: 'POST', body: JSON.stringify(data) });
    },

    async listInventoryProducts(): Promise<{ products: ProductRecord[]; categories: Array<Record<string, unknown>>; uoms: Array<Record<string, unknown>> }> {
      if (isDemo) return erpDemoStore.listProducts();
      return apiFetch(ctx, '/api/erp/inventory/products');
    },

    async createInventoryProduct(data: { sku: string; nameLo: string; nameEn: string; baseUomCode?: string; itemType?: string; valuationMethod?: 'WEIGHTED_AVERAGE' | 'FIFO'; trackBatchLot?: boolean; allowNegativeStock?: boolean; minStockLevel?: string; reorderPoint?: string; description?: string }): Promise<ProductRecord> {
      if (isDemo) return erpDemoStore.createProduct(data);
      return apiFetch(ctx, '/api/erp/inventory/products', { method: 'POST', body: JSON.stringify(data) });
    },

    async listWarehousesAndBalances(): Promise<{ warehouses: WarehouseRecord[]; balances: StockBalanceRecord[] }> {
      if (isDemo) return erpDemoStore.listWarehouses();
      return apiFetch(ctx, '/api/erp/inventory/warehouses');
    },

    async createWarehouse(data: { officeId: string; code: string; nameLo: string; nameEn: string; warehouseType?: string; address?: string }): Promise<WarehouseRecord> {
      if (isDemo) return erpDemoStore.createWarehouse(data);
      return apiFetch(ctx, '/api/erp/inventory/warehouses', { method: 'POST', body: JSON.stringify(data) });
    },

    async listStockMovements(): Promise<StockMovementRecord[]> {
      if (isDemo) return erpDemoStore.listStockMovements();
      return apiFetch(ctx, '/api/erp/inventory/movements');
    },

    async postStockMovement(data: { movementType: 'RECEIPT' | 'ISSUE' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'RETURN_IN' | 'RETURN_OUT'; productId: string; warehouseId: string; movementDate: string; quantityDelta: string; inboundUnitCostBase?: string; reason?: string }): Promise<StockMovementRecord> {
      if (isDemo) return erpDemoStore.postStockMovement(data);
      return apiFetch(ctx, '/api/erp/inventory/movements', { method: 'POST', body: JSON.stringify(data) });
    },

    async listStockTransfers(): Promise<StockTransferRecord[]> {
      if (isDemo) return erpDemoStore.listStockTransfers();
      return apiFetch(ctx, '/api/erp/inventory/transfers');
    },

    async createStockTransfer(data: { fromWarehouseId: string; toWarehouseId: string; productId: string; quantity: string; transferDate: string; notes?: string; stageOnly?: boolean; immediateComplete?: boolean }): Promise<StockTransferRecord> {
      if (isDemo) return erpDemoStore.createStockTransfer(data);
      return apiFetch(ctx, '/api/erp/inventory/transfers', { method: 'POST', body: JSON.stringify(data) });
    },

    async dispatchStockTransfer(id: string): Promise<StockTransferRecord> {
      if (isDemo) throw new Error('Staged stock transfer dispatch requires live sign-in.');
      return apiFetch(ctx, `/api/erp/inventory/transfers/${id}/dispatch`, { method: 'POST' });
    },

    async receiveStockTransfer(id: string, notes?: string): Promise<StockTransferRecord> {
      if (isDemo) throw new Error('Staged stock transfer receipt requires live sign-in.');
      return apiFetch(ctx, `/api/erp/inventory/transfers/${id}/receive`, { method: 'POST', body: JSON.stringify({ notes }) });
    },

    async listStockCounts(): Promise<StockCountRecord[]> {
      if (isDemo) return erpDemoStore.listStockCounts();
      return apiFetch(ctx, '/api/erp/inventory/counts');
    },

    async createStockCount(data: { warehouseId: string; productId: string; countDate: string; countedQuantity: string; reason: string; applyAdjustment?: boolean }): Promise<StockCountRecord> {
      if (isDemo) return erpDemoStore.createStockCount(data);
      return apiFetch(ctx, '/api/erp/inventory/counts', { method: 'POST', body: JSON.stringify(data) });
    },

    async generateErpReport(
      reportCode: ErpReportCode,
      filters?: { startDate?: string; endDate?: string; officeId?: string; departmentId?: string; accountId?: string; customerId?: string; supplierId?: string },
    ): Promise<ErpReportResponse> {
      if (isDemo) return erpDemoStore.generateReport(reportCode);
      const q = new URLSearchParams();
      if (filters?.startDate) q.set('startDate', filters.startDate);
      if (filters?.endDate) q.set('endDate', filters.endDate);
      if (filters?.officeId) q.set('officeId', filters.officeId);
      if (filters?.departmentId) q.set('departmentId', filters.departmentId);
      if (filters?.accountId) q.set('accountId', filters.accountId);
      if (filters?.customerId) q.set('customerId', filters.customerId);
      if (filters?.supplierId) q.set('supplierId', filters.supplierId);
      const qs = q.toString();
      return apiFetch(ctx, `/api/erp/reports/${reportCode}${qs ? `?${qs}` : ''}`);
    },

    // ---- V4.1 Master Employee Import Center ----

    async listEmployeeImportBatches(): Promise<EmployeeImportBatchRecord[]> {
      if (isDemo) return hrmDemoStore.listEmployeeImportBatches();
      return apiFetch(ctx, '/api/hrm/employee-imports');
    },

    async uploadEmployeeImportFile(
      file: File,
      expectedHeadcount = 103,
      onProgress?: (percent: number) => void,
    ): Promise<EmployeeImportBatchDetail> {
      if (isDemo) {
        onProgress?.(100);
        return hrmDemoStore.uploadEmployeeImportFile(file, expectedHeadcount);
      }
      const form = new FormData();
      form.append('file', file);
      form.append('expectedHeadcount', String(expectedHeadcount));
      return apiUploadMultipart<EmployeeImportBatchDetail>(
        ctx,
        '/api/hrm/employee-imports/upload',
        form,
        onProgress,
      );
    },

    async getEmployeeImportBatchDetail(batchId: string): Promise<EmployeeImportBatchDetail> {
      if (isDemo) return hrmDemoStore.getEmployeeImportBatchDetail(batchId);
      return apiFetch(ctx, `/api/hrm/employee-imports/${batchId}`);
    },

    async resolveEmployeeImportRow(
      batchId: string,
      rowId: string,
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
      },
    ): Promise<{ batch: EmployeeImportBatchRecord; row: EmployeeImportStagingRowRecord }> {
      if (isDemo) return hrmDemoStore.resolveEmployeeImportRow(batchId, rowId, patch);
      return apiFetch(ctx, `/api/hrm/employee-imports/${batchId}/rows/${rowId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },

    async commitEmployeeImportBatch(
      batchId: string,
      rowIds?: string[],
    ): Promise<EmployeeImportCommitResult> {
      if (isDemo) return hrmDemoStore.commitEmployeeImportBatch(batchId, rowIds);
      return apiFetch(ctx, `/api/hrm/employee-imports/${batchId}/commit`, {
        method: 'POST',
        body: JSON.stringify(rowIds && rowIds.length > 0 ? { rowIds } : {}),
      });
    },

    async downloadEmployeeImportTemplate(): Promise<void> {
      if (isDemo) {
        const csvContent = [
          'Employee Code,Full Name (Lao),Full Name (English),Department,Office Location,Position (Lao),Official Email,Hire Date',
          'LHSE-DEMO-01,ທ່ານ ຕົວຢ່າງ ພະນັກງານ,Demo Employee,ADM-FIN,VTE-HQ,ວິຊາການ,demo.staff@lhse.la,2026-01-01',
        ].join('\n');
        const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'LHSE_Employee_Import_Demo_Template.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        return;
      }
      const token = await ctx.getToken(false);
      if (!token) {
        throw new ApiError('Authentication required.', 401, 'AUTH_REQUIRED');
      }
      const response = await fetch('/api/hrm/employee-imports/template', {
        headers: {
          Authorization: `Bearer ${token}`,
          ...(activeMemorySessionId ? { 'X-LHSE-Session-Id': activeMemorySessionId } : {}),
          ...(activeMemorySessionToken ? { 'X-LHSE-Session-Token': activeMemorySessionToken } : {}),
        },
      });
      if (!response.ok) {
        throw new ApiError('Unable to download Excel import template.', response.status);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'LHSE_Employee_Master_Import_Template_V4.1.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },

    // ---- V4.2 Lao Labour Law Leave Management & Balance Engine ----

    async getLeaveOverviewV42(year?: number): Promise<LeaveOverviewPayload> {
      if (isDemo) return leaveDemoStore.getOverview(year ?? 2026);
      return apiFetch(ctx, `/api/hrm/leave/v42/overview${year ? `?year=${year}` : ''}`);
    },

    async listLeaveTypesV42(): Promise<CompliantLeaveTypeView[]> {
      if (isDemo) return leaveDemoStore.listCompliantTypes();
      return apiFetch(ctx, '/api/hrm/leave/v42/types');
    },

    async listLeavePoliciesV42(): Promise<LeavePolicyVersionRecord[]> {
      if (isDemo) return leaveDemoStore.listPolicies();
      return apiFetch(ctx, '/api/hrm/leave/v42/policies');
    },

    async createLeavePolicyV42(data: Record<string, unknown>): Promise<LeavePolicyVersionRecord> {
      if (isDemo) {
        return leaveDemoStore.createPolicyVersion(
          data as Partial<LeavePolicyVersionRecord> & { leaveTypeId: string; leaveTypeCode: string },
        );
      }
      return apiFetch(ctx, '/api/hrm/leave/v42/policies', { method: 'POST', body: JSON.stringify(data) });
    },

    async verifyLeavePolicyV42(
      policyId: string,
      data: { verificationStatus: 'HR_LEGAL_APPROVED' | 'LEGAL_REVIEW_REQUIRED'; notes: string; activateNow: boolean },
    ): Promise<LeavePolicyVersionRecord> {
      if (isDemo) return leaveDemoStore.verifyPolicyVersion(policyId, data.verificationStatus, data.notes, data.activateNow);
      return apiFetch(ctx, `/api/hrm/leave/v42/policies/${policyId}/verify`, { method: 'POST', body: JSON.stringify(data) });
    },

    async listEmployeeWorkSchedulesV42(): Promise<EmployeeWorkScheduleRecord[]> {
      if (isDemo) return leaveDemoStore.listWorkSchedules();
      return apiFetch(ctx, '/api/hrm/leave/v42/work-schedules');
    },

    async upsertEmployeeWorkScheduleV42(
      employeeId: string,
      data: {
        employmentClassification: EmployeeWorkScheduleRecord['employmentClassification'];
        workDaysMask: string;
        standardDailyMinutes: number;
        hazardClassification: EmployeeWorkScheduleRecord['hazardClassification'];
        gender: EmployeeWorkScheduleRecord['gender'];
        reportingManagerEmployeeId?: string | null;
      },
    ): Promise<EmployeeWorkScheduleRecord> {
      if (isDemo) return leaveDemoStore.upsertWorkSchedule(employeeId, data);
      return apiFetch(ctx, `/api/hrm/leave/v42/work-schedules/${employeeId}`, { method: 'PUT', body: JSON.stringify(data) });
    },

    async previewLeaveV42(data: {
      employeeId: string;
      leaveTypeId: string;
      startDate: string;
      endDate: string;
      durationMode: LeaveDurationMode;
      hourlyHours?: number | null;
      personalEventType?: PersonalLeaveLegalEvent | null;
    }): Promise<LeaveCalculationPreview> {
      if (isDemo) return leaveDemoStore.previewLeave(data);
      return apiFetch(ctx, '/api/hrm/leave/v42/preview', { method: 'POST', body: JSON.stringify(data) });
    },

    async listLeaveRequestsV42(filters?: { status?: string; year?: number }): Promise<LeaveRequestDetailedRecord[]> {
      if (isDemo) {
        const all = leaveDemoStore.listRequests();
        return all.filter(
          (r) =>
            (!filters?.status || filters.status === 'ALL' || r.status === filters.status) &&
            (!filters?.year || r.startDate.startsWith(String(filters.year))),
        );
      }
      const q = new URLSearchParams();
      if (filters?.status) q.set('status', filters.status);
      if (filters?.year) q.set('year', String(filters.year));
      const qs = q.toString();
      return apiFetch(ctx, `/api/hrm/leave/v42/requests${qs ? `?${qs}` : ''}`);
    },

    async createLeaveRequestV42(data: {
      employeeId: string;
      leaveTypeId: string;
      startDate: string;
      endDate: string;
      durationMode: LeaveDurationMode;
      hourlyHours?: number | null;
      personalEventType?: PersonalLeaveLegalEvent | null;
      reason: string;
      saveAsDraft: boolean;
      isEmergency?: boolean;
    }): Promise<LeaveRequestDetailedRecord> {
      if (isDemo) return leaveDemoStore.createRequest(data);
      return apiFetch(ctx, '/api/hrm/leave/v42/requests', { method: 'POST', body: JSON.stringify(data) });
    },

    async updateLeaveDraftV42(
      requestId: string,
      data: {
        startDate?: string;
        endDate?: string;
        durationMode?: LeaveDurationMode;
        hourlyHours?: number | null;
        reason?: string;
        submitNow?: boolean;
      },
    ): Promise<LeaveRequestDetailedRecord> {
      if (isDemo) return leaveDemoStore.updateDraft(requestId, data);
      return apiFetch(ctx, `/api/hrm/leave/v42/requests/${requestId}`, { method: 'PATCH', body: JSON.stringify(data) });
    },

    async withdrawLeaveRequestV42(requestId: string, reason: string): Promise<LeaveRequestDetailedRecord> {
      if (isDemo) return leaveDemoStore.withdrawRequest(requestId, reason);
      return apiFetch(ctx, `/api/hrm/leave/v42/requests/${requestId}/withdraw`, { method: 'POST', body: JSON.stringify({ reason }) });
    },

    async decideLeaveRequestV42(
      requestId: string,
      data: {
        action: LeaveApprovalDecisionAction;
        comment: string;
        delegatedToUserId?: string | null;
        partialCancelDates?: string[];
        expectedVersion?: number;
      },
    ): Promise<LeaveRequestDetailedRecord> {
      if (isDemo) return leaveDemoStore.decideRequest(requestId, data.action, data.comment, data.partialCancelDates);
      return apiFetch(ctx, `/api/hrm/leave/v42/requests/${requestId}/decision`, { method: 'POST', body: JSON.stringify(data) });
    },

    async uploadLeaveAttachmentV42(
      requestId: string,
      file: File,
      documentCategory: LeaveAttachmentRecord['documentCategory'],
    ): Promise<LeaveAttachmentRecord> {
      if (isDemo) return leaveDemoStore.uploadAttachment(requestId, file, documentCategory);
      const form = new FormData();
      form.append('file', file);
      form.append('documentCategory', documentCategory);
      return apiUploadMultipart<LeaveAttachmentRecord>(ctx, `/api/hrm/leave/v42/requests/${requestId}/attachments`, form);
    },

    async listLeaveBalancesV42(year?: number): Promise<LeaveBalanceDetailedRecord[]> {
      if (isDemo) return leaveDemoStore.listBalances(year ?? 2026);
      return apiFetch(ctx, `/api/hrm/leave/v42/balances${year ? `?year=${year}` : ''}`);
    },

    async listLeaveLedgerV42(filters?: { employeeId?: string; leaveYear?: number }): Promise<LeaveBalanceLedgerRecord[]> {
      if (isDemo) return leaveDemoStore.listLedger(filters);
      const q = new URLSearchParams();
      if (filters?.employeeId) q.set('employeeId', filters.employeeId);
      if (filters?.leaveYear) q.set('year', String(filters.leaveYear));
      const qs = q.toString();
      return apiFetch(ctx, `/api/hrm/leave/v42/ledger${qs ? `?${qs}` : ''}`);
    },

    async generateLeaveEntitlementsV42(leaveYear: number, leaveTypeCode = 'ANNUAL_LEAVE'): Promise<{
      leaveYear: number;
      leaveTypeCode: string;
      grantedCount: number;
      ineligibleCount: number;
      flaggedHrCount: number;
    }> {
      if (isDemo) return leaveDemoStore.generateEntitlements(leaveYear, leaveTypeCode);
      return apiFetch(ctx, '/api/hrm/leave/v42/entitlements/generate', {
        method: 'POST',
        body: JSON.stringify({ leaveYear, leaveTypeCode }),
      });
    },

    async listLeaveAdjustmentsV42(): Promise<LeaveAdjustmentRecord[]> {
      if (isDemo) return leaveDemoStore.listAdjustments();
      return apiFetch(ctx, '/api/hrm/leave/v42/adjustments');
    },

    async createLeaveAdjustmentV42(data: {
      employeeId: string;
      leaveTypeId: string;
      leaveYear: number;
      adjustmentType: LeaveAdjustmentRecord['adjustmentType'];
      deltaDays: number;
      reason: string;
    }): Promise<LeaveAdjustmentRecord> {
      if (isDemo) return leaveDemoStore.createAdjustment(data);
      return apiFetch(ctx, '/api/hrm/leave/v42/adjustments', { method: 'POST', body: JSON.stringify(data) });
    },

    async decideLeaveAdjustmentV42(id: string, decision: 'APPROVED' | 'REJECTED', reason: string): Promise<LeaveAdjustmentRecord> {
      if (isDemo) return leaveDemoStore.decideAdjustment(id, decision, reason);
      return apiFetch(ctx, `/api/hrm/leave/v42/adjustments/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
    },

    async listLeaveAttendanceConflictsV42(): Promise<LeaveAttendanceConflictRecord[]> {
      if (isDemo) return leaveDemoStore.listAttendanceConflicts();
      return apiFetch(ctx, '/api/hrm/leave/v42/attendance-conflicts');
    },

    async listLeavePayrollImpactV42(year?: number): Promise<LeavePayrollImpactRow[]> {
      if (isDemo) return leaveDemoStore.listPayrollImpact(year ?? 2026);
      return apiFetch(ctx, `/api/hrm/leave/v42/payroll-impact${year ? `?year=${year}` : ''}`);
    },

    async listLeaveNotificationsV42(): Promise<LeaveNotificationOutboxRecord[]> {
      if (isDemo) return leaveDemoStore.listNotifications();
      return apiFetch(ctx, '/api/hrm/leave/v42/notifications');
    },

    async generateLeaveReportV42(reportCode: LeaveReportCode, year?: number): Promise<LeaveReportResult> {
      if (isDemo) return leaveDemoStore.generateReport(reportCode, year ?? 2026);
      return apiFetch(ctx, `/api/hrm/leave/v42/reports/${reportCode}${year ? `?year=${year}` : ''}`);
    },

    async downloadLeaveReportExcelV42(reportCode: LeaveReportCode, year = 2026): Promise<void> {
      if (isDemo) {
        const rep = leaveDemoStore.generateReport(reportCode, year);
        const headers = rep.columns.map((c) => `"${(c.labelLo + ' (' + c.labelEn + ')').replace(/"/g, '""')}"`).join(',');
        const lines = rep.rows.map((r) =>
          rep.columns
            .map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`)
            .join(','),
        );
        const csv = `\uFEFF${headers}\n${lines.join('\n')}`;
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `LHSE_Leave_${reportCode}_${year}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        return;
      }
      const token = await ctx.getToken(false);
      if (!token) throw new ApiError('Authentication required.', 401, 'AUTH_REQUIRED');
      const response = await fetch(`/api/hrm/leave/v42/reports/${reportCode}/export?year=${year}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          ...(activeMemorySessionId ? { 'X-LHSE-Session-Id': activeMemorySessionId } : {}),
          ...(activeMemorySessionToken ? { 'X-LHSE-Session-Token': activeMemorySessionToken } : {}),
        },
      });
      if (!response.ok) throw new ApiError('Failed to export leave workbook.', response.status);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `LHSE_Leave_${reportCode}_${year}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },

    // --- Server-Side Gemini AI Employee Intelligence ---
    async analyzeEmployeesWithAi(
      previewContext: SafeAiWorkforceContext,
      lang: 'lo' | 'en',
    ): Promise<EmployeeAiInsightPayload> {
      if (!isDemo) {
        return apiFetch(ctx, '/api/ai/employees/analyze', {
          method: 'POST',
          body: JSON.stringify({ lang }),
        });
      }
      const res = await fetch('/api/ai/employees/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang, previewContext }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string } & EmployeeAiInsightPayload;
      if (!res.ok) {
        throw new ApiError(payload.error || 'AI workforce analysis failed.', res.status);
      }
      return payload;
    },

    async askEmployeesAi(
      previewContext: SafeAiWorkforceContext,
      question: string,
      lang: 'lo' | 'en',
    ): Promise<{ answer: string; generatedAt: string; model: string }> {
      if (!isDemo) {
        return apiFetch(ctx, '/api/ai/employees/ask', {
          method: 'POST',
          body: JSON.stringify({ lang, question }),
        });
      }
      const res = await fetch('/api/ai/employees/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang, question, previewContext }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        answer: string;
        generatedAt: string;
        model: string;
      };
      if (!res.ok) {
        throw new ApiError(payload.error || 'AI workforce Q&A failed.', res.status);
      }
      return payload;
    },
  };
}

export type EnterpriseApi = ReturnType<typeof createEnterpriseApi>;
