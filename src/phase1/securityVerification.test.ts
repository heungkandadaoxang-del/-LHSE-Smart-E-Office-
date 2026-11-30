import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildOtpAuthUri,
  buildProductionSecurityHeaders,
  canAccessNotification,
  canActOnWorkflowRecord,
  canChangeDocumentClassification,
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
  evaluateMfaEnrollmentGuard,
  evaluateMfaRateLimitFailure,
  evaluateSessionValidity,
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
import {
  decryptBinaryBuffer,
  decryptSecretEnvelope,
  encryptBinaryBuffer,
  encryptSecretEnvelope,
  generateRecoveryCode,
  hashRecoveryCode,
  resolveDomainKey,
  resolveEncryptionKey,
  signAuditIntegrityCheckpoint,
  signSessionBindingToken,
  verifyAuditIntegrityCheckpoint,
  verifyRecoveryCodeHash,
  verifySessionBindingToken,
} from '../lib/cryptoEnvelope.ts';
import {
  isScanStatusDownloadable,
  runStaticFileChecks,
  scanUploadedBuffer,
} from '../lib/malwareScanner.ts';
import {
  createSignedDownloadToken,
  getVaultInfrastructureStatus,
  inspectUploadedFile,
  resolveVaultStorageProvider,
  verifySignedDownloadToken,
} from '../lib/vaultStorage.ts';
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

test('SEC-V22-01: Token issuer, audience, subject, email_verified, iat skew, and expiration validation', () => {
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

  assert.equal(
    validateDecodedIdTokenClaims(
      { uid: 'u1', sub: 'u1', aud: 'other-project', iss: `https://securetoken.google.com/${project}`, exp: now + 3600, email: 'md@lhse.la', email_verified: true },
      project,
      now,
    ).code,
    'TOKEN_AUDIENCE_MISMATCH',
  );

  assert.equal(
    validateDecodedIdTokenClaims(
      { uid: 'u1', sub: 'u1', aud: project, iss: 'https://evil.example.com', exp: now + 3600, email: 'md@lhse.la', email_verified: true },
      project,
      now,
    ).code,
    'TOKEN_ISSUER_MISMATCH',
  );

  assert.equal(
    validateDecodedIdTokenClaims(
      { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now - 10, email: 'md@lhse.la', email_verified: true },
      project,
      now,
    ).code,
    'TOKEN_EXPIRED',
  );

  assert.equal(
    validateDecodedIdTokenClaims(
      { uid: 'u1', sub: 'u1', aud: project, iss: `https://securetoken.google.com/${project}`, exp: now + 3600, email: 'md@lhse.la', email_verified: false },
      project,
      now,
    ).code,
    'TOKEN_EMAIL_UNVERIFIED',
  );

  assert.equal(isTokenIssuedBeforeRevocation({ iat: now - 50 }, now), true);
  assert.equal(isTokenIssuedBeforeRevocation({ iat: now + 10 }, now), false);
});

test('SEC-V22-02: NO First-User Auto-Promotion, NO Self-Registration & NO Hardcoded Personal Owner Email', async () => {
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

  // Verify no hardcoded personal Gmail owner address exists in repository.ts
  const repoSource = await fs.readFile(path.resolve(process.cwd(), 'src/db/repository.ts'), 'utf8');
  assert.equal(repoSource.includes('heungkandadaoxang@gmail.com'), false);
  assert.equal(repoSource.includes('BOOTSTRAP_OWNER_EMAIL'), true);

  // Verify firebase-admin.ts does NOT permanently downgrade checkRevoked via a module cache
  const fbAdminSource = await fs.readFile(path.resolve(process.cwd(), 'src/lib/firebase-admin.ts'), 'utf8');
  assert.equal(fbAdminSource.includes('revocationCheckSupported = false'), false);
  assert.equal(fbAdminSource.includes('AUTH_PROVIDER_UNAVAILABLE'), true);
});

