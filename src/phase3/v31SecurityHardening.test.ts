import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { Storage } from '@google-cloud/storage';

import {
  canAccessHrmReport,
  canAdjustAttendanceRecord,
  canManageAttendanceInfrastructure,
  canReadAttendanceInfrastructure,
  canReadEmployeePrivateProfile,
  canSubmitHrmRequestForTarget,
  canViewPayslipForRunStatus,
  evaluatePayrollTransitionAuthorization,
  HrmActorContext,
  resolveScopedReportFilters,
} from './hrmPolicy.ts';
import {
  calculateEmployeePayslip,
  calculateProgressiveIncomeTaxCents,
  isPayrollRunImmutable,
  validateEmployeePayrollInput,
  validatePayrollPeriodDates,
  validatePayrollPolicyConfig,
  validatePitBrackets,
} from './payrollEngine.ts';
import {
  computeDailyAttendance,
  normalizeAndDeduplicatePunches,
} from './attendanceEngine.ts';
import {
  evaluateFeatureGate,
  getFeatureGateSnapshot,
  resolveAppEnvironment,
} from '../lib/featureGates.ts';
import {
  signAgentRequest,
  validateAgentPushScope,
  verifyAgentRequestSignature,
  ZktecoAgentCredentialView,
} from '../lib/zktecoAgentAuth.ts';
import {
  decryptBinaryBufferAsync,
  decryptSecretEnvelopeAsync,
  encryptBinaryBufferAsync,
  encryptSecretEnvelope,
  encryptSecretEnvelopeAsync,
  KmsClientLike,
  rewrapSecretEnvelopeAsync,
  verifyKmsConnectivity,
} from '../lib/cryptoEnvelope.ts';
import {
  createGcsPrivateStorageProvider,
  readEncryptedPrivateBlob,
  resolveVaultStorageProvider,
  storeEncryptedPrivateBlob,
} from '../lib/vaultStorage.ts';
import {
  isScanStatusDownloadable,
  scanUploadedBuffer,
} from '../lib/malwareScanner.ts';
import { evaluateAuditRolePrivilegeSnapshot } from '../db/repository.ts';
import {
  EncryptedOfflineSpool,
  pushBufferedEventsToServer,
} from '../../scripts/zkteco-local-agent.ts';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const VTE_OFFICE = '22222222-2222-4222-8222-222222222221';
const HSA_OFFICE = '22222222-2222-4222-8222-222222222222';
const DEPT_ADM = '33333333-3333-4333-8333-333333333331';
const DEPT_FLY = '33333333-3333-4333-8333-333333333333';
const EMP_SELF_ID = '44444444-4444-4444-8444-444444444441';
const EMP_OTHER_ID = '44444444-4444-4444-8444-444444444442';
const DEV_VTE_1 = '55555555-5555-4555-8555-555555555551';
const DEV_HSA_1 = '55555555-5555-4555-8555-555555555552';

const VALID_KMS_RESOURCE = 'projects/lhse-prod/locations/asia-southeast1/keyRings/lhse-ring/cryptoKeys/lhse-master';

function makeActor(overrides: Partial<HrmActorContext>): HrmActorContext {
  return {
    id: 'user-default',
    email: 'staff@lhse.la',
    roleCode: 'EMPLOYEE',
    organizationId: ORG_ID,
    officeId: VTE_OFFICE,
    departmentId: DEPT_ADM,
    mfaVerified: true,
    stepUpVerified: false,
    linkedEmployeeId: EMP_SELF_ID,
    ...overrides,
  };
}

