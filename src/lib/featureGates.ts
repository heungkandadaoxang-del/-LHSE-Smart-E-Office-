import { NextFunction, Request, Response } from 'express';
import { resolveSecurityEnvironment, ValidatedAppEnvironment } from './securityConfig.ts';

/**
 * LHSE Smart E-Office Enterprise V3.2 — Server-Side Environment & Phase 3 Feature Gates.
 *
 * Production safety guarantees:
 * - Delegates environment parsing strictly to `resolveSecurityEnvironment()` in `src/lib/securityConfig.ts`
 *   so unknown or inconsistent `APP_ENV`/`NODE_ENV` configurations are rejected instead of silently
 *   falling back to `development`.
 * - In `production`, HRM (`HRM_ENABLED`), Payroll (`PAYROLL_ENABLED`), and ZKTeco Agent (`ZKTECO_AGENT_ENABLED`)
 *   routes FAIL CLOSED (503 FEATURE_GATE_LOCKED) unless:
 *     1. The specific module flag is explicitly set to `'true'`, AND
 *     2. `PHASE2_UAT_APPROVED=true` AND `PHASE3_UAT_APPROVED=true` are explicitly enabled by release engineering.
 * - In `development` / `staging`, modules default to enabled unless explicitly set to `'false'`, while
 *   still truthfully reporting UAT gate states (`PENDING` vs `APPROVED`).
 */

export type AppEnvironment = ValidatedAppEnvironment;
export type Phase3FeatureKey = 'hrm' | 'payroll' | 'zkteco_agent';
export type Phase4FeatureKey = 'accounting' | 'finance' | 'budget' | 'crm' | 'procurement' | 'inventory';
export type EnterpriseFeatureKey = Phase3FeatureKey | Phase4FeatureKey;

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
): FeatureGateEvaluation {
  const appEnv = resolveAppEnvironment(env);
  const isProd = appEnv === 'production';

  const phase2UatApproved = parseBoolEnv(env.PHASE2_UAT_APPROVED, false);
  const phase3UatApproved = parseBoolEnv(env.PHASE3_UAT_APPROVED, false);
  const phase4UatApproved = parseBoolEnv(env.PHASE4_UAT_APPROVED, false);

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
        status: 'LOCKED',
        code: 'FEATURE_GATE_LOCKED',
        reason: `Production access to Phase 4 ERP module "${feature}" is blocked until PHASE4_UAT_APPROVED=true.`,
      };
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
    status: 'ENABLED',
    code: 'FEATURE_GATE_ALLOWED',
    reason: `Feature "${feature}" is active in ${appEnv} environment.`,
  };
}

export function getFeatureGateSnapshot(env: NodeJS.ProcessEnv = process.env): FeatureGateSnapshot {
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
      hrm: evaluateFeatureGate('hrm', env),
      payroll: evaluateFeatureGate('payroll', env),
      zkteco_agent: evaluateFeatureGate('zkteco_agent', env),
      accounting: evaluateFeatureGate('accounting', env),
      finance: evaluateFeatureGate('finance', env),
      budget: evaluateFeatureGate('budget', env),
      crm: evaluateFeatureGate('crm', env),
      procurement: evaluateFeatureGate('procurement', env),
      inventory: evaluateFeatureGate('inventory', env),
    },
  };
}

export function requireFeatureGate(
  feature: EnterpriseFeatureKey,
  envProvider: () => NodeJS.ProcessEnv = () => process.env,
) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const decision = evaluateFeatureGate(feature, envProvider());
    if (!decision.allowed) {
      return res.status(503).json({
        code: decision.code,
        feature: decision.feature,
        environment: decision.appEnv,
        error: decision.reason,
        correlationId: res.getHeader('X-Correlation-Id'),
      });
    }
    return next();
  };
}
