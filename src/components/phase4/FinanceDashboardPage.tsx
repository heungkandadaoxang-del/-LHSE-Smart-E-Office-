import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Building2,
  ClipboardCheck,
  FileSpreadsheet,
  Landmark,
  Package,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { EnterpriseRoute } from '../../config/navigation';
import { FinanceDashboardPayload } from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard } from '../ui/EnterprisePrimitives';

function fmtLak(value: string | number | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(num);
}

interface FinanceDashboardPageProps {
  lang: Language;
  api: EnterpriseApi;
  onNavigate: (route: EnterpriseRoute) => void;
}

export function FinanceDashboardPage({ lang, api, onNavigate }: FinanceDashboardPageProps) {
  const [data, setData] = useState<FinanceDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getFinanceDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load financial dashboard.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const maxMonthly = Math.max(
    1,
    ...(data?.monthlyRevenueVsExpense ?? []).flatMap((m) => [Number(m.revenueBase), Number(m.expenseBase)]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 03 · ໄລຍະທີ 4 ENTERPRISE ERP (STAGING)' : 'GROUP 03 · PHASE 4 ENTERPRISE ERP (STAGING)'}
        title={lang === 'lo' ? 'ລະບົບບັນຊີ ແລະ ການເງິນ LHSE' : 'LHSE Accounting & Finance Command Center'}
        description={
          lang === 'lo'
            ? 'ພາບລວມເງິນສົດ-ທະນາຄານ, ລູກໜີ້-ເຈົ້າໜີ້, ງົບປະມານ, ບັນຊີຄູ່ GL ແລະ ລາຍການລໍຖ້າອະນຸມັດ ຄິດໄລ່ຈາກຖານຂໍ້ມູນ PostgreSQL ໂດຍກົງ.'
            : 'Real-time PostgreSQL double-entry ledger, treasury, AR/AP, budget commitments, and pending finance approvals across VTE-HQ & HSA-OFFICE.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'lo' ? 'ໂຫຼດຄືນ' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('erp-journals')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ບັນທຶກບັນຊີຄູ່ (JV)' : 'Journal Entries'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('erp-reports')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? '19 ລາຍງານ ERP' : '19 ERP Reports'}</span>
            </button>
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {/* Primary Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ເງິນສົດ & ທະນາຄານ (LAK)' : 'Cash & Bank Balances (LAK)'}
          value={loading ? '...' : fmtLak(data?.cashAndBankTotalBase)}
          caption={lang === 'lo' ? 'ຍອດລວມຈາກທຸກບັນຊີທະນາຄານ & ຄັງເງິນສົດ' : 'Aggregate across active bank & cash accounts'}
          icon={Landmark}
          tone="primary"
          onClick={() => onNavigate('erp-banks')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ລູກໜີ້ຄ້າງຮັບ (AR)' : 'Accounts Receivable (AR)'}
          value={loading ? '...' : fmtLak(data?.arOutstandingBase)}
          caption={lang === 'lo' ? 'ໃບແຈ້ງໜີ້ລູກຄ້າທີ່ຍັງຄ້າງຊຳລະ' : 'Outstanding customer invoices'}
          icon={ArrowDownLeft}
          tone="success"
          onClick={() => onNavigate('erp-receivables')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ເຈົ້າໜີ້ຄ້າງຈ່າຍ (AP)' : 'Accounts Payable (AP)'}
          value={loading ? '...' : fmtLak(data?.apOutstandingBase)}
          caption={lang === 'lo' ? 'ໃບແຈ້ງໜີ້ຜູ້ສະໜອງທີ່ລໍຖ້າຊຳລະ' : 'Outstanding supplier payables'}
          icon={ArrowUpRight}
          tone="warning"
          onClick={() => onNavigate('erp-payables')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ງົບປະມານຄົງເຫຼືອ (Available)' : 'Remaining Budget (LAK)'}
          value={loading ? '...' : fmtLak(data?.budgetRemainingBase)}
          caption={
            lang === 'lo'
              ? `ຈັດສັນ ${fmtLak(data?.budgetAllocatedBase)} · ຜູກພັນ ${fmtLak(data?.budgetCommittedBase)}`
              : `Allocated ${fmtLak(data?.budgetAllocatedBase)} · Committed ${fmtLak(data?.budgetCommittedBase)}`
          }
          icon={Wallet}
          tone="accent"
          onClick={() => onNavigate('erp-budgets')}
        />
      </div>

      {/* YTD P&L + Action Queues */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ລາຍຮັບສະສົມ YTD (GL Posted)' : 'YTD Revenue (Posted GL)'}
          value={loading ? '...' : fmtLak(data?.revenueYtdBase)}
          caption={lang === 'lo' ? `ລາຍຈ່າຍ YTD: ${fmtLak(data?.expenseYtdBase)}` : `YTD Expense: ${fmtLak(data?.expenseYtdBase)}`}
          icon={TrendingUp}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ກຳໄລ/ຂາດທຶນສຸດທິ YTD' : 'YTD Net Result (LAK)'}
          value={loading ? '...' : fmtLak(data?.netResultYtdBase)}
          caption={lang === 'lo' ? 'ຄິດໄລ່ຈາກ Journal ທີ່ Post ແລ້ວເທົ່ານັ້ນ' : 'Derived strictly from posted GL journals'}
          icon={BookOpen}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄຳຂໍຈ່າຍ / PR / JV ລໍຖ້າ' : 'Pending Finance Queues'}
          value={
            loading
              ? '...'
              : (data?.pendingPaymentRequestsCount ?? 0) +
                (data?.pendingPurchaseRequestsCount ?? 0) +
                (data?.pendingJournalsCount ?? 0)
          }
          caption={
            lang === 'lo'
              ? `ຈ່າຍ ${data?.pendingPaymentRequestsCount ?? 0} · PR ${data?.pendingPurchaseRequestsCount ?? 0} · JV ${data?.pendingJournalsCount ?? 0}`
              : `Pay ${data?.pendingPaymentRequestsCount ?? 0} · PR ${data?.pendingPurchaseRequestsCount ?? 0} · Draft JV ${data?.pendingJournalsCount ?? 0}`
          }
          icon={ClipboardCheck}
          tone="warning"
          onClick={() => onNavigate('erp-payments')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ສິນຄ້າໃກ້ໝົດ / Payroll ລໍຖ້າ Post' : 'Low Stock & Unposted Payroll'}
          value={loading ? '...' : `${data?.lowStockItemsCount ?? 0} / ${data?.unpostedPayrollRunsCount ?? 0}`}
          caption={lang === 'lo' ? 'ສິນຄ້າຕ່ຳກວ່າ Reorder · Payroll ພ້ອມ Post GL' : 'Below reorder point · Approved payroll runs'}
          icon={Package}
          tone={(data?.lowStockItemsCount ?? 0) > 0 ? 'danger' : 'accent'}
          onClick={() => onNavigate('erp-warehouses')}
        />
      </div>

      {/* Charts & Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title={lang === 'lo' ? 'ທ່າອ່ຽງລາຍຮັບ ທຽບ ລາຍຈ່າຍ ລາຍເດືອນ (Posted GL)' : 'Monthly Revenue vs Expense Trend (Posted GL)'}
          subtitle={lang === 'lo' ? 'ບໍ່ມີຕົວເລກປອມ — ສະແດງສະເພາະຂໍ້ມູນທີ່ Post ໃນບັນຊີແຍກປະເພດ' : 'Zero fabricated numbers — reflects posted GL entries only'}
        >
          {(data?.monthlyRevenueVsExpense ?? []).length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {lang === 'lo'
                ? 'ຍັງບໍ່ມີລາຍການບັນຊີຄູ່ທີ່ Post ໃນສົກປີນີ້. ກະລຸນາຕັ້ງຜັງບັນຊີ (COA), ສົກປີ ແລະ ບັນທຶກ JV ທຳອິດ.'
                : 'No posted revenue or expense journal entries yet. Configure COA, Fiscal Year, and post your first balanced journal entry.'}
            </div>
          ) : (
            <div className="space-y-3">
              {data!.monthlyRevenueVsExpense.map((row) => {
                const revPct = Math.min(100, Math.round((Number(row.revenueBase) / maxMonthly) * 100));
                const expPct = Math.min(100, Math.round((Number(row.expenseBase) / maxMonthly) * 100));
                return (
                  <div key={row.month} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{row.month}</span>
                      <span className="tabular-nums text-slate-500">
                        Rev {fmtLak(row.revenueBase)} · Exp {fmtLak(row.expenseBase)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-[#16A34A] rounded-full" style={{ width: `${revPct}%` }} />
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-[#2879C5] rounded-full" style={{ width: `${expPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ສະຫຼຸບຕາມສຳນັກງານ (VTE-HQ & HSA-OFFICE)' : 'Office Treasury & Inventory Summary'}
          subtitle={lang === 'lo' ? 'ແຍກຕາມສຳນັກງານໃຫຍ່ວຽງຈັນ ແລະ ໜ້າງານຫົງສາ' : 'Split across Vientiane HQ & Hongsa Power Plant Site'}
        >
          {(data?.officeSummary ?? []).length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນສຳນັກງານໃນຖານຂໍ້ມູນ' : 'No office financial summary records yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {data!.officeSummary.map((off) => (
                <div
                  key={off.officeId}
                  className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Building2 className="w-4 h-4 text-[#12365B] dark:text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {lang === 'lo' ? off.nameLo : off.nameEn}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{off.code}</div>
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {lang === 'lo' ? 'ເງິນສົດ:' : 'Cash:'} {fmtLak(off.cashBase)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {lang === 'lo' ? 'ມູນຄ່າສາງ:' : 'Stock:'} {fmtLak(off.inventoryValueBase)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      {/* Department Spend & Upcoming Payables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title={lang === 'lo' ? 'ການໃຊ້ງົບປະມານຕາມ 5 ພະແນກ' : 'Department Budget vs Actual Spend'}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ພະແນກ' : 'Department'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{lang === 'lo' ? 'ງົບປະມານ (LAK)' : 'Budget (LAK)'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{lang === 'lo' ? 'ໃຊ້ຈ່າຍຈິງ (LAK)' : 'Actual (LAK)'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {(data?.departmentSpendSummary ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                      {lang === 'lo' ? 'ຍັງບໍ່ມີງົບປະມານພະແນກ' : 'No department budget allocations yet.'}
                    </td>
                  </tr>
                ) : (
                  data!.departmentSpendSummary.map((d) => (
                    <tr key={d.departmentId}>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-white">{lang === 'lo' ? d.nameLo : d.nameEn}</div>
                        <div className="font-mono text-[11px] text-slate-500">{d.code}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{fmtLak(d.budgetBase)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">{fmtLak(d.actualBase)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ໃບແຈ້ງໜີ້ຜູ້ສະໜອງໃກ້ຄົບກຳນົດຊຳລະ (AP)' : 'Upcoming Supplier Payables'}
          action={
            <button
              type="button"
              onClick={() => onNavigate('erp-payables')}
              className="text-xs font-medium text-[#2879C5] hover:underline"
            >
              {lang === 'lo' ? 'ເບິ່ງທັງໝົດ →' : 'View all →'}
            </button>
          }
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ເລກໃບແຈ້ງໜີ້' : 'Invoice #'}</th>
                  <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ຜູ້ສະໜອງ' : 'Supplier'}</th>
                  <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ຄົບກຳນົດ' : 'Due Date'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຄ້າງຈ່າຍ' : 'Outstanding'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {(data?.upcomingPayables ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
                        {lang === 'lo' ? 'ບໍ່ມີໃບແຈ້ງໜີ້ຜູ້ສະໜອງຄ້າງຊຳລະ' : 'No unpaid supplier invoices queued.'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  data!.upcomingPayables.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{inv.invoiceNumber}</td>
                      <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">{inv.supplierName}</td>
                      <td className="px-4 py-2.5 font-mono">{inv.dueDate}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">{fmtLak(inv.outstandingBase)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
