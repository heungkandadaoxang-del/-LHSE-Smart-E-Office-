import { useState } from 'react';
import { CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  WORKFLOW_STATUSES,
  WORKFLOW_TRANSITIONS,
  SWEETALERT_POLICIES,
  SWEETALERT_CONFIRM_DELETE_CONTRACT,
  WorkflowStatus,
  validateWorkflowTransition,
} from '../../phase0/workflowEngine';

interface WorkflowSectionProps {
  lang: Language;
}

export function WorkflowSection({ lang }: WorkflowSectionProps) {
  const [fromState, setFromState] = useState<WorkflowStatus>('UNDER_REVIEW');
  const [toState, setToState] = useState<WorkflowStatus>('REJECTED');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('req-2026-0001-reject');

  const result = validateWorkflowTransition({
    from: fromState,
    to: toState,
    reason,
    idempotencyKey,
  });

  const primaryStates = WORKFLOW_STATUSES.filter((s) => s.category === 'PRIMARY');
  const altStates = WORKFLOW_STATUSES.filter((s) => s.category === 'ALTERNATIVE');

  return (
    <div className="space-y-6">
      {/* Lifecycle Diagram + Interactive Validator */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {lang === 'lo'
              ? 'ລະບົບເວີກໂຟລກາງ ແລະ ນະໂຍບາຍ SweetAlert2'
              : 'Central Workflow Engine & SweetAlert2 Action Policy'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'lo'
              ? 'ທຸກການປ່ຽນສະຖານະຖືກກວດສອບຝັ່ງ Backend, ໃຊ້ Immutable Workflow Version, Idempotency Key ແລະ ບັງຄັບເຫດຜົນເມື່ອປະຕິເສດ/ສົ່ງຄືນ/ຍົກເລີກ'
              : 'Every state transition is backend-validated with immutable workflow versions, idempotency keys, and mandatory reasons on rejection, return, or cancellation.'}
          </p>
        </div>

        {/* Primary Flow Strip */}
        <div className="space-y-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ວົງຈອນຫຼັກ (Primary Lifecycle)' : 'Primary Lifecycle'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {primaryStates.map((s, idx) => (
              <div key={s.status} className="flex items-center gap-2">
                <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                  <div className="font-mono text-xs font-semibold text-[#123B78] dark:text-blue-400">
                    {s.status}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    {lang === 'lo' ? s.labelLo : s.labelEn}
                  </div>
                </div>
                {idx < primaryStates.length - 1 && (
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
            {lang === 'lo' ? 'ສະຖານະທາງເລືອກ / ຂໍ້ຍົກເວັ້ນ: ' : 'Alternative / Exception States: '}
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {altStates.map((s) => `${s.status} (${lang === 'lo' ? s.labelLo : s.labelEn})`).join(' · ')}
            </span>
          </div>
        </div>

        {/* Interactive Transition Validator */}
        <div className="pt-6 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            {lang === 'lo' ? 'ຕົວທົດສອບກົດເກນການປ່ຽນສະຖານະ (workflowEngine.ts)' : 'Interactive Transition Validator (workflowEngine.ts)'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <div>
              <label htmlFor="wf-from" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ສະຖານະປັດຈຸບັນ (From)' : 'Current State (From)'}
              </label>
              <select
                id="wf-from"
                value={fromState}
                onChange={(e) => setFromState(e.target.value as WorkflowStatus)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              >
                {WORKFLOW_STATUSES.map((s) => (
                  <option key={s.status} value={s.status}>
                    {s.status}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wf-to" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ສະຖານະເປົ້າໝາຍ (To)' : 'Target State (To)'}
              </label>
              <select
                id="wf-to"
                value={toState}
                onChange={(e) => setToState(e.target.value as WorkflowStatus)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              >
                {WORKFLOW_STATUSES.map((s) => (
                  <option key={s.status} value={s.status}>
                    {s.status}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wf-reason" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ເຫດຜົນ (Reject / Return / Cancel)' : 'Reason (Reject / Return / Cancel)'}
              </label>
              <input
                id="wf-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={lang === 'lo' ? 'ປ້ອນເຫດຜົນຢ່າງໜ້ອຍ 5 ຕົວອັກສອນ...' : 'Enter reason (min 5 chars)...'}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="wf-idem" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Idempotency-Key
              </label>
              <input
                id="wf-idem"
                type="text"
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
          </div>

          <div
            data-testid="workflow-result"
            className={`mt-4 p-4 rounded-lg border flex items-start gap-3 ${
              result.valid
                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
            }`}
          >
            {result.valid ? (
              <CheckCircle2 className="w-5 h-5 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-[#DC2626] dark:text-red-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold">
                <span className={result.valid ? 'text-[#059669] dark:text-emerald-400' : 'text-[#DC2626] dark:text-red-400'}>
                  {result.valid ? 'VALID TRANSITION' : result.errorCode}
                </span>
                {result.matchedRule && (
                  <span className="text-slate-500 dark:text-slate-400 ml-2">
                    · alertService.{result.matchedRule.sweetAlertHelper}()
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-900 dark:text-white mt-1">
                {lang === 'lo' ? result.messageLo : result.messageEn}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Allowed Transitions Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-6 pb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ຕາຕະລາງການປ່ຽນສະຖານະທີ່ອະນຸຍາດຝັ່ງ Backend' : 'Authorized Backend State Transition Matrix'}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">From → To</th>
                <th className="py-2.5 px-4 font-medium">Action</th>
                <th className="py-2.5 px-4 font-medium">{lang === 'lo' ? 'ບັງຄັບເຫດຜົນ' : 'Reason'}</th>
                <th className="py-2.5 px-4 font-medium">SweetAlert2 Helper</th>
                <th className="py-2.5 px-4 font-medium">{lang === 'lo' ? 'ສິດຜູ້ດຳເນີນການ' : 'Actor Rule'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {WORKFLOW_TRANSITIONS.map((t) => (
                <tr key={`${t.from}-${t.to}-${t.action}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4 font-mono text-slate-900 dark:text-white whitespace-nowrap">
                    {t.from} → {t.to}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#123B78] dark:text-blue-400 whitespace-nowrap">
                    {t.action}
                  </td>
                  <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                    {t.requiresReason ? (
                      <span className="font-semibold text-amber-700 dark:text-amber-400">REQUIRED</span>
                    ) : (
                      <span className="text-slate-400">Optional</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {t.sweetAlertHelper}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                    {lang === 'lo' ? t.actorRuleLo : t.actorRuleEn}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SweetAlert2 Policy Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            {lang === 'lo' ? 'ມາດຕະຖານ alertService (SweetAlert2) ໃນໄລຍະ 1+' : 'SweetAlert2 alertService Action Standard (Phase 1+)'}
          </h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {SWEETALERT_POLICIES.map((p) => (
              <div key={p.fn} className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <code className="text-xs font-mono font-semibold text-[#123B78] dark:text-blue-400">{p.fn}</code>
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  {lang === 'lo' ? p.purposeLo : p.purposeEn}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-5 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? 'ແບບຢ່າງມາດຕະຖານ confirmDelete (apps/web/src/services/alertService.ts)'
                : 'Canonical confirmDelete Pattern (apps/web/src/services/alertService.ts)'}
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              focusCancel: true · showLoaderOnConfirm · #DC2626
            </span>
          </div>
          <pre className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto leading-relaxed">
            {SWEETALERT_CONFIRM_DELETE_CONTRACT.codeSnippet}
          </pre>
        </div>
      </section>
    </div>
  );
}
