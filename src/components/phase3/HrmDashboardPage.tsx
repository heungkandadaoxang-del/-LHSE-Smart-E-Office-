import { useCallback, useEffect, useState } from 'react';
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
import { EnterpriseRoute } from '../../config/navigation';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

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
    load();
  }, [load]);

  const totalPendingRequests = data
    ? data.pendingLeaveRequests +
      data.pendingOvertimeRequests +
      data.pendingWelfareRequests +
      data.pendingBusinessTrips
    : 0;

  const canViewPayrollSummary =
    data &&
    data.viewerRole !== 'SUPER_ADMIN' &&
    data.viewerRole !== 'EMPLOYEE';

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={
          lang === 'lo'
            ? 'ກຸ່ມ 02 · ພາບລວມຊັບພະຍາກອນມະນຸດ, ການລົງເວລາ & ເງິນເດືອນ (Phase 3)'
            : 'GROUP 02 · PHASE 3 HRM, ATTENDANCE, ZKTECO K50 & PAYROLL'
        }
        title={lang === 'lo' ? 'ສູນບໍລິຫານຊັບພະຍາກອນມະນຸດ LHSE' : 'LHSE Human Resources Command Center'}
        description={
          lang === 'lo'
            ? 'ຕິດຕາມກຳລັງພົນຕົວຈິງທຽບແຜນ 103 ຄົນ across 5 ພະແນກ ແລະ 2 ຫ້ອງການ (VTE-HQ & HSA-OFFICE), ການລົງເວລາ ZKTeco K50, ຄຳຂໍລາພັກ/OT ແລະ ສະຖານະງວດເງິນເດືອນ.'
            : 'Live role-scoped workforce metrics against the 103-employee plan across 5 departments and 2 offices (VTE-HQ & HSA-OFFICE), ZKTeco K50 attendance, leave/OT queues, and payroll status.'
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

      {/* Department & Office Headcount Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SectionCard
          title={lang === 'lo' ? 'ການກະຈາຍກຳລັງພົນຕາມ 5 ພະແນກ' : 'Headcount by 5 Departments'}
          subtitle={lang === 'lo' ? 'ຂໍ້ມູນຈາກຖານຂໍ້ມູນຕົວຈິງ (ບໍ່ສ້າງໂຕເລກປອມ)' : 'Live count from database records'}
          className="lg:col-span-2"
        >
          {loading ? (
            <div className="text-xs text-slate-500 py-4">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
          ) : (
            <div className="space-y-3">
              {(data?.departmentHeadcount ?? []).map((dept) => {
                const denom = Math.max(dept.target || 1, dept.active || 1, 10);
                const pct = Math.min(100, Math.round((dept.active / denom) * 100));
                return (
                  <div key={dept.departmentId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        <span className="font-mono text-[#2879C5] dark:text-sky-400 mr-1.5">{dept.code}</span>
                        {lang === 'lo' ? dept.nameLo : dept.nameEn}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                        {dept.active} {dept.target > 0 ? `/ ${dept.target}` : ''}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-[#12365B] dark:bg-sky-500 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ກຳລັງພົນຕາມ 2 ຫ້ອງການ' : 'Headcount by Office'}
          subtitle="VTE-HQ & HSA-OFFICE"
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

      {/* Latest Payroll Run Summary (strictly hidden for SUPER_ADMIN / EMPLOYEE) */}
      {canViewPayrollSummary ? (
        <SectionCard
          title={lang === 'lo' ? 'ສະຫຼຸບງວດເງິນເດືອນລ່າສຸດ (Payroll Engine)' : 'Latest Payroll Run Summary'}
          action={
            <button
              type="button"
              onClick={() => onNavigate('hrm-payroll')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline"
            >
              {lang === 'lo' ? 'ເປີດລະບົບຄິດໄລ່ເງິນເດືອນ →' : 'Open Payroll Engine →'}
            </button>
          }
        >
          {data?.latestPayrollRun ? (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-xs">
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
                  {formatLak(Number(data.latestPayrollRun.totalTaxLak) + Number(data.latestPayrollRun.totalSsoEmployeeLak))}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{lang === 'lo' ? 'ລວມ Net Pay' : 'Total Net Pay'}</div>
                <div className="font-mono tabular-nums text-base font-bold text-[#16A34A] dark:text-emerald-400 mt-0.5">
                  {formatLak(data.latestPayrollRun.totalNetLak)}
                </div>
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
