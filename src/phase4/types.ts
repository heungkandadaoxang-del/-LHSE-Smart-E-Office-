import { RoleCode } from '../phase0/policyEngine.ts';

// ============================================================================
// PHASE 4 — ENTERPRISE ERP DOMAIN TYPES (LHSE SMART E-OFFICE V4.0)
// ============================================================================

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type NormalBalance = 'DEBIT' | 'CREDIT';
export type PeriodStatus = 'OPEN' | 'CLOSED' | 'LOCKED';
export type JournalStatus = 'DRAFT' | 'SUBMITTED' | 'REVIEWED' | 'APPROVED' | 'PENDING_APPROVAL' | 'POSTED' | 'REVERSED' | 'CANCELLED';
export type JournalType =
  | 'MANUAL'
  | 'OPENING'
  | 'ADJUSTMENT'
  | 'REVERSAL'
  | 'PAYROLL'
  | 'PROCUREMENT'
  | 'SALES'
  | 'RECEIPT'
  | 'PAYMENT'
  | 'INVENTORY';

export interface ChartOfAccountRecord {
  id: string;
  organizationId: string;
  officeId: string | null;
  departmentId: string | null;
  accountCode: string;
  nameLo: string;
  nameEn: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  parentAccountId: string | null;
  isPosting: boolean;
  isControlAccount: boolean;
  allowManualPosting: boolean;
  currencyCode: string;
  description: string;
  status: string;
  version: number;
}

export interface FiscalYearRecord {
  id: string;
  yearCode: string;
  nameLo: string;
  nameEn: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  status: PeriodStatus;
}

export interface AccountingPeriodRecord {
  id: string;
  fiscalYearId: string;
  periodCode: string;
  periodNumber: number;
  nameLo: string;
  nameEn: string;
  startDate: string;
  endDate: string;
  closedAt: string | null;
  reopenReason: string;
  status: PeriodStatus;
}

export interface CostCenterRecord {
  id: string;
  code: string;
  nameLo: string;
  nameEn: string;
  officeId: string | null;
  departmentId: string | null;
  projectCode: string;
  status: string;
}

export interface JournalLineRecord {
  id?: string;
  lineNumber: number;
  accountId: string;
  accountCode?: string;
  accountNameLo?: string;
  accountNameEn?: string;
  costCenterId?: string | null;
  departmentId?: string | null;
  officeId?: string | null;
  currencyCode: string;
  exchangeRate: string;
  debitOriginal: string;
  creditOriginal: string;
  debitBase: string;
  creditBase: string;
  description: string;
  partnerType?: string;
  partnerId?: string;
}

export interface JournalEntryRecord {
  id: string;
  journalNumber: string;
  accountingPeriodId: string;
  entryDate: string;
  journalType: JournalType;
  currencyCode: string;
  exchangeRate: string;
  totalDebitBase: string;
  totalCreditBase: string;
  referenceNo: string;
  sourceModule: string;
  sourceEntityType: string;
  sourceEntityId: string;
  idempotencyKey: string | null;
  descriptionLo: string;
  descriptionEn: string;
  reversalOfJournalId: string | null;
  reversedByJournalId: string | null;
  reversalReason: string;
  preparedByUserId: string | null;
  approvedByUserId: string | null;
  postedByUserId: string | null;
  postedAt: string | null;
  officeId: string | null;
  departmentId: string | null;
  status: JournalStatus;
  version: number;
  createdAt: string;
  lines?: JournalLineRecord[];
}

export interface PostingRuleRecord {
  id: string;
  ruleCode: string;
  sourceEventType: string;
  nameLo: string;
  nameEn: string;
  debitAccountId: string | null;
  creditAccountId: string | null;
  mappingConfigJson: Record<string, unknown>;
  requireApprovalBeforePost: boolean;
  status: string;
}

