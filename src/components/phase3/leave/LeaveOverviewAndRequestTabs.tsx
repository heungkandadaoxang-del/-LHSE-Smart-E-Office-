import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileUp,
  Info,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Language } from '../../../phase0/blueprintData';
import { EmployeeRecord } from '../../../phase1/types';
import {
  LeaveAttachmentRecord,
  LeaveAttendanceConflictRecord,
  LeaveCalculationPreview,
  LeaveDurationMode,
  LeaveOverviewPayload,
  LeaveRequestDetailedRecord,
  PersonalLeaveLegalEvent,
} from '../../../phase3/types';
import { CompliantLeaveTypeView } from '../../../phase3/leaveDemoStore';
import { PERSONAL_LEAVE_EVENT_LABELS } from '../../../phase3/leaveComplianceEngine';
import { EnterpriseApi } from '../../../services/apiClient';
import { alertError, alertSuccess } from '../../../services/alertService';
import { KpiCard, SectionCard } from '../../ui/EnterprisePrimitives';

const CHART_COLORS = ['#12365B', '#2879C5', '#0D9488', '#D97706', '#7C3AED', '#DC2626'];

interface OverviewTabProps {
  lang: Language;
  year: number;
  overview: LeaveOverviewPayload | null;
  conflicts: LeaveAttendanceConflictRecord[];
  onQuickNavigate: (tab: 'request' | 'balances' | 'approvals' | 'policies' | 'reports') => void;
}

