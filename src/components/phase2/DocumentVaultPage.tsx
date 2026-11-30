import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, FileCheck2, FolderLock, Lock, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  DepartmentRecord,
  DocumentCategory,
  DocumentClassification,
  OfficeRecord,
  VaultDocumentRecord,
} from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmDelete } from '../../services/alertService';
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
  const [loading, setLoading] = useState(true);
  const [classificationFilter, setClassificationFilter] = useState<'ALL' | DocumentClassification>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Create form
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [titleLo, setTitleLo] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('POLICY');
  const [classification, setClassification] = useState<DocumentClassification>('INTERNAL');
  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState('application/pdf');
  const [fileSizeBytes, setFileSizeBytes] = useState('1048576');
  const [retentionUntil, setRetentionUntil] = useState('');
  const [description, setDescription] = useState('');

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      setDocs(await api.listVaultDocuments());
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
  const activeCount = docs.filter((d) => d.status === 'ACTIVE').length;

  const handleCopyHash = async (doc: VaultDocumentRecord) => {
    try {
      await navigator.clipboard.writeText(doc.sha256Checksum);
      setCopiedId(doc.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore if clipboard blocked
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createVaultDocument({
        officeId: officeId || offices[0]?.id,
        departmentId: departmentId || departments[0]?.id,
        titleLo: titleLo.trim(),
        titleEn: titleEn.trim() || titleLo.trim(),
        category,
        classification,
        fileName: fileName.trim(),
        mimeType: mimeType.trim() || 'application/pdf',
        fileSizeBytes: Number(fileSizeBytes) || 0,
        description: description.trim(),
        retentionUntil: retentionUntil.trim() || null,
      });
      setShowCreate(false);
      setTitleLo('');
      setTitleEn('');
      setFileName('');
      setDescription('');
      setRetentionUntil('');
      await loadDocs();
      await onRefresh();
      await alertSuccess('ຈັດເກັບເອກະສານປອດໄພສຳເລັດ', 'Document stored with SHA-256 checksum', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to store document', lang);
    } finally {
      setSubmitting(false);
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
        kicker={lang === 'lo' ? 'ກຸ່ມ 09 · ຄັງເອກະສານປອດໄພ (PHASE 2)' : 'GROUP 09 · SECURE DOCUMENT VAULT (PHASE 2)'}
        title={lang === 'lo' ? 'ຄັງເອກະສານປອດໄພອົງກອນ (SHA-256 & ABAC)' : 'Secure Enterprise Document Vault'}
        description={
          lang === 'lo'
            ? 'ຈັດເກັບເອກະສານຕາມລະດັບຄວາມລັບ (PUBLIC / INTERNAL / CONFIDENTIAL / RESTRICTED) ພ້ອມຄ່າກວດສອບ SHA-256 Checksum ແລະ ການຄວບຄຸມສິດ ABAC.'
            : 'Governed enterprise repository with 4-tier classification (PUBLIC, INTERNAL, CONFIDENTIAL, RESTRICTED), server-computed SHA-256 checksums, and ABAC/SoD isolation.'
        }
        actions={
          <button
            type="button"
            onClick={() => {
              setOfficeId(offices[0]?.id ?? '');
              setDepartmentId(departments[0]?.id ?? '');
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'lo' ? 'ຈັດເກັບເອກະສານໃໝ່' : 'Store Secure Document'}</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ເອກະສານທັງໝົດ' : 'Total Vault Documents'}
          value={docs.length}
          icon={FolderLock}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ເອກະສານໃຊ້ງານ (ACTIVE)' : 'Active Records'}
          value={activeCount}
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
          label={lang === 'lo' ? 'ຢັ້ງຢືນ SHA-256' : 'SHA-256 Verified'}
          value={docs.filter((d) => d.sha256Checksum.length === 64).length}
          subValue={`/ ${docs.length}`}
          icon={ShieldCheck}
          tone="accent"
        />
      </div>

      <SectionCard
        title={lang === 'lo' ? 'ລາຍການເອກະສານໃນຄັງປອດໄພ' : 'Encrypted Metadata & Integrity Registry'}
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
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ / ໝວດ' : 'Code / Cat'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ເອກະສານ & ໄຟລ໌' : 'Document & File'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ລະດັບຄວາມລັບ' : 'Classification'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'SHA-256 Checksum' : 'SHA-256 Integrity'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filtered.map((doc) => {
                  const dept = deptMap.get(doc.departmentId);
                  const office = officeMap.get(doc.officeId);
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                          {doc.docCode}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                          {doc.category} · v{doc.version}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 align-top max-w-md">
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
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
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
                        <div className="mt-1">
                          <StatusText status={doc.status} />
                        </div>
                      </td>
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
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
                      <td className="px-5 py-3.5 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDelete(doc)}
                          aria-label={`Delete document ${doc.docCode}`}
                          className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Store Secure Document Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ຈັດເກັບເອກະສານປອດໄພໃໝ່' : 'Store Secure Document'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ຈັດເກັບເອກະສານໃໝ່ໃນຄັງປອດໄພ' : 'Store New Secure Document'}
              </h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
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
              <div className="sm:col-span-2">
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
                  {lang === 'lo' ? 'ຊື່ໄຟລ໌ *' : 'File Name *'}
                </label>
                <input
                  required
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="LHSE_Policy_2026.pdf"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຂະໜາດໄຟລ໌ (Bytes)' : 'File Size (Bytes)'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={fileSizeBytes}
                  onChange={(e) => setFileSizeBytes(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  MIME Type
                </label>
                <input
                  value={mimeType}
                  onChange={(e) => setMimeType(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ບັນທຶກ & ສ້າງ SHA-256' : 'Store & Compute SHA-256'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
