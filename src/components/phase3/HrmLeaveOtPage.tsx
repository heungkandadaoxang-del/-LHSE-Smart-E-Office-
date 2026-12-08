import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckSquare,
  Clock4,
  FilePlus2,
  History,
  LayoutDashboard,
  Printer,
  Settings2,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../../phase1/types';
import {
  EmployeeWorkScheduleRecord,
  HolidayCalendarRecord,
  LeaveAdjustmentRecord,
  LeaveAttendanceConflictRecord,
  LeaveBalanceDetailedRecord,
  LeaveBalanceLedgerRecord,
  LeaveOverviewPayload,
  LeavePayrollImpactRow,
  LeavePolicyVersionRecord,
  LeaveRequestDetailedRecord,
  OvertimeRecordEntry,
  OvertimeRequestRecord,
} from '../../phase3/types';
import { CompliantLeaveTypeView } from '../../phase3/leaveDemoStore';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import { LeaveOverviewTab, LeaveRequestTab } from './leave/LeaveOverviewAndRequestTabs';
import { LeaveBalancesTab, LeaveCalendarTab, LeaveHistoryTab } from './leave/LeaveBalancesHistoryCalendarTabs';
import { LeaveApprovalsTab, LeavePoliciesTab, LeaveReportsTab } from './leave/LeaveApprovalPolicyReportTabs';

export type LeaveOtSubTab = 'leave' | 'overtime';
export type LeaveModuleTab =
  | 'overview'
  | 'request'
  | 'balances'
  | 'history'
  | 'calendar'
  | 'approvals'
  | 'policies'
  | 'reports';

interface HrmLeaveOtPageProps {
  lang: Language;
  initialTab?: LeaveOtSubTab;
  employees: EmployeeRecord[];
  offices?: OfficeRecord[];
  departments?: DepartmentRecord[];
  api: EnterpriseApi;
}