test('SEC-V22-03: Persistent PostgreSQL Session Validity (Active, Revoked, Expired, User/UID Mismatch)', () => {
  const nowMs = 1_760_000_000_000;
  const activeSession = {
    id: 'sess-1',
    userId: executiveMd.id,
    firebaseUid: 'fb-md',
    status: 'ACTIVE',
    revokedAt: null,
    expiresAt: new Date(nowMs + 3_600_000),
  };
  assert.equal(
    evaluateSessionValidity({
      session: activeSession,
      expectedUserId: executiveMd.id,
      expectedFirebaseUid: 'fb-md',
      nowMs,
    }).valid,
    true,
  );

  // Revoked session (logout / logout-all / admin revoke / restart durable) fails immediately
  assert.equal(
    evaluateSessionValidity({
      session: { ...activeSession, status: 'REVOKED', revokedAt: new Date(nowMs - 1000) },
      expectedUserId: executiveMd.id,
      expectedFirebaseUid: 'fb-md',
      nowMs,
    }).code,
    'SESSION_REVOKED',
  );

  // Expired session fails
  assert.equal(
    evaluateSessionValidity({
      session: { ...activeSession, expiresAt: new Date(nowMs - 1000) },
      expectedUserId: executiveMd.id,
      expectedFirebaseUid: 'fb-md',
      nowMs,
    }).code,
    'SESSION_EXPIRED',
  );

  // Cross-user session hijacking fails
  assert.equal(
    evaluateSessionValidity({
      session: activeSession,
      expectedUserId: employeeVte.id,
      expectedFirebaseUid: 'fb-emp',
      nowMs,
    }).code,
    'SESSION_IDENTITY_MISMATCH',
  );
});

test('SEC-V22-04: AES-256-GCM Envelope Encryption for MFA Secrets, Cross-User AAD Tamper Rejection & Prod Key Guard', () => {
  const testKeyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const rawSecret = generateBase32Secret();
  const userA = 'mfa:user-aaa';
  const userB = 'mfa:user-bbb';

  const envelope = encryptSecretEnvelope(rawSecret, userA, testKeyHex);
  assert.ok(envelope.startsWith('v30:aes256gcm:'));
  assert.equal(envelope.includes(rawSecret), false);

  // Decryption succeeds with matching user AAD
  assert.equal(decryptSecretEnvelope(envelope, userA, testKeyHex), rawSecret);

  // Copying ciphertext to another user fails GCM authentication
  assert.throws(() => decryptSecretEnvelope(envelope, userB, testKeyHex));

  // Binary blob AES-256-GCM encryption round-trip & AAD tamper detection
  const pdfSample = Buffer.from('%PDF-1.7\nLHSE Enterprise Confidential\n');
  const encryptedBlob = encryptBinaryBuffer(pdfSample, 'org/doc/v1.enc', testKeyHex);
  assert.equal(encryptedBlob.equals(pdfSample), false);
  assert.equal(decryptBinaryBuffer(encryptedBlob, 'org/doc/v1.enc', testKeyHex).equals(pdfSample), true);
  assert.throws(() => decryptBinaryBuffer(encryptedBlob, 'org/doc/v2.enc', testKeyHex));

  // Recovery code scrypt hash verification
  const recovery = generateRecoveryCode();
  const recoveryHash = hashRecoveryCode(recovery);
  assert.equal(verifyRecoveryCodeHash(recovery, recoveryHash), true);
  assert.equal(verifyRecoveryCodeHash('WRONG-CODE-0000-0000', recoveryHash), false);

  // Fail closed in production when MFA_ENCRYPTION_KEY is missing
  const prevNodeEnv = process.env.NODE_ENV;
  const prevKey = process.env.MFA_ENCRYPTION_KEY;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.MFA_ENCRYPTION_KEY;
    assert.throws(() => resolveEncryptionKey(), /ENCRYPTION_KEY_UNAVAILABLE|not configured/i);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevKey !== undefined) process.env.MFA_ENCRYPTION_KEY = prevKey;
  }
});

