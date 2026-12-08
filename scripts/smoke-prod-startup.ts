import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const SERVER_BUNDLE = path.resolve(ROOT_DIR, 'dist-server/server.mjs');
const CLIENT_INDEX = path.resolve(ROOT_DIR, 'dist/index.html');

function randomHexKey(): string {
  return crypto.randomBytes(32).toString('hex');
}

function baseCleanEnv(): NodeJS.ProcessEnv {
  // Explicit empty values prevent dotenv/config from hydrating local dev .env values during smoke isolation
  return {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    PORT: '3499',
    APP_ENV: '',
    NODE_ENV: '',
    DATABASE_URL: '',
    SQL_HOST: '',
    SQL_PORT: '',
    SQL_USER: '',
    SQL_PASSWORD: '',
    SQL_DATABASE: '',
    CLOUD_SQL_CONNECTION_NAME: '',
    DB_TRANSPORT_MODE: '',
    DB_SOCKET_PATH: '',
    DB_SSL_MODE: '',
    DB_SSL_CA_FILE: '',
    DB_SSL_CA_CERT: '',
    DB_SSL_REJECT_UNAUTHORIZED: '',
    NODE_TLS_REJECT_UNAUTHORIZED: '',
    GCP_KMS_KEY_RESOURCE: '',
    MFA_ENCRYPTION_KEY: '',
    HR_PRIVATE_ENCRYPTION_KEY: '',
    ZKTECO_AGENT_ENCRYPTION_KEY: '',
    VAULT_ENCRYPTION_KEY: '',
    DOWNLOAD_TOKEN_SIGNING_KEY: '',
    AUDIT_CHECKPOINT_KEY: '',
    SESSION_BINDING_SECRET: '',
    GCS_VAULT_BUCKET: '',
    CLAMAV_HOST: '',
    MALWARE_SCANNER_ENDPOINT: '',
    TRUSTED_ORIGINS: '',
    FIREBASE_REQUIRE_REVOCATION: '',
    ZKTECO_AGENT_SHARED_SECRET: '',
    PHASE2_UAT_APPROVED: 'false',
    PHASE3_UAT_APPROVED: 'false',
    HRM_ENABLED: 'true',
    PAYROLL_ENABLED: 'true',
    ZKTECO_AGENT_ENABLED: 'true',
  };
}

function runAndExpectExit(
  label: string,
  envOverrides: Record<string, string>,
  expectedStderrPattern: RegExp,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_BUNDLE], {
      cwd: ROOT_DIR,
      env: { ...baseCleanEnv(), ...envOverrides },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`[${label}] Timed out waiting for fail-closed exit. stdout=${stdout} stderr=${stderr}`));
    }, 10_000);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });

    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0 || code === null) {
        reject(new Error(`[${label}] Expected non-zero fail-closed exit code, got ${code}. stdout=${stdout} stderr=${stderr}`));
        return;
      }
      const combined = `${stdout}\n${stderr}`;
      if (!expectedStderrPattern.test(combined)) {
        reject(
          new Error(
            `[${label}] Exited with code ${code}, but output did not match ${expectedStderrPattern}. Output:\n${combined}`,
          ),
        );
        return;
      }
      console.log(`PASS [smoke:prod] ${label} (exit=${code})`);
      resolve();
    });
  });
}

async function waitForHealth(url: string, timeoutMs = 12_000): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

