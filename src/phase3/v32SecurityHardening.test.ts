import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  assertStartupSecurityConfig,
  evaluateDatabaseTransportSecurity,
  isProductionEnvironment,
  resolveSecurityEnvironment,
  SecurityConfigurationError,
  validateStartupSecurityConfig,
} from '../lib/securityConfig.ts';
import {
  getFirebaseRevocationPolicySummary,
  isStrictProductionRevocationRequired,
  revokeFirebaseRefreshTokensIfAvailable,
  verifyFirebaseIdToken,
  verifyFirebaseRevocationCapability,
} from '../lib/firebase-admin.ts';
import {
  ALL_CRYPTO_DOMAINS,
  decryptSecretEnvelopeAsync,
  decryptSecretEnvelopeWithLegacyFallbackAsync,
  encryptSecretEnvelopeAsync,
  getEncryptionKeyConfigurationStatus,
  inspectEnvelopeMetadata,
  migrateSecretEnvelopeDomainAsync,
  resolveDomainKey,
} from '../lib/cryptoEnvelope.ts';
import { buildSecurePgPoolConfig } from '../db/index.ts';
import { resolveVaultStorageProvider } from '../lib/vaultStorage.ts';
import { scanUploadedBuffer } from '../lib/malwareScanner.ts';
import { resolveAppEnvironment } from '../lib/featureGates.ts';

function genHexKey(): string {
  return crypto.randomBytes(32).toString('hex');
}

function buildValidProductionEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const base: Record<string, string | undefined> = {
    APP_ENV: 'production',
    NODE_ENV: 'production',
    MFA_ENCRYPTION_KEY: genHexKey(),
    HR_PRIVATE_ENCRYPTION_KEY: genHexKey(),
    ZKTECO_AGENT_ENCRYPTION_KEY: genHexKey(),
    VAULT_ENCRYPTION_KEY: genHexKey(),
    DOWNLOAD_TOKEN_SIGNING_KEY: genHexKey(),
    AUDIT_CHECKPOINT_KEY: genHexKey(),
    SESSION_BINDING_SECRET: genHexKey(),
    GCS_VAULT_BUCKET: 'lhse-prod-vault-private',
    MALWARE_SCANNER_ENDPOINT: 'https://av.internal.lhse.la/scan',
    TRUSTED_ORIGINS: 'https://eoffice.lhse.la',
    FIREBASE_REQUIRE_REVOCATION: 'true',
    DB_SOCKET_PATH: '/cloudsql/rare-sorter-fsmzh:asia-southeast1:ai-studio-684f5164',
    ...overrides,
  };
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// ============================================================================
// V3.2-01..04: UNIFIED APP_ENV / NODE_ENV & FAIL-CLOSED STARTUP VALIDATION
// ============================================================================

test('V3.2-01: Unified APP_ENV & NODE_ENV validation rejects unknown/conflicting values and preserves staging mode', () => {
  assert.equal(resolveSecurityEnvironment({ APP_ENV: 'production', NODE_ENV: 'production' }).appEnv, 'production');
  assert.equal(resolveSecurityEnvironment({ APP_ENV: 'production' }).isProduction, true);
  assert.equal(resolveSecurityEnvironment({ NODE_ENV: 'production' }).isProduction, true);
  assert.equal(resolveSecurityEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }).appEnv, 'staging');
  assert.equal(resolveSecurityEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }).isProduction, false);
  assert.equal(resolveSecurityEnvironment({ NODE_ENV: 'test' }).appEnv, 'development');
  assert.equal(isProductionEnvironment({ APP_ENV: 'production' }), true);
  assert.equal(isProductionEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }), false);

  // Unknown tokens MUST fail closed (never silently coerce to development)
  assert.throws(
    () => resolveSecurityEnvironment({ APP_ENV: 'prod-typo' }),
    (err: unknown) => err instanceof SecurityConfigurationError && err.code === 'SECURITY_CONFIG_INVALID_ENV',
  );
  assert.throws(
    () => resolveSecurityEnvironment({ NODE_ENV: 'banana' }),
    (err: unknown) => err instanceof SecurityConfigurationError && err.code === 'SECURITY_CONFIG_INVALID_ENV',
  );

  // Contradictory APP_ENV / NODE_ENV combinations MUST fail closed
  assert.throws(
    () => resolveSecurityEnvironment({ APP_ENV: 'production', NODE_ENV: 'development' }),
    (err: unknown) => err instanceof SecurityConfigurationError && err.code === 'SECURITY_CONFIG_ENV_CONFLICT',
  );
  assert.throws(
    () => resolveSecurityEnvironment({ APP_ENV: 'production', NODE_ENV: 'test' }),
    (err: unknown) => err instanceof SecurityConfigurationError && err.code === 'SECURITY_CONFIG_ENV_CONFLICT',
  );
  assert.throws(
    () => resolveSecurityEnvironment({ APP_ENV: 'development', NODE_ENV: 'production' }),
    (err: unknown) => err instanceof SecurityConfigurationError && err.code === 'SECURITY_CONFIG_ENV_CONFLICT',
  );
});

