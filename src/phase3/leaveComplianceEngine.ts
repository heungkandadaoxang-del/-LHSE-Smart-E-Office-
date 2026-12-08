/**
 * LHSE Smart E-Office Enterprise V4.2
 * Lao Labour Law Compliance, Precision Duration, Append-Only Ledger,
 * Eligibility, Multi-Step Approval, Attendance/Payroll Integration & Medical Privacy Engine.
 *
 * Authoritative Legislation Referenced:
 * - Lao Labour Law No. 43/NA, dated 24 December 2013 (Articles 51, 54, 55, 56, 57, 58, 98, 99)
 * - Lao Official Gazette: https://laoofficialgazette.gov.la/
 * - ILO NATLEX: https://natlex.ilo.org/dyn/natlex2/r/natlex/fe/details?p3_isn=96369
 *
 * Non-Negotiable Integrity Guarantees:
 * - Zero IEEE-754 floating-point drift: uses integer minutes (standard day = 480 min) and basis-point days (1 day = 100 bp).
 * - Unverified legal policy versions CANNOT be activated until `legalVerificationStatus === 'HR_LEGAL_APPROVED'`.
 * - Employees with missing mandatory HR data (hireDate, classification, schedule) are flagged for HR verification;
 *   never silently assigned 15 days or fabricated dates.
 * - Whole departments are NEVER auto-classified as hazardous; 18-day annual entitlement requires individual approved hazard record.
 * - Sick, Personal, Maternity, Miscarriage, Nursing, Vaccination, and Occupational Injury leave NEVER auto-deduct from Annual Leave.
 * - Medical certificate payloads and sensitive diagnoses are protected from unauthorized roles including IT Admin (`SUPER_ADMIN`).
 */

import {
  EmployeeHazardClassification,
  EmployeeWageClassification,
  EmployeeWorkScheduleRecord,
  HolidayCalendarRecord,
  LeaveApprovalDecisionAction,
  LeaveBalanceLedgerRecord,
  LeaveCategoryType,
  LeaveCountingMethod,
  LeaveDurationMode,
  LeaveLedgerEntryType,
  LeavePolicyVersionRecord,
  LeaveRequestDayRecord,
  LeaveRequestWorkflowStatus,
  LeaveSalaryTreatment,
  LegalVerificationStatus,
  PersonalLeaveLegalEvent,
} from './types';
import { HrmActorContext, HrmPolicyDecision } from './hrmPolicy';
import { formatCentsToDecimal, parseDecimalToCents } from './payrollEngine';

export const LAO_OFFICIAL_GAZETTE_URL = 'https://laoofficialgazette.gov.la/';
export const ILO_NATLEX_LAO_LABOUR_LAW_URL = 'https://natlex.ilo.org/dyn/natlex2/r/natlex/fe/details?p3_isn=96369';
export const DEFAULT_STANDARD_DAY_MINUTES = 480; // 8 hours
export const LAO_TIMEZONE = 'Asia/Vientiane';

// ============================================================================
// 1. FIXED-PRECISION INTEGER-MINUTE / DAY HELPERS
// ============================================================================

export function daysToMinutes(days: number, standardDailyMinutes = DEFAULT_STANDARD_DAY_MINUTES): number {
  if (!Number.isFinite(days)) return 0;
  return Math.round(days * standardDailyMinutes);
}

export function minutesToDaysDecimal(minutes: number, standardDailyMinutes = DEFAULT_STANDARD_DAY_MINUTES): number {
  if (!Number.isFinite(minutes) || standardDailyMinutes <= 0) return 0;
  return Math.round((minutes / standardDailyMinutes) * 100) / 100;
}

export function formatDaysFixed(days: number): string {
  return (Math.round(days * 100) / 100).toFixed(2);
}

/**
 * Formats an ISO date string in Asia/Vientiane (+07:00) timezone safely.
 */