export interface BankAccountRecord {
  id: string;
  accountCode: string;
  bankName: string;
  branchName: string;
  accountNameLo: string;
  accountNameEn: string;
  accountNumberMasked: string;
  accountCategory: 'BANK' | 'CASH_BOX';
  currencyCode: string;
  glAccountId: string | null;
  officeId: string | null;
  openingBalance: string;
  currentBalance: string;
  status: string;
}

export interface CashTransactionRecord {
  id: string;
  voucherNumber: string;
  transactionType: 'RECEIPT' | 'PAYMENT' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'PETTY_CASH';
  bankAccountId: string;
  counterpartyBankAccountId: string | null;
  transactionDate: string;
  currencyCode: string;
  exchangeRate: string;
  amountOriginal: string;
  amountBase: string;
  counterpartyName: string;
  counterAccountId: string | null;
  journalEntryId: string | null;
  description: string;
  referenceNo: string;
  isReconciled: boolean;
  officeId: string | null;
  departmentId: string | null;
  status: string;
}

export interface PaymentRequestRecord {
  id: string;
  requestNumber: string;
  requestType: string;
  payeeType: string;
  payeeId: string;
  payeeName: string;
  currencyCode: string;
  exchangeRate: string;
  requestedAmount: string;
  requestedAmountBase: string;
  dueDate: string | null;
  purpose: string;
  budgetLineId: string | null;
  sourceEntityType: string;
  sourceEntityId: string;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  decisionReason: string;
  officeId: string | null;
  departmentId: string | null;
  status: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  paymentNumber: string;
  paymentRequestId: string | null;
  bankAccountId: string;
  paymentMethod: string;
  paymentDate: string;
  currencyCode: string;
  exchangeRate: string;
  paidAmount: string;
  paidAmountBase: string;
  bankReferenceNo: string;
  journalEntryId: string | null;
  confirmedByUserId: string;
  confirmedAt: string;
  notes: string;
  status: string;
}

export interface CashAdvanceRecord {
  id: string;
  advanceNumber: string;
  employeeId: string | null;
  requesterUserId: string;
  advanceDate: string;
  expectedSettlementDate: string | null;
  currencyCode: string;
  amountBase: string;
  settledAmountBase: string;
  purpose: string;
  officeId: string | null;
  departmentId: string | null;
  status: string;
}

export interface BudgetLineRecord {
  id: string;
  budgetId: string;
  accountId: string;
  costCenterId: string | null;
  lineNameLo: string;
  lineNameEn: string;
  allocatedBase: string;
  revisedBase: string;
  reservedBase: string;
  committedBase: string;
  actualBase: string;
  availableBase?: string;
  status: string;
}

export interface BudgetRecord {
  id: string;
  budgetCode: string;
  fiscalYearId: string;
  nameLo: string;
  nameEn: string;
  budgetScope: string;
  currencyCode: string;
  totalBudgetBase: string;
  officeId: string | null;
  departmentId: string | null;
  approvedByUserId: string | null;
  status: string;
  lines?: BudgetLineRecord[];
}

export interface CustomerRecord {
  id: string;
  customerCode: string;
  nameLo: string;
  nameEn: string;
  customerType: string;
  taxId: string;
  phone: string;
  email: string;
  address: string;
  creditLimitBase: string;
  paymentTermsDays: number;
  officeId: string | null;
  departmentId: string | null;
  status: string;
}

export interface ProspectRecord {
  id: string;
  prospectCode: string;
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  source: string;
  estimatedValueBase: string;
  convertedCustomerId: string | null;
  notes: string;
  status: string;
}

export interface SalesOpportunityRecord {
  id: string;
  opportunityCode: string;
  customerId: string | null;
  prospectId: string | null;
  titleLo: string;
  titleEn: string;
  stage: 'LEAD' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
  probabilityPercent: number;
  expectedValueBase: string;
  expectedCloseDate: string | null;
  lossReason: string;
  status: string;
}

export interface SalesActivityRecord {
  id: string;
  customerId: string | null;
  opportunityId: string | null;
  activityType: string;
  subject: string;
  activityDate: string;
  notes: string;
  nextFollowUpDate: string | null;
  status: string;
}