test('V3.2-02: Production startup validation rejects missing domain keys and key reuse across domains', () => {
  const validEnv = buildValidProductionEnv();
  const validReport = assertStartupSecurityConfig(validEnv);
  assert.equal(validReport.valid, true);
  assert.equal(validReport.errors.length, 0);

  // Missing HR_PRIVATE_ENCRYPTION_KEY fails closed
  const missingHrKey = buildValidProductionEnv({ HR_PRIVATE_ENCRYPTION_KEY: undefined });
  assert.throws(
    () => assertStartupSecurityConfig(missingHrKey),
    (err: unknown) => err instanceof SecurityConfigurationError && /HR_PRIVATE_ENCRYPTION_KEY/.test(err.message),
  );

  // Missing ZKTECO_AGENT_ENCRYPTION_KEY fails closed
  const missingZkKey = buildValidProductionEnv({ ZKTECO_AGENT_ENCRYPTION_KEY: undefined });
  assert.throws(
    () => assertStartupSecurityConfig(missingZkKey),
    (err: unknown) => err instanceof SecurityConfigurationError && /ZKTECO_AGENT_ENCRYPTION_KEY/.test(err.message),
  );

  // Reusing the same key material across MFA and HR_PRIVATE MUST be rejected in production
  const sharedSecret = genHexKey();
  const reusedKeyEnv = buildValidProductionEnv({
    MFA_ENCRYPTION_KEY: sharedSecret,
    HR_PRIVATE_ENCRYPTION_KEY: sharedSecret,
  });
  const reuseReport = validateStartupSecurityConfig(reusedKeyEnv);
  assert.equal(reuseReport.valid, false);
  assert.ok(reuseReport.errors.some((e) => /Cryptographic key reuse detected/i.test(e)));
});

test('V3.2-03: Production startup accepts valid Cloud KMS resource + 3 HMAC signing keys without requiring local KEKs', () => {
  const kmsProdEnv = buildValidProductionEnv({
    MFA_ENCRYPTION_KEY: undefined,
    HR_PRIVATE_ENCRYPTION_KEY: undefined,
    ZKTECO_AGENT_ENCRYPTION_KEY: undefined,
    VAULT_ENCRYPTION_KEY: undefined,
    GCP_KMS_KEY_RESOURCE: 'projects/lhse-prod/locations/asia-southeast1/keyRings/lhse/cryptoKeys/master',
  });
  const report = assertStartupSecurityConfig(kmsProdEnv);
  assert.equal(report.valid, true);
  assert.equal(report.errors.length, 0);

  // Invalid KMS resource format MUST be rejected
  const badKmsEnv = buildValidProductionEnv({
    GCP_KMS_KEY_RESOURCE: 'invalid-kms-path',
  });
  const badReport = validateStartupSecurityConfig(badKmsEnv);
  assert.equal(badReport.valid, false);
  assert.ok(badReport.errors.some((e) => /GCP_KMS_KEY_RESOURCE format is invalid/i.test(e)));
});