export function getTodayVientianeIso(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: LAO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function parseWorkDaysMask(mask: string | null | undefined): Set<number> {
  if (!mask || !mask.trim()) return new Set([1, 2, 3, 4, 5]);
  const parsed = new Set<number>();
  for (const token of mask.split(',')) {
    const n = Number(token.trim());
    // Accepts ISO weekday 1..7 (1=Mon..7=Sun) or JS 0..6 (0=Sun..6=Sat)
    if (Number.isInteger(n) && n >= 0 && n <= 7) {
      parsed.add(n === 7 ? 0 : n);
    }
  }
  return parsed.size > 0 ? parsed : new Set([1, 2, 3, 4, 5]);
}

// ============================================================================
// 2. LAO LABOUR LAW NO. 43/NA BASELINE POLICY TEMPLATES (VERSION-CONTROLLED)
// ============================================================================

export interface StatutoryLeaveTypeCatalogItem {
  code: string;
  nameLo: string;
  nameEn: string;
  category: LeaveCategoryType;
  isPaid: boolean;
  requiresAttachment: boolean;
  allowHalfDay: boolean;
  allowHourly: boolean;
  isMedicalConfidential: boolean;
  legalReference: string;
}

export const LAO_LEAVE_TYPE_CATALOG: StatutoryLeaveTypeCatalogItem[] = [
  {
    code: 'ANNUAL_LEAVE',
    nameLo: 'ພັກປະຈຳປີ',
    nameEn: 'Annual Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: false,
    allowHalfDay: true,
    allowHourly: false,
    isMedicalConfidential: false,
    legalReference: 'ກົດໝາຍແຮງງານ ສະບັບເລກທີ 43/ສພຊ (24/12/2013) ມາດຕາ 57',
  },
  {
    code: 'SICK_LEAVE',
    nameLo: 'ລາປ່ວຍ',
    nameEn: 'Sick Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: true,
    allowHourly: false,
    isMedicalConfidential: true,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 56',
  },
  {
    code: 'PERSONAL_LEAVE',
    nameLo: 'ລາກິດສ່ວນຕົວ',
    nameEn: 'Personal Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: true,
    allowHourly: false,
    isMedicalConfidential: false,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 58',
  },
  {
    code: 'MATERNITY_LEAVE',
    nameLo: 'ລາຄອດລູກ',
    nameEn: 'Maternity Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: false,
    allowHourly: false,
    isMedicalConfidential: true,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 98 & ກົດໝາຍປະກັນສັງຄົມ',
  },
  {
    code: 'MULTIPLE_BIRTH_LEAVE',
    nameLo: 'ລາຄອດລູກແຝດ',
    nameEn: 'Multiple Birth Maternity Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: false,
    allowHourly: false,
    isMedicalConfidential: true,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 98',
  },
  {
    code: 'MISCARRIAGE_LEAVE',
    nameLo: 'ລາພັກຫຼຸລູກ (ຕາມໃບສັ່ງແພດ)',
    nameEn: 'Miscarriage Leave (Physician Certified)',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: false,
    allowHourly: false,
    isMedicalConfidential: true,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 98',
  },
  {
    code: 'NURSING_BREAK',
    nameLo: 'ພັກໃຫ້ນົມລູກ / ດູແລເດັກ (1 ຊມ/ວັນ)',
    nameEn: 'Daily Childcare / Nursing Break (1 hr/day)',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: false,
    allowHalfDay: false,
    allowHourly: true,
    isMedicalConfidential: false,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 98',
  },
  {
    code: 'CHILD_VACCINATION_LEAVE',
    nameLo: 'ລາພາລູກໄປສັກວັກຊີນ',
    nameEn: 'Child Vaccination Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: true,
    allowHourly: true,
    isMedicalConfidential: true,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 98–99',
  },
  {
    code: 'OCCUPATIONAL_INJURY_LEAVE',
    nameLo: 'ລາພັກອຸປະຕິເຫດແຮງງານ / ພະຍາດອາຊີບ',
    nameEn: 'Occupational Injury / Disease Leave',
    category: 'STATUTORY',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: false,
    allowHourly: false,
    isMedicalConfidential: true,
    legalReference: 'ກົດໝາຍແຮງງານ 43/ສພຊ ມາດຕາ 56, 99 & ກົດໝາຍປະກັນສັງຄົມ',
  },
  {
    code: 'UNPAID_LEAVE',
    nameLo: 'ລາພັກບໍ່ຮັບເງິນເດືອນ',
    nameEn: 'Unpaid Leave',
    category: 'ENTERPRISE_BENEFIT',
    isPaid: false,
    requiresAttachment: false,
    allowHalfDay: true,
    allowHourly: true,
    isMedicalConfidential: false,
    legalReference: 'ລະບຽບພາຍໃນ LHSE (Enterprise Policy)',
  },
  {
    code: 'TRAINING_LEAVE',
    nameLo: 'ລາຝຶກອົບຮົມວິຊາຊີບ',
    nameEn: 'Training Leave',
    category: 'ENTERPRISE_BENEFIT',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: true,
    allowHourly: false,
    isMedicalConfidential: false,
    legalReference: 'ລະບຽບພາຍໃນ LHSE (Enterprise Benefit)',
  },
  {
    code: 'STUDY_LEAVE',
    nameLo: 'ລາສຶກສາຕໍ່',
    nameEn: 'Study Leave',
    category: 'ENTERPRISE_BENEFIT',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: false,
    allowHourly: false,
    isMedicalConfidential: false,
    legalReference: 'ລະບຽບພາຍໃນ LHSE (Enterprise Benefit)',
  },
  {
    code: 'COMPENSATORY_LEAVE',
    nameLo: 'ລາພັກຊົດເຊີຍ (Comp-Off)',
    nameEn: 'Compensatory Leave',
    category: 'ENTERPRISE_BENEFIT',
    isPaid: true,
    requiresAttachment: false,
    allowHalfDay: true,
    allowHourly: true,
    isMedicalConfidential: false,
    legalReference: 'ລະບຽບພາຍໃນ LHSE & ມາດຕາ 51/54',
  },
  {
    code: 'SPECIAL_LEAVE',
    nameLo: 'ລາພັກພິເສດອື່ນໆ',
    nameEn: 'Special Enterprise Leave',
    category: 'ENTERPRISE_BENEFIT',
    isPaid: true,
    requiresAttachment: true,
    allowHalfDay: true,
    allowHourly: false,
    isMedicalConfidential: false,
    legalReference: 'ລະບຽບພາຍໃນ LHSE (Approved Management Policy)',
  },
];

export const PERSONAL_LEAVE_EVENT_LABELS: Record<
  PersonalLeaveLegalEvent,
  { lo: string; en: string; minPaidDays: number; docLo: string; docEn: string }
> = {
  EMPLOYEE_MARRIAGE: {
    lo: 'ແຕ່ງດອງຂອງພະນັກງານເອງ',
    en: 'Employee Marriage',
    minPaidDays: 3,
    docLo: 'ໃບເຊີນງານດອງ ຫຼື ໃບທະບຽນສົມລົດ',
    docEn: 'Wedding invitation or marriage certificate',
  },
  FAMILY_DEATH: {
    lo: 'ຄອບຄົວໃກ້ຊິດເສຍຊີວິດ (ພໍ່, ແມ່, ຜົວ/ເມຍ, ລູກ)',
    en: 'Death of Qualifying Family Member',
    minPaidDays: 3,
    docLo: 'ໃບຢັ້ງຢືນການເສຍຊີວິດ ຫຼື ແຈ້ງການບ້ານ',
    docEn: 'Death certificate or village authority confirmation',
  },
  FAMILY_HOSPITAL_CARE: {
    lo: 'ດູແລສະມາຊິກຄອບຄົວທີ່ນອນໂຮງໝໍ',
    en: 'Care of Qualifying Hospitalized Family Member',
    minPaidDays: 3,
    docLo: 'ໃບຢັ້ງຢືນການເຂົ້ານອນໂຮງໝໍ',
    docEn: 'Hospital admission confirmation',
  },
  SPOUSE_CHILDBIRTH_MISCARRIAGE: {
    lo: 'ພັນລະຍາຄອດລູກ ຫຼື ຫຼຸລູກ',
    en: 'Wife Giving Birth or Miscarrying',
    minPaidDays: 3,
    docLo: 'ໃບຢັ້ງຢືນຈາກໂຮງໝໍ / ໃບເກີດລູກ',
    docEn: 'Hospital birth or medical confirmation',
  },
  NATURAL_DISASTER: {
    lo: 'ໄພພິບັດທຳມະຊາດທີ່ກະທົບຕໍ່ພະນັກງານ',
    en: 'Natural Disaster Affecting Employee',
    minPaidDays: 3,
    docLo: 'ໃບຢັ້ງຢືນຈາກອຳນາດການປົກຄອງທ້ອງຖິ່ນ',
    docEn: 'Local authority disaster confirmation',
  },
};

export function buildDefaultLaoPolicyVersions(
  leaveTypesByCode: Map<string, string>,
  verifiedForPreview = false,
): LeavePolicyVersionRecord[] {
  const status: LegalVerificationStatus = verifiedForPreview ? 'HR_LEGAL_APPROVED' : 'LEGAL_REVIEW_REQUIRED';
  const verifiedBy = verifiedForPreview ? 'hr-legal-verified@lhse.la' : null;
  const verifiedAt = verifiedForPreview ? '2026-01-01T00:00:00.000Z' : null;

  const getLtId = (code: string) => leaveTypesByCode.get(code) ?? `lt-${code.toLowerCase()}`;

  return [
    {
      id: 'lpv-annual-v1',
      leaveTypeId: getLtId('ANNUAL_LEAVE'),
      leaveTypeCode: 'ANNUAL_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ນະໂຍບາຍພັກປະຈຳປີ ຕາມກົດໝາຍແຮງງານ ມາດຕາ 57 (15 / 18 ວັນ)',
      policyNameEn: 'Statutory Annual Leave Policy — Lao Labour Law Art. 57 (15 / 18 Days)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 57',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ເຮັດວຽກຕໍ່ເນື່ອງຄົບ 1 ປີ (365 ວັນ); 18 ວັນສະເພາະຕຳແໜ່ງວຽກໜັກ/ອັນຕະລາຍທີ່ອະນຸມັດລາຍບຸກຄົນເທົ່ານັ້ນ',
      eligibilityCriteriaEn: '1 year continuous employment; 18 days strictly for individually approved hazardous roles (never auto-applied to whole departments)',
      minContinuousServiceDays: 365,
      dailyWorkerMinServiceDays: 365,
      entitlementDays: '15.00',
      hazardousEntitlementDays: '18.00',
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT'],
      requiredDocumentsLo: 'ແຜນການພັກປະຈຳປີ ຫຼື ໃບສະເໜີຂໍພັກ',
      requiredDocumentsEn: 'Annual leave schedule or request form',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຮັບເງິນເດືອນປົກກະຕິ 100% ແລະ ຫັກປະກັນສັງຄົມຕາມປົກກະຕິ',
      socialSecurityTreatmentEn: 'Normal 100% salary maintained with standard social security contributions',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: 10,
      maxCarryForwardDays: '5.00',
      allowEmployerUnusedCompensation: true,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: true,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Art. 57 baseline: excludes weekly rest days, public holidays, and approved customary holidays.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-sick-v1',
      leaveTypeId: getLtId('SICK_LEAVE'),
      leaveTypeCode: 'SICK_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ນະໂຍບາຍລາປ່ວຍ ຕາມກົດໝາຍແຮງງານ ມາດຕາ 56 (ສູງສຸດ 30 ວັນ)',
      policyNameEn: 'Statutory Sick Leave Policy — Lao Labour Law Art. 56 (Up to 30 Paid Days)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 56',
      officialSourceUrl: ILO_NATLEX_LAO_LABOUR_LAW_URL,
      eligibilityCriteriaLo: 'ພະນັກງານເງິນເດືອນໄດ້ຮັບສູງສຸດ 30 ວັນ/ປີ ໂດຍມີໃບຢັ້ງຢືນແພດ; ແຮງງານລາຍວັນ/ຊົ່ວໂມງ/ສັນຍາສະເພາະ ຕ້ອງເຮັດວຽກເກີນ 90 ວັນ',
      eligibilityCriteriaEn: 'Monthly salaried staff up to 30 paid days/yr with medical certificate; daily/hourly/piece-rate/fixed-contract workers require >90 continuous days',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 91,
      entitlementDays: '30.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE', 'FIXED_TERM_CONTRACT'],
      requiredDocumentsLo: 'ໃບຢັ້ງຢືນແພດ (ເກັບຮັກສາຄວາມລັບທາງການແພດ)',
      requiredDocumentsEn: 'Medical certificate (protected under medical confidentiality)',
      requiresMedicalCertificate: true,
      isMedicalConfidential: true,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ນາຍຈ້າງຈ່າຍຕາມມາດຕາ 56; ກໍລະນີເກີນ 30 ວັນ ສົ່ງ HR ປະສານປະກັນສັງຄົມ',
      socialSecurityTreatmentEn: 'Employer pays up to 30 days under Art. 56; excess days routed to HR for Social Security benefit review',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Ordinary sick leave strictly separated from occupational injury; never deducted from annual leave.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-personal-v1',
      leaveTypeId: getLtId('PERSONAL_LEAVE'),
      leaveTypeCode: 'PERSONAL_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ນະໂຍບາຍລາກິດສ່ວນຕົວ ຕາມກົດໝາຍແຮງງານ ມາດຕາ 58 (ຢ່າງໜ້ອຍ 3 ວັນ/ເຫດການ)',
      policyNameEn: 'Statutory Personal Leave — Lao Labour Law Art. 58 (At Least 3 Paid Days per Qualifying Event)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 58',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ແຕ່ງດອງ, ຄອບຄົວໃກ້ຊິດເສຍຊີວິດ, ດູແລຄອບຄົວນອນໂຮງໝໍ, ພັນລະຍາຄອດ/ຫຼຸລູກ, ໄພພິບັດທຳມະຊາດ (ບໍ່ຈຳກັດເພດານ 3 ວັນຕໍ່ປີ)',
      eligibilityCriteriaEn: 'Qualifying statutory life events (marriage, bereavement, family hospital care, spouse birth/miscarriage, natural disaster) — per-event, no unsupported 3-day annual cap',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '3.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE', 'FIXED_TERM_CONTRACT', 'PROBATION'],
      requiredDocumentsLo: 'ເອກະສານຢັ້ງຢືນເຫດການຕາມກົດໝາຍ (ໃບເຊີນ, ໃບຢັ້ງຢືນໂຮງໝໍ/ບ້ານ)',
      requiredDocumentsEn: 'Qualifying event confirmation document',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'PER_EVENT',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຮັບເງິນເດືອນປົກກະຕິຕາມມາດຕາ 58',
      socialSecurityTreatmentEn: 'Full normal salary paid under Art. 58',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Art. 58 establishes a minimum of 3 paid days per qualifying event without an annual 3-day cap.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-maternity-v1',
      leaveTypeId: getLtId('MATERNITY_LEAVE'),
      leaveTypeCode: 'MATERNITY_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ນະໂຍບາຍລາຄອດລູກ ຕາມມາດຕາ 98 (ຢ່າງໜ້ອຍ 105 ວັນ, ຫຼັງຄອດ ≥ 42 ວັນ)',
      policyNameEn: 'Statutory Maternity Leave — Art. 98 (At Least 105 Calendar Days, >= 42 Postpartum)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 98',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພະນັກງານຍິງຖືພາ; ພັກຢ່າງໜ້ອຍ 105 ວັນຕາມປະຕິທິນ (ຢ່າງໜ້ອຍ 42 ວັນຫຼັງຄອດ); ບໍ່ຫັກຈາກພັກປະຈຳປີ',
      eligibilityCriteriaEn: 'Eligible female employees: at least 105 calendar days with minimum 42 days postpartum; never deducted from annual leave',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '105.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: 42,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE'],
      requiredDocumentsLo: 'ໃບຢັ້ງຢືນການຖືພາ / ການຄອດລູກຈາກແພດ',
      requiredDocumentsEn: 'Physician pregnancy / delivery certificate',
      requiresMedicalCertificate: true,
      isMedicalConfidential: true,
      countingMethod: 'CALENDAR_DAYS',
      salaryTreatment: 'SSO_AND_EMPLOYER',
      socialSecurityTreatmentLo: 'ຮັບເງິນອຸດໜູນຈາກປະກັນສັງຄົມ ແລະ/ຫຼື ນາຍຈ້າງຕາມກົດໝາຍປະກັນສັງຄົມ',
      socialSecurityTreatmentEn: 'Social Security maternity benefit and employer obligation per Social Security Law',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Calendar-day counting; postpartum floor of 42 days enforced.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-multiple-birth-v1',
      leaveTypeId: getLtId('MULTIPLE_BIRTH_LEAVE'),
      leaveTypeCode: 'MULTIPLE_BIRTH_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ນະໂຍບາຍລາຄອດລູກແຝດ ຕາມມາດຕາ 98 (ຢ່າງໜ້ອຍ 120 ວັນ)',
      policyNameEn: 'Statutory Multiple Birth Leave — Art. 98 (At Least 120 Calendar Days)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 98',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພະນັກງານຍິງຄອດລູກແຝດ (≥ 120 ວັນ, ຫຼັງຄອດ ≥ 42 ວັນ)',
      eligibilityCriteriaEn: 'Twin / multiple births: at least 120 calendar days (>= 42 postpartum)',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '120.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: 42,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE'],
      requiredDocumentsLo: 'ໃບຢັ້ງຢືນແພດຄອດລູກແຝດ',
      requiredDocumentsEn: 'Medical certificate confirming multiple birth',
      requiresMedicalCertificate: true,
      isMedicalConfidential: true,
      countingMethod: 'CALENDAR_DAYS',
      salaryTreatment: 'SSO_AND_EMPLOYER',
      socialSecurityTreatmentLo: 'ຕາມກົດໝາຍປະກັນສັງຄົມ ແລະ ພັນທະນາຍຈ້າງ',
      socialSecurityTreatmentEn: 'Social Security benefit and statutory employer contribution',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Twin birth baseline: 120 calendar days.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-miscarriage-v1',
      leaveTypeId: getLtId('MISCARRIAGE_LEAVE'),
      leaveTypeCode: 'MISCARRIAGE_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ນະໂຍບາຍລາພັກຫຼຸລູກ ຕາມໃບສັ່ງແພດ (ມາດຕາ 98)',
      policyNameEn: 'Statutory Miscarriage Leave — Art. 98 (Physician Prescribed)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 98',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພັກຕາມໄລຍະເວລາທີ່ແພດກຳນົດໃນໃບສັ່ງແພດ',
      eligibilityCriteriaEn: 'Duration strictly determined by physician instructions',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '30.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE'],
      requiredDocumentsLo: 'ໃບສັ່ງພັກຈາກແພດ (ຂໍ້ມູນລັບທາງການແພດ)',
      requiredDocumentsEn: 'Physician rest prescription (strictly confidential)',
      requiresMedicalCertificate: true,
      isMedicalConfidential: true,
      countingMethod: 'CALENDAR_DAYS',
      salaryTreatment: 'SSO_AND_EMPLOYER',
      socialSecurityTreatmentLo: 'ຕາມກົດໝາຍແຮງງານ ແລະ ປະກັນສັງຄົມ',
      socialSecurityTreatmentEn: 'Protected under Labour Law Art. 98 & Social Security Law',
      approvalWorkflowSteps: ['HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Routed directly through HR to protect medical privacy.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-nursing-v1',
      leaveTypeId: getLtId('NURSING_BREAK'),
      leaveTypeCode: 'NURSING_BREAK',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ສິດພັກໃຫ້ນົມລູກ / ດູແລເດັກ 1 ຊົ່ວໂມງ/ວັນ (ມາດຕາ 98)',
      policyNameEn: 'Daily Childcare / Nursing Break — Art. 98 (1 Hour/Day)',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 98',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພະນັກງານຍິງທີ່ມີລູກອາຍຸຕ່ຳກວ່າ 12 ເດືອນ: ພັກ 1 ຊົ່ວໂມງ/ວັນ ໂດຍຮັບເງິນເດືອນປົກກະຕິ',
      eligibilityCriteriaEn: 'Female employee with infant under 12 months: 1 paid hour daily childcare entitlement',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '365.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: '1.00',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT', 'DAILY_WAGE', 'HOURLY'],
      requiredDocumentsLo: 'ສຳເນົາໃບເກີດລູກ (ຢັ້ງຢືນຄັ້ງດຽວ)',
      requiredDocumentsEn: 'Child birth certificate (one-time verification)',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'HOURLY',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຮັບເງິນເດືອນເຕັມ 100%',
      socialSecurityTreatmentEn: 'Full paid statutory childcare break',
      approvalWorkflowSteps: ['DEPT_MANAGER'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: '1 hour/day paid statutory entitlement.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-vaccination-v1',
      leaveTypeId: getLtId('CHILD_VACCINATION_LEAVE'),
      leaveTypeCode: 'CHILD_VACCINATION_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ລາພາລູກສັກວັກຊີນຕາມນັດໝາຍແພດ (ມາດຕາ 98–99)',
      policyNameEn: 'Child Vaccination Leave — Art. 98–99',
      legalReference: 'Lao Labour Law No. 43/NA (24 Dec 2013), Art. 98–99',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພາລູກໄປສັກວັກຊີນຕາມປຶ້ມສີບົວ / ໃບນັດໝາຍແພດ',
      eligibilityCriteriaEn: 'Scheduled pediatric vaccination appointment with medical booklet proof',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '6.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: '8.00',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT'],
      requiredDocumentsLo: 'ປຶ້ມສັກວັກຊີນ / ໃບນັດໝາຍແພດ',
      requiredDocumentsEn: 'Vaccination booklet / clinic appointment slip',
      requiresMedicalCertificate: true,
      isMedicalConfidential: true,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຮັບເງິນເດືອນປົກກະຕິ',
      socialSecurityTreatmentEn: 'Normal paid leave',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Does not deduct from annual leave.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-injury-v1',
      leaveTypeId: getLtId('OCCUPATIONAL_INJURY_LEAVE'),
      leaveTypeCode: 'OCCUPATIONAL_INJURY_LEAVE',
      versionNumber: 1,
      category: 'STATUTORY',
      policyNameLo: 'ລາພັກອຸປະຕິເຫດແຮງງານ / ພະຍາດອາຊີບ (ແຍກຈາກລາປ່ວຍທົ່ວໄປ)',
      policyNameEn: 'Occupational Injury / Disease Leave (Separate from Ordinary Sick Leave)',
      legalReference: 'Lao Labour Law Art. 56, 99 & Social Security Law',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ອຸປະຕິເຫດໃນໜ້າທີ່ວຽກງານ ຫຼື ພະຍາດອາຊີບ; ແຍກຂາດຈາກໂຄຕ້າລາປ່ວຍ 30 ວັນ',
      eligibilityCriteriaEn: 'Work-related accident or occupational disease; strictly isolated from 30-day ordinary sick leave quota',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '180.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'DAILY_WAGE', 'HOURLY', 'PIECE_RATE', 'FIXED_TERM_CONTRACT', 'PROBATION'],
      requiredDocumentsLo: 'ບົດບັນທຶກອຸປະຕິເຫດແຮງງານ & ໃບຢັ້ງຢືນແພດ',
      requiredDocumentsEn: 'Workplace incident report and physician medical certificate',
      requiresMedicalCertificate: true,
      isMedicalConfidential: true,
      countingMethod: 'CALENDAR_DAYS',
      salaryTreatment: 'SSO_AND_EMPLOYER',
      socialSecurityTreatmentLo: 'ປະກັນສັງຄົມອຸປະຕິເຫດແຮງງານ & ພັນທະນາຍຈ້າງ',
      socialSecurityTreatmentEn: 'Work injury Social Security coverage & employer statutory pay',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION', 'EXECUTIVE_MD'],
      directorApprovalThresholdDays: 1,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Strictly isolated from ordinary sick leave and annual leave.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-unpaid-v1',
      leaveTypeId: getLtId('UNPAID_LEAVE'),
      leaveTypeCode: 'UNPAID_LEAVE',
      versionNumber: 1,
      category: 'ENTERPRISE_BENEFIT',
      policyNameLo: 'ລາພັກບໍ່ຮັບເງິນເດືອນ (ຫັກເງິນເດືອນຕາມວັນເຮັດວຽກ)',
      policyNameEn: 'Unpaid Leave (Authorized Salary Deduction)',
      legalReference: 'LHSE Internal Employment Policy',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ຕ້ອງໄດ້ຮັບອະນຸມັດລ່ວງໜ້າຈາກຫົວໜ້າພະແນກ ແລະ ຝ່າຍ HR',
      eligibilityCriteriaEn: 'Requires prior department and HR approval; triggers proportional payroll deduction',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '30.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: '8.00',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT', 'PROBATION'],
      requiredDocumentsLo: 'ໃບສະເໜີຂໍລາພັກບໍ່ຮັບເງິນເດືອນ',
      requiredDocumentsEn: 'Written unpaid leave justification',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'UNPAID',
      socialSecurityTreatmentLo: 'ຫັກເງິນເດືອນຕາມສັດສ່ວນວັນລາທີ່ບໍ່ຮັບຄ່າຈ້າງ',
      socialSecurityTreatmentEn: 'Proportional salary deduction applied in Payroll Engine',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: 5,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Enterprise policy — salary deduction calculated strictly for UNPAID_LEAVE.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-training-v1',
      leaveTypeId: getLtId('TRAINING_LEAVE'),
      leaveTypeCode: 'TRAINING_LEAVE',
      versionNumber: 1,
      category: 'ENTERPRISE_BENEFIT',
      policyNameLo: 'ລາຝຶກອົບຮົມວິຊາຊີບ (ສິດສະຫວັດດີການອົງກອນ)',
      policyNameEn: 'Training Leave (Enterprise Benefit)',
      legalReference: 'LHSE Training & Development Policy',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພະນັກງານທີ່ໄດ້ຮັບອະນຸມັດເຂົ້າຮ່ວມຫຼັກສູດຝຶກອົບຮົມ',
      eligibilityCriteriaEn: 'Approved professional training program attendance',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '10.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT'],
      requiredDocumentsLo: 'ໜັງສືເຊີນ ຫຼື ຫຼັກສູດຝຶກອົບຮົມ',
      requiredDocumentsEn: 'Training invitation or course syllabus',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຮັບເງິນເດືອນປົກກະຕິ',
      socialSecurityTreatmentEn: 'Full salary paid',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: 5,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Enterprise benefit separated from statutory leave.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-study-v1',
      leaveTypeId: getLtId('STUDY_LEAVE'),
      leaveTypeCode: 'STUDY_LEAVE',
      versionNumber: 1,
      category: 'ENTERPRISE_BENEFIT',
      policyNameLo: 'ລາສຶກສາຕໍ່ (ສິດສະຫວັດດີການອົງກອນ)',
      policyNameEn: 'Study Leave (Enterprise Benefit)',
      legalReference: 'LHSE Internal Employment Policy',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ຕາມການອະນຸມັດຂອງຄະນະອຳນວຍການ ແລະ HR',
      eligibilityCriteriaEn: 'Subject to HR and Executive approval',
      minContinuousServiceDays: 365,
      dailyWorkerMinServiceDays: 365,
      entitlementDays: '15.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED'],
      requiredDocumentsLo: 'ໃບຢັ້ງຢືນສະຖາບັນການສຶກສາ / ຕາຕະລາງສອບເສັງ',
      requiredDocumentsEn: 'Educational institution admission / exam schedule',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຕາມສັນຍາອະນຸມັດສຶກສາຕໍ່',
      socialSecurityTreatmentEn: 'Per approved study agreement',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION', 'EXECUTIVE_MD'],
      directorApprovalThresholdDays: 1,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Enterprise benefit — requires director approval.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-comp-v1',
      leaveTypeId: getLtId('COMPENSATORY_LEAVE'),
      leaveTypeCode: 'COMPENSATORY_LEAVE',
      versionNumber: 1,
      category: 'ENTERPRISE_BENEFIT',
      policyNameLo: 'ລາພັກຊົດເຊີຍ (Compensatory Off)',
      policyNameEn: 'Compensatory Leave (Comp-Off)',
      legalReference: 'LHSE Policy & Lao Labour Law Art. 51/54',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ພະນັກງານທີ່ມີຍອດວັນພັກຊົດເຊີຍຈາກການເຮັດວຽກວັນພັກທີ່ໄດ້ຮັບອະນຸມັດ',
      eligibilityCriteriaEn: 'Granted from verified work on weekly rest days or public holidays',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '0.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: '8.00',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT'],
      requiredDocumentsLo: 'ບັນທຶກການເຮັດວຽກວັນພັກທີ່ໄດ້ຮັບອະນຸມັດ',
      requiredDocumentsEn: 'Approved weekend/holiday duty log',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຮັບເງິນເດືອນປົກກະຕິ',
      socialSecurityTreatmentEn: 'Full normal salary',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION'],
      directorApprovalThresholdDays: null,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Earned strictly via approved HR credit adjustments.',
      isActive: verifiedForPreview,
    },
    {
      id: 'lpv-special-v1',
      leaveTypeId: getLtId('SPECIAL_LEAVE'),
      leaveTypeCode: 'SPECIAL_LEAVE',
      versionNumber: 1,
      category: 'ENTERPRISE_BENEFIT',
      policyNameLo: 'ລາພັກພິເສດອື່ນໆ (ສິດສະຫວັດດີການອົງກອນ)',
      policyNameEn: 'Special Enterprise Leave',
      legalReference: 'LHSE Internal Employment Policy',
      officialSourceUrl: LAO_OFFICIAL_GAZETTE_URL,
      eligibilityCriteriaLo: 'ຕາມການພິຈາລະນາອະນຸມັດຂອງຄະນະອຳນວຍການ',
      eligibilityCriteriaEn: 'Discretionary approved enterprise special leave',
      minContinuousServiceDays: 0,
      dailyWorkerMinServiceDays: 0,
      entitlementDays: '5.00',
      hazardousEntitlementDays: null,
      minPostpartumDays: null,
      maxHourlyPerDay: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      employmentClassifications: ['MONTHLY_SALARIED', 'FIXED_TERM_CONTRACT'],
      requiredDocumentsLo: 'ເອກະສານອ້າງອີງຕາມກໍລະນີ',
      requiredDocumentsEn: 'Case-specific supporting documentation',
      requiresMedicalCertificate: false,
      isMedicalConfidential: false,
      countingMethod: 'WORKING_DAYS',
      salaryTreatment: 'FULL_PAY',
      socialSecurityTreatmentLo: 'ຕາມການອະນຸມັດຂອງຄະນະອຳນວຍການ',
      socialSecurityTreatmentEn: 'Per management approval',
      approvalWorkflowSteps: ['DEPT_MANAGER', 'HR_VERIFICATION', 'EXECUTIVE_MD'],
      directorApprovalThresholdDays: 1,
      maxCarryForwardDays: '0.00',
      allowEmployerUnusedCompensation: false,
      allowAutoExpiry: false,
      deductsFromAnnualLeave: false,
      legalVerificationStatus: status,
      verifiedByEmail: verifiedBy,
      verifiedAt,
      verificationNotes: 'Enterprise benefit separated from statutory entitlements.',
      isActive: verifiedForPreview,
    },
  ];
}

