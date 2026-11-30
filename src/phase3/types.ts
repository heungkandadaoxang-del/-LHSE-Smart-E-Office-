import { RoleCode } from '../phase0/policyEngine.ts';

// ============================================================================
// PART A — V3.0 PRODUCTION SECURITY STATUS & CHECKPOINT TYPES
// ============================================================================

export type SecurityCheckState =
  | 'CONFIGURED'
  | 'CONNECTED'
  | 'IMPLEMENTED'
  | 'VERIFIED'
  | 'PARTIAL'
  | 'BLOCKED'
  | 'FAILED';

export interface SecurityStatusItem {
  id: string;
  category:
    | 'STORAGE'
    | 'MALWARE'
    | 'CRYPTO_KMS'
    | 'AUTH_SESSION'
    | 'AUDIT_DB'
    | 'DB_TRANSPORT'
    | 'BACKUP_RESTORE'
    | 'UAT_GATE'
    | 'ZKTECO'
    | 'FEATURE_GATE';
  titleLo: string;
  titleEn: string;
  status: SecurityCheckState;
  detail: string;
  checkedAt: string;
  evidence?: Record<string, unknown>;
}

export type EnterpriseFeatureKeyView =
  | 'hrm'
  | 'payroll'
  | 'zkteco_agent'
  | 'accounting'
  | 'finance'
  | 'budget'
  | 'crm'
  | 'procurement'
  | 'inventory';

export interface FeatureGateStatusView {
  feature: EnterpriseFeatureKeyView;
  appEnv: 'development' | 'staging' | 'production';
  allowed: boolean;
  flagValue: boolean;
  phase2UatApproved: boolean;
  phase3UatApproved: boolean;
  phase4UatApproved?: boolean;
  status: 'ENABLED' | 'LOCKED' | 'DISABLED';
  code: string;
  reason: string;
}

export interface ReleaseApprovalSummaryView {
  id: string;
  phaseCode: string;
  appVersion: string;
  environment: string;
  approvalType: string;
  approvedByEmail: string;
  approvedAt: string;
  notes: string;
  status: string;
}

export interface SecurityStatusSnapshot {
  version: string;
  environment: string;
  checkedAt: string;
  overallProductionReady: boolean;
  phase2OwnerUatStatus: 'PENDING' | 'APPROVED';
  phase3StagingUatStatus: 'PENDING' | 'APPROVED';
  phase4StagingUatStatus?: 'PENDING' | 'APPROVED';
  items: SecurityStatusItem[];
  featureGates?: {
    appEnv: 'development' | 'staging' | 'production';
    phase2UatApproved: boolean;
    phase3UatApproved: boolean;
    phase4UatApproved?: boolean;
    gates: Record<EnterpriseFeatureKeyView, FeatureGateStatusView>;
  };
  databaseTransport?: {
    mode: string;
    tlsEnabled: boolean;
    rejectUnauthorized: boolean;
    approvedForProduction: boolean;
    status: SecurityCheckState;
    detail: string;
  };
  databaseConnectivity?: {
    connected: boolean;
    latencyMs: number | null;
    checkedAt: string;
    status: SecurityCheckState;
    detail: string;
  };
  releaseApprovals?: ReleaseApprovalSummaryView[];
  auditDbRole: {
    runtimeRole: string;
    expectedRuntimeRole: string;
    auditTableOwner: string;
    runtimeIsOwner: boolean;
    runtimeIsSuperuser?: boolean;
    inheritedRoles?: string[];
    canUpdateAuditLogs: boolean;
    canDeleteAuditLogs: boolean;
    canTruncateAuditLogs?: boolean;
    canUpdateCheckpoints?: boolean;
    canDeleteCheckpoints?: boolean;
    immutableTriggersInstalled: boolean;
    trueDbImmutabilityEnforced: boolean;
    status: SecurityCheckState;
  };
  cryptoDomains: Array<{
    domain: string;
    envVar: string;
    configured: boolean;
    rotationKeyConfigured: boolean;
    status: SecurityCheckState;
  }>;
}

export interface ZktecoAgentRecord {
  id: string;
  organizationId: string;
  officeId: string;
  agentCode: string;
  agentName: string;
  authorizedDeviceIdsJson: string[];
  credentialKeyId: string;
  previousCredentialKeyId: string | null;
  previousSecretExpiresAt: string | null;
  allowedCidr: string;
  expiresAt: string;
  revokedAt: string | null;
  revocationReason: string | null;
  lastHeartbeatAt: string | null;
  lastSyncAt: string | null;
  status: string;
  version: number;
  createdAt: string;
}

