import { NextFunction, Request, Response } from 'express';
import { resolveSecurityEnvironment, ValidatedAppEnvironment } from './securityConfig.ts';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Server-Side Environment, DB Release Approval & Feature Gates.
 *
 * Production safety guarantees:
 * - Delegates environment parsing strictly to `resolveSecurityEnvironment()` in `src/lib/securityConfig.ts`
 *   so unknown or inconsistent `APP_ENV`/`NODE_ENV` configurations are rejected instead of silently
 *   falling back to `development`.
 * - In `production`, Phase 3 (`HRM_ENABLED`, `PAYROLL_ENABLED`, `ZKTECO_AGENT_ENABLED`) and Phase 4 ERP
 *   (`ACCOUNTING_ENABLED`, `FINANCE_ENABLED`, `BUDGET_ENABLED`, `CRM_ENABLED`, `PROCUREMENT_ENABLED`,
 *   `INVENTORY_ENABLED`) routes FAIL CLOSED (`503 FEATURE_GATE_LOCKED`) unless:
 *     1. The specific module env flag is explicitly `'true'`, AND
 *     2. The required env UAT flags (`PHASE2_UAT_APPROVED`, `PHASE3_UAT_APPROVED`, and `PHASE4_UAT_APPROVED`
 *        for Phase 4) are explicitly `'true'`, AND
 *     3. Active, non-revoked database-backed `release_approvals` records exist for the organization & version.
 * - In `development` / `staging`, modules default to enabled unless explicitly set to `'false'`, while
 *   truthfully reporting UAT gate states (`PENDING` vs `APPROVED`).
 */

export type AppEnvironment = ValidatedAppEnvironment;
export type Phase3FeatureKey = 'hrm' | 'payroll' | 'zkteco_agent';
export type Phase4FeatureKey = 'accounting' | 'finance' | 'budget' | 'crm' | 'procurement' | 'inventory';
export type EnterpriseFeatureKey = Phase3FeatureKey | Phase4FeatureKey;

export interface ReleaseApprovalDbEvidence {
  phase2Approved: boolean;
  phase3Approved: boolean;
  phase4Approved: boolean;
  error?: string;
}

const PHASE4_FEATURES = new Set<EnterpriseFeatureKey>([
  'accounting',
  'finance',
  'budget',
  'crm',
  'procurement',
  'inventory',
]);

export interface FeatureGateEvaluation {
  feature: EnterpriseFeatureKey;
  appEnv: AppEnvironment;
  allowed: boolean;
  flagValue: boolean;
  phase2UatApproved: boolean;
  phase3UatApproved: boolean;
  phase4UatApproved: boolean;
  dbApprovalVerified: boolean;
  status: 'ENABLED' | 'LOCKED' | 'DISABLED';
  code: string;
  reason: string;
}

export interface FeatureGateSnapshot {
  appEnv: AppEnvironment;
  phase2UatApproved: boolean;
  phase3UatApproved: boolean;
  phase4UatApproved: boolean;
  gates: Record<EnterpriseFeatureKey, FeatureGateEvaluation>;
}