// ============================================================================
// 3. POLICY ACTIVATION GUARD (BLOCKS UNVERIFIED LEGAL RULES)
// ============================================================================

export function canActivateLeavePolicyVersion(
  policy: Pick<LeavePolicyVersionRecord, 'legalVerificationStatus' | 'legalReference' | 'officialSourceUrl'>,
): { allowed: boolean; code: string; reason: string } {
  if (policy.legalVerificationStatus !== 'HR_LEGAL_APPROVED') {
    return {
      allowed: false,
      code: 'DENY_UNVERIFIED_LEGAL_POLICY',
      reason: `Policy version has status "${policy.legalVerificationStatus}". HR/Legal verification approval (HR_LEGAL_APPROVED) is mandatory before activation.`,
    };
  }
  if (!policy.legalReference?.trim() || !policy.officialSourceUrl?.trim()) {
    return {
      allowed: false,
      code: 'DENY_MISSING_LEGAL_CITATION',
      reason: 'Policy version must specify both legalReference and officialSourceUrl before activation.',
    };
  }
  return { allowed: true, code: 'ALLOW_POLICY_ACTIVATION', reason: 'Verified policy ready for activation.' };
}

export function resolveActivePolicyVersion(
  policies: LeavePolicyVersionRecord[],
  leaveTypeCode: string,
  asOfDate: string,
  requireVerified = true,
): LeavePolicyVersionRecord | null {
  const candidates = policies
    .filter((p) => {
      if (p.leaveTypeCode !== leaveTypeCode) return false;
      if (requireVerified && p.legalVerificationStatus !== 'HR_LEGAL_APPROVED') return false;
      if (!p.isActive) return false;
      if (p.effectiveFrom > asOfDate) return false;
      if (p.effectiveTo && p.effectiveTo < asOfDate) return false;
      return true;
    })
    .sort((a, b) => {
      const dateCmp = b.effectiveFrom.localeCompare(a.effectiveFrom);
      if (dateCmp !== 0) return dateCmp;
      return b.versionNumber - a.versionNumber;
    });
  return candidates[0] ?? null;
}

