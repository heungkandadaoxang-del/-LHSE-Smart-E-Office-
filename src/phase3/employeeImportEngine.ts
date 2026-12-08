import ExcelJS from 'exceljs';

/**
 * LHSE Smart E-Office Enterprise V4.1
 * Master Employee Data Import, Multi-Worksheet Reconciliation, Organizational Mapping,
 * and 3-Tier Privacy Data Classification Engine.
 *
 * Non-Negotiable Guarantees:
 * 1. Never fabricates missing employee codes, emails, names, or headcount rows.
 * 2. Classifies every source column into INTERNAL_DIRECTORY | CONFIDENTIAL_HR | RESTRICTED.
 * 3. Automatically strips and blocks RESTRICTED columns (salary, bank, tax, sso, medical,
 *    biometric) before staging; stores Admin-approved organizational/demographic fields
 *    (trade union, youth union, ethnicity, reserve/full party, religion, women's union)
 *    strictly as CONFIDENTIAL_HR (AES-256-GCM encrypted).
 * 4. Preserves official Lao organizational units; treats Board of Directors (ຄະນະອຳນວຍການ)
 *    as a leadership unit without creating an unauthorized 6th department.
 * 5. Flags unrecognized organizational units, missing/invalid emails, incomplete names,
 *    duplicates, and conflicts into protected HR staging (`PENDING_HR_REVIEW`, etc.).
 */

export type DataClassificationTier = 'INTERNAL_DIRECTORY' | 'CONFIDENTIAL_HR' | 'RESTRICTED';

export type StagingRowStatus =
  | 'READY'
  | 'PENDING_HR_REVIEW'
  | 'DUPLICATE'
  | 'INCOMPLETE'
  | 'CONFLICT'
  | 'COMMITTED'
  | 'SKIPPED';

export type CanonicalEmployeeField =
  // INTERNAL_DIRECTORY
  | 'employeeCode'
  | 'fullNameLo'
  | 'firstNameLo'
  | 'lastNameLo'
  | 'fullNameEn'
  | 'firstNameEn'
  | 'lastNameEn'
  | 'orgUnit'
  | 'division'
  | 'positionLo'
  | 'positionEn'
  | 'reportingManagerName'
  | 'officeLocation'
  | 'employmentType'
  | 'employmentStatus'
  | 'hireDate'
  | 'officialEmail'
  // CONFIDENTIAL_HR
  | 'gender'
  | 'dateOfBirth'
  | 'nationality'
  | 'personalEmail'
  | 'phone'
  | 'residentialAddress'
  | 'emergencyContactName'
  | 'emergencyContactPhone'
  | 'educationSummary'
  | 'qualifications'
  | 'experienceSummary'
  | 'contractInfo'
  | 'nationalIdNumber'
  | 'passportNumber'
  | 'tradeUnion'
  | 'youthUnion'
  | 'ethnicity'
  | 'partyReserve'
  | 'partyFull'
  | 'religion'
  | 'womenUnion'
  // RESTRICTED (ALWAYS BLOCKED & STRIPPED)
  | 'restricted_salary'
  | 'restricted_bank'
  | 'restricted_tax'
  | 'restricted_sso'
  | 'restricted_medical'
  | 'restricted_biometric';

export interface ColumnClassificationResult {
  rawHeader: string;
  normalizedHeader: string;
  canonicalField: CanonicalEmployeeField | null;
  classification: DataClassificationTier | 'IGNORED';
  blockedReason?: string;
}

export interface OrgUnitMappingResult {
  rawInput: string;
  isBoardOfDirectors: boolean;
  departmentCode: 'ADM-FIN' | 'FLY-ASH' | 'DEV' | 'BIZ-PLAN' | 'AUDIT' | null;
  officialLabelLo: string;
  confidence: 'EXACT' | 'LEADERSHIP_UNIT' | 'UNMAPPED';
}

export interface OfficeMappingResult {
  rawInput: string;
  officeCode: 'VTE-HQ' | 'HSA-OFFICE' | null;
}

export interface StagingIssue {
  code: string;
  severity: 'ERROR' | 'WARNING';
  field?: string;
  messageLo: string;
  messageEn: string;
}

export interface ConfidentialHrPayload {
  gender?: string;
  dateOfBirth?: string;
  nationality?: string;
  personalEmail?: string;
  phone?: string;
  residentialAddress?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  educationSummary?: string;
  qualifications?: string;
  experienceSummary?: string;
  contractInfo?: string;
  nationalIdNumber?: string;
  passportNumber?: string;
  tradeUnion?: string;
  youthUnion?: string;
  ethnicity?: string;
  partyReserve?: string;
  partyFull?: string;
  religion?: string;
  womenUnion?: string;
}

export interface StagedEmployeeCandidate {
  rowOrder: number;
  worksheetName: string;
  sourceRowNumber: number;
  dedupKey: string;
  rowStatus: StagingRowStatus;
  employeeCode: string;
  fullNameLo: string;
  fullNameEn: string;
  rawOrgUnit: string;
  isBoardOfDirectors: boolean;
  mappedDepartmentCode: string;
  mappedOfficeCode: string;
  positionLo: string;
  positionEn: string;
  officialEmail: string;
  employmentType: string;
  employmentStatus: string;
  hireDate: string;
  reportingManagerName: string;
  confidentialHr: ConfidentialHrPayload;
  hasConfidentialData: boolean;
  restrictedFieldsStripped: string[];
  issues: StagingIssue[];
  matchedExistingEmployeeId?: string | null;
}

export interface WorksheetSummaryStat {
  worksheetName: string;
  isSummarySheet: boolean;
  totalRowsScanned: number;
  skippedNonEmployeeRows: number;
  extractedRecords: number;
  detectedColumns: Array<{
    header: string;
    canonicalField: string | null;
    classification: DataClassificationTier | 'IGNORED';
  }>;
  restrictedColumnsBlocked: string[];
}

export interface EmployeeImportReconciliationReport {
  expectedHeadcount: number;
  worksheetCount: number;
  totalRawRows: number;
  skippedNonEmployeeRows: number;
  actualUniqueEmployees: number;
  headcountDelta: number; // actualUniqueEmployees - expectedHeadcount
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
  worksheets: WorksheetSummaryStat[];
  byDepartment: Record<string, number>;
}

export interface ExistingEmployeeReference {
  id: string;
  employeeCode: string;
  email: string;
  fullNameLo: string;
  fullNameEn: string;
  departmentCode?: string;
}

export interface ParsedEmployeeImportResult {
  rows: StagedEmployeeCandidate[];
  report: EmployeeImportReconciliationReport;
}

const EXPECTED_LHSE_HEADCOUNT = 103;

// ============================================================================
// UNICODE NORMALIZATION, HEADER CLASSIFICATION & PRIVACY GUARDRAILS
// ============================================================================

