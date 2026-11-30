import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LHSE_DEPARTMENTS,
  LHSE_OFFICES,
  MODULE_GROUPS,
  DATABASE_DOMAINS,
  STANDARD_BASE_COLUMNS,
  MONOREPO_BLUEPRINT,
  PHASE0_UAT_CHECKLIST,
  PRODUCTION_RELEASE_GATES,
  getBlueprintTotals,
} from './blueprintData';
import { evaluateAccessPolicy } from './policyEngine';
import {
  validateWorkflowTransition,
  WORKFLOW_STATUSES,
  SWEETALERT_CONFIRM_DELETE_CONTRACT,
} from './workflowEngine';
import { recordRecentSearch, removeRecentSearch } from './recentSearches';

test('Blueprint integrity: LHSE organization has 5 departments and 2 separate offices', () => {
  assert.deepEqual(
    LHSE_DEPARTMENTS.map((d) => d.code),
    ['ADM-FIN', 'BIZ-PLAN', 'FLY-ASH', 'DEV', 'AUDIT'],
  );
  assert.deepEqual(
    LHSE_OFFICES.map((o) => o.code),
    ['VTE-HQ', 'HSA-OFFICE'],
  );
  assert.equal(MODULE_GROUPS.length, 13);
  assert.equal(DATABASE_DOMAINS.length, 15);
  assert.ok(PHASE0_UAT_CHECKLIST.length >= 8);
  const totals = getBlueprintTotals();
  assert.ok(totals.databaseTables >= 90, `Expected >= 90 tables, got ${totals.databaseTables}`);
});

test('Database schema standard enforces exact 10-column base table contract', () => {
  assert.deepEqual(
    STANDARD_BASE_COLUMNS.map((c) => `${c.name} ${c.sqlType}`),
    [
      'id UUID PRIMARY KEY',
      'organization_id UUID',
      'office_id UUID',
      'department_id UUID',
      'created_by UUID',
      'updated_by UUID',
      'status VARCHAR(30)',
      'created_at TIMESTAMPTZ',
      'updated_at TIMESTAMPTZ',
      'version INTEGER',
    ],
  );
});

test('Monorepo layout and SweetAlert2 confirmDelete Lao contracts match specification', () => {
  assert.equal(MONOREPO_BLUEPRINT.root, 'lhse-smart-e-office/');
  assert.equal(MONOREPO_BLUEPRINT.webFeatures.length, 19);
  assert.equal(MONOREPO_BLUEPRINT.apiModules.length, 17);
  assert.deepEqual(MONOREPO_BLUEPRINT.packages, ['ui', 'shared-types', 'validation', 'permissions']);
  assert.deepEqual(MONOREPO_BLUEPRINT.databaseDirs, ['schema', 'migrations', 'seeds']);
  assert.deepEqual(MONOREPO_BLUEPRINT.infrastructureDirs, ['docker', 'nginx', 'monitoring', 'backup']);
  assert.deepEqual(MONOREPO_BLUEPRINT.testDirs, ['integration', 'e2e', 'security', 'performance']);

  assert.equal(SWEETALERT_CONFIRM_DELETE_CONTRACT.confirmButtonColor, '#DC2626');
  assert.equal(SWEETALERT_CONFIRM_DELETE_CONTRACT.focusCancel, true);
  assert.equal(SWEETALERT_CONFIRM_DELETE_CONTRACT.showLoaderOnConfirm, true);
  assert.equal(SWEETALERT_CONFIRM_DELETE_CONTRACT.successTimerMs, 1600);
  assert.equal(SWEETALERT_CONFIRM_DELETE_CONTRACT.titleLo, 'ຢືນຢັນການລຶບ?');
  assert.equal(SWEETALERT_CONFIRM_DELETE_CONTRACT.successTitleLo, 'ດຳເນີນການສຳເລັດ');
});