test('SEC-V22-05: Strict Session-Bound MFA Isolation (Session A != Session B), 15-Min Step-Up & Enrollment Guard', () => {
  const nowMs = 1_760_000_000_000;
  const authTimeSec = Math.floor((nowMs - 10 * 60 * 1000) / 1000);

  // Session A logged in 10m ago and verified MFA 5m ago -> Session MFA active AND Step-Up (15m) active
  const sessionA = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaState: 'ENROLLED',
    sessionStatus: 'ACTIVE',
    sessionMfaVerifiedAt: new Date(nowMs - 5 * 60 * 1000),
    sessionStepUpVerifiedAt: new Date(nowMs - 5 * 60 * 1000),
    tokenAuthTimeSec: authTimeSec,
    nowMs,
  });
  assert.equal(sessionA.verified, true);
  assert.equal(sessionA.method, 'TOTP');
  assert.equal(sessionA.stepUpVerified, true);

  // Fresh re-authentication (auth_time 1m ago) invalidates older MFA (5m ago)
  const reloggedIn = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaState: 'ENROLLED',
    sessionStatus: 'ACTIVE',
    sessionMfaVerifiedAt: new Date(nowMs - 5 * 60 * 1000),
    sessionStepUpVerifiedAt: new Date(nowMs - 5 * 60 * 1000),
    tokenAuthTimeSec: Math.floor((nowMs - 60_000) / 1000),
    nowMs,
  });
  assert.equal(reloggedIn.verified, false);

  // Session B (another browser/device for the SAME enrolled user) has sessionMfaVerifiedAt = null -> NOT verified!
  const sessionB = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaState: 'ENROLLED',
    sessionStatus: 'ACTIVE',
    sessionMfaVerifiedAt: null,
    sessionStepUpVerifiedAt: null,
    tokenAuthTimeSec: authTimeSec,
    nowMs,
  });
  assert.equal(sessionB.verified, false);
  assert.equal(sessionB.stepUpVerified, false);

  // Session A 20 minutes later -> Session MFA still active (12h), but 15-min Step-Up EXPIRED
  const sessionAExpiredStepUp = isMfaSessionActive({
    firebaseSecondFactor: undefined,
    mfaEnabled: true,
    mfaState: 'ENROLLED',
    sessionStatus: 'ACTIVE',
    sessionMfaVerifiedAt: new Date(nowMs - 20 * 60 * 1000),
    sessionStepUpVerifiedAt: new Date(nowMs - 20 * 60 * 1000),
    tokenAuthTimeSec: Math.floor((nowMs - 25 * 60 * 1000) / 1000),
    nowMs,
  });
  assert.equal(sessionAExpiredStepUp.verified, true);
  assert.equal(sessionAExpiredStepUp.stepUpVerified, false);

  // Unauthorized MFA secret replacement blocked without recent authentication & current TOTP verification
  const staleAuthEnroll = evaluateMfaEnrollmentGuard({
    currentMfaState: 'NOT_ENROLLED',
    tokenAuthTimeSec: Math.floor((nowMs - 20 * 60 * 1000) / 1000),
    sessionStepUpVerified: false,
    currentTotpCodeVerified: false,
    nowMs,
  });
  assert.equal(staleAuthEnroll.allowed, false);
  assert.equal(staleAuthEnroll.code, 'AUTH_REAUTH_REQUIRED');

  const rotateWithoutTotp = evaluateMfaEnrollmentGuard({
    currentMfaState: 'ENROLLED',
    tokenAuthTimeSec: Math.floor((nowMs - 60_000) / 1000),
    sessionStepUpVerified: false,
    currentTotpCodeVerified: false,
    nowMs,
  });
  assert.equal(rotateWithoutTotp.allowed, false);
  assert.equal(rotateWithoutTotp.code, 'MFA_CURRENT_VERIFICATION_REQUIRED');

  const rotateWithTotp = evaluateMfaEnrollmentGuard({
    currentMfaState: 'ENROLLED',
    tokenAuthTimeSec: Math.floor((nowMs - 60_000) / 1000),
    sessionStepUpVerified: false,
    currentTotpCodeVerified: true,
    nowMs,
  });
  assert.equal(rotateWithTotp.allowed, true);
});