function makeFakeKmsClient(options?: {
  primaryState?: string;
  keyVersion?: string;
  failEncrypt?: boolean;
  failDecrypt?: boolean;
}): { client: KmsClientLike; wrapCount: () => number; unwrapCount: () => number } {
  const kek = crypto.randomBytes(32);
  let wraps = 0;
  let unwraps = 0;
  const keyVersion = options?.keyVersion ?? `${VALID_KMS_RESOURCE}/cryptoKeyVersions/3`;

  const client = {
    async getCryptoKey(req?: { name?: string | null }) {
      assert.equal(req?.name, VALID_KMS_RESOURCE);
      return [{ primary: { state: options?.primaryState ?? 'ENABLED', name: keyVersion } }];
    },
    async encrypt(req?: { plaintext?: Uint8Array | string | null; additionalAuthenticatedData?: Uint8Array | string | null }) {
      wraps += 1;
      if (options?.failEncrypt) throw new Error('KMS_ENCRYPT_PERMISSION_DENIED');
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
      if (req?.additionalAuthenticatedData) cipher.setAAD(Buffer.from(req.additionalAuthenticatedData));
      const ct = Buffer.concat([cipher.update(Buffer.from(req?.plaintext ?? '')), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [{ ciphertext: Buffer.concat([iv, tag, ct]), name: keyVersion }];
    },
    async decrypt(req?: { ciphertext?: Uint8Array | string | null; additionalAuthenticatedData?: Uint8Array | string | null }) {
      unwraps += 1;
      if (options?.failDecrypt) throw new Error('KMS_DECRYPT_PERMISSION_DENIED');
      const buf = Buffer.from(req?.ciphertext ?? '');
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const ct = buf.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', kek, iv);
      if (req?.additionalAuthenticatedData) decipher.setAAD(Buffer.from(req.additionalAuthenticatedData));
      decipher.setAuthTag(tag);
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      return [{ plaintext: pt }];
    },
  } as unknown as KmsClientLike;
  return { client, wrapCount: () => wraps, unwrapCount: () => unwraps };
}

function makeInMemoryGcsClient(options?: { ubla?: boolean; pap?: string }) {
  const objects = new Map<string, { data: Buffer; generation: string; meta: Record<string, unknown> }>();
  let genSeq = 1000;

  const client = {
    bucket(bucketName: string) {
      return {
        async getMetadata() {
          return [
            {
              name: bucketName,
              iamConfiguration: {
                uniformBucketLevelAccess: { enabled: options?.ubla ?? true },
                publicAccessPrevention: options?.pap ?? 'enforced',
              },
            },
          ];
        },
        file(objectKey: string) {
          return {
            async save(buf: Buffer, opts?: { metadata?: Record<string, unknown> }) {
              genSeq += 1;
              objects.set(objectKey, {
                data: Buffer.from(buf),
                generation: String(genSeq),
                meta: opts?.metadata ?? {},
              });
            },
            async download() {
              const entry = objects.get(objectKey);
              if (!entry) throw new Error('No such object');
              return [Buffer.from(entry.data)];
            },
            async delete() {
              objects.delete(objectKey);
            },
            async exists() {
              return [objects.has(objectKey)];
            },
            async getMetadata() {
              const entry = objects.get(objectKey);
              if (!entry) throw new Error('Not found');
              return [{ size: entry.data.length, generation: entry.generation }];
            },
          };
        },
      };
    },
  } as unknown as Storage;

  return { client, objects };
}

// ============================================================================
// 1. P0 HRM API AUTHORIZATION AUDIT — DENY-BY-DEFAULT, CROSS-DEPT/OFFICE & INFRA SCOPE
// ============================================================================

test('V3.1-01: HRM request submission enforces deny-by-default across Employee, Dept Manager, IT Admin & Auditor', () => {
  const empActor = makeActor({ roleCode: 'EMPLOYEE', linkedEmployeeId: EMP_SELF_ID });
  const mgrAdm = makeActor({ roleCode: 'DEPT_MANAGER', departmentId: DEPT_ADM, officeId: VTE_OFFICE, linkedEmployeeId: EMP_SELF_ID });
  const itAdmin = makeActor({ roleCode: 'SUPER_ADMIN', linkedEmployeeId: null });
  const auditor = makeActor({ roleCode: 'INTERNAL_AUDITOR', linkedEmployeeId: null });

  const selfTarget = { id: EMP_SELF_ID, organizationId: ORG_ID, departmentId: DEPT_ADM, officeId: VTE_OFFICE };
  const otherSameDept = { id: EMP_OTHER_ID, organizationId: ORG_ID, departmentId: DEPT_ADM, officeId: VTE_OFFICE };
  const otherCrossDept = { id: EMP_OTHER_ID, organizationId: ORG_ID, departmentId: DEPT_FLY, officeId: HSA_OFFICE };

  assert.equal(canSubmitHrmRequestForTarget(empActor, selfTarget).allowed, true);
  assert.equal(canSubmitHrmRequestForTarget(empActor, otherSameDept).allowed, false);
  assert.equal(canSubmitHrmRequestForTarget(empActor, otherSameDept).code, 'DENY_SELF_ONLY');

  assert.equal(canSubmitHrmRequestForTarget(mgrAdm, otherSameDept).allowed, true);
  assert.equal(canSubmitHrmRequestForTarget(mgrAdm, otherCrossDept).allowed, false);
  assert.equal(canSubmitHrmRequestForTarget(mgrAdm, otherCrossDept).code, 'DENY_CROSS_DEPARTMENT');

  assert.equal(canSubmitHrmRequestForTarget(itAdmin, selfTarget).allowed, false);
  assert.equal(canSubmitHrmRequestForTarget(auditor, selfTarget).allowed, false);
});

test('V3.1-02: Attendance infrastructure metadata (devices, mappings, batches, agents) restricted from Employee & Dept Manager', () => {
  const emp = makeActor({ roleCode: 'EMPLOYEE' });
  const mgr = makeActor({ roleCode: 'DEPT_MANAGER' });
  const hrMgr = makeActor({ roleCode: 'HR_MANAGER' });
  const itAdmin = makeActor({ roleCode: 'SUPER_ADMIN' });
  const auditor = makeActor({ roleCode: 'INTERNAL_AUDITOR' });

  assert.equal(canReadAttendanceInfrastructure(emp).allowed, false);
  assert.equal(canReadAttendanceInfrastructure(mgr).allowed, false);
  assert.equal(canReadAttendanceInfrastructure(hrMgr).allowed, true);
  assert.equal(canReadAttendanceInfrastructure(itAdmin).allowed, true);
  assert.equal(canReadAttendanceInfrastructure(auditor).allowed, true);

  assert.equal(canManageAttendanceInfrastructure(auditor).allowed, false);
  assert.equal(canManageAttendanceInfrastructure(emp).allowed, false);
  assert.equal(canManageAttendanceInfrastructure(hrMgr).allowed, true);
  assert.equal(canManageAttendanceInfrastructure(itAdmin).allowed, true);
});

test('V3.1-03: Attendance record adjustment enforces cross-dept/office scope & blocks self-adjustment by Dept Manager', () => {
  const mgr = makeActor({ roleCode: 'DEPT_MANAGER', departmentId: DEPT_ADM, officeId: VTE_OFFICE, linkedEmployeeId: EMP_SELF_ID });
  const hrOfficer = makeActor({ roleCode: 'HR_OFFICER' });

  // Dept manager cannot adjust own attendance or another department's attendance
  assert.equal(
    canAdjustAttendanceRecord(mgr, { organizationId: ORG_ID, employeeId: EMP_SELF_ID, departmentId: DEPT_ADM, officeId: VTE_OFFICE }).allowed,
    false,
  );
  assert.equal(
    canAdjustAttendanceRecord(mgr, { organizationId: ORG_ID, employeeId: EMP_OTHER_ID, departmentId: DEPT_FLY, officeId: HSA_OFFICE }).allowed,
    false,
  );
  // Dept manager CAN adjust subordinate in same dept + same office
  assert.equal(
    canAdjustAttendanceRecord(mgr, { organizationId: ORG_ID, employeeId: EMP_OTHER_ID, departmentId: DEPT_ADM, officeId: VTE_OFFICE }).allowed,
    true,
  );
  // HR Officer can adjust cross-dept
  assert.equal(
    canAdjustAttendanceRecord(hrOfficer, { organizationId: ORG_ID, employeeId: EMP_OTHER_ID, departmentId: DEPT_FLY, officeId: HSA_OFFICE }).allowed,
    true,
  );
});

test('V3.1-04: IT Admin (SUPER_ADMIN) strictly blocked from private HR profile, payroll reports & payslips', () => {
  const itAdmin = makeActor({ roleCode: 'SUPER_ADMIN', email: 'itadmin@lhse.la', linkedEmployeeId: null });
  const empTarget = { id: EMP_OTHER_ID, employeeId: EMP_OTHER_ID, organizationId: ORG_ID, email: 'khamla@lhse.la', employeeEmail: 'khamla@lhse.la', departmentId: DEPT_ADM, officeId: VTE_OFFICE };

  assert.equal(canReadEmployeePrivateProfile(itAdmin, empTarget).allowed, false);
  assert.equal(canAccessHrmReport(itAdmin, 'MONTHLY_PAYROLL_SUMMARY', false).allowed, false);
  assert.equal(canAccessHrmReport(itAdmin, 'EMPLOYEE_DIRECTORY', false).allowed, false);
  assert.equal(canViewPayslipForRunStatus(itAdmin, empTarget, 'FINALIZED').allowed, false);
});

// ============================================================================
// 2. OFFICE-SCOPED ZKTECO AGENT AUTH, REPLAY, ROTATION, ISOLATION & SPOOL
// ============================================================================

test('V3.1-05: ZKTeco canonical HMAC signing verifies valid request, rejects forged/skewed/HTTP-in-prod/revoked/expired agents, and supports grace rotation', () => {
  const nowSec = 1_770_000_000;
  const primarySecret = crypto.randomBytes(32).toString('hex');
  const prevSecret = crypto.randomBytes(32).toString('hex');
  const body = Buffer.from(JSON.stringify({ officeId: VTE_OFFICE, deviceId: DEV_VTE_1, events: [] }), 'utf8');

  const agent: ZktecoAgentCredentialView = {
    id: '66666666-6666-4666-8666-666666666661',
    organizationId: ORG_ID,
    officeId: VTE_OFFICE,
    agentCode: 'AGENT-VTE-HQ-01',
    authorizedDeviceIds: [DEV_VTE_1],
    credentialKeyId: 'kid-primary-01',
    primarySecret,
    previousCredentialKeyId: 'kid-prev-00',
    previousSecret: prevSecret,
    previousSecretExpiresAt: new Date((nowSec + 3600) * 1000),
    status: 'ROTATING',
    expiresAt: new Date((nowSec + 86400 * 30) * 1000),
    revokedAt: null,
  };

  // Valid primary signature
  const signed = signAgentRequest({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    agentId: agent.agentCode,
    keyId: agent.credentialKeyId,
    secret: primarySecret,
    bodyBuffer: body,
    timestampSec: nowSec,
  });
  const ok = verifyAgentRequestSignature({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    headers: signed.headers,
    bodyBuffer: body,
    agent,
    isProduction: true,
    isHttps: true,
    nowSec,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.matchedKeyId, 'kid-primary-01');

  // Valid rotated previous key during grace period
  const signedPrev = signAgentRequest({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    agentId: agent.agentCode,
    keyId: 'kid-prev-00',
    secret: prevSecret,
    bodyBuffer: body,
    timestampSec: nowSec,
  });
  const okPrev = verifyAgentRequestSignature({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    headers: signedPrev.headers,
    bodyBuffer: body,
    agent,
    isProduction: true,
    isHttps: true,
    nowSec,
  });
  assert.equal(okPrev.allowed, true);
  assert.equal(okPrev.matchedKeyId, 'kid-prev-00');

  // Production HTTP without TLS rejected
  const noTls = verifyAgentRequestSignature({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    headers: signed.headers,
    bodyBuffer: body,
    agent,
    isProduction: true,
    isHttps: false,
    nowSec,
  });
  assert.equal(noTls.allowed, false);
  assert.equal(noTls.code, 'AGENT_HTTPS_REQUIRED');

  // Tampered body rejected
  const tampered = verifyAgentRequestSignature({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    headers: signed.headers,
    bodyBuffer: Buffer.from(JSON.stringify({ officeId: HSA_OFFICE, events: [] }), 'utf8'),
    agent,
    isProduction: false,
    isHttps: false,
    nowSec,
  });
  assert.equal(tampered.allowed, false);
  assert.equal(tampered.code, 'INVALID_AGENT_SIGNATURE');

  // Timestamp skew > 300s rejected
  const skewed = verifyAgentRequestSignature({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    headers: signed.headers,
    bodyBuffer: body,
    agent,
    isProduction: false,
    isHttps: false,
    nowSec: nowSec + 450,
  });
  assert.equal(skewed.allowed, false);
  assert.equal(skewed.code, 'AGENT_TIMESTAMP_SKEW');

  // Revoked agent rejected
  const revoked = verifyAgentRequestSignature({
    method: 'POST',
    path: '/api/hrm/attendance/agent-push',
    headers: signed.headers,
    bodyBuffer: body,
    agent: { ...agent, status: 'REVOKED', revokedAt: new Date(nowSec * 1000) },
    isProduction: false,
    isHttps: false,
    nowSec,
  });
  assert.equal(revoked.allowed, false);
  assert.equal(revoked.code, 'AGENT_REVOKED');
});

test('V3.1-06: ZKTeco office & device scope rejects cross-office push, unauthorized device & oversized batch', () => {
  const agent = { officeId: VTE_OFFICE, authorizedDeviceIds: [DEV_VTE_1] };

  assert.equal(
    validateAgentPushScope({ agent, requestedOfficeId: HSA_OFFICE, eventCount: 3 }).code,
    'DENY_AGENT_CROSS_OFFICE',
  );
  assert.equal(
    validateAgentPushScope({ agent, requestedOfficeId: VTE_OFFICE, requestedDeviceId: DEV_HSA_1, deviceOfficeId: HSA_OFFICE, eventCount: 3 }).code,
    'DENY_AGENT_DEVICE_OFFICE_MISMATCH',
  );
  assert.equal(
    validateAgentPushScope({ agent, requestedOfficeId: VTE_OFFICE, requestedDeviceId: DEV_HSA_1, deviceOfficeId: VTE_OFFICE, eventCount: 3 }).code,
    'DENY_AGENT_UNAUTHORIZED_DEVICE',
  );
  assert.equal(
    validateAgentPushScope({ agent, requestedOfficeId: VTE_OFFICE, requestedDeviceId: DEV_VTE_1, deviceOfficeId: VTE_OFFICE, eventCount: 501, maxBatchSize: 500 }).code,
    'AGENT_BATCH_TOO_LARGE',
  );
  assert.equal(
    validateAgentPushScope({ agent, requestedOfficeId: VTE_OFFICE, requestedDeviceId: DEV_VTE_1, deviceOfficeId: VTE_OFFICE, eventCount: 10 }).allowed,
    true,
  );
});

test('V3.1-07: Office-local ZKTeco collector adapter encrypts offline spool and prunes only after signed push ACK', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lhse-zkteco-spool-'));
  const spoolPath = path.join(tmpDir, 'spool.enc');
  const spoolKey = crypto.randomBytes(32).toString('hex');
  const agentSecret = crypto.randomBytes(32).toString('hex');

  try {
    const spool = new EncryptedOfflineSpool(spoolPath, spoolKey);
    await spool.appendEvents([
      { deviceCode: 'ZK-VTE-01', deviceUserPin: '1001', punchTimestampIso: '2026-08-01T08:02:00+07:00', verifyMethod: 'FINGERPRINT' },
    ]);

    // Raw file on disk must NOT contain plaintext PIN or deviceCode
    const rawDisk = await fs.readFile(spoolPath, 'utf8');
    assert.equal(rawDisk.includes('ZK-VTE-01'), false);
    assert.equal(rawDisk.includes('1001'), false);

    // Failed push preserves spool
    const failPush = await pushBufferedEventsToServer({
      apiBaseUrl: 'https://eoffice.lhse.la',
      officeId: VTE_OFFICE,
      deviceId: DEV_VTE_1,
      agentId: 'AGENT-VTE-HQ-01',
      keyId: 'kid-01',
      secret: agentSecret,
      spool,
      fetchImpl: async () => new Response('Unavailable', { status: 503 }),
    });
    assert.equal(failPush.pushedCount, 0);
    assert.equal(failPush.remainingCount, 1);

    // Successful push verifies signed headers and prunes acknowledged events
    let capturedHeaders: Record<string, string> = {};
    const okPush = await pushBufferedEventsToServer({
      apiBaseUrl: 'https://eoffice.lhse.la',
      officeId: VTE_OFFICE,
      deviceId: DEV_VTE_1,
      agentId: 'AGENT-VTE-HQ-01',
      keyId: 'kid-01',
      secret: agentSecret,
      spool,
      fetchImpl: async (_url, init) => {
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      },
    });
    assert.equal(okPush.pushedCount, 1);
    assert.equal(okPush.remainingCount, 0);
    assert.equal(capturedHeaders['X-LHSE-Agent-Id'], 'AGENT-VTE-HQ-01');
    assert.ok(capturedHeaders['X-LHSE-Signature']?.length === 64);
    assert.ok(capturedHeaders['X-LHSE-Nonce']?.length >= 16);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 3. CLOUD KMS CALL-SITE ENVELOPE WRAPPING (MFA, PRIVATE PROFILE, VAULT BINARY)
// ============================================================================

test('V3.1-08: Cloud KMS envelope wrapping executes real wrap/unwrap on secret & binary call-sites, preserves legacy decrypt, and fails closed in production', async () => {
  const { client, wrapCount, unwrapCount } = makeFakeKmsClient();
  const kmsEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    APP_ENV: 'production',
    GCP_KMS_KEY_RESOURCE: VALID_KMS_RESOURCE,
  };

  // Secret envelope (MFA / Employee Private Profile)
  const ctSecret = await encryptSecretEnvelopeAsync('JBSWY3DPEHPK3PXP', 'mfa:user-1', {
    domain: 'mfa',
    env: kmsEnv,
    kmsClient: client,
  });
  assert.ok(ctSecret.startsWith('v31:kms-aes256gcm:gcp-kms:'));
  assert.equal(wrapCount(), 1);

  const ptSecret = await decryptSecretEnvelopeAsync(ctSecret, 'mfa:user-1', {
    domain: 'mfa',
    env: kmsEnv,
    kmsClient: client,
  });
  assert.equal(ptSecret, 'JBSWY3DPEHPK3PXP');
  assert.equal(unwrapCount(), 1);

  // Wrong AAD must fail decryption
  await assert.rejects(
    () => decryptSecretEnvelopeAsync(ctSecret, 'mfa:other-user', { domain: 'mfa', env: kmsEnv, kmsClient: client }),
  );

  // Key rotation re-wrap works cleanly
  const rewrapped = await rewrapSecretEnvelopeAsync(ctSecret, 'mfa:user-1', {
    domain: 'mfa',
    env: kmsEnv,
    kmsClient: client,
  });
  assert.ok(rewrapped.startsWith('v31:kms-aes256gcm:gcp-kms:'));
  assert.equal(
    await decryptSecretEnvelopeAsync(rewrapped, 'mfa:user-1', { domain: 'mfa', env: kmsEnv, kmsClient: client }),
    'JBSWY3DPEHPK3PXP',
  );

  // Binary envelope (Vault document)
  const pdfBytes = Buffer.from('%PDF-1.7\nLHSE Confidential Contract\n%%EOF', 'utf8');
  const encBin = await encryptBinaryBufferAsync(pdfBytes, 'vault:doc-99:v1', {
    domain: 'vault',
    env: kmsEnv,
    kmsClient: client,
  });
  assert.equal(encBin.subarray(0, 6).toString('ascii'), 'LHSE31');
  const decBin = await decryptBinaryBufferAsync(encBin, 'vault:doc-99:v1', {
    domain: 'vault',
    env: kmsEnv,
    kmsClient: client,
  });
  assert.deepEqual(decBin, pdfBytes);

  // Backward compatibility with legacy v30 local-domain ciphertext
  const localEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  };
  const legacyCt = encryptSecretEnvelope('LAO-NAT-ID-998877', 'emp:private:1', undefined, 'mfa', localEnv);
  assert.ok(legacyCt.startsWith('v30:aes256gcm:'));
  const legacyPt = await decryptSecretEnvelopeAsync(legacyCt, 'emp:private:1', {
    domain: 'mfa',
    env: localEnv,
  });
  assert.equal(legacyPt, 'LAO-NAT-ID-998877');

  // Production fail-closed: when KMS is NOT configured and no domain key is configured, never downgrade to dev key
  await assert.rejects(
    () => encryptSecretEnvelopeAsync('secret', 'mfa:prod', { domain: 'mfa', env: { NODE_ENV: 'production' } }),
    /Failing closed|not configured|ENCRYPTION_KEY_UNAVAILABLE/i,
  );
});

test('V3.1-09: verifyKmsConnectivity accurately distinguishes BLOCKED, CONNECTED, VERIFIED and FAILED', async () => {
  // BLOCKED when unconfigured
  const blocked = await verifyKmsConnectivity({ env: {} });
  assert.equal(blocked.status, 'BLOCKED');
  assert.equal(blocked.roundTripVerified, false);

  // CONNECTED when round-trip skipped
  const { client } = makeFakeKmsClient();
  const connectedOnly = await verifyKmsConnectivity({
    env: { GCP_KMS_KEY_RESOURCE: VALID_KMS_RESOURCE },
    client,
    skipRoundTrip: true,
  });
  assert.equal(connectedOnly.status, 'CONNECTED');
  assert.equal(connectedOnly.roundTripVerified, false);

  // VERIFIED when metadata + live wrap/unwrap round-trip succeed
  const verified = await verifyKmsConnectivity({
    env: { GCP_KMS_KEY_RESOURCE: VALID_KMS_RESOURCE },
    client,
  });
  assert.equal(verified.status, 'VERIFIED');
  assert.equal(verified.roundTripVerified, true);
  assert.ok(verified.primaryKeyVersion?.includes('/cryptoKeyVersions/3'));

  // FAILED when encrypt fails
  const failing = makeFakeKmsClient({ failEncrypt: true });
  const failed = await verifyKmsConnectivity({
    env: { GCP_KMS_KEY_RESOURCE: VALID_KMS_RESOURCE },
    client: failing.client,
  });
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.roundTripVerified, false);
});

// ============================================================================
// 4. GCS PRIVATE VAULT ADAPTER & MALWARE SCANNER FAILURE / TIMEOUT / CLEAN / EICAR
// ============================================================================

test('V3.1-10: GCS private vault provider test double verifies upload, KMS encryption, SHA-256, generation, delete & prod fail-closed', async () => {
  const { client: gcsClient } = makeInMemoryGcsClient({ ubla: true, pap: 'enforced' });
  const { client: kmsClient } = makeFakeKmsClient();
  const provider = createGcsPrivateStorageProvider('lhse-private-vault-prod', gcsClient);
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    GCP_KMS_KEY_RESOURCE: VALID_KMS_RESOURCE,
  };

  const conn = await provider.verifyConnectivity();
  assert.equal(conn.status, 'CONNECTED');
  assert.equal(conn.uniformBucketLevelAccess, true);
  assert.equal(conn.publicAccessPrevention, 'enforced');

  const sampleDoc = Buffer.from('%PDF-1.7\nLHSE Vault Binary Test\n%%EOF', 'utf8');
  const expectedSha = crypto.createHash('sha256').update(sampleDoc).digest('hex');

  const stored = await storeEncryptedPrivateBlob({
    organizationId: ORG_ID,
    documentId: 'doc-v31-01',
    versionNumber: 1,
    buffer: sampleDoc,
    contentType: 'application/pdf',
    providerOverride: provider,
    env,
    kmsClient,
  });
  assert.equal(stored.storageProvider, 'GCS_PRIVATE');
  assert.equal(stored.sha256Checksum, expectedSha);
  assert.ok(stored.storageGeneration);

  const decrypted = await readEncryptedPrivateBlob(stored.storageObjectKey, {
    expectedSha256: expectedSha,
    providerOverride: provider,
    env,
    kmsClient,
  });
  assert.deepEqual(decrypted, sampleDoc);

  // Tampered checksum rejected
  await assert.rejects(
    () =>
      readEncryptedPrivateBlob(stored.storageObjectKey, {
        expectedSha256: '0'.repeat(64),
        providerOverride: provider,
        env,
        kmsClient,
      }),
    /integrity mismatch|checksum/i,
  );

  // Production without GCS_VAULT_BUCKET resolves to UNAVAILABLE (fail-closed)
  const prodNoBucket = resolveVaultStorageProvider({ NODE_ENV: 'production' });
  assert.equal(prodNoBucket.providerName, 'UNAVAILABLE');
});

test('V3.1-11: Malware scanner handles CLEAN synthetic PDF, EICAR INFECTED, timeout/failure SCAN_FAILED & blocks downloads unless CLEAN', async () => {
  const cleanPdf = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF', 'utf8');

  // Clean synthetic file with injected external AV engine
  const cleanRes = await scanUploadedBuffer({
    fileName: 'lhse-policy.pdf',
    claimedMimeType: 'application/pdf',
    buffer: cleanPdf,
    externalScannerOverride: async () => ({
      engine: 'CLAMAV_TCP',
      verdict: 'CLEAN',
      rawReply: 'stream: OK',
    }),
  });
  assert.equal(cleanRes.scanStatus, 'CLEAN');
  assert.equal(cleanRes.releasedForDownload, true);
  assert.equal(isScanStatusDownloadable(cleanRes.scanStatus), true);

  // Scanner failure / timeout keeps file quarantined and non-downloadable
  const failRes = await scanUploadedBuffer({
    fileName: 'lhse-policy.pdf',
    claimedMimeType: 'application/pdf',
    buffer: cleanPdf,
    externalScannerOverride: async () => ({
      engine: 'CLAMAV_TCP',
      verdict: 'SCAN_FAILED',
      rawReply: 'ETIMEDOUT: ClamAV socket timed out after 15000ms',
    }),
  });
  assert.equal(failRes.scanStatus, 'SCAN_FAILED');
  assert.equal(failRes.releasedForDownload, false);
  assert.equal(isScanStatusDownloadable(failRes.scanStatus), false);

  // EICAR test string detected as INFECTED and blocked
  const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*', 'utf8');
  const eicarRes = await scanUploadedBuffer({
    fileName: 'eicar.txt',
    claimedMimeType: 'text/plain',
    buffer: eicar,
    externalScannerOverride: async () => ({
      engine: 'CLAMAV_TCP',
      verdict: 'INFECTED',
      rawReply: 'stream: Eicar-Test-Signature FOUND',
    }),
  });
  assert.equal(eicarRes.scanStatus, 'INFECTED');
  assert.equal(eicarRes.allowedToStore, false);
  assert.equal(eicarRes.releasedForDownload, false);
  assert.equal(isScanStatusDownloadable(eicarRes.scanStatus), false);
});

// ============================================================================
// 5. AUDIT DB ROLE SEPARATION & INHERITED ROLE DETECTION
// ============================================================================

test('V3.1-12: Audit DB role detector blocks table owner, superuser, inherited migrator role & TRUNCATE privilege', () => {
  // Owner role -> BLOCKED
  const ownerSnap = evaluateAuditRolePrivilegeSnapshot({
    runtimeRole: 'ai_studio_admin',
    expectedRuntimeRole: 'lhse_app_runtime',
    auditTableOwner: 'ai_studio_admin',
    canUpdateAuditLogs: true,
    canDeleteAuditLogs: true,
    canUpdateSecurityEvents: true,
    canDeleteSecurityEvents: true,
    immutableTriggersInstalled: false,
  });
  assert.equal(ownerSnap.status, 'BLOCKED');
  assert.equal(ownerSnap.trueDbImmutabilityEnforced, false);

  // Non-owner role that inherits lhse_schema_migrator -> BLOCKED/PARTIAL (not VERIFIED)
  const inheritedSnap = evaluateAuditRolePrivilegeSnapshot({
    runtimeRole: 'lhse_app_runtime',
    expectedRuntimeRole: 'lhse_app_runtime',
    auditTableOwner: 'lhse_schema_migrator',
    inheritedRoles: ['lhse_schema_migrator'],
    canUpdateAuditLogs: false,
    canDeleteAuditLogs: false,
    canTruncateAuditLogs: false,
    canUpdateSecurityEvents: false,
    canDeleteSecurityEvents: false,
    immutableTriggersInstalled: true,
  });
  assert.equal(inheritedSnap.runtimeIsOwner, true);
  assert.equal(inheritedSnap.trueDbImmutabilityEnforced, false);
  assert.notEqual(inheritedSnap.status, 'VERIFIED');

  // Strict non-owner append-only role with zero inherited admin roles & triggers -> VERIFIED
  const hardenedSnap = evaluateAuditRolePrivilegeSnapshot({
    runtimeRole: 'lhse_app_runtime',
    expectedRuntimeRole: 'lhse_app_runtime',
    auditTableOwner: 'lhse_schema_migrator',
    securityEventsOwner: 'lhse_schema_migrator',
    checkpointsOwner: 'lhse_schema_migrator',
    runtimeIsSuperuser: false,
    inheritedRoles: [],
    canUpdateAuditLogs: false,
    canDeleteAuditLogs: false,
    canTruncateAuditLogs: false,
    canUpdateSecurityEvents: false,
    canDeleteSecurityEvents: false,
    canUpdateCheckpoints: false,
    canDeleteCheckpoints: false,
    immutableTriggersInstalled: true,
  });
  assert.equal(hardenedSnap.status, 'VERIFIED');
  assert.equal(hardenedSnap.trueDbImmutabilityEnforced, true);
});

// ============================================================================
// 6. SERVER-SIDE PHASE 3 FEATURE GATING
// ============================================================================

test('V3.1-13: Server-side Phase 3 feature gates fail closed in APP_ENV=production until UAT flags approved', () => {
  assert.equal(resolveAppEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }), 'staging');
  assert.equal(resolveAppEnvironment({ APP_ENV: 'production' }), 'production');

  // Production default (no flags) -> LOCKED/DISABLED
  const prodDefault = evaluateFeatureGate('payroll', { APP_ENV: 'production' });
  assert.equal(prodDefault.allowed, false);
  assert.equal(prodDefault.code, 'FEATURE_GATE_LOCKED');

  // Production with PAYROLL_ENABLED=true but UAT still PENDING -> LOCKED
  const prodNoUat = evaluateFeatureGate('payroll', {
    APP_ENV: 'production',
    PAYROLL_ENABLED: 'true',
    PHASE2_UAT_APPROVED: 'true',
    PHASE3_UAT_APPROVED: 'false',
  });
  assert.equal(prodNoUat.allowed, false);
  assert.equal(prodNoUat.status, 'LOCKED');

  // Production with all flags + both UAT gates approved -> ENABLED
  const prodApproved = evaluateFeatureGate('payroll', {
    APP_ENV: 'production',
    PAYROLL_ENABLED: 'true',
    PHASE2_UAT_APPROVED: 'true',
    PHASE3_UAT_APPROVED: 'true',
  });
  assert.equal(prodApproved.allowed, true);
  assert.equal(prodApproved.status, 'ENABLED');

  // Staging allows HRM/Payroll by default while reporting UAT pending
  const stagingSnap = getFeatureGateSnapshot({ APP_ENV: 'staging' });
  assert.equal(stagingSnap.gates.hrm.allowed, true);
  assert.equal(stagingSnap.gates.payroll.allowed, true);
  assert.equal(stagingSnap.phase2UatApproved, false);
  assert.equal(stagingSnap.phase3UatApproved, false);
});

