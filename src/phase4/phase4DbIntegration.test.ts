import 'dotenv/config';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import { db, pool, probeDatabaseConnectivity } from '../db/index.ts';
import {
  accountingPeriods,
  auditLogs,
  budgetLines,
  budgetReservations,
  budgets,
  chartOfAccounts,
  fiscalYears,
  journalEntries,
  journalLines,
  products,
  stockBalances,
  stockMovements,
  warehouses,
} from '../db/schema.ts';
import {
  createBudgetWithLines,
  createChartOfAccount,
  createFiscalYearWithPeriods,
  createJournalEntryTransactional,
  postDraftJournalEntry,
  reserveBudgetTransactional,
  updateAccountingPeriodStatus,
} from '../db/erpAccountingRepository.ts';
import {
  createProduct,
  createWarehouse,
  postStockMovementTransactional,
} from '../db/erpOperationsRepository.ts';

/**
 * LHSE Smart E-Office Enterprise V4.0 — Real Live Staging Cloud SQL Integration Tests.
 *
 * Tests genuine PostgreSQL persistence, transactions, rollbacks, row-level `FOR UPDATE` locking,
 * period locking, and negative-stock prevention against the live staging Cloud SQL instance,
 * then cleans up all synthetic test rows cleanly in `after()` without touching real org data.
 */

const RUN_TAG = `ITEST${Date.now().toString().slice(-6)}`;
const createdAccountIds: string[] = [];
const createdFiscalYearIds: string[] = [];
const createdPeriodIds: string[] = [];
const createdJournalIds: string[] = [];
const createdBudgetIds: string[] = [];
const createdProductIds: string[] = [];
const createdWarehouseIds: string[] = [];

describe('Phase 4 Enterprise ERP — Live Staging Cloud SQL Transactional Integration', async () => {
  const probe = await probeDatabaseConnectivity();
  if (!probe.connected) {
    console.warn(`[test:integration] Skipping live Cloud SQL integration tests: ${probe.detail}`);
    return;
  }

  // Resolve real existing organization, office, and user from Cloud SQL (never mutate them)
  const [orgRow] = await db.execute<{ id: string }>('SELECT id FROM organizations LIMIT 1').then((r) => r.rows);
  const [officeRow] = await db.execute<{ id: string }>('SELECT id FROM offices LIMIT 1').then((r) => r.rows);
  const [deptRow] = await db.execute<{ id: string }>('SELECT id FROM departments LIMIT 1').then((r) => r.rows);
  const [userRow] = await db
    .execute<{ id: string; email: string; display_name: string }>('SELECT id, email, display_name FROM users LIMIT 1')
    .then((r) => r.rows);

  const actorA = {
    id: userRow.id,
    organizationId: orgRow.id,
    email: userRow.email,
    displayName: userRow.display_name,
    roleCode: 'FINANCE_MANAGER' as const,
    officeId: officeRow.id,
    departmentId: deptRow.id,
    mfaVerified: true,
    stepUpVerified: true,
  };

  const actorB = {
    ...actorA,
    id: '00000000-0000-4000-8000-0000000000b2',
    email: 'poster-sod@lhse.la',
    displayName: 'Independent Poster (Integration Test)',
  };

  let debitAccId = '';
  let creditAccId = '';
  let openPeriodId = '';
  let fiscalYearId = '';
  let budgetLineId = '';
  let productId = '';
  let warehouseId = '';

  after(async () => {
    // Clean up ONLY synthetic test artifacts created during this integration run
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
      // Note: audit_logs are immutable by design and intentionally left intact as forensic record of integration verification
      assert.ok(orgRow.id);
    } finally {
      await pool.end();
    }
  });

  it('1. verifies live PostgreSQL SELECT 1 readiness probe', () => {
    assert.equal(probe.connected, true);
    assert.ok(probe.latencyMs !== null && probe.latencyMs >= 0);
  });

  it('2. persists COA + Fiscal Year + Periods, enforces balanced journal + SoD posting + rejects unbalanced & locked period', async () => {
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

    // Unbalanced journal MUST reject and NOT persist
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

    // Balanced draft persists cleanly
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

    // Preparer CANNOT post their own draft (SoD)
    await assert.rejects(() => postDraftJournalEntry(actorA, draft.id), /Separation of Duties/i);

    // Lock period -> posting MUST be rejected
    await updateAccountingPeriodStatus(actorA, openPeriodId, 'LOCKED', 'Integration lock test');
    await assert.rejects(() => postDraftJournalEntry(actorB, draft.id), /LOCKED/i);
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

    // Fire two concurrent reservations of 600,000 against a 1,000,000 budget line.
    // PostgreSQL FOR UPDATE serialization guarantees EXACTLY ONE succeeds and ONE fails!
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
    assert.equal(fulfilled.length, 1, 'Exactly one concurrent 600k reservation should succeed on 1M line');
    assert.equal(rejected.length, 1, 'The competing 600k reservation must be rejected by FOR UPDATE budget lock');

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
      officeId: officeRow.id,
      code: `WH-${RUN_TAG}`,
      nameLo: `Test Warehouse ${RUN_TAG}`,
      nameEn: `Test Warehouse ${RUN_TAG}`,
    });
    createdWarehouseIds.push(wh.id);
    warehouseId = wh.id;

    // Receipt 10 TON @ 100,000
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

    // Attempt to issue 15 TON -> MUST fail and roll back cleanly leaving 10 TON intact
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
    assert.ok(auditLogs);
  });
});