export interface AuditCheckpointRecord {
  id: string;
  organizationId: string;
  latestAuditId: string | null;
  latestChainHash: string;
  chainedCount: number;
  signature: string;
  keyVersion: string;
  backupVerificationRef: string;
  capturedAt: string;
  status: string;
  signatureValid?: boolean;
}

// ============================================================================
// PART B — PHASE 3 HRM, ATTENDANCE, ZKTECO K50 & PAYROLL TYPES
// ============================================================================

export interface PositionRecord {
  id: string;
  organizationId: string;
  officeId: string | null;
  departmentId: string;
  code: string;
  titleLo: string;
  titleEn: string;
  gradeLevel: string;
  reportsToPositionId: string | null;
  headcountBudget: number;
  description: string;
  status: string;
  version: number;
  createdAt: string;
}

export interface EmploymentContractRecord {
  id: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  employeeId: string;
  positionId: string | null;
  contractNo: string;
  contractType: 'PERMANENT' | 'FIXED_TERM' | 'PROBATION' | 'CONSULTANT';
  startDate: string;
  endDate: string | null;
  probationEndDate: string | null;
  baseSalaryLak: string | null; // Null/redacted when caller lacks salary permission
  vaultDocumentId: string | null;
  notes: string;
  status: string;
  version: number;
  createdAt: string;
}

export interface EmployeePrivateProfileRecord {
  id: string;
  employeeId: string;
  dateOfBirth: string | null;
  gender: string;
  nationality: string;
  nationalIdMasked: string;
  passportNoMasked: string;
  socialSecurityNo: string;
  taxIdentificationNo: string;
  bankName: string;
  bankAccountMasked: string;
  residentialAddress: string;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactPhone: string;
  educationSummary: string;
  redacted?: boolean;
}

export interface AttendanceDeviceRecord {
  id: string;
  organizationId: string;
  officeId: string;
  deviceCode: string;
  deviceName: string;
  model: string;
  serialNumber: string;
  lanIpAddress: string;
  lanPort: number;
  agentEndpointUrl: string;
  syncMode: 'LOCAL_AGENT_PUSH' | 'MANUAL_BATCH_IMPORT';
  connectivityStatus: 'CONNECTED' | 'BLOCKED' | 'FAILED' | 'OFFLINE';
  lastSyncAt: string | null;
  lastHeartbeatAt: string | null;
  lastError: string;
  status: string;
}

export interface AttendanceDeviceMappingRecord {
  id: string;
  deviceId: string;
  employeeId: string;
  officeId: string;
  deviceUserPin: string;
  cardNumber: string;
  status: string;
}

export interface AttendanceImportBatchRecord {
  id: string;
  officeId: string;
  deviceId: string | null;
  batchCode: string;
  sourceType: 'ZKTECO_AGENT' | 'CSV_UPLOAD' | 'SYNTHETIC_TEST';
  totalRows: number;
  importedRows: number;
  duplicateRows: number;
  unmappedRows: number;
  errorRows: number;
  status: string;
  createdAt: string;
}

export interface ShiftDefinitionRecord {
  id: string;
  officeId: string | null;
  departmentId: string | null;
  code: string;
  nameLo: string;
  nameEn: string;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  breakMinutes: number;
  graceLateMinutes: number;
  graceEarlyLeaveMinutes: number;
  standardWorkMinutes: number;
  status: string;
}

export interface ShiftAssignmentRecord {
  id: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  shiftId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  workDaysMask: string;
  status: string;
}

export interface AttendanceDailyRecord {
  id: string;
  officeId: string;
  departmentId: string;
  employeeId: string;
  shiftId: string | null;
  workDate: string;
  firstCheckInAt: string | null;
  lastCheckOutAt: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  attendanceState:
    | 'PRESENT'
    | 'LATE'
    | 'EARLY_LEAVE'
    | 'MISSING_CHECKOUT'
    | 'ABSENT'
    | 'ON_LEAVE'
    | 'HOLIDAY'
    | 'BUSINESS_TRIP';
  sourceSummary: string;
  isAdjusted: boolean;
  status: string;
}

export interface AttendanceAdjustmentRecord {
  id: string;
  dailyRecordId: string;
  employeeId: string;
  adjustedCheckInAt: string | null;
  adjustedCheckOutAt: string | null;
  adjustedState: string;
  reason: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  status: string;
  createdAt: string;
}

export interface HolidayCalendarRecord {
  id: string;
  officeId: string | null;
  holidayDate: string;
  year: number;
  nameLo: string;
  nameEn: string;
  isPaidHoliday: boolean;
  isNational: boolean;
  status: string;
}

