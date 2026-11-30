export type WorkflowStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'COMPLETED'
  | 'RETURNED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export type WorkflowAction =
  | 'SUBMIT'
  | 'CLAIM_REVIEW'
  | 'APPROVE'
  | 'RETURN'
  | 'REJECT'
  | 'RESUBMIT'
  | 'COMPLETE'
  | 'CANCEL'
  | 'PRIVILEGED_CANCEL'
  | 'EXPIRE';

export interface WorkflowTransitionSpec {
  from: WorkflowStatus;
  to: WorkflowStatus;
  action: WorkflowAction;
  requiresReason: boolean;
  requiresIdempotencyKey: boolean;
  sweetAlertHelper: string;
  actorRuleLo: string;
  actorRuleEn: string;
}

export interface TransitionValidationInput {
  from: WorkflowStatus;
  to: WorkflowStatus;
  reason?: string;
  idempotencyKey?: string;
}

export interface TransitionValidationResult {
  valid: boolean;
  errorCode?: 'INVALID_TRANSITION' | 'REASON_REQUIRED' | 'IDEMPOTENCY_KEY_REQUIRED';
  matchedRule?: WorkflowTransitionSpec;
  messageLo: string;
  messageEn: string;
}

export const WORKFLOW_STATUSES: {
  status: WorkflowStatus;
  category: 'PRIMARY' | 'ALTERNATIVE';
  terminal: boolean;
  labelLo: string;
  labelEn: string;
}[] = [
  { status: 'DRAFT', category: 'PRIMARY', terminal: false, labelLo: 'ຮ່າງເອກະສານ', labelEn: 'Draft' },
  { status: 'SUBMITTED', category: 'PRIMARY', terminal: false, labelLo: 'ສົ່ງຄຳຂໍແລ້ວ', labelEn: 'Submitted' },
  { status: 'UNDER_REVIEW', category: 'PRIMARY', terminal: false, labelLo: 'ກຳລັງພິຈາລະນາ', labelEn: 'Under Review' },
  { status: 'APPROVED', category: 'PRIMARY', terminal: false, labelLo: 'ອະນຸມັດແລ້ວ', labelEn: 'Approved' },
  { status: 'COMPLETED', category: 'PRIMARY', terminal: true, labelLo: 'ສຳເລັດສົມບູນ', labelEn: 'Completed' },
  { status: 'RETURNED', category: 'ALTERNATIVE', terminal: false, labelLo: 'ສົ່ງຄືນແກ້ໄຂ', labelEn: 'Returned' },
  { status: 'REJECTED', category: 'ALTERNATIVE', terminal: true, labelLo: 'ປະຕິເສດ', labelEn: 'Rejected' },
  { status: 'CANCELLED', category: 'ALTERNATIVE', terminal: true, labelLo: 'ຍົກເລີກ', labelEn: 'Cancelled' },
  { status: 'EXPIRED', category: 'ALTERNATIVE', terminal: true, labelLo: 'ໝົດກຳນົດ SLA', labelEn: 'Expired' },
];