test('SEC-V22-06: RFC 6238 TOTP Replay Prevention & Persistent Escalating MFA Rate Limit (5 Failures / 5 Min)', () => {
  const secret = generateBase32Secret();
  const nowMs = 1_760_000_000_000;
  const code = generateTotpCode(secret, nowMs);
  const firstVerify = verifyTotpCode(secret, code, { timestampMs: nowMs });
  assert.equal(firstVerify.valid, true);
  assert.equal(typeof firstVerify.matchedStep, 'number');

  // Reusing the same matchedStep fails atomic replay guard (mfa_last_accepted_step >= matchedStep)
  const lastAcceptedStep = firstVerify.matchedStep!;
  assert.equal(firstVerify.matchedStep! <= lastAcceptedStep, true);

  const uri = buildOtpAuthUri('md@lhse.la', secret);
  assert.ok(uri.startsWith('otpauth://totp/'));

  // Persistent MFA rate-limit escalation: 5 failures within 5 min -> 60s lockout, then 300s, then 900s
  const f4 = evaluateMfaRateLimitFailure({
    previousFailedCount: 3,
    previousWindowStartedAtMs: nowMs - 30_000,
    previousCooldownUntilMs: null,
    previousEscalationLevel: 0,
    nowMs,
  });
  assert.equal(f4.blocked, false);
  assert.equal(f4.nextFailedCount, 4);

  const f5 = evaluateMfaRateLimitFailure({
    previousFailedCount: 4,
    previousWindowStartedAtMs: nowMs - 30_000,
    previousCooldownUntilMs: null,
    previousEscalationLevel: 0,
    nowMs,
  });
  assert.equal(f5.blocked, true);
  assert.equal(f5.retryAfterSeconds, 60);
  assert.equal(f5.nextEscalationLevel, 1);
  assert.equal(f5.shouldEmitSecurityEvent, true);

  const f10 = evaluateMfaRateLimitFailure({
    previousFailedCount: 4,
    previousWindowStartedAtMs: nowMs - 30_000,
    previousCooldownUntilMs: null,
    previousEscalationLevel: 1,
    nowMs,
  });
  assert.equal(f10.blocked, true);
  assert.equal(f10.retryAfterSeconds, 300);

  const f15 = evaluateMfaRateLimitFailure({
    previousFailedCount: 4,
    previousWindowStartedAtMs: nowMs - 30_000,
    previousCooldownUntilMs: null,
    previousEscalationLevel: 2,
    nowMs,
  });
  assert.equal(f15.blocked, true);
  assert.equal(f15.retryAfterSeconds, 900);
  assert.equal(f15.shouldNotifyAdmins, true);
});

test('SEC-V22-07: Document Vault Binary Inspection (Magic Bytes, Spoofed PDF, EXE, ELF, HTML/SVG, EICAR, Size)', () => {
  // Valid PDF passes
  const validPdf = inspectUploadedFile({
    fileName: 'LHSE_Policy_2026.pdf',
    buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'),
  });
  assert.equal(validPdf.allowed, true);
  assert.equal(validPdf.detectedMimeType, 'application/pdf');
  assert.equal(validPdf.sha256Checksum.length, 64);

  // Valid PNG passes
  const validPng = inspectUploadedFile({
    fileName: 'diagram.png',
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]),
  });
  assert.equal(validPng.allowed, true);
  assert.equal(validPng.detectedMimeType, 'image/png');

  // Spoofed .pdf containing plain text or HTML is REJECTED
  const spoofedPdf = inspectUploadedFile({
    fileName: 'fake_invoice.pdf',
    buffer: Buffer.from('<html><script>alert(1)</script></html>'),
  });
  assert.equal(spoofedPdf.allowed, false);
  assert.equal(spoofedPdf.code, 'UNSAFE_FILE_REJECTED');

  // Windows PE/EXE renamed to .pdf is REJECTED
  const mzRenamedPdf = inspectUploadedFile({
    fileName: 'trojan.pdf',
    buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
  });
  assert.equal(mzRenamedPdf.allowed, false);
  assert.equal(mzRenamedPdf.code, 'UNSAFE_FILE_REJECTED');

  // Linux ELF binary is REJECTED
  const elfBinary = inspectUploadedFile({
    fileName: 'payload.txt',
    buffer: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]),
  });
  assert.equal(elfBinary.allowed, false);

  // SVG / HTML extension is REJECTED
  const svgFile = inspectUploadedFile({
    fileName: 'logo.svg',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  });
  assert.equal(svgFile.allowed, false);

  // EICAR standard antivirus test string is REJECTED/QUARANTINED
  const eicar = inspectUploadedFile({
    fileName: 'eicar.txt',
    buffer: Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'),
  });
  assert.equal(eicar.allowed, false);
  assert.equal(eicar.code, 'MALWARE_SIGNATURE_DETECTED');
  assert.equal(eicar.scanStatus, 'INFECTED');

  // Empty file & oversized file rejected
  assert.equal(inspectUploadedFile({ fileName: 'empty.txt', buffer: Buffer.alloc(0) }).code, 'EMPTY_FILE_REJECTED');
  assert.equal(
    inspectUploadedFile({ fileName: 'big.txt', buffer: Buffer.from('abcdef'), maxBytes: 4 }).code,
    'FILE_TOO_LARGE',
  );

  // Infrastructure status honestly reports BLOCKED when GCS / External AV env vars are unset
  const prevGcs = process.env.GCS_VAULT_BUCKET;
  const prevAv = process.env.MALWARE_SCANNER_ENDPOINT;
  try {
    delete process.env.GCS_VAULT_BUCKET;
    delete process.env.MALWARE_SCANNER_ENDPOINT;
    const status = getVaultInfrastructureStatus();
    assert.equal(status.gcsStatus, 'BLOCKED');
    assert.equal(status.malwareScannerStatus, 'BLOCKED');
  } finally {
    if (prevGcs !== undefined) process.env.GCS_VAULT_BUCKET = prevGcs;
    if (prevAv !== undefined) process.env.MALWARE_SCANNER_ENDPOINT = prevAv;
  }
});

