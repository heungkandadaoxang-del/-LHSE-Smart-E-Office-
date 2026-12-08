import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  CustomerInvoiceRecord,
  CustomerRecord,
  GoodsReceiptRecord,
  PurchaseOrderRecord,
  SupplierInvoiceRecord,
  SupplierRecord,
} from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

interface ArApPageProps {
  lang: Language;
  initialTab?: 'receivables' | 'payables';
  api: EnterpriseApi;
}

export function ArApPage({ lang, initialTab = 'receivables', api }: ArApPageProps) {
  const [tab, setTab] = useState<'receivables' | 'payables'>(initialTab);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [arInvoices, setArInvoices] = useState<CustomerInvoiceRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [pos, setPos] = useState<PurchaseOrderRecord[]>([]);
  const [grns, setGrns] = useState<GoodsReceiptRecord[]>([]);
  const [apInvoices, setApInvoices] = useState<SupplierInvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // AR Form
  const [arCustId, setArCustId] = useState('');
  const [arDesc, setArDesc] = useState('');
  const [arQty, setArQty] = useState('1');
  const [arPrice, setArPrice] = useState('');
  const [arDueDate, setArDueDate] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));

  // AP Form
  const [apInvNo, setApInvNo] = useState('');
  const [apSupId, setApSupId] = useState('');
  const [apPoId, setApPoId] = useState('');
  const [apGrnId, setApGrnId] = useState('');
  const [apSubtotal, setApSubtotal] = useState('');
  const [apQty, setApQty] = useState('');
  const [apDueDate, setApDueDate] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [c, ar, s, p, g, ap] = await Promise.all([
        api.listCustomers(),
        api.listCustomerInvoices(),
        api.listSuppliers(),
        api.listPurchaseOrders(),
        api.listGoodsReceipts(),
        api.listSupplierInvoices(),
      ]);
      setCustomers(c);
      setArInvoices(ar);
      setSuppliers(s);
      setPos(p);
      setGrns(g);
      setApInvoices(ap);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load AR/AP data', lang);
    } finally {
      setLoading(false);
    }
  }, [api, lang]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateArInvoice = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createCustomerInvoice({
        customerId: arCustId,
        invoiceDate: new Date().toISOString().slice(0, 10),
        dueDate: arDueDate,
        lines: [{ description: arDesc, quantity: arQty, unitPrice: arPrice, taxRatePercent: '0' }],
      });
      setArDesc('');
      setArPrice('');
      await alertSuccess('ອອກໃບແຈ້ງໜີ້ລູກຄ້າ (AR) ສຳເລັດ', 'Customer invoice issued', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create AR invoice', lang);
    }
  };

  const handleAllocateArReceipt = async (inv: CustomerInvoiceRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ຮັບຊຳລະເຕັມຈຳນວນສຳລັບ ${inv.invoiceNumber}?`,
      titleEn: `Record Receipt Allocation for ${inv.invoiceNumber}?`,
      textLo: `ຍອດຄ້າງຮັບ: ${Number(inv.outstandingBase).toLocaleString()} LAK. ລະບົບປ້ອງກັນການຮັບຊຳລະເກີນຍອດຄ້າງ.`,
      textEn: `Outstanding: ${Number(inv.outstandingBase).toLocaleString()} LAK. Over-allocation is strictly blocked server-side.`,
      confirmLo: 'ບັນທຶກຮັບຊຳລະ',
      confirmEn: 'Allocate Receipt',
      requireReason: true,
      onConfirm: async (ref) => {
        await api.allocateCustomerReceipt(inv.id, {
          allocationDate: new Date().toISOString().slice(0, 10),
          allocatedAmountBase: inv.outstandingBase,
          referenceNo: ref,
        });
        await loadAll();
      },
    });
  };

  const handleCreateApInvoice = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createSupplierInvoice({
        invoiceNumber: apInvNo,
        supplierId: apSupId,
        purchaseOrderId: apPoId || null,
        goodsReceiptId: apGrnId || null,
        invoiceDate: new Date().toISOString().slice(0, 10),
        dueDate: apDueDate,
        subtotalBase: apSubtotal,
        taxBase: '0',
        invoicedQuantity: apQty || undefined,
      });
      setApInvNo('');
      setApSubtotal('');
      setApQty('');
      await alertSuccess('ບັນທຶກໃບແຈ້ງໜີ້ຜູ້ສະໜອງ & ກວດ 3-Way Match ສຳເລັດ', 'Supplier invoice saved with 3-Way Match check', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to register supplier invoice', lang);
    }
  };

  const handleApproveApException = async (inv: SupplierInvoiceRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ອະນຸມັດຂໍ້ຍົກເວັ້ນ 3-Way Match ສຳລັບ ${inv.invoiceNumber}?`,
      titleEn: `Approve AP Exception for ${inv.invoiceNumber}?`,
      textLo: 'ຕ້ອງຢືນຢັນ Step-Up MFA, SoD (ຜູ້ອະນຸມັດຕ້ອງບໍ່ແມ່ນຜູ້ສ້າງ) ແລະ ລະບຸເຫດຜົນເພື່ອບັນທຶກ Audit.',
      textEn: 'Requires Step-Up MFA, SoD (Approver ≠ Creator), and an audit reason.',
      confirmLo: 'ອະນຸມັດຂໍ້ຍົກເວັ້ນ',
      confirmEn: 'Approve Exception',
      requireReason: true,
      onConfirm: async (reason) => {
        await api.approveSupplierInvoiceException(inv.id, reason ?? 'Finance exception approval');
        await loadAll();
      },
    });
  };

  const handleAllocateApPayment = async (inv: SupplierInvoiceRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ຈັດສັນການຊຳລະເຈົ້າໜີ້ ${inv.invoiceNumber}?`,
      titleEn: `Allocate Supplier Payment for ${inv.invoiceNumber}?`,
      textLo: `ຍອດຄ້າງຈ່າຍ: ${Number(inv.outstandingBase).toLocaleString()} LAK (3-Way Match: ${inv.threeWayMatchStatus}).`,
      textEn: `Outstanding: ${Number(inv.outstandingBase).toLocaleString()} LAK (3-Way Match: ${inv.threeWayMatchStatus}).`,
      confirmLo: 'ບັນທຶກການຊຳລະ',
      confirmEn: 'Allocate Payment',
      requireReason: true,
      onConfirm: async (ref) => {
        await api.allocateSupplierPayment(inv.id, {
          allocationDate: new Date().toISOString().slice(0, 10),
          allocatedAmountBase: inv.outstandingBase,
          referenceNo: ref,
        });
        await loadAll();
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 03 · ລູກໜີ້ (AR) & ເຈົ້າໜີ້ (AP · 3-WAY MATCH)' : 'GROUP 03 · ACCOUNTS RECEIVABLE & ACCOUNTS PAYABLE'}
        title={lang === 'lo' ? 'ລະບົບລູກໜີ້ (AR) & ເຈົ້າໜີ້ (AP + 3-Way Match)' : 'Accounts Receivable (AR) & Accounts Payable (AP)'}
        description={
          lang === 'lo'
            ? 'ຄຸ້ມຄອງໃບແຈ້ງໜີ້ລູກຄ້າ, ຮັບຊຳລະ-ປ້ອງກັນການຈັດສັນເກີນຍອດ, ແລະ ກວດສອບ 3-Way Match (PO → GRN → Supplier Invoice) ກ່ອນອະນຸມັດຈ່າຍ.'
            : 'Customer billing with strict over-allocation prevention, and Supplier AP invoices with mandatory PO → GRN → Invoice 3-Way Match validation.'
        }
        actions={
          <button type="button" onClick={loadAll} disabled={loading} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'lo' ? 'ໂຫຼດຄືນ' : 'Refresh'}</span>
          </button>
        }
        footer={
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setTab('receivables')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg ${tab === 'receivables' ? 'bg-[#12365B] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
              <ArrowDownLeft className="w-3.5 h-3.5" /> {lang === 'lo' ? `ລູກໜີ້ AR (${arInvoices.length})` : `Receivables (${arInvoices.length})`}
            </button>
            <button type="button" onClick={() => setTab('payables')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg ${tab === 'payables' ? 'bg-[#12365B] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
              <ArrowUpRight className="w-3.5 h-3.5" /> {lang === 'lo' ? `ເຈົ້າໜີ້ AP (${apInvoices.length})` : `Payables (${apInvoices.length})`}
            </button>
          </div>
        }
      />

      {tab === 'receivables' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ອອກໃບແຈ້ງໜີ້ລູກຄ້າ (AR)' : 'Issue Customer Invoice'}>
            <form onSubmit={handleCreateArInvoice} className="space-y-3 text-xs">
              <select required value={arCustId} onChange={(e) => setArCustId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Select Customer —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.customerCode} · {lang === 'lo' ? c.nameLo : c.nameEn}</option>)}
              </select>
              <input required value={arDesc} onChange={(e) => setArDesc(e.target.value)} placeholder={lang === 'lo' ? 'ລາຍການສິນຄ້າ / ບໍລິການ' : 'Line Item Description'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" step="0.01" value={arQty} onChange={(e) => setArQty(e.target.value)} placeholder="Qty" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required type="number" step="0.01" value={arPrice} onChange={(e) => setArPrice(e.target.value)} placeholder="Unit Price (LAK)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <input required type="date" value={arDueDate} onChange={(e) => setArDueDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Plus className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ອອກໃບແຈ້ງໜີ້ AR' : 'Issue AR Invoice'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard title={lang === 'lo' ? 'ທະບຽນໃບແຈ້ງໜີ້ລູກຄ້າ (AR)' : 'Customer Invoices (AR)'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Invoice #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Due Date</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    <th className="px-4 py-2.5 text-right font-medium">Outstanding</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {arInvoices.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center font-sans text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີໃບແຈ້ງໜີ້ລູກຄ້າ' : 'No customer invoices yet.'}</td></tr>
                  ) : (
                    arInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{inv.invoiceNumber}</td>
                        <td className="px-4 py-2.5">{inv.dueDate}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{Number(inv.totalBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{Number(inv.outstandingBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={inv.status} /></td>
                        <td className="px-4 py-2.5 text-right">
                          {Number(inv.outstandingBase) > 0 && (
                            <button type="button" onClick={() => handleAllocateArReceipt(inv)} className="px-2 py-1 rounded bg-[#16A34A] text-white font-sans">
                              {lang === 'lo' ? 'ຮັບຊຳລະ' : 'Receive'}
                            </button>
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

      {tab === 'payables' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ບັນທຶກໃບແຈ້ງໜີ້ຜູ້ສະໜອງ (3-Way Match)' : 'Register Supplier Invoice (3-Way Match)'}>
            <form onSubmit={handleCreateApInvoice} className="space-y-3 text-xs">
              <input required value={apInvNo} onChange={(e) => setApInvNo(e.target.value)} placeholder="Supplier Invoice #" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <select required value={apSupId} onChange={(e) => setApSupId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Select Supplier —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierCode} · {lang === 'lo' ? s.nameLo : s.nameEn}</option>)}
              </select>
              <select value={apPoId} onChange={(e) => setApPoId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Link Purchase Order (PO) —</option>
                {pos.map((p) => <option key={p.id} value={p.id}>{p.poNumber} ({Number(p.totalBase).toLocaleString()} LAK)</option>)}
              </select>
              <select value={apGrnId} onChange={(e) => setApGrnId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Link Goods Receipt (GRN) —</option>
                {grns.map((g) => <option key={g.id} value={g.id}>{g.grnNumber} ({g.receiptDate})</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" step="0.01" value={apSubtotal} onChange={(e) => setApSubtotal(e.target.value)} placeholder="Total Amount (LAK)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input type="number" step="0.01" value={apQty} onChange={(e) => setApQty(e.target.value)} placeholder="Invoiced Qty" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <input required type="date" value={apDueDate} onChange={(e) => setApDueDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ບັນທຶກ & ກວດ 3-Way Match' : 'Save & Run 3-Way Match'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard title={lang === 'lo' ? 'ທະບຽນໃບແຈ້ງໜີ້ຜູ້ສະໜອງ (AP)' : 'Supplier Invoices (AP)'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Invoice #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Due</th>
                    <th className="px-4 py-2.5 text-right font-medium">Outstanding</th>
                    <th className="px-4 py-2.5 text-left font-medium">3-Way Match</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {apInvoices.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center font-sans text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີໃບແຈ້ງໜີ້ຜູ້ສະໜອງ' : 'No supplier invoices recorded yet.'}</td></tr>
                  ) : (
                    apInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{inv.invoiceNumber}</td>
                        <td className="px-4 py-2.5">{inv.dueDate}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{Number(inv.outstandingBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={inv.threeWayMatchStatus} /></td>
                        <td className="px-4 py-2.5"><StatusText status={inv.status} /></td>
                        <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          {Number(inv.outstandingBase) > 0 &&
                            (inv.threeWayMatchStatus === 'MISMATCH' || inv.threeWayMatchStatus === 'PENDING') && (
                              <button type="button" onClick={() => handleApproveApException(inv)} className="px-2 py-1 rounded bg-amber-600 text-white font-sans">
                                {lang === 'lo' ? 'ອະນຸມັດຂໍ້ຍົກເວັ້ນ' : 'Approve Exception'}
                              </button>
                            )}
                          {Number(inv.outstandingBase) > 0 &&
                            (inv.threeWayMatchStatus === 'MATCHED' || inv.threeWayMatchStatus === 'EXCEPTION_APPROVED') && (
                              <button type="button" onClick={() => handleAllocateApPayment(inv)} className="px-2 py-1 rounded bg-[#2879C5] text-white font-sans">
                                {lang === 'lo' ? 'ຊຳລະ' : 'Pay'}
                              </button>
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
    </div>
  );
}
