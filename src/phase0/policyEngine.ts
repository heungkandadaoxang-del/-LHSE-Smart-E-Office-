export type RoleCode =
  | 'EMPLOYEE'
  | 'DEPT_MANAGER'
  | 'HR_OFFICER'
  | 'HR_MANAGER'
  | 'PAYROLL_OFFICER'
  | 'FINANCE_OFFICER'
  | 'FINANCE_MANAGER'
  | 'FLY_ASH_SUPERVISOR'
  | 'PROCUREMENT_OFFICER'
  | 'PROJECT_MANAGER'
  | 'EXECUTIVE_MD'
  | 'INTERNAL_AUDITOR'
  | 'SUPER_ADMIN';

export type PermissionCode =
  | 'employee.read.self'
  | 'employee.read.department'
  | 'employee.manage'
  | 'attendance.read.self'
  | 'attendance.correct'
  | 'leave.create'
  | 'leave.approve.department'
  | 'payroll.prepare'
  | 'payroll.approve'
  | 'finance.read'
  | 'finance.post'
  | 'procurement.request'
  | 'procurement.approve'
  | 'flyash.operate'
  | 'flyash.approve'
  | 'document.read.confidential'
  | 'audit.read'
  | 'audit.manage'
  | 'system.manage';

export type SensitivityLevel = 'PUBLIC' | 'INTERNAL' | 'RESTRICTED' | 'CONFIDENTIAL';

export interface RoleDefinition {
  code: RoleCode;
  nameLo: string;
  nameEn: string;
  isPrivileged: boolean;
  defaultScope: 'SELF' | 'DEPT_OFFICE' | 'ORG';
  permissions: PermissionCode[];
}

export interface PermissionDefinition {
  code: PermissionCode;
  module: string;
  sensitivity: SensitivityLevel;
  isMutation: boolean;
  isHighRiskApproval: boolean;
  labelLo: string;
  labelEn: string;
}

export interface AccessEvaluationRequest {
  role: RoleCode;
  permission: PermissionCode;
  actorUserId: string;
  resourceOwnerUserId?: string;
  actorDepartmentCode: string;
  resourceDepartmentCode?: string;
  actorOfficeCode: string;
  resourceOfficeCode?: string;
  isSelfApprovalAttempt?: boolean;
  sameActorPreparedPayroll?: boolean;
  mfaVerified?: boolean;
}

