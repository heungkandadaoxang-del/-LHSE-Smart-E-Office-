import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FolderLock,
  History,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  DepartmentRecord,
  DocumentCategory,
  DocumentClassification,
  OfficeRecord,
  VaultDocumentAccessLogRecord,
  VaultDocumentRecord,
  VaultDocumentVersionRecord,
  VaultInfrastructureStatus,
} from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmAction, confirmDelete } from '../../services/alertService';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

interface DocumentVaultPageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

const CATEGORIES: DocumentCategory[] = ['POLICY', 'CONTRACT', 'FINANCE', 'HR', 'OPERATIONS', 'AUDIT'];
const CLASSIFICATIONS: DocumentClassification[] = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'];
const ACCEPTED_EXTENSIONS = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.txt,.csv';

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentVaultPage({
  lang,
  offices,
  departments,
  api,
  onRefresh,
}: DocumentVaultPageProps) {
  const [docs, setDocs] = useState<VaultDocumentRecord[]>([]);
  const [infraStatus, setInfraStatus] = useState<VaultInfrastructureStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [classificationFilter, setClassificationFilter] = useState<'ALL' | DocumentClassification>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  // Create / Binary Upload form
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [titleLo, setTitleLo] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('POLICY');
  const [classification, setClassification] = useState<DocumentClassification>('INTERNAL');
  const [retentionUntil, setRetentionUntil] = useState('');
  const [description, setDescription] = useState('');

  // Versions & Access Logs Inspector Modal
  const [inspectDoc, setInspectDoc] = useState<VaultDocumentRecord | null>(null);
  const [inspectTab, setInspectTab] = useState<'versions' | 'access'>('versions');
  const [versions, setVersions] = useState<VaultDocumentVersionRecord[]>([]);
  const [accessLogs, setAccessLogs] = useState<VaultDocumentAccessLogRecord[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [versionUploading, setVersionUploading] = useState(false);
  const [versionProgress, setVersionProgress] = useState(0);
  const versionInputRef = useRef<HTMLInputElement | null>(null);

  // Safe In-App Preview Modal (no window.open for iframe compatibility)
  const [previewDoc, setPreviewDoc] = useState<{
    doc: VaultDocumentRecord;
    url: string;
    expiresAt: string;
  } | null>(null);

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const [list, status] = await Promise.all([
        api.listVaultDocuments(),
        api.getVaultStatus().catch(() => null),
      ]);
      setDocs(list);
      setInfraStatus(status);
    } catch {
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const filtered = useMemo(() => {
    if (classificationFilter === 'ALL') return docs;
    return docs.filter((d) => d.classification === classificationFilter);
  }, [docs, classificationFilter]);

  const confidentialCount = docs.filter(
    (d) => d.classification === 'CONFIDENTIAL' || d.classification === 'RESTRICTED',
  ).length;
  const quarantinedCount = docs.filter(
    (d) => d.scanStatus && d.scanStatus !== 'CLEAN',
  ).length;

  const handleCopyHash = async (doc: VaultDocumentRecord) => {
    try {
      await navigator.clipboard.writeText(doc.sha256Checksum);
      setCopiedId(doc.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore if clipboard blocked
    }
  };

  const handleCreateUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      await alertError(
        lang === 'lo' ? 'ກະລຸນາເລືອກໄຟລ໌ເອກະສານຕົວຈິງເພື່ອອັບໂຫຼດ' : 'Please select a real document file to upload.',
        lang,
      );
      return;
    }
    setSubmitting(true);
    setUploadProgress(5);
    try {
      await api.uploadVaultDocument(
        {
          file: selectedFile,
          officeId: officeId || offices[0]?.id,
          departmentId: departmentId || departments[0]?.id,
          titleLo: titleLo.trim(),
          titleEn: titleEn.trim() || titleLo.trim(),
          category,
          classification,
          description: description.trim(),
          retentionUntil: retentionUntil.trim() || null,
        },
        (pct) => setUploadProgress(pct),
      );
      setShowCreate(false);
      setSelectedFile(null);
      setTitleLo('');
      setTitleEn('');
      setDescription('');
      setRetentionUntil('');
      setUploadProgress(0);
      await loadDocs();
      await onRefresh();
      await alertSuccess(
        'ອັບໂຫຼດ & ເຂົ້າລະຫັດເອກະສານສຳເລັດ (SHA-256 Verified)',
        'Binary file scanned, encrypted (AES-256-GCM), and stored with SHA-256 checksum',
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to upload secure document', lang);
    } finally {
      setSubmitting(false);
      setUploadProgress(0);
    }
  };

  const handleAuthorizedDownload = async (
    doc: VaultDocumentRecord,
    disposition: 'attachment' | 'inline',
    versionNumber?: number,
  ) => {
    try {
      const tokenRes = await api.requestVaultDownloadToken(doc.id, disposition, versionNumber);
      if (tokenRes.downloadUrl.startsWith('#demo-')) {
        await alertSuccess(
          `ສ້າງ Signed Token ສຳເລັດ (${disposition.toUpperCase()} · v${tokenRes.versionNumber})`,
          `Authorized short-lived download token issued for ${doc.fileName} (Demo Preview — switch to Live Google Sign-In for encrypted binary stream)`,
          lang,
        );
        return;
      }

      if (disposition === 'inline') {
        setPreviewDoc({ doc, url: tokenRes.downloadUrl, expiresAt: tokenRes.expiresAt });
        return;
      }

      // Trigger browser download without window.open
      const anchor = document.createElement('a');
      anchor.href = tokenRes.downloadUrl;
      anchor.download = doc.fileName;
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Download authorization failed', lang);
    }
  };

  const openInspector = async (doc: VaultDocumentRecord, tab: 'versions' | 'access' = 'versions') => {
    setInspectDoc(doc);
    setInspectTab(tab);
    setInspectLoading(true);
    try {
      const [vList, aList] = await Promise.all([
        api.listVaultDocumentVersions(doc.id),
        api.listVaultDocumentAccessLogs(doc.id),
      ]);
      setVersions(vList);
      setAccessLogs(aList);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load document history', lang);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleUploadNewVersion = async (file: File) => {
    if (!inspectDoc) return;
    setVersionUploading(true);
    setVersionProgress(10);
    try {
      const res = await api.uploadVaultDocumentVersion(inspectDoc.id, file, (pct) => setVersionProgress(pct));
      setInspectDoc(res.document);
      const [vList, aList] = await Promise.all([
        api.listVaultDocumentVersions(res.document.id),
        api.listVaultDocumentAccessLogs(res.document.id),
      ]);
      setVersions(vList);
      setAccessLogs(aList);
      await loadDocs();
      await onRefresh();
      await alertSuccess(
        `ອັບໂຫຼດເວີຊັນໃໝ່ v${res.version.versionNumber} ສຳເລັດ`,
        `Uploaded version v${res.version.versionNumber} with SHA-256 verification`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to upload new version', lang);
    } finally {
      setVersionUploading(false);
      setVersionProgress(0);
      if (versionInputRef.current) versionInputRef.current.value = '';
    }
  };

  const handleClassificationChange = async (doc: VaultDocumentRecord, nextClass: DocumentClassification) => {
    try {
      await api.updateVaultDocument(doc.id, { classification: nextClass });
      await loadDocs();
      await onRefresh();
      await alertSuccess('ປັບປຸງລະດັບຄວາມລັບສຳເລັດ', 'Document classification updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update classification', lang);
    }
  };

  const handleQuarantineToggle = async (doc: VaultDocumentRecord) => {
    const willQuarantine = doc.scanStatus !== 'QUARANTINED';
    const ok = await confirmAction({
      titleLo: willQuarantine ? `ກັກກັນເອກະສານ ${doc.docCode}?` : `ປ່ອຍເອກະສານ ${doc.docCode} ຈາກການກັກກັນ?`,
      titleEn: willQuarantine ? `Quarantine ${doc.docCode}?` : `Release ${doc.docCode} from quarantine?`,
      textLo: willQuarantine
        ? 'ເອກະສານທີ່ຖືກກັກກັນຈະບໍ່ສາມາດດາວໂຫຼດ ຫຼື ເປີດເບິ່ງໄດ້ຈົນກວ່າຈະປົດລັອກ.'
        : 'ເອກະສານຈະກັບມາດາວໂຫຼດໄດ້ຕາມສິດ ABAC.',
      textEn: willQuarantine
        ? 'Quarantined documents cannot be downloaded or previewed until released.'
        : 'Authorized users will be able to download this document again.',
      confirmLo: willQuarantine ? 'ກັກກັນທັນທີ' : 'ປ່ອຍອອກຈາກກັກກັນ',
      confirmEn: willQuarantine ? 'Quarantine' : 'Release',
      lang,
      destructive: willQuarantine,
    });
    if (!ok) return;

    try {
      await api.quarantineVaultDocument(
        doc.id,
        willQuarantine,
        willQuarantine ? 'Manual security quarantine pending review' : 'Cleared after security review',
      );
      await loadDocs();
      await onRefresh();
      await alertSuccess(
        willQuarantine ? 'ກັກກັນເອກະສານສຳເລັດ' : 'ປົດລັອກເອກະສານສຳເລັດ',
        willQuarantine ? 'Document quarantined' : 'Document released from quarantine',
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update quarantine status', lang);
    }
  };

  const handleArchiveToggle = async (doc: VaultDocumentRecord) => {
    const nextStatus = doc.status === 'ARCHIVED' ? 'ACTIVE' : 'ARCHIVED';
    try {
      await api.updateVaultDocument(doc.id, { status: nextStatus });
      await loadDocs();
      await onRefresh();
      await alertSuccess(
        nextStatus === 'ARCHIVED' ? 'ຈັດເກັບເຂົ້າຄັງຖາວອນ (ARCHIVED)' : 'ກູ້ຄືນສະຖານະ ACTIVE',
        `Document marked ${nextStatus}`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update archival status', lang);
    }
  };

  const handleDelete = async (doc: VaultDocumentRecord) => {
    await confirmDelete(async () => {
      await api.deleteVaultDocument(doc.id);
      await loadDocs();
      await onRefresh();
    }, lang);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 09 · ຄັງເອກະສານປອດໄພ (V3.1)' : 'GROUP 09 · SECURE DOCUMENT VAULT (V3.1)'}
        title={lang === 'lo' ? 'ຄັງເອກະສານປອດໄພອົງກອນ (Binary Upload · Versioning · Signed Download)' : 'Secure Enterprise Document Vault'}
        description={
          lang === 'lo'
            ? 'ອັບໂຫຼດໄຟລ໌ຕົວຈິງແບບ Multipart, ກວດ Magic Bytes & EICAR, ເຂົ້າລະຫັດ AES-256-GCM ຝັ່ງ Server, ຄຳນວນ SHA-256 ຈາກໄຟລ໌ຕົວຈິງ, ດາວໂຫຼດດ້ວຍ Signed Token 60 ວິນາທີ ແລະ ຕິດຕາມປະຫວັດເຂົ້າເຖິງ.'
            : 'Real multipart binary upload with magic-byte/EICAR inspection, server-side AES-256-GCM encryption, raw-byte SHA-256 checksums, 60-second session-bound signed downloads, versioning, and access history.'
        }
        actions={
          <button
            type="button"
            onClick={() => {
              setOfficeId(offices[0]?.id ?? '');
              setDepartmentId(departments[0]?.id ?? '');
              setSelectedFile(null);
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>{lang === 'lo' ? 'ອັບໂຫຼດເອກະສານຕົວຈິງ' : 'Upload Secure File'}</span>
          </button>
        }
      />

      {/* Honest V3.0 Live GCS & Malware Scanner Infrastructure Disclosure */}
      {infraStatus &&
        (infraStatus.gcsStatus !== 'CONNECTED' || infraStatus.malwareScannerStatus !== 'CONNECTED') && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5 text-amber-950 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {lang === 'lo'
                    ? 'ສະຖານະໂຄງສ້າງ Cloud Storage & Antivirus V3.1 (Live Probe)'
                    : 'V3.1 Document Vault Storage & Malware Scanner Status (Live Probe)'}
                </div>
                <p className="text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
                  {lang === 'lo'
                    ? 'ໄຟລ໌ທີ່ອັບໂຫຼດຈະຜ່ານວົງຈອນ UPLOADING -> QUARANTINED -> SCANNING -> CLEAN/INFECTED/SCAN_FAILED. ສະເພາະໄຟລ໌ທີ່ມີສະຖານະ CLEAN ເທົ່ານັ້ນຈຶ່ງຈະດາວໂຫຼດໄດ້. ໃນ Staging ຫາກຍັງບໍ່ໄດ້ Provision GCS/ClamAV ລະບົບຈະລາຍງານ BLOCKED ຢ່າງຊັດເຈນ.'
                    : 'Every upload follows UPLOADING -> QUARANTINED -> SCANNING -> CLEAN | INFECTED | SCAN_FAILED. Only CLEAN verified files can be downloaded. Unprovisioned GCS or ClamAV/AV endpoints are explicitly reported as BLOCKED.'}
                </p>
                {(infraStatus.gcsDetail || infraStatus.malwareScannerDetail) && (
                  <p className="font-mono text-[11px] text-amber-900/80 dark:text-amber-300/80">
                    {infraStatus.gcsDetail ? `GCS: ${infraStatus.gcsDetail}` : ''}{' '}
                    {infraStatus.malwareScannerDetail ? `· AV: ${infraStatus.malwareScannerDetail}` : ''}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 font-mono text-[11px]">
              <span className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                GCS: {infraStatus.gcsStatus}
              </span>
              <span className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                AV: {infraStatus.malwareScannerStatus}
              </span>
            </div>
          </div>
        )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ເອກະສານທັງໝົດ' : 'Total Vault Documents'}
          value={docs.length}
          icon={FolderLock}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ໄຟລ໌ເຂົ້າລະຫັດ AES-256' : 'Encrypted Binary Files'}
          value={docs.filter((d) => d.hasBinaryFile).length}
          subValue={`/ ${docs.length}`}
          icon={FileCheck2}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄວາມລັບ / ຈຳກັດສິດ' : 'Confidential & Restricted'}
          value={confidentialCount}
          icon={Lock}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຖືກກັກກັນ (Quarantined)' : 'Quarantined Files'}
          value={quarantinedCount}
          icon={ShieldCheck}
          tone={quarantinedCount > 0 ? 'danger' : 'accent'}
        />
      </div>

      <SectionCard
        title={lang === 'lo' ? 'ລາຍການເອກະສານໃນຄັງປອດໄພ' : 'Encrypted Document Vault & Version Registry'}
        action={
          <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['ALL', ...CLASSIFICATIONS] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setClassificationFilter(tier)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  classificationFilter === tier
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        }
        noPadding
      >
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ບໍ່ພົບເອກະສານໃນລະດັບຄວາມລັບນີ້' : 'No vault documents found for this classification.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ / ເວີຊັນ' : 'Code / Ver'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ເອກະສານ & ໄຟລ໌' : 'Document & File'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຄວາມລັບ & ສະຖານະ' : 'Classification & Scan'}</th>
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'SHA-256 Checksum' : 'SHA-256 Integrity'}</th>
                  <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ດາວໂຫຼດ & ຈັດການ' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filtered.map((doc) => {
                  const dept = deptMap.get(doc.departmentId);
                  const office = officeMap.get(doc.officeId);
                  const scanStatus = doc.scanStatus ?? 'QUARANTINED';
                  const isDownloadable = scanStatus === 'CLEAN';
                  const isQuarantined = scanStatus === 'QUARANTINED' || scanStatus === 'INFECTED' || scanStatus === 'SCAN_FAILED';
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                          {doc.docCode}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                          {doc.category} · v{doc.currentVersionNumber ?? doc.version}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top max-w-md">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {lang === 'lo' ? doc.titleLo : doc.titleEn}
                        </div>
                        <div className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                          {doc.fileName} ({formatFileSize(doc.fileSizeBytes)}) · {dept?.code ?? '—'} / {office?.code ?? '—'}
                        </div>
                        {doc.description && (
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{doc.description}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap space-y-1.5">
                        <select
                          aria-label={`Classification for ${doc.docCode}`}
                          value={doc.classification}
                          onChange={(e) =>
                            handleClassificationChange(doc, e.target.value as DocumentClassification)
                          }
                          className="px-2 py-1 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {CLASSIFICATIONS.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-2 text-[11px] font-mono">
                          <StatusText status={scanStatus} />
                          <span className="text-slate-400">
                            {doc.storageProvider === 'GCS_PRIVATE' ? 'GCS' : doc.hasBinaryFile ? 'AES-256' : 'META'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                          <span>{doc.sha256Checksum.slice(0, 14)}…</span>
                          <button
                            type="button"
                            onClick={() => handleCopyHash(doc)}
                            title={doc.sha256Checksum}
                            className="p-1 text-slate-400 hover:text-[#12365B] dark:hover:text-sky-400"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {copiedId === doc.id && (
                            <span className="text-[10px] text-[#16A34A] font-semibold">Copied</span>
                          )}
                        </div>
                        {doc.retentionUntil && (
                          <div className="mt-1 text-[11px] font-mono text-slate-400">
                            Retention: {doc.retentionUntil}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={!isDownloadable}
                            onClick={() => handleAuthorizedDownload(doc, 'inline')}
                            title={
                              isDownloadable
                                ? lang === 'lo'
                                  ? 'ເປີດເບິ່ງແບບປອດໄພ (Preview)'
                                  : 'Safe Preview'
                                : lang === 'lo'
                                  ? `ບລັອກການເປີດເບິ່ງ (ສະຖານະ: ${scanStatus} — ຕ້ອງຜ່ານການສະແກນ CLEAN ກ່ອນ)`
                                  : `Preview blocked (scan status: ${scanStatus} — CLEAN required)`
                            }
                            className="p-1.5 text-slate-500 hover:text-[#12365B] dark:hover:text-sky-400 disabled:opacity-35 rounded"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!isDownloadable}
                            onClick={() => handleAuthorizedDownload(doc, 'attachment')}
                            title={
                              isDownloadable
                                ? lang === 'lo'
                                  ? 'ດາວໂຫຼດດ້ວຍ Signed Token'
                                  : 'Authorized Download'
                                : lang === 'lo'
                                  ? `ບລັອກການດາວໂຫຼດ (ສະຖານະ: ${scanStatus} — ຕ້ອງຜ່ານການສະແກນ CLEAN ກ່ອນ)`
                                  : `Download blocked (scan status: ${scanStatus} — CLEAN required)`
                            }
                            className="p-1.5 text-slate-500 hover:text-[#16A34A] dark:hover:text-emerald-400 disabled:opacity-35 rounded"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openInspector(doc, 'versions')}
                            title={lang === 'lo' ? 'ເວີຊັນ & ປະຫວັດການເຂົ້າເຖິງ' : 'Versions & Access History'}
                            className="p-1.5 text-slate-500 hover:text-[#2879C5] dark:hover:text-sky-400 rounded"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuarantineToggle(doc)}
                            title={isQuarantined ? 'Release from quarantine' : 'Quarantine document'}
                            className={`p-1.5 rounded ${
                              isQuarantined
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-400 hover:text-amber-600'
                            }`}
                          >
                            <ShieldAlert className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveToggle(doc)}
                            title={doc.status === 'ARCHIVED' ? 'Restore from archive' : 'Archive document'}
                            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(doc)}
                            aria-label={`Delete document ${doc.docCode}`}
                            className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Upload Real Binary Document Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ອັບໂຫຼດເອກະສານຕົວຈິງ' : 'Upload Secure Document'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleCreateUpload}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ອັບໂຫຼດໄຟລ໌ເອກະສານຕົວຈິງເຂົ້າຄັງປອດໄພ' : 'Upload Real Binary File to Encrypted Vault'}
              </h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Real File Input */}
            <div className="p-4 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 space-y-2">
              <label htmlFor="vault-file-input" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                {lang === 'lo' ? 'ເລືອກໄຟລ໌ຕົວຈິງ (PDF, DOCX, XLSX, PNG, JPG, TXT, CSV · ສູງສຸດ 10 MB) *' : 'Select Binary File (PDF, DOCX, XLSX, PNG, JPG, TXT, CSV · Max 10 MB) *'}
              </label>
              <input
                id="vault-file-input"
                type="file"
                accept={ACCEPTED_EXTENSIONS}
                required
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  if (file && !titleLo) {
                    const base = file.name.replace(/\.[^.]+$/, '');
                    setTitleLo(base);
                    setTitleEn(base);
                  }
                }}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-[#12365B] file:text-white hover:file:bg-[#0D2744]"
              />
              {selectedFile && (
                <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                  Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)}) · {selectedFile.type || 'application/octet-stream'}
                </div>
              )}
              {uploadProgress > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    <span>{lang === 'lo' ? 'ກຳລັງອັບໂຫຼດ & ກວດ Magic Bytes / SHA-256...' : 'Uploading, inspecting & encrypting...'}</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full bg-[#2879C5] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ໝວດໝູ່ເອກະສານ *' : 'Category *'}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລະດັບຄວາມລັບ *' : 'Classification *'}
                </label>
                <select
                  value={classification}
                  onChange={(e) => setClassification(e.target.value as DocumentClassification)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {CLASSIFICATIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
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
                  {lang === 'lo' ? 'ຊື່ເອກະສານ (ລາວ) *' : 'Title (Lao) *'}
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
                  {lang === 'lo' ? 'ຊື່ເອກະສານ (ອັງກິດ)' : 'Title (English)'}
                </label>
                <input
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນໝົດອາຍຸເກັບຮັກສາ' : 'Retention Until (Optional)'}
                </label>
                <input
                  type="date"
                  value={retentionUntil}
                  onChange={(e) => setRetentionUntil(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຄຳອະທິບາຍເອກະສານ' : 'Description'}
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
                disabled={submitting || !selectedFile}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ອັບໂຫຼດ, ເຂົ້າລະຫັດ & ສ້າງ SHA-256' : 'Upload, Encrypt & Compute SHA-256'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Versions & Access Logs Modal */}
      {inspectDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ເວີຊັນ & ປະຫວັດການເຂົ້າເຖິງ' : 'Document Versions & Access History'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setInspectDoc(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="font-mono text-xs text-[#2879C5] dark:text-sky-400">{inspectDoc.docCode}</div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? inspectDoc.titleLo : inspectDoc.titleEn}
                </h2>
              </div>
              <button type="button" onClick={() => setInspectDoc(null)} aria-label="Close history modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setInspectTab('versions')}
                  className={`px-3 py-1 text-xs font-medium rounded-md ${
                    inspectTab === 'versions'
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'lo' ? `ເວີຊັນ (${versions.length})` : `Versions (${versions.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setInspectTab('access')}
                  className={`px-3 py-1 text-xs font-medium rounded-md ${
                    inspectTab === 'access'
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'lo' ? `ປະຫວັດເຂົ້າເຖິງ (${accessLogs.length})` : `Access History (${accessLogs.length})`}
                </button>
              </div>

              <div>
                <input
                  ref={versionInputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadNewVersion(f);
                  }}
                />
                <button
                  type="button"
                  disabled={versionUploading}
                  onClick={() => versionInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {versionUploading
                      ? `${lang === 'lo' ? 'ກຳລັງອັບໂຫຼດ' : 'Uploading'} ${versionProgress}%`
                      : lang === 'lo'
                        ? 'ອັບໂຫຼດເວີຊັນໃໝ່'
                        : 'Upload New Version'}
                  </span>
                </button>
              </div>
            </div>

            {inspectLoading ? (
              <div className="p-6 text-xs text-slate-500 text-center">Loading...</div>
            ) : inspectTab === 'versions' ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {versions.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">No version rows recorded yet.</div>
                ) : (
                  versions.map((v) => (
                    <div key={v.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          v{v.versionNumber} · {v.fileName} ({formatFileSize(v.fileSizeBytes)})
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 truncate">
                          SHA-256: {v.sha256Checksum}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                          <span>{v.detectedMimeType}</span>
                          <span>·</span>
                          <StatusText status={v.scanStatus} />
                          {v.scannerEngine && (
                            <>
                              <span>·</span>
                              <span className="font-mono">{v.scannerEngine}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{new Date(v.scannedAt ?? v.createdAt).toLocaleString()}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={v.scanStatus !== 'CLEAN'}
                        onClick={() => handleAuthorizedDownload(inspectDoc, 'attachment', v.versionNumber)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 shrink-0"
                      >
                        <Download className="w-3 h-3" />
                        <span>v{v.versionNumber}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {accessLogs.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">No access logs yet.</div>
                ) : (
                  accessLogs.map((log) => (
                    <div key={log.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {log.action} · v{log.versionNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {log.actorEmail} ({log.actorRole}) · IP {log.ipAddress}
                        </div>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Safe In-App Preview Modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Safe Document Preview"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[82vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="text-xs font-mono text-slate-700 dark:text-slate-300">
                {previewDoc.doc.docCode} · {previewDoc.doc.fileName} (Signed Token expires{' '}
                {new Date(previewDoc.expiresAt).toLocaleTimeString()})
              </div>
              <button type="button" onClick={() => setPreviewDoc(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 bg-slate-100 dark:bg-slate-950 flex items-center justify-center overflow-auto">
              {previewDoc.doc.mimeType.startsWith('image/') ? (
                <img src={previewDoc.url} alt={previewDoc.doc.fileName} className="max-w-full max-h-full object-contain" />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.doc.fileName}
                  sandbox=""
                  className="w-full h-full border-0"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
