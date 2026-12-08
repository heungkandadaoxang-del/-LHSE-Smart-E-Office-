import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, ClipboardCheck, Package, Plus, RefreshCw, Warehouse } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { OfficeRecord } from '../../phase1/types';
import {
  ProductRecord,
  StockBalanceRecord,
  StockCountRecord,
  StockMovementRecord,
  StockTransferRecord,
  WarehouseRecord,
} from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type InvTab = 'products' | 'warehouses' | 'movements' | 'transfers' | 'counts';

interface InventoryWarehousePageProps {
  lang: Language;
  initialTab?: InvTab;
  offices: OfficeRecord[];
  api: EnterpriseApi;
  onOpenMfa: () => void;
}

export function InventoryWarehousePage({ lang, initialTab = 'warehouses', offices, api, onOpenMfa }: InventoryWarehousePageProps) {
  const [tab, setTab] = useState<InvTab>(initialTab);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [transfers, setTransfers] = useState<StockTransferRecord[]>([]);
  const [counts, setCounts] = useState<StockCountRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Forms
  const [sku, setSku] = useState('');
  const [prodName, setProdName] = useState('');
  const [uomCode, setUomCode] = useState('TON');
  const [reorderPt, setReorderPt] = useState('10');

  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whOfficeId, setWhOfficeId] = useState('');

  const [mvType, setMvType] = useState<'RECEIPT' | 'ISSUE' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT'>('RECEIPT');
  const [mvProdId, setMvProdId] = useState('');
  const [mvWhId, setMvWhId] = useState('');
  const [mvQty, setMvQty] = useState('');
  const [mvCost, setMvCost] = useState('');
  const [mvReason, setMvReason] = useState('');

  const [trFromWh, setTrFromWh] = useState('');
  const [trToWh, setTrToWh] = useState('');
  const [trProdId, setTrProdId] = useState('');
  const [trQty, setTrQty] = useState('');

  const [cntWh, setCntWh] = useState('');
  const [cntProd, setCntProd] = useState('');
  const [cntQty, setCntQty] = useState('');
  const [cntReason, setCntReason] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [p, w, m, t, c] = await Promise.all([
        api.listInventoryProducts(),
        api.listWarehousesAndBalances(),
        api.listStockMovements(),
        api.listStockTransfers(),
        api.listStockCounts(),
      ]);
      setProducts(p.products);
      setWarehouses(w.warehouses);
      setBalances(w.balances);
      setMovements(m);
      setTransfers(t);
      setCounts(c);
      if (!whOfficeId && offices.length > 0) setWhOfficeId(offices[0].id);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load inventory data', lang);
    } finally {
      setLoading(false);
    }
  }, [api, lang, whOfficeId, offices]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createInventoryProduct({ sku, nameLo: prodName, nameEn: prodName, baseUomCode: uomCode, reorderPoint: reorderPt });
      setSku('');
      setProdName('');
      await alertSuccess('ເພີ່ມສິນຄ້າ/ວັດສະດຸສຳເລັດ', 'Product / Material created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create product', lang);
    }
  };

  const handleCreateWarehouse = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createWarehouse({ officeId: whOfficeId, code: whCode, nameLo: whName, nameEn: whName });
      setWhCode('');
      setWhName('');
      await alertSuccess('ເພີ່ມສາງສິນຄ້າສຳເລັດ', 'Warehouse registered', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create warehouse', lang);
    }
  };

  const handlePostMovement = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.postStockMovement({
        movementType: mvType,
        productId: mvProdId,
        warehouseId: mvWhId,
        movementDate: new Date().toISOString().slice(0, 10),
        quantityDelta: mvQty,
        inboundUnitCostBase: mvCost || undefined,
        reason: mvReason,
      });
      setMvQty('');
      setMvCost('');
      setMvReason('');
      await alertSuccess('ບັນທຶກການເຄື່ອນໄຫວສາງສຳເລັດ', 'Authoritative stock movement posted', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Stock movement blocked', lang);
    }
  };

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createStockTransfer({
        fromWarehouseId: trFromWh,
        toWarehouseId: trToWh,
        productId: trProdId,
        quantity: trQty,
        transferDate: new Date().toISOString().slice(0, 10),
      });
      setTrQty('');
      await alertSuccess('ສົ່ງສິນຄ້າຂ້າມສາງ (IN_TRANSIT) ສຳເລັດ', 'Inter-office transfer dispatched (IN_TRANSIT)', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Stock transfer failed', lang);
    }
  };

  const handleDispatchTransfer = async (id: string) => {
    try {
      await api.dispatchStockTransfer(id);
      await alertSuccess('ສົ່ງສິນຄ້າອອກຈາກສາງຕົ້ນທາງສຳເລັດ', 'Transfer dispatched (IN_TRANSIT)', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Dispatch failed', lang);
    }
  };

  const handleReceiveTransfer = async (id: string) => {
    try {
      await api.receiveStockTransfer(id);
      await alertSuccess('ຢືນຢັນຮັບສິນຄ້າເຂົ້າສາງປາຍທາງສຳເລັດ', 'Transfer received & closed', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Receive failed', lang);
    }
  };

  const handleStockCount = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createStockCount({
        warehouseId: cntWh,
        productId: cntProd,
        countDate: new Date().toISOString().slice(0, 10),
        countedQuantity: cntQty,
        reason: cntReason,
        applyAdjustment: true,
      });
      setCntQty('');
      setCntReason('');
      await alertSuccess('ບັນທຶກການກວດນັບສາງ & ປັບຍອດສຳເລັດ', 'Stock count & adjustment posted', lang);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Stock count failed';
      await alertError(msg, lang);
      if (msg.toLowerCase().includes('mfa')) onOpenMfa();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 06 · 4E ສາງສິນຄ້າ & ວັດສະດຸ (INVENTORY LEDGER)' : 'GROUP 06 · 4E INVENTORY & WAREHOUSES'}
        title={lang === 'lo' ? 'ສິນຄ້າ, ສາງ VTE-HQ/HSA-OFFICE, ບັນຊີເຄື່ອນໄຫວ & ໂອນຍ້າຍ' : 'Products, Multi-Office Warehouses, Stock Ledger & Transfers'}
        description={
          lang === 'lo'
            ? 'ບັນຊີ Stock Movement Ledger ທີ່ລັອກແຖວ FOR UPDATE, ປ້ອງກັນສາງຕິດລົບ, ຄິດໄລ່ຕົ້ນທຶນສະເລ່ຍ (Weighted Average) ແລະ ໂອນຍ້າຍລະຫວ່າງວຽງຈັນ-ຫົງສາ.'
            : 'Authoritative stock movement ledger with PostgreSQL row-level locking, negative-stock prevention, weighted average valuation, and VTE-HQ ↔ HSA-OFFICE transfers.'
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
                { id: 'products', lo: `ສິນຄ້າ/ວັດສະດຸ (${products.length})`, en: `Products (${products.length})` },
                { id: 'warehouses', lo: `ສາງ & ຍອດຄົງເຫຼືອ (${balances.length})`, en: `Warehouses & Balances (${balances.length})` },
                { id: 'movements', lo: `ບັນຊີເຄື່ອນໄຫວ (${movements.length})`, en: `Movements (${movements.length})` },
                { id: 'transfers', lo: `ໂອນຂ້າມສາງ (${transfers.length})`, en: `Transfers (${transfers.length})` },
                { id: 'counts', lo: `ກວດນັບສາງ (${counts.length})`, en: `Stock Counts (${counts.length})` },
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

      {tab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ເພີ່ມສິນຄ້າ / ວັດສະດຸ' : 'Add Product / Material'}>
            <form onSubmit={handleCreateProduct} className="space-y-3 text-xs">
              <input required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU (e.g. FA-BULK-01)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input required value={prodName} onChange={(e) => setProdName(e.target.value)} placeholder={lang === 'lo' ? 'ຊື່ສິນຄ້າ / ວັດສະດຸ' : 'Product Name'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <div className="grid grid-cols-2 gap-2">
                <input value={uomCode} onChange={(e) => setUomCode(e.target.value)} placeholder="Base UOM (TON/PCS)" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input type="number" value={reorderPt} onChange={(e) => setReorderPt(e.target.value)} placeholder="Reorder Point" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Package className="w-3.5 h-3.5" /> Save Product
              </button>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ທະບຽນສິນຄ້າ & ວັດສະດຸ' : 'Product Master'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">SKU</th>
                    <th className="px-4 py-2.5 text-left font-medium">Name</th>
                    <th className="px-4 py-2.5 text-left font-medium">UOM</th>
                    <th className="px-4 py-2.5 text-left font-medium">Valuation</th>
                    <th className="px-4 py-2.5 text-right font-medium">Reorder Pt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {products.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No products configured yet.</td></tr>
                  ) : (
                    products.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{p.sku}</td>
                        <td className="px-4 py-2.5 font-medium">{lang === 'lo' ? p.nameLo : p.nameEn}</td>
                        <td className="px-4 py-2.5 font-mono">{p.baseUomCode}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{p.valuationMethod}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{Number(p.reorderPoint).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'warehouses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງສາງສິນຄ້າ (VTE-HQ / HSA-OFFICE)' : 'Register Warehouse'}>
            <form onSubmit={handleCreateWarehouse} className="space-y-3 text-xs">
              <select required value={whOfficeId} onChange={(e) => setWhOfficeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Office —</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.code} · {lang === 'lo' ? o.nameLo : o.nameEn}</option>)}
              </select>
              <input required value={whCode} onChange={(e) => setWhCode(e.target.value)} placeholder="Code (e.g. WH-VTE-01)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input required value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="Warehouse Name" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Warehouse className="w-3.5 h-3.5" /> Save Warehouse
              </button>
              <div className="pt-2 text-[11px] text-slate-500">{warehouses.length} warehouse(s) active.</div>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ຍອດສິນຄ້າຄົງເຫຼືອ & ມູນຄ່າສາງ' : 'Live Stock Balances & Valuation'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Warehouse / SKU</th>
                    <th className="px-4 py-2.5 text-right font-medium">On Hand</th>
                    <th className="px-4 py-2.5 text-right font-medium">Avg Cost</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total Value</th>
                    <th className="px-4 py-2.5 text-left font-medium">Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {balances.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center font-sans text-slate-500">No stock balances recorded yet.</td></tr>
                  ) : (
                    balances.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-2.5 font-sans">
                          <div className="font-mono font-semibold text-[#12365B] dark:text-sky-400">{b.warehouseCode} · {b.sku}</div>
                          <div className="text-[11px] text-slate-500">{lang === 'lo' ? b.productNameLo : b.productNameEn}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{Number(b.onHandQuantity).toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{Number(b.weightedAvgCostBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{Number(b.totalValueBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5">
                          <StatusText status={b.belowReorderPoint ? 'LOW_STOCK' : 'ACTIVE'} />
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

      {tab === 'movements' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ບັນທຶກຮັບ-ຈ່າຍສາງ (Negative Stock Blocked)' : 'Post Stock Movement'}>
            <form onSubmit={handlePostMovement} className="space-y-3 text-xs">
              <select value={mvType} onChange={(e) => setMvType(e.target.value as typeof mvType)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="RECEIPT">RECEIPT (ຮັບເຂົ້າ)</option>
                <option value="ISSUE">ISSUE (ເບີກອອກ)</option>
                <option value="ADJUSTMENT_IN">ADJUSTMENT_IN</option>
                <option value="ADJUSTMENT_OUT">ADJUSTMENT_OUT</option>
              </select>
              <select required value={mvWhId} onChange={(e) => setMvWhId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Warehouse —</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.nameLo}</option>)}
              </select>
              <select required value={mvProdId} onChange={(e) => setMvProdId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Product —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.nameLo}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" step="0.01" value={mvQty} onChange={(e) => setMvQty(e.target.value)} placeholder="Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input type="number" step="0.01" value={mvCost} onChange={(e) => setMvCost(e.target.value)} placeholder="Unit Cost (Receipt)" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <input value={mvReason} onChange={(e) => setMvReason(e.target.value)} placeholder="Reason / Ref" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Plus className="w-3.5 h-3.5" /> Post Movement
              </button>
            </form>
          </SectionCard>
          <SectionCard title="Authoritative Stock Movement Ledger" className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-sans">
                    <th className="px-4 py-2.5 text-left font-medium">Movement #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Type</th>
                    <th className="px-4 py-2.5 text-right font-medium">Delta</th>
                    <th className="px-4 py-2.5 text-right font-medium">Balance After</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {movements.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center font-sans text-slate-500">No stock movements recorded yet.</td></tr>
                  ) : (
                    movements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{m.movementNumber}</td>
                        <td className="px-4 py-2.5">{m.movementType}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{m.quantityDelta}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{m.balanceAfter}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{Number(m.totalCostBase).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'transfers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ໂອນຍ້າຍສິນຄ້າຂ້າມສາງ' : 'Inter-Office Stock Transfer'}>
            <form onSubmit={handleTransfer} className="space-y-3 text-xs">
              <select required value={trFromWh} onChange={(e) => setTrFromWh(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— From Warehouse —</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.nameLo}</option>)}
              </select>
              <select required value={trToWh} onChange={(e) => setTrToWh(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— To Warehouse —</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.nameLo}</option>)}
              </select>
              <select required value={trProdId} onChange={(e) => setTrProdId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Product —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.nameLo}</option>)}
              </select>
              <input required type="number" step="0.01" value={trQty} onChange={(e) => setTrQty(e.target.value)} placeholder="Transfer Qty" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <ArrowLeftRight className="w-3.5 h-3.5" /> Execute Transfer
              </button>
            </form>
          </SectionCard>
          <SectionCard title="Stock Transfers" className="lg:col-span-2" noPadding>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs font-mono">
              {transfers.length === 0 ? (
                <div className="p-8 text-center font-sans text-slate-500">No inter-office transfers yet.</div>
              ) : (
                transfers.map((t) => (
                  <div key={t.id} className="px-4 py-3 flex items-center justify-between gap-2">
                    <span>{t.transferNumber} · Qty {t.quantity} ({t.transferDate})</span>
                    <div className="flex items-center gap-2">
                      <StatusText status={t.status} />
                      {t.status === 'REQUESTED' && (
                        <button type="button" onClick={() => handleDispatchTransfer(t.id)} className="px-2 py-1 rounded bg-amber-600 text-white font-sans">
                          {lang === 'lo' ? 'ສົ່ງອອກ' : 'Dispatch'}
                        </button>
                      )}
                      {t.status === 'IN_TRANSIT' && (
                        <button type="button" onClick={() => handleReceiveTransfer(t.id)} className="px-2 py-1 rounded bg-[#16A34A] text-white font-sans">
                          {lang === 'lo' ? 'ຢືນຢັນຮັບ' : 'Receive'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'counts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ກວດນັບສາງ & ປັບຍອດ (Step-Up MFA)' : 'Stock Count & Adjustment (Step-Up MFA)'}>
            <form onSubmit={handleStockCount} className="space-y-3 text-xs">
              <select required value={cntWh} onChange={(e) => setCntWh(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Warehouse —</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.nameLo}</option>)}
              </select>
              <select required value={cntProd} onChange={(e) => setCntProd(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Product —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.nameLo}</option>)}
              </select>
              <input required type="number" step="0.01" value={cntQty} onChange={(e) => setCntQty(e.target.value)} placeholder="Counted Quantity" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input required value={cntReason} onChange={(e) => setCntReason(e.target.value)} placeholder="Audit Count Reason (min 5 chars)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <ClipboardCheck className="w-3.5 h-3.5" /> Record Count & Adjust
              </button>
            </form>
          </SectionCard>
          <SectionCard title="Stock Count History" className="lg:col-span-2" noPadding>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs font-mono">
              {counts.length === 0 ? (
                <div className="p-8 text-center font-sans text-slate-500">No physical stock counts yet.</div>
              ) : (
                counts.map((c) => (
                  <div key={c.id} className="px-4 py-3 flex items-center justify-between">
                    <span>{c.countNumber} · Sys {c.systemQuantity} → Counted {c.countedQuantity} (Var {c.varianceQuantity})</span>
                    <StatusText status={c.status} />
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