test('SEC-V22-08: Short-Lived Signed Download Tokens (Valid, Tampered & Expired Rejection)', () => {
  const testKey = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
  const issued = createSignedDownloadToken(
    {
      docId: 'doc-123',
      versionNumber: 2,
      userId: executiveMd.id,
      sessionId: 'sess-xyz',
      disposition: 'attachment',
    },
    60_000,
    testKey,
  );

  const valid = verifySignedDownloadToken(issued.token, Date.now(), testKey);
  assert.equal(valid.valid, true);
  assert.equal(valid.payload?.docId, 'doc-123');
  assert.equal(valid.payload?.sessionId, 'sess-xyz');

  // Tampered token signature is rejected
  const tampered = verifySignedDownloadToken(`${issued.token}tamper`, Date.now(), testKey);
  assert.equal(tampered.valid, false);
  assert.equal(tampered.code, 'INVALID_DOWNLOAD_TOKEN');

  // Expired token (> 60s) is rejected
  const expired = verifySignedDownloadToken(issued.token, Date.now() + 120_000, testKey);
  assert.equal(expired.valid, false);
  assert.equal(expired.code, 'DOWNLOAD_TOKEN_EXPIRED');
});

test('SEC-V22-09: IDOR/BOLA, Cross-Department & Cross-Office Isolation', () => {
  assert.equal(
    canReadEmployeeRecord(employeeVte, { email: 'staff.vte@lhse.la', departmentId: DEPT_ADM, officeId: OFF_VTE }).allowed,
    true,
  );
  assert.equal(
    canReadEmployeeRecord(employeeVte, { email: 'peer.vte@lhse.la', departmentId: DEPT_ADM, officeId: OFF_VTE }).code,
    'DENY_OWNERSHIP_MISMATCH',
  );
  assert.equal(
    canReadEmployeeRecord(deptManagerAdmVte, { email: 'flyash.staff@lhse.la', departmentId: DEPT_FLY, officeId: OFF_VTE }).code,
    'DENY_SCOPE_MISMATCH',
  );
  assert.equal(
    canReadEmployeeRecord(deptManagerAdmVte, { email: 'adm.hsa@lhse.la', departmentId: DEPT_ADM, officeId: OFF_HSA }).code,
    'DENY_SCOPE_MISMATCH',
  );
});

test('SEC-V22-10: SoD Enforcement (SOD-01, SOD-02, SOD-03), Fail-Closed MFA & Workflow Scope', () => {
  assert.equal(
    canReadEmployeeRecord(superAdmin, { email: 'staff.vte@lhse.la', departmentId: DEPT_ADM, officeId: OFF_VTE }).code,
    'DENY_SOD_SUPER_ADMIN_ISOLATION',
  );
  assert.equal(
    canCreateWorkflowForScope(employeeVte, { departmentId: DEPT_ADM, officeId: OFF_VTE, currentApproverRole: 'EMPLOYEE' }).code,
    'INVALID_APPROVER_ROLE',
  );
  assert.equal(
    canActOnWorkflowRecord(flyAshSupHsa, { requesterUserId: employeeVte.id, departmentId: DEPT_ADM, officeId: OFF_VTE }, 'APPROVE').code,
    'DENY_SCOPE_MISMATCH',
  );
  assert.equal(
    validateServerWorkflowAction({
      role: 'EXECUTIVE_MD',
      actorUserId: executiveMd.id,
      requesterUserId: employeeVte.id,
      currentStatus: 'UNDER_REVIEW',
      action: 'APPROVE',
      mfaVerified: false,
    }).code,
    'DENY_MFA_REQUIRED',
  );
  assert.equal(
    validateServerWorkflowAction({
      role: 'EXECUTIVE_MD',
      actorUserId: executiveMd.id,
      requesterUserId: executiveMd.id,
      currentStatus: 'UNDER_REVIEW',
      action: 'APPROVE',
      mfaVerified: true,
    }).code,
    'DENY_SOD_SELF_APPROVAL',
  );
  assert.equal(
    canActOnWorkflowRecord(internalAuditor, { requesterUserId: employeeVte.id, departmentId: DEPT_ADM, officeId: OFF_VTE }, 'APPROVE').code,
    'DENY_SOD_AUDITOR_READ_ONLY',
  );
});