export interface AccessEvaluationResult {
  allowed: boolean;
  reasonCode:
    | 'ALLOWED'
    | 'DENY_DEFAULT'
    | 'DENY_SOD_SUPER_ADMIN_ISOLATION'
    | 'DENY_SOD_AUDITOR_READ_ONLY'
    | 'DENY_SOD_SELF_APPROVAL'
    | 'DENY_SOD_PAYROLL_PREPARE_APPROVE_SPLIT'
    | 'DENY_MFA_REQUIRED'
    | 'DENY_SCOPE_MISMATCH'
    | 'DENY_OWNERSHIP_MISMATCH';
  messageLo: string;
  messageEn: string;
  policyRef: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  { code: 'employee.read.self', module: 'HR', sensitivity: 'INTERNAL', isMutation: false, isHighRiskApproval: false, labelLo: 'ເບິ່ງຂໍ້ມູນພະນັກງານຕົນເອງ', labelEn: 'Read own employee record' },
  { code: 'employee.read.department', module: 'HR', sensitivity: 'RESTRICTED', isMutation: false, isHighRiskApproval: false, labelLo: 'ເບິ່ງຂໍ້ມູນພະນັກງານໃນພະແນກ', labelEn: 'Read department employees' },
  { code: 'employee.manage', module: 'HR', sensitivity: 'RESTRICTED', isMutation: true, isHighRiskApproval: false, labelLo: 'ຈັດການຂໍ້ມູນ ແລະ ການຍ້າຍພະນັກງານ', labelEn: 'Manage employees & transfers' },
  { code: 'attendance.read.self', module: 'HR', sensitivity: 'INTERNAL', isMutation: false, isHighRiskApproval: false, labelLo: 'ເບິ່ງປະຫວັດເຂົ້າ-ອອກວຽກຕົນເອງ', labelEn: 'Read own attendance' },
  { code: 'attendance.correct', module: 'HR', sensitivity: 'RESTRICTED', isMutation: true, isHighRiskApproval: true, labelLo: 'ແກ້ໄຂ/ປັບປຸງເວລາເຂົ້າ-ອອກວຽກ', labelEn: 'Correct attendance records' },
  { code: 'leave.create', module: 'HR', sensitivity: 'INTERNAL', isMutation: true, isHighRiskApproval: false, labelLo: 'ສ້າງຄຳຂໍລາພັກ/OT', labelEn: 'Create leave/OT request' },
  { code: 'leave.approve.department', module: 'HR', sensitivity: 'RESTRICTED', isMutation: true, isHighRiskApproval: true, labelLo: 'ອະນຸມັດລາພັກລະດັບພະແນກ', labelEn: 'Approve department leave' },
  { code: 'payroll.prepare', module: 'Payroll', sensitivity: 'CONFIDENTIAL', isMutation: true, isHighRiskApproval: false, labelLo: 'ຈັດກຽມຄິດໄລ່ເງິນເດືອນ', labelEn: 'Prepare payroll run' },
  { code: 'payroll.approve', module: 'Payroll', sensitivity: 'CONFIDENTIAL', isMutation: true, isHighRiskApproval: true, labelLo: 'ອະນຸມັດເງິນເດືອນ ແລະ ປ່ອຍ Payslip', labelEn: 'Approve payroll & release payslips' },
  { code: 'finance.read', module: 'Finance', sensitivity: 'RESTRICTED', isMutation: false, isHighRiskApproval: false, labelLo: 'ເບິ່ງຂໍ້ມູນບັນຊີ ແລະ ການເງິນ', labelEn: 'Read finance & ledger data' },
  { code: 'finance.post', module: 'Finance', sensitivity: 'CONFIDENTIAL', isMutation: true, isHighRiskApproval: true, labelLo: 'ບັນທຶກ/Post ລາຍການບັນຊີຄູ່ (GL)', labelEn: 'Post double-entry GL journals' },
  { code: 'procurement.request', module: 'Procurement', sensitivity: 'INTERNAL', isMutation: true, isHighRiskApproval: false, labelLo: 'ສ້າງໃບຂໍຈັດຊື້ (PR)', labelEn: 'Create purchase request' },
  { code: 'procurement.approve', module: 'Procurement', sensitivity: 'RESTRICTED', isMutation: true, isHighRiskApproval: true, labelLo: 'ອະນຸມັດການຈັດຊື້ (PR/PO)', labelEn: 'Approve procurement PR/PO' },
  { code: 'flyash.operate', module: 'Fly Ash', sensitivity: 'INTERNAL', isMutation: true, isHighRiskApproval: false, labelLo: 'ບັນທຶກຮັບ-ຈ່າຍຂີ້ເທົ່າລອຍ ແລະ ຕາຊັ່ງ', labelEn: 'Operate fly ash & weighbridge' },
  { code: 'flyash.approve', module: 'Fly Ash', sensitivity: 'RESTRICTED', isMutation: true, isHighRiskApproval: true, labelLo: 'ອະນຸມັດແຜນຈັດສົ່ງ ແລະ ແກ້ໄຂນ້ຳໜັກ', labelEn: 'Approve fly ash dispatch/overrides' },
  { code: 'document.read.confidential', module: 'E-Document', sensitivity: 'CONFIDENTIAL', isMutation: false, isHighRiskApproval: false, labelLo: 'ເຂົ້າເຖິງເອກະສານຊັ້ນຄວາມລັບ', labelEn: 'Read confidential documents' },
  { code: 'audit.read', module: 'Audit', sensitivity: 'CONFIDENTIAL', isMutation: false, isHighRiskApproval: false, labelLo: 'ກວດສອບ ແລະ ອ່ານ Audit Trails ທຸກໂມດູນ', labelEn: 'Independent cross-module audit read' },
  { code: 'audit.manage', module: 'Audit', sensitivity: 'CONFIDENTIAL', isMutation: true, isHighRiskApproval: false, labelLo: 'ຈັດການແຜນກວດສອບ, ຂໍ້ຄົ້ນພົບ ແລະ CAPA', labelEn: 'Manage audit engagements & findings' },
  { code: 'system.manage', module: 'System', sensitivity: 'CONFIDENTIAL', isMutation: true, isHighRiskApproval: true, labelLo: 'ຄຸ້ມຄອງການຕັ້ງຄ່າລະບົບ, ຜູ້ໃຊ້ ແລະ ບົດບາດ', labelEn: 'Manage system config, users & roles' },
];