async function runValidSyntheticProductionSmoke(): Promise<void> {
  const port = 3499;
  const env: NodeJS.ProcessEnv = {
    ...baseCleanEnv(),
    PORT: String(port),
    APP_ENV: 'production',
    NODE_ENV: 'production',
    MFA_ENCRYPTION_KEY: randomHexKey(),
    HR_PRIVATE_ENCRYPTION_KEY: randomHexKey(),
    ZKTECO_AGENT_ENCRYPTION_KEY: randomHexKey(),
    VAULT_ENCRYPTION_KEY: randomHexKey(),
    DOWNLOAD_TOKEN_SIGNING_KEY: randomHexKey(),
    AUDIT_CHECKPOINT_KEY: randomHexKey(),
    SESSION_BINDING_SECRET: randomHexKey(),
    GCS_VAULT_BUCKET: 'lhse-smoke-private-vault',
    MALWARE_SCANNER_ENDPOINT: 'https://scanner.internal.lhse.la/scan',
    TRUSTED_ORIGINS: 'https://eoffice.lhse.la',
    FIREBASE_REQUIRE_REVOCATION: 'true',
    DB_TRANSPORT_MODE: 'cloud_sql_proxy',
    SQL_HOST: '127.0.0.1',
    SQL_PORT: '5432',
    SQL_USER: 'lhse_app_runtime',
    SQL_DATABASE: 'lhse_smoke',
    SQL_PASSWORD: randomHexKey(),
    PHASE2_UAT_APPROVED: 'false',
    PHASE3_UAT_APPROVED: 'false',
  };

  const child = spawn(process.execPath, [SERVER_BUNDLE], {
    cwd: ROOT_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });

  try {
    const baseUrl = `http://127.0.0.1:${port}`;
    const healthRes = await waitForHealth(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(healthRes.headers.get('cache-control') ?? '', /no-store/i);
    const csp = healthRes.headers.get('content-security-policy') ?? '';
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("frame-ancestors 'none'"));

    // Verify HSTS emitted when behind HTTPS reverse proxy in production
    const httpsHealthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.match(httpsHealthRes.headers.get('strict-transport-security') ?? '', /max-age=31536000/i);

    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      status: string;
      phase: string;
      timestamp: string;
      security?: unknown;
      databaseTransport?: unknown;
    };

    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.status, 'LIVE');
    assert.equal(healthJson.phase, '4.1');
    assert.equal(healthJson.security, undefined, 'Public /api/health MUST NOT leak internal security metadata');
    assert.equal(healthJson.databaseTransport, undefined, 'Public /api/health MUST NOT leak DB transport internals');

    // Dedicated readiness endpoint MUST return minimal payload (503 when synthetic DB is unreachable) without leaking topology/env/latency
    const readyRes = await fetch(`${baseUrl}/api/ready`);
    assert.equal(readyRes.status, 503);
    const readyJson = (await readyRes.json()) as Record<string, unknown>;
    assert.equal(readyJson.ok, false);
    assert.equal(readyJson.ready, false);
    assert.equal(readyJson.status, 'NOT_READY');
    assert.equal(typeof readyJson.timestamp, 'string');
    assert.equal(readyJson.databaseConnectivity, undefined, 'Public /api/ready MUST NOT leak DB connectivity latency/details');
    assert.equal(readyJson.databaseTransport, undefined, 'Public /api/ready MUST NOT leak DB transport mode');
    assert.equal(readyJson.environment, undefined, 'Public /api/ready MUST NOT leak APP_ENV');
    assert.equal(readyJson.version, undefined, 'Public /api/ready MUST NOT leak app version');

    // Phase 3 HRM route MUST fail closed with 503 FEATURE_GATE_LOCKED in production when UAT flags are false
    const hrmRes = await fetch(`${baseUrl}/api/hrm/dashboard`);
    assert.equal(hrmRes.status, 503);
    const hrmJson = (await hrmRes.json()) as { code: string };
    assert.equal(hrmJson.code, 'FEATURE_GATE_LOCKED');

    // Phase 4 ERP route MUST fail closed with 503 FEATURE_GATE_LOCKED in production when PHASE4_UAT_APPROVED is false
    const erpRes = await fetch(`${baseUrl}/api/erp/finance/dashboard`);
    assert.equal(erpRes.status, 503);
    const erpJson = (await erpRes.json()) as { code: string };
    assert.equal(erpJson.code, 'FEATURE_GATE_LOCKED');

    // Protected security status route MUST fail closed with 401 without Bearer token
    const secRes = await fetch(`${baseUrl}/api/security/status`);
    assert.equal(secRes.status, 401);

    // Static client SPA index MUST be served cleanly from dist/
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    const html = await rootRes.text();
    assert.match(html, /<!doctype html>/i);

    console.log(
      'PASS [smoke:prod] Valid synthetic production server boot (/api/health=200 minimal phase=4.1, /api/ready=503 minimal zero-leak, /api/hrm & /api/erp=503 FEATURE_GATE_LOCKED, /api/security/status=401, static SPA=200)',
    );
  } catch (err) {
    console.error('Production smoke server stdout:\n', stdout);
    console.error('Production smoke server stderr:\n', stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (!child.killed) {
      child.kill('SIGKILL');
    }
  }
}

async function main() {
  assert.ok(fs.existsSync(SERVER_BUNDLE), `Missing compiled backend bundle: ${SERVER_BUNDLE}. Run npm run build first.`);
  assert.ok(fs.existsSync(CLIENT_INDEX), `Missing compiled frontend SPA: ${CLIENT_INDEX}. Run npm run build first.`);

  // 1. Fail-closed on incomplete production config
  await runAndExpectExit(
    'Fail-closed on incomplete production config',
    {
      APP_ENV: 'production',
      NODE_ENV: 'production',
      DB_TRANSPORT_MODE: 'cloud_sql_proxy',
      SQL_HOST: '127.0.0.1',
    },
    /SECURITY_STARTUP_VALIDATION_FAILED|LHSE startup blocked/i,
  );

  // 2. Fail-closed on conflicting APP_ENV / NODE_ENV
  await runAndExpectExit(
    'Fail-closed on conflicting APP_ENV=production + NODE_ENV=development',
    {
      APP_ENV: 'production',
      NODE_ENV: 'development',
      DB_TRANSPORT_MODE: 'cloud_sql_proxy',
      SQL_HOST: '127.0.0.1',
    },
    /SECURITY_CONFIG_ENV_CONFLICT|Inconsistent environment configuration/i,
  );

  // 3. Fail-closed on insecure TLS bypass
  await runAndExpectExit(
    'Fail-closed on DB_SSL_REJECT_UNAUTHORIZED=false',
    {
      APP_ENV: 'production',
      NODE_ENV: 'production',
      DB_SSL_REJECT_UNAUTHORIZED: 'false',
      SQL_HOST: 'db.example.internal',
    },
    /DB_INSECURE_TLS_FORBIDDEN|TLS certificate verification/i,
  );

  // 4. Valid synthetic production startup & live HTTP checks
  await runValidSyntheticProductionSmoke();

  console.log('ALL V4.1 PRODUCTION STARTUP SMOKE CHECKS PASSED.');
}

main().catch((err) => {
  console.error('FAILED [smoke:prod]:', err);
  process.exit(1);
});
