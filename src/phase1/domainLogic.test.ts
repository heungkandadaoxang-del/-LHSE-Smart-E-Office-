import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDepartmentCapacityRows,
  formatLakCurrency,
  validateLakAmount,
  validateServerWorkflowAction,
  validateTransferInput,
} from './domainLogic.ts';

test('validateTransferInput detects office transfer and rejects no-op transfers', () => {
  const noop = validateTransferInput({
    currentOfficeId: 'office-vte',
    currentDepartmentId: 'dept-adm',
    currentPositionLo: 'ພະນັກງານບັນຊີ',
    currentPositionEn: 'Accountant',
    currentReportingManagerId: 'mgr-1',
    nextOfficeId: 'office-vte',
    nextDepartmentId: 'dept-adm',
    nextPositionLo: 'ພະນັກງານບັນຊີ',
    nextPositionEn: 'Accountant',
    nextReportingManagerId: 'mgr-1',
    effectiveDate: '2026-12-01',
    reason: 'Annual review adjustment',
  });
  assert.equal(noop.valid, false);

  const transfer = validateTransferInput({
    currentOfficeId: 'office-vte',
    currentDepartmentId: 'dept-biz',
    currentPositionLo: 'ວິຊາການ',
    currentPositionEn: 'Specialist',
    currentReportingManagerId: 'mgr-1',
    nextOfficeId: 'office-hsa',
    nextDepartmentId: 'dept-fly',
    nextPositionLo: 'ຫົວໜ້າໜ້າງານ',
    nextPositionEn: 'Site Supervisor',
    nextReportingManagerId: 'mgr-2',
    effectiveDate: '2026-12-01',
    reason: 'Reassigned to Hongsa Fly Ash operations',
  });
  assert.equal(transfer.valid, true);
  assert.equal(transfer.changeType, 'OFFICE_TRANSFER');
});

test('validateTransferInput rejects invalid date or short reason', () => {
  const badDate = validateTransferInput({
    currentOfficeId: 'o1',
    currentDepartmentId: 'd1',
    currentPositionLo: 'A',
    currentPositionEn: 'A',
    currentReportingManagerId: null,
    nextOfficeId: 'o2',
    nextDepartmentId: 'd1',
    nextPositionLo: 'A',
    nextPositionEn: 'A',
    nextReportingManagerId: null,
    effectiveDate: '01/12/2026',
    reason: 'Relocation to Hongsa',
  });
  assert.equal(badDate.valid, false);

  const shortReason = validateTransferInput({
    currentOfficeId: 'o1',
    currentDepartmentId: 'd1',
    currentPositionLo: 'A',
    currentPositionEn: 'A',
    currentReportingManagerId: null,
    nextOfficeId: 'o2',
    nextDepartmentId: 'd1',
    nextPositionLo: 'A',
    nextPositionEn: 'A',
    nextReportingManagerId: null,
    effectiveDate: '2026-12-01',
    reason: 'ok',
  });
  assert.equal(shortReason.valid, false);
});

test('validateLakAmount and formatLakCurrency enforce strict decimal strings without float errors', () => {
  assert.deepEqual(validateLakAmount('12500000'), { valid: true, normalized: '12500000.00' });
  assert.deepEqual(validateLakAmount('12,500,000.5'), { valid: true, normalized: '12500000.50' });
  assert.deepEqual(validateLakAmount(''), { valid: true, normalized: null });
  assert.equal(validateLakAmount('-500').valid, false);
  assert.equal(validateLakAmount('12.345').valid, false);

  assert.equal(formatLakCurrency('12500000.00'), '12,500,000 LAK');
  assert.equal(formatLakCurrency('12500000.50'), '12,500,000.50 LAK');
  assert.equal(formatLakCurrency(null), '—');
});

test('validateServerWorkflowAction blocks SOD-01 self-approval and SOD-03 internal auditor mutations', () => {
  const selfApprove = validateServerWorkflowAction({
    role: 'DEPT_MANAGER',
    actorUserId: 'user-1',
    requesterUserId: 'user-1',
    currentStatus: 'UNDER_REVIEW',
    action: 'APPROVE',
  });
  assert.equal(selfApprove.allowed, false);
  assert.equal(selfApprove.code, 'DENY_SOD_SELF_APPROVAL');

  const auditorApprove = validateServerWorkflowAction({
    role: 'INTERNAL_AUDITOR',
    actorUserId: 'user-audit',
    requesterUserId: 'user-2',
    currentStatus: 'UNDER_REVIEW',
    action: 'APPROVE',
  });
  assert.equal(auditorApprove.allowed, false);
  assert.equal(auditorApprove.code, 'DENY_SOD_AUDITOR_READ_ONLY');

  const rejectNoReason = validateServerWorkflowAction({
    role: 'EXECUTIVE_MD',
    actorUserId: 'user-md',
    requesterUserId: 'user-2',
    currentStatus: 'UNDER_REVIEW',
    action: 'REJECT',
    reason: '',
  });
  assert.equal(rejectNoReason.allowed, false);

  const noMfaApprove = validateServerWorkflowAction({
    role: 'EXECUTIVE_MD',
    actorUserId: 'user-md',
    requesterUserId: 'user-2',
    currentStatus: 'UNDER_REVIEW',
    action: 'APPROVE',
    mfaVerified: false,
  });
  assert.equal(noMfaApprove.allowed, false);
  assert.equal(noMfaApprove.code, 'DENY_MFA_REQUIRED');

  const validApprove = validateServerWorkflowAction({
    role: 'EXECUTIVE_MD',
    actorUserId: 'user-md',
    requesterUserId: 'user-2',
    currentStatus: 'UNDER_REVIEW',
    action: 'APPROVE',
    mfaVerified: true,
  });
  assert.equal(validApprove.allowed, true);
  assert.equal(validApprove.nextStatus, 'APPROVED');
});

test('buildDepartmentCapacityRows aggregates active employees accurately', () => {
  const rows = buildDepartmentCapacityRows(
    [
      { id: 'd1', code: 'ADM-FIN', nameLo: 'ADM', nameEn: 'ADM', headcountTarget: 24 },
      { id: 'd2', code: 'FLY-ASH', nameLo: 'FLY', nameEn: 'FLY', headcountTarget: 38 },
    ],
    [
      { departmentId: 'd1', status: 'ACTIVE' },
      { departmentId: 'd1', status: 'ACTIVE' },
      { departmentId: 'd1', status: 'INACTIVE' },
      { departmentId: 'd2', status: 'ACTIVE' },
    ],
  );
  assert.equal(rows[0].activeCount, 2);
  assert.equal(rows[0].utilizationPercent, 8);
  assert.equal(rows[1].activeCount, 1);
});
