import { FormEvent, useMemo, useState } from 'react';
import { CheckCircle2, History, KeyRound, Play, Plus, RotateCcw, Trash2, X, XCircle } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { ROLE_DEFINITIONS, RoleCode } from '../../phase0/policyEngine';
import { WorkflowAction } from '../../phase0/workflowEngine';
import {
  ApprovalActionRecord,
  DepartmentRecord,
  OfficeRecord,
  WorkflowRequestRecord,
} from '../../phase1/types';
import { formatLakCurrency, WORKFLOW_APPROVER_ROLES_LIST } from '../../phase1/domainLogic';
import { EnterpriseApi } from '../../services/apiClient';
import {
  alertError,
  alertSuccess,
  confirmDelete,
  confirmWorkflowAction,
} from '../../services/alertService';

interface WorkflowsPageProps {
  lang: Language;
  workflows: WorkflowRequestRecord[];
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  mfaVerified?: boolean;
  onOpenMfa?: () => void;
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

type StatusFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'RETURNED_REJECTED';

export function WorkflowsPage({
  lang,
  workflows,
  offices,
  departments,
  mfaVerified = true,
  onOpenMfa,
  api,
  onRefresh,
}: WorkflowsPageProps) {
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [moduleCode, setModuleCode] = useState<WorkflowRequestRecord['moduleCode']>('PROCUREMENT_PR');
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [titleLo, setTitleLo] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [description, setDescription] = useState('');
  const [amountLak, setAmountLak] = useState('');
  const [approverRole, setApproverRole] = useState<RoleCode>('EXECUTIVE_MD');
  const [expandedWorkflowId, setExpandedWorkflowId] = useState<string | null>(null);
  const [timelineMap, setTimelineMap] = useState<Record<string, ApprovalActionRecord[]>>({});
  const [timelineLoadingId, setTimelineLoadingId] = useState<string | null>(null);

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const toggleTimeline = async (workflowId: string) => {
    if (expandedWorkflowId === workflowId) {
      setExpandedWorkflowId(null);
      return;
    }
    setExpandedWorkflowId(workflowId);
    setTimelineLoadingId(workflowId);
    try {
      const actions = await api.listWorkflowActions(workflowId);
      setTimelineMap((prev) => ({ ...prev, [workflowId]: actions }));
    } catch {
      setTimelineMap((prev) => ({ ...prev, [workflowId]: [] }));
    } finally {
      setTimelineLoadingId(null);
    }
  };

  const filtered = useMemo(() => {
    return workflows.filter((w) => {
      if (filter === 'PENDING') return w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW';
      if (filter === 'APPROVED') return w.status === 'APPROVED' || w.status === 'COMPLETED';
      if (filter === 'RETURNED_REJECTED') return w.status === 'RETURNED' || w.status === 'REJECTED' || w.status === 'CANCELLED';
      return true;
    });
  }, [workflows, filter]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createWorkflow({
        officeId: officeId || offices[0]?.id,
        departmentId: departmentId || departments[0]?.id,
        moduleCode,
        titleLo: titleLo.trim(),
        titleEn: titleEn.trim() || titleLo.trim(),
        description: description.trim(),
        amountLak: amountLak.trim() || null,
        currentApproverRole: approverRole,
      });
      setShowCreate(false);
      setTitleLo('');
      setTitleEn('');
      setDescription('');
      setAmountLak('');
      await onRefresh();
      await alertSuccess('ສົ່ງຄຳຂໍອະນຸມັດສຳເລັດ', 'Workflow request submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to submit request', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (wf: WorkflowRequestRecord, action: WorkflowAction) => {
    const config: Record<
      string,
      {
        titleLo: string;
        titleEn: string;
        textLo: string;
        textEn: string;
        confirmLo: string;
        confirmEn: string;
        color: string;
        requireReason: boolean;
      }
    > = {
      CLAIM_REVIEW: {
        titleLo: 'ຮັບເລື່ອງເຂົ້າກວດສອບ?',
        titleEn: 'Start Review?',
        textLo: `ປ່ຽນສະຖານະ ${wf.requestCode} ເປັນ UNDER_REVIEW`,
        textEn: `Move ${wf.requestCode} to UNDER_REVIEW status.`,
        confirmLo: 'ເລີ່ມກວດສອບ',
        confirmEn: 'Start Review',
        color: '#2563EB',
        requireReason: false,
      },
      APPROVE: {
        titleLo: 'ຢືນຢັນການອະນຸມັດ?',
        titleEn: 'Confirm Approval?',
        textLo: `ອະນຸມັດຄຳຂໍ ${wf.requestCode} (ລະບົບຈະກວດສອບກົດ SOD-01 ຫ້າມອະນຸມັດຕົນເອງ)`,
        textEn: `Approve ${wf.requestCode} (server enforces SOD-01 no self-approval).`,
        confirmLo: 'ອະນຸມັດ',
        confirmEn: 'Approve',
        color: '#059669',
        requireReason: false,
      },
      RETURN: {
        titleLo: 'ສົ່ງຄືນເພື່ອແກ້ໄຂ?',
        titleEn: 'Return for Revision?',
        textLo: `ກະລຸນາລະບຸເຫດຜົນການສົ່ງຄືນສຳລັບ ${wf.requestCode}`,
        textEn: `Provide a mandatory revision reason for ${wf.requestCode}.`,
        confirmLo: 'ສົ່ງຄືນ',
        confirmEn: 'Return',
        color: '#D97706',
        requireReason: true,
      },
      REJECT: {
        titleLo: 'ປະຕິເສດຄຳຂໍ?',
        titleEn: 'Reject Request?',
        textLo: `ກະລຸນາລະບຸເຫດຜົນການປະຕິເສດສຳລັບ ${wf.requestCode}`,
        textEn: `Provide a mandatory rejection reason for ${wf.requestCode}.`,
        confirmLo: 'ຢືນຢັນປະຕິເສດ',
        confirmEn: 'Reject',
        color: '#DC2626',
        requireReason: true,
      },
      COMPLETE: {
        titleLo: 'ປິດງານສຳເລັດ?',
        titleEn: 'Mark Completed?',
        textLo: `ປ່ຽນສະຖານະ ${wf.requestCode} ເປັນ COMPLETED`,
        textEn: `Mark ${wf.requestCode} as COMPLETED.`,
        confirmLo: 'ຢືນຢັນສຳເລັດ',
        confirmEn: 'Complete',
        color: '#059669',
        requireReason: false,
      },
    };

    const meta = config[action];
    if (!meta) return;

    await confirmWorkflowAction({
      lang,
      titleLo: meta.titleLo,
      titleEn: meta.titleEn,
      textLo: meta.textLo,
      textEn: meta.textEn,
      confirmLo: meta.confirmLo,
      confirmEn: meta.confirmEn,
      confirmColor: meta.color,
      requireReason: meta.requireReason,
      onConfirm: async (reason) => {
        await api.transitionWorkflow(wf.id, action, reason);
        await onRefresh();
        if (expandedWorkflowId === wf.id) {
          const actions = await api.listWorkflowActions(wf.id);
          setTimelineMap((prev) => ({ ...prev, [wf.id]: actions }));
        }
      },
    });
  };

  const handleDelete = async (wf: WorkflowRequestRecord) => {
    await confirmDelete(async () => {
      await api.deleteWorkflow(wf.id);
      await onRefresh();
    }, lang);
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo' ? 'ສູນອະນຸມັດກາງ (Workflow & SoD Engine)' : 'Central Approval Center'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {lang === 'lo'
                ? 'ບັງຄັບໃຊ້ກົດແຍກໜ້າທີ່ SOD-01 (ຫ້າມອະນຸມັດຄຳຂໍຕົນເອງ) ແລະ SOD-03 (ກວດສອບພາຍໃນອ່ານຢ່າງດຽວ) ພ້ອມ SweetAlert2.'
                : 'Enforces SOD-01 (no self-approval), SOD-03 (auditor read-only), mandatory rejection reasons, and audit logging.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setOfficeId(offices[0]?.id ?? '');
              setDepartmentId(departments[0]?.id ?? '');
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'lo' ? 'ສ້າງຄຳຂໍອະນຸມັດໃໝ່' : 'New Approval Request'}</span>
          </button>
        </div>

        {!mfaVerified && onOpenMfa && (
          <div className="mt-4 p-3.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'lo'
                  ? 'Session ຂອງທ່ານຍັງບໍ່ທັນໄດ້ຢືນຢັນ MFA (TOTP) — ລະບົບຈະບລັອກການອະນຸມັດ/ປະຕິເສດ ຈົນກວ່າຈະຢືນຢັນ MFA ຈິງ.'
                  : 'Your current session is not MFA-verified. Server blocks APPROVE/REJECT/COMPLETE actions until RFC 6238 TOTP MFA is verified.'}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenMfa}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap shrink-0"
            >
              {lang === 'lo' ? 'ຢືນຢັນ MFA ດຽວນີ້' : 'Verify MFA Now'}
            </button>
          </div>
        )}

        <div className="mt-5 inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(
            [
              { id: 'ALL', lo: 'ທັງໝົດ', en: 'All' },
              { id: 'PENDING', lo: 'ລໍຖ້າອະນຸມັດ', en: 'Pending' },
              { id: 'APPROVED', lo: 'ອະນຸມັດແລ້ວ', en: 'Approved' },
              { id: 'RETURNED_REJECTED', lo: 'ສົ່ງຄືນ/ປະຕິເສດ', en: 'Returned / Rejected' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'lo' ? tab.lo : tab.en}
            </button>
          ))}
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ບໍ່ມີຄຳຂໍໃນໝວດໝູ່ນີ້' : 'No workflow requests match this filter.'}
          </div>
        ) : (
          filtered.map((wf) => {
            const dept = deptMap.get(wf.departmentId);
            const office = officeMap.get(wf.officeId);
            const isExpanded = expandedWorkflowId === wf.id;
            const timeline = timelineMap[wf.id] ?? [];
            return (
              <article key={wf.id} className="p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                      <span className="font-semibold text-[#12365B] dark:text-sky-400">{wf.requestCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{wf.moduleCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{dept?.code ?? '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{office?.code ?? '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          wf.status === 'APPROVED' || wf.status === 'COMPLETED'
                            ? 'text-[#16A34A] font-semibold'
                            : wf.status === 'REJECTED' || wf.status === 'RETURNED'
                              ? 'text-[#DC2626] font-semibold'
                              : 'text-[#D97706] font-semibold'
                        }
                      >
                        {wf.status}
                      </span>
                    </div>
                    <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                      {lang === 'lo' ? wf.titleLo : wf.titleEn}
                    </h2>
                    {wf.description && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{wf.description}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {lang === 'lo' ? 'ຜູ້ຮ້ອງຂໍ:' : 'Requester:'}{' '}
                        <strong className="font-medium text-slate-800 dark:text-slate-200">{wf.requesterName}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {lang === 'lo' ? 'ມູນຄ່າ:' : 'Amount:'} {formatLakCurrency(wf.amountLak)}
                      </span>
                      {wf.lastActionReason && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 dark:text-amber-400">
                            {lang === 'lo' ? 'ໝາຍເຫດ:' : 'Reason:'} {wf.lastActionReason}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleTimeline(wf.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ປະຫວັດອະນຸມັດ' : 'Timeline'}</span>
                    </button>
                    {wf.status === 'SUBMITTED' && (
                      <button
                        type="button"
                        onClick={() => handleAction(wf, 'CLAIM_REVIEW')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2879C5]/40 dark:border-sky-800 text-[#12365B] dark:text-sky-400 hover:bg-[#2879C5]/8 dark:hover:bg-sky-950/40 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{lang === 'lo' ? 'ເລີ່ມກວດສອບ' : 'Review'}</span>
                      </button>
                    )}
                    {wf.status === 'UNDER_REVIEW' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAction(wf, 'APPROVE')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(wf, 'RETURN')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{lang === 'lo' ? 'ສົ່ງຄືນ' : 'Return'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(wf, 'REJECT')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-900 text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{lang === 'lo' ? 'ປະຕິເສດ' : 'Reject'}</span>
                        </button>
                      </>
                    )}
                    {wf.status === 'APPROVED' && (
                      <button
                        type="button"
                        onClick={() => handleAction(wf, 'COMPLETE')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{lang === 'lo' ? 'ປິດງານສຳເລັດ' : 'Complete'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(wf)}
                      aria-label={`Delete workflow ${wf.requestCode}`}
                      className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                      {lang === 'lo' ? 'ປະຫວັດຂັ້ນຕອນການອະນຸມັດ (Approval Action History)' : 'Approval Action History'}
                    </div>
                    {timelineLoadingId === wf.id ? (
                      <p className="text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</p>
                    ) : timeline.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {lang === 'lo'
                          ? 'ຍັງບໍ່ມີການປ່ຽນສະຖານະອະນຸມັດສຳລັບຄຳຂໍນີ້.'
                          : 'No approval transition actions recorded yet for this request.'}
                      </p>
                    ) : (
                      <ol className="space-y-2">
                        {timeline.map((act) => (
                          <li
                            key={act.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
                          >
                            <div className="flex flex-wrap items-center gap-2 font-mono">
                              <span className="font-semibold text-[#12365B] dark:text-sky-400">{act.action}</span>
                              <span className="text-slate-400">
                                {act.fromStatus} → {act.toStatus}
                              </span>
                              <span className="text-slate-600 dark:text-slate-300">{act.actorEmail}</span>
                              <span className="text-slate-400">({act.actorRole})</span>
                              {act.comment && (
                                <span className="font-sans text-slate-600 dark:text-slate-300">— {act.comment}</span>
                              )}
                            </div>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {new Date(act.createdAt).toLocaleString()}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>

      {/* Create Request Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ສ້າງຄຳຂໍອະນຸມັດໃໝ່' : 'New Approval Request'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ສົ່ງຄຳຂໍອະນຸມັດໃໝ່' : 'Submit New Approval Request'}
              </h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ປະເພດຄຳຂໍ *' : 'Module Type *'}
                </label>
                <select
                  value={moduleCode}
                  onChange={(e) => setModuleCode(e.target.value as WorkflowRequestRecord['moduleCode'])}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="PROCUREMENT_PR">PROCUREMENT_PR</option>
                  <option value="EXPENSE_CLAIM">EXPENSE_CLAIM</option>
                  <option value="HR_LEAVE">HR_LEAVE</option>
                  <option value="EMPLOYEE_TRANSFER">EMPLOYEE_TRANSFER</option>
                  <option value="FLY_ASH_DISPATCH">FLY_ASH_DISPATCH</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຜູ້ອະນຸມັດຕາມບົດບາດ *' : 'Approver Role *'}
                </label>
                <select
                  value={approverRole}
                  onChange={(e) => setApproverRole(e.target.value as RoleCode)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {ROLE_DEFINITIONS.filter((r) => WORKFLOW_APPROVER_ROLES_LIST.includes(r.code)).map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} — {lang === 'lo' ? r.nameLo : r.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກ *' : 'Department *'}
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {lang === 'lo' ? d.nameLo : d.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫ້ອງການ *' : 'Office *'}
                </label>
                <select
                  value={officeId}
                  onChange={(e) => setOfficeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫົວຂໍ້ຄຳຂໍ (ລາວ) *' : 'Title (Lao) *'}
                </label>
                <input
                  required
                  value={titleLo}
                  onChange={(e) => setTitleLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫົວຂໍ້ (ອັງກິດ)' : 'Title (English)'}
                </label>
                <input
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຈຳນວນເງິນ (LAK DECIMAL)' : 'Amount (LAK DECIMAL)'}
                </label>
                <input
                  value={amountLak}
                  onChange={(e) => setAmountLak(e.target.value)}
                  placeholder="e.g. 5000000"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລາຍລະອຽດເພີ່ມເຕີມ' : 'Description'}
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ສົ່ງຄຳຂໍອະນຸມັດ' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
