import type { ErpDataScope } from './erpPolicy.ts';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Financial Data Minimization DTOs & CSV Formula Neutralization.
 *
 * Ensures that:
 * 1. Encrypted ciphertext fields (`bankAccountEncrypted`, `accountNumberEncrypted`) NEVER leave the server.
 * 2. Confidential financial fields (customer credit limits, AR invoices/totals, supplier bank details)
 *    are stripped for roles lacking `erp.finance.read` or `erp.supplier.bank.read` (e.g., SUPER_ADMIN,
 *    FLY_ASH_SUPERVISOR, PROCUREMENT_OFFICER where restricted).
 * 3. CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
 */

export function toCustomerDto<
  T extends {
    creditLimitBase?: string;
    arAccountId?: string | null;
  },
>(row: T, scope: ErpDataScope): Omit<T, 'creditLimitBase' | 'arAccountId'> & {
  creditLimitBase?: string;
  arAccountId?: string | null;
  financialDataRedacted: boolean;
} {
  if (scope.canViewFinance) {
    return {
      ...row,
      financialDataRedacted: false,
    };
  }
  const { creditLimitBase: _c, arAccountId: _ar, ...safe } = row;
  return {
    ...safe,
    financialDataRedacted: true,
  };
}

export function toCustomer360Dto<
  TCustomer extends { creditLimitBase?: string; arAccountId?: string | null },
  TInvoice,
>(
  payload: {
    customer: TCustomer;
    contacts: unknown[];
    opportunities: unknown[];
    activities: unknown[];
    quotations: unknown[];
    salesOrders: unknown[];
    invoices: TInvoice[];
    summary: {
      totalInvoicedBase: string;
      totalOutstandingBase: string;
      openOpportunitiesCount: number;
    };
  },
  scope: ErpDataScope,
) {
  const safeCustomer = toCustomerDto(payload.customer, scope);
  if (scope.canViewFinance) {
    return {
      ...payload,
      customer: safeCustomer,
      financialDataRedacted: false,
    };
  }
  return {
    customer: safeCustomer,
    contacts: payload.contacts,
    opportunities: payload.opportunities,
    activities: payload.activities,
    quotations: payload.quotations,
    salesOrders: payload.salesOrders,
    invoices: [] as TInvoice[],
    summary: {
      openOpportunitiesCount: payload.summary.openOpportunitiesCount,
    },
    financialDataRedacted: true,
  };
}

export function toSupplierDto<
  T extends {
    bankAccountEncrypted?: string;
    bankName?: string;
    bankAccountMasked?: string;
    bankApprovedByUserId?: string | null;
    apAccountId?: string | null;
  },
>(row: T, scope: ErpDataScope) {
  const { bankAccountEncrypted: _enc, ...withoutEncrypted } = row;
  if (scope.canViewSupplierBank) {
    return {
      ...withoutEncrypted,
      bankDetailsRedacted: false,
    };
  }
  const {
    bankName: _bn,
    bankAccountMasked: _bm,
    bankApprovedByUserId: _ba,
    apAccountId: _ap,
    ...operationalOnly
  } = withoutEncrypted;
  return {
    ...operationalOnly,
    bankDetailsRedacted: true,
  };
}

export function toBankAccountDto<T extends { accountNumberEncrypted?: string }>(
  row: T,
): Omit<T, 'accountNumberEncrypted'> {
  const { accountNumberEncrypted: _enc, ...safe } = row;
  return safe;
}

const FORMULA_INJECTION_PREFIXES = new Set(['=', '+', '-', '@', '\t', '\r']);

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and applies strict RFC-4180 CSV quoting.
 * Any value whose leading character (after optional leading whitespace) is `=`, `+`, `-`, `@`, tab, or CR
 * is prefixed with a single quote `'` so Excel / LibreOffice / Google Sheets treat it strictly as text.
 * Exception: pure signed numeric literals like `-150000.00` are preserved safely only if they match
 * a strict decimal number pattern (cannot invoke functions or cell formulas).
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmedStart = raw.replace(/^ +/, '');
  const isStrictNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmedStart);

  let safe = raw;
  if (
    trimmedStart.length > 0 &&
    FORMULA_INJECTION_PREFIXES.has(trimmedStart[0]) &&
    !isStrictNegativeNumber
  ) {
    safe = `'${raw}`;
  } else if (raw.length > 0 && (raw[0] === '\t' || raw[0] === '\r')) {
    safe = `'${raw}`;
  }

  return `"${safe.replace(/"/g, '""')}"`;
}
