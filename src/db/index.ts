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
    idleTimeoutMillis: Number(env.DB_POOL_IDLE_MS) || 15000,
    connectionTimeoutMillis: Number(env.DB_POOL_CONN_TIMEOUT_MS) || 20000,
    statement_timeout: 15000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  };

  return { poolConfig, transport };
}

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
]);

/**
 * Detects expected transient disconnects on idle Cloud SQL / proxy connections
 * (e.g., scale-to-zero sleep, Auth Proxy idle timeout, or server-side restart)
 * where pg.Pool automatically discards the idle client and reconnects on next query.
 */
export function isTransientPgConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const pgErr = err as { code?: string; message?: string };
  if (pgErr.code && TRANSIENT_PG_CODES.has(pgErr.code)) return true;
  const msg = (pgErr.message ?? '').toLowerCase();
  return (
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('connection terminated') ||
    msg.includes('client has encountered a connection error') ||
    msg.includes('terminating connection due to administrator command') ||
    msg.includes('socket hang up') ||
    msg.includes('econnreset')
  );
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
 * Retries once on transient idle-socket drop (e.g. Cloud SQL scale-to-zero wake-up).
 */
export async function probeDatabaseConnectivity(targetPool?: Pool): Promise<DatabaseConnectivityProbe> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const activePool = targetPool ?? createPool();

  const runSelectOne = () =>
    activePool.query<{ ok: number; now_iso: string }>(`SELECT 1 AS ok, NOW()::text AS now_iso`);

  try {
    let res;
    try {
      res = await runSelectOne();
    } catch (firstErr: unknown) {
      if (!isTransientPgConnectionError(firstErr)) throw firstErr;
      res = await runSelectOne();
    }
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
      if (isTransientPgConnectionError(err)) {
        // Cloud SQL scale-to-zero or proxy idle drop: pg.Pool automatically evicts this idle client
        // and opens a fresh connection on the next query.
        console.info('[LHSE DB] Idle PostgreSQL client recycled after transient disconnect:', err.message);
        return;
      }
      console.error('[LHSE DB] Unexpected error on idle PostgreSQL pool client:', err.message);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();

export const db = drizzle(pool, { schema });

