import { useEffect, useMemo, useState } from 'react';
import { FileCheck2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { AuditChainVerificationResult, AuditLogRecord } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { StatusText } from '../ui/EnterprisePrimitives';

interface AuditLogsPageProps {
  lang: Language;
  api: EnterpriseApi;
}

export function AuditLogsPage({ lang, api }: AuditLogsPageProps) {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [verifying, setVerifying] = useState(false);
  const [chainResult, setChainResult] = useState<AuditChainVerificationResult | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .listAuditLogs()
      .then(setLogs)
      .catch(() => setLogs([]))
      .finally(() => setLoading(false));
  }, [api]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    setChainError(null);
    try {
      const res = await api.verifyAuditChain();
      setChainResult(res);
    } catch (err) {
      setChainError(err instanceof Error ? err.message : 'Unable to verify audit hash chain.');
    } finally {
      setVerifying(false);
    }
  };

  const modules = useMemo(() => {
    const set = new Set(logs.map((l) => l.module));
    return ['ALL', ...Array.from(set).sort()];
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (moduleFilter !== 'ALL' && l.module !== moduleFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.summaryLo.toLowerCase().includes(q) ||
        l.summaryEn.toLowerCase().includes(q)
      );
    });
  }, [logs, search, moduleFilter]);

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#12365B] dark:text-white flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-[#2879C5] dark:text-sky-400" />
              {lang === 'lo' ? 'ບັນທຶກການກວດສອບແບບແກ້ໄຂບໍ່ໄດ້ (Immutable Audit Logs)' : 'Immutable Audit Trail'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {lang === 'lo'
                ? 'ທຸກການສ້າງ, ແກ້ໄຂ, ຍ້າຍພະນັກງານ, ອະນຸມັດ ແລະ ລຶບ ຖືກບັນທຶກແບບ Append-Only ພ້ອມ SHA-256 Hash Chain.'
                : 'Append-only audit trail recording every organization, HR transfer, approval, IAM, and settings action with SHA-256 hash chaining.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {filtered.length} {lang === 'lo' ? 'ລາຍການ' : 'records'}
            </span>
            <button
              type="button"
              onClick={handleVerifyChain}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {verifying ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>{lang === 'lo' ? 'ກວດສອບ Hash Chain' : 'Verify Hash Chain'}</span>
            </button>
          </div>
        </div>

        {(chainResult || chainError) && (
          <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            {chainError ? (
              <span className="text-[#DC2626]">{chainError}</span>
            ) : (
              chainResult && (
                <>
                  <div className="flex items-center gap-2">
                    <StatusText status={chainResult.valid ? 'VERIFIED' : 'FAIL'} />
                    <span className="text-slate-700 dark:text-slate-300">
                      {chainResult.valid
                        ? lang === 'lo'
                          ? 'ຄວາມສົມບູນຂອງ Hash Chain ຜ່ານການກວດສອບ'
                          : 'Audit hash chain integrity verified with zero tampering.'
                        : lang === 'lo'
                          ? 'ພົບການປ່ຽນແປງໃນບັນທຶກກວດສອບ'
                          : 'Hash mismatch detected in audit log sequence.'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {lang === 'lo' ? 'ກວດແລ້ວ:' : 'Checked:'} {chainResult.checkedCount} ·{' '}
                    {lang === 'lo' ? 'ມີ Hash:' : 'Chained:'} {chainResult.chainedCount}
                  </span>
                </>
              )
            )}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'lo' ? 'ຄົ້ນຫາ action, ຜູ້ດຳເນີນການ ຫຼື ລາຍລະອຽດ...' : 'Search action, actor email, or summary...'}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <select
            aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມໂມດູນ' : 'Filter by module'}
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            {modules.map((m) => (
              <option key={m} value={m}>
                {m === 'ALL' ? (lang === 'lo' ? 'ທຸກໂມດູນ' : 'All Modules') : m}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {lang === 'lo' ? 'ບໍ່ພົບບັນທຶກການກວດສອບ' : 'No audit records found.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ເວລາ' : 'Timestamp'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ໂມດູນ / ການກະທຳ' : 'Module / Action'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຜູ້ດຳເນີນການ' : 'Actor'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລາຍລະອຽດ' : 'Summary'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                      <span className="font-semibold text-[#12365B] dark:text-sky-400">{log.module}</span>
                      <span className="text-slate-400"> · </span>
                      <span className="text-slate-700 dark:text-slate-300">{log.action}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-mono text-slate-800 dark:text-slate-200">{log.actorEmail}</div>
                      <div className="font-mono text-[11px] text-slate-500">{log.actorRole}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                      {lang === 'lo' ? log.summaryLo : log.summaryEn}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