export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    code: 'EMPLOYEE',
    nameLo: 'ພະນັກງານທົ່ວໄປ',
    nameEn: 'Employee',
    isPrivileged: false,
    defaultScope: 'SELF',
    permissions: ['employee.read.self', 'attendance.read.self', 'leave.create', 'procurement.request'],
  },
  {
    code: 'DEPT_MANAGER',
    nameLo: 'ຫົວໜ້າພະແນກ',
    nameEn: 'Department Manager',
    isPrivileged: false,
    defaultScope: 'DEPT_OFFICE',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'attendance.read.self',
      'attendance.correct',
      'leave.create',
      'leave.approve.department',
      'procurement.request',
      'procurement.approve',
    ],
  },
  {
    code: 'HR_OFFICER',
    nameLo: 'ພະນັກງານ HR',
    nameEn: 'HR Officer',
    isPrivileged: false,
    defaultScope: 'ORG',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'employee.manage',
      'attendance.read.self',
      'attendance.correct',
      'leave.create',
    ],
  },
  {
    code: 'HR_MANAGER',
    nameLo: 'ຜູ້ຈັດການ HR',
    nameEn: 'HR Manager',
    isPrivileged: true,
    defaultScope: 'ORG',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'employee.manage',
      'attendance.read.self',
      'attendance.correct',
      'leave.create',
      'leave.approve.department',
      'payroll.prepare',
      'document.read.confidential',
    ],
  },
  {
    code: 'PAYROLL_OFFICER',
    nameLo: 'ພະນັກງານເງິນເດືອນ',
    nameEn: 'Payroll Officer',
    isPrivileged: true,
    defaultScope: 'ORG',
    permissions: ['employee.read.self', 'attendance.read.self', 'leave.create', 'payroll.prepare'],
  },
  {
    code: 'FINANCE_OFFICER',
    nameLo: 'ພະນັກງານບັນຊີ-ການເງິນ',
    nameEn: 'Finance Officer',
    isPrivileged: false,
    defaultScope: 'ORG',
    permissions: ['employee.read.self', 'attendance.read.self', 'leave.create', 'finance.read'],
  },
  {
    code: 'FINANCE_MANAGER',
    nameLo: 'ຜູ້ຈັດການບັນຊີ-ການເງິນ',
    nameEn: 'Finance Manager',
    isPrivileged: true,
    defaultScope: 'ORG',
    permissions: [
      'employee.read.self',
      'attendance.read.self',
      'leave.create',
      'finance.read',
      'finance.post',
      'payroll.approve',
      'procurement.approve',
      'document.read.confidential',
    ],
  },
  {
    code: 'FLY_ASH_SUPERVISOR',
    nameLo: 'ຫົວໜ້າໜ້າງານຂີ້ເທົ່າລອຍ (ຫົງສາ)',
    nameEn: 'Fly Ash Site Supervisor (Hongsa)',
    isPrivileged: false,
    defaultScope: 'DEPT_OFFICE',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'attendance.read.self',
      'attendance.correct',
      'leave.create',
      'leave.approve.department',
      'flyash.operate',
      'flyash.approve',
    ],
  },
  {
    code: 'PROCUREMENT_OFFICER',
    nameLo: 'ພະນັກງານຈັດຊື້',
    nameEn: 'Procurement Officer',
    isPrivileged: false,
    defaultScope: 'ORG',
    permissions: ['employee.read.self', 'attendance.read.self', 'leave.create', 'procurement.request'],
  },
  {
    code: 'PROJECT_MANAGER',
    nameLo: 'ຜູ້ຈັດການໂຄງການ',
    nameEn: 'Project Manager',
    isPrivileged: false,
    defaultScope: 'DEPT_OFFICE',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'attendance.read.self',
      'leave.create',
      'procurement.request',
    ],
  },
  {
    code: 'EXECUTIVE_MD',
    nameLo: 'ຜູ້ອຳນວຍການ / ຜູ້ບໍລິຫານລະດັບສູງ',
    nameEn: 'Executive / Managing Director',
    isPrivileged: true,
    defaultScope: 'ORG',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'attendance.read.self',
      'leave.approve.department',
      'payroll.approve',
      'finance.read',
      'procurement.approve',
      'flyash.approve',
      'document.read.confidential',
      'audit.read',
    ],
  },
  {
    code: 'INTERNAL_AUDITOR',
    nameLo: 'ຜູ້ກວດສອບພາຍໃນ',
    nameEn: 'Internal Auditor',
    isPrivileged: true,
    defaultScope: 'ORG',
    permissions: [
      'employee.read.self',
      'employee.read.department',
      'attendance.read.self',
      'finance.read',
      'document.read.confidential',
      'audit.read',
      'audit.manage',
    ],
  },
  {
    code: 'SUPER_ADMIN',
    nameLo: 'ຜູ້ດູແລລະບົບສູງສຸດ',
    nameEn: 'Super Admin',
    isPrivileged: true,
    defaultScope: 'ORG',
    permissions: ['employee.read.self', 'attendance.read.self', 'system.manage'],
  },
];

