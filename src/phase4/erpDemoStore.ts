import {
  AccountingPeriodRecord,
  BankAccountRecord,
  BudgetRecord,
  CashAdvanceRecord,
  CashTransactionRecord,
  ChartOfAccountRecord,
  CostCenterRecord,
  CustomerInvoiceRecord,
  CustomerRecord,
  ErpReportCode,
  ErpReportResponse,
  FinanceDashboardPayload,
  FiscalYearRecord,
  GoodsReceiptRecord,
  JournalEntryRecord,
  PaymentRecord,
  PaymentRequestRecord,
  PostingRuleRecord,
  ProductRecord,
  ProspectRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  QuotationRecord,
  RfqRecord,
  SalesActivityRecord,
  SalesOpportunityRecord,
  SalesOrderRecord,
  StockBalanceRecord,
  StockCountRecord,
  StockMovementRecord,
  StockTransferRecord,
  SupplierInvoiceRecord,
  SupplierRecord,
  WarehouseRecord,
} from './types';
import { ReleaseApprovalSummaryView } from '../phase3/types';

/**
 * Isolated in-memory Demo Preview store for Phase 4 ERP.
 * NEVER touches Cloud SQL. Starts clean with minimal structural scaffolding
 * so Demo Preview users can inspect UI workflows without fabricated balances.
 */
class ErpDemoStore {
  private accounts: ChartOfAccountRecord[] = [
    {
      id: 'demo-acc-1110',
      organizationId: 'demo-org',
      officeId: null,
      departmentId: null,
      accountCode: '1110',
      nameLo: 'ເງິນສົດໃນຄັງ (Demo)',
      nameEn: 'Cash on Hand (Demo)',
      accountType: 'ASSET',
      normalBalance: 'DEBIT',
      parentAccountId: null,
      isPosting: true,
      isControlAccount: false,
      allowManualPosting: true,
      currencyCode: 'LAK',
      description: 'Isolated demo preview account',
      status: 'ACTIVE',
      version: 1,
    },
    {
      id: 'demo-acc-1120',
      organizationId: 'demo-org',
      officeId: null,
      departmentId: null,
      accountCode: '1120',
      nameLo: 'ເງິນຝາກທະນາຄານ (Demo)',
      nameEn: 'Cash at Bank (Demo)',
      accountType: 'ASSET',
      normalBalance: 'DEBIT',
      parentAccountId: null,
      isPosting: true,
      isControlAccount: true,
      allowManualPosting: true,
      currencyCode: 'LAK',
      description: 'Isolated demo preview account',
      status: 'ACTIVE',
      version: 1,
    },
    {
      id: 'demo-acc-4100',
      organizationId: 'demo-org',
      officeId: null,
      departmentId: null,
      accountCode: '4100',
      nameLo: 'ລາຍຮັບທຸລະກິດ (Demo)',
      nameEn: 'Operating Revenue (Demo)',
      accountType: 'REVENUE',
      normalBalance: 'CREDIT',
      parentAccountId: null,
      isPosting: true,
      isControlAccount: false,
      allowManualPosting: true,
      currencyCode: 'LAK',
      description: 'Isolated demo preview account',
      status: 'ACTIVE',
      version: 1,
    },
    {
      id: 'demo-acc-5100',
      organizationId: 'demo-org',
      officeId: null,
      departmentId: null,
      accountCode: '5100',
      nameLo: 'ລາຍຈ່າຍບໍລິຫານ ແລະ ເງິນເດືອນ (Demo)',
      nameEn: 'Operating & Payroll Expense (Demo)',
      accountType: 'EXPENSE',
      normalBalance: 'DEBIT',
      parentAccountId: null,
      isPosting: true,
      isControlAccount: false,
      allowManualPosting: true,
      currencyCode: 'LAK',
      description: 'Isolated demo preview account',
      status: 'ACTIVE',
      version: 1,
    },
  ];

  private fiscalYears: FiscalYearRecord[] = [
    {
      id: 'demo-fy-2026',
      yearCode: 'FY2026',
      nameLo: 'ສົກປີງົບປະມານ 2026 (Demo)',
      nameEn: 'Fiscal Year 2026 (Demo)',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      isCurrent: true,
      status: 'OPEN',
    },
  ];

  private periods: AccountingPeriodRecord[] = [
    {
      id: 'demo-p-2026-11',
      fiscalYearId: 'demo-fy-2026',
      periodCode: '2026-11',
      periodNumber: 11,
      nameLo: 'ງວດ 11/2026',
      nameEn: 'Period 11 / 2026',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      closedAt: null,
      reopenReason: '',
      status: 'OPEN',
    },
  ];