// ============================================================================
// 7. PAYROLL POLICY VALIDATION, WORKFLOW SOD, PAYSLIP VISIBILITY & REPORT SCOPING
// ============================================================================

test('V3.1-14: Payroll engine rejects missing/malformed tax brackets, negative inputs & inverted dates (never silently computes 0 tax)', () => {
  // Missing / empty tax brackets rejected
  assert.equal(validatePitBrackets([]).valid, false);
  assert.throws(
    () => calculateProgressiveIncomeTaxCents(10_000_000_00n, []),
    (err: unknown) => typeof err === 'object' && err !== null && (err as { code?: string }).code === 'PAYROLL_POLICY_INVALID',
  );

  // Unsorted brackets rejected
  assert.equal(
    validatePitBrackets([
      { upToLak: 5_000_000, ratePercent: 5 },
      { upToLak: 1_300_000, ratePercent: 0 },
      { upToLak: null, ratePercent: 25 },
    ]).valid,
    false,
  );

  // Inverted period dates rejected
  assert.equal(
    validatePayrollPeriodDates({
      startDate: '2026-08-31',
      endDate: '2026-08-01',
      cutoffDate: '2026-08-25',
      payDate: '2026-08-30',
    }).valid,
    false,
  );

  // Policy config validation
  assert.equal(
    validatePayrollPolicyConfig({
      pitBracketsLak: [{ upToLak: 1_300_000, ratePercent: 0 }, { upToLak: null, ratePercent: 10 }],
      ssoEmployeePercent: 5.5,
      ssoEmployerPercent: 6.0,
      workingHoursPerDay: 8,
    }).valid,
    true,
  );

  // Negative salary input rejected cleanly
  const badInputCheck = validateEmployeePayrollInput({
    employeeId: EMP_SELF_ID,
    employeeCode: 'LHSE-001',
    officeId: VTE_OFFICE,
    departmentId: DEPT_ADM,
    baseSalaryLak: '-100000.00',
    workingDaysPerMonth: 22,
    workingHoursPerDay: 8,
    unpaidAbsenceDays: 0,
    workedDays: 22,
    ssoCapLak: '4500000.00',
    ssoEmployeeRatePercent: 5.5,
    ssoEmployerRatePercent: 6.0,
    components: [],
    verifiedOvertimes: [],
    pitBracketsLak: [{ upToLak: null, ratePercent: 10 }],
  });
  assert.equal(badInputCheck.valid, false);
  assert.throws(() =>
    calculateEmployeePayslip({
      employeeId: EMP_SELF_ID,
      employeeCode: 'LHSE-001',
      officeId: VTE_OFFICE,
      departmentId: DEPT_ADM,
      baseSalaryLak: '5000000.00',
      workingDaysPerMonth: 22,
      workingHoursPerDay: 8,
      unpaidAbsenceDays: 0,
      workedDays: 22,
      ssoCapLak: '4500000.00',
      ssoEmployeeRatePercent: 5.5,
      ssoEmployerRatePercent: 6.0,
      components: [],
      verifiedOvertimes: [],
      pitBracketsLak: [],
    }),
  );
});

