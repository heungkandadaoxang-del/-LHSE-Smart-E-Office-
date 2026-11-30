import {
  formatMinorUnits,
  formatQuantityUnits,
  parseMinorUnits,
  parseQuantityUnits,
} from './accountingEngine.ts';

/**
 * LHSE Smart E-Office Enterprise V4.0 — Pure Budget Control, 3-Way Match, Allocation & Inventory Control Engine.
 *
 * Guarantees:
 * - Budget checks prevent overcommitment without double-counting reservations -> commitments -> actuals.
 * - 3-Way Match (`PO -> GRN -> Supplier Invoice`) blocks mismatched invoices unless an auditable exception is approved.
 * - AR/AP partial allocations never exceed remaining invoice outstanding balance.
 * - Inventory balance changes ALWAYS flow through an authoritative movement ledger and block negative stock by default.
 * - Weighted-average cost recalculates deterministically using BigInt integer math.
 */

// --- 1. BUDGET RESERVATION, COMMITMENT & CONSUMPTION ENGINE ---

export interface BudgetLineBalanceState {
  allocatedBase: string;
  revisedBase: string;
  reservedBase: string;
  committedBase: string;
  actualBase: string;
}

export function computeBudgetAvailableMinor(state: BudgetLineBalanceState): {
  effectiveBudgetMinor: bigint;
  utilizedMinor: bigint;
  availableMinor: bigint;
} {
  const allocated = parseMinorUnits(state.allocatedBase);
  const revised = parseMinorUnits(state.revisedBase);
  const reserved = parseMinorUnits(state.reservedBase);
  const committed = parseMinorUnits(state.committedBase);
  const actual = parseMinorUnits(state.actualBase);
  const effectiveBudgetMinor = revised > 0n ? revised : allocated;
  // Mutually exclusive lifecycle stages: RESERVED (PR) -> COMMITTED (PO) -> ACTUAL (Posted Invoice/Expense)
  const utilizedMinor = reserved + committed + actual;
  const availableMinor = effectiveBudgetMinor - utilizedMinor;
  return { effectiveBudgetMinor, utilizedMinor, availableMinor };
}

export function evaluateBudgetReservation(
  state: BudgetLineBalanceState,
  requestedAmountBase: string,
  allowAuthorizedOverride = false,
): {
  allowed: boolean;
  requiresOverride: boolean;
  availableBeforeBase: string;
  availableAfterBase: string;
  newReservedBase: string;
  reason: string;
} {
  const reqMinor = parseMinorUnits(requestedAmountBase);
  if (reqMinor <= 0n) {
    throw new Error('Budget reservation amount must be greater than zero.');
  }
  const { availableMinor } = computeBudgetAvailableMinor(state);
  const afterMinor = availableMinor - reqMinor;
  const newReservedMinor = parseMinorUnits(state.reservedBase) + reqMinor;

  if (afterMinor < 0n && !allowAuthorizedOverride) {
    return {
      allowed: false,
      requiresOverride: true,
      availableBeforeBase: formatMinorUnits(availableMinor),
      availableAfterBase: formatMinorUnits(afterMinor),
      newReservedBase: state.reservedBase,
      reason: `Insufficient budget: available ${formatMinorUnits(availableMinor)} < requested ${formatMinorUnits(reqMinor)}.`,
    };
  }

  return {
    allowed: true,
    requiresOverride: afterMinor < 0n,
    availableBeforeBase: formatMinorUnits(availableMinor),
    availableAfterBase: formatMinorUnits(afterMinor),
    newReservedBase: formatMinorUnits(newReservedMinor),
    reason: afterMinor < 0n ? 'Budget override authorized and logged.' : 'Budget reserved successfully.',
  };
}

/**
 * Transitions a budget reservation cleanly without double-counting:
 * - RELEASE: reduces `reserved` (or `committed`) back to available.
 * - COMMIT (PR -> PO): shifts amount from `reserved` into `committed`.
 * - CONSUME (PO/PR -> Actual Invoice): shifts amount from `committed`/`reserved` into `actual`.
 */
export function transitionBudgetStage(
  state: BudgetLineBalanceState,
  fromStage: 'RESERVED' | 'COMMITTED',
  action: 'RELEASE' | 'COMMIT' | 'CONSUME',
  amountBase: string,
): BudgetLineBalanceState {
  const amt = parseMinorUnits(amountBase);
  if (amt <= 0n) throw new Error('Transition amount must be positive.');
  let reserved = parseMinorUnits(state.reservedBase);
  let committed = parseMinorUnits(state.committedBase);
  let actual = parseMinorUnits(state.actualBase);

  if (fromStage === 'RESERVED') {
    reserved = reserved >= amt ? reserved - amt : 0n;
  } else {
    committed = committed >= amt ? committed - amt : 0n;
  }

  if (action === 'COMMIT') {
    committed += amt;
  } else if (action === 'CONSUME') {
    actual += amt;
  }

  return {
    allocatedBase: state.allocatedBase,
    revisedBase: state.revisedBase,
    reservedBase: formatMinorUnits(reserved),
    committedBase: formatMinorUnits(committed),
    actualBase: formatMinorUnits(actual),
  };
}

