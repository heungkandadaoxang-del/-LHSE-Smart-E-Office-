import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Database,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { AuditChainVerificationResult } from '../../phase1/types';
import {
  AuditCheckpointRecord,
  SecurityCheckState,
  SecurityStatusSnapshot,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

const PHASE3_STAGING_UAT_CHECKLIST: Array<{ id: string; labelLo: string; labelEn: string }> = [
  { id: 'UAT-P2-01', labelLo: 'ທົດສອບ Google OAuth Login & ແຍກ MFA ຂ້າມ Browser (Owner UAT)', labelEn: 'Human Google OAuth login & dual-browser session-bound MFA UAT' },
  { id: 'UAT-P3-01', labelLo: 'ກວດສິດ Field-Level: IT Admin (SUPER_ADMIN) ຖືກບລັອກຈາກເງິນເດືອນ & ຂໍ້ມູນສ່ວນຕົວ', labelEn: 'Verify IT Admin (SUPER_ADMIN) blocked from salary, payslips & private profiles' },
  { id: 'UAT-P3-02', labelLo: 'ທົດສອບ Import ຂໍ້ມູນ ZKTeco K50 (CSV / Local Agent) & ປ້ອງກັນຂໍ້ມູນຊ້ຳ', labelEn: 'Verify ZKTeco K50 batch/agent import, overnight shift math & dedup' },
  { id: 'UAT-P3-03', labelLo: 'ທົດສອບການລາພັກ (Overlap, ຍອດຄົງເຫຼືອ, ວັນພັກລາວ) & OT Reconciliation', labelEn: 'Verify Leave overlap/balance/holiday rules & OT attendance reconciliation' },
  { id: 'UAT-P3-04', labelLo: 'ທົດສອບ Payroll 7 ຂັ້ນຕອນ + SoD + Step-Up MFA + ບັນຊີຄູ່ GL Balance', labelEn: 'Verify 7-state Payroll SoD, Step-Up MFA & balanced Finance GL journal' },
  { id: 'UAT-P3-05', labelLo: 'ກວດສອບ 14 ລາຍງານ HRM & Payroll + Export CSV/Excel/PDF ຕາມສິດ', labelEn: 'Verify all 14 HRM/Payroll reports & authorized CSV/Excel/PDF exports' },
  { id: 'INFRA-P3-01', labelLo: 'Provision GCS Private Bucket, ClamAV/AV, Cloud KMS & DB Role ແຍກສິດ', labelEn: 'Provision live GCS bucket, ClamAV/AV engine, Cloud KMS & non-owner DB role' },
  { id: 'INFRA-P3-02', labelLo: 'ເຊື່ອມຕໍ່ເຄື່ອງສະແກນນິ້ວມື ZKTeco K50 ຕົວຈິງຜ່ານ Local LAN Sync Agent', labelEn: 'Connect physical ZKTeco K50 terminals via Local LAN Sync Agent' },
  { id: 'INFRA-P3-03', labelLo: 'ທົດສອບ Cloud SQL Backup & Restore + GCS Vault Object Recovery Drill', labelEn: 'Verify Cloud SQL backup/restore drill & GCS object recovery' },
];

interface SecurityVerificationPageProps {
  lang: Language;
  api: EnterpriseApi;
}

export function SecurityVerificationPage({ lang, api }: SecurityVerificationPageProps) {
  const [snapshot, setSnapshot] = useState<SecurityStatusSnapshot | null>(null);
  const [checkpoints, setCheckpoints] = useState<AuditCheckpointRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SecurityCheckState>('ALL');
  const [chainResult, setChainResult] = useState<AuditChainVerificationResult | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [chainError, setChainError] = useState<string | null>(null);

  const loadSecurityTelemetry = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, checkpointRes] = await Promise.all([
        api.getSecurityStatus(),
        api.listAuditCheckpoints().catch(() => []),
      ]);
      setSnapshot(statusRes);
      setCheckpoints(checkpointRes);
    } catch (err) {
      setChainError(err instanceof Error ? err.message : 'Unable to load V4.1 security status.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadSecurityTelemetry();
  }, [loadSecurityTelemetry]);

  const items = snapshot?.items ?? [];
  const verifiedOrImplementedCount = items.filter(
    (i) => i.status === 'VERIFIED' || i.status === 'CONNECTED' || i.status === 'IMPLEMENTED' || i.status === 'CONFIGURED',
  ).length;
  const partialCount = items.filter((i) => i.status === 'PARTIAL').length;
  const blockedCount = items.filter((i) => i.status === 'BLOCKED' || i.status === 'FAILED').length;

  const filteredItems = useMemo(() => {
    if (statusFilter === 'ALL') return items;
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter]);

  const handleVerifyAuditChain = async () => {
    setVerifyingChain(true);
    setChainError(null);
    try {
      const res = await api.verifyAuditChain();
      setChainResult(res);
    } catch (err) {
      setChainError(err instanceof Error ? err.message : 'Unable to verify audit hash chain.');
    } finally {
      setVerifyingChain(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    await confirmWorkflowAction({
      lang,
      titleLo: 'ສ້າງຈຸດກວດສອບ Audit Checkpoint ທີ່ລົງລາຍເຊັນ?',
      titleEn: 'Capture Signed Audit Integrity Checkpoint?',
      textLo: 'ລະບົບຈະກວດສອບ SHA-256 Hash Chain ທັງໝົດ ແລະ ລົງລາຍເຊັນ HMAC ດ້ວຍ AUDIT_CHECKPOINT_SIGNING_KEY.',
      textEn: 'Verifies the full SHA-256 audit hash chain and signs the latest root hash using AUDIT_CHECKPOINT_SIGNING_KEY.',
      confirmLo: 'ສ້າງ & ລົງລາຍເຊັນ Checkpoint',
      confirmEn: 'Capture & Sign Checkpoint',
      requireReason: true,
      onConfirm: async (backupRef) => {
        const res = await api.createAuditCheckpoint(backupRef ?? 'staging-manual-checkpoint');
        setChainResult(res.chainVerification);
        await loadSecurityTelemetry();
      },
    });
  };

  const handleRefresh = async () => {
    try {
      await loadSecurityTelemetry();
      await alertSuccess('ໂຫຼດສະຖານະຄວາມປອດໄພລ່າສຸດສຳເລັດ', 'Live security status refreshed', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Refresh failed', lang);
    }
  };

  const handleRevokeReleaseApproval = async (approvalId: string, phaseCode: string) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ຍົກເລີກການອະນຸມັດ Release (${phaseCode})?`,
      titleEn: `Revoke Release Approval (${phaseCode})?`,
      textLo: 'ຕ້ອງຢືນຢັນ Step-Up MFA ແລະ ລະບຸເຫດຜົນ. ການຍົກເລີກຈະປິດ Production Feature Gate ທັນທີ.',
      textEn: 'Requires Step-Up MFA and reason. Revocation immediately locks production feature gates.',
      confirmLo: 'ຍົກເລີກການອະນຸມັດ',
      confirmEn: 'Revoke Approval',
      confirmColor: '#DC2626',
      requireReason: true,
      onConfirm: async (reason) => {
        await api.revokeReleaseApproval(approvalId, reason ?? 'Release governance revocation');
        await loadSecurityTelemetry();
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={
          lang === 'lo'
            ? 'ກຸ່ມ 10 · ຄວາມປອດໄພ V4.1 Financial Integrity, Super Security & Phase 4 Final Staging UAT Gate'
            : 'GROUP 10 · V4.1 FINANCIAL INTEGRITY, SUPER SECURITY & PHASE 4 FINAL STAGING UAT GATE'
        }
        title={
          lang === 'lo'
            ? 'ສູນກວດສອບຄວາມປອດໄພ V4.1 (7-Domain Keys · Live Readiness · Phase 4 Gates · Release Approvals)'
            : 'V4.1 Release Security, Readiness Probes & Governance Center'
        }
        description={
          lang === 'lo'
            ? 'ລາຍງານຕາມຄວາມຈິງ 7 ສະຖານະ (CONFIGURED · CONNECTED · IMPLEMENTED · VERIFIED · PARTIAL · BLOCKED · FAILED). ບໍ່ມີການປອມສະຖານະ CONNECTED/VERIFIED ສຳລັບບໍລິການພາຍນອກທີ່ຍັງ BLOCKED.'
            : 'Honest 7-state live readiness telemetry. All unprovisioned external GCP/hardware dependencies and staging UAT gates are reported truthfully.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'lo' ? 'ກວດ Live Probe' : 'Refresh Live Probes'}</span>
            </button>
            <button
              type="button"
              onClick={handleVerifyAuditChain}
              disabled={verifyingChain}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white whitespace-nowrap disabled:opacity-60"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ກວດ Audit Hash Chain' : 'Verify Hash Chain'}</span>
            </button>
            <button
              type="button"
              onClick={handleCreateCheckpoint}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ບັນທຶກ Signed Checkpoint' : 'Sign Audit Checkpoint'}</span>
            </button>
          </div>
        }
      />

      {/* Top Readiness KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ກົນໄກລະດັບໂຄ້ດ/API ພ້ອມໃຊ້' : 'Implemented / Verified Controls'}
          value={verifiedOrImplementedCount}
          subValue={`/ ${items.length}`}
          caption={lang === 'lo' ? `V4.1 (${snapshot?.environment ?? 'staging'})` : `V4.1 (${snapshot?.environment ?? 'staging'})`}
          icon={CheckCircle2}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ບາງສ່ວນ / ລໍຖ້າ UAT (PARTIAL)' : 'Partial / Pending UAT'}
          value={partialCount}
          caption={
            lang === 'lo'
              ? `Phase 2: ${snapshot?.phase2OwnerUatStatus ?? 'PENDING'} · Phase 3: ${snapshot?.phase3StagingUatStatus ?? 'PENDING'}`
              : `Phase 2: ${snapshot?.phase2OwnerUatStatus ?? 'PENDING'} · Phase 3: ${snapshot?.phase3StagingUatStatus ?? 'PENDING'}`
          }
          icon={ShieldAlert}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ໂຄງສ້າງພາຍນອກຄ້າງ (BLOCKED)' : 'External Infra Blocked'}
          value={blockedCount}
          caption={lang === 'lo' ? 'GCS · AV · KMS · DB Role · Backup' : 'GCS · AV · KMS · DB Role · Backup'}
          icon={AlertTriangle}
          tone="danger"
        />
        <KpiCard
          label={lang === 'lo' ? 'ສະຖານະ Production Publish' : 'Production Publish Gate'}
          value={snapshot?.overallProductionReady ? 'READY' : 'STAGING ONLY'}
          caption={lang === 'lo' ? 'ຢຸດທີ່ Phase 4 Staging UAT Gate' : 'Stopped at Phase 4 Staging UAT Gate'}
          icon={ShieldCheck}
          tone="primary"
        />
      </div>

      {/* Live Audit Chain Verification Banner */}
      {(chainResult || chainError) && (
        <SectionCard
          title={lang === 'lo' ? 'ຜົນການກວດສອບ SHA-256 Audit Hash Chain' : 'Live Audit Hash Chain Verification'}
        >
          {chainError ? (
            <p className="text-sm text-[#DC2626]">{chainError}</p>
          ) : (
            chainResult && (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <StatusText status={chainResult.valid ? 'VERIFIED' : 'FAILED'} />
                  <span className="text-sm font-medium text-slate-900 dark:text-white">
                    {chainResult.valid
                      ? lang === 'lo'
                        ? 'SHA-256 Hash Chain ຄົບຖ້ວນ ບໍ່ພົບການປອມແປງ'
                        : 'SHA-256 Hash Chain intact with zero broken links.'
                      : lang === 'lo'
                        ? 'ພົບລາຍການທີ່ Hash ບໍ່ຕົງກັນ'
                        : 'Hash mismatch detected in audit chain.'}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  Checked: {chainResult.checkedCount} · Hash-Chained: {chainResult.chainedCount} · Broken: {chainResult.brokenIds.length}
                </p>
              </div>
            )
          )}
        </SectionCard>
      )}

      {/* Live Infrastructure & Security Probe Table */}
      <SectionCard
        title={lang === 'lo' ? 'ຕາຕະລາງ Live Security & Infrastructure Probes (V4.1)' : 'Live V4.1 Security & Infrastructure Readiness Probes'}
        subtitle={
          snapshot
            ? `${lang === 'lo' ? 'ກວດສອບລ່າສຸດ:' : 'Last probed:'} ${new Date(snapshot.checkedAt).toLocaleString()}`
            : undefined
        }
        action={
          <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['ALL', 'IMPLEMENTED', 'VERIFIED', 'CONNECTED', 'PARTIAL', 'BLOCKED', 'FAILED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        }
        noPadding
      >
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງກວດສອບ Live Probes...' : 'Running live security probes...'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ / ໝວດ' : 'ID / Category'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ການຄວບຄຸມ' : 'Control / Integration'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລາຍລະອຽດ Live Probe' : 'Live Probe Detail'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3.5 whitespace-nowrap align-top">
                      <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{item.id}</div>
                      <div className="font-mono text-[11px] text-slate-500">{item.category}</div>
                    </td>
                    <td className="px-4 py-3.5 align-top font-medium text-slate-900 dark:text-white">
                      {lang === 'lo' ? item.titleLo : item.titleEn}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap align-top">
                      <StatusText status={item.status} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top max-w-lg">
                      {item.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Two-column: 7-Domain Crypto Key Matrix & PostgreSQL Audit DB Role + Transport Security */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title={lang === 'lo' ? 'ການແຍກກະແຈ 7 ໂດເມນ (V4.1 Cryptographic Key Separation)' : '7-Domain Cryptographic Key Separation (V4.1)'}
          subtitle={lang === 'lo' ? 'ແຍກ HR Private & ZKTeco Agent ພ້ອມຮອງຮັບ Key Rotation (*_PREVIOUS) ແລະ Fail-Closed' : 'Dedicated MFA, HR Private, ZKTeco Agent, Vault, Download, Session & Audit domains'}
        >
          <div className="space-y-2.5">
            {(snapshot?.cryptoDomains ?? []).map((dom) => (
              <div
                key={dom.domain}
                className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <KeyRound className="w-4 h-4 text-[#2879C5] dark:text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {dom.envVar}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      domain: {dom.domain} · rotation key: {dom.rotationKeyConfigured ? 'CONFIGURED' : 'NONE'}
                    </div>
                  </div>
                </div>
                <StatusText status={dom.status} />
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title={lang === 'lo' ? 'ການແຍກສິດຖານຂໍ້ມູນ Audit Log (PostgreSQL Non-Owner Role)' : 'PostgreSQL Audit DB Role Separation Inspector'}
          subtitle={lang === 'lo' ? 'ກວດສິດ UPDATE/DELETE ໃນ audit_logs ຕົວຈິງຈາກ Cloud SQL' : 'Live PostgreSQL privilege inspection on audit_logs'}
        >
          {snapshot?.auditDbRole ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#12365B] dark:text-sky-400" />
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {lang === 'lo' ? 'ສະຖານະ Immutability ລະດັບ DB Role' : 'True DB-Enforced Immutability'}
                  </span>
                </div>
                <StatusText status={snapshot.auditDbRole.status} />
              </div>

              <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px]">
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Runtime DB Role</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{snapshot.auditDbRole.runtimeRole}</div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">audit_logs Owner</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{snapshot.auditDbRole.auditTableOwner}</div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">canUpdate / canDelete / canTruncate</div>
                  <div className={snapshot.auditDbRole.canUpdateAuditLogs || snapshot.auditDbRole.canDeleteAuditLogs || snapshot.auditDbRole.canTruncateAuditLogs ? 'font-semibold text-[#DC2626]' : 'font-semibold text-[#16A34A]'}>
                    {String(snapshot.auditDbRole.canUpdateAuditLogs)} / {String(snapshot.auditDbRole.canDeleteAuditLogs)} / {String(Boolean(snapshot.auditDbRole.canTruncateAuditLogs))}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Inherited Roles / Superuser</div>
                  <div className={snapshot.auditDbRole.runtimeIsSuperuser || (snapshot.auditDbRole.inheritedRoles?.length ?? 0) > 0 ? 'font-semibold text-amber-600 dark:text-amber-400' : 'font-semibold text-[#16A34A]'}>
                    {snapshot.auditDbRole.inheritedRoles && snapshot.auditDbRole.inheritedRoles.length > 0
                      ? snapshot.auditDbRole.inheritedRoles.join(', ')
                      : snapshot.auditDbRole.runtimeIsSuperuser
                        ? 'SUPERUSER'
                        : 'NONE'}
                  </div>
                </div>
              </div>

              {snapshot.databaseTransport && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 font-mono text-[11px]">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-slate-500">PostgreSQL Transport Security (V4.1)</span>
                    <StatusText status={snapshot.databaseTransport.status} />
                  </div>
                  <div className="text-slate-800 dark:text-slate-200">
                    mode: <strong>{snapshot.databaseTransport.mode}</strong> · TLS:{' '}
                    <strong>{String(snapshot.databaseTransport.tlsEnabled)}</strong> · rejectUnauthorized:{' '}
                    <strong>{String(snapshot.databaseTransport.rejectUnauthorized)}</strong>
                  </div>
                </div>
              )}

              {snapshot.databaseConnectivity && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 font-mono text-[11px]">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-slate-500">Live PostgreSQL Readiness Probe (SELECT 1)</span>
                    <StatusText status={snapshot.databaseConnectivity.connected ? 'CONNECTED' : 'FAILED'} />
                  </div>
                  <div className="text-slate-800 dark:text-slate-200">
                    latency: <strong>{snapshot.databaseConnectivity.latencyMs}ms</strong> · {snapshot.databaseConnectivity.detail}
                  </div>
                </div>
              )}

              {snapshot.featureGates && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 font-mono text-[11px]">
                  <div className="text-slate-500 mb-1">Server-Side Phase 3 & Phase 4 Feature Gates ({snapshot.featureGates.appEnv})</div>
                  <div className="flex flex-wrap gap-2.5 text-slate-800 dark:text-slate-200">
                    <span>HRM: <strong>{snapshot.featureGates.gates.hrm.status}</strong></span>
                    <span>PAYROLL: <strong>{snapshot.featureGates.gates.payroll.status}</strong></span>
                    <span>ACCOUNTING: <strong>{snapshot.featureGates.gates.accounting?.status ?? '—'}</strong></span>
                    <span>FINANCE: <strong>{snapshot.featureGates.gates.finance?.status ?? '—'}</strong></span>
                    <span>BUDGET: <strong>{snapshot.featureGates.gates.budget?.status ?? '—'}</strong></span>
                    <span>CRM: <strong>{snapshot.featureGates.gates.crm?.status ?? '—'}</strong></span>
                    <span>PROCUREMENT: <strong>{snapshot.featureGates.gates.procurement?.status ?? '—'}</strong></span>
                    <span>INVENTORY: <strong>{snapshot.featureGates.gates.inventory?.status ?? '—'}</strong></span>
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {snapshot.auditDbRole.trueDbImmutabilityEnforced
                  ? lang === 'lo'
                    ? 'ແຍກ Runtime Role ທີ່ບໍ່ແມ່ນເຈົ້າຂອງຕາຕະລາງ ແລະ ຖອນສິດ UPDATE/DELETE/TRUNCATE ພ້ອມ Trigger ແລ້ວ.'
                    : 'Non-owner runtime role with revoked UPDATE/DELETE/TRUNCATE and immutable triggers verified.'
                  : lang === 'lo'
                    ? 'ຍັງເຊື່ອມຕໍ່ດ້ວຍ Table Owner ຫຼື Role ທີ່ສືບທອດສິດເຈົ້າຂອງ. ກະລຸນາໃຫ້ DBA ຣັນ migrations/0003_audit_roles_provision.sql ໃນ Cloud SQL ດ້ວຍ IAM ຫຼື Secret Manager password.'
                    : 'Currently running as table owner or privileged role. Run migrations/0003_audit_roles_provision.sql as Cloud SQL DBA (using IAM or Secret Manager password) and switch DATABASE_URL to lhse_app_runtime.'}
              </p>
            </div>
          ) : (
            <div className="text-xs text-slate-500">No DB inspection data available.</div>
          )}
        </SectionCard>
      </div>

      {/* Versioned DB Release Approvals & Revocation (V4.1) */}
      <SectionCard
        title={lang === 'lo' ? 'ບັນທຶກການອະນຸມັດ Release ໃນຖານຂໍ້ມູນ (DB-Backed Release Approvals)' : 'DB-Backed Release Approvals & Revocation (V4.1)'}
        subtitle={
          lang === 'lo'
            ? 'ໃນ Production, Feature Gate ຈະບັງຄັບຕ້ອງມີການອະນຸມັດທີ່ຍັງ ACTIVE ໃນຕາຕະລາງ release_approvals.'
            : 'Production feature gates fail closed unless active, non-revoked release_approvals exist in PostgreSQL.'
        }
        noPadding
      >
        {(snapshot?.releaseApprovals ?? []).length === 0 ? (
          <div className="p-6 text-xs text-slate-500 text-center">
            {lang === 'lo' ? 'ຍັງບໍ່ມີບັນທຶກ Release Approval ໃນຖານຂໍ້ມູນ (Production Locked).' : 'No database release approvals recorded yet (Production Locked).'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5 text-left font-medium">Phase</th>
                  <th className="px-4 py-2.5 text-left font-medium">Version / Env</th>
                  <th className="px-4 py-2.5 text-left font-medium">Approved By</th>
                  <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                {(snapshot?.releaseApprovals ?? []).map((ra) => (
                  <tr key={ra.id}>
                    <td className="px-4 py-2.5 font-semibold text-[#12365B] dark:text-sky-400">{ra.phaseCode}</td>
                    <td className="px-4 py-2.5">{ra.appVersion} ({ra.environment})</td>
                    <td className="px-4 py-2.5 font-sans">{ra.approvedByEmail}</td>
                    <td className="px-4 py-2.5"><StatusText status={ra.status} /></td>
                    <td className="px-4 py-2.5 text-right">
                      {ra.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => handleRevokeReleaseApproval(ra.id, ra.phaseCode)}
                          className="px-2 py-1 rounded bg-[#DC2626] text-white font-sans hover:bg-red-700"
                        >
                          {lang === 'lo' ? 'ຍົກເລີກ' : 'Revoke'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Signed Audit Integrity Checkpoints */}
      <SectionCard
        title={lang === 'lo' ? 'ຈຸດກວດສອບ Audit Integrity Checkpoints ທີ່ລົງລາຍເຊັນ HMAC' : 'Signed Audit Integrity Checkpoints'}
        subtitle={lang === 'lo' ? 'ບັນທຶກ Root Hash ຂອງ Audit Chain ພ້ອມລາຍເຊັນ ແລະ ຫຼັກຖານ Backup Verification' : 'Cryptographically signed audit hash-chain root snapshots for tamper detection & backup audits'}
        noPadding
      >
        {checkpoints.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 text-center">
            {lang === 'lo' ? 'ຍັງບໍ່ມີ Checkpoint ທີ່ບັນທຶກ — ກົດປຸ່ມ "ບັນທຶກ Signed Checkpoint" ດ້ານເທິງ.' : 'No checkpoints captured yet. Click "Sign Audit Checkpoint" above.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5 text-left font-medium">Captured At</th>
                  <th className="px-4 py-2.5 text-left font-medium">Chained Entries</th>
                  <th className="px-4 py-2.5 text-left font-medium">Latest Chain Hash</th>
                  <th className="px-4 py-2.5 text-left font-medium">Backup Ref</th>
                  <th className="px-4 py-2.5 text-left font-medium">Signature</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                {checkpoints.map((cp) => (
                  <tr key={cp.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{new Date(cp.capturedAt).toLocaleString()}</td>
                    <td className="px-4 py-2.5 tabular-nums">{cp.chainedCount}</td>
                    <td className="px-4 py-2.5">{cp.latestChainHash.slice(0, 18)}…</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{cp.backupVerificationRef || '—'}</td>
                    <td className="px-4 py-2.5">
                      <StatusText status={cp.signatureValid === false ? 'FAILED' : 'VERIFIED'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Phase 2 & Phase 3 Staging UAT Gate Checklist */}
      <SectionCard
        title={lang === 'lo' ? 'ລາຍການກວດສອບ Staging UAT Gate (Phase 2 & Phase 3 — PENDING)' : 'Owner Staging UAT & Infrastructure Sign-Off Checklist (PENDING)'}
        subtitle={
          lang === 'lo'
            ? 'ຂັ້ນຕອນເຫຼົ່ານີ້ຕ້ອງໄດ້ຮັບການຢືນຢັນຕົວຈິງກ່ອນເຂົ້າສູ່ Production ຫຼື Phase 4.'
            : 'Requires live owner verification and GCP/ZKTeco provisioning before production publish or Phase 4.'
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {PHASE3_STAGING_UAT_CHECKLIST.map((step) => (
            <div
              key={step.id}
              className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <ClipboardCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-white">
                    {lang === 'lo' ? step.labelLo : step.labelEn}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{step.id}</div>
                </div>
              </div>
              <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                [ ] PENDING
              </span>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
