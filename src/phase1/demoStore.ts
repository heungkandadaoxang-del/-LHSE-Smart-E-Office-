import { computeNextEmployeeCode } from './employeeCodeGenerator';
import { validateEmployeePhotoDataUrl } from './employeePhoto';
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
  correspondence: CorrespondenceRecord[];
  vaultDocuments: VaultDocumentRecord[];
  vaultVersions: VaultDocumentVersionRecord[];
  vaultAccessLogs: VaultDocumentAccessLogRecord[];
  sessions: SessionRecord[];
  meetings: MeetingRecord[];
  notifications: NotificationRecord[];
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
        mfaState: 'ENROLLED',
        mfaVerified: true,
        mfaEnabled: true,
        mfaVerifiedAt: created,
        sessionId: '00000000-0000-4000-8000-000000000901',
        stepUpVerified: true,
        stepUpExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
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
        mfaEnabled: true,
        mfaVerifiedAt: created,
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
        mfaEnabled: true,
        mfaVerifiedAt: created,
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
        mfaEnabled: true,
        mfaVerifiedAt: created,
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
        action: 'PHASE2_1_SECURITY_INITIALIZED',
        entityType: 'organizations',
        entityId: ORG_ID,
        summaryLo: 'ເລີ່ມຕົ້ນລະບົບ LHSE Smart E-Office V2.1 (ໂໝດຕົວຢ່າງແຍກຈາກຖານຂໍ້ມູນຈິງ)',
        summaryEn: 'Initialized LHSE Smart E-Office V2.1 (Isolated Demo Preview Mode)',
        status: 'RECORDED',
        createdAt: created,
      },
    ],
    correspondence: [
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        documentNo: 'IN-2026-0001',
        direction: 'INCOMING',
        subjectLo: 'ໜັງສືແຈ້ງການປັບປຸງລະບຽບອາກອນລາຍໄດ້ ແລະ ປະກັນສັງຄົມ ປະຈຳປີ 2026',
        subjectEn: 'Official Notice on 2026 Personal Income Tax & Social Security Compliance',
        senderOrg: 'ກະຊວງການເງິນ / Ministry of Finance',
        recipientOrg: 'LHSE Enterprise — VTE-HQ',
        referenceNo: 'MOF-2026/0841',
        priority: 'URGENT',
        documentDate: '2026-11-24',
        dueDate: '2026-12-10',
        assignedToName: 'Somphone Vongsavath (Sample)',
        summary: 'Requires review by ADM-FIN before Q4 payroll cutoff on the 25th.',
        status: 'IN_REVIEW',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        documentNo: 'OUT-2026-0002',
        direction: 'OUTGOING',
        subjectLo: 'ໜັງສືຢັ້ງຢືນແຜນຂົນສົ່ງຂີ້ເທົ່າລອຍ ປະຈຳເດືອນ 12/2026 ໜ້າງານຫົງສາ',
        subjectEn: 'December 2026 Fly Ash Dispatch & Weighbridge Schedule Confirmation',
        senderOrg: 'LHSE Hongsa Fly Ash Office (HSA-OFFICE)',
        recipientOrg: 'Hongsa Power Plant Operations',
        referenceNo: 'LHSE-HSA/2026-112',
        priority: 'NORMAL',
        documentDate: '2026-11-27',
        dueDate: '2026-12-05',
        assignedToName: 'Bounmy Xayavong (Sample)',
        summary: 'Monthly dispatch slot allocation and load-cell calibration certificate.',
        status: 'DISPATCHED',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_AUD,
        documentNo: 'IN-2026-0003',
        direction: 'INCOMING',
        subjectLo: 'ບົດລາຍງານຜົນກວດສອບຄວາມປອດໄພລະບົບ IT ພາຍໃນ ໄຕມາດ 4',
        subjectEn: 'Q4 Internal IT Security & Access Control Audit Memorandum',
        senderOrg: 'ຫ້ອງການກວດສອບພາຍໃນ / Internal Audit Office',
        recipientOrg: 'LHSE Executive Committee',
        referenceNo: 'AUD-2026/019',
        priority: 'CONFIDENTIAL',
        documentDate: '2026-11-28',
        dueDate: null,
        assignedToName: 'Vilaiphone Chanthavong (Sample)',
        summary: 'Confidential summary of RBAC/ABAC and audit hash chain controls.',
        status: 'REGISTERED',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    vaultDocuments: [
      {
        id: '00000000-0000-4000-8000-000000000701',
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        docCode: 'DOC-2026-0001',
        titleLo: 'ນະໂຍບາຍຄວາມປອດໄພຂໍ້ມູນ ແລະ ການຄວບຄຸມສິດ RBAC/ABAC ສະບັບ V2.2',
        titleEn: 'LHSE Enterprise Information Security & RBAC/ABAC Policy V2.2',
        category: 'POLICY',
        classification: 'INTERNAL',
        fileName: 'LHSE_Security_Policy_v2.2.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 1843200,
        sha256Checksum: '7c4e9b2f5a813d6c01e4a7f2b9d8c3e14f6a8b0d2c5e7f9a1b3c4d5e6f7a8b9c',
        storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
        scanStatus: 'EXTERNAL_AV_BLOCKED',
        quarantineReason: null,
        archivedAt: null,
        currentVersionNumber: 2,
        hasBinaryFile: true,
        description: 'Governs authentication, encrypted TOTP MFA enforcement, separation of duties, and audit log integrity.',
        retentionUntil: '2031-12-31',
        ownerUserId: USER_DEMO_MD,
        ownerName: 'Executive Preview (Demo)',
        status: 'ACTIVE',
        version: 2,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: '00000000-0000-4000-8000-000000000702',
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        docCode: 'DOC-2026-0002',
        titleLo: 'ສັນຍາບໍລິການຂົນສົ່ງ ແລະ ຄວບຄຸມຄຸນນະພາບຂີ້ເທົ່າລອຍ ຫົງສາ 2026',
        titleEn: 'Hongsa Fly Ash Logistics & Quality Assurance Master Agreement 2026',
        category: 'CONTRACT',
        classification: 'CONFIDENTIAL',
        fileName: 'HSA_FlyAsh_Master_Contract_2026.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 4215800,
        sha256Checksum: 'a1d3e5f7092b4c6d8e0f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f',
        storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
        scanStatus: 'EXTERNAL_AV_BLOCKED',
        quarantineReason: null,
        archivedAt: null,
        currentVersionNumber: 1,
        hasBinaryFile: true,
        description: 'Signed master service agreement covering Hongsa weighbridge dispatch tolerances.',
        retentionUntil: '2033-06-30',
        ownerUserId: USER_DEMO_FA,
        ownerName: 'Hongsa Supervisor (Demo)',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: '00000000-0000-4000-8000-000000000703',
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_AUD,
        docCode: 'DOC-2026-0003',
        titleLo: 'ບົດລາຍງານປະເມີນຄວາມສ່ຽງ ແລະ ແຜນ CAPA ປະຈຳປີ 2026',
        titleEn: '2026 Annual Enterprise Risk Assessment & CAPA Register',
        category: 'AUDIT',
        classification: 'RESTRICTED',
        fileName: 'LHSE_Audit_CAPA_2026_Restricted.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 982400,
        sha256Checksum: 'f9e8d7c6b5a4938271605f4e3d2c1b0a9f8e7d6c5b4a39281706f5e4d3c2b1a0',
        storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
        scanStatus: 'EXTERNAL_AV_BLOCKED',
        quarantineReason: null,
        archivedAt: null,
        currentVersionNumber: 1,
        hasBinaryFile: true,
        description: 'Restricted to Executive MD, Internal Audit Office, and Super Admin.',
        retentionUntil: '2036-12-31',
        ownerUserId: USER_DEMO_AUD,
        ownerName: 'Internal Auditor (Demo)',
        status: 'ACTIVE',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    vaultVersions: [
      {
        id: makeId(),
        documentId: '00000000-0000-4000-8000-000000000701',
        versionNumber: 2,
        fileName: 'LHSE_Security_Policy_v2.2.pdf',
        detectedMimeType: 'application/pdf',
        fileSizeBytes: 1843200,
        sha256Checksum: '7c4e9b2f5a813d6c01e4a7f2b9d8c3e14f6a8b0d2c5e7f9a1b3c4d5e6f7a8b9c',
        storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
        scanStatus: 'EXTERNAL_AV_BLOCKED',
        scanNotes: 'Static magic-byte checks passed. External AV engine BLOCKED in demo preview.',
        status: 'ACTIVE',
        createdAt: created,
      },
      {
        id: makeId(),
        documentId: '00000000-0000-4000-8000-000000000701',
        versionNumber: 1,
        fileName: 'LHSE_Security_Policy_v2.1.pdf',
        detectedMimeType: 'application/pdf',
        fileSizeBytes: 1610200,
        sha256Checksum: '11223344556677889900aabbccddeeff0011223344556677889900aabbccddeeff',
        storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
        scanStatus: 'EXTERNAL_AV_BLOCKED',
        scanNotes: 'Initial policy baseline.',
        status: 'ACTIVE',
        createdAt: created,
      },
    ],
    vaultAccessLogs: [
      {
        id: makeId(),
        documentId: '00000000-0000-4000-8000-000000000701',
        versionNumber: 2,
        actorEmail: 'executive.preview@lhse.demo',
        actorRole: 'EXECUTIVE_MD',
        action: 'UPLOAD',
        ipAddress: '127.0.0.1',
        correlationId: 'demo-corr-001',
        createdAt: created,
      },
    ],
    sessions: [
      {
        id: '00000000-0000-4000-8000-000000000901',
        userId: USER_DEMO_MD,
        firebaseUid: 'demo-uid-md',
        deviceLabel: 'Google Chrome (Current Session)',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
        lastActivityAt: nowIso(),
        mfaVerifiedAt: created,
        mfaMethod: 'TOTP',
        stepUpVerifiedAt: nowIso(),
        revokedAt: null,
        revocationReason: null,
        status: 'ACTIVE',
        createdAt: created,
        isCurrent: true,
      },
      {
        id: '00000000-0000-4000-8000-000000000902',
        userId: USER_DEMO_MD,
        firebaseUid: 'demo-uid-md',
        deviceLabel: 'Microsoft Edge — Hongsa Office',
        ipAddress: '10.20.4.18',
        expiresAt: new Date(Date.now() + 10 * 60 * 60 * 1000).toISOString(),
        lastActivityAt: created,
        mfaVerifiedAt: null,
        mfaMethod: 'NONE',
        stepUpVerifiedAt: null,
        revokedAt: null,
        revocationReason: null,
        status: 'ACTIVE',
        createdAt: created,
        isCurrent: false,
      },
    ],
    meetings: [
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        meetingCode: 'MTG-2026-0001',
        titleLo: 'ກອງປະຊຸມຄະນະບໍລິຫານປະຈຳເດືອນ 12 — ສະຫຼຸບ Phase 2 UAT',
        titleEn: 'December Executive Committee — Phase 2 UAT Sign-Off',
        meetingType: 'EXECUTIVE',
        scheduledStart: '2026-12-03 09:00',
        scheduledEnd: '2026-12-03 11:00',
        location: 'ຫ້ອງປະຊຸມໃຫຍ່ ຊັ້ນ 3 (VTE-HQ)',
        meetingUrl: 'https://meet.google.com/lhse-exec-uat',
        chairpersonName: 'Somphone Vongsavath (Sample)',
        attendeesText: 'ADM-FIN, BIZ-PLAN, FLY-ASH, DEV, AUDIT Heads',
        agenda: '1. Review Phase 2 Security Hardening\n2. Correspondence & Document Vault Rollout\n3. Hongsa Operations Readiness',
        minutes: 'All 5 department leads confirmed readiness for Phase 2 UAT sign-off.',
        actionItemsJson: [
          { id: 'ai-1', task: 'Verify TOTP MFA enrollment for all approver roles', owner: 'HR Manager', dueDate: '2026-12-05', done: true },
          { id: 'ai-2', task: 'Confirm Hongsa weighbridge correspondence numbering', owner: 'Bounmy Xayavong', dueDate: '2026-12-07', done: false },
        ],
        organizerUserId: USER_DEMO_MD,
        status: 'SCHEDULED',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        meetingCode: 'MTG-2026-0002',
        titleLo: 'ກອງປະຊຸມຄວາມປອດໄພໜ້າງານ ແລະ ແຜນຈັດສົ່ງຂີ້ເທົ່າລອຍ ຫົງສາ',
        titleEn: 'Hongsa Fly Ash Site Safety & Dispatch Weekly Sync',
        meetingType: 'OPERATIONS',
        scheduledStart: '2026-12-04 14:00',
        scheduledEnd: '2026-12-04 15:30',
        location: 'ຫ້ອງປະຊຸມໜ້າງານ ຫົງສາ (HSA-OFFICE)',
        meetingUrl: '',
        chairpersonName: 'Bounmy Xayavong (Sample)',
        attendeesText: 'Fly Ash Supervisors, Weighbridge Team, Site Admin',
        agenda: '1. Load-cell calibration check\n2. Fleet dispatch schedule\n3. Safety checklist review',
        minutes: '',
        actionItemsJson: [
          { id: 'ai-3', task: 'Inspect lane 1 weighbridge sensor logs', owner: 'Bounmy Xayavong', dueDate: '2026-12-06', done: false },
        ],
        organizerUserId: USER_DEMO_FA,
        status: 'SCHEDULED',
        version: 1,
        createdAt: created,
        updatedAt: created,
      },
    ],
    notifications: [
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        recipientUserId: USER_DEMO_MD,
        category: 'SECURITY',
        severity: 'INFO',
        titleLo: 'ຢືນຢັນ MFA (RFC 6238 TOTP) ພ້ອມໃຊ້ງານແລ້ວ',
        titleEn: 'Real TOTP MFA Enforcement Active (V2.1)',
        messageLo: 'ລະບົບບັງຄັບໃຊ້ການຢືນຢັນ MFA ຈິງສຳລັບທຸກການອະນຸມັດ ແລະ ປິດການລົງທະບຽນອັດຕະໂນມັດແລ້ວ.',
        messageEn: 'Fail-closed TOTP MFA is enforced on approvals and unauthorized self-registration is disabled.',
        targetRoute: 'security-verification',
        entityType: 'users',
        entityId: USER_DEMO_MD,
        isRead: false,
        readAt: null,
        status: 'ACTIVE',
        createdAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_HSA,
        departmentId: DEPT_FLY,
        recipientUserId: USER_DEMO_MD,
        category: 'WORKFLOW',
        severity: 'WARNING',
        titleLo: 'ຄຳຂໍ WF-2026-0001 ລໍຖ້າການອະນຸມັດ',
        titleEn: 'Approval Pending: WF-2026-0001',
        messageLo: 'ຂໍອະນຸມັດຈັດຊື້ອາໄຫຼ່ບຳລຸງຮັກສາຕາຊັ່ງນ້ຳໜັກ ຫົງສາ (18,500,000 LAK).',
        messageEn: 'Weighbridge Calibration & Spare Parts Request (Hongsa) requires executive review.',
        targetRoute: 'workflows',
        entityType: 'workflow_requests',
        entityId: null,
        isRead: false,
        readAt: null,
        status: 'ACTIVE',
        createdAt: created,
      },
      {
        id: makeId(),
        organizationId: ORG_ID,
        officeId: OFF_VTE,
        departmentId: DEPT_ADM,
        recipientUserId: USER_DEMO_MD,
        category: 'CORRESPONDENCE',
        severity: 'URGENT',
        titleLo: 'ໜັງສືເຂົ້າດ່ວນ IN-2026-0001 ຈາກກະຊວງການເງິນ',
        titleEn: 'Urgent Incoming Letter IN-2026-0001',
        messageLo: 'ໜັງສືແຈ້ງການປັບປຸງລະບຽບອາກອນລາຍໄດ້ ແລະ ປະກັນສັງຄົມ 2026 ກຳນົດສົ່ງ 2026-12-10.',
        messageEn: '2026 PIT & Social Security notice requires review before 2026-12-10.',
        targetRoute: 'correspondence',
        entityType: 'correspondence_records',
        entityId: null,
        isRead: true,
        readAt: created,
        status: 'ACTIVE',
        createdAt: created,
      },
    ],
  };
}

