import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Clock4,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  Plane,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { HrmDashboardPayload } from '../../phase3/types';
import {
  buildAttendanceDonutSegments,
  buildPayrollBreakdownSegments,
  buildPendingHrmRequestBars,
  formatCompactLak,
} from '../../phase1/dashboardAnalytics';
import { EnterpriseRoute } from '../../config/navigation';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import {
  CategoryColumnChart,
  DepartmentHeadcountChart,
  MetricDonutChart,
} from '../ui/EnterpriseCharts';

interface HrmDashboardPageProps {
  lang: Language;
  api: EnterpriseApi;
  onNavigate: (route: EnterpriseRoute) => void;
}

function formatLak(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0 LAK';
  return `${Math.round(n).toLocaleString('en-US')} LAK`;
}

export function HrmDashboardPage({ lang, api, onNavigate }: HrmDashboardPageProps) {
  const [data, setData] = useState<HrmDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getHrmDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load HRM dashboard.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPendingRequests = data
    ? data.pendingLeaveRequests +
      data.pendingOvertimeRequests +
      data.pendingWelfareRequests +
      data.pendingBusinessTrips
    : 0;

  const canViewPayrollSummary =
    data && data.viewerRole !== 'SUPER_ADMIN' && data.viewerRole !== 'EMPLOYEE';

  const deptChartRows = useMemo(
    () =>
      (data?.departmentHeadcount ?? []).map((dept) => ({
        departmentId: dept.departmentId,
        code: dept.code,
        nameLo: dept.nameLo,
        nameEn: dept.nameEn,
        headcountTarget: Math.max(dept.target || 0, 1),
        activeCount: dept.active,
        utilizationPercent: dept.target > 0 ? Math.round((dept.active / dept.target) * 100) : 0,
      })),
    [data?.departmentHeadcount],
  );

  const attendanceSegments = useMemo(
    () => buildAttendanceDonutSegments(data?.attendanceToday),
    [data?.attendanceToday],
  );

  const pendingBars = useMemo(() => buildPendingHrmRequestBars(data), [data]);

  const payrollSegments = useMemo(
    () => buildPayrollBreakdownSegments(data?.latestPayrollRun),
    [data?.latestPayrollRun],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={
          lang === 'lo'
            ? 'ກຸ່ມ 02 · ພາບລວມຊັບພະຍາກອນມະນຸດ, ການລົງເວລາ & ເງິນເດືອນ'
            : 'GROUP 02 · HRM, ATTENDANCE, ZKTECO K50 & PAYROLL ANALYTICS'
        }
        title={lang === 'lo' ? 'ສູນບໍລິຫານ ແລະ ກຣາຟຊັບພະຍາກອນມະນຸດ LHSE' : 'LHSE Human Resources Command Center'}
        description={
          lang === 'lo'
            ? 'ຕິດຕາມກຳລັງພົນຕົວຈິງທຽບແຜນ 103 ຄົນ ໃນ 5 ພະແນກ ແລະ 2 ຫ້ອງການ (VTE-HQ & HSA-OFFICE), ກຣາຟການລົງເວລາ ZKTeco K50, ຄຳຂໍລາພັກ/OT ແລະ ໂຄງສ້າງງວດເງິນເດືອນ.'
            : 'Live role-scoped workforce analytics against the 103-employee plan across 5 departments and 2 offices, ZKTeco K50 attendance breakdown, leave/OT queues, and payroll composition.'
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
              <span>{lang === 'lo' ? 'ໂຫຼດໃໝ່' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('hrm-attendance')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white whitespace-nowrap"
            >
              <Fingerprint className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ລົງເວລາ ZKTeco' : 'Attendance & ZKTeco'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('hrm-reports')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? '14 ລາຍງານ HRM' : '14 HRM Reports'}</span>
            </button>
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ພະນັກງານຕົວຈິງ / ແຜນກຳລັງພົນ' : 'Active / Planned Workforce'}
          value={data?.activeEmployeesCount ?? 0}
          subValue={`/ ${data?.plannedWorkforce ?? 103}`}
          caption={lang === 'lo' ? '5 ພະແນກ · VTE-HQ & HSA-OFFICE' : '5 Departments · 2 Offices'}
          icon={Users}
          tone="primary"
          onClick={() => onNavigate('employees')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ມາວຽກມື້ນີ້ (Present / Late)' : 'Today Attendance (Present / Late)'}
          value={`${data?.attendanceToday.present ?? 0} / ${data?.attendanceToday.late ?? 0}`}
          caption={
            lang === 'lo'
              ? `ວັນທີ ${data?.attendanceToday.date ?? '—'} · ລາພັກ ${data?.attendanceToday.onLeave ?? 0} · ຂາດ ${data?.attendanceToday.absent ?? 0}`
              : `Date ${data?.attendanceToday.date ?? '—'} · Leave ${data?.attendanceToday.onLeave ?? 0} · Absent ${data?.attendanceToday.absent ?? 0}`
          }
          icon={Fingerprint}
          tone="accent"
          onClick={() => onNavigate('hrm-attendance')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄຳຂໍລໍຖ້າອະນຸມັດ HRM' : 'Pending HRM Approvals'}
          value={totalPendingRequests}
          caption={
            lang === 'lo'
              ? `ລາພັກ ${data?.pendingLeaveRequests ?? 0} · OT ${data?.pendingOvertimeRequests ?? 0} · ສະຫວັດດີການ ${data?.pendingWelfareRequests ?? 0}`
              : `Leave ${data?.pendingLeaveRequests ?? 0} · OT ${data?.pendingOvertimeRequests ?? 0} · Welfare ${data?.pendingWelfareRequests ?? 0}`
          }
          icon={Calendar}
          tone={totalPendingRequests > 0 ? 'warning' : 'success'}
          onClick={() => onNavigate('hrm-leave')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ເຄື່ອງ ZKTeco K50 (Connected / ທັງໝົດ)' : 'ZKTeco K50 Terminals (Live / Total)'}
          value={data?.zktecoConnectedCount ?? 0}
          subValue={`/ ${data?.zktecoDevicesCount ?? 0}`}
          caption={
            lang === 'lo'
              ? `ສັນຍາໃກ້ໝົດອາຍຸ (30 ວັນ): ${data?.expiringContracts30Days ?? 0}`
              : `Expiring contracts (30d): ${data?.expiringContracts30Days ?? 0}`
          }
          icon={AlertTriangle}
          tone={(data?.zktecoConnectedCount ?? 0) > 0 ? 'success' : 'warning'}
          onClick={() => onNavigate('hrm-attendance')}
        />
      </div>

      {/* Interactive SVG Charts Row 1: Department Headcount Chart + Today's Attendance Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          title={lang === 'lo' ? 'ກຣາຟກຳລັງພົນຕົວຈິງ ທຽບ ແຜນ 5 ພະແນກ' : 'Headcount vs Plan by 5 Departments'}
          subtitle={lang === 'lo' ? 'ຂໍ້ມູນຈາກຖານຂໍ້ມູນຕົວຈິງ — ກົດແທ່ງກຣາຟເພື່ອເປີດຜັງອົງກອນ' : 'Live count from database — click a column to open Org Chart'}
          className="lg:col-span-7"
        >
          {loading ? (
            <div className="text-xs text-slate-500 py-8 text-center">{lang === 'lo' ? 'ກຳລັງໂຫຼດກຣາຟ...' : 'Loading chart...'}</div>
          ) : (
            <DepartmentHeadcountChart
              lang={lang}
              rows={deptChartRows}
              onSelectDepartment={() => onNavigate('hrm-org-chart')}
            />
          )}
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ກຣາຟການລົງເວລາປະຈຳວັນ (ZKTeco)' : "Today's Attendance Breakdown"}
          subtitle={data?.attendanceToday.date ? `${lang === 'lo' ? 'ວັນທີ' : 'Date'} ${data.attendanceToday.date}` : undefined}
          className="lg:col-span-5"
        >
          <MetricDonutChart
            lang={lang}
            segments={attendanceSegments}
            centerLabelLo="ລວມມື້ນີ້"
            centerLabelEn="Today Total"
            emptyLo="ຍັງບໍ່ມີບັນທຶກການລົງເວລາມື້ນີ້"
            emptyEn="No attendance records for today."
          />
        </SectionCard>
      </div>

      {/* Interactive SVG Charts Row 2: Pending HRM Requests Bar Chart + Office Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          title={lang === 'lo' ? 'ກຣາຟຄຳຂໍ HRM ທີ່ລໍຖ້າອະນຸມັດຕາມປະເພດ' : 'Pending HRM Requests by Category'}
          subtitle={lang === 'lo' ? 'ກົດແຕ່ລະແທ່ງກຣາຟເພື່ອເປີດໜ້າອະນຸມັດ' : 'Click any bar to open the approval queue'}
          className="lg:col-span-7"
        >
          <CategoryColumnChart
            lang={lang}
            items={pendingBars}
            onSelectCategory={(id) => {
              if (id === 'LEAVE') onNavigate('hrm-leave');
              else if (id === 'OVERTIME') onNavigate('hrm-overtime');
              else if (id === 'WELFARE') onNavigate('hrm-welfare');
              else onNavigate('hrm-business-trips');
            }}
          />
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ກຳລັງພົນຕາມ 2 ຫ້ອງການ' : 'Headcount by Office'}
          subtitle="VTE-HQ & HSA-OFFICE"
          className="lg:col-span-5"
        >
          <div className="space-y-3">
            {(data?.officeHeadcount ?? []).map((office) => (
              <div
                key={office.officeId}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Building2 className="w-4 h-4 text-[#2879C5] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                      {office.code}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      {lang === 'lo' ? office.nameLo : office.nameEn}
                    </div>
                  </div>
                </div>
                <div className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white shrink-0">
                  {office.active}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('hrm-contracts')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ສັນຍາຈ້າງ' : 'Contracts'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('hrm-overtime')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Clock4 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຄຳຂໍ OT' : 'Overtime'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('hrm-business-trips')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Plane className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ໄປວຽກຕ່າງແຂວງ' : 'Trips'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('hrm-payslips')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ໃບເງິນເດືອນ' : 'Payslips'}</span>
            </button>
          </div>
        </SectionCard>
      </div>

      {/* Latest Payroll Run Summary + Payroll Composition Donut (strictly hidden for SUPER_ADMIN / EMPLOYEE) */}
      {canViewPayrollSummary ? (
        <SectionCard
          title={lang === 'lo' ? 'ສະຫຼຸບ & ກຣາຟງວດເງິນເດືອນລ່າສຸດ (Payroll Engine)' : 'Latest Payroll Run Summary & Breakdown'}
          action={
            <button
              type="button"
              onClick={() => onNavigate('hrm-payroll')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {lang === 'lo' ? 'ເປີດລະບົບຄິດໄລ່ເງິນເດືອນ →' : 'Open Payroll Engine →'}
            </button>
          }
        >
          {data?.latestPayrollRun ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="text-slate-500">{lang === 'lo' ? 'ລະຫັດງວດ' : 'Run Code'}</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {data.latestPayrollRun.runCode}
                  </div>
                  <div className="mt-1">
                    <StatusText status={data.latestPayrollRun.status} />
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{lang === 'lo' ? 'ພະນັກງານ' : 'Employees'}</div>
                  <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-white mt-0.5">
                    {data.latestPayrollRun.employeeCount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{lang === 'lo' ? 'ລວມ Gross Pay' : 'Total Gross'}</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatLak(data.latestPayrollRun.totalGrossLak)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{lang === 'lo' ? 'ອາກອນ + ປະກັນສັງຄົມ' : 'Tax + SSO (Emp)'}</div>
                  <div className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                    {formatLak(
                      Number(data.latestPayrollRun.totalTaxLak) +
                        Number(data.latestPayrollRun.totalSsoEmployeeLak),
                    )}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-slate-500">{lang === 'lo' ? 'ລວມ Net Pay' : 'Total Net Pay'}</div>
                  <div className="font-mono tabular-nums text-base font-bold text-[#16A34A] dark:text-emerald-400 mt-0.5">
                    {formatLak(data.latestPayrollRun.totalNetLak)}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <MetricDonutChart
                  lang={lang}
                  segments={payrollSegments}
                  centerLabelLo="Gross Pay"
                  centerLabelEn="Gross Pay"
                  formatValue={(v) => `${formatCompactLak(v)} LAK`}
                />
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              {lang === 'lo'
                ? 'ຍັງບໍ່ມີງວດຄິດໄລ່ເງິນເດືອນ — ສ້າງງວດເງິນເດືອນໃນໜ້າ ລະບົບຄິດໄລ່ເງິນເດືອນ.'
                : 'No payroll runs calculated yet. Create a payroll period and run in the Payroll Engine.'}
            </div>
          )}
        </SectionCard>
      ) : (
        data?.viewerRole === 'SUPER_ADMIN' && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs text-slate-600 dark:text-slate-400">
            {lang === 'lo'
              ? 'ນະໂຍບາຍແຍກສິດ (Separation of Duties): ບົດບາດ SUPER_ADMIN (IT Admin) ຖືກຈຳກັດບໍ່ໃຫ້ເຂົ້າເຖິງຂໍ້ມູນເງິນເດືອນ, ໃບເງິນເດືອນ ແລະ ຂໍ້ມູນສ່ວນຕົວທີ່ເຂົ້າລະຫັດຂອງພະນັກງານ.'
              : 'Separation of Duties Policy: SUPER_ADMIN (IT Admin) is restricted from viewing payroll totals, compensation structures, payslips, and encrypted employee private profiles.'}
          </div>
        )
      )}
    </div>
  );
}