export function normalizeLaoUnicode(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .normalize('NFC')
    .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHeaderKey(header: string): string {
  return normalizeLaoUnicode(header)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_\-\/\\().,:;[\]{}'"`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RESTRICTED_PATTERNS: Array<{ field: CanonicalEmployeeField; regex: RegExp; reason: string }> = [
  {
    field: 'restricted_salary',
    regex: /\b(salary|base salary|gross pay|net pay|wage|compensation|bonus|allowance)\b|ເງິນເດືອນ|ຄ່າແຮງງານ|ເບ້ຍລ້ຽງ|ໂບນັດ/i,
    reason: 'Salary/compensation is RESTRICTED and cannot be auto-imported via Employee Import Center.',
  },
  {
    field: 'restricted_bank',
    regex: /\b(bank account|account no|account number|iban|bcel|bank name)\b|ເລກບັນຊີ|ບັນຊີທະນາຄານ|ທະນາຄານ/i,
    reason: 'Bank account details are RESTRICTED and blocked from bulk auto-import.',
  },
  {
    field: 'restricted_tax',
    regex: /\b(tax id|tin|tax number|income tax)\b|ເລກປະຈຳຕົວຜູ້ເສຍອາກອນ|ອາກອນ/i,
    reason: 'Tax identification information is RESTRICTED.',
  },
  {
    field: 'restricted_sso',
    regex: /\b(social security|sso)\b|ປະກັນສັງຄົມ/i,
    reason: 'Social security number is RESTRICTED.',
  },
  {
    field: 'restricted_medical',
    regex: /\b(medical|health|blood type|blood group|illness|disease|disability|vaccination)\b|ສຸຂະພາບ|ໝວດເລືອດ|ພະຍາດ|ການແພດ/i,
    reason: 'Medical/health information is RESTRICTED and strictly blocked.',
  },
  {
    field: 'restricted_biometric',
    regex: /\b(biometric|fingerprint|face template|zkteco pin|iris)\b|ລາຍນິ້ວມື|ຊີວະມິຕິ/i,
    reason: 'Biometric data is RESTRICTED and strictly blocked.',
  },
];

const INTERNAL_PATTERNS: Array<{ field: CanonicalEmployeeField; regex: RegExp }> = [
  {
    field: 'employeeCode',
    regex: /^(employee ?id|emp ?id|employee ?code|emp ?code|staff ?id|staff ?code|code|ລະຫັດພະນັກງານ|ລະຫັດ ?ພນງ|ລະຫັດ)$/i,
  },
  {
    field: 'officialEmail',
    regex: /^(official ?email|work ?email|company ?email|corporate ?email|email ?address|email|e mail|ອີເມວ ?ບໍລິສັດ|ອີເມວ ?ທາງການ|ອີເມວ|ອີເມລ|ອີເມວລ໌)$/i,
  },
  {
    field: 'firstNameLo',
    regex: /^(first ?name ?lo|lao ?first ?name|ຊື່ ?\(ລາວ\)|ຊື່ ?ລາວ|ຊື່ແທ້)$/i,
  },
  {
    field: 'lastNameLo',
    regex: /^(last ?name ?lo|lao ?last ?name|surname ?lo|ນາມສະກຸນ ?\(ລາວ\)|ນາມສະກຸນ ?ລາວ|ນາມສະກຸນ)$/i,
  },
  {
    field: 'fullNameLo',
    regex: /^(full ?name ?lo|lao ?name|name ?lo|full ?name|employee ?name|staff ?name|name|ຊື່ ແລະ ນາມສະກຸນ|ຊື່ ?- ?ນາມສະກຸນ|ຊື່ນາມສະກຸນ|ຊື່ ?ພະນັກງານ|ຊື່ ແລະ ນາມສະກຸນ ?\(ລາວ\))$/i,
  },
  {
    field: 'firstNameEn',
    regex: /^(first ?name ?en|english ?first ?name|first ?name|given ?name)$/i,
  },
  {
    field: 'lastNameEn',
    regex: /^(last ?name ?en|english ?last ?name|last ?name|surname|family ?name)$/i,
  },
  {
    field: 'fullNameEn',
    regex: /^(full ?name ?en|english ?name|name ?en|name ?english|ຊື່ ?ພາສາອັງກິດ|ຊື່ ແລະ ນາມສະກຸນ ?\(ອັງກິດ\)|ຊື່ອັງກິດ)$/i,
  },
  {
    field: 'orgUnit',
    regex: /^(department|dept|dept ?code|department ?name|org ?unit|organizational ?unit|unit|ພະແນກ|ພະແນກການ|ໜ່ວຍງານ|ສັງກັດ|ສັງກັດພະແນກ|ກົມກອງ)$/i,
  },
  {
    field: 'division',
    regex: /^(division|section|team|sub ?unit|ຂະແໜງ|ຂະແໜງການ|ໜ່ວຍ|ຝ່າຍ)$/i,
  },
  {
    field: 'positionEn',
    regex: /^(position ?en|job ?title ?en|title ?en|position ?english|ຕຳແໜ່ງ ?\(ອັງກິດ\)|ຕຳແໜ່ງ ?ອັງກິດ)$/i,
  },
  {
    field: 'positionLo',
    regex: /^(position|position ?lo|job ?title|title|role|designation|ຕຳແໜ່ງ|ຕຳແໜ່ງງານ|ໜ້າທີ່ຮັບຜິດຊອບ|ຕຳແໜ່ງ ?\(ລາວ\))$/i,
  },
  {
    field: 'reportingManagerName',
    regex: /^(reporting ?manager|manager|supervisor|line ?manager|reports ?to|ຜູ້ບັງຄັບບັນຊາ|ຫົວໜ້າໂດຍກົງ)$/i,
  },
  {
    field: 'officeLocation',
    regex: /^(office|office ?location|office ?code|location|branch|workplace|site|ຫ້ອງການ|ສະຖານທີ່|ສາຂາ|ບ່ອນປະຈຳການ)$/i,
  },
  {
    field: 'employmentType',
    regex: /^(employment ?type|employee ?type|contract ?type|work ?type|ປະເພດພະນັກງານ|ປະເພດສັນຍາ|ປະເພດການຈ້າງ)$/i,
  },
  {
    field: 'employmentStatus',
    regex: /^(employment ?status|employee ?status|status|ສະຖານະ|ສະຖານະພະນັກງານ)$/i,
  },
  {
    field: 'hireDate',
    regex: /^(hire ?date|start ?date|join ?date|employment ?start ?date|date ?joined|ວັນທີເລີ່ມວຽກ|ວັນເຂົ້າເຮັດວຽກ|ວັນທີເຂົ້າວຽກ|ເລີ່ມເຮັດວຽກ)$/i,
  },
];

const CONFIDENTIAL_PATTERNS: Array<{ field: CanonicalEmployeeField; regex: RegExp }> = [
  {
    field: 'gender',
    regex: /^(gender|sex|ເພດ)$/i,
  },
  {
    field: 'dateOfBirth',
    regex: /^(date ?of ?birth|dob|birth ?date|birthday|ວັນເດືອນປີເກີດ|ວັນເກີດ)$/i,
  },
  {
    field: 'nationality',
    regex: /^(nationality|citizen|citizenship|ສັນຊາດ)$/i,
  },
  {
    field: 'personalEmail',
    regex: /^(personal ?email|private ?email|gmail|ອີເມວສ່ວນຕົວ)$/i,
  },
  {
    field: 'phone',
    regex: /^(phone|phone ?number|telephone|tel|mobile|contact ?no|contact ?number|ເບີໂທ|ເບີໂທລະສັບ|ໂທລະສັບ|ເບີຕິດຕໍ່)$/i,
  },
  {
    field: 'residentialAddress',
    regex: /^(address|home ?address|residential ?address|current ?address|ທີ່ຢູ່|ທີ່ຢູ່ປັດຈຸບັນ|ບ້ານ ?ເມືອງ ?ແຂວງ)$/i,
  },
  {
    field: 'emergencyContactName',
    regex: /^(emergency ?contact|emergency ?contact ?name|ຜູ້ຕິດຕໍ່ສຸກເສີນ)$/i,
  },
  {
    field: 'emergencyContactPhone',
    regex: /^(emergency ?phone|emergency ?contact ?phone|ເບີຕິດຕໍ່ສຸກເສີນ)$/i,
  },
  {
    field: 'educationSummary',
    regex: /^(education|degree|major|academic|ລະດັບການສຶກສາ|ການສຶກສາ|ວິຊາສະເພາະ)$/i,
  },
  {
    field: 'qualifications',
    regex: /^(qualification|qualifications|certificate|certifications|skill|skills|ຄຸນວຸດທິ|ໃບຢັ້ງຢືນ)$/i,
  },
  {
    field: 'experienceSummary',
    regex: /^(experience|work ?experience|professional ?experience|ປະສົບການ|ປະສົບການເຮັດວຽກ)$/i,
  },
  {
    field: 'contractInfo',
    regex: /^(contract|contract ?no|contract ?info|contract ?number|ສັນຍາຈ້າງ|ເລກທີສັນຍາ)$/i,
  },
  {
    field: 'nationalIdNumber',
    regex: /^(national ?id|id ?card|citizen ?id|ບັດປະຈຳຕົວ|ເລກບັດປະຈຳຕົວ)$/i,
  },
  {
    field: 'passportNumber',
    regex: /^(passport|passport ?no|passport ?number|ໜັງສືຜ່ານແດນ|ພາສປອດ)$/i,
  },
  {
    field: 'tradeUnion',
    regex: /^(trade ?union|labou?r ?union|union|ກຳມະບານ|ກໍາມະບານ|ສະມາຊິກກຳມະບານ|ສະມາຊິກກໍາມະບານ|ວັນເຂົ້າກຳມະບານ|ວັນເຂົ້າກໍາມະບານ|ອົງການກຳມະບານ)$/i,
  },
  {
    field: 'youthUnion',
    regex: /^(youth ?union|youth|ຊາວໜຸ່ມ|ຊາວຫນຸ່ມ|ສະມາຊິກຊາວໜຸ່ມ|ວັນເຂົ້າຊາວໜຸ່ມ|ຄະນະຊາວໜຸ່ມ)$/i,
  },
  {
    field: 'ethnicity',
    regex: /^(ethnicity|ethnic|ethnic ?group|race|tribe|ຊົນເຜົ່າ|ເຊື້ອຊາດ|ເຜົ່າ)$/i,
  },
  {
    field: 'partyReserve',
    regex: /^(party ?reserve|reserve ?party|probationary ?party|reserve ?party ?member|ພັກສຳຮອງ|ພັກສໍາຮອງ|ສະມາຊິກພັກສຳຮອງ|ສະມາຊິກພັກສໍາຮອງ|ວັນເຂົ້າພັກສຳຮອງ|ວັນເຂົ້າພັກສໍາຮອງ|ພັກ ?ສຳຮອງ|ພັກ ?ສໍາຮອງ)$/i,
  },
  {
    field: 'partyFull',
    regex: /^(party ?full|full ?party|full ?party ?member|party ?member|political ?party|ພັກສົມບູນ|ສະມາຊິກພັກສົມບູນ|ວັນເຂົ້າພັກສົມບູນ|ພັກ ?ສົມບູນ|ສະມາຊິກພັກ)$/i,
  },
  {
    field: 'religion',
    regex: /^(religion|faith|ສາສະໜາ|ສາສະຫນາ|ການນັບຖືສາສະໜາ)$/i,
  },
  {
    field: 'womenUnion',
    regex: /^(women ?s? ?union|women|ແມ່ຍິງ|ສະຫະພັນແມ່ຍິງ|ສະມາຊິກແມ່ຍິງ|ວັນເຂົ້າແມ່ຍິງ)$/i,
  },
];

export function classifyEmployeeColumn(rawHeader: string): ColumnClassificationResult {
  const clean = normalizeLaoUnicode(rawHeader);
  const norm = normalizeHeaderKey(clean);
  if (!norm) {
    return { rawHeader: clean, normalizedHeader: '', canonicalField: null, classification: 'IGNORED' };
  }

  // 1. Check RESTRICTED first on the ENTIRE raw & normalized header (fail-closed privacy guardrail!)
  for (const rule of RESTRICTED_PATTERNS) {
    if (rule.regex.test(norm) || rule.regex.test(clean)) {
      return {
        rawHeader: clean,
        normalizedHeader: norm,
        canonicalField: rule.field,
        classification: 'RESTRICTED',
        blockedReason: rule.reason,
      };
    }
  }

  // Build candidate header variants for bilingual headers (e.g. "Employee Code / ລະຫັດພະນັກງານ (Confidential)")
  const strippedConfidentialTag = clean.replace(/\s*\((?:confidential|internal|optional|required|ລັບ)\)\s*/gi, ' ').trim();
  const slashSegments = strippedConfidentialTag
    .split(/[\/|]+/)
    .map((s) => normalizeHeaderKey(s))
    .filter(Boolean);
  const candidates = Array.from(new Set([norm, normalizeHeaderKey(strippedConfidentialTag), ...slashSegments].filter(Boolean)));

  // 2. Check INTERNAL_DIRECTORY
  for (const rule of INTERNAL_PATTERNS) {
    if (candidates.some((c) => rule.regex.test(c)) || rule.regex.test(clean)) {
      return {
        rawHeader: clean,
        normalizedHeader: norm,
        canonicalField: rule.field,
        classification: 'INTERNAL_DIRECTORY',
      };
    }
  }

  // 3. Check CONFIDENTIAL_HR
  for (const rule of CONFIDENTIAL_PATTERNS) {
    if (candidates.some((c) => rule.regex.test(c)) || rule.regex.test(clean)) {
      return {
        rawHeader: clean,
        normalizedHeader: norm,
        canonicalField: rule.field,
        classification: 'CONFIDENTIAL_HR',
      };
    }
  }

  // Fallback substring heuristics for composite multi-row headers (e.g., "ຂໍ້ມູນຕິດຕໍ່ ອີເມວ")
  if (/ອີເມວ|ອີເມລ|email/i.test(norm)) {
    const isPersonal = /ສ່ວນຕົວ|personal|private/i.test(norm);
    return {
      rawHeader: clean,
      normalizedHeader: norm,
      canonicalField: isPersonal ? 'personalEmail' : 'officialEmail',
      classification: isPersonal ? 'CONFIDENTIAL_HR' : 'INTERNAL_DIRECTORY',
    };
  }
  if (/ຊື່.*ນາມສະກຸນ|full.*name/i.test(norm)) {
    const isEn = /eng|ອັງກິດ|\ben\b/i.test(norm);
    return {
      rawHeader: clean,
      normalizedHeader: norm,
      canonicalField: isEn ? 'fullNameEn' : 'fullNameLo',
      classification: 'INTERNAL_DIRECTORY',
    };
  }
  if (/ພະແນກ|department|dept/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'orgUnit', classification: 'INTERNAL_DIRECTORY' };
  }
  if (/ຕຳແໜ່ງ|position|job title/i.test(norm)) {
    const isEn = /eng|ອັງກິດ|\ben\b/i.test(norm);
    return {
      rawHeader: clean,
      normalizedHeader: norm,
      canonicalField: isEn ? 'positionEn' : 'positionLo',
      classification: 'INTERNAL_DIRECTORY',
    };
  }
  if (/ເບີໂທ|ໂທລະສັບ|phone|mobile|tel/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'phone', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ພັກ.*ສຳຮອງ|ພັກ.*ສໍາຮອງ|reserve.*party|party.*reserve/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'partyReserve', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ພັກ.*ສົມບູນ|full.*party|party.*full|ສະມາຊິກພັກ/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'partyFull', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ກຳມະບານ|ກໍາມະບານ|trade ?union|labou?r ?union/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'tradeUnion', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ຊາວໜຸ່ມ|ຊາວຫນຸ່ມ|youth ?union/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'youthUnion', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ແມ່ຍິງ|women ?s? ?union/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'womenUnion', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ຊົນເຜົ່າ|ເຊື້ອຊາດ|ethnic/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'ethnicity', classification: 'CONFIDENTIAL_HR' };
  }
  if (/ສາສະໜາ|ສາສະຫນາ|religion/i.test(norm)) {
    return { rawHeader: clean, normalizedHeader: norm, canonicalField: 'religion', classification: 'CONFIDENTIAL_HR' };
  }

  return { rawHeader: clean, normalizedHeader: norm, canonicalField: null, classification: 'IGNORED' };
}

