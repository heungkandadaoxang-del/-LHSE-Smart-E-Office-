import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  FileText,
  Lock,
  Network,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../../phase1/types';
import {
  EmployeePrivateProfileRecord,
  EmploymentContractRecord,
  PositionRecord,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmDelete } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import {
  DEPUTY_SUPERVISED_CODES,
  LHSE_ORG_DEPARTMENTS,
  LhseOrgChartDiagram,
  OrgSelection,
} from './LhseOrgChartDiagram';

export type OrgSubTab = 'org-chart' | 'positions' | 'contracts';

interface HrmOrgStructurePageProps {
  lang: Language;
  initialTab?: OrgSubTab;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  employees: EmployeeRecord[];
  api: EnterpriseApi;
}

export function HrmOrgStructurePage({
  lang,
  initialTab = 'org-chart',
  offices,
  departments,
  employees,
  api,
}: HrmOrgStructurePageProps) {
  const [activeTab, setActiveTab] = useState<OrgSubTab>(initialTab);
  const [orgSelection, setOrgSelection] = useState<OrgSelection>({ type: 'ALL' });
  const [positions, setPositions] = useState<PositionRecord[]>([]);
  const [contracts, setContracts] = useState<EmploymentContractRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Position Modal
  const [showPosModal, setShowPosModal] = useState(false);
  const [posDeptId, setPosDeptId] = useState(departments[0]?.id ?? '');
  const [posOfficeId, setPosOfficeId] = useState(offices[0]?.id ?? '');
  const [posCode, setPosCode] = useState('');
  const [posTitleLo, setPosTitleLo] = useState('');
  const [posTitleEn, setPosTitleEn] = useState('');
  const [posGrade, setPosGrade] = useState('G4');
  const [posBudget, setPosBudget] = useState('1');
  const [posDesc, setPosDesc] = useState('');

  // Create Contract Modal
  const [showContractModal, setShowContractModal] = useState(false);
  const [ctEmployeeId, setCtEmployeeId] = useState(employees[0]?.id ?? '');
  const [ctPositionId, setCtPositionId] = useState('');
  const [ctType, setCtType] = useState<EmploymentContractRecord['contractType']>('PERMANENT');
  const [ctStart, setCtStart] = useState(new Date().toISOString().slice(0, 10));
  const [ctEnd, setCtEnd] = useState('');
  const [ctSalary, setCtSalary] = useState('');
  const [ctNotes, setCtNotes] = useState('');

  // Encrypted Private Profile Drawer
  const [profileEmp, setProfileEmp] = useState<EmployeeRecord | null>(null);
  const [privateProfile, setPrivateProfile] = useState<EmployeePrivateProfileRecord | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [editNationalId, setEditNationalId] = useState('');
  const [editBankName, setEditBankName] = useState('');
  const [editBankAccount, setEditBankAccount] = useState('');
  const [editSsoNo, setEditSsoNo] = useState('');
  const [editTin, setEditTin] = useState('');
  const [editEmergencyName, setEditEmergencyName] = useState('');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState('');
  const [editTradeUnion, setEditTradeUnion] = useState('');
  const [editYouthUnion, setEditYouthUnion] = useState('');
  const [editEthnicity, setEditEthnicity] = useState('');
  const [editPartyReserve, setEditPartyReserve] = useState('');
  const [editPartyFull, setEditPartyFull] = useState('');
  const [editReligion, setEditReligion] = useState('');
  const [editWomenUnion, setEditWomenUnion] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const posMap = useMemo(() => new Map(positions.map((p) => [p.id, p])), [positions]);

  const orderedFilteredDepartments = useMemo(() => {
    const chartOrder = new Map<string, number>(
      LHSE_ORG_DEPARTMENTS.map((spec, idx) => [spec.code, idx]),
    );
    const sorted = [...departments].sort((a, b) => {
      const ia = chartOrder.get(a.code.toUpperCase()) ?? 99;
      const ib = chartOrder.get(b.code.toUpperCase()) ?? 99;
      return ia - ib || a.code.localeCompare(b.code);
    });
    if (orgSelection.type === 'ALL' || orgSelection.type === 'MD') {
      return sorted;
    }
    if (orgSelection.type === 'DEPUTY') {
      const allowed = new Set(DEPUTY_SUPERVISED_CODES[orgSelection.index]);
      return sorted.filter((d) => allowed.has(d.code.toUpperCase()));
    }
    return sorted.filter((d) => d.code.toUpperCase() === orgSelection.code.toUpperCase());
  }, [departments, orgSelection]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [posList, ctList] = await Promise.all([
        api.listPositions(),
        api.listEmploymentContracts().catch(() => []),
      ]);
      setPositions(posList);
      setContracts(ctList);
    } catch {
      setPositions([]);
      setContracts([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreatePosition = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createPosition({
        departmentId: posDeptId || departments[0]?.id,
        officeId: posOfficeId || null,
        code: posCode.trim().toUpperCase(),
        titleLo: posTitleLo.trim(),
        titleEn: posTitleEn.trim() || posTitleLo.trim(),
        gradeLevel: posGrade.trim() || 'G4',
        headcountBudget: Math.max(1, Number(posBudget) || 1),
        description: posDesc.trim(),
      });
      setShowPosModal(false);
      setPosCode('');
      setPosTitleLo('');
      setPosTitleEn('');
      setPosDesc('');
      await load();
      await alertSuccess('ເພີ່ມຕຳແໜ່ງງານສຳເລັດ', 'Position created successfully', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create position', lang);
    }
  };

  const handleDeletePosition = async (pos: PositionRecord) => {
    await confirmDelete(async () => {
      await api.deletePosition(pos.id);
      await load();
    }, lang);
  };

  const handleCreateContract = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createEmploymentContract({
        employeeId: ctEmployeeId || employees[0]?.id,
        positionId: ctPositionId || null,
        contractType: ctType,
        startDate: ctStart,
        endDate: ctEnd.trim() || null,
        baseSalaryLak: ctSalary.trim() || '0',
        notes: ctNotes.trim(),
      });
      setShowContractModal(false);
      setCtSalary('');
      setCtNotes('');
      setCtEnd('');
      await load();
      await alertSuccess('ບັນທຶກສັນຍາຈ້າງງານສຳເລັດ', 'Employment contract saved', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create contract', lang);
    }
  };

  const openPrivateProfile = async (emp: EmployeeRecord) => {
    setProfileEmp(emp);
    setPrivateProfile(null);
    setProfileError(null);
    setProfileLoading(true);
    try {
      const prof = await api.getEmployeePrivateProfile(emp.id, false);
      setPrivateProfile(prof);
      setEditNationalId('');
      setEditBankName(prof.bankName || '');
      setEditBankAccount('');
      setEditSsoNo(prof.socialSecurityNo || '');
      setEditTin(prof.taxIdentificationNo || '');
      setEditEmergencyName(prof.emergencyContactName || '');
      setEditEmergencyPhone(prof.emergencyContactPhone || '');
      setEditTradeUnion(prof.tradeUnion || '');
      setEditYouthUnion(prof.youthUnion || '');
      setEditEthnicity(prof.ethnicity || '');
      setEditPartyReserve(prof.partyReserve || '');
      setEditPartyFull(prof.partyFull || '');
      setEditReligion(prof.religion || '');
      setEditWomenUnion(prof.womenUnion || '');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Access restricted to HR Officer / Authorized roles.');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleSavePrivateProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!profileEmp) return;
    setSavingProfile(true);
    try {
      const updated = await api.upsertEmployeePrivateProfile(profileEmp.id, {
        ...(editNationalId.trim() ? { nationalId: editNationalId.trim() } : {}),
        bankName: editBankName.trim(),
        ...(editBankAccount.trim() ? { bankAccountNo: editBankAccount.trim() } : {}),
        socialSecurityNo: editSsoNo.trim(),
        taxIdentificationNo: editTin.trim(),
        emergencyContactName: editEmergencyName.trim(),
        emergencyContactPhone: editEmergencyPhone.trim(),
        tradeUnion: editTradeUnion.trim(),
        youthUnion: editYouthUnion.trim(),
        ethnicity: editEthnicity.trim(),
        partyReserve: editPartyReserve.trim(),
        partyFull: editPartyFull.trim(),
        religion: editReligion.trim(),
        womenUnion: editWomenUnion.trim(),
      });
      setPrivateProfile(updated);
      setEditNationalId('');
      setEditBankAccount('');
      await alertSuccess('ເຂົ້າລະຫັດ & ບັນທຶກຂໍ້ມູນສ່ວນຕົວສຳເລັດ', 'Encrypted private profile updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save private profile', lang);
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · ໂຄງສ້າງອົງກອນ, ຕຳແໜ່ງງານ & ສັນຍາຈ້າງ' : 'GROUP 02 · ORG CHART, POSITIONS & EMPLOYMENT CONTRACTS'}
        title={lang === 'lo' ? 'ໂຄງສ້າງອົງກອນ, ຕຳແໜ່ງງານ & ຂໍ້ມູນສັນຍາຈ້າງ' : 'Organization Structure, Positions & Contracts'}
        description={
          lang === 'lo'
            ? 'ຜັງອົງກອນ 5 ພະແນກ & 2 ຫ້ອງການ, ທະບຽນຕຳແໜ່ງງານ, ສັນຍາຈ້າງງານ ແລະ ປະຫວັດສ່ວນຕົວທີ່ເຂົ້າລະຫັດ AES-256-GCM (ຈຳກັດສິດຕາມ RBAC/SoD).'
            : 'Departmental hierarchy tree across 5 departments & 2 offices, job positions registry, employment contracts with salary redaction, and AES-256-GCM encrypted employee private profiles.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPosDeptId(departments[0]?.id ?? '');
                setPosOfficeId(offices[0]?.id ?? '');
                setShowPosModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເພີ່ມຕຳແໜ່ງງານ' : 'Add Position'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCtEmployeeId(employees[0]?.id ?? '');
                setShowContractModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເພີ່ມສັນຍາຈ້າງ' : 'New Contract'}</span>
            </button>
          </div>
        }
        footer={
          <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'org-chart', icon: Network, lo: 'ຜັງອົງກອນ (Org Chart)', en: 'Org Chart' },
                { id: 'positions', icon: Award, lo: `ຕຳແໜ່ງງານ (${positions.length})`, en: `Positions (${positions.length})` },
                { id: 'contracts', icon: FileText, lo: `ສັນຍາຈ້າງງານ (${contracts.length})`, en: `Contracts (${contracts.length})` },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? tab.lo : tab.en}</span>
                </button>
              );
            })}
          </div>
        }
      />

      {/* TAB 1: Interactive 3-Tier LHSE Org Chart */}
      {activeTab === 'org-chart' && (
        <div className="space-y-5">
          <LhseOrgChartDiagram
            lang={lang}
            offices={offices}
            departments={departments}
            positions={positions}
            employees={employees}
            selection={orgSelection}
            onSelect={setOrgSelection}
          />

          {/* Active filter context bar when narrowed to Deputy or Department */}
          {orgSelection.type !== 'ALL' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="font-medium text-[#12365B] dark:text-sky-300">
                {orgSelection.type === 'MD' &&
                  (lang === 'lo'
                    ? 'ກຳລັງສະແດງທຸກພະແນກພາຍໃຕ້ ຜູ້ອຳນວຍການ'
                    : 'Showing all departments under the Managing Director')}
                {orgSelection.type === 'DEPUTY' &&
                  (lang === 'lo'
                    ? `ພະແນກພາຍໃຕ້ການຊີ້ນຳຂອງ ຮອງຜູ້ອຳນວຍການ ທ່ານທີ່ ${orgSelection.index} (${DEPUTY_SUPERVISED_CODES[orgSelection.index].join(' · ')})`
                    : `Departments supervised by Deputy Managing Director ${orgSelection.index} (${DEPUTY_SUPERVISED_CODES[orgSelection.index].join(' · ')})`)}
                {orgSelection.type === 'DEPT' &&
                  (lang === 'lo'
                    ? `ກຳລັງສະແດງລາຍລະອຽດພະແນກ ${orgSelection.code}`
                    : `Showing details for department ${orgSelection.code}`)}
              </div>
              <button
                type="button"
                onClick={() => setOrgSelection({ type: 'ALL' })}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#12365B] dark:hover:text-white underline underline-offset-2"
              >
                {lang === 'lo' ? 'ລ້າງຕົວກອງ' : 'Clear filter'}
              </button>
            </div>
          )}

          <div
            className={`grid grid-cols-1 ${
              orderedFilteredDepartments.length > 1 ? 'lg:grid-cols-2' : ''
            } gap-4`}
          >
            {orderedFilteredDepartments.map((dept) => {
              const deptPositions = positions.filter((p) => p.departmentId === dept.id);
              const deptEmployees = employees.filter((e) => e.departmentId === dept.id);
              return (
                <SectionCard
                  key={dept.id}
                  title={`${dept.code} — ${lang === 'lo' ? dept.nameLo : dept.nameEn}`}
                  subtitle={`${deptPositions.length} ${lang === 'lo' ? 'ຕຳແໜ່ງ' : 'positions'} · ${deptEmployees.length} ${lang === 'lo' ? 'ພະນັກງານ' : 'employees'}`}
                >
                  <div className="space-y-3">
                    {deptPositions.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                          {lang === 'lo' ? 'ຕຳແໜ່ງໃນພະແນກ' : 'Department Positions'}
                        </div>
                        {deptPositions.map((pos) => (
                          <div
                            key={pos.id}
                            className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800"
                          >
                            <div>
                              <span className="font-mono text-[#2879C5] mr-1.5">{pos.code}</span>
                              <span className="font-medium text-slate-900 dark:text-white">
                                {lang === 'lo' ? pos.titleLo : pos.titleEn}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500">
                              {pos.gradeLevel} · Cap {pos.headcountBudget}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                        {lang === 'lo' ? 'ບຸກຄະລາກອນ' : 'Assigned Personnel'}
                      </div>
                      {deptEmployees.length === 0 ? (
                        <div className="text-xs text-slate-400 italic">
                          {lang === 'lo' ? 'ຍັງບໍ່ມີພະນັກງານໃນພະແນກນີ້' : 'No employees assigned yet.'}
                        </div>
                      ) : (
                        deptEmployees.map((emp) => (
                          <div
                            key={emp.id}
                            className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg border border-slate-200/70 dark:border-slate-800"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-white truncate">
                                <span className="font-mono text-slate-500 mr-1.5">{emp.employeeCode}</span>
                                {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {lang === 'lo' ? emp.positionLo : emp.positionEn}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openPrivateProfile(emp)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                            >
                              <Lock className="w-3 h-3" />
                              <span>{lang === 'lo' ? 'ຂໍ້ມູນສ່ວນຕົວ' : 'Private PII'}</span>
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </SectionCard>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: Positions Table */}
      {activeTab === 'positions' && (
        <SectionCard
          title={lang === 'lo' ? 'ທະບຽນຕຳແໜ່ງງານ (Job Positions)' : 'Job Positions Registry'}
          noPadding
        >
          {loading ? (
            <div className="p-6 text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
          ) : positions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {lang === 'lo' ? 'ຍັງບໍ່ມີຕຳແໜ່ງງານ' : 'No job positions defined yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'Code'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ຕຳແໜ່ງ' : 'Position Title'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະແນກ / ຫ້ອງການ' : 'Dept / Office'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລະດັບ / ອັດຕາ' : 'Grade / Cap'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {positions.map((pos) => (
                    <tr key={pos.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                        {pos.code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {lang === 'lo' ? pos.titleLo : pos.titleEn}
                        </div>
                        <div className="text-xs text-slate-500">
                          {lang === 'lo' ? pos.titleEn : pos.titleLo}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-600 dark:text-slate-300">
                        {deptMap.get(pos.departmentId)?.code ?? '—'} / {pos.officeId ? officeMap.get(pos.officeId)?.code ?? '—' : 'ALL'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        {pos.gradeLevel} · {pos.headcountBudget}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeletePosition(pos)}
                          aria-label={`Delete position ${pos.code}`}
                          className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 3: Employment Contracts */}
      {activeTab === 'contracts' && (
        <SectionCard
          title={lang === 'lo' ? 'ທະບຽນສັນຍາຈ້າງງານ (Employment Contracts)' : 'Employment Contracts'}
          subtitle={lang === 'lo' ? 'ເງິນເດືອນພື້ນຖານຈະຖືກປິດບັງອັດຕະໂນມັດສຳລັບຜູ້ໃຊ້ທີ່ບໍ່ມີສິດ (Field-Level RBAC)' : 'Base salary is automatically redacted for unauthorized roles (e.g., IT Admin)'}
          noPadding
        >
          {contracts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {lang === 'lo' ? 'ຍັງບໍ່ມີສັນຍາຈ້າງງານ' : 'No employment contracts recorded yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ເລກທີສັນຍາ' : 'Contract No'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ & ຕຳແໜ່ງ' : 'Employee & Position'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ປະເພດ / ໄລຍະ' : 'Type / Period'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ເງິນເດືອນພື້ນຖານ (LAK)' : 'Base Salary (LAK)'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {contracts.map((ct) => {
                    const emp = empMap.get(ct.employeeId);
                    const pos = ct.positionId ? posMap.get(ct.positionId) : null;
                    return (
                      <tr key={ct.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400 whitespace-nowrap">
                          {ct.contractNo}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : ct.employeeId}
                          </div>
                          <div className="text-xs text-slate-500">
                            {pos ? (lang === 'lo' ? pos.titleLo : pos.titleEn) : emp?.positionLo ?? '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-mono whitespace-nowrap">
                          <div>{ct.contractType}</div>
                          <div className="text-slate-500">
                            {ct.startDate} → {ct.endDate ?? 'Indefinite'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                          {ct.baseSalaryLak === null ? (
                            <span className="text-slate-400">•••• Restricted</span>
                          ) : (
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {Math.round(Number(ct.baseSalaryLak)).toLocaleString('en-US')} LAK
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusText status={ct.status} />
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

      {/* Create Position Modal */}
      {showPosModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowPosModal(false)}
        >
          <form
            onSubmit={handleCreatePosition}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ເພີ່ມຕຳແໜ່ງງານໃໝ່' : 'Create Job Position'}
              </h2>
              <button type="button" onClick={() => setShowPosModal(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລະຫັດຕຳແໜ່ງ *' : 'Position Code *'}
                </label>
                <input
                  required
                  value={posCode}
                  onChange={(e) => setPosCode(e.target.value)}
                  placeholder="POS-HR-02"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລະດັບ / Grade *' : 'Grade Level *'}
                </label>
                <input
                  required
                  value={posGrade}
                  onChange={(e) => setPosGrade(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກ *' : 'Department *'}
                </label>
                <select
                  value={posDeptId}
                  onChange={(e) => setPosDeptId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {lang === 'lo' ? d.nameLo : d.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫ້ອງການ' : 'Office'}
                </label>
                <select
                  value={posOfficeId}
                  onChange={(e) => setPosOfficeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? 'ທັງ 2 ຫ້ອງການ' : 'All Offices'}</option>
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ຕຳແໜ່ງ (ລາວ) *' : 'Title (Lao) *'}
                </label>
                <input
                  required
                  value={posTitleLo}
                  onChange={(e) => setPosTitleLo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ຕຳແໜ່ງ (ອັງກິດ)' : 'Title (English)'}
                </label>
                <input
                  value={posTitleEn}
                  onChange={(e) => setPosTitleEn(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ອັດຕາກຳລັງພົນ' : 'Headcount Budget'}
                </label>
                <input
                  type="number"
                  min={1}
                  value={posBudget}
                  onChange={(e) => setPosBudget(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowPosModal(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white">
                {lang === 'lo' ? 'ບັນທຶກຕຳແໜ່ງ' : 'Save Position'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Contract Modal */}
      {showContractModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowContractModal(false)}
        >
          <form
            onSubmit={handleCreateContract}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ສ້າງສັນຍາຈ້າງງານ' : 'Create Employment Contract'}
              </h2>
              <button type="button" onClick={() => setShowContractModal(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະນັກງານ *' : 'Employee *'}
                </label>
                <select
                  value={ctEmployeeId}
                  onChange={(e) => setCtEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employeeCode} — {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ປະເພດສັນຍາ *' : 'Contract Type *'}
                </label>
                <select
                  value={ctType}
                  onChange={(e) => setCtType(e.target.value as EmploymentContractRecord['contractType'])}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="PERMANENT">PERMANENT</option>
                  <option value="FIXED_TERM">FIXED_TERM</option>
                  <option value="PROBATION">PROBATION</option>
                  <option value="CONSULTANT">CONSULTANT</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຕຳແໜ່ງງານ' : 'Position'}
                </label>
                <select
                  value={ctPositionId}
                  onChange={(e) => setCtPositionId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">—</option>
                  {positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {lang === 'lo' ? p.titleLo : p.titleEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນເລີ່ມຕົ້ນ *' : 'Start Date *'}
                </label>
                <input
                  required
                  type="date"
                  value={ctStart}
                  onChange={(e) => setCtStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວັນໝົດອາຍຸ (ຖ້າມີ)' : 'End Date (Optional)'}
                </label>
                <input
                  type="date"
                  value={ctEnd}
                  onChange={(e) => setCtEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເງິນເດືອນພື້ນຖານ (LAK) *' : 'Base Salary (LAK) *'}
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={ctSalary}
                  onChange={(e) => setCtSalary(e.target.value)}
                  placeholder="6500000"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ໝາຍເຫດ' : 'Notes'}
                </label>
                <textarea
                  rows={2}
                  value={ctNotes}
                  onChange={(e) => setCtNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowContractModal(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white">
                {lang === 'lo' ? 'ບັນທຶກສັນຍາ' : 'Save Contract'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Encrypted Private Profile Modal */}
      {profileEmp && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setProfileEmp(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="font-mono text-xs text-[#2879C5]">{profileEmp.employeeCode} · AES-256-GCM PII</div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? profileEmp.fullNameLo : profileEmp.fullNameEn}
                </h2>
              </div>
              <button type="button" onClick={() => setProfileEmp(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {profileLoading ? (
              <div className="text-xs text-slate-500 py-6 text-center">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading encrypted profile...'}</div>
            ) : profileError ? (
              <div className="p-4 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <div className="font-semibold">
                    {lang === 'lo' ? 'ການເຂົ້າເຖິງຖືກຈຳກັດຕາມນະໂຍບາຍ Field-Level RBAC' : 'Field-Level Access Restricted'}
                  </div>
                  <p className="mt-1">{profileError}</p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSavePrivateProfile} className="space-y-3 text-xs">
                {privateProfile && (
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                    <div>National ID: {privateProfile.nationalIdMasked || '—'}</div>
                    <div>Bank Account: {privateProfile.bankAccountMasked || '—'}</div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'lo' ? 'ເລກບັດປະຈຳຕົວ (ເຂົ້າລະຫັດໃໝ່)' : 'National ID (Set/Update Encrypted)'}
                    </label>
                    <input
                      value={editNationalId}
                      onChange={(e) => setEditNationalId(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'lo' ? 'ທະນາຄານ (Bank)' : 'Bank Name'}
                    </label>
                    <input
                      value={editBankName}
                      onChange={(e) => setEditBankName(e.target.value)}
                      placeholder="BCEL"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'lo' ? 'ເລກບັນຊີທະນາຄານ (ເຂົ້າລະຫັດໃໝ່)' : 'Bank Account No (Encrypted)'}
                    </label>
                    <input
                      value={editBankAccount}
                      onChange={(e) => setEditBankAccount(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'lo' ? 'ເລກປະກັນສັງຄົມ (SSO)' : 'Social Security No'}
                    </label>
                    <input
                      value={editSsoNo}
                      onChange={(e) => setEditSsoNo(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'lo' ? 'ເລກປະຈຳຕົວຜູ້ເສຍອາກອນ (TIN)' : 'Tax ID (TIN)'}
                    </label>
                    <input
                      value={editTin}
                      onChange={(e) => setEditTin(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'lo' ? 'ຜູ້ຕິດຕໍ່ສຸກເສີນ & ເບີໂທ' : 'Emergency Contact'}
                    </label>
                    <div className="flex gap-2">
                      <input
                        value={editEmergencyName}
                        onChange={(e) => setEditEmergencyName(e.target.value)}
                        placeholder="Name"
                        className="w-1/2 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        value={editEmergencyPhone}
                        onChange={(e) => setEditEmergencyPhone(e.target.value)}
                        placeholder="020..."
                        className="w-1/2 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                  </div>
                </div>
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {lang === 'lo'
                      ? 'ຂໍ້ມູນອົງການຈັດຕັ້ງ & ພື້ນຖານ (ອະນຸຍາດໂດຍ Admin)'
                      : 'Mass Organizations & Demographics (Admin-Approved)'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ຊົນເຜົ່າ' : 'Ethnicity'}
                      </label>
                      <input
                        value={editEthnicity}
                        onChange={(e) => setEditEthnicity(e.target.value)}
                        placeholder={lang === 'lo' ? 'ຕົວຢ່າງ: ລາວລຸ່ມ' : 'e.g. Lao Loum'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ສາສະໜາ' : 'Religion'}
                      </label>
                      <input
                        value={editReligion}
                        onChange={(e) => setEditReligion(e.target.value)}
                        placeholder={lang === 'lo' ? 'ຕົວຢ່າງ: ພຸດ' : 'e.g. Buddhist'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ກຳມະບານ' : 'Trade Union'}
                      </label>
                      <input
                        value={editTradeUnion}
                        onChange={(e) => setEditTradeUnion(e.target.value)}
                        placeholder={lang === 'lo' ? 'ສະຖານະ ຫຼື ວັນທີເຂົ້າກຳມະບານ' : 'Status or join date'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ຊາວໜຸ່ມ' : 'Youth Union'}
                      </label>
                      <input
                        value={editYouthUnion}
                        onChange={(e) => setEditYouthUnion(e.target.value)}
                        placeholder={lang === 'lo' ? 'ສະຖານະ ຫຼື ວັນທີເຂົ້າຊາວໜຸ່ມ' : 'Status or join date'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ແມ່ຍິງ' : 'Women Union'}
                      </label>
                      <input
                        value={editWomenUnion}
                        onChange={(e) => setEditWomenUnion(e.target.value)}
                        placeholder={lang === 'lo' ? 'ສະຖານະ ຫຼື ວັນທີເຂົ້າແມ່ຍິງ' : 'Status or join date'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ພັກສຳຮອງ' : 'Reserve Party'}
                      </label>
                      <input
                        value={editPartyReserve}
                        onChange={(e) => setEditPartyReserve(e.target.value)}
                        placeholder={lang === 'lo' ? 'ວັນທີເຂົ້າພັກສຳຮອງ ຫຼື ສະຖານະ' : 'Date or status'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'lo' ? 'ພັກສົມບູນ' : 'Full Party'}
                      </label>
                      <input
                        value={editPartyFull}
                        onChange={(e) => setEditPartyFull(e.target.value)}
                        placeholder={lang === 'lo' ? 'ວັນທີເຂົ້າພັກສົມບູນ ຫຼື ສະຖານະ' : 'Date or status'}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setProfileEmp(null)}
                    className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    {lang === 'lo' ? 'ປິດ' : 'Close'}
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white disabled:opacity-60"
                  >
                    {lang === 'lo' ? 'ເຂົ້າລະຫັດ & ບັນທຶກ' : 'Encrypt & Save'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
