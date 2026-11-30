import {
  ApprovalActionRecord,
  AuditChainVerificationResult,
  AuditLogRecord,
  DashboardPayload,
  DepartmentRecord,
  EmployeeAssignmentRecord,
  EmployeeRecord,
  OfficeRecord,
  OrganizationRecord,
  UserAccountRecord,
  WorkflowRequestRecord,
} from './types';
import {
  validateLakAmount,
  validateServerWorkflowAction,
  validateTransferInput,
} from './domainLogic';
import { RoleCode } from '../phase0/policyEngine';
import { WorkflowAction } from '../phase0/workflowEngine';

/**
 * ISOLATED DEMO PREVIEW STORE (IN-MEMORY ONLY — NEVER PERSISTED TO LOCALSTORAGE OR PRODUCTION DB).
 * Clearly labeled in the UI as isolated demo preview data per LHSE Master Requirements.
 */
const ORG_ID = '00000000-0000-4000-8000-000000000001';
const OFF_VTE = '00000000-0000-4000-8000-000000000101';
const OFF_HSA = '00000000-0000-4000-8000-000000000102';
const DEPT_ADM = '00000000-0000-4000-8000-000000000201';
const DEPT_BIZ = '00000000-0000-4000-8000-000000000202';
const DEPT_FLY = '00000000-0000-4000-8000-000000000203';
const DEPT_DEV = '00000000-0000-4000-8000-000000000204';
const DEPT_AUD = '00000000-0000-4000-8000-000000000205';
const USER_DEMO_MD = '00000000-0000-4000-8000-000000000301';
const USER_DEMO_HR = '00000000-0000-4000-8000-000000000302';
const USER_DEMO_FA = '00000000-0000-4000-8000-000000000303';
const USER_DEMO_AUD = '00000000-0000-4000-8000-000000000304';

