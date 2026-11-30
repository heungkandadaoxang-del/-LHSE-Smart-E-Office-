import crypto from 'crypto';
import {
  formatMinorUnits,
  JournalValidationLineInput,
  parseMinorUnits,
  validateDoubleEntryJournal,
} from './accountingEngine.ts';
import { PeriodStatus } from './types.ts';

/**
 * LHSE Smart E-Office Enterprise V4.0 — Centralized Accounting Integration Engine.
 *
 * Bridges Phase 3 HRM Payroll and Phase 4 ERP operational modules (Sales, AR, Procurement, AP,
 * Treasury, Inventory) into the Double-Entry General Ledger with:
 * - Strict source-entity idempotency keys preventing duplicate postings.
 * - Aggregated payroll-to-GL posting preserving individual employee salary confidentiality.
 * - Mandatory separation between accounting posting and actual bank payment confirmation.
 * - Transactional Outbox & Domain Event payload generation.
 */

export function buildIntegrationIdempotencyKey(
  sourceEntityType: string,
  sourceEntityId: string,
  postingPhase: 'PRIMARY' | 'PAYMENT' | 'REVERSAL' = 'PRIMARY',
): string {
  const canonical = `${sourceEntityType.toUpperCase()}:${sourceEntityId}:${postingPhase}`;
  return `lhse-post:${canonical}`;
}