export interface LeaveTypeRecord {
  id: string;
  code: string;
  nameLo: string;
  nameEn: string;
  isPaid: boolean;
  requiresAttachment: boolean;
  allowHalfDay: boolean;
  status: string;
}

export interface LeavePolicyRecord {
  id: string;
  leaveTypeId: string;
  officeId: string | null;
  departmentId: string | null;
  policyNameLo: string;
  policyNameEn: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  annualEntitlementDays: string;
  accrualMethod: 'ANNUAL_UPFRONT' | 'MONTHLY_ACCRUAL' | 'PER_EVENT';
  maxCarryForwardDays: string;
  minNoticeDays: number;
  status: string;
}

export interface LeaveBalanceRecord {
  id: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  leaveTypeId: string;
  leaveYear: number;
  entitledDays: string;
  carriedForwardDays: string;
  usedDays: string;
  pendingDays: string;
  remainingDays: string;
}

export interface LeaveRequestRecord {
  id: string;
  requestCode: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  requesterUserId: string | null;
  leaveTypeId: string;
  workflowRequestId: string | null;
  startDate: string;
  endDate: string;
  totalDays: string;
  isHalfDay: boolean;
  reason: string;
  decisionByUserId: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  version: number;
  createdAt: string;
}

export interface OvertimeRequestRecord {
  id: string;
  requestCode: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  requesterUserId: string | null;
  workDate: string;
  startTime: string;
  endTime: string;
  requestedHours: string;
  rateCategory: string;
  rateMultiplier: string;
  reason: string;
  decisionByUserId: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  status: 'SUBMITTED' | 'APPROVED' | 'VERIFIED' | 'REJECTED' | 'CANCELLED';
  version: number;
  createdAt: string;
}

export interface OvertimeRecordEntry {
  id: string;
  overtimeRequestId: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  workDate: string;
  approvedHours: string;
  actualAttendanceOtHours: string;
  verifiedHours: string;
  rateCategory: string;
  rateMultiplier: string;
  status: string;
}

export interface SalaryStructureRecord {
  id: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  baseSalaryLak: string;
  currency: string;
  payFrequency: string;
  workingDaysPerMonth: number;
  workingHoursPerDay: string;
  ssoCapLak: string;
  ssoEmployeeRatePercent: string;
  ssoEmployerRatePercent: string;
  isCurrent: boolean;
  status: string;
  components?: SalaryComponentRecord[];
}

export interface SalaryComponentRecord {
  id: string;
  salaryStructureId: string;
  componentCode: string;
  nameLo: string;
  nameEn: string;
  componentType: 'ALLOWANCE' | 'BONUS' | 'DEDUCTION';
  amountLak: string;
  isTaxable: boolean;
  isSsoEligible: boolean;
}

export type PayrollRunStatus =
  | 'DRAFT'
  | 'CALCULATED'
  | 'HR_REVIEWED'
  | 'FINANCE_REVIEWED'
  | 'APPROVED'
  | 'FINALIZED'
  | 'PAID';

export interface PayrollPeriodRecord {
  id: string;
  periodCode: string;
  periodYear: number;
  periodMonth: number;
  startDate: string;
  endDate: string;
  cutoffDate: string;
  payDate: string;
  status: 'OPEN' | 'LOCKED' | 'CLOSED';
}

export interface PayrollRunRecord {
  id: string;
  payrollPeriodId: string;
  runCode: string;
  idempotencyKey: string;
  employeeCount: number;
  totalGrossLak: string;
  totalDeductionsLak: string;
  totalTaxLak: string;
  totalSsoEmployeeLak: string;
  totalSsoEmployerLak: string;
  totalNetLak: string;
  createdByUserId: string | null;
  hrReviewedByUserId: string | null;
  hrReviewedAt: string | null;
  financeReviewedByUserId: string | null;
  financeReviewedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  finalizedByUserId: string | null;
  finalizedAt: string | null;
  paidByUserId: string | null;
  paidAt: string | null;
  financeJournalPayloadJson?: Record<string, unknown> | null;
  notes: string;
  status: PayrollRunStatus;
  version: number;
  createdAt: string;
}

export interface PayrollItemRecord {
  id: string;
  payrollRunId: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  payslipNo: string;
  baseSalaryLak: string;
  allowancesLak: string;
  overtimeLak: string;
  bonusLak: string;
  grossPayLak: string;
  absenceDeductionLak: string;
  otherDeductionsLak: string;
  ssoEmployeeLak: string;
  ssoEmployerLak: string;
  taxableIncomeLak: string;
  incomeTaxLak: string;
  totalDeductionsLak: string;
  netPayLak: string;
  workedDays: string;
  unpaidLeaveDays: string;
  verifiedOtHours: string;
  status: string;
  createdAt: string;
}