const SUPER_ADMIN_BLOCKED_PERMISSIONS: ReadonlySet<PermissionCode> = new Set([
  'finance.read',
  'finance.post',
  'payroll.prepare',
  'payroll.approve',
  'document.read.confidential',
  'employee.manage',
]);

export function evaluateAccessPolicy(req: AccessEvaluationRequest): AccessEvaluationResult {
  const roleDef = ROLE_DEFINITIONS.find((r) => r.code === req.role);
  const permDef = PERMISSION_CATALOG.find((p) => p.code === req.permission);

  if (!roleDef || !permDef) {
    return {
      allowed: false,
      reasonCode: 'DENY_DEFAULT',
      messageLo: 'ປະຕິເສດໂດຍຄ່າເລີ່ມຕົ້ນ: ບໍ່ພົບບົດບາດ ຫຼື ສິດທີ່ຮ້ອງຂໍ',
      messageEn: 'Denied by default: unknown role or permission.',
      policyRef: 'RBAC-DEFAULT-DENY',
    };
  }

  // SOD-02: Super Admin domain isolation
  if (req.role === 'SUPER_ADMIN' && SUPER_ADMIN_BLOCKED_PERMISSIONS.has(req.permission)) {
    return {
      allowed: false,
      reasonCode: 'DENY_SOD_SUPER_ADMIN_ISOLATION',
      messageLo: 'ຖືກບລັອກໂດຍ SOD-02: Super Admin ບໍ່ໄດ້ຮັບສິດເຂົ້າເຖິງການເງິນ, ເງິນເດືອນ ຫຼື ຂໍ້ມູນລັບ HR ໂດຍອັດຕະໂນມັດ',
      messageEn: 'Blocked by SOD-02: Super Admin does not automatically receive Finance, Payroll, or Confidential HR access.',
      policyRef: 'SOD-02',
    };
  }

  // SOD-03: Internal Auditor strict read-only on business records (only audit.manage permitted for audit working papers)
  if (req.role === 'INTERNAL_AUDITOR' && permDef.isMutation && req.permission !== 'audit.manage') {
    return {
      allowed: false,
      reasonCode: 'DENY_SOD_AUDITOR_READ_ONLY',
      messageLo: 'ຖືກບລັອກໂດຍ SOD-03: ຜູ້ກວດສອບພາຍໃນມີສິດອ່ານເທົ່ານັ້ນ ບໍ່ສາມາດແກ້ໄຂ ຫຼື ອະນຸມັດຂໍ້ມູນທຸລະກິດ',
      messageEn: 'Blocked by SOD-03: Internal Auditor has independent read access and zero business-record mutation privileges.',
      policyRef: 'SOD-03',
    };
  }

  // Deny by default if permission not granted to role
  if (!roleDef.permissions.includes(req.permission)) {
    return {
      allowed: false,
      reasonCode: 'DENY_DEFAULT',
      messageLo: `ປະຕິເສດໂດຍຄ່າເລີ່ມຕົ້ນ: ບົດບາດ ${roleDef.nameLo} ບໍ່ມີສິດ ${req.permission}`,
      messageEn: `Denied by default: role ${roleDef.nameEn} is not granted ${req.permission}.`,
      policyRef: 'RBAC-DEFAULT-DENY',
    };
  }

  // MFA requirement for privileged roles on confidential/high-risk actions
  if (roleDef.isPrivileged && (permDef.sensitivity === 'CONFIDENTIAL' || permDef.isHighRiskApproval) && req.mfaVerified === false) {
    return {
      allowed: false,
      reasonCode: 'DENY_MFA_REQUIRED',
      messageLo: 'ຕ້ອງຢືນຢັນ MFA (TOTP) ສຳລັບບັນຊີສິດສູງກ່ອນດຳເນີນການທີ່ມີຄວາມສ່ຽງສູງ',
      messageEn: 'MFA verification is mandatory for privileged accounts performing confidential or high-risk actions.',
      policyRef: 'ASVS-L3-MFA',
    };
  }

  // SOD-01: No self-approval on high-risk requests
  const isSelf =
    req.isSelfApprovalAttempt === true ||
    (req.resourceOwnerUserId !== undefined && req.resourceOwnerUserId === req.actorUserId);
  if (permDef.isHighRiskApproval && isSelf) {
    return {
      allowed: false,
      reasonCode: 'DENY_SOD_SELF_APPROVAL',
      messageLo: 'ຖືກບລັອກໂດຍ SOD-01: ຫ້າມຜູ້ໃຊ້ອະນຸມັດຄຳຂໍທີ່ມີຄວາມສ່ຽງສູງຂອງຕົນເອງ',
      messageEn: 'Blocked by SOD-01: users may not approve their own high-risk requests.',
      policyRef: 'SOD-01',
    };
  }

  // SOD-04: Payroll prepare vs approve split
  if (req.permission === 'payroll.approve' && req.sameActorPreparedPayroll === true) {
    return {
      allowed: false,
      reasonCode: 'DENY_SOD_PAYROLL_PREPARE_APPROVE_SPLIT',
      messageLo: 'ຖືກບລັອກໂດຍ SOD-04: ຜູ້ຈັດກຽມເງິນເດືອນບໍ່ສາມາດອະນຸມັດຮອບເງິນເດືອນດຽວກັນໄດ້',
      messageEn: 'Blocked by SOD-04: the payroll preparer cannot approve the same payroll run.',
      policyRef: 'SOD-04',
    };
  }

  // Self-only ownership check
  if (
    (req.permission === 'employee.read.self' || req.permission === 'attendance.read.self') &&
    req.resourceOwnerUserId !== undefined &&
    req.resourceOwnerUserId !== req.actorUserId
  ) {
    return {
      allowed: false,
      reasonCode: 'DENY_OWNERSHIP_MISMATCH',
      messageLo: 'ປະຕິເສດ: ສິດ .self ອະນຸຍາດໃຫ້ເຂົ້າເຖິງສະເພາະຂໍ້ມູນຂອງຕົນເອງເທົ່ານັ້ນ (IDOR Protection)',
      messageEn: 'Denied: .self permission permits access only to records owned by the actor (IDOR protection).',
      policyRef: 'ABAC-OWNERSHIP',
    };
  }

  // Department & Office scope check for DEPT_OFFICE roles
  if (roleDef.defaultScope === 'DEPT_OFFICE') {
    const deptMismatch =
      req.resourceDepartmentCode !== undefined &&
      req.resourceDepartmentCode !== req.actorDepartmentCode;
    const officeMismatch =
      req.resourceOfficeCode !== undefined && req.resourceOfficeCode !== req.actorOfficeCode;
    if (deptMismatch || officeMismatch) {
      return {
        allowed: false,
        reasonCode: 'DENY_SCOPE_MISMATCH',
        messageLo: 'ປະຕິເສດຂອບເຂດ: ບົດບາດນີ້ຈຳກັດສະເພາະພະແນກ ແລະ ຫ້ອງການທີ່ໄດ້ຮັບມອບໝາຍເທົ່ານັ້ນ',
        messageEn: 'Denied by scope policy: role is restricted to its assigned department and office location.',
        policyRef: 'ABAC-SCOPE',
      };
    }
  }

  return {
    allowed: true,
    reasonCode: 'ALLOWED',
    messageLo: `ອະນຸຍາດ: ຜ່ານການກວດສອບ RBAC/ABAC ແລະ SoD ສຳລັບ ${req.permission}`,
    messageEn: `Allowed: passed RBAC/ABAC and SoD policy checks for ${req.permission}.`,
    policyRef: 'POLICY-PASS',
  };
}
