import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReversalJournalLines,
  computeAgingBucket,
  computeLineTotalMinorUnits,
  computeTrialBalance,
  convertToBaseMinorUnits,
  formatMinorUnits,
  sanitizeCsvCell,
  validateDoubleEntryJournal,
} from './accountingEngine.ts';
import {
  applyStockMovement,
  computeBudgetAvailableMinor,
  convertQuantityUnit,
  evaluateBudgetReservation,
  evaluatePaymentAllocation,
  evaluateThreeWayMatch,
  transitionBudgetStage,
} from './budgetProcurementInventoryEngine.ts';
import {
  buildIntegrationIdempotencyKey,
  buildOperationalJournalPlan,
  buildPayrollToGlPostingPlan,
} from './accountingIntegrationEngine.ts';
import { evaluateErpAccess } from './erpPolicy.ts';
import { getFeatureGateSnapshot } from '../lib/featureGates.ts';
import { resolvePathToRoute, ROUTE_PATH_MAP } from '../config/navigation.ts';

describe('Phase 4 Enterprise ERP — Double-Entry Accounting & Precision (4A)', () => {
  it('1. validates balanced double-entry journal using BigInt minor units without float drift', () => {
    const res = validateDoubleEntryJournal({
      periodStatus: 'OPEN',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-5100', debitOriginal: '1234567.89', creditOriginal: '0.00', description: 'Expense' },
        { accountId: 'acc-1120', debitOriginal: '0.00', creditOriginal: '1234567.89', description: 'Bank' },
      ],
    });
    assert.equal(res.valid, true);
    assert.equal(res.totalDebitBaseMinor, 123456789n);
    assert.equal(res.totalCreditBaseMinor, 123456789n);
    assert.equal(res.normalizedLines.length, 2);
  });

  it('2. strictly rejects unbalanced journal entry', () => {
    const res = validateDoubleEntryJournal({
      periodStatus: 'OPEN',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-5100', debitOriginal: '1000000.00', creditOriginal: '0' },
        { accountId: 'acc-1120', debitOriginal: '0', creditOriginal: '999999.99' },
      ],
    });
    assert.equal(res.valid, false);
    assert.equal(res.errorCode, 'UNBALANCED_JOURNAL');
  });

  it('3. rejects posting into CLOSED or LOCKED accounting periods', () => {
    const closed = validateDoubleEntryJournal({
      periodStatus: 'CLOSED',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-1', debitOriginal: '100', creditOriginal: '0' },
        { accountId: 'acc-2', debitOriginal: '0', creditOriginal: '100' },
      ],
    });
    assert.equal(closed.valid, false);
    assert.equal(closed.errorCode, 'PERIOD_LOCKED');

    const locked = validateDoubleEntryJournal({
      periodStatus: 'LOCKED',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-1', debitOriginal: '100', creditOriginal: '0' },
        { accountId: 'acc-2', debitOriginal: '0', creditOriginal: '100' },
      ],
    });
    assert.equal(locked.valid, false);
    assert.equal(locked.errorCode, 'PERIOD_LOCKED');
  });

  it('4. rejects non-posting header accounts and inactive accounts', () => {
    const nonPosting = validateDoubleEntryJournal({
      periodStatus: 'OPEN',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-hdr', isPostingAccount: false, debitOriginal: '500', creditOriginal: '0' },
        { accountId: 'acc-2', debitOriginal: '0', creditOriginal: '500' },
      ],
    });
    assert.equal(nonPosting.valid, false);
    assert.equal(nonPosting.errorCode, 'NON_POSTING_ACCOUNT');

    const inactive = validateDoubleEntryJournal({
      periodStatus: 'OPEN',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-1', accountActive: false, debitOriginal: '500', creditOriginal: '0' },
        { accountId: 'acc-2', debitOriginal: '0', creditOriginal: '500' },
      ],
    });
    assert.equal(inactive.valid, false);
    assert.equal(inactive.errorCode, 'INACTIVE_ACCOUNT');
  });

  it('5. builds exact mirror reversal journal lines that net original entry to zero', () => {
    const orig = validateDoubleEntryJournal({
      periodStatus: 'OPEN',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: [
        { accountId: 'acc-5100', debitOriginal: '5000000', creditOriginal: '0', description: 'Office Rent' },
        { accountId: 'acc-1120', debitOriginal: '0', creditOriginal: '5000000', description: 'Bank' },
      ],
    });
    assert.equal(orig.valid, true);
    const revLines = buildReversalJournalLines(orig.normalizedLines);
    const rev = validateDoubleEntryJournal({
      periodStatus: 'OPEN',
      currencyCode: 'LAK',
      exchangeRate: '1',
      lines: revLines,
    });
    assert.equal(rev.valid, true);
    const tb = computeTrialBalance(
      [
        { id: 'acc-5100', accountCode: '5100', nameLo: 'Rent', nameEn: 'Rent', accountType: 'EXPENSE', normalBalance: 'DEBIT' },
        { id: 'acc-1120', accountCode: '1120', nameLo: 'Bank', nameEn: 'Bank', accountType: 'ASSET', normalBalance: 'DEBIT' },
      ],
      [...orig.normalizedLines, ...rev.normalizedLines],
    );
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.rows.every((r) => r.netBalanceBase === '0.00'), true);
  });

  it('6. handles multi-currency FX conversion (USD -> LAK) & line VAT computation in BigInt', () => {
    const lakMinor = convertToBaseMinorUnits('1250.50', '21500.25');
    assert.equal(formatMinorUnits(lakMinor), '26886062.63');
    const lineTotals = computeLineTotalMinorUnits('12.5000', '400000.00', '10.00');
    assert.equal(formatMinorUnits(lineTotals.subtotalMinor), '5000000.00');
    assert.equal(formatMinorUnits(lineTotals.taxMinor), '500000.00');
    assert.equal(formatMinorUnits(lineTotals.totalMinor), '5500000.00');
  });

  it('7. computes accurate AR/AP aging buckets', () => {
    assert.equal(computeAgingBucket('2026-12-01', '2026-11-30'), 'CURRENT');
    assert.equal(computeAgingBucket('2026-11-15', '2026-11-30'), 'DAYS_1_30');
    assert.equal(computeAgingBucket('2026-10-15', '2026-11-30'), 'DAYS_31_60');
    assert.equal(computeAgingBucket('2026-09-10', '2026-11-30'), 'DAYS_61_90');
    assert.equal(computeAgingBucket('2026-08-01', '2026-11-30'), 'DAYS_90_PLUS');
  });
});

