import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  classifyEmployeeColumn,
  generateEmployeeImportTemplateBuffer,
  isIncompleteEmployeeName,
  isValidEmailAddress,
  mapOfficeLocation,
  mapOrganizationalUnit,
  normalizeLaoUnicode,
  parseCsvEmployeeBuffer,
  parseDerivedJsonBuffer,
  parseExcelWorkbookBuffer,
  parseExcelDateToIso,
} from './employeeImportEngine.ts';
import {
  canAccessEmployeeImportCenter,
  canCommitEmployeeImport,
  canMutateEmployeeImport,
  type HrmActorContext,
} from './hrmPolicy.ts';

function makeActor(overrides: Partial<HrmActorContext> = {}): HrmActorContext {
  return {
    id: 'user-1',
    email: 'hr.manager@lhse.la',
    roleCode: 'HR_MANAGER',
    organizationId: 'org-lhse',
    officeId: 'office-vte',
    departmentId: 'dept-adm-fin',
    mfaVerified: true,
    stepUpVerified: true,
    linkedEmployeeId: 'emp-1',
    ...overrides,
  };
}

test('3-tier privacy classification strictly blocks remaining RESTRICTED fields and classifies Admin-approved HR fields as CONFIDENTIAL_HR', () => {
  const restrictedHeaders = [
    'Base Salary',
    'ເງິນເດືອນ',
    'Bank Account No',
    'ເລກບັນຊີທະນາຄານ',
    'Tax ID',
    'ປະກັນສັງຄົມ',
    'Blood Group / Medical',
    'Biometric Fingerprint',
    'Salary / ລະຫັດພະນັກງານ', // Even mixed headers containing restricted keywords must fail closed
  ];

  for (const header of restrictedHeaders) {
    const result = classifyEmployeeColumn(header);
    assert.equal(result.classification, 'RESTRICTED', `Expected "${header}" to be classified as RESTRICTED`);
    assert.ok(result.blockedReason, `Expected blockedReason for "${header}"`);
  }

  // Admin-approved Lao HR organizational & demographic fields must be classified as CONFIDENTIAL_HR (encrypted)
  const adminApprovedCases: Array<[string, string]> = [
    ['ກຳມະບານ', 'tradeUnion'],
    ['Trade Union / ກຳມະບານ', 'tradeUnion'],
    ['ຊາວໜຸ່ມ', 'youthUnion'],
    ['Youth Union / ຊາວໜຸ່ມ', 'youthUnion'],
    ['ຊົນເຜົ່າ', 'ethnicity'],
    ['Ethnicity / ຊົນເຜົ່າ', 'ethnicity'],
    ['ພັກສຳຮອງ', 'partyReserve'],
    ['ພັກສໍາຮອງ', 'partyReserve'],
    ['Reserve Party / ພັກສຳຮອງ', 'partyReserve'],
    ['ພັກສົມບູນ', 'partyFull'],
    ['Full Party / ພັກສົມບູນ', 'partyFull'],
    ['ສາສະໜາ', 'religion'],
    ['Religion / ສາສະໜາ', 'religion'],
    ['ແມ່ຍິງ', 'womenUnion'],
    ['Women Union / ແມ່ຍິງ', 'womenUnion'],
    ['ວັນເດືອນປີເຂົ້າກຳມະບານ', 'tradeUnion'],
  ];

  for (const [header, expectedField] of adminApprovedCases) {
    const result = classifyEmployeeColumn(header);
    assert.equal(result.classification, 'CONFIDENTIAL_HR', `Expected "${header}" to be CONFIDENTIAL_HR`);
    assert.equal(result.canonicalField, expectedField, `Expected "${header}" -> ${expectedField}`);
  }

  assert.equal(classifyEmployeeColumn('Employee Code / ລະຫັດພະນັກງານ').classification, 'INTERNAL_DIRECTORY');
  assert.equal(classifyEmployeeColumn('Employee Code / ລະຫັດພະນັກງານ').canonicalField, 'employeeCode');
  assert.equal(classifyEmployeeColumn('Official Email / ອີເມວ').canonicalField, 'officialEmail');
  assert.equal(classifyEmployeeColumn('Office Location / ຫ້ອງການ').canonicalField, 'officeLocation');
  assert.equal(classifyEmployeeColumn('Hire Date / ວັນທີເລີ່ມວຽກ').canonicalField, 'hireDate');
  assert.equal(classifyEmployeeColumn('Date of Birth / ວັນເດືອນປີເກີດ (Confidential)').classification, 'CONFIDENTIAL_HR');
  assert.equal(classifyEmployeeColumn('Phone / ເບີໂທລະສັບ (Confidential)').classification, 'CONFIDENTIAL_HR');
});