// --- 2. PROCUREMENT 3-WAY MATCH ENGINE (PO -> GRN -> SUPPLIER INVOICE) ---

export interface ThreeWayMatchInput {
  poQuantity: string;
  poTotalBase: string;
  grnAcceptedQuantity: string;
  grnTotalBase: string;
  invoiceQuantity: string;
  invoiceTotalBase: string;
  hasGoodsReceipt: boolean;
  tolerancePercent?: number; // Default 0% strict match unless configured
}

export interface ThreeWayMatchEvaluation {
  matched: boolean;
  matchResult: 'MATCHED' | 'MISSING_GRN' | 'QUANTITY_MISMATCH' | 'PRICE_MISMATCH';
  quantityVariance: string;
  amountVarianceBase: string;
  detail: string;
}

export function evaluateThreeWayMatch(input: ThreeWayMatchInput): ThreeWayMatchEvaluation {
  if (!input.hasGoodsReceipt) {
    return {
      matched: false,
      matchResult: 'MISSING_GRN',
      quantityVariance: formatQuantityUnits(parseQuantityUnits(input.invoiceQuantity)),
      amountVarianceBase: input.invoiceTotalBase,
      detail: '3-Way Match blocked: Goods Receipt Note (GRN) is missing for this Purchase Order.',
    };
  }

  const grnQty = parseQuantityUnits(input.grnAcceptedQuantity);
  const invQty = parseQuantityUnits(input.invoiceQuantity);
  const qtyVar = invQty - grnQty;

  const poTotal = parseMinorUnits(input.poTotalBase);
  const grnTotal = parseMinorUnits(input.grnTotalBase);
  const invTotal = parseMinorUnits(input.invoiceTotalBase);
  const expectedTotal = grnTotal > 0n ? grnTotal : poTotal;
  const amountVar = invTotal - expectedTotal;

  if (qtyVar > 0n) {
    return {
      matched: false,
      matchResult: 'QUANTITY_MISMATCH',
      quantityVariance: formatQuantityUnits(qtyVar),
      amountVarianceBase: formatMinorUnits(amountVar),
      detail: `Invoiced quantity (${formatQuantityUnits(invQty)}) exceeds GRN accepted quantity (${formatQuantityUnits(grnQty)}).`,
    };
  }

  const tolPct = BigInt(Math.max(0, Math.round((input.tolerancePercent ?? 0) * 100)));
  const maxAllowedVariance = (expectedTotal * tolPct) / 10000n;
  const absAmountVar = amountVar < 0n ? -amountVar : amountVar;

  if (absAmountVar > maxAllowedVariance) {
    return {
      matched: false,
      matchResult: 'PRICE_MISMATCH',
      quantityVariance: formatQuantityUnits(qtyVar),
      amountVarianceBase: formatMinorUnits(amountVar),
      detail: `Invoice amount (${formatMinorUnits(invTotal)}) diverges from PO/GRN (${formatMinorUnits(expectedTotal)}) by ${formatMinorUnits(amountVar)}.`,
    };
  }

  return {
    matched: true,
    matchResult: 'MATCHED',
    quantityVariance: formatQuantityUnits(qtyVar),
    amountVarianceBase: formatMinorUnits(amountVar),
    detail: '3-Way Match verified: PO, Goods Receipt, and Supplier Invoice align within tolerance.',
  };
}

// --- 3. AR / AP PARTIAL PAYMENT ALLOCATION VALIDATOR ---

export function evaluatePaymentAllocation(input: {
  invoiceTotalBase: string;
  alreadyPaidBase: string;
  newAllocationBase: string;
}): {
  valid: boolean;
  newPaidBase: string;
  newOutstandingBase: string;
  nextInvoiceStatus: 'PARTIALLY_PAID' | 'PAID';
  error?: string;
} {
  const total = parseMinorUnits(input.invoiceTotalBase);
  const paid = parseMinorUnits(input.alreadyPaidBase);
  const alloc = parseMinorUnits(input.newAllocationBase);

  if (alloc <= 0n) {
    return {
      valid: false,
      newPaidBase: input.alreadyPaidBase,
      newOutstandingBase: formatMinorUnits(total - paid),
      nextInvoiceStatus: 'PARTIALLY_PAID',
      error: 'Allocation amount must be greater than zero.',
    };
  }

  const remaining = total - paid;
  if (alloc > remaining) {
    return {
      valid: false,
      newPaidBase: input.alreadyPaidBase,
      newOutstandingBase: formatMinorUnits(remaining),
      nextInvoiceStatus: 'PARTIALLY_PAID',
      error: `Over-allocation blocked: attempted ${formatMinorUnits(alloc)} exceeds remaining balance ${formatMinorUnits(remaining)}.`,
    };
  }

  const nextPaid = paid + alloc;
  const nextOutstanding = total - nextPaid;
  return {
    valid: true,
    newPaidBase: formatMinorUnits(nextPaid),
    newOutstandingBase: formatMinorUnits(nextOutstanding),
    nextInvoiceStatus: nextOutstanding === 0n ? 'PAID' : 'PARTIALLY_PAID',
  };
}

