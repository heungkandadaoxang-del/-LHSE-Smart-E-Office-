import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Eye,
  FileText,
  PhoneCall,
  Plus,
  RefreshCw,
  ShoppingCart,
  UserPlus,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  CustomerInvoiceRecord,
  CustomerRecord,
  ProspectRecord,
  QuotationRecord,
  SalesActivityRecord,
  SalesOpportunityRecord,
  SalesOrderRecord,
} from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type CrmTab = 'customers' | 'prospects' | 'opportunities' | 'activities' | 'quotations' | 'orders';

const KANBAN_STAGES: Array<SalesOpportunityRecord['stage']> = [
  'LEAD',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
  'LOST',
];

interface CrmSalesPageProps {
  lang: Language;
  initialTab?: CrmTab;
  selectedCustomerId?: string | null;
  api: EnterpriseApi;
  onSelectCustomer?: (id: string | null) => void;
}

export function CrmSalesPage({
  lang,
  initialTab = 'customers',
  selectedCustomerId = null,
  api,
  onSelectCustomer,
}: CrmSalesPageProps) {
  const [tab, setTab] = useState<CrmTab>(initialTab);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [prospects, setProspects] = useState<ProspectRecord[]>([]);
  const [opportunities, setOpportunities] = useState<SalesOpportunityRecord[]>([]);
  const [activities, setActivities] = useState<SalesActivityRecord[]>([]);
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrderRecord[]>([]);
  const [customer360, setCustomer360] = useState<{
    customer: CustomerRecord;
    opportunities: SalesOpportunityRecord[];
    activities: SalesActivityRecord[];
    quotations: QuotationRecord[];
    salesOrders: SalesOrderRecord[];
    invoices: CustomerInvoiceRecord[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  // Forms
  const [custCode, setCustCode] = useState('');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');

  const [prosCompany, setProsCompany] = useState('');
  const [prosContact, setProsContact] = useState('');
  const [prosVal, setProsVal] = useState('0');

  const [oppTitle, setOppTitle] = useState('');
  const [oppCustId, setOppCustId] = useState('');
  const [oppValue, setOppValue] = useState('');

  const [actSubject, setActSubject] = useState('');
  const [actType, setActType] = useState<'CALL' | 'MEETING' | 'SITE_VISIT' | 'EMAIL' | 'FOLLOW_UP'>('CALL');

  const [qtCustId, setQtCustId] = useState('');
  const [qtDesc, setQtDesc] = useState('');
  const [qtQty, setQtQty] = useState('1');
  const [qtPrice, setQtPrice] = useState('');

  const [soCustId, setSoCustId] = useState('');
  const [soDesc, setSoDesc] = useState('');
  const [soQty, setSoQty] = useState('1');
  const [soPrice, setSoPrice] = useState('');
  const [soFlyAshRef, setSoFlyAshRef] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p, o, a, q, s] = await Promise.all([
        api.listCustomers(),
        api.listProspects(),
        api.listOpportunities(),
        api.listSalesActivities(),
        api.listQuotations(),
        api.listSalesOrders(),
      ]);
      setCustomers(c);
      setProspects(p);
      setOpportunities(o);
      setActivities(a);
      setQuotations(q);
      setSalesOrders(s);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load CRM & Sales records', lang);
    } finally {
      setLoading(false);
    }
  }, [api, lang]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedCustomerId) {
      api.getCustomer360(selectedCustomerId).then(setCustomer360).catch(() => setCustomer360(null));
    }
  }, [selectedCustomerId, api]);

  const handleCreateCustomer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createCustomer({ customerCode: custCode, nameLo: custName, nameEn: custName, phone: custPhone });
      setCustCode('');
      setCustName('');
      setCustPhone('');
      await alertSuccess('ເພີ່ມລູກຄ້າສຳເລັດ', 'Customer created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create customer', lang);
    }
  };

  const handleCreateProspect = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createProspect({ companyName: prosCompany, contactName: prosContact, estimatedValueBase: prosVal });
      setProsCompany('');
      setProsContact('');
      setProsVal('0');
      await alertSuccess('ເພີ່ມລູກຄ້າມຸ່ງຫວັງສຳເລັດ', 'Prospect created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create prospect', lang);
    }
  };

  const handleConvertProspect = async (p: ProspectRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ແປງ "${p.companyName}" ເປັນລູກຄ້າຕົວຈິງ?`,
      titleEn: `Convert "${p.companyName}" to active Customer?`,
      textLo: 'ລະບົບຈະສ້າງທະບຽນລູກຄ້າໃໝ່ ແລະ ເຊື່ອມໂຍງປະຫວັດ CRM ອັດຕະໂນມັດ.',
      textEn: 'Creates a verified customer record and links prospect history.',
      confirmLo: 'ແປງເປັນລູກຄ້າ',
      confirmEn: 'Convert to Customer',
      onConfirm: async () => {
        await api.convertProspectToCustomer(p.id);
        await loadAll();
      },
    });
  };

  const handleCreateOpportunity = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createOpportunity({
        titleLo: oppTitle,
        titleEn: oppTitle,
        customerId: oppCustId || null,
        expectedValueBase: oppValue || '0',
      });
      setOppTitle('');
      setOppValue('');
      await alertSuccess('ສ້າງໂອກາດການຂາຍສຳເລັດ', 'Opportunity added to pipeline', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create opportunity', lang);
    }
  };

  const handleMoveStage = async (opp: SalesOpportunityRecord, nextStage: SalesOpportunityRecord['stage']) => {
    try {
      await api.updateOpportunityStage(opp.id, nextStage);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to update stage', lang);
    }
  };

  const handleCreateActivity = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createSalesActivity({
        subject: actSubject,
        activityType: actType,
        activityDate: new Date().toISOString().slice(0, 10),
      });
      setActSubject('');
      await alertSuccess('ບັນທຶກກິດຈະກຳການຂາຍສຳເລັດ', 'Sales activity logged', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to log activity', lang);
    }
  };

  const handleCreateQuotation = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const today = new Date().toISOString().slice(0, 10);
      const validUntil = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      await api.createQuotation({
        customerId: qtCustId,
        quotationDate: today,
        validUntil,
        lines: [{ description: qtDesc, quantity: qtQty, unitPrice: qtPrice }],
      });
      setQtDesc('');
      setQtPrice('');
      await alertSuccess('ສ້າງໃບສະເໜີລາຄາສຳເລັດ', 'Quotation created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create quotation', lang);
    }
  };

  const handleCreateSalesOrder = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createSalesOrder({
        customerId: soCustId,
        orderDate: new Date().toISOString().slice(0, 10),
        flyAshDispatchRef: soFlyAshRef || undefined,
        lines: [{ description: soDesc, quantity: soQty, unitPrice: soPrice }],
      });
      setSoDesc('');
      setSoPrice('');
      setSoFlyAshRef('');
      await alertSuccess('ສ້າງໃບສັ່ງຂາຍ (SO) ສຳເລັດ', 'Sales Order confirmed', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create sales order', lang);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 04 · 4C ລູກຄ້າ CRM, ໂອກາດການຂາຍ & ໃບສັ່ງຂາຍ' : 'GROUP 04 · 4C CRM, PIPELINE & SALES ORDERS'}
        title={lang === 'lo' ? 'ລະບົບບໍລິຫານລູກຄ້າ (CRM 360°), Kanban & ການຂາຍ' : 'Enterprise CRM 360°, Pipeline Kanban & Sales Management'}
        description={
          lang === 'lo'
            ? 'ທະບຽນລູກຄ້າ Customer 360°, ແປງລູກຄ້າມຸ່ງຫວັງ, ກະດານ Kanban ໂອກາດການຂາຍ, ໃບສະເໜີລາຄາ ແລະ ໃບສັ່ງຂາຍພ້ອມອ້າງອີງ Fly Ash.'
            : 'Customer 360° profiles, prospect conversion, interactive Kanban sales pipeline, activity tracking, quotations, and sales orders (Fly Ash dispatch ready).'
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
                { id: 'customers', lo: `ລູກຄ້າ (${customers.length})`, en: `Customers (${customers.length})` },
                { id: 'prospects', lo: `ລູກຄ້າມຸ່ງຫວັງ (${prospects.length})`, en: `Prospects (${prospects.length})` },
                { id: 'opportunities', lo: `Kanban ໂອກາດ (${opportunities.length})`, en: `Kanban Pipeline (${opportunities.length})` },
                { id: 'activities', lo: `ກິດຈະກຳ (${activities.length})`, en: `Activities (${activities.length})` },
                { id: 'quotations', lo: `ໃບສະເໜີລາຄາ (${quotations.length})`, en: `Quotations (${quotations.length})` },
                { id: 'orders', lo: `ໃບສັ່ງຂາຍ (${salesOrders.length})`, en: `Sales Orders (${salesOrders.length})` },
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

      {tab === 'customers' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <SectionCard title={lang === 'lo' ? 'ເພີ່ມລູກຄ້າໃໝ່' : 'Register Customer'}>
              <form onSubmit={handleCreateCustomer} className="space-y-3 text-xs">
                <input required value={custCode} onChange={(e) => setCustCode(e.target.value)} placeholder="Customer Code (e.g. CUS-001)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required value={custName} onChange={(e) => setCustName(e.target.value)} placeholder={lang === 'lo' ? 'ຊື່ບໍລິສັດ / ລູກຄ້າ' : 'Customer Name'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
                <input value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="Phone" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
                <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                  <Building2 className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ບັນທຶກລູກຄ້າ' : 'Save Customer'}</span>
                </button>
              </form>
            </SectionCard>

            <SectionCard title={lang === 'lo' ? 'ທະບຽນລູກຄ້າ' : 'Customer Directory'} className="lg:col-span-2" noPadding>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-2.5 text-left font-medium">Code</th>
                      <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                      <th className="px-4 py-2.5 text-left font-medium">Phone</th>
                      <th className="px-4 py-2.5 text-left font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">360°</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {customers.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນລູກຄ້າ' : 'No customers registered yet.'}</td></tr>
                    ) : (
                      customers.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{c.customerCode}</td>
                          <td className="px-4 py-2.5 font-medium">{lang === 'lo' ? c.nameLo : c.nameEn}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">{c.phone || '—'}</td>
                          <td className="px-4 py-2.5"><StatusText status={c.status} /></td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                const profile = await api.getCustomer360(c.id);
                                setCustomer360(profile);
                                onSelectCustomer?.(c.id);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                            >
                              <Eye className="w-3 h-3" /> 360°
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

          {customer360 && (
            <SectionCard
              title={`Customer 360° — ${customer360.customer.customerCode} · ${lang === 'lo' ? customer360.customer.nameLo : customer360.customer.nameEn}`}
              subtitle={`Opportunities: ${customer360.opportunities.length} · Quotations: ${customer360.quotations.length} · Sales Orders: ${customer360.salesOrders.length} · Invoices: ${customer360.invoices.length}`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Payment Terms / Credit Limit</div>
                  <div className="font-mono font-semibold mt-1">{customer360.customer.paymentTermsDays} days · {Number(customer360.customer.creditLimitBase).toLocaleString()} LAK</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Open Opportunities</div>
                  <div className="font-mono font-semibold mt-1">{customer360.opportunities.length}</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Invoiced Total</div>
                  <div className="font-mono font-semibold mt-1">
                    {customer360.invoices.reduce((s, i) => s + Number(i.totalBase), 0).toLocaleString()} LAK
                  </div>
                </div>
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {tab === 'prospects' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ເພີ່ມລູກຄ້າມຸ່ງຫວັງ (Prospect)' : 'Add Prospect'}>
            <form onSubmit={handleCreateProspect} className="space-y-3 text-xs">
              <input required value={prosCompany} onChange={(e) => setProsCompany(e.target.value)} placeholder="Company Name" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input value={prosContact} onChange={(e) => setProsContact(e.target.value)} placeholder="Contact Person" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input type="number" value={prosVal} onChange={(e) => setProsVal(e.target.value)} placeholder="Estimated Value (LAK)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <UserPlus className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ບັນທຶກ Prospect' : 'Save Prospect'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard title={lang === 'lo' ? 'ລາຍຊື່ລູກຄ້າມຸ່ງຫວັງ' : 'Prospects Queue'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Code</th>
                    <th className="px-4 py-2.5 text-left font-medium">Company</th>
                    <th className="px-4 py-2.5 text-right font-medium">Est. Value</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {prospects.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີລູກຄ້າມຸ່ງຫວັງ' : 'No prospects yet.'}</td></tr>
                  ) : (
                    prospects.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">{p.prospectCode}</td>
                        <td className="px-4 py-2.5 font-medium">{p.companyName}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{Number(p.estimatedValueBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={p.status} /></td>
                        <td className="px-4 py-2.5 text-right">
                          {p.status !== 'CONVERTED' && (
                            <button type="button" onClick={() => handleConvertProspect(p)} className="px-2 py-1 rounded bg-[#2879C5] text-white">
                              Convert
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

      {tab === 'opportunities' && (
        <div className="space-y-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງໂອກາດການຂາຍໃໝ່' : 'New Sales Opportunity'}>
            <form onSubmit={handleCreateOpportunity} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <input required value={oppTitle} onChange={(e) => setOppTitle(e.target.value)} placeholder={lang === 'lo' ? 'ຫົວຂໍ້ໂອກາດການຂາຍ' : 'Opportunity Title'} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <select value={oppCustId} onChange={(e) => setOppCustId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Customer (Optional) —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.nameLo}</option>)}
              </select>
              <input type="number" value={oppValue} onChange={(e) => setOppValue(e.target.value)} placeholder="Expected Value (LAK)" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Briefcase className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ເພີ່ມໃນ Kanban' : 'Add to Pipeline'}</span>
              </button>
            </form>
          </SectionCard>

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {KANBAN_STAGES.map((stage) => {
              const cards = opportunities.filter((o) => o.stage === stage);
              const idx = KANBAN_STAGES.indexOf(stage);
              const nextStage = idx < KANBAN_STAGES.length - 2 ? KANBAN_STAGES[idx + 1] : null;
              return (
                <div key={stage} className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 pb-2">
                    <span className="font-mono text-[11px] font-bold text-[#12365B] dark:text-sky-400">{stage}</span>
                    <span className="font-mono text-[11px] text-slate-500">{cards.length}</span>
                  </div>
                  {cards.length === 0 ? (
                    <div className="py-6 text-center text-[11px] text-slate-400">—</div>
                  ) : (
                    cards.map((o) => (
                      <div key={o.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5 text-xs">
                        <div className="font-mono text-[10px] text-slate-500">{o.opportunityCode}</div>
                        <div className="font-medium text-slate-900 dark:text-white leading-snug">{lang === 'lo' ? o.titleLo : o.titleEn}</div>
                        <div className="font-mono text-[11px] font-semibold text-[#16A34A]">{Number(o.expectedValueBase).toLocaleString()} LAK</div>
                        {nextStage && (
                          <button type="button" onClick={() => handleMoveStage(o, nextStage)} className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2879C5] hover:underline">
                            <span>Move → {nextStage}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'activities' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ບັນທຶກກິດຈະກຳການຂາຍ' : 'Log Sales Activity'}>
            <form onSubmit={handleCreateActivity} className="space-y-3 text-xs">
              <select value={actType} onChange={(e) => setActType(e.target.value as typeof actType)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="CALL">CALL</option>
                <option value="MEETING">MEETING</option>
                <option value="SITE_VISIT">SITE_VISIT</option>
                <option value="EMAIL">EMAIL</option>
                <option value="FOLLOW_UP">FOLLOW_UP</option>
              </select>
              <input required value={actSubject} onChange={(e) => setActSubject(e.target.value)} placeholder={lang === 'lo' ? 'ຫົວຂໍ້ການຕິດຕໍ່ລູກຄ້າ' : 'Activity Subject'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <PhoneCall className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ບັນທຶກກິດຈະກຳ' : 'Log Activity'}</span>
              </button>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ປະຫວັດກິດຈະກຳ' : 'Activity Log'} className="lg:col-span-2" noPadding>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
              {activities.length === 0 ? (
                <div className="p-8 text-center text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີກິດຈະກຳ' : 'No sales activities logged yet.'}</div>
              ) : (
                activities.map((a) => (
                  <div key={a.id} className="px-4 py-3 flex items-center justify-between">
                    <div>
                      <span className="font-mono text-[11px] font-semibold text-[#2879C5] mr-2">{a.activityType}</span>
                      <span className="font-medium">{a.subject}</span>
                    </div>
                    <span className="font-mono text-slate-500">{a.activityDate}</span>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'quotations' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງໃບສະເໜີລາຄາ' : 'Create Quotation'}>
            <form onSubmit={handleCreateQuotation} className="space-y-3 text-xs">
              <select required value={qtCustId} onChange={(e) => setQtCustId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Select Customer —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.customerCode} · {c.nameLo}</option>)}
              </select>
              <input required value={qtDesc} onChange={(e) => setQtDesc(e.target.value)} placeholder="Item Description" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" value={qtQty} onChange={(e) => setQtQty(e.target.value)} placeholder="Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required type="number" value={qtPrice} onChange={(e) => setQtPrice(e.target.value)} placeholder="Unit Price" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <FileText className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ສ້າງໃບສະເໜີລາຄາ' : 'Create Quotation'}</span>
              </button>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ທະບຽນໃບສະເໜີລາຄາ' : 'Quotations'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Quotation #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Valid Until</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total (LAK)</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {quotations.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center font-sans text-slate-500">No quotations yet.</td></tr>
                  ) : (
                    quotations.map((q) => (
                      <tr key={q.id}>
                        <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{q.quotationNumber}</td>
                        <td className="px-4 py-2.5">{q.validUntil}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{Number(q.totalBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={q.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງໃບສັ່ງຂາຍ (Sales Order)' : 'Create Sales Order'}>
            <form onSubmit={handleCreateSalesOrder} className="space-y-3 text-xs">
              <select required value={soCustId} onChange={(e) => setSoCustId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Select Customer —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.customerCode} · {c.nameLo}</option>)}
              </select>
              <input required value={soDesc} onChange={(e) => setSoDesc(e.target.value)} placeholder="Product / Fly Ash Batch" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" value={soQty} onChange={(e) => setSoQty(e.target.value)} placeholder="Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                <input required type="number" value={soPrice} onChange={(e) => setSoPrice(e.target.value)} placeholder="Unit Price" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              </div>
              <input value={soFlyAshRef} onChange={(e) => setSoFlyAshRef(e.target.value)} placeholder="Fly Ash Dispatch Ref (Optional)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <ShoppingCart className="w-3.5 h-3.5" /> <span>{lang === 'lo' ? 'ສ້າງໃບສັ່ງຂາຍ' : 'Confirm Sales Order'}</span>
              </button>
            </form>
          </SectionCard>
          <SectionCard title={lang === 'lo' ? 'ທະບຽນໃບສັ່ງຂາຍ' : 'Sales Orders'} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">SO #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Date</th>
                    <th className="px-4 py-2.5 text-left font-medium">Fly Ash Ref</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total (LAK)</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {salesOrders.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center font-sans text-slate-500">No sales orders yet.</td></tr>
                  ) : (
                    salesOrders.map((so) => (
                      <tr key={so.id}>
                        <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{so.orderNumber}</td>
                        <td className="px-4 py-2.5">{so.orderDate}</td>
                        <td className="px-4 py-2.5 text-slate-500">{so.flyAshDispatchRef || '—'}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{Number(so.totalBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={so.status} /></td>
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