export interface PayrollAdjustmentRecord {
  id: string;
  payrollRunId: string;
  payrollItemId: string | null;
  employeeId: string;
  adjustmentType: 'RETRO_EARNING' | 'RETRO_DEDUCTION' | 'TAX_CORRECTION' | 'BONUS_CORRECTION';
  deltaAmountLak: string;
  reason: string;
  status: string;
  createdAt: string;
}

export interface PerformanceCycleRecord {
  id: string;
  cycleCode: string;
  nameLo: string;
  nameEn: string;
  cycleYear: number;
  startDate: string;
  endDate: string;
  status: string;
}

export interface PerformanceEvaluationRecord {
  id: string;
  cycleId: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  kpiGoalsJson: Array<{ title: string; weightPercent: number; selfScore: number; managerScore: number }>;
  selfScore: string | null;
  supervisorScore: string | null;
  finalScore: string | null;
  ratingBand: string;
  selfAssessmentNotes: string;
  supervisorComments: string;
  hrReviewComments: string;
  acknowledgedAt: string | null;
  status: string;
}

export interface TrainingProgramRecord {
  id: string;
  programCode: string;
  titleLo: string;
  titleEn: string;
  provider: string;
  category: string;
  startDate: string;
  endDate: string;
  durationHours: string;
  costPerSeatLak: string;
  location: string;
  status: string;
}

export interface TrainingRecordEntry {
  id: string;
  programId: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  completionStatus: string;
  scorePercent: string | null;
  certificateNo: string;
  completedDate: string | null;
  expiryDate: string | null;
  costLak: string;
}

export interface WelfareRequestRecord {
  id: string;
  requestCode: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  benefitType: string;
  amountLak: string;
  requestDate: string;
  description: string;
  decisionReason: string | null;
  status: string;
  createdAt: string;
}

export interface BusinessTripRequestRecord {
  id: string;
  requestCode: string;
  employeeId: string;
  officeId: string;
  departmentId: string;
  destination: string;
  purpose: string;
  departureDate: string;
  returnDate: string;
  estimatedExpenseLak: string;
  actualExpenseLak: string | null;
  perDiemLak: string;
  transportMode: string;
  decisionReason: string | null;
  status: string;
  createdAt: string;
}

export interface HrmDashboardPayload {
  plannedWorkforce: number;
  activeEmployeesCount: number;
  departmentHeadcount: Array<{ departmentId: string; code: string; nameLo: string; nameEn: string; active: number; target: number }>;
  officeHeadcount: Array<{ officeId: string; code: string; nameLo: string; nameEn: string; active: number }>;
  attendanceToday: {
    date: string;
    present: number;
    late: number;
    absent: number;
    onLeave: number;
    missingCheckout: number;
  };
  pendingLeaveRequests: number;
  pendingOvertimeRequests: number;
  pendingWelfareRequests: number;
  pendingBusinessTrips: number;
  expiringContracts30Days: number;
  zktecoDevicesCount: number;
  zktecoConnectedCount: number;
  latestPayrollRun: PayrollRunRecord | null;
  monthlyAttendanceTrend: Array<{ month: string; present: number; late: number; absent: number; leave: number }>;
  viewerRole: RoleCode;
}

export type HrmReportCode =
  | 'EMPLOYEE_DIRECTORY'
  | 'HEADCOUNT_DEPT_OFFICE'
  | 'CONTRACT_EXPIRATION'
  | 'DAILY_ATTENDANCE'
  | 'MONTHLY_ATTENDANCE_SUMMARY'
  | 'LATE_ABSENCE_REPORT'
  | 'LEAVE_BALANCE_REPORT'
  | 'LEAVE_USAGE_REPORT'
  | 'OVERTIME_SUMMARY_REPORT'
  | 'MONTHLY_PAYROLL_SUMMARY'
  | 'PAYROLL_TAX_SSO_REPORT'
  | 'TRAINING_PARTICIPATION_REPORT'
  | 'WELFARE_DISBURSEMENT_REPORT'
  | 'BUSINESS_TRIP_EXPENSE_REPORT';

export interface HrmReportResponse {
  reportCode: HrmReportCode;
  titleLo: string;
  titleEn: string;
  generatedAt: string;
  filtersApplied: Record<string, string | null>;
  columns: Array<{ key: string; labelLo: string; labelEn: string }>;
  rows: Array<Record<string, string | number | null>>;
  totals?: Record<string, string | number>;
}
