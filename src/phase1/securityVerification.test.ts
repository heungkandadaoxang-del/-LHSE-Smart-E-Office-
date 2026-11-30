import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOtpAuthUri,
  canAccessNotification,
  canActOnWorkflowRecord,
  canCreateWorkflowForScope,
  canMutateCorrespondenceRecord,
  canMutateMeetingRecord,
  canMutateVaultDocument,
  canReadCorrespondenceRecord,
  canReadEmployeeRecord,
  canReadMeetingRecord,
  canReadVaultDocument,
  canReadWorkflowRecord,
  computeAuditChainHash,
  computeDocumentSha256,
  createRateLimiter,
  evaluateUserSignInAuthorization,
  generateBase32Secret,
  generateTotpCode,
  isMfaSessionActive,
  isTokenIssuedBeforeRevocation,
  isTrustedMutationOrigin,
  redactSensitiveMetadata,
  ScopedActor,
  validateDecodedIdTokenClaims,
  validateRoleChangeAuthorization,
  verifyAuditHashChain,
  verifyTotpCode,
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

test('SEC-VER-01: Token issuer, audience, subject, email_verified, iat skew, and expiration validation', () => {
  const now = 1_760_000_000;
  const project = 'rare-sorter-fsmzh';

  assert.equal(
    validateDecodedIdTokenClaims(
      {
        uid: 'u1',
        sub: 'u1',
        aud: project,
        iss: `https://securetoken.google.com/${project}`,
        exp: now + 3600,
        iat: now - 30,
        email: 'md@lhse.la',
        email_verified: true,
      },
      project,
      now,
    ).valid,
    true,
  );

  const wrongAud = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: 'other-project', iss: `https://securetoken.google.com/${project}`, exp: now + 3600, email: 'md@lhse.la', email_verified: true },
    project,
    now,
  );
  assert.equal(wrongAud.valid, false);
  assert.equal(wrongAud.code, 'TOKEN_AUDIENCE_MISMATCH');

  const wrongIss = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: project, iss: 'https://evil.example.com', exp: now + 3600, email: 'md@lhse.la', email_verified: true },
    project,
    now,
  );
  assert.equal(wrongIss.valid, false);
  assert.equal(wrongIss.code, 'TOKEN_ISSUER_MISMATCH');

  const expired = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now - 10, email: 'md@lhse.la', email_verified: true },
    project,
    now,
  );
  assert.equal(expired.valid, false);
  assert.equal(expired.code, 'TOKEN_EXPIRED');

  const unverifiedEmail = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now + 3600, email: 'md@lhse.la', email_verified: false },
    project,
    now,
  );
  assert.equal(unverifiedEmail.valid, false);
  assert.equal(unverifiedEmail.code, 'TOKEN_EMAIL_UNVERIFIED');

  const futureIat = validateDecodedIdTokenClaims(
    { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now + 3600, iat: now + 600, email: 'md@lhse.la', email_verified: true },
    project,
    now,
  );
  assert.equal(futureIat.valid, false);
  assert.equal(futureIat.code, 'TOKEN_ISSUED_IN_FUTURE');

  assert.equal(isTokenIssuedBeforeRevocation({ iat: now - 50 }, now), true);
  assert.equal(isTokenIssuedBeforeRevocation({ iat: now + 10 }, now), false);
});

test('SEC-VER-02: NO First-User Auto-Promotion & NO Automatic Unauthorized Registration', () => {
  // Even on an empty database, an arbitrary random Google account is REJECTED (no first-user auto-promotion!)
  const randomStranger = evaluateUserSignInAuthorization({
    uid: 'fb-stranger-1',
    email: 'stranger@gmail.com',
    emailVerified: true,
    existingByUid: null,
    existingByEmail: null,
    configuredOwnerEmail: 'owner@lhse.la',
  });
  assert.equal(randomStranger.allowed, false);
  assert.equal(randomStranger.code, 'UNAUTHORIZED_USER_REGISTRATION_DISABLED');

  // Explicit configured owner WITH verified email is allowed to bootstrap
  const bootstrapOwner = evaluateUserSignInAuthorization({
    uid: 'fb-owner-1',
    email: 'owner@lhse.la',
    emailVerified: true,
    existingByUid: null,
    existingByEmail: null,
    configuredOwnerEmail: 'owner@lhse.la',
  });
  assert.equal(bootstrapOwner.allowed, true);
  assert.equal(bootstrapOwner.mode, 'BOOTSTRAP_CONFIGURED_OWNER');

  // Pre-registered ACTIVE user by email binds UID cleanly
  const preRegistered = evaluateUserSignInAuthorization({
    uid: 'fb-staff-1',
    email: 'staff@lhse.la',
    emailVerified: true,
    existingByUid: null,
    existingByEmail: { id: 'u-pre', status: 'ACTIVE', uid: 'pending:staff@lhse.la' },
    configuredOwnerEmail: 'owner@lhse.la',
  });
  assert.equal(preRegistered.allowed, true);
  assert.equal(preRegistered.mode, 'BIND_PREAUTHORIZED_EMAIL');

  // Inactive pre-registered or existing user is blocked
  const inactiveUser = evaluateUserSignInAuthorization({
    uid: 'fb-disabled-1',
    email: 'disabled@lhse.la',
    emailVerified: true,
    existingByUid: { id: 'u-dis', status: 'INACTIVE' },
    existingByEmail: null,
    configuredOwnerEmail: 'owner@lhse.la',
  });
  assert.equal(inactiveUser.allowed, false);
  assert.equal(inactiveUser.code, 'ACCOUNT_INACTIVE');
});