test('Production Go-Live Acceptance Gate registers all 16 mandatory criteria', () => {
  assert.equal(PRODUCTION_RELEASE_GATES.length, 16);
  assert.ok(PRODUCTION_RELEASE_GATES.some((g) => g.labelLo.includes('Security Review') && g.isSecurityBlocker));
  assert.ok(PRODUCTION_RELEASE_GATES.some((g) => g.labelLo.includes('5 ພະແນກ')));
  assert.ok(PRODUCTION_RELEASE_GATES.some((g) => g.labelLo.includes('User ແລະ Administrator')));
});

test('Phase 0 required governance docs exist on disk and are non-empty', () => {
  const requiredDocs = [
    'MASTER_REQUIREMENTS.md',
    'ARCHITECTURE.md',
    'DATABASE_SCHEMA.md',
    'PERMISSION_MATRIX.md',
    'WORKFLOW_RULES.md',
    'SECURITY.md',
    'PHASE_STATUS.md',
    'TEST_REPORT.md',
    'CHANGELOG.md',
  ];

  for (const docName of requiredDocs) {
    const filePath = path.resolve(process.cwd(), 'docs', docName);
    assert.equal(fs.existsSync(filePath), true, `Missing required doc: docs/${docName}`);
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(content.trim().length > 200, `Doc docs/${docName} appears unexpectedly short`);
  }
});

test('RBAC/SoD SOD-02: Super Admin is denied finance, payroll, and confidential HR access', () => {
  const blocked = ['finance.post', 'payroll.prepare', 'payroll.approve', 'document.read.confidential'] as const;
  for (const permission of blocked) {
    const res = evaluateAccessPolicy({
      role: 'SUPER_ADMIN',
      permission,
      actorUserId: 'u-admin',
      actorDepartmentCode: 'DEV',
      actorOfficeCode: 'VTE-HQ',
      mfaVerified: true,
    });
    assert.equal(res.allowed, false);
    assert.equal(res.reasonCode, 'DENY_SOD_SUPER_ADMIN_ISOLATION');
  }

  const allowedSys = evaluateAccessPolicy({
    role: 'SUPER_ADMIN',
    permission: 'system.manage',
    actorUserId: 'u-admin',
    actorDepartmentCode: 'DEV',
    actorOfficeCode: 'VTE-HQ',
    mfaVerified: true,
  });
  assert.equal(allowedSys.allowed, true);
});

test('RBAC/SoD SOD-03: Internal Auditor has read access and zero business mutation rights', () => {
  const readAudit = evaluateAccessPolicy({
    role: 'INTERNAL_AUDITOR',
    permission: 'audit.read',
    actorUserId: 'u-auditor',
    actorDepartmentCode: 'AUDIT',
    actorOfficeCode: 'VTE-HQ',
    mfaVerified: true,
  });
  assert.equal(readAudit.allowed, true);

  const mutateFinance = evaluateAccessPolicy({
    role: 'INTERNAL_AUDITOR',
    permission: 'finance.post',
    actorUserId: 'u-auditor',
    actorDepartmentCode: 'AUDIT',
    actorOfficeCode: 'VTE-HQ',
    mfaVerified: true,
  });
  assert.equal(mutateFinance.allowed, false);
  assert.equal(mutateFinance.reasonCode, 'DENY_SOD_AUDITOR_READ_ONLY');
});

test('RBAC/SoD SOD-01 & SOD-04: Self-approval and same-actor payroll approval are blocked', () => {
  const selfApprove = evaluateAccessPolicy({
    role: 'FINANCE_MANAGER',
    permission: 'finance.post',
    actorUserId: 'u-fin-mgr',
    resourceOwnerUserId: 'u-fin-mgr',
    actorDepartmentCode: 'ADM-FIN',
    actorOfficeCode: 'VTE-HQ',
    mfaVerified: true,
  });
  assert.equal(selfApprove.allowed, false);
  assert.equal(selfApprove.reasonCode, 'DENY_SOD_SELF_APPROVAL');

  const samePayroll = evaluateAccessPolicy({
    role: 'FINANCE_MANAGER',
    permission: 'payroll.approve',
    actorUserId: 'u-fin-mgr',
    resourceOwnerUserId: 'u-other',
    actorDepartmentCode: 'ADM-FIN',
    actorOfficeCode: 'VTE-HQ',
    sameActorPreparedPayroll: true,
    mfaVerified: true,
  });
  assert.equal(samePayroll.allowed, false);
  assert.equal(samePayroll.reasonCode, 'DENY_SOD_PAYROLL_PREPARE_APPROVE_SPLIT');
});