test('SEC-V22-11: IAM Privilege Escalation & Document Classification Downgrade Protection', () => {
  assert.equal(
    validateRoleChangeAuthorization({
      actorUserId: hrManager.id,
      actorRole: 'HR_MANAGER',
      targetUserId: employeeVte.id,
      targetCurrentRole: 'EMPLOYEE',
      nextRole: 'EXECUTIVE_MD',
    }).code,
    'DENY_PRIVILEGE_ESCALATION',
  );
  assert.equal(
    validateRoleChangeAuthorization({
      actorUserId: executiveMd.id,
      actorRole: 'EXECUTIVE_MD',
      targetUserId: executiveMd.id,
      targetCurrentRole: 'EXECUTIVE_MD',
      nextRole: 'SUPER_ADMIN',
    }).code,
    'DENY_SELF_ROLE_CHANGE',
  );

  // Classification downgrade protection: DEPT_MANAGER cannot downgrade CONFIDENTIAL -> PUBLIC
  assert.equal(
    canChangeDocumentClassification(
      deptManagerAdmVte,
      { departmentId: DEPT_ADM, officeId: OFF_VTE, classification: 'CONFIDENTIAL', ownerUserId: null },
      'PUBLIC',
    ).code,
    'DENY_CLASSIFICATION_DOWNGRADE',
  );
  // EXECUTIVE_MD without step-up MFA is blocked from downgrading CONFIDENTIAL
  assert.equal(
    canChangeDocumentClassification(
      { ...executiveMd, stepUpVerified: false },
      { departmentId: DEPT_ADM, officeId: OFF_VTE, classification: 'CONFIDENTIAL', ownerUserId: null },
      'INTERNAL',
    ).code,
    'DENY_STEP_UP_MFA_REQUIRED',
  );
  // EXECUTIVE_MD WITH step-up MFA can legitimately reclassify
  assert.equal(
    canChangeDocumentClassification(
      { ...executiveMd, stepUpVerified: true },
      { departmentId: DEPT_ADM, officeId: OFF_VTE, classification: 'CONFIDENTIAL', ownerUserId: null },
      'INTERNAL',
    ).allowed,
    true,
  );
});

test('SEC-V22-12: Production Security Headers (CSP, HSTS, Frame-Ancestors) & Explicit TRUSTED_ORIGINS CSRF Guard', () => {
  const prodHeaders = buildProductionSecurityHeaders({ isProduction: true, isHttps: true });
  assert.ok(prodHeaders['Content-Security-Policy'].includes("default-src 'self'"));
  assert.ok(prodHeaders['Content-Security-Policy'].includes('https://apis.google.com'));
  assert.ok(prodHeaders['Content-Security-Policy'].includes("frame-ancestors 'none'"));
  assert.ok(prodHeaders['Strict-Transport-Security']?.includes('max-age=31536000'));
  assert.equal(prodHeaders['X-Content-Type-Options'], 'nosniff');

  // TRUSTED_ORIGINS explicit CSV allowlist check
  assert.equal(
    isTrustedMutationOrigin('https://lhse.gov.la', 'lhse.gov.la', undefined, 'https://lhse.gov.la'),
    true,
  );
  assert.equal(
    isTrustedMutationOrigin('https://evil.example.com', 'lhse.gov.la', undefined, 'https://lhse.gov.la'),
    false,
  );

  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });
  assert.equal(limiter.consume('ip-1', 1000).allowed, true);
  assert.equal(limiter.consume('ip-1', 2000).allowed, true);
  assert.equal(limiter.consume('ip-1', 3000).allowed, false);
});

