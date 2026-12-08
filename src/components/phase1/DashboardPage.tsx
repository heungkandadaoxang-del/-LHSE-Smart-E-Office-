import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Calendar,
  CheckSquare,
  FileCheck2,
  Fingerprint,
  Landmark,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DashboardPayload } from '../../phase1/types';
import { buildDepartmentCapacityRows, formatLakCurrency } from '../../phase1/domainLogic';
import {
  buildActivityTimeline,
  buildAttendanceDonutSegments,
  buildDepartmentBudgetSeries,
  buildMonthlyFinanceSeries,
  buildPayrollBreakdownSegments,
  buildPendingHrmRequestBars,
  buildTreasuryCompositionSegments,
  buildWorkflowValueByDepartment,
  filterDashboardByOffice,
  formatCompactLak,
} from '../../phase1/dashboardAnalytics';
import { HrmDashboardPayload } from '../../phase3/types';
import { FinanceDashboardPayload } from '../../phase4/types';
import { EnterpriseRoute } from '../../config/navigation';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import {
  ActivityTimelineAreaChart,
  CategoryColumnChart,
  DepartmentBudgetBarChart,
  DepartmentHeadcountChart,
  MetricDonutChart,
  MonthlyFinanceComboChart,
  OfficeFootprintChart,
  WorkflowPipelineDonutChart,
  WorkflowValueByDeptChart,
} from '../ui/EnterpriseCharts';

export type { EnterpriseRoute };

type DashboardLens = 'executive' | 'hrm' | 'finance';

interface DashboardPageProps {
  lang: Language;
  api?: EnterpriseApi;
  data: DashboardPayload | null;
  loading: boolean;
  error: string | null;
  onNavigate: (route: EnterpriseRoute) => void;
  onRetry: () => void;
}

