import 'dotenv/config';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db, pool, probeDatabaseConnectivity } from '../db/index.ts';
import {
  accountingPeriods,
  budgetLines,
  budgetReservations,
  budgets,
  chartOfAccounts,
  departments,
  fiscalYears,
  journalEntries,
  journalLines,
  offices,
  organizations,
  products,
  stockBalances,
  stockMovements,
  users,
  warehouses,
} from '../db/schema.ts';
import {
  approveJournalEntry,
  createBudgetWithLines,
  createChartOfAccount,
  createFiscalYearWithPeriods,
  createJournalEntryTransactional,
  postDraftJournalEntry,
  reserveBudgetTransactional,
  reviewJournalEntry,
  submitJournalEntry,
  updateAccountingPeriodStatus,
} from '../db/erpAccountingRepository.ts';
import {
  createProduct,
  createWarehouse,
  postStockMovementTransactional,
} from '../db/erpOperationsRepository.ts';
import { assertIntegrationTestEnvironmentAllowed } from './integrationTestGuard.ts';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Isolated Synthetic-Org Cloud SQL Integration Tests.
 *
 * Security & Data Safety:
 * - Strictly guarded by `assertIntegrationTestEnvironmentAllowed()` (blocks production, requires LHSE_ALLOW_INTEGRATION_DB=true).
 * - NEVER reads or modifies real `LHSE` organization, offices, departments, or users.
 * - Uses a dedicated synthetic sandbox organization (`LHSE-TEST-SANDBOX`) and cleans up all ERP records in `after()`.
 */

const RUN_TAG = `IT41${Date.now().toString().slice(-6)}`;
const createdAccountIds: string[] = [];
const createdFiscalYearIds: string[] = [];
const createdPeriodIds: string[] = [];
const createdJournalIds: string[] = [];
const createdBudgetIds: string[] = [];
const createdProductIds: string[] = [];
const createdWarehouseIds: string[] = [];

async function ensureSandboxTenant(orgCode: string, officeCode: string, deptCode: string) {
  let [org] = await db.select().from(organizations).where(eq(organizations.code, orgCode)).limit(1);
  if (!org) {
    [org] = await db
      .insert(organizations)
      .values({
        code: orgCode,
        nameLo: `Sandbox Org ${orgCode}`,
        nameEn: `Sandbox Org ${orgCode}`,
        status: 'TEST_SANDBOX',
        taxConfigJson: {
          vatRatePercent: 10,
          ssoEmployeePercent: 5.5,
          ssoEmployerPercent: 6.0,
          payrollCutoffDay: 25,
          dateFormat: 'YYYY-MM-DD',
          workingHoursPerDay: 8,
          pitBracketsLak: [{ upToLak: null, ratePercent: 10 }],
        },
      })
      .returning();
  }

  let [off] = await db.select().from(offices).where(eq(offices.code, officeCode)).limit(1);
  if (!off) {
    [off] = await db
      .insert(offices)
      .values({
        organizationId: org.id,
        code: officeCode,
        nameLo: `Sandbox Office ${officeCode}`,
        nameEn: `Sandbox Office ${officeCode}`,
        provinceLo: 'Test',
        provinceEn: 'Test',
        status: 'TEST_SANDBOX',
      })
      .returning();
  }

  let [dept] = await db.select().from(departments).where(eq(departments.code, deptCode)).limit(1);
  if (!dept) {
    [dept] = await db
      .insert(departments)
      .values({
        organizationId: org.id,
        officeId: off.id,
        code: deptCode,
        nameLo: `Sandbox Dept ${deptCode}`,
        nameEn: `Sandbox Dept ${deptCode}`,
        status: 'TEST_SANDBOX',
      })
      .returning();
  }

  return { org, office: off, department: dept };
}

async function ensureSandboxUser(params: {
  uid: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  email: string;
  roleCode: 'FINANCE_MANAGER' | 'EXECUTIVE_MD';
}) {
  let [u] = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
  if (!u) {
    [u] = await db
      .insert(users)
      .values({
        uid: params.uid,
        organizationId: params.organizationId,
        officeId: params.officeId,
        departmentId: params.departmentId,
        email: params.email,
        displayName: `Sandbox ${params.roleCode}`,
        roleCode: params.roleCode,
        status: 'TEST_SANDBOX',
      })
      .returning();
  }
  return {
    id: u.id,
    organizationId: u.organizationId,
    email: u.email,
    roleCode: params.roleCode,
    officeId: u.officeId,
    departmentId: u.departmentId,
  };
}