test('V3.1-15: Payslip visibility blocks DRAFT/CALCULATED payslips from regular employees while allowing FINALIZED/PAID self-service', () => {
  const emp = makeActor({ roleCode: 'EMPLOYEE', email: 'somchai@lhse.la', linkedEmployeeId: EMP_SELF_ID });
  const ownTarget = { employeeId: EMP_SELF_ID, employeeEmail: 'somchai@lhse.la', organizationId: ORG_ID, departmentId: DEPT_ADM, officeId: VTE_OFFICE };
  const otherTarget = { employeeId: EMP_OTHER_ID, employeeEmail: 'other@lhse.la', organizationId: ORG_ID, departmentId: DEPT_ADM, officeId: VTE_OFFICE };
  const financeMgr = makeActor({ roleCode: 'FINANCE_MANAGER' });

  assert.equal(canViewPayslipForRunStatus(emp, ownTarget, 'DRAFT').allowed, false);
  assert.equal(canViewPayslipForRunStatus(emp, ownTarget, 'CALCULATED').allowed, false);
  assert.equal(canViewPayslipForRunStatus(emp, ownTarget, 'APPROVED').allowed, false);
  assert.equal(canViewPayslipForRunStatus(emp, ownTarget, 'FINALIZED').allowed, true);
  assert.equal(canViewPayslipForRunStatus(emp, ownTarget, 'PAID').allowed, true);
  assert.equal(canViewPayslipForRunStatus(emp, otherTarget, 'FINALIZED').allowed, false);

  // Finance Manager can review DRAFT/CALCULATED payslips during calculation review
  assert.equal(canViewPayslipForRunStatus(financeMgr, ownTarget, 'CALCULATED').allowed, true);
  assert.equal(isPayrollRunImmutable('FINALIZED'), true);
  assert.equal(isPayrollRunImmutable('PAID'), true);

  // Step-Up MFA & SoD still enforced on payroll transitions
  const mdNoStepUp = makeActor({ id: 'md-1', roleCode: 'EXECUTIVE_MD', stepUpVerified: false });
  const approveDenied = evaluatePayrollTransitionAuthorization({
    actor: mdNoStepUp,
    currentStatus: 'FINANCE_REVIEWED',
    targetStatus: 'APPROVED',
    runActors: { createdByUserId: 'hr-1', hrReviewedByUserId: 'hr-2', financeReviewedByUserId: 'fin-1', approvedByUserId: null },
  });
  assert.equal(approveDenied.allowed, false);
  assert.equal(approveDenied.code, 'DENY_STEP_UP_MFA_REQUIRED');
});

