import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmployeeDetailsCsv,
  buildSafeAiWorkforceContext,
  calculateTenureYears,
  computeEmployeeIntelligence,
  evaluateEmployeeProfileCompleteness,
  filterEmployeeDetails,
} from './employeeAiAnalytics';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../phase1/types';

const OFFICES: OfficeRecord[] = [
  {
    id: 'off-vte',
    organizationId: 'org-1',
    code: 'VTE-HQ',
    nameLo: 'ສຳນັກງານໃຫຍ່ ວຽງຈັນ',
    nameEn: 'Vientiane HQ',
    provinceLo: 'ນະຄອນຫຼວງວຽງຈັນ',
    provinceEn: 'Vientiane Capital',
    addressLo: 'ຖະໜົນສາຍລົມ',
    addressEn: 'Saylom Road',
    roleSummaryLo: 'ສຳນັກງານໃຫຍ່',
    roleSummaryEn: 'Headquarters',
    status: 'ACTIVE',
    version: 1,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'off-hsa',
    organizationId: 'org-1',
    code: 'HSA-OFFICE',
    nameLo: 'ຫ້ອງການ ຫົງສາ',
    nameEn: 'Hongsa Office',
    provinceLo: 'ແຂວງໄຊຍະບູລີ',
    provinceEn: 'Xayaboury Province',
    addressLo: 'ເມືອງຫົງສາ',
    addressEn: 'Hongsa District',
    roleSummaryLo: 'ໜ້າງານຫົງສາ',
    roleSummaryEn: 'Hongsa Site',
    status: 'ACTIVE',
    version: 1,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const DEPARTMENTS: DepartmentRecord[] = [
  {
    id: 'dept-fin',
    organizationId: 'org-1',
    officeId: 'off-vte',
    code: 'ADM-FIN',
    nameLo: 'ພະແນກບໍລິຫານບັນຊີການເງິນ',
    nameEn: 'Admin & Finance',
    focusLo: 'ບໍລິຫານ ແລະ ການເງິນ',
    focusEn: 'Administration & Finance',
    headcountTarget: 25,
    status: 'ACTIVE',
    version: 1,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'dept-fa',
    organizationId: 'org-1',
    officeId: 'off-hsa',
    code: 'FLY-ASH',
    nameLo: 'ພະແນກຂີ້ເທົ່າລອຍ',
    nameEn: 'Fly Ash Operations',
    focusLo: 'ທຸລະກິດຂີ້ເທົ່າລອຍ',
    focusEn: 'Fly Ash Operations',
    headcountTarget: 35,
    status: 'ACTIVE',
    version: 1,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const EMPLOYEES: EmployeeRecord[] = [
  {
    id: 'emp-1',
    organizationId: 'org-1',
    officeId: 'off-vte',
    departmentId: 'dept-fin',
    employeeCode: 'LHSE-001',
    fullNameLo: 'ທ່ານ ສົມພອນ ວົງສະຫວັດ',
    fullNameEn: 'Somphone Vongsavath',
    email: 'somphone@lhse.la',
    phone: '+8562055551111',
    positionLo: 'ຫົວໜ້າພະແນກການເງິນ',
    positionEn: 'Finance Manager',
    employmentType: 'FULL_TIME',
    reportingManagerId: 'emp-md',
    hireDate: '2021-01-15',
    photoDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
    status: 'ACTIVE',
    version: 1,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'emp-2',
    organizationId: 'org-1',
    officeId: 'off-hsa',
    departmentId: 'dept-fa',
    employeeCode: 'LHSE-002',
    fullNameLo: '=CMD ວິໄລພອນ ແສງດາວ',
    fullNameEn: 'Vilaiphone Sengdao',
    email: '',
    phone: '',
    positionLo: 'ວິສະວະກອນພາກສະໜາມ',
    positionEn: 'Field Engineer',
    employmentType: 'PROBATION',
    reportingManagerId: null,
    hireDate: '2026-01-10',
    photoDataUrl: null,
    status: 'ACTIVE',
    version: 1,
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  },
];

test('calculateTenureYears computes deterministic tenure accurately', () => {
  assert.equal(calculateTenureYears('2021-01-15', '2026-01-15T00:00:00Z'), 5);
  assert.equal(calculateTenureYears('2026-01-10', '2026-07-10T00:00:00Z'), 0.5);
  assert.equal(calculateTenureYears('', '2026-07-10T00:00:00Z'), 0);
});

test('evaluateEmployeeProfileCompleteness detects complete vs incomplete HR profiles', () => {
  const full = evaluateEmployeeProfileCompleteness(EMPLOYEES[0]);
  assert.equal(full.isComplete, true);
  assert.equal(full.scorePercent, 100);
  assert.equal(full.missingFields.length, 0);

  const incomplete = evaluateEmployeeProfileCompleteness(EMPLOYEES[1]);
  assert.equal(incomplete.isComplete, false);
  assert.equal(incomplete.scorePercent, 20);
  assert.deepEqual(incomplete.missingFields, ['email', 'phone', 'photo', 'manager']);
});

test('computeEmployeeIntelligence aggregates headcount, tenure, Art. 57 eligibility, and data gaps', () => {
  const summary = computeEmployeeIntelligence(EMPLOYEES, OFFICES, DEPARTMENTS, 103, '2026-07-10T00:00:00Z');
  assert.equal(summary.totalEmployees, 2);
  assert.equal(summary.targetHeadcount, 103);
  assert.equal(summary.completeProfilesCount, 1);
  assert.equal(summary.needsUpdateCount, 1);
  assert.equal(summary.eligibleAnnualLeaveCount, 1);
  assert.equal(summary.dataQualityGaps.missingEmail, 1);
  assert.equal(summary.dataQualityGaps.missingPhoto, 1);
  assert.equal(summary.byDepartment[0].actual, 1);
  assert.equal(summary.byDepartment[0].gap, 24);
});

test('buildSafeAiWorkforceContext omits PII phone numbers and emails', () => {
  const summary = computeEmployeeIntelligence(EMPLOYEES, OFFICES, DEPARTMENTS, 103, '2026-07-10T00:00:00Z');
  const ctx = buildSafeAiWorkforceContext(summary, EMPLOYEES, OFFICES);
  const serialized = JSON.stringify(ctx);
  assert.equal(serialized.includes('somphone@lhse.la'), false);
  assert.equal(serialized.includes('+8562055551111'), false);
  assert.equal(ctx.totalEmployees, 2);
  assert.equal(ctx.topPositions.length, 2);
});

test('filterEmployeeDetails filters by readiness, office, type, and search, and CSV neutralizes formula injection', () => {
  const needsUpdate = filterEmployeeDetails(EMPLOYEES, { readiness: 'NEEDS_UPDATE' });
  assert.equal(needsUpdate.length, 1);
  assert.equal(needsUpdate[0].employeeCode, 'LHSE-002');

  const csv = buildEmployeeDetailsCsv(EMPLOYEES, OFFICES, DEPARTMENTS);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes("'=CMD ວິໄລພອນ ແສງດາວ"), true);
});