export function buildPayloadHash(payload: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export interface PayrollPostingAccountMapping {
  salaryExpenseAccountId: string;
  employerSsoExpenseAccountId: string;
  netPayLiabilityAccountId: string;
  pitPayableAccountId: string;
  ssoPayableAccountId: string;
  otherDeductionsPayableAccountId?: string;
}

export interface PayrollGlPostingInput {
  payrollRunId: string;
  runCode: string;
  payrollStatus: string;
  periodStatus: PeriodStatus;
  totalGrossLak: string;
  totalEmployerSsoLak: string;
  totalNetPayLak: string;
  totalPitLak: string;
  totalEmployeeSsoLak: string;
  totalOtherDeductionsLak: string;
  accounts: PayrollPostingAccountMapping;
}

/**
 * Generates an aggregated, confidentiality-preserving double-entry Payroll GL journal.
 * Individual employee salary lines are NEVER exposed in the General Ledger.
 *
 * Accounting equation:
 *   DR Salary & Wages Expense          = totalGross
 *   DR Employer Social Security Exp    = totalEmployerSso
 *      CR Salaries Payable (Net Pay)   = totalNetPay
 *      CR PIT Tax Payable              = totalPit
 *      CR Social Security Payable      = totalEmployeeSso + totalEmployerSso
 *      CR Other Payroll Deductions     = totalOtherDeductions (if > 0)
 */
export function buildPayrollToGlPostingPlan(input: PayrollGlPostingInput): {
  valid: boolean;
  errorCode?: string;
  errorMessage?: string;
  idempotencyKey: string;
  lines: JournalValidationLineInput[];
  totalDebitBase: string;
  totalCreditBase: string;
  outboxEvent: {
    topic: string;
    idempotencyKey: string;
    payloadJson: Record<string, unknown>;
  };
} {
  const idempotencyKey = buildIntegrationIdempotencyKey('PAYROLL_RUN', input.payrollRunId, 'PRIMARY');

  if (!['APPROVED', 'FINALIZED'].includes(input.payrollStatus)) {
    return {
      valid: false,
      errorCode: 'PAYROLL_NOT_APPROVED',
      errorMessage: `Payroll run ${input.runCode} must be APPROVED or FINALIZED before posting to GL (current: ${input.payrollStatus}).`,
      idempotencyKey,
      lines: [],
      totalDebitBase: '0.00',
      totalCreditBase: '0.00',
      outboxEvent: { topic: 'accounting.payroll.rejected', idempotencyKey, payloadJson: {} },
    };
  }

  const gross = parseMinorUnits(input.totalGrossLak);
  const empSso = parseMinorUnits(input.totalEmployeeSsoLak);
  const employerSso = parseMinorUnits(input.totalEmployerSsoLak);
  const pit = parseMinorUnits(input.totalPitLak);
  const otherDed = parseMinorUnits(input.totalOtherDeductionsLak);
  const netPay = parseMinorUnits(input.totalNetPayLak);
  const totalSsoPayable = empSso + employerSso;

  const lines: JournalValidationLineInput[] = [];
  if (gross > 0n) {
    lines.push({
      accountId: input.accounts.salaryExpenseAccountId,
      debitOriginal: formatMinorUnits(gross),
      creditOriginal: '0.00',
      description: `Aggregated payroll gross expense (${input.runCode})`,
    });
  }
  if (employerSso > 0n) {
    lines.push({
      accountId: input.accounts.employerSsoExpenseAccountId,
      debitOriginal: formatMinorUnits(employerSso),
      creditOriginal: '0.00',
      description: `Employer social security contribution (${input.runCode})`,
    });
  }
  if (netPay > 0n) {
    lines.push({
      accountId: input.accounts.netPayLiabilityAccountId,
      debitOriginal: '0.00',
      creditOriginal: formatMinorUnits(netPay),
      description: `Accrued net salaries payable (${input.runCode}) — payment confirmation separate`,
    });
  }
  if (pit > 0n) {
    lines.push({
      accountId: input.accounts.pitPayableAccountId,
      debitOriginal: '0.00',
      creditOriginal: formatMinorUnits(pit),
      description: `Personal income tax withholding payable (${input.runCode})`,
    });
  }
  if (totalSsoPayable > 0n) {
    lines.push({
      accountId: input.accounts.ssoPayableAccountId,
      debitOriginal: '0.00',
      creditOriginal: formatMinorUnits(totalSsoPayable),
      description: `Social security payable — employee + employer (${input.runCode})`,
    });
  }
  if (otherDed > 0n) {
    lines.push({
      accountId: input.accounts.otherDeductionsPayableAccountId ?? input.accounts.netPayLiabilityAccountId,
      debitOriginal: '0.00',
      creditOriginal: formatMinorUnits(otherDed),
      description: `Other payroll deductions payable (${input.runCode})`,
    });
  }

  const check = validateDoubleEntryJournal({
    periodStatus: input.periodStatus,
    currencyCode: 'LAK',
    exchangeRate: '1',
    lines,
  });

  if (!check.valid) {
    return {
      valid: false,
      errorCode: check.errorCode,
      errorMessage: check.errorMessage,
      idempotencyKey,
      lines: [],
      totalDebitBase: formatMinorUnits(check.totalDebitBaseMinor),
      totalCreditBase: formatMinorUnits(check.totalCreditBaseMinor),
      outboxEvent: { topic: 'accounting.payroll.rejected', idempotencyKey, payloadJson: {} },
    };
  }

  return {
    valid: true,
    idempotencyKey,
    lines,
    totalDebitBase: formatMinorUnits(check.totalDebitBaseMinor),
    totalCreditBase: formatMinorUnits(check.totalCreditBaseMinor),
    outboxEvent: {
      topic: 'accounting.payroll.posted',
      idempotencyKey,
      payloadJson: {
        payrollRunId: input.payrollRunId,
        runCode: input.runCode,
        totalDebitBase: formatMinorUnits(check.totalDebitBaseMinor),
        totalCreditBase: formatMinorUnits(check.totalCreditBaseMinor),
        confidentialIndividualRowsOmitted: true,
      },
    },
  };
}

export function buildOperationalJournalPlan(input: {
  sourceEntityType:
    | 'CUSTOMER_INVOICE'
    | 'RECEIPT_ALLOCATION'
    | 'SUPPLIER_INVOICE'
    | 'PAYMENT'
    | 'STOCK_ADJUSTMENT';
  sourceEntityId: string;
  referenceNo: string;
  periodStatus: PeriodStatus;
  debitAccountId: string;
  creditAccountId: string;
  amountBase: string;
  currencyCode?: string;
  exchangeRate?: string;
  description: string;
  partnerType?: string;
  partnerId?: string;
}): {
  valid: boolean;
  errorCode?: string;
  errorMessage?: string;
  idempotencyKey: string;
  lines: JournalValidationLineInput[];
} {
  const idempotencyKey = buildIntegrationIdempotencyKey(input.sourceEntityType, input.sourceEntityId, 'PRIMARY');
  const lines: JournalValidationLineInput[] = [
    {
      accountId: input.debitAccountId,
      debitOriginal: input.amountBase,
      creditOriginal: '0.00',
      description: `${input.description} (${input.referenceNo})`,
      partnerType: input.partnerType,
      partnerId: input.partnerId,
    },
    {
      accountId: input.creditAccountId,
      debitOriginal: '0.00',
      creditOriginal: input.amountBase,
      description: `${input.description} (${input.referenceNo})`,
      partnerType: input.partnerType,
      partnerId: input.partnerId,
    },
  ];
  const check = validateDoubleEntryJournal({
    periodStatus: input.periodStatus,
    currencyCode: input.currencyCode ?? 'LAK',
    exchangeRate: input.exchangeRate ?? '1',
    lines,
  });
  return {
    valid: check.valid,
    errorCode: check.errorCode,
    errorMessage: check.errorMessage,
    idempotencyKey,
    lines: check.valid ? lines : [],
  };
}