describe('Phase 4 Enterprise ERP — Isolated Synthetic-Org Cloud SQL Transactional Integration', async () => {
  const envGuard = assertIntegrationTestEnvironmentAllowed();
  const requireDb = process.env.LHSE_REQUIRE_INTEGRATION_DB === 'true';

  if (!envGuard.allowed) {
    if (requireDb) {
      throw new Error(`Integration DB required but blocked: ${envGuard.reason}`);
    }
    console.warn(`[test:integration] Skipped: ${envGuard.reason}`);
    return;
  }

  const probe = await probeDatabaseConnectivity();
  if (!probe.connected) {
    if (requireDb) {
      throw new Error(`Integration DB required but unreachable: ${probe.detail}`);
    }
    console.warn(`[test:integration] Skipped (DB unreachable): ${probe.detail}`);
    return;
  }

  const sandbox = await ensureSandboxTenant('LHSE-TEST-SANDBOX-P4', 'SBX-P4-OFF-1', 'SBX-P4-DEPT-1');

  const actorA = await ensureSandboxUser({
    uid: 'sbx-p4-v41-preparer',
    organizationId: sandbox.org.id,
    officeId: sandbox.office.id,
    departmentId: sandbox.department.id,
    email: 'preparer.sandbox@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });

  const actorB = await ensureSandboxUser({
    uid: 'sbx-p4-v41-reviewer',
    organizationId: sandbox.org.id,
    officeId: sandbox.office.id,
    departmentId: sandbox.department.id,
    email: 'reviewer.sandbox@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });

  const actorC = await ensureSandboxUser({
    uid: 'sbx-p4-v41-approver',
    organizationId: sandbox.org.id,
    officeId: sandbox.office.id,
    departmentId: sandbox.department.id,
    email: 'approver.sandbox@test.invalid',
    roleCode: 'EXECUTIVE_MD',
  });

  const actorD = await ensureSandboxUser({
    uid: 'sbx-p4-v41-poster',
    organizationId: sandbox.org.id,
    officeId: sandbox.office.id,
    departmentId: sandbox.department.id,
    email: 'poster.sandbox@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });

  let debitAccId = '';
  let creditAccId = '';
  let openPeriodId = '';
  let fiscalYearId = '';
  let budgetLineId = '';
  let productId = '';
  let warehouseId = '';

  after(async () => {
    try {
      if (createdJournalIds.length > 0) {
        await db.delete(journalLines).where(inArray(journalLines.journalEntryId, createdJournalIds));
        await db.delete(journalEntries).where(inArray(journalEntries.id, createdJournalIds));
      }
      if (createdBudgetIds.length > 0) {
        const lines = await db.select().from(budgetLines).where(inArray(budgetLines.budgetId, createdBudgetIds));
        if (lines.length > 0) {
          await db.delete(budgetReservations).where(inArray(budgetReservations.budgetLineId, lines.map((l) => l.id)));
          await db.delete(budgetLines).where(inArray(budgetLines.budgetId, createdBudgetIds));
        }
        await db.delete(budgets).where(inArray(budgets.id, createdBudgetIds));
      }
      if (createdProductIds.length > 0) {
        await db.delete(stockMovements).where(inArray(stockMovements.productId, createdProductIds));
        await db.delete(stockBalances).where(inArray(stockBalances.productId, createdProductIds));
        await db.delete(products).where(inArray(products.id, createdProductIds));
      }
      if (createdWarehouseIds.length > 0) {
        await db.delete(warehouses).where(inArray(warehouses.id, createdWarehouseIds));
      }
      if (createdPeriodIds.length > 0) {
        await db.delete(accountingPeriods).where(inArray(accountingPeriods.id, createdPeriodIds));
      }
      if (createdFiscalYearIds.length > 0) {
        await db.delete(fiscalYears).where(inArray(fiscalYears.id, createdFiscalYearIds));
      }
      if (createdAccountIds.length > 0) {
        await db.delete(chartOfAccounts).where(inArray(chartOfAccounts.id, createdAccountIds));
      }
    } finally {
      await pool.end();
    }
  });

  it('1. verifies live PostgreSQL SELECT 1 readiness probe in isolated sandbox org', () => {
    assert.equal(probe.connected, true);
    assert.ok(probe.latencyMs !== null && probe.latencyMs >= 0);
    assert.equal(sandbox.org.code, 'LHSE-TEST-SANDBOX-P4');
  });

  it('2. persists COA + Fiscal Year + Periods, enforces balanced journal + multi-step SoD + rejects locked period', async () => {
    const acc1 = await createChartOfAccount(actorA, {
      accountCode: `${RUN_TAG}-5100`,
      nameLo: `Test Expense ${RUN_TAG}`,
      nameEn: `Test Expense ${RUN_TAG}`,
      accountType: 'EXPENSE',
    });
    createdAccountIds.push(acc1.id);
    debitAccId = acc1.id;

    const acc2 = await createChartOfAccount(actorA, {
      accountCode: `${RUN_TAG}-1120`,
      nameLo: `Test Bank ${RUN_TAG}`,
      nameEn: `Test Bank ${RUN_TAG}`,
      accountType: 'ASSET',
    });
    createdAccountIds.push(acc2.id);
    creditAccId = acc2.id;

    const fyRes = await createFiscalYearWithPeriods(actorA, {
      yearCode: `FY${RUN_TAG}`,
      nameLo: `Test FY ${RUN_TAG}`,
      nameEn: `Test FY ${RUN_TAG}`,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      isCurrent: false,
      generateMonthlyPeriods: true,
    });
    createdFiscalYearIds.push(fyRes.fiscalYear.id);
    fiscalYearId = fyRes.fiscalYear.id;
    for (const p of fyRes.periods) createdPeriodIds.push(p.id);
    openPeriodId = fyRes.periods[0].id;

    // Unbalanced journal MUST reject
    await assert.rejects(
      () =>
        createJournalEntryTransactional(actorA, {
          accountingPeriodId: openPeriodId,
          entryDate: '2026-01-15',
          descriptionLo: `Unbalanced ${RUN_TAG}`,
          lines: [
            { accountId: debitAccId, debitOriginal: '500000', creditOriginal: '0' },
            { accountId: creditAccId, debitOriginal: '0', creditOriginal: '400000' },
          ],
        }),
      /Unbalanced/i,
    );

    const draft = await createJournalEntryTransactional(actorA, {
      accountingPeriodId: openPeriodId,
      entryDate: '2026-01-15',
      descriptionLo: `Balanced ${RUN_TAG}`,
      lines: [
        { accountId: debitAccId, debitOriginal: '750000', creditOriginal: '0' },
        { accountId: creditAccId, debitOriginal: '0', creditOriginal: '750000' },
      ],
    });
    createdJournalIds.push(draft.id);
    assert.equal(draft.status, 'DRAFT');

    // Submit -> Review -> Approve (independent actors)
    await submitJournalEntry(actorA, draft.id);
    await reviewJournalEntry(actorB, draft.id);
    await approveJournalEntry(actorC, draft.id);

    // Preparer CANNOT post their own approved journal
    await assert.rejects(() => postDraftJournalEntry(actorA, draft.id), /Separation of Duties/i);

    // Lock period -> independent poster MUST be rejected
    await updateAccountingPeriodStatus(actorA, openPeriodId, 'LOCKED', 'Integration lock test');
    await assert.rejects(() => postDraftJournalEntry(actorD, draft.id), /LOCKED/i);
  });

  it('3. enforces concurrent transactional FOR UPDATE budget reservation preventing overcommitment', async () => {
    const bud = await createBudgetWithLines(actorA, {
      budgetCode: `BUD-${RUN_TAG}`,
      fiscalYearId,
      nameLo: `Test Budget ${RUN_TAG}`,
      nameEn: `Test Budget ${RUN_TAG}`,
      lines: [{ accountId: debitAccId, lineNameLo: 'Line 1', allocatedBase: '1000000.00' }],
    });
    createdBudgetIds.push(bud.id);
    budgetLineId = bud.lines![0].id;

    const results = await Promise.allSettled([
      reserveBudgetTransactional(actorA, {
        budgetLineId,
        sourceEntityType: 'PURCHASE_REQUEST',
        sourceEntityId: `pr-a-${RUN_TAG}`,
        amountBase: '600000.00',
      }),
      reserveBudgetTransactional(actorA, {
        budgetLineId,
        sourceEntityType: 'PURCHASE_REQUEST',
        sourceEntityId: `pr-b-${RUN_TAG}`,
        amountBase: '600000.00',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    const [persistedLine] = await db.select().from(budgetLines).where(eq(budgetLines.id, budgetLineId)).limit(1);
    assert.equal(Number(persistedLine.reservedBase), 600000);
  });

  it('4. enforces PostgreSQL stock ledger FOR UPDATE locking and blocks negative stock rollback', async () => {
    const prod = await createProduct(actorA, {
      sku: `SKU-${RUN_TAG}`,
      nameLo: `Test Fly Ash Bag ${RUN_TAG}`,
      nameEn: `Test Fly Ash Bag ${RUN_TAG}`,
      baseUomCode: 'TON',
      allowNegativeStock: false,
    });
    createdProductIds.push(prod.id);
    productId = prod.id;

    const wh = await createWarehouse(actorA, {
      officeId: sandbox.office.id,
      code: `WH-${RUN_TAG}`,
      nameLo: `Test Warehouse ${RUN_TAG}`,
      nameEn: `Test Warehouse ${RUN_TAG}`,
    });
    createdWarehouseIds.push(wh.id);
    warehouseId = wh.id;

    const mv1 = await postStockMovementTransactional(actorA, {
      movementType: 'RECEIPT',
      productId,
      warehouseId,
      movementDate: '2026-01-20',
      quantityDelta: '10',
      inboundUnitCostBase: '100000',
      reason: 'Opening test receipt',
    });
    assert.equal(Number(mv1.movement.balanceAfter), 10);

    await assert.rejects(
      () =>
        postStockMovementTransactional(actorA, {
          movementType: 'ISSUE',
          productId,
          warehouseId,
          movementDate: '2026-01-21',
          quantityDelta: '15',
          reason: 'Over-issue negative test',
        }),
      /Negative stock prevented/i,
    );

    const [bal] = await db.select().from(stockBalances).where(eq(stockBalances.productId, productId)).limit(1);
    assert.equal(Number(bal.onHandQuantity), 10);
  });
});