// ============================================================================
// 4. EMPLOYEE ELIGIBILITY & ONE-YEAR / 90-DAY STATUTORY VERIFICATION
// ============================================================================

export interface EmployeeEligibilityInput {
  employeeId: string;
  hireDate: string | null | undefined;
  employmentStatus: string | null | undefined;
  employmentClassification: EmployeeWageClassification | null | undefined;
  hazardClassification: EmployeeHazardClassification | null | undefined;
  hazardApprovedBy?: string | null;
  workDaysMask?: string | null;
  gender?: 'FEMALE' | 'MALE' | 'UNSPECIFIED';
}

export interface EmployeeEligibilityResult {
  eligible: boolean;
  needsHrVerification: boolean;
  issues: string[];
  serviceDays: number;
  hasCompletedOneYearAnniversary: boolean;
  entitledDays: number;
  noteLo: string;
  noteEn: string;
}

/**
 * Checks exact 1-year employment anniversary using calendar dates (handles leap years accurately:
 * e.g., hired 2024-02-29 reaches 1-year anniversary on 2025-02-28 / 2025-03-01).
 */
export function hasReachedOneYearAnniversary(hireDate: string, asOfDate: string): boolean {
  if (!isValidIsoDate(hireDate) || !isValidIsoDate(asOfDate)) return false;
  if (asOfDate < hireDate) return false;
  const [hy, hm, hd] = hireDate.split('-').map(Number);
  const anniversaryYear = hy + 1;
  // If hired on Feb 29 of a leap year and next year is not a leap year, anniversary completes on Mar 1
  const targetMonth = hm === 2 && hd === 29 && !isLeapYear(anniversaryYear) ? 3 : hm;
  const targetDay = hm === 2 && hd === 29 && !isLeapYear(anniversaryYear) ? 1 : hd;
  const anniversaryIso = `${String(anniversaryYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
  return asOfDate >= anniversaryIso;
}

export function calculateContinuousServiceDays(hireDate: string, asOfDate: string): number {
  if (!isValidIsoDate(hireDate) || !isValidIsoDate(asOfDate)) return 0;
  const diffMs = Date.parse(`${asOfDate}T00:00:00Z`) - Date.parse(`${hireDate}T00:00:00Z`);
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

export function evaluateEmployeeLeaveEligibility(params: {
  employee: EmployeeEligibilityInput;
  policy: LeavePolicyVersionRecord;
  asOfDate: string;
}): EmployeeEligibilityResult {
  const { employee, policy, asOfDate } = params;
  const issues: string[] = [];

  if (!employee.hireDate || !isValidIsoDate(employee.hireDate)) {
    issues.push('MISSING_HIRE_DATE');
  }
  if (!employee.employmentClassification) {
    issues.push('MISSING_EMPLOYMENT_CLASSIFICATION');
  }
  if (!employee.workDaysMask || !employee.workDaysMask.trim()) {
    issues.push('MISSING_WORK_SCHEDULE');
  }
  if (employee.employmentStatus && !['ACTIVE', 'ON_LEAVE', 'PROBATION'].includes(employee.employmentStatus)) {
    issues.push(`INACTIVE_STATUS_${employee.employmentStatus}`);
  }

  // Flag missing mandatory fields — NEVER fabricate hire date or auto-assign 15 days
  if (issues.includes('MISSING_HIRE_DATE') || issues.includes('MISSING_EMPLOYMENT_CLASSIFICATION')) {
    return {
      eligible: false,
      needsHrVerification: true,
      issues,
      serviceDays: 0,
      hasCompletedOneYearAnniversary: false,
      entitledDays: 0,
      noteLo: 'ຂໍ້ມູນພະນັກງານບໍ່ຄົບຖ້ວນ (ຂາດວັນເລີ່ມວຽກ ຫຼື ປະເພດສັນຍາ) — ກະລຸນາໃຫ້ HR ກວດສອບກ່ອນກຳນົດສິດລາພັກ',
      noteEn: 'Missing mandatory HR fields (hire date or employment classification) — flagged for HR verification before granting entitlement.',
    };
  }

  const serviceDays = calculateContinuousServiceDays(employee.hireDate!, asOfDate);
  const completedOneYear = hasReachedOneYearAnniversary(employee.hireDate!, asOfDate);

  // ANNUAL_LEAVE (Art. 57): 1-year continuous service required; 15 days standard, 18 days ONLY with individual approved hazard record
  if (policy.leaveTypeCode === 'ANNUAL_LEAVE') {
    if (!completedOneYear) {
      return {
        eligible: false,
        needsHrVerification: issues.length > 0,
        issues,
        serviceDays,
        hasCompletedOneYearAnniversary: false,
        entitledDays: 0,
        noteLo: `ຍັງບໍ່ຄົບ 1 ປີຕາມມາດຕາ 57 (ອາຍຸງານ ${serviceDays} ວັນ) — ສິດພັກປະຈຳປີຕາມກົດໝາຍຍັງເປັນ 0 ວັນ`,
        noteEn: `Under 1-year statutory continuous service (Art. 57; ${serviceDays} days worked) — statutory annual entitlement is 0 days until 1-year anniversary.`,
      };
    }

    const isVerifiedHazardous =
      employee.hazardClassification === 'HAZARDOUS_APPROVED' && Boolean(employee.hazardApprovedBy);
    if (employee.hazardClassification === 'HAZARDOUS_APPROVED' && !employee.hazardApprovedBy) {
      issues.push('UNAPPROVED_HAZARD_CLASSIFICATION');
    }
    const entitled =
      isVerifiedHazardous && policy.hazardousEntitlementDays
        ? Number(policy.hazardousEntitlementDays)
        : Number(policy.entitlementDays);

    return {
      eligible: true,
      needsHrVerification: issues.length > 0,
      issues,
      serviceDays,
      hasCompletedOneYearAnniversary: true,
      entitledDays: entitled,
      noteLo: isVerifiedHazardous
        ? `ມີສິດພັກປະຈຳປີ ${entitled} ວັນ (ວຽກໜັກ/ອັນຕະລາຍທີ່ອະນຸມັດລາຍບຸກຄົນ ຕາມມາດຕາ 57)`
        : `ມີສິດພັກປະຈຳປີ ${entitled} ວັນ (ພະນັກງານມາດຕະຖານຄົບ 1 ປີ ຕາມມາດຕາ 57)`,
      noteEn: isVerifiedHazardous
        ? `Eligible for ${entitled} days annual leave (individually approved hazardous work, Art. 57).`
        : `Eligible for ${entitled} days annual leave (standard employee >= 1 year, Art. 57).`,
    };
  }

  // SICK_LEAVE (Art. 56): Monthly salaried up to 30 paid days with medical cert; Daily/Hourly/Piece-rate/Fixed-contract require > 90 days
  if (policy.leaveTypeCode === 'SICK_LEAVE') {
    const isNonMonthly = ['DAILY_WAGE', 'HOURLY', 'PIECE_RATE', 'FIXED_TERM_CONTRACT'].includes(
      employee.employmentClassification!,
    );
    if (isNonMonthly && serviceDays <= 90) {
      return {
        eligible: false,
        needsHrVerification: issues.length > 0,
        issues: [...issues, 'SICK_LEAVE_UNDER_90_DAYS'],
        serviceDays,
        hasCompletedOneYearAnniversary: completedOneYear,
        entitledDays: 0,
        noteLo: `ແຮງງານປະເພດ ${employee.employmentClassification} ຕ້ອງເຮັດວຽກເກີນ 90 ວັນຕາມມາດຕາ 56 (ປັດຈຸບັນ ${serviceDays} ວັນ)`,
        noteEn: `${employee.employmentClassification} worker requires more than 90 continuous days for paid sick leave under Art. 56 (currently ${serviceDays} days).`,
      };
    }
    const entitled = Number(policy.entitlementDays);
    return {
      eligible: true,
      needsHrVerification: issues.length > 0,
      issues,
      serviceDays,
      hasCompletedOneYearAnniversary: completedOneYear,
      entitledDays: entitled,
      noteLo: `ມີສິດລາປ່ວຍຮັບເງິນເດືອນສູງສຸດ ${entitled} ວັນ/ປີ (ຕ້ອງມີໃບຢັ້ງຢືນແພດ ຕາມມາດຕາ 56)`,
      noteEn: `Eligible for up to ${entitled} paid sick days/yr with medical certification (Art. 56).`,
    };
  }

  // MATERNITY / MULTIPLE_BIRTH / MISCARRIAGE / NURSING_BREAK (Art. 98)
  if (
    ['MATERNITY_LEAVE', 'MULTIPLE_BIRTH_LEAVE', 'MISCARRIAGE_LEAVE', 'NURSING_BREAK'].includes(
      policy.leaveTypeCode,
    )
  ) {
    if (employee.gender === 'MALE') {
      return {
        eligible: false,
        needsHrVerification: false,
        issues: ['GENDER_NOT_ELIGIBLE_MATERNITY'],
        serviceDays,
        hasCompletedOneYearAnniversary: completedOneYear,
        entitledDays: 0,
        noteLo: 'ສິດລາຄອດລູກ / ໃຫ້ນົມລູກ ຕາມມາດຕາ 98 ສຳລັບພະນັກງານຍິງ (ພະນັກງານຊາຍສາມາດໃຊ້ລາກິດສ່ວນຕົວມາດຕາ 58 ເມື່ອພັນລະຍາຄອດລູກ)',
        noteEn: 'Art. 98 maternity/nursing leave applies to eligible female employees (male employees may use Art. 58 personal leave for spouse childbirth).',
      };
    }
    const entitled = Number(policy.entitlementDays);
    return {
      eligible: true,
      needsHrVerification: issues.length > 0,
      issues,
      serviceDays,
      hasCompletedOneYearAnniversary: completedOneYear,
      entitledDays: entitled,
      noteLo: `ມີສິດຕາມມາດຕາ 98 (${entitled} ວັນ/ປີ, ບໍ່ຫັກຈາກພັກປະຈຳປີ)`,
      noteEn: `Eligible under Art. 98 (${entitled} days baseline; does not deduct from annual leave).`,
    };
  }

  // Default statutory/enterprise check
  if (policy.minContinuousServiceDays > 0 && serviceDays < policy.minContinuousServiceDays) {
    return {
      eligible: false,
      needsHrVerification: issues.length > 0,
      issues: [...issues, 'MIN_SERVICE_NOT_MET'],
      serviceDays,
      hasCompletedOneYearAnniversary: completedOneYear,
      entitledDays: 0,
      noteLo: `ຕ້ອງມີອາຍຸງານຢ່າງໜ້ອຍ ${policy.minContinuousServiceDays} ວັນ (ປັດຈຸບັນ ${serviceDays} ວັນ)`,
      noteEn: `Requires at least ${policy.minContinuousServiceDays} days continuous service (currently ${serviceDays} days).`,
    };
  }

  const entitled = Number(policy.entitlementDays);
  return {
    eligible: true,
    needsHrVerification: issues.length > 0,
    issues,
    serviceDays,
    hasCompletedOneYearAnniversary: completedOneYear,
    entitledDays: entitled,
    noteLo: `ມີສິດຕາມນະໂຍບາຍ (${entitled} ວັນ)`,
    noteEn: `Eligible under active policy (${entitled} days).`,
  };
}

// ============================================================================
// 5. SERVER-SIDE PRECISION DURATION CALCULATOR (ASIA/VIENTIANE)
// ============================================================================

export interface PreciseDurationInput {
  startDate: string;
  endDate: string;
  durationMode: LeaveDurationMode;
  hourlyHours?: number | null;
  countingMethod: LeaveCountingMethod;
  workDaysMask?: string | null;
  standardDailyMinutes?: number;
  holidays: Array<Pick<HolidayCalendarRecord, 'holidayDate' | 'nameLo' | 'officeId' | 'isNational'>>;
  employeeOfficeId?: string | null;
  employeeGender?: 'FEMALE' | 'MALE' | 'UNSPECIFIED';
  allowHalfDay?: boolean;
  allowHourly?: boolean;
  maxHourlyPerDay?: number | null;
}

export interface PreciseDurationResult {
  valid: boolean;
  code: string;
  error?: string;
  totalDays: number;
  totalMinutes: number;
  excludedWeekendDays: number;
  excludedHolidayDays: number;
  yearlyBreakdown: Record<number, number>;
  days: LeaveRequestDayRecord[];
}

export function calculatePreciseLeaveDuration(input: PreciseDurationInput): PreciseDurationResult {
  const {
    startDate,
    endDate,
    durationMode,
    hourlyHours = null,
    countingMethod,
    workDaysMask = '1,2,3,4,5',
    standardDailyMinutes = DEFAULT_STANDARD_DAY_MINUTES,
    holidays,
    employeeOfficeId = null,
    allowHalfDay = true,
    allowHourly = false,
    maxHourlyPerDay = null,
  } = input;

  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return {
      valid: false,
      code: 'INVALID_DATE_FORMAT',
      error: 'Invalid ISO date format (expected valid YYYY-MM-DD).',
      totalDays: 0,
      totalMinutes: 0,
      excludedWeekendDays: 0,
      excludedHolidayDays: 0,
      yearlyBreakdown: {},
      days: [],
    };
  }

  if (endDate < startDate) {
    return {
      valid: false,
      code: 'END_BEFORE_START',
      error: 'Leave end date cannot be earlier than start date.',
      totalDays: 0,
      totalMinutes: 0,
      excludedWeekendDays: 0,
      excludedHolidayDays: 0,
      yearlyBreakdown: {},
      days: [],
    };
  }

  if ((durationMode === 'HALF_DAY_AM' || durationMode === 'HALF_DAY_PM') && !allowHalfDay) {
    return {
      valid: false,
      code: 'HALF_DAY_NOT_ALLOWED',
      error: 'Half-day leave is not permitted for this leave type.',
      totalDays: 0,
      totalMinutes: 0,
      excludedWeekendDays: 0,
      excludedHolidayDays: 0,
      yearlyBreakdown: {},
      days: [],
    };
  }

  if ((durationMode === 'HALF_DAY_AM' || durationMode === 'HALF_DAY_PM') && startDate !== endDate) {
    return {
      valid: false,
      code: 'HALF_DAY_SINGLE_DATE_REQUIRED',
      error: 'Half-day morning or afternoon leave must start and end on the same date.',
      totalDays: 0,
      totalMinutes: 0,
      excludedWeekendDays: 0,
      excludedHolidayDays: 0,
      yearlyBreakdown: {},
      days: [],
    };
  }

  if (durationMode === 'HOURLY') {
    if (!allowHourly && countingMethod !== 'HOURLY') {
      return {
        valid: false,
        code: 'HOURLY_NOT_ALLOWED',
        error: 'Hourly leave is not authorized under this leave policy.',
        totalDays: 0,
        totalMinutes: 0,
        excludedWeekendDays: 0,
        excludedHolidayDays: 0,
        yearlyBreakdown: {},
        days: [],
      };
    }
    const hrs = Number(hourlyHours ?? 0);
    const maxHrs = maxHourlyPerDay ?? standardDailyMinutes / 60;
    if (!Number.isFinite(hrs) || hrs <= 0 || hrs > maxHrs) {
      return {
        valid: false,
        code: 'INVALID_HOURLY_DURATION',
        error: `Hourly leave must be greater than 0 and at most ${maxHrs} hour(s) per day.`,
        totalDays: 0,
        totalMinutes: 0,
        excludedWeekendDays: 0,
        excludedHolidayDays: 0,
        yearlyBreakdown: {},
        days: [],
      };
    }
  }

  const workingDaysSet = parseWorkDaysMask(workDaysMask);
  const holidayMap = new Map<string, { nameLo: string; isSubstitute: boolean }>();
  for (const h of holidays) {
    if (h.officeId && employeeOfficeId && h.officeId !== employeeOfficeId) continue;
    const isSub = /ຊົດເຊີຍ|substitute/i.test(h.nameLo);
    holidayMap.set(h.holidayDate, { nameLo: h.nameLo, isSubstitute: isSub });
  }

  const days: LeaveRequestDayRecord[] = [];
  const yearlyMinutes: Record<number, number> = {};
  let totalMinutes = 0;
  let excludedWeekendDays = 0;
  let excludedHolidayDays = 0;

  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  let safetyCounter = 0;

  while (cursor <= end && safetyCounter < 400) {
    const iso = cursor.toISOString().slice(0, 10);
    const year = cursor.getUTCFullYear();
    const dow = cursor.getUTCDay(); // 0=Sun..6=Sat
    const holiday = holidayMap.get(iso);
    const isWorkingDay = workingDaysSet.has(dow);

    if (countingMethod === 'CALENDAR_DAYS') {
      // Maternity, Multiple Birth, Miscarriage, Occupational Injury count consecutive calendar days
      const mins = standardDailyMinutes;
      totalMinutes += mins;
      yearlyMinutes[year] = (yearlyMinutes[year] ?? 0) + mins;
      days.push({
        workDate: iso,
        leaveYear: year,
        dayOfWeek: dow,
        dayStatus: 'COUNTED_LEAVE',
        durationMode: 'FULL_DAY',
        countedMinutes: mins,
        countedDays: formatDaysFixed(minutesToDaysDecimal(mins, standardDailyMinutes)),
        holidayNameLo: holiday?.nameLo ?? null,
      });
    } else {
      // WORKING_DAYS, PER_EVENT, HOURLY exclude employee weekly rest days & applicable public/substitute holidays
      if (!isWorkingDay) {
        excludedWeekendDays += 1;
        days.push({
          workDate: iso,
          leaveYear: year,
          dayOfWeek: dow,
          dayStatus: 'WEEKLY_REST',
          durationMode,
          countedMinutes: 0,
          countedDays: '0.00',
          holidayNameLo: null,
        });
      } else if (holiday) {
        excludedHolidayDays += 1;
        days.push({
          workDate: iso,
          leaveYear: year,
          dayOfWeek: dow,
          dayStatus: holiday.isSubstitute ? 'SUBSTITUTE_HOLIDAY' : 'PUBLIC_HOLIDAY',
          durationMode,
          countedMinutes: 0,
          countedDays: '0.00',
          holidayNameLo: holiday.nameLo,
        });
      } else {
        let mins = standardDailyMinutes;
        if (durationMode === 'HALF_DAY_AM' || durationMode === 'HALF_DAY_PM') {
          mins = Math.round(standardDailyMinutes / 2);
        } else if (durationMode === 'HOURLY') {
          mins = Math.round(Number(hourlyHours ?? 1) * 60);
        }
        totalMinutes += mins;
        yearlyMinutes[year] = (yearlyMinutes[year] ?? 0) + mins;
        days.push({
          workDate: iso,
          leaveYear: year,
          dayOfWeek: dow,
          dayStatus: 'COUNTED_LEAVE',
          durationMode,
          countedMinutes: mins,
          countedDays: formatDaysFixed(minutesToDaysDecimal(mins, standardDailyMinutes)),
          holidayNameLo: null,
        });
      }
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safetyCounter += 1;
  }

  if (totalMinutes <= 0) {
    return {
      valid: false,
      code: 'ZERO_WORKING_DAYS',
      error: 'Selected date range contains only weekly rest days or public holidays.',
      totalDays: 0,
      totalMinutes: 0,
      excludedWeekendDays,
      excludedHolidayDays,
      yearlyBreakdown: {},
      days,
    };
  }

  const yearlyBreakdown: Record<number, number> = {};
  for (const [yrStr, mins] of Object.entries(yearlyMinutes)) {
    yearlyBreakdown[Number(yrStr)] = minutesToDaysDecimal(mins, standardDailyMinutes);
  }

  return {
    valid: true,
    code: 'DURATION_VALID',
    totalDays: minutesToDaysDecimal(totalMinutes, standardDailyMinutes),
    totalMinutes,
    excludedWeekendDays,
    excludedHolidayDays,
    yearlyBreakdown,
    days,
  };
}

// ============================================================================
// 6. APPEND-ONLY LEAVE BALANCE LEDGER RECONCILIATION ENGINE
// ============================================================================

export interface LedgerBalanceBreakdown {
  openingBalanceDays: number;
  entitledDays: number;
  carriedForwardDays: number;
  positiveAdjustmentDays: number;
  negativeAdjustmentDays: number;
  manualAdjustmentNetDays: number;
  pendingDays: number;
  approvedFutureDays: number;
  usedDays: number;
  settledOrExpiredDays: number;
  availableDays: number;
  availableMinutes: number;
}

/**
 * Exact formula (Section 11):
 * Available Balance =
 *   Verified Opening Balance
 *   + Granted Entitlement
 *   + Authorized Carry Forward
 *   + Positive Adjustments
 *   - Negative Adjustments
 *   - Consumed Leave
 *   - Approved Future Leave
 *   - Pending Reservations
 *   - Lawfully Settled or Expired Leave
 *
 * Uses integer minutes internally to guarantee zero float drift and exact ledger reconciliation.
 */
export function reconcileLeaveBalanceFromLedger(
  entries: Array<Pick<LeaveBalanceLedgerRecord, 'entryType' | 'deltaMinutes'>>,
  standardDailyMinutes = DEFAULT_STANDARD_DAY_MINUTES,
): LedgerBalanceBreakdown {
  let openingMin = 0;
  let entitledMin = 0;
  let carryMin = 0;
  let posAdjMin = 0;
  let negAdjMin = 0;
  let pendingMin = 0;
  let approvedFutureMin = 0;
  let usedMin = 0;
  let settledExpiredMin = 0;

  for (const entry of entries) {
    const m = Math.round(entry.deltaMinutes);
    switch (entry.entryType) {
      case 'OPENING_BALANCE':
        openingMin += m;
        break;
      case 'ENTITLEMENT_GRANT':
        entitledMin += m;
        break;
      case 'CARRY_FORWARD':
        carryMin += m;
        break;
      case 'ADJUSTMENT_POSITIVE':
        posAdjMin += Math.abs(m);
        break;
      case 'ADJUSTMENT_NEGATIVE':
        negAdjMin += Math.abs(m);
        break;
      case 'PENDING_RESERVATION':
        // Reservation stored as negative deltaMinutes (reduces available)
        pendingMin += Math.abs(m);
        break;
      case 'RESERVATION_RELEASE':
        // Release stored as positive deltaMinutes (frees pending reservation)
        pendingMin = Math.max(0, pendingMin - Math.abs(m));
        break;
      case 'APPROVAL_COMMITMENT':
        // Stored as negative deltaMinutes when moving to approved future
        approvedFutureMin += Math.abs(m);
        break;
      case 'CONSUMPTION':
        // Converts approved commitment into consumed leave (or direct consumption)
        if (approvedFutureMin >= Math.abs(m)) {
          approvedFutureMin -= Math.abs(m);
        }
        usedMin += Math.abs(m);
        break;
      case 'CANCELLATION_REVERSAL': {
        // Reverses commitment or consumption cleanly without double-crediting
        let remainingToReverse = Math.abs(m);
        if (approvedFutureMin > 0) {
          const fromApproved = Math.min(approvedFutureMin, remainingToReverse);
          approvedFutureMin -= fromApproved;
          remainingToReverse -= fromApproved;
        }
        if (remainingToReverse > 0 && usedMin > 0) {
          const fromUsed = Math.min(usedMin, remainingToReverse);
          usedMin -= fromUsed;
          remainingToReverse -= fromUsed;
        }
        if (remainingToReverse > 0 && pendingMin > 0) {
          const fromPending = Math.min(pendingMin, remainingToReverse);
          pendingMin -= fromPending;
        }
        break;
      }
      case 'SETTLEMENT_COMPENSATION':
      case 'AUTHORIZED_EXPIRY':
        settledExpiredMin += Math.abs(m);
        break;
    }
  }

  const availableMinutes =
    openingMin +
    entitledMin +
    carryMin +
    posAdjMin -
    negAdjMin -
    usedMin -
    approvedFutureMin -
    pendingMin -
    settledExpiredMin;

  return {
    openingBalanceDays: minutesToDaysDecimal(openingMin, standardDailyMinutes),
    entitledDays: minutesToDaysDecimal(entitledMin, standardDailyMinutes),
    carriedForwardDays: minutesToDaysDecimal(carryMin, standardDailyMinutes),
    positiveAdjustmentDays: minutesToDaysDecimal(posAdjMin, standardDailyMinutes),
    negativeAdjustmentDays: minutesToDaysDecimal(negAdjMin, standardDailyMinutes),
    manualAdjustmentNetDays: minutesToDaysDecimal(posAdjMin - negAdjMin, standardDailyMinutes),
    pendingDays: minutesToDaysDecimal(pendingMin, standardDailyMinutes),
    approvedFutureDays: minutesToDaysDecimal(approvedFutureMin, standardDailyMinutes),
    usedDays: minutesToDaysDecimal(usedMin, standardDailyMinutes),
    settledOrExpiredDays: minutesToDaysDecimal(settledExpiredMin, standardDailyMinutes),
    availableDays: minutesToDaysDecimal(availableMinutes, standardDailyMinutes),
    availableMinutes,
  };
}

/**
 * Generates exact append-only ledger delta postings for every leave request lifecycle transition.
 * Guarantees NO duplicate deduction on submit -> approve -> complete and exact reversal on cancel/reject/withdraw.
 */
export function buildLifecycleLedgerEntries(params: {
  fromStatus: LeaveRequestWorkflowStatus | null;
  toStatus: LeaveRequestWorkflowStatus;
  leaveRequestId: string;
  requestCode: string;
  employeeId: string;
  leaveTypeId: string;
  leaveYear: number;
  requestedMinutes: number;
  cancelMinutes?: number;
  policyVersionId: string | null;
  actorUserId: string | null;
  reason: string;
}): Array<Omit<LeaveBalanceLedgerRecord, 'id' | 'createdAt'>> {
  const {
    fromStatus,
    toStatus,
    leaveRequestId,
    requestCode,
    employeeId,
    leaveTypeId,
    leaveYear,
    requestedMinutes,
    cancelMinutes,
    policyVersionId,
    actorUserId,
    reason,
  } = params;

  const makeEntry = (
    entryType: LeaveLedgerEntryType,
    deltaMinutes: number,
    suffix: string,
    note: string,
  ): Omit<LeaveBalanceLedgerRecord, 'id' | 'createdAt'> => ({
    employeeId,
    leaveTypeId,
    leaveYear,
    leaveRequestId,
    entryType,
    deltaMinutes,
    deltaDays: formatDaysFixed(minutesToDaysDecimal(deltaMinutes)),
    idempotencyKey: `LVR:${leaveRequestId}:${suffix}`,
    policyVersionId,
    reason: note,
    actorUserId,
  });

  // DRAFT: no ledger deduction
  if (toStatus === 'DRAFT') return [];

  // SUBMITTED (from null, DRAFT, or RETURNED): reserve applicable entitlement
  if (toStatus === 'SUBMITTED' && (fromStatus === null || fromStatus === 'DRAFT' || fromStatus === 'RETURNED')) {
    return [
      makeEntry(
        'PENDING_RESERVATION',
        -Math.abs(requestedMinutes),
        `RESERVE:${fromStatus ?? 'NEW'}`,
        `Reserved pending leave ${requestCode}: ${reason}`,
      ),
    ];
  }

  // RETURNED / REJECTED / WITHDRAWN from SUBMITTED or UNDER_REVIEW: release pending reservation
  if (
    (toStatus === 'RETURNED' || toStatus === 'REJECTED' || toStatus === 'WITHDRAWN') &&
    (fromStatus === 'SUBMITTED' || fromStatus === 'UNDER_REVIEW')
  ) {
    return [
      makeEntry(
        'RESERVATION_RELEASE',
        Math.abs(requestedMinutes),
        `RELEASE:${toStatus}`,
        `Released reservation (${toStatus}) for ${requestCode}: ${reason}`,
      ),
    ];
  }

  // APPROVED from SUBMITTED or UNDER_REVIEW: release pending reservation + post approval commitment (net 0 double-deduction!)
  if (toStatus === 'APPROVED' && (fromStatus === 'SUBMITTED' || fromStatus === 'UNDER_REVIEW')) {
    return [
      makeEntry(
        'RESERVATION_RELEASE',
        Math.abs(requestedMinutes),
        'APPROVE_RELEASE_PENDING',
        `Convert pending reservation to approved commitment for ${requestCode}`,
      ),
      makeEntry(
        'APPROVAL_COMMITMENT',
        -Math.abs(requestedMinutes),
        'APPROVE_COMMIT',
        `Approved leave commitment ${requestCode}: ${reason}`,
      ),
    ];
  }

  // COMPLETED from APPROVED: convert approved commitment into consumed leave (net 0 double-deduction!)
  if (toStatus === 'COMPLETED' && fromStatus === 'APPROVED') {
    return [
      makeEntry(
        'CONSUMPTION',
        -Math.abs(requestedMinutes),
        'COMPLETE_CONSUME',
        `Leave taken/completed ${requestCode}`,
      ),
    ];
  }

  // CANCELLED (full or partial cancellation) from APPROVED or COMPLETED
  if (toStatus === 'CANCELLED' && (fromStatus === 'APPROVED' || fromStatus === 'COMPLETED')) {
    const mins = Math.min(Math.abs(cancelMinutes ?? requestedMinutes), Math.abs(requestedMinutes));
    if (mins <= 0) return [];
    const partialTag = mins < Math.abs(requestedMinutes) ? `PARTIAL_${mins}` : 'FULL';
    return [
      makeEntry(
        'CANCELLATION_REVERSAL',
        mins,
        `CANCEL_REV:${partialTag}`,
        `Cancelled ${minutesToDaysDecimal(mins)} day(s) of ${requestCode}: ${reason}`,
      ),
    ];
  }

  // CANCELLED from SUBMITTED/UNDER_REVIEW: release pending reservation
  if (toStatus === 'CANCELLED' && (fromStatus === 'SUBMITTED' || fromStatus === 'UNDER_REVIEW')) {
    return [
      makeEntry(
        'RESERVATION_RELEASE',
        Math.abs(requestedMinutes),
        'CANCEL_RELEASE_PENDING',
        `Cancelled pending request ${requestCode}: ${reason}`,
      ),
    ];
  }

  return [];
}

// ============================================================================
// 7. OVERLAP, CONCURRENCY & IDEMPOTENCY VALIDATION
// ============================================================================

export function detectLeaveDateOverlap(
  existingRequests: Array<{ id: string; startDate: string; endDate: string; status: string; durationMode?: LeaveDurationMode }>,
  proposedStart: string,
  proposedEnd: string,
  proposedMode: LeaveDurationMode = 'FULL_DAY',
  excludeRequestId?: string,
): { hasOverlap: boolean; conflictingRequestId?: string } {
  const blockingStatuses = new Set(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'COMPLETED']);
  for (const req of existingRequests) {
    if (excludeRequestId && req.id === excludeRequestId) continue;
    if (!blockingStatuses.has(req.status)) continue;
    if (proposedStart <= req.endDate && proposedEnd >= req.startDate) {
      // Allow complementary AM + PM half-days on the exact same date
      if (
        proposedStart === proposedEnd &&
        req.startDate === req.endDate &&
        proposedStart === req.startDate &&
        ((proposedMode === 'HALF_DAY_AM' && req.durationMode === 'HALF_DAY_PM') ||
          (proposedMode === 'HALF_DAY_PM' && req.durationMode === 'HALF_DAY_AM'))
      ) {
        continue;
      }
      return { hasOverlap: true, conflictingRequestId: req.id };
    }
  }
  return { hasOverlap: false };
}

export function resolveRequiredApprovalSteps(
  policy: LeavePolicyVersionRecord,
  requestedDays: number,
): string[] {
  const steps = [...policy.approvalWorkflowSteps];
  if (
    policy.directorApprovalThresholdDays !== null &&
    requestedDays >= policy.directorApprovalThresholdDays &&
    !steps.includes('EXECUTIVE_MD')
  ) {
    steps.push('EXECUTIVE_MD');
  }
  return steps.length > 0 ? steps : ['DEPT_MANAGER', 'HR_VERIFICATION'];
}

// ============================================================================
// 8. SECURITY, RBAC/ABAC, SOD & MEDICAL PRIVACY CONTROLS (SECTION 21)
// ============================================================================

export function canAccessMedicalAttachment(
  actor: HrmActorContext,
  record: { organizationId: string; employeeId: string; requesterUserId?: string | null; isMedicalConfidential: boolean },
): HrmPolicyDecision {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization access denied.' };
  }
  const isOwner =
    (record.requesterUserId && record.requesterUserId === actor.id) ||
    (actor.linkedEmployeeId && actor.linkedEmployeeId === record.employeeId);
  if (isOwner) {
    return { allowed: true, code: 'ALLOW_SELF_MEDICAL', reason: 'Employee accessing own uploaded medical document.' };
  }
  if (!record.isMedicalConfidential) {
    // Non-medical supporting proof (e.g., training invite) follows standard HR/Manager scope
    if (
      ['HR_MANAGER', 'HR_OFFICER', 'EXECUTIVE_MD', 'DEPT_MANAGER', 'INTERNAL_AUDITOR'].includes(actor.roleCode)
    ) {
      return { allowed: true, code: 'ALLOW_SUPPORTING_DOC', reason: 'Authorized access to non-medical supporting document.' };
    }
  }
  // Strictly confidential medical documents: ONLY authorized HR personnel (never IT Admin, Finance, or other employees)
  if (actor.roleCode === 'SUPER_ADMIN') {
    return {
      allowed: false,
      code: 'DENY_IT_ADMIN_MEDICAL_PRIVACY',
      reason: 'System Administrator is strictly blocked from accessing confidential employee medical certificates.',
    };
  }
  if (actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER') {
    return { allowed: true, code: 'ALLOW_HR_MEDICAL_VERIFICATION', reason: 'Authorized HR verification of medical certificate.' };
  }
  return {
    allowed: false,
    code: 'DENY_MEDICAL_PRIVACY_SCOPE',
    reason: `Role ${actor.roleCode} is not permitted to view confidential employee medical records.`,
  };
}

export function canPerformLeaveApprovalAction(
  actor: HrmActorContext,
  request: {
    organizationId: string;
    officeId: string;
    departmentId: string;
    employeeId: string;
    requesterUserId?: string | null;
    status: LeaveRequestWorkflowStatus;
  },
  action: LeaveApprovalDecisionAction,
): HrmPolicyDecision {
  if (actor.organizationId !== request.organizationId) {
    return { allowed: false, code: 'DENY_ORG_MISMATCH', reason: 'Cross-organization action denied.' };
  }
  if (actor.roleCode === 'INTERNAL_AUDITOR') {
    return { allowed: false, code: 'DENY_SOD_AUDITOR_READ_ONLY', reason: 'Internal Auditor is read-only (SOD-03).' };
  }
  if (actor.roleCode === 'SUPER_ADMIN') {
    return { allowed: false, code: 'DENY_IT_ADMIN_APPROVAL', reason: 'IT Administrator cannot approve or alter employee leave requests.' };
  }
  const isSelf =
    (request.requesterUserId && request.requesterUserId === actor.id) ||
    (actor.linkedEmployeeId && actor.linkedEmployeeId === request.employeeId);
  if (isSelf) {
    return {
      allowed: false,
      code: 'DENY_SOD_SELF_APPROVAL',
      reason: 'Separation of Duties violation: employees and managers cannot approve, return, or cancel-review their own leave request.',
    };
  }

  if (action === 'EMERGENCY_APPROVE') {
    if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER') {
      return { allowed: true, code: 'ALLOW_EMERGENCY_APPROVAL', reason: 'Authorized Executive/HR emergency leave approval.' };
    }
    return { allowed: false, code: 'DENY_EMERGENCY_ROLE', reason: 'Only HR Manager or Managing Director may issue emergency leave approval.' };
  }

  if (action === 'CANCEL_APPROVED') {
    if (actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER' || actor.roleCode === 'EXECUTIVE_MD') {
      return { allowed: true, code: 'ALLOW_HR_CANCEL_APPROVED', reason: 'Authorized HR/Executive cancellation of approved leave.' };
    }
    return { allowed: false, code: 'DENY_CANCEL_APPROVED_SCOPE', reason: 'Cancelling approved leave requires HR or Director authorization.' };
  }

  if (actor.roleCode === 'EXECUTIVE_MD' || actor.roleCode === 'HR_MANAGER' || actor.roleCode === 'HR_OFFICER') {
    return { allowed: true, code: 'ALLOW_HR_EXEC_DECISION', reason: 'Authorized HR/Executive leave decision.' };
  }

  if (actor.roleCode === 'DEPT_MANAGER') {
    if (actor.departmentId && actor.departmentId === request.departmentId) {
      return { allowed: true, code: 'ALLOW_DEPT_MANAGER_DECISION', reason: 'Department Head decision within assigned department.' };
    }
    return {
      allowed: false,
      code: 'DENY_CROSS_DEPARTMENT',
      reason: 'Department Head cannot approve or inspect leave requests belonging to another department.',
    };
  }

  return {
    allowed: false,
    code: 'DENY_ROLE_SCOPE',
    reason: `Role ${actor.roleCode} is not authorized to perform "${action}" on leave requests.`,
  };
}

/**
 * Strips confidential medical details from notifications so email/in-app alerts never disclose diagnoses.
 */
export function sanitizeLeaveNotificationMessage(params: {
  requestCode: string;
  employeeNameLo: string;
  employeeNameEn: string;
  leaveTypeCode: string;
  isMedicalConfidential: boolean;
  startDate: string;
  endDate: string;
  totalDays: string;
  eventAction: string;
}): { titleLo: string; titleEn: string; messageLo: string; messageEn: string; medicalSanitized: boolean } {
  const safeTypeLo = params.isMedicalConfidential ? 'ການລາພັກດ້ານສຸຂະພາບ (ຂໍ້ມູນລັບ)' : params.leaveTypeCode;
  const safeTypeEn = params.isMedicalConfidential ? 'Protected Medical Leave (Confidential)' : params.leaveTypeCode;
  return {
    titleLo: `[${params.requestCode}] ແຈ້ງເຕືອນການລາພັກ (${params.eventAction})`,
    titleEn: `[${params.requestCode}] Leave Notification (${params.eventAction})`,
    messageLo: `${params.employeeNameLo} · ${safeTypeLo} · ${params.startDate} ຫາ ${params.endDate} (${params.totalDays} ວັນ)`,
    messageEn: `${params.employeeNameEn} · ${safeTypeEn} · ${params.startDate} to ${params.endDate} (${params.totalDays} day(s))`,
    medicalSanitized: true,
  };
}

// ============================================================================
// 9. ATTENDANCE & PAYROLL INTEGRATION (SECTIONS 18 & 19)
// ============================================================================

export type AttendanceLeaveClassification =
  | 'PAID_LEAVE'
  | 'UNPAID_LEAVE'
  | 'HALF_DAY_LEAVE'
  | 'MATERNITY_LEAVE'
  | 'OCCUPATIONAL_INJURY_LEAVE'
  | 'PUBLIC_HOLIDAY'
  | 'WEEKLY_REST'
  | 'BUSINESS_TRIP';

export function classifyApprovedLeaveForAttendance(params: {
  leaveTypeCode: string;
  isPaid: boolean;
  durationMode: LeaveDurationMode;
}): AttendanceLeaveClassification {
  if (params.leaveTypeCode === 'OCCUPATIONAL_INJURY_LEAVE') return 'OCCUPATIONAL_INJURY_LEAVE';
  if (['MATERNITY_LEAVE', 'MULTIPLE_BIRTH_LEAVE', 'MISCARRIAGE_LEAVE'].includes(params.leaveTypeCode)) {
    return 'MATERNITY_LEAVE';
  }
  if (params.durationMode === 'HALF_DAY_AM' || params.durationMode === 'HALF_DAY_PM') {
    return 'HALF_DAY_LEAVE';
  }
  if (!params.isPaid || params.leaveTypeCode === 'UNPAID_LEAVE') return 'UNPAID_LEAVE';
  return 'PAID_LEAVE';
}

export function detectAttendanceLeaveConflict(params: {
  hasBiometricPunch: boolean;
  durationMode: LeaveDurationMode;
  leaveStatus: LeaveRequestWorkflowStatus;
}): { hasConflict: boolean; preserveRawBiometric: true; routeToHr: boolean } {
  // Full-day approved leave + actual ZKTeco biometric punch = conflict routed to HR (raw punch preserved!)
  const hasConflict =
    params.hasBiometricPunch &&
    params.durationMode === 'FULL_DAY' &&
    (params.leaveStatus === 'APPROVED' || params.leaveStatus === 'COMPLETED');
  return {
    hasConflict,
    preserveRawBiometric: true,
    routeToHr: hasConflict,
  };
}

export interface LeavePayrollCalculationInput {
  baseSalaryLak: string | number;
  workingDaysPerMonth: number;
  approvedLeaveItems: Array<{
    leaveTypeCode: string;
    salaryTreatment: LeaveSalaryTreatment;
    days: number;
  }>;
  employerCausedUnusedAnnualDays?: number;
  isPayrollPeriodClosed: boolean;
  hasRetroactiveAuthorization?: boolean;
}

export interface LeavePayrollCalculationResult {
  allowed: boolean;
  code: string;
  paidProtectedLeaveDays: number;
  unpaidLeaveDays: number;
  maternitySsoDays: number;
  occupationalInjuryDays: number;
  unpaidDeductionLak: string;
  unusedAnnualCompensationLak: string;
  blockedReason?: string;
}

/**
 * Exact BigInt minor-unit payroll impact calculator (Section 19):
 * - NEVER deducts salary for legally protected paid leave (Annual, Sick, Personal, Nursing, Vaccination).
 * - Calculates unpaid leave deductions ONLY for `UNPAID` treatment.
 * - Supports Art. 57 employer-caused unused annual leave compensation.
 * - Blocks unapproved mutations against CLOSED payroll periods.
 */
export function computeLeavePayrollImpact(input: LeavePayrollCalculationInput): LeavePayrollCalculationResult {
  if (input.isPayrollPeriodClosed && !input.hasRetroactiveAuthorization) {
    return {
      allowed: false,
      code: 'DENY_CLOSED_PAYROLL_PERIOD',
      paidProtectedLeaveDays: 0,
      unpaidLeaveDays: 0,
      maternitySsoDays: 0,
      occupationalInjuryDays: 0,
      unpaidDeductionLak: '0.00',
      unusedAnnualCompensationLak: '0.00',
      blockedReason: 'Closed payroll periods cannot be altered without authorized retroactive adjustment approval.',
    };
  }

  let paidProtectedLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let maternitySsoDays = 0;
  let occupationalInjuryDays = 0;

  for (const item of input.approvedLeaveItems) {
    if (item.days <= 0) continue;
    if (item.leaveTypeCode === 'OCCUPATIONAL_INJURY_LEAVE') {
      occupationalInjuryDays += item.days;
      paidProtectedLeaveDays += item.days;
    } else if (['MATERNITY_LEAVE', 'MULTIPLE_BIRTH_LEAVE', 'MISCARRIAGE_LEAVE'].includes(item.leaveTypeCode)) {
      maternitySsoDays += item.days;
      paidProtectedLeaveDays += item.days;
    } else if (item.salaryTreatment === 'UNPAID' || item.leaveTypeCode === 'UNPAID_LEAVE') {
      unpaidLeaveDays += item.days;
    } else {
      paidProtectedLeaveDays += item.days;
    }
  }

  const baseCents = parseDecimalToCents(input.baseSalaryLak);
  const workDays = BigInt(Math.max(1, Math.round(input.workingDaysPerMonth || 22)));
  const unpaidScaled = BigInt(Math.round(unpaidLeaveDays * 100)); // basis points of days
  const compDays = Math.max(0, input.employerCausedUnusedAnnualDays ?? 0);
  const compScaled = BigInt(Math.round(compDays * 100));

  // exact daily rate deduction = (baseCents * unpaidScaled) / (workDays * 100) with half-up rounding
  const denom = workDays * 100n;
  const unpaidDeductionCents = unpaidScaled > 0n ? (baseCents * unpaidScaled + denom / 2n) / denom : 0n;
  const compCents = compScaled > 0n ? (baseCents * compScaled + denom / 2n) / denom : 0n;

  return {
    allowed: true,
    code: 'PAYROLL_IMPACT_COMPUTED',
    paidProtectedLeaveDays: Math.round(paidProtectedLeaveDays * 100) / 100,
    unpaidLeaveDays: Math.round(unpaidLeaveDays * 100) / 100,
    maternitySsoDays: Math.round(maternitySsoDays * 100) / 100,
    occupationalInjuryDays: Math.round(occupationalInjuryDays * 100) / 100,
    unpaidDeductionLak: formatCentsToDecimal(unpaidDeductionCents),
    unusedAnnualCompensationLak: formatCentsToDecimal(compCents),
  };
}

// ============================================================================
// 10. SPREADSHEET FORMULA INJECTION PROTECTION (CSV / EXCEL EXPORTS)
// ============================================================================

export function sanitizeLeaveExportCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function validateLeaveAttachmentUpload(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  maxSizeBytes?: number;
  magicHeaderHex?: string;
}): { valid: boolean; code: string; error?: string } {
  const allowedMimes = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ]);
  const maxBytes = params.maxSizeBytes ?? 10 * 1024 * 1024;
  if (!params.fileName || params.fileName.length > 180 || /[\\/]|(\.\.)/.test(params.fileName)) {
    return { valid: false, code: 'INVALID_FILENAME', error: 'Invalid or unsafe attachment filename.' };
  }
  if (!allowedMimes.has(params.mimeType)) {
    return { valid: false, code: 'UNSUPPORTED_MIME_TYPE', error: 'Only PDF, JPEG, PNG, WEBP, and DOCX attachments are permitted.' };
  }
  if (!Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0 || params.sizeBytes > maxBytes) {
    return { valid: false, code: 'FILE_SIZE_OUT_OF_BOUNDS', error: `Attachment size must be between 1 byte and ${Math.round(maxBytes / 1024 / 1024)} MB.` };
  }
  if (params.magicHeaderHex) {
    const hex = params.magicHeaderHex.toLowerCase();
    const expectedPrefixes: Record<string, string[]> = {
      'application/pdf': ['25504446'],
      'image/jpeg': ['ffd8ff'],
      'image/png': ['89504e47'],
      'image/webp': ['52494646'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['504b0304'],
    };
    const prefixes = expectedPrefixes[params.mimeType] ?? [];
    if (prefixes.length > 0 && !prefixes.some((p) => hex.startsWith(p))) {
      return { valid: false, code: 'MAGIC_BYTE_MISMATCH', error: 'File binary header does not match declared MIME type.' };
    }
  }
  return { valid: true, code: 'ATTACHMENT_VALID' };
}
