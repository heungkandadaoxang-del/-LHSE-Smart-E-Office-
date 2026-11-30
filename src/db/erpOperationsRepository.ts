import crypto from 'crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  creditNotes,
  customerContacts,
  customers,
  goodsReceiptLines,
  goodsReceipts,
  invoiceLines,
  invoiceMatchingRecords,
  invoices,
  payableAllocations,
  productCategories,
  products,
  prospects,
  purchaseOrderLines,
  purchaseOrders,
  purchaseRequestLines,
  purchaseRequests,
  quotationLines,
  quotations,
  receiptAllocations,
  rfqs,
  salesActivities,
  salesOpportunities,
  salesOrderLines,
  salesOrders,
  stockBalances,
  stockCounts,
  stockMovements,
  stockTransfers,
  supplierContacts,
  supplierInvoices,
  supplierQuotations,
  suppliers,
  unitConversions,
  unitsOfMeasure,
  warehouseLocations,
  warehouses,
} from './schema.ts';
import { getPrimaryOrganization, writeAuditLog } from './repository.ts';
import {
  ErpActor,
  releaseOrTransitionBudgetReservation,
  reserveBudgetTransactional,
} from './erpAccountingRepository.ts';
import { encryptSecretEnvelopeAsync } from '../lib/cryptoEnvelope.ts';
import {
  computeLineTotalMinorUnits,
  formatMinorUnits,
  formatQuantityUnits,
  parseMinorUnits,
  parseQuantityUnits,
} from '../phase4/accountingEngine.ts';
import {
  applyStockMovement,
  evaluatePaymentAllocation,
  evaluateThreeWayMatch,
} from '../phase4/budgetProcurementInventoryEngine.ts';

