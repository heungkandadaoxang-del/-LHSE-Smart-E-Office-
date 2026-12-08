import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Forward,
  Lock,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import { Language } from '../../../phase0/blueprintData';
import { EmployeeRecord } from '../../../phase1/types';
import {
  EmployeeWorkScheduleRecord,
  LeaveApprovalDecisionAction,
  LeaveAttendanceConflictRecord,
  LeavePayrollImpactRow,
  LeavePolicyVersionRecord,
  LeaveReportCode,
  LeaveReportResult,
  LeaveRequestDetailedRecord,
} from '../../../phase3/types';
import { EnterpriseApi } from '../../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../../services/alertService';
import { SectionCard, StatusText } from '../../ui/EnterprisePrimitives';

// ============================================================================
// TAB 6: ລໍຖ້າອະນຸມັດ (MULTI-STEP APPROVAL QUEUE)
// ============================================================================

interface ApprovalsTabProps {
  lang: Language;
  employees: EmployeeRecord[];
  requests: LeaveRequestDetailedRecord[];
  api: EnterpriseApi;
  onReload: () => Promise<void>;
}

export function LeaveApprovalsTab({ lang, employees, requests, api, onReload }: ApprovalsTabProps) {
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const pendingQueue = requests.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW');
  const approvedActive = requests.filter((r) => r.status === 'APPROVED');

  const triggerAction = async (req: LeaveRequestDetailedRecord, action: LeaveApprovalDecisionAction) => {
    const labels: Record<LeaveApprovalDecisionAction, { lo: string; en: string; color: string; needReason: boolean }> = {
      APPROVE: { lo: 'ອະນຸມັດຄຳຂໍລາພັກ', en: 'Approve Leave', color: '#16A34A', needReason: false },
      REJECT: { lo: 'ປະຕິເສດຄຳຂໍລາພັກ', en: 'Reject Leave', color: '#DC2626', needReason: true },
      RETURN: { lo: 'ສົ່ງຄືນເພື່ອແກ້ໄຂ', en: 'Return for Edit', color: '#D97706', needReason: true },
      REQUEST_DOCUMENTS: { lo: 'ຂໍເອກະສານປະກອບເພີ່ມ', en: 'Request Supporting Documents', color: '#2879C5', needReason: true },
      DELEGATE: { lo: 'ມອບສິດອະນຸມັດຕໍ່', en: 'Delegate Approval', color: '#6366F1', needReason: true },
      EMERGENCY_APPROVE: { lo: 'ອະນຸມັດສຸກເສີນ (MD/HR)', en: 'Emergency Override Approval', color: '#0D9488', needReason: true },
      CANCEL_APPROVED: { lo: 'ຍົກເລີກໃບລາທີ່ອະນຸມັດແລ້ວ', en: 'Cancel Approved Leave', color: '#DC2626', needReason: true },
      COMPLETE: { lo: 'ຢືນຢັນສຳເລັດການລາພັກ', en: 'Mark Leave Completed', color: '#12365B', needReason: false },
    };
    const meta = labels[action];
    await confirmWorkflowAction({
      lang,
      titleLo: `${meta.lo} — ${req.requestCode}?`,
      titleEn: `${meta.en} — ${req.requestCode}?`,
      textLo: `${empMap.get(req.employeeId)?.fullNameLo ?? req.employeeId} · ${req.leaveTypeNameLo} (${req.startDate} → ${req.endDate}, ${req.totalDays} ວັນ)`,
      textEn: `${empMap.get(req.employeeId)?.fullNameEn ?? req.employeeId} · ${req.leaveTypeNameEn} (${req.startDate} → ${req.endDate}, ${req.totalDays}d)`,
      confirmLo: meta.lo,
      confirmEn: meta.en,
      confirmColor: meta.color,
      requireReason: meta.needReason,
      onConfirm: async (reason) => {
        await api.decideLeaveRequestV42(req.id, {
          action,
          comment: reason && reason.trim().length >= 3 ? reason.trim() : `${meta.en} processed`,
          expectedVersion: req.version,
        });
        await onReload();
      },
    });
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title={lang === 'lo' ? `ຄຳຂໍລາພັກລໍຖ້າອະນຸມັດ (${pendingQueue.length})` : `Pending Multi-Step Leave Approvals (${pendingQueue.length})`}
        subtitle={lang === 'lo' ? 'ບັງຄັບໃຊ້ Separation of Duties (ຫ້າມອະນຸມັດຕົນເອງ) · ບັນທຶກ Audit Log & Ledger ອັດຕະໂນມັດ' : 'Separation of Duties enforced · Optimistic locking & append-only ledger'}
      >
        {pendingQueue.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            {lang === 'lo' ? 'ບໍ່ມີຄຳຂໍລາພັກຄ້າງລໍຖ້າອະນຸມັດໃນຂະນະນີ້' : 'No pending leave requests in your queue.'}
          </div>
        ) : (
          <div className="space-y-3">
            {pendingQueue.map((req) => {
              const emp = empMap.get(req.employeeId);
              return (
                <div key={req.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-[#12365B] dark:text-sky-400">{req.requestCode}</span>
                        <StatusText status={req.status} />
                        {req.isEmergency && (
                          <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 text-[10px] font-semibold">
                            EMERGENCY
                          </span>
                        )}
                        {req.medicalInfoRedacted && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 text-[10px]">
                            <Lock className="w-3 h-3" /> Medical Confidential
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white mt-1">
                        {emp ? `${emp.employeeCode} — ${lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}` : req.employeeId}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {lang === 'lo' ? req.leaveTypeNameLo : req.leaveTypeNameEn} ·{' '}
                        <span className="font-mono font-semibold">{req.startDate} → {req.endDate} ({req.totalDays} d)</span> · {req.durationMode}
                      </div>
                      <div className="text-xs text-slate-500 mt-1">{req.reason}</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-1">
                        {req.policyLegalReference} · Steps: {req.requiredApprovalSteps.join(' → ')} (Step {req.currentApprovalStep}/{req.requiredApprovalSteps.length})
                      </div>
                    </div>
                  </div>

                  {/* Multi-Action Workflow Bar */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <button type="button" onClick={() => void triggerAction(req, 'APPROVE')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}</span>
                    </button>
                    <button type="button" onClick={() => void triggerAction(req, 'REJECT')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-300 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 font-medium">
                      <XCircle className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ປະຕິເສດ' : 'Reject'}</span>
                    </button>
                    <button type="button" onClick={() => void triggerAction(req, 'RETURN')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 text-amber-700 dark:text-amber-400">
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ສົ່ງຄືນແກ້ໄຂ' : 'Return'}</span>
                    </button>
                    <button type="button" onClick={() => void triggerAction(req, 'REQUEST_DOCUMENTS')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-300 text-sky-700 dark:text-sky-400">
                      <FileText className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ຂໍເອກະສານເພີ່ມ' : 'Request Docs'}</span>
                    </button>
                    <button type="button" onClick={() => void triggerAction(req, 'DELEGATE')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                      <Forward className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ມອບສິດ' : 'Delegate'}</span>
                    </button>
                    <button type="button" onClick={() => void triggerAction(req, 'EMERGENCY_APPROVE')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white">
                      <Zap className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ອະນຸມັດສຸກເສີນ' : 'Emergency Approve'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Approved Leave Lifecycle Controls (Mark Completed / Cancel Approved) */}
      {approvedActive.length > 0 && (
        <SectionCard title={lang === 'lo' ? `ໃບລາພັກທີ່ອະນຸມັດແລ້ວ — ປິດສະຖານະ / ຍົກເລີກ (${approvedActive.length})` : `Approved Leave Lifecycle (${approvedActive.length})`} noPadding>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {approvedActive.map((req) => (
              <div key={req.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-[#12365B] dark:text-sky-400 mr-2">{req.requestCode}</span>
                  <span className="font-medium text-slate-900 dark:text-white">{empMap.get(req.employeeId)?.fullNameLo ?? req.employeeId}</span>
                  <span className="text-slate-500 ml-2">{req.leaveTypeNameLo} · {req.startDate} → {req.endDate} ({req.totalDays}d)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => void triggerAction(req, 'COMPLETE')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#12365B] text-white">
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>{lang === 'lo' ? 'ສຳເລັດການລາ' : 'Mark Completed'}</span>
                  </button>
                  <button type="button" onClick={() => void triggerAction(req, 'CANCEL_APPROVED')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-300 text-red-600">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{lang === 'lo' ? 'ຍົກເລີກໃບລາ' : 'Cancel Approved'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}

// ============================================================================
// TAB 7: ຕັ້ງຄ່ານະໂຍບາຍ (VERSION-CONTROLLED LAO LABOUR LAW POLICY & WORK SCHEDULES)
// ============================================================================

interface PoliciesTabProps {
  lang: Language;
  employees: EmployeeRecord[];
  policies: LeavePolicyVersionRecord[];
  schedules: EmployeeWorkScheduleRecord[];
  api: EnterpriseApi;
  onReload: () => Promise<void>;
}

export function LeavePoliciesTab({ lang, employees, policies, schedules, api, onReload }: PoliciesTabProps) {
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const [editingSchedEmpId, setEditingSchedEmpId] = useState('');
  const [workDaysMask, setWorkDaysMask] = useState('1,2,3,4,5');
  const [classification, setClassification] = useState<EmployeeWorkScheduleRecord['employmentClassification']>('MONTHLY_SALARIED');
  const [hazard, setHazard] = useState<EmployeeWorkScheduleRecord['hazardClassification']>('STANDARD');
  const [gender, setGender] = useState<EmployeeWorkScheduleRecord['gender']>('UNSPECIFIED');

  const handleVerifyPolicy = async (pol: LeavePolicyVersionRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ຢືນຢັນ & ເປີດໃຊ້ນະໂຍບາຍ ${pol.leaveTypeCode} v${pol.versionNumber}?`,
      titleEn: `HR/Legal Verify & Activate ${pol.leaveTypeCode} v${pol.versionNumber}?`,
      textLo: `ອ້າງອີງ: ${pol.legalReference} · ກະລຸນາລະບຸໝາຍເຫດການກວດຢືນຢັນຕາມ Lao Official Gazette / ກົດໝາຍແຮງງານ.`,
      textEn: `Ref: ${pol.legalReference} · Enter HR/Legal verification citation notes.`,
      confirmLo: 'ຢືນຢັນ & ເປີດໃຊ້ງານ',
      confirmEn: 'Verify & Activate',
      confirmColor: '#16A34A',
      requireReason: true,
      onConfirm: async (notes) => {
        await api.verifyLeavePolicyV42(pol.id, {
          verificationStatus: 'HR_LEGAL_APPROVED',
          notes: notes && notes.trim().length >= 5 ? notes.trim() : 'Verified against Lao Labour Law No. 43/NA',
          activateNow: true,
        });
        await onReload();
      },
    });
  };

  const handleSaveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSchedEmpId) return;
    try {
      await api.upsertEmployeeWorkScheduleV42(editingSchedEmpId, {
        employmentClassification: classification,
        workDaysMask,
        standardDailyMinutes: 480,
        hazardClassification: hazard,
        gender,
      });
      setEditingSchedEmpId('');
      await onReload();
      await alertSuccess('ບັນທຶກຕາຕະລາງວຽກ & ສະຖານະວຽກສ່ຽງໄພສຳເລັດ', 'Employee work schedule & hazard status updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save schedule', lang);
    }
  };

  return (
    <div className="space-y-6">
      {/* Legal Reference Header */}
      <div className="p-4 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <div className="font-semibold text-[#12365B] dark:text-sky-200">
            {lang === 'lo'
              ? 'ເຄື່ອງມືຄຸ້ມຄອງນະໂຍບາຍລາພັກແບບ Version-Controlled (ກົດໝາຍແຮງງານ 43/ສພຊ ລົງວັນທີ 24/12/2013)'
              : 'Version-Controlled Leave Policy Engine (Lao Labour Law No. 43/NA, 24 Dec 2013)'}
          </div>
          <div className="text-slate-600 dark:text-slate-300 mt-0.5">
            {lang === 'lo'
              ? 'ມາດຕາ 51, 54, 55, 56, 57, 58, 98, 99 · ກົດລະບຽບທີ່ຍັງບໍ່ໄດ້ HR/Legal ຢືນຢັນຈະບໍ່ຖືກເປີດໃຊ້ອັດຕະໂນມັດ'
              : 'Articles 51, 54, 55, 56, 57, 58, 98, 99 · Unverified rules are strictly blocked from activation'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="https://laoofficialgazette.gov.la/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-[#12365B] dark:text-sky-300 font-medium"
          >
            <span>Lao Official Gazette</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="https://natlex.ilo.org/dyn/natlex2/r/natlex/fe/details?p3_isn=96369"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-[#12365B] dark:text-sky-300 font-medium"
          >
            <span>ILO NATLEX #96369</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Policies Matrix Table */}
      <SectionCard title={lang === 'lo' ? `ຕາຕະລາງນະໂຍບາຍລາພັກທັງ 14 ປະເພດ (${policies.length})` : `All 14 Statutory & Enterprise Leave Policies (${policies.length})`} noPadding>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ປະເພດ & ໝວດ' : 'Type & Category'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ມາດຕາອ້າງອີງ' : 'Legal Reference'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ສິດ (ວັນ)' : 'Entitlement'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ວິທີນັບ / ເງິນເດືອນ' : 'Counting / Pay'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ HR/Legal' : 'Legal Status'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຢືນຢັນ' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {policies.map((pol) => (
                <tr key={pol.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {lang === 'lo' ? pol.policyNameLo : pol.policyNameEn} <span className="font-mono text-[10px] text-slate-500">v{pol.versionNumber}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {pol.leaveTypeCode} ·{' '}
                      <span className={pol.category === 'STATUTORY' ? 'text-[#12365B] dark:text-sky-400 font-semibold' : 'text-purple-600 dark:text-purple-400'}>
                        {pol.category}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-slate-700 dark:text-slate-300">{pol.legalReference}</div>
                    <div className="text-[11px] text-slate-500">{lang === 'lo' ? pol.eligibilityCriteriaLo : pol.eligibilityCriteriaEn}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap">
                    {pol.entitlementDays} d{pol.hazardousEntitlementDays ? ` / ${pol.hazardousEntitlementDays} d*` : ''}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">
                    <div>{pol.countingMethod}</div>
                    <div className="text-slate-500">{pol.salaryTreatment}</div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {pol.legalVerificationStatus === 'HR_LEGAL_APPROVED' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold">
                        <ShieldCheck className="w-3 h-3" /> {pol.isActive ? 'ACTIVE · VERIFIED' : 'VERIFIED'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                        <ShieldAlert className="w-3 h-3" /> {pol.legalVerificationStatus}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {pol.legalVerificationStatus !== 'HR_LEGAL_APPROVED' ? (
                      <button
                        type="button"
                        onClick={() => void handleVerifyPolicy(pol)}
                        className="px-2.5 py-1 rounded bg-[#12365B] hover:bg-[#0D2744] text-white text-[11px] font-medium"
                      >
                        {lang === 'lo' ? 'HR/Legal ຢືນຢັນ' : 'HR/Legal Verify'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 font-mono">{pol.verifiedByEmail ?? 'Verified'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Employee Work Schedule & Individual Approved Hazard Classification (Art. 57 18-day rule) */}
      <SectionCard
        title={lang === 'lo' ? 'ຕາຕະລາງວຽກພະນັກງານ & ການຮັບຮອງວຽກສ່ຽງໄພລາຍບຸກຄົນ (ມາດຕາ 57 — 18 ວັນ)' : 'Employee Work Schedules & Individual Hazard Approval (Art. 57 — 18 Days)'}
        subtitle={lang === 'lo' ? 'ຫ້າມຈັດປະເພດວຽກສ່ຽງໄພເໝົາລວມທັງພະແນກ — ຕ້ອງໄດ້ຮັບການຮັບຮອງລາຍບຸກຄົນໂດຍ HR' : 'Department-wide hazard auto-assignment prohibited; individual HR approval required'}
        noPadding
      >
        {editingSchedEmpId && (
          <form onSubmit={handleSaveSchedule} className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs items-end">
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ປະເພດສັນຍາ/ຄ່າແຮງ' : 'Wage Class'}</label>
              <select value={classification} onChange={(e) => setClassification(e.target.value as EmployeeWorkScheduleRecord['employmentClassification'])} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="MONTHLY_SALARIED">MONTHLY_SALARIED</option>
                <option value="DAILY_WAGE">DAILY_WAGE (&gt;90d sick rule)</option>
                <option value="HOURLY">HOURLY (&gt;90d sick rule)</option>
                <option value="PIECE_RATE">PIECE_RATE</option>
                <option value="FIXED_TERM_CONTRACT">FIXED_TERM_CONTRACT</option>
                <option value="PROBATION">PROBATION</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ວັນເຮັດວຽກ (1=ຈັນ..7=ອາທິດ)' : 'Work Days Mask'}</label>
              <select value={workDaysMask} onChange={(e) => setWorkDaysMask(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono">
                <option value="1,2,3,4,5">Mon–Fri (1,2,3,4,5)</option>
                <option value="1,2,3,4,5,6">Mon–Sat (1,2,3,4,5,6)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ລະດັບຄວາມສ່ຽງ (Art. 57)' : 'Hazard Status'}</label>
              <select value={hazard} onChange={(e) => setHazard(e.target.value as EmployeeWorkScheduleRecord['hazardClassification'])} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="STANDARD">STANDARD (15 days/yr)</option>
                <option value="HAZARDOUS_APPROVED">HAZARDOUS_APPROVED (18 days/yr)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ເພດ (ສິດຄອດລູກ ມ.98)' : 'Gender (Art. 98)'}</label>
              <select value={gender} onChange={(e) => setGender(e.target.value as EmployeeWorkScheduleRecord['gender'])} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="UNSPECIFIED">UNSPECIFIED</option>
                <option value="FEMALE">FEMALE</option>
                <option value="MALE">MALE</option>
              </select>
            </div>
            <div className="flex gap-1.5">
              <button type="submit" className="flex-1 px-3 py-2 rounded-lg bg-[#16A34A] text-white font-semibold">{lang === 'lo' ? 'ບັນທຶກ' : 'Save'}</button>
              <button type="button" onClick={() => setEditingSchedEmpId('')} className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ປິດ' : 'Cancel'}</button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ປະເພດຄ່າແຮງ' : 'Classification'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ວັນເຮັດວຽກ' : 'Work Days'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ວຽກສ່ຽງໄພ (Art. 57)' : 'Hazard Status'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ແກ້ໄຂ' : 'Edit'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {schedules.slice(0, 15).map((s) => {
                const emp = empMap.get(s.employeeId);
                return (
                  <tr key={s.id}>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-white">
                      {emp ? `${emp.employeeCode} · ${lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}` : s.employeeId}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{s.employmentClassification}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{s.workDaysMask}</td>
                    <td className="px-3 py-2.5">
                      {s.hazardClassification === 'HAZARDOUS_APPROVED' ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-mono text-[10px]">
                          HAZARDOUS_APPROVED (18d)
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-slate-500">STANDARD (15d)</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSchedEmpId(s.employeeId);
                          setWorkDaysMask(s.workDaysMask);
                          setClassification(s.employmentClassification);
                          setHazard(s.hazardClassification);
                          setGender(s.gender);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px]"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>{lang === 'lo' ? 'ຕັ້ງຄ່າ' : 'Configure'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

// ============================================================================
// TAB 8: ລາຍງານ (11 ENTERPRISE REPORTS + ATTENDANCE/PAYROLL + EXCEL/PDF EXPORT)
// ============================================================================

const REPORT_CATALOG: Array<{ code: LeaveReportCode; lo: string; en: string }> = [
  { code: 'INDIVIDUAL_LEAVE_BALANCE', lo: '1. ຍອດວັນພັກລາຍບຸກຄົນ', en: '1. Individual Leave Balance' },
  { code: 'DEPARTMENT_LEAVE_BALANCE', lo: '2. ຍອດວັນພັກຕາມ 5 ພະແນກ', en: '2. Department Leave Balance' },
  { code: 'OFFICE_LEAVE_BALANCE', lo: '3. ຍອດວັນພັກຕາມ 2 ຫ້ອງການ', en: '3. Office Leave Balance' },
  { code: 'MONTHLY_LEAVE_REPORT', lo: '4. ລາຍງານການລາພັກປະຈຳເດືອນ', en: '4. Monthly Leave Report' },
  { code: 'ANNUAL_LEAVE_REPORT', lo: '5. ລາຍງານການລາພັກປະຈຳປີ', en: '5. Annual Leave Report' },
  { code: 'LEAVE_TYPE_STATISTICS', lo: '6. ສະຖິຕິແຍກຕາມປະເພດ', en: '6. Leave Type Statistics' },
  { code: 'PENDING_APPROVALS', lo: '7. ລາຍງານຄຳຂໍລໍຖ້າອະນຸມັດ', en: '7. Pending Approvals' },
  { code: 'LEAVE_BALANCE_RECONCILIATION', lo: '8. ກວດສອບຍອດທຽບ Ledger', en: '8. Balance vs Ledger Reconciliation' },
  { code: 'PAYROLL_IMPACT', lo: '9. ຜົນກະທົບຕໍ່ເງິນເດືອນ (Payroll)', en: '9. Payroll Impact Report' },
  { code: 'LEGAL_ENTITLEMENT_COMPLIANCE', lo: '10. ຄວາມສອດຄ່ອງກົດໝາຍ 43/ສພຊ', en: '10. Lao Labour Law Compliance' },
  { code: 'AUDIT_TRAIL', lo: '11. ປະຫວັດກວດສອບ (Audit Trail)', en: '11. Leave Audit Trail' },
];

interface ReportsTabProps {
  lang: Language;
  year: number;
  conflicts: LeaveAttendanceConflictRecord[];
  payrollImpact: LeavePayrollImpactRow[];
  api: EnterpriseApi;
}

export function LeaveReportsTab({ lang, year, conflicts, payrollImpact, api }: ReportsTabProps) {
  const [selectedCode, setSelectedCode] = useState<LeaveReportCode>('INDIVIDUAL_LEAVE_BALANCE');
  const [report, setReport] = useState<LeaveReportResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .generateLeaveReportV42(selectedCode, year)
      .then((res) => { if (active) setReport(res); })
      .catch(() => { if (active) setReport(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, selectedCode, year]);

  const handleExportExcel = async () => {
    try {
      await api.downloadLeaveReportExcelV42(selectedCode, year);
      await alertSuccess('ດາວໂຫຼດໄຟລ໌ Excel/CSV ສຳເລັດ (Formula Injection Protected)', 'Report downloaded safely', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to export report', lang);
    }
  };

  return (
    <div className="space-y-6">
      {/* Report Selector Grid */}
      <SectionCard
        title={lang === 'lo' ? 'ສູນລາຍງານການລາພັກ 11 ປະເພດ & ສົ່ງອອກ Excel / ພິມ PDF' : '11 Leave Management & Compliance Reports'}
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ສົ່ງອອກ Excel (.xlsx)' : 'Export Excel'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white text-xs font-medium"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ພິມ / PDF ພາສາລາວ' : 'Print / PDF'}</span>
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          {REPORT_CATALOG.map((item) => (
            <button
              key={item.code}
              type="button"
              onClick={() => setSelectedCode(item.code)}
              className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                selectedCode === item.code
                  ? 'bg-[#12365B] text-white border-[#12365B] font-semibold'
                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {lang === 'lo' ? item.lo : item.en}
            </button>
          ))}
        </div>
      </SectionCard>

      {/* Active Report Preview */}
      <SectionCard
        title={report ? (lang === 'lo' ? report.titleLo : report.titleEn) : lang === 'lo' ? 'ກຳລັງໂຫຼດລາຍງານ...' : 'Loading Report...'}
        subtitle={report ? `${lang === 'lo' ? 'ສ້າງເມື່ອ' : 'Generated'}: ${report.generatedAt.slice(0, 19).replace('T', ' ')} · ${report.rows.length} ${lang === 'lo' ? 'ແຖວ' : 'rows'}` : undefined}
        noPadding
      >
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງປະມວນຜົນລາຍງານ...' : 'Generating report...'}</div>
        ) : !report || report.rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">{lang === 'lo' ? 'ບໍ່ມີຂໍ້ມູນໃນລາຍງານນີ້' : 'No data rows for this report.'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  {report.columns.map((c) => (
                    <th key={c.key} className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                      {lang === 'lo' ? c.labelLo : c.labelEn}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    {report.columns.map((c) => (
                      <td key={c.key} className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                        {String(row[c.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Payroll & ZKTeco Reconciliation Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard title={lang === 'lo' ? `ສະຫຼຸບຜົນກະທົບຕໍ່ Payroll (${payrollImpact.length} ຄົນ)` : `Payroll Impact Preview (${payrollImpact.length})`} noPadding>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-3 py-2 text-left">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                  <th className="px-3 py-2 text-right">{lang === 'lo' ? 'ປົກປ້ອງເງິນເດືອນ' : 'Protected'}</th>
                  <th className="px-3 py-2 text-right">{lang === 'lo' ? 'ບໍ່ຮັບເງິນ' : 'Unpaid'}</th>
                  <th className="px-3 py-2 text-right">{lang === 'lo' ? 'ຫັກເງິນ (LAK)' : 'Deduction'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {payrollImpact.slice(0, 8).map((p) => (
                  <tr key={p.employeeId}>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">{p.employeeCode} · {p.fullNameLo}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-600">{p.paidProtectedLeaveDays} d</td>
                    <td className="px-3 py-2 text-right font-mono text-amber-600">{p.unpaidLeaveDays} d</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">{p.estimatedUnpaidDeductionLak}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard title={lang === 'lo' ? `ຂໍ້ຂັດແຍ່ງ ZKTeco ກັບການລາພັກ (${conflicts.length})` : `ZKTeco Biometric vs Leave Conflicts (${conflicts.length})`}>
          {conflicts.length === 0 ? (
            <div className="py-6 text-center text-xs text-emerald-600 font-medium">
              {lang === 'lo' ? 'ບໍ່ພົບຂໍ້ຂັດແຍ່ງລະຫວ່າງບັນທຶກ ZKTeco ແລະ ໃບລາພັກ' : 'Zero biometric vs approved leave conflicts.'}
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              {conflicts.map((c) => (
                <div key={`${c.employeeId}-${c.workDate}`} className="p-2.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50/40 dark:bg-red-950/20 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{c.employeeCode} · {c.fullNameLo} ({c.workDate})</div>
                    <div className="text-slate-600 dark:text-slate-300">{lang === 'lo' ? c.messageLo : c.messageEn}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