// ============================================================================
// PHASE 3 — OFFICIAL LHSE ORGANIZATIONAL UNIT & OFFICE MAPPING
// ============================================================================

export function mapOrganizationalUnit(rawUnit: string, worksheetName = ''): OrgUnitMappingResult {
  const clean = normalizeLaoUnicode(rawUnit) || normalizeLaoUnicode(worksheetName);
  const compact = clean.toLowerCase().replace(/[\s\-–—_.,/()]+/g, '');

  if (!clean) {
    return {
      rawInput: '',
      isBoardOfDirectors: false,
      departmentCode: null,
      officialLabelLo: '',
      confidence: 'UNMAPPED',
    };
  }

  // 1. Leadership Unit — Board of Directors (NOT automatically created as a 6th department!)
  const isBoard =
    compact.includes('ຄະນະອຳນວຍການ') ||
    compact.includes('ຄະນະອໍານວຍການ') ||
    compact.includes('boardofdirectors') ||
    compact.includes('executiveboard') ||
    compact === 'bod' ||
    compact === 'executivemd';

  if (isBoard) {
    // Only map to an existing official department code if explicitly co-labeled (e.g., "ຄະນະອຳນວຍການ (ADM-FIN)")
    if (compact.includes('admfin')) {
      return {
        rawInput: clean,
        isBoardOfDirectors: true,
        departmentCode: 'ADM-FIN',
        officialLabelLo: 'ຄະນະອຳນວຍການ',
        confidence: 'LEADERSHIP_UNIT',
      };
    }
    return {
      rawInput: clean,
      isBoardOfDirectors: true,
      departmentCode: null,
      officialLabelLo: 'ຄະນະອຳນວຍການ',
      confidence: 'LEADERSHIP_UNIT',
    };
  }

  // 2. ADM-FIN — ພະແນກບໍລິຫານບັນຊີ-ການເງິນ
  if (
    compact === 'admfin' ||
    compact.includes('ບໍລິຫານບັນຊີ') ||
    compact.includes('ບັນຊີການເງິນ') ||
    compact.includes('ບໍລິຫານແລະການເງິນ') ||
    compact.includes('adminaccountingfinance') ||
    compact.includes('administrationaccounting') ||
    compact.includes('accountingfinance')
  ) {
    return {
      rawInput: clean,
      isBoardOfDirectors: false,
      departmentCode: 'ADM-FIN',
      officialLabelLo: 'ພະແນກບໍລິຫານບັນຊີ-ການເງິນ',
      confidence: 'EXACT',
    };
  }

  // 3. FLY-ASH — ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ
  if (
    compact === 'flyash' ||
    compact.includes('ຂີ້ເທົ່າລອຍ') ||
    compact.includes('ຂີ້ເທົ່າ') ||
    compact.includes('flyashbusiness') ||
    compact.includes('flyashdept')
  ) {
    return {
      rawInput: clean,
      isBoardOfDirectors: false,
      departmentCode: 'FLY-ASH',
      officialLabelLo: 'ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ',
      confidence: 'EXACT',
    };
  }

  // 4. DEV — ພະແນກພັດທະນາ
  if (
    compact === 'dev' ||
    compact.includes('ພະແນກພັດທະນາ') ||
    compact === 'ພັດທະນາ' ||
    compact.includes('developmentdept') ||
    compact === 'development'
  ) {
    return {
      rawInput: clean,
      isBoardOfDirectors: false,
      departmentCode: 'DEV',
      officialLabelLo: 'ພະແນກພັດທະນາ',
      confidence: 'EXACT',
    };
  }

  // 5. BIZ-PLAN — ພະແນກທຸລະກິດແຜນການ
  if (
    compact === 'bizplan' ||
    compact.includes('ທຸລະກິດແຜນການ') ||
    compact.includes('ທຸລະກິດແລະແຜນການ') ||
    compact.includes('businessplanning') ||
    compact.includes('businessandplanning')
  ) {
    return {
      rawInput: clean,
      isBoardOfDirectors: false,
      departmentCode: 'BIZ-PLAN',
      officialLabelLo: 'ພະແນກທຸລະກິດແຜນການ',
      confidence: 'EXACT',
    };
  }

  // 6. AUDIT — ພະແນກກວດສອບພາຍໃນ / ຫ້ອງການກວດສອບພາຍໃນ
  if (
    compact === 'audit' ||
    compact.includes('ກວດສອບພາຍໃນ') ||
    compact.includes('internalaudit')
  ) {
    return {
      rawInput: clean,
      isBoardOfDirectors: false,
      departmentCode: 'AUDIT',
      officialLabelLo: 'ພະແນກກວດສອບພາຍໃນ',
      confidence: 'EXACT',
    };
  }

  // Never guess!
  return {
    rawInput: clean,
    isBoardOfDirectors: false,
    departmentCode: null,
    officialLabelLo: '',
    confidence: 'UNMAPPED',
  };
}

