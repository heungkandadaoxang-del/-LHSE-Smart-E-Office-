import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../phase1/types';

export type ProfileMissingField = 'email' | 'phone' | 'photo' | 'hireDate' | 'manager';

export interface EmployeeCompletenessCheck {
  scorePercent: number;
  isComplete: boolean;
  missingFields: ProfileMissingField[];
  missingLabelsLo: string[];
  missingLabelsEn: string[];
}

export interface DepartmentWorkforceMetric {
  departmentId: string;
  code: string;
  nameLo: string;
  nameEn: string;
  actual: number;
  target: number;
  gap: number;
  fillPercent: number;
  completeCount: number;
}

export interface DistributionMetric {
  key: string;
  labelLo: string;
  labelEn: string;
  count: number;
  percentage: number;
}

export interface DataQualityGaps {
  missingEmail: number;
  missingPhone: number;
  missingPhoto: number;
  missingManager: number;
  missingHireDate: number;
}

export interface EmployeeIntelligenceSummary {
  totalEmployees: number;
  activeEmployees: number;
  targetHeadcount: number;
  fillRatePercent: number;
  avgCompletenessPercent: number;
  completeProfilesCount: number;
  needsUpdateCount: number;
  avgTenureYears: number;
  eligibleAnnualLeaveCount: number;
  byDepartment: DepartmentWorkforceMetric[];
  byOffice: DistributionMetric[];
  byEmploymentType: DistributionMetric[];
  tenureBands: DistributionMetric[];
  dataQualityGaps: DataQualityGaps;
}

export interface EmployeeDetailFilterCriteria {
  search: string;
  officeId: string;
  departmentId: string;
  employmentType: string;
  readiness: 'ALL' | 'COMPLETE' | 'NEEDS_UPDATE';
}

export interface EmployeeAiInsightPayload {
  executiveSummaryLo: string;
  executiveSummaryEn: string;
  keyFindings: Array<{
    titleLo: string;
    titleEn: string;
    detailLo: string;
    detailEn: string;
  }>;
  recommendations: Array<{
    priority: 'HIGH' | 'MEDIUM' | 'LOW';
    targetArea: string;
    actionLo: string;
    actionEn: string;
  }>;
  complianceWatchlistLo: string[];
  complianceWatchlistEn: string[];
  generatedAt: string;
  model: string;
}

export interface SafeAiWorkforceContext {
  targetHeadcount: number;
  totalEmployees: number;
  activeEmployees: number;
  fillRatePercent: number;
  avgCompletenessPercent: number;
  completeProfilesCount: number;
  needsUpdateCount: number;
  avgTenureYears: number;
  eligibleAnnualLeaveCount: number;
  departments: Array<{
    code: string;
    nameLo: string;
    nameEn: string;
    actual: number;
    target: number;
    gap: number;
    fillPercent: number;
  }>;
  offices: Array<{
    code: string;
    nameLo: string;
    nameEn: string;
    count: number;
    percentage: number;
  }>;
  employmentTypes: Array<{
    type: string;
    count: number;
    percentage: number;
  }>;
  tenureBands: Array<{
    band: string;
    count: number;
    percentage: number;
  }>;
  dataQualityGaps: DataQualityGaps;
  topPositions: Array<{ positionLo: string; positionEn: string; count: number }>;
}

const MISSING_FIELD_LABELS: Record<ProfileMissingField, { lo: string; en: string }> = {
  email: { lo: 'ອີເມວອົງກອນ', en: 'Work Email' },
  phone: { lo: 'ເບີໂທລະສັບ', en: 'Phone Number' },
  photo: { lo: 'ຮູບ 3×4 cm', en: '3x4 cm Photo' },
  hireDate: { lo: 'ວັນທີເລີ່ມວຽກ', en: 'Hire Date' },
  manager: { lo: 'ຜູ້ບັງຄັບບັນຊາ', en: 'Reporting Manager' },
};

export function calculateTenureYears(
  hireDate: string,
  referenceDateIso: string = new Date().toISOString(),
): number {
  if (!hireDate || !/^\d{4}-\d{2}-\d{2}/.test(hireDate)) {
    return 0;
  }
  const startMs = Date.parse(`${hireDate.slice(0, 10)}T00:00:00Z`);
  const refMs = Date.parse(referenceDateIso);
  if (Number.isNaN(startMs) || Number.isNaN(refMs) || refMs < startMs) {
    return 0;
  }
  const years = (refMs - startMs) / (365.25 * 24 * 60 * 60 * 1000);
  return Math.round(years * 10) / 10;
}