test('SEC-VER-03: Real RFC 6238 TOTP MFA verification, replay window, and session activity', () => {
  const secret = generateBase32Secret();
  assert.ok(secret.length >= 26);

  const nowMs = 1_760_000_000_000;
  const validCode = generateTotpCode(secret, nowMs);
  assert.match(validCode, /^\d{6}$/);

  const verified = verifyTotpCode(secret, validCode, { timestampMs: nowMs });
  assert.equal(verified.valid, true);
  assert.equal(typeof verified.matchedStep, 'number');

  // Adjacent ±30s window is accepted for slight clock drift
  const prevStepCode = generateTotpCode(secret, nowMs - 30_000);
  assert.equal(verifyTotpCode(secret, prevStepCode, { timestampMs: nowMs }).valid, true);

  // Wrong code or malformed input is rejected
  const wrongCode = validCode === '000000' ? '111111' : '000000';
  assert.equal(verifyTotpCode(secret, wrongCode, { timestampMs: nowMs }).valid, false);
  assert.equal(verifyTotpCode(secret, 'abc123', { timestampMs: nowMs }).valid, false);

  const uri = buildOtpAuthUri('md@lhse.la', secret);
  assert.ok(uri.startsWith('otpauth://totp/'));

  // Session active check: Firebase 2FA OR recent verified TOTP >= auth_time
  const activeTotp = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaVerifiedAt: new Date(nowMs - 60_000),
    tokenAuthTimeSec: Math.floor((nowMs - 120_000) / 1000),
    nowMs,
  });
  assert.equal(activeTotp.verified, true);
  assert.equal(activeTotp.method, 'TOTP');

  // Expired (>12h) TOTP is NOT active
  const expiredTotp = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaVerifiedAt: new Date(nowMs - 13 * 60 * 60 * 1000),
    tokenAuthTimeSec: Math.floor((nowMs - 14 * 60 * 60 * 1000) / 1000),
    nowMs,
  });
  assert.equal(expiredTotp.verified, false);

  // TOTP verified BEFORE latest sign-in (auth_time - >60s) requires fresh verification
  const staleTotp = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaVerifiedAt: new Date(nowMs - 180_000),
    tokenAuthTimeSec: Math.floor((nowMs - 30_000) / 1000),
    nowMs,
  });
  assert.equal(staleTotp.verified, false);

  // Firebase native second factor satisfies MFA
  const fb2fa = isMfaSessionActive({
    firebaseSecondFactor: 'totp',
    mfaEnabled: false,
    mfaVerifiedAt: null,
    tokenAuthTimeSec: Math.floor(nowMs / 1000),
    nowMs,
  });
  assert.equal(fb2fa.verified, true);
  assert.equal(fb2fa.method, 'FIREBASE_2FA');
});

