import express, { NextFunction, Response } from 'express';
import { z } from 'zod';
import { AuthRequest, requireAuth, requireStepUpMfa } from '../middleware/auth.ts';
import { requireFeatureGate } from '../lib/featureGates.ts';
import { evaluateErpAccess, evaluateReportAccess, ErpPermission } from '../phase4/erpPolicy.ts';
import { sanitizeCsvCell } from '../phase4/erpDtos.ts';
import { ErpReportCode } from '../phase4/types.ts';
import { writeAuditLog } from '../db/repository.ts';
import {
  approveJournalEntry,
  confirmPaymentDisbursement,
  createBankAccount,
  createBankReconciliation,
  createBudgetWithLines,
  createCashAdvance,
  createCashTransaction,
  createChartOfAccount,
  createCostCenter,
  createFiscalYearWithPeriods,
  createJournalEntryTransactional,
  createPaymentRequest,
  createPostingRule,
  decidePaymentRequest,
  generateErpReport,
  getFinanceDashboardData,
  getJournalEntryById,
  getOutboxReconciliationSummary,
  listBankAccounts,
  listBankReconciliations,
  listBudgetsWithLines,
  listCashAdvances,
  listCashTransactions,
  listChartOfAccounts,
  listCostCenters,
  listFiscalYearsAndPeriods,
  listJournalEntries,
  listPaymentRequests,
  listPayments,
  listPostingRules,
  postDraftJournalEntry,
  postPayrollRunToGlTransactional,
  processTransactionalOutboxBatch,
  reversePostedJournalEntry,
  reviewJournalEntry,
  reviseBudgetLine,
  submitJournalEntry,
  updateAccountingPeriodStatus,
} from '../db/erpAccountingRepository.ts';
import {
  allocateCustomerReceipt,
  allocateSupplierPayment,
  approveSupplierInvoiceException,
  convertProspectToCustomer,
  createAndPostStockCount,
  createCreditNote,
  createCustomer,
  createCustomerInvoice,
  createGoodsReceipt,
  createOpportunity,
  createProduct,
  createProspect,
  createPurchaseOrder,
  createPurchaseRequest,
  createQuotation,
  createRfq,
  createSalesActivity,
  createSalesOrder,
  createStockTransferRequest,
  createSupplier,
  createSupplierInvoiceWithThreeWayMatch,
  createWarehouse,
  decidePurchaseRequest,
  dispatchStockTransfer,
  executeInterOfficeStockTransfer,
  getCustomer360,
  listCustomerInvoices,
  listCustomers,
  listGoodsReceipts,
  listOpportunities,
  listProductsAndMaster,
  listProspects,
  listPurchaseOrders,
  listPurchaseRequests,
  listQuotations,
  listRfqs,
  listSalesActivities,
  listSalesOrders,
  listStockCounts,
  listStockMovements,
  listStockTransfers,
  listSupplierInvoices,
  listSuppliers,
  listWarehousesAndBalances,
  postStockMovementTransactional,
  receiveStockTransfer,
  updateOpportunityStage,
  updateSupplierBankDetails,
} from '../db/erpOperationsRepository.ts';

export const erpRouter = express.Router();

const uuidSchema = z.string().uuid();

function checkErpPermission(permission: ErpPermission, isConfidentialFinance = false) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const u = req.dbUser!;
    const decision = evaluateErpAccess({
      actor: {
        id: u.id,
        roleCode: u.roleCode,
        organizationId: u.organizationId,
        officeId: u.officeId,
        departmentId: u.departmentId,
        mfaVerified: u.mfaVerified,
        stepUpVerified: u.stepUpVerified,
      },
      permission,
      isConfidentialFinance,
    });
    if (!decision.allowed) {
      return res.status(403).json({
        code: decision.code,
        error: decision.reason,
        correlationId: res.getHeader('X-Correlation-Id'),
      });
    }
    return next();
  };
}

function sendErpError(res: Response, error: unknown, fallback: string) {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : 'ERP_INTERNAL_ERROR';
  const explicitStatus =
    typeof error === 'object' && error !== null && 'status' in error && typeof (error as { status?: unknown }).status === 'number'
      ? Number((error as { status?: number }).status)
      : undefined;
  const msg = error instanceof Error ? error.message : fallback;
  const correlationId = res.getHeader('X-Correlation-Id');

  if (explicitStatus && explicitStatus >= 400 && explicitStatus < 500) {
    return res.status(explicitStatus).json({ code, error: msg, correlationId });
  }
  if (code === 'NOT_FOUND' || code === 'ACCOUNT_NOT_FOUND') {
    return res.status(404).json({ code, error: msg, correlationId });
  }
  if (
    code.startsWith('DENY_') ||
    code === 'PERIOD_LOCKED' ||
    code === 'THREE_WAY_MATCH_BLOCKED' ||
    code === 'NEGATIVE_STOCK_BLOCKED' ||
    code === 'BUDGET_EXCEEDED' ||
    code === 'CONTROL_ACCOUNT_MANUAL_POSTING_BLOCKED' ||
    code === 'AUTOPOST_NOT_ALLOWED_FOR_MANUAL_JOURNAL'
  ) {
    return res.status(403).json({ code, error: msg, correlationId });
  }
  if (
    code === 'DUPLICATE_POSTING' ||
    code === 'ALREADY_REVERSED' ||
    code === 'ALREADY_CONVERTED' ||
    code === 'ALREADY_REVOKED' ||
    code === 'CONCURRENT_MODIFICATION' ||
    code === 'DUPLICATE_ALLOCATION' ||
    code === 'OVER_RECEIPT_BLOCKED' ||
    code === '23505'
  ) {
    return res.status(409).json({ code, error: msg, correlationId });
  }
  if (
    code === 'UNBALANCED_JOURNAL' ||
    code === 'INSUFFICIENT_LINES' ||
    code === 'NON_POSTING_ACCOUNT' ||
    code === 'INACTIVE_ACCOUNT' ||
    code === 'INVALID_ALLOCATION' ||
    code === 'INVALID_AMOUNT' ||
    code === 'INVALID_QUANTITY' ||
    code === 'INVALID_STATUS' ||
    code === 'REASON_REQUIRED' ||
    code === 'PAYROLL_NOT_APPROVED' ||
    code === 'INVALID_TRANSFER' ||
    code === 'INVALID_PO_LINE' ||
    code === 'PRODUCT_MISMATCH' ||
    code === 'PO_NOT_RECEIVABLE' ||
    code === 'SUPPLIER_MISMATCH' ||
    code === 'INSUFFICIENT_FUNDS' ||
    code === 'EMPTY_GRN_LINES'
  ) {
    return res.status(400).json({ code, error: msg, correlationId });
  }
  return res.status(500).json({ code: 'ERP_INTERNAL_ERROR', error: fallback, correlationId });
}

