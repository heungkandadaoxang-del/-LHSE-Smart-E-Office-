import 'dotenv/config';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, pool, probeDatabaseConnectivity } from '../db/index.ts';
import {
  accountingPeriods,
  auditLogs,
  bankAccounts,
  budgetLines,
  budgetReservations,
  budgets,
  cashTransactions,
  chartOfAccounts,
  customers,
  departments,
  fiscalYears,
  goodsReceiptLines,
  goodsReceipts,
  invoiceLines,
  invoices,
  journalEntries,
  journalLines,
  offices,
  organizations,
  payableAllocations,
  products,
  purchaseOrderLines,
  purchaseOrders,
  purchaseRequestLines,
  purchaseRequests,
  receiptAllocations,
  releaseApprovals,
  stockBalances,
  stockMovements,
  stockTransfers,
  supplierInvoices,
  suppliers,
  transactionalOutbox,
  users,
  warehouses,
} from '../db/schema.ts';
import {
  approveJournalEntry,
  createBankAccount,
  createBudgetWithLines,
  createCashTransaction,
  createChartOfAccount,
  createFiscalYearWithPeriods,
  createJournalEntryTransactional,
  createReleaseApproval,
  enqueueTransactionalOutbox,
  evaluateProductionReleaseApprovals,
  generateErpReport,
  getJournalEntryById,
  listJournalEntries,
  postDraftJournalEntry,
  processTransactionalOutboxBatch,
  reversePostedJournalEntry,
  reviewJournalEntry,
  revokeReleaseApproval,
  submitJournalEntry,
  updateAccountingPeriodStatus,
} from '../db/erpAccountingRepository.ts';
import {
  allocateCustomerReceipt,
  allocateSupplierPayment,
  approveSupplierInvoiceException,
  createCustomer,
  createCustomerInvoice,
  createGoodsReceipt,
  createProduct,
  createPurchaseOrder,
  createPurchaseRequest,
  createStockTransferRequest,
  createSupplier,
  createSupplierInvoiceWithThreeWayMatch,
  createWarehouse,
  decidePurchaseRequest,
  dispatchStockTransfer,
  getCustomer360,
  listSuppliers,
  postStockMovementTransactional,
  receiveStockTransfer,
} from '../db/erpOperationsRepository.ts';
import { verifyAuditChainInDb, writeAuditLog } from '../db/repository.ts';
import { assertIntegrationTestEnvironmentAllowed } from './integrationTestGuard.ts';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Live Isolated-Org PostgreSQL Financial Integrity & Concurrency Suite.
 *
 * Tests all V4.1 database invariants against real PostgreSQL transactions using strictly isolated
 * synthetic sandbox organizations (`LHSE-TEST-SANDBOX` & `LHSE-TEST-SANDBOX-B`), never touching
 * real LHSE enterprise master or operational data.
 */

const TAG = `V41${Date.now().toString().slice(-6)}`;

async function ensureSandboxOrg(orgCode: string, officeCode: string, deptCode: string) {
  let [org] = await db.select().from(organizations).where(eq(organizations.code, orgCode)).limit(1);
  if (!org) {
    [org] = await db
      .insert(organizations)
      .values({
        code: orgCode,
        nameLo: `Sandbox ${orgCode}`,
        nameEn: `Sandbox ${orgCode}`,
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
        nameLo: `Office ${officeCode}`,
        nameEn: `Office ${officeCode}`,
        provinceLo: 'Sandbox',
        provinceEn: 'Sandbox',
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
        nameLo: `Dept ${deptCode}`,
        nameEn: `Dept ${deptCode}`,
        status: 'TEST_SANDBOX',
      })
      .returning();
  }

  return { org, office: off, department: dept };
}