export interface QuotationRecord {
  id: string;
  quotationNumber: string;
  customerId: string;
  opportunityId: string | null;
  quotationDate: string;
  validUntil: string;
  currencyCode: string;
  subtotalBase: string;
  taxBase: string;
  totalBase: string;
  termsNotes: string;
  status: string;
}

export interface SalesOrderRecord {
  id: string;
  orderNumber: string;
  customerId: string;
  quotationId: string | null;
  orderDate: string;
  expectedDeliveryDate: string | null;
  currencyCode: string;
  subtotalBase: string;
  taxBase: string;
  totalBase: string;
  deliveryStatus: string;
  flyAshDispatchRef: string;
  status: string;
}

export interface CustomerInvoiceRecord {
  id: string;
  invoiceNumber: string;
  customerId: string;
  salesOrderId: string | null;
  invoiceDate: string;
  dueDate: string;
  currencyCode: string;
  subtotalBase: string;
  taxBase: string;
  totalBase: string;
  paidBase: string;
  outstandingBase: string;
  journalEntryId: string | null;
  status: string;
}

export interface SupplierRecord {
  id: string;
  supplierCode: string;
  nameLo: string;
  nameEn: string;
  category: string;
  taxId: string;
  phone: string;
  email: string;
  address: string;
  paymentTermsDays: number;
  bankName: string;
  bankAccountMasked: string;
  qualificationStatus: string;
  performanceScore: string;
  status: string;
}

export interface PurchaseRequestRecord {
  id: string;
  prNumber: string;
  requestDate: string;
  neededByDate: string | null;
  titleLo: string;
  titleEn: string;
  justification: string;
  budgetLineId: string | null;
  estimatedTotalBase: string;
  budgetCheckStatus: string;
  requesterUserId: string;
  approvedByUserId: string | null;
  officeId: string | null;
  departmentId: string | null;
  status: string;
}

export interface RfqRecord {
  id: string;
  rfqNumber: string;
  purchaseRequestId: string | null;
  issueDate: string;
  closingDate: string;
  titleLo: string;
  titleEn: string;
  invitedSupplierIdsJson: string[];
  awardedSupplierId: string | null;
  comparisonNotes: string;
  status: string;
}

export interface PurchaseOrderRecord {
  id: string;
  poNumber: string;
  supplierId: string;
  purchaseRequestId: string | null;
  rfqId: string | null;
  budgetLineId: string | null;
  orderDate: string;
  expectedDeliveryDate: string | null;
  currencyCode: string;
  subtotalBase: string;
  taxBase: string;
  totalBase: string;
  receivingStatus: string;
  officeId: string | null;
  departmentId: string | null;
  status: string;
}

export interface GoodsReceiptRecord {
  id: string;
  grnNumber: string;
  purchaseOrderId: string;
  supplierId: string;
  warehouseId: string | null;
  receiptDate: string;
  inspectionStatus: string;
  deliveryNoteRef: string;
  notes: string;
  status: string;
}

export interface SupplierInvoiceRecord {
  id: string;
  invoiceNumber: string;
  supplierId: string;
  purchaseOrderId: string | null;
  goodsReceiptId: string | null;
  budgetLineId: string | null;
  invoiceDate: string;
  dueDate: string;
  currencyCode: string;
  subtotalBase: string;
  taxBase: string;
  totalBase: string;
  paidBase: string;
  outstandingBase: string;
  threeWayMatchStatus: string;
  journalEntryId: string | null;
  status: string;
}

export interface ProductRecord {
  id: string;
  sku: string;
  nameLo: string;
  nameEn: string;
  categoryId: string | null;
  baseUomCode: string;
  itemType: string;
  valuationMethod: 'WEIGHTED_AVERAGE' | 'FIFO';
  trackBatchLot: boolean;
  allowNegativeStock: boolean;
  minStockLevel: string;
  reorderPoint: string;
  description: string;
  status: string;
}

