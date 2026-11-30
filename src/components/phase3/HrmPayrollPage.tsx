import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  KeyRound,
  Plus,
  Printer,
  Receipt,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { EmployeeRecord } from '../../phase1/types';
import {
  PayrollAdjustmentRecord,
  PayrollItemRecord,
  PayrollPeriodRecord,
  PayrollRunRecord,
  PayrollRunStatus,
  SalaryStructureRecord,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

export type PayrollSubTab = 'payroll' | 'payslips';

interface HrmPayrollPageProps {
  lang: Language;
  initialTab?: PayrollSubTab;
  employees: EmployeeRecord[];
  api: EnterpriseApi;
  onOpenMfa: () => void;
}

const PAYROLL_FLOW: PayrollRunStatus[] = [
  'DRAFT',
  'CALCULATED',
  'HR_REVIEWED',
  'FINANCE_REVIEWED',
  'APPROVED',
  'FINALIZED',
  'PAID',
];

function nextStatusOf(status: PayrollRunStatus): PayrollRunStatus | null {
  const idx = PAYROLL_FLOW.indexOf(status);
  if (idx < 0 || idx >= PAYROLL_FLOW.length - 1) return null;
  return PAYROLL_FLOW[idx + 1];
}

function formatLak(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0 LAK';
  return `${Math.round(n).toLocaleString('en-US')} LAK`;
}

export function HrmPayrollPage({
  lang,
  initialTab = 'payroll',
  employees,
  api,
  onOpenMfa,
}: HrmPayrollPageProps) {
  const [activeTab, setActiveTab] = useState<PayrollSubTab>(initialTab);
  const [structures, setStructures] = useState<SalaryStructureRecord[]>([]);
  const [periods, setPeriods] = useState<PayrollPeriodRecord[]>([]);
  const [runs, setRuns] = useState<PayrollRunRecord[]>([]);
  const [payslips, setPayslips] = useState<PayrollItemRecord[]>([]);
  const [adjustments, setAdjustments] = useState<PayrollAdjustmentRecord[]>([]);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedRun, setSelectedRun] = useState<PayrollRunRecord | null>(null);
  const [selectedPayslip, setSelectedPayslip] = useState<PayrollItemRecord | null>(null);

  // Create Salary Structure Modal
  const [showStructModal, setShowStructModal] = useState(false);
  const [stEmployeeId, setStEmployeeId] = useState(employees[0]?.id ?? '');
  const [stBaseSalary, setStBaseSalary] = useState('7500000');
  const [stAllowance, setStAllowance] = useState('800000');
  const [stSsoCap, setStSsoCap] = useState('4500000');
  const [stSsoEmpRate, setStSsoEmpRate] = useState('5.5');
  const [stSsoErRate, setStSsoErRate] = useState('6.0');

  // Create Payroll Period Modal
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [perYear, setPerYear] = useState(String(new Date().getFullYear()));
  const [perMonth, setPerMonth] = useState(String(new Date().getMonth() + 1));

  // Payroll Adjustment Modal
  const [adjRun, setAdjRun] = useState<PayrollRunRecord | null>(null);
  const [adjEmployeeId, setAdjEmployeeId] = useState(employees[0]?.id ?? '');
  const [adjType, setAdjType] = useState<PayrollAdjustmentRecord['adjustmentType']>('RETRO_EARNING');
  const [adjAmount, setAdjAmount] = useState('250000');
  const [adjReason, setAdjReason] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const load = useCallback(async () => {
    setLoading(true);
    setAccessDeniedMessage(null);
    try {
      const [slipList] = await Promise.all([api.listPayslips()]);
      setPayslips(slipList);
      if (activeTab === 'payroll') {
        try {
          const [stList, perList, runList, adjList] = await Promise.all([
            api.listSalaryStructures(),
            api.listPayrollPeriods(),
            api.listPayrollRuns(),
            api.listPayrollAdjustments(),
          ]);
          setStructures(stList);
          setPeriods(perList);
          setRuns(runList);
          setAdjustments(adjList);
          if (runList.length > 0 && !selectedRun) {
            setSelectedRun(runList[0]);
          }
        } catch (err) {
          setAccessDeniedMessage(err instanceof Error ? err.message : 'Payroll management is restricted to HR/Finance/Executive roles.');
        }
      }
    } catch (err) {
      setAccessDeniedMessage(err instanceof Error ? err.message : 'Access to compensation records is restricted for your role.');
    } finally {
      setLoading(false);
    }
  }, [api, activeTab, selectedRun]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateStructure = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createSalaryStructure({
        employeeId: stEmployeeId || employees[0]?.id,
        effectiveFrom: new Date().toISOString().slice(0, 10),
        baseSalaryLak: stBaseSalary.trim() || '0',
        workingDaysPerMonth: 22,
        workingHoursPerDay: 8,
        ssoCapLak: stSsoCap.trim() || '4500000',
        ssoEmployeeRatePercent: Number(stSsoEmpRate) || 5.5,
        ssoEmployerRatePercent: Number(stSsoErRate) || 6.0,
        components:
          Number(stAllowance) > 0
            ? [
                {
                  componentCode: 'ALW-POS',
                  nameLo: 'ເງິນອຸດໜູນຕຳແໜ່ງ & ນ້ຳມັນ',
                  nameEn: 'Position & Transport Allowance',
                  componentType: 'ALLOWANCE',
                  amountLak: stAllowance.trim(),
                  isTaxable: true,
                  isSsoEligible: false,
                },
              ]
            : [],
      });
      setShowStructModal(false);
      await load();
      await alertSuccess('ບັນທຶກໂຄງສ້າງເງິນເດືອນສຳເລັດ', 'Salary structure saved', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save salary structure', lang);
    }
  };

  const handleCreatePeriod = async (e: FormEvent) => {
    e.preventDefault();
    const y = Number(perYear);
    const m = Number(perMonth);
    const mm = String(m).padStart(2, '0');
    const lastDay = new Date(y, m, 0).getDate();
    try {
      await api.createPayrollPeriod({
        periodYear: y,
        periodMonth: m,
        startDate: `${y}-${mm}-01`,
        endDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
        cutoffDate: `${y}-${mm}-${String(Math.max(25, lastDay - 3)).padStart(2, '0')}`,
        payDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
      });
      setShowPeriodModal(false);
      await load();
      await alertSuccess('ສ້າງງວດເງິນເດືອນສຳເລັດ', 'Payroll period created', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create payroll period', lang);
    }
  };

  const handleCalculateRun = async (period: PayrollPeriodRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ຄິດໄລ່ເງິນເດືອນງວດ ${period.periodCode}?`,
      titleEn: `Calculate Payroll Run for ${period.periodCode}?`,
      textLo: 'ລະບົບຈະຄິດໄລ່ດ້ວຍ BigInt Integer-Cent (Gross, OT, ຂາດວຽກ, SSO, ອາກອນ PIT ຂັ້ນບັນໄດ, Net Pay) ແລະ ສ້າງ Finance GL Journal.',
      textEn: 'Runs exact BigInt integer-cent payroll math (Gross, OT, Unpaid Absence, SSO, Progressive PIT, Net) and generates a balanced Finance GL journal.',
      confirmLo: 'ຄິດໄລ່ເງິນເດືອນ',
      confirmEn: 'Calculate Payroll',
      onConfirm: async () => {
        const res = await api.createPayrollRun({
          payrollPeriodId: period.id,
          idempotencyKey: `run-${period.periodCode}-${Date.now()}`,
        });
        setSelectedRun(res.run);
        await load();
      },
    });
  };

  const handleTransitionRun = async (run: PayrollRunRecord, target: PayrollRunStatus) => {
    const needsStepUp = target === 'APPROVED' || target === 'FINALIZED' || target === 'PAID';
    await confirmWorkflowAction({
      lang,
      titleLo: `ປ່ຽນສະຖານະງວດ ${run.runCode} → ${target}?`,
      titleEn: `Transition ${run.runCode} → ${target}?`,
      textLo: needsStepUp
        ? 'ຂັ້ນຕອນນີ້ບັງຄັບ Separation of Duties (SoD) ແລະ ຕ້ອງຜ່ານ Step-Up MFA (15 ນາທີ). ຫຼັງ FINALIZED ຈະບໍ່ສາມາດແກ້ໄຂໂດຍກົງໄດ້.'
        : 'ຢືນຢັນການກວດສອບຕາມຂັ້ນຕອນ Separation of Duties.',
      textEn: needsStepUp
        ? 'Enforces Separation of Duties (SoD) and requires recent Step-Up MFA verification. FINALIZED runs become immutable.'
        : 'Confirm workflow review transition under Separation of Duties.',
      confirmLo: `ຢືນຢັນ ${target}`,
      confirmEn: `Confirm ${target}`,
      requireReason: target === 'FINALIZED' || target === 'PAID',
      onConfirm: async (notes) => {
        const updated = await api.transitionPayrollRun(run.id, target, notes);
        setSelectedRun(updated);
        await load();
      },
    });
  };

  const handleSubmitAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjRun) return;
    try {
      await api.createPayrollAdjustment(adjRun.id, {
        employeeId: adjEmployeeId || employees[0]?.id,
        adjustmentType: adjType,
        deltaAmountLak: adjAmount.trim(),
        reason: adjReason.trim(),
      });
      setAdjRun(null);
      setAdjReason('');
      await load();
      await alertSuccess('ບັນທຶກລາຍການປັບປຸງເງິນເດືອນ (Adjustment) ສຳເລັດ', 'Immutable payroll adjustment recorded', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to record adjustment', lang);
    }
  };

  const journalPayload = selectedRun?.financeJournalPayloadJson as
    | {
        adapterVersion?: string;
        schemaVersion?: string;
        balanced?: boolean;
        totalDebitLak?: string;
        totalCreditLak?: string;
        entries?: Array<{ accountCode: string; side: 'DEBIT' | 'CREDIT'; labelEn: string; amountLak: string }>;
      }
    | null
    | undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · ລະບົບຄິດໄລ່ເງິນເດືອນ (BigInt · 7-State SoD · Finance GL)' : 'GROUP 02 · PAYROLL ENGINE & SELF-SERVICE PAYSLIPS'}
        title={lang === 'lo' ? 'ລະບົບຄິດໄລ່ເງິນເດືອນ, ອາກອນ PIT, ປະກັນສັງຄົມ & ໃບເງິນເດືອນ' : 'Payroll Engine, Tax/SSO & Employee Payslips'}
        description={
          lang === 'lo'
            ? 'ຄິດໄລ່ດ້ວຍ BigInt Integer-Cent (ບໍ່ມີ Floating-Point Drift), ອັດຕາພາສີ & ປະກັນສັງຄົມຕັ້ງຄ່າໄດ້ໃນ Settings, ຂັ້ນຕອນອະນຸມັດ 7 ຂັ້ນຕອນ + SoD + Step-Up MFA ແລະ ບັນຊີຄູ່ Double-Entry GL.'
            : 'Exact BigInt integer-cent arithmetic, configurable Lao PIT & SSO rates, 7-state approval workflow with Separation of Duties & Step-Up MFA, immutable finalized runs, and balanced Finance GL journal export.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenMfa}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຢືນຢັນ Step-Up MFA' : 'Step-Up MFA'}</span>
            </button>
            {activeTab === 'payroll' && !accessDeniedMessage && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setStEmployeeId(employees[0]?.id ?? '');
                    setShowStructModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ຕັ້ງຄ່າເງິນເດືອນ' : 'Salary Structure'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPeriodModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ສ້າງງວດເງິນເດືອນ' : 'New Period'}</span>
                </button>
              </>
            )}
          </div>
        }
        footer={
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('payroll')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                activeTab === 'payroll'
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຄຸ້ມຄອງງວດເງິນເດືອນ (HR / Finance)' : 'Payroll Engine'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('payslips')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                activeTab === 'payslips'
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? `ໃບເງິນເດືອນ (${payslips.length})` : `Payslips (${payslips.length})`}</span>
            </button>
          </div>
        }
      />

      {accessDeniedMessage && (
        <div className="p-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex items-start gap-3 text-sm text-amber-950 dark:text-amber-200">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              {lang === 'lo' ? 'ຈຳກັດສິດການເຂົ້າເຖິງຂໍ້ມູນເງິນເດືອນ (Separation of Duties)' : 'Compensation Access Restricted (RBAC / SoD)'}
            </div>
            <p className="text-xs mt-1">{accessDeniedMessage}</p>
          </div>
        </div>
      )}

      {/* TAB 1: Payroll Management */}
      {activeTab === 'payroll' && !accessDeniedMessage && (
        <div className="space-y-6">
          {/* Periods & Quick Run Trigger */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard title={lang === 'lo' ? 'ງວດເງິນເດືອນ (Payroll Periods)' : 'Payroll Periods'}>
              {loading ? (
                <div className="text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
              ) : periods.length === 0 ? (
                <div className="text-xs text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີງວດເງິນເດືອນ' : 'No payroll periods created yet.'}</div>
              ) : (
                <div className="space-y-2">
                  {periods.map((per) => (
                    <div key={per.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">{per.periodCode}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {per.startDate} → {per.endDate} · Pay {per.payDate}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusText status={per.status} />
                        <button
                          type="button"
                          onClick={() => handleCalculateRun(per)}
                          className="px-2.5 py-1 text-xs font-medium rounded bg-[#12365B] text-white hover:bg-[#0D2744]"
                        >
                          {lang === 'lo' ? 'ຄິດໄລ່' : 'Run'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard title={lang === 'lo' ? `ໂຄງສ້າງເງິນເດືອນ (${structures.length})` : `Active Salary Structures (${structures.length})`}>
              {structures.length === 0 ? (
                <div className="text-xs text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີໂຄງສ້າງເງິນເດືອນ' : 'No salary structures configured yet.'}</div>
              ) : (
                <div className="space-y-2 text-xs">
                  {structures.slice(0, 6).map((st) => {
                    const emp = empMap.get(st.employeeId);
                    return (
                      <div key={st.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-white">
                            {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : st.employeeId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            SSO {st.ssoEmployeeRatePercent}%/{st.ssoEmployerRatePercent}% (Cap {formatLak(st.ssoCapLak)})
                          </div>
                        </div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatLak(st.baseSalaryLak)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          </div>

          {/* Payroll Runs & 7-State Workflow */}
          <SectionCard title={lang === 'lo' ? 'ງວດຄິດໄລ່ເງິນເດືອນ & 7-State SoD Workflow' : 'Payroll Runs & 7-State SoD Workflow'} noPadding>
            {runs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີງວດຄິດໄລ່ເງິນເດືອນ' : 'No payroll runs calculated yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="px-4 py-3 text-left font-medium">Run Code</th>
                      <th className="px-4 py-3 text-right font-medium">Staff</th>
                      <th className="px-4 py-3 text-right font-medium">Gross Pay</th>
                      <th className="px-4 py-3 text-right font-medium">Tax + SSO</th>
                      <th className="px-4 py-3 text-right font-medium">Net Pay</th>
                      <th className="px-4 py-3 text-left font-medium">State</th>
                      <th className="px-4 py-3 text-right font-medium">Workflow</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {runs.map((run) => {
                      const next = nextStatusOf(run.status);
                      return (
                        <tr
                          key={run.id}
                          onClick={() => setSelectedRun(run)}
                          className={`cursor-pointer ${
                            selectedRun?.id === run.id ? 'bg-sky-50/60 dark:bg-sky-950/20' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{run.runCode}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{run.employeeCount}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatLak(run.totalGrossLak)}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                            {formatLak(Number(run.totalTaxLak) + Number(run.totalSsoEmployeeLak))}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#16A34A] dark:text-emerald-400 tabular-nums">
                            {formatLak(run.totalNetLak)}
                          </td>
                          <td className="px-4 py-3"><StatusText status={run.status} /></td>
                          <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1.5">
                              {next && (
                                <button
                                  type="button"
                                  onClick={() => handleTransitionRun(run, next)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#12365B] text-white hover:bg-[#0D2744]"
                                >
                                  <ArrowRight className="w-3 h-3" />
                                  <span>{next}</span>
                                </button>
                              )}
                              {(run.status === 'FINALIZED' || run.status === 'PAID') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjRun(run);
                                    setAdjEmployeeId(employees[0]?.id ?? '');
                                  }}
                                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700"
                                >
                                  {lang === 'lo' ? '+ ປັບປຸງ' : '+ Adjust'}
                                </button>
                              )}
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

          {/* 7-State Progress + Finance Double-Entry GL Journal Preview */}
          {selectedRun && (
            <SectionCard
              title={`${lang === 'lo' ? 'ບັນຊີຄູ່ Finance GL Journal' : 'Finance GL Double-Entry Journal'} · ${selectedRun.runCode}`}
              subtitle={
                journalPayload
                  ? `Schema ${journalPayload.adapterVersion ?? journalPayload.schemaVersion ?? 'LHSE-FIN-PAYROLL-V1'} · Balanced: ${String(journalPayload.balanced)}`
                  : undefined
              }
            >
              <div className="flex flex-wrap items-center gap-1.5 mb-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                {PAYROLL_FLOW.map((step, idx) => {
                  const curIdx = PAYROLL_FLOW.indexOf(selectedRun.status);
                  const reached = idx <= curIdx;
                  return (
                    <span
                      key={step}
                      className={`px-2 py-1 rounded text-[11px] font-mono ${
                        reached
                          ? 'bg-[#12365B] text-white font-semibold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {idx + 1}. {step}
                    </span>
                  );
                })}
              </div>

              {journalPayload?.entries && journalPayload.entries.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 text-left">GL Account</th>
                        <th className="py-2 text-left">Description</th>
                        <th className="py-2 text-right">Debit (LAK)</th>
                        <th className="py-2 text-right">Credit (LAK)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {journalPayload.entries.map((entry) => (
                        <tr key={`${entry.accountCode}-${entry.side}`}>
                          <td className="py-2 font-semibold text-[#12365B] dark:text-sky-400">{entry.accountCode}</td>
                          <td className="py-2">{entry.labelEn}</td>
                          <td className="py-2 text-right tabular-nums">
                            {entry.side === 'DEBIT' ? formatLak(entry.amountLak) : '—'}
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {entry.side === 'CREDIT' ? formatLak(entry.amountLak) : '—'}
                          </td>
                        </tr>
                      ))}
                      <tr className="font-bold bg-slate-50 dark:bg-slate-800/40">
                        <td className="py-2.5" colSpan={2}>
                          <span className="inline-flex items-center gap-1.5 text-[#16A34A]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            DOUBLE-ENTRY TOTAL (DEBIT === CREDIT)
                          </span>
                        </td>
                        <td className="py-2.5 text-right tabular-nums">{formatLak(journalPayload.totalDebitLak)}</td>
                        <td className="py-2.5 text-right tabular-nums">{formatLak(journalPayload.totalCreditLak)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-slate-500">No GL journal lines attached to this run.</div>
              )}

              {adjustments.filter((a) => a.payrollRunId === selectedRun.id).length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div className="font-semibold mb-2">Post-Finalization Adjustments</div>
                  {adjustments
                    .filter((a) => a.payrollRunId === selectedRun.id)
                    .map((a) => (
                      <div key={a.id} className="flex justify-between font-mono py-1">
                        <span>{a.adjustmentType} · {a.reason}</span>
                        <span>{formatLak(a.deltaAmountLak)}</span>
                      </div>
                    ))}
                </div>
              )}
            </SectionCard>
          )}
        </div>
      )}

      {/* TAB 2: Payslips Viewer & Printable PDF */}
      {activeTab === 'payslips' && !accessDeniedMessage && (
        <SectionCard
          title={lang === 'lo' ? 'ໃບເງິນເດືອນ (Self-Service & Authorized Payslips)' : 'Employee Payslips'}
          noPadding
        >
          {payslips.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {lang === 'lo' ? 'ຍັງບໍ່ມີໃບເງິນເດືອນ' : 'No payslips generated yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="px-4 py-3 text-left font-medium">Payslip No</th>
                    <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                    <th className="px-4 py-3 text-right font-medium">Gross Pay</th>
                    <th className="px-4 py-3 text-right font-medium">SSO + Tax</th>
                    <th className="px-4 py-3 text-right font-medium">Net Pay</th>
                    <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ພິມ PDF' : 'Print'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {payslips.map((slip) => {
                    const emp = empMap.get(slip.employeeId);
                    return (
                      <tr key={slip.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{slip.payslipNo}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : slip.employeeId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            Worked {slip.workedDays}d · OT {slip.verifiedOtHours}h · Unpaid {slip.unpaidLeaveDays}d
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatLak(slip.grossPayLak)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                          {formatLak(Number(slip.ssoEmployeeLak) + Number(slip.incomeTaxLak))}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#16A34A] dark:text-emerald-400 tabular-nums">
                          {formatLak(slip.netPayLak)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPayslip(slip)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span>{lang === 'lo' ? 'ເບິ່ງ / ພິມ' : 'View / Print'}</span>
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

      {/* Printable Payslip Preview Modal (uses window.print(), NEVER window.open) */}
      {selectedPayslip && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setSelectedPayslip(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="font-mono text-xs text-[#2879C5]">LHSE ENTERPRISE · PAYSLIP</div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{selectedPayslip.payslipNo}</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] text-white"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ພິມ / Save PDF' : 'Print / Save PDF'}</span>
                </button>
                <button type="button" onClick={() => setSelectedPayslip(null)} className="p-1 text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-200">EARNINGS</div>
                <div className="flex justify-between"><span>Base Salary</span><span>{formatLak(selectedPayslip.baseSalaryLak)}</span></div>
                <div className="flex justify-between"><span>Allowances</span><span>{formatLak(selectedPayslip.allowancesLak)}</span></div>
                <div className="flex justify-between"><span>Verified OT</span><span>{formatLak(selectedPayslip.overtimeLak)}</span></div>
                <div className="flex justify-between"><span>Bonus</span><span>{formatLak(selectedPayslip.bonusLak)}</span></div>
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 font-bold">
                  <span>Gross Pay</span><span>{formatLak(selectedPayslip.grossPayLak)}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-200">DEDUCTIONS</div>
                <div className="flex justify-between"><span>Absence</span><span>{formatLak(selectedPayslip.absenceDeductionLak)}</span></div>
                <div className="flex justify-between"><span>SSO (Emp)</span><span>{formatLak(selectedPayslip.ssoEmployeeLak)}</span></div>
                <div className="flex justify-between"><span>Income Tax</span><span>{formatLak(selectedPayslip.incomeTaxLak)}</span></div>
                <div className="flex justify-between"><span>Other</span><span>{formatLak(selectedPayslip.otherDeductionsLak)}</span></div>
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 font-bold text-[#DC2626]">
                  <span>Total Deduct</span><span>{formatLak(selectedPayslip.totalDeductionsLak)}</span>
                </div>
              </div>
            </div>
            <div className="p-4 rounded-lg bg-[#12365B] text-white flex items-center justify-between">
              <span className="text-xs font-medium">{lang === 'lo' ? 'ເງິນເດືອນສຸດທິ (NET PAY)' : 'NET PAYABLE AMOUNT'}</span>
              <span className="font-mono text-lg font-bold tabular-nums">{formatLak(selectedPayslip.netPayLak)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Salary Structure Modal */}
      {showStructModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowStructModal(false)}>
          <form onSubmit={handleCreateStructure} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ຕັ້ງຄ່າໂຄງສ້າງເງິນເດືອນ' : 'Configure Salary Structure'}</h2>
              <button type="button" onClick={() => setShowStructModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Employee *</label>
              <select value={stEmployeeId} onChange={(e) => setStEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Base Salary (LAK) *</label>
                <input required type="number" value={stBaseSalary} onChange={(e) => setStBaseSalary(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Allowance (LAK)</label>
                <input type="number" value={stAllowance} onChange={(e) => setStAllowance(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block mb-1 font-medium">SSO Cap (LAK)</label>
                <input type="number" value={stSsoCap} onChange={(e) => setStSsoCap(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Emp SSO %</label>
                <input type="number" step="0.1" value={stSsoEmpRate} onChange={(e) => setStSsoEmpRate(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Er SSO %</label>
                <input type="number" step="0.1" value={stSsoErRate} onChange={(e) => setStSsoErRate(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowStructModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Save</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Period Modal */}
      {showPeriodModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowPeriodModal(false)}>
          <form onSubmit={handleCreatePeriod} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ສ້າງງວດເງິນເດືອນໃໝ່' : 'Create Payroll Period'}</h2>
              <button type="button" onClick={() => setShowPeriodModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Year *</label>
                <input required type="number" value={perYear} onChange={(e) => setPerYear(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Month (1-12) *</label>
                <input required type="number" min={1} max={12} value={perMonth} onChange={(e) => setPerMonth(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowPeriodModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Create Period</button>
            </div>
          </form>
        </div>
      )}

      {/* Post-Finalization Adjustment Modal */}
      {adjRun && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setAdjRun(null)}>
          <form onSubmit={handleSubmitAdjustment} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">Payroll Adjustment · {adjRun.runCode}</h2>
              <button type="button" onClick={() => setAdjRun(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">Employee *</label>
              <select value={adjEmployeeId} onChange={(e) => setAdjEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">Type</label>
                <select value={adjType} onChange={(e) => setAdjType(e.target.value as PayrollAdjustmentRecord['adjustmentType'])} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="RETRO_EARNING">RETRO_EARNING</option>
                  <option value="RETRO_DEDUCTION">RETRO_DEDUCTION</option>
                  <option value="TAX_CORRECTION">TAX_CORRECTION</option>
                  <option value="BONUS_CORRECTION">BONUS_CORRECTION</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Delta Amount (LAK)</label>
                <input required type="number" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">Mandatory Reason *</label>
              <textarea required rows={2} value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjRun(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">Record Adjustment</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
