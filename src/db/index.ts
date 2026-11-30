import fs from 'fs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, PoolConfig } from 'pg';
import * as schema from './schema.ts';
import {
  DatabaseTransportEvaluation,
  evaluateDatabaseTransportSecurity,
  isProductionEnvironment,
  SecurityConfigurationError,
} from '../lib/securityConfig.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

/**
 * Builds a validated PostgreSQL connection pool configuration enforcing V3.2 transport security:
 * - Supports Cloud SQL Unix socket (`/cloudsql/...`), Cloud SQL Auth Proxy loopback, or verified TLS.
 * - NEVER sets `rejectUnauthorized: false`.
 * - Fails closed in production if transport is unencrypted TCP or certificate verification is disabled.
 */
export function buildSecurePgPoolConfig(env: NodeJS.ProcessEnv = process.env): {
  poolConfig: PoolConfig;
  transport: DatabaseTransportEvaluation;
} {
  const transport = evaluateDatabaseTransportSecurity(env);
  const isProd = isProductionEnvironment(env);

  if (transport.mode === 'INVALID_INSECURE_TLS') {
    throw new SecurityConfigurationError('DB_INSECURE_TLS_FORBIDDEN', transport.detail, [transport.detail]);
  }

  if (isProd && !transport.approvedForProduction) {
    throw new SecurityConfigurationError(
      'DB_PRODUCTION_TRANSPORT_UNAPPROVED',
      `Refusing unapproved production database transport: ${transport.detail}`,
      [transport.detail],
    );
  }

  const host = (env.DB_SOCKET_PATH || env.SQL_HOST || '').trim() || undefined;
  const port = env.SQL_PORT ? Number(env.SQL_PORT) : undefined;

  let ssl: PoolConfig['ssl'] = undefined;
  if (transport.mode === 'TLS_VERIFIED') {
    let ca: string | undefined;
    if (env.DB_SSL_CA_CERT?.trim()) {
      ca = env.DB_SSL_CA_CERT.replace(/\\n/g, '\n');
    } else if (env.DB_SSL_CA_FILE?.trim()) {
      ca = fs.readFileSync(env.DB_SSL_CA_FILE.trim(), 'utf8');
    }
    ssl = {
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
    };
  }

  const poolConfig: PoolConfig = {
    host,
    ...(port && Number.isInteger(port) ? { port } : {}),
    user: env.SQL_USER,
    password: env.SQL_PASSWORD,
    database: env.SQL_DB_NAME,
    ...(ssl ? { ssl } : {}),
    max: Number(env.DB_POOL_MAX) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    statement_timeout: 15000,
  };

  return { poolConfig, transport };
}

export function getDatabaseTransportStatus(env: NodeJS.ProcessEnv = process.env): DatabaseTransportEvaluation {
  return evaluateDatabaseTransportSecurity(env);
}

export interface DatabaseConnectivityProbe {
  connected: boolean;
  latencyMs: number | null;
  checkedAt: string;
  serverTimeIso: string | null;
  status: 'VERIFIED' | 'FAILED';
  detail: string;
}

/**
 * Performs an actual live `SELECT 1` connectivity probe against PostgreSQL,
 * strictly separate from static transport configuration inspection.
 */
export async function probeDatabaseConnectivity(targetPool?: Pool): Promise<DatabaseConnectivityProbe> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const activePool = targetPool ?? createPool();
  try {
    const res = await activePool.query<{ ok: number; now_iso: string }>(
      `SELECT 1 AS ok, NOW()::text AS now_iso`,
    );
    const latencyMs = Date.now() - started;
    const row = res.rows[0];
    return {
      connected: row?.ok === 1,
      latencyMs,
      checkedAt,
      serverTimeIso: row?.now_iso ?? null,
      status: row?.ok === 1 ? 'VERIFIED' : 'FAILED',
      detail: row?.ok === 1 ? `Live PostgreSQL SELECT 1 verified in ${latencyMs}ms.` : 'Unexpected SELECT 1 response.',
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - started;
    const message = err instanceof Error ? err.message : 'Database connectivity probe failed';
    return {
      connected: false,
      latencyMs,
      checkedAt,
      serverTimeIso: null,
      status: 'FAILED',
      detail: `PostgreSQL connectivity probe failed (${latencyMs}ms): ${message}`,
    };
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    const { poolConfig } = buildSecurePgPoolConfig(process.env);
    global._postgresPool = new Pool(poolConfig);

    global._postgresPool.on('error', (err) => {
      console.error('[LHSE DB] Unexpected error on idle PostgreSQL pool client:', err.message);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();

export const db = drizzle(pool, { schema });

