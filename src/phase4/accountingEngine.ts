import { AccountType, JournalLineRecord, PeriodStatus } from './types.ts';

/**
 * LHSE Smart E-Office Enterprise V4.0 — Pure BigInt Double-Entry Accounting & Reporting Engine.
 *
 * Guarantees:
 * - Zero IEEE-754 floating-point drift: ALL monetary values are converted to integer minor units (scale 100n = 2 decimal places).
 * - Strict double-entry invariant: SUM(debitBase) === SUM(creditBase) > 0n for every posted journal entry.
 * - Locked / Closed accounting periods strictly reject posting.
 * - Posted journals are immutable; corrections require an explicit balanced reversal journal with reason.
 * - CSV/Excel report export neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
 */

const SCALE = 100n;
const QTY_SCALE = 10000n; // 4 decimal places for quantities (tonnes/kg)
const RATE_SCALE = 1000000n; // 6 decimal places for FX rates

export function parseScaledBigInt(raw: string | number | bigint | null | undefined, decimals: number): bigint {
  if (typeof raw === 'bigint') return raw;
  const text = String(raw ?? '0').trim().replace(/,/g, '');
  if (text === '' || text === '-' || text === '+') return 0n;
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new Error(`Invalid numeric value: "${raw}"`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracRaw = match[3] ?? '';
  const fracPadded = fracRaw.padEnd(decimals, '0').slice(0, decimals);
  const nextDigit = fracRaw.length > decimals ? Number(fracRaw[decimals]) : 0;
  let scaled = whole * 10n ** BigInt(decimals) + BigInt(fracPadded || '0');
  if (nextDigit >= 5) {
    scaled += 1n;
  }
  return sign * scaled;
}

export function formatScaledBigInt(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const divisor = 10n ** BigInt(decimals);
  const whole = abs / divisor;
  const frac = (abs % divisor).toString().padStart(decimals, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function parseMinorUnits(raw: string | number | bigint | null | undefined): bigint {
  return parseScaledBigInt(raw, 2);
}

export function formatMinorUnits(minor: bigint): string {
  return formatScaledBigInt(minor, 2);
}

export function parseQuantityUnits(raw: string | number | bigint | null | undefined): bigint {
  return parseScaledBigInt(raw, 4);
}

export function formatQuantityUnits(qty: bigint): string {
  return formatScaledBigInt(qty, 4);
}

export function convertToBaseMinorUnits(amountOriginal: string | number, exchangeRate: string | number): bigint {
  const origMinor = parseMinorUnits(amountOriginal);
  const rateScaled = parseScaledBigInt(exchangeRate, 6);
  if (rateScaled <= 0n) {
    throw new Error('Exchange rate must be greater than zero.');
  }
  const numerator = origMinor * rateScaled;
  const half = RATE_SCALE / 2n;
  return numerator >= 0n ? (numerator + half) / RATE_SCALE : (numerator - half) / RATE_SCALE;
}

export function computeLineTotalMinorUnits(
  quantity: string | number,
  unitPrice: string | number,
  taxRatePercent: string | number = '0',
): { subtotalMinor: bigint; taxMinor: bigint; totalMinor: bigint } {
  const qty = parseQuantityUnits(quantity);
  const price = parseMinorUnits(unitPrice);
  const taxPct = parseMinorUnits(taxRatePercent); // e.g. 10.00% -> 1000n

  if (qty < 0n || price < 0n || taxPct < 0n) {
    throw new Error('Quantity, unit price, and tax rate cannot be negative.');
  }

  const subNumerator = qty * price;
  const subtotalMinor = (subNumerator + QTY_SCALE / 2n) / QTY_SCALE;

  const taxDivisor = 100n * SCALE; // 10000n
  const taxMinor = (subtotalMinor * taxPct + taxDivisor / 2n) / taxDivisor;

  return {
    subtotalMinor,
    taxMinor,
    totalMinor: subtotalMinor + taxMinor,
  };
}

export interface JournalValidationLineInput {
  accountId: string;
  isPostingAccount?: boolean;
  accountActive?: boolean;
  currencyCode?: string;
  exchangeRate?: string | number;
  debitOriginal: string | number;
  creditOriginal: string | number;
  costCenterId?: string | null;
  departmentId?: string | null;
  officeId?: string | null;
  description?: string;
  partnerType?: string;
  partnerId?: string;
}

export interface JournalValidationResult {
  valid: boolean;
  errorCode?:
    | 'PERIOD_LOCKED'
    | 'INSUFFICIENT_LINES'
    | 'NON_POSTING_ACCOUNT'
    | 'INACTIVE_ACCOUNT'
    | 'NEGATIVE_AMOUNT'
    | 'BOTH_DEBIT_AND_CREDIT'
    | 'ZERO_LINE'
    | 'UNBALANCED_JOURNAL'
    | 'ZERO_TOTAL';
  errorMessage?: string;
  totalDebitBaseMinor: bigint;
  totalCreditBaseMinor: bigint;
  normalizedLines: JournalLineRecord[];
}

export function validateDoubleEntryJournal(input: {
  periodStatus: PeriodStatus;
  currencyCode: string;
  exchangeRate: string | number;
  lines: JournalValidationLineInput[];
}): JournalValidationResult {
  if (input.periodStatus !== 'OPEN') {
    return {
      valid: false,
      errorCode: 'PERIOD_LOCKED',
      errorMessage: `Accounting period is ${input.periodStatus}. Posting to closed or locked periods is prohibited.`,
      totalDebitBaseMinor: 0n,
      totalCreditBaseMinor: 0n,
      normalizedLines: [],
    };
  }

  if (!Array.isArray(input.lines) || input.lines.length < 2) {
    return {
      valid: false,
      errorCode: 'INSUFFICIENT_LINES',
      errorMessage: 'Double-entry journal requires at least two lines.',
      totalDebitBaseMinor: 0n,
      totalCreditBaseMinor: 0n,
      normalizedLines: [],
    };
  }

  let totalDebitBaseMinor = 0n;
  let totalCreditBaseMinor = 0n;
  const normalizedLines: JournalLineRecord[] = [];

  for (let i = 0; i < input.lines.length; i += 1) {
    const line = input.lines[i];
    if (line.isPostingAccount === false) {
      return {
        valid: false,
        errorCode: 'NON_POSTING_ACCOUNT',
        errorMessage: `Line ${i + 1} references a non-posting header account.`,
        totalDebitBaseMinor,
        totalCreditBaseMinor,
        normalizedLines: [],
      };
    }
    if (line.accountActive === false) {
      return {
        valid: false,
        errorCode: 'INACTIVE_ACCOUNT',
        errorMessage: `Line ${i + 1} references an inactive account.`,
        totalDebitBaseMinor,
        totalCreditBaseMinor,
        normalizedLines: [],
      };
    }

    const debitOrig = parseMinorUnits(line.debitOriginal);
    const creditOrig = parseMinorUnits(line.creditOriginal);

    if (debitOrig < 0n || creditOrig < 0n) {
      return {
        valid: false,
        errorCode: 'NEGATIVE_AMOUNT',
        errorMessage: `Line ${i + 1} contains a negative debit or credit amount.`,
        totalDebitBaseMinor,
        totalCreditBaseMinor,
        normalizedLines: [],
      };
    }
    if (debitOrig > 0n && creditOrig > 0n) {
      return {
        valid: false,
        errorCode: 'BOTH_DEBIT_AND_CREDIT',
        errorMessage: `Line ${i + 1} cannot have both debit and credit values simultaneously.`,
        totalDebitBaseMinor,
        totalCreditBaseMinor,
        normalizedLines: [],
      };
    }
    if (debitOrig === 0n && creditOrig === 0n) {
      return {
        valid: false,
        errorCode: 'ZERO_LINE',
        errorMessage: `Line ${i + 1} must have a positive debit or credit amount.`,
        totalDebitBaseMinor,
        totalCreditBaseMinor,
        normalizedLines: [],
      };
    }

    const rate = line.exchangeRate ?? input.exchangeRate;
    const debitBase = convertToBaseMinorUnits(formatMinorUnits(debitOrig), rate);
    const creditBase = convertToBaseMinorUnits(formatMinorUnits(creditOrig), rate);

    totalDebitBaseMinor += debitBase;
    totalCreditBaseMinor += creditBase;

    normalizedLines.push({
      lineNumber: i + 1,
      accountId: line.accountId,
      costCenterId: line.costCenterId ?? null,
      departmentId: line.departmentId ?? null,
      officeId: line.officeId ?? null,
      currencyCode: (line.currencyCode ?? input.currencyCode).toUpperCase(),
      exchangeRate: formatScaledBigInt(parseScaledBigInt(rate, 6), 6),
      debitOriginal: formatMinorUnits(debitOrig),
      creditOriginal: formatMinorUnits(creditOrig),
      debitBase: formatMinorUnits(debitBase),
      creditBase: formatMinorUnits(creditBase),
      description: line.description?.trim() ?? '',
      partnerType: line.partnerType ?? '',
      partnerId: line.partnerId ?? '',
    });
  }

  if (totalDebitBaseMinor === 0n) {
    return {
      valid: false,
      errorCode: 'ZERO_TOTAL',
      errorMessage: 'Journal total must be greater than zero.',
      totalDebitBaseMinor,
      totalCreditBaseMinor,
      normalizedLines: [],
    };
  }

  if (totalDebitBaseMinor !== totalCreditBaseMinor) {
    return {
      valid: false,
      errorCode: 'UNBALANCED_JOURNAL',
      errorMessage: `Unbalanced journal entry: Debit (${formatMinorUnits(totalDebitBaseMinor)}) !== Credit (${formatMinorUnits(totalCreditBaseMinor)}).`,
      totalDebitBaseMinor,
      totalCreditBaseMinor,
      normalizedLines: [],
    };
  }

  return {
    valid: true,
    totalDebitBaseMinor,
    totalCreditBaseMinor,
    normalizedLines,
  };
}

export function buildReversalJournalLines(originalLines: JournalLineRecord[]): JournalValidationLineInput[] {
  return originalLines.map((line) => ({
    accountId: line.accountId,
    costCenterId: line.costCenterId ?? null,
    departmentId: line.departmentId ?? null,
    officeId: line.officeId ?? null,
    currencyCode: line.currencyCode,
    exchangeRate: line.exchangeRate,
    debitOriginal: line.creditOriginal,
    creditOriginal: line.debitOriginal,
    description: `Reversal: ${line.description}`.trim(),
    partnerType: line.partnerType,
    partnerId: line.partnerId,
  }));
}

export interface TrialBalanceRow {
  accountId: string;
  accountCode: string;
  nameLo: string;
  nameEn: string;
  accountType: AccountType;
  totalDebitBase: string;
  totalCreditBase: string;
  closingDebitBase: string;
  closingCreditBase: string;
  netBalanceBase: string;
}

export function computeTrialBalance(
  accounts: Array<{
    id: string;
    accountCode: string;
    nameLo: string;
    nameEn: string;
    accountType: AccountType;
    normalBalance: 'DEBIT' | 'CREDIT';
  }>,
  postedLines: Array<{ accountId: string; debitBase: string; creditBase: string }>,
): {
  rows: TrialBalanceRow[];
  grandTotalDebitBase: string;
  grandTotalCreditBase: string;
  isBalanced: boolean;
} {
  const agg = new Map<string, { debit: bigint; credit: bigint }>();
  for (const line of postedLines) {
    const cur = agg.get(line.accountId) ?? { debit: 0n, credit: 0n };
    cur.debit += parseMinorUnits(line.debitBase);
    cur.credit += parseMinorUnits(line.creditBase);
    agg.set(line.accountId, cur);
  }

  let grandDebit = 0n;
  let grandCredit = 0n;
  const rows: TrialBalanceRow[] = [];

  for (const acc of accounts) {
    const sums = agg.get(acc.id);
    if (!sums || (sums.debit === 0n && sums.credit === 0n)) continue;
    grandDebit += sums.debit;
    grandCredit += sums.credit;
    const netDrMinusCr = sums.debit - sums.credit;
    const closingDebit = netDrMinusCr > 0n ? netDrMinusCr : 0n;
    const closingCredit = netDrMinusCr < 0n ? -netDrMinusCr : 0n;
    const normalNet = acc.normalBalance === 'DEBIT' ? netDrMinusCr : -netDrMinusCr;
    rows.push({
      accountId: acc.id,
      accountCode: acc.accountCode,
      nameLo: acc.nameLo,
      nameEn: acc.nameEn,
      accountType: acc.accountType,
      totalDebitBase: formatMinorUnits(sums.debit),
      totalCreditBase: formatMinorUnits(sums.credit),
      closingDebitBase: formatMinorUnits(closingDebit),
      closingCreditBase: formatMinorUnits(closingCredit),
      netBalanceBase: formatMinorUnits(normalNet),
    });
  }

  rows.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  return {
    rows,
    grandTotalDebitBase: formatMinorUnits(grandDebit),
    grandTotalCreditBase: formatMinorUnits(grandCredit),
    isBalanced: grandDebit === grandCredit,
  };
}

export function computeAgingBucket(
  dueDateIso: string,
  asOfDateIso: string,
): 'CURRENT' | 'DAYS_1_30' | 'DAYS_31_60' | 'DAYS_61_90' | 'DAYS_90_PLUS' {
  const due = Date.parse(`${dueDateIso}T00:00:00Z`);
  const asOf = Date.parse(`${asOfDateIso}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(asOf)) return 'CURRENT';
  const diffDays = Math.floor((asOf - due) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return 'CURRENT';
  if (diffDays <= 30) return 'DAYS_1_30';
  if (diffDays <= 60) return 'DAYS_31_60';
  if (diffDays <= 90) return 'DAYS_61_90';
  return 'DAYS_90_PLUS';
}

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '');
  const trimmedStart = raw.replace(/^\s+/, '');
  const safe = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}