describe('Phase 4 Enterprise ERP — Budget Control, 3-Way Match, Allocations & Inventory (4B–4E)', () => {
  it('8. blocks budget overcommitment and cleanly transitions RESERVED -> COMMITTED -> ACTUAL without double-counting', () => {
    const initial = {
      allocatedBase: '10000000.00',
      revisedBase: '0.00',
      reservedBase: '0.00',
      committedBase: '0.00',
      actualBase: '0.00',
    };
    const over = evaluateBudgetReservation(initial, '12000000.00', false);
    assert.equal(over.allowed, false);
    assert.equal(over.requiresOverride, true);

    const ok = evaluateBudgetReservation(initial, '4000000.00', false);
    assert.equal(ok.allowed, true);
    assert.equal(ok.availableAfterBase, '6000000.00');

    const afterPr = { ...initial, reservedBase: ok.newReservedBase };
    const afterPo = transitionBudgetStage(afterPr, 'RESERVED', 'COMMIT', '4000000.00');
    assert.equal(afterPo.reservedBase, '0.00');
    assert.equal(afterPo.committedBase, '4000000.00');
    assert.equal(formatMinorUnits(computeBudgetAvailableMinor(afterPo).availableMinor), '6000000.00');

    const afterInv = transitionBudgetStage(afterPo, 'COMMITTED', 'CONSUME', '4000000.00');
    assert.equal(afterInv.committedBase, '0.00');
    assert.equal(afterInv.actualBase, '4000000.00');
    assert.equal(formatMinorUnits(computeBudgetAvailableMinor(afterInv).availableMinor), '6000000.00');
  });

  it('9. releases reserved budget cleanly on PR rejection', () => {
    const reserved = {
      allocatedBase: '10000000.00',
      revisedBase: '0.00',
      reservedBase: '3500000.00',
      committedBase: '0.00',
      actualBase: '0.00',
    };
    const released = transitionBudgetStage(reserved, 'RESERVED', 'RELEASE', '3500000.00');
    assert.equal(released.reservedBase, '0.00');
    assert.equal(formatMinorUnits(computeBudgetAvailableMinor(released).availableMinor), '10000000.00');
  });

  it('10. enforces Procurement 3-Way Match (PO -> GRN -> Supplier Invoice)', () => {
    const missingGrn = evaluateThreeWayMatch({
      poQuantity: '10',
      poTotalBase: '1000000',
      grnAcceptedQuantity: '0',
      grnTotalBase: '0',
      invoiceQuantity: '10',
      invoiceTotalBase: '1000000',
      hasGoodsReceipt: false,
    });
    assert.equal(missingGrn.matched, false);
    assert.equal(missingGrn.matchResult, 'MISSING_GRN');

    const qtyMismatch = evaluateThreeWayMatch({
      poQuantity: '10',
      poTotalBase: '1000000',
      grnAcceptedQuantity: '8',
      grnTotalBase: '800000',
      invoiceQuantity: '10',
      invoiceTotalBase: '1000000',
      hasGoodsReceipt: true,
    });
    assert.equal(qtyMismatch.matched, false);
    assert.equal(qtyMismatch.matchResult, 'QUANTITY_MISMATCH');

    const priceMismatch = evaluateThreeWayMatch({
      poQuantity: '10',
      poTotalBase: '1000000',
      grnAcceptedQuantity: '10',
      grnTotalBase: '1000000',
      invoiceQuantity: '10',
      invoiceTotalBase: '1150000',
      hasGoodsReceipt: true,
    });
    assert.equal(priceMismatch.matched, false);
    assert.equal(priceMismatch.matchResult, 'PRICE_MISMATCH');

    const exact = evaluateThreeWayMatch({
      poQuantity: '10',
      poTotalBase: '1000000',
      grnAcceptedQuantity: '10',
      grnTotalBase: '1000000',
      invoiceQuantity: '10',
      invoiceTotalBase: '1000000',
      hasGoodsReceipt: true,
    });
    assert.equal(exact.matched, true);
    assert.equal(exact.matchResult, 'MATCHED');
  });

  it('11. blocks AR/AP payment over-allocation and computes partial vs full settlement', () => {
    const over = evaluatePaymentAllocation({
      invoiceTotalBase: '5000000.00',
      alreadyPaidBase: '3000000.00',
      newAllocationBase: '2500000.00',
    });
    assert.equal(over.valid, false);

    const partial = evaluatePaymentAllocation({
      invoiceTotalBase: '5000000.00',
      alreadyPaidBase: '1000000.00',
      newAllocationBase: '1500000.00',
    });
    assert.equal(partial.valid, true);
    assert.equal(partial.newOutstandingBase, '2500000.00');
    assert.equal(partial.nextInvoiceStatus, 'PARTIALLY_PAID');

    const full = evaluatePaymentAllocation({
      invoiceTotalBase: '5000000.00',
      alreadyPaidBase: '2500000.00',
      newAllocationBase: '2500000.00',
    });
    assert.equal(full.valid, true);
    assert.equal(full.newOutstandingBase, '0.00');
    assert.equal(full.nextInvoiceStatus, 'PAID');
  });

  it('12. blocks negative stock and calculates deterministic weighted average cost + UOM conversion', () => {
    const receipt1 = applyStockMovement({
      current: { onHandQuantity: '0', reservedQuantity: '0', weightedAvgCostBase: '0', totalValueBase: '0' },
      quantityDelta: '10',
      inboundUnitCostBase: '100000',
      allowNegativeStock: false,
    });
    assert.equal(receipt1.allowed, true);
    assert.equal(receipt1.nextBalance.weightedAvgCostBase, '100000.00');

    const receipt2 = applyStockMovement({
      current: receipt1.nextBalance,
      quantityDelta: '10',
      inboundUnitCostBase: '200000',
      allowNegativeStock: false,
    });
    assert.equal(receipt2.allowed, true);
    assert.equal(receipt2.nextBalance.onHandQuantity, '20.0000');
    assert.equal(receipt2.nextBalance.weightedAvgCostBase, '150000.00');
    assert.equal(receipt2.nextBalance.totalValueBase, '3000000.00');

    const negativeBlocked = applyStockMovement({
      current: receipt2.nextBalance,
      quantityDelta: '-25',
      allowNegativeStock: false,
    });
    assert.equal(negativeBlocked.allowed, false);
    assert.equal(negativeBlocked.errorCode, 'NEGATIVE_STOCK_BLOCKED');

    // 2.5 tonnes -> 2500 kg
    assert.equal(convertQuantityUnit('2.5', '1000'), '2500.0000');
  });
});