export function mapOfficeLocation(rawOffice: string): OfficeMappingResult {
  const clean = normalizeLaoUnicode(rawOffice);
  const compact = clean.toLowerCase().replace(/[\s\-–—_.,/()]+/g, '');
  if (!compact) return { rawInput: '', officeCode: null };

  if (
    compact === 'vtehq' ||
    compact === 'vte' ||
    compact === 'hq' ||
    compact.includes('vientiane') ||
    compact.includes('ວຽງຈັນ') ||
    compact.includes('ສຳນັກງານໃຫຍ່') ||
    compact.includes('ສໍານັກງານໃຫຍ່')
  ) {
    return { rawInput: clean, officeCode: 'VTE-HQ' };
  }

  if (
    compact === 'hsaoffice' ||
    compact === 'hsa' ||
    compact.includes('hongsa') ||
    compact.includes('ຫົງສາ') ||
    compact.includes('ໄຊຍະບູລີ')
  ) {
    return { rawInput: clean, officeCode: 'HSA-OFFICE' };
  }

  return { rawInput: clean, officeCode: null };
}

// ============================================================================
// VALIDATION & CELL VALUE EXTRACTION HELPERS
// ============================================================================

const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function isValidEmailAddress(email: string): boolean {
  const clean = email.trim();
  if (!clean || clean.length > 254) return false;
  return STRICT_EMAIL_REGEX.test(clean);
}

export function isIncompleteEmployeeName(nameLo: string, nameEn: string): boolean {
  const primary = normalizeLaoUnicode(nameLo || nameEn);
  if (!primary) return true;
  // Strip common Lao/English honorific prefixes before measuring name completeness
  const withoutTitle = primary
    .replace(/^(ທ່ານ|ທ\.|ນາງ|ນ\.|ປອ\.|ອຈ\.|mr\.?|mrs\.?|ms\.?|dr\.?)\s*/i, '')
    .trim();
  if (withoutTitle.length < 3) return true;
  // Single short word without surname (e.g. just "ທ." or "ສົມ" or "TBD" / "-" / "N/A")
  if (/^[-–—_.?]+$|^(n\/a|tbd|unknown|none|vacant|ຫວ່າງ)$/i.test(withoutTitle)) return true;
  const tokens = withoutTitle.split(/\s+/).filter(Boolean);
  // Lao full names typically have first + last separated by space, OR a combined >= 6 chars token.
  if (tokens.length === 1 && withoutTitle.length < 6) return true;
  return false;
}