export interface WarehouseRecord {
  id: string;
  officeId: string;
  code: string;
  nameLo: string;
  nameEn: string;
  warehouseType: string;
  address: string;
  status: string;
}

export interface StockBalanceRecord {
  id: string;
  productId: string;
  warehouseId: string;
  sku?: string;
  productNameLo?: string;
  productNameEn?: string;
  warehouseCode?: string;
  warehouseNameLo?: string;
  onHandQuantity: string;
  reservedQuantity: string;
  availableQuantity: string;
  weightedAvgCostBase: string;
  totalValueBase: string;
  reorderPoint?: string;
  belowReorderPoint?: boolean;
}

export interface StockMovementRecord {
  id: string;
  movementNumber: string;
  movementType: string;
  productId: string;
  warehouseId: string;
  movementDate: string;
  quantityDelta: string;
  unitCostBase: string;
  totalCostBase: string;
  balanceAfter: string;
  sourceEntityType: string;
  sourceEntityId: string;
  reason: string;
  status: string;
}

export interface StockTransferRecord {
  id: string;
  transferNumber: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  productId: string;
  quantity: string;
  unitCostBase: string;
  transferDate: string;
  notes: string;
  status: string;
}

export interface StockCountRecord {
  id: string;
  countNumber: string;
  warehouseId: string;
  productId: string;
  countDate: string;
  systemQuantity: string;
  countedQuantity: string;
  varianceQuantity: string;
  reason: string;
  status: string;
}

export interface FinanceDashboardPayload {
  generatedAt: string;
  currencyCode: string;
  cashAndBankTotalBase: string;
  arOutstandingBase: string;
  apOutstandingBase: string;
  revenueYtdBase: string;
  expenseYtdBase: string;
  netResultYtdBase: string;
  budgetAllocatedBase: string;
  budgetReservedBase: string;
  budgetCommittedBase: string;
  budgetActualBase: string;
  budgetRemainingBase: string;
  pendingPaymentRequestsCount: number;
  pendingPurchaseRequestsCount: number;
  pendingJournalsCount: number;
  unpostedPayrollRunsCount: number;
  lowStockItemsCount: number;
  monthlyRevenueVsExpense: Array<{ month: string; revenueBase: string; expenseBase: string }>;
  departmentSpendSummary: Array<{ departmentId: string; code: string; nameLo: string; nameEn: string; budgetBase: string; actualBase: string }>;
  officeSummary: Array<{ officeId: string; code: string; nameLo: string; nameEn: string; cashBase: string; inventoryValueBase: string }>;
  upcomingPayables: Array<{ id: string; invoiceNumber: string; supplierName: string; dueDate: string; outstandingBase: string }>;
  viewerRole: RoleCode;
}

export type ErpReportCode =
  | 'TRIAL_BALANCE'
  | 'GENERAL_LEDGER'
  | 'JOURNAL_REGISTER'
  | 'BALANCE_SHEET'
  | 'INCOME_STATEMENT'
  | 'CASH_FLOW_STATEMENT'
  | 'CASHBOOK'
  | 'BANKBOOK'
  | 'BUDGET_VS_ACTUAL'
  | 'BUDGET_COMMITMENT'
  | 'AR_AGING'
  | 'AP_AGING'
  | 'CUSTOMER_STATEMENT'
  | 'SUPPLIER_STATEMENT'
  | 'SALES_REPORT'
  | 'PROCUREMENT_REPORT'
  | 'INVENTORY_MOVEMENT'
  | 'INVENTORY_VALUATION'
  | 'PAYROLL_POSTING_RECONCILIATION';

export interface ErpReportResponse {
  reportCode: ErpReportCode;
  titleLo: string;
  titleEn: string;
  generatedAt: string;
  filtersApplied: Record<string, string | null>;
  columns: Array<{ key: string; labelLo: string; labelEn: string }>;
  rows: Array<Record<string, string | number | null>>;
  totals?: Record<string, string | number>;
  notes?: string;
}
