import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Download,
  Eye,
  FileCheck2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { AuditChainVerificationResult, AuditLogRecord } from '../../phase1/types';
import { AuditCheckpointRecord } from '../../phase3/types';
import {
  buildAuditLogsCsv,
  computeAuditLogStats,
  extractAuditChainMeta,
  filterAuditLogs,
  formatVientianeTimestamp,
  isHighSensitivityAuditEvent,
} from '../../phase1/auditLogAnalytics';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import { AuditLogDetailModal } from './AuditLogDetailModal';

interface AuditLogsPageProps {
  lang: Language;
  api: EnterpriseApi;
}

type AuditSubTab = 'events' | 'checkpoints' | 'summary';

export function AuditLogsPage({ lang, api }: AuditLogsPageProps) {
  const [activeTab, setActiveTab] = useState<AuditSubTab>('events');
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [checkpoints, setCheckpoints] = useState<AuditCheckpointRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter state
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Hash chain verification state
  const [verifying, setVerifying] = useState(false);
  const [chainResult, setChainResult] = useState<AuditChainVerificationResult | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);

  // Checkpoint creation state
  const [backupRef, setBackupRef] = useState('');
  const [creatingCheckpoint, setCreatingCheckpoint] = useState(false);
  const [checkpointFeedback, setCheckpointFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Detail modal state
  const [selectedLog, setSelectedLog] = useState<AuditLogRecord | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const loadAuditData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [logsRes, cpRes] = await Promise.allSettled([
      api.listAuditLogs({ limit: 300 }),
      api.listAuditCheckpoints(),
    ]);

    if (logsRes.status === 'fulfilled') {
      setLogs(logsRes.value);
    } else {
      setLogs([]);
      setLoadError(
        logsRes.reason instanceof Error
          ? logsRes.reason.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດໂຫຼດບັນທຶກ Audit Log ໄດ້'
            : 'Unable to load audit logs.',
      );
    }

    if (cpRes.status === 'fulfilled') {
      setCheckpoints(cpRes.value);
    } else {
      setCheckpoints([]);
    }
    setLoading(false);
  }, [api, lang]);

  useEffect(() => {
    void loadAuditData();
  }, [loadAuditData]);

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

  const handleCreateCheckpoint = async (event: FormEvent) => {
    event.preventDefault();
    setCreatingCheckpoint(true);
    setCheckpointFeedback(null);
    try {
      const res = await api.createAuditCheckpoint(backupRef.trim());
      setBackupRef('');
      setChainResult(res.chainVerification);
      setCheckpointFeedback({
        type: 'success',
        message:
          lang === 'lo'
            ? `ສ້າງ Audit Checkpoint ສຳເລັດ (${res.checkpoint.chainedCount} ລາຍການ · HMAC ຢັ້ງຢືນແລ້ວ)`
            : `Signed audit checkpoint captured (${res.checkpoint.chainedCount} chained events · HMAC verified).`,
      });
      await loadAuditData();
    } catch (err) {
      setCheckpointFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດສ້າງ Audit Checkpoint ໄດ້'
              : 'Unable to create signed audit checkpoint.',
      });
    } finally {
      setCreatingCheckpoint(false);
    }
  };

  const modules = useMemo(() => {
    const set = new Set(logs.map((l) => l.module).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [logs]);

  const actions = useMemo(() => {
    const relevant = moduleFilter === 'ALL' ? logs : logs.filter((l) => l.module === moduleFilter);
    const set = new Set(relevant.map((l) => l.action).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [logs, moduleFilter]);

  const roles = useMemo(() => {
    const set = new Set(logs.map((l) => l.actorRole).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [logs]);

  const filtered = useMemo(
    () =>
      filterAuditLogs(logs, {
        search,
        module: moduleFilter,
        action: actionFilter,
        actorRole: roleFilter,
        dateFrom,
        dateTo,
      }),
    [logs, search, moduleFilter, actionFilter, roleFilter, dateFrom, dateTo],
  );

  const stats = useMemo(() => computeAuditLogStats(logs), [logs]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    moduleFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    roleFilter !== 'ALL' ||
    dateFrom.length > 0 ||
    dateTo.length > 0;

  const handleResetFilters = () => {
    setSearch('');
    setModuleFilter('ALL');
    setActionFilter('ALL');
    setRoleFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const handleExportCsv = () => {
    const csv = buildAuditLogsCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `lhse-audit-logs-${dateStamp}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setExportNotice(
      lang === 'lo'
        ? `ສົ່ງອອກ CSV ສຳເລັດ (${filtered.length} ລາຍການ · UTF-8)`
        : `Exported ${filtered.length} audit records to UTF-8 CSV.`,
    );
    setTimeout(() => setExportNotice(null), 3500);
  };

  const handleSelectModuleFromSummary = (moduleKey: string) => {
    setModuleFilter(moduleKey);
    setActionFilter('ALL');
    setActiveTab('events');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 10 · ກວດສອບພາຍໃນ ແລະ ຄວາມປອດໄພ' : 'GROUP 10 · INTERNAL AUDIT & GOVERNANCE'}
        title={lang === 'lo' ? 'ໂມດູນ Audit Log & SHA-256 Hash Chain' : 'Enterprise Audit Log & Hash Chain'}
        description={
          lang === 'lo'
            ? 'ບັນທຶກການກະທຳທຸກໂມດູນແບບແກ້ໄຂບໍ່ໄດ້ (Append-Only) ພ້ອມລະບົບກວດສອບຄວາມສົມບູນ SHA-256 Hash Chain, Signed Checkpoints ແລະ ການສົ່ງອອກ CSV ມາດຕະຖານກວດສອບ.'
            : 'Immutable append-only audit trail across all LHSE modules with SHA-256 hash-chain verification, HMAC-signed integrity checkpoints, and UTF-8 CSV audit export.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadAuditData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'lo' ? 'ໂຫຼດໃໝ່' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#2879C5]" />
              <span>{lang === 'lo' ? 'ສົ່ງອອກ CSV' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={handleVerifyChain}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {verifying ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>{lang === 'lo' ? 'ກວດສອບ Hash Chain' : 'Verify Hash Chain'}</span>
            </button>
          </>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label={lang === 'lo' ? 'ແຖບຍ່ອຍ Audit Log' : 'Audit Log Views'} className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'events'}
                onClick={() => setActiveTab('events')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'events'
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ບັນທຶກເຫດການ (Audit Events)' : 'Audit Events'}</span>
                <span className="font-mono text-[11px] opacity-80 tabular-nums">({filtered.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'checkpoints'}
                onClick={() => setActiveTab('checkpoints')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'checkpoints'
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ຈຸດຢັ້ງຢືນ Signed Checkpoints' : 'Signed Checkpoints'}</span>
                <span className="font-mono text-[11px] opacity-80 tabular-nums">({checkpoints.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'summary'}
                onClick={() => setActiveTab('summary')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'summary'
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ສະຫຼຸບຕາມໂມດູນ & ບົດບາດ' : 'Module & Role Summary'}</span>
              </button>
            </div>

            {exportNotice && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {exportNotice}
              </span>
            )}
          </div>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ບັນທຶກ Audit ທັງໝົດ' : 'Total Audit Events'}
          value={stats.totalEvents}
          subValue={lang === 'lo' ? 'ລາຍການ' : 'records'}
          caption={
            lang === 'lo'
              ? `ກວມເອົາ ${stats.uniqueModules} ໂມດູນໃນລະບົບ`
              : `Across ${stats.uniqueModules} active modules`
          }
          icon={Activity}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ເຫດການມື້ນີ້ (Asia/Vientiane)' : "Today's Events (Vientiane)"}
          value={stats.todayEvents}
          subValue={lang === 'lo' ? 'ລາຍການ' : 'today'}
          caption={lang === 'lo' ? 'ບັນທຶກອັດຕະໂນມັດແບບ Append-Only' : 'Automatic append-only capture'}
          icon={Clock}
          tone="accent"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຜູ້ດຳເນີນການ (Unique Actors)' : 'Unique Actors'}
          value={stats.uniqueActors}
          subValue={lang === 'lo' ? 'ບັນຊີ' : 'accounts'}
          caption={
            lang === 'lo'
              ? `ມີ ${stats.byRole.length} ບົດບາດ RBAC ທີ່ເຄື່ອນໄຫວ`
              : `${stats.byRole.length} active RBAC roles`
          }
          icon={Users}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ເຫດການສຳຄັນ & ຄວາມປອດໄພ' : 'High-Sensitivity Events'}
          value={stats.highSensitivityCount}
          subValue={
            chainResult
              ? chainResult.valid
                ? '· VERIFIED'
                : '· ALERT'
              : lang === 'lo'
                ? 'ລາຍການ'
                : 'events'
          }
          caption={
            lang === 'lo'
              ? `Signed Checkpoints: ${checkpoints.length} ຈຸດ`
              : `Signed Checkpoints: ${checkpoints.length}`
          }
          icon={ShieldAlert}
          tone={chainResult && !chainResult.valid ? 'danger' : 'warning'}
        />
      </div>

      {/* Hash Chain Integrity Verification Banner */}
      {(chainResult || chainError) && (
        <div
          className={`rounded-xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
            chainError || (chainResult && !chainResult.valid)
              ? 'bg-red-50/90 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300'
              : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          {chainError ? (
            <span className="font-medium">{chainError}</span>
          ) : (
            chainResult && (
              <>
                <div className="flex items-center gap-2.5">
                  <StatusText status={chainResult.valid ? 'VERIFIED' : 'FAIL'} />
                  <span className="font-medium">
                    {chainResult.valid
                      ? lang === 'lo'
                        ? 'ຄວາມສົມບູນຂອງ SHA-256 Hash Chain ຜ່ານການກວດສອບ 100% — ບໍ່ພົບການແກ້ໄຂຍ້ອນຫຼັງ'
                        : 'SHA-256 audit hash chain integrity verified — zero tampering detected.'
                      : lang === 'lo'
                        ? `ພົບຄວາມຜິດປົກກະຕິໃນ Hash Chain (${chainResult.brokenIds.length} ລາຍການ)`
                        : `Hash mismatch detected in ${chainResult.brokenIds.length} record(s).`}
                  </span>
                </div>
                <span className="font-mono tabular-nums opacity-85">
                  {lang === 'lo' ? 'ກວດແລ້ວ:' : 'Checked:'} {chainResult.checkedCount} ·{' '}
                  {lang === 'lo' ? 'ມີ Hash:' : 'Chained:'} {chainResult.chainedCount}
                </span>
              </>
            )
          )}
        </div>
      )}

      {loadError && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-5 py-3.5 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      {/* TAB 1: AUDIT EVENTS TABLE */}
      {activeTab === 'events' && (
        <SectionCard
          title={lang === 'lo' ? 'ລາຍການບັນທຶກ Audit Log' : 'Immutable Audit Event Ledger'}
          subtitle={
            lang === 'lo'
              ? `ສະແດງ ${filtered.length} ຈາກທັງໝົດ ${logs.length} ລາຍການ (ເວລາ Asia/Vientiane)`
              : `Showing ${filtered.length} of ${logs.length} records (Asia/Vientiane timezone)`
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ລ້າງຕົວກັ່ນຕອງ' : 'Reset Filters'}</span>
              </button>
            ) : undefined
          }
          noPadding
        >
          {/* Multi-faceted Filter Bar */}
          <div className="p-4 sm:p-5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="sm:col-span-2 relative">
              <label htmlFor="audit-search-input" className="sr-only">
                {lang === 'lo' ? 'ຄົ້ນຫາ Audit Log' : 'Search Audit Log'}
              </label>
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="audit-search-input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'lo'
                    ? 'ຄົ້ນຫາ action, ອີເມວ, entity ID, hash ຫຼື ລາຍລະອຽດ...'
                    : 'Search action, actor, entity ID, hash, or summary...'
                }
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມໂມດູນ' : 'Filter by module'}
              value={moduleFilter}
              onChange={(e) => {
                setModuleFilter(e.target.value);
                setActionFilter('ALL');
              }}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              {modules.map((m) => (
                <option key={m} value={m}>
                  {m === 'ALL' ? (lang === 'lo' ? 'ທຸກໂມດູນ' : 'All Modules') : m}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມການກະທຳ' : 'Filter by action'}
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a === 'ALL' ? (lang === 'lo' ? 'ທຸກ Action' : 'All Actions') : a}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມບົດບາດ' : 'Filter by actor role'}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r === 'ALL' ? (lang === 'lo' ? 'ທຸກບົດບາດ' : 'All Roles') : r}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                aria-label={lang === 'lo' ? 'ຈາກວັນທີ' : 'Date from'}
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
              />
              <input
                type="date"
                aria-label={lang === 'lo' ? 'ຫາວັນທີ' : 'Date to'}
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດບັນທຶກ Audit Log...' : 'Loading audit trail...'}</div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm text-slate-500">
                {lang === 'lo' ? 'ບໍ່ພົບບັນທຶກການກວດສອບຕາມເງື່ອນໄຂທີ່ກັ່ນຕອງ' : 'No audit records match the selected filters.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-xs font-medium text-[#2879C5] hover:underline"
                >
                  {lang === 'lo' ? 'ສະແດງທຸກລາຍການ' : 'Show all audit records'}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ເວລາ (VTE)' : 'Timestamp (VTE)'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ໂມດູນ / ການກະທຳ' : 'Module / Action'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ຜູ້ດຳເນີນການ' : 'Actor'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ລາຍລະອຽດ & ອ້າງອີງ' : 'Summary & Entity'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">Hash</th>
                    <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ກວດສອບ' : 'Inspect'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {filtered.map((log) => {
                    const meta = extractAuditChainMeta(log);
                    const highSens = isHighSensitivityAuditEvent(log);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap align-top">
                          {formatVientianeTimestamp(log.createdAt)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap align-top">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[#12365B] dark:text-sky-400">{log.module}</span>
                            {highSens && (
                              <span
                                title={lang === 'lo' ? 'ເຫດການສຳຄັນດ້ານຄວາມປອດໄພ/ອະນຸມັດ' : 'High-sensitivity governance event'}
                                className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                              />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{log.action}</div>
                        </td>
                        <td className="px-3 py-2.5 text-xs align-top whitespace-nowrap">
                          <div className="font-mono text-slate-800 dark:text-slate-200">{log.actorEmail}</div>
                          <div className="font-mono text-[11px] text-slate-500">{log.actorRole}</div>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-700 dark:text-slate-300 align-top max-w-xs">
                          <div className="leading-snug">{lang === 'lo' ? log.summaryLo : log.summaryEn}</div>
                          <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">
                            {log.entityType} · {log.entityId}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap align-top">
                          {meta.chainHash ? (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {meta.chainHash.slice(0, 8)}…
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap align-top">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            aria-label={`${lang === 'lo' ? 'ເບິ່ງລາຍລະອຽດ' : 'Inspect'} ${log.action} ${log.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-[#12365B] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{lang === 'lo' ? 'ລາຍລະອຽດ' : 'Details'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 2: SIGNED AUDIT INTEGRITY CHECKPOINTS */}
      {activeTab === 'checkpoints' && (
        <div className="space-y-6">
          <SectionCard
            title={lang === 'lo' ? 'ສ້າງຈຸດຢັ້ງຢືນ Audit Integrity Checkpoint ໃໝ່' : 'Capture New Signed Audit Checkpoint'}
            subtitle={
              lang === 'lo'
                ? 'ລົງລາຍເຊັນ HMAC-SHA256 ປິດທ້າຍ Hash Chain ປັດຈຸບັນ ເພື່ອຢັ້ງຢືນຄວາມຖືກຕ້ອງກັບການສຳຮອງຂໍ້ມູນ (Backup Verification)'
                : 'Sign the current SHA-256 chain head with an HMAC-SHA256 cryptographic checkpoint for tamper-evident audit attestation.'
            }
          >
            <form onSubmit={handleCreateCheckpoint} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="checkpoint-backup-ref"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {lang === 'lo'
                    ? 'ລະຫັດອ້າງອີງ Backup / ຮອບກວດສອບ (ທາງເລືອກ)'
                    : 'Backup Verification Reference / Audit Cycle (Optional)'}
                </label>
                <input
                  id="checkpoint-backup-ref"
                  type="text"
                  value={backupRef}
                  onChange={(e) => setBackupRef(e.target.value)}
                  placeholder={lang === 'lo' ? 'ຕົວຢ່າງ: BACKUP-2026-Q2-AUDIT-01' : 'e.g. BACKUP-2026-Q2-AUDIT-01'}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={creatingCheckpoint}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {creatingCheckpoint ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{lang === 'lo' ? 'ສ້າງ Audit Checkpoint ໃໝ່' : 'Capture Signed Checkpoint'}</span>
              </button>
            </form>

            {checkpointFeedback && (
              <div
                className={`mt-3 rounded-lg px-3.5 py-2.5 text-xs font-medium border ${
                  checkpointFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300'
                }`}
              >
                {checkpointFeedback.message}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={lang === 'lo' ? 'ປະຫວັດ Signed Checkpoints' : 'Signed Audit Checkpoints History'}
            subtitle={
              lang === 'lo'
                ? `${checkpoints.length} ຈຸດຢັ້ງຢືນທີ່ບັນທຶກໄວ້`
                : `${checkpoints.length} cryptographic checkpoints recorded`
            }
            noPadding
          >
            {checkpoints.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                {lang === 'lo'
                  ? 'ຍັງບໍ່ມີ Signed Audit Checkpoint — ກົດປຸ່ມດ້ານເທິງເພື່ອສ້າງຈຸດຢັ້ງຢືນທຳອິດ'
                  : 'No signed audit checkpoints recorded yet. Capture the first checkpoint above.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ເວລາບັນທຶກ' : 'Captured At'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຈຳນວນ Chained' : 'Chained Events'}</th>
                      <th className="px-4 py-3 text-left font-medium">Latest Chain Hash</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ອ້າງອີງ Backup' : 'Backup Ref'}</th>
                      <th className="px-4 py-3 text-left font-medium">Key Version</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະລາຍເຊັນ' : 'Signature'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {checkpoints.map((cp) => (
                      <tr key={cp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatVientianeTimestamp(cp.capturedAt)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                          {cp.chainedCount}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {cp.latestChainHash.slice(0, 18)}…
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {cp.backupVerificationRef || '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">
                          {cp.keyVersion}
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <StatusText status={cp.signatureValid === false ? 'FAIL' : cp.status || 'VERIFIED'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 3: MODULE & ROLE ACTIVITY SUMMARY */}
      {activeTab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SectionCard
            title={lang === 'lo' ? 'ການກະຈາຍເຫດການຕາມໂມດູນ' : 'Audit Activity by Module'}
            subtitle={lang === 'lo' ? 'ຄລິກໂມດູນເພື່ອກັ່ນຕອງເບິ່ງລາຍການເຫດການທັນທີ' : 'Click a module to filter the event ledger'}
          >
            {stats.byModule.length === 0 ? (
              <p className="text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນ' : 'No data available.'}</p>
            ) : (
              <div className="space-y-3">
                {stats.byModule.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectModuleFromSummary(item.key)}
                    className="w-full text-left group"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-mono font-semibold text-[#12365B] dark:text-sky-400 group-hover:underline">
                        {item.key}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {item.count} ({item.percentage}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2879C5] transition-all"
                        style={{ width: `${Math.max(item.percentage, 3)}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={lang === 'lo' ? 'ການກະຈາຍເຫດການຕາມບົດບາດ RBAC' : 'Audit Activity by RBAC Role'}
            subtitle={lang === 'lo' ? 'ຕິດຕາມສິດທິຜູ້ໃຊ້ງານທີ່ດຳເນີນການໃນລະບົບ' : 'Breakdown of recorded actions by actor role'}
          >
            {stats.byRole.length === 0 ? (
              <p className="text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນ' : 'No data available.'}</p>
            ) : (
              <div className="space-y-3">
                {stats.byRole.map((item) => (
                  <div key={item.key}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {item.key}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {item.count} ({item.percentage}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#12365B] dark:bg-sky-500 transition-all"
                        style={{ width: `${Math.max(item.percentage, 3)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* Detail Inspection Modal */}
      {selectedLog && (
        <AuditLogDetailModal
          lang={lang}
          log={selectedLog}
          onClose={() => setSelectedLog(null)}
        />
      )}
    </div>
  );
}