export function HrmLeaveOtPage({
  lang,
  initialTab = 'leave',
  employees,
  offices = [],
  departments = [],
  api,
}: HrmLeaveOtPageProps) {
  const [activeMode, setActiveMode] = useState<LeaveOtSubTab>(initialTab);
  const [leaveTab, setLeaveTab] = useState<LeaveModuleTab>('overview');
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [loading, setLoading] = useState(true);

  // V4.2 Leave State
  const [overview, setOverview] = useState<LeaveOverviewPayload | null>(null);
  const [leaveTypes, setLeaveTypes] = useState<CompliantLeaveTypeView[]>([]);
  const [policies, setPolicies] = useState<LeavePolicyVersionRecord[]>([]);
  const [schedules, setSchedules] = useState<EmployeeWorkScheduleRecord[]>([]);
  const [balances, setBalances] = useState<LeaveBalanceDetailedRecord[]>([]);
  const [ledger, setLedger] = useState<LeaveBalanceLedgerRecord[]>([]);
  const [adjustments, setAdjustments] = useState<LeaveAdjustmentRecord[]>([]);
  const [requests, setRequests] = useState<LeaveRequestDetailedRecord[]>([]);
  const [holidays, setHolidays] = useState<HolidayCalendarRecord[]>([]);
  const [conflicts, setConflicts] = useState<LeaveAttendanceConflictRecord[]>([]);
  const [payrollImpact, setPayrollImpact] = useState<LeavePayrollImpactRow[]>([]);
  const [printingRequest, setPrintingRequest] = useState<LeaveRequestDetailedRecord | null>(null);

  // Preserved Overtime (OT) State
  const [otRequests, setOtRequests] = useState<OvertimeRequestRecord[]>([]);
  const [otRecords, setOtRecords] = useState<OvertimeRecordEntry[]>([]);
  const [showOtModal, setShowOtModal] = useState(false);
  const [otEmployeeId, setOtEmployeeId] = useState(employees[0]?.id ?? '');
  const [otDate, setOtDate] = useState(new Date().toISOString().slice(0, 10));
  const [otStart, setOtStart] = useState('17:30');
  const [otEnd, setOtEnd] = useState('20:30');
  const [otHours, setOtHours] = useState('3');
  const [otCategory, setOtCategory] = useState('WEEKDAY_DAY');
  const [otMultiplier, setOtMultiplier] = useState('1.5');
  const [otReason, setOtReason] = useState('');

  useEffect(() => {
    setActiveMode(initialTab);
  }, [initialTab]);

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        api.getLeaveOverviewV42(selectedYear),
        api.listLeaveTypesV42(),
        api.listLeavePoliciesV42(),
        api.listEmployeeWorkSchedulesV42(),
        api.listLeaveBalancesV42(selectedYear),
        api.listLeaveLedgerV42({ leaveYear: selectedYear }),
        api.listLeaveAdjustmentsV42(),
        api.listLeaveRequestsV42({ year: selectedYear }),
        api.listHolidays(),
        api.listLeaveAttendanceConflictsV42(),
        api.listLeavePayrollImpactV42(selectedYear),
        api.listOvertimeRequests(),
        api.listOvertimeRecords(),
      ]);

      if (results[0].status === 'fulfilled') setOverview(results[0].value);
      if (results[1].status === 'fulfilled') setLeaveTypes(results[1].value);
      if (results[2].status === 'fulfilled') setPolicies(results[2].value);
      if (results[3].status === 'fulfilled') setSchedules(results[3].value);
      if (results[4].status === 'fulfilled') setBalances(results[4].value);
      if (results[5].status === 'fulfilled') setLedger(results[5].value);
      if (results[6].status === 'fulfilled') setAdjustments(results[6].value);
      if (results[7].status === 'fulfilled') setRequests(results[7].value);
      if (results[8].status === 'fulfilled') setHolidays(results[8].value);
      if (results[9].status === 'fulfilled') setConflicts(results[9].value);
      if (results[10].status === 'fulfilled') setPayrollImpact(results[10].value);
      if (results[11].status === 'fulfilled') setOtRequests(results[11].value);
      if (results[12].status === 'fulfilled') setOtRecords(results[12].value);
    } finally {
      setLoading(false);
    }
  }, [api, selectedYear]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSubmitOt = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createOvertimeRequest({
        employeeId: otEmployeeId || employees[0]?.id,
        workDate: otDate,
        startTime: otStart,
        endTime: otEnd,
        requestedHours: Number(otHours) || 1,
        rateCategory: otCategory,
        rateMultiplier: Number(otMultiplier) || 1.5,
        reason: otReason.trim(),
      });
      setShowOtModal(false);
      setOtReason('');
      await loadAll();
      await alertSuccess('ຍື່ນຄຳຂໍເຮັດວຽກລ່ວງເວລາ (OT) ສຳເລັດ', 'Overtime request submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to submit OT request', lang);
    }
  };

  const handleDecideOt = async (req: OvertimeRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: decision === 'APPROVED' ? `ອະນຸມັດ & ກວດສອບ OT ${req.requestCode}?` : `ປະຕິເສດ OT ${req.requestCode}?`,
      titleEn: decision === 'APPROVED' ? `Approve & Reconcile OT ${req.requestCode}?` : `Reject OT ${req.requestCode}?`,
      textLo:
        decision === 'APPROVED'
          ? `ລະບົບຈະກວດທຽບ ${req.requestedHours} ຊົ່ວໂມງ (x${req.rateMultiplier}) ກັບບັນທຶກການລົງເວລາຈິງເພື່ອສົ່ງເຂົ້າ Payroll.`
          : 'ລະບຸເຫດຜົນການປະຕິເສດ (ບັງຄັບໃສ່).',
      textEn:
        decision === 'APPROVED'
          ? `Reconciles ${req.requestedHours}h (x${req.rateMultiplier}) against attendance logs for verified payroll calculation.`
          : 'Enter mandatory rejection reason.',
      confirmLo: decision === 'APPROVED' ? 'ອະນຸມັດ OT' : 'ປະຕິເສດ',
      confirmEn: decision === 'APPROVED' ? 'Approve OT' : 'Reject',
      confirmColor: decision === 'APPROVED' ? '#16A34A' : '#DC2626',
      requireReason: decision === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decideOvertimeRequest(req.id, decision, reason ?? 'Verified & approved', true);
        await loadAll();
      },
    });
  };

  const pendingApprovalsCount = requests.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length;

  const leaveTabs: Array<{ id: LeaveModuleTab; lo: string; en: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', lo: 'ພາບລວມ', en: 'Overview', icon: LayoutDashboard },
    { id: 'request', lo: 'ສະເໜີຂໍລາພັກ', en: 'Request Leave', icon: FilePlus2 },
    { id: 'balances', lo: 'ຍອດການລາພັກ', en: 'Leave Balances', icon: BookOpen },
    { id: 'history', lo: 'ປະຫວັດການລາພັກ', en: 'Leave History', icon: History, badge: requests.length },
    { id: 'calendar', lo: 'ປະຕິທິນການລາພັກ', en: 'Leave Calendar', icon: CalendarDays },
    { id: 'approvals', lo: 'ລໍຖ້າອະນຸມັດ', en: 'Pending Approvals', icon: CheckSquare, badge: pendingApprovalsCount },
    { id: 'policies', lo: 'ຕັ້ງຄ່ານະໂຍບາຍ', en: 'Leave Policies', icon: Settings2 },
    { id: 'reports', lo: 'ລາຍງານ', en: 'Reports', icon: BarChart3 },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={
          lang === 'lo'
            ? 'ກຸ່ມ 02 · ລະບົບການລາພັກ & ຍອດຄົງເຫຼືອ V4.2 (ກົດໝາຍແຮງງານ 43/ສພຊ) & OT'
            : 'GROUP 02 · LEAVE MANAGEMENT & LAO LABOUR LAW 43/NA V4.2 & OT'
        }
        title={lang === 'lo' ? 'ການລາພັກ & ຍອດຄົງເຫຼືອ (Lao Labour Law 43/NA)' : 'Leave Management, Balances & Overtime (OT)'}
        description={
          lang === 'lo'
            ? 'ຄຸ້ມຄອງການລາພັກ 14 ປະເພດຕາມກົດໝາຍແຮງງານ 43/ສພຊ, Append-Only Ledger, ປະຕິທິນວັນພັກລັດຖະການ, ອະນຸມັດຫຼາຍຂັ້ນຕອນ, ກວດທຽບ ZKTeco/Payroll ແລະ ລາຍງານ 11 ປະເພດ.'
            : '14 Lao Labour Law No. 43/NA & enterprise leave types, append-only balance ledger, Lao holiday calendar, multi-step SoD approvals, ZKTeco/Payroll reconciliation, and 11 reports.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              aria-label="Leave Year"
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value={2025}>2025</option>
              <option value={2026}>2026</option>
              <option value={2027}>2027</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setActiveMode('leave');
                setLeaveTab('request');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ສະເໜີຂໍລາພັກ' : 'Request Leave'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOtEmployeeId(employees[0]?.id ?? '');
                setShowOtModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white whitespace-nowrap"
            >
              <Clock4 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຂໍເຮັດວຽກ OT' : 'Request OT'}</span>
            </button>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Primary Mode Switcher: Leave vs Overtime */}
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveMode('leave')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                  activeMode === 'leave'
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ການລາພັກ & ຍອດຄົງເຫຼືອ' : 'Leave Management'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveMode('overtime')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                  activeMode === 'overtime'
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Clock4 className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? `ເຮັດວຽກ OT (${otRequests.length})` : `Overtime (${otRequests.length})`}</span>
              </button>
            </div>

            {loading && <span className="text-[11px] text-slate-400 font-mono">{lang === 'lo' ? 'ກຳລັງອັບເດດຂໍ້ມູນ...' : 'Syncing...'}</span>}
          </div>
        }
      />

      {/* 8-TAB LAO LABOUR LAW LEAVE MANAGEMENT SYSTEM */}
      {activeMode === 'leave' && (
        <div className="space-y-5">
          {/* 8 Required Navigation Tabs */}
          <div className="border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
            <nav className="flex items-center gap-1 min-w-max pb-1" aria-label="Leave Management Tabs">
              {leaveTabs.map((tab) => {
                const Icon = tab.icon;
                const active = leaveTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLeaveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#2879C5] text-[#12365B] dark:text-sky-300 bg-sky-50/60 dark:bg-sky-950/30 font-semibold'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{lang === 'lo' ? tab.lo : tab.en}</span>
                    {tab.badge !== undefined && tab.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          tab.id === 'approvals'
                            ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {leaveTab === 'overview' && (
            <LeaveOverviewTab
              lang={lang}
              year={selectedYear}
              overview={overview}
              conflicts={conflicts}
              onQuickNavigate={(t) => setLeaveTab(t)}
            />
          )}

          {leaveTab === 'request' && (
            <LeaveRequestTab
              lang={lang}
              employees={employees}
              leaveTypes={leaveTypes}
              api={api}
              onSuccessCreated={async () => {
                await loadAll();
                setLeaveTab('history');
              }}
            />
          )}

          {leaveTab === 'balances' && (
            <LeaveBalancesTab
              lang={lang}
              year={selectedYear}
              employees={employees}
              leaveTypes={leaveTypes}
              balances={balances}
              ledger={ledger}
              adjustments={adjustments}
              api={api}
              onReload={loadAll}
            />
          )}

          {leaveTab === 'history' && (
            <LeaveHistoryTab
              lang={lang}
              employees={employees}
              requests={requests}
              api={api}
              onReload={loadAll}
              onPrintRequest={(req) => setPrintingRequest(req)}
            />
          )}

          {leaveTab === 'calendar' && (
            <LeaveCalendarTab
              lang={lang}
              employees={employees}
              offices={offices}
              departments={departments}
              requests={requests}
              holidays={holidays}
              api={api}
              onReload={loadAll}
            />
          )}

          {leaveTab === 'approvals' && (
            <LeaveApprovalsTab
              lang={lang}
              employees={employees}
              requests={requests}
              api={api}
              onReload={loadAll}
            />
          )}

          {leaveTab === 'policies' && (
            <LeavePoliciesTab
              lang={lang}
              employees={employees}
              policies={policies}
              schedules={schedules}
              api={api}
              onReload={loadAll}
            />
          )}

          {leaveTab === 'reports' && (
            <LeaveReportsTab
              lang={lang}
              year={selectedYear}
              conflicts={conflicts}
              payrollImpact={payrollImpact}
              api={api}
            />
          )}
        </div>
      )}

      {/* PRESERVED OVERTIME (OT) TAB */}
      {activeMode === 'overtime' && (
        <div className="space-y-6">
          <SectionCard title={lang === 'lo' ? 'ຄຳຂໍເຮັດວຽກລ່ວງເວລາ (OT Requests)' : 'Overtime Requests'} noPadding>
            {otRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍ OT' : 'No overtime requests yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="px-4 py-3 text-left font-medium">Code</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ເວລາ' : 'Date / Time'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຊົ່ວໂມງ / ອັດຕາ' : 'Hours / Rate'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ອະນຸມັດ' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {otRequests.map((req) => {
                      const emp = empMap.get(req.employeeId);
                      return (
                        <tr key={req.id}>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{req.requestCode}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : req.employeeId}
                            </div>
                            <div className="text-xs text-slate-500">{req.reason}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{req.workDate} · {req.startTime}–{req.endTime}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{req.requestedHours}h · x{req.rateMultiplier}</td>
                          <td className="px-4 py-3"><StatusText status={req.status} /></td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {req.status === 'SUBMITTED' && (
                              <div className="inline-flex gap-1.5">
                                <button type="button" onClick={() => void handleDecideOt(req, 'APPROVED')} className="px-2.5 py-1 text-xs rounded bg-[#16A34A] text-white">
                                  {lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}
                                </button>
                                <button type="button" onClick={() => void handleDecideOt(req, 'REJECTED')} className="px-2.5 py-1 text-xs rounded border border-red-300 text-[#DC2626]">
                                  {lang === 'lo' ? 'ປະຕິເສດ' : 'Reject'}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <SectionCard title={lang === 'lo' ? 'ບັນທຶກ OT ທີ່ກວດສອບແລ້ວສຳລັບ Payroll (Verified OT Records)' : 'Attendance-Reconciled Verified OT Records'} noPadding>
            {otRecords.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">{lang === 'lo' ? 'ຍັງບໍ່ມີ OT ທີ່ກວດສອບແລ້ວ' : 'No verified OT records yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-4 py-2.5 text-left">Employee</th>
                      <th className="px-4 py-2.5 text-right">Approved</th>
                      <th className="px-4 py-2.5 text-right">Actual Attendance</th>
                      <th className="px-4 py-2.5 text-right">Verified for Payroll</th>
                      <th className="px-4 py-2.5 text-left">Multiplier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {otRecords.map((rec) => {
                      const emp = empMap.get(rec.employeeId);
                      return (
                        <tr key={rec.id}>
                          <td className="px-4 py-2.5">{rec.workDate}</td>
                          <td className="px-4 py-2.5 font-sans">{emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : rec.employeeId}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{rec.approvedHours}h</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{rec.actualAttendanceOtHours}h</td>
                          <td className="px-4 py-2.5 text-right font-bold text-[#16A34A] tabular-nums">{rec.verifiedHours}h</td>
                          <td className="px-4 py-2.5">x{rec.rateMultiplier}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* Printable Official Lao Unicode Leave Request / Approved Confirmation Modal (Zero window.open) */}
      {printingRequest && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#12365B] text-white flex items-center justify-between print:hidden">
              <div className="font-semibold text-sm flex items-center gap-2">
                <Printer className="w-4 h-4" />
                <span>{lang === 'lo' ? 'ໃບສະເໜີ / ໃບຢັ້ງຢືນການລາພັກ (Lao Unicode Printable)' : 'Official Leave Confirmation Form'}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1 rounded bg-white text-[#12365B] text-xs font-semibold"
                >
                  {lang === 'lo' ? 'ພິມ / ບັນທຶກ PDF' : 'Print / Save PDF'}
                </button>
                <button type="button" onClick={() => setPrintingRequest(null)} className="p-1 hover:bg-white/10 rounded">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-4 text-xs text-slate-900 dark:text-slate-100">
              <div className="text-center border-b border-slate-200 dark:border-slate-700 pb-4">
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  ສາທາລະນະລັດ ປະຊາທິປະໄຕ ປະຊາຊົນລາວ · ສັນຕິພາບ ເອກະລາດ ປະຊາທິປະໄຕ ເອກະພາບ ວັດທະນະຖາວອນ
                </div>
                <div className="text-base font-bold text-[#12365B] dark:text-sky-300 mt-1">
                  ລັດວິສາຫະກິດ ບໍລິການ ລາວ-ຫົງສາ (LHSE ENTERPRISE)
                </div>
                <div className="text-sm font-semibold mt-1">
                  {printingRequest.status === 'APPROVED' || printingRequest.status === 'COMPLETED'
                    ? 'ໃບຢັ້ງຢືນການອະນຸມັດລາພັກ (APPROVED LEAVE CONFIRMATION)'
                    : 'ໃບສະເໜີຂໍລາພັກ (LEAVE REQUEST FORM)'}
                </div>
                <div className="font-mono text-[11px] text-slate-500 mt-1">
                  ເລກທີ / Ref: {printingRequest.requestCode} · ສະຖານະ: {printingRequest.status}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500">ພະນັກງານ:</span>{' '}
                  <strong className="ml-1">{empMap.get(printingRequest.employeeId)?.fullNameLo ?? printingRequest.employeeId}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ລະຫັດພະນັກງານ:</span>{' '}
                  <strong className="font-mono ml-1">{empMap.get(printingRequest.employeeId)?.employeeCode ?? '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ພະແນກ:</span>{' '}
                  <strong className="ml-1">{deptMap.get(printingRequest.departmentId)?.nameLo ?? '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ຫ້ອງການ:</span>{' '}
                  <strong className="ml-1">{officeMap.get(printingRequest.officeId)?.nameLo ?? '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ປະເພດການລາພັກ:</span>{' '}
                  <strong className="ml-1">{printingRequest.leaveTypeNameLo}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ອ້າງອີງກົດໝາຍ:</span>{' '}
                  <strong className="font-mono ml-1">{printingRequest.policyLegalReference || 'Lao Labour Law 43/NA'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ໄລຍະເວລາ:</span>{' '}
                  <strong className="font-mono ml-1">{printingRequest.startDate} → {printingRequest.endDate}</strong>
                </div>
                <div>
                  <span className="text-slate-500">ຈຳນວນວັນທີ່ນັບ:</span>{' '}
                  <strong className="font-mono ml-1">{printingRequest.totalDays} ວັນ ({printingRequest.durationMode})</strong>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="font-semibold mb-1">ເຫດຜົນ / Reason:</div>
                <div>{printingRequest.reason}</div>
              </div>

              {printingRequest.approvals && printingRequest.approvals.length > 0 && (
                <div>
                  <div className="font-semibold mb-1.5">ປະຫວັດການອະນຸມັດ (Approval Audit Trail):</div>
                  <div className="space-y-1">
                    {printingRequest.approvals.map((a) => (
                      <div key={a.id} className="flex justify-between font-mono text-[11px] border-b border-slate-100 dark:border-slate-800 py-1">
                        <span>Step {a.stepOrder} · {a.stepRole} ({a.actorEmail})</span>
                        <span>{a.action} · {a.decidedAt.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-4 pt-6 text-center text-[11px]">
                <div>
                  <div className="font-semibold">ຜູ້ສະເໜີຂໍລາພັກ</div>
                  <div className="mt-8 border-t border-slate-300 dark:border-slate-700 pt-1">ລາຍເຊັນ / ວັນທີ</div>
                </div>
                <div>
                  <div className="font-semibold">ຫົວໜ້າພະແນກ</div>
                  <div className="mt-8 border-t border-slate-300 dark:border-slate-700 pt-1">ລາຍເຊັນ / ວັນທີ</div>
                </div>
                <div>
                  <div className="font-semibold">ພະແນກບຸກຄະລາກອນ (HR)</div>
                  <div className="mt-8 border-t border-slate-300 dark:border-slate-700 pt-1">ລາຍເຊັນ / ກາປະທັບ</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Preserved Request OT Modal */}
      {showOtModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#12365B] dark:text-white">{lang === 'lo' ? 'ຍື່ນຄຳຂໍເຮັດວຽກລ່ວງເວລາ (OT)' : 'Submit Overtime Request'}</h3>
              <button type="button" onClick={() => setShowOtModal(false)} className="p-1 text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSubmitOt} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</label>
                <select value={otEmployeeId} onChange={(e) => setOtEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" required>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {e.fullNameLo}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ວັນທີ' : 'Date'}</label>
                  <input type="date" value={otDate} onChange={(e) => setOtDate(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ເລີ່ມ' : 'Start'}</label>
                  <input type="time" value={otStart} onChange={(e) => setOtStart(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ສິ້ນສຸດ' : 'End'}</label>
                  <input type="time" value={otEnd} onChange={(e) => setOtEnd(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ຊົ່ວໂມງ' : 'Hours'}</label>
                  <input type="number" step="0.5" min="0.5" max="16" value={otHours} onChange={(e) => setOtHours(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ປະເພດອັດຕາ' : 'Category'}</label>
                  <select value={otCategory} onChange={(e) => { setOtCategory(e.target.value); setOtMultiplier(e.target.value === 'HOLIDAY_OT' ? '2.5' : e.target.value === 'WEEKEND_OT' ? '2.0' : '1.5'); }} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="WEEKDAY_DAY">Weekday (x1.5)</option>
                    <option value="WEEKEND_OT">Weekend (x2.0)</option>
                    <option value="HOLIDAY_OT">Holiday (x2.5)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ຕົວຄູນ' : 'Multiplier'}</label>
                  <input type="number" step="0.1" min="1" max="4" value={otMultiplier} onChange={(e) => setOtMultiplier(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">{lang === 'lo' ? 'ເຫດຜົນ' : 'Reason'}</label>
                <textarea rows={2} value={otReason} onChange={(e) => setOtReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" required />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowOtModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#2879C5] text-white font-medium">{lang === 'lo' ? 'ສົ່ງຄຳຂໍ OT' : 'Submit OT'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