function validateId(req: AuthRequest, res: Response, next: NextFunction) {
  if (!uuidSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: 'INVALID_UUID', error: 'Invalid identifier format.' });
  }
  return next();
}

// ============================================================================
// 1. FINANCE DASHBOARD (FEATURE GATE: finance)
// ============================================================================

erpRouter.get(
  '/finance/dashboard',
  requireFeatureGate('finance'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      const data = await getFinanceDashboardData(req.dbUser!);
      return res.json(data);
    } catch (err) {
      return sendErpError(res, err, 'Failed to load financial dashboard');
    }
  },
);

// ============================================================================
// 2. ACCOUNTING FOUNDATION (FEATURE GATE: accounting)
// ============================================================================

erpRouter.get(
  '/accounting/accounts',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await listChartOfAccounts(req.dbUser!));
    } catch (err) {
      return sendErpError(res, err, 'Failed to load chart of accounts');
    }
  },
);

erpRouter.post(
  '/accounting/accounts',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.accounting.configure', true),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      accountCode: z.string().trim().min(2).max(40),
      nameLo: z.string().trim().min(2).max(220),
      nameEn: z.string().trim().min(2).max(220),
      accountType: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']),
      normalBalance: z.enum(['DEBIT', 'CREDIT']).optional(),
      parentAccountId: z.string().uuid().nullable().optional(),
      isPosting: z.boolean().optional(),
      isControlAccount: z.boolean().optional(),
      allowManualPosting: z.boolean().optional(),
      currencyCode: z.string().trim().max(10).optional(),
      description: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid account payload', details: parsed.error.flatten() });
    try {
      return res.status(201).json(await createChartOfAccount(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to create account');
    }
  },
);

erpRouter.get(
  '/accounting/periods',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await listFiscalYearsAndPeriods(req.dbUser!));
    } catch (err) {
      return sendErpError(res, err, 'Failed to load fiscal years and periods');
    }
  },
);

erpRouter.post(
  '/accounting/fiscal-years',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.period.manage', true),
  requireStepUpMfa('creating a fiscal year and accounting periods'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      yearCode: z.string().trim().min(3).max(20),
      nameLo: z.string().trim().min(2).max(140),
      nameEn: z.string().trim().min(2).max(140),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      isCurrent: z.boolean().optional(),
      generateMonthlyPeriods: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid fiscal year payload', details: parsed.error.flatten() });
    try {
      return res.status(201).json(await createFiscalYearWithPeriods(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to create fiscal year');
    }
  },
);

erpRouter.patch(
  '/accounting/periods/:id/status',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.period.manage', true),
  requireStepUpMfa('closing, locking, or reopening an accounting period'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      status: z.enum(['OPEN', 'CLOSED', 'LOCKED']),
      reason: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid period status payload' });
    try {
      return res.json(await updateAccountingPeriodStatus(req.dbUser!, req.params.id, parsed.data.status, parsed.data.reason));
    } catch (err) {
      return sendErpError(res, err, 'Failed to update accounting period status');
    }
  },
);

erpRouter.get(
  '/accounting/cost-centers',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await listCostCenters(req.dbUser!));
    } catch (err) {
      return sendErpError(res, err, 'Failed to load cost centers');
    }
  },
);

erpRouter.post(
  '/accounting/cost-centers',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.accounting.configure', true),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      code: z.string().trim().min(2).max(40),
      nameLo: z.string().trim().min(2).max(180),
      nameEn: z.string().trim().min(2).max(180),
      officeId: z.string().uuid().nullable().optional(),
      departmentId: z.string().uuid().nullable().optional(),
      projectCode: z.string().trim().max(60).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid cost center payload' });
    try {
      return res.status(201).json(await createCostCenter(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to create cost center');
    }
  },
);

erpRouter.get(
  '/accounting/journals',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await listJournalEntries(req.dbUser!, 150));
    } catch (err) {
      return sendErpError(res, err, 'Failed to load journal entries');
    }
  },
);

erpRouter.get(
  '/accounting/journals/:id',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      const entry = await getJournalEntryById(req.dbUser!, req.params.id);
      if (!entry) return res.status(404).json({ code: 'NOT_FOUND', error: 'Journal entry not found.' });
      return res.json(entry);
    } catch (err) {
      return sendErpError(res, err, 'Failed to load journal entry');
    }
  },
);

erpRouter.post(
  '/accounting/journals',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.journal.prepare', true),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      accountingPeriodId: z.string().uuid(),
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      journalType: z.string().trim().max(30).optional(),
      currencyCode: z.string().trim().max(10).optional(),
      exchangeRate: z.string().trim().optional(),
      referenceNo: z.string().trim().max(100).optional(),
      descriptionLo: z.string().trim().min(3).max(500),
      descriptionEn: z.string().trim().max(500).optional(),
      officeId: z.string().uuid().nullable().optional(),
      departmentId: z.string().uuid().nullable().optional(),
      lines: z
        .array(
          z.object({
            accountId: z.string().uuid(),
            costCenterId: z.string().uuid().nullable().optional(),
            debitOriginal: z.union([z.string(), z.number()]),
            creditOriginal: z.union([z.string(), z.number()]),
            description: z.string().trim().max(300).optional(),
          }),
        )
        .min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid journal payload', details: parsed.error.flatten() });
    try {
      return res.status(201).json(await createJournalEntryTransactional(req.dbUser!, { ...parsed.data, autoPost: false }));
    } catch (err) {
      return sendErpError(res, err, 'Failed to create journal entry');
    }
  },
);