const nowIso = () => new Date().toISOString();
const makeId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `demo-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

interface DemoDatabaseState {
  organization: OrganizationRecord;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  employees: EmployeeRecord[];
  assignments: EmployeeAssignmentRecord[];
  workflows: WorkflowRequestRecord[];
  approvalActions: ApprovalActionRecord[];
  users: UserAccountRecord[];
  audits: AuditLogRecord[];
}

function createInitialDemoState(): DemoDatabaseState {
  const created = '2026-11-29T08:00:00.000Z';
  const emp1 = '00000000-0000-4000-8000-000000000401';
  const emp2 = '00000000-0000-4000-8000-000000000402';
  const emp3 = '00000000-0000-4000-8000-000000000403';
  const emp4 = '00000000-0000-4000-8000-000000000404';
  const emp5 = '00000000-0000-4000-8000-000000000405';
  const emp6 = '00000000-0000-4000-8000-000000000406';

  return {
    organization: {
      id: ORG_ID,
      code: 'LHSE',
      nameLo: 'ບໍລິສັດ LHSE Enterprise',
      nameEn: 'LHSE Enterprise',
      defaultLanguage: 'lo',
      secondaryLanguage: 'en',
      timezone: 'Asia/Vientiane',
      currency: 'LAK',
      targetHeadcount: 103,
      taxConfigJson: {
        vatRatePercent: 10,
        ssoEmployeePercent: 5.5,
        ssoEmployerPercent: 6,
        payrollCutoffDay: 25,
        dateFormat: 'DD/MM/YYYY',
        workingHoursPerDay: 8,
        pitBracketsLak: [
          { upToLak: 1300000, ratePercent: 0 },
          { upToLak: 5000000, ratePercent: 5 },
          { upToLak: 15000000, ratePercent: 10 },
          { upToLak: 25000000, ratePercent: 15 },
          { upToLak: 65000000, ratePercent: 20 },
          { upToLak: null, ratePercent: 25 },
        ],
      },
      status: 'ACTIVE',
      version: 1,
      updatedAt: created,
    },
    offices: [
      {
        id: OFF_VTE,
        organizationId: ORG_ID,
        code: 'VTE-HQ',
        nameLo: 'ສຳນັກງານໃຫຍ່ ນະຄອນຫຼວງວຽງຈັນ',
        nameEn: 'Vientiane Head Office',
        provinceLo: 'ນະຄອນຫຼວງວຽງຈັນ',
        provinceEn: 'Vientiane Capital',
        addressLo: 'ນະຄອນຫຼວງວຽງຈັນ, ສປປ ລາວ',
        addressEn: 'Vientiane Capital, Lao PDR',
        roleSummaryLo: 'ສູນກາງບໍລິຫານ, ການເງິນ, ແຜນການ, ພັດທະນາ ແລະ ກວດສອບພາຍໃນ',
        roleSummaryEn: 'Executive, Finance, Planning, Development, and Internal Audit headquarters',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: OFF_HSA,
        organizationId: ORG_ID,
        code: 'HSA-OFFICE',
        nameLo: 'ຫ້ອງການທຸລະກິດຂີ້ເທົ່າລອຍ ຫົງສາ',
        nameEn: 'Hongsa Fly Ash Office',
        provinceLo: 'ແຂວງໄຊຍະບູລີ',
        provinceEn: 'Xayaboury Province',
        addressLo: 'ເມືອງຫົງສາ, ແຂວງໄຊຍະບູລີ, ສປປ ລາວ',
        addressEn: 'Hongsa District, Xayaboury Province, Lao PDR',
        roleSummaryLo: 'ສູນປະຕິບັດການຂີ້ເທົ່າລອຍ, ຕາຊັ່ງນ້ຳໜັກ, ຄັງສິນຄ້າ ແລະ ZKTeco LAN',
        roleSummaryEn: 'Fly Ash operations, weighbridge dispatch, site inventory, and LAN attendance terminal site',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    departments: [
      {
        id: DEPT_ADM,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        code: 'ADM-FIN',
        nameLo: 'ພະແນກບໍລິຫານບັນຊີການເງິນ',
        nameEn: 'Administration, Accounting & Finance',
        focusLo: 'ບໍລິຫານທົ່ວໄປ, HR/ເງິນເດືອນ, ບັນຊີຄູ່, ງົບປະມານ ແລະ ການເງິນ',
        focusEn: 'General administration, HR/Payroll, double-entry accounting, budgeting, and finance',
        headcountTarget: 24,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: DEPT_BIZ,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        code: 'BIZ-PLAN',
        nameLo: 'ພະແນກທຸລະກິດແຜນການ',
        nameEn: 'Business & Planning',
        focusLo: 'ແຜນທຸລະກິດປະຈຳປີ, ລູກຄ້າ, ການຂາຍ, ຈັດຊື້ ແລະ ການຕິດຕາມໂຄງການ',
        focusEn: 'Annual business planning, CRM/sales, procurement coordination, and performance tracking',
        headcountTarget: 18,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: DEPT_FLY,
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        code: 'FLY-ASH',
        nameLo: 'ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ',
        nameEn: 'Fly Ash Business',
        focusLo: 'ຮັບ-ຈ່າຍຂີ້ເທົ່າລອຍ, ຕາຊັ່ງນ້ຳໜັກ, ຄຸນນະພາບ, ການຂົນສົ່ງ ແລະ ຄວາມປອດໄພໜ້າງານ',
        focusEn: 'Fly ash receiving, weighbridge, quality grading, dispatch, and site safety',
        headcountTarget: 38,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: DEPT_DEV,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        code: 'DEV',
        nameLo: 'ພະແນກພັດທະນາ',
        nameEn: 'Development',
        focusLo: 'ພັດທະນາໂຄງການໃໝ່, ວິສະວະກຳ, ລະບົບ IT ແລະ ນະວັດຕະກຳອົງກອນ',
        focusEn: 'Project development, engineering delivery, IT systems, and modernization',
        headcountTarget: 15,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: DEPT_AUD,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        code: 'AUDIT',
        nameLo: 'ຫ້ອງການກວດສອບພາຍໃນ',
        nameEn: 'Internal Audit Office',
        focusLo: 'ກວດສອບພາຍໃນຢ່າງເປັນອິດສະຫຼະ (Read-Only ຕໍ່ຂໍ້ມູນທຸລະກິດ), ປະເມີນຄວາມສ່ຽງ ແລະ CAPA',
        focusEn: 'Independent internal audit (read-only on business records), risk assessments, and CAPA',
        headcountTarget: 8,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    employees: [
      {
        id: emp1,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        employeeCode: 'LHSE-001',
        fullNameLo: 'ທ່ານ ສົມພອນ ວົງສະຫວັດ (ຕົວຢ່າງ)',
        fullNameEn: 'Somphone Vongsavath (Sample)',
        email: 'somphone.sample@lhse.demo',
        phone: '+856 20 5510 0101',
        positionLo: 'ຜູ້ຈັດການຝ່າຍບໍລິຫານ ແລະ ການເງິນ',
        positionEn: 'Administration & Finance Manager',
        employmentType: 'FULL_TIME',
        reportingManagerId: null,
        hireDate: '2021-03-01',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: emp2,
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        employeeCode: 'LHSE-014',
        fullNameLo: 'ທ່ານ ບຸນມີ ໄຊຍະວົງ (ຕົວຢ່າງ)',
        fullNameEn: 'Bounmy Xayavong (Sample)',
        email: 'bounmy.sample@lhse.demo',
        phone: '+856 20 5510 0214',
        positionLo: 'ຫົວໜ້າໜ້າງານຂີ້ເທົ່າລອຍ ຫົງສາ',
        positionEn: 'Hongsa Fly Ash Site Supervisor',
        employmentType: 'FULL_TIME',
        reportingManagerId: emp1,
        hireDate: '2022-06-15',
        status: 'ACTIVE',
        version: 2,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: emp3,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_BIZ,
        employeeCode: 'LHSE-027',
        fullNameLo: 'ນາງ ແກ້ວຕາ ສີສຸວັນ (ຕົວຢ່າງ)',
        fullNameEn: 'Keota Sisouvanh (Sample)',
        email: 'keota.sample@lhse.demo',
        phone: '+856 20 5510 0327',
        positionLo: 'ຫົວໜ້າພະແນກທຸລະກິດແຜນການ',
        positionEn: 'Head of Business & Planning',
        employmentType: 'FULL_TIME',
        reportingManagerId: emp1,
        hireDate: '2021-11-01',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: emp4,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_DEV,
        employeeCode: 'LHSE-042',
        fullNameLo: 'ທ່ານ ອານຸສອນ ພົມມະຈັນ (ຕົວຢ່າງ)',
        fullNameEn: 'Anousone Phommachanh (Sample)',
        email: 'anousone.sample@lhse.demo',
        phone: '+856 20 5510 0442',
        positionLo: 'ວິສະວະກອນລະບົບອາວຸໂສ',
        positionEn: 'Senior Systems Engineer',
        employmentType: 'FULL_TIME',
        reportingManagerId: emp3,
        hireDate: '2023-01-10',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: emp5,
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_AUD,
        employeeCode: 'LHSE-058',
        fullNameLo: 'ນາງ ວິໄລພອນ ຈັນທະວົງ (ຕົວຢ່າງ)',
        fullNameEn: 'Vilaiphone Chanthavong (Sample)',
        email: 'vilaiphone.sample@lhse.demo',
        phone: '+856 20 5510 0558',
        positionLo: 'ຫົວໜ້າກວດສອບພາຍໃນ',
        positionEn: 'Lead Internal Auditor',
        employmentType: 'FULL_TIME',
        reportingManagerId: null,
        hireDate: '2022-02-01',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: emp6,
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_ADM,
        employeeCode: 'LHSE-063',
        fullNameLo: 'ນາງ ຄຳຫຼ້າ ແສງດາລາ (ຕົວຢ່າງ)',
        fullNameEn: 'Khamla Sengdala (Sample)',
        email: 'khamla.sample@lhse.demo',
        phone: '+856 20 5510 0663',
        positionLo: 'ພະນັກງານບໍລິຫານປະຈຳສາຂາຫົງສາ',
        positionEn: 'Hongsa Site Administration Officer',
        employmentType: 'FULL_TIME',
        reportingManagerId: emp1,
        hireDate: '2024-04-01',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    assignments: [
      {
        id: makeId(),
        organizationId: ORG_ID,
        employeeId: emp2,
        officeId: OFF_VTE,
        departmentId: DEPT_BIZ,
        positionLo: 'ວິຊາການປະສານງານທຸລະກິດ',
        positionEn: 'Business Coordination Officer',
        reportingManagerId: emp3,
        changeType: 'HIRE',
        effectiveDate: '2022-06-15',
        endDate: '2024-08-31',
        reason: 'Initial appointment at Vientiane Head Office',
        isCurrent: false,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        employeeId: emp2,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        positionLo: 'ຫົວໜ້າໜ້າງານຂີ້ເທົ່າລອຍ ຫົງສາ',
        positionEn: 'Hongsa Fly Ash Site Supervisor',
        reportingManagerId: emp1,
        changeType: 'OFFICE_TRANSFER',
        effectiveDate: '2024-09-01',
        endDate: null,
        reason: 'Promoted and transferred to Hongsa Fly Ash Office operations',
        isCurrent: true,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        employeeId: emp1,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        positionLo: 'ຜູ້ຈັດການຝ່າຍບໍລິຫານ ແລະ ການເງິນ',
        positionEn: 'Administration & Finance Manager',
        reportingManagerId: null,
        changeType: 'HIRE',
        effectiveDate: '2021-03-01',
        endDate: null,
        reason: 'Initial executive appointment',
        isCurrent: true,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        employeeId: emp6,
        officeId: OFF_HSA,
        departmentId: DEPT_ADM,
        positionLo: 'ພະນັກງານບໍລິຫານປະຈຳສາຂາຫົງສາ',
        positionEn: 'Hongsa Site Administration Officer',
        reportingManagerId: emp1,
        changeType: 'HIRE',
        effectiveDate: '2024-04-01',
        endDate: null,
        reason: 'ADM-FIN staff stationed at Hongsa Fly Ash Office (cross-office entity model)',
        isCurrent: true,
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
      },
    ],
    workflows: [
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        requestCode: 'WF-2026-0001',
        moduleCode: 'PROCUREMENT_PR',
        titleLo: 'ຂໍອະນຸມັດຈັດຊື້ອາໄຫຼ່ບຳລຸງຮັກສາຕາຊັ່ງນ້ຳໜັກ ຫົງສາ',
        titleEn: 'Weighbridge Calibration & Spare Parts Request (Hongsa)',
        description: 'Routine load-cell calibration and sensor replacement for Hongsa weighbridge lane 1.',
        amountLak: '18500000.00',
        requesterUserId: USER_DEMO_FA,
        requesterName: 'Bounmy Xayavong (Sample)',
        currentApproverRole: 'EXECUTIVE_MD',
        lastActionReason: null,
        status: 'UNDER_REVIEW',
        version: 2,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        requestCode: 'WF-2026-0002',
        moduleCode: 'EMPLOYEE_TRANSFER',
        titleLo: 'ຂໍອະນຸມັດຍ້າຍພະນັກງານບັນຊີປະຈຳໜ້າງານ ຫົງສາ ໄຕມາດ 4',
        titleEn: 'Q4 Site Accountant Rotation to Hongsa Office',
        description: 'Temporary 6-month rotation from VTE-HQ to HSA-OFFICE under ADM-FIN department.',
        amountLak: null,
        requesterUserId: USER_DEMO_HR,
        requesterName: 'HR Officer (Sample)',
        currentApproverRole: 'EXECUTIVE_MD',
        lastActionReason: null,
        status: 'SUBMITTED',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_DEV,
        requestCode: 'WF-2026-0003',
        moduleCode: 'EXPENSE_CLAIM',
        titleLo: 'ຂໍເບີກຈ່າຍຄ່າເດີນທາງກວດສອບລະບົບ ZKTeco K50 (LHSE-FSCAN.008)',
        titleEn: 'Field Deployment Travel Claim — ZKTeco K50 LAN Audit',
        description: 'Vientiane to Hongsa round-trip inspection for LAN attendance synchronization.',
        amountLak: '4200000.00',
        requesterUserId: USER_DEMO_MD,
        requesterName: 'Demo Executive (Self-Request SoD Test)',
        currentApproverRole: 'FINANCE_MANAGER',
        lastActionReason: null,
        status: 'UNDER_REVIEW',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    approvalActions: [],
    users: [
      {
        id: USER_DEMO_MD,
        uid: 'demo-uid-md',
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        email: 'executive.preview@lhse.demo',
        displayName: 'Executive Preview (Demo)',
        roleCode: 'EXECUTIVE_MD',
        mfaVerified: true,
        status: 'ACTIVE',
        lastLoginAt: created,
        version: 1,
      },
      {
        id: USER_DEMO_HR,
        uid: 'demo-uid-hr',
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        email: 'hr.preview@lhse.demo',
        displayName: 'HR Manager (Demo)',
        roleCode: 'HR_MANAGER',
        mfaVerified: true,
        status: 'ACTIVE',
        lastLoginAt: created,
        version: 1,
      },
      {
        id: USER_DEMO_FA,
        uid: 'demo-uid-fa',
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        email: 'flyash.preview@lhse.demo',
        displayName: 'Hongsa Supervisor (Demo)',
        roleCode: 'FLY_ASH_SUPERVISOR',
        mfaVerified: true,
        status: 'ACTIVE',
        lastLoginAt: created,
        version: 1,
      },
      {
        id: USER_DEMO_AUD,
        uid: 'demo-uid-aud',
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_AUD,
        email: 'audit.preview@lhse.demo',
        displayName: 'Internal Auditor (Demo)',
        roleCode: 'INTERNAL_AUDITOR',
        mfaVerified: true,
        status: 'ACTIVE',
        lastLoginAt: created,
        version: 1,
      },
    ],
    audits: [
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        actorUserId: USER_DEMO_MD,
        actorEmail: 'executive.preview@lhse.demo',
        actorRole: 'EXECUTIVE_MD',
        module: 'SYSTEM',
        action: 'PHASE1_FOUNDATION_INITIALIZED',
        entityType: 'organizations',
        entityId: ORG_ID,
        summaryLo: 'ເລີ່ມຕົ້ນລະບົບ LHSE Smart E-Office ໄລຍະ 1 (ໂໝດຕົວຢ່າງແຍກຈາກຖານຂໍ້ມູນຈິງ)',
        summaryEn: 'Initialized LHSE Smart E-Office Phase 1 (Isolated Demo Preview Mode)',
        status: 'RECORDED',
        createdAt: created,
      },
    ],
  };
}

let state: DemoDatabaseState = createInitialDemoState();

export function getDemoCurrentUser(): UserAccountRecord {
  return state.users[0];
}

function appendAudit(params: {
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  summaryLo: string;
  summaryEn: string;
  officeId?: string | null;
  departmentId?: string | null;
}) {
  const actor = getDemoCurrentUser();
  state.audits.unshift({
    id: makeId(),
    organizationId: ORG_ID,
    officeId: params.officeId ?? null,
    departmentId: params.departmentId ?? null,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: params.module,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    summaryLo: params.summaryLo,
    summaryEn: params.summaryEn,
    status: 'RECORDED',
    createdAt: nowIso(),
  });
}

export const demoStore = {
  getDashboard(): DashboardPayload {
    return {
      organization: { ...state.organization },
      offices: [...state.offices],
      departments: [...state.departments],
      employees: [...state.employees],
      workflows: [...state.workflows],
      recentAudits: state.audits.slice(0, 12),
      usersCount: state.users.length,
    };
  },
  listOffices: () => [...state.offices],
  createOffice(data: Omit<OfficeRecord, 'id' | 'organizationId' | 'status' | 'version' | 'createdAt' | 'updatedAt'>) {
    const code = data.code.toUpperCase();
    if (state.offices.some((o) => o.code === code)) {
      throw new Error(`Office code ${code} already exists.`);
    }
    const created: OfficeRecord = {
      ...data,
      code,
      id: makeId(),
      organizationId: ORG_ID,
      status: 'ACTIVE',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.offices = [...state.offices, created];
    appendAudit({
      module: 'ORGANIZATION',
      action: 'OFFICE_CREATE',
      entityType: 'offices',
      entityId: created.id,
      officeId: created.id,
      summaryLo: `ສ້າງຫ້ອງການໃໝ່ ${created.code} (${created.nameLo})`,
      summaryEn: `Created office ${created.code} (${created.nameEn})`,
    });
    return created;
  },
  deleteOffice(id: string) {
    if (state.employees.some((e) => e.officeId === id)) {
      throw new Error('Cannot delete an office with active employee assignments. Transfer employees first.');
    }
    const target = state.offices.find((o) => o.id === id);
    if (!target) throw new Error('Office not found');
    state.offices = state.offices.filter((o) => o.id !== id);
    appendAudit({
      module: 'ORGANIZATION',
      action: 'OFFICE_DELETE',
      entityType: 'offices',
      entityId: target.id,
      summaryLo: `ລຶບຫ້ອງການ ${target.code}`,
      summaryEn: `Deleted office ${target.code}`,
    });
  },
  listDepartments: () => [...state.departments],
  createDepartment(data: {
    code: string;
    nameLo: string;
    nameEn: string;
    focusLo: string;
    focusEn: string;
    headcountTarget: number;
    officeId?: string | null;
  }) {
    const code = data.code.toUpperCase();
    if (state.departments.some((d) => d.code === code)) {
      throw new Error(`Department code ${code} already exists.`);
    }
    const created: DepartmentRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      officeId: data.officeId ?? null,
      code,
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      focusLo: data.focusLo,
      focusEn: data.focusEn,
      headcountTarget: data.headcountTarget,
      status: 'ACTIVE',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.departments = [...state.departments, created];
    appendAudit({
      module: 'ORGANIZATION',
      action: 'DEPARTMENT_CREATE',
      entityType: 'departments',
      entityId: created.id,
      departmentId: created.id,
      summaryLo: `ສ້າງພະແນກໃໝ່ ${created.code} (${created.nameLo})`,
      summaryEn: `Created department ${created.code} (${created.nameEn})`,
    });
    return created;
  },
  deleteDepartment(id: string) {
    if (state.employees.some((e) => e.departmentId === id)) {
      throw new Error('Cannot delete a department with assigned employees. Reassign employees first.');
    }
    const target = state.departments.find((d) => d.id === id);
    if (!target) throw new Error('Department not found');
    state.departments = state.departments.filter((d) => d.id !== id);
    appendAudit({
      module: 'ORGANIZATION',
      action: 'DEPARTMENT_DELETE',
      entityType: 'departments',
      entityId: target.id,
      summaryLo: `ລຶບພະແນກ ${target.code}`,
      summaryEn: `Deleted department ${target.code}`,
    });
  },
  listEmployees: () => [...state.employees],
  getAssignments: (employeeId: string) =>
    state.assignments
      .filter((a) => a.employeeId === employeeId)
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)),
  createEmployee(data: Omit<EmployeeRecord, 'id' | 'organizationId' | 'status' | 'version' | 'createdAt' | 'updatedAt'>) {
    const code = data.employeeCode.toUpperCase();
    if (state.employees.some((e) => e.employeeCode === code)) {
      throw new Error(`Employee code ${code} already exists.`);
    }
    const created: EmployeeRecord = {
      ...data,
      employeeCode: code,
      id: makeId(),
      organizationId: ORG_ID,
      status: 'ACTIVE',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.employees = [created, ...state.employees];
    state.assignments.unshift({
      id: makeId(),
      organizationId: ORG_ID,
      employeeId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      positionLo: created.positionLo,
      positionEn: created.positionEn,
      reportingManagerId: created.reportingManagerId,
      changeType: 'HIRE',
      effectiveDate: created.hireDate,
      endDate: null,
      reason: 'Initial appointment / ບັນຈຸເຂົ້າເຮັດວຽກ',
      isCurrent: true,
      status: 'ACTIVE',
      version: 1,
      createdAt: nowIso(),
    });
    appendAudit({
      module: 'HR',
      action: 'EMPLOYEE_CREATE',
      entityType: 'employees',
      entityId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      summaryLo: `ເພີ່ມພະນັກງານໃໝ່ ${created.employeeCode} — ${created.fullNameLo}`,
      summaryEn: `Created employee ${created.employeeCode} — ${created.fullNameEn}`,
    });
    return created;
  },
  transferEmployee(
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
  ) {
    const current = state.employees.find((e) => e.id === employeeId);
    if (!current) throw new Error('Employee not found');
    const check = validateTransferInput({
      currentOfficeId: current.officeId,
      currentDepartmentId: current.departmentId,
      currentPositionLo: current.positionLo,
      currentPositionEn: current.positionEn,
      currentReportingManagerId: current.reportingManagerId,
      nextOfficeId: data.officeId,
      nextDepartmentId: data.departmentId,
      nextPositionLo: data.positionLo,
      nextPositionEn: data.positionEn,
      nextReportingManagerId: data.reportingManagerId,
      effectiveDate: data.effectiveDate,
      reason: data.reason,
    });
    if (!check.valid || !check.changeType) {
      throw new Error(check.errorEn ?? 'Invalid transfer');
    }

    state.assignments = state.assignments.map((a) =>
      a.employeeId === employeeId && a.isCurrent
        ? { ...a, isCurrent: false, endDate: data.effectiveDate, version: a.version + 1 }
        : a,
    );

    const assignment: EmployeeAssignmentRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      employeeId,
      officeId: data.officeId,
      departmentId: data.departmentId,
      positionLo: data.positionLo,
      positionEn: data.positionEn,
      reportingManagerId: data.reportingManagerId,
      changeType: check.changeType,
      effectiveDate: data.effectiveDate,
      endDate: null,
      reason: data.reason,
      isCurrent: true,
      status: 'ACTIVE',
      version: 1,
      createdAt: nowIso(),
    };
    state.assignments = [assignment, ...state.assignments];

    const updatedEmp: EmployeeRecord = {
      ...current,
      officeId: data.officeId,
      departmentId: data.departmentId,
      positionLo: data.positionLo,
      positionEn: data.positionEn,
      reportingManagerId: data.reportingManagerId,
      version: current.version + 1,
      updatedAt: nowIso(),
    };
    state.employees = state.employees.map((e) => (e.id === employeeId ? updatedEmp : e));
    appendAudit({
      module: 'HR',
      action: `EMPLOYEE_${check.changeType}`,
      entityType: 'employee_assignments',
      entityId: assignment.id,
      officeId: updatedEmp.officeId,
      departmentId: updatedEmp.departmentId,
      summaryLo: `ບັນທຶກການຍ້າຍ/ປ່ຽນແປງ (${check.changeType}) ຂອງ ${updatedEmp.employeeCode}`,
      summaryEn: `Recorded ${check.changeType} for ${updatedEmp.employeeCode}`,
    });
    return { employee: updatedEmp, assignment };
  },
  deleteEmployee(employeeId: string) {
    const target = state.employees.find((e) => e.id === employeeId);
    if (!target) throw new Error('Employee not found');
    state.employees = state.employees.filter((e) => e.id !== employeeId);
    state.assignments = state.assignments.filter((a) => a.employeeId !== employeeId);
    appendAudit({
      module: 'HR',
      action: 'EMPLOYEE_DELETE',
      entityType: 'employees',
      entityId: target.id,
      summaryLo: `ລຶບທະບຽນພະນັກງານ ${target.employeeCode}`,
      summaryEn: `Deleted employee ${target.employeeCode}`,
    });
  },
  listWorkflows: () => [...state.workflows],
  createWorkflow(data: {
    officeId: string;
    departmentId: string;
    moduleCode: WorkflowRequestRecord['moduleCode'];
    titleLo: string;
    titleEn: string;
    description: string;
    amountLak: string | null;
    currentApproverRole: RoleCode;
  }) {
    const lak = validateLakAmount(data.amountLak);
    if (!lak.valid) throw new Error('Invalid LAK amount');
    const actor = getDemoCurrentUser();
    const created: WorkflowRequestRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      officeId: data.officeId,
      departmentId: data.departmentId,
      requestCode: `WF-2026-${String(state.workflows.length + 1).padStart(4, '0')}`,
      moduleCode: data.moduleCode,
      titleLo: data.titleLo,
      titleEn: data.titleEn,
      description: data.description,
      amountLak: lak.normalized,
      requesterUserId: actor.id,
      requesterName: actor.displayName,
      currentApproverRole: data.currentApproverRole,
      lastActionReason: null,
      status: 'SUBMITTED',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.workflows = [created, ...state.workflows];
    appendAudit({
      module: 'WORKFLOW',
      action: 'WORKFLOW_SUBMIT',
      entityType: 'workflow_requests',
      entityId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      summaryLo: `ສົ່ງຄຳຂໍອະນຸມັດ ${created.requestCode}: ${created.titleLo}`,
      summaryEn: `Submitted workflow request ${created.requestCode}: ${created.titleEn}`,
    });
    return created;
  },
  transitionWorkflow(id: string, action: WorkflowAction, reason?: string) {
    const target = state.workflows.find((w) => w.id === id);
    if (!target) throw new Error('Workflow request not found');
    const actor = getDemoCurrentUser();
    const check = validateServerWorkflowAction({
      role: actor.roleCode,
      actorUserId: actor.id,
      requesterUserId: target.requesterUserId,
      currentStatus: target.status,
      action,
      reason,
      mfaVerified: actor.mfaVerified,
    });
    if (!check.allowed || !check.nextStatus) {
      throw new Error(check.messageEn);
    }
    const updated: WorkflowRequestRecord = {
      ...target,
      status: check.nextStatus,
      lastActionReason: reason ?? null,
      version: target.version + 1,
      updatedAt: nowIso(),
    };
    state.workflows = state.workflows.map((w) => (w.id === id ? updated : w));
    state.approvalActions.unshift({
      id: makeId(),
      workflowRequestId: updated.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      action,
      fromStatus: target.status,
      toStatus: updated.status,
      comment: reason ?? '',
      idempotencyKey: `demo-${updated.id}-v${updated.version}-${action}`,
      createdAt: nowIso(),
    });
    appendAudit({
      module: 'WORKFLOW',
      action: `WORKFLOW_${action}`,
      entityType: 'workflow_requests',
      entityId: updated.id,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      summaryLo: `ປ່ຽນສະຖານະ ${updated.requestCode} ເປັນ ${updated.status}`,
      summaryEn: `Transitioned ${updated.requestCode} to ${updated.status}`,
    });
    return updated;
  },
  listWorkflowActions(workflowRequestId: string): ApprovalActionRecord[] {
    return state.approvalActions.filter((a) => a.workflowRequestId === workflowRequestId);
  },
  deleteWorkflow(id: string) {
    const target = state.workflows.find((w) => w.id === id);
    if (!target) throw new Error('Workflow request not found');
    state.workflows = state.workflows.filter((w) => w.id !== id);
    appendAudit({
      module: 'WORKFLOW',
      action: 'WORKFLOW_DELETE',
      entityType: 'workflow_requests',
      entityId: target.id,
      summaryLo: `ລຶບຄຳຂໍ ${target.requestCode}`,
      summaryEn: `Deleted workflow request ${target.requestCode}`,
    });
  },
  listUsers: () => [...state.users],
  updateUserRole(userId: string, data: { roleCode: RoleCode; officeId: string | null; departmentId: string | null }) {
    const target = state.users.find((u) => u.id === userId);
    if (!target) throw new Error('User not found');
    const updated = { ...target, ...data, version: target.version + 1 };
    state.users = state.users.map((u) => (u.id === userId ? updated : u));
    appendAudit({
      module: 'IAM',
      action: 'USER_ROLE_UPDATE',
      entityType: 'users',
      entityId: updated.id,
      summaryLo: `ປັບປຸງບົດບາດຜູ້ໃຊ້ ${updated.email} ເປັນ ${updated.roleCode}`,
      summaryEn: `Updated user ${updated.email} role to ${updated.roleCode}`,
    });
    return updated;
  },
  listAuditLogs: () => [...state.audits],
  verifyAuditChain(): AuditChainVerificationResult {
    return {
      valid: true,
      checkedCount: state.audits.length,
      chainedCount: state.audits.length,
      brokenIds: [],
    };
  },
  getSettings: () => ({ ...state.organization }),
  updateSettings(data: Omit<OrganizationRecord, 'id' | 'code' | 'status' | 'version' | 'updatedAt'>) {
    state.organization = {
      ...state.organization,
      ...data,
      version: state.organization.version + 1,
      updatedAt: nowIso(),
    };
    appendAudit({
      module: 'SETTINGS',
      action: 'ORG_SETTINGS_UPDATE',
      entityType: 'organizations',
      entityId: ORG_ID,
      summaryLo: 'ປັບປຸງການຕັ້ງຄ່າອົງກອນ, ພາສີ ແລະ ເງິນເດືອນ',
      summaryEn: 'Updated organization, tax, and payroll configuration',
    });
    return { ...state.organization };
  },
};