  private costCenters: CostCenterRecord[] = [];
  private journals: JournalEntryRecord[] = [];
  private postingRules: PostingRuleRecord[] = [];
  private banks: BankAccountRecord[] = [];
  private cashTransactions: CashTransactionRecord[] = [];
  private paymentRequests: PaymentRequestRecord[] = [];
  private payments: PaymentRecord[] = [];
  private advances: CashAdvanceRecord[] = [];
  private reconciliations: Array<Record<string, unknown>> = [];
  private budgets: BudgetRecord[] = [];
  private customers: CustomerRecord[] = [];
  private prospects: ProspectRecord[] = [];
  private opportunities: SalesOpportunityRecord[] = [];
  private activities: SalesActivityRecord[] = [];
  private quotations: QuotationRecord[] = [];
  private salesOrders: SalesOrderRecord[] = [];
  private customerInvoices: CustomerInvoiceRecord[] = [];
  private suppliers: SupplierRecord[] = [];
  private purchaseRequests: PurchaseRequestRecord[] = [];
  private rfqs: RfqRecord[] = [];
  private purchaseOrders: PurchaseOrderRecord[] = [];
  private goodsReceipts: GoodsReceiptRecord[] = [];
  private supplierInvoices: SupplierInvoiceRecord[] = [];
  private products: ProductRecord[] = [];
  private warehouses: WarehouseRecord[] = [];
  private stockBalances: StockBalanceRecord[] = [];
  private stockMovements: StockMovementRecord[] = [];
  private stockTransfers: StockTransferRecord[] = [];
  private stockCounts: StockCountRecord[] = [];
  private releaseApprovals: ReleaseApprovalSummaryView[] = [];

  private nextId(prefix: string) {
    return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  }

