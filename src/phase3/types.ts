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
  tradeUnion?: string;
  youthUnion?: string;
  ethnicity?: string;
  partyReserve?: string;
  partyFull?: string;
  religion?: string;
  womenUnion?: string;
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

export interface GpsGeofenceZoneRecord {
  id: string;
  organizationId: string;
  officeId: string;
  zoneCode: string;
  nameLo: string;
  nameEn: string;
  dmsLabel: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  strictGeofence: boolean;
  allowOutOfRangeWithReason: boolean;
  status: string;
}

export interface GpsAttendancePunchRecord {
  id: string;
  officeId: string;
  departmentId: string;
  employeeId: string;
  zoneId: string | null;
  dailyRecordId: string | null;
  workDate: string;
  punchType: 'CHECK_IN' | 'CHECK_OUT';
  punchedAt: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  anchorLatitude: number;
  anchorLongitude: number;
  geofenceRadiusMeters: number;
  distanceMeters: number;
  geofenceStatus: 'IN_GEOFENCE' | 'OUT_OF_RANGE';
  note: string;
  status: string;
  createdAt: string;
}

export interface GpsPunchSubmissionInput {
  employeeId?: string;
  zoneId?: string;
  punchType: 'CHECK_IN' | 'CHECK_OUT';
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  note?: string;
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

export interface EmployeeImportIssueRecord {
  code: string;
  severity: 'ERROR' | 'WARNING';
  field?: string;
  messageLo: string;
  messageEn: string;
}

export interface EmployeeImportWorksheetSummary {
  worksheetName: string;
  isSummarySheet: boolean;
  totalRowsScanned: number;
  skippedNonEmployeeRows: number;
  extractedRecords: number;
  detectedColumns: Array<{
    header: string;
    canonicalField: string | null;
    classification: 'INTERNAL_DIRECTORY' | 'CONFIDENTIAL_HR' | 'RESTRICTED' | 'IGNORED';
  }>;
  restrictedColumnsBlocked: string[];
}

export interface EmployeeImportReconciliationSummary {
  expectedHeadcount: number;
  worksheetCount: number;
  totalRawRows: number;
  skippedNonEmployeeRows: number;
  actualUniqueEmployees: number;
  headcountDelta: number;
  validReadyRecords: number;
  pendingHrReviewRecords: number;
  duplicateRecords: number;
  incompleteRecords: number;
  missingEmailRecords: number;
  invalidEmailRecords: number;
  conflictRecords: number;
  missingMandatoryFieldRecords: number;
  boardOfDirectorsRecords: number;
  restrictedColumnsBlocked: string[];
  worksheets: EmployeeImportWorksheetSummary[];
  byDepartment: Record<string, number>;
}

export interface EmployeeImportBatchRecord {
  id: string;
  batchCode: string;
  sourceFilename: string;
  sourceFormat: 'XLSX' | 'CSV' | 'JSON';
  fileSha256: string;
  expectedHeadcount: number;
  worksheetCount: number;
  totalRawRows: number;
  uniqueEmployeeCount: number;
  readyCount: number;
  pendingReviewCount: number;
  duplicateCount: number;
  incompleteCount: number;
  missingEmailCount: number;
  invalidEmailCount: number;
  conflictCount: number;
  committedCount: number;
  restrictedColumnsBlocked: string[];
  reconciliationReport: EmployeeImportReconciliationSummary;
  status: 'STAGED' | 'PARTIALLY_COMMITTED' | 'COMMITTED' | 'CANCELLED';
  committedAt: string | null;
  createdAt: string;
}

export interface EmployeeImportStagingRowRecord {
  id: string;
  batchId: string;
  rowOrder: number;
  worksheetName: string;
  sourceRowNumber: number;
  rowStatus: 'READY' | 'PENDING_HR_REVIEW' | 'DUPLICATE' | 'INCOMPLETE' | 'CONFLICT' | 'COMMITTED' | 'SKIPPED';
  employeeCode: string;
  fullNameLo: string;
  fullNameEn: string;
  rawOrgUnit: string;
  isBoardOfDirectors: boolean;
  mappedDepartmentId: string | null;
  mappedDepartmentCode: string;
  mappedOfficeId: string | null;
  mappedOfficeCode: string;
  positionLo: string;
  positionEn: string;
  officialEmail: string;
  employmentType: string;
  employmentStatus: string;
  hireDate: string;
  reportingManagerName: string;
  hasConfidentialData: boolean;
  confidentialSummary?: {
    hasPhone: boolean;
    hasDob: boolean;
    hasAddress: boolean;
    hasNationalId: boolean;
    hasEducation: boolean;
  };
  restrictedFieldsStripped: string[];
  issues: EmployeeImportIssueRecord[];
  matchedEmployeeId: string | null;
  committedEmployeeId: string | null;
  resolutionNotes: string;
}

export interface EmployeeImportBatchDetail {
  batch: EmployeeImportBatchRecord;
  rows: EmployeeImportStagingRowRecord[];
}

export interface EmployeeImportCommitResult {
  batch: EmployeeImportBatchRecord;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  userAccountsActivated: 0;
  adminRolesAssigned: 0;
}

// ============================================================================
// V4.2 LAO LABOUR LAW LEAVE MANAGEMENT & BALANCE ENGINE TYPES
// ============================================================================

export type LeaveDurationMode = 'FULL_DAY' | 'HALF_DAY_AM' | 'HALF_DAY_PM' | 'HOURLY';

export type LeaveCountingMethod = 'WORKING_DAYS' | 'CALENDAR_DAYS' | 'HOURLY' | 'PER_EVENT';

export type LeaveSalaryTreatment = 'FULL_PAY' | 'UNPAID' | 'SSO_AND_EMPLOYER' | 'PARTIAL_PAY';

export type LeaveCategoryType = 'STATUTORY' | 'ENTERPRISE_BENEFIT';

export type LegalVerificationStatus =
  | 'DRAFT'
  | 'LEGAL_REVIEW_REQUIRED'
  | 'HR_LEGAL_APPROVED'
  | 'SUPERSEDED';

export type LeaveRequestWorkflowStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'RETURNED'
  | 'APPROVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'CANCELLED';

export type LeaveApprovalDecisionAction =
  | 'APPROVE'
  | 'REJECT'
  | 'RETURN'
  | 'REQUEST_DOCUMENTS'
  | 'DELEGATE'
  | 'EMERGENCY_APPROVE'
  | 'CANCEL_APPROVED'
  | 'COMPLETE';

export type PersonalLeaveLegalEvent =
  | 'EMPLOYEE_MARRIAGE'
  | 'FAMILY_DEATH'
  | 'FAMILY_HOSPITAL_CARE'
  | 'SPOUSE_CHILDBIRTH_MISCARRIAGE'
  | 'NATURAL_DISASTER';

export type EmployeeHazardClassification = 'STANDARD' | 'HAZARDOUS_APPROVED';

export type EmployeeWageClassification =
  | 'MONTHLY_SALARIED'
  | 'DAILY_WAGE'
  | 'HOURLY'
  | 'PIECE_RATE'
  | 'FIXED_TERM_CONTRACT'
  | 'PROBATION';

export type LeaveLedgerEntryType =
  | 'OPENING_BALANCE'
  | 'ENTITLEMENT_GRANT'
  | 'CARRY_FORWARD'
  | 'ADJUSTMENT_POSITIVE'
  | 'ADJUSTMENT_NEGATIVE'
  | 'PENDING_RESERVATION'
  | 'RESERVATION_RELEASE'
  | 'APPROVAL_COMMITMENT'
  | 'CONSUMPTION'
  | 'CANCELLATION_REVERSAL'
  | 'SETTLEMENT_COMPENSATION'
  | 'AUTHORIZED_EXPIRY';

export type LeaveReportCode =
  | 'INDIVIDUAL_LEAVE_BALANCE'
  | 'DEPARTMENT_LEAVE_BALANCE'
  | 'OFFICE_LEAVE_BALANCE'
  | 'MONTHLY_LEAVE_REPORT'
  | 'ANNUAL_LEAVE_REPORT'
  | 'LEAVE_TYPE_STATISTICS'
  | 'PENDING_APPROVALS'
  | 'LEAVE_BALANCE_RECONCILIATION'
  | 'PAYROLL_IMPACT'
  | 'LEGAL_ENTITLEMENT_COMPLIANCE'
  | 'AUDIT_TRAIL';

export interface LeavePolicyVersionRecord {
  id: string;
  leaveTypeId: string;
  leaveTypeCode: string;
  versionNumber: number;
  category: LeaveCategoryType;
  policyNameLo: string;
  policyNameEn: string;
  legalReference: string;
  officialSourceUrl: string;
  eligibilityCriteriaLo: string;
  eligibilityCriteriaEn: string;
  minContinuousServiceDays: number;
  dailyWorkerMinServiceDays: number;
  entitlementDays: string;
  hazardousEntitlementDays: string | null;
  minPostpartumDays: number | null;
  maxHourlyPerDay: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  employmentClassifications: EmployeeWageClassification[];
  requiredDocumentsLo: string;
  requiredDocumentsEn: string;
  requiresMedicalCertificate: boolean;
  isMedicalConfidential: boolean;
  countingMethod: LeaveCountingMethod;
  salaryTreatment: LeaveSalaryTreatment;
  socialSecurityTreatmentLo: string;
  socialSecurityTreatmentEn: string;
  approvalWorkflowSteps: string[];
  directorApprovalThresholdDays: number | null;
  maxCarryForwardDays: string;
  allowEmployerUnusedCompensation: boolean;
  allowAutoExpiry: boolean;
  deductsFromAnnualLeave: boolean;
  legalVerificationStatus: LegalVerificationStatus;
  verifiedByEmail: string | null;
  verifiedAt: string | null;
  verificationNotes: string;
  isActive: boolean;
}

export interface LeaveRequestDayRecord {
  id?: string;
  leaveRequestId?: string;
  workDate: string;
  leaveYear: number;
  dayOfWeek: number;
  dayStatus: 'COUNTED_LEAVE' | 'WEEKLY_REST' | 'PUBLIC_HOLIDAY' | 'SUBSTITUTE_HOLIDAY' | 'CANCELLED_DAY';
  durationMode: LeaveDurationMode;
  countedMinutes: number;
  countedDays: string;
  holidayNameLo?: string | null;
}

export interface LeaveApprovalStepRecord {
  id: string;
  leaveRequestId: string;
  stepOrder: number;
  stepRole: string;
  actorUserId: string;
  actorEmail: string;
  actorRole: string;
  action: LeaveApprovalDecisionAction;
  delegatedToUserId: string | null;
  comment: string;
  isEmergencyOverride: boolean;
  decidedAt: string;
}

export interface LeaveAttachmentRecord {
  id: string;
  leaveRequestId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  documentCategory: 'MEDICAL_CERTIFICATE' | 'FAMILY_EVENT_PROOF' | 'PHYSICIAN_ORDER' | 'GENERAL_SUPPORTING';
  isMedicalConfidential: boolean;
  scanStatus: 'CLEAN' | 'PENDING' | 'QUARANTINED';
  uploadedByUserId: string;
  uploadedAt: string;
  redacted?: boolean;
}

export interface LeaveBalanceLedgerRecord {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  leaveYear: number;
  leaveRequestId: string | null;
  entryType: LeaveLedgerEntryType;
  deltaMinutes: number;
  deltaDays: string;
  idempotencyKey: string;
  policyVersionId: string | null;
  reason: string;
  actorUserId: string | null;
  createdAt: string;
}

export interface LeaveBalanceDetailedRecord extends LeaveBalanceRecord {
  leaveTypeCode: string;
  leaveTypeNameLo: string;
  leaveTypeNameEn: string;
  openingBalanceDays: string;
  approvedFutureDays: string;
  manualAdjustmentDays: string;
  settledOrExpiredDays: string;
  availableDays: string;
  ledgerReconciled: boolean;
  ledgerDeltaDays: string;
  eligibilityStatus: 'ELIGIBLE' | 'INELIGIBLE_SERVICE' | 'HR_VERIFICATION_REQUIRED';
  eligibilityNoteLo: string;
  eligibilityNoteEn: string;
}

export interface LeaveAdjustmentRecord {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  leaveYear: number;
  adjustmentType: 'POSITIVE' | 'NEGATIVE' | 'OPENING_BALANCE' | 'CARRY_FORWARD' | 'SETTLEMENT_COMPENSATION';
  deltaDays: string;
  reason: string;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

export interface EmployeeWorkScheduleRecord {
  id: string;
  employeeId: string;
  employmentClassification: EmployeeWageClassification;
  workDaysMask: string; // e.g. '1,2,3,4,5' (Mon-Fri) or '1,2,3,4,5,6' (Mon-Sat)
  standardDailyMinutes: number;
  hazardClassification: EmployeeHazardClassification;
  hazardApprovedBy: string | null;
  hazardApprovedAt: string | null;
  gender: 'FEMALE' | 'MALE' | 'UNSPECIFIED';
  reportingManagerEmployeeId: string | null;
  needsHrVerification: boolean;
  verificationIssues: string[];
}

export interface LeaveRequestDetailedRecord extends Omit<LeaveRequestRecord, 'status'> {
  status: LeaveRequestWorkflowStatus;
  leaveTypeCode: string;
  leaveTypeNameLo: string;
  leaveTypeNameEn: string;
  durationMode: LeaveDurationMode;
  requestedMinutes: number;
  hourlyHours: string | null;
  personalEventType: PersonalLeaveLegalEvent | null;
  isEmergency: boolean;
  currentApprovalStep: number;
  requiredApprovalSteps: string[];
  policyVersionId: string | null;
  policyLegalReference: string;
  idempotencyKey: string | null;
  medicalInfoRedacted?: boolean;
  days?: LeaveRequestDayRecord[];
  approvals?: LeaveApprovalStepRecord[];
  attachments?: LeaveAttachmentRecord[];
}

export interface LeaveCalculationPreview {
  valid: boolean;
  code: string;
  error?: string;
  leaveTypeCode: string;
  countingMethod: LeaveCountingMethod;
  totalDays: number;
  totalMinutes: number;
  excludedWeekendDays: number;
  excludedHolidayDays: number;
  yearlyBreakdown: Record<number, number>;
  days: LeaveRequestDayRecord[];
  policyVersionId: string | null;
  policyLegalReference: string;
  legalVerificationStatus: LegalVerificationStatus;
  salaryTreatment: LeaveSalaryTreatment;
  requiresMedicalCertificate: boolean;
  requiresApprovalSteps: string[];
  availableBeforeDays: number;
  availableAfterDays: number;
  eligibility: {
    eligible: boolean;
    needsHrVerification: boolean;
    issues: string[];
    serviceDays: number;
    entitledDays: number;
    noteLo: string;
    noteEn: string;
  };
  warnings: string[];
}

export interface LeaveAttendanceConflictRecord {
  employeeId: string;
  employeeCode: string;
  fullNameLo: string;
  workDate: string;
  leaveRequestCode: string;
  leaveTypeCode: string;
  biometricCheckIn: string | null;
  biometricCheckOut: string | null;
  attendanceClassification: string;
  conflictSeverity: 'HR_REVIEW_REQUIRED';
  messageLo: string;
  messageEn: string;
}

export interface LeavePayrollImpactRow {
  employeeId: string;
  employeeCode: string;
  fullNameLo: string;
  departmentId: string;
  paidProtectedLeaveDays: number;
  unpaidLeaveDays: number;
  maternitySsoDays: number;
  occupationalInjuryDays: number;
  unusedAnnualCompensationDays: number;
  estimatedUnpaidDeductionLak: string;
  estimatedCompensationLak: string;
  payrollPeriodLocked: boolean;
  retroactiveAuthorizationRequired: boolean;
}

export interface LeaveNotificationOutboxRecord {
  id: string;
  eventType: string;
  recipientUserId: string;
  channel: 'IN_APP' | 'EMAIL';
  titleLo: string;
  titleEn: string;
  messageLo: string;
  messageEn: string;
  medicalSanitized: boolean;
  retryCount: number;
  status: 'QUEUED' | 'DELIVERED' | 'FAILED';
  createdAt: string;
}

export interface LeaveOverviewPayload {
  year: number;
  generatedAt: string;
  viewerRole: RoleCode;
  kpis: {
    annualEntitlementDays: number;
    annualUsedDays: number;
    annualRemainingDays: number;
    pendingApprovalCount: number;
    approvedRequestCount: number;
    sickEntitlementDays: number;
    sickUsedDays: number;
    monthlyLeaveDays: number;
    annualLeaveDaysTotal: number;
  };
  monthlyTrend: Array<{ month: string; days: number; requestCount: number }>;
  byLeaveType: Array<{ code: string; nameLo: string; nameEn: string; days: number; requestCount: number; category: LeaveCategoryType }>;
  employeesNeedingHrVerification: number;
  attendanceConflictsCount: number;
  unverifiedLegalPoliciesCount: number;
}

export interface LeaveReportResult {
  reportCode: LeaveReportCode;
  titleLo: string;
  titleEn: string;
  generatedAt: string;
  columns: Array<{ key: string; labelLo: string; labelEn: string }>;
  rows: Array<Record<string, string | number | boolean | null>>;
  summary: Record<string, string | number>;
}