export function evaluateEmployeeProfileCompleteness(
  emp: EmployeeRecord,
): EmployeeCompletenessCheck {
  const missingFields: ProfileMissingField[] = [];
  if (!emp.email || !emp.email.includes('@')) missingFields.push('email');
  if (!emp.phone || emp.phone.trim().length < 6) missingFields.push('phone');
  if (!emp.photoDataUrl || emp.photoDataUrl.trim().length === 0) missingFields.push('photo');
  if (!emp.hireDate || !/^\d{4}-\d{2}-\d{2}/.test(emp.hireDate)) missingFields.push('hireDate');
  if (!emp.reportingManagerId) missingFields.push('manager');

  const totalChecks = 5;
  const passed = totalChecks - missingFields.length;
  const scorePercent = Math.round((passed / totalChecks) * 100);

  return {
    scorePercent,
    isComplete: missingFields.length === 0,
    missingFields,
    missingLabelsLo: missingFields.map((f) => MISSING_FIELD_LABELS[f].lo),
    missingLabelsEn: missingFields.map((f) => MISSING_FIELD_LABELS[f].en),
  };
}

function pct(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((count / total) * 1000) / 10;
}

export function computeEmployeeIntelligence(
  employees: EmployeeRecord[],
  offices: OfficeRecord[],
  departments: DepartmentRecord[],
  targetHeadcount = 103,
  referenceDateIso: string = new Date().toISOString(),
): EmployeeIntelligenceSummary {
  const totalEmployees = employees.length;
  const activeEmployees = employees.filter((e) => (e.status || 'ACTIVE').toUpperCase() === 'ACTIVE').length;
  const effectiveTarget = Math.max(
    targetHeadcount,
    departments.reduce((sum, d) => sum + (d.headcountTarget || 0), 0),
  );

  let completenessSum = 0;
  let completeProfilesCount = 0;
  let tenureSum = 0;
  let eligibleAnnualLeaveCount = 0;

  const dataQualityGaps: DataQualityGaps = {
    missingEmail: 0,
    missingPhone: 0,
    missingPhoto: 0,
    missingManager: 0,
    missingHireDate: 0,
  };

  const tenureCounts = { lt1: 0, y1to3: 0, y3to5: 0, gt5: 0 };
  const empTypeCounts = new Map<string, number>([
    ['FULL_TIME', 0],
    ['CONTRACT', 0],
    ['PROBATION', 0],
  ]);

  const completenessByEmpId = new Map<string, EmployeeCompletenessCheck>();

  for (const emp of employees) {
    const check = evaluateEmployeeProfileCompleteness(emp);
    completenessByEmpId.set(emp.id, check);
    completenessSum += check.scorePercent;
    if (check.isComplete) {
      completeProfilesCount += 1;
    }
    if (check.missingFields.includes('email')) dataQualityGaps.missingEmail += 1;
    if (check.missingFields.includes('phone')) dataQualityGaps.missingPhone += 1;
    if (check.missingFields.includes('photo')) dataQualityGaps.missingPhoto += 1;
    if (check.missingFields.includes('manager')) dataQualityGaps.missingManager += 1;
    if (check.missingFields.includes('hireDate')) dataQualityGaps.missingHireDate += 1;

    const tenure = calculateTenureYears(emp.hireDate, referenceDateIso);
    tenureSum += tenure;
    if (tenure >= 1) {
      eligibleAnnualLeaveCount += 1;
    }
    if (tenure < 1) tenureCounts.lt1 += 1;
    else if (tenure < 3) tenureCounts.y1to3 += 1;
    else if (tenure < 5) tenureCounts.y3to5 += 1;
    else tenureCounts.gt5 += 1;

    const typeKey = emp.employmentType || 'FULL_TIME';
    empTypeCounts.set(typeKey, (empTypeCounts.get(typeKey) ?? 0) + 1);
  }

  const byDepartment: DepartmentWorkforceMetric[] = departments.map((dept) => {
    const deptEmps = employees.filter((e) => e.departmentId === dept.id);
    const actual = deptEmps.length;
    const target = dept.headcountTarget || 0;
    const completeCount = deptEmps.filter((e) => completenessByEmpId.get(e.id)?.isComplete).length;
    return {
      departmentId: dept.id,
      code: dept.code,
      nameLo: dept.nameLo,
      nameEn: dept.nameEn,
      actual,
      target,
      gap: Math.max(0, target - actual),
      fillPercent: target > 0 ? Math.min(100, Math.round((actual / target) * 1000) / 10) : 0,
      completeCount,
    };
  });

  const byOffice: DistributionMetric[] = offices.map((off) => {
    const count = employees.filter((e) => e.officeId === off.id).length;
    return {
      key: off.id,
      labelLo: `${off.code} · ${off.nameLo}`,
      labelEn: `${off.code} · ${off.nameEn}`,
      count,
      percentage: pct(count, totalEmployees),
    };
  });

  const typeMeta: Record<string, { lo: string; en: string }> = {
    FULL_TIME: { lo: 'ພະນັກງານປະຈຳ (Full-Time)', en: 'Full-Time' },
    CONTRACT: { lo: 'ພະນັກງານສັນຍາຈ້າງ (Contract)', en: 'Contract' },
    PROBATION: { lo: 'ທົດລອງວຽກ (Probation)', en: 'Probation' },
  };

  const byEmploymentType: DistributionMetric[] = ['FULL_TIME', 'CONTRACT', 'PROBATION'].map((key) => {
    const count = empTypeCounts.get(key) ?? 0;
    return {
      key,
      labelLo: typeMeta[key].lo,
      labelEn: typeMeta[key].en,
      count,
      percentage: pct(count, totalEmployees),
    };
  });

  const tenureBands: DistributionMetric[] = [
    { key: 'lt1', labelLo: 'ຕ່ຳກວ່າ 1 ປີ (< 1 ປີ)', labelEn: '< 1 Year', count: tenureCounts.lt1, percentage: pct(tenureCounts.lt1, totalEmployees) },
    { key: '1-3', labelLo: '1 – 3 ປີ', labelEn: '1 – 3 Years', count: tenureCounts.y1to3, percentage: pct(tenureCounts.y1to3, totalEmployees) },
    { key: '3-5', labelLo: '3 – 5 ປີ', labelEn: '3 – 5 Years', count: tenureCounts.y3to5, percentage: pct(tenureCounts.y3to5, totalEmployees) },
    { key: '5+', labelLo: 'ຫຼາຍກວ່າ 5 ປີ (5+ ປີ)', labelEn: '5+ Years', count: tenureCounts.gt5, percentage: pct(tenureCounts.gt5, totalEmployees) },
  ];

  return {
    totalEmployees,
    activeEmployees,
    targetHeadcount: effectiveTarget,
    fillRatePercent: effectiveTarget > 0 ? Math.round((activeEmployees / effectiveTarget) * 1000) / 10 : 0,
    avgCompletenessPercent: totalEmployees > 0 ? Math.round(completenessSum / totalEmployees) : 0,
    completeProfilesCount,
    needsUpdateCount: totalEmployees - completeProfilesCount,
    avgTenureYears: totalEmployees > 0 ? Math.round((tenureSum / totalEmployees) * 10) / 10 : 0,
    eligibleAnnualLeaveCount,
    byDepartment,
    byOffice,
    byEmploymentType,
    tenureBands,
    dataQualityGaps,
  };
}