erpRouter.post(
  '/accounting/journals/:id/submit',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.journal.prepare', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await submitJournalEntry(req.dbUser!, req.params.id));
    } catch (err) {
      return sendErpError(res, err, 'Failed to submit journal entry for review');
    }
  },
);

erpRouter.post(
  '/accounting/journals/:id/review',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.journal.review', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await reviewJournalEntry(req.dbUser!, req.params.id));
    } catch (err) {
      return sendErpError(res, err, 'Failed to review journal entry');
    }
  },
);

erpRouter.post(
  '/accounting/journals/:id/approve',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.journal.approve', true),
  requireStepUpMfa('approving a reviewed General Ledger journal entry'),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await approveJournalEntry(req.dbUser!, req.params.id));
    } catch (err) {
      return sendErpError(res, err, 'Failed to approve journal entry');
    }
  },
);

erpRouter.post(
  '/accounting/journals/:id/post',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.journal.post', true),
  requireStepUpMfa('posting a double-entry journal to the General Ledger'),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await postDraftJournalEntry(req.dbUser!, req.params.id));
    } catch (err) {
      return sendErpError(res, err, 'Failed to post journal entry');
    }
  },
);

erpRouter.post(
  '/accounting/journals/:id/reverse',
  requireFeatureGate('accounting'),
  requireAuth,
  validateId,
  checkErpPermission('erp.journal.reverse', true),
  requireStepUpMfa('reversing a posted General Ledger journal entry'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      reason: z.string().trim().min(5).max(500),
      reversalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Reversal reason (min 5 chars) is required.' });
    try {
      return res.status(201).json(await reversePostedJournalEntry(req.dbUser!, req.params.id, parsed.data.reason, parsed.data.reversalDate));
    } catch (err) {
      return sendErpError(res, err, 'Failed to reverse journal entry');
    }
  },
);

erpRouter.get(
  '/accounting/posting-rules',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await listPostingRules(req.dbUser!));
    } catch (err) {
      return sendErpError(res, err, 'Failed to load posting rules');
    }
  },
);

erpRouter.get(
  '/integration/outbox',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.finance.read', true),
  async (req: AuthRequest, res) => {
    try {
      return res.json(await getOutboxReconciliationSummary(req.dbUser!));
    } catch (err) {
      return sendErpError(res, err, 'Failed to load outbox reconciliation summary');
    }
  },
);

erpRouter.post(
  '/integration/outbox/process',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.accounting.configure', true),
  requireStepUpMfa('processing transactional integration outbox batch'),
  async (req: AuthRequest, res) => {
    const schema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid outbox batch payload' });
    try {
      return res.json(await processTransactionalOutboxBatch(req.dbUser!, undefined, parsed.data.limit ?? 25));
    } catch (err) {
      return sendErpError(res, err, 'Failed to process transactional outbox batch');
    }
  },
);