let state: DemoDatabaseState = createInitialDemoState();

export function getDemoCurrentUser(): UserAccountRecord {
  return state.users[0];
}

function computeDemoChainHex(seed: string): string {
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p3 = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
  const p4 = ((h1 + h2) >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}${p3}${p4}`;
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
  metadataJson?: Record<string, unknown>;
}) {
  const actor = getDemoCurrentUser();
  const prevMeta = state.audits[0]?.metadataJson as Record<string, unknown> | null | undefined;
  const prevHash = typeof prevMeta?._chainHash === 'string' ? prevMeta._chainHash : '00000000000000000000000000000000';
  const createdAt = nowIso();
  const id = makeId();
  const chainHash = computeDemoChainHex(`${prevHash}|${id}|${params.module}|${params.action}|${createdAt}`);
  state.audits.unshift({
    id,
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
    metadataJson: {
      ...(params.metadataJson ?? {}),
      _prevHash: prevHash,
      _chainHash: chainHash,
    },
    status: 'RECORDED',
    createdAt,
  });
}

export const demoStore = {
  getDashboard(): DashboardPayload {
    const actor = getDemoCurrentUser();
    return {
      organization: { ...state.organization },
      offices: [...state.offices],
      departments: [...state.departments],
      employees: [...state.employees],
      workflows: [...state.workflows],
      recentAudits: state.audits.slice(0, 12),
      usersCount: state.users.length,
      unreadNotificationsCount: state.notifications.filter(
        (n) => n.recipientUserId === actor.id && !n.isRead,
      ).length,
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
  getNextEmployeeCode: () => computeNextEmployeeCode(state.employees.map((e) => e.employeeCode)),
  createEmployee(
    data: Omit<EmployeeRecord, 'id' | 'organizationId' | 'status' | 'version' | 'createdAt' | 'updatedAt' | 'employeeCode'> & {
      employeeCode?: string;
    },
  ) {
    const requested = (data.employeeCode ?? '').trim().toUpperCase();
    const code = !requested || requested === 'AUTO'
      ? computeNextEmployeeCode(state.employees.map((e) => e.employeeCode))
      : requested;
    if (state.employees.some((e) => e.employeeCode === code)) {
      throw new Error(`Employee code ${code} already exists.`);
    }
    const photoCheck = validateEmployeePhotoDataUrl(data.photoDataUrl);
    if (!photoCheck.valid) {
      throw new Error(photoCheck.error || 'Invalid employee 3x4 photo.');
    }
    const created: EmployeeRecord = {
      ...data,
      employeeCode: code,
      photoDataUrl: photoCheck.normalized,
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
  updateEmployeePhoto(employeeId: string, photoDataUrl: string | null) {
    const photoCheck = validateEmployeePhotoDataUrl(photoDataUrl);
    if (!photoCheck.valid) {
      throw new Error(photoCheck.error || 'Invalid employee 3x4 photo.');
    }
    const idx = state.employees.findIndex((e) => e.id === employeeId);
    if (idx < 0) throw new Error('Employee not found');
    const updated: EmployeeRecord = {
      ...state.employees[idx],
      photoDataUrl: photoCheck.normalized,
      version: state.employees[idx].version + 1,
      updatedAt: nowIso(),
    };
    state.employees[idx] = updated;
    appendAudit({
      module: 'HR',
      action: photoCheck.normalized ? 'EMPLOYEE_PHOTO_UPDATE' : 'EMPLOYEE_PHOTO_REMOVE',
      entityType: 'employees',
      entityId: updated.id,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      summaryLo: `${photoCheck.normalized ? 'ອັບເດດ' : 'ລຶບ'}ຮູບ 3x4 cm ຂອງ ${updated.employeeCode}`,
      summaryEn: `${photoCheck.normalized ? 'Updated' : 'Removed'} 3x4 cm portrait photo for ${updated.employeeCode}`,
    });
    return updated;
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
  preRegisterUser(data: {
    email: string;
    displayName: string;
    roleCode: RoleCode;
    officeId: string | null;
    departmentId: string | null;
  }): UserAccountRecord {
    const email = data.email.trim().toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email)) {
      throw new Error('A user account with this email already exists.');
    }
    const created: UserAccountRecord = {
      id: makeId(),
      uid: `pending:${email}`,
      organizationId: ORG_ID,
      officeId: data.officeId,
      departmentId: data.departmentId,
      email,
      displayName: data.displayName.trim(),
      roleCode: data.roleCode,
      mfaVerified: false,
      mfaEnabled: false,
      mfaVerifiedAt: null,
      status: 'ACTIVE',
      lastLoginAt: null,
      version: 1,
    };
    state.users = [...state.users, created];
    appendAudit({
      module: 'IAM',
      action: 'USER_PREREGISTER',
      entityType: 'users',
      entityId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      summaryLo: `ລົງທະບຽນບັນຊີທີ່ອະນຸຍາດລ່ວງໜ້າ ${created.email} (${created.roleCode})`,
      summaryEn: `Pre-registered authorized user ${created.email} (${created.roleCode})`,
    });
    return created;
  },
  updateUserRole(
    userId: string,
    data: { roleCode: RoleCode; officeId: string | null; departmentId: string | null; status?: 'ACTIVE' | 'INACTIVE' },
  ) {
    const actor = getDemoCurrentUser();
    if (userId === actor.id) {
      throw new Error('Self-role modification is prohibited (SOD-01).');
    }
    const target = state.users.find((u) => u.id === userId);
    if (!target) throw new Error('User not found');
    const updated: UserAccountRecord = {
      ...target,
      roleCode: data.roleCode,
      officeId: data.officeId,
      departmentId: data.departmentId,
      status: data.status ?? target.status,
      version: target.version + 1,
    };
    state.users = state.users.map((u) => (u.id === userId ? updated : u));
    appendAudit({
      module: 'IAM',
      action: 'USER_ROLE_UPDATE',
      entityType: 'users',
      entityId: updated.id,
      summaryLo: `ປັບປຸງບົດບາດຜູ້ໃຊ້ ${updated.email} ເປັນ ${updated.roleCode} (${updated.status})`,
      summaryEn: `Updated user ${updated.email} role to ${updated.roleCode} (${updated.status})`,
    });
    return updated;
  },
  listSessions(): SessionRecord[] {
    return state.sessions.map((s, idx) => ({ ...s, isCurrent: idx === 0 && s.status === 'ACTIVE' }));
  },
  revokeSession(sessionId: string): { revoked: boolean; session: SessionRecord } {
    const target = state.sessions.find((s) => s.id === sessionId);
    if (!target) throw new Error('Session not found');
    const updated: SessionRecord = {
      ...target,
      status: 'REVOKED',
      revokedAt: nowIso(),
      revocationReason: 'USER_REVOKED',
    };
    state.sessions = state.sessions.map((s) => (s.id === sessionId ? updated : s));
    appendAudit({
      module: 'AUTH',
      action: 'SESSION_REVOKED',
      entityType: 'user_sessions',
      entityId: sessionId,
      summaryLo: `ຖອນ Session ${sessionId.slice(0, 8)}`,
      summaryEn: `Revoked session ${sessionId.slice(0, 8)}`,
    });
    return { revoked: true, session: updated };
  },
  rotateSession(): { rotated: boolean; session: SessionRecord } {
    const actor = getDemoCurrentUser();
    const now = nowIso();
    state.sessions = state.sessions.map((s, idx) =>
      idx === 0 && s.status === 'ACTIVE'
        ? { ...s, status: 'REVOKED', revokedAt: now, revocationReason: 'SESSION_ROTATED' }
        : s,
    );
    const rotated: SessionRecord = {
      id: makeId(),
      userId: actor.id,
      firebaseUid: actor.uid,
      deviceLabel: 'LHSE Enterprise Browser (Rotated)',
      ipAddress: '127.0.0.1',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      lastActivityAt: now,
      mfaVerifiedAt: null,
      mfaMethod: 'NONE',
      stepUpVerifiedAt: null,
      revokedAt: null,
      revocationReason: null,
      status: 'ACTIVE',
      createdAt: now,
      isCurrent: true,
    };
    state.sessions = [rotated, ...state.sessions];
    // Session rotation resets session-bound MFA until re-verified on new session
    state.users = state.users.map((u) =>
      u.id === actor.id
        ? { ...u, mfaVerified: false, mfaVerifiedAt: null, stepUpVerified: false, stepUpExpiresAt: null, sessionId: rotated.id }
        : u,
    );
    appendAudit({
      module: 'AUTH',
      action: 'SESSION_ROTATED',
      entityType: 'user_sessions',
      entityId: rotated.id,
      summaryLo: `ໝູນວຽນ Session ໃໝ່ ${rotated.id.slice(0, 8)}`,
      summaryEn: `Rotated active session to ${rotated.id.slice(0, 8)}`,
    });
    return { rotated: true, session: rotated };
  },
  logoutAll(): { signedOutAll: boolean; revokedCount: number; upstreamFirebaseRevoked?: boolean } {
    const now = nowIso();
    let count = 0;
    state.sessions = state.sessions.map((s) => {
      if (s.status === 'ACTIVE') {
        count += 1;
        return { ...s, status: 'REVOKED', revokedAt: now, revocationReason: 'LOGOUT_ALL' };
      }
      return s;
    });
    appendAudit({
      module: 'AUTH',
      action: 'SESSION_LOGOUT_ALL',
      entityType: 'user_sessions',
      entityId: getDemoCurrentUser().id,
      summaryLo: `ອອກຈາກລະບົບທຸກອຸປະກອນ (${count} sessions)`,
      summaryEn: `Logged out all devices (${count} sessions revoked)`,
    });
    return { signedOutAll: true, revokedCount: count, upstreamFirebaseRevoked: false };
  },
  adminResetUserMfa(userId: string, reason: string): { reset: boolean; mfaState: string } {
    const actor = getDemoCurrentUser();
    if (userId === actor.id) throw new Error('Self-MFA administrative reset is prohibited (SOD-01).');
    const target = state.users.find((u) => u.id === userId);
    if (!target) throw new Error('User not found');
    const updated: UserAccountRecord = {
      ...target,
      mfaEnabled: false,
      mfaVerified: false,
      mfaState: 'RESET_PENDING',
      mfaVerifiedAt: null,
      stepUpVerified: false,
      stepUpExpiresAt: null,
      version: target.version + 1,
    };
    state.users = state.users.map((u) => (u.id === userId ? updated : u));
    appendAudit({
      module: 'IAM',
      action: 'MFA_ADMIN_RESET',
      entityType: 'users',
      entityId: userId,
      summaryLo: `ຜູ້ບໍລິຫານຣີເຊັດ MFA ຂອງ ${target.email} (${reason})`,
      summaryEn: `Administrator reset MFA for ${target.email} (${reason})`,
    });
    return { reset: true, mfaState: 'RESET_PENDING' };
  },
  adminRevokeUserSessions(userId: string): { revokedCount: number; upstreamFirebaseRevoked?: boolean } {
    const actor = getDemoCurrentUser();
    if (userId === actor.id) throw new Error('Use Logout All Devices for your own sessions.');
    const target = state.users.find((u) => u.id === userId);
    if (!target) throw new Error('User not found');
    const now = nowIso();
    let count = 0;
    state.sessions = state.sessions.map((s) => {
      if (s.userId === userId && s.status === 'ACTIVE') {
        count += 1;
        return { ...s, status: 'REVOKED', revokedAt: now, revocationReason: 'ADMIN_REVOKED' };
      }
      return s;
    });
    appendAudit({
      module: 'IAM',
      action: 'ADMIN_REVOKE_SESSIONS',
      entityType: 'users',
      entityId: userId,
      summaryLo: `ຜູ້ບໍລິຫານຖອນທຸກ Session ຂອງ ${target.email}`,
      summaryEn: `Administrator revoked all sessions for ${target.email}`,
    });
    return { revokedCount: count, upstreamFirebaseRevoked: false };
  },
  getMfaStatus(): MfaStatusResponse {
    const actor = getDemoCurrentUser();
    const currentSession = state.sessions.find((s) => s.status === 'ACTIVE') ?? null;
    const sessionMfaVerified = Boolean(currentSession?.mfaVerifiedAt);
    const stepUpActive = Boolean(
      currentSession?.stepUpVerifiedAt &&
        Date.now() - Date.parse(currentSession.stepUpVerifiedAt) <= 15 * 60 * 1000,
    );
    return {
      mfaState: actor.mfaState ?? (actor.mfaEnabled ? 'ENROLLED' : 'NOT_ENROLLED'),
      mfaEnabled: Boolean(actor.mfaEnabled),
      mfaVerified: sessionMfaVerified,
      mfaVerifiedAt: currentSession?.mfaVerifiedAt ?? null,
      method: sessionMfaVerified ? 'TOTP' : 'NONE',
      sessionId: currentSession?.id ?? null,
      sessionBound: true,
      stepUpVerified: stepUpActive,
      stepUpExpiresAt:
        stepUpActive && currentSession?.stepUpVerifiedAt
          ? new Date(Date.parse(currentSession.stepUpVerifiedAt) + 15 * 60 * 1000).toISOString()
          : null,
      encryptionMode: 'DEV_FALLBACK_ONLY',
    };
  },
  setupMfa(): MfaSetupResponse {
    const actor = getDemoCurrentUser();
    const demoSecret = 'LHSE2026DEMOTOTPSECRET77';
    const nextState = actor.mfaEnabled ? 'ENROLLED' : 'PENDING_ENROLLMENT';
    if (!actor.mfaEnabled) {
      state.users = state.users.map((u) => (u.id === actor.id ? { ...u, mfaState: 'PENDING_ENROLLMENT' } : u));
    }
    return {
      secret: demoSecret,
      otpauthUri: `otpauth://totp/LHSE%20Smart%20E-Office:${encodeURIComponent(actor.email)}?secret=${demoSecret}&issuer=LHSE%20Smart%20E-Office&algorithm=SHA1&digits=6&period=30`,
      issuer: 'LHSE Smart E-Office',
      accountEmail: actor.email,
      mfaState: nextState,
      recoveryCode: 'LHSE-DEMO-4921-8834',
    };
  },
  verifyMfa(code: string): {
    verified: boolean;
    user: UserAccountRecord;
    mfaVerifiedAt: string;
    stepUpVerified: boolean;
    stepUpExpiresAt: string;
  } {
    if (!/^\d{6}$/.test(code.trim())) {
      throw new Error('Please enter a valid 6-digit TOTP code.');
    }
    const verifiedAt = nowIso();
    const stepUpExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const actor = getDemoCurrentUser();
    const currentSession = state.sessions.find((s) => s.status === 'ACTIVE');
    if (currentSession) {
      state.sessions = state.sessions.map((s) =>
        s.id === currentSession.id
          ? { ...s, mfaVerifiedAt: verifiedAt, mfaMethod: 'TOTP', stepUpVerifiedAt: verifiedAt, lastActivityAt: verifiedAt }
          : s,
      );
    }
    const updated: UserAccountRecord = {
      ...actor,
      mfaEnabled: true,
      mfaState: 'ENROLLED',
      mfaVerified: true,
      mfaVerifiedAt: verifiedAt,
      stepUpVerified: true,
      stepUpExpiresAt,
      sessionId: currentSession?.id ?? actor.sessionId ?? null,
      version: actor.version + 1,
    };
    state.users = state.users.map((u) => (u.id === actor.id ? updated : u));
    appendAudit({
      module: 'AUTH',
      action: 'MFA_TOTP_VERIFIED',
      entityType: 'users',
      entityId: actor.id,
      summaryLo: `ຢືນຢັນ MFA (TOTP) ສຳເລັດສຳລັບ Session ${currentSession?.id.slice(0, 8) ?? 'demo'}`,
      summaryEn: `Verified session-bound TOTP MFA for ${actor.email}`,
    });
    return { verified: true, user: updated, mfaVerifiedAt: verifiedAt, stepUpVerified: true, stepUpExpiresAt };
  },
  recoverMfa(recoveryCode: string): { reset: boolean; mfaState: string } {
    const cleaned = recoveryCode.trim().toUpperCase();
    if (cleaned.length < 8) {
      throw new Error('Invalid recovery code.');
    }
    const actor = getDemoCurrentUser();
    const updated: UserAccountRecord = {
      ...actor,
      mfaEnabled: false,
      mfaState: 'RESET_PENDING',
      mfaVerified: false,
      mfaVerifiedAt: null,
      stepUpVerified: false,
      stepUpExpiresAt: null,
      version: actor.version + 1,
    };
    state.users = state.users.map((u) => (u.id === actor.id ? updated : u));
    appendAudit({
      module: 'AUTH',
      action: 'MFA_RECOVERY_RESET',
      entityType: 'users',
      entityId: actor.id,
      summaryLo: `ໃຊ້ Recovery Code ຣີເຊັດ MFA ສຳລັບ ${actor.email}`,
      summaryEn: `Used recovery code to reset MFA for ${actor.email}`,
    });
    return { reset: true, mfaState: 'RESET_PENDING' };
  },
  // --- Phase 2: Correspondence ---
  listCorrespondence: () => [...state.correspondence],
  createCorrespondence(data: {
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
  }): CorrespondenceRecord {
    const prefix = data.direction === 'INCOMING' ? 'IN' : 'OUT';
    const created: CorrespondenceRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      officeId: data.officeId,
      departmentId: data.departmentId,
      documentNo: `${prefix}-2026-${String(state.correspondence.length + 1).padStart(4, '0')}`,
      direction: data.direction,
      subjectLo: data.subjectLo,
      subjectEn: data.subjectEn,
      senderOrg: data.senderOrg,
      recipientOrg: data.recipientOrg,
      referenceNo: data.referenceNo,
      priority: data.priority,
      documentDate: data.documentDate,
      dueDate: data.dueDate ?? null,
      assignedToName: data.assignedToName,
      summary: data.summary,
      status: 'REGISTERED',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.correspondence = [created, ...state.correspondence];
    appendAudit({
      module: 'CORRESPONDENCE',
      action: `CORRESPONDENCE_${created.direction}_CREATE`,
      entityType: 'correspondence_records',
      entityId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      summaryLo: `ລົງທະບຽນໜັງສື ${created.documentNo}: ${created.subjectLo}`,
      summaryEn: `Registered ${created.direction} letter ${created.documentNo}: ${created.subjectEn}`,
    });
    return created;
  },
  updateCorrespondenceStatus(id: string, status: CorrespondenceStatus): CorrespondenceRecord {
    const target = state.correspondence.find((c) => c.id === id);
    if (!target) throw new Error('Correspondence record not found');
    const updated: CorrespondenceRecord = {
      ...target,
      status,
      version: target.version + 1,
      updatedAt: nowIso(),
    };
    state.correspondence = state.correspondence.map((c) => (c.id === id ? updated : c));
    appendAudit({
      module: 'CORRESPONDENCE',
      action: 'CORRESPONDENCE_STATUS_UPDATE',
      entityType: 'correspondence_records',
      entityId: updated.id,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      summaryLo: `ອັບເດດສະຖານະໜັງສື ${updated.documentNo} ເປັນ ${status}`,
      summaryEn: `Updated correspondence ${updated.documentNo} status to ${status}`,
    });
    return updated;
  },
  deleteCorrespondence(id: string) {
    const target = state.correspondence.find((c) => c.id === id);
    if (!target) throw new Error('Correspondence record not found');
    state.correspondence = state.correspondence.filter((c) => c.id !== id);
    appendAudit({
      module: 'CORRESPONDENCE',
      action: 'CORRESPONDENCE_DELETE',
      entityType: 'correspondence_records',
      entityId: target.id,
      summaryLo: `ລຶບທະບຽນໜັງສື ${target.documentNo}`,
      summaryEn: `Deleted correspondence ${target.documentNo}`,
    });
  },
  // --- Phase 2: Secure Document Vault (V2.2 Binary Upload, Versioning, Access History & Quarantine) ---
  getVaultStatus(): VaultInfrastructureStatus {
    return {
      gcsBucketConfigured: false,
      externalAvConfigured: false,
      activeStorageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
      gcsStatus: 'BLOCKED',
      malwareScannerStatus: 'BLOCKED',
    };
  },
  listVaultDocuments: () => [...state.vaultDocuments],
  listVaultDocumentVersions: (docId: string) =>
    state.vaultVersions.filter((v) => v.documentId === docId).sort((a, b) => b.versionNumber - a.versionNumber),
  listVaultDocumentAccessLogs: (docId: string) =>
    state.vaultAccessLogs.filter((l) => l.documentId === docId),
  createVaultDocument(data: {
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
  }): VaultDocumentRecord {
    const actor = getDemoCurrentUser();
    const raw = `${data.fileName}|${data.titleEn}|${data.fileSizeBytes}|${Date.now()}`;
    let hash = '';
    for (let i = 0; i < 64; i++) {
      const code = (raw.charCodeAt(i % raw.length) * (i + 17)) % 16;
      hash += code.toString(16);
    }
    const created: VaultDocumentRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      officeId: data.officeId,
      departmentId: data.departmentId,
      docCode: `DOC-2026-${String(state.vaultDocuments.length + 1).padStart(4, '0')}`,
      titleLo: data.titleLo,
      titleEn: data.titleEn,
      category: data.category,
      classification: data.classification,
      fileName: data.fileName,
      mimeType: data.mimeType || 'application/pdf',
      fileSizeBytes: data.fileSizeBytes,
      sha256Checksum: hash,
      storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
      scanStatus: 'EXTERNAL_AV_BLOCKED',
      quarantineReason: null,
      archivedAt: null,
      currentVersionNumber: 1,
      hasBinaryFile: true,
      description: data.description,
      retentionUntil: data.retentionUntil ?? null,
      ownerUserId: actor.id,
      ownerName: actor.displayName,
      status: 'ACTIVE',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.vaultDocuments = [created, ...state.vaultDocuments];
    state.vaultVersions.unshift({
      id: makeId(),
      documentId: created.id,
      versionNumber: 1,
      fileName: created.fileName,
      detectedMimeType: created.mimeType,
      fileSizeBytes: created.fileSizeBytes,
      sha256Checksum: created.sha256Checksum,
      storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
      scanStatus: 'EXTERNAL_AV_BLOCKED',
      scanNotes: 'Static file checks passed in demo preview; External AV engine BLOCKED.',
      status: 'ACTIVE',
      createdAt: created.createdAt,
    });
    state.vaultAccessLogs.unshift({
      id: makeId(),
      documentId: created.id,
      versionNumber: 1,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      action: 'UPLOAD',
      ipAddress: '127.0.0.1',
      correlationId: `demo-${Date.now()}`,
      createdAt: created.createdAt,
    });
    appendAudit({
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_BINARY_UPLOAD',
      entityType: 'vault_documents',
      entityId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      summaryLo: `ອັບໂຫຼດເອກະສານປອດໄພ ${created.docCode} (${created.classification})`,
      summaryEn: `Uploaded secure vault document ${created.docCode} (${created.classification})`,
    });
    return created;
  },
  uploadVaultDocumentVersion(docId: string, file: { name: string; type: string; size: number }) {
    const actor = getDemoCurrentUser();
    const target = state.vaultDocuments.find((d) => d.id === docId);
    if (!target) throw new Error('Vault document not found');
    const nextVer = (target.currentVersionNumber ?? 1) + 1;
    const raw = `${file.name}|${nextVer}|${Date.now()}`;
    let hash = '';
    for (let i = 0; i < 64; i++) {
      hash += ((raw.charCodeAt(i % raw.length) * (i + 13)) % 16).toString(16);
    }
    const ver: VaultDocumentVersionRecord = {
      id: makeId(),
      documentId: docId,
      versionNumber: nextVer,
      fileName: file.name,
      detectedMimeType: file.type || 'application/pdf',
      fileSizeBytes: file.size,
      sha256Checksum: hash,
      storageProvider: 'LOCAL_PRIVATE_ENCRYPTED',
      scanStatus: 'EXTERNAL_AV_BLOCKED',
      scanNotes: 'New version uploaded in demo preview.',
      status: 'ACTIVE',
      createdAt: nowIso(),
    };
    state.vaultVersions.unshift(ver);
    const updated: VaultDocumentRecord = {
      ...target,
      fileName: file.name,
      mimeType: ver.detectedMimeType,
      fileSizeBytes: file.size,
      sha256Checksum: hash,
      currentVersionNumber: nextVer,
      hasBinaryFile: true,
      version: target.version + 1,
      updatedAt: nowIso(),
    };
    state.vaultDocuments = state.vaultDocuments.map((d) => (d.id === docId ? updated : d));
    state.vaultAccessLogs.unshift({
      id: makeId(),
      documentId: docId,
      versionNumber: nextVer,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      action: 'UPLOAD',
      ipAddress: '127.0.0.1',
      correlationId: `demo-${Date.now()}`,
      createdAt: nowIso(),
    });
    return { document: updated, version: ver };
  },
  quarantineVaultDocument(id: string, quarantine: boolean, reason: string): VaultDocumentRecord {
    const actor = getDemoCurrentUser();
    const target = state.vaultDocuments.find((d) => d.id === id);
    if (!target) throw new Error('Vault document not found');
    const updated: VaultDocumentRecord = {
      ...target,
      status: quarantine ? 'QUARANTINED' : 'ACTIVE',
      scanStatus: quarantine ? 'QUARANTINED' : 'CLEAN_STATIC_CHECKS',
      quarantineReason: quarantine ? reason : null,
      version: target.version + 1,
      updatedAt: nowIso(),
    };
    state.vaultDocuments = state.vaultDocuments.map((d) => (d.id === id ? updated : d));
    state.vaultAccessLogs.unshift({
      id: makeId(),
      documentId: id,
      versionNumber: target.currentVersionNumber ?? 1,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      action: quarantine ? 'QUARANTINE' : 'RELEASE_QUARANTINE',
      ipAddress: '127.0.0.1',
      correlationId: `demo-${Date.now()}`,
      createdAt: nowIso(),
    });
    return updated;
  },
  recordDemoDownload(docId: string, disposition: 'attachment' | 'inline') {
    const actor = getDemoCurrentUser();
    const target = state.vaultDocuments.find((d) => d.id === docId);
    if (!target) throw new Error('Vault document not found');
    if (target.status === 'QUARANTINED') {
      throw new Error('This document is quarantined and cannot be downloaded.');
    }
    state.vaultAccessLogs.unshift({
      id: makeId(),
      documentId: docId,
      versionNumber: target.currentVersionNumber ?? 1,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      action: disposition === 'inline' ? 'PREVIEW' : 'DOWNLOAD',
      ipAddress: '127.0.0.1',
      correlationId: `demo-${Date.now()}`,
      createdAt: nowIso(),
    });
    return {
      token: 'demo-preview-token',
      downloadUrl: '',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      versionNumber: target.currentVersionNumber ?? 1,
    };
  },
  updateVaultDocument(
    id: string,
    data: {
      classification?: DocumentClassification;
      description?: string;
      retentionUntil?: string | null;
      status?: 'ACTIVE' | 'ARCHIVED';
    },
  ): VaultDocumentRecord {
    const target = state.vaultDocuments.find((d) => d.id === id);
    if (!target) throw new Error('Vault document not found');
    const updated: VaultDocumentRecord = {
      ...target,
      classification: data.classification ?? target.classification,
      description: data.description ?? target.description,
      retentionUntil: data.retentionUntil !== undefined ? data.retentionUntil : target.retentionUntil,
      status: data.status ?? target.status,
      archivedAt: data.status === 'ARCHIVED' ? nowIso() : data.status === 'ACTIVE' ? null : target.archivedAt,
      version: target.version + 1,
      updatedAt: nowIso(),
    };
    state.vaultDocuments = state.vaultDocuments.map((d) => (d.id === id ? updated : d));
    appendAudit({
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_DOC_UPDATE',
      entityType: 'vault_documents',
      entityId: updated.id,
      summaryLo: `ປັບປຸງເອກະສານ ${updated.docCode} (${updated.classification})`,
      summaryEn: `Updated vault document ${updated.docCode} (${updated.classification})`,
    });
    return updated;
  },
  deleteVaultDocument(id: string) {
    const target = state.vaultDocuments.find((d) => d.id === id);
    if (!target) throw new Error('Vault document not found');
    state.vaultDocuments = state.vaultDocuments.filter((d) => d.id !== id);
    appendAudit({
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_DOC_DELETE',
      entityType: 'vault_documents',
      entityId: target.id,
      summaryLo: `ລຶບເອກະສານ ${target.docCode}`,
      summaryEn: `Deleted vault document ${target.docCode}`,
    });
  },
  // --- Phase 2: Meeting Management ---
  listMeetings: () => [...state.meetings],
  createMeeting(data: {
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
  }): MeetingRecord {
    if (data.meetingUrl && !/^https:\/\//i.test(data.meetingUrl)) {
      throw new Error('Meeting URL must use https://');
    }
    const actor = getDemoCurrentUser();
    const created: MeetingRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      officeId: data.officeId,
      departmentId: data.departmentId,
      meetingCode: `MTG-2026-${String(state.meetings.length + 1).padStart(4, '0')}`,
      titleLo: data.titleLo,
      titleEn: data.titleEn,
      meetingType: data.meetingType,
      scheduledStart: data.scheduledStart,
      scheduledEnd: data.scheduledEnd,
      location: data.location,
      meetingUrl: data.meetingUrl,
      chairpersonName: data.chairpersonName,
      attendeesText: data.attendeesText,
      agenda: data.agenda,
      minutes: data.minutes ?? '',
      actionItemsJson: data.actionItemsJson ?? [],
      organizerUserId: actor.id,
      status: 'SCHEDULED',
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.meetings = [created, ...state.meetings];
    appendAudit({
      module: 'MEETINGS',
      action: 'MEETING_CREATE',
      entityType: 'meetings',
      entityId: created.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      summaryLo: `ນັດໝາຍກອງປະຊຸມ ${created.meetingCode}: ${created.titleLo}`,
      summaryEn: `Scheduled meeting ${created.meetingCode}: ${created.titleEn}`,
    });
    return created;
  },
  updateMeeting(
    id: string,
    data: {
      status?: MeetingStatus;
      agenda?: string;
      minutes?: string;
      actionItemsJson?: MeetingActionItem[];
    },
  ): MeetingRecord {
    const target = state.meetings.find((m) => m.id === id);
    if (!target) throw new Error('Meeting not found');
    const updated: MeetingRecord = {
      ...target,
      status: data.status ?? target.status,
      agenda: data.agenda ?? target.agenda,
      minutes: data.minutes ?? target.minutes,
      actionItemsJson: data.actionItemsJson ?? target.actionItemsJson,
      version: target.version + 1,
      updatedAt: nowIso(),
    };
    state.meetings = state.meetings.map((m) => (m.id === id ? updated : m));
    appendAudit({
      module: 'MEETINGS',
      action: 'MEETING_UPDATE',
      entityType: 'meetings',
      entityId: updated.id,
      summaryLo: `ອັບເດດບົດບັນທຶກກອງປະຊຸມ ${updated.meetingCode} (${updated.status})`,
      summaryEn: `Updated meeting ${updated.meetingCode} (${updated.status})`,
    });
    return updated;
  },
  deleteMeeting(id: string) {
    const target = state.meetings.find((m) => m.id === id);
    if (!target) throw new Error('Meeting not found');
    state.meetings = state.meetings.filter((m) => m.id !== id);
    appendAudit({
      module: 'MEETINGS',
      action: 'MEETING_DELETE',
      entityType: 'meetings',
      entityId: target.id,
      summaryLo: `ລຶບກອງປະຊຸມ ${target.meetingCode}`,
      summaryEn: `Deleted meeting ${target.meetingCode}`,
    });
  },
  // --- Phase 2: Notification Center ---
  listNotifications: () => {
    const actor = getDemoCurrentUser();
    return state.notifications.filter((n) => n.recipientUserId === actor.id);
  },
  createNotification(data: {
    departmentId?: string | null;
    officeId?: string | null;
    category: NotificationCategory;
    severity: NotificationSeverity;
    titleLo: string;
    titleEn: string;
    messageLo: string;
    messageEn: string;
    targetRoute?: string;
  }): { sentCount: number } {
    const actor = getDemoCurrentUser();
    const created: NotificationRecord = {
      id: makeId(),
      organizationId: ORG_ID,
      officeId: data.officeId ?? actor.officeId,
      departmentId: data.departmentId ?? null,
      recipientUserId: actor.id,
      category: data.category,
      severity: data.severity,
      titleLo: data.titleLo,
      titleEn: data.titleEn,
      messageLo: data.messageLo,
      messageEn: data.messageEn,
      targetRoute: data.targetRoute ?? 'notifications',
      entityType: null,
      entityId: null,
      isRead: false,
      readAt: null,
      status: 'ACTIVE',
      createdAt: nowIso(),
    };
    state.notifications = [created, ...state.notifications];
    appendAudit({
      module: 'NOTIFICATIONS',
      action: 'NOTIFICATION_BROADCAST',
      entityType: 'notifications',
      entityId: created.id,
      summaryLo: `ສົ່ງແຈ້ງເຕືອນ: ${created.titleLo}`,
      summaryEn: `Sent notification: ${created.titleEn}`,
    });
    return { sentCount: 1 };
  },
  markNotificationRead(id: string): NotificationRecord {
    const actor = getDemoCurrentUser();
    const target = state.notifications.find((n) => n.id === id);
    if (!target) throw new Error('Notification not found');
    if (target.recipientUserId !== actor.id) throw new Error('Forbidden');
    const updated: NotificationRecord = { ...target, isRead: true, readAt: nowIso() };
    state.notifications = state.notifications.map((n) => (n.id === id ? updated : n));
    return updated;
  },
  markAllNotificationsRead(): { updatedCount: number } {
    const actor = getDemoCurrentUser();
    let count = 0;
    const ts = nowIso();
    state.notifications = state.notifications.map((n) => {
      if (n.recipientUserId === actor.id && !n.isRead) {
        count += 1;
        return { ...n, isRead: true, readAt: ts };
      }
      return n;
    });
    return { updatedCount: count };
  },
  listAuditLogs: () => [...state.audits],
  recordAuditEvent(params: {
    module: string;
    action: string;
    entityType: string;
    entityId: string;
    summaryLo: string;
    summaryEn: string;
    officeId?: string | null;
    departmentId?: string | null;
    metadataJson?: Record<string, unknown>;
  }) {
    appendAudit(params);
  },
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