export function buildSafeAiWorkforceContext(
  summary: EmployeeIntelligenceSummary,
  employees: EmployeeRecord[],
  offices: OfficeRecord[],
): SafeAiWorkforceContext {
  const officeById = new Map(offices.map((o) => [o.id, o]));
  const positionCounts = new Map<string, { positionLo: string; positionEn: string; count: number }>();

  for (const emp of employees) {
    const key = `${emp.positionLo}|${emp.positionEn}`;
    const existing = positionCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      positionCounts.set(key, {
        positionLo: emp.positionLo || 'ບໍ່ລະບຸຕຳແໜ່ງ',
        positionEn: emp.positionEn || 'Unspecified',
        count: 1,
      });
    }
  }

  return {
    targetHeadcount: summary.targetHeadcount,
    totalEmployees: summary.totalEmployees,
    activeEmployees: summary.activeEmployees,
    fillRatePercent: summary.fillRatePercent,
    avgCompletenessPercent: summary.avgCompletenessPercent,
    completeProfilesCount: summary.completeProfilesCount,
    needsUpdateCount: summary.needsUpdateCount,
    avgTenureYears: summary.avgTenureYears,
    eligibleAnnualLeaveCount: summary.eligibleAnnualLeaveCount,
    departments: summary.byDepartment.map((d) => ({
      code: d.code,
      nameLo: d.nameLo,
      nameEn: d.nameEn,
      actual: d.actual,
      target: d.target,
      gap: d.gap,
      fillPercent: d.fillPercent,
    })),
    offices: summary.byOffice.map((o) => {
      const ref = officeById.get(o.key);
      return {
        code: ref?.code ?? o.key,
        nameLo: ref?.nameLo ?? o.labelLo,
        nameEn: ref?.nameEn ?? o.labelEn,
        count: o.count,
        percentage: o.percentage,
      };
    }),
    employmentTypes: summary.byEmploymentType.map((t) => ({
      type: t.key,
      count: t.count,
      percentage: t.percentage,
    })),
    tenureBands: summary.tenureBands.map((b) => ({
      band: b.labelEn,
      count: b.count,
      percentage: b.percentage,
    })),
    dataQualityGaps: summary.dataQualityGaps,
    topPositions: Array.from(positionCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
  };
}

