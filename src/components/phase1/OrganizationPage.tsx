import { FormEvent, useState } from 'react';
import { Building2, Plus, Trash2 } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, OfficeRecord } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmDelete } from '../../services/alertService';

interface OrganizationPageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

export function OrganizationPage({
  lang,
  offices,
  departments,
  api,
  onRefresh,
}: OrganizationPageProps) {
  const [activeSubTab, setActiveSubTab] = useState<'departments' | 'offices'>('departments');
  const [showAddForm, setShowAddForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Office Form State
  const [officeCode, setOfficeCode] = useState('');
  const [officeNameLo, setOfficeNameLo] = useState('');
  const [officeNameEn, setOfficeNameEn] = useState('');
  const [provinceLo, setProvinceLo] = useState('');
  const [provinceEn, setProvinceEn] = useState('');
  const [roleSummaryLo, setRoleSummaryLo] = useState('');
  const [roleSummaryEn, setRoleSummaryEn] = useState('');

  // Department Form State
  const [deptCode, setDeptCode] = useState('');
  const [deptNameLo, setDeptNameLo] = useState('');
  const [deptNameEn, setDeptNameEn] = useState('');
  const [focusLo, setFocusLo] = useState('');
  const [focusEn, setFocusEn] = useState('');
  const [headcountTarget, setHeadcountTarget] = useState('10');
  const [primaryOfficeId, setPrimaryOfficeId] = useState('');

  const officeMap = new Map(offices.map((o) => [o.id, o]));

  const handleCreateOffice = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createOffice({
        code: officeCode.trim(),
        nameLo: officeNameLo.trim(),
        nameEn: officeNameEn.trim(),
        provinceLo: provinceLo.trim(),
        provinceEn: provinceEn.trim(),
        addressLo: provinceLo.trim(),
        addressEn: provinceEn.trim(),
        roleSummaryLo: roleSummaryLo.trim(),
        roleSummaryEn: roleSummaryEn.trim(),
      });
      setOfficeCode('');
      setOfficeNameLo('');
      setOfficeNameEn('');
      setProvinceLo('');
      setProvinceEn('');
      setRoleSummaryLo('');
      setRoleSummaryEn('');
      setShowAddForm(false);
      await onRefresh();
      await alertSuccess('ເພີ່ມຫ້ອງການສຳເລັດ', 'Office created successfully', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create office', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateDepartment = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createDepartment({
        code: deptCode.trim(),
        nameLo: deptNameLo.trim(),
        nameEn: deptNameEn.trim(),
        focusLo: focusLo.trim(),
        focusEn: focusEn.trim(),
        headcountTarget: Number(headcountTarget) || 10,
        officeId: primaryOfficeId || null,
      });
      setDeptCode('');
      setDeptNameLo('');
      setDeptNameEn('');
      setFocusLo('');
      setFocusEn('');
      setHeadcountTarget('10');
      setPrimaryOfficeId('');
      setShowAddForm(false);
      await onRefresh();
      await alertSuccess('ເພີ່ມພະແນກສຳເລັດ', 'Department created successfully', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create department', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOffice = async (id: string) => {
    await confirmDelete(async () => {
      await api.deleteOffice(id);
      await onRefresh();
    }, lang);
  };

  const handleDeleteDepartment = async (id: string) => {
    await confirmDelete(async () => {
      await api.deleteDepartment(id);
      await onRefresh();
    }, lang);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo' ? 'ຂໍ້ມູນຫຼັກໂຄງສ້າງອົງກອນ LHSE' : 'LHSE Organization Master Data'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {lang === 'lo'
                ? 'ພະແນກ (Departments) ແລະ ສະຖານທີ່ຫ້ອງການ (Office Locations) ແມ່ນ Entity ແຍກກັນຢ່າງຊັດເຈນ ເພື່ອຮອງຮັບການຍ້າຍພະນັກງານຂ້າມສາຂາ.'
                : 'Departments and Office Locations are strictly separated organizational entities to support cross-office staffing and historical transfers.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0f3165] text-white whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>
              {activeSubTab === 'departments'
                ? lang === 'lo'
                  ? 'ເພີ່ມພະແນກໃໝ່'
                  : 'Add Department'
                : lang === 'lo'
                  ? 'ເພີ່ມຫ້ອງການໃໝ່'
                  : 'Add Office'}
            </span>
          </button>
        </div>

        <div className="mt-5 inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'departments'}
            onClick={() => {
              setActiveSubTab('departments');
              setShowAddForm(false);
            }}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeSubTab === 'departments'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'lo' ? `ພະແນກ (${departments.length})` : `Departments (${departments.length})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'offices'}
            onClick={() => {
              setActiveSubTab('offices');
              setShowAddForm(false);
            }}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeSubTab === 'offices'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'lo' ? `ສະຖານທີ່ຫ້ອງການ (${offices.length})` : `Office Locations (${offices.length})`}
          </button>
        </div>
      </div>

      {/* Add Department Form */}
      {showAddForm && activeSubTab === 'departments' && (
        <form
          onSubmit={handleCreateDepartment}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ສ້າງພະແນກໃໝ່' : 'Create Department'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ລະຫັດພະແນກ *' : 'Department Code *'}
              </label>
              <input
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="e.g. OPS-SAFE"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊື່ພາສາລາວ *' : 'Lao Name *'}
              </label>
              <input
                required
                value={deptNameLo}
                onChange={(e) => setDeptNameLo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊື່ພາສາອັງກິດ *' : 'English Name *'}
              </label>
              <input
                required
                value={deptNameEn}
                onChange={(e) => setDeptNameEn(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ແຜນກຳລັງພົນ' : 'Headcount Target'}
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={headcountTarget}
                onChange={(e) => setHeadcountTarget(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຫ້ອງການຫຼັກ' : 'Primary Office'}
              </label>
              <select
                value={primaryOfficeId}
                onChange={(e) => setPrimaryOfficeId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              >
                <option value="">{lang === 'lo' ? '— ທຸກຫ້ອງການ —' : '— Multi-office —'}</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ພາລະບົດບາດຫຼັກ (ລາວ)' : 'Primary Focus (Lao)'}
              </label>
              <input
                value={focusLo}
                onChange={(e) => setFocusLo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0f3165] disabled:opacity-60"
            >
              {lang === 'lo' ? 'ບັນທຶກພະແນກ' : 'Save Department'}
            </button>
          </div>
        </form>
      )}

      {/* Add Office Form */}
      {showAddForm && activeSubTab === 'offices' && (
        <form
          onSubmit={handleCreateOffice}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ສ້າງສະຖານທີ່ຫ້ອງການໃໝ່' : 'Create Office Location'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ລະຫັດຫ້ອງການ *' : 'Office Code *'}
              </label>
              <input
                required
                value={officeCode}
                onChange={(e) => setOfficeCode(e.target.value)}
                placeholder="e.g. LPB-SITE"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊື່ຫ້ອງການ (ລາວ) *' : 'Office Name (Lao) *'}
              </label>
              <input
                required
                value={officeNameLo}
                onChange={(e) => setOfficeNameLo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊື່ຫ້ອງການ (ອັງກິດ) *' : 'Office Name (English) *'}
              </label>
              <input
                required
                value={officeNameEn}
                onChange={(e) => setOfficeNameEn(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ແຂວງ (ລາວ) *' : 'Province (Lao) *'}
              </label>
              <input
                required
                value={provinceLo}
                onChange={(e) => setProvinceLo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ແຂວງ (ອັງກິດ) *' : 'Province (English) *'}
              </label>
              <input
                required
                value={provinceEn}
                onChange={(e) => setProvinceEn(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ບົດບາດຫ້ອງການ (ລາວ)' : 'Role Summary (Lao)'}
              </label>
              <input
                value={roleSummaryLo}
                onChange={(e) => {
                  setRoleSummaryLo(e.target.value);
                  if (!roleSummaryEn) setRoleSummaryEn(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0f3165] disabled:opacity-60"
            >
              {lang === 'lo' ? 'ບັນທຶກຫ້ອງການ' : 'Save Office'}
            </button>
          </div>
        </form>
      )}

      {/* Tables */}
      {activeSubTab === 'departments' ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'Code'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ພະແນກ' : 'Department Name'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຫ້ອງການຫຼັກ' : 'Primary Office'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ແຜນຄົນ' : 'Target'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {departments.map((dept) => {
                  const primary = dept.officeId ? officeMap.get(dept.officeId) : null;
                  return (
                    <tr key={dept.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#12365B] dark:text-blue-400 whitespace-nowrap">
                        {dept.code}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {lang === 'lo' ? dept.nameLo : dept.nameEn}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {lang === 'lo' ? dept.focusLo : dept.focusEn}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {primary ? primary.code : 'ALL'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                        {dept.headcountTarget}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteDepartment(dept.id)}
                          aria-label={`Delete department ${dept.code}`}
                          className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded transition-colors"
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
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {offices.map((office) => (
            <article
              key={office.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Building2 className="w-4 h-4 text-[#12365B] dark:text-blue-400" />
                    <span className="font-mono font-semibold text-[#12365B] dark:text-blue-400">
                      {office.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{lang === 'lo' ? office.provinceLo : office.provinceEn}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteOffice(office.id)}
                    aria-label={`Delete office ${office.code}`}
                    className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? office.nameLo : office.nameEn}
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  {lang === 'lo' ? office.roleSummaryLo : office.roleSummaryEn}
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{lang === 'lo' ? office.addressLo : office.addressEn}</span>
                <span className="font-mono text-[#059669]">{office.status}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