  getFinanceDashboard(): FinanceDashboardPayload {
    const accountTypeById = new Map(this.accounts.map((a) => [a.id, a.accountType]));
    const cashAndBankTotal = this.banks.reduce((sum, b) => sum + Number(b.currentBalance || 0), 0);
    const arOutstanding = this.customerInvoices.reduce((sum, inv) => sum + Number(inv.outstandingBase || 0), 0);
    const apOutstanding = this.supplierInvoices.reduce((sum, inv) => sum + Number(inv.outstandingBase || 0), 0);

    let revenueYtd = 0;
    let expenseYtd = 0;
    const monthlyMap = new Map<string, { revenue: number; expense: number }>();

    for (const je of this.journals) {
      if (je.status !== 'POSTED') continue;
      const monthKey = (je.entryDate || '').slice(0, 7) || '2026-11';
      const bucket = monthlyMap.get(monthKey) ?? { revenue: 0, expense: 0 };
      for (const line of je.lines ?? []) {
        const type = accountTypeById.get(line.accountId);
        const debit = Number(line.debitBase || 0);
        const credit = Number(line.creditBase || 0);
        if (type === 'REVENUE') {
          const netRev = credit - debit;
          revenueYtd += netRev;
          bucket.revenue += netRev;
        } else if (type === 'EXPENSE') {
          const netExp = debit - credit;
          expenseYtd += netExp;
          bucket.expense += netExp;
        }
      }
      monthlyMap.set(monthKey, bucket);
    }

    const budgetAllocated = this.budgets.reduce((sum, b) => sum + Number(b.totalBudgetBase || 0), 0);
    const budgetReserved = this.budgets.reduce(
      (sum, b) => sum + (b.lines ?? []).reduce((s, l) => s + Number(l.reservedBase || 0), 0),
      0,
    );
    const budgetCommitted = this.budgets.reduce(
      (sum, b) => sum + (b.lines ?? []).reduce((s, l) => s + Number(l.committedBase || 0), 0),
      0,
    );
    const budgetActual = this.budgets.reduce(
      (sum, b) => sum + (b.lines ?? []).reduce((s, l) => s + Number(l.actualBase || 0), 0),
      0,
    );
    const budgetRemaining = Math.max(0, budgetAllocated - budgetReserved - budgetCommitted - budgetActual);

    const monthlyRevenueVsExpense = [...monthlyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({
        month,
        revenueBase: v.revenue.toFixed(2),
        expenseBase: v.expense.toFixed(2),
      }));

    const departmentSpendSummary = this.budgets.map((b) => {
      const actual = (b.lines ?? []).reduce((s, l) => s + Number(l.actualBase || 0), 0);
      return {
        departmentId: b.departmentId ?? b.id,
        code: b.budgetCode,
        nameLo: b.nameLo,
        nameEn: b.nameEn,
        budgetBase: Number(b.totalBudgetBase || 0).toFixed(2),
        actualBase: actual.toFixed(2),
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      currencyCode: 'LAK',
      cashAndBankTotalBase: cashAndBankTotal.toFixed(2),
      arOutstandingBase: arOutstanding.toFixed(2),
      apOutstandingBase: apOutstanding.toFixed(2),
      revenueYtdBase: revenueYtd.toFixed(2),
      expenseYtdBase: expenseYtd.toFixed(2),
      netResultYtdBase: (revenueYtd - expenseYtd).toFixed(2),
      budgetAllocatedBase: budgetAllocated.toFixed(2),
      budgetReservedBase: budgetReserved.toFixed(2),
      budgetCommittedBase: budgetCommitted.toFixed(2),
      budgetActualBase: budgetActual.toFixed(2),
      budgetRemainingBase: budgetRemaining.toFixed(2),
      pendingPaymentRequestsCount: this.paymentRequests.filter((r) => r.status === 'PENDING_APPROVAL').length,
      pendingPurchaseRequestsCount: this.purchaseRequests.filter((r) => r.status === 'SUBMITTED').length,
      pendingJournalsCount: this.journals.filter((j) => j.status === 'DRAFT').length,
      unpostedPayrollRunsCount: 0,
      lowStockItemsCount: this.stockBalances.filter((s) => s.belowReorderPoint).length,
      monthlyRevenueVsExpense,
      departmentSpendSummary,
      officeSummary: [],
      upcomingPayables: [],
      viewerRole: 'FINANCE_OFFICER',
    };
  }

  listReleaseApprovals() {
    return [...this.releaseApprovals];
  }

  createReleaseApproval(data: {
    phaseCode: string;
    appVersion: string;
    environment: string;
    approvalType?: string;
    notes: string;
    evidenceHash?: string;
  }): ReleaseApprovalSummaryView {
    const rec: ReleaseApprovalSummaryView = {
      id: this.nextId('rel'),
      phaseCode: data.phaseCode,
      appVersion: data.appVersion,
      environment: data.environment,
      approvalType: data.approvalType ?? 'OWNER_SIGN_OFF',
      approvedByEmail: 'demo-preview@lhse.la',
      approvedAt: new Date().toISOString(),
      notes: data.notes,
      status: 'APPROVED',
    };
    this.releaseApprovals.unshift(rec);
    return rec;
  }

  listAccounts() { return [...this.accounts]; }
  createAccount(data: Partial<ChartOfAccountRecord>): ChartOfAccountRecord {
    const rec: ChartOfAccountRecord = {
      id: this.nextId('acc'),
      organizationId: 'demo-org',
      officeId: null,
      departmentId: null,
      accountCode: data.accountCode ?? '9999',
      nameLo: data.nameLo ?? 'ບັນຊີໃໝ່',
      nameEn: data.nameEn ?? 'New Account',
      accountType: data.accountType ?? 'EXPENSE',
      normalBalance: data.normalBalance ?? 'DEBIT',
      parentAccountId: data.parentAccountId ?? null,
      isPosting: data.isPosting ?? true,
      isControlAccount: data.isControlAccount ?? false,
      allowManualPosting: data.allowManualPosting ?? true,
      currencyCode: data.currencyCode ?? 'LAK',
      description: data.description ?? '',
      status: 'ACTIVE',
      version: 1,
    };
    this.accounts.push(rec);
    return rec;
  }

  listPeriods() { return { fiscalYears: [...this.fiscalYears], periods: [...this.periods] }; }
  createFiscalYear(data: { yearCode: string; nameLo: string; nameEn: string; startDate: string; endDate: string; isCurrent?: boolean }) {
    const fy: FiscalYearRecord = { id: this.nextId('fy'), ...data, isCurrent: Boolean(data.isCurrent), status: 'OPEN' };
    this.fiscalYears.unshift(fy);
    return { fiscalYear: fy, periods: [] };
  }
  updatePeriodStatus(id: string, status: AccountingPeriodRecord['status'], reason?: string) {
    const found = this.periods.find((p) => p.id === id);
    if (!found) throw new Error('Period not found');
    found.status = status;
    if (reason) found.reopenReason = reason;
    return { ...found };
  }

  listCostCenters() { return [...this.costCenters]; }
  createCostCenter(data: { code: string; nameLo: string; nameEn: string; projectCode?: string }): CostCenterRecord {
    const rec: CostCenterRecord = { id: this.nextId('cc'), code: data.code, nameLo: data.nameLo, nameEn: data.nameEn, officeId: null, departmentId: null, projectCode: data.projectCode ?? '', status: 'ACTIVE' };
    this.costCenters.push(rec);
    return rec;
  }

  listJournals() { return [...this.journals]; }
  getJournalById(id: string) {
    const found = this.journals.find((j) => j.id === id);
    if (!found) throw new Error('Journal entry not found');
    return found;
  }
  createJournal(data: { accountingPeriodId: string; entryDate: string; descriptionLo: string; descriptionEn?: string; currencyCode?: string; referenceNo?: string; lines: Array<{ accountId: string; debitOriginal: string | number; creditOriginal: string | number; description?: string }> }): JournalEntryRecord {
    const totalDebit = data.lines.reduce((s, l) => s + Number(l.debitOriginal || 0), 0);
    const totalCredit = data.lines.reduce((s, l) => s + Number(l.creditOriginal || 0), 0);
    if (Math.abs(totalDebit - totalCredit) > 0.001 || totalDebit <= 0) {
      throw new Error('Journal entry must be strictly balanced (Total Debit = Total Credit > 0).');
    }
    const rec: JournalEntryRecord = {
      id: this.nextId('je'),
      journalNumber: `DEMO-JV-${this.journals.length + 1}`,
      accountingPeriodId: data.accountingPeriodId,
      entryDate: data.entryDate,
      journalType: 'MANUAL',
      currencyCode: data.currencyCode ?? 'LAK',
      exchangeRate: '1.000000',
      totalDebitBase: totalDebit.toFixed(2),
      totalCreditBase: totalCredit.toFixed(2),
      referenceNo: data.referenceNo ?? '',
      sourceModule: 'ACCOUNTING',
      sourceEntityType: 'MANUAL_JOURNAL',
      sourceEntityId: '',
      idempotencyKey: null,
      descriptionLo: data.descriptionLo,
      descriptionEn: data.descriptionEn ?? data.descriptionLo,
      reversalOfJournalId: null,
      reversedByJournalId: null,
      reversalReason: '',
      preparedByUserId: 'demo-user',
      approvedByUserId: null,
      postedByUserId: null,
      postedAt: null,
      officeId: null,
      departmentId: null,
      status: 'DRAFT',
      version: 1,
      createdAt: new Date().toISOString(),
      lines: data.lines.map((l, i) => ({
        lineNumber: i + 1,
        accountId: l.accountId,
        currencyCode: data.currencyCode ?? 'LAK',
        exchangeRate: '1.000000',
        debitOriginal: Number(l.debitOriginal || 0).toFixed(2),
        creditOriginal: Number(l.creditOriginal || 0).toFixed(2),
        debitBase: Number(l.debitOriginal || 0).toFixed(2),
        creditBase: Number(l.creditOriginal || 0).toFixed(2),
        description: l.description ?? '',
      })),
    };
    this.journals.unshift(rec);
    return rec;
  }
  postJournal(id: string) {
    const found = this.journals.find((j) => j.id === id);
    if (!found) throw new Error('Journal not found');
    found.status = 'POSTED';
    found.postedAt = new Date().toISOString();
    return { ...found };
  }
  reverseJournal(id: string, reason: string) {
    const found = this.journals.find((j) => j.id === id);
    if (!found) throw new Error('Journal not found');
    found.status = 'REVERSED';
    found.reversalReason = reason;
    return { ...found };
  }

  listPostingRules() { return [...this.postingRules]; }
  createPostingRule(data: Partial<PostingRuleRecord>): PostingRuleRecord {
    const rec: PostingRuleRecord = { id: this.nextId('prl'), ruleCode: data.ruleCode ?? 'RULE-1', sourceEventType: data.sourceEventType ?? 'MANUAL', nameLo: data.nameLo ?? 'ກົດການລົງບັນຊີ', nameEn: data.nameEn ?? 'Posting Rule', debitAccountId: data.debitAccountId ?? null, creditAccountId: data.creditAccountId ?? null, mappingConfigJson: {}, requireApprovalBeforePost: true, status: 'ACTIVE' };
    this.postingRules.unshift(rec);
    return rec;
  }

  listBanks() { return [...this.banks]; }
  createBank(data: { accountCode: string; bankName: string; accountNameLo: string; accountNameEn?: string; accountNumberRaw: string; accountCategory?: 'BANK' | 'CASH_BOX'; currencyCode?: string; openingBalance?: string }): BankAccountRecord {
    const masked = `****${data.accountNumberRaw.slice(-4)}`;
    const rec: BankAccountRecord = { id: this.nextId('bnk'), accountCode: data.accountCode, bankName: data.bankName, branchName: '', accountNameLo: data.accountNameLo, accountNameEn: data.accountNameEn ?? data.accountNameLo, accountNumberMasked: masked, accountCategory: data.accountCategory ?? 'BANK', currencyCode: data.currencyCode ?? 'LAK', glAccountId: null, officeId: null, openingBalance: data.openingBalance ?? '0.00', currentBalance: data.openingBalance ?? '0.00', status: 'ACTIVE' };
    this.banks.unshift(rec);
    return rec;
  }

  listCashTransactions() { return [...this.cashTransactions]; }
  createCashTransaction(data: Partial<CashTransactionRecord>): CashTransactionRecord {
    const rec: CashTransactionRecord = { id: this.nextId('ct'), voucherNumber: `DEMO-CV-${this.cashTransactions.length + 1}`, transactionType: data.transactionType ?? 'PAYMENT', bankAccountId: data.bankAccountId ?? '', counterpartyBankAccountId: null, transactionDate: data.transactionDate ?? new Date().toISOString().slice(0, 10), currencyCode: data.currencyCode ?? 'LAK', exchangeRate: '1.000000', amountOriginal: data.amountOriginal ?? '0.00', amountBase: data.amountOriginal ?? '0.00', counterpartyName: data.counterpartyName ?? '', counterAccountId: null, journalEntryId: null, description: data.description ?? '', referenceNo: data.referenceNo ?? '', isReconciled: false, officeId: null, departmentId: null, status: 'RECORDED' };
    this.cashTransactions.unshift(rec);
    return rec;
  }

  listPaymentRequests() { return [...this.paymentRequests]; }
  createPaymentRequest(data: { payeeName: string; requestedAmount: string; purpose: string; dueDate?: string | null }): PaymentRequestRecord {
    const rec: PaymentRequestRecord = { id: this.nextId('payreq'), requestNumber: `DEMO-PRQ-${this.paymentRequests.length + 1}`, requestType: 'EXPENSE', payeeType: 'SUPPLIER', payeeId: '', payeeName: data.payeeName, currencyCode: 'LAK', exchangeRate: '1.000000', requestedAmount: data.requestedAmount, requestedAmountBase: data.requestedAmount, dueDate: data.dueDate ?? null, purpose: data.purpose, budgetLineId: null, sourceEntityType: '', sourceEntityId: '', requestedByUserId: 'demo-user', approvedByUserId: null, approvedAt: null, decisionReason: '', officeId: null, departmentId: null, status: 'PENDING_APPROVAL', createdAt: new Date().toISOString() };
    this.paymentRequests.unshift(rec);
    return rec;
  }
  decidePaymentRequest(id: string, decision: 'APPROVED' | 'REJECTED', reason?: string) {
    const found = this.paymentRequests.find((r) => r.id === id);
    if (!found) throw new Error('Payment request not found');
    found.status = decision;
    found.decisionReason = reason ?? '';
    return { ...found };
  }

  listPayments() { return [...this.payments]; }
  confirmPayment(data: { paymentRequestId: string; bankAccountId: string; paymentDate: string; bankReferenceNo: string }): PaymentRecord {
    const req = this.paymentRequests.find((r) => r.id === data.paymentRequestId);
    if (req) req.status = 'PAID';
    const rec: PaymentRecord = { id: this.nextId('pay'), paymentNumber: `DEMO-PAY-${this.payments.length + 1}`, paymentRequestId: data.paymentRequestId, bankAccountId: data.bankAccountId, paymentMethod: 'BANK_TRANSFER', paymentDate: data.paymentDate, currencyCode: 'LAK', exchangeRate: '1.000000', paidAmount: req?.requestedAmount ?? '0.00', paidAmountBase: req?.requestedAmountBase ?? '0.00', bankReferenceNo: data.bankReferenceNo, journalEntryId: null, confirmedByUserId: 'demo-user', confirmedAt: new Date().toISOString(), notes: '', status: 'CONFIRMED' };
    this.payments.unshift(rec);
    return rec;
  }

  listAdvances() { return [...this.advances]; }
  createAdvance(data: { advanceDate: string; amountBase: string; purpose: string }): CashAdvanceRecord {
    const rec: CashAdvanceRecord = { id: this.nextId('adv'), advanceNumber: `DEMO-ADV-${this.advances.length + 1}`, employeeId: null, requesterUserId: 'demo-user', advanceDate: data.advanceDate, expectedSettlementDate: null, currencyCode: 'LAK', amountBase: data.amountBase, settledAmountBase: '0.00', purpose: data.purpose, officeId: null, departmentId: null, status: 'PENDING_APPROVAL' };
    this.advances.unshift(rec);
    return rec;
  }

  listReconciliations() { return [...this.reconciliations]; }
  createReconciliation(data: Record<string, unknown>) {
    const rec = { id: this.nextId('rec'), ...data, status: 'RECONCILED' };
    this.reconciliations.unshift(rec);
    return rec;
  }

  listBudgets() { return [...this.budgets]; }
  createBudget(data: { budgetCode: string; fiscalYearId: string; nameLo: string; nameEn: string; lines: Array<{ accountId: string; lineNameLo: string; lineNameEn?: string; allocatedBase: string }> }): BudgetRecord {
    const total = data.lines.reduce((s, l) => s + Number(l.allocatedBase || 0), 0);
    const id = this.nextId('bud');
    const rec: BudgetRecord = {
      id,
      budgetCode: data.budgetCode,
      fiscalYearId: data.fiscalYearId,
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      budgetScope: 'ANNUAL',
      currencyCode: 'LAK',
      totalBudgetBase: total.toFixed(2),
      officeId: null,
      departmentId: null,
      approvedByUserId: 'demo-user',
      status: 'APPROVED',
      lines: data.lines.map((l) => ({
        id: this.nextId('bl'),
        budgetId: id,
        accountId: l.accountId,
        costCenterId: null,
        lineNameLo: l.lineNameLo,
        lineNameEn: l.lineNameEn ?? l.lineNameLo,
        allocatedBase: Number(l.allocatedBase || 0).toFixed(2),
        revisedBase: '0.00',
        reservedBase: '0.00',
        committedBase: '0.00',
        actualBase: '0.00',
        availableBase: Number(l.allocatedBase || 0).toFixed(2),
        status: 'ACTIVE',
      })),
    };
    this.budgets.unshift(rec);
    return rec;
  }

  listCustomers() { return [...this.customers]; }
  getCustomer360(id: string) {
    const customer = this.customers.find((c) => c.id === id);
    if (!customer) throw new Error('Customer not found');
    return {
      customer,
      contacts: [],
      opportunities: this.opportunities.filter((o) => o.customerId === id),
      activities: this.activities.filter((a) => a.customerId === id),
      quotations: this.quotations.filter((q) => q.customerId === id),
      salesOrders: this.salesOrders.filter((so) => so.customerId === id),
      invoices: this.customerInvoices.filter((inv) => inv.customerId === id),
    };
  }
  createCustomer(data: { customerCode: string; nameLo: string; nameEn?: string; phone?: string; email?: string; taxId?: string }): CustomerRecord {
    const rec: CustomerRecord = { id: this.nextId('cus'), customerCode: data.customerCode, nameLo: data.nameLo, nameEn: data.nameEn ?? data.nameLo, customerType: 'CORPORATE', taxId: data.taxId ?? '', phone: data.phone ?? '', email: data.email ?? '', address: '', creditLimitBase: '0.00', paymentTermsDays: 30, officeId: null, departmentId: null, status: 'ACTIVE' };
    this.customers.unshift(rec);
    return rec;
  }

  listProspects() { return [...this.prospects]; }
  createProspect(data: { companyName: string; contactName?: string; phone?: string; source?: string; estimatedValueBase?: string }): ProspectRecord {
    const rec: ProspectRecord = { id: this.nextId('prs'), prospectCode: `DEMO-PRS-${this.prospects.length + 1}`, companyName: data.companyName, contactName: data.contactName ?? '', phone: data.phone ?? '', email: '', source: data.source ?? 'DIRECT', estimatedValueBase: data.estimatedValueBase ?? '0.00', convertedCustomerId: null, notes: '', status: 'NEW' };
    this.prospects.unshift(rec);
    return rec;
  }
  convertProspect(id: string) {
    const p = this.prospects.find((x) => x.id === id);
    if (!p) throw new Error('Prospect not found');
    const c = this.createCustomer({ customerCode: `CUS-${this.customers.length + 1}`, nameLo: p.companyName, phone: p.phone });
    p.status = 'CONVERTED';
    p.convertedCustomerId = c.id;
    return c;
  }

  listOpportunities() { return [...this.opportunities]; }
  createOpportunity(data: { titleLo: string; titleEn?: string; customerId?: string | null; stage?: SalesOpportunityRecord['stage']; expectedValueBase?: string }): SalesOpportunityRecord {
    const rec: SalesOpportunityRecord = { id: this.nextId('opp'), opportunityCode: `DEMO-OPP-${this.opportunities.length + 1}`, customerId: data.customerId ?? null, prospectId: null, titleLo: data.titleLo, titleEn: data.titleEn ?? data.titleLo, stage: data.stage ?? 'LEAD', probabilityPercent: 20, expectedValueBase: data.expectedValueBase ?? '0.00', expectedCloseDate: null, lossReason: '', status: 'OPEN' };
    this.opportunities.unshift(rec);
    return rec;
  }
  updateOpportunityStage(id: string, stage: SalesOpportunityRecord['stage']) {
    const o = this.opportunities.find((x) => x.id === id);
    if (!o) throw new Error('Opportunity not found');
    o.stage = stage;
    return { ...o };
  }

  listActivities() { return [...this.activities]; }
  createActivity(data: { subject: string; activityDate: string; activityType?: string; notes?: string }): SalesActivityRecord {
    const rec: SalesActivityRecord = { id: this.nextId('act'), customerId: null, opportunityId: null, activityType: data.activityType ?? 'CALL', subject: data.subject, activityDate: data.activityDate, notes: data.notes ?? '', nextFollowUpDate: null, status: 'LOGGED' };
    this.activities.unshift(rec);
    return rec;
  }

  listQuotations() { return [...this.quotations]; }
  createQuotation(data: { customerId: string; quotationDate: string; validUntil: string; lines: Array<{ quantity: string; unitPrice: string }> }): QuotationRecord {
    const total = data.lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0);
    const rec: QuotationRecord = { id: this.nextId('qt'), quotationNumber: `DEMO-QT-${this.quotations.length + 1}`, customerId: data.customerId, opportunityId: null, quotationDate: data.quotationDate, validUntil: data.validUntil, currencyCode: 'LAK', subtotalBase: total.toFixed(2), taxBase: '0.00', totalBase: total.toFixed(2), termsNotes: '', status: 'DRAFT' };
    this.quotations.unshift(rec);
    return rec;
  }

  listSalesOrders() { return [...this.salesOrders]; }
  createSalesOrder(data: { customerId: string; orderDate: string; flyAshDispatchRef?: string; lines: Array<{ quantity: string; unitPrice: string }> }): SalesOrderRecord {
    const total = data.lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0);
    const rec: SalesOrderRecord = { id: this.nextId('so'), orderNumber: `DEMO-SO-${this.salesOrders.length + 1}`, customerId: data.customerId, quotationId: null, orderDate: data.orderDate, expectedDeliveryDate: null, currencyCode: 'LAK', subtotalBase: total.toFixed(2), taxBase: '0.00', totalBase: total.toFixed(2), deliveryStatus: 'PENDING', flyAshDispatchRef: data.flyAshDispatchRef ?? '', status: 'CONFIRMED' };
    this.salesOrders.unshift(rec);
    return rec;
  }