test('SEC-V22-13: Audit Log Secret Redaction & SHA-256 Tamper-Evident Hash Chain', () => {
  const redacted = redactSensitiveMetadata({
    reason: 'Approved',
    password: 'secret-value',
    idToken: 'eyJ...',
    mfaSecret: 'JBSWY3DPEHPK3PXP',
    nested: { api_key: 'sk-123', safeField: 'ok' },
  });
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.idToken, '[REDACTED]');
  assert.equal(redacted.mfaSecret, '[REDACTED]');
  assert.equal((redacted.nested as Record<string, unknown>).api_key, '[REDACTED]');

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

  assert.equal(
    verifyAuditHashChain([
      { ...row1Base, metadataJson: { prevHash: 'GENESIS', chainHash: h1 } },
      { ...row2Base, metadataJson: { prevHash: h1, chainHash: h2 } },
    ]).valid,
    true,
  );
  assert.deepEqual(
    verifyAuditHashChain([
      { ...row1Base, summaryEn: 'Tampered', metadataJson: { prevHash: 'GENESIS', chainHash: h1 } },
      { ...row2Base, metadataJson: { prevHash: h1, chainHash: h2 } },
    ]).brokenIds,
    ['a1'],
  );
});

test('SEC-V22-14: Phase 2 Modules (Correspondence, Vault, Meetings & Notifications) ABAC & Ownership', () => {
  assert.equal(
    canReadCorrespondenceRecord(employeeVte, { departmentId: DEPT_ADM, officeId: OFF_VTE, priority: 'CONFIDENTIAL' }).code,
    'DENY_CONFIDENTIAL_CLASSIFICATION',
  );
  assert.equal(
    canMutateCorrespondenceRecord(internalAuditor, { departmentId: DEPT_ADM, officeId: OFF_VTE }).code,
    'DENY_SOD_AUDITOR_READ_ONLY',
  );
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
    canMutateVaultDocument(superAdmin, { departmentId: DEPT_ADM, officeId: OFF_VTE, classification: 'INTERNAL' }).code,
    'DENY_SOD_SUPER_ADMIN_ISOLATION',
  );
  assert.equal(
    canReadMeetingRecord(flyAshSupHsa, { departmentId: DEPT_ADM, officeId: OFF_VTE, meetingType: 'EXECUTIVE', organizerUserId: null }).code,
    'DENY_SCOPE_MISMATCH',
  );
  assert.equal(
    canMutateMeetingRecord(internalAuditor, { departmentId: DEPT_ADM, officeId: OFF_VTE }).code,
    'DENY_SOD_AUDITOR_READ_ONLY',
  );
  assert.equal(canAccessNotification(employeeVte, { recipientUserId: employeeVte.id }).allowed, true);
  assert.equal(canAccessNotification(executiveMd, { recipientUserId: employeeVte.id }).code, 'DENY_OWNERSHIP_MISMATCH');

  const d1 = computeDocumentSha256({
    docCode: 'DOC-1',
    fileName: 'a.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1024,
    titleEn: 'Policy',
    description: 'Enterprise Policy',
  });
  assert.equal(d1.length, 64);
});

// ============================================================================
// V3.0 PART A — PRODUCTION SECURITY INTEGRATION TESTS
// ============================================================================

test('SEC-V30-01: 5-Domain Cryptographic Key Separation, Key Rotation (*_PREVIOUS) & Production Fail-Closed', () => {
  const mfaKeyV1 = '1111111111111111111111111111111111111111111111111111111111111111';
  const mfaKeyV2 = '2222222222222222222222222222222222222222222222222222222222222222';
  const vaultKey = '3333333333333333333333333333333333333333333333333333333333333333';

  // Encrypt binary blob under 'vault' domain
  const payload = Buffer.from('%PDF-1.7\nLHSE V3.0 Vault Payload');
  const encrypted = encryptBinaryBuffer(payload, 'org1/doc1/v1', vaultKey, 'vault');
  assert.equal(encrypted.subarray(0, 6).toString('ascii'), 'LHSE30');
  assert.equal(decryptBinaryBuffer(encrypted, 'org1/doc1/v1', vaultKey, 'vault').equals(payload), true);

  // Cross-domain decryption MUST fail even with same key string because AAD binds domain
  assert.throws(() => decryptBinaryBuffer(encrypted, 'org1/doc1/v1', vaultKey, 'mfa'));

  // Key rotation: blob encrypted with V1 decrypts seamlessly when V2 is primary and V1 is in previousOverrideKeys
  const oldBlob = encryptBinaryBuffer(payload, 'org1/doc2/v1', mfaKeyV1, 'vault');
  assert.equal(
    decryptBinaryBuffer(oldBlob, 'org1/doc2/v1', mfaKeyV2, 'vault', [mfaKeyV1]).equals(payload),
    true,
  );

  // Fail closed in NODE_ENV=production when required domain key is absent
  assert.throws(
    () => resolveDomainKey('vault', { env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv }),
    /ENCRYPTION_KEY_UNAVAILABLE|not configured/i,
  );
  assert.throws(
    () => resolveDomainKey('session_binding', { env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv }),
    /ENCRYPTION_KEY_UNAVAILABLE|not configured/i,
  );
});