export function parseExcelDateToIso(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const fixedYear = year >= 2400 ? year - 543 : year;
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${fixedYear}-${m}-${d}`;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 90000) {
    // Excel serial date (1900 epoch with leap-year offset 25569)
    const utcMs = Math.round((value - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }
  const str = normalizeLaoUnicode(value);
  if (!str) return '';
  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    let y = Number(isoMatch[1]);
    if (y >= 2400) y -= 543;
    const m = String(Number(isoMatch[2])).padStart(2, '0');
    const d = String(Number(isoMatch[3])).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    let y = Number(dmyMatch[3]);
    if (y >= 2400) y -= 543;
    const m = String(Number(dmyMatch[2])).padStart(2, '0');
    const d = String(Number(dmyMatch[1])).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

function extractExcelCellText(cell: ExcelJS.Cell): unknown {
  const effectiveCell = cell.isMerged && cell.master ? cell.master : cell;
  const val = effectiveCell.value;
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'object') {
    // Formula cell: read cached result only (never execute untrusted formulas!)
    if ('result' in val) {
      const res = (val as { result?: unknown }).result;
      if (res instanceof Date) return res;
      if (res && typeof res === 'object' && 'error' in res) return '';
      return res ?? '';
    }
    // RichText cell
    if ('richText' in val && Array.isArray((val as { richText?: Array<{ text?: string }> }).richText)) {
      return (val as { richText: Array<{ text?: string }> }).richText.map((r) => r.text ?? '').join('');
    }
    // Hyperlink cell (common for Email cells!)
    if ('text' in val) {
      const textVal = (val as { text?: unknown }).text;
      if (typeof textVal === 'string') return textVal;
      if (textVal && typeof textVal === 'object' && 'richText' in textVal) {
        return ((textVal as { richText?: Array<{ text?: string }> }).richText ?? []).map((r) => r.text ?? '').join('');
      }
    }
    if ('hyperlink' in val && typeof (val as { hyperlink?: string }).hyperlink === 'string') {
      return (val as { hyperlink: string }).hyperlink.replace(/^mailto:/i, '');
    }
  }
  return '';
}

function isSummaryWorksheetName(name: string): boolean {
  const norm = normalizeLaoUnicode(name).toLowerCase();
  return /^(ສະຫຼຸບ|summary|overview|dashboard|pivot|total|ສະຖິຕິ|ລາຍງານລວມ)/.test(norm);
}

function isNonEmployeeRowText(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => normalizeLaoUnicode(c)).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const joined = nonEmpty.join(' ');
  const first = nonEmpty[0];

  // Summary / Total / Footer / Signature lines
  if (
    /^(ລວມທັງໝົດ|ລວມພະນັກງານ|ລວມ|ສະຫຼຸບ|ໝາຍເຫດ|ຜູ້ສ້າງ|ຜູ້ກວດກາ|ຜູ້ອະນຸມັດ|ອະນຸມັດໂດຍ|ວັນທີ|total|subtotal|grand total|summary|note:|prepared by|approved by|signature)/i.test(
      first,
    )
  ) {
    return true;
  }
  if (/^(ສາທາລະນະລັດ|ສັນຕິພາບ|ບໍລິສັດ.*ຈຳກັດ|ບັນຊີລາຍຊື່ພະນັກງານ|employee master list)/i.test(joined)) {
    return true;
  }
  // Single-cell section heading banner (e.g. a merged department title row inside a combined sheet)
  if (nonEmpty.length === 1 && mapOrganizationalUnit(nonEmpty[0]).confidence !== 'UNMAPPED') {
    return true;
  }
  return false;
}

function normalizeEmploymentType(raw: string): string {
  const n = normalizeLaoUnicode(raw).toLowerCase();
  if (!n) return 'FULL_TIME';
  if (/probation|ທົດລອງ/.test(n)) return 'PROBATION';
  if (/contract|fixed|ສັນຍາ/.test(n)) return 'CONTRACT';
  if (/part.?time|ບາງເວລາ/.test(n)) return 'PART_TIME';
  if (/consult|ທີ່ປຶກສາ/.test(n)) return 'CONSULTANT';
  return 'FULL_TIME';
}

function normalizeEmploymentStatus(raw: string): string {
  const n = normalizeLaoUnicode(raw).toLowerCase();
  if (!n) return 'ACTIVE';
  if (/resign|terminate|inactive|ອອກວຽກ|ພັກວຽກຖາວອນ/.test(n)) return 'INACTIVE';
  if (/leave|ລາພັກ/.test(n)) return 'ON_LEAVE';
  return 'ACTIVE';
}

// ============================================================================
// CORE RECONCILIATION ENGINE (SHARED ACROSS XLSX, CSV, AND DERIVED JSON)
// ============================================================================

export interface RawExtractedEmployeeRow {
  worksheetName: string;
  sourceRowNumber: number;
  fields: Partial<Record<CanonicalEmployeeField, unknown>>;
  restrictedFieldsStripped: string[];
  sectionOrgUnitHint?: string;
}

export function reconcileEmployeeImportRows(params: {
  extractedRows: RawExtractedEmployeeRow[];
  worksheetStats: WorksheetSummaryStat[];
  existingEmployees?: ExistingEmployeeReference[];
  expectedHeadcount?: number;
}): ParsedEmployeeImportResult {
  const expectedHeadcount = params.expectedHeadcount ?? EXPECTED_LHSE_HEADCOUNT;
  const existing = params.existingEmployees ?? [];

  const existingByCode = new Map<string, ExistingEmployeeReference>();
  const existingByEmail = new Map<string, ExistingEmployeeReference>();
  const existingByNameLo = new Map<string, ExistingEmployeeReference>();
  for (const emp of existing) {
    if (emp.employeeCode) existingByCode.set(emp.employeeCode.trim().toUpperCase(), emp);
    if (emp.email) existingByEmail.set(emp.email.trim().toLowerCase(), emp);
    if (emp.fullNameLo) existingByNameLo.set(normalizeLaoUnicode(emp.fullNameLo).toLowerCase(), emp);
  }

  const seenByCode = new Map<string, StagedEmployeeCandidate>();
  const seenByEmail = new Map<string, StagedEmployeeCandidate>();
  const seenByName = new Map<string, StagedEmployeeCandidate>();

  const stagedRows: StagedEmployeeCandidate[] = [];
  const allRestrictedSet = new Set<string>();
  for (const ws of params.worksheetStats) {
    for (const col of ws.restrictedColumnsBlocked) allRestrictedSet.add(col);
  }

  let rowOrder = 0;
  for (const raw of params.extractedRows) {
    rowOrder += 1;
    const f = raw.fields;

    const employeeCode = normalizeLaoUnicode(f.employeeCode).toUpperCase();
    const firstNameLo = normalizeLaoUnicode(f.firstNameLo);
    const lastNameLo = normalizeLaoUnicode(f.lastNameLo);
    const fullNameLo =
      normalizeLaoUnicode(f.fullNameLo) ||
      [firstNameLo, lastNameLo].filter(Boolean).join(' ');

    const firstNameEn = normalizeLaoUnicode(f.firstNameEn);
    const lastNameEn = normalizeLaoUnicode(f.lastNameEn);
    const fullNameEn =
      normalizeLaoUnicode(f.fullNameEn) ||
      [firstNameEn, lastNameEn].filter(Boolean).join(' ');

    const officialEmail = normalizeLaoUnicode(f.officialEmail).toLowerCase();
    const rawOrgUnit =
      normalizeLaoUnicode(f.orgUnit) ||
      normalizeLaoUnicode(raw.sectionOrgUnitHint) ||
      normalizeLaoUnicode(raw.worksheetName);
    const orgMapping = mapOrganizationalUnit(rawOrgUnit, raw.worksheetName);

    const rawOffice = normalizeLaoUnicode(f.officeLocation);
    const officeMapping = mapOfficeLocation(rawOffice);

    const positionLo = normalizeLaoUnicode(f.positionLo);
    const positionEn = normalizeLaoUnicode(f.positionEn);
    const reportingManagerName = normalizeLaoUnicode(f.reportingManagerName);
    const employmentType = normalizeEmploymentType(normalizeLaoUnicode(f.employmentType));
    const employmentStatus = normalizeEmploymentStatus(normalizeLaoUnicode(f.employmentStatus));
    const hireDate = parseExcelDateToIso(f.hireDate);

    // CONFIDENTIAL_HR fields (separated cleanly for encrypted storage!)
    const confidentialHr: ConfidentialHrPayload = {};
    const gender = normalizeLaoUnicode(f.gender);
    if (gender) confidentialHr.gender = gender;
    const dob = parseExcelDateToIso(f.dateOfBirth);
    if (dob) confidentialHr.dateOfBirth = dob;
    const nationality = normalizeLaoUnicode(f.nationality);
    if (nationality) confidentialHr.nationality = nationality;
    const personalEmail = normalizeLaoUnicode(f.personalEmail).toLowerCase();
    if (personalEmail) confidentialHr.personalEmail = personalEmail;
    const phone = normalizeLaoUnicode(f.phone);
    if (phone) confidentialHr.phone = phone;
    const address = normalizeLaoUnicode(f.residentialAddress);
    if (address) confidentialHr.residentialAddress = address;
    const emergencyName = normalizeLaoUnicode(f.emergencyContactName);
    if (emergencyName) confidentialHr.emergencyContactName = emergencyName;
    const emergencyPhone = normalizeLaoUnicode(f.emergencyContactPhone);
    if (emergencyPhone) confidentialHr.emergencyContactPhone = emergencyPhone;
    const education = normalizeLaoUnicode(f.educationSummary);
    if (education) confidentialHr.educationSummary = education;
    const qualifications = normalizeLaoUnicode(f.qualifications);
    if (qualifications) confidentialHr.qualifications = qualifications;
    const experience = normalizeLaoUnicode(f.experienceSummary);
    if (experience) confidentialHr.experienceSummary = experience;
    const contractInfo = normalizeLaoUnicode(f.contractInfo);
    if (contractInfo) confidentialHr.contractInfo = contractInfo;
    const normalizeFlexibleConfValue = (val: unknown): string => {
      if (val instanceof Date && !Number.isNaN(val.getTime())) {
        return parseExcelDateToIso(val);
      }
      if (typeof val === 'number' && val >= 20000 && val <= 65000) {
        const parsed = parseExcelDateToIso(val);
        if (parsed) return parsed;
      }
      return normalizeLaoUnicode(val);
    };

    const nationalIdNumber = normalizeLaoUnicode(f.nationalIdNumber);
    if (nationalIdNumber) confidentialHr.nationalIdNumber = nationalIdNumber;
    const passportNumber = normalizeLaoUnicode(f.passportNumber);
    if (passportNumber) confidentialHr.passportNumber = passportNumber;
    const tradeUnion = normalizeFlexibleConfValue(f.tradeUnion);
    if (tradeUnion) confidentialHr.tradeUnion = tradeUnion;
    const youthUnion = normalizeFlexibleConfValue(f.youthUnion);
    if (youthUnion) confidentialHr.youthUnion = youthUnion;
    const ethnicity = normalizeLaoUnicode(f.ethnicity);
    if (ethnicity) confidentialHr.ethnicity = ethnicity;
    const partyReserve = normalizeFlexibleConfValue(f.partyReserve);
    if (partyReserve) confidentialHr.partyReserve = partyReserve;
    const partyFull = normalizeFlexibleConfValue(f.partyFull);
    if (partyFull) confidentialHr.partyFull = partyFull;
    const religion = normalizeLaoUnicode(f.religion);
    if (religion) confidentialHr.religion = religion;
    const womenUnion = normalizeFlexibleConfValue(f.womenUnion);
    if (womenUnion) confidentialHr.womenUnion = womenUnion;

    const hasConfidentialData = Object.keys(confidentialHr).length > 0;
    for (const rCol of raw.restrictedFieldsStripped) allRestrictedSet.add(rCol);

    const issues: StagingIssue[] = [];

    // 1. Validate Name Completeness
    if (isIncompleteEmployeeName(fullNameLo, fullNameEn)) {
      issues.push({
        code: 'INCOMPLETE_NAME',
        severity: 'ERROR',
        field: 'fullNameLo',
        messageLo: 'ຊື່ ແລະ ນາມສະກຸນບໍ່ຄົບຖ້ວນ ຕ້ອງໃຫ້ HR ກວດສອບກ່ອນນຳເຂົ້າ',
        messageEn: 'Employee name is incomplete and requires HR verification.',
      });
    }

    // 2. Validate Email (NEVER fabricate!)
    if (!officialEmail) {
      issues.push({
        code: 'MISSING_EMAIL',
        severity: 'ERROR',
        field: 'officialEmail',
        messageLo: 'ບໍ່ມີອີເມວທາງການ (ລະບົບບໍ່ສ້າງອີເມວປອມ — ຕ້ອງໃຫ້ HR ຢືນຢັນ)',
        messageEn: 'Official email is missing (never fabricated — requires HR verification).',
      });
    } else if (!isValidEmailAddress(officialEmail)) {
      issues.push({
        code: 'INVALID_EMAIL',
        severity: 'ERROR',
        field: 'officialEmail',
        messageLo: `ຮູບແບບອີເມວບໍ່ຖືກຕ້ອງ: "${officialEmail}"`,
        messageEn: `Invalid email format: "${officialEmail}".`,
      });
    }

    // 3. Validate Employee Code (NEVER fabricate official IDs!)
    if (!employeeCode) {
      issues.push({
        code: 'MISSING_EMPLOYEE_CODE',
        severity: 'ERROR',
        field: 'employeeCode',
        messageLo: 'ຍັງບໍ່ມີລະຫັດພະນັກງານທາງການ (ລະບົບບໍ່ສ້າງລະຫັດປອມ)',
        messageEn: 'Official employee code is missing (never fabricated).',
      });
    }

    // 4. Validate Organizational Unit Mapping
    if (orgMapping.isBoardOfDirectors && !orgMapping.departmentCode) {
      issues.push({
        code: 'BOARD_LEADERSHIP_DEPT_CONFIRM',
        severity: 'ERROR',
        field: 'mappedDepartmentCode',
        messageLo: 'ສັງກັດ "ຄະນະອຳນວຍການ" (ໜ່ວຍງານຜູ້ນຳ) — ກະລຸນາຢືນຢັນລະຫັດພະແນກຫຼັກທີ່ສັງກັດ ໂດຍບໍ່ສ້າງພະແນກທີ 6',
        messageEn: 'Board of Directors leadership unit — confirm host official department code without creating a 6th department.',
      });
    } else if (!orgMapping.departmentCode) {
      issues.push({
        code: 'UNMAPPED_DEPARTMENT',
        severity: 'ERROR',
        field: 'mappedDepartmentCode',
        messageLo: `ບໍ່ສາມາດຈັບຄູ່ພະແນກ "${rawOrgUnit || '—'}" ໄດ້ອັດຕະໂນມັດ (PENDING_HR_REVIEW)`,
        messageEn: `Unable to reliably map organizational unit "${rawOrgUnit || '—'}" (PENDING_HR_REVIEW).`,
      });
    }

    // 5. Validate Office Location
    if (!officeMapping.officeCode) {
      issues.push({
        code: 'MISSING_OFFICE',
        severity: 'ERROR',
        field: 'mappedOfficeCode',
        messageLo: 'ຍັງບໍ່ລະບຸສະຖານທີ່ຫ້ອງການ (VTE-HQ ຫຼື HSA-OFFICE)',
        messageEn: 'Office location (VTE-HQ or HSA-OFFICE) is not specified.',
      });
    }

    // 6. Validate Position Title
    if (!positionLo && !positionEn) {
      issues.push({
        code: 'MISSING_POSITION',
        severity: 'WARNING',
        field: 'positionLo',
        messageLo: 'ຍັງບໍ່ລະບຸຕຳແໜ່ງງານ',
        messageEn: 'Job position title is missing.',
      });
    }

    // 7. Match Existing Production DB Employee (Prevent duplicates!)
    const matchedExisting =
      (employeeCode ? existingByCode.get(employeeCode) : undefined) ||
      (officialEmail ? existingByEmail.get(officialEmail) : undefined) ||
      (fullNameLo ? existingByNameLo.get(fullNameLo.toLowerCase()) : undefined) ||
      null;

    if (matchedExisting) {
      // Check for cross-field conflicts with existing production record
      const hasCodeConflict =
        employeeCode &&
        matchedExisting.employeeCode &&
        employeeCode !== matchedExisting.employeeCode.toUpperCase();
      const hasEmailConflict =
        officialEmail &&
        matchedExisting.email &&
        officialEmail !== matchedExisting.email.toLowerCase();
      if (hasCodeConflict || hasEmailConflict) {
        issues.push({
          code: 'CONFLICT_WITH_EXISTING_DB',
          severity: 'ERROR',
          field: hasCodeConflict ? 'employeeCode' : 'officialEmail',
          messageLo: `ຂໍ້ມູນຂັດແຍ່ງກັບທະບຽນພະນັກງານທີ່ມີຢູ່ແລ້ວ (${matchedExisting.employeeCode})`,
          messageEn: `Conflicting identity data compared to existing employee ${matchedExisting.employeeCode}.`,
        });
      }
    }

    // 8. Cross-Worksheet Deduplication & Conflict Detection
    const normNameKey = normalizeLaoUnicode(fullNameLo || fullNameEn).toLowerCase();
    const dedupKey = employeeCode || officialEmail || normNameKey || `ROW-${raw.worksheetName}-${raw.sourceRowNumber}`;
    const priorMatch =
      (employeeCode ? seenByCode.get(employeeCode) : undefined) ||
      (officialEmail ? seenByEmail.get(officialEmail) : undefined) ||
      (normNameKey && !isIncompleteEmployeeName(fullNameLo, fullNameEn) ? seenByName.get(normNameKey) : undefined);

    let isDuplicate = false;
    let isConflict = issues.some((i) => i.code === 'CONFLICT_WITH_EXISTING_DB');

    if (priorMatch) {
      const emailDiffers =
        Boolean(officialEmail && priorMatch.officialEmail && officialEmail !== priorMatch.officialEmail);
      const deptDiffers =
        Boolean(
          orgMapping.departmentCode &&
            priorMatch.mappedDepartmentCode &&
            orgMapping.departmentCode !== priorMatch.mappedDepartmentCode,
        );
      const codeDiffers =
        Boolean(employeeCode && priorMatch.employeeCode && employeeCode !== priorMatch.employeeCode);

      if (emailDiffers || deptDiffers || codeDiffers) {
        isConflict = true;
        issues.push({
          code: 'CONFLICT_ACROSS_SHEETS',
          severity: 'ERROR',
          messageLo: `ຂໍ້ມູນຊ້ຳຊ້ອນແຕ່ຂັດແຍ່ງກັບແຖວ #${priorMatch.sourceRowNumber} (${priorMatch.worksheetName})`,
          messageEn: `Conflicting record with worksheet "${priorMatch.worksheetName}" row #${priorMatch.sourceRowNumber}.`,
        });
      } else {
        isDuplicate = true;
        issues.push({
          code: 'DUPLICATE_IN_WORKBOOK',
          severity: 'WARNING',
          messageLo: `ພົບລາຍຊື່ຊ້ຳກັບແຖວ #${priorMatch.sourceRowNumber} (${priorMatch.worksheetName})`,
          messageEn: `Duplicate of worksheet "${priorMatch.worksheetName}" row #${priorMatch.sourceRowNumber}.`,
        });
      }
    }

    // Determine final staging status
    const hasBlockingError = issues.some((i) => i.severity === 'ERROR');
    const isIncomplete = issues.some(
      (i) => i.code === 'INCOMPLETE_NAME' || i.code === 'MISSING_EMPLOYEE_CODE' || i.code === 'MISSING_EMAIL' || i.code === 'INVALID_EMAIL',
    );
    const isUnmappedOrgOrOffice = issues.some(
      (i) =>
        i.code === 'UNMAPPED_DEPARTMENT' ||
        i.code === 'BOARD_LEADERSHIP_DEPT_CONFIRM' ||
        i.code === 'MISSING_OFFICE',
    );

    let rowStatus: StagingRowStatus;
    if (isConflict) {
      rowStatus = 'CONFLICT';
    } else if (isDuplicate) {
      rowStatus = 'DUPLICATE';
    } else if (isUnmappedOrgOrOffice) {
      rowStatus = 'PENDING_HR_REVIEW';
    } else if (isIncomplete || hasBlockingError) {
      rowStatus = 'INCOMPLETE';
    } else {
      rowStatus = 'READY';
    }

    const candidate: StagedEmployeeCandidate = {
      rowOrder,
      worksheetName: raw.worksheetName,
      sourceRowNumber: raw.sourceRowNumber,
      dedupKey,
      rowStatus,
      employeeCode,
      fullNameLo,
      fullNameEn,
      rawOrgUnit,
      isBoardOfDirectors: orgMapping.isBoardOfDirectors,
      mappedDepartmentCode: orgMapping.departmentCode ?? '',
      mappedOfficeCode: officeMapping.officeCode ?? '',
      positionLo,
      positionEn,
      officialEmail,
      employmentType,
      employmentStatus,
      hireDate,
      reportingManagerName,
      confidentialHr,
      hasConfidentialData,
      restrictedFieldsStripped: Array.from(new Set(raw.restrictedFieldsStripped)),
      issues,
      matchedExistingEmployeeId: matchedExisting?.id ?? null,
    };

    if (!priorMatch) {
      if (employeeCode) seenByCode.set(employeeCode, candidate);
      if (officialEmail) seenByEmail.set(officialEmail, candidate);
      if (normNameKey && !isIncompleteEmployeeName(fullNameLo, fullNameEn)) {
        seenByName.set(normNameKey, candidate);
      }
    }

    stagedRows.push(candidate);
  }

  // Build exact dynamic reconciliation report (ZERO hardcoded counts!)
  const uniqueRows = stagedRows.filter((r) => r.rowStatus !== 'DUPLICATE');
  const byDepartment: Record<string, number> = {};
  for (const r of uniqueRows) {
    const bucket = r.isBoardOfDirectors
      ? r.mappedDepartmentCode
        ? `BOARD/${r.mappedDepartmentCode}`
        : 'BOARD_OF_DIRECTORS'
      : r.mappedDepartmentCode || 'PENDING_HR_REVIEW';
    byDepartment[bucket] = (byDepartment[bucket] ?? 0) + 1;
  }

  const totalRawRows = params.worksheetStats.reduce((s, w) => s + w.totalRowsScanned, 0);
  const skippedNonEmployeeRows = params.worksheetStats.reduce((s, w) => s + w.skippedNonEmployeeRows, 0);

  const report: EmployeeImportReconciliationReport = {
    expectedHeadcount,
    worksheetCount: params.worksheetStats.length,
    totalRawRows,
    skippedNonEmployeeRows,
    actualUniqueEmployees: uniqueRows.length,
    headcountDelta: uniqueRows.length - expectedHeadcount,
    validReadyRecords: stagedRows.filter((r) => r.rowStatus === 'READY').length,
    pendingHrReviewRecords: stagedRows.filter((r) => r.rowStatus === 'PENDING_HR_REVIEW').length,
    duplicateRecords: stagedRows.filter((r) => r.rowStatus === 'DUPLICATE').length,
    incompleteRecords: stagedRows.filter((r) => r.rowStatus === 'INCOMPLETE').length,
    missingEmailRecords: uniqueRows.filter((r) => r.issues.some((i) => i.code === 'MISSING_EMAIL')).length,
    invalidEmailRecords: uniqueRows.filter((r) => r.issues.some((i) => i.code === 'INVALID_EMAIL')).length,
    conflictRecords: stagedRows.filter((r) => r.rowStatus === 'CONFLICT').length,
    missingMandatoryFieldRecords: uniqueRows.filter((r) =>
      r.issues.some((i) => i.severity === 'ERROR'),
    ).length,
    boardOfDirectorsRecords: uniqueRows.filter((r) => r.isBoardOfDirectors).length,
    restrictedColumnsBlocked: Array.from(allRestrictedSet).sort(),
    worksheets: params.worksheetStats,
    byDepartment,
  };

  return { rows: stagedRows, report };
}

