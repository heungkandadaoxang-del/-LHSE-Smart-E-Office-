import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canActOnWorkflowRecord,
  canReadEmployeeRecord,
  canReadWorkflowRecord,
  computeAuditChainHash,
  isTrustedMutationOrigin,
  redactSensitiveMetadata,
  ScopedActor,
  validateDecodedIdTokenClaims,
  validateRoleChangeAuthorization,
  verifyAuditHashChain,
} from './securityPolicy.ts';
import { validateServerWorkflowAction } from './domainLogic.ts';

const DEPT_ADM = '11111111-1111-4111-8111-111111111101';
const DEPT_FLY = '11111111-1111-4111-8111-111111111103';
const OFF_VTE = '22222222-2222-4222-8222-222222222201';
const OFF_HSA = '22222222-2222-4222-8222-222222222202';

const employeeVte: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333301',
  email: 'staff.vte@lhse.la',
  roleCode: 'EMPLOYEE',
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
};

const deptManagerAdmVte: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333302',
  email: 'mgr.adm@lhse.la',
  roleCode: 'DEPT_MANAGER',
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
};

const flyAshSupHsa: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333303',
  email: 'sup.hsa@lhse.la',
  roleCode: 'FLY_ASH_SUPERVISOR',
  officeId: OFF_HSA,
  departmentId: DEPT_FLY,
  mfaVerified: true,
};

const hrManager: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333304',
  email: 'hr.mgr@lhse.la',
  roleCode: 'HR_MANAGER',
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
};

const internalAuditor: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333305',
  email: 'auditor@lhse.la',
  roleCode: 'INTERNAL_AUDITOR',
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
};

const superAdmin: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333306',
  email: 'sysadmin@lhse.la',
  roleCode: 'SUPER_ADMIN',
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
};

const executiveMd: ScopedActor = {
  id: '33333333-3333-4333-8333-333333333307',
  email: 'md@lhse.la',
  roleCode: 'EXECUTIVE_MD',
  officeId: OFF_VTE,
  departmentId: DEPT_ADM,
  mfaVerified: true,
};

test('SEC-VER-01: Token issuer, audience, subject, and expiration validation', () => {
  const now = 1_760_000_000;
  const project = 'rare-sorter-fsmzh';

  assert.equal(
    validateDecodedIdTokenClaims(
      { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now + 3600 },
      project,
      now,
    ).valid,
    true,
  );

  const wrongAud = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: 'other-project', iss: `https://securetoken.google.com/${project}`, exp: now + 3600 },
    project,
    now,
  );
  assert.equal(wrongAud.valid, false);
  assert.equal(wrongAud.code, 'TOKEN_AUDIENCE_MISMATCH');

  const wrongIss = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: project, iss: 'https://evil.example.com', exp: now + 3600 },
    project,
    now,
  );
  assert.equal(wrongIss.valid, false);
  assert.equal(wrongIss.code, 'TOKEN_ISSUER_MISMATCH');

  const expired = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now - 10 },
    project,
    now,
  );
  assert.equal(expired.valid, false);
  assert.equal(expired.code, 'TOKEN_EXPIRED');
});

test('SEC-VER-02: IDOR/BOLA — EMPLOYEE can read own HR profile but is blocked from peer employee records', () => {
  const own = canReadEmployeeRecord(employeeVte, {
    email: 'staff.vte@lhse.la',
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
  });
  assert.equal(own.allowed, true);

  const peer = canReadEmployeeRecord(employeeVte, {
    email: 'peer.vte@lhse.la',
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
  });
  assert.equal(peer.allowed, false);
  assert.equal(peer.code, 'DENY_OWNERSHIP_MISMATCH');
});

