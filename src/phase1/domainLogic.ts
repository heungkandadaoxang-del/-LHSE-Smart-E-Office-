import { evaluateAccessPolicy, PermissionCode, RoleCode } from '../phase0/policyEngine.ts';
import {
  validateWorkflowTransition,
  WORKFLOW_TRANSITIONS,
  WorkflowAction,
  WorkflowStatus,
} from '../phase0/workflowEngine.ts';

export type AssignmentChangeType =
  | 'HIRE'
  | 'OFFICE_TRANSFER'
  | 'DEPT_REASSIGNMENT'
  | 'POSITION_CHANGE'
  | 'MANAGER_CHANGE';

export interface TransferValidationInput {
  currentOfficeId: string;
  currentDepartmentId: string;
  currentPositionLo: string;
  currentPositionEn: string;
  currentReportingManagerId: string | null;
  nextOfficeId: string;
  nextDepartmentId: string;
  nextPositionLo: string;
  nextPositionEn: string;
  nextReportingManagerId: string | null;
  effectiveDate: string;
  reason: string;
}

export interface TransferValidationResult {
  valid: boolean;
  changeType?: AssignmentChangeType;
  errorLo?: string;
  errorEn?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL_LAK_RE = /^\d{1,15}(\.\d{1,2})?$/;

export function validateTransferInput(input: TransferValidationInput): TransferValidationResult {
  if (!ISO_DATE_RE.test(input.effectiveDate)) {
    return {
      valid: false,
      errorLo: 'ວັນທີມີຜົນບັງຄັບໃຊ້ຕ້ອງເປັນຮູບແບບ YYYY-MM-DD',
      errorEn: 'Effective date must use YYYY-MM-DD format.',
    };
  }

  if (input.reason.trim().length < 5) {
    return {
      valid: false,
      errorLo: 'ກະລຸນາລະບຸເຫດຜົນການປ່ຽນແປງຢ່າງໜ້ອຍ 5 ຕົວອັກສອນ',
      errorEn: 'Please provide a transfer reason of at least 5 characters.',
    };
  }

  const officeChanged = input.currentOfficeId !== input.nextOfficeId;
  const deptChanged = input.currentDepartmentId !== input.nextDepartmentId;
  const positionChanged =
    input.currentPositionLo.trim() !== input.nextPositionLo.trim() ||
    input.currentPositionEn.trim() !== input.nextPositionEn.trim();
  const managerChanged =
    (input.currentReportingManagerId ?? null) !== (input.nextReportingManagerId ?? null);

  if (!officeChanged && !deptChanged && !positionChanged && !managerChanged) {
    return {
      valid: false,
      errorLo: 'ຕ້ອງມີການປ່ຽນແປງຢ່າງໜ້ອຍ 1 ລາຍການ (ຫ້ອງການ, ພະແນກ, ຕຳແໜ່ງ ຫຼື ຜູ້ບັງຄັບບັນຊາ)',
      errorEn: 'At least one field (office, department, position, or manager) must change.',
    };
  }

  let changeType: AssignmentChangeType = 'POSITION_CHANGE';
  if (officeChanged) changeType = 'OFFICE_TRANSFER';
  else if (deptChanged) changeType = 'DEPT_REASSIGNMENT';
  else if (positionChanged) changeType = 'POSITION_CHANGE';
  else if (managerChanged) changeType = 'MANAGER_CHANGE';

  return { valid: true, changeType };
}

export function validateLakAmount(raw: string | null | undefined): {
  valid: boolean;
  normalized: string | null;
} {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return { valid: true, normalized: null };
  }
  const cleaned = raw.trim().replace(/,/g, '');
  if (!DECIMAL_LAK_RE.test(cleaned)) {
    return { valid: false, normalized: null };
  }
  const [intPart, decPart = '00'] = cleaned.split('.');
  return { valid: true, normalized: `${intPart}.${decPart.padEnd(2, '0')}` };
}

export function formatLakCurrency(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  const str = typeof amount === 'number' ? amount.toFixed(2) : String(amount).trim();
  if (!DECIMAL_LAK_RE.test(str)) return str;
  const [intPart, decPart] = str.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart && decPart !== '00' ? `${formattedInt}.${decPart} LAK` : `${formattedInt} LAK`;
}

export function canActorPerformPermission(params: {
  role: RoleCode;
  permission: PermissionCode;
  actorUserId: string;
  resourceOwnerUserId?: string;
  actorDepartmentCode: string;
  resourceDepartmentCode?: string;
  actorOfficeCode: string;
  resourceOfficeCode?: string;
  isSelfApprovalAttempt?: boolean;
  mfaVerified?: boolean;
}) {
  return evaluateAccessPolicy(params);
}

