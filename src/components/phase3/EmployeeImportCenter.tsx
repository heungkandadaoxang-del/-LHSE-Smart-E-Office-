import { ChangeEvent, DragEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, OfficeRecord } from '../../phase1/types';
import {
  EmployeeImportBatchDetail,
  EmployeeImportBatchRecord,
  EmployeeImportStagingRowRecord,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';
import { SectionCard } from '../ui/EnterprisePrimitives';

interface EmployeeImportCenterProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onCommitted: () => Promise<void>;
}

type StatusFilter =
  | 'ALL'
  | 'READY'
  | 'PENDING_HR_REVIEW'
  | 'INCOMPLETE'
  | 'DUPLICATE'
  | 'CONFLICT'
  | 'COMMITTED'
  | 'SKIPPED';

const STATUS_STYLE: Record<EmployeeImportStagingRowRecord['rowStatus'], { lo: string; en: string; cls: string }> = {
  READY: {
    lo: 'ພ້ອມນຳເຂົ້າ',
    en: 'READY',
    cls: 'text-emerald-700 dark:text-emerald-300',
  },
  PENDING_HR_REVIEW: {
    lo: 'ລໍຖ້າ HR ກວດສອບ',
    en: 'PENDING HR REVIEW',
    cls: 'text-amber-700 dark:text-amber-300',
  },
  INCOMPLETE: {
    lo: 'ຂໍ້ມູນບໍ່ຄົບ',
    en: 'INCOMPLETE',
    cls: 'text-orange-700 dark:text-orange-300',
  },
  DUPLICATE: {
    lo: 'ຂໍ້ມູນຊ້ຳ',
    en: 'DUPLICATE',
    cls: 'text-slate-600 dark:text-slate-400',
  },
  CONFLICT: {
    lo: 'ຂໍ້ມູນຂັດແຍ່ງ',
    en: 'CONFLICT',
    cls: 'text-rose-700 dark:text-rose-300',
  },
  COMMITTED: {
    lo: 'ບັນທຶກແລ້ວ',
    en: 'COMMITTED',
    cls: 'text-sky-700 dark:text-sky-300',
  },
  SKIPPED: {
    lo: 'ຂ້າມແລ້ວ',
    en: 'SKIPPED',
    cls: 'text-slate-400 dark:text-slate-500',
  },
};