test('SEC-VER-03: Cross-department & Cross-office employee isolation for DEPT_OFFICE roles', () => {
  const sameDeptAndOffice = canReadEmployeeRecord(deptManagerAdmVte, {
    email: 'staff.vte@lhse.la',
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
  });
  assert.equal(sameDeptAndOffice.allowed, true);

  const crossDept = canReadEmployeeRecord(deptManagerAdmVte, {
    email: 'flyash.staff@lhse.la',
    departmentId: DEPT_FLY,
    officeId: OFF_VTE,
  });
  assert.equal(crossDept.allowed, false);
  assert.equal(crossDept.code, 'DENY_SCOPE_MISMATCH');

  const crossOffice = canReadEmployeeRecord(deptManagerAdmVte, {
    email: 'adm.hsa@lhse.la',
    departmentId: DEPT_ADM,
    officeId: OFF_HSA,
  });
  assert.equal(crossOffice.allowed, false);
  assert.equal(crossOffice.code, 'DENY_SCOPE_MISMATCH');
});

test('SEC-VER-04: SOD-02 Super Admin cannot read other employees or other users workflows', () => {
  const empAccess = canReadEmployeeRecord(superAdmin, {
    email: 'staff.vte@lhse.la',
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
  });
  assert.equal(empAccess.allowed, false);
  assert.equal(empAccess.code, 'DENY_SOD_SUPER_ADMIN_ISOLATION');

  const wfAccess = canReadWorkflowRecord(superAdmin, {
    requesterUserId: employeeVte.id,
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
  });
  assert.equal(wfAccess.allowed, false);
  assert.equal(wfAccess.code, 'DENY_SOD_SUPER_ADMIN_ISOLATION');
});

test('SEC-VER-05: Workflow BOLA & Cross-Office approval prevention', () => {
  // Regular employee cannot approve another employee's workflow
  const empApprove = canActOnWorkflowRecord(
    employeeVte,
    { requesterUserId: hrManager.id, departmentId: DEPT_ADM, officeId: OFF_VTE },
    'APPROVE',
  );
  assert.equal(empApprove.allowed, false);
  assert.equal(empApprove.code, 'DENY_ROLE_SCOPE');

  // Hongsa Fly Ash Supervisor cannot approve Vientiane ADM-FIN workflow
  const crossOfficeApprove = canActOnWorkflowRecord(
    flyAshSupHsa,
    { requesterUserId: employeeVte.id, departmentId: DEPT_ADM, officeId: OFF_VTE },
    'APPROVE',
  );
  assert.equal(crossOfficeApprove.allowed, false);
  assert.equal(crossOfficeApprove.code, 'DENY_SCOPE_MISMATCH');

  // Hongsa Fly Ash Supervisor CAN approve Hongsa FLY-ASH workflow
  const validHsaApprove = canActOnWorkflowRecord(
    flyAshSupHsa,
    { requesterUserId: employeeVte.id, departmentId: DEPT_FLY, officeId: OFF_HSA },
    'APPROVE',
  );
  assert.equal(validHsaApprove.allowed, true);
});

test('SEC-VER-06: SOD-01 Self-approval blocked and SOD-03 Internal Auditor read-only enforced', () => {
  const selfApprove = validateServerWorkflowAction({
    role: 'EXECUTIVE_MD',
    actorUserId: executiveMd.id,
    requesterUserId: executiveMd.id,
    currentStatus: 'UNDER_REVIEW',
    action: 'APPROVE',
    mfaVerified: true,
  });
  assert.equal(selfApprove.allowed, false);
  assert.equal(selfApprove.code, 'DENY_SOD_SELF_APPROVAL');

  const auditorMutate = canActOnWorkflowRecord(
    internalAuditor,
    { requesterUserId: employeeVte.id, departmentId: DEPT_ADM, officeId: OFF_VTE },
    'APPROVE',
  );
  assert.equal(auditorMutate.allowed, false);
  assert.equal(auditorMutate.code, 'DENY_SOD_AUDITOR_READ_ONLY');

  const auditorRead = canReadWorkflowRecord(internalAuditor, {
    requesterUserId: employeeVte.id,
    departmentId: DEPT_FLY,
    officeId: OFF_HSA,
  });
  assert.equal(auditorRead.allowed, true);
});