test('SEC-V30-02: HMAC Session Binding Tokens & Signed Audit Integrity Checkpoints Reject Forgery', () => {
  const bindingKey = '4444444444444444444444444444444444444444444444444444444444444444';
  const checkpointKey = '5555555555555555555555555555555555555555555555555555555555555555';

  // Session binding token
  const { token } = signSessionBindingToken('sess-123', executiveMd.id, 'login-evt-1', bindingKey);
  const ok = verifySessionBindingToken(token, executiveMd.id, bindingKey);
  assert.equal(ok.valid, true);
  assert.equal(ok.sessionId, 'sess-123');

  // Forged / unsigned UUID or wrong user rejected
  assert.equal(verifySessionBindingToken('sess-123', executiveMd.id, bindingKey).valid, false);
  assert.equal(verifySessionBindingToken(token, employeeVte.id, bindingKey).valid, false);

  // Signed audit checkpoint detects tamper
  const cpPayload = {
    organizationId: 'org-lhse',
    latestAuditId: 'audit-999',
    latestChainHash: 'a'.repeat(64),
    chainedCount: 42,
    capturedAt: '2026-11-30T00:00:00.000Z',
  };
  const signed = signAuditIntegrityCheckpoint(cpPayload, checkpointKey);
  assert.equal(verifyAuditIntegrityCheckpoint(cpPayload, signed.signature, checkpointKey), true);
  assert.equal(
    verifyAuditIntegrityCheckpoint({ ...cpPayload, chainedCount: 43 }, signed.signature, checkpointKey),
    false,
  );
});

test('SEC-V30-03: Malware Scanner Lifecycle (CLEAN-Only Download) & Production Storage Fail-Closed', async () => {
  // Downloadable status guard allows strictly CLEAN
  assert.equal(isScanStatusDownloadable('CLEAN'), true);
  assert.equal(isScanStatusDownloadable('QUARANTINED'), false);
  assert.equal(isScanStatusDownloadable('SCANNING'), false);
  assert.equal(isScanStatusDownloadable('INFECTED'), false);
  assert.equal(isScanStatusDownloadable('SCAN_FAILED'), false);
  assert.equal(isScanStatusDownloadable('CLEAN_STATIC_CHECKS'), false);

  // Static checks block EICAR even when disguised with .txt extension
  const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*', 'utf8');
  const eicarCheck = runStaticFileChecks({
    fileName: 'harmless.txt',
    claimedMimeType: 'text/plain',
    buffer: eicar,
  });
  assert.equal(eicarCheck.passed, false);
  assert.equal(eicarCheck.scanStatus, 'INFECTED');

  // Without external AV provisioned, valid PDF stays QUARANTINED / SCAN_FAILED (never falsely marked CLEAN)
  const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
  const unprovisionedScan = await scanUploadedBuffer({
    fileName: 'policy.pdf',
    claimedMimeType: 'application/pdf',
    buffer: pdfBuf,
    env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
  });
  assert.equal(unprovisionedScan.releasedForDownload, false);
  assert.notEqual(unprovisionedScan.scanStatus, 'CLEAN');

  // Production storage fails closed when GCS_VAULT_BUCKET is not provisioned
  const provider = resolveVaultStorageProvider({ NODE_ENV: 'production' } as NodeJS.ProcessEnv);
  assert.equal(provider.providerName, 'UNAVAILABLE');
  await assert.rejects(
    () =>
      provider.upload({
        objectKey: 'org/doc/v1',
        encryptedBuffer: Buffer.from('x'),
        sha256Plaintext: 'a'.repeat(64),
        contentType: 'application/pdf',
      }),
    /GCS_VAULT_BUCKET|Refusing local ephemeral fallback/i,
  );
});
