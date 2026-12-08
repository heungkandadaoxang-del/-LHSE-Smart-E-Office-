/**
 * LHSE Smart E-Office Enterprise V4.1 — Integration Test Environment Isolation Guard.
 *
 * Strictly prevents any destructive or write-capable integration tests from executing
 * against production environments or without explicit opt-in (`LHSE_ALLOW_INTEGRATION_DB=true`).
 */

export function assertIntegrationTestEnvironmentAllowed(env: NodeJS.ProcessEnv = process.env): {
  allowed: boolean;
  reason: string;
} {
  const appEnv = (env.APP_ENV || '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();
  const prodMarker = (env.LHSE_PRODUCTION || '').trim().toLowerCase();
  const dbName = (env.SQL_DATABASE || env.PGDATABASE || '').trim().toLowerCase();
  const dbUrl = (env.DATABASE_URL || '').trim().toLowerCase();

  if (appEnv === 'production' || nodeEnv === 'production' || prodMarker === 'true' || prodMarker === '1') {
    throw Object.assign(
      new Error('INTEGRATION_TEST_BLOCKED_IN_PRODUCTION: Refusing to run DB integration tests in production environment.'),
      { code: 'INTEGRATION_TEST_BLOCKED_IN_PRODUCTION' },
    );
  }

  if (/(^|[^a-z0-9])prod(uction)?($|[^a-z0-9])/.test(dbName) || /\/[^/?]*prod(uction)?(\?|$)/.test(dbUrl)) {
    throw Object.assign(
      new Error('INTEGRATION_TEST_BLOCKED_PROD_DB: Refusing to run DB integration tests against a production database name.'),
      { code: 'INTEGRATION_TEST_BLOCKED_PROD_DB' },
    );
  }

  const optIn = (env.LHSE_ALLOW_INTEGRATION_DB || '').trim().toLowerCase();
  if (optIn !== 'true' && optIn !== '1') {
    return {
      allowed: false,
      reason: 'LHSE_ALLOW_INTEGRATION_DB=true is required to run write-capable staging DB integration tests.',
    };
  }

  return {
    allowed: true,
    reason: 'Staging/development isolated integration DB execution authorized.',
  };
}