test('V3.2-04: Production startup rejects revocation bypass, legacy ZKTeco secret, wildcard/HTTP origins, missing GCS, and HTTP AV', () => {
  const badRevocation = validateStartupSecurityConfig(buildValidProductionEnv({ FIREBASE_REQUIRE_REVOCATION: 'false' }));
  assert.equal(badRevocation.valid, false);
  assert.ok(badRevocation.errors.some((e) => /FIREBASE_REQUIRE_REVOCATION=false is forbidden/i.test(e)));

  const badLegacySecret = validateStartupSecurityConfig(
    buildValidProductionEnv({ ZKTECO_AGENT_SHARED_SECRET: 'deprecated-shared-secret' }),
  );
  assert.equal(badLegacySecret.valid, false);
  assert.ok(badLegacySecret.errors.some((e) => /ZKTECO_AGENT_SHARED_SECRET is forbidden/i.test(e)));

  const wildcardOrigin = validateStartupSecurityConfig(buildValidProductionEnv({ TRUSTED_ORIGINS: '*' }));
  assert.equal(wildcardOrigin.valid, false);
  assert.ok(wildcardOrigin.errors.some((e) => /Invalid production TRUSTED_ORIGINS/i.test(e)));

  const httpOrigin = validateStartupSecurityConfig(buildValidProductionEnv({ TRUSTED_ORIGINS: 'http://eoffice.lhse.la' }));
  assert.equal(httpOrigin.valid, false);
  assert.ok(httpOrigin.errors.some((e) => /https:\/\//i.test(e)));

  const missingGcs = validateStartupSecurityConfig(buildValidProductionEnv({ GCS_VAULT_BUCKET: undefined }));
  assert.equal(missingGcs.valid, false);
  assert.ok(missingGcs.errors.some((e) => /GCS_VAULT_BUCKET/i.test(e)));

  const httpAv = validateStartupSecurityConfig(
    buildValidProductionEnv({ MALWARE_SCANNER_ENDPOINT: 'http://av.internal.lhse.la/scan' }),
  );
  assert.equal(httpAv.valid, false);
  assert.ok(httpAv.errors.some((e) => /https:\/\//i.test(e)));
});

// ============================================================================
// V3.2-05..06: MANDATORY PRODUCTION FIREBASE REVOCATION & LIVE IAM PROBE
// ============================================================================

test('V3.2-05: Firebase revocation removes production bypass even when FIREBASE_REQUIRE_REVOCATION=false or strictRequired=false', async () => {
  const prodWithFalseFlag: NodeJS.ProcessEnv = {
    APP_ENV: 'production',
    NODE_ENV: 'production',
    FIREBASE_REQUIRE_REVOCATION: 'false',
  };
  assert.equal(isStrictProductionRevocationRequired(prodWithFalseFlag), true);

  const summary = getFirebaseRevocationPolicySummary(prodWithFalseFlag);
  assert.equal(summary.strictRequired, true);
  assert.equal(summary.productionBypassAllowed, false);

  let receivedCheckRevoked: boolean | undefined;
  const fakeVerifier = {
    verifyIdToken: async (_token: string, checkRevoked: boolean) => {
      receivedCheckRevoked = checkRevoked;
      throw Object.assign(new Error('IAM denied'), { code: 'auth/insufficient-permission' });
    },
  };

  // Even if caller passes strictRequired: false, production MUST enforce checkRevoked=true and fail closed with 503
  await assert.rejects(
    () =>
      verifyFirebaseIdToken('fake-token', {
        verifier: fakeVerifier,
        strictRequired: false,
        env: prodWithFalseFlag,
      }),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      (err as { code?: string; statusCode?: number }).code === 'AUTH_PROVIDER_UNAVAILABLE' &&
      (err as { statusCode?: number }).statusCode === 503,
  );
  assert.equal(receivedCheckRevoked, true);
});

test('V3.2-06: Live Firebase revocation IAM probe distinguishes VERIFIED, BLOCKED, FAILED, and fails closed on logout-all in prod', async () => {
  // Expected clean probe: listUsers(1) resolves => IAM is verified!
  const verifiedProbe = await verifyFirebaseRevocationCapability({
    env: { APP_ENV: 'staging' },
    adminClient: {
      listUsers: async () => ({ users: [] }),
    },
  });
  assert.equal(verifiedProbe.status, 'VERIFIED');
  assert.equal(verifiedProbe.iamRevocationVerified, true);

  // IAM permission error in non-production => BLOCKED
  const blockedProbe = await verifyFirebaseRevocationCapability({
    env: { APP_ENV: 'staging' },
    adminClient: {
      listUsers: async () => {
        throw Object.assign(new Error('Could not load the default credentials'), { code: 'app/invalid-credential' });
      },
    },
  });
  assert.equal(blockedProbe.status, 'BLOCKED');
  assert.equal(blockedProbe.iamRevocationVerified, false);

  // IAM permission error in production => FAILED (strictRequired=true)
  const prodFailedProbe = await verifyFirebaseRevocationCapability({
    env: { APP_ENV: 'production', NODE_ENV: 'production' },
    adminClient: {
      listUsers: async () => {
        throw Object.assign(new Error('Could not load the default credentials'), { code: 'app/invalid-credential' });
      },
    },
  });
  assert.equal(prodFailedProbe.status, 'FAILED');
  assert.equal(prodFailedProbe.iamRevocationVerified, false);

  // revokeFirebaseRefreshTokensIfAvailable fails closed with 503 in production
  await assert.rejects(
    () =>
      revokeFirebaseRefreshTokensIfAvailable('uid-123', {
        adminClient: {
          revokeRefreshTokens: async () => {
            throw Object.assign(new Error('IAM denied'), { code: 'auth/insufficient-permission' });
          },
        },
        env: { APP_ENV: 'production', NODE_ENV: 'production' },
      }),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      (err as { code?: string; statusCode?: number }).code === 'AUTH_PROVIDER_UNAVAILABLE' &&
      (err as { statusCode?: number }).statusCode === 503,
  );
});

// ============================================================================
// V3.2-07..09: 7-DOMAIN CRYPTOGRAPHIC KEY SEPARATION & VERIFIED MIGRATION
// ============================================================================

test('V3.2-07: 7-Domain cryptographic separation isolates MFA, HR Private, ZKTeco Agent, Vault, Download, Session & Audit', async () => {
  assert.equal(ALL_CRYPTO_DOMAINS.length, 7);
  assert.deepEqual(ALL_CRYPTO_DOMAINS, [
    'mfa',
    'hr_private',
    'zkteco_agent',
    'vault',
    'download_token',
    'session_binding',
    'audit_checkpoint',
  ]);

  const env = buildValidProductionEnv();
  const status = getEncryptionKeyConfigurationStatus(env);
  assert.equal(status.domains.length, 7);
  assert.equal(status.allProductionDomainsConfigured, true);

  // Encrypt HR Private PII under `hr_private` domain
  const hrEnvelope = await encryptSecretEnvelopeAsync('LA-NID-987654321', 'emp-priv:emp-1:nid', {
    domain: 'hr_private',
    env,
  });
  assert.equal(inspectEnvelopeMetadata(hrEnvelope).format, 'v30:aes256gcm');

  // Decrypting under `mfa` domain MUST fail
  await assert.rejects(() =>
    decryptSecretEnvelopeAsync(hrEnvelope, 'emp-priv:emp-1:nid', { domain: 'mfa', env }),
  );

  // Encrypt ZKTeco Agent secret under `zkteco_agent` domain
  const zkEnvelope = await encryptSecretEnvelopeAsync('agent-secret-vte-hq-01', 'zkteco-agent:vte-hq-01', {
    domain: 'zkteco_agent',
    env,
  });
  assert.equal(inspectEnvelopeMetadata(zkEnvelope).format, 'v30:aes256gcm');

  // Decrypting under `session_binding` domain MUST fail
  await assert.rejects(() =>
    decryptSecretEnvelopeAsync(zkEnvelope, 'zkteco-agent:vte-hq-01', { domain: 'session_binding', env }),
  );

  // Missing HR_PRIVATE_ENCRYPTION_KEY in production fails closed
  assert.throws(
    () => resolveDomainKey('hr_private', { env: { APP_ENV: 'production', NODE_ENV: 'production' } }),
    (err: unknown) =>
      err instanceof Error &&
      (err as Error & { code?: string }).code === 'ENCRYPTION_KEY_UNAVAILABLE' &&
      /HR_PRIVATE_ENCRYPTION_KEY is not configured/i.test(err.message),
  );
});

test('V3.2-08: Backward-compatible legacy read fallback decrypts pre-V3.2 HR Private (mfa) & ZKTeco (session_binding) envelopes', async () => {
  const env = buildValidProductionEnv();

  // Simulate legacy V3.1 HR Private record encrypted under `mfa`
  const legacyHrEnvelope = await encryptSecretEnvelopeAsync('BCEL-010-12-00-998877', 'emp-priv:emp-2:bank', {
    domain: 'mfa',
    env,
  });
  const hrRead = await decryptSecretEnvelopeWithLegacyFallbackAsync(legacyHrEnvelope, 'emp-priv:emp-2:bank', {
    primaryDomain: 'hr_private',
    legacyDomains: ['mfa'],
    env,
  });
  assert.equal(hrRead.plaintext, 'BCEL-010-12-00-998877');
  assert.equal(hrRead.matchedDomain, 'mfa');
  assert.equal(hrRead.usedLegacyFallback, true);

  // Simulate legacy V3.1 ZKTeco agent secret encrypted under `session_binding`
  const legacyZkEnvelope = await encryptSecretEnvelopeAsync('zk-legacy-hmac-secret-01', 'zkteco-agent:hsa-01', {
    domain: 'session_binding',
    env,
  });
  const zkRead = await decryptSecretEnvelopeWithLegacyFallbackAsync(legacyZkEnvelope, 'zkteco-agent:hsa-01', {
    primaryDomain: 'zkteco_agent',
    legacyDomains: ['session_binding'],
    env,
  });
  assert.equal(zkRead.plaintext, 'zk-legacy-hmac-secret-01');
  assert.equal(zkRead.matchedDomain, 'session_binding');
  assert.equal(zkRead.usedLegacyFallback, true);
});

test('V3.2-09: Verified domain migration re-encrypts legacy records to dedicated V3.2 domains with round-trip proof', async () => {
  const env = buildValidProductionEnv();

  const legacyHrEnvelope = await encryptSecretEnvelopeAsync('PP-LA-556677', 'emp-priv:emp-3:passport', {
    domain: 'mfa',
    env,
  });

  const migrated = await migrateSecretEnvelopeDomainAsync({
    existingEnvelope: legacyHrEnvelope,
    aadContext: 'emp-priv:emp-3:passport',
    sourceDomain: 'mfa',
    targetDomain: 'hr_private',
    env,
  });
  assert.equal(migrated.previousDomain, 'mfa');
  assert.equal(migrated.targetDomain, 'hr_private');
  assert.equal(migrated.verifiedRoundTrip, true);
  assert.equal(migrated.metadata.format, 'v30:aes256gcm');

  // Re-reading migrated envelope uses primary `hr_private` directly without legacy fallback
  const afterRead = await decryptSecretEnvelopeWithLegacyFallbackAsync(migrated.migratedEnvelope, 'emp-priv:emp-3:passport', {
    primaryDomain: 'hr_private',
    legacyDomains: ['mfa'],
    env,
  });
  assert.equal(afterRead.plaintext, 'PP-LA-556677');
  assert.equal(afterRead.matchedDomain, 'hr_private');
  assert.equal(afterRead.usedLegacyFallback, false);

  // Old `mfa` domain MUST NOT decrypt the migrated envelope
  await assert.rejects(() =>
    decryptSecretEnvelopeAsync(migrated.migratedEnvelope, 'emp-priv:emp-3:passport', { domain: 'mfa', env }),
  );
});

// ============================================================================
// V3.2-10..12: POSTGRESQL DATABASE TRANSPORT SECURITY
// ============================================================================

test('V3.2-10: Database transport security approves Cloud SQL Unix socket, Auth Proxy loopback, and verified TLS', () => {
  const socketStatus = evaluateDatabaseTransportSecurity({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    DB_SOCKET_PATH: '/cloudsql/rare-sorter-fsmzh:asia-southeast1:ai-studio-684f5164',
  });
  assert.equal(socketStatus.mode, 'CLOUD_SQL_UNIX_SOCKET');
  assert.equal(socketStatus.approvedForProduction, true);
  assert.equal(socketStatus.status, 'VERIFIED');

  const proxyStatus = evaluateDatabaseTransportSecurity({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    DB_TRANSPORT_MODE: 'cloud_sql_proxy',
    SQL_HOST: '127.0.0.1',
  });
  assert.equal(proxyStatus.mode, 'CLOUD_SQL_AUTH_PROXY');
  assert.equal(proxyStatus.approvedForProduction, true);
  assert.equal(proxyStatus.status, 'VERIFIED');

  const tlsStatus = evaluateDatabaseTransportSecurity({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    SQL_HOST: '10.20.30.40',
    DB_SSL_MODE: 'verify-full',
  });
  assert.equal(tlsStatus.mode, 'TLS_VERIFIED');
  assert.equal(tlsStatus.tlsEnabled, true);
  assert.equal(tlsStatus.certificateVerificationEnforced, true);
  assert.equal(tlsStatus.approvedForProduction, true);
});

test('V3.2-11: Database transport security blocks disabled TLS certificate verification in ALL environments and unencrypted TCP in prod', () => {
  // Disabled TLS verification rejected even in development!
  const devInsecure = evaluateDatabaseTransportSecurity({
    APP_ENV: 'development',
    NODE_ENV: 'development',
    DB_SSL_REJECT_UNAUTHORIZED: 'false',
    SQL_HOST: '10.0.0.5',
  });
  assert.equal(devInsecure.mode, 'INVALID_INSECURE_TLS');
  assert.equal(devInsecure.status, 'FAILED');
  assert.throws(() => assertStartupSecurityConfig({ APP_ENV: 'development', DB_SSL_REJECT_UNAUTHORIZED: 'false' }));

  const globalTlsDisable = evaluateDatabaseTransportSecurity({
    APP_ENV: 'staging',
    NODE_TLS_REJECT_UNAUTHORIZED: '0',
    SQL_HOST: '10.0.0.5',
  });
  assert.equal(globalTlsDisable.mode, 'INVALID_INSECURE_TLS');
  assert.equal(globalTlsDisable.status, 'FAILED');

  // Unencrypted remote TCP in production is NOT approved and blocks startup
  const prodPlainTcp = evaluateDatabaseTransportSecurity({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    SQL_HOST: '10.88.1.12',
    SQL_PORT: '5432',
  });
  assert.equal(prodPlainTcp.mode, 'UNENCRYPTED_TCP');
  assert.equal(prodPlainTcp.approvedForProduction, false);
  assert.equal(prodPlainTcp.status, 'BLOCKED');
});

test('V3.2-12: buildSecurePgPoolConfig enforces rejectUnauthorized=true for TLS, socket path for Cloud SQL, and throws on unencrypted prod TCP', () => {
  const { poolConfig: tlsConfig } = buildSecurePgPoolConfig({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    SQL_HOST: 'db.internal.lhse.la',
    DB_SSL_MODE: 'require',
    SQL_USER: 'lhse_app_runtime',
    SQL_DB_NAME: 'lhse',
  });
  assert.ok(tlsConfig.ssl && typeof tlsConfig.ssl === 'object');
  assert.equal((tlsConfig.ssl as { rejectUnauthorized?: boolean }).rejectUnauthorized, true);

  const { poolConfig: socketConfig } = buildSecurePgPoolConfig({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    DB_SOCKET_PATH: '/cloudsql/rare-sorter-fsmzh:asia-southeast1:ai-studio-684f5164',
    SQL_USER: 'lhse_app_runtime',
    SQL_DB_NAME: 'lhse',
  });
  assert.equal(socketConfig.host, '/cloudsql/rare-sorter-fsmzh:asia-southeast1:ai-studio-684f5164');

  assert.throws(
    () =>
      buildSecurePgPoolConfig({
        APP_ENV: 'production',
        NODE_ENV: 'production',
        SQL_HOST: '10.88.1.12',
        SQL_PORT: '5432',
        SQL_USER: 'lhse_app_runtime',
        SQL_DB_NAME: 'lhse',
      }),
    /DB_PRODUCTION_TRANSPORT_UNAPPROVED|Refusing unapproved production database transport/i,
  );
});

// ============================================================================
// V3.2-13..14: UNIFIED APP_ENV ACROSS VAULT, MALWARE SCANNER & FEATURE GATES
// ============================================================================

test('V3.2-13: Vault storage & malware scanner honor APP_ENV=production uniformly (not just NODE_ENV)', async () => {
  // Vault fails closed when APP_ENV=production even if NODE_ENV is omitted
  const provider = resolveVaultStorageProvider({ APP_ENV: 'production' });
  assert.equal(provider.providerName, 'UNAVAILABLE');

  // Malware scanner rejects plaintext http:// endpoint in APP_ENV=production
  const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
  const scanRes = await scanUploadedBuffer({
    fileName: 'contract.pdf',
    claimedMimeType: 'application/pdf',
    buffer: pdfBuf,
    env: {
      APP_ENV: 'production',
      MALWARE_SCANNER_ENDPOINT: 'http://insecure-scanner.internal/scan',
    },
  });
  assert.equal(scanRes.scanStatus, 'SCAN_FAILED');
  assert.equal(scanRes.releasedForDownload, false);
  assert.match(scanRes.scanNotes, /HTTPS/i);
});

test('V3.2-14: Feature gate resolveAppEnvironment rejects unknown/conflicting environment strings instead of defaulting to dev', () => {
  assert.equal(resolveAppEnvironment({ APP_ENV: 'production' }), 'production');
  assert.equal(resolveAppEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }), 'staging');
  assert.throws(() => resolveAppEnvironment({ APP_ENV: 'invalid_env' }), SecurityConfigurationError);
  assert.throws(
    () => resolveAppEnvironment({ APP_ENV: 'production', NODE_ENV: 'development' }),
    SecurityConfigurationError,
  );
});