function makeCode(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `${prefix}-${ymd}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function maskBank(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

function domainError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

// ============================================================================
// 1. CRM (CUSTOMERS, CUSTOMER 360°, PROSPECTS, OPPORTUNITIES, ACTIVITIES)
// ============================================================================

export async function listCustomers() {
  return db.select().from(customers).orderBy(customers.customerCode);
}

export async function getCustomer360(customerId: string) {
  const [customer] = await db.select().from(customers).where(eq(customers.id, customerId));
  if (!customer) return null;
  const [contacts, opportunities, activities, quotes, orders, custInvoices] = await Promise.all([
    db.select().from(customerContacts).where(eq(customerContacts.customerId, customerId)),
    db.select().from(salesOpportunities).where(eq(salesOpportunities.customerId, customerId)).orderBy(desc(salesOpportunities.createdAt)),
    db.select().from(salesActivities).where(eq(salesActivities.customerId, customerId)).orderBy(desc(salesActivities.activityDate)),
    db.select().from(quotations).where(eq(quotations.customerId, customerId)).orderBy(desc(quotations.quotationDate)),
    db.select().from(salesOrders).where(eq(salesOrders.customerId, customerId)).orderBy(desc(salesOrders.orderDate)),
    db.select().from(invoices).where(eq(invoices.customerId, customerId)).orderBy(desc(invoices.invoiceDate)),
  ]);
  let totalInvoiced = 0n;
  let totalOutstanding = 0n;
  for (const inv of custInvoices) {
    totalInvoiced += parseMinorUnits(inv.totalBase);
    totalOutstanding += parseMinorUnits(inv.outstandingBase);
  }
  return {
    customer,
    contacts,
    opportunities,
    activities,
    quotations: quotes,
    salesOrders: orders,
    invoices: custInvoices,
    summary: {
      totalInvoicedBase: formatMinorUnits(totalInvoiced),
      totalOutstandingBase: formatMinorUnits(totalOutstanding),
      openOpportunitiesCount: opportunities.filter((o) => o.status === 'OPEN').length,
    },
  };
}

export async function createCustomer(
  actor: ErpActor,
  input: {
    customerCode: string;
    nameLo: string;
    nameEn?: string;
    customerType?: string;
    taxId?: string;
    phone?: string;
    email?: string;
    address?: string;
    creditLimitBase?: string;
    paymentTermsDays?: number;
  },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(customers)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      customerCode: input.customerCode.trim().toUpperCase(),
      nameLo: input.nameLo.trim(),
      nameEn: (input.nameEn ?? input.nameLo).trim(),
      customerType: input.customerType ?? 'CORPORATE',
      taxId: input.taxId ?? '',
      phone: input.phone ?? '',
      email: input.email ?? '',
      address: input.address ?? '',
      creditLimitBase: formatMinorUnits(parseMinorUnits(input.creditLimitBase ?? '0')),
      paymentTermsDays: input.paymentTermsDays ?? 30,
      accountManagerUserId: actor.id,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listProspects() {
  return db.select().from(prospects).orderBy(desc(prospects.createdAt));
}

export async function createProspect(
  actor: ErpActor,
  input: { companyName: string; contactName?: string; phone?: string; email?: string; source?: string; estimatedValueBase?: string; notes?: string },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(prospects)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      prospectCode: makeCode('PROS'),
      companyName: input.companyName.trim(),
      contactName: input.contactName ?? '',
      phone: input.phone ?? '',
      email: input.email ?? '',
      source: input.source ?? 'DIRECT',
      estimatedValueBase: formatMinorUnits(parseMinorUnits(input.estimatedValueBase ?? '0')),
      ownerUserId: actor.id,
      notes: input.notes ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'NEW',
    })
    .returning();
  return created;
}

export async function convertProspectToCustomer(actor: ErpActor, prospectId: string) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(prospects).where(eq(prospects.id, prospectId));
    if (!p) throw domainError('NOT_FOUND', 'Prospect not found.');
    if (p.convertedCustomerId) throw domainError('ALREADY_CONVERTED', 'Prospect is already converted.');

    const [cust] = await tx
      .insert(customers)
      .values({
        organizationId: p.organizationId,
        officeId: p.officeId ?? actor.officeId,
        departmentId: p.departmentId ?? actor.departmentId,
        customerCode: makeCode('CUST'),
        nameLo: p.companyName,
        nameEn: p.companyName,
        phone: p.phone,
        email: p.email,
        accountManagerUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await tx
      .update(prospects)
      .set({ convertedCustomerId: cust.id, status: 'CONVERTED', updatedBy: actor.id, updatedAt: new Date(), version: p.version + 1 })
      .where(eq(prospects.id, p.id));

    return cust;
  });
}

export async function listOpportunities() {
  return db.select().from(salesOpportunities).orderBy(desc(salesOpportunities.createdAt));
}

export async function createOpportunity(
  actor: ErpActor,
  input: {
    customerId?: string | null;
    prospectId?: string | null;
    titleLo: string;
    titleEn?: string;
    stage?: string;
    probabilityPercent?: number;
    expectedValueBase?: string;
    expectedCloseDate?: string | null;
  },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(salesOpportunities)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      opportunityCode: makeCode('OPP'),
      customerId: input.customerId ?? null,
      prospectId: input.prospectId ?? null,
      titleLo: input.titleLo.trim(),
      titleEn: (input.titleEn ?? input.titleLo).trim(),
      stage: input.stage ?? 'LEAD',
      probabilityPercent: input.probabilityPercent ?? 20,
      expectedValueBase: formatMinorUnits(parseMinorUnits(input.expectedValueBase ?? '0')),
      expectedCloseDate: input.expectedCloseDate ?? null,
      ownerUserId: actor.id,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'OPEN',
    })
    .returning();
  return created;
}

export async function updateOpportunityStage(
  actor: ErpActor,
  id: string,
  stage: 'LEAD' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST',
  lossReason = '',
) {
  const [existing] = await db.select().from(salesOpportunities).where(eq(salesOpportunities.id, id));
  if (!existing) throw domainError('NOT_FOUND', 'Opportunity not found.');
  const probMap: Record<string, number> = { LEAD: 15, QUALIFIED: 35, PROPOSAL: 60, NEGOTIATION: 80, WON: 100, LOST: 0 };
  const status = stage === 'WON' ? 'WON' : stage === 'LOST' ? 'LOST' : 'OPEN';
  const [updated] = await db
    .update(salesOpportunities)
    .set({
      stage,
      probabilityPercent: probMap[stage] ?? existing.probabilityPercent,
      lossReason: stage === 'LOST' ? lossReason : existing.lossReason,
      status,
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: existing.version + 1,
    })
    .where(eq(salesOpportunities.id, id))
    .returning();
  return updated;
}

export async function listSalesActivities() {
  return db.select().from(salesActivities).orderBy(desc(salesActivities.activityDate));
}

export async function createSalesActivity(
  actor: ErpActor,
  input: { customerId?: string | null; opportunityId?: string | null; activityType?: string; subject: string; activityDate: string; notes?: string; nextFollowUpDate?: string | null },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(salesActivities)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      customerId: input.customerId ?? null,
      opportunityId: input.opportunityId ?? null,
      activityType: input.activityType ?? 'CALL',
      subject: input.subject.trim(),
      activityDate: input.activityDate,
      ownerUserId: actor.id,
      notes: input.notes ?? '',
      nextFollowUpDate: input.nextFollowUpDate ?? null,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'PLANNED',
    })
    .returning();
  return created;
}

// ============================================================================
// 2. SALES & ACCOUNTS RECEIVABLE (QUOTATIONS, SALES ORDERS, INVOICES, RECEIPTS)
// ============================================================================

export async function listQuotations() {
  return db.select().from(quotations).orderBy(desc(quotations.quotationDate));
}

export async function createQuotation(
  actor: ErpActor,
  input: {
    customerId: string;
    opportunityId?: string | null;
    quotationDate: string;
    validUntil: string;
    currencyCode?: string;
    termsNotes?: string;
    lines: Array<{ productId?: string | null; description: string; uomCode?: string; quantity: string; unitPrice: string; taxRatePercent?: string }>;
  },
) {
  const org = await getPrimaryOrganization();
  return db.transaction(async (tx) => {
    let sub = 0n;
    let tax = 0n;
    const computed = input.lines.map((l, idx) => {
      const c = computeLineTotalMinorUnits(l.quantity, l.unitPrice, l.taxRatePercent ?? '0');
      sub += c.subtotalMinor;
      tax += c.taxMinor;
      return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
    });

    const [q] = await tx
      .insert(quotations)
      .values({
        organizationId: org.id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        quotationNumber: makeCode('QT'),
        customerId: input.customerId,
        opportunityId: input.opportunityId ?? null,
        quotationDate: input.quotationDate,
        validUntil: input.validUntil,
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        subtotalBase: formatMinorUnits(sub),
        taxBase: formatMinorUnits(tax),
        totalBase: formatMinorUnits(sub + tax),
        termsNotes: input.termsNotes ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'APPROVED',
        approvedByUserId: actor.id,
      })
      .returning();

    for (const l of computed) {
      await tx.insert(quotationLines).values({
        organizationId: org.id,
        quotationId: q.id,
        lineNumber: l.lineNumber,
        productId: l.productId ?? null,
        description: l.description.trim(),
        uomCode: l.uomCode ?? 'UNIT',
        quantity: formatQuantityUnits(parseQuantityUnits(l.quantity)),
        unitPrice: formatMinorUnits(parseMinorUnits(l.unitPrice)),
        taxRatePercent: l.taxRatePercent ?? '0.00',
        lineTotalBase: l.lineTotalBase,
        createdBy: actor.id,
        updatedBy: actor.id,
      });
    }
    return q;
  });
}

export async function listSalesOrders() {
  return db.select().from(salesOrders).orderBy(desc(salesOrders.orderDate));
}

export async function createSalesOrder(
  actor: ErpActor,
  input: {
    customerId: string;
    quotationId?: string | null;
    orderDate: string;
    expectedDeliveryDate?: string | null;
    currencyCode?: string;
    flyAshDispatchRef?: string;
    lines: Array<{ productId?: string | null; warehouseId?: string | null; description: string; uomCode?: string; quantity: string; unitPrice: string; taxRatePercent?: string }>;
  },
) {
  const org = await getPrimaryOrganization();
  return db.transaction(async (tx) => {
    let sub = 0n;
    let tax = 0n;
    const computed = input.lines.map((l, idx) => {
      const c = computeLineTotalMinorUnits(l.quantity, l.unitPrice, l.taxRatePercent ?? '0');
      sub += c.subtotalMinor;
      tax += c.taxMinor;
      return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
    });

    const [so] = await tx
      .insert(salesOrders)
      .values({
        organizationId: org.id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        orderNumber: makeCode('SO'),
        customerId: input.customerId,
        quotationId: input.quotationId ?? null,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate ?? null,
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        subtotalBase: formatMinorUnits(sub),
        taxBase: formatMinorUnits(tax),
        totalBase: formatMinorUnits(sub + tax),
        flyAshDispatchRef: input.flyAshDispatchRef ?? '',
        deliveryStatus: 'PENDING',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'APPROVED',
        approvedByUserId: actor.id,
      })
      .returning();

    for (const l of computed) {
      await tx.insert(salesOrderLines).values({
        organizationId: org.id,
        salesOrderId: so.id,
        lineNumber: l.lineNumber,
        productId: l.productId ?? null,
        warehouseId: l.warehouseId ?? null,
        description: l.description.trim(),
        uomCode: l.uomCode ?? 'UNIT',
        quantity: formatQuantityUnits(parseQuantityUnits(l.quantity)),
        unitPrice: formatMinorUnits(parseMinorUnits(l.unitPrice)),
        taxRatePercent: l.taxRatePercent ?? '0.00',
        lineTotalBase: l.lineTotalBase,
        createdBy: actor.id,
        updatedBy: actor.id,
      });
    }
    return so;
  });
}

export async function listCustomerInvoices() {
  return db.select().from(invoices).orderBy(desc(invoices.invoiceDate));
}

export async function createCustomerInvoice(
  actor: ErpActor,
  input: {
    customerId: string;
    salesOrderId?: string | null;
    invoiceDate: string;
    dueDate: string;
    currencyCode?: string;
    notes?: string;
    lines: Array<{ productId?: string | null; description: string; uomCode?: string; quantity: string; unitPrice: string; taxRatePercent?: string }>;
  },
) {
  const org = await getPrimaryOrganization();
  return db.transaction(async (tx) => {
    let sub = 0n;
    let tax = 0n;
    const computed = input.lines.map((l, idx) => {
      const c = computeLineTotalMinorUnits(l.quantity, l.unitPrice, l.taxRatePercent ?? '0');
      sub += c.subtotalMinor;
      tax += c.taxMinor;
      return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
    });
    const totalStr = formatMinorUnits(sub + tax);

    const [inv] = await tx
      .insert(invoices)
      .values({
        organizationId: org.id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        invoiceNumber: makeCode('INV'),
        customerId: input.customerId,
        salesOrderId: input.salesOrderId ?? null,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate,
        currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
        subtotalBase: formatMinorUnits(sub),
        taxBase: formatMinorUnits(tax),
        totalBase: totalStr,
        paidBase: '0.00',
        outstandingBase: totalStr,
        notes: input.notes ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
        approvedByUserId: actor.id,
      })
      .returning();

    for (const l of computed) {
      await tx.insert(invoiceLines).values({
        organizationId: org.id,
        invoiceId: inv.id,
        lineNumber: l.lineNumber,
        productId: l.productId ?? null,
        description: l.description.trim(),
        uomCode: l.uomCode ?? 'UNIT',
        quantity: formatQuantityUnits(parseQuantityUnits(l.quantity)),
        unitPrice: formatMinorUnits(parseMinorUnits(l.unitPrice)),
        taxRatePercent: l.taxRatePercent ?? '0.00',
        lineTotalBase: l.lineTotalBase,
        createdBy: actor.id,
        updatedBy: actor.id,
      });
    }

    await writeAuditLog({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'AR',
      action: 'CUSTOMER_INVOICE_POSTED',
      entityType: 'invoices',
      entityId: inv.id,
      summaryLo: `ອອກໃບແຈ້ງໜີ້ລູກຄ້າ ${inv.invoiceNumber} (${inv.totalBase} LAK)`,
      summaryEn: `Posted customer invoice ${inv.invoiceNumber} (${inv.totalBase} LAK)`,
    });

    return inv;
  });
}

export async function allocateCustomerReceipt(
  actor: ErpActor,
  input: { invoiceId: string; allocationDate: string; allocatedAmountBase: string; referenceNo?: string; cashTransactionId?: string | null },
) {
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId));
    if (!inv) throw domainError('NOT_FOUND', 'Customer invoice not found.');
    const evalRes = evaluatePaymentAllocation({
      invoiceTotalBase: inv.totalBase,
      alreadyPaidBase: inv.paidBase,
      newAllocationBase: input.allocatedAmountBase,
    });
    if (!evalRes.valid) throw domainError('INVALID_ALLOCATION', evalRes.error ?? 'Invalid receipt allocation.');

    const [alloc] = await tx
      .insert(receiptAllocations)
      .values({
        organizationId: inv.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        invoiceId: inv.id,
        cashTransactionId: input.cashTransactionId ?? null,
        allocationDate: input.allocationDate,
        allocatedAmountBase: formatMinorUnits(parseMinorUnits(input.allocatedAmountBase)),
        referenceNo: input.referenceNo ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    const [updatedInv] = await tx
      .update(invoices)
      .set({
        paidBase: evalRes.newPaidBase,
        outstandingBase: evalRes.newOutstandingBase,
        status: evalRes.nextInvoiceStatus,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: inv.version + 1,
      })
      .where(eq(invoices.id, inv.id))
      .returning();

    return { allocation: alloc, invoice: updatedInv };
  });
}

export async function createCreditNote(
  actor: ErpActor,
  input: { invoiceId: string; issueDate: string; amountBase: string; reason: string },
) {
  if (input.reason.trim().length < 5) throw domainError('REASON_REQUIRED', 'Credit note reason is required.');
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId));
    if (!inv) throw domainError('NOT_FOUND', 'Invoice not found.');
    const amt = parseMinorUnits(input.amountBase);
    const out = parseMinorUnits(inv.outstandingBase);
    if (amt <= 0n || amt > out) throw domainError('INVALID_AMOUNT', 'Credit note amount cannot exceed invoice outstanding balance.');

    const [cn] = await tx
      .insert(creditNotes)
      .values({
        organizationId: inv.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        creditNoteNumber: makeCode('CN'),
        invoiceId: inv.id,
        customerId: inv.customerId,
        issueDate: input.issueDate,
        amountBase: formatMinorUnits(amt),
        reason: input.reason.trim(),
        approvedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    await tx
      .update(invoices)
      .set({
        outstandingBase: formatMinorUnits(out - amt),
        status: out - amt === 0n ? 'PAID' : 'PARTIALLY_PAID',
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: inv.version + 1,
      })
      .where(eq(invoices.id, inv.id));

    return cn;
  });
}

// ============================================================================
// 3. PROCUREMENT, SUPPLIERS & ACCOUNTS PAYABLE (3-WAY MATCH + BUDGET HOOKS)
// ============================================================================

export async function listSuppliers() {
  const rows = await db.select().from(suppliers).orderBy(suppliers.supplierCode);
  return rows.map(({ bankAccountEncrypted: _omit, ...safe }) => safe);
}

export async function createSupplier(
  actor: ErpActor,
  input: {
    supplierCode: string;
    nameLo: string;
    nameEn?: string;
    category?: string;
    taxId?: string;
    phone?: string;
    email?: string;
    address?: string;
    paymentTermsDays?: number;
    bankName?: string;
    bankAccountRaw?: string;
  },
) {
  const org = await getPrimaryOrganization();
  const bankEnc = input.bankAccountRaw?.trim()
    ? await encryptSecretEnvelopeAsync(input.bankAccountRaw.trim(), `supplier-bank:${input.supplierCode.trim()}`, {
        domain: 'hr_private',
      })
    : '';
  const [created] = await db
    .insert(suppliers)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      supplierCode: input.supplierCode.trim().toUpperCase(),
      nameLo: input.nameLo.trim(),
      nameEn: (input.nameEn ?? input.nameLo).trim(),
      category: input.category ?? 'GENERAL',
      taxId: input.taxId ?? '',
      phone: input.phone ?? '',
      email: input.email ?? '',
      address: input.address ?? '',
      paymentTermsDays: input.paymentTermsDays ?? 30,
      bankName: input.bankName ?? '',
      bankAccountMasked: maskBank(input.bankAccountRaw ?? ''),
      bankAccountEncrypted: bankEnc,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  const { bankAccountEncrypted: _omit, ...safe } = created;
  return safe;
}

export async function updateSupplierBankDetails(
  actor: ErpActor,
  supplierId: string,
  bankName: string,
  bankAccountRaw: string,
) {
  const [existing] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId));
  if (!existing) throw domainError('NOT_FOUND', 'Supplier not found.');
  const encrypted = await encryptSecretEnvelopeAsync(bankAccountRaw.trim(), `supplier-bank:${existing.supplierCode}`, {
    domain: 'hr_private',
  });
  const [updated] = await db
    .update(suppliers)
    .set({
      bankName: bankName.trim(),
      bankAccountMasked: maskBank(bankAccountRaw),
      bankAccountEncrypted: encrypted,
      bankApprovedByUserId: actor.id,
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: existing.version + 1,
    })
    .where(eq(suppliers.id, supplierId))
    .returning();

  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: actor.officeId,
    departmentId: actor.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: 'PROCUREMENT',
    action: 'SUPPLIER_BANK_UPDATED',
    entityType: 'suppliers',
    entityId: updated.id,
    summaryLo: `ອັບເດດບັນຊີທະນາຄານຜູ້ສະໜອງ ${updated.supplierCode} (${updated.bankAccountMasked})`,
    summaryEn: `Updated encrypted bank details for supplier ${updated.supplierCode} (${updated.bankAccountMasked})`,
  });

  const { bankAccountEncrypted: _omit, ...safe } = updated;
  return safe;
}

export async function listPurchaseRequests() {
  return db.select().from(purchaseRequests).orderBy(desc(purchaseRequests.requestDate));
}

export async function createPurchaseRequest(
  actor: ErpActor,
  input: {
    requestDate: string;
    neededByDate?: string | null;
    titleLo: string;
    titleEn?: string;
    justification: string;
    budgetLineId?: string | null;
    officeId?: string | null;
    departmentId?: string | null;
    lines: Array<{ productId?: string | null; description: string; uomCode?: string; quantity: string; estimatedUnitPrice: string }>;
  },
) {
  const org = await getPrimaryOrganization();
  let totalMinor = 0n;
  const computed = input.lines.map((l, idx) => {
    const c = computeLineTotalMinorUnits(l.quantity, l.estimatedUnitPrice, '0');
    totalMinor += c.totalMinor;
    return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
  });
  const totalStr = formatMinorUnits(totalMinor);

  const [pr] = await db
    .insert(purchaseRequests)
    .values({
      organizationId: org.id,
      officeId: input.officeId ?? actor.officeId,
      departmentId: input.departmentId ?? actor.departmentId,
      prNumber: makeCode('PR'),
      requestDate: input.requestDate,
      neededByDate: input.neededByDate ?? null,
      titleLo: input.titleLo.trim(),
      titleEn: (input.titleEn ?? input.titleLo).trim(),
      justification: input.justification.trim(),
      budgetLineId: input.budgetLineId ?? null,
      estimatedTotalBase: totalStr,
      budgetCheckStatus: input.budgetLineId ? 'RESERVED' : 'NOT_CHECKED',
      requesterUserId: actor.id,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'SUBMITTED',
    })
    .returning();

  for (const l of computed) {
    await db.insert(purchaseRequestLines).values({
      organizationId: org.id,
      purchaseRequestId: pr.id,
      lineNumber: l.lineNumber,
      productId: l.productId ?? null,
      description: l.description.trim(),
      uomCode: l.uomCode ?? 'UNIT',
      quantity: formatQuantityUnits(parseQuantityUnits(l.quantity)),
      estimatedUnitPrice: formatMinorUnits(parseMinorUnits(l.estimatedUnitPrice)),
      lineTotalBase: l.lineTotalBase,
      createdBy: actor.id,
      updatedBy: actor.id,
    });
  }

  if (input.budgetLineId) {
    try {
      await reserveBudgetTransactional(actor, {
        budgetLineId: input.budgetLineId,
        sourceEntityType: 'PURCHASE_REQUEST',
        sourceEntityId: pr.id,
        amountBase: totalStr,
      });
    } catch (err) {
      // Roll back PR cleanly if budget reservation fails
      await db.delete(purchaseRequests).where(eq(purchaseRequests.id, pr.id));
      throw err;
    }
  }

  return pr;
}

export async function decidePurchaseRequest(
  actor: ErpActor,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  reason = '',
) {
  const [pr] = await db.select().from(purchaseRequests).where(eq(purchaseRequests.id, id));
  if (!pr) throw domainError('NOT_FOUND', 'Purchase Request not found.');
  if (pr.requesterUserId === actor.id) {
    throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: requester cannot approve their own Purchase Request.');
  }
  if (decision === 'REJECTED' && reason.trim().length < 3) {
    throw domainError('REASON_REQUIRED', 'Rejection reason is required.');
  }

  const [updated] = await db
    .update(purchaseRequests)
    .set({
      status: decision,
      budgetCheckStatus: decision === 'REJECTED' && pr.budgetLineId ? 'RELEASED' : pr.budgetCheckStatus,
      approvedByUserId: actor.id,
      approvedAt: new Date(),
      decisionReason: reason.trim(),
      updatedBy: actor.id,
      updatedAt: new Date(),
      version: pr.version + 1,
    })
    .where(eq(purchaseRequests.id, id))
    .returning();

  if (decision === 'REJECTED' && pr.budgetLineId) {
    await releaseOrTransitionBudgetReservation(actor, 'PURCHASE_REQUEST', pr.id, 'RELEASE');
  }

  return updated;
}

export async function listRfqs() {
  const [allRfqs, quotes] = await Promise.all([
    db.select().from(rfqs).orderBy(desc(rfqs.issueDate)),
    db.select().from(supplierQuotations),
  ]);
  const qMap = new Map<string, typeof quotes>();
  for (const q of quotes) {
    const arr = qMap.get(q.rfqId) ?? [];
    arr.push(q);
    qMap.set(q.rfqId, arr);
  }
  return allRfqs.map((r) => ({ ...r, quotations: qMap.get(r.id) ?? [] }));
}

export async function createRfq(
  actor: ErpActor,
  input: { purchaseRequestId?: string | null; issueDate: string; closingDate: string; titleLo: string; titleEn?: string; invitedSupplierIds?: string[] },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(rfqs)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      rfqNumber: makeCode('RFQ'),
      purchaseRequestId: input.purchaseRequestId ?? null,
      issueDate: input.issueDate,
      closingDate: input.closingDate,
      titleLo: input.titleLo.trim(),
      titleEn: (input.titleEn ?? input.titleLo).trim(),
      invitedSupplierIdsJson: input.invitedSupplierIds ?? [],
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'OPEN',
    })
    .returning();
  return created;
}

export async function listPurchaseOrders() {
  return db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.orderDate));
}

export async function createPurchaseOrder(
  actor: ErpActor,
  input: {
    supplierId: string;
    purchaseRequestId?: string | null;
    rfqId?: string | null;
    budgetLineId?: string | null;
    orderDate: string;
    expectedDeliveryDate?: string | null;
    currencyCode?: string;
    notes?: string;
    lines: Array<{ productId?: string | null; warehouseId?: string | null; description: string; uomCode?: string; orderedQuantity: string; unitPrice: string; taxRatePercent?: string }>;
  },
) {
  const org = await getPrimaryOrganization();
  let sub = 0n;
  let tax = 0n;
  const computed = input.lines.map((l, idx) => {
    const c = computeLineTotalMinorUnits(l.orderedQuantity, l.unitPrice, l.taxRatePercent ?? '0');
    sub += c.subtotalMinor;
    tax += c.taxMinor;
    return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
  });

  const [po] = await db
    .insert(purchaseOrders)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      poNumber: makeCode('PO'),
      supplierId: input.supplierId,
      purchaseRequestId: input.purchaseRequestId ?? null,
      rfqId: input.rfqId ?? null,
      budgetLineId: input.budgetLineId ?? null,
      orderDate: input.orderDate,
      expectedDeliveryDate: input.expectedDeliveryDate ?? null,
      currencyCode: (input.currencyCode ?? 'LAK').toUpperCase(),
      subtotalBase: formatMinorUnits(sub),
      taxBase: formatMinorUnits(tax),
      totalBase: formatMinorUnits(sub + tax),
      receivingStatus: 'OPEN',
      notes: input.notes ?? '',
      approvedByUserId: actor.id,
      approvedAt: new Date(),
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ISSUED',
    })
    .returning();

  for (const l of computed) {
    await db.insert(purchaseOrderLines).values({
      organizationId: org.id,
      purchaseOrderId: po.id,
      lineNumber: l.lineNumber,
      productId: l.productId ?? null,
      warehouseId: l.warehouseId ?? null,
      description: l.description.trim(),
      uomCode: l.uomCode ?? 'UNIT',
      orderedQuantity: formatQuantityUnits(parseQuantityUnits(l.orderedQuantity)),
      unitPrice: formatMinorUnits(parseMinorUnits(l.unitPrice)),
      taxRatePercent: l.taxRatePercent ?? '0.00',
      lineTotalBase: l.lineTotalBase,
      createdBy: actor.id,
      updatedBy: actor.id,
    });
  }

  // Transition PR reservation cleanly into PO commitment without double-counting
  if (input.purchaseRequestId) {
    await releaseOrTransitionBudgetReservation(actor, 'PURCHASE_REQUEST', input.purchaseRequestId, 'COMMIT');
    await db
      .update(purchaseRequests)
      .set({ status: 'CONVERTED_TO_PO', updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(purchaseRequests.id, input.purchaseRequestId));
  }

  return po;
}

export async function listGoodsReceipts() {
  return db.select().from(goodsReceipts).orderBy(desc(goodsReceipts.receiptDate));
}

export async function createGoodsReceipt(
  actor: ErpActor,
  input: {
    purchaseOrderId: string;
    warehouseId?: string | null;
    receiptDate: string;
    deliveryNoteRef?: string;
    inspectionStatus?: string;
    notes?: string;
    lines: Array<{ purchaseOrderLineId?: string | null; productId?: string | null; acceptedQuantity: string; rejectedQuantity?: string; unitCostBase: string; batchNumber?: string; rejectionReason?: string }>;
  },
) {
  const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, input.purchaseOrderId));
  if (!po) throw domainError('NOT_FOUND', 'Purchase Order not found.');

  const [grn] = await db
    .insert(goodsReceipts)
    .values({
      organizationId: po.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      grnNumber: makeCode('GRN'),
      purchaseOrderId: po.id,
      supplierId: po.supplierId,
      warehouseId: input.warehouseId ?? null,
      receiptDate: input.receiptDate,
      inspectionStatus: input.inspectionStatus ?? 'PASSED',
      receivedByUserId: actor.id,
      inspectedByUserId: actor.id,
      deliveryNoteRef: input.deliveryNoteRef ?? '',
      notes: input.notes ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'POSTED',
    })
    .returning();

  for (const l of input.lines) {
    await db.insert(goodsReceiptLines).values({
      organizationId: po.organizationId,
      goodsReceiptId: grn.id,
      purchaseOrderLineId: l.purchaseOrderLineId ?? null,
      productId: l.productId ?? null,
      acceptedQuantity: formatQuantityUnits(parseQuantityUnits(l.acceptedQuantity)),
      rejectedQuantity: formatQuantityUnits(parseQuantityUnits(l.rejectedQuantity ?? '0')),
      unitCostBase: formatMinorUnits(parseMinorUnits(l.unitCostBase)),
      batchNumber: l.batchNumber ?? '',
      rejectionReason: l.rejectionReason ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
    });

    if (l.productId && input.warehouseId && parseQuantityUnits(l.acceptedQuantity) > 0n) {
      await postStockMovementTransactional(actor, {
        movementType: 'RECEIPT',
        productId: l.productId,
        warehouseId: input.warehouseId,
        movementDate: input.receiptDate,
        quantityDelta: l.acceptedQuantity,
        inboundUnitCostBase: l.unitCostBase,
        sourceEntityType: 'GOODS_RECEIPT',
        sourceEntityId: grn.id,
        reason: `Goods Receipt ${grn.grnNumber} against ${po.poNumber}`,
      });
    }
  }

  await db
    .update(purchaseOrders)
    .set({ receivingStatus: 'RECEIVED', status: 'RECEIVED', updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(purchaseOrders.id, po.id));

  return grn;
}

export async function listSupplierInvoices() {
  return db.select().from(supplierInvoices).orderBy(desc(supplierInvoices.invoiceDate));
}

/**
 * Registers a Supplier Invoice and executes strict 3-Way Matching (`PO -> GRN -> Supplier Invoice`).
 */
export async function createSupplierInvoiceWithThreeWayMatch(
  actor: ErpActor,
  input: {
    invoiceNumber: string;
    supplierId: string;
    purchaseOrderId?: string | null;
    goodsReceiptId?: string | null;
    budgetLineId?: string | null;
    invoiceDate: string;
    dueDate: string;
    subtotalBase: string;
    taxBase?: string;
    invoicedQuantity?: string;
    notes?: string;
  },
) {
  const org = await getPrimaryOrganization();
  const sub = parseMinorUnits(input.subtotalBase);
  const tax = parseMinorUnits(input.taxBase ?? '0');
  const totalStr = formatMinorUnits(sub + tax);

  let matchStatus = 'MATCHED';
  let invoiceStatus = 'POSTED';
  let matchRecordPayload: {
    poTotalBase: string;
    grnTotalBase: string;
    qtyVar: string;
    amtVar: string;
    result: string;
  } | null = null;

  if (input.purchaseOrderId) {
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, input.purchaseOrderId));
    const poLines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, input.purchaseOrderId));
    let poQty = 0n;
    for (const pl of poLines) poQty += parseQuantityUnits(pl.orderedQuantity);

    const grns = input.goodsReceiptId
      ? await db.select().from(goodsReceipts).where(eq(goodsReceipts.id, input.goodsReceiptId))
      : await db.select().from(goodsReceipts).where(eq(goodsReceipts.purchaseOrderId, input.purchaseOrderId));

    let grnQty = 0n;
    let grnVal = 0n;
    if (grns.length > 0) {
      const gLines = await db
        .select()
        .from(goodsReceiptLines)
        .where(inArray(goodsReceiptLines.goodsReceiptId, grns.map((g) => g.id)));
      for (const gl of gLines) {
        const q = parseQuantityUnits(gl.acceptedQuantity);
        grnQty += q;
        grnVal += computeLineTotalMinorUnits(gl.acceptedQuantity, gl.unitCostBase, '0').totalMinor;
      }
    }

    const matchEval = evaluateThreeWayMatch({
      poQuantity: formatQuantityUnits(poQty),
      poTotalBase: po?.totalBase ?? totalStr,
      grnAcceptedQuantity: formatQuantityUnits(grnQty),
      grnTotalBase: formatMinorUnits(grnVal),
      invoiceQuantity: input.invoicedQuantity ?? formatQuantityUnits(poQty),
      invoiceTotalBase: totalStr,
      hasGoodsReceipt: grns.length > 0,
      tolerancePercent: 0,
    });

    matchStatus = matchEval.matched ? 'MATCHED' : 'VARIANCE_BLOCKED';
    invoiceStatus = matchEval.matched ? 'POSTED' : 'MATCH_EXCEPTION';
    matchRecordPayload = {
      poTotalBase: po?.totalBase ?? totalStr,
      grnTotalBase: formatMinorUnits(grnVal),
      qtyVar: matchEval.quantityVariance,
      amtVar: matchEval.amountVarianceBase,
      result: matchEval.matchResult,
    };
  }

  const [inv] = await db
    .insert(supplierInvoices)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      invoiceNumber: input.invoiceNumber.trim(),
      supplierId: input.supplierId,
      purchaseOrderId: input.purchaseOrderId ?? null,
      goodsReceiptId: input.goodsReceiptId ?? null,
      budgetLineId: input.budgetLineId ?? null,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      subtotalBase: formatMinorUnits(sub),
      taxBase: formatMinorUnits(tax),
      totalBase: totalStr,
      paidBase: '0.00',
      outstandingBase: totalStr,
      threeWayMatchStatus: matchStatus,
      notes: input.notes ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: invoiceStatus,
    })
    .returning();

  if (matchRecordPayload) {
    await db.insert(invoiceMatchingRecords).values({
      organizationId: org.id,
      supplierInvoiceId: inv.id,
      purchaseOrderId: input.purchaseOrderId ?? null,
      goodsReceiptId: input.goodsReceiptId ?? null,
      poTotalBase: matchRecordPayload.poTotalBase,
      grnTotalBase: matchRecordPayload.grnTotalBase,
      invoiceTotalBase: totalStr,
      quantityVariance: matchRecordPayload.qtyVar,
      amountVarianceBase: matchRecordPayload.amtVar,
      matchResult: matchRecordPayload.result,
      createdBy: actor.id,
      updatedBy: actor.id,
    });
  }

  return inv;
}

export async function allocateSupplierPayment(
  actor: ErpActor,
  input: { supplierInvoiceId: string; allocationDate: string; allocatedAmountBase: string; paymentId?: string | null; referenceNo?: string },
) {
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(supplierInvoices).where(eq(supplierInvoices.id, input.supplierInvoiceId));
    if (!inv) throw domainError('NOT_FOUND', 'Supplier invoice not found.');
    if (inv.threeWayMatchStatus === 'VARIANCE_BLOCKED') {
      throw domainError('THREE_WAY_MATCH_BLOCKED', 'Cannot pay supplier invoice while 3-Way Match variance is unresolved.');
    }

    const evalRes = evaluatePaymentAllocation({
      invoiceTotalBase: inv.totalBase,
      alreadyPaidBase: inv.paidBase,
      newAllocationBase: input.allocatedAmountBase,
    });
    if (!evalRes.valid) throw domainError('INVALID_ALLOCATION', evalRes.error ?? 'Invalid payable allocation.');

    const [alloc] = await tx
      .insert(payableAllocations)
      .values({
        organizationId: inv.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        supplierInvoiceId: inv.id,
        paymentId: input.paymentId ?? null,
        allocationDate: input.allocationDate,
        allocatedAmountBase: formatMinorUnits(parseMinorUnits(input.allocatedAmountBase)),
        referenceNo: input.referenceNo ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    const [updatedInv] = await tx
      .update(supplierInvoices)
      .set({
        paidBase: evalRes.newPaidBase,
        outstandingBase: evalRes.newOutstandingBase,
        status: evalRes.nextInvoiceStatus,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: inv.version + 1,
      })
      .where(eq(supplierInvoices.id, inv.id))
      .returning();

    return { allocation: alloc, invoice: updatedInv };
  });
}

// ============================================================================
// 4. INVENTORY & WAREHOUSE MANAGEMENT (AUTHORITATIVE MOVEMENT LEDGER)
// ============================================================================

export async function listProductsAndMaster() {
  const [prods, cats, uoms, convs] = await Promise.all([
    db.select().from(products).orderBy(products.sku),
    db.select().from(productCategories).orderBy(productCategories.code),
    db.select().from(unitsOfMeasure).orderBy(unitsOfMeasure.code),
    db.select().from(unitConversions),
  ]);
  return { products: prods, categories: cats, unitsOfMeasure: uoms, unitConversions: convs };
}

export async function createProduct(
  actor: ErpActor,
  input: {
    sku: string;
    nameLo: string;
    nameEn: string;
    baseUomCode?: string;
    itemType?: string;
    valuationMethod?: 'WEIGHTED_AVERAGE' | 'FIFO';
    trackBatchLot?: boolean;
    allowNegativeStock?: boolean;
    minStockLevel?: string;
    reorderPoint?: string;
    description?: string;
  },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(products)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      sku: input.sku.trim().toUpperCase(),
      nameLo: input.nameLo.trim(),
      nameEn: input.nameEn.trim(),
      baseUomCode: (input.baseUomCode ?? 'UNIT').toUpperCase(),
      itemType: input.itemType ?? 'INVENTORY',
      valuationMethod: input.valuationMethod ?? 'WEIGHTED_AVERAGE',
      trackBatchLot: Boolean(input.trackBatchLot),
      allowNegativeStock: Boolean(input.allowNegativeStock),
      minStockLevel: formatQuantityUnits(parseQuantityUnits(input.minStockLevel ?? '0')),
      reorderPoint: formatQuantityUnits(parseQuantityUnits(input.reorderPoint ?? '0')),
      description: input.description ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listWarehousesAndBalances() {
  const [whs, locs, bals, prods] = await Promise.all([
    db.select().from(warehouses).orderBy(warehouses.code),
    db.select().from(warehouseLocations).orderBy(warehouseLocations.locationCode),
    db.select().from(stockBalances),
    db.select().from(products),
  ]);
  const pMap = new Map(prods.map((p) => [p.id, p]));
  const wMap = new Map(whs.map((w) => [w.id, w]));

  const balances = bals.map((b) => {
    const p = pMap.get(b.productId);
    const w = wMap.get(b.warehouseId);
    const reorder = p?.reorderPoint ?? '0.0000';
    return {
      ...b,
      sku: p?.sku ?? '',
      productNameLo: p?.nameLo ?? '',
      productNameEn: p?.nameEn ?? '',
      warehouseCode: w?.code ?? '',
      warehouseNameLo: w?.nameLo ?? '',
      reorderPoint: reorder,
      belowReorderPoint: Number(reorder) > 0 && Number(b.onHandQuantity) <= Number(reorder),
    };
  });

  return { warehouses: whs, locations: locs, balances };
}

export async function createWarehouse(
  actor: ErpActor,
  input: { officeId: string; code: string; nameLo: string; nameEn: string; warehouseType?: string; address?: string },
) {
  const org = await getPrimaryOrganization();
  const [created] = await db
    .insert(warehouses)
    .values({
      organizationId: org.id,
      officeId: input.officeId,
      code: input.code.trim().toUpperCase(),
      nameLo: input.nameLo.trim(),
      nameEn: input.nameEn.trim(),
      warehouseType: input.warehouseType ?? 'GENERAL',
      address: input.address ?? '',
      managerUserId: actor.id,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'ACTIVE',
    })
    .returning();
  return created;
}

export async function listStockMovements(limit = 150) {
  return db.select().from(stockMovements).orderBy(desc(stockMovements.createdAt)).limit(limit);
}

/**
 * Authoritative transactional Stock Movement Ledger (`SELECT ... FOR UPDATE` on `stock_balances`).
 * Prevents negative stock by default and maintains weighted-average valuation.
 */
export async function postStockMovementTransactional(
  actor: ErpActor,
  input: {
    movementType:
      | 'RECEIPT'
      | 'ISSUE'
      | 'TRANSFER_OUT'
      | 'TRANSFER_IN'
      | 'ADJUSTMENT_IN'
      | 'ADJUSTMENT_OUT'
      | 'RETURN_IN'
      | 'RETURN_OUT';
    productId: string;
    warehouseId: string;
    movementDate: string;
    quantityDelta: string;
    inboundUnitCostBase?: string;
    sourceEntityType?: string;
    sourceEntityId?: string;
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const [prod] = await tx.select().from(products).where(eq(products.id, input.productId));
    if (!prod) throw domainError('NOT_FOUND', 'Product not found.');
    const [wh] = await tx.select().from(warehouses).where(eq(warehouses.id, input.warehouseId));
    if (!wh) throw domainError('NOT_FOUND', 'Warehouse not found.');

    // Upsert zero row if absent, then lock FOR UPDATE
    await tx
      .insert(stockBalances)
      .values({
        organizationId: prod.organizationId,
        officeId: wh.officeId,
        productId: prod.id,
        warehouseId: wh.id,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .onConflictDoNothing();

    const locked = await tx.execute<{
      id: string;
      on_hand_quantity: string;
      reserved_quantity: string;
      weighted_avg_cost_base: string;
      total_value_base: string;
      version: number;
    }>(
      sql`SELECT id, on_hand_quantity, reserved_quantity, weighted_avg_cost_base, total_value_base, version FROM stock_balances WHERE organization_id = ${prod.organizationId} AND product_id = ${prod.id} AND warehouse_id = ${wh.id} FOR UPDATE`,
    );

    const balRow = locked.rows[0];
    const rawDeltaUnits = parseQuantityUnits(input.quantityDelta);
    const absDeltaUnits = rawDeltaUnits < 0n ? -rawDeltaUnits : rawDeltaUnits;
    const isOutboundMovement =
      input.movementType === 'ISSUE' ||
      input.movementType === 'TRANSFER_OUT' ||
      input.movementType === 'ADJUSTMENT_OUT' ||
      input.movementType === 'RETURN_OUT';
    const signedDeltaUnits = isOutboundMovement ? -absDeltaUnits : absDeltaUnits;
    const normalizedQuantityDelta = formatQuantityUnits(signedDeltaUnits);

    const calc = applyStockMovement({
      current: {
        onHandQuantity: balRow.on_hand_quantity,
        reservedQuantity: balRow.reserved_quantity,
        weightedAvgCostBase: balRow.weighted_avg_cost_base,
        totalValueBase: balRow.total_value_base,
      },
      quantityDelta: normalizedQuantityDelta,
      inboundUnitCostBase: input.inboundUnitCostBase,
      allowNegativeStock: prod.allowNegativeStock,
    });

    if (!calc.allowed) {
      throw domainError(calc.errorCode ?? 'NEGATIVE_STOCK_BLOCKED', calc.errorMessage ?? 'Stock movement blocked.');
    }

    const [movement] = await tx
      .insert(stockMovements)
      .values({
        organizationId: prod.organizationId,
        officeId: wh.officeId,
        departmentId: actor.departmentId,
        movementNumber: makeCode('STM'),
        movementType: input.movementType,
        productId: prod.id,
        warehouseId: wh.id,
        movementDate: input.movementDate,
        quantityDelta: normalizedQuantityDelta,
        unitCostBase: calc.movementUnitCostBase,
        totalCostBase: calc.movementTotalCostBase,
        balanceAfter: calc.nextBalance.onHandQuantity,
        sourceEntityType: input.sourceEntityType ?? '',
        sourceEntityId: input.sourceEntityId ?? '',
        reason: input.reason ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    await tx
      .update(stockBalances)
      .set({
        onHandQuantity: calc.nextBalance.onHandQuantity,
        availableQuantity: calc.nextBalance.availableQuantity,
        weightedAvgCostBase: calc.nextBalance.weightedAvgCostBase,
        totalValueBase: calc.nextBalance.totalValueBase,
        lastMovementAt: new Date(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: balRow.version + 1,
      })
      .where(eq(stockBalances.id, balRow.id));

    return { movement, balance: calc.nextBalance };
  });
}

export async function listStockTransfers() {
  return db.select().from(stockTransfers).orderBy(desc(stockTransfers.transferDate));
}

export async function executeInterOfficeStockTransfer(
  actor: ErpActor,
  input: { fromWarehouseId: string; toWarehouseId: string; productId: string; quantity: string; transferDate: string; notes?: string },
) {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw domainError('INVALID_TRANSFER', 'Source and destination warehouses must be different.');
  }
  const qty = parseQuantityUnits(input.quantity);
  if (qty <= 0n) throw domainError('INVALID_QUANTITY', 'Transfer quantity must be positive.');

  const outRes = await postStockMovementTransactional(actor, {
    movementType: 'TRANSFER_OUT',
    productId: input.productId,
    warehouseId: input.fromWarehouseId,
    movementDate: input.transferDate,
    quantityDelta: `-${formatQuantityUnits(qty)}`,
    sourceEntityType: 'STOCK_TRANSFER',
    reason: `Inter-warehouse transfer out (${input.notes ?? ''})`,
  });

  const inRes = await postStockMovementTransactional(actor, {
    movementType: 'TRANSFER_IN',
    productId: input.productId,
    warehouseId: input.toWarehouseId,
    movementDate: input.transferDate,
    quantityDelta: formatQuantityUnits(qty),
    inboundUnitCostBase: outRes.movement.unitCostBase,
    sourceEntityType: 'STOCK_TRANSFER',
    reason: `Inter-warehouse transfer in (${input.notes ?? ''})`,
  });

  const org = await getPrimaryOrganization();
  const [transfer] = await db
    .insert(stockTransfers)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      transferNumber: makeCode('TRF'),
      fromWarehouseId: input.fromWarehouseId,
      toWarehouseId: input.toWarehouseId,
      productId: input.productId,
      quantity: formatQuantityUnits(qty),
      unitCostBase: outRes.movement.unitCostBase,
      transferDate: input.transferDate,
      dispatchedByUserId: actor.id,
      receivedByUserId: actor.id,
      outMovementId: outRes.movement.id,
      inMovementId: inRes.movement.id,
      notes: input.notes ?? '',
      createdBy: actor.id,
      updatedBy: actor.id,
      status: 'COMPLETED',
    })
    .returning();

  return transfer;
}

export async function listStockCounts() {
  return db.select().from(stockCounts).orderBy(desc(stockCounts.countDate));
}

export async function createAndPostStockCount(
  actor: ErpActor,
  input: { warehouseId: string; productId: string; countDate: string; countedQuantity: string; reason: string; applyAdjustment?: boolean },
) {
  if (input.reason.trim().length < 5) throw domainError('REASON_REQUIRED', 'Stock count/adjustment reason is required.');
  const org = await getPrimaryOrganization();
  const [bal] = await db
    .select()
    .from(stockBalances)
    .where(and(eq(stockBalances.warehouseId, input.warehouseId), eq(stockBalances.productId, input.productId)));

  const sysQty = parseQuantityUnits(bal?.onHandQuantity ?? '0');
  const cntQty = parseQuantityUnits(input.countedQuantity);
  const variance = cntQty - sysQty;

  let adjustmentMovementId: string | null = null;
  if (input.applyAdjustment && variance !== 0n) {
    const mov = await postStockMovementTransactional(actor, {
      movementType: variance > 0n ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
      productId: input.productId,
      warehouseId: input.warehouseId,
      movementDate: input.countDate,
      quantityDelta: formatQuantityUnits(variance),
      inboundUnitCostBase: bal?.weightedAvgCostBase ?? '0.00',
      sourceEntityType: 'STOCK_COUNT',
      reason: input.reason.trim(),
    });
    adjustmentMovementId = mov.movement.id;
  }

  const [created] = await db
    .insert(stockCounts)
    .values({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      countNumber: makeCode('CNT'),
      warehouseId: input.warehouseId,
      productId: input.productId,
      countDate: input.countDate,
      systemQuantity: formatQuantityUnits(sysQty),
      countedQuantity: formatQuantityUnits(cntQty),
      varianceQuantity: formatQuantityUnits(variance),
      adjustmentMovementId,
      reason: input.reason.trim(),
      countedByUserId: actor.id,
      approvedByUserId: input.applyAdjustment ? actor.id : null,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: input.applyAdjustment ? 'POSTED' : 'SUBMITTED',
    })
    .returning();

  return created;
}