export function EmployeeImportCenter({
  lang,
  offices,
  departments,
  api,
  onCommitted,
}: EmployeeImportCenterProps) {
  const [batches, setBatches] = useState<EmployeeImportBatchRecord[]>([]);
  const [activeDetail, setActiveDetail] = useState<EmployeeImportBatchDetail | null>(null);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [expectedHeadcount, setExpectedHeadcount] = useState('103');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [committing, setCommitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [rowSearch, setRowSearch] = useState('');

  // Inline HR Resolution Modal state
  const [editingRow, setEditingRow] = useState<EmployeeImportStagingRowRecord | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editNameLo, setEditNameLo] = useState('');
  const [editNameEn, setEditNameEn] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDeptId, setEditDeptId] = useState('');
  const [editOfficeId, setEditOfficeId] = useState('');
  const [editPosLo, setEditPosLo] = useState('');
  const [editPosEn, setEditPosEn] = useState('');
  const [editHireDate, setEditHireDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingRow, setSavingRow] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    setAccessError(null);
    try {
      const list = await api.listEmployeeImportBatches();
      setBatches(list);
      if (list.length > 0 && !activeDetail) {
        const detail = await api.getEmployeeImportBatchDetail(list[0].id);
        setActiveDetail(detail);
      }
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'Access to Employee Import Center is restricted.');
    } finally {
      setLoadingBatches(false);
    }
  }, [api, activeDetail]);

  useEffect(() => {
    loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const selectBatch = async (batchId: string) => {
    try {
      const detail = await api.getEmployeeImportBatchDetail(batchId);
      setActiveDetail(detail);
      setStatusFilter('ALL');
      setRowSearch('');
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to load batch details', lang);
    }
  };

  const handleUploadFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.xlsm') || lower.endsWith('.xlsb')) {
      await alertError(
        lang === 'lo'
          ? 'ໄຟລ໌ Excel ທີ່ມີ Macro (.xlsm/.xlsb) ຖືກບລັອກເພື່ອຄວາມປອດໄພ. ກະລຸນາໃຊ້ .xlsx, .csv ຫຼື .json.'
          : 'Macro-enabled workbooks (.xlsm/.xlsb) are strictly blocked. Please upload .xlsx, .csv, or .json.',
        lang,
      );
      return;
    }
    setUploading(true);
    setUploadProgress(10);
    try {
      const targetHeadcount = Math.max(1, Number(expectedHeadcount) || 103);
      const detail = await api.uploadEmployeeImportFile(file, targetHeadcount, (pct) => {
        setUploadProgress(pct);
      });
      setActiveDetail(detail);
      setBatches((prev) => [detail.batch, ...prev.filter((b) => b.id !== detail.batch.id)]);
      setStatusFilter('ALL');
      await alertSuccess(
        `ວິເຄາະ ແລະ ນຳເຂົ້າ Staging ສຳເລັດ (${detail.batch.uniqueEmployeeCount} ລາຍຊື່)`,
        `Workbook staged and reconciled (${detail.batch.uniqueEmployeeCount} unique employees)`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to parse workbook', lang);
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleUploadFile(file);
  };

  const onDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleUploadFile(file);
  };

  const openRowEditor = (row: EmployeeImportStagingRowRecord) => {
    setEditingRow(row);
    setEditCode(row.employeeCode);
    setEditNameLo(row.fullNameLo);
    setEditNameEn(row.fullNameEn);
    setEditEmail(row.officialEmail);
    setEditDeptId(row.mappedDepartmentId ?? '');
    setEditOfficeId(row.mappedOfficeId ?? '');
    setEditPosLo(row.positionLo);
    setEditPosEn(row.positionEn);
    setEditHireDate(row.hireDate);
    setEditNotes(row.resolutionNotes);
  };

  const handleSaveRowResolution = async (e: FormEvent, action: 'RESOLVE' | 'SKIP' = 'RESOLVE') => {
    e.preventDefault();
    if (!editingRow || !activeDetail) return;
    setSavingRow(true);
    try {
      const updated = await api.resolveEmployeeImportRow(activeDetail.batch.id, editingRow.id, {
        employeeCode: editCode.trim(),
        fullNameLo: editNameLo.trim(),
        fullNameEn: editNameEn.trim(),
        officialEmail: editEmail.trim(),
        mappedDepartmentId: editDeptId || null,
        mappedOfficeId: editOfficeId || null,
        positionLo: editPosLo.trim(),
        positionEn: editPosEn.trim(),
        hireDate: editHireDate.trim(),
        resolutionNotes: editNotes.trim(),
        action,
      });
      setActiveDetail((prev) =>
        prev
          ? {
              batch: updated.batch,
              rows: prev.rows.map((r) => (r.id === updated.row.id ? updated.row : r)),
            }
          : prev,
      );
      setBatches((prev) => prev.map((b) => (b.id === updated.batch.id ? updated.batch : b)));
      setEditingRow(null);
      await alertSuccess(
        action === 'SKIP' ? 'ຂ້າມລາຍການແລ້ວ' : 'ບັນທຶກການກວດສອບ HR ສຳເລັດ',
        action === 'SKIP' ? 'Row marked as skipped' : 'Staging row verified and updated',
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save staging row', lang);
    } finally {
      setSavingRow(false);
    }
  };

  const handleCommitReadyRows = async () => {
    if (!activeDetail) return;
    setCommitting(true);
    try {
      const res = await api.commitEmployeeImportBatch(activeDetail.batch.id);
      const refreshed = await api.getEmployeeImportBatchDetail(activeDetail.batch.id);
      setActiveDetail(refreshed);
      setBatches((prev) => prev.map((b) => (b.id === refreshed.batch.id ? refreshed.batch : b)));
      await onCommitted();
      await alertSuccess(
        `ນຳເຂົ້າສຳເລັດ: ສ້າງໃໝ່ ${res.createdCount} · ອັບເດດ ${res.updatedCount} (ບໍ່ໄດ້ເປີດບັນຊີ Login ຫຼື ມອບສິດ Admin)`,
        `Committed: ${res.createdCount} created, ${res.updatedCount} updated (0 login accounts activated, 0 admin roles assigned)`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Commit failed (verify Step-Up MFA)', lang);
    } finally {
      setCommitting(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (!activeDetail) return [];
    const q = rowSearch.trim().toLowerCase();
    return activeDetail.rows.filter((r) => {
      if (statusFilter !== 'ALL' && r.rowStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.employeeCode.toLowerCase().includes(q) ||
        r.fullNameLo.toLowerCase().includes(q) ||
        r.fullNameEn.toLowerCase().includes(q) ||
        r.officialEmail.toLowerCase().includes(q) ||
        r.rawOrgUnit.toLowerCase().includes(q) ||
        r.mappedDepartmentCode.toLowerCase().includes(q) ||
        r.worksheetName.toLowerCase().includes(q)
      );
    });
  }, [activeDetail, statusFilter, rowSearch]);

  if (accessError) {
    return (
      <div className="p-6 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
        <div>
          <div className="font-semibold">
            {lang === 'lo'
              ? 'ການເຂົ້າເຖິງສູນນຳເຂົ້າຂໍ້ມູນພະນັກງານຖືກຈຳກັດຕາມສິດ RBAC'
              : 'Employee Import Center Access Restricted (RBAC)'}
          </div>
          <p className="mt-1 text-xs">{accessError}</p>
        </div>
      </div>
    );
  }

  const batch = activeDetail?.batch ?? null;
  const report = batch?.reconciliationReport ?? null;

  return (
    <div className="space-y-6">
      {/* Top Upload & Privacy Classification Architecture */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Upload Dropzone */}
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="font-mono text-[11px] text-[#2879C5] dark:text-sky-400">
                HRM · EMPLOYEE MANAGEMENT · IMPORT CENTER
              </div>
              <h2 className="text-base font-bold text-[#12365B] dark:text-white mt-0.5">
                {lang === 'lo'
                  ? 'ນຳເຂົ້າ ແລະ ກວດສອບຖານຂໍ້ມູນພະນັກງານ (Excel / CSV / JSON)'
                  : 'Master Employee Data Import & Reconciliation'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'lo'
                  ? 'ຮອງຮັບ Employ_Data_with_Email.xlsx (ຫຼາຍ Worksheet, ພາສາລາວ Unicode, Merged Cells, ຫົວຕາຕະລາງຫຼາຍແຖວ, ສູດ Excel) ພ້ອມລະບົບ Staging ກ່ອນບັນທຶກຈິງ.'
                  : 'Parses multi-worksheet .xlsx workbooks (Lao Unicode, merged cells, multi-row headers, formulas, dates) into protected HR staging before commit.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void api.downloadEmployeeImportTemplate().catch((e) => alertError(String(e), lang))}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-[#12365B] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ດາວໂຫຼດແບບຟອມ (.xlsx)' : 'Download Template (.xlsx)'}</span>
            </button>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDropFile}
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#2879C5] bg-sky-50/60 dark:bg-sky-950/25'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40'
            }`}
          >
            <FileSpreadsheet className="w-8 h-8 mx-auto text-[#2879C5] dark:text-sky-400" />
            <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? 'ລາກໄຟລ໌ Employ_Data_with_Email.xlsx ມາວາງທີ່ນີ້ ຫຼື ກົດເລືອກໄຟລ໌'
                : 'Drop Employ_Data_with_Email.xlsx here or select a file'}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'lo'
                ? 'ອະນຸຍາດ .xlsx, .csv, .json (ສູງສຸດ 10 MB · ບລັອກ .xlsm Macro ອັດຕະໂນມັດ)'
                : 'Accepts .xlsx, .csv, .json up to 10 MB (macro workbooks .xlsm blocked)'}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>{lang === 'lo' ? 'ຈຳນວນພະນັກງານອ້າງອີງ:' : 'Expected Headcount:'}</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={expectedHeadcount}
                  onChange={(e) => setExpectedHeadcount(e.target.value)}
                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs text-center"
                />
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv,.json"
                onChange={onFileInputChange}
                className="hidden"
                aria-label={lang === 'lo' ? 'ເລືອກໄຟລ໌ພະນັກງານ' : 'Select employee workbook'}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploading
                    ? `${lang === 'lo' ? 'ກຳລັງວິເຄາະ' : 'Analyzing'} ${uploadProgress}%`
                    : lang === 'lo'
                      ? 'ອັບໂຫຼດ ແລະ ກວດສອບໄຟລ໌'
                      : 'Upload & Reconcile Workbook'}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Privacy & Data Classification Guardrails */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#12365B] dark:text-white uppercase tracking-wide">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>
                {lang === 'lo'
                  ? 'ມາດຕະຖານຄວາມປອດໄພ ແລະ ການຈັດຊັ້ນຂໍ້ມູນ (Privacy Guardrails)'
                  : 'Privacy Classification & Security Guardrails'}
              </span>
            </div>

            <div className="mt-3 space-y-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800">
                <div className="font-semibold text-[#12365B] dark:text-sky-300 font-mono">
                  1. INTERNAL DIRECTORY
                </div>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  {lang === 'lo'
                    ? 'ລະຫັດ, ຊື່-ນາມສະກຸນ, ຕຳແໜ່ງ, ພະແນກ (5 ພະແນກຫຼັກ + ຄະນະອຳນວຍການ), ຫ້ອງການ (VTE-HQ / HSA-OFFICE), ອີເມວທາງການ.'
                    : 'Employee code, name, position, official department/office, work email.'}
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50">
                <div className="font-semibold text-amber-800 dark:text-amber-300 font-mono flex items-center gap-1.5">
                  <Lock className="w-3 h-3" />
                  <span>2. CONFIDENTIAL HR (AES-256-GCM)</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  {lang === 'lo'
                    ? 'ວັນເດືອນປີເກີດ, ເບີໂທ, ທີ່ຢູ່, ບັດປະຈຳຕົວ, ການສຶກສາ, ກຳມະບານ, ຊາວໜຸ່ມ, ຊົນເຜົ່າ, ພັກສຳຮອງ, ພັກສົມບູນ, ສາສະໜາ, ແມ່ຍິງ — ເຂົ້າລະຫັດກ່ອນບັນທຶກ (ອະນຸຍາດໂດຍ Admin) ແລະ ປິດບັງຈາກພະນັກງານທົ່ວໄປ/IT Admin.'
                    : 'DOB, phone, address, ID card, education, plus Admin-approved fields (Trade Union, Youth Union, Ethnicity, Reserve/Full Party, Religion, Women Union) — encrypted via hr_private domain; hidden from general staff & IT Admin.'}
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50">
                <div className="font-semibold text-rose-800 dark:text-rose-300 font-mono">
                  3. RESTRICTED — AUTO-BLOCKED
                </div>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  {lang === 'lo'
                    ? 'ເງິນເດືອນ, ບັນຊີທະນາຄານ, ອາກອນ, ປະກັນສັງຄົມ, ສຸຂະພາບ, ລາຍນິ້ວມື — ຕັດອອກອັດຕະໂນມັດ ບໍ່ນຳເຂົ້າ.'
                    : 'Salary, bank account, tax/TIN, social security, medical/health, biometric — automatically stripped & never staged.'}
                </p>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
            <div>
              •{' '}
              {lang === 'lo'
                ? 'ບໍ່ສ້າງອີເມວປອມ, ບໍ່ສ້າງລະຫັດປອມ, ແລະ ບໍ່ສ້າງພະນັກງານປອມໃຫ້ຄົບ 103.'
                : 'Never fabricates missing emails, IDs, or dummy employees.'}
            </div>
            <div>
              •{' '}
              {lang === 'lo'
                ? 'ບໍ່ເປີດບັນຊີເຂົ້າລະບົບອັດຕະໂນມັດ ແລະ ບໍ່ມອບສິດ Admin (ຕ້ອງຢືນຢັນ Step-Up MFA ກ່ອນ Commit).'
                : 'Zero automatic login activation or admin privileges; Commit requires Step-Up MFA.'}
            </div>
          </div>
        </section>
      </div>

      {/* Batch History Bar */}
      {batches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {lang === 'lo' ? 'ຊຸດນຳເຂົ້າ (Import Batches):' : 'Import Batches:'}
            </span>
            <select
              aria-label={lang === 'lo' ? 'ເລືອກຊຸດນຳເຂົ້າ' : 'Select import batch'}
              value={batch?.id ?? ''}
              onChange={(e) => void selectBatch(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchCode} · {b.sourceFilename} ({b.uniqueEmployeeCount} unique · {b.status})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void loadBatches()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{lang === 'lo' ? 'ໂຫຼດຄືນ' : 'Refresh'}</span>
          </button>
        </div>
      )}

      {/* Reconciliation Report & Staging Table */}
      {loadingBatches ? (
        <div className="p-8 text-center text-xs text-slate-500">
          {lang === 'lo' ? 'ກຳລັງໂຫຼດຂໍ້ມູນຊຸດນຳເຂົ້າ...' : 'Loading staged import batches...'}
        </div>
      ) : !batch ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-2">
          <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {lang === 'lo'
              ? 'ຍັງບໍ່ມີຊຸດນຳເຂົ້າຂໍ້ມູນພະນັກງານ'
              : 'No Employee Import Batches Staged Yet'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            {lang === 'lo'
              ? 'ອັບໂຫຼດໄຟລ໌ Employ_Data_with_Email.xlsx (ຫຼື LHSE_employee_import_private.json) ດ້ານເທິງ ເພື່ອສ້າງລາຍງານ Reconciliation, ກວດສອບຂໍ້ມູນທີ່ຂາດອີເມວ/ຊື່ບໍ່ຄົບ/ພະແນກບໍ່ຊັດເຈນ ແລະ ນຳເຂົ້າຢ່າງປອດໄພ.'
              : 'Upload Employ_Data_with_Email.xlsx (or derived JSON/CSV) above to generate a live reconciliation report, resolve missing emails or unmapped departments in staging, and commit safely.'}
          </p>
        </div>
      ) : (
        <>
          {/* Reconciliation Summary Grid */}
          <SectionCard
            title={
              lang === 'lo'
                ? `ລາຍງານການກວດສອບຄວາມຖືກຕ້ອງ (Reconciliation Report) — ${batch.batchCode}`
                : `Reconciliation Report — ${batch.batchCode}`
            }
            subtitle={`${batch.sourceFilename} · ${batch.sourceFormat} · ${batch.worksheetCount} ${
              lang === 'lo' ? 'Worksheet' : 'worksheets'
            } · SHA-256 ${batch.fileSha256.slice(0, 12)}…`}
            action={
              <button
                type="button"
                disabled={committing || batch.readyCount === 0}
                onClick={() => void handleCommitReadyRows()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {committing
                    ? lang === 'lo'
                      ? 'ກຳລັງບັນທຶກ...'
                      : 'Committing...'
                    : lang === 'lo'
                      ? `ຢືນຢັນນຳເຂົ້າທີ່ພ້ອມ (${batch.readyCount})`
                      : `Commit Ready (${batch.readyCount})`}
                </span>
              </button>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                {[
                  {
                    lo: 'ແຖວ Excel ທັງໝົດ',
                    en: 'Raw Rows',
                    val: String(batch.totalRawRows),
                    tone: 'text-slate-900 dark:text-white',
                  },
                  {
                    lo: 'ພະນັກງານບໍ່ຊ້ຳ',
                    en: 'Unique Staff',
                    val: String(batch.uniqueEmployeeCount),
                    tone: 'text-[#12365B] dark:text-sky-400',
                  },
                  {
                    lo: `ທຽບເປົ້າ (${batch.expectedHeadcount})`,
                    en: `vs Expected (${batch.expectedHeadcount})`,
                    val: `${batch.uniqueEmployeeCount - batch.expectedHeadcount >= 0 ? '+' : ''}${
                      batch.uniqueEmployeeCount - batch.expectedHeadcount
                    }`,
                    tone:
                      batch.uniqueEmployeeCount === batch.expectedHeadcount
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400',
                  },
                  {
                    lo: 'ພ້ອມນຳເຂົ້າ',
                    en: 'Ready',
                    val: String(batch.readyCount),
                    tone: 'text-emerald-700 dark:text-emerald-400',
                  },
                  {
                    lo: 'ລໍຖ້າ HR ກວດ',
                    en: 'Pending HR',
                    val: String(batch.pendingReviewCount + batch.incompleteCount),
                    tone: 'text-amber-700 dark:text-amber-400',
                  },
                  {
                    lo: 'ຂາດ / ຜິດອີເມວ',
                    en: 'Missing/Bad Email',
                    val: `${batch.missingEmailCount} / ${batch.invalidEmailCount}`,
                    tone: 'text-orange-700 dark:text-orange-400',
                  },
                  {
                    lo: 'ຊ້ຳ / ຂັດແຍ່ງ',
                    en: 'Dup / Conflict',
                    val: `${batch.duplicateCount} / ${batch.conflictCount}`,
                    tone: 'text-rose-700 dark:text-rose-400',
                  },
                  {
                    lo: 'ບັນທຶກແລ້ວ',
                    en: 'Committed',
                    val: String(batch.committedCount),
                    tone: 'text-sky-700 dark:text-sky-400',
                  },
                ].map((stat) => (
                  <div
                    key={stat.en}
                    className="p-3 rounded-lg bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800"
                  >
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {lang === 'lo' ? stat.lo : stat.en}
                    </div>
                    <div className={`mt-1 text-lg font-bold font-mono tabular-nums ${stat.tone}`}>
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Restricted Columns Blocked Banner */}
              {batch.restrictedColumnsBlocked.length > 0 && (
                <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <div>
                    <span className="font-semibold">
                      {lang === 'lo'
                        ? 'ຄໍລຳຂໍ້ມູນ RESTRICTED ທີ່ຖືກຕັດອອກອັດຕະໂນມັດ (ບໍ່ນຳເຂົ້າ): '
                        : 'RESTRICTED columns automatically stripped (never imported): '}
                    </span>
                    <span className="font-mono">{batch.restrictedColumnsBlocked.join(', ')}</span>
                  </div>
                </div>
              )}

              {/* Department Breakdown & Worksheet Summary */}
              {report && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                    <div className="font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      {lang === 'lo' ? 'ສະຫຼຸບຕາມໂຄງສ້າງພະແນກ' : 'Headcount by Organizational Unit'}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 font-mono">
                      {Object.entries(report.byDepartment || {}).map(([deptKey, count]) => (
                        <span key={deptKey} className="text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-[#12365B] dark:text-sky-400">{deptKey}</span>: {count}
                        </span>
                      ))}
                      {Object.keys(report.byDepartment || {}).length === 0 && (
                        <span className="text-slate-400">—</span>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                    <div className="font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      {lang === 'lo' ? 'ສະຫຼຸບແຕ່ລະ Worksheet' : 'Worksheets Scanned'}
                    </div>
                    <div className="space-y-1 max-h-24 overflow-y-auto font-mono text-[11px]">
                      {(report.worksheets || []).map((ws) => (
                        <div key={ws.worksheetName} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                          <span className="truncate">
                            {ws.worksheetName} {ws.isSummarySheet ? '(SUMMARY SKIPPED)' : ''}
                          </span>
                          <span className="tabular-nums shrink-0">
                            {ws.extractedRecords} rows ({ws.skippedNonEmployeeRows} skipped)
                          </span>
                        </div>
                      ))}
                      {(report.worksheets || []).length === 0 && <span className="text-slate-400">—</span>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </SectionCard>

          {/* Staging Review Table */}
          <SectionCard
            title={lang === 'lo' ? 'ຕາຕະລາງກວດສອບຂໍ້ມູນ Staging (HR Review Queue)' : 'Protected HR Staging Review Queue'}
            noPadding
            action={
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={rowSearch}
                  onChange={(e) => setRowSearch(e.target.value)}
                  placeholder={lang === 'lo' ? 'ຄົ້ນຫາຊື່, ອີເມວ, ພະແນກ...' : 'Search name, email, dept...'}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            }
          >
            {/* Status Filter Strip */}
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
              {(
                [
                  { id: 'ALL', lo: `ທັງໝົດ (${activeDetail?.rows.length ?? 0})`, en: `All (${activeDetail?.rows.length ?? 0})` },
                  { id: 'READY', lo: `ພ້ອມ (${batch.readyCount})`, en: `Ready (${batch.readyCount})` },
                  { id: 'PENDING_HR_REVIEW', lo: `ລໍຖ້າ HR (${batch.pendingReviewCount})`, en: `Pending HR (${batch.pendingReviewCount})` },
                  { id: 'INCOMPLETE', lo: `ບໍ່ຄົບ (${batch.incompleteCount})`, en: `Incomplete (${batch.incompleteCount})` },
                  { id: 'DUPLICATE', lo: `ຊ້ຳ (${batch.duplicateCount})`, en: `Duplicates (${batch.duplicateCount})` },
                  { id: 'CONFLICT', lo: `ຂັດແຍ່ງ (${batch.conflictCount})`, en: `Conflicts (${batch.conflictCount})` },
                  { id: 'COMMITTED', lo: `ບັນທຶກແລ້ວ (${batch.committedCount})`, en: `Committed (${batch.committedCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    statusFilter === f.id
                      ? 'bg-[#12365B] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {lang === 'lo' ? f.lo : f.en}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ແຫຼ່ງ' : 'Source'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ / ຊື່-ນາມສະກຸນ' : 'Code & Name'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ພະແນກ / ຫ້ອງການ' : 'Org Unit & Office'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ອີເມວທາງການ' : 'Official Email'}</th>
                    <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ & ຂໍ້ສັງເກດ' : 'Status & Issues'}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        {lang === 'lo' ? 'ບໍ່ມີລາຍການໃນໝວດນີ້' : 'No staging rows match this filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const st = STATUS_STYLE[row.rowStatus];
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top">
                          <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            <div>{row.worksheetName}</div>
                            <div>#{row.sourceRowNumber}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-semibold text-[#12365B] dark:text-sky-400">
                              {row.employeeCode || (lang === 'lo' ? '— ຂາດລະຫັດ —' : '— MISSING CODE —')}
                            </div>
                            <div className="font-medium text-slate-900 dark:text-white">
                              {row.fullNameLo || row.fullNameEn || '—'}
                            </div>
                            {row.positionLo && (
                              <div className="text-[11px] text-slate-500">{row.positionLo}</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                              {row.mappedDepartmentCode || 'UNMAPPED'} · {row.mappedOfficeCode || 'NO OFFICE'}
                            </div>
                            {row.isBoardOfDirectors && (
                              <div className="text-[11px] font-medium text-[#0B54BC] dark:text-sky-400">
                                {lang === 'lo' ? 'ຄະນະອຳນວຍການ (Leadership Unit)' : 'Board of Directors (Leadership Unit)'}
                              </div>
                            )}
                            {row.rawOrgUnit && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[200px]" title={row.rawOrgUnit}>
                                {row.rawOrgUnit}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px]">
                            {row.officialEmail ? (
                              <span className="text-slate-700 dark:text-slate-300">{row.officialEmail}</span>
                            ) : (
                              <span className="text-orange-600 dark:text-orange-400">
                                {lang === 'lo' ? '— ບໍ່ມີອີເມວ —' : '— MISSING —'}
                              </span>
                            )}
                            {row.hasConfidentialData && (
                              <div className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                                <Lock className="w-2.5 h-2.5" />
                                <span>AES-256-GCM Confidential HR</span>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 max-w-xs">
                            <div className={`font-mono font-semibold ${st.cls}`}>
                              {lang === 'lo' ? st.lo : st.en}
                            </div>
                            {row.issues.length > 0 && (
                              <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                {row.issues.slice(0, 3).map((iss, idx) => (
                                  <li key={`${iss.code}-${idx}`}>
                                    • {lang === 'lo' ? iss.messageLo : iss.messageEn}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {row.restrictedFieldsStripped.length > 0 && (
                              <div className="mt-1 text-[10px] font-mono text-rose-600 dark:text-rose-400">
                                Stripped: {row.restrictedFieldsStripped.join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {row.rowStatus !== 'COMMITTED' && (
                              <button
                                type="button"
                                onClick={() => openRowEditor(row)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-[#12365B] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                {lang === 'lo' ? 'ກວດສອບ & ແກ້ໄຂ' : 'Review / Fix'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}

      {/* HR Row Review & Resolution Modal */}
      {editingRow && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setEditingRow(null)}
        >
          <form
            onSubmit={(e) => void handleSaveRowResolution(e, 'RESOLVE')}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="font-mono text-[11px] text-[#2879C5]">
                  {editingRow.worksheetName} · Row #{editingRow.sourceRowNumber}
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? 'ກວດສອບ ແລະ ຢືນຢັນຂໍ້ມູນພະນັກງານ (HR Review)' : 'HR Staging Verification & Resolution'}
                </h3>
              </div>
              <button type="button" onClick={() => setEditingRow(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingRow.issues.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                {editingRow.issues.map((iss, idx) => (
                  <div key={`${iss.code}-${idx}`}>
                    • {lang === 'lo' ? iss.messageLo : iss.messageEn}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລະຫັດພະນັກງານທາງການ *' : 'Official Employee Code *'}
                </label>
                <input
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                  placeholder="LHSE-001"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ອີເມວທາງການ *' : 'Official Email *'}
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="name@lhse.la"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ ແລະ ນາມສະກຸນ (ລາວ) *' : 'Full Name (Lao) *'}
                </label>
                <input
                  value={editNameLo}
                  onChange={(e) => setEditNameLo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ ແລະ ນາມສະກຸນ (ອັງກິດ)' : 'Full Name (English)'}
                </label>
                <input
                  value={editNameEn}
                  onChange={(e) => setEditNameEn(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກທາງການ (5 ພະແນກຫຼັກ) *' : 'Official Department *'}
                </label>
                <select
                  value={editDeptId}
                  onChange={(e) => setEditDeptId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? '— ເລືອກພະແນກ —' : '— Select Department —'}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {lang === 'lo' ? d.nameLo : d.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫ້ອງການປະຈຳການ *' : 'Office Location *'}
                </label>
                <select
                  value={editOfficeId}
                  onChange={(e) => setEditOfficeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? '— ເລືອກຫ້ອງການ —' : '— Select Office —'}</option>
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຕຳແໜ່ງ (ລາວ)' : 'Position (Lao)'}
                </label>
                <input
                  value={editPosLo}
                  onChange={(e) => setEditPosLo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນທີເລີ່ມວຽກ' : 'Hire Date'}
                </label>
                <input
                  type="date"
                  value={editHireDate}
                  onChange={(e) => setEditHireDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ໝາຍເຫດການກວດສອບ HR' : 'HR Resolution Notes'}
                </label>
                <input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder={lang === 'lo' ? 'ຢືນຢັນຈາກເອກະສານ HR ທາງການ...' : 'Verified against official HR records...'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={savingRow}
                onClick={(e) => void handleSaveRowResolution(e, 'SKIP')}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                {lang === 'lo' ? 'ຂ້າມລາຍການນີ້ (Skip)' : 'Skip This Row'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingRow}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white disabled:opacity-60"
                >
                  {lang === 'lo' ? 'ບັນທຶກການຢືນຢັນ HR' : 'Save HR Verification'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
