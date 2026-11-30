import { FormEvent, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, KeyRound, PackageCheck, Plus, RefreshCw, ShoppingBag, Truck, XCircle } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  BudgetRecord,
  GoodsReceiptRecord,
  ProductRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  RfqRecord,
  SupplierRecord,
  WarehouseRecord,
} from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type ProcTab = 'requests' | 'rfq' | 'orders' | 'receipts' | 'suppliers';

interface ProcurementSuppliersPageProps {
  lang: Language;
  initialTab?: ProcTab;
  api: EnterpriseApi;
  onOpenMfa: () => void;
}

export function ProcurementSuppliersPage({ lang, initialTab = 'requests', api, onOpenMfa }: ProcurementSuppliersPageProps) {
  const [tab, setTab] = useState<ProcTab>(initialTab);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [prs, setPrs] = useState<PurchaseRequestRecord[]>([]);
  const [rfqs, setRfqs] = useState<RfqRecord[]>([]);
  const [pos, setPos] = useState<PurchaseOrderRecord[]>([]);
  const [grns, setGrns] = useState<GoodsReceiptRecord[]>([]);
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Forms
  const [prTitle, setPrTitle] = useState('');
  const [prJust, setPrJust] = useState('');
  const [prBudgetLineId, setPrBudgetLineId] = useState('');
  const [prQty, setPrQty] = useState('1');
  const [prUnitPrice, setPrUnitPrice] = useState('');

  const [rfqTitle, setRfqTitle] = useState('');
  const [rfqClosing, setRfqClosing] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

  const [poSupId, setPoSupId] = useState('');
  const [poPrId, setPoPrId] = useState('');
  const [poProdId, setPoProdId] = useState('');
  const [poDesc, setPoDesc] = useState('');
  const [poQty, setPoQty] = useState('1');
  const [poPrice, setPoPrice] = useState('');

  const [grnPoId, setGrnPoId] = useState('');
  const [grnWhId, setGrnWhId] = useState('');
  const [grnProdId, setGrnProdId] = useState('');
  const [grnQty, setGrnQty] = useState('1');
  const [grnCost, setGrnCost] = useState('');

  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supBank, setSupBank] = useState('');
  const [supBankAcc, setSupBankAcc] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, pr, rf, po, gr, bg, prodRes, whRes] = await Promise.all([
        api.listSuppliers(),
        api.listPurchaseRequests(),
        api.listRfqs(),
        api.listPurchaseOrders(),
        api.listGoodsReceipts(),
        api.listBudgets().catch(() => []),
        api.listInventoryProducts().catch(() => ({ products: [], categories: [], uoms: [] })),
        api.listWarehousesAndBalances().catch(() => ({ warehouses: [], balances: [] })),
      ]);
      setSuppliers(s);
      setPrs(pr);
      setRfqs(rf);
      setPos(po);
      setGrns(gr);
      setBudgets(bg);
      setProducts(prodRes.products);
      setWarehouses(whRes.warehouses);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load procurement data', lang);
    } finally {
      setLoading(false);
    }
  }, [api, lang]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const budgetLines = budgets.flatMap((b) => (b.lines ?? []).map((l) => ({ ...l, budgetCode: b.budgetCode })));

  const handleCreatePr = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createPurchaseRequest({
        requestDate: new Date().toISOString().slice(0, 10),
        titleLo: prTitle,
        titleEn: prTitle,
        justification: prJust,
        budgetLineId: prBudgetLineId || null,
        lines: [{ description: prTitle, quantity: prQty, estimatedUnitPrice: prUnitPrice }],
      });
      setPrTitle('');
      setPrJust('');
      setPrUnitPrice('');
      await alertSuccess('ສົ່ງໃບຂໍຈັດຊື້ (PR) & ກວດຈອງງົບປະມານສຳເລັດ', 'Purchase Request submitted with budget reservation', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to submit PR', lang);
    }
  };

  const handleDecidePr = async (pr: PurchaseRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: `${decision === 'APPROVED' ? 'ອະນຸມັດ' : 'ປະຕິເສດ'} ໃບຂໍຈັດຊື້ ${pr.prNumber}?`,
      titleEn: `${decision} Purchase Request ${pr.prNumber}?`,
      textLo: decision === 'REJECTED' ? 'ການປະຕິເສດຈະປ່ອຍຍອດຈອງງົບປະມານຄືນອັດຕະໂນມັດ.' : 'ບັງຄັບ Separation of Duties (ຜູ້ຂໍ ≠ ຜູ້ອະນຸມັດ).',
      textEn: decision === 'REJECTED' ? 'Rejecting releases any reserved budget automatically.' : 'Enforces Requester ≠ Approver SoD.',
      confirmLo: decision === 'APPROVED' ? 'ອະນຸມັດ PR' : 'ປະຕິເສດ PR',
      confirmEn: decision,
      confirmColor: decision === 'REJECTED' ? '#DC2626' : '#16A34A',
      requireReason: decision === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decidePurchaseRequest(pr.id, decision, reason);
        await loadAll();
      },
    });
  };

  const handleCreateRfq = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createRfq({ issueDate: new Date().toISOString().slice(0, 10), closingDate: rfqClosing, titleLo: rfqTitle, titleEn: rfqTitle });
      setRfqTitle('');
      await alertSuccess('ສ້າງໃບສອບຖາມລາຄາ (RFQ) ສຳເລັດ', 'RFQ created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create RFQ', lang);
    }
  };

  const handleCreatePo = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createPurchaseOrder({
        supplierId: poSupId,
        purchaseRequestId: poPrId || null,
        orderDate: new Date().toISOString().slice(0, 10),
        lines: [{ productId: poProdId || null, description: poDesc, orderedQuantity: poQty, unitPrice: poPrice }],
      });
      setPoDesc('');
      setPoPrice('');
      await alertSuccess('ອອກໃບສັ່ງຊື້ (PO) ສຳເລັດ', 'Purchase Order issued', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to issue PO', lang);
    }
  };

  const handleCreateGrn = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createGoodsReceipt({
        purchaseOrderId: grnPoId,
        warehouseId: grnWhId || null,
        receiptDate: new Date().toISOString().slice(0, 10),
        inspectionStatus: 'PASSED',
        lines: [{ productId: grnProdId || null, acceptedQuantity: grnQty, unitCostBase: grnCost }],
      });
      setGrnCost('');
      await alertSuccess('ບັນທຶກຮັບສິນຄ້າ (GRN) & ອັບເດດສາງສຳເລັດ', 'Goods Receipt posted & warehouse stock updated', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to post GRN', lang);
    }
  };

  const handleCreateSupplier = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createSupplier({
        supplierCode: supCode,
        nameLo: supName,
        nameEn: supName,
        bankName: supBank,
        bankAccountRaw: supBankAcc,
      });
      setSupCode('');
      setSupName('');
      setSupBank('');
      setSupBankAcc('');
      await alertSuccess('ເພີ່ມຜູ້ສະໜອງສຳເລັດ', 'Supplier created with encrypted bank details', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create supplier', lang);
    }
  };

  const handleEditSupplierBank = async (sup: SupplierRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ແກ້ໄຂເລກບັນຊີທະນາຄານຜູ້ສະໜອງ ${sup.supplierCode}?`,
      titleEn: `Update Bank Account for Supplier ${sup.supplierCode}?`,
      textLo: 'ຕ້ອງຢືນຢັນ Step-Up MFA. ປ້ອນເລກບັນຊີໃໝ່ (ຈະຖືກເຂົ້າລະຫັດ AES-256-GCM ທັນທີ).',
      textEn: 'Step-Up MFA required. Enter new bank account number (encrypted via AES-256-GCM).',
      confirmLo: 'ອັບເດດບັນຊີຜູ້ສະໜອງ',
      confirmEn: 'Update Bank Account',
      requireReason: true,
      onConfirm: async (newAcc) => {
        try {
          await api.updateSupplierBankDetails(sup.id, sup.bankName || 'BCEL', newAcc ?? '');
          await loadAll();
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.toLowerCase().includes('mfa')) onOpenMfa();
          throw err;
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 06 · 4D ການຈັດຊື້ & ຜູ້ສະໜອງ (PROCUREMENT)' : 'GROUP 06 · 4D PROCUREMENT & SUPPLIERS'}
        title={lang === 'lo' ? 'ໃບຂໍຈັດຊື້ (PR), RFQ, ໃບສັ່ງຊື້ (PO), ຮັບສິນຄ້າ (GRN) & ຜູ້ສະໜອງ' : 'Procurement Workflow (PR → RFQ → PO → GRN) & Supplier Master'}
        description={
          lang === 'lo'
            ? 'ເຊື່ອມໂຍງຈອງງົບປະມານແບບ Transactional Lock ຕັ້ງແຕ່ PR → PO → 3-Way Match ພ້ອມເຂົ້າລະຫັດບັນຊີທະນາຄານຜູ້ສະໜອງ.'
            : 'Transactional budget reservation from PR → PO commitment → GRN stock receipt → AP 3-Way Match, with MFA-protected supplier banking details.'
        }
        actions={
          <button type="button" onClick={loadAll} disabled={loading} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'lo' ? 'ໂຫຼດຄືນ' : 'Refresh'}</span>
          </button>
        }
        footer={
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'requests', lo: `ໃບຂໍຈັດຊື້ PR (${prs.length})`, en: `Purchase Requests (${prs.length})` },
                { id: 'rfq', lo: `RFQ (${rfqs.length})`, en: `RFQs (${rfqs.length})` },
                { id: 'orders', lo: `ໃບສັ່ງຊື້ PO (${pos.length})`, en: `Purchase Orders (${pos.length})` },
                { id: 'receipts', lo: `ຮັບສິນຄ້າ GRN (${grns.length})`, en: `Goods Receipts (${grns.length})` },
                { id: 'suppliers', lo: `ຜູ້ສະໜອງ (${suppliers.length})`, en: `Suppliers (${suppliers.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  tab === t.id ? 'bg-[#12365B] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {lang === 'lo' ? t.lo : t.en}
              </button>
            ))}
          </div>
        }
      />

      {tab === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງໃບຂໍຈັດຊື້ (PR + ກວດງົບ)' : 'Submit Purchase Request'}>
            <form onSubmit={handleCreatePr} className="space-y-3 text-xs">
              <input required value={prTitle} onChange={(e) => setPrTitle(e.target.value)} placeholder={lang === 'lo' ? 'ຫົວຂໍ້ການຂໍຈັດຊື້' : 'PR Title'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <textarea required rows={2} value={prJust} onChange={(e) => setPrJust(e.target.value)} placeholder={lang === 'lo' ? 'ເຫດຜົນຄວາມຈຳເປັນ' : 'Business Justification'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <select value={prBudgetLineId} onChange={(e) => setPrBudgetLineId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Budget Line (Optional Reservation) —</option>
                {budgetLines.map((bl) => (
                  <option key={bl.id} value={bl.id}>
                    {bl.budgetCode} · {bl.lineNameLo} (Avail: {Number(bl.availableBase ?? 0).toLocaleString()})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" value={prQty} onChange={(e) => setPrQty(e.target.value)} placeholder="Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required type="number" value={prUnitPrice} onChange={(e) => setPrUnitPrice(e.target.value)} placeholder="Est. Unit Price" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <ClipboardList className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ສົ່ງໃບຂໍຈັດຊື້ PR' : 'Submit PR'}</span>
              </button>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ລາຍການໃບຂໍຈັດຊື້ (PR)' : 'Purchase Requests'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">PR #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Title</th>
                    <th className="px-4 py-2.5 text-right font-medium">Est. Total</th>
                    <th className="px-4 py-2.5 text-left font-medium">Budget</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {prs.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No purchase requests yet.</td></tr>
                  ) : (
                    prs.map((pr) => (
                      <tr key={pr.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{pr.prNumber}</td>
                        <td className="px-4 py-2.5 font-medium">{lang === 'lo' ? pr.titleLo : pr.titleEn}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{Number(pr.estimatedTotalBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={pr.budgetCheckStatus} /></td>
                        <td className="px-4 py-2.5"><StatusText status={pr.status} /></td>
                        <td className="px-4 py-2.5 text-right space-x-1 whitespace-nowrap">
                          {pr.status === 'SUBMITTED' && (
                            <>
                              <button type="button" onClick={() => handleDecidePr(pr, 'APPROVED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#16A34A] text-white"><CheckCircle2 className="w-3 h-3" /> Approve</button>
                              <button type="button" onClick={() => handleDecidePr(pr, 'REJECTED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#DC2626] text-white"><XCircle className="w-3 h-3" /> Reject</button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'rfq' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງໃບສອບຖາມລາຄາ (RFQ)' : 'Create RFQ'}>
            <form onSubmit={handleCreateRfq} className="space-y-3 text-xs">
              <input required value={rfqTitle} onChange={(e) => setRfqTitle(e.target.value)} placeholder="RFQ Title" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input required type="date" value={rfqClosing} onChange={(e) => setRfqClosing(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Plus className="w-3.5 h-3.5" /> Create RFQ
              </button>
            </form>
          </SectionCard>
          <SectionCard title="RFQs" className="lg:col-span-2" noPadding>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
              {rfqs.length === 0 ? (
                <div className="p-8 text-center text-slate-500">No RFQs created yet.</div>
              ) : (
                rfqs.map((r) => (
                  <div key={r.id} className="px-4 py-3 flex items-center justify-between">
                    <div>
                      <span className="font-mono font-semibold text-[#12365B] dark:text-sky-400 mr-2">{r.rfqNumber}</span>
                      <span>{lang === 'lo' ? r.titleLo : r.titleEn}</span>
                    </div>
                    <StatusText status={r.status} />
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ອອກໃບສັ່ງຊື້ (PO)' : 'Issue Purchase Order'}>
            <form onSubmit={handleCreatePo} className="space-y-3 text-xs">
              <select required value={poSupId} onChange={(e) => setPoSupId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Select Supplier —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierCode} · {s.nameLo}</option>)}
              </select>
              <select value={poPrId} onChange={(e) => setPoPrId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Link Approved PR (Optional) —</option>
                {prs.filter((p) => p.status === 'APPROVED').map((p) => <option key={p.id} value={p.id}>{p.prNumber} · {p.titleLo}</option>)}
              </select>
              <select value={poProdId} onChange={(e) => setPoProdId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Inventory Item (Optional) —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.nameLo}</option>)}
              </select>
              <input required value={poDesc} onChange={(e) => setPoDesc(e.target.value)} placeholder="Line Item Description" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" value={poQty} onChange={(e) => setPoQty(e.target.value)} placeholder="Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required type="number" value={poPrice} onChange={(e) => setPoPrice(e.target.value)} placeholder="Unit Price" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <ShoppingBag className="w-3.5 h-3.5" /> Issue PO
              </button>
            </form>
          </SectionCard>
          <SectionCard title="Purchase Orders (PO)" className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">PO #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Date</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total (LAK)</th>
                    <th className="px-4 py-2.5 text-left font-medium">Receiving</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {pos.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center font-sans text-slate-500">No purchase orders issued yet.</td></tr>
                  ) : (
                    pos.map((po) => (
                      <tr key={po.id}>
                        <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{po.poNumber}</td>
                        <td className="px-4 py-2.5">{po.orderDate}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{Number(po.totalBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={po.receivingStatus} /></td>
                        <td className="px-4 py-2.5"><StatusText status={po.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'receipts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ບັນທຶກຮັບສິນຄ້າ (GRN → ສາງ)' : 'Record Goods Receipt (GRN)'}>
            <form onSubmit={handleCreateGrn} className="space-y-3 text-xs">
              <select required value={grnPoId} onChange={(e) => setGrnPoId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Select PO —</option>
                {pos.map((p) => <option key={p.id} value={p.id}>{p.poNumber}</option>)}
              </select>
              <select value={grnWhId} onChange={(e) => setGrnWhId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Target Warehouse (for Stock Movement) —</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.nameLo}</option>)}
              </select>
              <select value={grnProdId} onChange={(e) => setGrnProdId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Product / Material —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.nameLo}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" value={grnQty} onChange={(e) => setGrnQty(e.target.value)} placeholder="Accepted Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required type="number" value={grnCost} onChange={(e) => setGrnCost(e.target.value)} placeholder="Unit Cost" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <PackageCheck className="w-3.5 h-3.5" /> Post GRN
              </button>
            </form>
          </SectionCard>
          <SectionCard title="Goods Receipts (GRN)" className="lg:col-span-2" noPadding>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
              {grns.length === 0 ? (
                <div className="p-8 text-center text-slate-500">No goods receipts posted yet.</div>
              ) : (
                grns.map((g) => (
                  <div key={g.id} className="px-4 py-3 flex items-center justify-between font-mono">
                    <div>
                      <span className="font-semibold text-[#12365B] dark:text-sky-400 mr-2">{g.grnNumber}</span>
                      <span className="text-slate-500">{g.receiptDate}</span>
                    </div>
                    <StatusText status={g.inspectionStatus} />
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ລົງທະບຽນຜູ້ສະໜອງ' : 'Register Supplier'}>
            <form onSubmit={handleCreateSupplier} className="space-y-3 text-xs">
              <input required value={supCode} onChange={(e) => setSupCode(e.target.value)} placeholder="Supplier Code (e.g. SUP-001)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input required value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Supplier Name" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input value={supBank} onChange={(e) => setSupBank(e.target.value)} placeholder="Bank Name" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input value={supBankAcc} onChange={(e) => setSupBankAcc(e.target.value)} placeholder="Bank Account # (Encrypted)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Truck className="w-3.5 h-3.5" /> Save Supplier
              </button>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ທະບຽນຜູ້ສະໜອງ (Masked Bank Details)' : 'Suppliers (Encrypted Banking)'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Code</th>
                    <th className="px-4 py-2.5 text-left font-medium">Supplier</th>
                    <th className="px-4 py-2.5 text-left font-medium">Bank (Masked)</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">MFA Bank Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {suppliers.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No suppliers registered yet.</td></tr>
                  ) : (
                    suppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{s.supplierCode}</td>
                        <td className="px-4 py-2.5 font-medium">{lang === 'lo' ? s.nameLo : s.nameEn}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{s.bankName} {s.bankAccountMasked || '—'}</td>
                        <td className="px-4 py-2.5"><StatusText status={s.qualificationStatus} /></td>
                        <td className="px-4 py-2.5 text-right">
                          <button type="button" onClick={() => handleEditSupplierBank(s)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700">
                            <KeyRound className="w-3 h-3" /> Edit Bank
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