test('ABAC Scope & MFA enforcement', () => {
  const crossOffice = evaluateAccessPolicy({
    role: 'FLY_ASH_SUPERVISOR',
    permission: 'flyash.approve',
    actorUserId: 'u-hsa',
    resourceOwnerUserId: 'u-op',
    actorDepartmentCode: 'FLY-ASH',
    resourceDepartmentCode: 'FLY-ASH',
    actorOfficeCode: 'HSA-OFFICE',
    resourceOfficeCode: 'VTE-HQ',
  });
  assert.equal(crossOffice.allowed, false);
  assert.equal(crossOffice.reasonCode, 'DENY_SCOPE_MISMATCH');

  const noMfa = evaluateAccessPolicy({
    role: 'FINANCE_MANAGER',
    permission: 'finance.post',
    actorUserId: 'u-fin-mgr',
    resourceOwnerUserId: 'u-fin-off',
    actorDepartmentCode: 'ADM-FIN',
    actorOfficeCode: 'VTE-HQ',
    mfaVerified: false,
  });
  assert.equal(noMfa.allowed, false);
  assert.equal(noMfa.reasonCode, 'DENY_MFA_REQUIRED');
});

test('Workflow state machine enforces primary lifecycle, mandatory reasons, and terminal states', () => {
  assert.equal(WORKFLOW_STATUSES.length, 9);

  const submitOk = validateWorkflowTransition({
    from: 'DRAFT',
    to: 'SUBMITTED',
    idempotencyKey: 'idem-001',
  });
  assert.equal(submitOk.valid, true);

  const jumpDraftToApproved = validateWorkflowTransition({
    from: 'DRAFT',
    to: 'APPROVED',
    idempotencyKey: 'idem-002',
  });
  assert.equal(jumpDraftToApproved.valid, false);
  assert.equal(jumpDraftToApproved.errorCode, 'INVALID_TRANSITION');

  const rejectNoReason = validateWorkflowTransition({
    from: 'UNDER_REVIEW',
    to: 'REJECTED',
    idempotencyKey: 'idem-003',
    reason: '',
  });
  assert.equal(rejectNoReason.valid, false);
  assert.equal(rejectNoReason.errorCode, 'REASON_REQUIRED');

  const rejectWithReason = validateWorkflowTransition({
    from: 'UNDER_REVIEW',
    to: 'REJECTED',
    idempotencyKey: 'idem-004',
    reason: 'Missing supporting quotation comparison sheet',
  });
  assert.equal(rejectWithReason.valid, true);

  const terminalForward = validateWorkflowTransition({
    from: 'COMPLETED',
    to: 'CANCELLED',
    idempotencyKey: 'idem-005',
    reason: 'Attempted cancellation after completion',
  });
  assert.equal(terminalForward.valid, false);
  assert.equal(terminalForward.errorCode, 'INVALID_TRANSITION');
});

test('Global Search recent searches helper trims, deduplicates case-insensitively, caps, and removes items', () => {
  let recent: string[] = [];
  recent = recordRecentSearch(recent, '   ');
  assert.deepEqual(recent, []);

  recent = recordRecentSearch(recent, '  LHSE-FSCAN.008  ', 3);
  recent = recordRecentSearch(recent, 'Fly Ash', 3);
  recent = recordRecentSearch(recent, 'payroll_runs', 3);
  recent = recordRecentSearch(recent, 'fly ash', 3);
  assert.deepEqual(recent, ['fly ash', 'payroll_runs', 'LHSE-FSCAN.008']);

  recent = recordRecentSearch(recent, 'AUDIT', 3);
  assert.deepEqual(recent, ['AUDIT', 'fly ash', 'payroll_runs']);

  recent = removeRecentSearch(recent, 'fly ash');
  assert.deepEqual(recent, ['AUDIT', 'payroll_runs']);
});