// ============================================================================
// EXCEL (.XLSX) MULTI-WORKSHEET PARSER
// ============================================================================

export async function parseExcelWorkbookBuffer(
  buffer: Buffer,
  options?: {
    existingEmployees?: ExistingEmployeeReference[];
    expectedHeadcount?: number;
  },
): Promise<ParsedEmployeeImportResult> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);

  const extractedRows: RawExtractedEmployeeRow[] = [];
  const worksheetStats: WorksheetSummaryStat[] = [];

  for (const worksheet of workbook.worksheets) {
    const wsName = normalizeLaoUnicode(worksheet.name) || 'Sheet';
    const isSummary = isSummaryWorksheetName(wsName);
    const rowCount = worksheet.rowCount;
    const colCount = Math.min(worksheet.columnCount || 0, 60);

    if (isSummary || rowCount === 0 || colCount === 0) {
      worksheetStats.push({
        worksheetName: wsName,
        isSummarySheet: isSummary,
        totalRowsScanned: rowCount,
        skippedNonEmployeeRows: rowCount,
        extractedRecords: 0,
        detectedColumns: [],
        restrictedColumnsBlocked: [],
      });
      continue;
    }

    // 1. Scan top 15 rows to locate the best header row (supports multi-row headers!)
    let bestHeaderRowIdx = -1;
    let bestScore = 0;
    const scanLimit = Math.min(15, rowCount);

    for (let r = 1; r <= scanLimit; r++) {
      const row = worksheet.getRow(r);
      let score = 0;
      for (let c = 1; c <= colCount; c++) {
        const text = normalizeLaoUnicode(extractExcelCellText(row.getCell(c)));
        if (!text) continue;
        const cls = classifyEmployeeColumn(text);
        if (cls.classification === 'INTERNAL_DIRECTORY' || cls.classification === 'CONFIDENTIAL_HR') {
          score += 2;
        } else if (cls.classification === 'RESTRICTED') {
          score += 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestHeaderRowIdx = r;
      }
    }

    if (bestHeaderRowIdx === -1 || bestScore < 2) {
      worksheetStats.push({
        worksheetName: wsName,
        isSummarySheet: false,
        totalRowsScanned: rowCount,
        skippedNonEmployeeRows: rowCount,
        extractedRecords: 0,
        detectedColumns: [],
        restrictedColumnsBlocked: [],
      });
      continue;
    }

    // Check if the immediate next row is a true sub-header row (multi-row headers!)
    let dataStartRow = bestHeaderRowIdx + 1;
    const nextRow = bestHeaderRowIdx + 1 <= rowCount ? worksheet.getRow(bestHeaderRowIdx + 1) : null;
    let hasSubHeaderRow = false;
    if (nextRow) {
      let subHeaderHits = 0;
      let nonEmptyCount = 0;
      let looksLikeDataRow = false;
      for (let c = 1; c <= colCount; c++) {
        const rawSubVal = extractExcelCellText(nextRow.getCell(c));
        const subText = normalizeLaoUnicode(rawSubVal);
        const topText = normalizeLaoUnicode(extractExcelCellText(worksheet.getRow(bestHeaderRowIdx).getCell(c)));
        if (!subText || subText === topText) continue;
        // Guard: real employee data rows contain emails, dates, honorifics, numeric IDs/salaries, or employee codes
        if (
          rawSubVal instanceof Date ||
          (typeof rawSubVal === 'number' && rawSubVal > 100) ||
          /@/.test(subText) ||
          /^(ທ່ານ|ທ\.|ນາງ|ນ\.|mr\.?|mrs\.?|ms\.?|dr\.?)\s+/i.test(subText) ||
          /^[A-Z]{2,6}-\d{2,6}$/i.test(subText) ||
          /^\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(subText)
        ) {
          looksLikeDataRow = true;
          break;
        }
        nonEmptyCount += 1;
        const subOnly = classifyEmployeeColumn(subText);
        if (
          subOnly.classification !== 'IGNORED' ||
          /^(ລາວ|ອັງກິດ|ພາສາລາວ|ພາສາອັງກິດ|lao|en|english|first|last|email|phone|work|personal|code|name|title)$/i.test(subText)
        ) {
          subHeaderHits += 1;
        }
      }
      if (!looksLikeDataRow && nonEmptyCount > 0 && subHeaderHits >= Math.ceil(nonEmptyCount * 0.6)) {
        hasSubHeaderRow = true;
        dataStartRow = bestHeaderRowIdx + 2;
      }
    }

    // Build column classification map
    const columnMap = new Map<number, ColumnClassificationResult>();
    const detectedColumns: WorksheetSummaryStat['detectedColumns'] = [];
    const restrictedBlocked = new Set<string>();

    for (let c = 1; c <= colCount; c++) {
      const topText = normalizeLaoUnicode(extractExcelCellText(worksheet.getRow(bestHeaderRowIdx).getCell(c)));
      const subText =
        hasSubHeaderRow && nextRow
          ? normalizeLaoUnicode(extractExcelCellText(nextRow.getCell(c)))
          : '';
      const headerLabel =
        subText && subText !== topText ? `${topText} ${subText}`.trim() : topText;
      if (!headerLabel) continue;

      let classified = classifyEmployeeColumn(headerLabel);
      if (classified.classification === 'IGNORED' && subText) {
        classified = classifyEmployeeColumn(subText);
      }
      if (classified.classification === 'IGNORED' && topText) {
        classified = classifyEmployeeColumn(topText);
      }

      columnMap.set(c, classified);
      detectedColumns.push({
        header: headerLabel,
        canonicalField: classified.canonicalField,
        classification: classified.classification,
      });
      if (classified.classification === 'RESTRICTED') {
        restrictedBlocked.add(headerLabel);
      }
    }

    // Extract employee rows
    let skipped = dataStartRow - 1;
    let extractedCount = 0;
    let activeSectionOrgUnitHint =
      mapOrganizationalUnit(wsName).confidence !== 'UNMAPPED' ? wsName : '';

    for (let r = dataStartRow; r <= rowCount; r++) {
      const row = worksheet.getRow(r);
      const rawCellStrings: string[] = [];
      for (let c = 1; c <= colCount; c++) {
        rawCellStrings.push(normalizeLaoUnicode(extractExcelCellText(row.getCell(c))));
      }

      const nonEmptyStrings = rawCellStrings.filter(Boolean);
      if (nonEmptyStrings.length === 0) {
        skipped += 1;
        continue;
      }

      // Check if row is an inline department banner inside a combined sheet
      if (nonEmptyStrings.length === 1 && mapOrganizationalUnit(nonEmptyStrings[0]).confidence !== 'UNMAPPED') {
        activeSectionOrgUnitHint = nonEmptyStrings[0];
        skipped += 1;
        continue;
      }

      if (isNonEmployeeRowText(rawCellStrings)) {
        skipped += 1;
        continue;
      }

      const fields: Partial<Record<CanonicalEmployeeField, unknown>> = {};
      const rowRestrictedStripped: string[] = [];
      let hasAnyIdentityOrContact = false;

      for (const [colIdx, cls] of columnMap.entries()) {
        const rawVal = extractExcelCellText(row.getCell(colIdx));
        const strVal = normalizeLaoUnicode(rawVal);
        if (!strVal) continue;

        if (cls.classification === 'RESTRICTED') {
          // NEVER retain restricted value — record only the stripped column header!
          rowRestrictedStripped.push(cls.rawHeader);
          continue;
        }
        if (cls.canonicalField) {
          // Preserve Date objects for date fields
          fields[cls.canonicalField] =
            cls.canonicalField === 'hireDate' || cls.canonicalField === 'dateOfBirth' ? rawVal : strVal;
          if (
            [
              'employeeCode',
              'fullNameLo',
              'firstNameLo',
              'lastNameLo',
              'fullNameEn',
              'firstNameEn',
              'lastNameEn',
              'officialEmail',
            ].includes(cls.canonicalField)
          ) {
            hasAnyIdentityOrContact = true;
          }
        }
      }

      if (!hasAnyIdentityOrContact) {
        skipped += 1;
        continue;
      }

      extractedRows.push({
        worksheetName: wsName,
        sourceRowNumber: r,
        fields,
        restrictedFieldsStripped: rowRestrictedStripped,
        sectionOrgUnitHint: activeSectionOrgUnitHint,
      });
      extractedCount += 1;
    }

    worksheetStats.push({
      worksheetName: wsName,
      isSummarySheet: false,
      totalRowsScanned: rowCount,
      skippedNonEmployeeRows: skipped,
      extractedRecords: extractedCount,
      detectedColumns,
      restrictedColumnsBlocked: Array.from(restrictedBlocked),
    });
  }

  return reconcileEmployeeImportRows({
    extractedRows,
    worksheetStats,
    existingEmployees: options?.existingEmployees,
    expectedHeadcount: options?.expectedHeadcount,
  });
}