async function ensureSandboxUser<R extends 'FINANCE_MANAGER' | 'EXECUTIVE_MD' | 'DEPT_MANAGER' | 'FLY_ASH_SUPERVISOR'>(params: {
  uid: string;
  organizationId: string;
  officeId: string;
  departmentId: string;
  email: string;
  roleCode: R;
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

describe('V4.1 Financial Integrity, Concurrency & Transactional Audit Suite (Live Isolated Cloud SQL)', async () => {
  const envGuard = assertIntegrationTestEnvironmentAllowed();
  const requireDb = process.env.LHSE_REQUIRE_INTEGRATION_DB === 'true';

  if (!envGuard.allowed) {
    if (requireDb) throw new Error(`V4.1 DB suite blocked: ${envGuard.reason}`);
    console.warn(`[v41:db] Skipped: ${envGuard.reason}`);
    return;
  }

  const probe = await probeDatabaseConnectivity();
  if (!probe.connected) {
    if (requireDb) throw new Error(`V4.1 DB suite requires DB: ${probe.detail}`);
    console.warn(`[v41:db] Skipped (DB unreachable): ${probe.detail}`);
    return;
  }

  const sbxA = await ensureSandboxOrg('LHSE-TEST-SANDBOX', 'SBX-OFF-1', 'SBX-DEPT-1');
  const sbxAOff2 = await ensureSandboxOrg('LHSE-TEST-SANDBOX', 'SBX-OFF-2', 'SBX-DEPT-2');
  const sbxB = await ensureSandboxOrg('LHSE-TEST-SANDBOX-B', 'SBX-B-OFF-1', 'SBX-B-DEPT-1');

  const preparer = await ensureSandboxUser({
    uid: 'sbx-v41-preparer',
    organizationId: sbxA.org.id,
    officeId: sbxA.office.id,
    departmentId: sbxA.department.id,
    email: 'v41.preparer@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });
  const reviewer = await ensureSandboxUser({
    uid: 'sbx-v41-reviewer',
    organizationId: sbxA.org.id,
    officeId: sbxA.office.id,
    departmentId: sbxA.department.id,
    email: 'v41.reviewer@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });
  const approver = await ensureSandboxUser({
    uid: 'sbx-v41-approver',
    organizationId: sbxA.org.id,
    officeId: sbxA.office.id,
    departmentId: sbxA.department.id,
    email: 'v41.approver@test.invalid',
    roleCode: 'EXECUTIVE_MD',
  });
  const poster = await ensureSandboxUser({
    uid: 'sbx-v41-poster',
    organizationId: sbxA.org.id,
    officeId: sbxA.office.id,
    departmentId: sbxA.department.id,
    email: 'v41.poster@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });
  const deptMgr = await ensureSandboxUser({
    uid: 'sbx-v41-deptmgr',
    organizationId: sbxA.org.id,
    officeId: sbxA.office.id,
    departmentId: sbxA.department.id,
    email: 'v41.deptmgr@test.invalid',
    roleCode: 'DEPT_MANAGER',
  });
  const off2Supervisor = await ensureSandboxUser({
    uid: 'sbx-v41-off2',
    organizationId: sbxA.org.id,
    officeId: sbxAOff2.office.id,
    departmentId: sbxAOff2.department.id,
    email: 'v41.off2@test.invalid',
    roleCode: 'FLY_ASH_SUPERVISOR',
  });
  const orgBActor = await ensureSandboxUser({
    uid: 'sbx-v41-orgb',
    organizationId: sbxB.org.id,
    officeId: sbxB.office.id,
    departmentId: sbxB.department.id,
    email: 'v41.orgb@test.invalid',
    roleCode: 'FINANCE_MANAGER',
  });

  // Shared sandbox master fixtures created during suite
  let assetAccId = '';
  let revAccId = '';
  let expAccId = '';
  let ctrlAccId = '';
  let fyId = '';
  let period1Id = '';
  let period2Id = '';
  let wh1Id = '';
  let wh2Id = '';
  let prodId = '';
  let supplierId = '';
  let otherSupplierId = '';
  let customerId = '';
  let bankId = '';

  after(async () => {
    // Clean up ONLY synthetic sandbox org ERP rows (never touch real LHSE org or immutable audit_logs)
    const orgIds = [sbxA.org.id, sbxB.org.id];
    try {
      await db.delete(payableAllocations).where(inArray(payableAllocations.organizationId, orgIds));
      await db.delete(supplierInvoices).where(inArray(supplierInvoices.organizationId, orgIds));
      await db.delete(goodsReceiptLines).where(inArray(goodsReceiptLines.organizationId, orgIds));
      await db.delete(goodsReceipts).where(inArray(goodsReceipts.organizationId, orgIds));
      await db.delete(purchaseOrderLines).where(inArray(purchaseOrderLines.organizationId, orgIds));
      await db.delete(purchaseOrders).where(inArray(purchaseOrders.organizationId, orgIds));
      await db.delete(purchaseRequestLines).where(inArray(purchaseRequestLines.organizationId, orgIds));
      await db.delete(purchaseRequests).where(inArray(purchaseRequests.organizationId, orgIds));
      await db.delete(receiptAllocations).where(inArray(receiptAllocations.organizationId, orgIds));
      await db.delete(invoiceLines).where(inArray(invoiceLines.organizationId, orgIds));
      await db.delete(invoices).where(inArray(invoices.organizationId, orgIds));
      await db.delete(customers).where(inArray(customers.organizationId, orgIds));
      await db.delete(suppliers).where(inArray(suppliers.organizationId, orgIds));
      await db.delete(cashTransactions).where(inArray(cashTransactions.organizationId, orgIds));
      await db.delete(bankAccounts).where(inArray(bankAccounts.organizationId, orgIds));
      await db.delete(stockTransfers).where(inArray(stockTransfers.organizationId, orgIds));
      await db.delete(stockMovements).where(inArray(stockMovements.organizationId, orgIds));
      await db.delete(stockBalances).where(inArray(stockBalances.organizationId, orgIds));
      await db.delete(products).where(inArray(products.organizationId, orgIds));
      await db.delete(warehouses).where(inArray(warehouses.organizationId, orgIds));
      await db.delete(budgetReservations).where(inArray(budgetReservations.organizationId, orgIds));
      await db.delete(budgetLines).where(inArray(budgetLines.organizationId, orgIds));
      await db.delete(budgets).where(inArray(budgets.organizationId, orgIds));
      await db.delete(journalLines).where(inArray(journalLines.organizationId, orgIds));
      await db.delete(journalEntries).where(inArray(journalEntries.organizationId, orgIds));
      await db.delete(accountingPeriods).where(inArray(accountingPeriods.organizationId, orgIds));
      await db.delete(fiscalYears).where(inArray(fiscalYears.organizationId, orgIds));
      await db.delete(chartOfAccounts).where(inArray(chartOfAccounts.organizationId, orgIds));
      await db.delete(transactionalOutbox).where(inArray(transactionalOutbox.organizationId, orgIds));
      await db.delete(releaseApprovals).where(inArray(releaseApprovals.organizationId, orgIds));
    } finally {
      await pool.end();
    }
  });

  it('1. bootstraps isolated COA (including control account), fiscal periods, warehouses, product, bank, customer & suppliers', async () => {
    const assetAcc = await createChartOfAccount(preparer, {
      accountCode: `${TAG}-1110`,
      nameLo: 'Sandbox Cash',
      nameEn: 'Sandbox Cash',
      accountType: 'ASSET',
      normalBalance: 'DEBIT',
    });
    const revAcc = await createChartOfAccount(preparer, {
      accountCode: `${TAG}-4100`,
      nameLo: 'Sandbox Revenue',
      nameEn: 'Sandbox Revenue',
      accountType: 'REVENUE',
      normalBalance: 'CREDIT',
    });
    const expAcc = await createChartOfAccount(preparer, {
      accountCode: `${TAG}-5100`,
      nameLo: 'Sandbox Expense',
      nameEn: 'Sandbox Expense',
      accountType: 'EXPENSE',
      normalBalance: 'DEBIT',
    });
    const ctrlAcc = await createChartOfAccount(preparer, {
      accountCode: `${TAG}-1200`,
      nameLo: 'AR Control Account',
      nameEn: 'AR Control Account',
      accountType: 'ASSET',
      normalBalance: 'DEBIT',
      isControlAccount: true,
      allowManualPosting: false,
    });
    assetAccId = assetAcc.id;
    revAccId = revAcc.id;
    expAccId = expAcc.id;
    ctrlAccId = ctrlAcc.id;

    const fyRes = await createFiscalYearWithPeriods(preparer, {
      yearCode: `FY${TAG}`,
      nameLo: `Sandbox FY ${TAG}`,
      nameEn: `Sandbox FY ${TAG}`,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      isCurrent: true,
      generateMonthlyPeriods: true,
    });
    fyId = fyRes.fiscalYear.id;
    period1Id = fyRes.periods[0].id;
    period2Id = fyRes.periods[1].id;

    const wh1 = await createWarehouse(preparer, { officeId: sbxA.office.id, code: `WH1-${TAG}`, nameLo: 'WH1', nameEn: 'WH1' });
    const wh2 = await createWarehouse(preparer, { officeId: sbxAOff2.office.id, code: `WH2-${TAG}`, nameLo: 'WH2', nameEn: 'WH2' });
    wh1Id = wh1.id;
    wh2Id = wh2.id;

    const prod = await createProduct(preparer, { sku: `SKU-${TAG}`, nameLo: 'Fly Ash', nameEn: 'Fly Ash', baseUomCode: 'TON', allowNegativeStock: false });
    prodId = prod.id;

    const sup1 = await createSupplier(preparer, { supplierCode: `SUP1-${TAG}`, nameLo: 'Sup 1', nameEn: 'Sup 1', bankName: 'BCEL', bankAccountRaw: '010123456789' });
    const sup2 = await createSupplier(preparer, { supplierCode: `SUP2-${TAG}`, nameLo: 'Sup 2', nameEn: 'Sup 2' });
    supplierId = sup1.id;
    otherSupplierId = sup2.id;

    const cust = await createCustomer(preparer, { customerCode: `CUST-${TAG}`, nameLo: 'Cust 1', nameEn: 'Cust 1', creditLimitBase: '50000000' });
    customerId = cust.id;

    const bk = await createBankAccount(preparer, {
      accountCode: `BK-${TAG}`,
      bankName: 'BCEL',
      accountNameLo: 'Main Bank',
      accountNameEn: 'Main Bank',
      accountNumberRaw: '01099887766',
      openingBalance: '10000000.00',
    });
    bankId = bk.id;

    assert.ok(assetAccId && period1Id && wh1Id && prodId && supplierId && customerId && bankId);
  });

  it('2. blocks manual posting to control accounts and blocks manual autoPost bypass', async () => {
    await assert.rejects(
      () =>
        createJournalEntryTransactional(preparer, {
          accountingPeriodId: period1Id,
          entryDate: '2026-01-10',
          journalType: 'MANUAL',
          descriptionLo: 'Control account direct post attempt',
          lines: [
            { accountId: ctrlAccId, debitOriginal: '100000', creditOriginal: '0' },
            { accountId: assetAccId, debitOriginal: '0', creditOriginal: '100000' },
          ],
        }),
      (err: unknown) => (err as { code?: string }).code === 'CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED',
    );

    await assert.rejects(
      () =>
        createJournalEntryTransactional(preparer, {
          accountingPeriodId: period1Id,
          entryDate: '2026-01-10',
          journalType: 'MANUAL',
          autoPost: true,
          descriptionLo: 'Manual autoPost bypass attempt',
          lines: [
            { accountId: expAccId, debitOriginal: '100000', creditOriginal: '0' },
            { accountId: assetAccId, debitOriginal: '0', creditOriginal: '100000' },
          ],
        }),
      (err: unknown) => (err as { code?: string }).code === 'AUTOPOST_NOT_ALLOWED_FOR_MANUAL_JOURNAL',
    );
  });

  it('3. enforces multi-step journal workflow (DRAFT -> SUBMITTED -> REVIEWED -> APPROVED -> POSTED) and SoD', async () => {
    const jv = await createJournalEntryTransactional(preparer, {
      accountingPeriodId: period1Id,
      entryDate: '2026-01-12',
      descriptionLo: 'Revenue entry for P1',
      lines: [
        { accountId: assetAccId, debitOriginal: '5000000.00', creditOriginal: '0' },
        { accountId: revAccId, debitOriginal: '0', creditOriginal: '5000000.00' },
      ],
    });
    assert.equal(jv.status, 'DRAFT');

    // Cannot post directly from DRAFT
    await assert.rejects(() => postDraftJournalEntry(poster, jv.id), /INVALID_STATUS|must be APPROVED/i);

    const submitted = await submitJournalEntry(preparer, jv.id);
    assert.equal(submitted.status, 'SUBMITTED');

    // Self-review blocked by SoD
    await assert.rejects(() => reviewJournalEntry(preparer, jv.id), /Separation of Duties/i);

    const reviewed = await reviewJournalEntry(reviewer, jv.id);
    assert.equal(reviewed.status, 'REVIEWED');

    // Preparer or reviewer self-approve blocked by SoD
    await assert.rejects(() => approveJournalEntry(preparer, jv.id), /Separation of Duties/i);

    const approved = await approveJournalEntry(approver, jv.id);
    assert.equal(approved.status, 'APPROVED');

    // Concurrent posting race: 2 independent posters compete -> EXACTLY 1 succeeds, 1 fails
    const postRace = await Promise.allSettled([
      postDraftJournalEntry(poster, jv.id),
      postDraftJournalEntry(reviewer, jv.id),
    ]);
    assert.equal(postRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(postRace.filter((r) => r.status === 'rejected').length, 1);

    // Concurrent reversal race: 2 reversals compete -> EXACTLY 1 succeeds, 1 fails
    const revRace = await Promise.allSettled([
      reversePostedJournalEntry(poster, jv.id, 'Reversal race test A', '2026-01-13'),
      reversePostedJournalEntry(reviewer, jv.id, 'Reversal race test B', '2026-01-13'),
    ]);
    assert.equal(revRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(revRace.filter((r) => r.status === 'rejected').length, 1);
  });

  it('4. enforces period-lock vs journal-posting race atomicity via deterministic lock ordering', async () => {
    const jv = await createJournalEntryTransactional(preparer, {
      accountingPeriodId: period2Id,
      entryDate: '2026-02-05',
      descriptionLo: 'Period lock race journal',
      lines: [
        { accountId: expAccId, debitOriginal: '1000000.00', creditOriginal: '0' },
        { accountId: assetAccId, debitOriginal: '0', creditOriginal: '1000000.00' },
      ],
    });
    await submitJournalEntry(preparer, jv.id);
    await reviewJournalEntry(reviewer, jv.id);
    await approveJournalEntry(approver, jv.id);

    const [postRes, lockRes] = await Promise.allSettled([
      postDraftJournalEntry(poster, jv.id),
      updateAccountingPeriodStatus(approver, period2Id, 'LOCKED', 'Concurrent close'),
    ]);

    assert.equal(lockRes.status, 'fulfilled');
    // Reopen period2 so later reports can inspect cleanly; verify DB state is strictly consistent
    const [persistedJv] = await db.select().from(journalEntries).where(eq(journalEntries.id, jv.id));
    if (postRes.status === 'fulfilled') {
      assert.equal(persistedJv.status, 'POSTED');
    } else {
      assert.equal(persistedJv.status, 'APPROVED');
    }
    await updateAccountingPeriodStatus(approver, period2Id, 'OPEN', 'Reopen for reporting check');
  });

  it('5. computes accurate Opening/Period/Closing Trial Balance and reconciled Balance Sheet with unclosed net income', async () => {
    // Post one P1 revenue (3,000,000) and one P2 expense (1,000,000) so Opening/Period/Closing & Net Income are non-zero
    const jvRev = await createJournalEntryTransactional(preparer, {
      accountingPeriodId: period1Id,
      entryDate: '2026-01-20',
      descriptionLo: 'Sales Revenue P1',
      lines: [
        { accountId: assetAccId, debitOriginal: '3000000.00', creditOriginal: '0' },
        { accountId: revAccId, debitOriginal: '0', creditOriginal: '3000000.00' },
      ],
    });
    await submitJournalEntry(preparer, jvRev.id);
    await reviewJournalEntry(reviewer, jvRev.id);
    await approveJournalEntry(approver, jvRev.id);
    await postDraftJournalEntry(poster, jvRev.id);

    const jvExp = await createJournalEntryTransactional(preparer, {
      accountingPeriodId: period2Id,
      entryDate: '2026-02-10',
      descriptionLo: 'Operating Expense P2',
      lines: [
        { accountId: expAccId, debitOriginal: '1000000.00', creditOriginal: '0' },
        { accountId: assetAccId, debitOriginal: '0', creditOriginal: '1000000.00' },
      ],
    });
    await submitJournalEntry(preparer, jvExp.id);
    await reviewJournalEntry(reviewer, jvExp.id);
    await approveJournalEntry(approver, jvExp.id);
    await postDraftJournalEntry(poster, jvExp.id);

    const tb = await generateErpReport(preparer, 'TRIAL_BALANCE', { startDate: '2026-02-01', endDate: '2026-02-28' });
    assert.equal(tb.totals?.balanced, 'YES');
    assert.equal(tb.totals?.openingDebitBase, tb.totals?.openingCreditBase);
    assert.equal(tb.totals?.closingDebitBase, tb.totals?.closingCreditBase);

    const bs = await generateErpReport(preparer, 'BALANCE_SHEET', { endDate: '2026-02-28' });
    assert.equal(bs.totals?.balanceSheetBalanced, 'YES');
    assert.ok(Number(bs.totals?.unclosedNetIncomeBase ?? 0) > 0, 'Balance sheet must include current-period unclosed net income');

    const cf = await generateErpReport(preparer, 'CASH_FLOW_STATEMENT', { startDate: '2026-01-01', endDate: '2026-02-28' });
    assert.match(cf.titleEn, /Direct Cash & Bank Movement Summary/i);
  });

  it('6. enforces atomic GRN rollback on invalid line, partial delivery, over-receipt block & authoritative PO unit price', async () => {
    const po = await createPurchaseOrder(preparer, {
      supplierId,
      orderDate: '2026-02-01',
      lines: [
        {
          productId: prodId,
          warehouseId: wh1Id,
          description: 'Fly Ash Bulk',
          uomCode: 'TON',
          orderedQuantity: '10',
          unitPrice: '500000.00',
        },
      ],
    });
    const poLineId = po.lines[0].id;

    // Atomic rollback test: 1 valid line + 1 invalid PO line -> ZERO GRN rows, ZERO stock change, ZERO orphan audit log
    const auditBefore = await db.select({ c: sql<number>`count(*)::int` }).from(auditLogs).where(eq(auditLogs.organizationId, sbxA.org.id));
    await assert.rejects(
      () =>
        createGoodsReceipt(preparer, {
          purchaseOrderId: po.id,
          warehouseId: wh1Id,
          receiptDate: '2026-02-02',
          lines: [
            { purchaseOrderLineId: poLineId, productId: prodId, acceptedQuantity: '4', unitCostBase: '9999999' },
            { purchaseOrderLineId: crypto.randomUUID(), productId: prodId, acceptedQuantity: '1', unitCostBase: '500000' },
          ],
        }),
      (err: unknown) => (err as { code?: string }).code === 'INVALID_PO_LINE',
    );
    const grnsAfterFail = await db.select().from(goodsReceipts).where(eq(goodsReceipts.purchaseOrderId, po.id));
    assert.equal(grnsAfterFail.length, 0, 'Rolled-back GRN must leave zero orphan goods_receipts');
    const balAfterFail = await db.select().from(stockBalances).where(and(eq(stockBalances.productId, prodId), eq(stockBalances.warehouseId, wh1Id)));
    assert.equal(balAfterFail.length, 0, 'Rolled-back GRN must leave zero stock balance mutations');
    const auditAfterFail = await db.select({ c: sql<number>`count(*)::int` }).from(auditLogs).where(eq(auditLogs.organizationId, sbxA.org.id));
    assert.equal(auditAfterFail[0].c, auditBefore[0].c, 'Rolled-back GRN must leave zero orphan audit logs');

    // Partial delivery #1: 4 of 10 TON with spoofed client unitCostBase=9999999 -> server MUST enforce PO price 500000.00
    const grn1 = await createGoodsReceipt(preparer, {
      purchaseOrderId: po.id,
      warehouseId: wh1Id,
      receiptDate: '2026-02-03',
      lines: [{ purchaseOrderLineId: poLineId, productId: prodId, acceptedQuantity: '4', unitCostBase: '9999999' }],
    });
    assert.equal(grn1.purchaseOrderReceivingStatus, 'PARTIAL');
    const [bal1] = await db.select().from(stockBalances).where(and(eq(stockBalances.productId, prodId), eq(stockBalances.warehouseId, wh1Id)));
    assert.equal(Number(bal1.onHandQuantity), 4);
    assert.equal(Number(bal1.weightedAvgCostBase), 500000, 'Server must ignore spoofed client unitCostBase and use authoritative PO unitPrice');

    // Over-receipt attempt: 7 TON when only 6 remaining -> OVER_RECEIPT_BLOCKED
    await assert.rejects(
      () =>
        createGoodsReceipt(preparer, {
          purchaseOrderId: po.id,
          warehouseId: wh1Id,
          receiptDate: '2026-02-04',
          lines: [{ purchaseOrderLineId: poLineId, productId: prodId, acceptedQuantity: '7' }],
        }),
      (err: unknown) => (err as { code?: string }).code === 'OVER_RECEIPT_BLOCKED',
    );

    // Partial delivery #2: remaining 6 TON -> PO becomes RECEIVED
    const grn2 = await createGoodsReceipt(preparer, {
      purchaseOrderId: po.id,
      warehouseId: wh1Id,
      receiptDate: '2026-02-05',
      lines: [{ purchaseOrderLineId: poLineId, productId: prodId, acceptedQuantity: '6' }],
    });
    assert.equal(grn2.purchaseOrderReceivingStatus, 'RECEIVED');
    const [bal2] = await db.select().from(stockBalances).where(and(eq(stockBalances.productId, prodId), eq(stockBalances.warehouseId, wh1Id)));
    assert.equal(Number(bal2.onHandQuantity), 10);
  });

  it('7. enforces AP cumulative 3-way match, supplier mismatch block, non-PO PENDING default, exception approval & concurrent AP allocation race', async () => {
    const po = await createPurchaseOrder(preparer, {
      supplierId,
      orderDate: '2026-02-06',
      lines: [{ productId: prodId, warehouseId: wh1Id, description: 'Cement Bags', orderedQuantity: '5', unitPrice: '200000.00' }],
    });
    const grn = await createGoodsReceipt(preparer, {
      purchaseOrderId: po.id,
      warehouseId: wh1Id,
      receiptDate: '2026-02-07',
      lines: [{ purchaseOrderLineId: po.lines[0].id, productId: prodId, acceptedQuantity: '5' }],
    });

    // Wrong supplier against PO MUST reject
    await assert.rejects(
      () =>
        createSupplierInvoiceWithThreeWayMatch(preparer, {
          invoiceNumber: `AP-WRONGSUP-${TAG}`,
          supplierId: otherSupplierId,
          purchaseOrderId: po.id,
          goodsReceiptId: grn.id,
          invoiceDate: '2026-02-08',
          dueDate: '2026-03-08',
          subtotalBase: '1000000.00',
          invoicedQuantity: '5',
        }),
      (err: unknown) => (err as { code?: string }).code === 'SUPPLIER_MISMATCH',
    );

    // Non-PO invoice MUST default to PENDING/DRAFT (never silent MATCHED) and block payment until exception-approved
    const nonPoInv = await createSupplierInvoiceWithThreeWayMatch(preparer, {
      invoiceNumber: `AP-NONPO-${TAG}`,
      supplierId,
      invoiceDate: '2026-02-08',
      dueDate: '2026-03-08',
      subtotalBase: '250000.00',
    });
    assert.equal(nonPoInv.threeWayMatchStatus, 'PENDING');
    assert.equal(nonPoInv.status, 'DRAFT');
    await assert.rejects(
      () =>
        allocateSupplierPayment(preparer, {
          supplierInvoiceId: nonPoInv.id,
          allocationDate: '2026-02-09',
          allocatedAmountBase: '250000.00',
        }),
      (err: unknown) => (err as { code?: string }).code === 'THREE_WAY_MATCH_BLOCKED',
    );

    // Independent approver approves exception -> now payable!
    await assert.rejects(() => approveSupplierInvoiceException(preparer, nonPoInv.id, 'Self approve must fail'), /Separation of Duties/i);
    const excApproved = await approveSupplierInvoiceException(approver, nonPoInv.id, 'Approved utility bill without PO');
    assert.equal(excApproved.threeWayMatchStatus, 'EXCEPTION_APPROVED');

    // Split cumulative billing against PO: first 600k matches, second 600k (total 1.2M > 1.0M PO) triggers MISMATCH!
    const inv1 = await createSupplierInvoiceWithThreeWayMatch(preparer, {
      invoiceNumber: `AP-P1-${TAG}`,
      supplierId,
      purchaseOrderId: po.id,
      goodsReceiptId: grn.id,
      invoiceDate: '2026-02-08',
      dueDate: '2026-03-08',
      subtotalBase: '600000.00',
      invoicedQuantity: '3',
    });
    assert.equal(inv1.threeWayMatchStatus, 'MATCHED');

    const inv2 = await createSupplierInvoiceWithThreeWayMatch(preparer, {
      invoiceNumber: `AP-P2-${TAG}`,
      supplierId,
      purchaseOrderId: po.id,
      goodsReceiptId: grn.id,
      invoiceDate: '2026-02-09',
      dueDate: '2026-03-09',
      subtotalBase: '600000.00',
      invoicedQuantity: '3',
    });
    assert.equal(inv2.threeWayMatchStatus, 'MISMATCH');

    // Concurrent AP payment allocation race on inv1 (600k): 2x 400k -> 1 succeeds, 1 fails
    const apRace = await Promise.allSettled([
      allocateSupplierPayment(preparer, { supplierInvoiceId: inv1.id, allocationDate: '2026-02-10', allocatedAmountBase: '400000.00' }),
      allocateSupplierPayment(reviewer, { supplierInvoiceId: inv1.id, allocationDate: '2026-02-10', allocatedAmountBase: '400000.00' }),
    ]);
    assert.equal(apRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(apRace.filter((r) => r.status === 'rejected').length, 1);
  });

  it('8. enforces concurrent AR receipt allocation race and duplicate cashTransactionId protection', async () => {
    const arInv = await createCustomerInvoice(preparer, {
      customerId,
      invoiceDate: '2026-02-10',
      dueDate: '2026-03-10',
      lines: [{ description: 'Fly Ash Delivery', quantity: '2', unitPrice: '500000.00' }],
    });
    const cashTx = await createCashTransaction(preparer, {
      transactionType: 'RECEIPT',
      bankAccountId: bankId,
      transactionDate: '2026-02-11',
      amountOriginal: '600000.00',
      counterpartyName: 'Cust 1',
    });

    // Concurrent race: 2x 600k against 1,000,000 invoice -> 1 succeeds, 1 fails
    const arRace = await Promise.allSettled([
      allocateCustomerReceipt(preparer, { invoiceId: arInv.id, allocationDate: '2026-02-11', allocatedAmountBase: '600000.00', cashTransactionId: cashTx.id }),
      allocateCustomerReceipt(reviewer, { invoiceId: arInv.id, allocationDate: '2026-02-11', allocatedAmountBase: '600000.00' }),
    ]);
    assert.equal(arRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(arRace.filter((r) => r.status === 'rejected').length, 1);

    // Duplicate cashTransactionId allocation on remaining balance MUST fail
    await assert.rejects(
      () =>
        allocateCustomerReceipt(preparer, {
          invoiceId: arInv.id,
          allocationDate: '2026-02-12',
          allocatedAmountBase: '100000.00',
          cashTransactionId: cashTx.id,
        }),
      /DUPLICATE_ALLOCATION|already allocated|23505/i,
    );
  });

  it('9. enforces concurrent stock deduction race and staged inter-office transfer (REQUESTED -> IN_TRANSIT -> CLOSED)', async () => {
    // Current stock at wh1Id is 15 TON (10 from test 6 + 5 from test 7)
    // Concurrent deduction of 10 TON x 2 -> EXACTLY 1 succeeds, 1 fails (never negative)
    const stockRace = await Promise.allSettled([
      postStockMovementTransactional(preparer, {
        movementType: 'ISSUE',
        productId: prodId,
        warehouseId: wh1Id,
        movementDate: '2026-02-12',
        quantityDelta: '10',
        reason: 'Race issue A',
      }),
      postStockMovementTransactional(reviewer, {
        movementType: 'ISSUE',
        productId: prodId,
        warehouseId: wh1Id,
        movementDate: '2026-02-12',
        quantityDelta: '10',
        reason: 'Race issue B',
      }),
    ]);
    assert.equal(stockRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(stockRace.filter((r) => r.status === 'rejected').length, 1);

    // Remaining at wh1Id is 5 TON. Stage transfer of 3 TON to wh2Id:
    const trReq = await createStockTransferRequest(preparer, {
      fromWarehouseId: wh1Id,
      toWarehouseId: wh2Id,
      productId: prodId,
      quantity: '3',
      transferDate: '2026-02-13',
    });
    assert.equal(trReq.status, 'REQUESTED');

    // Dispatch -> deducts wh1Id to 2 TON, wh2Id is STILL 0 (stock never in both warehouses at once)
    const dispatched = await dispatchStockTransfer(preparer, trReq.id);
    assert.equal(dispatched.status, 'IN_TRANSIT');
    const [bFromMid] = await db.select().from(stockBalances).where(and(eq(stockBalances.productId, prodId), eq(stockBalances.warehouseId, wh1Id)));
    const bToMid = await db.select().from(stockBalances).where(and(eq(stockBalances.productId, prodId), eq(stockBalances.warehouseId, wh2Id)));
    assert.equal(Number(bFromMid.onHandQuantity), 2);
    assert.equal(bToMid.length, 0);

    // Receive -> credits wh2Id to 3 TON and closes transfer
    const received = await receiveStockTransfer(reviewer, trReq.id);
    assert.equal(received.status, 'CLOSED');
    const [bToEnd] = await db.select().from(stockBalances).where(and(eq(stockBalances.productId, prodId), eq(stockBalances.warehouseId, wh2Id)));
    assert.equal(Number(bToEnd.onHandQuantity), 3);
  });

  it('10. enforces atomic PR budget reservation -> PO commit -> PR rejection budget release', async () => {
    const bud = await createBudgetWithLines(approver, {
      budgetCode: `BUD-V41-${TAG}`,
      fiscalYearId: fyId,
      nameLo: 'Procurement Budget',
      nameEn: 'Procurement Budget',
      lines: [{ accountId: expAccId, lineNameLo: 'Capex', allocatedBase: '1000000.00' }],
    });
    const lineId = bud.lines![0].id;

    // PR 1 reserves 400k atomically
    const pr1 = await createPurchaseRequest(preparer, {
      requestDate: '2026-02-14',
      titleLo: 'PR 1',
      justification: 'Needed for plant',
      budgetLineId: lineId,
      lines: [{ description: 'Item A', quantity: '1', estimatedUnitPrice: '400000.00' }],
    });
    let [bl] = await db.select().from(budgetLines).where(eq(budgetLines.id, lineId));
    assert.equal(Number(bl.reservedBase), 400000);

    // Approve PR1 and issue PO -> transitions reservation to COMMITTED
    await decidePurchaseRequest(approver, pr1.id, 'APPROVED', 'Approved');
    await createPurchaseOrder(preparer, {
      supplierId,
      purchaseRequestId: pr1.id,
      budgetLineId: lineId,
      orderDate: '2026-02-15',
      lines: [{ description: 'Item A', orderedQuantity: '1', unitPrice: '400000.00' }],
    });
    [bl] = await db.select().from(budgetLines).where(eq(budgetLines.id, lineId));
    assert.equal(Number(bl.committedBase), 400000);

    // PR 2 reserves 300k, then REJECTED -> releases 300k atomically back to available
    const pr2 = await createPurchaseRequest(preparer, {
      requestDate: '2026-02-15',
      titleLo: 'PR 2',
      justification: 'Optional item',
      budgetLineId: lineId,
      lines: [{ description: 'Item B', quantity: '1', estimatedUnitPrice: '300000.00' }],
    });
    [bl] = await db.select().from(budgetLines).where(eq(budgetLines.id, lineId));
    assert.equal(Number(bl.reservedBase), 300000);

    await decidePurchaseRequest(approver, pr2.id, 'REJECTED', 'Deferred');
    [bl] = await db.select().from(budgetLines).where(eq(budgetLines.id, lineId));
    assert.equal(Number(bl.reservedBase), 0);
  });

  it('11. proves transactional audit rollback leaves zero orphan audit_logs and unbroken SHA-256 hash chain', async () => {
    const markerId = `rollback-probe-${TAG}`;
    await assert.rejects(
      () =>
        db.transaction(async (tx) => {
          await writeAuditLog(
            {
              organizationId: sbxA.org.id,
              officeId: sbxA.office.id,
              departmentId: sbxA.department.id,
              actorUserId: preparer.id,
              actorEmail: preparer.email,
              actorRole: preparer.roleCode,
              module: 'ERP_TEST',
              action: 'ROLLBACK_PROBE',
              entityType: 'test',
              entityId: markerId,
              summaryLo: 'Should roll back',
              summaryEn: 'Should roll back',
            },
            tx,
          );
          throw new Error('INTENTIONAL_TX_ROLLBACK');
        }),
      /INTENTIONAL_TX_ROLLBACK/,
    );

    const orphans = await db.select().from(auditLogs).where(eq(auditLogs.entityId, markerId));
    assert.equal(orphans.length, 0, 'Rolled-back transaction MUST leave zero orphan audit_logs');

    const chain = await verifyAuditChainInDb();
    assert.equal(chain.valid, true, `Audit hash chain broken: ${JSON.stringify(chain.brokenIds)}`);
  });

  it('12. enforces transactional outbox idempotency, bounded retries, and DEAD_LETTER escalation', async () => {
    const idemKey = `outbox-dlq-${TAG}`;
    const first = await db.transaction((tx) =>
      enqueueTransactionalOutbox(tx, {
        organizationId: sbxA.org.id,
        topic: 'UNSUPPORTED_TEST_EVENT',
        idempotencyKey: idemKey,
        payloadJson: { forceFail: true },
        actorUserId: preparer.id,
        maxAttempts: 2,
      }),
    );
    assert.ok(first, 'First outbox enqueue should insert row');

    // Duplicate idempotencyKey MUST be ignored (returns null)
    const dup = await db.transaction((tx) =>
      enqueueTransactionalOutbox(tx, {
        organizationId: sbxA.org.id,
        topic: 'UNSUPPORTED_TEST_EVENT',
        idempotencyKey: idemKey,
        payloadJson: { forceFail: true },
        actorUserId: preparer.id,
        maxAttempts: 2,
      }),
    );
    assert.equal(dup, null, 'Duplicate outbox idempotencyKey must be ignored');

    const failingHandler = async () => {
      throw new Error('Simulated downstream dispatch failure');
    };

    // Attempt 1 -> RETRY
    await processTransactionalOutboxBatch(preparer, failingHandler, 20);
    // Make eligible immediately for attempt 2 -> DEAD_LETTER
    await db
      .update(transactionalOutbox)
      .set({ nextRetryAt: new Date(Date.now() - 1000) })
      .where(eq(transactionalOutbox.idempotencyKey, idemKey));
    await processTransactionalOutboxBatch(preparer, failingHandler, 20);

    const [row] = await db.select().from(transactionalOutbox).where(eq(transactionalOutbox.idempotencyKey, idemKey));
    assert.equal(row.status, 'DEAD_LETTER');
  });

  it('13. enforces DB-backed release approval evaluation and revocation invalidation', async () => {
    const testVer = `4.1.0-test-${TAG}`;
    const r2 = await createReleaseApproval(approver, { phaseCode: 'PHASE2_UAT', appVersion: testVer, environment: 'production', approvalType: 'OWNER_SIGN_OFF', notes: 'P2 approved' });
    const r3 = await createReleaseApproval(approver, { phaseCode: 'PHASE3_UAT', appVersion: testVer, environment: 'production', approvalType: 'OWNER_SIGN_OFF', notes: 'P3 approved' });
    const r4 = await createReleaseApproval(approver, { phaseCode: 'PHASE4_UAT', appVersion: testVer, environment: 'production', approvalType: 'OWNER_SIGN_OFF', notes: 'P4 approved' });

    const beforeRevoke = await evaluateProductionReleaseApprovals(sbxA.org.id, testVer);
    assert.equal(beforeRevoke.phase2Approved, true);
    assert.equal(beforeRevoke.phase3Approved, true);
    assert.equal(beforeRevoke.phase4Approved, true);

    await revokeReleaseApproval(approver, r4.id, 'Revoked after regression check');
    const afterRevoke = await evaluateProductionReleaseApprovals(sbxA.org.id, testVer);
    assert.equal(afterRevoke.phase4Approved, false, 'Revoked release approval MUST immediately invalidate DB evidence');
    assert.ok(r2.id && r3.id);
  });

  it('14. enforces live DB cross-org & cross-office IDOR isolation and supplier/customer DTO redaction', async () => {
    // Org B cannot read Org A's journals or customer 360
    const orgBJournals = await listJournalEntries(orgBActor, 50);
    assert.equal(orgBJournals.length, 0);

    const orgAJournals = await listJournalEntries(preparer, 50);
    assert.ok(orgAJournals.length > 0);
    const crossOrgDetail = await getJournalEntryById(orgBActor, orgAJournals[0].id);
    assert.equal(crossOrgDetail, null, 'Cross-org getJournalEntryById must return null');

    const crossOrgCustomer = await getCustomer360(orgBActor, customerId);
    assert.equal(crossOrgCustomer, null, 'Cross-org getCustomer360 must return null');

    // Supervisor in Office 2 cannot see Office 1 journals
    const off2Journals = await listJournalEntries(off2Supervisor, 50);
    assert.equal(off2Journals.length, 0, 'Office 2 scoped actor must not see Office 1 journals');

    // DEPT_MANAGER reading suppliers MUST NOT receive bankName/bankAccountMasked/bankAccountEncrypted
    const deptSuppliers = (await listSuppliers(deptMgr)) as Array<Record<string, unknown>>;
    assert.ok(deptSuppliers.length > 0);
    for (const s of deptSuppliers) {
      assert.equal(s.bankAccountEncrypted, undefined);
      assert.equal(s.bankName, undefined);
      assert.equal(s.bankAccountMasked, undefined);
      assert.equal(s.bankDetailsRedacted, true);
    }
  });
});