export function DashboardPage({
  lang,
  api,
  data,
  loading,
  error,
  onNavigate,
  onRetry,
}: DashboardPageProps) {
  const [activeLens, setActiveLens] = useState<DashboardLens>('executive');
  const [selectedOfficeId, setSelectedOfficeId] = useState<string>('ALL');

  const [hrmData, setHrmData] = useState<HrmDashboardPayload | null>(null);
  const [hrmLoading, setHrmLoading] = useState(false);
  const [hrmError, setHrmError] = useState<string | null>(null);

  const [financeData, setFinanceData] = useState<FinanceDashboardPayload | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [financeError, setFinanceError] = useState<string | null>(null);

  const loadHrmLens = useCallback(async () => {
    if (!api) return;
    setHrmLoading(true);
    setHrmError(null);
    try {
      const res = await api.getHrmDashboard();
      setHrmData(res);
    } catch (err) {
      setHrmError(err instanceof Error ? err.message : 'Unable to load HRM analytics.');
    } finally {
      setHrmLoading(false);
    }
  }, [api]);

  const loadFinanceLens = useCallback(async () => {
    if (!api) return;
    setFinanceLoading(true);
    setFinanceError(null);
    try {
      const res = await api.getFinanceDashboard();
      setFinanceData(res);
    } catch (err) {
      setFinanceError(err instanceof Error ? err.message : 'Unable to load Finance analytics.');
    } finally {
      setFinanceLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (activeLens === 'hrm' && !hrmData && !hrmLoading && !hrmError) {
      void loadHrmLens();
    }
    if (activeLens === 'finance' && !financeData && !financeLoading && !financeError) {
      void loadFinanceLens();
    }
  }, [activeLens, hrmData, hrmLoading, hrmError, financeData, financeLoading, financeError, loadHrmLens, loadFinanceLens]);

  const scoped = useMemo(
    () => filterDashboardByOffice(data, selectedOfficeId),
    [data, selectedOfficeId],
  );

  const activeEmployees = useMemo(
    () => scoped.employees.filter((e) => e.status === 'ACTIVE'),
    [scoped.employees],
  );

  const pendingWorkflows = useMemo(
    () => scoped.workflows.filter((w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW'),
    [scoped.workflows],
  );

  const deptCapacity = useMemo(
    () => buildDepartmentCapacityRows(data?.departments ?? [], scoped.employees),
    [data?.departments, scoped.employees],
  );

  const workflowValueByDept = useMemo(
    () => buildWorkflowValueByDepartment(data?.departments ?? [], scoped.workflows),
    [data?.departments, scoped.workflows],
  );

  const activityTimeline = useMemo(
    () => buildActivityTimeline(scoped.workflows, scoped.recentAudits, 7),
    [scoped.workflows, scoped.recentAudits],
  );

  const staffByOffice = useMemo(() => {
    const map = new Map<string, number>();
    for (const emp of (data?.employees ?? []).filter((e) => e.status === 'ACTIVE')) {
      map.set(emp.officeId, (map.get(emp.officeId) ?? 0) + 1);
    }
    return map;
  }, [data?.employees]);

  const workflowsByOffice = useMemo(() => {
    const map = new Map<string, number>();
    for (const wf of data?.workflows ?? []) {
      map.set(wf.officeId, (map.get(wf.officeId) ?? 0) + 1);
    }
    return map;
  }, [data?.workflows]);

  // HRM lens chart series
  const hrmDeptCapacityRows = useMemo(
    () =>
      (hrmData?.departmentHeadcount ?? []).map((d) => ({
        departmentId: d.departmentId,
        code: d.code,
        nameLo: d.nameLo,
        nameEn: d.nameEn,
        headcountTarget: d.target || 1,
        activeCount: d.active,
        utilizationPercent: d.target > 0 ? Math.round((d.active / d.target) * 100) : 0,
      })),
    [hrmData?.departmentHeadcount],
  );
  const attendanceSegments = useMemo(
    () => buildAttendanceDonutSegments(hrmData?.attendanceToday),
    [hrmData?.attendanceToday],
  );
  const pendingHrmBars = useMemo(() => buildPendingHrmRequestBars(hrmData), [hrmData]);
  const payrollSegments = useMemo(
    () => buildPayrollBreakdownSegments(hrmData?.latestPayrollRun),
    [hrmData?.latestPayrollRun],
  );

  // Finance lens chart series
  const monthlyFinanceRows = useMemo(
    () => buildMonthlyFinanceSeries(financeData?.monthlyRevenueVsExpense),
    [financeData?.monthlyRevenueVsExpense],
  );
  const budgetSeries = useMemo(
    () => buildDepartmentBudgetSeries(financeData?.departmentSpendSummary),
    [financeData?.departmentSpendSummary],
  );
  const treasurySegments = useMemo(
    () => buildTreasuryCompositionSegments(financeData),
    [financeData],
  );

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-[#0F172A] border border-red-200 dark:border-red-900/60">
        <h2 className="text-base font-semibold text-[#DC2626] dark:text-red-400">
          {lang === 'lo' ? 'ບໍ່ສາມາດໂຫຼດຂໍ້ມູນໜ້າຫຼັກອົງກອນໄດ້' : 'Unable to load Enterprise Dashboard'}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744]"
        >
          {lang === 'lo' ? 'ລອງໃໝ່' : 'Retry'}
        </button>
      </div>
    );
  }

  const officeLookup = new Map(data.offices.map((o) => [o.id, o]));
  const deptLookup = new Map(data.departments.map((d) => [d.id, d]));

  const canViewPayrollSummary =
    hrmData && hrmData.viewerRole !== 'SUPER_ADMIN' && hrmData.viewerRole !== 'EMPLOYEE';

  return (
    <div className="space-y-6">
      {/* Executive Command Header */}
      <PageHeader
        kicker={`${data.organization.code} · ${data.organization.timezone} · ${data.organization.currency}`}
        title={
          lang === 'lo'
            ? 'ແດຊບອດບໍລິຫານ ແລະ ກຣາຟວິເຄາະອົງກອນ LHSE'
            : 'LHSE Executive Dashboard & Analytics'
        }
        description={
          lang === 'lo'
            ? `${data.organization.nameLo} — ພາບລວມກຳລັງພົນ 5 ພະແນກ, 2 ຫ້ອງການແຍກກັນ, ສູນອະນຸມັດກາງ, ກຣາຟ HRM ແລະ ການເງິນ ERP ແບບ Real-Time.`
            : `${data.organization.nameEn} — Interactive analytics across 5 departments, 2 offices, central approvals, HRM attendance, and ERP finance.`
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors whitespace-nowrap"
            >
              {lang === 'lo' ? 'ຈັດການພະນັກງານ & ການຍ້າຍ' : 'Manage Employees'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E66AA] text-white transition-colors whitespace-nowrap"
            >
              {lang === 'lo' ? 'ສູນອະນຸມັດກາງ' : 'Approval Center'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reporting')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ລາຍງານ CSV' : 'Reports'}</span>
            </button>
          </>
        }
      />

      {/* Interactive Analytics Toolbar: Dashboard Lens Switcher + Office Scope Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={lang === 'lo' ? 'ມຸມມອງກຣາຟແດຊບອດ' : 'Dashboard analytics views'}
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800"
        >
          {(
            [
              { id: 'executive', lo: 'ພາບລວມອົງກອນ', en: 'Executive Overview' },
              { id: 'hrm', lo: 'ກຣາຟ HRM & ກຳລັງພົນ', en: 'HRM & Workforce' },
              { id: 'finance', lo: 'ກຣາຟການເງິນ & ERP', en: 'Finance & ERP' },
            ] as const
          ).map((tab) => {
            const active = activeLens === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveLens(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#0F172A] text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {lang === 'lo' ? tab.lo : tab.en}
              </button>
            );
          })}
        </div>

        {activeLens === 'executive' && (
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSelectedOfficeId('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                selectedOfficeId === 'ALL'
                  ? 'bg-white dark:bg-[#0F172A] text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'lo' ? 'ທຸກຫ້ອງການ' : 'All Offices'}
            </button>
            {data.offices.map((off) => {
              const active = selectedOfficeId === off.id;
              return (
                <button
                  key={off.id}
                  type="button"
                  onClick={() => setSelectedOfficeId(off.id)}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#0F172A] text-[#12365B] dark:text-sky-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {off.code}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ================================================================ */}
      {/* LENS 1: EXECUTIVE OVERVIEW                                       */}
      {/* ================================================================ */}
      {activeLens === 'executive' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label={lang === 'lo' ? 'ພະນັກງານໃນທະບຽນ / ແຜນອົງກອນ' : 'Active Staff / Target'}
              value={activeEmployees.length}
              subValue={`/ ${data.organization.targetHeadcount}`}
              caption={
                selectedOfficeId === 'ALL'
                  ? lang === 'lo'
                    ? 'ກະຈາຍໃນ 5 ພະແນກຫຼັກ'
                    : 'Across 5 core departments'
                  : officeLookup.get(selectedOfficeId)?.code ?? 'Scoped Office'
              }
              icon={Users}
              tone="primary"
              onClick={() => onNavigate('employees')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ພະແນກ / ຫ້ອງການແຍກກັນ' : 'Departments / Offices'}
              value={data.departments.length}
              subValue={`/ ${data.offices.length}`}
              caption="VTE-HQ · HSA-OFFICE"
              icon={Building2}
              tone="accent"
              onClick={() => onNavigate('organization')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ຄຳຂໍລໍຖ້າການອະນຸມັດ' : 'Pending Approvals'}
              value={pendingWorkflows.length}
              subValue={`/ ${scoped.workflows.length}`}
              caption={lang === 'lo' ? 'ບັງຄັບໃຊ້ SOD-01 ຫ້າມອະນຸມັດຕົນເອງ' : 'SOD-01 no self-approval active'}
              icon={CheckSquare}
              tone="warning"
              onClick={() => onNavigate('workflows')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ບັນທຶກກວດສອບ & ຄວາມປອດໄພ' : 'Immutable Audit Trail'}
              value={scoped.recentAudits.length}
              caption={lang === 'lo' ? 'SHA-256 Hash Chain & ຜົນກວດໄລຍະ 1' : 'SHA-256 Hash Chain verified'}
              icon={FileCheck2}
              tone="success"
              onClick={() => onNavigate('security-verification')}
            />
          </div>

          {/* Analytics Row 1: Department Capacity + Approval Pipeline Donut */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <SectionCard
              className="lg:col-span-7"
              title={lang === 'lo' ? 'ກຣາຟກຳລັງພົນ 5 ພະແນກ ທຽບແຜນ 103 ຄົນ' : 'Department Capacity vs Target (103)'}
              subtitle={
                lang === 'lo'
                  ? 'ເອົາເມົ້າຊີ້ ຫຼື ກົດແທ່ງກຣາຟເພື່ອໄປທີ່ໂຄງສ້າງພະແນກ'
                  : 'Hover or click any department column to inspect structure'
              }
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('hrm-org-chart')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'ຜັງອົງກອນ' : 'Org Chart'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              }
            >
              <DepartmentHeadcountChart
                lang={lang}
                rows={deptCapacity}
                onSelectDepartment={() => onNavigate('organization')}
              />
            </SectionCard>

            <SectionCard
              className="lg:col-span-5"
              title={lang === 'lo' ? 'ສະຖານະສູນອະນຸມັດກາງ' : 'Approval Pipeline Status'}
              subtitle={lang === 'lo' ? 'ກົດແຕ່ລະໝວດເພື່ອເບິ່ງມູນຄ່າ LAK' : 'Click segments to inspect LAK totals'}
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('workflows')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'ທັງໝົດ' : 'View all'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              }
            >
              <WorkflowPipelineDonutChart lang={lang} workflows={scoped.workflows} />
            </SectionCard>
          </div>

          {/* Analytics Row 2: Workflow Value by Dept + 7-Day Activity & Audit Area Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <SectionCard
              className="lg:col-span-7"
              title={lang === 'lo' ? 'ກຣາຟມູນຄ່າຄຳຂໍອະນຸມັດຕາມ 5 ພະແນກ (LAK)' : 'Approval Value by Department (LAK)'}
              subtitle={
                lang === 'lo'
                  ? 'ປຽບທຽບມູນຄ່າທີ່ອະນຸມັດແລ້ວ ທຽບ ລໍຖ້າອະນຸມັດ ແຍກຕາມພະແນກ'
                  : 'Approved vs Pending request value across LHSE departments'
              }
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('workflows')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'ສູນອະນຸມັດ' : 'Workflows'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              }
            >
              <WorkflowValueByDeptChart
                lang={lang}
                rows={workflowValueByDept}
                onSelectDepartment={() => onNavigate('workflows')}
              />
            </SectionCard>

            <SectionCard
              className="lg:col-span-5"
              title={lang === 'lo' ? 'ກຣາຟທ່າອ່ຽງການເຄື່ອນໄຫວ & Audit (7 ວັນ)' : 'Activity & Audit Velocity (7-Day)'}
              subtitle={
                lang === 'lo'
                  ? 'ຈຳນວນບັນທຶກກວດສອບ ແລະ ຄຳຂໍອະນຸມັດຈາກຂໍ້ມູນຈິງ'
                  : 'Daily audit logs & workflow submissions from live timestamps'
              }
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('audit')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'Audit Log' : 'Audit Log'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              }
            >
              <ActivityTimelineAreaChart lang={lang} points={activityTimeline} />
            </SectionCard>
          </div>

          {/* Operational Split: Recent Approval Queue + Office Footprint */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <SectionCard
              className="lg:col-span-7"
              title={lang === 'lo' ? 'ລາຍການອະນຸມັດລ່າສຸດ' : 'Recent Approval Queue'}
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('workflows')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'ເປີດສູນອະນຸມັດ' : 'Open queue'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              }
            >
              {scoped.workflows.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  <p>{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍອະນຸມັດໃນຂອບເຂດນີ້' : 'No workflow requests recorded in this scope.'}</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('workflows')}
                    className="mt-3 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] text-white"
                  >
                    {lang === 'lo' ? 'ສ້າງຄຳຂໍທຳອິດ' : 'Submit First Request'}
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {scoped.workflows.slice(0, 5).map((wf) => {
                    const dept = deptLookup.get(wf.departmentId);
                    const office = officeLookup.get(wf.officeId);
                    return (
                      <li
                        key={wf.id}
                        className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono font-semibold text-[#12365B] dark:text-sky-400">
                              {wf.requestCode}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{dept?.code ?? '—'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{office?.code ?? '—'}</span>
                          </div>
                          <div className="mt-0.5 text-sm font-medium text-slate-900 dark:text-white truncate">
                            {lang === 'lo' ? wf.titleLo : wf.titleEn}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 text-xs font-mono tabular-nums">
                          <span className="text-slate-600 dark:text-slate-300">
                            {formatLakCurrency(wf.amountLak)}
                          </span>
                          <StatusText status={wf.status} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              className="lg:col-span-5"
              title={lang === 'lo' ? 'ສະຖານທີ່ຫ້ອງການ (ແຍກ Entity)' : 'Office Footprint (Separate Entity)'}
              subtitle="Vientiane HQ · Hongsa Fly Ash Site"
            >
              <OfficeFootprintChart
                lang={lang}
                offices={data.offices}
                staffByOffice={staffByOffice}
                workflowsByOffice={workflowsByOffice}
              />
            </SectionCard>
          </div>

          {/* Bottom Governance Row: Immutable Audit Feed */}
          <SectionCard
            title={lang === 'lo' ? 'ບັນທຶກການກວດສອບລ່າສຸດ (Append-Only Audit Feed)' : 'Recent Immutable Audit Feed'}
            action={
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('security-verification')}
                  className="text-xs font-medium text-[#12365B] dark:text-sky-300 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ຜົນກວດຄວາມປອດໄພ' : 'Security Check'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('audit')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'ເບິ່ງທັງໝົດ' : 'All logs'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            }
          >
            {scoped.recentAudits.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {lang === 'lo' ? 'ຍັງບໍ່ມີບັນທຶກການເຄື່ອນໄຫວ' : 'No audit events recorded yet.'}
              </div>
            ) : (
              <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {scoped.recentAudits.slice(0, 5).map((log) => (
                  <li
                    key={log.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-[#12365B] dark:text-sky-400">{log.module}</span>
                        <span>·</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{log.action}</span>
                        <span>·</span>
                        <span className="truncate">{log.actorEmail}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 truncate">
                        {lang === 'lo' ? log.summaryLo : log.summaryEn}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </>
      )}

      {/* ================================================================ */}
      {/* LENS 2: HRM & WORKFORCE CHARTS                                   */}
      {/* ================================================================ */}
      {activeLens === 'hrm' && (
        <div className="space-y-6">
          {hrmError && (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-200">
              {hrmError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label={lang === 'lo' ? 'ພະນັກງານຕົວຈິງ / ແຜນ' : 'Active / Planned Staff'}
              value={hrmLoading ? '...' : hrmData?.activeEmployeesCount ?? activeEmployees.length}
              subValue={`/ ${hrmData?.plannedWorkforce ?? 103}`}
              caption="5 Departments · 2 Offices"
              icon={Users}
              tone="primary"
              onClick={() => onNavigate('hrm-dashboard')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ມາວຽກມື້ນີ້ (Present / Late)' : 'Today Attendance'}
              value={
                hrmLoading
                  ? '...'
                  : `${hrmData?.attendanceToday.present ?? 0} / ${hrmData?.attendanceToday.late ?? 0}`
              }
              caption={lang === 'lo' ? 'ຂໍ້ມູນລົງເວລາ ZKTeco K50' : 'Live ZKTeco K50 attendance'}
              icon={Fingerprint}
              tone="accent"
              onClick={() => onNavigate('hrm-attendance')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ຄຳຂໍ HRM ລໍຖ້າອະນຸມັດ' : 'Pending HRM Queue'}
              value={
                hrmLoading
                  ? '...'
                  : (hrmData?.pendingLeaveRequests ?? 0) +
                    (hrmData?.pendingOvertimeRequests ?? 0) +
                    (hrmData?.pendingWelfareRequests ?? 0) +
                    (hrmData?.pendingBusinessTrips ?? 0)
              }
              caption={lang === 'lo' ? 'ລາພັກ · OT · ສະຫວັດດີການ · ໄປວຽກ' : 'Leave · OT · Welfare · Trips'}
              icon={Calendar}
              tone="warning"
              onClick={() => onNavigate('hrm-leave')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ເຄື່ອງ ZKTeco K50 ອອນໄລນ໌' : 'ZKTeco Terminals Online'}
              value={hrmLoading ? '...' : hrmData?.zktecoConnectedCount ?? 0}
              subValue={`/ ${hrmData?.zktecoDevicesCount ?? 0}`}
              caption={lang === 'lo' ? 'ສັນຍາໃກ້ໝົດອາຍຸ 30 ວັນ' : 'Expiring contracts monitored'}
              icon={Building2}
              tone="success"
              onClick={() => onNavigate('hrm-attendance')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <SectionCard
              className="lg:col-span-7"
              title={lang === 'lo' ? 'ກຣາຟກຳລັງພົນຕົວຈິງຕາມ 5 ພະແນກ' : 'Workforce Headcount Across 5 Departments'}
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('hrm-dashboard')}
                  className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{lang === 'lo' ? 'ເປີດໜ້າ HRM' : 'Open HRM'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              }
            >
              <DepartmentHeadcountChart
                lang={lang}
                rows={hrmDeptCapacityRows.length > 0 ? hrmDeptCapacityRows : deptCapacity}
                onSelectDepartment={() => onNavigate('hrm-org-chart')}
              />
            </SectionCard>

            <SectionCard
              className="lg:col-span-5"
              title={lang === 'lo' ? 'ກຣາຟສະຖານະການລົງເວລາມື້ນີ້' : "Today's Attendance Breakdown"}
              subtitle={hrmData?.attendanceToday.date ? `${lang === 'lo' ? 'ວັນທີ' : 'Date'} ${hrmData.attendanceToday.date}` : undefined}
            >
              <MetricDonutChart
                lang={lang}
                segments={attendanceSegments}
                centerLabelLo="ລວມມື້ນີ້"
                centerLabelEn="Today Total"
                emptyLo="ຍັງບໍ່ມີບັນທຶກການລົງເວລາສຳລັບມື້ນີ້"
                emptyEn="No attendance punches recorded today."
              />
            </SectionCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <SectionCard
              className={canViewPayrollSummary ? 'lg:col-span-6' : 'lg:col-span-12'}
              title={lang === 'lo' ? 'ກຣາຟຄຳຂໍ HRM ທີ່ລໍຖ້າອະນຸມັດ' : 'Pending HRM Requests by Type'}
            >
              <CategoryColumnChart
                lang={lang}
                items={pendingHrmBars}
                onSelectCategory={(id) => {
                  if (id === 'LEAVE') onNavigate('hrm-leave');
                  else if (id === 'OVERTIME') onNavigate('hrm-overtime');
                  else if (id === 'WELFARE') onNavigate('hrm-welfare');
                  else onNavigate('hrm-business-trips');
                }}
              />
            </SectionCard>

            {canViewPayrollSummary && (
              <SectionCard
                className="lg:col-span-6"
                title={lang === 'lo' ? 'ກຣາຟໂຄງສ້າງງວດເງິນເດືອນລ່າສຸດ (LAK)' : 'Latest Payroll Run Composition (LAK)'}
                subtitle={hrmData?.latestPayrollRun?.runCode}
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('hrm-payroll')}
                    className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>{lang === 'lo' ? 'ລະບົບເງິນເດືອນ' : 'Payroll'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                }
              >
                <MetricDonutChart
                  lang={lang}
                  segments={payrollSegments}
                  centerLabelLo="Gross Pay"
                  centerLabelEn="Gross Pay"
                  formatValue={(v) => `${formatCompactLak(v)} LAK`}
                  emptyLo="ຍັງບໍ່ມີງວດເງິນເດືອນທີ່ຄິດໄລ່ແລ້ວ"
                  emptyEn="No calculated payroll run available yet."
                />
              </SectionCard>
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* LENS 3: FINANCE & ERP CHARTS                                     */}
      {/* ================================================================ */}
      {activeLens === 'finance' && (
        <div className="space-y-6">
          {financeError ? (
            <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-200 space-y-2">
              <div className="font-semibold">
                {lang === 'lo'
                  ? 'ຂໍ້ມູນກຣາຟການເງິນຖືກຈຳກັດຕາມສິດ RBAC'
                  : 'Financial Analytics Scoped by RBAC Policy'}
              </div>
              <p>{financeError}</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  label={lang === 'lo' ? 'ເງິນສົດ & ທະນາຄານ (LAK)' : 'Cash & Bank (LAK)'}
                  value={financeLoading ? '...' : formatCompactLak(Number(financeData?.cashAndBankTotalBase ?? 0))}
                  caption={lang === 'lo' ? 'ຍອດລວມທຸກບັນຊີ' : 'All treasury accounts'}
                  icon={Landmark}
                  tone="primary"
                  onClick={() => onNavigate('erp-finance-dashboard')}
                />
                <KpiCard
                  label={lang === 'lo' ? 'ລູກໜີ້ຄ້າງຮັບ (AR)' : 'Receivables (AR)'}
                  value={financeLoading ? '...' : formatCompactLak(Number(financeData?.arOutstandingBase ?? 0))}
                  caption={lang === 'lo' ? 'ໃບແຈ້ງໜີ້ລູກຄ້າຄ້າງຊຳລະ' : 'Customer receivables'}
                  icon={ArrowDownLeft}
                  tone="success"
                  onClick={() => onNavigate('erp-receivables')}
                />
                <KpiCard
                  label={lang === 'lo' ? 'ເຈົ້າໜີ້ຄ້າງຈ່າຍ (AP)' : 'Payables (AP)'}
                  value={financeLoading ? '...' : formatCompactLak(Number(financeData?.apOutstandingBase ?? 0))}
                  caption={lang === 'lo' ? 'ໃບແຈ້ງໜີ້ຜູ້ສະໜອງ' : 'Supplier payables'}
                  icon={ArrowUpRight}
                  tone="warning"
                  onClick={() => onNavigate('erp-payables')}
                />
                <KpiCard
                  label={lang === 'lo' ? 'ງົບປະມານຄົງເຫຼືອ' : 'Remaining Budget'}
                  value={financeLoading ? '...' : formatCompactLak(Number(financeData?.budgetRemainingBase ?? 0))}
                  caption={lang === 'lo' ? 'ຄິດໄລ່ຈາກບັນຊີ GL ຈິງ' : 'Live PostgreSQL GL'}
                  icon={Wallet}
                  tone="accent"
                  onClick={() => onNavigate('erp-budgets')}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <SectionCard
                  className="lg:col-span-7"
                  title={lang === 'lo' ? 'ກຣາຟລາຍຮັບ ທຽບ ລາຍຈ່າຍ & ກຳໄລສຸດທິ (Posted GL)' : 'Monthly Revenue vs Expense & Net Trend'}
                  action={
                    <button
                      type="button"
                      onClick={() => onNavigate('erp-finance-dashboard')}
                      className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>{lang === 'lo' ? 'ແດຊບອດການເງິນ' : 'Finance Hub'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  }
                >
                  <MonthlyFinanceComboChart lang={lang} rows={monthlyFinanceRows} />
                </SectionCard>

                <SectionCard
                  className="lg:col-span-5"
                  title={lang === 'lo' ? 'ກຣາຟໂຄງສ້າງເງິນທຶນ & ງົບປະມານ (LAK)' : 'Treasury & Working Capital Mix'}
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

              <SectionCard
                title={lang === 'lo' ? 'ກຣາຟການໃຊ້ງົບປະມານທຽບແຜນ 5 ພະແນກ (LAK)' : 'Department Budget vs Actual Spend (5 Departments)'}
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('erp-budgets')}
                    className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>{lang === 'lo' ? 'ຈັດການງົບປະມານ' : 'Budgets'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                }
              >
                <DepartmentBudgetBarChart lang={lang} rows={budgetSeries} />
              </SectionCard>
            </>
          )}
        </div>
      )}
    </div>
  );
}