export function filterEmployeeDetails(
  employees: EmployeeRecord[],
  criteria: Partial<EmployeeDetailFilterCriteria>,
): EmployeeRecord[] {
  const q = (criteria.search ?? '').trim().toLowerCase();
  const officeId = criteria.officeId ?? 'ALL';
  const departmentId = criteria.departmentId ?? 'ALL';
  const employmentType = criteria.employmentType ?? 'ALL';
  const readiness = criteria.readiness ?? 'ALL';

  return employees.filter((emp) => {
    if (officeId !== 'ALL' && emp.officeId !== officeId) return false;
    if (departmentId !== 'ALL' && emp.departmentId !== departmentId) return false;
    if (employmentType !== 'ALL' && emp.employmentType !== employmentType) return false;
    if (readiness !== 'ALL') {
      const check = evaluateEmployeeProfileCompleteness(emp);
      if (readiness === 'COMPLETE' && !check.isComplete) return false;
      if (readiness === 'NEEDS_UPDATE' && check.isComplete) return false;
    }
    if (!q) return true;
    return (
      emp.employeeCode.toLowerCase().includes(q) ||
      emp.fullNameLo.toLowerCase().includes(q) ||
      emp.fullNameEn.toLowerCase().includes(q) ||
      emp.positionLo.toLowerCase().includes(q) ||
      emp.positionEn.toLowerCase().includes(q) ||
      (emp.email || '').toLowerCase().includes(q) ||
      (emp.phone || '').toLowerCase().includes(q)
    );
  });
}

function escapeCsvCell(raw: string): string {
  const safeFormula = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safeFormula)) {
    return `"${safeFormula.replace(/"/g, '""')}"`;
  }
  return safeFormula;
}

export function buildEmployeeDetailsCsv(
  employees: EmployeeRecord[],
  offices: OfficeRecord[],
  departments: DepartmentRecord[],
): string {
  const officeMap = new Map(offices.map((o) => [o.id, o]));
  const deptMap = new Map(departments.map((d) => [d.id, d]));

  const headers = [
    'Employee Code',
    'Full Name (Lao)',
    'Full Name (English)',
    'Office',
    'Department',
    'Position (Lao)',
    'Position (English)',
    'Employment Type',
    'Hire Date',
    'Tenure (Years)',
    'Email',
    'Phone',
    'Profile Completeness (%)',
    'Status',
  ];

  const rows = employees.map((emp) => {
    const off = officeMap.get(emp.officeId);
    const dept = deptMap.get(emp.departmentId);
    const check = evaluateEmployeeProfileCompleteness(emp);
    const tenure = calculateTenureYears(emp.hireDate);

    return [
      emp.employeeCode,
      emp.fullNameLo,
      emp.fullNameEn,
      off ? `${off.code} - ${off.nameLo}` : emp.officeId,
      dept ? `${dept.code} - ${dept.nameLo}` : emp.departmentId,
      emp.positionLo,
      emp.positionEn,
      emp.employmentType,
      emp.hireDate,
      String(tenure),
      emp.email,
      emp.phone,
      String(check.scorePercent),
      emp.status,
    ]
      .map((cell) => escapeCsvCell(String(cell ?? '')))
      .join(',');
  });

  return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
}
