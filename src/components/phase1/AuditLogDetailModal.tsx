import { Copy, Check, KeyRound, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';
import { Language } from '../../phase0/blueprintData';
import { AuditLogRecord } from '../../phase1/types';
import {
  extractAuditChainMeta,
  formatVientianeTimestamp,
  isHighSensitivityAuditEvent,
} from '../../phase1/auditLogAnalytics';
import { StatusText } from '../ui/EnterprisePrimitives';

interface AuditLogDetailModalProps {
  lang: Language;
  log: AuditLogRecord;
  onClose: () => void;
}

export function AuditLogDetailModal({ lang, log, onClose }: AuditLogDetailModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const meta = extractAuditChainMeta(log);
  const highSensitivity = isHighSensitivityAuditEvent(log);

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(label);
      setTimeout(() => setCopiedId((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-detail-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                {log.module}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                {log.action}
              </span>
              {highSensitivity && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded px-1.5 py-0.5">
                  <ShieldAlert className="w-3 h-3" />
                  {lang === 'lo' ? 'ເຫດການສຳຄັນ' : 'High Sensitivity'}
                </span>
              )}
            </div>
            <h2
              id="audit-detail-modal-title"
              className="mt-1 text-base font-bold text-slate-900 dark:text-white"
            >
              {lang === 'lo' ? 'ລາຍລະອຽດບັນທຶກ Audit Log' : 'Immutable Audit Event Detail'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'lo' ? 'ປິດໜ້າຕ່າງລາຍລະອຽດ' : 'Close audit detail modal'}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-lg p-4">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {lang === 'lo' ? 'ລະຫັດເຫດການ (Event ID)' : 'Event ID'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                {log.id}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {lang === 'lo' ? 'ເວລາບັນທຶກ (Asia/Vientiane)' : 'Timestamp (Asia/Vientiane)'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums">
                {formatVientianeTimestamp(log.createdAt)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {lang === 'lo' ? 'ຜູ້ດຳເນີນການ (Actor)' : 'Actor Email'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-900 dark:text-slate-100">
                {log.actorEmail}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {lang === 'lo' ? 'ບົດບາດ / ສະຖານະ' : 'Role / Status'}
              </div>
              <div className="mt-0.5 flex items-center gap-2 font-mono text-xs">
                <span className="text-slate-800 dark:text-slate-200">{log.actorRole}</span>
                <span className="text-slate-400">·</span>
                <StatusText status={log.status} />
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {lang === 'lo' ? 'ປະເພດຂໍ້ມູນ (Entity Type)' : 'Entity Type'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-800 dark:text-slate-200">
                {log.entityType}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {lang === 'lo' ? 'ລະຫັດອ້າງອີງ (Entity ID)' : 'Entity ID'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-800 dark:text-slate-200 break-all">
                {log.entityId}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {lang === 'lo' ? 'ຄຳອະທິບາຍເຫດການ' : 'Event Summary'}
            </h3>
            <div className="border border-slate-200/80 dark:border-slate-800 rounded-lg p-3.5 space-y-1.5">
              <p className="text-sm text-slate-900 dark:text-white font-medium">{log.summaryLo}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{log.summaryEn}</p>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#2879C5]" />
              {lang === 'lo' ? 'ຫຼັກຖານ SHA-256 Hash Chain' : 'SHA-256 Hash Chain Evidence'}
            </h3>
            <div className="border border-slate-200/80 dark:border-slate-800 rounded-lg divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
              <div className="p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">Current Chain Hash</div>
                  <div className="font-mono text-slate-800 dark:text-slate-200 break-all mt-0.5">
                    {meta.chainHash ?? (lang === 'lo' ? 'ບັນທຶກກ່ອນເປີດ Hash Chain' : 'Legacy record (pre-chain)')}
                  </div>
                </div>
                {meta.chainHash && (
                  <button
                    type="button"
                    onClick={() => handleCopy('chain', meta.chainHash!)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {copiedId === 'chain' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'chain' ? (lang === 'lo' ? 'ຄັດລອກແລ້ວ' : 'Copied') : (lang === 'lo' ? 'ຄັດລອກ' : 'Copy')}</span>
                  </button>
                )}
              </div>
              <div className="p-3">
                <div className="text-[11px] text-slate-500">Previous Chain Hash</div>
                <div className="font-mono text-slate-700 dark:text-slate-300 break-all mt-0.5">
                  {meta.prevHash ?? '—'}
                </div>
              </div>
              {meta.correlationId && (
                <div className="p-3">
                  <div className="text-[11px] text-slate-500">Correlation ID</div>
                  <div className="font-mono text-slate-700 dark:text-slate-300 break-all mt-0.5">
                    {meta.correlationId}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {lang === 'lo' ? 'ຂໍ້ມູນປະກອບ (Redacted Metadata)' : 'Redacted Event Metadata'}
            </h3>
            {meta.extraFields.length === 0 ? (
              <div className="text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-3">
                {lang === 'lo' ? 'ບໍ່ມີຂໍ້ມູນ Metadata ເພີ່ມເຕີມ' : 'No additional metadata fields recorded for this event.'}
              </div>
            ) : (
              <div className="border border-slate-200/80 dark:border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {meta.extraFields.map((item) => (
                      <tr key={item.key}>
                        <td className="px-3 py-2 font-mono font-medium text-slate-600 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40 w-44 align-top">
                          {item.key}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200 break-all">
                          {item.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors"
          >
            {lang === 'lo' ? 'ປິດ' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