// --- 4. INVENTORY STOCK MOVEMENT LEDGER & VALUATION ENGINE ---

const QTY_SCALE = 10000n;

export interface StockBalanceState {
  onHandQuantity: string;
  reservedQuantity: string;
  weightedAvgCostBase: string;
  totalValueBase: string;
}

export function applyStockMovement(input: {
  current: StockBalanceState;
  quantityDelta: string; // positive for inbound, negative for outbound
  inboundUnitCostBase?: string;
  allowNegativeStock: boolean;
}): {
  allowed: boolean;
  errorCode?: 'NEGATIVE_STOCK_BLOCKED' | 'INVALID_DELTA';
  errorMessage?: string;
  movementUnitCostBase: string;
  movementTotalCostBase: string;
  nextBalance: StockBalanceState & { availableQuantity: string };
} {
  const curQty = parseQuantityUnits(input.current.onHandQuantity);
  const curReserved = parseQuantityUnits(input.current.reservedQuantity);
  const curAvgCost = parseMinorUnits(input.current.weightedAvgCostBase);
  const curValue = parseMinorUnits(input.current.totalValueBase);
  const delta = parseQuantityUnits(input.quantityDelta);

  if (delta === 0n) {
    return {
      allowed: false,
      errorCode: 'INVALID_DELTA',
      errorMessage: 'Stock movement quantity delta cannot be zero.',
      movementUnitCostBase: '0.00',
      movementTotalCostBase: '0.00',
      nextBalance: {
        ...input.current,
        availableQuantity: formatQuantityUnits(curQty - curReserved),
      },
    };
  }

  const nextQty = curQty + delta;
  if (nextQty < 0n && !input.allowNegativeStock) {
    return {
      allowed: false,
      errorCode: 'NEGATIVE_STOCK_BLOCKED',
      errorMessage: `Negative stock prevented: on-hand ${formatQuantityUnits(curQty)} cannot fulfill outbound ${formatQuantityUnits(-delta)}.`,
      movementUnitCostBase: formatMinorUnits(curAvgCost),
      movementTotalCostBase: '0.00',
      nextBalance: {
        ...input.current,
        availableQuantity: formatQuantityUnits(curQty - curReserved),
      },
    };
  }

  let unitCostMinor = curAvgCost;
  let movementTotalMinor = 0n;
  let nextValueMinor = curValue;
  let nextAvgCostMinor = curAvgCost;

  if (delta > 0n) {
    // Inbound receipt/adjustment updates weighted average cost
    unitCostMinor = input.inboundUnitCostBase !== undefined ? parseMinorUnits(input.inboundUnitCostBase) : curAvgCost;
    movementTotalMinor = (delta * unitCostMinor + QTY_SCALE / 2n) / QTY_SCALE;
    nextValueMinor = curValue + movementTotalMinor;
    nextAvgCostMinor = nextQty > 0n ? (nextValueMinor * QTY_SCALE + nextQty / 2n) / nextQty : unitCostMinor;
  } else {
    // Outbound issue/transfer uses current weighted average cost
    const absDelta = -delta;
    unitCostMinor = curAvgCost;
    movementTotalMinor = (absDelta * unitCostMinor + QTY_SCALE / 2n) / QTY_SCALE;
    nextValueMinor = nextQty === 0n ? 0n : curValue - movementTotalMinor;
    if (nextValueMinor < 0n && nextQty >= 0n) nextValueMinor = 0n;
  }

  const nextAvailable = nextQty - curReserved;
  return {
    allowed: true,
    movementUnitCostBase: formatMinorUnits(unitCostMinor),
    movementTotalCostBase: formatMinorUnits(movementTotalMinor),
    nextBalance: {
      onHandQuantity: formatQuantityUnits(nextQty),
      reservedQuantity: formatQuantityUnits(curReserved),
      availableQuantity: formatQuantityUnits(nextAvailable),
      weightedAvgCostBase: formatMinorUnits(nextAvgCostMinor),
      totalValueBase: formatMinorUnits(nextValueMinor),
    },
  };
}

export function convertQuantityUnit(quantity: string, conversionFactor: string): string {
  const qty = parseQuantityUnits(quantity);
  const factor = parseQuantityUnits(conversionFactor);
  if (factor <= 0n) throw new Error('Unit conversion factor must be positive.');
  const converted = (qty * factor + QTY_SCALE / 2n) / QTY_SCALE;
  return formatQuantityUnits(converted);
}