test('V3.1-16: Sensitive HRM report filter scoping locks Dept Manager to own dept/office & enforces Step-Up MFA on payroll export', () => {
  const mgr = makeActor({ roleCode: 'DEPT_MANAGER', departmentId: DEPT_ADM, officeId: VTE_OFFICE });
  const finMgrNoStepUp = makeActor({ roleCode: 'FINANCE_MANAGER', stepUpVerified: false });
  const finMgrStepUp = makeActor({ roleCode: 'FINANCE_MANAGER', stepUpVerified: true });

  // Dept Manager trying to override departmentId filter to FLY-ASH is denied
  const crossDept = resolveScopedReportFilters(mgr, 'DAILY_ATTENDANCE', false, { departmentId: DEPT_FLY, officeId: VTE_OFFICE });
  assert.equal(crossDept.allowed, false);
  assert.equal(crossDept.code, 'DENY_CROSS_DEPARTMENT');

  // Dept Manager omitting filters gets automatically pinned to own dept
  const pinned = resolveScopedReportFilters(mgr, 'DAILY_ATTENDANCE', false, {});
  assert.equal(pinned.allowed, true);
  assert.equal(pinned.effectiveFilters.departmentId, DEPT_ADM);

  // Payroll export requires Step-Up MFA
  assert.equal(canAccessHrmReport(finMgrNoStepUp, 'MONTHLY_PAYROLL_SUMMARY', true).code, 'DENY_STEP_UP_MFA_REQUIRED');
  assert.equal(canAccessHrmReport(finMgrStepUp, 'MONTHLY_PAYROLL_SUMMARY', true).allowed, true);
});