test('Official LHSE organizational mapping preserves 5 official departments & Board leadership unit without creating a 6th department', () => {
  const board = mapOrganizationalUnit('ຄະນະອຳນວຍການ');
  assert.equal(board.isBoardOfDirectors, true);
  assert.equal(board.departmentCode, null);
  assert.equal(board.confidence, 'LEADERSHIP_UNIT');

  assert.equal(mapOrganizationalUnit('ພະແນກບໍລິຫານບັນຊີ-ການເງິນ').departmentCode, 'ADM-FIN');
  assert.equal(mapOrganizationalUnit('ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ').departmentCode, 'FLY-ASH');
  assert.equal(mapOrganizationalUnit('ພະແນກພັດທະນາ').departmentCode, 'DEV');
  assert.equal(mapOrganizationalUnit('ພະແນກທຸລະກິດແຜນການ').departmentCode, 'BIZ-PLAN');
  assert.equal(mapOrganizationalUnit('ຫ້ອງການກວດສອບພາຍໃນ').departmentCode, 'AUDIT');

  const unknown = mapOrganizationalUnit('ໜ່ວຍງານພິເສດຊົ່ວຄາວ');
  assert.equal(unknown.departmentCode, null);
  assert.equal(unknown.isBoardOfDirectors, false);
  assert.equal(unknown.confidence, 'UNMAPPED');

  assert.equal(mapOfficeLocation('ສຳນັກງານໃຫຍ່ ນະຄອນຫຼວງວຽງຈັນ').officeCode, 'VTE-HQ');
  assert.equal(mapOfficeLocation('ຫ້ອງການຫົງສາ').officeCode, 'HSA-OFFICE');
  assert.equal(mapOfficeLocation('ສາຂາໃໝ່').officeCode, null);
});

