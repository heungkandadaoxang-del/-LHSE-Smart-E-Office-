import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, FileText, Mail, Plus, Search, Trash2, X } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  CorrespondenceDirection,
  CorrespondencePriority,
  CorrespondenceRecord,
  CorrespondenceStatus,
  DepartmentRecord,
  OfficeRecord,
} from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmDelete, confirmWorkflowAction } from '../../services/alertService';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

interface CorrespondencePageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

const NEXT_STATUS: Record<CorrespondenceStatus, CorrespondenceStatus | null> = {
  REGISTERED: 'IN_REVIEW',
  IN_REVIEW: 'DISPATCHED',
  DISPATCHED: 'ARCHIVED',
  ARCHIVED: null,
};

export function CorrespondencePage({
  lang,
  offices,
  departments,
  api,
  onRefresh,
}: CorrespondencePageProps) {
  const [records, setRecords] = useState<CorrespondenceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [directionFilter, setDirectionFilter] = useState<'ALL' | CorrespondenceDirection>('ALL');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [direction, setDirection] = useState<CorrespondenceDirection>('INCOMING');
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [subjectLo, setSubjectLo] = useState('');
  const [subjectEn, setSubjectEn] = useState('');
  const [senderOrg, setSenderOrg] = useState('');
  const [recipientOrg, setRecipientOrg] = useState('LHSE Enterprise');
  const [referenceNo, setReferenceNo] = useState('');
  const [priority, setPriority] = useState<CorrespondencePriority>('NORMAL');
  const [documentDate, setDocumentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [assignedToName, setAssignedToName] = useState('');
  const [summary, setSummary] = useState('');

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      setRecords(await api.listCorrespondence());
    } catch {
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (directionFilter !== 'ALL' && rec.direction !== directionFilter) return false;
      if (!q) return true;
      return (
        rec.documentNo.toLowerCase().includes(q) ||
        rec.subjectLo.toLowerCase().includes(q) ||
        rec.subjectEn.toLowerCase().includes(q) ||
        rec.senderOrg.toLowerCase().includes(q) ||
        rec.recipientOrg.toLowerCase().includes(q) ||
        rec.referenceNo.toLowerCase().includes(q)
      );
    });
  }, [records, directionFilter, search]);

  const incomingCount = records.filter((r) => r.direction === 'INCOMING').length;
  const outgoingCount = records.filter((r) => r.direction === 'OUTGOING').length;
  const urgentCount = records.filter((r) => r.priority === 'URGENT' || r.priority === 'CONFIDENTIAL').length;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createCorrespondence({
        officeId: officeId || offices[0]?.id,
        departmentId: departmentId || departments[0]?.id,
        direction,
        subjectLo: subjectLo.trim(),
        subjectEn: subjectEn.trim() || subjectLo.trim(),
        senderOrg: senderOrg.trim(),
        recipientOrg: recipientOrg.trim(),
        referenceNo: referenceNo.trim(),
        priority,
        documentDate,
        dueDate: dueDate.trim() || null,
        assignedToName: assignedToName.trim(),
        summary: summary.trim(),
      });
      setShowCreate(false);
      setSubjectLo('');
      setSubjectEn('');
      setSenderOrg('');
      setReferenceNo('');
      setDueDate('');
      setAssignedToName('');
      setSummary('');
      await loadRecords();
      await onRefresh();
      await alertSuccess('ລົງທະບຽນໜັງສືສຳເລັດ', 'Correspondence registered successfully', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to register correspondence', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdvanceStatus = async (rec: CorrespondenceRecord, nextStatus: CorrespondenceStatus) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ປ່ຽນສະຖານະ ${rec.documentNo}?`,
      titleEn: `Update ${rec.documentNo} status?`,
      textLo: `ຢືນຢັນປ່ຽນສະຖານະຈາກ ${rec.status} ເປັນ ${nextStatus}`,
      textEn: `Transition status from ${rec.status} to ${nextStatus}.`,
      confirmLo: 'ຢືນຢັນ',
      confirmEn: 'Confirm',
      confirmColor: '#12365B',
      onConfirm: async () => {
        await api.updateCorrespondenceStatus(rec.id, nextStatus);
        await loadRecords();
        await onRefresh();
      },
    });
  };

  const handleDelete = async (rec: CorrespondenceRecord) => {
    await confirmDelete(async () => {
      await api.deleteCorrespondence(rec.id);
      await loadRecords();
      await onRefresh();
    }, lang);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 09 · ເອກະສານອີເລັກໂທຣນິກ (PHASE 2)' : 'GROUP 09 · E-DOCUMENT (PHASE 2)'}
        title={lang === 'lo' ? 'ລະບົບໜັງສືເຂົ້າ-ອອກທາງການ' : 'Official Incoming & Outgoing Correspondence'}
        description={
          lang === 'lo'
            ? 'ລົງທະບຽນ, ຈັດເລກທີອັດຕະໂນມັດ (IN/OUT), ຕິດຕາມການແຈກຢາຍ ແລະ ຄວບຄຸມສິດຕາມພະແນກ/ຫ້ອງການ ພ້ອມລະດັບຄວາມລັບ.'
            : 'Register, auto-number (IN/OUT), route, and archive official letters with department/office ABAC scoping and confidentiality enforcement.'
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
            <span>{lang === 'lo' ? 'ລົງທະບຽນໜັງສືໃໝ່' : 'Register Letter'}</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ໜັງສືທັງໝົດ' : 'Total Correspondence'}
          value={records.length}
          icon={Mail}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ໜັງສືຂາເຂົ້າ (INCOMING)' : 'Incoming Letters'}
          value={incomingCount}
          icon={ArrowDownLeft}
          tone="accent"
        />
        <KpiCard
          label={lang === 'lo' ? 'ໜັງສືຂາອອກ (OUTGOING)' : 'Outgoing Letters'}
          value={outgoingCount}
          icon={ArrowUpRight}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ດ່ວນ / ຄວາມລັບ' : 'Urgent / Confidential'}
          value={urgentCount}
          icon={FileText}
          tone="warning"
        />
      </div>

      <SectionCard
        title={lang === 'lo' ? 'ທະບຽນໜັງສືເຂົ້າ-ອອກ' : 'Official Correspondence Registry'}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'lo' ? 'ຄົ້ນຫາເລກທີ / ຫົວຂໍ້...' : 'Search doc no / subject...'}
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['ALL', 'INCOMING', 'OUTGOING'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDirectionFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    directionFilter === tab
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab === 'ALL'
                    ? lang === 'lo'
                      ? 'ທັງໝົດ'
                      : 'All'
                    : tab === 'INCOMING'
                      ? lang === 'lo'
                        ? 'ຂາເຂົ້າ'
                        : 'Incoming'
                      : lang === 'lo'
                        ? 'ຂາອອກ'
                        : 'Outgoing'}
                </button>
              ))}
            </div>
          </div>
        }
        noPadding
      >
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ບໍ່ພົບລາຍການໜັງສືເຂົ້າ-ອອກ' : 'No correspondence records match your filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ເລກທີ / ປະເພດ' : 'Doc No / Dir'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຫົວຂໍ້ & ອົງກອນ' : 'Subject & Parties'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ພະແນກ / ຫ້ອງການ' : 'Scope'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ສະຖານະ' : 'Date / Status'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ການດຳເນີນການ' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filtered.map((rec) => {
                  const next = NEXT_STATUS[rec.status];
                  const dept = deptMap.get(rec.departmentId);
                  const office = officeMap.get(rec.officeId);
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                          {rec.documentNo}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                          {rec.direction} · {rec.priority}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 align-top max-w-md">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {lang === 'lo' ? rec.subjectLo : rec.subjectEn}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {rec.senderOrg} → {rec.recipientOrg}
                          {rec.referenceNo ? ` · Ref: ${rec.referenceNo}` : ''}
                        </div>
                        {rec.summary && (
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{rec.summary}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 align-top whitespace-nowrap font-mono text-xs text-slate-600 dark:text-slate-300">
                        <div>{dept?.code ?? '—'}</div>
                        <div className="text-[11px] text-slate-400">{office?.code ?? '—'}</div>
                      </td>
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
                        <StatusText status={rec.status} />
                        <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
                          {rec.documentDate}
                          {rec.dueDate ? ` · Due ${rec.dueDate}` : ''}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {next && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceStatus(rec, next)}
                              className="px-2.5 py-1 text-xs font-medium rounded-lg border border-[#2879C5]/40 text-[#12365B] dark:text-sky-400 hover:bg-[#2879C5]/10"
                            >
                              → {next}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(rec)}
                            aria-label={`Delete correspondence ${rec.documentNo}`}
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

      {/* Register Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ລົງທະບຽນໜັງສືໃໝ່' : 'Register Official Correspondence'}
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
                {lang === 'lo' ? 'ລົງທະບຽນໜັງສືເຂົ້າ-ອອກໃໝ່' : 'Register New Correspondence'}
              </h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ທິດທາງໜັງສື *' : 'Direction *'}
                </label>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as CorrespondenceDirection)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="INCOMING">INCOMING ({lang === 'lo' ? 'ໜັງສືຂາເຂົ້າ' : 'Incoming'})</option>
                  <option value="OUTGOING">OUTGOING ({lang === 'lo' ? 'ໜັງສືຂາອອກ' : 'Outgoing'})</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລະດັບຄວາມສຳຄັນ *' : 'Priority / Confidentiality *'}
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as CorrespondencePriority)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="NORMAL">NORMAL</option>
                  <option value="URGENT">URGENT</option>
                  <option value="CONFIDENTIAL">CONFIDENTIAL</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກຮັບຜິດຊອບ *' : 'Department *'}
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
                  {lang === 'lo' ? 'ຫົວຂໍ້ໜັງສື (ລາວ) *' : 'Subject (Lao) *'}
                </label>
                <input
                  required
                  value={subjectLo}
                  onChange={(e) => setSubjectLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫົວຂໍ້ໜັງສື (ອັງກິດ)' : 'Subject (English)'}
                </label>
                <input
                  value={subjectEn}
                  onChange={(e) => setSubjectEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພາກສ່ວນສົ່ງ *' : 'Sender Organization *'}
                </label>
                <input
                  required
                  value={senderOrg}
                  onChange={(e) => setSenderOrg(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພາກສ່ວນຮັບ *' : 'Recipient Organization *'}
                </label>
                <input
                  required
                  value={recipientOrg}
                  onChange={(e) => setRecipientOrg(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເລກທີອ້າງອີງພາຍນອກ' : 'External Reference No'}
                </label>
                <input
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g. MOF-2026/099"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຜູ້ຮັບຜິດຊອບດຳເນີນການ' : 'Assigned Officer'}
                </label>
                <input
                  value={assignedToName}
                  onChange={(e) => setAssignedToName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນທີເອກະສານ *' : 'Document Date *'}
                </label>
                <input
                  required
                  type="date"
                  value={documentDate}
                  onChange={(e) => setDocumentDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ກຳນົດຕອບກັບ' : 'Due Date (Optional)'}
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເນື້ອໃນຫຍໍ້' : 'Summary'}
                </label>
                <textarea
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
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
                {lang === 'lo' ? 'ບັນທຶກລົງທະບຽນ' : 'Register Correspondence'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