export function LeaveOverviewTab({ lang, year, overview, conflicts, onQuickNavigate }: OverviewTabProps) {
  const kpis = overview?.kpis;
  const monthlyData = (overview?.monthlyTrend ?? []).map((m) => ({
    month: m.month.slice(5),
    days: m.days,
    requests: m.requestCount,
  }));

  return (
    <div className="space-y-6">
      {/* Compliance & Operational Alert Strip */}
      {overview && (overview.unverifiedLegalPoliciesCount > 0 || overview.employeesNeedingHrVerification > 0 || overview.attendanceConflictsCount > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {overview.unverifiedLegalPoliciesCount > 0 && (
            <button
              type="button"
              onClick={() => onQuickNavigate('policies')}
              className="text-left p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 flex items-start gap-3 hover:border-amber-400 transition-colors"
            >
              <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  {lang === 'lo'
                    ? `ນະໂຍບາຍລໍຖ້າ HR/Legal ກວດຢືນຢັນ (${overview.unverifiedLegalPoliciesCount})`
                    : `${overview.unverifiedLegalPoliciesCount} Policy Rule(s) Pending HR/Legal Review`}
                </div>
                <div className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                  {lang === 'lo' ? 'ກົດໝາຍແຮງງານ 43/ສພຊ — ບໍ່ເປີດໃຊ້ກົດທີ່ຍັງບໍ່ໄດ້ຢືນຢັນ' : 'Lao Labour Law 43/NA — unverified rules stay inactive'}
                </div>
              </div>
            </button>
          )}
          {overview.attendanceConflictsCount > 0 && (
            <button
              type="button"
              onClick={() => onQuickNavigate('reports')}
              className="text-left p-3.5 rounded-xl border border-red-200 dark:border-red-800/70 bg-red-50/80 dark:bg-red-950/30 flex items-start gap-3 hover:border-red-400 transition-colors"
            >
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-red-900 dark:text-red-200">
                  {lang === 'lo'
                    ? `ຂໍ້ຂັດແຍ່ງ ZKTeco ກັບໃບລາພັກ (${overview.attendanceConflictsCount})`
                    : `${overview.attendanceConflictsCount} ZKTeco Biometric vs Leave Conflict(s)`}
                </div>
                <div className="text-[11px] text-red-800/80 dark:text-red-300/80 mt-0.5">
                  {lang === 'lo' ? 'ເກັບບັນທຶກ Biometric ຕົ້ນສະບັບໄວ້ ເພື່ອໃຫ້ HR ກວດສອບ' : 'Original biometric punches preserved for HR review'}
                </div>
              </div>
            </button>
          )}
          {overview.employeesNeedingHrVerification > 0 && (
            <button
              type="button"
              onClick={() => onQuickNavigate('policies')}
              className="text-left p-3.5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/30 flex items-start gap-3 hover:border-sky-400 transition-colors"
            >
              <Info className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                  {lang === 'lo'
                    ? `ພະນັກງານຕ້ອງກວດສອບວັນເຂົ້າວຽກ/ກະ (${overview.employeesNeedingHrVerification})`
                    : `${overview.employeesNeedingHrVerification} Employee Profile(s) Need HR Check`}
                </div>
                <div className="text-[11px] text-sky-800/80 dark:text-sky-300/80 mt-0.5">
                  {lang === 'lo' ? 'ບໍ່ກຳນົດສິດ 15 ວັນອັດຕະໂນມັດ ຖ້າຂໍ້ມູນຍັງບໍ່ຄົບ' : 'Statutory entitlement held until HR verifies hire date/schedule'}
                </div>
              </div>
            </button>
          )}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? `ສິດພັກປະຈຳປີ (${year})` : `Annual Entitlement (${year})`}
          value={`${kpis?.annualEntitlementDays ?? 0} d`}
          caption={lang === 'lo' ? 'ມາດຕາ 57 (15 / 18 ວັນ)' : 'Art. 57 (15 / 18 days)'}
          icon={Calendar}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ພັກປະຈຳປີໃຊ້ແລ້ວ' : 'Annual Leave Used'}
          value={`${kpis?.annualUsedDays ?? 0} d`}
          caption={lang === 'lo' ? `ຄົງເຫຼືອ ${kpis?.annualRemainingDays ?? 0} ວັນ` : `Remaining ${kpis?.annualRemainingDays ?? 0} d`}
          icon={CheckCircle2}
          tone="accent"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄຳຂໍລໍຖ້າອະນຸມັດ' : 'Pending Approvals'}
          value={kpis?.pendingApprovalCount ?? 0}
          caption={lang === 'lo' ? `ອະນຸມັດແລ້ວ ${kpis?.approvedRequestCount ?? 0} ລາຍການ` : `${kpis?.approvedRequestCount ?? 0} approved`}
          icon={ShieldAlert}
          tone={(kpis?.pendingApprovalCount ?? 0) > 0 ? 'warning' : 'success'}
          onClick={() => onQuickNavigate('approvals')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ລາປ່ວຍ (ໃຊ້ / ສິດ)' : 'Sick Leave (Used / Entitled)'}
          value={`${kpis?.sickUsedDays ?? 0} / ${kpis?.sickEntitlementDays ?? 0} d`}
          caption={lang === 'lo' ? 'ມາດຕາ 56 · ປົກປ້ອງຄວາມລັບແພດ' : 'Art. 56 · Medical confidential'}
          icon={ShieldCheck}
          tone="success"
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SectionCard
          className="lg:col-span-2"
          title={lang === 'lo' ? `ແນວໂນ້ມການລາພັກປະຈຳເດືອນ ປີ ${year}` : `Monthly Leave Usage Trend (${year})`}
          subtitle={lang === 'lo' ? `ລວມເດືອນນີ້ ${kpis?.monthlyLeaveDays ?? 0} ວັນ · ລວມໝົດປີ ${kpis?.annualLeaveDaysTotal ?? 0} ວັນ` : `This month: ${kpis?.monthlyLeaveDays ?? 0}d · Annual total: ${kpis?.annualLeaveDaysTotal ?? 0}d`}
        >
          {(() => {
            const maxDays = Math.max(4, ...monthlyData.map((d) => d.days));
            const chartWidth = 600;
            const chartHeight = 220;
            const padLeft = 36;
            const padRight = 16;
            const padTop = 20;
            const padBottom = 28;
            const plotW = chartWidth - padLeft - padRight;
            const plotH = chartHeight - padTop - padBottom;
            const slotW = monthlyData.length > 0 ? plotW / monthlyData.length : plotW;
            const barW = Math.min(28, slotW * 0.56);
            const gridTicks = [0, 0.25, 0.5, 0.75, 1];
            return (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  className="w-full h-56 select-none"
                  role="img"
                  aria-label={lang === 'lo' ? `ກຣາຟແນວໂນ້ມການລາພັກປະຈຳເດືອນ ${year}` : `Monthly leave trend chart ${year}`}
                >
                  {gridTicks.map((t) => {
                    const y = padTop + plotH * (1 - t);
                    const val = Math.round(maxDays * t * 10) / 10;
                    return (
                      <g key={t}>
                        <line x1={padLeft} y1={y} x2={chartWidth - padRight} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                        <text x={padLeft - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B">
                          {val}
                        </text>
                      </g>
                    );
                  })}
                  {monthlyData.map((d, idx) => {
                    const barH = Math.max(d.days > 0 ? 4 : 0, (d.days / maxDays) * plotH);
                    const x = padLeft + idx * slotW + (slotW - barW) / 2;
                    const y = padTop + plotH - barH;
                    return (
                      <g key={d.month}>
                        <rect x={x} y={y} width={barW} height={barH} rx="4" fill="#2879C5">
                          <title>{`${year}-${d.month}: ${d.days} ${lang === 'lo' ? 'ວັນ' : 'days'} (${d.requests})`}</title>
                        </rect>
                        {d.days > 0 && (
                          <text x={x + barW / 2} y={Math.max(12, y - 5)} textAnchor="middle" fontSize="10" fontWeight="600" fill="#12365B">
                            {d.days}
                          </text>
                        )}
                        <text x={x + barW / 2} y={chartHeight - 8} textAnchor="middle" fontSize="10" fill="#64748B">
                          {d.month}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })()}
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ສະຖິຕິແຍກຕາມປະເພດການລາພັກ' : 'Leave Breakdown by Type'}
          subtitle={lang === 'lo' ? 'ກົດໝາຍແຮງງານ vs ສະຫວັດດີການອົງກອນ' : 'Statutory vs Enterprise Benefit'}
        >
          {(!overview?.byLeaveType || overview.byLeaveType.length === 0) ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນການລາພັກໃນປີນີ້' : 'No leave records yet for this year.'}
            </div>
          ) : (
            <div className="space-y-3">
              {(() => {
                const maxTypeDays = Math.max(1, ...overview.byLeaveType.map((t) => t.days));
                const rowH = 26;
                const svgH = Math.max(80, overview.byLeaveType.length * rowH + 8);
                return (
                  <svg
                    viewBox={`0 0 320 ${svgH}`}
                    className="w-full select-none"
                    role="img"
                    aria-label={lang === 'lo' ? 'ກຣາຟສະຖິຕິແຍກຕາມປະເພດການລາພັກ' : 'Leave breakdown by type chart'}
                  >
                    {overview.byLeaveType.map((entry, idx) => {
                      const y = idx * rowH + 4;
                      const barW = Math.max(8, (entry.days / maxTypeDays) * 165);
                      return (
                        <g key={entry.code}>
                          <text x="0" y={y + 13} fontSize="10" fill="#475569">
                            {entry.code.slice(0, 14)}
                          </text>
                          <rect x="98" y={y + 2} width="168" height="14" rx="4" fill="#F1F5F9" />
                          <rect
                            x="98"
                            y={y + 2}
                            width={barW}
                            height="14"
                            rx="4"
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          >
                            <title>{`${lang === 'lo' ? entry.nameLo : entry.nameEn}: ${entry.days} d (${entry.requestCount})`}</title>
                          </rect>
                          <text x="274" y={y + 13} fontSize="10" fontWeight="600" fill="#0F172A">
                            {entry.days}d
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                {overview.byLeaveType.map((item, idx) => {
                  const swatchClasses = ['bg-[#12365B]', 'bg-[#2879C5]', 'bg-[#0D9488]', 'bg-[#D97706]', 'bg-[#7C3AED]', 'bg-[#DC2626]'];
                  return (
                    <div key={item.code} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${swatchClasses[idx % swatchClasses.length]}`} />
                        <span className="truncate text-slate-700 dark:text-slate-300">{lang === 'lo' ? item.nameLo : item.nameEn}</span>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white shrink-0 ml-2">
                        {item.days} d ({item.requestCount})
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Attendance Conflicts Quick List */}
      {conflicts.length > 0 && (
        <SectionCard
          title={lang === 'lo' ? 'ການກວດພົບຂໍ້ຂັດແຍ່ງ ZKTeco ກັບການລາພັກ' : 'ZKTeco Biometric vs Approved Leave Conflicts'}
          subtitle={lang === 'lo' ? 'ລະບົບຮັກສາຂໍ້ມູນສະແກນນິ້ວມືຕົ້ນສະບັບ ແລະ ແຈ້ງ HR ກວດສອບ' : 'Original biometric records are never overwritten'}
        >
          <div className="space-y-2">
            {conflicts.map((c) => (
              <div
                key={`${c.employeeId}-${c.workDate}-${c.leaveRequestCode}`}
                className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {c.employeeCode} · {c.fullNameLo} · <span className="font-mono">{c.workDate}</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 mt-0.5">{lang === 'lo' ? c.messageLo : c.messageEn}</div>
                </div>
                <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 font-mono text-[11px]">
                  {c.leaveRequestCode}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}

// ============================================================================
// TAB 2: ສະເໜີຂໍລາພັກ (REQUEST LEAVE WITH LIVE CALCULATION PREVIEW & ATTACHMENT)
// ============================================================================

interface RequestTabProps {
  lang: Language;
  employees: EmployeeRecord[];
  leaveTypes: CompliantLeaveTypeView[];
  api: EnterpriseApi;
  onSuccessCreated: (req: LeaveRequestDetailedRecord) => Promise<void>;
}

export function LeaveRequestTab({ lang, employees, leaveTypes, api, onSuccessCreated }: RequestTabProps) {
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? '');
  const [leaveTypeId, setLeaveTypeId] = useState(leaveTypes[0]?.id ?? '');
  const [startDate, setStartDate] = useState('2026-12-21');
  const [endDate, setEndDate] = useState('2026-12-23');
  const [durationMode, setDurationMode] = useState<LeaveDurationMode>('FULL_DAY');
  const [hourlyHours, setHourlyHours] = useState('1');
  const [personalEventType, setPersonalEventType] = useState<PersonalLeaveLegalEvent>('EMPLOYEE_MARRIAGE');
  const [reason, setReason] = useState('');
  const [isEmergency, setIsEmergency] = useState(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [docCategory, setDocCategory] = useState<LeaveAttachmentRecord['documentCategory']>('MEDICAL_CERTIFICATE');

  const [preview, setPreview] = useState<LeaveCalculationPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!employeeId && employees[0]) setEmployeeId(employees[0].id);
  }, [employeeId, employees]);

  useEffect(() => {
    if (leaveTypes.length > 0 && (!leaveTypeId || !leaveTypes.some((t) => t.id === leaveTypeId))) {
      setLeaveTypeId(leaveTypes[0].id);
    }
  }, [leaveTypeId, leaveTypes]);

  const selectedType = leaveTypes.find((t) => t.id === leaveTypeId);

  useEffect(() => {
    if (!selectedType) return;
    if ((durationMode === 'HALF_DAY_AM' || durationMode === 'HALF_DAY_PM') && !selectedType.allowHalfDay) {
      setDurationMode('FULL_DAY');
    } else if (durationMode === 'HOURLY' && !selectedType.allowHourly) {
      setDurationMode('FULL_DAY');
    }
  }, [selectedType, durationMode]);

  // Live server-side preview whenever inputs change
  useEffect(() => {
    if (!employeeId || !leaveTypeId || !startDate || !endDate) return;
    let active = true;
    setPreviewLoading(true);
    const effectiveEnd = durationMode === 'FULL_DAY' ? endDate : startDate;
    api
      .previewLeaveV42({
        employeeId,
        leaveTypeId,
        startDate,
        endDate: effectiveEnd,
        durationMode,
        hourlyHours: durationMode === 'HOURLY' ? Number(hourlyHours) || 1 : null,
        personalEventType: selectedType?.canonicalCode === 'PERSONAL_LEAVE' ? personalEventType : null,
      })
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch(() => {
        if (active) setPreview(null);
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, employeeId, leaveTypeId, startDate, endDate, durationMode, hourlyHours, personalEventType, selectedType?.canonicalCode]);

  const submitLeave = async (saveAsDraft: boolean) => {
    if (!reason.trim() || reason.trim().length < 3) {
      await alertError(lang === 'lo' ? 'ກະລຸນາລະບຸເຫດຜົນການລາພັກຢ່າງໜ້ອຍ 3 ຕົວອັກສອນ' : 'Please enter a leave reason (>= 3 characters).', lang);
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.createLeaveRequestV42({
        employeeId,
        leaveTypeId,
        startDate,
        endDate: durationMode === 'FULL_DAY' ? endDate : startDate,
        durationMode,
        hourlyHours: durationMode === 'HOURLY' ? Number(hourlyHours) || 1 : null,
        personalEventType: selectedType?.canonicalCode === 'PERSONAL_LEAVE' ? personalEventType : null,
        reason: reason.trim(),
        saveAsDraft,
        isEmergency,
      });

      if (attachedFile) {
        await api.uploadLeaveAttachmentV42(created.id, attachedFile, docCategory);
      }

      setReason('');
      setAttachedFile(null);
      await onSuccessCreated(created);
      await alertSuccess(
        saveAsDraft ? `ບັນທຶກຮ່າງ ${created.requestCode} ສຳເລັດ` : `ສົ່ງຄຳຂໍລາພັກ ${created.requestCode} ສຳເລັດ`,
        saveAsDraft ? `Saved draft ${created.requestCode}` : `Submitted leave request ${created.requestCode}`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save leave request', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitLeave(false);
  };

  const statutoryTypes = leaveTypes.filter((t) => t.category === 'STATUTORY');
  const enterpriseTypes = leaveTypes.filter((t) => t.category === 'ENTERPRISE_BENEFIT');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Request Form */}
      <SectionCard
        className="lg:col-span-7"
        title={lang === 'lo' ? 'ແບບຟອມສະເໜີຂໍລາພັກ (ຕາມກົດໝາຍແຮງງານ 43/ສພຊ)' : 'Submit Leave Request (Lao Labour Law 43/NA)'}
        subtitle={lang === 'lo' ? 'ຄຳນວນຈຳນວນວັນ, ຕັດວັນພັກລັດຖະການ & ກວດຍອດຄົງເຫຼືອຈາກ Server ອັດຕະໂນມັດ' : 'Server-side duration, Lao holiday exclusion & real-time balance validation'}
      >
        <form onSubmit={handleFormSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ພະນັກງານຜູ້ຂໍລາພັກ *' : 'Employee *'}
              </label>
              <select
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                required
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeCode} — {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'lo'
                  ? `ປະເພດການລາພັກ (${leaveTypes.length || 14} ປະເພດ) *`
                  : `Leave Type (${leaveTypes.length || 14} Categories) *`}
              </label>
              <select
                value={leaveTypeId}
                onChange={(e) => setLeaveTypeId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                required
              >
                {leaveTypes.length === 0 ? (
                  <option value="">
                    {lang === 'lo' ? 'ກຳລັງໂຫຼດປະເພດການລາພັກ...' : 'Loading leave types...'}
                  </option>
                ) : (
                  <>
                    <optgroup
                      label={
                        lang === 'lo'
                          ? `1. ສິດຕາມກົດໝາຍແຮງງານ 43/ສພຊ (${statutoryTypes.length} ປະເພດ)`
                          : `1. Statutory — Lao Labour Law 43/NA (${statutoryTypes.length})`
                      }
                    >
                      {statutoryTypes.map((lt, idx) => (
                        <option key={lt.id} value={lt.id}>
                          {idx + 1}. {lang === 'lo' ? lt.nameLo : lt.nameEn}
                          {lt.isPaid ? (lang === 'lo' ? ' (ໄດ້ຮັບເງິນເດືອນ)' : ' (Paid)') : (lang === 'lo' ? ' (ບໍ່ຮັບເງິນເດືອນ)' : ' (Unpaid)')}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup
                      label={
                        lang === 'lo'
                          ? `2. ນະໂຍບາຍພາຍໃນອົງກອນ (${enterpriseTypes.length} ປະເພດ)`
                          : `2. Enterprise Benefit Policies (${enterpriseTypes.length})`
                      }
                    >
                      {enterpriseTypes.map((lt, idx) => (
                        <option key={lt.id} value={lt.id}>
                          {statutoryTypes.length + idx + 1}. {lang === 'lo' ? lt.nameLo : lt.nameEn}
                          {lt.isPaid ? (lang === 'lo' ? ' (ໄດ້ຮັບເງິນເດືອນ)' : ' (Paid)') : (lang === 'lo' ? ' (ບໍ່ຮັບເງິນເດືອນ)' : ' (Unpaid)')}
                        </option>
                      ))}
                    </optgroup>
                  </>
                )}
              </select>
            </div>
          </div>

          {/* Selected Leave Type Quick Summary */}
          {selectedType && (
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 min-w-0">
                <Info className="w-3.5 h-3.5 text-[#2879C5] shrink-0" />
                <span className="font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? selectedType.nameLo : selectedType.nameEn}
                </span>
                {selectedType.legalReference && (
                  <span className="text-slate-500 dark:text-slate-400 truncate">· {selectedType.legalReference}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span className={`px-2 py-0.5 rounded font-medium ${selectedType.isPaid ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
                  {selectedType.isPaid ? (lang === 'lo' ? 'ໄດ້ຮັບເງິນເດືອນ' : 'Paid') : (lang === 'lo' ? 'ບໍ່ຮັບເງິນເດືອນ' : 'Unpaid')}
                </span>
                {selectedType.requiresAttachment && (
                  <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-medium">
                    {lang === 'lo' ? 'ຕ້ອງແນບເອກະສານ' : 'Attachment Required'}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Art. 58 Personal Leave Event Selector */}
          {selectedType?.canonicalCode === 'PERSONAL_LEAVE' && (
            <div className="p-3 rounded-lg bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
              <label className="block font-semibold text-sky-900 dark:text-sky-200 mb-1">
                {lang === 'lo' ? 'ເຫດການລາກິດຕາມມາດຕາ 58 (ບໍ່ຫັກຈາກພັກປະຈຳປີ)' : 'Art. 58 Statutory Personal Leave Event (Non-Annual Deduction)'}
              </label>
              <select
                value={personalEventType}
                onChange={(e) => setPersonalEventType(e.target.value as PersonalLeaveLegalEvent)}
                className="w-full px-3 py-2 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {(Object.keys(PERSONAL_LEAVE_EVENT_LABELS) as PersonalLeaveLegalEvent[]).map((key) => (
                  <option key={key} value={key}>
                    {lang === 'lo' ? PERSONAL_LEAVE_EVENT_LABELS[key].lo : PERSONAL_LEAVE_EVENT_LABELS[key].en} (≥ {PERSONAL_LEAVE_EVENT_LABELS[key].minPaidDays}d)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Duration Mode Selector */}
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {lang === 'lo' ? 'ຮູບແບບໄລຍະເວລາການລາພັກ' : 'Leave Duration Mode'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                { id: 'FULL_DAY', lo: 'ເຕັມວັນ (Full Day)', en: 'Full Day', allowed: true },
                { id: 'HALF_DAY_AM', lo: 'ເຄິ່ງມື້ເຊົ້າ (AM)', en: 'Half-Day AM', allowed: selectedType ? selectedType.allowHalfDay : true },
                { id: 'HALF_DAY_PM', lo: 'ເຄິ່ງມື້ບ່າຍ (PM)', en: 'Half-Day PM', allowed: selectedType ? selectedType.allowHalfDay : true },
                { id: 'HOURLY', lo: 'ລາຍຊົ່ວໂມງ (Hourly)', en: 'Hourly', allowed: selectedType ? selectedType.allowHourly : false },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!m.allowed}
                  onClick={() => setDurationMode(m.id)}
                  className={`px-3 py-2 rounded-lg border text-center font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    durationMode === m.id
                      ? 'bg-[#12365B] text-white border-[#12365B]'
                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {lang === 'lo' ? m.lo : m.en}
                </button>
              ))}
            </div>
          </div>

          {/* Dates & Hourly Input */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ວັນທີເລີ່ມ *' : 'Start Date *'}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (e.target.value > endDate) setEndDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ວັນທີສິ້ນສຸດ *' : 'End Date *'}
              </label>
              <input
                type="date"
                value={durationMode === 'FULL_DAY' ? endDate : startDate}
                onChange={(e) => setEndDate(e.target.value)}
                disabled={durationMode !== 'FULL_DAY'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono disabled:opacity-50"
                required
              />
            </div>
            {durationMode === 'HOURLY' && (
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຈຳນວນຊົ່ວໂມງ' : 'Hours'}
                </label>
                <input
                  type="number"
                  step="0.25"
                  min="0.25"
                  max="8"
                  value={hourlyHours}
                  onChange={(e) => setHourlyHours(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            )}
          </div>

          {/* Reason */}
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              {lang === 'lo' ? 'ເຫດຜົນການລາພັກ & ແຜນມອບໝາຍວຽກ *' : 'Reason & Handover Plan *'}
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={lang === 'lo' ? 'ລະບຸເຫດຜົນການລາພັກ ແລະ ຜູ້ຮັບຜິດຊອບວຽກແທນ (ຫ້າມລະບຸລາຍລະອຽດພະຍາດທີ່ລະອຽດອ່ອນ)...' : 'Enter reason and work handover notes...'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              required
            />
          </div>

          {/* Supporting / Medical Document Attachment */}
          <div className="p-3.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                <FileUp className="w-4 h-4 text-[#2879C5]" />
                <span>{lang === 'lo' ? 'ແນບເອກະສານປະກອບ / ໃບຢັ້ງຢືນແພດ (PDF, JPG, PNG, DOCX ≤ 10MB)' : 'Supporting / Medical Document (PDF, JPG, PNG, DOCX ≤ 10MB)'}</span>
              </div>
              {selectedType?.isMedicalConfidential && (
                <span className="px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 text-[10px] font-semibold">
                  {lang === 'lo' ? 'ຄວາມລັບທາງການແພດ' : 'MEDICAL CONFIDENTIAL'}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value as LeaveAttachmentRecord['documentCategory'])}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="MEDICAL_CERTIFICATE">{lang === 'lo' ? 'ໃບຢັ້ງຢືນແພດ (Medical Certificate)' : 'Medical Certificate'}</option>
                <option value="PHYSICIAN_ORDER">{lang === 'lo' ? 'ໃບສັ່ງແພດ (Physician Order)' : 'Physician Order'}</option>
                <option value="FAMILY_EVENT_PROOF">{lang === 'lo' ? 'ຫຼັກຖານລາກິດ (ມາດຕາ 58)' : 'Family Event Proof (Art. 58)'}</option>
                <option value="GENERAL_SUPPORTING">{lang === 'lo' ? 'ເອກະສານປະກອບທົ່ວໄປ' : 'General Supporting Document'}</option>
              </select>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.docx"
                onChange={(e) => setAttachedFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-[#12365B] file:text-white file:text-xs"
              />
            </div>
            {attachedFile && (
              <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                {attachedFile.name} ({Math.round(attachedFile.size / 1024)} KB)
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={isEmergency} onChange={(e) => setIsEmergency(e.target.checked)} />
            <span>{lang === 'lo' ? 'ກໍລະນີສຸກເສີນ (ແຈ້ງຫົວໜ້າພະແນກ/HR ເປັນພິເສດ)' : 'Emergency leave request'}</span>
          </label>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitLeave(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ບັນທຶກຮ່າງ (Draft)' : 'Save Draft'}</span>
            </button>
            <button
              type="submit"
              disabled={submitting || (preview !== null && !preview.valid)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#12365B] hover:bg-[#0D2744] disabled:opacity-50 text-white font-semibold"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? (lang === 'lo' ? 'ກຳລັງສົ່ງ...' : 'Submitting...') : (lang === 'lo' ? 'ສົ່ງຄຳຂໍລາພັກ' : 'Submit Leave Request')}</span>
            </button>
          </div>
        </form>
      </SectionCard>

      {/* Right: Real-Time Server Calculation Preview */}
      <SectionCard
        className="lg:col-span-5"
        title={lang === 'lo' ? 'ຜົນຄຳນວນ & ກວດສອບສິດແບບ Real-Time' : 'Real-Time Server Calculation Preview'}
        subtitle={lang === 'lo' ? 'Asia/Vientiane (UTC+7) · ຕັດວັນພັກລັດຖະການ & ວັນພັກປະຈຳອາທິດ' : 'Asia/Vientiane (UTC+7) · Holiday & Weekend Exclusion'}
      >
        {previewLoading ? (
          <div className="py-12 text-center text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງຄຳນວນ...' : 'Calculating...'}</div>
        ) : !preview ? (
          <div className="py-12 text-center text-xs text-slate-500">{lang === 'lo' ? 'ເລືອກວັນທີເພື່ອເບິ່ງຜົນຄຳນວນ' : 'Select dates to preview calculation.'}</div>
        ) : (
          <div className="space-y-4 text-xs">
            {/* Validation Status Banner */}
            <div
              className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                preview.valid
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              {preview.valid ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
              <div>
                <div className="font-semibold">
                  {preview.valid
                    ? lang === 'lo'
                      ? 'ຜ່ານການກວດສອບ — ສາມາດສົ່ງຄຳຂໍໄດ້'
                      : 'Validation Passed — Ready to Submit'
                    : preview.error || 'Validation Failed'}
                </div>
                <div className="text-[11px] opacity-80 mt-0.5 font-mono">
                  {preview.policyLegalReference} · {preview.countingMethod}
                </div>
              </div>
            </div>

            {/* Duration Metrics */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-center">
                <div className="text-[11px] text-slate-500">{lang === 'lo' ? 'ວັນທີ່ນັບ' : 'Counted Days'}</div>
                <div className="text-lg font-bold font-mono text-[#12365B] dark:text-sky-400">{preview.totalDays}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-center">
                <div className="text-[11px] text-slate-500">{lang === 'lo' ? 'ຕັດວັນພັກອາທິດ' : 'Weekends Excl.'}</div>
                <div className="text-lg font-bold font-mono text-slate-700 dark:text-slate-300">{preview.excludedWeekendDays}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-center">
                <div className="text-[11px] text-slate-500">{lang === 'lo' ? 'ຕັດວັນພັກລັດ' : 'Holidays Excl.'}</div>
                <div className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400">{preview.excludedHolidayDays}</div>
              </div>
            </div>

            {/* Balance Impact */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">{lang === 'lo' ? 'ຍອດຄົງເຫຼືອກ່ອນຂໍ:' : 'Available Before:'}</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{preview.availableBeforeDays} d</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{lang === 'lo' ? 'ຍອດຄົງເຫຼືອຫຼັງຂໍ (ຄາດຄະເນ):' : 'Projected After:'}</span>
                <span className="font-mono font-semibold text-[#16A34A]">{preview.availableAfterDays} d</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{lang === 'lo' ? 'ການຈ່າຍເງິນເດືອນ:' : 'Salary Treatment:'}</span>
                <span className="font-mono text-[11px] font-medium">{preview.salaryTreatment}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{lang === 'lo' ? 'ຂັ້ນຕອນອະນຸມັດ:' : 'Approval Route:'}</span>
                <span className="font-mono text-[11px]">{preview.requiresApprovalSteps.join(' → ')}</span>
              </div>
            </div>

            {/* Warnings */}
            {preview.warnings.length > 0 && (
              <div className="space-y-1.5">
                {preview.warnings.map((w, i) => (
                  <div key={i} className="p-2 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] flex items-start gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Day-by-Day Breakdown */}
            {preview.days.length > 0 && (
              <div>
                <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? `ລາຍລະອຽດລາຍວັນ (${preview.days.length} ວັນ)` : `Day-by-Day Breakdown (${preview.days.length})`}</span>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {preview.days.map((d) => (
                    <div key={d.workDate} className="px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-slate-900 dark:text-white">{d.workDate}</span>
                        {d.holidayNameLo && <span className="text-amber-700 dark:text-amber-400 truncate max-w-[140px]">{d.holidayNameLo}</span>}
                      </div>
                      <span
                        className={`font-mono px-1.5 py-0.5 rounded text-[10px] ${
                          d.dayStatus === 'COUNTED_LEAVE'
                            ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300'
                            : d.dayStatus === 'PUBLIC_HOLIDAY' || d.dayStatus === 'SUBSTITUTE_HOLIDAY'
                              ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {d.dayStatus === 'COUNTED_LEAVE' ? `${d.countedDays}d` : d.dayStatus}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>{lang === 'lo' ? preview.eligibility.noteLo : preview.eligibility.noteEn}</span>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