test('Unicode normalization, email validation, name completeness, and Buddhist/Excel date parsing', () => {
  assert.equal(normalizeLaoUnicode('  ທ່ານ\u200B  ສົມຊາຍ   ແສງມະນີ  '), 'ທ່ານ ສົມຊາຍ ແສງມະນີ');
  assert.equal(isValidEmailAddress('somchai.s@lhse.la'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isIncompleteEmployeeName('ທ. ສົມ', ''), true);
  assert.equal(isIncompleteEmployeeName('TBD', ''), true);
  assert.equal(isIncompleteEmployeeName('ທ່ານ ສົມຊາຍ ແສງມະນີ', ''), false);

  // Buddhist Era (2567 -> 2024) and DD/MM/YYYY
  assert.equal(parseExcelDateToIso('15/03/2567'), '2024-03-15');
  assert.equal(parseExcelDateToIso('2023-08-01'), '2023-08-01');
  // Excel serial date 45366 -> 2024-03-15
  assert.equal(parseExcelDateToIso(45366), '2024-03-15');
});

test('Multi-worksheet Excel (.xlsx) parser handles merged cells, multi-row headers, formulas, summary tabs, duplicates, conflicts, and restricted stripping', async () => {
  const wb = new ExcelJS.Workbook();

  // 1. Summary sheet — must be skipped automatically
  const summaryWs = wb.addWorksheet('ສະຫຼຸບລວມ');
  summaryWs.addRow(['ລວມພະນັກງານທັງໝົດ', 103]);

  // 2. Department sheet with merged title banner + 2-row header + formula + Admin-approved confidential & restricted columns
  const wsAdm = wb.addWorksheet('ພະແນກບໍລິຫານບັນຊີ-ການເງິນ');
  wsAdm.mergeCells('A1:P1');
  wsAdm.getCell('A1').value = 'ບັນຊີລາຍຊື່ພະນັກງານ LHSE';
  wsAdm.addRow([]); // blank row
  wsAdm.addRow([
    'ລະຫັດພະນັກງານ',
    'ຊື່ ແລະ ນາມສະກຸນ',
    'Full Name (English)',
    'ຕຳແໜ່ງ',
    'ຫ້ອງການ',
    'ອີເມວ',
    'ວັນທີເລີ່ມວຽກ',
    'ເບີໂທລະສັບ',
    'ເງິນເດືອນ',
    'ສາສະໜາ',
    'ຊົນເຜົ່າ',
    'ກຳມະບານ',
    'ຊາວໜຸ່ມ',
    'ແມ່ຍິງ',
    'ພັກສຳຮອງ',
    'ພັກສົມບູນ',
  ]);
  // Valid employee with cached formula result + hyperlink email + Admin-approved confidential fields + restricted salary
  const r4 = wsAdm.addRow([
    'LHSE-101',
    'ທ່ານ ສົມຊາຍ ແສງມະນີ',
    { formula: 'CONCATENATE("Somchai"," ","Sengmany")', result: 'Somchai Sengmany' },
    'ຫົວໜ້າຂະແໜງບັນຊີ',
    'ສຳນັກງານໃຫຍ່ ນະຄອນຫຼວງວຽງຈັນ',
    { text: 'somchai.s@lhse.la', hyperlink: 'mailto:somchai.s@lhse.la' },
    '01/02/2565',
    '020 5511 2233',
    12500000,
    'ພຸດ',
    'ລາວລຸ່ມ',
    'ສະມາຊິກ 2020',
    'ສະມາຊິກ 2018',
    'ບໍ່ກ່ຽວຂ້ອງ',
    '2021-06-01',
    '2022-06-01',
  ]);
  assert.ok(r4);
  // Missing email & missing employee code — must NOT fabricate!
  wsAdm.addRow([
    '',
    'ນາງ ຄຳພອນ ວົງສະຫວັດ',
    'Khamphone Vongsavath',
    'ພະນັກງານບໍລິຫານ',
    'VTE-HQ',
    '',
    '2023-05-10',
    '020 5599 0000',
    8000000,
    'ພຸດ',
    'ລາວລຸ່ມ',
    'ສະມາຊິກ 2023',
    'ສະມາຊິກ 2021',
    'ສະມາຊິກ 2023',
    '',
    '',
  ]);
  // Footer row — must be skipped
  wsAdm.addRow(['ລວມທັງໝົດ', '2 ຄົນ']);

  // 3. Second worksheet with Board of Directors, duplicate, conflict, and unknown unit
  const wsMixed = wb.addWorksheet('ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ');
  wsMixed.addRow([
    'Employee Code',
    'Full Name (Lao)',
    'Department',
    'Office',
    'Official Email',
    'Position',
    'Bank Account',
  ]);
  // Board of Directors member — leadership unit, requires HR confirmation of host dept without 6th dept
  wsMixed.addRow([
    'LHSE-001',
    'ທ່ານ ບຸນມີ ພົມມະວົງ',
    'ຄະນະອຳນວຍການ',
    'VTE-HQ',
    'bounmy.p@lhse.la',
    'ຜູ້ອຳນວຍການ',
    '010-12-00-999999',
  ]);
  // Exact cross-sheet duplicate of LHSE-101 (same code, email, dept)
  wsMixed.addRow([
    'LHSE-101',
    'ທ່ານ ສົມຊາຍ ແສງມະນີ',
    'ADM-FIN',
    'VTE-HQ',
    'somchai.s@lhse.la',
    'ຫົວໜ້າຂະແໜງບັນຊີ',
    '010-12-00-111111',
  ]);
  // Cross-sheet conflict (same code LHSE-101 with DIFFERENT email & dept)
  wsMixed.addRow([
    'LHSE-101',
    'ທ່ານ ສົມຊາຍ ແສງມະນີ',
    'FLY-ASH',
    'HSA-OFFICE',
    'other.somchai@lhse.la',
    'ວິຊາການ',
    '',
  ]);
  // Unrecognized department -> PENDING_HR_REVIEW
  wsMixed.addRow([
    'LHSE-205',
    'ທ່ານ ວິໄລພອນ ແກ້ວມະນີ',
    'ໜ່ວຍງານພິເສດໃໝ່',
    'HSA-OFFICE',
    'vilaiphone.k@lhse.la',
    'ພະນັກງານໂຄງການ',
    '',
  ]);

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const parsed = await parseExcelWorkbookBuffer(buffer, { expectedHeadcount: 103 });

  // Verify summary sheet skipped
  const summaryStat = parsed.report.worksheets.find((w) => w.worksheetName === 'ສະຫຼຸບລວມ');
  assert.equal(summaryStat?.isSummarySheet, true);
  assert.equal(summaryStat?.extractedRecords, 0);

  // Verify restricted financial columns were detected and blocked, while Admin-approved fields are NOT blocked
  assert.ok(parsed.report.restrictedColumnsBlocked.includes('ເງິນເດືອນ'));
  assert.ok(parsed.report.restrictedColumnsBlocked.includes('Bank Account'));
  assert.equal(parsed.report.restrictedColumnsBlocked.includes('ສາສະໜາ'), false);
  assert.equal(parsed.report.restrictedColumnsBlocked.includes('ກຳມະບານ'), false);

  // Verify ZERO restricted financial data leaked into any staged row object
  const serializedRows = JSON.stringify(parsed.rows);
  assert.equal(serializedRows.includes('12500000'), false);
  assert.equal(serializedRows.includes('010-12-00-999999'), false);

  // Verify valid employee parsed formula + hyperlink + Buddhist date + confidential HR fields separated cleanly
  const somchai = parsed.rows.find((r) => r.employeeCode === 'LHSE-101' && r.rowStatus === 'READY');
  assert.ok(somchai, 'Expected READY row for LHSE-101');
  assert.equal(somchai.fullNameEn, 'Somchai Sengmany');
  assert.equal(somchai.officialEmail, 'somchai.s@lhse.la');
  assert.equal(somchai.hireDate, '2022-02-01');
  assert.equal(somchai.mappedDepartmentCode, 'ADM-FIN');
  assert.equal(somchai.mappedOfficeCode, 'VTE-HQ');
  assert.equal(somchai.confidentialHr.phone, '020 5511 2233');
  assert.equal(somchai.confidentialHr.religion, 'ພຸດ');
  assert.equal(somchai.confidentialHr.ethnicity, 'ລາວລຸ່ມ');
  assert.equal(somchai.confidentialHr.tradeUnion, 'ສະມາຊິກ 2020');
  assert.equal(somchai.confidentialHr.youthUnion, 'ສະມາຊິກ 2018');
  assert.equal(somchai.confidentialHr.womenUnion, 'ບໍ່ກ່ຽວຂ້ອງ');
  assert.equal(somchai.confidentialHr.partyReserve, '2021-06-01');
  assert.equal(somchai.confidentialHr.partyFull, '2022-06-01');

  // Verify missing email & employee code were NEVER fabricated
  const khamphone = parsed.rows.find((r) => r.fullNameLo === 'ນາງ ຄຳພອນ ວົງສະຫວັດ');
  assert.ok(khamphone);
  assert.equal(khamphone.rowStatus, 'INCOMPLETE');
  assert.equal(khamphone.officialEmail, '');
  assert.equal(khamphone.employeeCode, '');
  assert.ok(khamphone.issues.some((i) => i.code === 'MISSING_EMAIL'));
  assert.ok(khamphone.issues.some((i) => i.code === 'MISSING_EMPLOYEE_CODE'));

  // Verify Board of Directors leadership unit flagged without creating a 6th department
  const md = parsed.rows.find((r) => r.employeeCode === 'LHSE-001');
  assert.ok(md);
  assert.equal(md.isBoardOfDirectors, true);
  assert.equal(md.mappedDepartmentCode, '');
  assert.equal(md.rowStatus, 'PENDING_HR_REVIEW');

  // Verify duplicate and conflict detected accurately
  assert.equal(parsed.report.duplicateRecords, 1);
  assert.equal(parsed.report.conflictRecords, 1);

  // Verify unrecognized department marked PENDING_HR_REVIEW
  const unmapped = parsed.rows.find((r) => r.employeeCode === 'LHSE-205');
  assert.ok(unmapped);
  assert.equal(unmapped.rowStatus, 'PENDING_HR_REVIEW');
  assert.equal(unmapped.mappedDepartmentCode, '');

  // Verify dynamic headcount delta vs 103
  assert.equal(parsed.report.expectedHeadcount, 103);
  assert.equal(parsed.report.actualUniqueEmployees, 5); // 6 extracted - 1 exact duplicate
  assert.equal(parsed.report.headcountDelta, 5 - 103);
});

test('CSV and derived JSON parsers enforce identical privacy guardrails and reconciliation rules', () => {
  const csv = [
    'Employee Code,Full Name (Lao),Department,Office,Official Email,Salary,Religion,Ethnicity,Trade Union,Youth Union,Women Union,Reserve Party,Full Party',
    'LHSE-301,ທ່ານ ພອນໄຊ ສີສະຫວາດ,DEV,VTE-HQ,phonsai@lhse.la,9500000,Buddhist,Lao Loum,Member 2020,Member 2018,N/A,2021-05-01,2022-05-01',
    'LHSE-302,ທ. ນ້ອຍ,AUDIT,VTE-HQ,bad-email,7000000,Buddhist,Lao Loum,Member 2021,Member 2019,Member 2020,,',
  ].join('\n');

  const csvRes = parseCsvEmployeeBuffer(Buffer.from(csv, 'utf8'));
  assert.equal(csvRes.rows.length, 2);
  assert.equal(csvRes.report.validReadyRecords, 1);
  assert.equal(csvRes.report.invalidEmailRecords, 1);
  assert.deepEqual(csvRes.report.restrictedColumnsBlocked.sort(), ['Salary']);
  assert.equal(JSON.stringify(csvRes.rows).includes('9500000'), false);
  assert.equal(csvRes.rows[0].confidentialHr.religion, 'Buddhist');
  assert.equal(csvRes.rows[0].confidentialHr.ethnicity, 'Lao Loum');
  assert.equal(csvRes.rows[0].confidentialHr.tradeUnion, 'Member 2020');
  assert.equal(csvRes.rows[0].confidentialHr.youthUnion, 'Member 2018');
  assert.equal(csvRes.rows[0].confidentialHr.partyReserve, '2021-05-01');
  assert.equal(csvRes.rows[0].confidentialHr.partyFull, '2022-05-01');

  const derivedJson = JSON.stringify({
    employees: [
      {
        employeeCode: 'LHSE-401',
        fullNameLo: 'ນາງ ມະນີວັນ ໄຊຍະວົງ',
        department: 'BIZ-PLAN',
        office: 'VTE-HQ',
        officialEmail: 'manivanh@lhse.la',
        bankAccount: 'BCEL-999-888',
        medical: 'Type O',
        'ແມ່ຍິງ': 'ສະມາຊິກແມ່ຍິງ 2022',
        'ຊົນເຜົ່າ': 'ລາວລຸ່ມ',
      },
    ],
  });
  const jsonRes = parseDerivedJsonBuffer(Buffer.from(derivedJson, 'utf8'));
  assert.equal(jsonRes.report.validReadyRecords, 1);
  assert.deepEqual(jsonRes.report.restrictedColumnsBlocked.sort(), ['bankAccount', 'medical']);
  assert.equal(JSON.stringify(jsonRes.rows).includes('BCEL-999-888'), false);
  assert.equal(jsonRes.rows[0].confidentialHr.womenUnion, 'ສະມາຊິກແມ່ຍິງ 2022');
  assert.equal(jsonRes.rows[0].confidentialHr.ethnicity, 'ລາວລຸ່ມ');
});

test('Generated bilingual Excel import template contains zero RESTRICTED columns, includes the 7 Admin-approved fields, and maps all headers cleanly', async () => {
  const buf = await generateEmployeeImportTemplateBuffer();
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(buf as any);
  const sheet = wb.getWorksheet('Employee_Master_Import');
  assert.ok(sheet, 'Template worksheet must exist');

  const headerRow = sheet.getRow(1);
  const mappedFields = new Set<string>();
  for (let c = 1; c <= sheet.columnCount; c++) {
    const label = String(headerRow.getCell(c).value ?? '');
    const cls = classifyEmployeeColumn(label);
    assert.notEqual(cls.classification, 'RESTRICTED', `Template header "${label}" must never be RESTRICTED`);
    assert.notEqual(cls.classification, 'IGNORED', `Template header "${label}" must be recognized by parser`);
    if (cls.canonicalField) mappedFields.add(cls.canonicalField);
  }
  for (const required of ['tradeUnion', 'youthUnion', 'ethnicity', 'partyReserve', 'partyFull', 'religion', 'womenUnion']) {
    assert.ok(mappedFields.has(required), `Template must include Admin-approved column "${required}"`);
  }
});

test('Employee Import Center RBAC, SoD, Privacy Isolation, and Step-Up MFA enforcement', () => {
  // IT Admin (`SUPER_ADMIN`) strictly blocked from confidential HR staging data
  const itAdmin = makeActor({ roleCode: 'SUPER_ADMIN' });
  assert.equal(canAccessEmployeeImportCenter(itAdmin).allowed, false);
  assert.equal(canMutateEmployeeImport(itAdmin).allowed, false);
  assert.equal(canCommitEmployeeImport(itAdmin).allowed, false);

  // Internal Auditor: READ-ONLY (SOD-03)
  const auditor = makeActor({ roleCode: 'INTERNAL_AUDITOR' });
  assert.equal(canAccessEmployeeImportCenter(auditor).allowed, true);
  assert.equal(canMutateEmployeeImport(auditor).allowed, false);
  assert.equal(canMutateEmployeeImport(auditor).code, 'DENY_SOD_AUDITOR_READ_ONLY');
  assert.equal(canCommitEmployeeImport(auditor).allowed, false);

  // Regular Employee and Dept Manager denied
  assert.equal(canAccessEmployeeImportCenter(makeActor({ roleCode: 'EMPLOYEE' })).allowed, false);
  assert.equal(canAccessEmployeeImportCenter(makeActor({ roleCode: 'DEPT_MANAGER' })).allowed, false);

  // HR Officer / HR Manager / Executive MD: allowed to read & stage, commit requires Step-Up MFA
  const hrNoStepUp = makeActor({ roleCode: 'HR_OFFICER', stepUpVerified: false });
  assert.equal(canAccessEmployeeImportCenter(hrNoStepUp).allowed, true);
  assert.equal(canMutateEmployeeImport(hrNoStepUp).allowed, true);
  assert.equal(canCommitEmployeeImport(hrNoStepUp).allowed, false);
  assert.equal(canCommitEmployeeImport(hrNoStepUp).code, 'DENY_STEP_UP_MFA_REQUIRED');

  const hrWithStepUp = makeActor({ roleCode: 'HR_MANAGER', mfaVerified: true, stepUpVerified: true });
  assert.equal(canCommitEmployeeImport(hrWithStepUp).allowed, true);
});
