import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Camera, FileSpreadsheet, History, Plus, Search, Trash2, Upload, UserRound, Users, X } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  DepartmentRecord,
  EmployeeAssignmentRecord,
  EmployeeRecord,
  OfficeRecord,
} from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmDelete } from '../../services/alertService';
import { computeNextEmployeeCode } from '../../phase1/employeeCodeGenerator';
import {
  ALLOWED_EMPLOYEE_PHOTO_MIME_TYPES,
  computeCenterCropRect,
  EMPLOYEE_PHOTO_MAX_UPLOAD_BYTES,
  EMPLOYEE_PHOTO_TARGET_HEIGHT,
  EMPLOYEE_PHOTO_TARGET_WIDTH,
  validateEmployeePhotoDataUrl,
} from '../../phase1/employeePhoto';
import { EmployeeImportCenter } from '../phase3/EmployeeImportCenter';

async function cropImageFileTo3x4DataUrl(file: File): Promise<string> {
  if (!ALLOWED_EMPLOYEE_PHOTO_MIME_TYPES.includes(file.type as (typeof ALLOWED_EMPLOYEE_PHOTO_MIME_TYPES)[number])) {
    throw new Error('ຮອງຮັບສະເພາະໄຟລ໌ຮູບ JPG, PNG ຫຼື WebP ເທົ່ານັ້ນ (JPG, PNG, or WebP only).');
  }
  if (file.size > EMPLOYEE_PHOTO_MAX_UPLOAD_BYTES) {
    throw new Error('ຂະໜາດໄຟລ໌ຮູບຕ້ອງບໍ່ເກີນ 10 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Failed to read image file.')));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ບໍ່ສາມາດອ່ານໄຟລ໌ຮູບພາບໄດ້ (Invalid image file).'));
    el.src = rawDataUrl;
  });

  const rect = computeCenterCropRect(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const canvas = document.createElement('canvas');
  canvas.width = EMPLOYEE_PHOTO_TARGET_WIDTH;
  canvas.height = EMPLOYEE_PHOTO_TARGET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, canvas.width, canvas.height);

  const encoded = canvas.toDataURL('image/jpeg', 0.88);
  const check = validateEmployeePhotoDataUrl(encoded);
  if (!check.valid || !check.normalized) {
    throw new Error(check.error || 'Invalid processed 3x4 photo.');
  }
  return check.normalized;
}