test('SEC-VER-04: IDOR/BOLA — EMPLOYEE can read own HR profile but is blocked from peer employee records', () => {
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

test('SEC-VER-05: Cross-department & Cross-office employee isolation for DEPT_OFFICE roles', () => {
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

test('SEC-VER-06: SOD-02 Super Admin isolation & workflow creation scope guard', () => {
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

  // Cannot create workflow targeting invalid approver role (e.g. EMPLOYEE)
  const badApprover = canCreateWorkflowForScope(employeeVte, {
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
    currentApproverRole: 'EMPLOYEE',
  });
  assert.equal(badApprover.allowed, false);
  assert.equal(badApprover.code, 'INVALID_APPROVER_ROLE');

  // Cannot create workflow for another department
  const crossDeptCreate = canCreateWorkflowForScope(employeeVte, {
    departmentId: DEPT_FLY,
    officeId: OFF_VTE,
    currentApproverRole: 'EXECUTIVE_MD',
  });
  assert.equal(crossDeptCreate.allowed, false);
  assert.equal(crossDeptCreate.code, 'DENY_SCOPE_MISMATCH');
});

test('SEC-VER-07: Workflow BOLA, Cross-Office approval prevention, and Fail-Closed MFA', () => {
  const empApprove = canActOnWorkflowRecord(
    employeeVte,
    { requesterUserId: hrManager.id, departmentId: DEPT_ADM, officeId: OFF_VTE },
    'APPROVE',
  );
  assert.equal(empApprove.allowed, false);
  assert.equal(empApprove.code, 'DENY_ROLE_SCOPE');

  const crossOfficeApprove = canActOnWorkflowRecord(
    flyAshSupHsa,
    { requesterUserId: employeeVte.id, departmentId: DEPT_ADM, officeId: OFF_VTE },
    'APPROVE',
  );
  assert.equal(crossOfficeApprove.allowed, false);
  assert.equal(crossOfficeApprove.code, 'DENY_SCOPE_MISMATCH');

  const validHsaApprove = canActOnWorkflowRecord(
    flyAshSupHsa,
    { requesterUserId: employeeVte.id, departmentId: DEPT_FLY, officeId: OFF_HSA },
    'APPROVE',
  );
  assert.equal(validHsaApprove.allowed, true);

  // Without MFA verified, APPROVE is denied fail-closed
  const noMfaApprove = validateServerWorkflowAction({
    role: 'EXECUTIVE_MD',
    actorUserId: executiveMd.id,
    requesterUserId: employeeVte.id,
    currentStatus: 'UNDER_REVIEW',
    action: 'APPROVE',
    mfaVerified: false,
  });
  assert.equal(noMfaApprove.allowed, false);
  assert.equal(noMfaApprove.code, 'DENY_MFA_REQUIRED');
});

test('SEC-VER-08: SOD-01 Self-approval blocked and SOD-03 Internal Auditor read-only enforced', () => {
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

test('SEC-VER-09: Privilege escalation protection on IAM role changes', () => {
  const hrToExec = validateRoleChangeAuthorization({
    actorUserId: hrManager.id,
    actorRole: 'HR_MANAGER',
    targetUserId: employeeVte.id,
    targetCurrentRole: 'EMPLOYEE',
    nextRole: 'EXECUTIVE_MD',
  });
  assert.equal(hrToExec.allowed, false);
  assert.equal(hrToExec.code, 'DENY_PRIVILEGE_ESCALATION');

  const selfRoleChange = validateRoleChangeAuthorization({
    actorUserId: executiveMd.id,
    actorRole: 'EXECUTIVE_MD',
    targetUserId: executiveMd.id,
    targetCurrentRole: 'EXECUTIVE_MD',
    nextRole: 'SUPER_ADMIN',
  });
  assert.equal(selfRoleChange.allowed, false);
  assert.equal(selfRoleChange.code, 'DENY_SELF_ROLE_CHANGE');

  const validRoleChange = validateRoleChangeAuthorization({
    actorUserId: executiveMd.id,
    actorRole: 'EXECUTIVE_MD',
    targetUserId: employeeVte.id,
    targetCurrentRole: 'EMPLOYEE',
    nextRole: 'FINANCE_MANAGER',
  });
  assert.equal(validRoleChange.allowed, true);
});

test('SEC-VER-10: CSRF Origin+Referer enforcement and API Rate Limiter', () => {
  assert.equal(isTrustedMutationOrigin('https://lhse.run.app', 'lhse.run.app'), true);
  assert.equal(isTrustedMutationOrigin('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isTrustedMutationOrigin('https://attacker.example.com', 'lhse.run.app'), false);
  assert.equal(isTrustedMutationOrigin(undefined, 'lhse.run.app', 'https://attacker.example.com/phish'), false);
  assert.equal(isTrustedMutationOrigin(undefined, 'lhse.run.app', 'https://lhse.run.app/workflows'), true);

  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });
  assert.equal(limiter.consume('ip-1', 1000).allowed, true);
  assert.equal(limiter.consume('ip-1', 2000).allowed, true);
  assert.equal(limiter.consume('ip-1', 3000).allowed, false);
  assert.equal(limiter.consume('ip-1', 65_000).allowed, true);
});

test('SEC-VER-11: Audit log sensitive field redaction and SHA-256 tamper-evident hash chain', () => {
  const redacted = redactSensitiveMetadata({
    reason: 'Approved',
    password: 'secret-value',
    idToken: 'eyJ...',
    mfaSecret: 'JBSWY3DPEHPK3PXP',
    nested: { api_key: 'sk-123', safeField: 'ok' },
  });
  assert.equal(redacted.reason, 'Approved');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.idToken, '[REDACTED]');
  assert.equal(redacted.mfaSecret, '[REDACTED]');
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

  const tampered = verifyAuditHashChain([
    { ...row1Base, summaryEn: 'Tampered summary', metadataJson: { prevHash: 'GENESIS', chainHash: h1 } },
    { ...row2Base, metadataJson: { prevHash: h1, chainHash: h2 } },
  ]);
  assert.equal(tampered.valid, false);
  assert.deepEqual(tampered.brokenIds, ['a1']);
});

test('SEC-VER-12: Phase 2 Official Correspondence RBAC/ABAC & confidentiality isolation', () => {
  const empConf = canReadCorrespondenceRecord(employeeVte, {
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
    priority: 'CONFIDENTIAL',
  });
  assert.equal(empConf.allowed, false);
  assert.equal(empConf.code, 'DENY_CONFIDENTIAL_CLASSIFICATION');

  const crossOffice = canReadCorrespondenceRecord(flyAshSupHsa, {
    departmentId: DEPT_ADM,
    officeId: OFF_VTE,
    priority: 'NORMAL',
  });
  assert.equal(crossOffice.allowed, false);
  assert.equal(crossOffice.code, 'DENY_SCOPE_MISMATCH');

  assert.equal(
    canReadCorrespondenceRecord(internalAuditor, { departmentId: DEPT_FLY, officeId: OFF_HSA, priority: 'CONFIDENTIAL' }).allowed,
    true,
  );
  assert.equal(
    canMutateCorrespondenceRecord(internalAuditor, { departmentId: DEPT_ADM, officeId: OFF_VTE }).code,
    'DENY_SOD_AUDITOR_READ_ONLY',
  );
});

test('SEC-VER-13: Phase 2 Secure Document Vault classification, SOD-02, and SHA-256 integrity', () => {
  assert.equal(
    canReadVaultDocument(deptManagerAdmVte, {
      departmentId: DEPT_ADM,
      officeId: OFF_VTE,
      classification: 'RESTRICTED',
      ownerUserId: null,
    }).code,
    'DENY_RESTRICTED_CLASSIFICATION',
  );
  assert.equal(
    canReadVaultDocument(executiveMd, {
      departmentId: DEPT_ADM,
      officeId: OFF_VTE,
      classification: 'RESTRICTED',
      ownerUserId: null,
    }).allowed,
    true,
  );
  assert.equal(
    canReadVaultDocument(internalAuditor, {
      departmentId: DEPT_ADM,
      officeId: OFF_VTE,
      classification: 'RESTRICTED',
      ownerUserId: null,
    }).allowed,
    true,
  );

  assert.equal(
    canMutateVaultDocument(superAdmin, {
      departmentId: DEPT_ADM,
      officeId: OFF_VTE,
      classification: 'INTERNAL',
    }).code,
    'DENY_SOD_SUPER_ADMIN_ISOLATION',
  );

  const d1 = computeDocumentSha256({
    docCode: 'DOC-1',
    fileName: 'a.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1024,
    titleEn: 'Policy',
    description: 'Enterprise Policy',
  });
  const d2 = computeDocumentSha256({
    docCode: 'DOC-1',
    fileName: 'a.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1024,
    titleEn: 'Policy',
    description: 'Enterprise Policy',
  });
  assert.equal(d1.length, 64);
  assert.equal(d1, d2);
});

test('SEC-VER-14: Phase 2 Meeting Management cross-office isolation & Notification strict ownership', () => {
  assert.equal(
    canReadMeetingRecord(flyAshSupHsa, {
      departmentId: DEPT_ADM,
      officeId: OFF_VTE,
      meetingType: 'EXECUTIVE',
      organizerUserId: null,
    }).code,
    'DENY_SCOPE_MISMATCH',
  );
  assert.equal(
    canMutateMeetingRecord(internalAuditor, { departmentId: DEPT_ADM, officeId: OFF_VTE }).code,
    'DENY_SOD_AUDITOR_READ_ONLY',
  );

  assert.equal(canAccessNotification(employeeVte, { recipientUserId: employeeVte.id }).allowed, true);
  assert.equal(
    canAccessNotification(executiveMd, { recipientUserId: employeeVte.id }).code,
    'DENY_OWNERSHIP_MISMATCH',
  );
});
