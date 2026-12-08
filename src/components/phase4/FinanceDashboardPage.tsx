import { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  buildDepartmentBudgetSeries,
  buildMonthlyFinanceSeries,
  buildTreasuryCompositionSegments,
  formatCompactLak,
} from '../../phase1/dashboardAnalytics';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard } from '../ui/EnterprisePrimitives';
import {
  DepartmentBudgetBarChart,
  MetricDonutChart,
  MonthlyFinanceComboChart,
} from '../ui/EnterpriseCharts';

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
    void load();
  }, [load]);

  const monthlySeries = useMemo(
    () => buildMonthlyFinanceSeries(data?.monthlyRevenueVsExpense),
    [data?.monthlyRevenueVsExpense],
  );
  const budgetSeries = useMemo(
    () => buildDepartmentBudgetSeries(data?.departmentSpendSummary),
    [data?.departmentSpendSummary],
  );
  const treasurySegments = useMemo(
    () => buildTreasuryCompositionSegments(data),
    [data],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 03 · ໄລຍະທີ 4 ENTERPRISE ERP (STAGING)' : 'GROUP 03 · PHASE 4 ENTERPRISE ERP (STAGING)'}
        title={lang === 'lo' ? 'ແດຊບອດ & ກຣາຟບັນຊີ-ການເງິນ LHSE' : 'LHSE Accounting & Finance Command Center'}
        description={
          lang === 'lo'
            ? 'ພາບລວມເງິນສົດ-ທະນາຄານ, ລູກໜີ້-ເຈົ້າໜີ້, ກຣາຟລາຍຮັບ-ລາຍຈ່າຍ, ກຣາຟງົບປະມານ 5 ພະແນກ ແລະ ບັນຊີຄູ່ GL ຈາກຖານຂໍ້ມູນ PostgreSQL ໂດຍກົງ.'
            : 'Real-time PostgreSQL double-entry ledger, treasury composition, monthly revenue vs expense combo chart, budget utilization, and pending finance approvals.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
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

      {/* Interactive SVG Charts Row 1: Monthly Revenue vs Expense Combo + Treasury Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ກຣາຟທ່າອ່ຽງລາຍຮັບ-ລາຍຈ່າຍ & ກຳໄລສຸດທິ (Posted GL)' : 'Monthly Revenue vs Expense & Net Trend'}
          subtitle={lang === 'lo' ? 'ບໍ່ມີຕົວເລກປອມ — ສະແດງສະເພາະຂໍ້ມູນທີ່ Post ໃນບັນຊີແຍກປະເພດ' : 'Zero fabricated numbers — reflects posted GL entries only'}
        >
          <MonthlyFinanceComboChart lang={lang} rows={monthlySeries} />
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
          title={lang === 'lo' ? 'ກຣາຟໂຄງສ້າງເງິນທຶນ & ງົບປະມານ (LAK)' : 'Treasury & Working Capital Composition'}
          subtitle={lang === 'lo' ? 'ກົດແຕ່ລະໝວດເພື່ອກວດສອບສັດສ່ວນ' : 'Click any segment to inspect share'}
        >
          <MetricDonutChart
            lang={lang}
            segments={treasurySegments}
            centerLabelLo="ຍອດລວມ"
            centerLabelEn="Combined"
            formatValue={(v) => `${formatCompactLak(v)} LAK`}
            emptyLo="ຍັງບໍ່ມີຍອດເງິນສົດ ຫຼື ລາຍການບັນຊີ"
            emptyEn="No treasury balances recorded yet."
          />
        </SectionCard>
      </div>

      {/* Interactive SVG Charts Row 2: Department Budget vs Actual Bar Chart + Office Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ກຣາຟການໃຊ້ງົບປະມານ ທຽບ ແຜນ 5 ພະແນກ (LAK)' : 'Department Budget vs Actual Utilization'}
          subtitle={lang === 'lo' ? 'ແຈ້ງເຕືອນສີແດງອັດຕະໂນມັດເມື່ອໃຊ້ຈ່າຍເກີນງົບປະມານ' : 'Highlights over-budget departments automatically'}
        >
          <DepartmentBudgetBarChart lang={lang} rows={budgetSeries} />
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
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

      {/* Department Spend Table & Upcoming Payables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title={lang === 'lo' ? 'ຕາຕະລາງການໃຊ້ງົບປະມານຕາມ 5 ພະແນກ' : 'Department Budget vs Actual Spend Table'}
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
              className="text-xs font-medium text-[#2879C5] hover:underline whitespace-nowrap"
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