interface EmployeesPageProps {
  lang: Language;
  initialTab?: 'directory' | 'import';
  employees: EmployeeRecord[];
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

export function EmployeesPage({
  lang,
  initialTab = 'directory',
  employees,
  offices,
  departments,
  api,
  onRefresh,
}: EmployeesPageProps) {
  const [viewTab, setViewTab] = useState<'directory' | 'import'>(initialTab);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [officeFilter, setOfficeFilter] = useState('ALL');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<EmployeeAssignmentRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Create Form
  const [autoEmpCodeMode, setAutoEmpCodeMode] = useState(true);
  const [empCode, setEmpCode] = useState('');
  const [loadingNextCode, setLoadingNextCode] = useState(false);
  const [fullNameLo, setFullNameLo] = useState('');
  const [fullNameEn, setFullNameEn] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [positionLo, setPositionLo] = useState('');
  const [positionEn, setPositionEn] = useState('');
  const [hireDate, setHireDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reportingManagerId, setReportingManagerId] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [updatingProfilePhoto, setUpdatingProfilePhoto] = useState(false);
  const createPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Transfer Form
  const [tOfficeId, setTOfficeId] = useState('');
  const [tDepartmentId, setTDepartmentId] = useState('');
  const [tPositionLo, setTPositionLo] = useState('');
  const [tPositionEn, setTPositionEn] = useState('');
  const [tManagerId, setTManagerId] = useState('');
  const [tEffectiveDate, setTEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tReason, setTReason] = useState('');

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (deptFilter !== 'ALL' && e.departmentId !== deptFilter) return false;
      if (officeFilter !== 'ALL' && e.officeId !== officeFilter) return false;
      if (!q) return true;
      return (
        e.employeeCode.toLowerCase().includes(q) ||
        e.fullNameLo.toLowerCase().includes(q) ||
        e.fullNameEn.toLowerCase().includes(q) ||
        e.positionLo.toLowerCase().includes(q) ||
        e.positionEn.toLowerCase().includes(q)
      );
    });
  }, [employees, search, deptFilter, officeFilter]);

  const selectedEmployee = employees.find((e) => e.id === selectedEmpId) ?? null;

  useEffect(() => {
    setViewTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!selectedEmpId) {
      setAssignments([]);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    api
      .getEmployeeAssignments(selectedEmpId)
      .then((rows) => {
        if (!cancelled) setAssignments(rows);
      })
      .catch(() => {
        if (!cancelled) setAssignments([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedEmpId, api, employees]);

  const openTransferFor = (emp: EmployeeRecord) => {
    setSelectedEmpId(emp.id);
    setTOfficeId(emp.officeId);
    setTDepartmentId(emp.departmentId);
    setTPositionLo(emp.positionLo);
    setTPositionEn(emp.positionEn);
    setTManagerId(emp.reportingManagerId ?? '');
    setTEffectiveDate(new Date().toISOString().slice(0, 10));
    setTReason('');
    setShowTransferModal(true);
  };

  const openCreateModal = () => {
    const localPreview = computeNextEmployeeCode(employees.map((e) => e.employeeCode));
    setAutoEmpCodeMode(true);
    setEmpCode(localPreview);
    setPhotoDataUrl(null);
    setOfficeId(offices[0]?.id ?? '');
    setDepartmentId(departments[0]?.id ?? '');
    setShowCreateModal(true);
    setLoadingNextCode(true);
    api
      .getNextEmployeeCode()
      .then((serverNextCode) => {
        if (serverNextCode) setEmpCode(serverNextCode);
      })
      .catch(() => {
        // Keep local preview if endpoint is temporarily unavailable
      })
      .finally(() => {
        setLoadingNextCode(false);
      });
  };

  const handleCreatePhotoSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingPhoto(true);
    try {
      const processed = await cropImageFileTo3x4DataUrl(file);
      setPhotoDataUrl(processed);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to process 3x4 photo', lang);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleProfilePhotoUpdate = async (emp: EmployeeRecord, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUpdatingProfilePhoto(true);
    try {
      const processed = await cropImageFileTo3x4DataUrl(file);
      await api.updateEmployeePhoto(emp.id, processed);
      await onRefresh();
      await alertSuccess(
        `ອັບເດດຮູບ 3×4 cm ຂອງ ${emp.employeeCode} ສຳເລັດ`,
        `Updated 3x4 cm photo for ${emp.employeeCode}`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update employee photo', lang);
    } finally {
      setUpdatingProfilePhoto(false);
    }
  };

  const handleCreateEmployee = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await api.createEmployee({
        employeeCode: autoEmpCodeMode ? '' : empCode.trim().toUpperCase(),
        fullNameLo: fullNameLo.trim(),
        fullNameEn: fullNameEn.trim(),
        email: email.trim(),
        phone: phone.trim(),
        officeId: officeId || offices[0]?.id,
        departmentId: departmentId || departments[0]?.id,
        positionLo: positionLo.trim(),
        positionEn: positionEn.trim(),
        employmentType: 'FULL_TIME',
        reportingManagerId: reportingManagerId || null,
        hireDate,
        photoDataUrl,
      });
      setShowCreateModal(false);
      setAutoEmpCodeMode(true);
      setEmpCode('');
      setPhotoDataUrl(null);
      setFullNameLo('');
      setFullNameEn('');
      setEmail('');
      setPhone('');
      setPositionLo('');
      setPositionEn('');
      await onRefresh();
      setSelectedEmpId(created.id);
      await alertSuccess(
        `ເພີ່ມພະນັກງານໃໝ່ ${created.employeeCode} ສຳເລັດ`,
        `Employee record ${created.employeeCode} created`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create employee', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    setSubmitting(true);
    try {
      await api.transferEmployee(selectedEmployee.id, {
        officeId: tOfficeId,
        departmentId: tDepartmentId,
        positionLo: tPositionLo.trim(),
        positionEn: tPositionEn.trim(),
        reportingManagerId: tManagerId || null,
        effectiveDate: tEffectiveDate,
        reason: tReason.trim(),
      });
      setShowTransferModal(false);
      await onRefresh();
      const updatedHistory = await api.getEmployeeAssignments(selectedEmployee.id);
      setAssignments(updatedHistory);
      await alertSuccess(
        'ບັນທຶກການຍ້າຍ/ປ່ຽນຕຳແໜ່ງສຳເລັດ',
        'Employee transfer recorded with historical trail',
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Transfer failed', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEmployee = async (emp: EmployeeRecord) => {
    await confirmDelete(async () => {
      await api.deleteEmployee(emp.id);
      if (selectedEmpId === emp.id) setSelectedEmpId(null);
      await onRefresh();
    }, lang);
  };

  return (
    <div className="space-y-6">
      {/* Header, Sub-Navigation & Directory Filters */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo' ? 'ທະບຽນພະນັກງານ & ປະຫວັດການຍ້າຍ' : 'Employee Directory & Transfer History'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {lang === 'lo'
                ? 'ຮອງຮັບການຍ້າຍຫ້ອງການ, ປ່ຽນພະແນກ, ປ່ຽນຕຳແໜ່ງ, ຜູ້ບັງຄັບບັນຊາ ແລະ ສູນນຳເຂົ້າຂໍ້ມູນພະນັກງານ Excel/JSON ແບບມີ Staging.'
                : 'Supports office transfers, department reassignments, position updates, and governed Excel/JSON master employee imports.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setViewTab(viewTab === 'import' ? 'directory' : 'import')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-[#12365B] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>
                {viewTab === 'import'
                  ? lang === 'lo'
                    ? 'ກັບຄືນທະບຽນພະນັກງານ'
                    : 'Back to Directory'
                  : lang === 'lo'
                    ? 'ນຳເຂົ້າພະນັກງານ (Import)'
                    : 'Import Employees'}
              </span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0f3165] text-white whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'lo' ? 'ເພີ່ມພະນັກງານໃໝ່' : 'Add Employee'}</span>
            </button>
          </div>
        </div>

        {/* Sub-tab Switcher: Directory | Import Employees */}
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewTab('directory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewTab === 'directory'
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {lang === 'lo' ? `ທະບຽນພະນັກງານ (${employees.length})` : `Employee Directory (${employees.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setViewTab('import')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewTab === 'import'
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ນຳເຂົ້າຂໍ້ມູນພະນັກງານ (Import Employees)' : 'Import Employees'}</span>
            </button>
          </div>
        </div>

        {viewTab === 'directory' && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'lo' ? 'ຄົ້ນຫາລະຫັດ, ຊື່ ຫຼື ຕຳແໜ່ງ...' : 'Search code, name, or position...'}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມພະແນກ' : 'Filter by department'}
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກພະແນກ (5)' : 'All Departments'}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {lang === 'lo' ? d.nameLo : d.nameEn}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມຫ້ອງການ' : 'Filter by office'}
              value={officeFilter}
              onChange={(e) => setOfficeFilter(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກສະຖານທີ່ຫ້ອງການ' : 'All Office Locations'}</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {viewTab === 'import' ? (
        <EmployeeImportCenter
          lang={lang}
          offices={offices}
          departments={departments}
          api={api}
          onCommitted={onRefresh}
        />
      ) : (
        /* Split View: Directory Table + Historical Assignment Inspector */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredEmployees.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              <p>{lang === 'lo' ? 'ບໍ່ພົບຂໍ້ມູນພະນັກງານໃນທະບຽນ' : 'No employee records found.'}</p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-3 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white"
              >
                {lang === 'lo' ? 'ເພີ່ມພະນັກງານຄົນທຳອິດ' : 'Add First Employee'}
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'Code'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ ແລະ ຕຳແໜ່ງ' : 'Employee & Position'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະແນກ / ຫ້ອງການ' : 'Dept / Office'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredEmployees.map((emp) => {
                    const dept = deptMap.get(emp.departmentId);
                    const office = officeMap.get(emp.officeId);
                    const isSelected = selectedEmpId === emp.id;
                    return (
                      <tr
                        key={emp.id}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-blue-400 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedEmpId(emp.id)}
                            className="hover:underline text-left"
                          >
                            {emp.employeeCode}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedEmpId(emp.id)}
                            className="text-left flex items-center gap-2.5"
                          >
                            {emp.photoDataUrl ? (
                              <img
                                src={emp.photoDataUrl}
                                alt={emp.fullNameLo}
                                className="w-7 h-9 rounded border border-slate-200 dark:border-slate-700 object-cover shrink-0 bg-slate-100"
                              />
                            ) : (
                              <span className="w-7 h-9 rounded border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-center text-slate-400 shrink-0">
                                <UserRound className="w-3.5 h-3.5" />
                              </span>
                            )}
                            <div>
                              <div className="font-medium text-slate-900 dark:text-white">
                                {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {lang === 'lo' ? emp.positionLo : emp.positionEn}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {dept?.code ?? '—'} · {office?.code ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openTransferFor(emp)}
                              aria-label={`Transfer ${emp.employeeCode}`}
                              title={lang === 'lo' ? 'ຍ້າຍພະແນກ/ຫ້ອງການ' : 'Transfer / Reassign'}
                              className="p-1.5 text-slate-500 hover:text-[#12365B] dark:hover:text-blue-400 rounded transition-colors"
                            >
                              <ArrowLeftRight className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEmployee(emp)}
                              aria-label={`Delete employee ${emp.employeeCode}`}
                              className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded transition-colors"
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
        </section>

        {/* Right: Employee Profile & Historical Assignment Timeline */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          {!selectedEmployee ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              <History className="w-6 h-6 mx-auto text-slate-400 mb-2" />
              <p>
                {lang === 'lo'
                  ? 'ເລືອກພະນັກງານຈາກຕາຕະລາງເພື່ອເບິ່ງລາຍລະອຽດ ແລະ ປະຫວັດການຍ້າຍ'
                  : 'Select an employee to inspect profile details and historical assignment timeline.'}
              </p>
            </div>
          ) : (
            <div>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="shrink-0 flex flex-col items-center gap-1.5">
                    <div className="w-[72px] h-[96px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 overflow-hidden flex flex-col items-center justify-center text-slate-400">
                      {selectedEmployee.photoDataUrl ? (
                        <img
                          src={selectedEmployee.photoDataUrl}
                          alt={selectedEmployee.fullNameLo}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <UserRound className="w-6 h-6" />
                          <span className="text-[10px] font-mono mt-0.5">3×4 cm</span>
                        </>
                      )}
                    </div>
                    <input
                      ref={profilePhotoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleProfilePhotoUpdate(selectedEmployee, e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={updatingProfilePhoto}
                      onClick={() => profilePhotoInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-[#2879C5] hover:underline disabled:opacity-50"
                    >
                      <Camera className="w-3 h-3" />
                      <span>
                        {updatingProfilePhoto
                          ? '...'
                          : selectedEmployee.photoDataUrl
                            ? lang === 'lo'
                              ? 'ປ່ຽນຮູບ'
                              : 'Change'
                            : lang === 'lo'
                              ? 'ເພີ່ມຮູບ 3×4'
                              : 'Add 3×4'}
                      </span>
                    </button>
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-blue-400">
                      {selectedEmployee.employeeCode} · v{selectedEmployee.version}
                    </div>
                    <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
                      {lang === 'lo' ? selectedEmployee.fullNameLo : selectedEmployee.fullNameEn}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'lo' ? selectedEmployee.positionLo : selectedEmployee.positionEn}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openTransferFor(selectedEmployee)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0f3165] text-white whitespace-nowrap shrink-0"
                >
                  {lang === 'lo' ? 'ບັນທຶກການຍ້າຍ' : 'Record Transfer'}
                </button>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ພະແນກປັດຈຸບັນ' : 'Current Department'}</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {deptMap.get(selectedEmployee.departmentId)?.code} —{' '}
                    {lang === 'lo'
                      ? deptMap.get(selectedEmployee.departmentId)?.nameLo
                      : deptMap.get(selectedEmployee.departmentId)?.nameEn}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ຫ້ອງການປັດຈຸບັນ' : 'Current Office'}</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {officeMap.get(selectedEmployee.officeId)?.code} —{' '}
                    {lang === 'lo'
                      ? officeMap.get(selectedEmployee.officeId)?.nameLo
                      : officeMap.get(selectedEmployee.officeId)?.nameEn}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ອີເມວ / ໂທລະສັບ' : 'Email / Phone'}</dt>
                  <dd className="mt-0.5 font-mono text-slate-700 dark:text-slate-300 truncate">
                    {selectedEmployee.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ຜູ້ບັງຄັບບັນຊາ' : 'Reporting Manager'}</dt>
                  <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                    {selectedEmployee.reportingManagerId
                      ? (lang === 'lo'
                          ? empMap.get(selectedEmployee.reportingManagerId)?.fullNameLo
                          : empMap.get(selectedEmployee.reportingManagerId)?.fullNameEn) ?? '—'
                      : '—'}
                  </dd>
                </div>
              </dl>

              <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  {lang === 'lo' ? 'ປະຫວັດການມອບໝາຍ ແລະ ການຍ້າຍ' : 'Historical Assignment Timeline'}
                </h3>

                {loadingHistory ? (
                  <p className="mt-3 text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</p>
                ) : assignments.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">
                    {lang === 'lo' ? 'ບໍ່ມີປະຫວັດການຍ້າຍ' : 'No historical assignments yet.'}
                  </p>
                ) : (
                  <ol className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                    {assignments.map((item) => (
                      <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-2 text-xs font-mono">
                          <span className="font-semibold text-[#12365B] dark:text-blue-400">
                            {item.changeType}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {item.effectiveDate} → {item.endDate ?? (lang === 'lo' ? 'ປັດຈຸບັນ' : 'Present')}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-slate-900 dark:text-white">
                          {deptMap.get(item.departmentId)?.code} · {officeMap.get(item.officeId)?.code} —{' '}
                          {lang === 'lo' ? item.positionLo : item.positionEn}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.reason}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          )}
        </section>
        </div>
      )}

      {/* Create Employee Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ເພີ່ມພະນັກງານໃໝ່' : 'Add Employee'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateEmployee}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ເພີ່ມທະບຽນພະນັກງານໃໝ່' : 'Create Employee Record'}
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 3x4 cm Portrait Photo Upload Section */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-col sm:flex-row items-center sm:items-start gap-4">
              <div className="relative w-[90px] h-[120px] shrink-0 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 overflow-hidden flex flex-col items-center justify-center text-slate-400">
                {photoDataUrl ? (
                  <>
                    <img
                      src={photoDataUrl}
                      alt={lang === 'lo' ? 'ຮູບພະນັກງານ 3×4 cm' : 'Employee 3x4 cm photo preview'}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl(null)}
                      aria-label={lang === 'lo' ? 'ລຶບຮູບ 3×4 cm' : 'Remove 3x4 photo'}
                      className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/75 text-white hover:bg-red-600 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </>
                ) : (
                  <>
                    <Camera className="w-6 h-6 text-slate-400 mb-1" />
                    <span className="text-[11px] font-mono font-semibold text-slate-500">3 × 4 cm</span>
                  </>
                )}
              </div>

              <div className="flex-1 text-center sm:text-left space-y-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {lang === 'lo' ? 'ຮູບຕິດບັດພະນັກງານ (ຂະໜາດ 3 × 4 cm)' : 'Employee Portrait Photo (3 × 4 cm)'}
                  </label>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'lo'
                      ? 'ຮອງຮັບໄຟລ໌ JPG, PNG, WebP (≤ 10 MB) — ລະບົບຈະຕັດສັດສ່ວນ 3×4 cm (300×400 px) ໃຫ້ອັດຕະໂນມັດ.'
                      : 'Supports JPG, PNG, WebP (≤ 10 MB) — automatically cropped and sized to exact 3×4 cm (300×400 px).'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <input
                    ref={createPhotoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleCreatePhotoSelected(e)}
                    aria-label={lang === 'lo' ? 'ອັບໂຫຼດຮູບ 3x4 cm' : 'Upload 3x4 cm photo'}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => createPhotoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#12365B] dark:border-sky-500 text-[#12365B] dark:text-sky-300 bg-white dark:bg-slate-900 hover:bg-[#12365B] hover:text-white transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {processingPhoto
                        ? lang === 'lo'
                          ? 'ກຳລັງປັບຂະໜາດ 3×4 cm...'
                          : 'Formatting 3×4 cm...'
                        : photoDataUrl
                          ? lang === 'lo'
                            ? 'ປ່ຽນຮູບ 3×4 cm'
                            : 'Change 3×4 Photo'
                          : lang === 'lo'
                            ? 'ເລືອກຮູບ 3×4 cm'
                            : 'Upload 3×4 Photo'}
                    </span>
                  </button>
                  {photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl(null)}
                      className="px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                    >
                      {lang === 'lo' ? 'ລຶບຮູບ' : 'Remove'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    {lang === 'lo' ? 'ລະຫັດພະນັກງານ *' : 'Employee Code *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextManual = !autoEmpCodeMode;
                      setAutoEmpCodeMode(nextManual);
                      if (nextManual) {
                        setEmpCode(computeNextEmployeeCode(employees.map((e) => e.employeeCode)));
                        api
                          .getNextEmployeeCode()
                          .then((code) => {
                            if (code) setEmpCode(code);
                          })
                          .catch(() => undefined);
                      }
                    }}
                    className="text-[11px] font-medium text-[#2879C5] hover:underline"
                  >
                    {autoEmpCodeMode
                      ? lang === 'lo'
                        ? 'ປ້ອນເອງ'
                        : 'Edit manually'
                      : lang === 'lo'
                        ? 'ໃຊ້ Run Auto'
                        : 'Use Auto'}
                  </button>
                </div>
                <div className="relative">
                  <input
                    required={!autoEmpCodeMode}
                    readOnly={autoEmpCodeMode}
                    value={empCode}
                    onChange={(e) => setEmpCode(e.target.value)}
                    placeholder="LHSE-001"
                    className={`w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 ${
                      autoEmpCodeMode
                        ? 'bg-slate-100 dark:bg-slate-800/80 text-[#12365B] dark:text-sky-300 font-semibold pr-16'
                        : 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white'
                    }`}
                  />
                  {autoEmpCodeMode && (
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-[#12365B]/10 dark:bg-sky-500/20 text-[#12365B] dark:text-sky-300">
                      {loadingNextCode ? '...' : 'AUTO'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {autoEmpCodeMode
                    ? lang === 'lo'
                      ? 'ລະບົບ Run ລະຫັດອັດຕະໂນມັດຕັ້ງແຕ່ LHSE-001 ເປັນຕົ້ນໄປ'
                      : 'Auto-running sequence starting from LHSE-001'
                    : lang === 'lo'
                      ? 'ໂໝດປ້ອນເອງ (ຮູບແບບແນະນຳ: LHSE-001)'
                      : 'Manual mode (recommended format: LHSE-001)'}
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນທີເລີ່ມວຽກ *' : 'Hire Date *'}
                </label>
                <input
                  required
                  type="date"
                  value={hireDate}
                  onChange={(e) => setHireDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ ແລະ ນາມສະກຸນ (ລາວ) *' : 'Full Name (Lao) *'}
                </label>
                <input
                  required
                  value={fullNameLo}
                  onChange={(e) => setFullNameLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ ແລະ ນາມສະກຸນ (ອັງກິດ) *' : 'Full Name (English) *'}
                </label>
                <input
                  required
                  value={fullNameEn}
                  onChange={(e) => setFullNameEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ອີເມວ *' : 'Email *'}
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເບີໂທລະສັບ' : 'Phone'}
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+856 20 ..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກ *' : 'Department *'}
                </label>
                <select
                  required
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
                  {lang === 'lo' ? 'ສະຖານທີ່ຫ້ອງການ *' : 'Office Location *'}
                </label>
                <select
                  required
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
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຕຳແໜ່ງ (ລາວ) *' : 'Position (Lao) *'}
                </label>
                <input
                  required
                  value={positionLo}
                  onChange={(e) => setPositionLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຕຳແໜ່ງ (ອັງກິດ) *' : 'Position (English) *'}
                </label>
                <input
                  required
                  value={positionEn}
                  onChange={(e) => setPositionEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຜູ້ບັງຄັບບັນຊາໂດຍກົງ' : 'Reporting Manager'}
                </label>
                <select
                  value={reportingManagerId}
                  onChange={(e) => setReportingManagerId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? '— ບໍ່ລະບຸ —' : '— None —'}</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0f3165] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ບັນທຶກພະນັກງານ' : 'Create Employee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer / Reassignment Modal */}
      {showTransferModal && selectedEmployee && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ບັນທຶກການຍ້າຍພະນັກງານ' : 'Record Employee Transfer'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowTransferModal(false)}
        >
          <form
            onSubmit={handleSubmitTransfer}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? 'ຍ້າຍຫ້ອງການ / ພະແນກ / ຕຳແໜ່ງ' : 'Transfer / Reassignment'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedEmployee.employeeCode} — {lang === 'lo' ? selectedEmployee.fullNameLo : selectedEmployee.fullNameEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                aria-label="Close transfer modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫ້ອງການໃໝ່ *' : 'New Office *'}
                </label>
                <select
                  required
                  value={tOfficeId}
                  onChange={(e) => setTOfficeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກໃໝ່ *' : 'New Department *'}
                </label>
                <select
                  required
                  value={tDepartmentId}
                  onChange={(e) => setTDepartmentId(e.target.value)}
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
                  {lang === 'lo' ? 'ຕຳແໜ່ງໃໝ່ (ລາວ) *' : 'New Position (Lao) *'}
                </label>
                <input
                  required
                  value={tPositionLo}
                  onChange={(e) => setTPositionLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຕຳແໜ່ງໃໝ່ (ອັງກິດ) *' : 'New Position (English) *'}
                </label>
                <input
                  required
                  value={tPositionEn}
                  onChange={(e) => setTPositionEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຜູ້ບັງຄັບບັນຊາໃໝ່' : 'New Reporting Manager'}
                </label>
                <select
                  value={tManagerId}
                  onChange={(e) => setTManagerId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? '— ບໍ່ລະບຸ —' : '— None —'}</option>
                  {employees
                    .filter((e) => e.id !== selectedEmployee.id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນທີມີຜົນບັງຄັບໃຊ້ *' : 'Effective Date *'}
                </label>
                <input
                  required
                  type="date"
                  value={tEffectiveDate}
                  onChange={(e) => setTEffectiveDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເຫດຜົນການຍ້າຍ/ປ່ຽນແປງ *' : 'Reason for Change *'}
                </label>
                <textarea
                  required
                  rows={2}
                  value={tReason}
                  onChange={(e) => setTReason(e.target.value)}
                  placeholder={lang === 'lo' ? 'ລະບຸຄຳສັ່ງ ຫຼື ເຫດຜົນການຍ້າຍ...' : 'Specify transfer order or reason...'}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0f3165] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ຢືນຢັນການຍ້າຍ' : 'Confirm Transfer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