test('SEC-VER-07: Privilege escalation protection on IAM role changes', () => {
  // HR Manager cannot escalate any user to EXECUTIVE_MD or SUPER_ADMIN
  const hrToExec = validateRoleChangeAuthorization({
    actorUserId: hrManager.id,
    actorRole: 'HR_MANAGER',
    targetUserId: employeeVte.id,
    targetCurrentRole: 'EMPLOYEE',
    nextRole: 'EXECUTIVE_MD',
  });
  assert.equal(hrToExec.allowed, false);
  assert.equal(hrToExec.code, 'DENY_PRIVILEGE_ESCALATION');

  // Self-role modification is blocked even for EXECUTIVE_MD
  const selfRoleChange = validateRoleChangeAuthorization({
    actorUserId: executiveMd.id,
    actorRole: 'EXECUTIVE_MD',
    targetUserId: executiveMd.id,
    targetCurrentRole: 'EXECUTIVE_MD',
    nextRole: 'SUPER_ADMIN',
  });
  assert.equal(selfRoleChange.allowed, false);
  assert.equal(selfRoleChange.code, 'DENY_SELF_ROLE_CHANGE');

  // Executive MD can promote another user to FINANCE_MANAGER
  const validRoleChange = validateRoleChangeAuthorization({
    actorUserId: executiveMd.id,
    actorRole: 'EXECUTIVE_MD',
    targetUserId: employeeVte.id,
    targetCurrentRole: 'EMPLOYEE',
    nextRole: 'FINANCE_MANAGER',
  });
  assert.equal(validRoleChange.allowed, true);
});

test('SEC-VER-08: CSRF same-origin enforcement on state-changing API requests', () => {
  assert.equal(isTrustedMutationOrigin('https://lhse.run.app', 'lhse.run.app'), true);
  assert.equal(isTrustedMutationOrigin('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isTrustedMutationOrigin('https://attacker.example.com', 'lhse.run.app'), false);
  assert.equal(isTrustedMutationOrigin('not-a-valid-url', 'lhse.run.app'), false);
});

test('SEC-VER-09: Audit log sensitive field redaction and SHA-256 tamper-evident hash chain', () => {
  const redacted = redactSensitiveMetadata({
    reason: 'Approved',
    password: 'secret-value',
    idToken: 'eyJ...',
    nested: { api_key: 'sk-123', safeField: 'ok' },
  });
  assert.equal(redacted.reason, 'Approved');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.idToken, '[REDACTED]');
  assert.equal((redacted.nested as Record<string, unknown>).api_key, '[REDACTED]');
  assert.equal((redacted.nested as Record<string, unknown>).safeField, 'ok');

  const row1Base = {
    id: 'a1',
    organizationId: 'org-1',
    actorEmail: 'md@lhse.la',
    actorRole: 'EXECUTIVE_MD',
    module: 'HR',
    action: 'EMPLOYEE_CREATE',
    entityType: 'employees',
    entityId: 'emp-1',
    summaryEn: 'Created employee LHSE-001',
  };
  const h1 = computeAuditChainHash('GENESIS', row1Base);

  const row2Base = {
    id: 'a2',
    organizationId: 'org-1',
    actorEmail: 'md@lhse.la',
    actorRole: 'EXECUTIVE_MD',
    module: 'WORKFLOW',
    action: 'WORKFLOW_APPROVE',
    entityType: 'workflow_requests',
    entityId: 'wf-1',
    summaryEn: 'Approved WF-2026-0001',
  };
  const h2 = computeAuditChainHash(h1, row2Base);

  const validChain = verifyAuditHashChain([
    { ...row1Base, metadataJson: { prevHash: 'GENESIS', chainHash: h1 } },
    { ...row2Base, metadataJson: { prevHash: h1, chainHash: h2 } },
  ]);
  assert.equal(validChain.valid, true);
  assert.equal(validChain.chainedCount, 2);

  // Tamper with row1 summaryEn and confirm chain verification detects tampering
  const tampered = verifyAuditHashChain([
    { ...row1Base, summaryEn: 'Tampered summary', metadataJson: { prevHash: 'GENESIS', chainHash: h1 } },
    { ...row2Base, metadataJson: { prevHash: h1, chainHash: h2 } },
  ]);
  assert.equal(tampered.valid, false);
  assert.deepEqual(tampered.brokenIds, ['a1']);
});
