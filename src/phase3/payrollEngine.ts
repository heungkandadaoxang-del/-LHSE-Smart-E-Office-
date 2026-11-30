import { OrganizationTaxPayrollConfig } from '../db/schema.ts';
import { PayrollRunStatus } from './types.ts';

/**
 * LHSE Smart E-Office V3.0 — Exact Decimal Payroll Engine (BigInt Scaled Minor Units, Scale = 100)
 *
 * Guarantees (Section 19):
 * 1. ZERO IEEE-754 floating-point errors — all LAK currency calculations use exact BigInt minor units
 *    (1.00 LAK = 100n minor units) with banker's/half-up rounding strictly at explicit boundaries.
 * 2. Configurable effective-dated income tax brackets and social security caps/rates (NEVER hardcoded statutory rates).
 * 3. Supports base salary, taxable/non-taxable allowances, bonuses, verified attendance-reconciled OT,
 *    unpaid absence/leave deductions, employee/employer SSO, progressive PIT, and other deductions.
 * 4. Finalized / Paid payroll runs are immutable — corrections create auditable `payroll_adjustments` rows.
 * 5. Produces a clean Finance General Ledger journal adapter payload for Phase 4 Finance integration.
 */

const SCALE = 100n; // 2 decimal places

export function parseDecimalToCents(raw: string | number | null | undefined): bigint {
  if (raw === null || raw === undefined) return 0n;
  const str = String(raw).trim();
  if (!str) return 0n;
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  if (!/^\d+(\.\d+)?$/.test(unsigned)) {
    throw new Error(`Invalid decimal monetary value: "${raw}"`);
  }
  const [intPart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const thirdDigit = fracPart.length > 2 ? Number(fracPart[2]) : 0;
  let cents = BigInt(intPart) * SCALE + BigInt(paddedFrac);
  if (thirdDigit >= 5) cents += 1n;
  return negative ? -cents : cents;
}

export function formatCentsToDecimal(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / SCALE;
  const frac = abs % SCALE;
  return `${negative ? '-' : ''}${whole.toString()}.${frac.toString().padStart(2, '0')}`;
}

/**
 * Multiplies `cents` by a percentage (e.g., `5.5` -> 5.5%) using exact integer arithmetic (basis points * 100).
 * Half-up rounding at 0.5 cent.
 */
export function multiplyCentsByPercent(cents: bigint, ratePercent: number | string): bigint {
  if (cents <= 0n) return 0n;
  const rateScaled = parseDecimalToCents(ratePercent); // e.g., 5.50% -> 550n (meaning 550 / 10000)
  if (rateScaled <= 0n) return 0n;
  const numerator = cents * rateScaled;
  const denom = 10000n;
  return (numerator + denom / 2n) / denom;
}

/**
 * Exact BigInt division of cents by an integer/decimal divisor with half-up rounding.
 */
export function divideCentsByScaled(numeratorCents: bigint, divisorScaled: bigint): bigint {
  if (divisorScaled <= 0n) return 0n;
  const scaledNum = numeratorCents * SCALE;
  const half = divisorScaled / 2n;
  return numeratorCents >= 0n
    ? (scaledNum + half) / divisorScaled
    : -((-scaledNum + half) / divisorScaled);
}

export interface PayrollComponentInput {
  componentCode: string;
  nameLo: string;
  nameEn: string;
  componentType: 'ALLOWANCE' | 'BONUS' | 'DEDUCTION';
  amountLak: string | number;
  isTaxable: boolean;
  isSsoEligible: boolean;
}

export interface VerifiedOtInput {
  verifiedHours: string | number;
  rateMultiplier: string | number;
  rateCategory: string;
}

export interface EmployeePayrollInput {
  employeeId: string;
  employeeCode: string;
  officeId: string;
  departmentId: string;
  baseSalaryLak: string | number;
  workingDaysPerMonth: number;
  workingHoursPerDay: string | number;
  unpaidAbsenceDays: string | number;
  workedDays: string | number;
  ssoCapLak: string | number;
  ssoEmployeeRatePercent: string | number;
  ssoEmployerRatePercent: string | number;
  components: PayrollComponentInput[];
  verifiedOvertimes: VerifiedOtInput[];
  pitBracketsLak: OrganizationTaxPayrollConfig['pitBracketsLak'];
}

export interface ComputedPayrollDetailLine {
  lineCode: string;
  labelLo: string;
  labelEn: string;
  lineType: 'EARNING' | 'DEDUCTION' | 'TAX' | 'SSO_EMPLOYEE' | 'SSO_EMPLOYER';
  amountLak: string;
  formulaNotes: string;
}

export interface ComputedEmployeePayslip {
  employeeId: string;
  baseSalaryLak: string;
  allowancesLak: string;
  overtimeLak: string;
  bonusLak: string;
  grossPayLak: string;
  absenceDeductionLak: string;
  otherDeductionsLak: string;
  ssoEmployeeLak: string;
  ssoEmployerLak: string;
  taxableIncomeLak: string;
  incomeTaxLak: string;
  totalDeductionsLak: string;
  netPayLak: string;
  workedDays: string;
  unpaidLeaveDays: string;
  verifiedOtHours: string;
  details: ComputedPayrollDetailLine[];
}

/**
 * Progressive Personal Income Tax calculation strictly from configurable brackets (NO hardcoded rates).
 * Expects brackets sorted ascending by `upToLak`, with final bracket having `upToLak: null`.
 */
export function calculateProgressiveIncomeTaxCents(
  taxableIncomeCents: bigint,
  brackets: OrganizationTaxPayrollConfig['pitBracketsLak'],
): bigint {
  if (taxableIncomeCents <= 0n || !brackets || brackets.length === 0) return 0n;

  const sorted = [...brackets].sort((a, b) => {
    if (a.upToLak === null) return 1;
    if (b.upToLak === null) return -1;
    return a.upToLak - b.upToLak;
  });

  let totalTaxCents = 0n;
  let lowerBoundCents = 0n;

  for (const bracket of sorted) {
    if (taxableIncomeCents <= lowerBoundCents) break;
    const upperBoundCents = bracket.upToLak === null ? taxableIncomeCents : parseDecimalToCents(bracket.upToLak);
    const sliceTop = taxableIncomeCents < upperBoundCents ? taxableIncomeCents : upperBoundCents;
    if (sliceTop > lowerBoundCents) {
      const sliceAmount = sliceTop - lowerBoundCents;
      totalTaxCents += multiplyCentsByPercent(sliceAmount, bracket.ratePercent);
    }
    lowerBoundCents = upperBoundCents;
  }

  return totalTaxCents;
}

/**
 * Computes a complete, deterministic, zero-float-drift employee payslip.
 */
export function calculateEmployeePayslip(input: EmployeePayrollInput): ComputedEmployeePayslip {
  const details: ComputedPayrollDetailLine[] = [];

  const baseSalaryCents = parseDecimalToCents(input.baseSalaryLak);
  const workingDays = Math.max(1, input.workingDaysPerMonth || 22);
  const workingHoursPerDayScaled = parseDecimalToCents(input.workingHoursPerDay || 8); // e.g., 800n
  const totalMonthlyHoursScaled = BigInt(workingDays) * workingHoursPerDayScaled; // e.g., 22 * 800 = 17600n

  details.push({
    lineCode: 'BASE_SALARY',
    labelLo: 'ເງິນເດືອນພື້ນຖານ',
    labelEn: 'Base Salary',
    lineType: 'EARNING',
    amountLak: formatCentsToDecimal(baseSalaryCents),
    formulaNotes: `${workingDays} working days/month`,
  });

  // Allowances, bonuses, and other deductions
  let allowancesCents = 0n;
  let bonusCents = 0n;
  let otherDeductionsCents = 0n;
  let taxableComponentsCents = 0n;
  let ssoEligibleAllowancesCents = 0n;

  for (const comp of input.components) {
    const amt = parseDecimalToCents(comp.amountLak);
    if (amt <= 0n) continue;
    if (comp.componentType === 'ALLOWANCE') {
      allowancesCents += amt;
      if (comp.isTaxable) taxableComponentsCents += amt;
      if (comp.isSsoEligible) ssoEligibleAllowancesCents += amt;
      details.push({
        lineCode: comp.componentCode,
        labelLo: comp.nameLo,
        labelEn: comp.nameEn,
        lineType: 'EARNING',
        amountLak: formatCentsToDecimal(amt),
        formulaNotes: comp.isTaxable ? 'Taxable allowance' : 'Non-taxable allowance',
      });
    } else if (comp.componentType === 'BONUS') {
      bonusCents += amt;
      if (comp.isTaxable) taxableComponentsCents += amt;
      details.push({
        lineCode: comp.componentCode,
        labelLo: comp.nameLo,
        labelEn: comp.nameEn,
        lineType: 'EARNING',
        amountLak: formatCentsToDecimal(amt),
        formulaNotes: 'Bonus',
      });
    } else if (comp.componentType === 'DEDUCTION') {
      otherDeductionsCents += amt;
      details.push({
        lineCode: comp.componentCode,
        labelLo: comp.nameLo,
        labelEn: comp.nameEn,
        lineType: 'DEDUCTION',
        amountLak: formatCentsToDecimal(amt),
        formulaNotes: 'Scheduled deduction',
      });
    }
  }

  // Verified Overtime (hourlyBase = baseSalary / (workingDays * workingHoursPerDay))
  let overtimeCents = 0n;
  let totalVerifiedOtScaled = 0n;
  for (const ot of input.verifiedOvertimes) {
    const hrsScaled = parseDecimalToCents(ot.verifiedHours);
    const multScaled = parseDecimalToCents(ot.rateMultiplier);
    if (hrsScaled <= 0n || multScaled <= 0n) continue;
    totalVerifiedOtScaled += hrsScaled;
    // Exact: baseSalaryCents * hrsScaled * multScaled / (totalMonthlyHoursScaled * 100)
    const denom = totalMonthlyHoursScaled * SCALE;
    const otPayCents = denom > 0n ? (baseSalaryCents * hrsScaled * multScaled + denom / 2n) / denom : 0n;
    overtimeCents += otPayCents;
    details.push({
      lineCode: `OT_${ot.rateCategory}`,
      labelLo: `ຄ່າລ່ວງເວລາ (${ot.rateCategory})`,
      labelEn: `Verified Overtime (${ot.rateCategory})`,
      lineType: 'EARNING',
      amountLak: formatCentsToDecimal(otPayCents),
      formulaNotes: `${formatCentsToDecimal(hrsScaled)} hrs × ${formatCentsToDecimal(multScaled)}x`,
    });
  }

  // Unpaid Absence / Unpaid Leave Deduction
  const unpaidDaysScaled = parseDecimalToCents(input.unpaidAbsenceDays);
  let absenceDeductionCents = 0n;
  if (unpaidDaysScaled > 0n) {
    const denom = BigInt(workingDays) * SCALE;
    absenceDeductionCents = (baseSalaryCents * unpaidDaysScaled + denom / 2n) / denom;
    details.push({
      lineCode: 'ABSENCE_DEDUCTION',
      labelLo: 'ຫັກຂາດວຽກ / ລາພັກບໍ່ຮັບເງິນເດືອນ',
      labelEn: 'Unpaid Absence / Leave Deduction',
      lineType: 'DEDUCTION',
      amountLak: formatCentsToDecimal(absenceDeductionCents),
      formulaNotes: `${formatCentsToDecimal(unpaidDaysScaled)} / ${workingDays} days`,
    });
  }

  // Gross Pay
  const grossPayCents = baseSalaryCents + allowancesCents + overtimeCents + bonusCents;

  // Social Security (capped at configurable ssoCapLak)
  const ssoCapCents = parseDecimalToCents(input.ssoCapLak);
  const ssoBaseUncapped = baseSalaryCents + ssoEligibleAllowancesCents - absenceDeductionCents;
  const ssoBasePositive = ssoBaseUncapped > 0n ? ssoBaseUncapped : 0n;
  const ssoContributableCents = ssoCapCents > 0n && ssoBasePositive > ssoCapCents ? ssoCapCents : ssoBasePositive;

  const ssoEmployeeCents = multiplyCentsByPercent(ssoContributableCents, input.ssoEmployeeRatePercent);
  const ssoEmployerCents = multiplyCentsByPercent(ssoContributableCents, input.ssoEmployerRatePercent);

  if (ssoEmployeeCents > 0n) {
    details.push({
      lineCode: 'SSO_EMPLOYEE',
      labelLo: `ປະກັນສັງຄົມ (ພະນັກງານ ${input.ssoEmployeeRatePercent}%)`,
      labelEn: `Social Security Employee (${input.ssoEmployeeRatePercent}%)`,
      lineType: 'SSO_EMPLOYEE',
      amountLak: formatCentsToDecimal(ssoEmployeeCents),
      formulaNotes: `Base ${formatCentsToDecimal(ssoContributableCents)} LAK`,
    });
  }
  if (ssoEmployerCents > 0n) {
    details.push({
      lineCode: 'SSO_EMPLOYER',
      labelLo: `ປະກັນສັງຄົມ (ນາຍຈ້າງ ${input.ssoEmployerRatePercent}%)`,
      labelEn: `Social Security Employer (${input.ssoEmployerRatePercent}%)`,
      lineType: 'SSO_EMPLOYER',
      amountLak: formatCentsToDecimal(ssoEmployerCents),
      formulaNotes: `Employer contribution on ${formatCentsToDecimal(ssoContributableCents)} LAK`,
    });
  }

  // Taxable Income = Base - Absence + Taxable Allowances/Bonuses + Verified OT - Employee SSO
  const rawTaxable = baseSalaryCents - absenceDeductionCents + taxableComponentsCents + overtimeCents - ssoEmployeeCents;
  const taxableIncomeCents = rawTaxable > 0n ? rawTaxable : 0n;
  const incomeTaxCents = calculateProgressiveIncomeTaxCents(taxableIncomeCents, input.pitBracketsLak);

  if (incomeTaxCents > 0n) {
    details.push({
      lineCode: 'INCOME_TAX_PIT',
      labelLo: 'ອາກອນລາຍໄດ້ສ່ວນບຸກຄົນ (PIT)',
      labelEn: 'Personal Income Tax (Progressive)',
      lineType: 'TAX',
      amountLak: formatCentsToDecimal(incomeTaxCents),
      formulaNotes: `Taxable base ${formatCentsToDecimal(taxableIncomeCents)} LAK`,
    });
  }

  const totalDeductionsCents = absenceDeductionCents + otherDeductionsCents + ssoEmployeeCents + incomeTaxCents;
  const netPayCents = grossPayCents - totalDeductionsCents;

  return {
    employeeId: input.employeeId,
    baseSalaryLak: formatCentsToDecimal(baseSalaryCents),
    allowancesLak: formatCentsToDecimal(allowancesCents),
    overtimeLak: formatCentsToDecimal(overtimeCents),
    bonusLak: formatCentsToDecimal(bonusCents),
    grossPayLak: formatCentsToDecimal(grossPayCents),
    absenceDeductionLak: formatCentsToDecimal(absenceDeductionCents),
    otherDeductionsLak: formatCentsToDecimal(otherDeductionsCents),
    ssoEmployeeLak: formatCentsToDecimal(ssoEmployeeCents),
    ssoEmployerLak: formatCentsToDecimal(ssoEmployerCents),
    taxableIncomeLak: formatCentsToDecimal(taxableIncomeCents),
    incomeTaxLak: formatCentsToDecimal(incomeTaxCents),
    totalDeductionsLak: formatCentsToDecimal(totalDeductionsCents),
    netPayLak: formatCentsToDecimal(netPayCents),
    workedDays: formatCentsToDecimal(parseDecimalToCents(input.workedDays)),
    unpaidLeaveDays: formatCentsToDecimal(unpaidDaysScaled),
    verifiedOtHours: formatCentsToDecimal(totalVerifiedOtScaled),
    details,
  };
}

/**
 * Aggregates run-level totals using exact BigInt summation and generates the balanced
 * double-entry Finance Journal integration adapter payload (Debits === Credits strictly!).
 */
export function aggregatePayrollRunTotals(
  runCode: string,
  periodCode: string,
  items: ComputedEmployeePayslip[],
) {
  let totalGross = 0n;
  let totalDeductions = 0n;
  let totalTax = 0n;
  let totalSsoEmployee = 0n;
  let totalSsoEmployer = 0n;
  let totalNet = 0n;
  let totalAbsenceAndOther = 0n;

  for (const item of items) {
    totalGross += parseDecimalToCents(item.grossPayLak);
    totalDeductions += parseDecimalToCents(item.totalDeductionsLak);
    totalTax += parseDecimalToCents(item.incomeTaxLak);
    totalSsoEmployee += parseDecimalToCents(item.ssoEmployeeLak);
    totalSsoEmployer += parseDecimalToCents(item.ssoEmployerLak);
    totalNet += parseDecimalToCents(item.netPayLak);
    totalAbsenceAndOther +=
      parseDecimalToCents(item.absenceDeductionLak) + parseDecimalToCents(item.otherDeductionsLak);
  }

  // Balanced Double-Entry Finance Journal Adapter Payload (ready for Phase 4 Finance General Ledger)
  const netWageExpense = totalGross - totalAbsenceAndOther;
  const totalDebit = netWageExpense + totalSsoEmployer;
  const totalCredit = totalNet + totalTax + totalSsoEmployee + totalSsoEmployer;

  const financeJournalPayload = {
    adapterVersion: 'LHSE-FIN-PAYROLL-V1',
    runCode,
    periodCode,
    currency: 'LAK',
    balanced: totalDebit === totalCredit,
    totalDebitLak: formatCentsToDecimal(totalDebit),
    totalCreditLak: formatCentsToDecimal(totalCredit),
    entries: [
      { accountCode: '6110-SALARIES', side: 'DEBIT', labelEn: 'Salaries, Allowances & Overtime Expense', amountLak: formatCentsToDecimal(netWageExpense) },
      { accountCode: '6120-SSO-ER', side: 'DEBIT', labelEn: 'Employer Social Security Contribution Expense', amountLak: formatCentsToDecimal(totalSsoEmployer) },
      { accountCode: '2110-SAL-PAYABLE', side: 'CREDIT', labelEn: 'Net Salaries Payable to Employees', amountLak: formatCentsToDecimal(totalNet) },
      { accountCode: '2120-PIT-PAYABLE', side: 'CREDIT', labelEn: 'Personal Income Tax Withholding Payable', amountLak: formatCentsToDecimal(totalTax) },
      { accountCode: '2130-SSO-PAYABLE', side: 'CREDIT', labelEn: 'Social Security Payable (Employee + Employer)', amountLak: formatCentsToDecimal(totalSsoEmployee + totalSsoEmployer) },
    ],
  };

  return {
    employeeCount: items.length,
    totalGrossLak: formatCentsToDecimal(totalGross),
    totalDeductionsLak: formatCentsToDecimal(totalDeductions),
    totalTaxLak: formatCentsToDecimal(totalTax),
    totalSsoEmployeeLak: formatCentsToDecimal(totalSsoEmployee),
    totalSsoEmployerLak: formatCentsToDecimal(totalSsoEmployer),
    totalNetLak: formatCentsToDecimal(totalNet),
    financeJournalPayload,
  };
}

export function isPayrollRunImmutable(status: PayrollRunStatus): boolean {
  return status === 'FINALIZED' || status === 'PAID';
}
