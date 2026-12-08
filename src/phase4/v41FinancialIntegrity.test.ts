import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  assertRecordWithinScope,
  evaluateErpAccess,
  evaluateReportAccess,
  resolveErpDataScope,
  resolveScopedQueryFilters,
} from './erpPolicy.ts';
import {
  sanitizeCsvCell,
  toBankAccountDto,
  toCustomer360Dto,
  toSupplierDto,
} from './erpDtos.ts';
import { evaluateFeatureGate, requireFeatureGate } from '../lib/featureGates.ts';
import { createRateLimiter } from '../phase1/securityPolicy.ts';
import { assertIntegrationTestEnvironmentAllowed } from './integrationTestGuard.ts';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Unit, RBAC/ABAC, DTO, CSV Safety, Feature Gate & HTTP Security Suite.
 */

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const OFF_VTE = '33333333-3333-4333-8333-333333333333';
const OFF_HSA = '44444444-4444-4444-8444-444444444444';
const DEPT_FIN = '55555555-5555-4555-8555-555555555555';
const DEPT_OPS = '66666666-6666-4666-8666-666666666666';

describe('V4.1 Security Hardening & ERP Financial Policy Suite', () => {
  it('1. enforces cross-organization, cross-office, and cross-department ABAC isolation', () => {
    const deptManager = {
      id: 'user-dm-1',
      roleCode: 'DEPT_MANAGER' as const,
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_OPS,
      mfaVerified: true,
      stepUpVerified: true,
    };

    const finManager = {
      id: 'user-fm-1',
      roleCode: 'FINANCE_MANAGER' as const,
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_FIN,
      mfaVerified: true,
      stepUpVerified: true,
    };

    const empActor = {
      id: 'user-emp-1',
      roleCode: 'EMPLOYEE' as const,
      organizationId: ORG_A,
      officeId: OFF_HSA,
      departmentId: DEPT_OPS,
      mfaVerified: true,
      stepUpVerified: false,
    };

    assert.equal(resolveErpDataScope(deptManager).scopeLevel, 'OFFICE_DEPT');
    assert.equal(resolveErpDataScope(finManager).scopeLevel, 'ORG');
    assert.equal(resolveErpDataScope(empActor).scopeLevel, 'SELF');

    // Cross-organization MUST fail closed
    assert.throws(
      () => assertRecordWithinScope(deptManager, { organizationId: ORG_B, officeId: OFF_VTE, departmentId: DEPT_OPS }),
      (err: unknown) => (err as { code?: string }).code === 'DENY_ABAC_SCOPE_MISMATCH',
    );

    // Cross-department MUST fail closed for DEPT_MANAGER
    assert.throws(
      () => assertRecordWithinScope(deptManager, { organizationId: ORG_A, officeId: OFF_VTE, departmentId: DEPT_FIN }),
      (err: unknown) => (err as { code?: string }).code === 'DENY_ABAC_SCOPE_MISMATCH',
    );

    // Cross-office MUST fail closed for FLY_ASH_SUPERVISOR in HSA
    const hsaSup = {
      id: 'user-fa-1',
      roleCode: 'FLY_ASH_SUPERVISOR' as const,
      organizationId: ORG_A,
      officeId: OFF_HSA,
      departmentId: DEPT_OPS,
      mfaVerified: true,
      stepUpVerified: true,
    };
    assert.throws(
      () => assertRecordWithinScope(hsaSup, { organizationId: ORG_A, officeId: OFF_VTE, departmentId: DEPT_OPS }),
      (err: unknown) => (err as { code?: string }).code === 'DENY_ABAC_SCOPE_MISMATCH',
    );

    // Query filters reject cross-scope client filter tampering
    assert.throws(
      () => resolveScopedQueryFilters(deptManager, { officeId: OFF_HSA, departmentId: DEPT_FIN }),
      (err: unknown) => (err as { code?: string }).code === 'DENY_ABAC_SCOPE_MISMATCH',
    );

    const lockedFilters = resolveScopedQueryFilters(deptManager, {});
    assert.equal(lockedFilters.officeId, OFF_VTE);
    assert.equal(lockedFilters.departmentId, DEPT_OPS);
  });

  it('2. isolates SUPER_ADMIN from confidential financial operations and Customer 360 financial totals', () => {
    const superAdmin = {
      id: 'user-sa-1',
      roleCode: 'SUPER_ADMIN' as const,
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_FIN,
      mfaVerified: true,
      stepUpVerified: true,
    };

    const finRead = evaluateErpAccess({ actor: superAdmin, permission: 'erp.finance.read', isConfidentialFinance: true });
    assert.equal(finRead.allowed, false);
    assert.equal(finRead.code, 'DENY_SUPER_ADMIN_FINANCE_ISOLATION');

    const jvApprove = evaluateErpAccess({ actor: superAdmin, permission: 'erp.journal.approve', isConfidentialFinance: true });
    assert.equal(jvApprove.allowed, false);

    // Customer 360 DTO strips creditLimitBase and AR invoices for non-finance roles (e.g. FLY_ASH_SUPERVISOR)
    const flyAshScope = resolveErpDataScope({
      id: 'u-fa-2',
      roleCode: 'FLY_ASH_SUPERVISOR',
      organizationId: ORG_A,
      officeId: OFF_HSA,
      departmentId: DEPT_OPS,
    });
    const dto = toCustomer360Dto(
      {
        customer: {
          id: 'cust-1',
          customerCode: 'C-001',
          nameLo: 'ລູກຄ້າ A',
          nameEn: 'Customer A',
          creditLimitBase: '500000000.00',
          arAccountId: 'acc-ar-1',
        },
        contacts: [],
        opportunities: [],
        activities: [],
        quotations: [],
        salesOrders: [],
        invoices: [{ id: 'inv-1', totalBase: '12000000.00', outstandingBase: '12000000.00' }],
        summary: {
          totalInvoicedBase: '12000000.00',
          totalOutstandingBase: '12000000.00',
          openOpportunitiesCount: 2,
        },
      },
      flyAshScope,
    );

    assert.equal(dto.financialDataRedacted, true);
    assert.equal(dto.customer.creditLimitBase, undefined);
    assert.equal(dto.customer.arAccountId, undefined);
    assert.deepEqual(dto.invoices, []);
  });

  it('3. strips supplier bankAccountEncrypted always and hides bank metadata without erp.supplier.bank.read', () => {
    const rawSupplier = {
      id: 'sup-1',
      supplierCode: 'SUP-001',
      nameLo: 'ຜູ້ສະໜອງ 1',
      nameEn: 'Supplier 1',
      bankName: 'BCEL',
      bankAccountMasked: '****1234',
      bankAccountEncrypted: 'v1:encrypted-secret-ciphertext',
      apAccountId: 'acc-ap-1',
    };

    const deptScope = resolveErpDataScope({
      id: 'u-dm-2',
      roleCode: 'DEPT_MANAGER',
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_OPS,
    });
    const finScope = resolveErpDataScope({
      id: 'u-fm-2',
      roleCode: 'FINANCE_MANAGER',
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_FIN,
    });

    // Operational role (DEPT_MANAGER) MUST NOT see bank fields or ciphertext
    const deptView = toSupplierDto(rawSupplier, deptScope) as Record<string, unknown>;
    assert.equal(deptView.bankAccountEncrypted, undefined);
    assert.equal(deptView.bankName, undefined);
    assert.equal(deptView.bankAccountMasked, undefined);
    assert.equal(deptView.apAccountId, undefined);
    assert.equal(deptView.bankDetailsRedacted, true);

    // FINANCE_MANAGER can see masked bank details, NEVER encrypted blob
    const finView = toSupplierDto(rawSupplier, finScope) as Record<string, unknown>;
    assert.equal(finView.bankAccountEncrypted, undefined);
    assert.equal(finView.bankName, 'BCEL');
    assert.equal(finView.bankAccountMasked, '****1234');
    assert.equal(finView.bankDetailsRedacted, false);

    // Bank account DTO ALWAYS strips accountNumberEncrypted
    const bankView = toBankAccountDto({
      id: 'bk-1',
      accountCode: 'BCEL-01',
      accountNumberMasked: '****9988',
      accountNumberEncrypted: 'v1:secret-bank-ciphertext',
    }) as Record<string, unknown>;
    assert.equal(bankView.accountNumberEncrypted, undefined);
    assert.equal(bankView.accountNumberMasked, '****9988');
  });

  it('4. neutralizes CWE-1236 spreadsheet formula injection payloads in CSV export cells', () => {
    const payloads = [
      "=CMD|' /C calc'!A0",
      '+SUM(A1:A10)',
      "-2+3+cmd|' /C calc'!A0",
      '@HYPERLINK("http://evil.example","Click")',
      '\t=1+1',
      '\r=1+1',
    ];
    for (const p of payloads) {
      const sanitized = sanitizeCsvCell(p);
      const unquoted = sanitized.startsWith('"') ? sanitized.slice(1, -1) : sanitized;
      assert.ok(unquoted.startsWith("'"), `Formula payload was not neutralized: ${p} -> ${sanitized}`);
    }
    assert.equal(sanitizeCsvCell('Vientiane, "HQ"'), '"Vientiane, ""HQ"""');
    assert.equal(sanitizeCsvCell('1250000.00'), '"1250000.00"');
    assert.equal(sanitizeCsvCell('-150000.00'), '"-150000.00"');
  });

  it('5. enforces report RBAC, SUPER_ADMIN isolation, and Step-Up MFA for CSV exports', () => {
    const finNoStepUp = {
      id: 'u-fin-1',
      roleCode: 'FINANCE_MANAGER' as const,
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_FIN,
      mfaVerified: true,
      stepUpVerified: false,
    };

    const jsonOk = evaluateReportAccess(finNoStepUp, 'TRIAL_BALANCE', false);
    assert.equal(jsonOk.allowed, true);

    const csvDenied = evaluateReportAccess(finNoStepUp, 'TRIAL_BALANCE', true);
    assert.equal(csvDenied.allowed, false);
    assert.equal(csvDenied.code, 'DENY_STEP_UP_MFA_REQUIRED');

    const csvOk = evaluateReportAccess({ ...finNoStepUp, stepUpVerified: true }, 'TRIAL_BALANCE', true);
    assert.equal(csvOk.allowed, true);

    const saDenied = evaluateReportAccess(
      { ...finNoStepUp, roleCode: 'SUPER_ADMIN', stepUpVerified: true },
      'BALANCE_SHEET',
      false,
    );
    assert.equal(saDenied.allowed, false);

    const empDenied = evaluateReportAccess(
      { ...finNoStepUp, roleCode: 'EMPLOYEE', stepUpVerified: true },
      'INCOME_STATEMENT',
      false,
    );
    assert.equal(empDenied.allowed, false);
  });

  it('6. enforces multi-step journal workflow SoD and read-only INTERNAL_AUDITOR isolation', () => {
    const actor = {
      id: 'u-acc-1',
      roleCode: 'FINANCE_MANAGER' as const,
      organizationId: ORG_A,
      officeId: OFF_VTE,
      departmentId: DEPT_FIN,
      mfaVerified: true,
      stepUpVerified: true,
    };

    // Preparer cannot review, approve, or post their own journal
    for (const perm of ['erp.journal.review', 'erp.journal.approve', 'erp.journal.post'] as const) {
      const dec = evaluateErpAccess({
        actor,
        permission: perm,
        resourceOwnerUserId: actor.id,
        resourcePreparedByUserId: actor.id,
        isConfidentialFinance: true,
      });
      assert.equal(dec.allowed, false, `Expected SoD denial for ${perm}`);
      assert.ok(dec.code === 'DENY_SOD_SELF_APPROVAL' || dec.code === 'DENY_SOD_PREPARER_POSTER_SPLIT');
    }

    // INTERNAL_AUDITOR is strictly read-only
    const auditor = { ...actor, id: 'u-aud-1', roleCode: 'INTERNAL_AUDITOR' as const };
    assert.equal(
      evaluateErpAccess({ actor: auditor, permission: 'erp.finance.read', isConfidentialFinance: true }).allowed,
      true,
    );
    const auditorWrite = evaluateErpAccess({
      actor: auditor,
      permission: 'erp.journal.approve',
      resourceOwnerUserId: 'someone-else',
      isConfidentialFinance: true,
    });
    assert.equal(auditorWrite.allowed, false);
    assert.equal(auditorWrite.code, 'DENY_AUDITOR_READ_ONLY');
  });

  it('7. fails closed in production feature gates when DB release_approvals are missing, revoked, or errored', async () => {
    const prodEnv: NodeJS.ProcessEnv = {
      APP_ENV: 'production',
      NODE_ENV: 'production',
      ACCOUNTING_ENABLED: 'true',
      PHASE2_UAT_APPROVED: 'true',
      PHASE3_UAT_APPROVED: 'true',
      PHASE4_UAT_APPROVED: 'true',
    };

    const missingDb = evaluateFeatureGate('accounting', prodEnv, {
      phase2Approved: true,
      phase3Approved: true,
      phase4Approved: false,
    });
    assert.equal(missingDb.allowed, false);
    assert.equal(missingDb.code, 'FEATURE_GATE_LOCKED');

    const erroredDb = evaluateFeatureGate('accounting', prodEnv, {
      phase2Approved: true,
      phase3Approved: true,
      phase4Approved: true,
      error: 'connection refused',
    });
    assert.equal(erroredDb.allowed, false);

    const okDb = evaluateFeatureGate('accounting', prodEnv, {
      phase2Approved: true,
      phase3Approved: true,
      phase4Approved: true,
    });
    assert.equal(okDb.allowed, true);

    const app = express();
    let activeInDb = false;
    app.get(
      '/test-erp',
      requireFeatureGate(
        'accounting',
        () => prodEnv,
        async () => ({ phase2Approved: true, phase3Approved: true, phase4Approved: activeInDb }),
      ),
      (_req, res) => res.json({ ok: true }),
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    try {
      const blocked = await fetch(`http://127.0.0.1:${addr.port}/test-erp`);
      assert.equal(blocked.status, 503);

      activeInDb = true;
      const allowed = await fetch(`http://127.0.0.1:${addr.port}/test-erp`);
      assert.equal(allowed.status, 200);

      activeInDb = false;
      const revoked = await fetch(`http://127.0.0.1:${addr.port}/test-erp`);
      assert.equal(revoked.status, 503);
    } finally {
      server.close();
    }
  });

  it('8. enforces minimal /api/ready payload and rate limiting without leaking topology internals', async () => {
    const app = express();
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 3 });
    app.get('/api/ready', (req, res) => {
      const lim = limiter.consume(`ready:${req.ip || 'test'}`);
      if (!lim.allowed) {
        return res.status(429).json({ ok: false, ready: false, status: 'RATE_LIMITED', timestamp: new Date().toISOString() });
      }
      return res.status(200).json({ ok: true, ready: true, status: 'READY', timestamp: new Date().toISOString() });
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    try {
      const r1 = await fetch(`http://127.0.0.1:${addr.port}/api/ready`);
      assert.equal(r1.status, 200);
      const body = (await r1.json()) as Record<string, unknown>;
      assert.deepEqual(Object.keys(body).sort(), ['ok', 'ready', 'status', 'timestamp']);

      await fetch(`http://127.0.0.1:${addr.port}/api/ready`);
      await fetch(`http://127.0.0.1:${addr.port}/api/ready`);
      const r4 = await fetch(`http://127.0.0.1:${addr.port}/api/ready`);
      assert.equal(r4.status, 429);
    } finally {
      server.close();
    }
  });

  it('9. blocks write-capable DB integration tests in production or without explicit opt-in', () => {
    const noOptIn = assertIntegrationTestEnvironmentAllowed({ APP_ENV: 'staging', NODE_ENV: 'development' });
    assert.equal(noOptIn.allowed, false);

    assert.throws(
      () =>
        assertIntegrationTestEnvironmentAllowed({
          APP_ENV: 'production',
          LHSE_ALLOW_INTEGRATION_DB: 'true',
        }),
      /INTEGRATION_TEST_BLOCKED_IN_PRODUCTION/,
    );

    assert.throws(
      () =>
        assertIntegrationTestEnvironmentAllowed({
          APP_ENV: 'staging',
          SQL_DATABASE: 'lhse_production',
          LHSE_ALLOW_INTEGRATION_DB: 'true',
        }),
      /INTEGRATION_TEST_BLOCKED_PROD_DB/,
    );

    const allowed = assertIntegrationTestEnvironmentAllowed({
      APP_ENV: 'staging',
      NODE_ENV: 'development',
      SQL_DATABASE: 'postgres',
      LHSE_ALLOW_INTEGRATION_DB: 'true',
    });
    assert.equal(allowed.allowed, true);
  });
});