export const WORKFLOW_TRANSITIONS: WorkflowTransitionSpec[] = [
  {
    from: 'DRAFT',
    to: 'SUBMITTED',
    action: 'SUBMIT',
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmSubmit',
    actorRuleLo: 'ຜູ້ສ້າງຄຳຂໍ ຫຼື ຜູ້ໄດ້ຮັບມອບໝາຍ',
    actorRuleEn: 'Requester or delegated creator',
  },
  {
    from: 'DRAFT',
    to: 'CANCELLED',
    action: 'CANCEL',
    requiresReason: false,
    requiresIdempotencyKey: false,
    sweetAlertHelper: 'confirmCancel',
    actorRuleLo: 'ຜູ້ສ້າງຄຳຂໍ',
    actorRuleEn: 'Requester (owner)',
  },
  {
    from: 'SUBMITTED',
    to: 'UNDER_REVIEW',
    action: 'CLAIM_REVIEW',
    requiresReason: false,
    requiresIdempotencyKey: false,
    sweetAlertHelper: 'showLoading',
    actorRuleLo: 'ຜູ້ພິຈາລະນາທີ່ຖືກມອບໝາຍ ຫຼື ລະບົບອັດຕະໂນມັດ',
    actorRuleEn: 'Assigned reviewer or automatic queue routing',
  },
  {
    from: 'SUBMITTED',
    to: 'CANCELLED',
    action: 'CANCEL',
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmCancel',
    actorRuleLo: 'ຜູ້ສ້າງຄຳຂໍ (ກ່ອນການພິຈາລະນາສຳເລັດ)',
    actorRuleEn: 'Requester before review completes',
  },
  {
    from: 'UNDER_REVIEW',
    to: 'APPROVED',
    action: 'APPROVE',
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmApprove',
    actorRuleLo: 'ຜູ້ອະນຸມັດທີ່ມີສິດ (ກວດສອບ SoD ແລ້ວ)',
    actorRuleEn: 'Authorized approver (SoD verified)',
  },
  {
    from: 'UNDER_REVIEW',
    to: 'RETURNED',
    action: 'RETURN',
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmReject',
    actorRuleLo: 'ຜູ້ອະນຸມັດທີ່ມີສິດ',
    actorRuleEn: 'Authorized reviewer',
  },
  {
    from: 'UNDER_REVIEW',
    to: 'REJECTED',
    action: 'REJECT',
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmReject',
    actorRuleLo: 'ຜູ້ອະນຸມັດທີ່ມີສິດ',
    actorRuleEn: 'Authorized reviewer',
  },
  {
    from: 'UNDER_REVIEW',
    to: 'EXPIRED',
    action: 'EXPIRE',
    requiresReason: false,
    requiresIdempotencyKey: false,
    sweetAlertHelper: 'showWarning',
    actorRuleLo: 'ລະບົບຕິດຕາມ SLA ອັດຕະໂນມັດ',
    actorRuleEn: 'Workflow SLA scheduler',
  },
  {
    from: 'RETURNED',
    to: 'SUBMITTED',
    action: 'RESUBMIT',
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmSubmit',
    actorRuleLo: 'ຜູ້ສ້າງຄຳຂໍ (ຫຼັງແກ້ໄຂແລ້ວ)',
    actorRuleEn: 'Requester after revision',
  },
  {
    from: 'RETURNED',
    to: 'CANCELLED',
    action: 'CANCEL',
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmCancel',
    actorRuleLo: 'ຜູ້ສ້າງຄຳຂໍ',
    actorRuleEn: 'Requester (owner)',
  },
  {
    from: 'APPROVED',
    to: 'COMPLETED',
    action: 'COMPLETE',
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'showSuccess',
    actorRuleLo: 'Domain Service ທີ່ດຳເນີນການ (ເຊັ່ນ Post GL / ຈ່າຍເງິນ / GRN)',
    actorRuleEn: 'Fulfilling domain service (GL Post / Payment / GRN)',
  },
  {
    from: 'APPROVED',
    to: 'CANCELLED',
    action: 'PRIVILEGED_CANCEL',
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: 'confirmCancel',
    actorRuleLo: 'ສິດພິເສດ Override (ບັນທຶກ Audit ບັງຄັບ)',
    actorRuleEn: 'Authorized privileged override (audited)',
  },
];

export const SWEETALERT_POLICIES = [
  { fn: 'confirmCreate', purposeLo: 'ຢືນຢັນການສ້າງລາຍການໃໝ່', purposeEn: 'Confirm record creation', reasonRequired: false },
  { fn: 'confirmUpdate', purposeLo: 'ຢືນຢັນການບັນທຶກການແກ້ໄຂ', purposeEn: 'Confirm record update', reasonRequired: false },
  { fn: 'confirmDelete', purposeLo: 'ຢືນຢັນການລຶບ/ເກັບຖາວອນລາຍການ', purposeEn: 'Confirm archive/delete', reasonRequired: true },
  { fn: 'confirmSubmit', purposeLo: 'ຢືນຢັນການສົ່ງເຂົ້າຂັ້ນຕອນອະນຸມັດ', purposeEn: 'Confirm workflow submission', reasonRequired: false },
  { fn: 'confirmApprove', purposeLo: 'ຢືນຢັນການອະນຸມັດຄຳຂໍ (ພ້ອມ Idempotency Key)', purposeEn: 'Confirm approval with idempotency key', reasonRequired: false },
  { fn: 'confirmReject', purposeLo: 'ຢືນຢັນການປະຕິເສດ/ສົ່ງຄືນ (ບັງຄັບເຫດຜົນ)', purposeEn: 'Confirm reject/return (reason mandatory)', reasonRequired: true },
  { fn: 'confirmCancel', purposeLo: 'ຢືນຢັນການຍົກເລີກຄຳຂໍ (ບັງຄັບເຫດຜົນ)', purposeEn: 'Confirm cancellation (reason mandatory)', reasonRequired: true },
  { fn: 'confirmRestore', purposeLo: 'ຢືນຢັນການກູ້ຄືນລາຍການ (ບັງຄັບເຫດຜົນ)', purposeEn: 'Confirm restore (reason mandatory)', reasonRequired: true },
  { fn: 'confirmExport', purposeLo: 'ຢືນຢັນການສົ່ງອອກ PDF/Excel/CSV ຕາມສິດ', purposeEn: 'Confirm authorized export', reasonRequired: false },
  { fn: 'showSuccess / showError / showWarning / showLoading / showValidationError', purposeLo: 'ສະແດງຜົນຫຼັງ Backend ຢືນຢັນ Transaction ສຳເລັດເທົ່ານັ້ນ', purposeEn: 'Feedback shown only after backend transaction confirms', reasonRequired: false },
];

