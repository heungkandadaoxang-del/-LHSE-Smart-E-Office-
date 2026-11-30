import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  GraduationCap,
  HeartHandshake,
  Plane,
  Plus,
  Target,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { EmployeeRecord } from '../../phase1/types';
import {
  BusinessTripRequestRecord,
  PerformanceCycleRecord,
  PerformanceEvaluationRecord,
  TrainingProgramRecord,
  TrainingRecordEntry,
  WelfareRequestRecord,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

export type TalentWelfareTab = 'performance' | 'training' | 'welfare' | 'business-trips';

interface HrmTalentWelfarePageProps {
  lang: Language;
  initialTab?: TalentWelfareTab;
  employees: EmployeeRecord[];
  api: EnterpriseApi;
}

function formatLak(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0 LAK';
  return `${Math.round(n).toLocaleString('en-US')} LAK`;
}

export function HrmTalentWelfarePage({
  lang,
  initialTab = 'performance',
  employees,
  api,
}: HrmTalentWelfarePageProps) {
  const [activeTab, setActiveTab] = useState<TalentWelfareTab>(initialTab);
  const [cycles, setCycles] = useState<PerformanceCycleRecord[]>([]);
  const [evaluations, setEvaluations] = useState<PerformanceEvaluationRecord[]>([]);
  const [programs, setPrograms] = useState<TrainingProgramRecord[]>([]);
  const [trainingRecords, setTrainingRecords] = useState<TrainingRecordEntry[]>([]);
  const [welfare, setWelfare] = useState<WelfareRequestRecord[]>([]);
  const [trips, setTrips] = useState<BusinessTripRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Create modals
  const [showEvalModal, setShowEvalModal] = useState(false);
  const [evCycleId, setEvCycleId] = useState('');
  const [evEmpId, setEvEmpId] = useState(employees[0]?.id ?? '');
  const [evGoalTitle, setEvGoalTitle] = useState('');
  const [evSelfScore, setEvSelfScore] = useState('85');
  const [evNotes, setEvNotes] = useState('');

  const [showProgModal, setShowProgModal] = useState(false);
  const [prTitleLo, setPrTitleLo] = useState('');
  const [prTitleEn, setPrTitleEn] = useState('');
  const [prProvider, setPrProvider] = useState('LHSE Academy');
  const [prStart, setPrStart] = useState(new Date().toISOString().slice(0, 10));
  const [prEnd, setPrEnd] = useState(new Date().toISOString().slice(0, 10));
  const [prHours, setPrHours] = useState('16');
  const [prCost, setPrCost] = useState('1200000');

  const [showWelfareModal, setShowWelfareModal] = useState(false);
  const [wfEmpId, setWfEmpId] = useState(employees[0]?.id ?? '');
  const [wfType, setWfType] = useState('MEDICAL_AID');
  const [wfAmount, setWfAmount] = useState('500000');
  const [wfDesc, setWfDesc] = useState('');

  const [showTripModal, setShowTripModal] = useState(false);
  const [trEmpId, setTrEmpId] = useState(employees[0]?.id ?? '');
  const [trDest, setTrDest] = useState('Hongsa, Xayaboury');
  const [trPurpose, setTrPurpose] = useState('');
  const [trDep, setTrDep] = useState(new Date().toISOString().slice(0, 10));
  const [trRet, setTrRet] = useState(new Date().toISOString().slice(0, 10));
  const [trEst, setTrEst] = useState('2500000');
  const [trPerDiem, setTrPerDiem] = useState('600000');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const progMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cList, eList, pList, tRecs, wList, bList] = await Promise.all([
        api.listPerformanceCycles(),
        api.listPerformanceEvaluations(),
        api.listTrainingPrograms(),
        api.listTrainingRecords(),
        api.listWelfareRequests(),
        api.listBusinessTrips(),
      ]);
      setCycles(cList);
      setEvaluations(eList);
      setPrograms(pList);
      setTrainingRecords(tRecs);
      setWelfare(wList);
      setTrips(bList);
    } catch {
      // keep safe defaults
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateEval = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createPerformanceEvaluation({
        cycleId: evCycleId || cycles[0]?.id,
        employeeId: evEmpId || employees[0]?.id,
        kpiGoalsJson: [
          {
            title: evGoalTitle.trim() || 'Core Operational KPI',
            weightPercent: 100,
            selfScore: Number(evSelfScore) || 80,
            managerScore: 0,
          },
        ],
        selfAssessmentNotes: evNotes.trim(),
      });
      setShowEvalModal(false);
      setEvGoalTitle('');
      setEvNotes('');
      await load();
      await alertSuccess('ສ້າງແບບປະເມີນ KPI ສຳເລັດ', 'KPI evaluation submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create evaluation', lang);
    }
  };

  const handleCreateProgram = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createTrainingProgram({
        titleLo: prTitleLo.trim(),
        titleEn: prTitleEn.trim() || prTitleLo.trim(),
        provider: prProvider.trim(),
        category: 'TECHNICAL',
        startDate: prStart,
        endDate: prEnd,
        durationHours: Number(prHours) || 8,
        costPerSeatLak: prCost.trim() || '0',
        location: 'VTE-HQ Training Room',
      });
      setShowProgModal(false);
      setPrTitleLo('');
      setPrTitleEn('');
      await load();
      await alertSuccess('ເພີ່ມຫຼັກສູດຝຶກອົບຮົມສຳເລັດ', 'Training program created', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create training program', lang);
    }
  };

  const handleCreateWelfare = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createWelfareRequest({
        employeeId: wfEmpId || employees[0]?.id,
        benefitType: wfType,
        amountLak: wfAmount.trim() || '0',
        requestDate: new Date().toISOString().slice(0, 10),
        description: wfDesc.trim(),
      });
      setShowWelfareModal(false);
      setWfDesc('');
      await load();
      await alertSuccess('ຍື່ນຄຳຂໍສະຫວັດດີການສຳເລັດ', 'Welfare request submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to submit welfare request', lang);
    }
  };

  const handleDecideWelfare = async (req: WelfareRequestRecord, status: 'APPROVED' | 'REJECTED' | 'DISBURSED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: `${status} ຄຳຂໍສະຫວັດດີການ ${req.requestCode}?`,
      titleEn: `${status} Welfare Request ${req.requestCode}?`,
      textLo: `ຈຳນວນເງິນ ${formatLak(req.amountLak)}`,
      textEn: `Amount ${formatLak(req.amountLak)}`,
      confirmLo: status,
      confirmEn: status,
      confirmColor: status === 'REJECTED' ? '#DC2626' : '#16A34A',
      requireReason: status === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decideWelfareRequest(req.id, status, reason ?? `Marked ${status}`);
        await load();
      },
    });
  };

  const handleCreateTrip = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createBusinessTrip({
        employeeId: trEmpId || employees[0]?.id,
        destination: trDest.trim(),
        purpose: trPurpose.trim(),
        departureDate: trDep,
        returnDate: trRet,
        estimatedExpenseLak: trEst.trim() || '0',
        perDiemLak: trPerDiem.trim() || '0',
        transportMode: 'COMPANY_VEHICLE',
      });
      setShowTripModal(false);
      setTrPurpose('');
      await load();
      await alertSuccess('ຍື່ນຄຳຂໍເດີນທາງໄປວຽກສຳເລັດ', 'Business trip request submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to submit business trip', lang);
    }
  };

  const handleDecideTrip = async (req: BusinessTripRequestRecord, status: 'APPROVED' | 'REJECTED' | 'COMPLETED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: `${status} ຄຳຂໍໄປວຽກ ${req.requestCode}?`,
      titleEn: `${status} Business Trip ${req.requestCode}?`,
      textLo: `${req.destination} · ງົບຄາດຄະເນ ${formatLak(req.estimatedExpenseLak)}`,
      textEn: `${req.destination} · Est. ${formatLak(req.estimatedExpenseLak)}`,
      confirmLo: status,
      confirmEn: status,
      confirmColor: status === 'REJECTED' ? '#DC2626' : '#16A34A',
      requireReason: status === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decideBusinessTrip(req.id, status, reason ?? `Marked ${status}`, req.estimatedExpenseLak);
        await load();
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · ປະເມີນຜົນງານ, ຝຶກອົບຮົມ, ສະຫວັດດີການ & ການໄປວຽກ' : 'GROUP 02 · PERFORMANCE, TRAINING, WELFARE & BUSINESS TRIPS'}
        title={lang === 'lo' ? 'ພັດທະນາບຸກຄະລາກອນ, ສະຫວັດດີການ & ການເດີນທາງໄປວຽກ' : 'Performance KPI, Training, Welfare & Business Trips'}
        description={
          lang === 'lo'
            ? 'ການປະເມີນຜົນງານ KPI ໂດຍຄົນຈິງ (ບໍ່ມີການຕັດສິນອັດຕະໂນມັດ), ຫຼັກສູດຝຶກອົບຮົມ & ໃບຢັ້ງຢືນ, ການເບີກສະຫວັດດີການ ແລະ ການອະນຸມັດໄປວຽກຕ່າງແຂວງ.'
            : 'Human-driven KPI performance evaluations, training & certificate tracking, employee welfare benefits, and business trip approvals.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'performance' && (
              <button type="button" onClick={() => { setEvCycleId(cycles[0]?.id ?? ''); setEvEmpId(employees[0]?.id ?? ''); setShowEvalModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white">
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ສ້າງປະເມີນ KPI' : 'New KPI Eval'}</span>
              </button>
            )}
            {activeTab === 'training' && (
              <button type="button" onClick={() => setShowProgModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white">
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ເພີ່ມຫຼັກສູດ' : 'Add Program'}</span>
              </button>
            )}
            {activeTab === 'welfare' && (
              <button type="button" onClick={() => { setWfEmpId(employees[0]?.id ?? ''); setShowWelfareModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white">
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ຂໍສະຫວັດດີການ' : 'Request Welfare'}</span>
              </button>
            )}
            {activeTab === 'business-trips' && (
              <button type="button" onClick={() => { setTrEmpId(employees[0]?.id ?? ''); setShowTripModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white">
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ຂໍໄປວຽກ' : 'Request Trip'}</span>
              </button>
            )}
          </div>
        }
        footer={
          <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'performance', icon: Target, lo: `ປະເມີນ KPI (${evaluations.length})`, en: `Performance (${evaluations.length})` },
                { id: 'training', icon: GraduationCap, lo: `ຝຶກອົບຮົມ (${programs.length})`, en: `Training (${programs.length})` },
                { id: 'welfare', icon: HeartHandshake, lo: `ສະຫວັດດີການ (${welfare.length})`, en: `Welfare (${welfare.length})` },
                { id: 'business-trips', icon: Plane, lo: `ໄປວຽກ (${trips.length})`, en: `Trips (${trips.length})` },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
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

      {loading && <div className="text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>}

      {/* Performance KPI */}
      {activeTab === 'performance' && (
        <SectionCard title={lang === 'lo' ? 'ແບບປະເມີນຜົນງານ KPI (Human-Driven Review)' : 'KPI Performance Evaluations'} noPadding>
          {evaluations.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີແບບປະເມີນຜົນງານ' : 'No performance evaluations recorded yet.'}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ເປົ້າໝາຍ KPI' : 'KPI Goals'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຄະແນນ (Self / Sup / Final)' : 'Scores'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {evaluations.map((ev) => {
                    const emp = empMap.get(ev.employeeId);
                    return (
                      <tr key={ev.id}>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                          {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : ev.employeeId}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {(ev.kpiGoalsJson ?? []).map((g) => `${g.title} (${g.weightPercent}%)`).join(' · ') || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {ev.selfScore ?? '—'} / {ev.supervisorScore ?? '—'} / {ev.finalScore ?? '—'}
                        </td>
                        <td className="px-4 py-3"><StatusText status={ev.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* Training */}
      {activeTab === 'training' && (
        <div className="space-y-6">
          <SectionCard title={lang === 'lo' ? 'ຫຼັກສູດຝຶກອົບຮົມ (Training Programs)' : 'Training Programs'} noPadding>
            {programs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຫຼັກສູດຝຶກອົບຮົມ' : 'No training programs yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="px-4 py-3 text-left font-medium">Code</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ຫຼັກສູດ & ສະຖາບັນ' : 'Program & Provider'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ຊົ່ວໂມງ' : 'Dates / Hours'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຄ່າໃຊ້ຈ່າຍ/ຄົນ' : 'Cost/Seat'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {programs.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{p.programCode}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-white">{lang === 'lo' ? p.titleLo : p.titleEn}</div>
                          <div className="text-xs text-slate-500">{p.provider} · {p.location}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{p.startDate} → {p.endDate} ({p.durationHours}h)</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatLak(p.costPerSeatLak)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <SectionCard title={lang === 'lo' ? `ປະຫວັດການຝຶກອົບຮົມ & ໃບຢັ້ງຢືນ (${trainingRecords.length})` : `Employee Training Records (${trainingRecords.length})`} noPadding>
            {trainingRecords.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">{lang === 'lo' ? 'ຍັງບໍ່ມີບັນທຶກການເຂົ້າຮ່ວມ' : 'No employee training records yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-2.5 text-left">Employee</th>
                      <th className="px-4 py-2.5 text-left">Program</th>
                      <th className="px-4 py-2.5 text-left">Certificate No</th>
                      <th className="px-4 py-2.5 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {trainingRecords.map((tr) => (
                      <tr key={tr.id}>
                        <td className="px-4 py-2.5">{empMap.get(tr.employeeId)?.employeeCode ?? tr.employeeId}</td>
                        <td className="px-4 py-2.5">{progMap.get(tr.programId)?.titleEn ?? tr.programId}</td>
                        <td className="px-4 py-2.5">{tr.certificateNo || '—'}</td>
                        <td className="px-4 py-2.5"><StatusText status={tr.completionStatus} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* Welfare */}
      {activeTab === 'welfare' && (
        <SectionCard title={lang === 'lo' ? 'ຄຳຂໍສະຫວັດດີການພະນັກງານ' : 'Employee Welfare Requests'} noPadding>
          {welfare.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍສະຫວັດດີການ' : 'No welfare requests yet.'}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="px-4 py-3 text-left font-medium">Code</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ & ລາຍລະອຽດ' : 'Employee & Benefit'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຈຳນວນເງິນ' : 'Amount'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {welfare.map((w) => {
                    const emp = empMap.get(w.employeeId);
                    return (
                      <tr key={w.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{w.requestCode}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : w.employeeId}
                          </div>
                          <div className="text-xs text-slate-500">{w.benefitType} · {w.description}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">{formatLak(w.amountLak)}</td>
                        <td className="px-4 py-3"><StatusText status={w.status} /></td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {w.status === 'SUBMITTED' && (
                            <div className="inline-flex gap-1.5">
                              <button type="button" onClick={() => handleDecideWelfare(w, 'APPROVED')} className="px-2.5 py-1 text-xs rounded bg-[#16A34A] text-white">Approve</button>
                              <button type="button" onClick={() => handleDecideWelfare(w, 'REJECTED')} className="px-2.5 py-1 text-xs rounded border border-red-300 text-[#DC2626]">Reject</button>
                            </div>
                          )}
                          {w.status === 'APPROVED' && (
                            <button type="button" onClick={() => handleDecideWelfare(w, 'DISBURSED')} className="px-2.5 py-1 text-xs rounded bg-[#12365B] text-white">Disburse</button>
                          )}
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

      {/* Business Trips */}
      {activeTab === 'business-trips' && (
        <SectionCard title={lang === 'lo' ? 'ຄຳຂໍເດີນທາງໄປວຽກຕ່າງແຂວງ / ຕ່າງປະເທດ' : 'Business Trip Requests'} noPadding>
          {trips.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍເດີນທາງໄປວຽກ' : 'No business trip requests yet.'}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="px-4 py-3 text-left font-medium">Code</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ & ຈຸດໝາຍ' : 'Employee & Destination'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ' : 'Dates'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ງົບຄາດຄະເນ' : 'Est. Expense'}</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {trips.map((tr) => {
                    const emp = empMap.get(tr.employeeId);
                    return (
                      <tr key={tr.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{tr.requestCode}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : tr.employeeId}
                          </div>
                          <div className="text-xs text-slate-500">{tr.destination} · {tr.purpose}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{tr.departureDate} → {tr.returnDate}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatLak(tr.estimatedExpenseLak)}</td>
                        <td className="px-4 py-3"><StatusText status={tr.status} /></td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {tr.status === 'SUBMITTED' && (
                            <div className="inline-flex gap-1.5">
                              <button type="button" onClick={() => handleDecideTrip(tr, 'APPROVED')} className="px-2.5 py-1 text-xs rounded bg-[#16A34A] text-white">Approve</button>
                              <button type="button" onClick={() => handleDecideTrip(tr, 'REJECTED')} className="px-2.5 py-1 text-xs rounded border border-red-300 text-[#DC2626]">Reject</button>
                            </div>
                          )}
                          {tr.status === 'APPROVED' && (
                            <button type="button" onClick={() => handleDecideTrip(tr, 'COMPLETED')} className="px-2.5 py-1 text-xs rounded bg-[#12365B] text-white">Complete</button>
                          )}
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

      {/* Modals */}
      {showEvalModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowEvalModal(false)}>
          <form onSubmit={handleCreateEval} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ສ້າງແບບປະເມີນ KPI' : 'New KPI Evaluation'}</h2>
              <button type="button" onClick={() => setShowEvalModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Employee *</label>
              <select value={evEmpId} onChange={(e) => setEvEmpId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">Primary KPI Goal *</label>
              <input required value={evGoalTitle} onChange={(e) => setEvGoalTitle(e.target.value)} placeholder="On-time monthly financial closing" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block mb-1 font-medium">Self Score (0–100)</label>
              <input required type="number" min={0} max={100} value={evSelfScore} onChange={(e) => setEvSelfScore(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block mb-1 font-medium">Self Assessment Notes</label>
              <textarea rows={2} value={evNotes} onChange={(e) => setEvNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowEvalModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Submit</button>
            </div>
          </form>
        </div>
      )}

      {showProgModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowProgModal(false)}>
          <form onSubmit={handleCreateProgram} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ເພີ່ມຫຼັກສູດຝຶກອົບຮົມ' : 'Add Training Program'}</h2>
              <button type="button" onClick={() => setShowProgModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Title (Lao) *</label>
              <input required value={prTitleLo} onChange={(e) => setPrTitleLo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block mb-1 font-medium">Title (English)</label>
              <input value={prTitleEn} onChange={(e) => setPrTitleEn(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Start Date</label>
                <input required type="date" value={prStart} onChange={(e) => setPrStart(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">End Date</label>
                <input required type="date" value={prEnd} onChange={(e) => setPrEnd(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Hours</label>
                <input required type="number" value={prHours} onChange={(e) => setPrHours(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Cost/Seat (LAK)</label>
                <input required type="number" value={prCost} onChange={(e) => setPrCost(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowProgModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Save</button>
            </div>
          </form>
        </div>
      )}

      {showWelfareModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowWelfareModal(false)}>
          <form onSubmit={handleCreateWelfare} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ຍື່ນຄຳຂໍສະຫວັດດີການ' : 'Request Employee Welfare'}</h2>
              <button type="button" onClick={() => setShowWelfareModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Employee *</label>
              <select value={wfEmpId} onChange={(e) => setWfEmpId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Benefit Type</label>
                <select value={wfType} onChange={(e) => setWfType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="MEDICAL_AID">MEDICAL_AID</option>
                  <option value="MATERNITY_GRANT">MATERNITY_GRANT</option>
                  <option value="EDUCATION_SUPPORT">EDUCATION_SUPPORT</option>
                  <option value="BEREAVEMENT_AID">BEREAVEMENT_AID</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Amount (LAK)</label>
                <input required type="number" value={wfAmount} onChange={(e) => setWfAmount(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">Description *</label>
              <textarea required rows={2} value={wfDesc} onChange={(e) => setWfDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowWelfareModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Submit</button>
            </div>
          </form>
        </div>
      )}

      {showTripModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowTripModal(false)}>
          <form onSubmit={handleCreateTrip} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ຍື່ນຄຳຂໍເດີນທາງໄປວຽກ' : 'Request Business Trip'}</h2>
              <button type="button" onClick={() => setShowTripModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Employee *</label>
              <select value={trEmpId} onChange={(e) => setTrEmpId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">Destination *</label>
              <input required value={trDest} onChange={(e) => setTrDest(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Departure</label>
                <input required type="date" value={trDep} onChange={(e) => setTrDep(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Return</label>
                <input required type="date" value={trRet} onChange={(e) => setTrRet(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Est. Expense (LAK)</label>
                <input required type="number" value={trEst} onChange={(e) => setTrEst(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Per Diem (LAK)</label>
                <input required type="number" value={trPerDiem} onChange={(e) => setTrPerDiem(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">Purpose *</label>
              <textarea required rows={2} value={trPurpose} onChange={(e) => setTrPurpose(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTripModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Submit</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