erpRouter.post(
  '/accounting/posting-rules',
  requireFeatureGate('accounting'),
  requireAuth,
  checkErpPermission('erp.accounting.configure', true),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      ruleCode: z.string().trim().min(2).max(60),
      sourceEventType: z.string().trim().min(3).max(60),
      nameLo: z.string().trim().min(2).max(200),
      nameEn: z.string().trim().min(2).max(200),
      debitAccountId: z.string().uuid().nullable().optional(),
      creditAccountId: z.string().uuid().nullable().optional(),
      mappingConfigJson: z.record(z.string(), z.unknown()).optional(),
      requireApprovalBeforePost: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid posting rule payload' });
    try {
      return res.status(201).json(await createPostingRule(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to create posting rule');
    }
  },
);

erpRouter.post(
  '/accounting/payroll-post',
  requireFeatureGate('accounting'),
  requireFeatureGate('payroll'),
  requireAuth,
  checkErpPermission('erp.payroll.post_gl', true),
  requireStepUpMfa('posting an approved payroll run to the General Ledger'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      payrollRunId: z.string().uuid(),
      accountingPeriodId: z.string().uuid(),
      accounts: z.object({
        salaryExpenseAccountId: z.string().uuid(),
        employerSsoExpenseAccountId: z.string().uuid(),
        netPayLiabilityAccountId: z.string().uuid(),
        pitPayableAccountId: z.string().uuid(),
        ssoPayableAccountId: z.string().uuid(),
        otherDeductionsPayableAccountId: z.string().uuid().optional(),
      }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payroll GL posting payload', details: parsed.error.flatten() });
    try {
      return res.status(201).json(await postPayrollRunToGlTransactional(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to post payroll run to GL');
    }
  },
);

// ============================================================================
// 3. TREASURY, BANKS, PAYMENTS, ADVANCES & BUDGETS (FEATURE GATES: finance / budget)
// ============================================================================

erpRouter.get('/finance/banks', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listBankAccounts(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load bank accounts');
  }
});

erpRouter.post('/finance/banks', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.treasury.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    accountCode: z.string().trim().min(2).max(40),
    bankName: z.string().trim().min(2).max(160),
    branchName: z.string().trim().max(160).optional(),
    accountNameLo: z.string().trim().min(2).max(200),
    accountNameEn: z.string().trim().max(200).optional(),
    accountNumberRaw: z.string().trim().min(4).max(80),
    accountCategory: z.enum(['BANK', 'CASH_BOX']).optional(),
    currencyCode: z.string().trim().max(10).optional(),
    glAccountId: z.string().uuid().nullable().optional(),
    officeId: z.string().uuid().nullable().optional(),
    openingBalance: z.string().trim().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bank account payload' });
  try {
    return res.status(201).json(await createBankAccount(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create bank account');
  }
});

erpRouter.get('/finance/cash-transactions', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listCashTransactions(req.dbUser!, 150));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load cash transactions');
  }
});

erpRouter.post('/finance/cash-transactions', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.treasury.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    transactionType: z.enum(['RECEIPT', 'PAYMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'PETTY_CASH']),
    bankAccountId: z.string().uuid(),
    counterpartyBankAccountId: z.string().uuid().nullable().optional(),
    transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    currencyCode: z.string().trim().max(10).optional(),
    exchangeRate: z.string().trim().optional(),
    amountOriginal: z.string().trim().min(1),
    counterpartyName: z.string().trim().max(200).optional(),
    counterAccountId: z.string().uuid().nullable().optional(),
    description: z.string().trim().max(500).optional(),
    referenceNo: z.string().trim().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid cash transaction payload' });
  try {
    return res.status(201).json(await createCashTransaction(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create cash transaction');
  }
});

erpRouter.get('/finance/payment-requests', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listPaymentRequests(req.dbUser!, 150));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load payment requests');
  }
});

erpRouter.post('/finance/payment-requests', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.payment.request'), async (req: AuthRequest, res) => {
  const schema = z.object({
    requestType: z.string().trim().max(30).optional(),
    payeeType: z.string().trim().max(30).optional(),
    payeeId: z.string().trim().max(80).optional(),
    payeeName: z.string().trim().min(2).max(200),
    currencyCode: z.string().trim().max(10).optional(),
    exchangeRate: z.string().trim().optional(),
    requestedAmount: z.string().trim().min(1),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    purpose: z.string().trim().min(3).max(600),
    budgetLineId: z.string().uuid().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid payment request payload' });
  try {
    return res.status(201).json(await createPaymentRequest(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to submit payment request');
  }
});

erpRouter.post(
  '/finance/payment-requests/:id/decision',
  requireFeatureGate('finance'),
  requireAuth,
  validateId,
  checkErpPermission('erp.payment.approve', true),
  requireStepUpMfa('approving or rejecting a payment request'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      decision: z.enum(['APPROVED', 'REJECTED']),
      reason: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment decision payload' });
    try {
      return res.json(await decidePaymentRequest(req.dbUser!, req.params.id, parsed.data.decision, parsed.data.reason));
    } catch (err) {
      return sendErpError(res, err, 'Failed to decide payment request');
    }
  },
);

erpRouter.get('/finance/payments', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listPayments(req.dbUser!, 150));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load confirmed payments');
  }
});

erpRouter.post(
  '/finance/payments/confirm',
  requireFeatureGate('finance'),
  requireAuth,
  checkErpPermission('erp.payment.confirm', true),
  requireStepUpMfa('confirming an approved disbursement payment'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      paymentRequestId: z.string().uuid(),
      bankAccountId: z.string().uuid(),
      paymentMethod: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE']).optional(),
      paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      bankReferenceNo: z.string().trim().min(2).max(120),
      notes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment confirmation payload' });
    try {
      return res.status(201).json(await confirmPaymentDisbursement(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to confirm payment disbursement');
    }
  },
);

erpRouter.get('/finance/advances', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listCashAdvances(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load cash advances');
  }
});

erpRouter.post('/finance/advances', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.payment.request'), async (req: AuthRequest, res) => {
  const schema = z.object({
    advanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    expectedSettlementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    amountBase: z.string().trim().min(1),
    purpose: z.string().trim().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid cash advance payload' });
  try {
    return res.status(201).json(await createCashAdvance(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to submit cash advance');
  }
});

erpRouter.get('/finance/reconciliations', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listBankReconciliations(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load bank reconciliations');
  }
});

erpRouter.post('/finance/reconciliations', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.treasury.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    bankAccountId: z.string().uuid(),
    statementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    statementClosingBalance: z.string().trim().min(1),
    matchedTransactionIds: z.array(z.string().uuid()).optional(),
    notes: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bank reconciliation payload' });
  try {
    return res.status(201).json(await createBankReconciliation(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create bank reconciliation');
  }
});

// Budgets
erpRouter.get('/budgets', requireFeatureGate('budget'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listBudgetsWithLines(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load budgets');
  }
});

erpRouter.post(
  '/budgets',
  requireFeatureGate('budget'),
  requireAuth,
  checkErpPermission('erp.budget.approve', true),
  requireStepUpMfa('creating and approving an enterprise budget'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      budgetCode: z.string().trim().min(2).max(50),
      fiscalYearId: z.string().uuid(),
      nameLo: z.string().trim().min(2).max(220),
      nameEn: z.string().trim().min(2).max(220),
      budgetScope: z.enum(['ANNUAL', 'DEPARTMENT', 'OFFICE', 'PROJECT']).optional(),
      officeId: z.string().uuid().nullable().optional(),
      departmentId: z.string().uuid().nullable().optional(),
      lines: z
        .array(
          z.object({
            accountId: z.string().uuid(),
            costCenterId: z.string().uuid().nullable().optional(),
            lineNameLo: z.string().trim().min(2).max(200),
            lineNameEn: z.string().trim().max(200).optional(),
            allocatedBase: z.string().trim().min(1),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid budget payload', details: parsed.error.flatten() });
    try {
      return res.status(201).json(await createBudgetWithLines(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to create budget');
    }
  },
);

erpRouter.post(
  '/budgets/lines/:id/revise',
  requireFeatureGate('budget'),
  requireAuth,
  validateId,
  checkErpPermission('erp.budget.override', true),
  requireStepUpMfa('revising a budget allocation line'),
  async (req: AuthRequest, res) => {
    const schema = z.object({ deltaAmountBase: z.string().trim().min(1), reason: z.string().trim().min(5).max(500) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Revision amount and reason (min 5 chars) are required.' });
    try {
      return res.status(201).json(await reviseBudgetLine(req.dbUser!, req.params.id, parsed.data.deltaAmountBase, parsed.data.reason));
    } catch (err) {
      return sendErpError(res, err, 'Failed to revise budget line');
    }
  },
);

// ============================================================================
// 4. CRM, SALES & ACCOUNTS RECEIVABLE (FEATURE GATE: crm / finance)
// ============================================================================

erpRouter.get('/crm/customers', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listCustomers(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load customers');
  }
});

erpRouter.get('/crm/customers/:id', requireFeatureGate('crm'), requireAuth, validateId, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    const data = await getCustomer360(req.dbUser!, req.params.id);
    if (!data) return res.status(404).json({ code: 'NOT_FOUND', error: 'Customer not found.' });
    return res.json(data);
  } catch (err) {
    return sendErpError(res, err, 'Failed to load Customer 360° profile');
  }
});

erpRouter.post('/crm/customers', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    customerCode: z.string().trim().min(2).max(40),
    nameLo: z.string().trim().min(2).max(220),
    nameEn: z.string().trim().max(220).optional(),
    customerType: z.string().trim().max(30).optional(),
    taxId: z.string().trim().max(60).optional(),
    phone: z.string().trim().max(60).optional(),
    email: z.string().trim().max(160).optional(),
    address: z.string().trim().max(400).optional(),
    creditLimitBase: z.string().trim().optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid customer payload' });
  try {
    return res.status(201).json(await createCustomer(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create customer');
  }
});

erpRouter.get('/crm/prospects', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listProspects(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load prospects');
  }
});

erpRouter.post('/crm/prospects', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    companyName: z.string().trim().min(2).max(220),
    contactName: z.string().trim().max(160).optional(),
    phone: z.string().trim().max(60).optional(),
    email: z.string().trim().max(160).optional(),
    source: z.string().trim().max(60).optional(),
    estimatedValueBase: z.string().trim().optional(),
    notes: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid prospect payload' });
  try {
    return res.status(201).json(await createProspect(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create prospect');
  }
});

erpRouter.post('/crm/prospects/:id/convert', requireFeatureGate('crm'), requireAuth, validateId, checkErpPermission('erp.crm.write'), async (req: AuthRequest, res) => {
  try {
    return res.status(201).json(await convertProspectToCustomer(req.dbUser!, req.params.id));
  } catch (err) {
    return sendErpError(res, err, 'Failed to convert prospect to customer');
  }
});

erpRouter.get('/crm/opportunities', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listOpportunities(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load opportunities');
  }
});

erpRouter.post('/crm/opportunities', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    customerId: z.string().uuid().nullable().optional(),
    prospectId: z.string().uuid().nullable().optional(),
    titleLo: z.string().trim().min(2).max(220),
    titleEn: z.string().trim().max(220).optional(),
    stage: z.enum(['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']).optional(),
    probabilityPercent: z.coerce.number().int().min(0).max(100).optional(),
    expectedValueBase: z.string().trim().optional(),
    expectedCloseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid opportunity payload' });
  try {
    return res.status(201).json(await createOpportunity(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create opportunity');
  }
});

erpRouter.patch('/crm/opportunities/:id/stage', requireFeatureGate('crm'), requireAuth, validateId, checkErpPermission('erp.crm.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    stage: z.enum(['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']),
    lossReason: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid opportunity stage payload' });
  try {
    return res.json(await updateOpportunityStage(req.dbUser!, req.params.id, parsed.data.stage, parsed.data.lossReason));
  } catch (err) {
    return sendErpError(res, err, 'Failed to update opportunity stage');
  }
});

erpRouter.get('/crm/activities', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listSalesActivities(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load sales activities');
  }
});

erpRouter.post('/crm/activities', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    customerId: z.string().uuid().nullable().optional(),
    opportunityId: z.string().uuid().nullable().optional(),
    activityType: z.enum(['CALL', 'MEETING', 'SITE_VISIT', 'EMAIL', 'FOLLOW_UP']).optional(),
    subject: z.string().trim().min(2).max(220),
    activityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().trim().max(500).optional(),
    nextFollowUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid activity payload' });
  try {
    return res.status(201).json(await createSalesActivity(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create sales activity');
  }
});

// Sales & AR
erpRouter.get('/sales/quotations', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listQuotations(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load quotations');
  }
});

erpRouter.post('/sales/quotations', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.sales.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    customerId: z.string().uuid(),
    opportunityId: z.string().uuid().nullable().optional(),
    quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    currencyCode: z.string().trim().max(10).optional(),
    termsNotes: z.string().trim().max(500).optional(),
    lines: z.array(z.object({ productId: z.string().uuid().nullable().optional(), description: z.string().trim().min(2), uomCode: z.string().optional(), quantity: z.string(), unitPrice: z.string(), taxRatePercent: z.string().optional() })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid quotation payload' });
  try {
    return res.status(201).json(await createQuotation(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create quotation');
  }
});

erpRouter.get('/sales/orders', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.crm.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listSalesOrders(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load sales orders');
  }
});

erpRouter.post('/sales/orders', requireFeatureGate('crm'), requireAuth, checkErpPermission('erp.sales.write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    customerId: z.string().uuid(),
    quotationId: z.string().uuid().nullable().optional(),
    orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    expectedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    currencyCode: z.string().trim().max(10).optional(),
    flyAshDispatchRef: z.string().trim().max(80).optional(),
    lines: z.array(z.object({ productId: z.string().uuid().nullable().optional(), warehouseId: z.string().uuid().nullable().optional(), description: z.string().trim().min(2), uomCode: z.string().optional(), quantity: z.string(), unitPrice: z.string(), taxRatePercent: z.string().optional() })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid sales order payload' });
  try {
    return res.status(201).json(await createSalesOrder(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create sales order');
  }
});

erpRouter.get('/sales/invoices', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listCustomerInvoices(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load customer invoices');
  }
});

erpRouter.post('/sales/invoices', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.ar.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    customerId: z.string().uuid(),
    salesOrderId: z.string().uuid().nullable().optional(),
    invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    currencyCode: z.string().trim().max(10).optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z.array(z.object({ productId: z.string().uuid().nullable().optional(), description: z.string().trim().min(2), uomCode: z.string().optional(), quantity: z.string(), unitPrice: z.string(), taxRatePercent: z.string().optional() })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid customer invoice payload' });
  try {
    return res.status(201).json(await createCustomerInvoice(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create customer invoice');
  }
});

erpRouter.post('/sales/invoices/:id/receipt', requireFeatureGate('finance'), requireAuth, validateId, checkErpPermission('erp.ar.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    allocationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    allocatedAmountBase: z.string().trim().min(1),
    referenceNo: z.string().trim().max(100).optional(),
    cashTransactionId: z.string().uuid().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid receipt allocation payload' });
  try {
    return res.status(201).json(await allocateCustomerReceipt(req.dbUser!, { invoiceId: req.params.id, ...parsed.data }));
  } catch (err) {
    return sendErpError(res, err, 'Failed to allocate customer receipt');
  }
});

erpRouter.post('/sales/invoices/:id/credit-note', requireFeatureGate('finance'), requireAuth, validateId, checkErpPermission('erp.ar.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountBase: z.string().trim().min(1),
    reason: z.string().trim().min(5).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid credit note payload' });
  try {
    return res.status(201).json(await createCreditNote(req.dbUser!, { invoiceId: req.params.id, ...parsed.data }));
  } catch (err) {
    return sendErpError(res, err, 'Failed to issue credit note');
  }
});

// ============================================================================
// 5. PROCUREMENT, SUPPLIERS & ACCOUNTS PAYABLE (FEATURE GATE: procurement)
// ============================================================================

erpRouter.get('/procurement/suppliers', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.finance.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listSuppliers(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load suppliers');
  }
});

erpRouter.post('/procurement/suppliers', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.supplier.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    supplierCode: z.string().trim().min(2).max(40),
    nameLo: z.string().trim().min(2).max(220),
    nameEn: z.string().trim().max(220).optional(),
    category: z.string().trim().max(60).optional(),
    taxId: z.string().trim().max(60).optional(),
    phone: z.string().trim().max(60).optional(),
    email: z.string().trim().max(160).optional(),
    address: z.string().trim().max(400).optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    bankName: z.string().trim().max(140).optional(),
    bankAccountRaw: z.string().trim().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid supplier payload' });
  try {
    return res.status(201).json(await createSupplier(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create supplier');
  }
});

erpRouter.patch(
  '/procurement/suppliers/:id/bank',
  requireFeatureGate('procurement'),
  requireAuth,
  validateId,
  checkErpPermission('erp.supplier.bank.edit', true),
  requireStepUpMfa('modifying confidential supplier bank account details'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      bankName: z.string().trim().min(2).max(140),
      bankAccountRaw: z.string().trim().min(4).max(80),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Valid bank name and account number are required.' });
    try {
      return res.json(await updateSupplierBankDetails(req.dbUser!, req.params.id, parsed.data.bankName, parsed.data.bankAccountRaw));
    } catch (err) {
      return sendErpError(res, err, 'Failed to update supplier bank details');
    }
  },
);

erpRouter.get('/procurement/requests', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.procurement.request'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listPurchaseRequests(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load purchase requests');
  }
});

erpRouter.post('/procurement/requests', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.procurement.request'), async (req: AuthRequest, res) => {
  const schema = z.object({
    requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    neededByDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    titleLo: z.string().trim().min(2).max(220),
    titleEn: z.string().trim().max(220).optional(),
    justification: z.string().trim().min(3).max(800),
    budgetLineId: z.string().uuid().nullable().optional(),
    lines: z.array(z.object({ productId: z.string().uuid().nullable().optional(), description: z.string().trim().min(2), uomCode: z.string().optional(), quantity: z.string(), estimatedUnitPrice: z.string() })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid purchase request payload' });
  try {
    return res.status(201).json(await createPurchaseRequest(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to submit purchase request');
  }
});

erpRouter.post('/procurement/requests/:id/decision', requireFeatureGate('procurement'), requireAuth, validateId, checkErpPermission('erp.procurement.approve'), async (req: AuthRequest, res) => {
  const schema = z.object({ decision: z.enum(['APPROVED', 'REJECTED']), reason: z.string().trim().max(500).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid PR decision payload' });
  try {
    return res.json(await decidePurchaseRequest(req.dbUser!, req.params.id, parsed.data.decision, parsed.data.reason));
  } catch (err) {
    return sendErpError(res, err, 'Failed to decide purchase request');
  }
});

erpRouter.get('/procurement/rfqs', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.finance.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listRfqs(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load RFQs');
  }
});

erpRouter.post('/procurement/rfqs', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.procurement.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    purchaseRequestId: z.string().uuid().nullable().optional(),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    closingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    titleLo: z.string().trim().min(2).max(220),
    titleEn: z.string().trim().max(220).optional(),
    invitedSupplierIds: z.array(z.string().uuid()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid RFQ payload' });
  try {
    return res.status(201).json(await createRfq(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create RFQ');
  }
});

erpRouter.get('/procurement/orders', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.finance.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listPurchaseOrders(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load purchase orders');
  }
});

erpRouter.post('/procurement/orders', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.procurement.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    supplierId: z.string().uuid(),
    purchaseRequestId: z.string().uuid().nullable().optional(),
    rfqId: z.string().uuid().nullable().optional(),
    budgetLineId: z.string().uuid().nullable().optional(),
    orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    expectedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    currencyCode: z.string().trim().max(10).optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z.array(z.object({ productId: z.string().uuid().nullable().optional(), warehouseId: z.string().uuid().nullable().optional(), description: z.string().trim().min(2), uomCode: z.string().optional(), orderedQuantity: z.string(), unitPrice: z.string(), taxRatePercent: z.string().optional() })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid purchase order payload' });
  try {
    return res.status(201).json(await createPurchaseOrder(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create purchase order');
  }
});

erpRouter.get('/procurement/receipts', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.inventory.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listGoodsReceipts(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load goods receipts');
  }
});

erpRouter.post('/procurement/receipts', requireFeatureGate('procurement'), requireAuth, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  const schema = z.object({
    purchaseOrderId: z.string().uuid(),
    warehouseId: z.string().uuid().nullable().optional(),
    receiptDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    deliveryNoteRef: z.string().trim().max(100).optional(),
    inspectionStatus: z.enum(['PENDING', 'PASSED', 'PARTIAL_REJECT', 'REJECTED']).optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z
      .array(
        z.object({
          purchaseOrderLineId: z.string().uuid().nullable().optional(),
          productId: z.string().uuid().nullable().optional(),
          acceptedQuantity: z.string(),
          rejectedQuantity: z.string().optional(),
          unitCostBase: z.string().optional(),
          batchNumber: z.string().optional(),
          rejectionReason: z.string().optional(),
        }),
      )
      .min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid goods receipt payload' });
  try {
    return res.status(201).json(await createGoodsReceipt(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create goods receipt');
  }
});

erpRouter.get('/finance/payables', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.finance.read', true), async (req: AuthRequest, res) => {
  try {
    return res.json(await listSupplierInvoices(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load supplier invoices');
  }
});

erpRouter.post('/finance/payables', requireFeatureGate('finance'), requireAuth, checkErpPermission('erp.ap.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    invoiceNumber: z.string().trim().min(2).max(60),
    supplierId: z.string().uuid(),
    purchaseOrderId: z.string().uuid().nullable().optional(),
    goodsReceiptId: z.string().uuid().nullable().optional(),
    budgetLineId: z.string().uuid().nullable().optional(),
    invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    subtotalBase: z.string().trim().min(1),
    taxBase: z.string().trim().optional(),
    invoicedQuantity: z.string().trim().optional(),
    notes: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid supplier invoice payload' });
  try {
    return res.status(201).json(await createSupplierInvoiceWithThreeWayMatch(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to register supplier invoice');
  }
});

erpRouter.post(
  '/finance/payables/:id/approve-exception',
  requireFeatureGate('finance'),
  requireAuth,
  validateId,
  checkErpPermission('erp.ap.exception_approve', true),
  requireStepUpMfa('approving an AP 3-way match variance or non-PO invoice exception'),
  async (req: AuthRequest, res) => {
    const schema = z.object({ reason: z.string().trim().min(5).max(500) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: 'REASON_REQUIRED', error: 'Exception approval reason (min 5 chars) is required.' });
    try {
      return res.json(await approveSupplierInvoiceException(req.dbUser!, req.params.id, parsed.data.reason));
    } catch (err) {
      return sendErpError(res, err, 'Failed to approve supplier invoice exception');
    }
  },
);

erpRouter.post('/finance/payables/:id/allocate', requireFeatureGate('finance'), requireAuth, validateId, checkErpPermission('erp.ap.manage', true), async (req: AuthRequest, res) => {
  const schema = z.object({
    allocationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    allocatedAmountBase: z.string().trim().min(1),
    paymentId: z.string().uuid().nullable().optional(),
    referenceNo: z.string().trim().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid payable allocation payload' });
  try {
    return res.status(201).json(await allocateSupplierPayment(req.dbUser!, { supplierInvoiceId: req.params.id, ...parsed.data }));
  } catch (err) {
    return sendErpError(res, err, 'Failed to allocate supplier payment');
  }
});

// ============================================================================
// 6. INVENTORY & WAREHOUSES (FEATURE GATE: inventory)
// ============================================================================

erpRouter.get('/inventory/products', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listProductsAndMaster(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load products');
  }
});

erpRouter.post('/inventory/products', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  const schema = z.object({
    sku: z.string().trim().min(2).max(60),
    nameLo: z.string().trim().min(2).max(220),
    nameEn: z.string().trim().min(2).max(220),
    baseUomCode: z.string().trim().max(20).optional(),
    itemType: z.string().trim().max(30).optional(),
    valuationMethod: z.enum(['WEIGHTED_AVERAGE', 'FIFO']).optional(),
    trackBatchLot: z.boolean().optional(),
    allowNegativeStock: z.boolean().optional(),
    minStockLevel: z.string().trim().optional(),
    reorderPoint: z.string().trim().optional(),
    description: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid product payload' });
  try {
    return res.status(201).json(await createProduct(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create product');
  }
});

erpRouter.get('/inventory/warehouses', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listWarehousesAndBalances(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load warehouses and balances');
  }
});

erpRouter.post('/inventory/warehouses', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  const schema = z.object({
    officeId: z.string().uuid(),
    code: z.string().trim().min(2).max(40),
    nameLo: z.string().trim().min(2).max(200),
    nameEn: z.string().trim().min(2).max(200),
    warehouseType: z.string().trim().max(30).optional(),
    address: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid warehouse payload' });
  try {
    return res.status(201).json(await createWarehouse(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to create warehouse');
  }
});

erpRouter.get('/inventory/movements', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listStockMovements(req.dbUser!, 150));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load stock movements');
  }
});

erpRouter.post('/inventory/movements', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  const schema = z.object({
    movementType: z.enum(['RECEIPT', 'ISSUE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'RETURN_IN', 'RETURN_OUT']),
    productId: z.string().uuid(),
    warehouseId: z.string().uuid(),
    movementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    quantityDelta: z.string().trim().min(1),
    inboundUnitCostBase: z.string().trim().optional(),
    reason: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid stock movement payload' });
  try {
    return res.status(201).json(await postStockMovementTransactional(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to post stock movement');
  }
});

erpRouter.get('/inventory/transfers', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listStockTransfers(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load stock transfers');
  }
});

erpRouter.post('/inventory/transfers', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  const schema = z.object({
    fromWarehouseId: z.string().uuid(),
    toWarehouseId: z.string().uuid(),
    productId: z.string().uuid(),
    quantity: z.string().trim().min(1),
    transferDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().trim().max(500).optional(),
    stageOnly: z.boolean().optional(),
    immediateComplete: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid stock transfer payload' });
  try {
    if (parsed.data.stageOnly) {
      return res.status(201).json(await createStockTransferRequest(req.dbUser!, parsed.data));
    }
    return res.status(201).json(await executeInterOfficeStockTransfer(req.dbUser!, parsed.data));
  } catch (err) {
    return sendErpError(res, err, 'Failed to execute stock transfer');
  }
});

erpRouter.post('/inventory/transfers/:id/dispatch', requireFeatureGate('inventory'), requireAuth, validateId, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  try {
    return res.json(await dispatchStockTransfer(req.dbUser!, req.params.id));
  } catch (err) {
    return sendErpError(res, err, 'Failed to dispatch stock transfer');
  }
});

erpRouter.post('/inventory/transfers/:id/receive', requireFeatureGate('inventory'), requireAuth, validateId, checkErpPermission('erp.inventory.transact'), async (req: AuthRequest, res) => {
  try {
    return res.json(await receiveStockTransfer(req.dbUser!, req.params.id));
  } catch (err) {
    return sendErpError(res, err, 'Failed to receive stock transfer');
  }
});

erpRouter.get('/inventory/counts', requireFeatureGate('inventory'), requireAuth, checkErpPermission('erp.inventory.read'), async (req: AuthRequest, res) => {
  try {
    return res.json(await listStockCounts(req.dbUser!));
  } catch (err) {
    return sendErpError(res, err, 'Failed to load stock counts');
  }
});

erpRouter.post(
  '/inventory/counts',
  requireFeatureGate('inventory'),
  requireAuth,
  checkErpPermission('erp.inventory.adjust.approve'),
  requireStepUpMfa('approving and posting an inventory stock count adjustment'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      warehouseId: z.string().uuid(),
      productId: z.string().uuid(),
      countDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      countedQuantity: z.string().trim().min(1),
      reason: z.string().trim().min(5).max(500),
      applyAdjustment: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid stock count payload' });
    try {
      return res.status(201).json(await createAndPostStockCount(req.dbUser!, parsed.data));
    } catch (err) {
      return sendErpError(res, err, 'Failed to record stock count');
    }
  },
);

// ============================================================================
// 7. ALL 19 FINANCIAL & OPERATIONAL ERP REPORTS + FORMULA-SAFE CSV EXPORT
// ============================================================================

const VALID_REPORT_CODES: ErpReportCode[] = [
  'TRIAL_BALANCE',
  'GENERAL_LEDGER',
  'JOURNAL_REGISTER',
  'BALANCE_SHEET',
  'INCOME_STATEMENT',
  'CASH_FLOW_STATEMENT',
  'CASHBOOK',
  'BANKBOOK',
  'BUDGET_VS_ACTUAL',
  'BUDGET_COMMITMENT',
  'AR_AGING',
  'AP_AGING',
  'CUSTOMER_STATEMENT',
  'SUPPLIER_STATEMENT',
  'SALES_REPORT',
  'PROCUREMENT_REPORT',
  'INVENTORY_MOVEMENT',
  'INVENTORY_VALUATION',
  'PAYROLL_POSTING_RECONCILIATION',
];

erpRouter.get(
  '/reports/:reportCode',
  requireFeatureGate('finance'),
  requireAuth,
  async (req: AuthRequest, res) => {
    const code = req.params.reportCode as ErpReportCode;
    if (!VALID_REPORT_CODES.includes(code)) {
      return res.status(400).json({ code: 'INVALID_REPORT_CODE', error: `Unknown ERP report code: ${code}` });
    }
    const isCsv = req.query.format === 'csv';
    const u = req.dbUser!;
    const reportDecision = evaluateReportAccess(
      {
        id: u.id,
        roleCode: u.roleCode,
        organizationId: u.organizationId,
        officeId: u.officeId,
        departmentId: u.departmentId,
        mfaVerified: u.mfaVerified,
        stepUpVerified: u.stepUpVerified,
      },
      code,
      isCsv,
    );
    if (!reportDecision.allowed) {
      return res.status(403).json({
        code: reportDecision.code,
        error: reportDecision.reason,
        correlationId: res.getHeader('X-Correlation-Id'),
      });
    }

    try {
      const filters = {
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        officeId: typeof req.query.officeId === 'string' ? req.query.officeId : undefined,
        departmentId: typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
        accountId: typeof req.query.accountId === 'string' ? req.query.accountId : undefined,
        customerId: typeof req.query.customerId === 'string' ? req.query.customerId : undefined,
        supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
      };
      const report = await generateErpReport(u, code, filters);

      if (isCsv) {
        const header = report.columns.map((c) => sanitizeCsvCell(c.labelEn)).join(',');
        const bodyRows = report.rows.map((r) => report.columns.map((c) => sanitizeCsvCell(r[c.key])).join(','));
        const csv = [header, ...bodyRows].join('\n');

        await writeAuditLog({
          organizationId: u.organizationId,
          officeId: u.officeId,
          departmentId: u.departmentId,
          actorUserId: u.id,
          actorEmail: u.email,
          actorRole: u.roleCode,
          module: 'ERP_REPORTS',
          action: 'REPORT_EXPORT_CSV',
          entityType: 'erp_report',
          entityId: code,
          summaryLo: `ສົ່ງອອກລາຍງານ ERP CSV (${code}) ຈຳນວນ ${report.rows.length} ແຖວ`,
          summaryEn: `Exported ERP CSV report ${code} (${report.rows.length} rows)`,
          metadataJson: { reportCode: code, rowCount: report.rows.length, filters },
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="LHSE_${code}_${new Date().toISOString().slice(0, 10)}.csv"`);
        return res.send(csv);
      }

      return res.json(report);
    } catch (err) {
      return sendErpError(res, err, 'Failed to generate ERP report');
    }
  },
);