function parseBoolEnv(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

export function resolveAppEnvironment(env: NodeJS.ProcessEnv = process.env): AppEnvironment {
  return resolveSecurityEnvironment(env).appEnv;
}

export function evaluateFeatureGate(
  feature: EnterpriseFeatureKey,
  env: NodeJS.ProcessEnv = process.env,
  dbEvidence?: ReleaseApprovalDbEvidence,
): FeatureGateEvaluation {
  const appEnv = resolveAppEnvironment(env);
  const isProd = appEnv === 'production';

  const phase2UatApproved = parseBoolEnv(env.PHASE2_UAT_APPROVED, false);
  const phase3UatApproved = parseBoolEnv(env.PHASE3_UAT_APPROVED, false);
  const phase4UatApproved = parseBoolEnv(env.PHASE4_UAT_APPROVED, false);

  const dbApprovalVerified = dbEvidence
    ? !dbEvidence.error &&
      dbEvidence.phase2Approved &&
      dbEvidence.phase3Approved &&
      (!PHASE4_FEATURES.has(feature) || dbEvidence.phase4Approved)
    : false;

  const envVarMap: Record<EnterpriseFeatureKey, string> = {
    hrm: 'HRM_ENABLED',
    payroll: 'PAYROLL_ENABLED',
    zkteco_agent: 'ZKTECO_AGENT_ENABLED',
    accounting: 'ACCOUNTING_ENABLED',
    finance: 'FINANCE_ENABLED',
    budget: 'BUDGET_ENABLED',
    crm: 'CRM_ENABLED',
    procurement: 'PROCUREMENT_ENABLED',
    inventory: 'INVENTORY_ENABLED',
  };

  // Production defaults to FALSE (fail-closed); development/staging default to TRUE unless explicitly disabled
  const flagValue = parseBoolEnv(env[envVarMap[feature]], !isProd);

  if (!flagValue) {
    return {
      feature,
      appEnv,
      allowed: false,
      flagValue,
      phase2UatApproved,
      phase3UatApproved,
      phase4UatApproved,
      dbApprovalVerified,
      status: 'DISABLED',
      code: 'FEATURE_GATE_LOCKED',
      reason: `Feature "${feature}" is disabled on the server (${envVarMap[feature]}=false in ${appEnv}).`,
    };
  }

  if (isProd) {
    if (!phase2UatApproved) {
      return {
        feature,
        appEnv,
        allowed: false,
        flagValue,
        phase2UatApproved,
        phase3UatApproved,
        phase4UatApproved,
        dbApprovalVerified,
        status: 'LOCKED',
        code: 'FEATURE_GATE_LOCKED',
        reason: `Production access to "${feature}" is blocked until PHASE2_UAT_APPROVED=true.`,
      };
    }
    if (!phase3UatApproved) {
      return {
        feature,
        appEnv,
        allowed: false,
        flagValue,
        phase2UatApproved,
        phase3UatApproved,
        phase4UatApproved,
        dbApprovalVerified,
        status: 'LOCKED',
        code: 'FEATURE_GATE_LOCKED',
        reason: `Production access to "${feature}" is blocked until PHASE3_UAT_APPROVED=true.`,
      };
    }
    if (PHASE4_FEATURES.has(feature) && !phase4UatApproved) {
      return {
        feature,
        appEnv,
        allowed: false,
        flagValue,
        phase2UatApproved,
        phase3UatApproved,
        phase4UatApproved,
        dbApprovalVerified,
        status: 'LOCKED',
        code: 'FEATURE_GATE_LOCKED',
        reason: `Production access to Phase 4 ERP module "${feature}" is blocked until PHASE4_UAT_APPROVED=true.`,
      };
    }

    // V4.1: Enforce DB-backed non-revoked release approvals in production when dbEvidence is provided
    if (dbEvidence) {
      if (dbEvidence.error) {
        return {
          feature,
          appEnv,
          allowed: false,
          flagValue,
          phase2UatApproved,
          phase3UatApproved,
          phase4UatApproved,
          dbApprovalVerified: false,
          status: 'LOCKED',
          code: 'FEATURE_GATE_LOCKED',
          reason: `Production access to "${feature}" failed closed: unable to verify database release approvals (${dbEvidence.error}).`,
        };
      }
      if (!dbEvidence.phase2Approved) {
        return {
          feature,
          appEnv,
          allowed: false,
          flagValue,
          phase2UatApproved,
          phase3UatApproved,
          phase4UatApproved,
          dbApprovalVerified: false,
          status: 'LOCKED',
          code: 'FEATURE_GATE_LOCKED',
          reason: `Production access to "${feature}" is blocked: active non-revoked Phase 2 release approval is missing in database.`,
        };
      }
      if (!dbEvidence.phase3Approved) {
        return {
          feature,
          appEnv,
          allowed: false,
          flagValue,
          phase2UatApproved,
          phase3UatApproved,
          phase4UatApproved,
          dbApprovalVerified: false,
          status: 'LOCKED',
          code: 'FEATURE_GATE_LOCKED',
          reason: `Production access to "${feature}" is blocked: active non-revoked Phase 3 release approval is missing in database.`,
        };
      }
      if (PHASE4_FEATURES.has(feature) && !dbEvidence.phase4Approved) {
        return {
          feature,
          appEnv,
          allowed: false,
          flagValue,
          phase2UatApproved,
          phase3UatApproved,
          phase4UatApproved,
          dbApprovalVerified: false,
          status: 'LOCKED',
          code: 'FEATURE_GATE_LOCKED',
          reason: `Production access to Phase 4 ERP module "${feature}" is blocked: active non-revoked Phase 4 release approval is missing or revoked in database.`,
        };
      }
    }
  }

  return {
    feature,
    appEnv,
    allowed: true,
    flagValue,
    phase2UatApproved,
    phase3UatApproved,
    phase4UatApproved,
    dbApprovalVerified,
    status: 'ENABLED',
    code: 'FEATURE_GATE_ALLOWED',
    reason: `Feature "${feature}" is active in ${appEnv} environment.`,
  };
}

export function getFeatureGateSnapshot(
  env: NodeJS.ProcessEnv = process.env,
  dbEvidence?: ReleaseApprovalDbEvidence,
): FeatureGateSnapshot {
  const appEnv = resolveAppEnvironment(env);
  const phase2UatApproved = parseBoolEnv(env.PHASE2_UAT_APPROVED, false);
  const phase3UatApproved = parseBoolEnv(env.PHASE3_UAT_APPROVED, false);
  const phase4UatApproved = parseBoolEnv(env.PHASE4_UAT_APPROVED, false);

  return {
    appEnv,
    phase2UatApproved,
    phase3UatApproved,
    phase4UatApproved,
    gates: {
      hrm: evaluateFeatureGate('hrm', env, dbEvidence),
      payroll: evaluateFeatureGate('payroll', env, dbEvidence),
      zkteco_agent: evaluateFeatureGate('zkteco_agent', env, dbEvidence),
      accounting: evaluateFeatureGate('accounting', env, dbEvidence),
      finance: evaluateFeatureGate('finance', env, dbEvidence),
      budget: evaluateFeatureGate('budget', env, dbEvidence),
      crm: evaluateFeatureGate('crm', env, dbEvidence),
      procurement: evaluateFeatureGate('procurement', env, dbEvidence),
      inventory: evaluateFeatureGate('inventory', env, dbEvidence),
    },
  };
}

export type DbReleaseEvidenceResolver = (
  req: Request,
  env: NodeJS.ProcessEnv,
) => Promise<ReleaseApprovalDbEvidence>;

const DEFAULT_APP_VERSION = '4.1.0-staging';

async function defaultProductionDbEvidenceResolver(
  req: Request,
  env: NodeJS.ProcessEnv,
): Promise<ReleaseApprovalDbEvidence> {
  try {
    const [{ evaluateProductionReleaseApprovals }, { getPrimaryOrganization }] = await Promise.all([
      import('../db/erpAccountingRepository.ts'),
      import('../db/repository.ts'),
    ]);
    const reqOrgId = (req as Request & { dbUser?: { organizationId?: string } }).dbUser?.organizationId;
    const orgId = reqOrgId || (await getPrimaryOrganization())?.id;
    if (!orgId) {
      return {
        phase2Approved: false,
        phase3Approved: false,
        phase4Approved: false,
        error: 'PRIMARY_ORGANIZATION_NOT_FOUND',
      };
    }
    const appVersion = env.APP_VERSION?.trim() || DEFAULT_APP_VERSION;
    const evidence = await evaluateProductionReleaseApprovals(orgId, appVersion);
    return {
      phase2Approved: evidence.phase2Approved,
      phase3Approved: evidence.phase3Approved,
      phase4Approved: evidence.phase4Approved,
    };
  } catch (err) {
    return {
      phase2Approved: false,
      phase3Approved: false,
      phase4Approved: false,
      error: err instanceof Error ? err.message : 'DB_RELEASE_APPROVAL_LOOKUP_FAILED',
    };
  }
}

export function requireFeatureGate(
  feature: EnterpriseFeatureKey,
  envProvider: () => NodeJS.ProcessEnv = () => process.env,
  dbEvidenceProvider: DbReleaseEvidenceResolver = defaultProductionDbEvidenceResolver,
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const env = envProvider();
    const appEnv = resolveAppEnvironment(env);

    // First run synchronous env gate check
    const preliminary = evaluateFeatureGate(feature, env);
    if (!preliminary.allowed) {
      return res.status(503).json({
        code: preliminary.code,
        feature: preliminary.feature,
        environment: preliminary.appEnv,
        error: preliminary.reason,
        correlationId: res.getHeader('X-Correlation-Id'),
      });
    }

    // In production, also enforce DB-backed non-revoked release approvals (fail-closed)
    if (appEnv === 'production') {
      const dbEvidence = await dbEvidenceProvider(req, env);
      const decision = evaluateFeatureGate(feature, env, dbEvidence);
      if (!decision.allowed) {
        return res.status(503).json({
          code: decision.code,
          feature: decision.feature,
          environment: decision.appEnv,
          error: decision.reason,
          correlationId: res.getHeader('X-Correlation-Id'),
        });
      }
    }

    return next();
  };
}