// ============================================================================
// CSV & DERIVED JSON PARSERS (e.g. LHSE_employee_import_private.json)
// ============================================================================

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && clean[i + 1] === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }
  return rows;
}

export function parseCsvEmployeeBuffer(
  buffer: Buffer,
  options?: {
    existingEmployees?: ExistingEmployeeReference[];
    expectedHeadcount?: number;
  },
): ParsedEmployeeImportResult {
  const rows = parseCsvLines(buffer.toString('utf8'));
  if (rows.length === 0) {
    return reconcileEmployeeImportRows({
      extractedRows: [],
      worksheetStats: [],
      existingEmployees: options?.existingEmployees,
      expectedHeadcount: options?.expectedHeadcount,
    });
  }

  const headerRow = rows[0];
  const columnMap = new Map<number, ColumnClassificationResult>();
  const detectedColumns: WorksheetSummaryStat['detectedColumns'] = [];
  const restrictedBlocked = new Set<string>();

  headerRow.forEach((h, idx) => {
    const cls = classifyEmployeeColumn(h);
    columnMap.set(idx, cls);
    if (cls.rawHeader) {
      detectedColumns.push({
        header: cls.rawHeader,
        canonicalField: cls.canonicalField,
        classification: cls.classification,
      });
      if (cls.classification === 'RESTRICTED') restrictedBlocked.add(cls.rawHeader);
    }
  });

  const extractedRows: RawExtractedEmployeeRow[] = [];
  let skipped = 1;

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (isNonEmployeeRowText(cols)) {
      skipped += 1;
      continue;
    }
    const fields: Partial<Record<CanonicalEmployeeField, unknown>> = {};
    const stripped: string[] = [];
    let hasIdentity = false;
    for (const [idx, cls] of columnMap.entries()) {
      const val = normalizeLaoUnicode(cols[idx]);
      if (!val) continue;
      if (cls.classification === 'RESTRICTED') {
        stripped.push(cls.rawHeader);
        continue;
      }
      if (cls.canonicalField) {
        fields[cls.canonicalField] = val;
        if (['employeeCode', 'fullNameLo', 'firstNameLo', 'fullNameEn', 'officialEmail'].includes(cls.canonicalField)) {
          hasIdentity = true;
        }
      }
    }
    if (!hasIdentity) {
      skipped += 1;
      continue;
    }
    extractedRows.push({
      worksheetName: 'CSV',
      sourceRowNumber: i + 1,
      fields,
      restrictedFieldsStripped: stripped,
    });
  }

  return reconcileEmployeeImportRows({
    extractedRows,
    worksheetStats: [
      {
        worksheetName: 'CSV',
        isSummarySheet: false,
        totalRowsScanned: rows.length,
        skippedNonEmployeeRows: skipped,
        extractedRecords: extractedRows.length,
        detectedColumns,
        restrictedColumnsBlocked: Array.from(restrictedBlocked),
      },
    ],
    existingEmployees: options?.existingEmployees,
    expectedHeadcount: options?.expectedHeadcount,
  });
}