  listCustomerInvoices() { return [...this.customerInvoices]; }
  createCustomerInvoice(data: { customerId: string; invoiceDate: string; dueDate: string; lines: Array<{ quantity: string; unitPrice: string }> }): CustomerInvoiceRecord {
    const total = data.lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0);
    const rec: CustomerInvoiceRecord = { id: this.nextId('arinv'), invoiceNumber: `DEMO-INV-${this.customerInvoices.length + 1}`, customerId: data.customerId, salesOrderId: null, invoiceDate: data.invoiceDate, dueDate: data.dueDate, currencyCode: 'LAK', subtotalBase: total.toFixed(2), taxBase: '0.00', totalBase: total.toFixed(2), paidBase: '0.00', outstandingBase: total.toFixed(2), journalEntryId: null, status: 'ISSUED' };
    this.customerInvoices.unshift(rec);
    return rec;
  }
  allocateReceipt(invoiceId: string, amount: string) {
    const inv = this.customerInvoices.find((i) => i.id === invoiceId);
    if (!inv) throw new Error('Invoice not found');
    const paid = Number(inv.paidBase) + Number(amount);
    const outstanding = Math.max(0, Number(inv.totalBase) - paid);
    inv.paidBase = paid.toFixed(2);
    inv.outstandingBase = outstanding.toFixed(2);
    inv.status = outstanding === 0 ? 'PAID' : 'PARTIALLY_PAID';
    return { ...inv };
  }

  listSuppliers() { return [...this.suppliers]; }
  createSupplier(data: { supplierCode: string; nameLo: string; nameEn?: string; category?: string; bankName?: string; bankAccountRaw?: string }): SupplierRecord {
    const rec: SupplierRecord = { id: this.nextId('sup'), supplierCode: data.supplierCode, nameLo: data.nameLo, nameEn: data.nameEn ?? data.nameLo, category: data.category ?? 'GENERAL', taxId: '', phone: '', email: '', address: '', paymentTermsDays: 30, bankName: data.bankName ?? '', bankAccountMasked: data.bankAccountRaw ? `****${data.bankAccountRaw.slice(-4)}` : '', qualificationStatus: 'QUALIFIED', performanceScore: '0.00', status: 'ACTIVE' };
    this.suppliers.unshift(rec);
    return rec;
  }

  listPurchaseRequests() { return [...this.purchaseRequests]; }
  createPurchaseRequest(data: { requestDate: string; titleLo: string; titleEn?: string; justification: string; lines: Array<{ quantity: string; estimatedUnitPrice: string }> }): PurchaseRequestRecord {
    const total = data.lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.estimatedUnitPrice || 0), 0);
    const rec: PurchaseRequestRecord = { id: this.nextId('pr'), prNumber: `DEMO-PR-${this.purchaseRequests.length + 1}`, requestDate: data.requestDate, neededByDate: null, titleLo: data.titleLo, titleEn: data.titleEn ?? data.titleLo, justification: data.justification, budgetLineId: null, estimatedTotalBase: total.toFixed(2), budgetCheckStatus: 'NOT_LINKED', requesterUserId: 'demo-user', approvedByUserId: null, officeId: null, departmentId: null, status: 'SUBMITTED' };
    this.purchaseRequests.unshift(rec);
    return rec;
  }
  decidePurchaseRequest(id: string, decision: 'APPROVED' | 'REJECTED') {
    const pr = this.purchaseRequests.find((x) => x.id === id);
    if (!pr) throw new Error('PR not found');
    pr.status = decision;
    return { ...pr };
  }

  listRfqs() { return [...this.rfqs]; }
  createRfq(data: { issueDate: string; closingDate: string; titleLo: string; titleEn?: string }): RfqRecord {
    const rec: RfqRecord = { id: this.nextId('rfq'), rfqNumber: `DEMO-RFQ-${this.rfqs.length + 1}`, purchaseRequestId: null, issueDate: data.issueDate, closingDate: data.closingDate, titleLo: data.titleLo, titleEn: data.titleEn ?? data.titleLo, invitedSupplierIdsJson: [], awardedSupplierId: null, comparisonNotes: '', status: 'OPEN' };
    this.rfqs.unshift(rec);
    return rec;
  }

  listPurchaseOrders() { return [...this.purchaseOrders]; }
  createPurchaseOrder(data: { supplierId: string; orderDate: string; lines: Array<{ orderedQuantity: string; unitPrice: string }> }): PurchaseOrderRecord {
    const total = data.lines.reduce((s, l) => s + Number(l.orderedQuantity || 0) * Number(l.unitPrice || 0), 0);
    const rec: PurchaseOrderRecord = { id: this.nextId('po'), poNumber: `DEMO-PO-${this.purchaseOrders.length + 1}`, supplierId: data.supplierId, purchaseRequestId: null, rfqId: null, budgetLineId: null, orderDate: data.orderDate, expectedDeliveryDate: null, currencyCode: 'LAK', subtotalBase: total.toFixed(2), taxBase: '0.00', totalBase: total.toFixed(2), receivingStatus: 'PENDING', officeId: null, departmentId: null, status: 'ISSUED' };
    this.purchaseOrders.unshift(rec);
    return rec;
  }

  listGoodsReceipts() { return [...this.goodsReceipts]; }
  createGoodsReceipt(data: { purchaseOrderId: string; receiptDate: string }): GoodsReceiptRecord {
    const rec: GoodsReceiptRecord = { id: this.nextId('grn'), grnNumber: `DEMO-GRN-${this.goodsReceipts.length + 1}`, purchaseOrderId: data.purchaseOrderId, supplierId: '', warehouseId: null, receiptDate: data.receiptDate, inspectionStatus: 'PASSED', deliveryNoteRef: '', notes: '', status: 'POSTED' };
    this.goodsReceipts.unshift(rec);
    return rec;
  }

  listSupplierInvoices() { return [...this.supplierInvoices]; }
  createSupplierInvoice(data: { invoiceNumber: string; supplierId: string; invoiceDate: string; dueDate: string; subtotalBase: string; taxBase?: string }): SupplierInvoiceRecord {
    const total = Number(data.subtotalBase) + Number(data.taxBase || 0);
    const rec: SupplierInvoiceRecord = { id: this.nextId('apinv'), invoiceNumber: data.invoiceNumber, supplierId: data.supplierId, purchaseOrderId: null, goodsReceiptId: null, budgetLineId: null, invoiceDate: data.invoiceDate, dueDate: data.dueDate, currencyCode: 'LAK', subtotalBase: data.subtotalBase, taxBase: data.taxBase ?? '0.00', totalBase: total.toFixed(2), paidBase: '0.00', outstandingBase: total.toFixed(2), threeWayMatchStatus: 'NOT_APPLICABLE', journalEntryId: null, status: 'APPROVED' };
    this.supplierInvoices.unshift(rec);
    return rec;
  }
  allocatePayable(invoiceId: string, amount: string) {
    const inv = this.supplierInvoices.find((i) => i.id === invoiceId);
    if (!inv) throw new Error('Supplier invoice not found');
    const paid = Number(inv.paidBase) + Number(amount);
    const outstanding = Math.max(0, Number(inv.totalBase) - paid);
    inv.paidBase = paid.toFixed(2);
    inv.outstandingBase = outstanding.toFixed(2);
    inv.status = outstanding === 0 ? 'PAID' : 'PARTIALLY_PAID';
    return { ...inv };
  }

  listProducts() { return { products: [...this.products], categories: [], uoms: [] }; }
  createProduct(data: { sku: string; nameLo: string; nameEn: string; baseUomCode?: string; reorderPoint?: string }): ProductRecord {
    const rec: ProductRecord = { id: this.nextId('prd'), sku: data.sku, nameLo: data.nameLo, nameEn: data.nameEn, categoryId: null, baseUomCode: data.baseUomCode ?? 'PCS', itemType: 'STOCK_ITEM', valuationMethod: 'WEIGHTED_AVERAGE', trackBatchLot: false, allowNegativeStock: false, minStockLevel: '0.0000', reorderPoint: data.reorderPoint ?? '0.0000', description: '', status: 'ACTIVE' };
    this.products.unshift(rec);
    return rec;
  }

  listWarehouses() { return { warehouses: [...this.warehouses], balances: [...this.stockBalances] }; }
  createWarehouse(data: { officeId: string; code: string; nameLo: string; nameEn: string }): WarehouseRecord {
    const rec: WarehouseRecord = { id: this.nextId('wh'), officeId: data.officeId, code: data.code, nameLo: data.nameLo, nameEn: data.nameEn, warehouseType: 'GENERAL', address: '', status: 'ACTIVE' };
    this.warehouses.unshift(rec);
    return rec;
  }

  listStockMovements() { return [...this.stockMovements]; }
  postStockMovement(data: { movementType: string; productId: string; warehouseId: string; movementDate: string; quantityDelta: string; inboundUnitCostBase?: string; reason?: string }): StockMovementRecord {
    const rec: StockMovementRecord = { id: this.nextId('sm'), movementNumber: `DEMO-SM-${this.stockMovements.length + 1}`, movementType: data.movementType, productId: data.productId, warehouseId: data.warehouseId, movementDate: data.movementDate, quantityDelta: data.quantityDelta, unitCostBase: data.inboundUnitCostBase ?? '0.00', totalCostBase: '0.00', balanceAfter: data.quantityDelta, sourceEntityType: 'MANUAL', sourceEntityId: '', reason: data.reason ?? '', status: 'POSTED' };
    this.stockMovements.unshift(rec);
    return rec;
  }

  listStockTransfers() { return [...this.stockTransfers]; }
  createStockTransfer(data: { fromWarehouseId: string; toWarehouseId: string; productId: string; quantity: string; transferDate: string; notes?: string }): StockTransferRecord {
    const rec: StockTransferRecord = { id: this.nextId('st'), transferNumber: `DEMO-TRF-${this.stockTransfers.length + 1}`, fromWarehouseId: data.fromWarehouseId, toWarehouseId: data.toWarehouseId, productId: data.productId, quantity: data.quantity, unitCostBase: '0.00', transferDate: data.transferDate, notes: data.notes ?? '', status: 'COMPLETED' };
    this.stockTransfers.unshift(rec);
    return rec;
  }

  listStockCounts() { return [...this.stockCounts]; }
  createStockCount(data: { warehouseId: string; productId: string; countDate: string; countedQuantity: string; reason: string }): StockCountRecord {
    const rec: StockCountRecord = { id: this.nextId('sc'), countNumber: `DEMO-CNT-${this.stockCounts.length + 1}`, warehouseId: data.warehouseId, productId: data.productId, countDate: data.countDate, systemQuantity: '0.0000', countedQuantity: data.countedQuantity, varianceQuantity: data.countedQuantity, reason: data.reason, status: 'POSTED' };
    this.stockCounts.unshift(rec);
    return rec;
  }

  generateReport(reportCode: ErpReportCode): ErpReportResponse {
    return {
      reportCode,
      titleLo: `ລາຍງານ ${reportCode} (Demo Preview)`,
      titleEn: `${reportCode.replace(/_/g, ' ')} (Isolated Demo Preview)`,
      generatedAt: new Date().toISOString(),
      filtersApplied: {},
      columns: [
        { key: 'info', labelLo: 'ຂໍ້ມູນ', labelEn: 'Notice' },
      ],
      rows: [],
      notes: 'Isolated Demo Preview — sign in with Google to query live Cloud SQL ERP ledger data.',
    };
  }
}

export const erpDemoStore = new ErpDemoStore();