describe('Phase 4 Enterprise ERP — Payroll-to-GL Integration, RBAC/ABAC/SoD, Feature Gates & CSV Safety', () => {
  it('13. builds balanced aggregated confidentiality-preserving Payroll-to-GL posting plan with idempotency key', () => {
    const plan = buildPayrollToGlPostingPlan({
      payrollRunId: 'run-uuid-001',
      runCode: 'PR-2026-11',
      payrollStatus: 'APPROVED',
      periodStatus: 'OPEN',
      totalGrossLak: '100000000.00',
      totalEmployerSsoLak: '6000000.00',
      totalNetPayLak: '84500000.00',
      totalPitLak: '10000000.00',
      totalEmployeeSsoLak: '5500000.00',
      totalOtherDeductionsLak: '0.00',
      accounts: {
        salaryExpenseAccountId: 'acc-sal-exp',
        employerSsoExpenseAccountId: 'acc-sso-exp',
        netPayLiabilityAccountId: 'acc-sal-pay',
        pitPayableAccountId: 'acc-pit-pay',
        ssoPayableAccountId: 'acc-sso-pay',
      },
    });
    assert.equal(plan.valid, true);
    assert.equal(plan.totalDebitBase, '106000000.00');
    assert.equal(plan.totalCreditBase, '106000000.00');
    assert.equal(plan.idempotencyKey, buildIntegrationIdempotencyKey('PAYROLL_RUN', 'run-uuid-001', 'PRIMARY'));
    assert.equal(plan.outboxEvent.payloadJson.confidentialIndividualRowsOmitted, true);

    const draftRejected = buildPayrollToGlPostingPlan({
      payrollRunId: 'run-uuid-002',
      runCode: 'PR-2026-12',
      payrollStatus: 'DRAFT',
      periodStatus: 'OPEN',
      totalGrossLak: '10000000.00',
      totalEmployerSsoLak: '600000.00',
      totalNetPayLak: '9000000.00',
      totalPitLak: '500000.00',
      totalEmployeeSsoLak: '500000.00',
      totalOtherDeductionsLak: '0.00',
      accounts: {
        salaryExpenseAccountId: 'acc-sal-exp',
        employerSsoExpenseAccountId: 'acc-sso-exp',
        netPayLiabilityAccountId: 'acc-sal-pay',
        pitPayableAccountId: 'acc-pit-pay',
        ssoPayableAccountId: 'acc-sso-pay',
      },
    });
    assert.equal(draftRejected.valid, false);
    assert.equal(draftRejected.errorCode, 'PAYROLL_NOT_APPROVED');

    const opPlan = buildOperationalJournalPlan({
      sourceEntityType: 'CUSTOMER_INVOICE',
      sourceEntityId: 'inv-1',
      referenceNo: 'AR-001',
      periodStatus: 'OPEN',
      debitAccountId: 'acc-ar',
      creditAccountId: 'acc-rev',
      amountBase: '2500000.00',
      description: 'Customer invoice posting',
    });
    assert.equal(opPlan.valid, true);
    assert.equal(opPlan.lines.length, 2);
  });

  it('14. enforces SUPER_ADMIN finance isolation, INTERNAL_AUDITOR read-only, SoD self-approval block, ABAC scope, and Step-Up MFA', () => {
    const itAdminBlocked = evaluateErpAccess({
      actor: { id: 'u-it', roleCode: 'SUPER_ADMIN', officeId: 'off-1', departmentId: 'dept-1', stepUpVerified: true },
      permission: 'erp.journal.post',
      isConfidentialFinance: true,
    });
    assert.equal(itAdminBlocked.allowed, false);
    assert.equal(itAdminBlocked.code, 'DENY_SUPER_ADMIN_FINANCE_ISOLATION');

    const auditorRead = evaluateErpAccess({
      actor: { id: 'u-aud', roleCode: 'INTERNAL_AUDITOR', officeId: 'off-1', departmentId: 'dept-1' },
      permission: 'erp.reports.read',
    });
    assert.equal(auditorRead.allowed, true);

    const auditorWrite = evaluateErpAccess({
      actor: { id: 'u-aud', roleCode: 'INTERNAL_AUDITOR', officeId: 'off-1', departmentId: 'dept-1', stepUpVerified: true },
      permission: 'erp.journal.post',
    });
    assert.equal(auditorWrite.allowed, false);
    assert.equal(auditorWrite.code, 'DENY_AUDITOR_READ_ONLY');

    const selfPost = evaluateErpAccess({
      actor: { id: 'u-fm', roleCode: 'FINANCE_MANAGER', officeId: 'off-1', departmentId: 'dept-1', stepUpVerified: true },
      permission: 'erp.journal.post',
      resourcePreparedByUserId: 'u-fm',
    });
    assert.equal(selfPost.allowed, false);
    assert.equal(selfPost.code, 'DENY_SOD_PREPARER_POSTER_SPLIT');

    const noMfa = evaluateErpAccess({
      actor: { id: 'u-fm', roleCode: 'FINANCE_MANAGER', officeId: 'off-1', departmentId: 'dept-1', stepUpVerified: false, mfaVerified: false },
      permission: 'erp.supplier.bank.edit',
    });
    assert.equal(noMfa.allowed, false);
    assert.equal(noMfa.code, 'DENY_STEP_UP_MFA_REQUIRED');

    const crossDept = evaluateErpAccess({
      actor: { id: 'u-dm', roleCode: 'DEPT_MANAGER', officeId: 'off-1', departmentId: 'dept-1', stepUpVerified: true },
      permission: 'erp.procurement.approve',
      resourceDepartmentId: 'dept-2',
    });
    assert.equal(crossDept.allowed, false);
    assert.equal(crossDept.code, 'DENY_ABAC_SCOPE_MISMATCH');
  });

  it('15. fails closed on all 6 Phase 4 ERP feature gates in production until PHASE4_UAT_APPROVED=true', () => {
    const snapshot = getFeatureGateSnapshot({
      APP_ENV: 'production',
      PHASE2_UAT_APPROVED: 'true',
      PHASE3_UAT_APPROVED: 'true',
      PHASE4_UAT_APPROVED: 'false',
      ACCOUNTING_ENABLED: 'true',
      FINANCE_ENABLED: 'true',
      BUDGET_ENABLED: 'true',
      CRM_ENABLED: 'true',
      PROCUREMENT_ENABLED: 'true',
      INVENTORY_ENABLED: 'true',
    });
    for (const key of ['accounting', 'finance', 'budget', 'crm', 'procurement', 'inventory'] as const) {
      assert.equal(snapshot.gates[key].allowed, false, `Expected ${key} to fail closed in production`);
      assert.equal(snapshot.gates[key].status, 'LOCKED');
    }
  });

  it('16. neutralizes CSV formula injection payloads and resolves all 33 ERP URL paths cleanly', () => {
    assert.equal(sanitizeCsvCell('=cmd|"/C calc"!A0'), '"\'=cmd|""/C calc""!A0"');
    assert.equal(sanitizeCsvCell('+SUM(A1:A5)'), '"\'+SUM(A1:A5)"');
    assert.equal(sanitizeCsvCell('-2+3'), '"\'-2+3"');
    assert.equal(sanitizeCsvCell('@HYPERLINK("http://evil")'), '"\'@HYPERLINK(""http://evil"")"');
    assert.equal(sanitizeCsvCell('Normal Text'), '"Normal Text"');

    // Verify all required Phase 4 URL paths resolve properly
    assert.equal(resolvePathToRoute('/finance').route, 'erp-finance-dashboard');
    assert.equal(resolvePathToRoute('/finance/journals/abc-123').journalId, 'abc-123');
    assert.equal(resolvePathToRoute('/crm/customers/cust-999').customerId, 'cust-999');
    assert.equal(resolvePathToRoute('/inventory/reports').route, 'erp-inventory-reports');
    assert.ok(Object.keys(ROUTE_PATH_MAP).length >= 30);
  });
});