export function parseDerivedJsonBuffer(
  buffer: Buffer,
  options?: {
    existingEmployees?: ExistingEmployeeReference[];
    expectedHeadcount?: number;
  },
): ParsedEmployeeImportResult {
  const parsed = JSON.parse(buffer.toString('utf8')) as unknown;
  const list: Array<Record<string, unknown>> = Array.isArray(parsed)
    ? (parsed as Array<Record<string, unknown>>)
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { employees?: unknown }).employees)
      ? ((parsed as { employees: Array<Record<string, unknown>> }).employees)
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { records?: unknown }).records)
        ? ((parsed as { records: Array<Record<string, unknown>> }).records)
        : [];

  const detectedMap = new Map<string, ColumnClassificationResult>();
  const restrictedBlocked = new Set<string>();
  const extractedRows: RawExtractedEmployeeRow[] = [];

  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const fields: Partial<Record<CanonicalEmployeeField, unknown>> = {};
    const stripped: string[] = [];

    for (const [key, rawVal] of Object.entries(item)) {
      if (rawVal === null || rawVal === undefined || rawVal === '') continue;
      const cls = classifyEmployeeColumn(key);
      if (!detectedMap.has(key)) detectedMap.set(key, cls);
      if (cls.classification === 'RESTRICTED') {
        restrictedBlocked.add(key);
        stripped.push(key);
        continue;
      }
      if (cls.canonicalField) {
        fields[cls.canonicalField] = typeof rawVal === 'string' ? normalizeLaoUnicode(rawVal) : rawVal;
      }
    }

    const wsName =
      typeof item.worksheet === 'string'
        ? normalizeLaoUnicode(item.worksheet)
        : typeof item.sheet === 'string'
          ? normalizeLaoUnicode(item.sheet)
          : 'JSON';

    extractedRows.push({
      worksheetName: wsName || 'JSON',
      sourceRowNumber: idx + 1,
      fields,
      restrictedFieldsStripped: stripped,
    });
  });

  return reconcileEmployeeImportRows({
    extractedRows,
    worksheetStats: [
      {
        worksheetName: 'JSON',
        isSummarySheet: false,
        totalRowsScanned: list.length,
        skippedNonEmployeeRows: Math.max(0, list.length - extractedRows.length),
        extractedRecords: extractedRows.length,
        detectedColumns: Array.from(detectedMap.values()).map((c) => ({
          header: c.rawHeader,
          canonicalField: c.canonicalField,
          classification: c.classification,
        })),
        restrictedColumnsBlocked: Array.from(restrictedBlocked),
      },
    ],
    existingEmployees: options?.existingEmployees,
    expectedHeadcount: options?.expectedHeadcount,
  });
}

// ============================================================================
// SAFE BILINGUAL EXCEL TEMPLATE GENERATOR (NO RESTRICTED COLUMNS!)
// ============================================================================

export async function generateEmployeeImportTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LHSE Smart E-Office V4.1';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Employee_Master_Import');
  sheet.columns = [
    { header: 'Employee Code / ລະຫັດພະນັກງານ', key: 'employeeCode', width: 22 },
    { header: 'Full Name (Lao) / ຊື່ ແລະ ນາມສະກຸນ', key: 'fullNameLo', width: 28 },
    { header: 'Full Name (English)', key: 'fullNameEn', width: 26 },
    { header: 'Department / ພະແນກ', key: 'orgUnit', width: 30 },
    { header: 'Office Location / ຫ້ອງການ', key: 'officeLocation', width: 18 },
    { header: 'Position (Lao) / ຕຳແໜ່ງ', key: 'positionLo', width: 28 },
    { header: 'Position (English)', key: 'positionEn', width: 26 },
    { header: 'Official Email / ອີເມວ', key: 'officialEmail', width: 30 },
    { header: 'Hire Date / ວັນທີເລີ່ມວຽກ', key: 'hireDate', width: 18 },
    { header: 'Employment Type / ປະເພດການຈ້າງ', key: 'employmentType', width: 18 },
    { header: 'Reporting Manager / ຜູ້ບັງຄັບບັນຊາ', key: 'reportingManagerName', width: 24 },
    { header: 'Phone / ເບີໂທລະສັບ (Confidential)', key: 'phone', width: 22 },
    { header: 'Date of Birth / ວັນເດືອນປີເກີດ (Confidential)', key: 'dateOfBirth', width: 20 },
    { header: 'Gender / ເພດ (Confidential)', key: 'gender', width: 14 },
    { header: 'Education / ລະດັບການສຶກສາ (Confidential)', key: 'educationSummary', width: 26 },
    { header: 'Ethnicity / ຊົນເຜົ່າ (Confidential)', key: 'ethnicity', width: 18 },
    { header: 'Religion / ສາສະໜາ (Confidential)', key: 'religion', width: 18 },
    { header: 'Trade Union / ກຳມະບານ (Confidential)', key: 'tradeUnion', width: 22 },
    { header: 'Youth Union / ຊາວໜຸ່ມ (Confidential)', key: 'youthUnion', width: 22 },
    { header: 'Women Union / ແມ່ຍິງ (Confidential)', key: 'womenUnion', width: 22 },
    { header: 'Reserve Party / ພັກສຳຮອງ (Confidential)', key: 'partyReserve', width: 24 },
    { header: 'Full Party / ພັກສົມບູນ (Confidential)', key: 'partyFull', width: 24 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12365B' } };

  const guide = wb.addWorksheet('Guide_LHSE_Mapping');
  guide.columns = [
    { header: 'Category / ໝວດໝູ່', key: 'cat', width: 26 },
    { header: 'Code / ລະຫັດ', key: 'code', width: 22 },
    { header: 'Official Lao Name / ຊື່ທາງການ', key: 'desc', width: 46 },
  ];
  guide.addRows([
    { cat: 'Leadership Unit', code: 'PENDING_HR_REVIEW', desc: 'ຄະນະອຳນວຍການ (Board of Directors — assign official host department)' },
    { cat: 'Department', code: 'ADM-FIN', desc: 'ພະແນກບໍລິຫານບັນຊີ-ການເງິນ' },
    { cat: 'Department', code: 'FLY-ASH', desc: 'ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ' },
    { cat: 'Department', code: 'DEV', desc: 'ພະແນກພັດທະນາ' },
    { cat: 'Department', code: 'BIZ-PLAN', desc: 'ພະແນກທຸລະກິດແຜນການ' },
    { cat: 'Department', code: 'AUDIT', desc: 'ພະແນກກວດສອບພາຍໃນ' },
    { cat: 'Office', code: 'VTE-HQ', desc: 'ສຳນັກງານໃຫຍ່ ນະຄອນຫຼວງວຽງຈັນ' },
    { cat: 'Office', code: 'HSA-OFFICE', desc: 'ຫ້ອງການທຸລະກິດຂີ້ເທົ່າລອຍ ຫົງສາ' },
    {
      cat: 'CONFIDENTIAL HR (Admin-Approved)',
      code: 'AES-256-GCM',
      desc: 'DOB, Phone, Address, ID, Education, ກຳມະບານ, ຊາວໜຸ່ມ, ຊົນເຜົ່າ, ພັກສຳຮອງ, ພັກສົມບູນ, ສາສະໜາ, ແມ່ຍິງ',
    },
    {
      cat: 'RESTRICTED (Blocked)',
      code: 'AUTO-STRIPPED',
      desc: 'Salary, Bank Account, Tax/TIN, SSO, Medical, Biometric',
    },
  ]);

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