export const WORKFLOW_APPROVER_ROLES_LIST: RoleCode[] = [
  'EXECUTIVE_MD',
  'DEPT_MANAGER',
  'HR_MANAGER',
  'FINANCE_MANAGER',
  'FLY_ASH_SUPERVISOR',
  'PROJECT_MANAGER',
];

export function validateServerWorkflowAction(params: {
  role: RoleCode;
  actorUserId: string;
  requesterUserId: string | null;
  currentStatus: WorkflowStatus;
  action: WorkflowAction;
  reason?: string;
  mfaVerified?: boolean;
}) {
  // SOD-03: Internal Auditor is strictly read-only on business workflows
  if (params.role === 'INTERNAL_AUDITOR') {
    return {
      allowed: false,
      code: 'DENY_SOD_AUDITOR_READ_ONLY',
      messageLo: 'ຖືກບລັອກໂດຍ SOD-03: ຜູ້ກວດສອບພາຍໃນບໍ່ສາມາດອະນຸມັດ ຫຼື ແກ້ໄຂຄຳຂໍທຸລະກິດ',
      messageEn: 'Blocked by SOD-03: Internal Auditor cannot approve or mutate business workflows.',
    };
  }

  // SOD-01: Block self-approval on approval actions
  const isSelf = params.requesterUserId !== null && params.requesterUserId === params.actorUserId;
  if ((params.action === 'APPROVE' || params.action === 'COMPLETE') && isSelf) {
    return {
      allowed: false,
      code: 'DENY_SOD_SELF_APPROVAL',
      messageLo: 'ຖືກບລັອກໂດຍ SOD-01: ຫ້າມຜູ້ສ້າງຄຳຂໍອະນຸມັດຄຳຂໍຂອງຕົນເອງ',
      messageEn: 'Blocked by SOD-01: requesters may not approve their own requests.',
    };
  }

  // Real MFA gate on sensitive workflow decisions (APPROVE / REJECT / COMPLETE)
  if (
    (params.action === 'APPROVE' || params.action === 'REJECT' || params.action === 'COMPLETE') &&
    params.mfaVerified !== true
  ) {
    return {
      allowed: false,
      code: 'DENY_MFA_REQUIRED',
      messageLo: 'ຕ້ອງຢືນຢັນຕົວຕົນ 2 ຂັ້ນຕອນ (MFA TOTP) ກ່ອນອະນຸມັດ ຫຼື ປະຕິເສດຄຳຂໍ',
      messageEn: 'Real MFA verification (TOTP / 2FA) is required before approving, rejecting, or completing requests.',
    };
  }

  const rule = WORKFLOW_TRANSITIONS.find(
    (t) => t.from === params.currentStatus && t.action === params.action,
  );
  if (!rule) {
    return {
      allowed: false,
      code: 'INVALID_TRANSITION',
      messageLo: `ບໍ່ອະນຸຍາດການດຳເນີນການ ${params.action} ຈາກສະຖານະ ${params.currentStatus}`,
      messageEn: `Action ${params.action} is not permitted from status ${params.currentStatus}.`,
    };
  }

  const transition = validateWorkflowTransition({
    from: params.currentStatus,
    to: rule.to,
    reason: params.reason,
    idempotencyKey: `wf-${params.actorUserId}-${Date.now()}`,
  });

  if (!transition.valid) {
    return {
      allowed: false,
      code: transition.errorCode ?? 'INVALID_TRANSITION',
      messageLo: transition.messageLo,
      messageEn: transition.messageEn,
    };
  }

  return {
    allowed: true,
    code: 'ALLOWED',
    nextStatus: rule.to,
    messageLo: transition.messageLo,
    messageEn: transition.messageEn,
  };
}

export interface DepartmentCapacitySummary {
  code: string;
  nameLo: string;
  nameEn: string;
  headcountTarget: number;
  activeCount: number;
  utilizationPercent: number;
}

export function buildDepartmentCapacityRows(
  departments: Array<{ id: string; code: string; nameLo: string; nameEn: string; headcountTarget: number }>,
  employees: Array<{ departmentId: string; status: string }>,
): DepartmentCapacitySummary[] {
  const counts = new Map<string, number>();
  for (const emp of employees) {
    if (emp.status === 'ACTIVE') {
      counts.set(emp.departmentId, (counts.get(emp.departmentId) ?? 0) + 1);
    }
  }
  return departments.map((dept) => {
    const activeCount = counts.get(dept.id) ?? 0;
    const utilizationPercent =
      dept.headcountTarget > 0 ? Math.min(100, Math.round((activeCount / dept.headcountTarget) * 100)) : 0;
    return {
      code: dept.code,
      nameLo: dept.nameLo,
      nameEn: dept.nameEn,
      headcountTarget: dept.headcountTarget,
      activeCount,
      utilizationPercent,
    };
  });
}
