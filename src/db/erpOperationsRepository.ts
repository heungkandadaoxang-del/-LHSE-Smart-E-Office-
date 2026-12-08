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
import { writeAuditLog } from './repository.ts';
import {
  DrizzleTx,
  enqueueTransactionalOutbox,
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
import {
  assertRecordWithinScope,
  isRecordWithinScope,
  resolveErpDataScope,
  resolveScopedWriteTarget,
} from '../phase4/erpPolicy.ts';
import { toCustomer360Dto, toCustomerDto, toSupplierDto } from '../phase4/erpDtos.ts';

function makeCode(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `${prefix}-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function maskBank(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

function domainError(code: string, message: string, status = 400): Error & { code: string; status: number } {
  return Object.assign(new Error(message), { code, status });
}

// ============================================================================
// 1. CRM (CUSTOMERS, CUSTOMER 360°, PROSPECTS, OPPORTUNITIES, ACTIVITIES)
// ============================================================================

export async function listCustomers(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(customers)
    .where(eq(customers.organizationId, actor.organizationId))
    .orderBy(customers.customerCode);
  return rows
    .filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }))
    .map((r) => toCustomerDto(r, scope));
}

export async function getCustomer360(actor: ErpActor, customerId: string) {
  const scope = resolveErpDataScope(actor);
  const [customer] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, actor.organizationId)));
  if (!customer) return null;
  assertRecordWithinScope(
    scope,
    { organizationId: customer.organizationId, officeId: customer.officeId, departmentId: customer.departmentId },
    'Customer',
  );

  const [contacts, opportunities, activities, quotes, orders, custInvoices] = await Promise.all([
    db.select().from(customerContacts).where(and(eq(customerContacts.customerId, customerId), eq(customerContacts.organizationId, actor.organizationId))),
    db.select().from(salesOpportunities).where(and(eq(salesOpportunities.customerId, customerId), eq(salesOpportunities.organizationId, actor.organizationId))).orderBy(desc(salesOpportunities.createdAt)),
    db.select().from(salesActivities).where(and(eq(salesActivities.customerId, customerId), eq(salesActivities.organizationId, actor.organizationId))).orderBy(desc(salesActivities.activityDate)),
    db.select().from(quotations).where(and(eq(quotations.customerId, customerId), eq(quotations.organizationId, actor.organizationId))).orderBy(desc(quotations.quotationDate)),
    db.select().from(salesOrders).where(and(eq(salesOrders.customerId, customerId), eq(salesOrders.organizationId, actor.organizationId))).orderBy(desc(salesOrders.orderDate)),
    db.select().from(invoices).where(and(eq(invoices.customerId, customerId), eq(invoices.organizationId, actor.organizationId))).orderBy(desc(invoices.invoiceDate)),
  ]);

  let totalInvoiced = 0n;
  let totalOutstanding = 0n;
  for (const inv of custInvoices) {
    totalInvoiced += parseMinorUnits(inv.totalBase);
    totalOutstanding += parseMinorUnits(inv.outstandingBase);
  }

  return toCustomer360Dto(
    {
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
    },
    scope,
  );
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
  const target = resolveScopedWriteTarget(actor, {});
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(customers)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'CRM',
        action: 'CUSTOMER_CREATED',
        entityType: 'customers',
        entityId: created.id,
        summaryLo: `ເພີ່ມລູກຄ້າ ${created.customerCode}`,
        summaryEn: `Created customer ${created.customerCode}`,
      },
      tx,
    );

    return toCustomerDto(created, resolveErpDataScope(actor));
  });
}

export async function listProspects(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(prospects)
    .where(eq(prospects.organizationId, actor.organizationId))
    .orderBy(desc(prospects.createdAt));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
}

export async function createProspect(
  actor: ErpActor,
  input: { companyName: string; contactName?: string; phone?: string; email?: string; source?: string; estimatedValueBase?: string; notes?: string },
) {
  const target = resolveScopedWriteTarget(actor, {});
  const [created] = await db
    .insert(prospects)
    .values({
      organizationId: target.organizationId,
      officeId: target.officeId,
      departmentId: target.departmentId,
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
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      company_name: string;
      phone: string;
      email: string;
      converted_customer_id: string | null;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, company_name, phone, email, converted_customer_id, version
          FROM prospects
          WHERE id = ${prospectId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const p = locked.rows[0];
    if (!p) throw domainError('NOT_FOUND', 'Prospect not found.', 404);
    assertRecordWithinScope(scope, { organizationId: p.organization_id, officeId: p.office_id, departmentId: p.department_id }, 'Prospect');
    if (p.converted_customer_id) throw domainError('ALREADY_CONVERTED', 'Prospect is already converted.', 409);

    const [cust] = await tx
      .insert(customers)
      .values({
        organizationId: p.organization_id,
        officeId: p.office_id ?? actor.officeId,
        departmentId: p.department_id ?? actor.departmentId,
        customerCode: makeCode('CUST'),
        nameLo: p.company_name,
        nameEn: p.company_name,
        phone: p.phone,
        email: p.email,
        accountManagerUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    const [upd] = await tx
      .update(prospects)
      .set({ convertedCustomerId: cust.id, status: 'CONVERTED', updatedBy: actor.id, updatedAt: new Date(), version: p.version + 1 })
      .where(and(eq(prospects.id, p.id), eq(prospects.version, p.version)))
      .returning();
    if (!upd) throw domainError('CONCURRENT_MODIFICATION', 'Prospect modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: p.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'CRM',
        action: 'PROSPECT_CONVERTED',
        entityType: 'customers',
        entityId: cust.id,
        summaryLo: `ປ່ຽນລູກຄ້າຄາດຫວັງເປັນລູກຄ້າ ${cust.customerCode}`,
        summaryEn: `Converted prospect to customer ${cust.customerCode}`,
      },
      tx,
    );

    return toCustomerDto(cust, resolveErpDataScope(actor));
  });
}

export async function listOpportunities(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(salesOpportunities)
    .where(eq(salesOpportunities.organizationId, actor.organizationId))
    .orderBy(desc(salesOpportunities.createdAt));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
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
  const target = resolveScopedWriteTarget(actor, {});
  const [created] = await db
    .insert(salesOpportunities)
    .values({
      organizationId: target.organizationId,
      officeId: target.officeId,
      departmentId: target.departmentId,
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
  const scope = resolveErpDataScope(actor);
  const [existing] = await db
    .select()
    .from(salesOpportunities)
    .where(and(eq(salesOpportunities.id, id), eq(salesOpportunities.organizationId, actor.organizationId)));
  if (!existing) throw domainError('NOT_FOUND', 'Opportunity not found.', 404);
  assertRecordWithinScope(scope, { organizationId: existing.organizationId, officeId: existing.officeId, departmentId: existing.departmentId }, 'Opportunity');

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
    .where(and(eq(salesOpportunities.id, id), eq(salesOpportunities.version, existing.version)))
    .returning();
  if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Opportunity modified concurrently.', 409);
  return updated;
}

export async function listSalesActivities(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(salesActivities)
    .where(eq(salesActivities.organizationId, actor.organizationId))
    .orderBy(desc(salesActivities.activityDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
}

export async function createSalesActivity(
  actor: ErpActor,
  input: { customerId?: string | null; opportunityId?: string | null; activityType?: string; subject: string; activityDate: string; notes?: string; nextFollowUpDate?: string | null },
) {
  const target = resolveScopedWriteTarget(actor, {});
  const [created] = await db
    .insert(salesActivities)
    .values({
      organizationId: target.organizationId,
      officeId: target.officeId,
      departmentId: target.departmentId,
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

export async function listQuotations(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(quotations)
    .where(eq(quotations.organizationId, actor.organizationId))
    .orderBy(desc(quotations.quotationDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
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
  const target = resolveScopedWriteTarget(actor, {});
  return db.transaction(async (tx) => {
    const [cust] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId)));
    if (!cust) throw domainError('NOT_FOUND', 'Customer not found in organization.', 404);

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
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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
        organizationId: target.organizationId,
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

export async function listSalesOrders(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(salesOrders)
    .where(eq(salesOrders.organizationId, actor.organizationId))
    .orderBy(desc(salesOrders.orderDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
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
  const target = resolveScopedWriteTarget(actor, {});
  return db.transaction(async (tx) => {
    const [cust] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId)));
    if (!cust) throw domainError('NOT_FOUND', 'Customer not found in organization.', 404);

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
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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
        organizationId: target.organizationId,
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

export async function listCustomerInvoices(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(invoices)
    .where(eq(invoices.organizationId, actor.organizationId))
    .orderBy(desc(invoices.invoiceDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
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
  const target = resolveScopedWriteTarget(actor, {});
  return db.transaction(async (tx) => {
    const [cust] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId)));
    if (!cust) throw domainError('NOT_FOUND', 'Customer not found in organization.', 404);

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
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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
        organizationId: target.organizationId,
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

    await writeAuditLog(
      {
        organizationId: target.organizationId,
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
      },
      tx,
    );

    return inv;
  });
}

export async function allocateCustomerReceipt(
  actor: ErpActor,
  input: { invoiceId: string; allocationDate: string; allocatedAmountBase: string; referenceNo?: string; cashTransactionId?: string | null },
) {
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      invoice_number: string;
      total_base: string;
      paid_base: string;
      outstanding_base: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, invoice_number, total_base, paid_base, outstanding_base, status, version
          FROM invoices
          WHERE id = ${input.invoiceId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const inv = locked.rows[0];
    if (!inv) throw domainError('NOT_FOUND', 'Customer invoice not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: inv.organization_id, officeId: inv.office_id, departmentId: inv.department_id },
      'Customer invoice',
    );
    if (inv.status === 'CANCELLED') throw domainError('INVALID_STATUS', 'Cannot allocate receipt to a cancelled invoice.', 409);

    if (input.cashTransactionId) {
      const [dup] = await tx
        .select({ id: receiptAllocations.id })
        .from(receiptAllocations)
        .where(
          and(
            eq(receiptAllocations.organizationId, inv.organization_id),
            eq(receiptAllocations.cashTransactionId, input.cashTransactionId),
            eq(receiptAllocations.invoiceId, inv.id),
          ),
        );
      if (dup) {
        throw domainError('DUPLICATE_ALLOCATION', 'This cash receipt is already allocated to this invoice.', 409);
      }
    }

    const evalRes = evaluatePaymentAllocation({
      invoiceTotalBase: inv.total_base,
      alreadyPaidBase: inv.paid_base,
      newAllocationBase: input.allocatedAmountBase,
    });
    if (!evalRes.valid) throw domainError('INVALID_ALLOCATION', evalRes.error ?? 'Invalid receipt allocation.', 409);

    const [alloc] = await tx
      .insert(receiptAllocations)
      .values({
        organizationId: inv.organization_id,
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
      .where(and(eq(invoices.id, inv.id), eq(invoices.version, inv.version)))
      .returning();
    if (!updatedInv) throw domainError('CONCURRENT_MODIFICATION', 'Customer invoice modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: inv.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AR',
        action: 'RECEIPT_ALLOCATED',
        entityType: 'receipt_allocations',
        entityId: alloc.id,
        summaryLo: `ຕັດຍອດຮັບຊຳລະ ${inv.invoice_number} (${alloc.allocatedAmountBase} LAK)`,
        summaryEn: `Allocated ${alloc.allocatedAmountBase} LAK receipt to invoice ${inv.invoice_number}`,
      },
      tx,
    );

    return { allocation: alloc, invoice: updatedInv };
  });
}

export async function createCreditNote(
  actor: ErpActor,
  input: { invoiceId: string; issueDate: string; amountBase: string; reason: string },
) {
  if (input.reason.trim().length < 5) throw domainError('REASON_REQUIRED', 'Credit note reason is required.');
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      customer_id: string;
      invoice_number: string;
      outstanding_base: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, customer_id, invoice_number, outstanding_base, version
          FROM invoices
          WHERE id = ${input.invoiceId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const inv = locked.rows[0];
    if (!inv) throw domainError('NOT_FOUND', 'Invoice not found.', 404);
    assertRecordWithinScope(scope, { organizationId: inv.organization_id, officeId: inv.office_id, departmentId: inv.department_id }, 'Invoice');

    const amt = parseMinorUnits(input.amountBase);
    const out = parseMinorUnits(inv.outstanding_base);
    if (amt <= 0n || amt > out) throw domainError('INVALID_AMOUNT', 'Credit note amount cannot exceed invoice outstanding balance.', 409);

    const [cn] = await tx
      .insert(creditNotes)
      .values({
        organizationId: inv.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        creditNoteNumber: makeCode('CN'),
        invoiceId: inv.id,
        customerId: inv.customer_id,
        issueDate: input.issueDate,
        amountBase: formatMinorUnits(amt),
        reason: input.reason.trim(),
        approvedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'POSTED',
      })
      .returning();

    const [upd] = await tx
      .update(invoices)
      .set({
        outstandingBase: formatMinorUnits(out - amt),
        status: out - amt === 0n ? 'PAID' : 'PARTIALLY_PAID',
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: inv.version + 1,
      })
      .where(and(eq(invoices.id, inv.id), eq(invoices.version, inv.version)))
      .returning();
    if (!upd) throw domainError('CONCURRENT_MODIFICATION', 'Invoice modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: inv.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AR',
        action: 'CREDIT_NOTE_POSTED',
        entityType: 'credit_notes',
        entityId: cn.id,
        summaryLo: `ອອກໃບຫຼຸດໜີ້ ${cn.creditNoteNumber} ສຳລັບ ${inv.invoice_number}`,
        summaryEn: `Posted credit note ${cn.creditNoteNumber} against ${inv.invoice_number}`,
      },
      tx,
    );

    return cn;
  });
}

// ============================================================================
// 3. PROCUREMENT, SUPPLIERS & ACCOUNTS PAYABLE (3-WAY MATCH + BUDGET HOOKS)
// ============================================================================

export async function listSuppliers(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(suppliers)
    .where(eq(suppliers.organizationId, actor.organizationId))
    .orderBy(suppliers.supplierCode);
  return rows
    .filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }))
    .map((r) => toSupplierDto(r, scope));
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
  const target = resolveScopedWriteTarget(actor, {});
  const bankEnc = input.bankAccountRaw?.trim()
    ? await encryptSecretEnvelopeAsync(input.bankAccountRaw.trim(), `supplier-bank:${input.supplierCode.trim()}`, {
        domain: 'hr_private',
      })
    : '';
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(suppliers)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'PROCUREMENT',
        action: 'SUPPLIER_CREATED',
        entityType: 'suppliers',
        entityId: created.id,
        summaryLo: `ເພີ່ມຜູ້ສະໜອງ ${created.supplierCode}`,
        summaryEn: `Created supplier ${created.supplierCode}`,
      },
      tx,
    );

    return toSupplierDto(created, resolveErpDataScope(actor));
  });
}

export async function updateSupplierBankDetails(
  actor: ErpActor,
  supplierId: string,
  bankName: string,
  bankAccountRaw: string,
) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      supplier_code: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, supplier_code, version
          FROM suppliers
          WHERE id = ${supplierId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const existing = locked.rows[0];
    if (!existing) throw domainError('NOT_FOUND', 'Supplier not found.', 404);

    const encrypted = await encryptSecretEnvelopeAsync(bankAccountRaw.trim(), `supplier-bank:${existing.supplier_code}`, {
      domain: 'hr_private',
    });
    const [updated] = await tx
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
      .where(and(eq(suppliers.id, supplierId), eq(suppliers.version, existing.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Supplier modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: existing.organization_id,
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
      },
      tx,
    );

    return toSupplierDto(updated, resolveErpDataScope(actor));
  });
}

export async function listPurchaseRequests(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(purchaseRequests)
    .where(eq(purchaseRequests.organizationId, actor.organizationId))
    .orderBy(desc(purchaseRequests.requestDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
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
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId ?? null, departmentId: input.departmentId ?? null });
  let totalMinor = 0n;
  const computed = input.lines.map((l, idx) => {
    const c = computeLineTotalMinorUnits(l.quantity, l.estimatedUnitPrice, '0');
    totalMinor += c.totalMinor;
    return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
  });
  const totalStr = formatMinorUnits(totalMinor);

  return db.transaction(async (tx) => {
    const [pr] = await tx
      .insert(purchaseRequests)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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
      await tx.insert(purchaseRequestLines).values({
        organizationId: target.organizationId,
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
      await reserveBudgetTransactional(
        actor,
        {
          budgetLineId: input.budgetLineId,
          sourceEntityType: 'PURCHASE_REQUEST',
          sourceEntityId: pr.id,
          amountBase: totalStr,
        },
        tx,
      );
    }

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'PROCUREMENT',
        action: 'PR_CREATED',
        entityType: 'purchase_requests',
        entityId: pr.id,
        summaryLo: `ສ້າງໃບຂໍຈັດຊື້ ${pr.prNumber} (${pr.estimatedTotalBase} LAK)`,
        summaryEn: `Created Purchase Request ${pr.prNumber} (${pr.estimatedTotalBase} LAK)`,
      },
      tx,
    );

    return pr;
  });
}

export async function decidePurchaseRequest(
  actor: ErpActor,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  reason = '',
) {
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      pr_number: string;
      requester_user_id: string;
      budget_line_id: string | null;
      budget_check_status: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, pr_number, requester_user_id, budget_line_id, budget_check_status, status, version
          FROM purchase_requests
          WHERE id = ${id} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const pr = locked.rows[0];
    if (!pr) throw domainError('NOT_FOUND', 'Purchase Request not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: pr.organization_id, officeId: pr.office_id, departmentId: pr.department_id },
      'Purchase Request',
    );
    if (pr.requester_user_id === actor.id) {
      throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: requester cannot approve their own Purchase Request.', 403);
    }
    if (pr.status !== 'SUBMITTED' && pr.status !== 'DRAFT') {
      throw domainError('INVALID_STATUS', `Purchase Request is already ${pr.status}.`, 409);
    }
    if (decision === 'REJECTED' && reason.trim().length < 3) {
      throw domainError('REASON_REQUIRED', 'Rejection reason is required.');
    }

    const [updated] = await tx
      .update(purchaseRequests)
      .set({
        status: decision,
        budgetCheckStatus: decision === 'REJECTED' && pr.budget_line_id ? 'RELEASED' : pr.budget_check_status,
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        decisionReason: reason.trim(),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: pr.version + 1,
      })
      .where(and(eq(purchaseRequests.id, id), eq(purchaseRequests.version, pr.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Purchase Request modified concurrently.', 409);

    if (decision === 'REJECTED' && pr.budget_line_id) {
      await releaseOrTransitionBudgetReservation(actor, 'PURCHASE_REQUEST', pr.id, 'RELEASE', tx);
    }

    await writeAuditLog(
      {
        organizationId: pr.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'PROCUREMENT',
        action: `PR_${decision}`,
        entityType: 'purchase_requests',
        entityId: updated.id,
        summaryLo: `${decision === 'APPROVED' ? 'ອະນຸມັດ' : 'ປະຕິເສດ'} ໃບຂໍຈັດຊື້ ${pr.pr_number}`,
        summaryEn: `${decision} Purchase Request ${pr.pr_number}`,
      },
      tx,
    );

    return updated;
  });
}

export async function listRfqs(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const [allRfqs, quotes] = await Promise.all([
    db.select().from(rfqs).where(eq(rfqs.organizationId, actor.organizationId)).orderBy(desc(rfqs.issueDate)),
    db.select().from(supplierQuotations).where(eq(supplierQuotations.organizationId, actor.organizationId)),
  ]);
  const qMap = new Map<string, typeof quotes>();
  for (const q of quotes) {
    const arr = qMap.get(q.rfqId) ?? [];
    arr.push(q);
    qMap.set(q.rfqId, arr);
  }
  return allRfqs
    .filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }))
    .map((r) => ({ ...r, quotations: qMap.get(r.id) ?? [] }));
}

export async function createRfq(
  actor: ErpActor,
  input: { purchaseRequestId?: string | null; issueDate: string; closingDate: string; titleLo: string; titleEn?: string; invitedSupplierIds?: string[] },
) {
  const target = resolveScopedWriteTarget(actor, {});
  const [created] = await db
    .insert(rfqs)
    .values({
      organizationId: target.organizationId,
      officeId: target.officeId,
      departmentId: target.departmentId,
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

export async function listPurchaseOrders(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const [rows, allLines] = await Promise.all([
    db.select().from(purchaseOrders).where(eq(purchaseOrders.organizationId, actor.organizationId)).orderBy(desc(purchaseOrders.orderDate)),
    db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.organizationId, actor.organizationId)).orderBy(purchaseOrderLines.lineNumber),
  ]);
  const lineMap = new Map<string, typeof allLines>();
  for (const l of allLines) {
    const arr = lineMap.get(l.purchaseOrderId) ?? [];
    arr.push(l);
    lineMap.set(l.purchaseOrderId, arr);
  }
  return rows
    .filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }))
    .map((po) => ({ ...po, lines: lineMap.get(po.id) ?? [] }));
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
  const target = resolveScopedWriteTarget(actor, {});
  let sub = 0n;
  let tax = 0n;
  const computed = input.lines.map((l, idx) => {
    const qty = parseQuantityUnits(l.orderedQuantity);
    if (qty <= 0n) throw domainError('INVALID_QUANTITY', 'PO line orderedQuantity must be positive.');
    const c = computeLineTotalMinorUnits(l.orderedQuantity, l.unitPrice, l.taxRatePercent ?? '0');
    sub += c.subtotalMinor;
    tax += c.taxMinor;
    return { ...l, lineNumber: idx + 1, lineTotalBase: formatMinorUnits(c.totalMinor) };
  });

  return db.transaction(async (tx) => {
    const [sup] = await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, actor.organizationId)));
    if (!sup) throw domainError('NOT_FOUND', 'Supplier not found in organization.', 404);

    const [po] = await tx
      .insert(purchaseOrders)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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

    const createdLines = [];
    for (const l of computed) {
      const [poLine] = await tx
        .insert(purchaseOrderLines)
        .values({
          organizationId: target.organizationId,
          purchaseOrderId: po.id,
          lineNumber: l.lineNumber,
          productId: l.productId ?? null,
          warehouseId: l.warehouseId ?? null,
          description: l.description.trim(),
          uomCode: l.uomCode ?? 'UNIT',
          orderedQuantity: formatQuantityUnits(parseQuantityUnits(l.orderedQuantity)),
          receivedQuantity: '0.0000',
          unitPrice: formatMinorUnits(parseMinorUnits(l.unitPrice)),
          taxRatePercent: l.taxRatePercent ?? '0.00',
          lineTotalBase: l.lineTotalBase,
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();
      createdLines.push(poLine);
    }

    if (input.purchaseRequestId) {
      await releaseOrTransitionBudgetReservation(actor, 'PURCHASE_REQUEST', input.purchaseRequestId, 'COMMIT', tx);
      await tx
        .update(purchaseRequests)
        .set({ status: 'CONVERTED_TO_PO', updatedBy: actor.id, updatedAt: new Date() })
        .where(and(eq(purchaseRequests.id, input.purchaseRequestId), eq(purchaseRequests.organizationId, actor.organizationId)));
    }

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'PROCUREMENT',
        action: 'PO_ISSUED',
        entityType: 'purchase_orders',
        entityId: po.id,
        summaryLo: `ອອກໃບສັ່ງຊື້ ${po.poNumber} (${po.totalBase} LAK)`,
        summaryEn: `Issued Purchase Order ${po.poNumber} (${po.totalBase} LAK)`,
      },
      tx,
    );

    return { ...po, lines: createdLines };
  });
}

export async function listGoodsReceipts(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(goodsReceipts)
    .where(eq(goodsReceipts.organizationId, actor.organizationId))
    .orderBy(desc(goodsReceipts.receiptDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
}

/**
 * Atomic, concurrency-safe Goods Receipt (GRN):
 * - Single PostgreSQL transaction locking `purchase_orders` and `purchase_order_lines` `FOR UPDATE`.
 * - Enforces authoritative PO line productId and unitPrice (prevents client price spoofing).
 * - Blocks negative quantities, invalid PO line IDs, and over-receipt beyond ordered quantity.
 * - Supports true partial deliveries (`OPEN -> PARTIAL -> RECEIVED`) and posts stock inside the same `tx`.
 * - Enqueues `GOODS_RECEIPT_POSTED` outbox event and writes transactional audit log in the same `tx`.
 */
export async function createGoodsReceipt(
  actor: ErpActor,
  input: {
    purchaseOrderId: string;
    warehouseId?: string | null;
    receiptDate: string;
    deliveryNoteRef?: string;
    inspectionStatus?: string;
    notes?: string;
    lines: Array<{
      purchaseOrderLineId?: string | null;
      productId?: string | null;
      acceptedQuantity: string;
      rejectedQuantity?: string;
      unitCostBase?: string;
      batchNumber?: string;
      rejectionReason?: string;
    }>;
  },
) {
  if (!input.lines || input.lines.length === 0) {
    throw domainError('EMPTY_GRN_LINES', 'At least one goods receipt line is required.');
  }
  const scope = resolveErpDataScope(actor);

  return db.transaction(async (tx) => {
    const lockedPo = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      po_number: string;
      supplier_id: string;
      status: string;
      receiving_status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, po_number, supplier_id, status, receiving_status, version
          FROM purchase_orders
          WHERE id = ${input.purchaseOrderId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const po = lockedPo.rows[0];
    if (!po) throw domainError('NOT_FOUND', 'Purchase Order not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: po.organization_id, officeId: po.office_id, departmentId: po.department_id },
      'Purchase Order',
    );
    if (!['ISSUED', 'APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status)) {
      throw domainError('PO_NOT_RECEIVABLE', `Purchase Order ${po.po_number} in status ${po.status} cannot accept goods receipts.`, 409);
    }

    const lockedLines = await tx.execute<{
      id: string;
      product_id: string | null;
      warehouse_id: string | null;
      ordered_quantity: string;
      received_quantity: string;
      unit_price: string;
      version: number;
    }>(
      sql`SELECT id, product_id, warehouse_id, ordered_quantity, received_quantity, unit_price, version
          FROM purchase_order_lines
          WHERE purchase_order_id = ${po.id} AND organization_id = ${po.organization_id}
          ORDER BY line_number ASC
          FOR UPDATE`,
    );

    const poLineState = new Map(
      lockedLines.rows.map((r) => [
        r.id,
        {
          ...r,
          orderedUnits: parseQuantityUnits(r.ordered_quantity),
          receivedUnits: parseQuantityUnits(r.received_quantity),
        },
      ]),
    );

    const [grn] = await tx
      .insert(goodsReceipts)
      .values({
        organizationId: po.organization_id,
        officeId: po.office_id ?? actor.officeId,
        departmentId: po.department_id ?? actor.departmentId,
        grnNumber: makeCode('GRN'),
        purchaseOrderId: po.id,
        supplierId: po.supplier_id,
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

    let totalAcceptedUnits = 0n;
    const stockMovementsCreated: string[] = [];

    for (const l of input.lines) {
      const acceptedUnits = parseQuantityUnits(l.acceptedQuantity);
      const rejectedUnits = parseQuantityUnits(l.rejectedQuantity ?? '0');
      if (acceptedUnits < 0n || rejectedUnits < 0n) {
        throw domainError('INVALID_QUANTITY', 'GRN accepted and rejected quantities cannot be negative.');
      }
      if (acceptedUnits === 0n && rejectedUnits === 0n) {
        throw domainError('INVALID_QUANTITY', 'GRN line must specify a positive accepted or rejected quantity.');
      }

      // Resolve authoritative PO line
      let matchedPoLine = l.purchaseOrderLineId ? poLineState.get(l.purchaseOrderLineId) : undefined;
      if (l.purchaseOrderLineId && !matchedPoLine) {
        throw domainError('INVALID_PO_LINE', `Purchase Order line ${l.purchaseOrderLineId} does not belong to ${po.po_number}.`, 400);
      }
      if (!matchedPoLine && poLineState.size > 0) {
        // Allow unambiguous product match only if caller omitted purchaseOrderLineId
        const candidates = Array.from(poLineState.values()).filter(
          (pl) => (l.productId && pl.product_id === l.productId) || poLineState.size === 1,
        );
        if (candidates.length === 1) {
          matchedPoLine = candidates[0];
        } else {
          throw domainError('INVALID_PO_LINE', 'purchaseOrderLineId is required to match this multi-line Purchase Order.', 400);
        }
      }

      let authoritativeProductId = l.productId ?? null;
      let authoritativeUnitCost = formatMinorUnits(parseMinorUnits(l.unitCostBase ?? '0'));
      let authoritativeWarehouseId = input.warehouseId ?? null;

      if (matchedPoLine) {
        if (l.productId && matchedPoLine.product_id && l.productId !== matchedPoLine.product_id) {
          throw domainError('PRODUCT_MISMATCH', 'GRN line product does not match the referenced Purchase Order line.', 400);
        }
        const nextReceived = matchedPoLine.receivedUnits + acceptedUnits;
        if (nextReceived > matchedPoLine.orderedUnits) {
          throw domainError(
            'OVER_RECEIPT_BLOCKED',
            `Over-receipt blocked: ordered ${formatQuantityUnits(matchedPoLine.orderedUnits)}, already received ${formatQuantityUnits(matchedPoLine.receivedUnits)}, attempted +${formatQuantityUnits(acceptedUnits)}.`,
            409,
          );
        }
        matchedPoLine.receivedUnits = nextReceived;
        authoritativeProductId = matchedPoLine.product_id ?? authoritativeProductId;
        authoritativeUnitCost = matchedPoLine.unit_price;
        authoritativeWarehouseId = authoritativeWarehouseId ?? matchedPoLine.warehouse_id;

        const [updLine] = await tx
          .update(purchaseOrderLines)
          .set({
            receivedQuantity: formatQuantityUnits(nextReceived),
            updatedBy: actor.id,
            updatedAt: new Date(),
            version: matchedPoLine.version + 1,
          })
          .where(and(eq(purchaseOrderLines.id, matchedPoLine.id), eq(purchaseOrderLines.version, matchedPoLine.version)))
          .returning();
        if (!updLine) throw domainError('CONCURRENT_MODIFICATION', 'PO line modified concurrently.', 409);
        matchedPoLine.version += 1;
      }

      await tx.insert(goodsReceiptLines).values({
        organizationId: po.organization_id,
        goodsReceiptId: grn.id,
        purchaseOrderLineId: matchedPoLine?.id ?? null,
        productId: authoritativeProductId,
        acceptedQuantity: formatQuantityUnits(acceptedUnits),
        rejectedQuantity: formatQuantityUnits(rejectedUnits),
        unitCostBase: authoritativeUnitCost,
        batchNumber: l.batchNumber ?? '',
        rejectionReason: l.rejectionReason ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
      });

      totalAcceptedUnits += acceptedUnits;

      if (authoritativeProductId && authoritativeWarehouseId && acceptedUnits > 0n) {
        const movRes = await postStockMovementInTx(tx, actor, {
          movementType: 'RECEIPT',
          productId: authoritativeProductId,
          warehouseId: authoritativeWarehouseId,
          movementDate: input.receiptDate,
          quantityDelta: formatQuantityUnits(acceptedUnits),
          inboundUnitCostBase: authoritativeUnitCost,
          sourceEntityType: 'GOODS_RECEIPT',
          sourceEntityId: grn.id,
          reason: `Goods Receipt ${grn.grnNumber} against ${po.po_number}`,
        });
        stockMovementsCreated.push(movRes.movement.id);
      }
    }

    // Compute aggregate PO receiving status accurately
    let nextReceivingStatus = po.receiving_status;
    let nextPoStatus = po.status;
    if (poLineState.size > 0) {
      const allLines = Array.from(poLineState.values());
      const allFullyReceived = allLines.every((pl) => pl.receivedUnits >= pl.orderedUnits && pl.orderedUnits > 0n);
      const anyReceived = allLines.some((pl) => pl.receivedUnits > 0n);
      if (allFullyReceived) {
        nextReceivingStatus = 'RECEIVED';
        nextPoStatus = 'RECEIVED';
      } else if (anyReceived) {
        nextReceivingStatus = 'PARTIAL';
        nextPoStatus = 'PARTIALLY_RECEIVED';
      } else {
        nextReceivingStatus = 'OPEN';
      }
    } else if (totalAcceptedUnits > 0n) {
      nextReceivingStatus = 'RECEIVED';
      nextPoStatus = 'RECEIVED';
    }

    const [updPo] = await tx
      .update(purchaseOrders)
      .set({
        receivingStatus: nextReceivingStatus,
        status: nextPoStatus,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: po.version + 1,
      })
      .where(and(eq(purchaseOrders.id, po.id), eq(purchaseOrders.version, po.version)))
      .returning();
    if (!updPo) throw domainError('CONCURRENT_MODIFICATION', 'Purchase Order modified concurrently.', 409);

    await enqueueTransactionalOutbox(tx, {
      organizationId: po.organization_id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      topic: 'PROCUREMENT.GOODS_RECEIPT_POSTED',
      idempotencyKey: `GRN:${grn.id}:POSTED`,
      payloadJson: {
        goodsReceiptId: grn.id,
        grnNumber: grn.grnNumber,
        purchaseOrderId: po.id,
        poNumber: po.po_number,
        poStatusAfter: nextPoStatus,
        stockMovementsCreated,
      },
      actorUserId: actor.id,
      status: 'PENDING',
    });

    await writeAuditLog(
      {
        organizationId: po.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'PROCUREMENT',
        action: 'GOODS_RECEIPT_POSTED',
        entityType: 'goods_receipts',
        entityId: grn.id,
        summaryLo: `ຮັບສິນຄ້າ ${grn.grnNumber} ສຳລັບ ${po.po_number} (${nextPoStatus})`,
        summaryEn: `Posted Goods Receipt ${grn.grnNumber} for ${po.po_number} (${nextPoStatus})`,
        metadataJson: { purchaseOrderId: po.id, nextPoStatus, stockMovementsCreatedCount: stockMovementsCreated.length },
      },
      tx,
    );

    return { ...grn, purchaseOrderStatus: nextPoStatus, purchaseOrderReceivingStatus: nextReceivingStatus };
  });
}

export async function listSupplierInvoices(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(supplierInvoices)
    .where(eq(supplierInvoices.organizationId, actor.organizationId))
    .orderBy(desc(supplierInvoices.invoiceDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId, departmentId: r.departmentId }));
}

/**
 * Registers a Supplier Invoice and executes strict cumulative 3-Way Matching (`PO -> GRN -> Cumulative Supplier Invoices`).
 * Invoices without a linked PO are registered as `PENDING` / `DRAFT` (never silently `MATCHED` / `POSTED`).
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
  const target = resolveScopedWriteTarget(actor, {});
  const sub = parseMinorUnits(input.subtotalBase);
  const tax = parseMinorUnits(input.taxBase ?? '0');
  if (sub <= 0n || tax < 0n) throw domainError('INVALID_AMOUNT', 'Supplier invoice subtotal must be positive and tax non-negative.');
  const thisInvoiceMinor = sub + tax;
  const totalStr = formatMinorUnits(thisInvoiceMinor);

  return db.transaction(async (tx) => {
    const [sup] = await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, actor.organizationId)));
    if (!sup) throw domainError('NOT_FOUND', 'Supplier not found in organization.', 404);

    let matchStatus = 'PENDING';
    let invoiceStatus = 'DRAFT';
    let matchRecordPayload: {
      poTotalBase: string;
      grnTotalBase: string;
      qtyVar: string;
      amtVar: string;
      result: string;
    } | null = null;

    if (input.purchaseOrderId) {
      const lockedPo = await tx.execute<{
        id: string;
        organization_id: string;
        supplier_id: string;
        total_base: string;
      }>(
        sql`SELECT id, organization_id, supplier_id, total_base
            FROM purchase_orders
            WHERE id = ${input.purchaseOrderId} AND organization_id = ${actor.organizationId}
            FOR UPDATE`,
      );
      const po = lockedPo.rows[0];
      if (!po) throw domainError('NOT_FOUND', 'Purchase Order not found.', 404);
      if (po.supplier_id !== input.supplierId) {
        throw domainError('SUPPLIER_MISMATCH', 'Supplier invoice supplier does not match the linked Purchase Order supplier.', 400);
      }

      const poLines = await tx
        .select()
        .from(purchaseOrderLines)
        .where(and(eq(purchaseOrderLines.purchaseOrderId, po.id), eq(purchaseOrderLines.organizationId, actor.organizationId)));
      let poQty = 0n;
      for (const pl of poLines) poQty += parseQuantityUnits(pl.orderedQuantity);

      const grns = input.goodsReceiptId
        ? await tx
            .select()
            .from(goodsReceipts)
            .where(and(eq(goodsReceipts.id, input.goodsReceiptId), eq(goodsReceipts.purchaseOrderId, po.id)))
        : await tx.select().from(goodsReceipts).where(eq(goodsReceipts.purchaseOrderId, po.id));

      let grnQty = 0n;
      let grnVal = 0n;
      if (grns.length > 0) {
        const gLines = await tx
          .select()
          .from(goodsReceiptLines)
          .where(inArray(goodsReceiptLines.goodsReceiptId, grns.map((g) => g.id)));
        for (const gl of gLines) {
          const q = parseQuantityUnits(gl.acceptedQuantity);
          grnQty += q;
          grnVal += computeLineTotalMinorUnits(gl.acceptedQuantity, gl.unitCostBase, '0').totalMinor;
        }
      }

      // Compute cumulative previously invoiced amount against this PO so duplicate/split over-invoicing is caught
      const priorInvoices = await tx
        .select({ totalBase: supplierInvoices.totalBase, status: supplierInvoices.status })
        .from(supplierInvoices)
        .where(and(eq(supplierInvoices.purchaseOrderId, po.id), eq(supplierInvoices.organizationId, actor.organizationId)));

      let priorInvoicedMinor = 0n;
      for (const pi of priorInvoices) {
        if (!['CANCELLED', 'REJECTED'].includes(pi.status)) {
          priorInvoicedMinor += parseMinorUnits(pi.totalBase);
        }
      }
      const cumulativeInvoicedMinor = priorInvoicedMinor + thisInvoiceMinor;

      const poTotalMinor = parseMinorUnits(po.total_base);
      const invoiceQty = input.invoicedQuantity
        ? parseQuantityUnits(input.invoicedQuantity)
        : (grnQty > 0n ? grnQty : poQty);

      const hasGrn = grns.length > 0 && grnQty > 0n && grnVal > 0n;
      const exceedsCumulativeValue = cumulativeInvoicedMinor > grnVal || cumulativeInvoicedMinor > poTotalMinor;
      const exceedsQty = invoiceQty <= 0n || invoiceQty > grnQty || invoiceQty > poQty;
      // Proportional unit-price guard: this invoice must not overprice per unit vs authoritative GRN/PO cost
      const exceedsUnitPrice = hasGrn && invoiceQty > 0n && thisInvoiceMinor * grnQty > grnVal * invoiceQty;

      const passed = hasGrn && !exceedsCumulativeValue && !exceedsQty && !exceedsUnitPrice;
      const matchEval = evaluateThreeWayMatch({
        poQuantity: formatQuantityUnits(poQty),
        poTotalBase: po.total_base,
        grnAcceptedQuantity: formatQuantityUnits(grnQty),
        grnTotalBase: formatMinorUnits(grnVal),
        invoiceQuantity: formatQuantityUnits(invoiceQty),
        invoiceTotalBase: formatMinorUnits(cumulativeInvoicedMinor),
        hasGoodsReceipt: grns.length > 0,
        tolerancePercent: 0,
      });

      matchStatus = passed ? 'MATCHED' : 'MISMATCH';
      invoiceStatus = passed ? 'POSTED' : 'MATCH_EXCEPTION';
      matchRecordPayload = {
        poTotalBase: po.total_base,
        grnTotalBase: formatMinorUnits(grnVal),
        qtyVar: matchEval.quantityVariance,
        amtVar: formatMinorUnits(cumulativeInvoicedMinor - grnVal),
        result: passed ? 'MATCHED' : matchEval.matchResult === 'MATCHED' ? 'CUMULATIVE_OVER_INVOICING' : matchEval.matchResult,
      };
    }

    const [inv] = await tx
      .insert(supplierInvoices)
      .values({
        organizationId: target.organizationId,
        officeId: target.officeId,
        departmentId: target.departmentId,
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
      await tx.insert(invoiceMatchingRecords).values({
        organizationId: target.organizationId,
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

    await writeAuditLog(
      {
        organizationId: target.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AP',
        action: 'SUPPLIER_INVOICE_REGISTERED',
        entityType: 'supplier_invoices',
        entityId: inv.id,
        summaryLo: `ບັນທຶກໃບເກັບເງິນຜູ້ສະໜອງ ${inv.invoiceNumber} (${matchStatus})`,
        summaryEn: `Registered supplier invoice ${inv.invoiceNumber} (${matchStatus})`,
        metadataJson: { threeWayMatchStatus: matchStatus, status: invoiceStatus, totalBase: totalStr },
      },
      tx,
    );

    return inv;
  });
}

export async function approveSupplierInvoiceException(actor: ErpActor, supplierInvoiceId: string, reason: string) {
  if (!reason || reason.trim().length < 5) {
    throw domainError('REASON_REQUIRED', 'Exception approval requires an audit reason (min 5 characters).');
  }
  const scope = resolveErpDataScope(actor);

  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      invoice_number: string;
      three_way_match_status: string;
      created_by: string | null;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, invoice_number, three_way_match_status, created_by, version
          FROM supplier_invoices
          WHERE id = ${supplierInvoiceId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const inv = locked.rows[0];
    if (!inv) throw domainError('NOT_FOUND', 'Supplier invoice not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: inv.organization_id, officeId: inv.office_id, departmentId: inv.department_id },
      'Supplier invoice',
    );
    if (inv.created_by && inv.created_by === actor.id) {
      throw domainError('DENY_SOD_SELF_APPROVAL', 'Separation of Duties: creator cannot approve exception on their own supplier invoice.', 403);
    }
    if (!['VARIANCE_BLOCKED', 'PENDING'].includes(inv.three_way_match_status)) {
      throw domainError('INVALID_STATUS', `Supplier invoice match status is already ${inv.three_way_match_status}.`, 409);
    }

    const [updated] = await tx
      .update(supplierInvoices)
      .set({
        threeWayMatchStatus: 'EXCEPTION_APPROVED',
        status: 'APPROVED',
        approvedByUserId: actor.id,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: inv.version + 1,
      })
      .where(and(eq(supplierInvoices.id, inv.id), eq(supplierInvoices.version, inv.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Supplier invoice modified concurrently.', 409);

    await tx
      .update(invoiceMatchingRecords)
      .set({
        exceptionApprovedByUserId: actor.id,
        exceptionReason: reason.trim(),
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(invoiceMatchingRecords.supplierInvoiceId, inv.id));

    await writeAuditLog(
      {
        organizationId: inv.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AP',
        action: 'SUPPLIER_INVOICE_EXCEPTION_APPROVED',
        entityType: 'supplier_invoices',
        entityId: updated.id,
        summaryLo: `ອະນຸມັດຂໍ້ຍົກເວັ້ນ 3-Way Match ສຳລັບ ${inv.invoice_number}`,
        summaryEn: `Approved 3-Way Match exception for supplier invoice ${inv.invoice_number}`,
        metadataJson: { previousMatchStatus: inv.three_way_match_status, reason: reason.trim() },
      },
      tx,
    );

    return updated;
  });
}

export async function allocateSupplierPayment(
  actor: ErpActor,
  input: { supplierInvoiceId: string; allocationDate: string; allocatedAmountBase: string; paymentId?: string | null; referenceNo?: string },
) {
  const scope = resolveErpDataScope(actor);
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      office_id: string | null;
      department_id: string | null;
      invoice_number: string;
      total_base: string;
      paid_base: string;
      three_way_match_status: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, office_id, department_id, invoice_number, total_base, paid_base, three_way_match_status, status, version
          FROM supplier_invoices
          WHERE id = ${input.supplierInvoiceId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const inv = locked.rows[0];
    if (!inv) throw domainError('NOT_FOUND', 'Supplier invoice not found.', 404);
    assertRecordWithinScope(
      scope,
      { organizationId: inv.organization_id, officeId: inv.office_id, departmentId: inv.department_id },
      'Supplier invoice',
    );
    if (inv.three_way_match_status !== 'MATCHED' && inv.three_way_match_status !== 'EXCEPTION_APPROVED') {
      throw domainError(
        'THREE_WAY_MATCH_BLOCKED',
        `Cannot pay supplier invoice while 3-Way Match status is ${inv.three_way_match_status}. Require MATCHED or EXCEPTION_APPROVED.`,
        409,
      );
    }

    if (input.paymentId) {
      const [dup] = await tx
        .select({ id: payableAllocations.id })
        .from(payableAllocations)
        .where(
          and(
            eq(payableAllocations.organizationId, inv.organization_id),
            eq(payableAllocations.paymentId, input.paymentId),
            eq(payableAllocations.supplierInvoiceId, inv.id),
          ),
        );
      if (dup) {
        throw domainError('DUPLICATE_ALLOCATION', 'This payment is already allocated to this supplier invoice.', 409);
      }
    }

    const evalRes = evaluatePaymentAllocation({
      invoiceTotalBase: inv.total_base,
      alreadyPaidBase: inv.paid_base,
      newAllocationBase: input.allocatedAmountBase,
    });
    if (!evalRes.valid) throw domainError('INVALID_ALLOCATION', evalRes.error ?? 'Invalid payable allocation.', 409);

    const [alloc] = await tx
      .insert(payableAllocations)
      .values({
        organizationId: inv.organization_id,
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
      .where(and(eq(supplierInvoices.id, inv.id), eq(supplierInvoices.version, inv.version)))
      .returning();
    if (!updatedInv) throw domainError('CONCURRENT_MODIFICATION', 'Supplier invoice modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: inv.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AP',
        action: 'PAYABLE_ALLOCATED',
        entityType: 'payable_allocations',
        entityId: alloc.id,
        summaryLo: `ຕັດຍອດຈ່າຍໜີ້ ${inv.invoice_number} (${alloc.allocatedAmountBase} LAK)`,
        summaryEn: `Allocated ${alloc.allocatedAmountBase} LAK payment to supplier invoice ${inv.invoice_number}`,
      },
      tx,
    );

    return { allocation: alloc, invoice: updatedInv };
  });
}

// ============================================================================
// 4. INVENTORY & WAREHOUSE MANAGEMENT (AUTHORITATIVE MOVEMENT LEDGER)
// ============================================================================

export async function listProductsAndMaster(actor: ErpActor) {
  const [prods, cats, uoms, convs] = await Promise.all([
    db.select().from(products).where(eq(products.organizationId, actor.organizationId)).orderBy(products.sku),
    db.select().from(productCategories).where(eq(productCategories.organizationId, actor.organizationId)).orderBy(productCategories.code),
    db.select().from(unitsOfMeasure).where(eq(unitsOfMeasure.organizationId, actor.organizationId)).orderBy(unitsOfMeasure.code),
    db.select().from(unitConversions).where(eq(unitConversions.organizationId, actor.organizationId)),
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
  const target = resolveScopedWriteTarget(actor, {});
  const [created] = await db
    .insert(products)
    .values({
      organizationId: target.organizationId,
      officeId: target.officeId,
      departmentId: target.departmentId,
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

export async function listWarehousesAndBalances(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const [allWhs, locs, bals, prods] = await Promise.all([
    db.select().from(warehouses).where(eq(warehouses.organizationId, actor.organizationId)).orderBy(warehouses.code),
    db.select().from(warehouseLocations).where(eq(warehouseLocations.organizationId, actor.organizationId)).orderBy(warehouseLocations.locationCode),
    db.select().from(stockBalances).where(eq(stockBalances.organizationId, actor.organizationId)),
    db.select().from(products).where(eq(products.organizationId, actor.organizationId)),
  ]);
  const whs = allWhs.filter((w) => isRecordWithinScope(scope, { organizationId: w.organizationId, officeId: w.officeId }));
  const whIds = new Set(whs.map((w) => w.id));
  const pMap = new Map(prods.map((p) => [p.id, p]));
  const wMap = new Map(whs.map((w) => [w.id, w]));

  const balances = bals
    .filter((b) => whIds.has(b.warehouseId))
    .map((b) => {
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

  return { warehouses: whs, locations: locs.filter((l) => whIds.has(l.warehouseId)), balances };
}

export async function createWarehouse(
  actor: ErpActor,
  input: { officeId: string; code: string; nameLo: string; nameEn: string; warehouseType?: string; address?: string },
) {
  const target = resolveScopedWriteTarget(actor, { officeId: input.officeId });
  const [created] = await db
    .insert(warehouses)
    .values({
      organizationId: target.organizationId,
      officeId: target.officeId ?? input.officeId,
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

export async function listStockMovements(actor: ErpActor, limit = 150) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.organizationId, actor.organizationId))
    .orderBy(desc(stockMovements.createdAt))
    .limit(limit);
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId }));
}

export interface StockMovementInput {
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
}

/**
 * Internal transactional Stock Movement helper designed to participate inside a parent `db.transaction`
 * (e.g. atomic GRN, atomic Stock Transfer, atomic Stock Count).
 */
export async function postStockMovementInTx(tx: DrizzleTx, actor: ErpActor, input: StockMovementInput) {
  const [prod] = await tx
    .select()
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.organizationId, actor.organizationId)));
  if (!prod) throw domainError('NOT_FOUND', 'Product not found.', 404);
  const [wh] = await tx
    .select()
    .from(warehouses)
    .where(and(eq(warehouses.id, input.warehouseId), eq(warehouses.organizationId, actor.organizationId)));
  if (!wh) throw domainError('NOT_FOUND', 'Warehouse not found.', 404);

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
    sql`SELECT id, on_hand_quantity, reserved_quantity, weighted_avg_cost_base, total_value_base, version
        FROM stock_balances
        WHERE organization_id = ${prod.organizationId} AND product_id = ${prod.id} AND warehouse_id = ${wh.id}
        FOR UPDATE`,
  );

  const balRow = locked.rows[0];
  const rawDeltaUnits = parseQuantityUnits(input.quantityDelta);
  const absDeltaUnits = rawDeltaUnits < 0n ? -rawDeltaUnits : rawDeltaUnits;
  if (absDeltaUnits === 0n) throw domainError('INVALID_QUANTITY', 'Stock movement quantity must be non-zero.');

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
    throw domainError(calc.errorCode ?? 'NEGATIVE_STOCK_BLOCKED', calc.errorMessage ?? 'Stock movement blocked.', 409);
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

  const [updBal] = await tx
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
    .where(and(eq(stockBalances.id, balRow.id), eq(stockBalances.version, balRow.version)))
    .returning();
  if (!updBal) throw domainError('CONCURRENT_MODIFICATION', 'Stock balance modified concurrently.', 409);

  return { movement, balance: calc.nextBalance };
}

/**
 * Authoritative transactional Stock Movement Ledger (`SELECT ... FOR UPDATE` on `stock_balances`).
 */
export async function postStockMovementTransactional(actor: ErpActor, input: StockMovementInput) {
  return db.transaction(async (tx) => {
    const res = await postStockMovementInTx(tx, actor, input);
    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'INVENTORY',
        action: `STOCK_${input.movementType}`,
        entityType: 'stock_movements',
        entityId: res.movement.id,
        summaryLo: `ເຄື່ອນໄຫວສາງ ${res.movement.movementNumber} (${res.movement.quantityDelta})`,
        summaryEn: `Posted ${input.movementType} ${res.movement.movementNumber} (${res.movement.quantityDelta})`,
      },
      tx,
    );
    return res;
  });
}

export async function listStockTransfers(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(stockTransfers)
    .where(eq(stockTransfers.organizationId, actor.organizationId))
    .orderBy(desc(stockTransfers.transferDate), desc(stockTransfers.createdAt));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId }));
}

export async function createStockTransferRequest(
  actor: ErpActor,
  input: { fromWarehouseId: string; toWarehouseId: string; productId: string; quantity: string; transferDate: string; notes?: string },
) {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw domainError('INVALID_TRANSFER', 'Source and destination warehouses must be different.');
  }
  const qty = parseQuantityUnits(input.quantity);
  if (qty <= 0n) throw domainError('INVALID_QUANTITY', 'Transfer quantity must be positive.');

  return db.transaction(async (tx) => {
    const [fromWh, toWh, prod] = await Promise.all([
      tx.select().from(warehouses).where(and(eq(warehouses.id, input.fromWarehouseId), eq(warehouses.organizationId, actor.organizationId))),
      tx.select().from(warehouses).where(and(eq(warehouses.id, input.toWarehouseId), eq(warehouses.organizationId, actor.organizationId))),
      tx.select().from(products).where(and(eq(products.id, input.productId), eq(products.organizationId, actor.organizationId))),
    ]);
    if (!fromWh[0] || !toWh[0]) throw domainError('NOT_FOUND', 'Source or destination warehouse not found.', 404);
    if (!prod[0]) throw domainError('NOT_FOUND', 'Product not found.', 404);

    const [transfer] = await tx
      .insert(stockTransfers)
      .values({
        organizationId: actor.organizationId,
        officeId: fromWh[0].officeId ?? actor.officeId,
        departmentId: actor.departmentId,
        transferNumber: makeCode('TRF'),
        fromWarehouseId: fromWh[0].id,
        toWarehouseId: toWh[0].id,
        productId: prod[0].id,
        quantity: formatQuantityUnits(qty),
        unitCostBase: '0.00',
        transferDate: input.transferDate,
        notes: input.notes ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'REQUESTED',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'INVENTORY',
        action: 'STOCK_TRANSFER_REQUESTED',
        entityType: 'stock_transfers',
        entityId: transfer.id,
        summaryLo: `ຂໍໂອນສິນຄ້າລະຫວ່າງສາງ ${transfer.transferNumber}`,
        summaryEn: `Requested inter-warehouse transfer ${transfer.transferNumber}`,
      },
      tx,
    );

    return transfer;
  });
}

export async function dispatchStockTransfer(actor: ErpActor, transferId: string) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      transfer_number: string;
      from_warehouse_id: string;
      product_id: string;
      quantity: string;
      transfer_date: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, transfer_number, from_warehouse_id, product_id, quantity, transfer_date, status, version
          FROM stock_transfers
          WHERE id = ${transferId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const trf = locked.rows[0];
    if (!trf) throw domainError('NOT_FOUND', 'Stock transfer not found.', 404);
    if (!['REQUESTED', 'APPROVED'].includes(trf.status)) {
      throw domainError('INVALID_STATUS', `Cannot dispatch stock transfer in status ${trf.status}.`, 409);
    }

    const outRes = await postStockMovementInTx(tx, actor, {
      movementType: 'TRANSFER_OUT',
      productId: trf.product_id,
      warehouseId: trf.from_warehouse_id,
      movementDate: trf.transfer_date,
      quantityDelta: `-${trf.quantity}`,
      sourceEntityType: 'STOCK_TRANSFER',
      sourceEntityId: trf.id,
      reason: `Dispatched transfer ${trf.transfer_number}`,
    });

    const now = new Date();
    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: 'IN_TRANSIT',
        unitCostBase: outRes.movement.unitCostBase,
        dispatchedByUserId: actor.id,
        dispatchedAt: now,
        outMovementId: outRes.movement.id,
        updatedBy: actor.id,
        updatedAt: now,
        version: trf.version + 1,
      })
      .where(and(eq(stockTransfers.id, trf.id), eq(stockTransfers.version, trf.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Stock transfer modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: trf.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'INVENTORY',
        action: 'STOCK_TRANSFER_DISPATCHED',
        entityType: 'stock_transfers',
        entityId: updated.id,
        summaryLo: `ສົ່ງອອກສິນຄ້າໂອນສາງ ${trf.transfer_number} (IN_TRANSIT)`,
        summaryEn: `Dispatched transfer ${trf.transfer_number} (IN_TRANSIT)`,
      },
      tx,
    );

    return updated;
  });
}

export async function receiveStockTransfer(actor: ErpActor, transferId: string) {
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{
      id: string;
      organization_id: string;
      transfer_number: string;
      to_warehouse_id: string;
      product_id: string;
      quantity: string;
      unit_cost_base: string;
      transfer_date: string;
      status: string;
      version: number;
    }>(
      sql`SELECT id, organization_id, transfer_number, to_warehouse_id, product_id, quantity, unit_cost_base, transfer_date, status, version
          FROM stock_transfers
          WHERE id = ${transferId} AND organization_id = ${actor.organizationId}
          FOR UPDATE`,
    );
    const trf = locked.rows[0];
    if (!trf) throw domainError('NOT_FOUND', 'Stock transfer not found.', 404);
    if (trf.status !== 'IN_TRANSIT') {
      throw domainError('INVALID_STATUS', `Only IN_TRANSIT transfers can be received (current: ${trf.status}).`, 409);
    }

    const inRes = await postStockMovementInTx(tx, actor, {
      movementType: 'TRANSFER_IN',
      productId: trf.product_id,
      warehouseId: trf.to_warehouse_id,
      movementDate: trf.transfer_date,
      quantityDelta: trf.quantity,
      inboundUnitCostBase: trf.unit_cost_base,
      sourceEntityType: 'STOCK_TRANSFER',
      sourceEntityId: trf.id,
      reason: `Received transfer ${trf.transfer_number}`,
    });

    const now = new Date();
    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: 'CLOSED',
        receivedByUserId: actor.id,
        receivedAt: now,
        inMovementId: inRes.movement.id,
        updatedBy: actor.id,
        updatedAt: now,
        version: trf.version + 1,
      })
      .where(and(eq(stockTransfers.id, trf.id), eq(stockTransfers.version, trf.version)))
      .returning();
    if (!updated) throw domainError('CONCURRENT_MODIFICATION', 'Stock transfer modified concurrently.', 409);

    await writeAuditLog(
      {
        organizationId: trf.organization_id,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'INVENTORY',
        action: 'STOCK_TRANSFER_RECEIVED',
        entityType: 'stock_transfers',
        entityId: updated.id,
        summaryLo: `ຮັບສິນຄ້າໂອນສາງ ${trf.transfer_number} ສຳເລັດ (CLOSED)`,
        summaryEn: `Confirmed receipt of transfer ${trf.transfer_number} (CLOSED)`,
      },
      tx,
    );

    return updated;
  });
}

/**
 * Inter-office stock transfer entrypoint:
 * - Default (`staged: true` or omitted): atomically creates and dispatches to `IN_TRANSIT` so destination confirms receipt.
 * - `immediateComplete: true`: executes `TRANSFER_OUT` + `TRANSFER_IN` + transfer record in ONE single atomic PostgreSQL transaction.
 */
export async function executeInterOfficeStockTransfer(
  actor: ErpActor,
  input: {
    fromWarehouseId: string;
    toWarehouseId: string;
    productId: string;
    quantity: string;
    transferDate: string;
    notes?: string;
    immediateComplete?: boolean;
  },
) {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw domainError('INVALID_TRANSFER', 'Source and destination warehouses must be different.');
  }
  const qty = parseQuantityUnits(input.quantity);
  if (qty <= 0n) throw domainError('INVALID_QUANTITY', 'Transfer quantity must be positive.');

  return db.transaction(async (tx) => {
    const outRes = await postStockMovementInTx(tx, actor, {
      movementType: 'TRANSFER_OUT',
      productId: input.productId,
      warehouseId: input.fromWarehouseId,
      movementDate: input.transferDate,
      quantityDelta: `-${formatQuantityUnits(qty)}`,
      sourceEntityType: 'STOCK_TRANSFER',
      reason: `Inter-warehouse transfer out (${input.notes ?? ''})`,
    });

    const now = new Date();
    let inMovementId: string | null = null;
    if (input.immediateComplete) {
      const inRes = await postStockMovementInTx(tx, actor, {
        movementType: 'TRANSFER_IN',
        productId: input.productId,
        warehouseId: input.toWarehouseId,
        movementDate: input.transferDate,
        quantityDelta: formatQuantityUnits(qty),
        inboundUnitCostBase: outRes.movement.unitCostBase,
        sourceEntityType: 'STOCK_TRANSFER',
        reason: `Inter-warehouse transfer in (${input.notes ?? ''})`,
      });
      inMovementId = inRes.movement.id;
    }

    const [transfer] = await tx
      .insert(stockTransfers)
      .values({
        organizationId: actor.organizationId,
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
        dispatchedAt: now,
        receivedByUserId: input.immediateComplete ? actor.id : null,
        receivedAt: input.immediateComplete ? now : null,
        outMovementId: outRes.movement.id,
        inMovementId,
        notes: input.notes ?? '',
        createdBy: actor.id,
        updatedBy: actor.id,
        status: input.immediateComplete ? 'CLOSED' : 'IN_TRANSIT',
      })
      .returning();

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'INVENTORY',
        action: input.immediateComplete ? 'STOCK_TRANSFER_COMPLETED' : 'STOCK_TRANSFER_DISPATCHED',
        entityType: 'stock_transfers',
        entityId: transfer.id,
        summaryLo: `ໂອນສິນຄ້າລະຫວ່າງສາງ ${transfer.transferNumber} (${transfer.status})`,
        summaryEn: `Inter-warehouse transfer ${transfer.transferNumber} (${transfer.status})`,
      },
      tx,
    );

    return transfer;
  });
}

export async function listStockCounts(actor: ErpActor) {
  const scope = resolveErpDataScope(actor);
  const rows = await db
    .select()
    .from(stockCounts)
    .where(eq(stockCounts.organizationId, actor.organizationId))
    .orderBy(desc(stockCounts.countDate));
  return rows.filter((r) => isRecordWithinScope(scope, { organizationId: r.organizationId, officeId: r.officeId }));
}

export async function createAndPostStockCount(
  actor: ErpActor,
  input: { warehouseId: string; productId: string; countDate: string; countedQuantity: string; reason: string; applyAdjustment?: boolean },
) {
  if (input.reason.trim().length < 5) throw domainError('REASON_REQUIRED', 'Stock count/adjustment reason is required.');

  return db.transaction(async (tx) => {
    const [wh] = await tx
      .select()
      .from(warehouses)
      .where(and(eq(warehouses.id, input.warehouseId), eq(warehouses.organizationId, actor.organizationId)));
    if (!wh) throw domainError('NOT_FOUND', 'Warehouse not found.', 404);

    const lockedBal = await tx.execute<{
      on_hand_quantity: string;
      weighted_avg_cost_base: string;
    }>(
      sql`SELECT on_hand_quantity, weighted_avg_cost_base
          FROM stock_balances
          WHERE organization_id = ${actor.organizationId} AND warehouse_id = ${input.warehouseId} AND product_id = ${input.productId}
          FOR UPDATE`,
    );
    const bal = lockedBal.rows[0];
    const sysQty = parseQuantityUnits(bal?.on_hand_quantity ?? '0');
    const cntQty = parseQuantityUnits(input.countedQuantity);
    if (cntQty < 0n) throw domainError('INVALID_QUANTITY', 'Counted quantity cannot be negative.');
    const variance = cntQty - sysQty;

    let adjustmentMovementId: string | null = null;
    if (input.applyAdjustment && variance !== 0n) {
      const mov = await postStockMovementInTx(tx, actor, {
        movementType: variance > 0n ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
        productId: input.productId,
        warehouseId: input.warehouseId,
        movementDate: input.countDate,
        quantityDelta: formatQuantityUnits(variance),
        inboundUnitCostBase: bal?.weighted_avg_cost_base ?? '0.00',
        sourceEntityType: 'STOCK_COUNT',
        reason: input.reason.trim(),
      });
      adjustmentMovementId = mov.movement.id;
    }

    const [created] = await tx
      .insert(stockCounts)
      .values({
        organizationId: actor.organizationId,
        officeId: wh.officeId ?? actor.officeId,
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

    await writeAuditLog(
      {
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'INVENTORY',
        action: 'STOCK_COUNT_RECORDED',
        entityType: 'stock_counts',
        entityId: created.id,
        summaryLo: `ກວດນັບສາງ ${created.countNumber} (ສ່ວນຕ່າງ: ${created.varianceQuantity})`,
        summaryEn: `Recorded stock count ${created.countNumber} (variance: ${created.varianceQuantity})`,
      },
      tx,
    );

    return created;
  });
}