export const SWEETALERT_CONFIRM_DELETE_CONTRACT = {
  titleLo: 'ຢືນຢັນການລຶບ?',
  textLo: 'ກະລຸນາກວດສອບກ່ອນດຳເນີນການ',
  confirmButtonTextLo: 'ຢືນຢັນລຶບ',
  cancelButtonTextLo: 'ຍົກເລີກ',
  confirmButtonColor: '#DC2626',
  focusCancel: true,
  showLoaderOnConfirm: true,
  validationErrorLo: 'ບໍ່ສາມາດດຳເນີນການໄດ້',
  successTitleLo: 'ດຳເນີນການສຳເລັດ',
  successTimerMs: 1600,
  codeSnippet: `import Swal from 'sweetalert2';

export async function confirmDelete(onDelete: () => Promise<void>) {
  const result = await Swal.fire({
    title: 'ຢືນຢັນການລຶບ?',
    text: 'ກະລຸນາກວດສອບກ່ອນດຳເນີນການ',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ຢືນຢັນລຶບ',
    cancelButtonText: 'ຍົກເລີກ',
    confirmButtonColor: '#DC2626',
    focusCancel: true,
    showLoaderOnConfirm: true,
    preConfirm: async () => {
      try {
        await onDelete();
        return true;
      } catch {
        Swal.showValidationMessage('ບໍ່ສາມາດດຳເນີນການໄດ້');
        return false;
      }
    },
    allowOutsideClick: () => !Swal.isLoading(),
  });

  if (result.isConfirmed) {
    await Swal.fire({
      icon: 'success',
      title: 'ດຳເນີນການສຳເລັດ',
      timer: 1600,
      showConfirmButton: false,
    });
  }
}`,
};

export function validateWorkflowTransition(
  input: TransitionValidationInput,
): TransitionValidationResult {
  const rule = WORKFLOW_TRANSITIONS.find((t) => t.from === input.from && t.to === input.to);

  if (!rule) {
    return {
      valid: false,
      errorCode: 'INVALID_TRANSITION',
      messageLo: `ບໍ່ອະນຸຍາດໃຫ້ປ່ຽນສະຖານະຈາກ ${input.from} ໄປ ${input.to}`,
      messageEn: `Invalid workflow transition from ${input.from} to ${input.to}.`,
    };
  }

  if (rule.requiresReason && (!input.reason || input.reason.trim().length < 5)) {
    return {
      valid: false,
      errorCode: 'REASON_REQUIRED',
      matchedRule: rule,
      messageLo: `ຕ້ອງລະບຸເຫດຜົນຢ່າງໜ້ອຍ 5 ຕົວອັກສອນສຳລັບການປ່ຽນສະຖານະ ${rule.action}`,
      messageEn: `A reason of at least 5 characters is mandatory for ${rule.action}.`,
    };
  }

  if (rule.requiresIdempotencyKey && (!input.idempotencyKey || input.idempotencyKey.trim().length === 0)) {
    return {
      valid: false,
      errorCode: 'IDEMPOTENCY_KEY_REQUIRED',
      matchedRule: rule,
      messageLo: `ຕ້ອງມີ Idempotency-Key ສຳລັບການດຳເນີນການ ${rule.action} ເພື່ອປ້ອງກັນການກົດຊ້ຳ`,
      messageEn: `An Idempotency-Key is required for ${rule.action} to prevent duplicate execution.`,
    };
  }

  return {
    valid: true,
    matchedRule: rule,
    messageLo: `ຖືກຕ້ອງ: ອະນຸຍາດ ${input.from} → ${input.to} (${rule.action}) ຜ່ານ ${rule.sweetAlertHelper}`,
    messageEn: `Valid transition: ${input.from} → ${input.to} (${rule.action}) via ${rule.sweetAlertHelper}.`,
  };
}