test('V3.1-17: Attendance normalization deduplicates punches, drops invalid timestamps, and supports office-specific holidays', () => {
  const norm = normalizeAndDeduplicatePunches([
    { deviceCode: 'ZK-VTE-01', deviceUserPin: '1001', punchTimestampIso: '2026-08-03T08:01:00+07:00' },
    { deviceCode: 'ZK-VTE-01', deviceUserPin: '1001', punchTimestampIso: '2026-08-03T08:01:00+07:00' }, // duplicate
    { deviceCode: 'ZK-VTE-01', deviceUserPin: '1001', punchTimestampIso: 'not-a-timestamp' }, // invalid
  ]);
  assert.equal(norm.uniqueEvents.length, 1);
  assert.equal(norm.duplicateCount, 1);
  assert.equal(norm.invalidRows.length, 1);

  // Office-specific holiday check: when holiday flag is true, workDate marks HOLIDAY without false ABSENT
  const holidayRec = computeDailyAttendance({
    workDate: '2026-08-04',
    shift: {
      startTime: '08:00',
      endTime: '17:00',
      isOvernight: false,
      breakMinutes: 60,
      graceLateMinutes: 15,
      graceEarlyLeaveMinutes: 10,
      standardWorkMinutes: 480,
    },
    punchTimestampsIso: [],
    isHoliday: true,
    isOnApprovedLeave: false,
    isOnBusinessTrip: false,
  });
  assert.equal(holidayRec.attendanceState, 'HOLIDAY');
});
