import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock4, Plus, X, XCircle } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { EmployeeRecord } from '../../phase1/types';
import {
  LeaveBalanceRecord,
  LeavePolicyRecord,
  LeaveRequestRecord,
  LeaveTypeRecord,
  OvertimeRecordEntry,
  OvertimeRequestRecord,
} from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

export type LeaveOtSubTab = 'leave' | 'overtime';

interface HrmLeaveOtPageProps {
  lang: Language;
  initialTab?: LeaveOtSubTab;
  employees: EmployeeRecord[];
  api: EnterpriseApi;
}

export function HrmLeaveOtPage({
  lang,
  initialTab = 'leave',
  employees,
  api,
}: HrmLeaveOtPageProps) {
  const [activeTab, setActiveTab] = useState<LeaveOtSubTab>(initialTab);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeRecord[]>([]);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyRecord[]>([]);
  const [balances, setBalances] = useState<LeaveBalanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [otRequests, setOtRequests] = useState<OvertimeRequestRecord[]>([]);
  const [otRecords, setOtRecords] = useState<OvertimeRecordEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Submit Leave Modal
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [lvEmployeeId, setLvEmployeeId] = useState(employees[0]?.id ?? '');
  const [lvTypeId, setLvTypeId] = useState('');
  const [lvStart, setLvStart] = useState(new Date().toISOString().slice(0, 10));
  const [lvEnd, setLvEnd] = useState(new Date().toISOString().slice(0, 10));
  const [lvHalfDay, setLvHalfDay] = useState(false);
  const [lvReason, setLvReason] = useState('');

  // Submit OT Modal
  const [showOtModal, setShowOtModal] = useState(false);
  const [otEmployeeId, setOtEmployeeId] = useState(employees[0]?.id ?? '');
  const [otDate, setOtDate] = useState(new Date().toISOString().slice(0, 10));
  const [otStart, setOtStart] = useState('17:30');
  const [otEnd, setOtEnd] = useState('20:30');
  const [otHours, setOtHours] = useState('3');
  const [otCategory, setOtCategory] = useState('WEEKDAY_DAY');
  const [otMultiplier, setOtMultiplier] = useState('1.5');
  const [otReason, setOtReason] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const typeMap = useMemo(() => new Map(leaveTypes.map((t) => [t.id, t])), [leaveTypes]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [types, pols, bals, lReqs, oReqs, oRecs] = await Promise.all([
        api.listLeaveTypes(),
        api.listLeavePolicies(),
        api.listLeaveBalances(),
        api.listLeaveRequests(),
        api.listOvertimeRequests(),
        api.listOvertimeRecords(),
      ]);
      setLeaveTypes(types);
      setLeavePolicies(pols);
      setBalances(bals);
      setLeaveRequests(lReqs);
      setOtRequests(oReqs);
      setOtRecords(oRecs);
    } catch {
      // safe defaults
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmitLeave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createLeaveRequest({
        employeeId: lvEmployeeId || employees[0]?.id,
        leaveTypeId: lvTypeId || leaveTypes[0]?.id,
        startDate: lvStart,
        endDate: lvHalfDay ? lvStart : lvEnd,
        isHalfDay: lvHalfDay,
        reason: lvReason.trim(),
      });
      setShowLeaveModal(false);
      setLvReason('');
      await load();
      await alertSuccess('ຍື່ນຄຳຂໍລາພັກສຳເລັດ', 'Leave request submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to submit leave request', lang);
    }
  };

  const handleDecideLeave = async (req: LeaveRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: decision === 'APPROVED' ? `ອະນຸມັດຄຳຂໍລາພັກ ${req.requestCode}?` : `ປະຕິເສດຄຳຂໍລາພັກ ${req.requestCode}?`,
      titleEn: decision === 'APPROVED' ? `Approve Leave ${req.requestCode}?` : `Reject Leave ${req.requestCode}?`,
      textLo:
        decision === 'APPROVED'
          ? `ຕັດຍອດວັນພັກ ${req.totalDays} ວັນ ແລະ ບັນທຶກ Ledger ອັດຕະໂນມັດ (Optimistic Lock v${req.version}).`
          : 'ລະບຸເຫດຜົນການປະຕິເສດ (ບັງຄັບໃສ່).',
      textEn:
        decision === 'APPROVED'
          ? `Deduct ${req.totalDays} days and post ledger transaction (version ${req.version}).`
          : 'Enter mandatory rejection reason.',
      confirmLo: decision === 'APPROVED' ? 'ອະນຸມັດ' : 'ປະຕິເສດ',
      confirmEn: decision === 'APPROVED' ? 'Approve' : 'Reject',
      confirmColor: decision === 'APPROVED' ? '#16A34A' : '#DC2626',
      requireReason: decision === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decideLeaveRequest(req.id, decision, reason ?? 'Approved', req.version);
        await load();
      },
    });
  };

  const handleSubmitOt = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createOvertimeRequest({
        employeeId: otEmployeeId || employees[0]?.id,
        workDate: otDate,
        startTime: otStart,
        endTime: otEnd,
        requestedHours: Number(otHours) || 1,
        rateCategory: otCategory,
        rateMultiplier: Number(otMultiplier) || 1.5,
        reason: otReason.trim(),
      });
      setShowOtModal(false);
      setOtReason('');
      await load();
      await alertSuccess('ຍື່ນຄຳຂໍເຮັດວຽກລ່ວງເວລາ (OT) ສຳເລັດ', 'Overtime request submitted', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to submit OT request', lang);
    }
  };

  const handleDecideOt = async (req: OvertimeRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: decision === 'APPROVED' ? `ອະນຸມັດ & ກວດສອບ OT ${req.requestCode}?` : `ປະຕິເສດ OT ${req.requestCode}?`,
      titleEn: decision === 'APPROVED' ? `Approve & Reconcile OT ${req.requestCode}?` : `Reject OT ${req.requestCode}?`,
      textLo:
        decision === 'APPROVED'
          ? `ລະບົບຈະກວດທຽບ ${req.requestedHours} ຊົ່ວໂມງ (x${req.rateMultiplier}) ກັບບັນທຶກການລົງເວລາຈິງເພື່ອສົ່ງເຂົ້າ Payroll.`
          : 'ລະບຸເຫດຜົນການປະຕິເສດ (ບັງຄັບໃສ່).',
      textEn:
        decision === 'APPROVED'
          ? `Reconciles ${req.requestedHours}h (x${req.rateMultiplier}) against attendance logs for verified payroll calculation.`
          : 'Enter mandatory rejection reason.',
      confirmLo: decision === 'APPROVED' ? 'ອະນຸມັດ OT' : 'ປະຕິເສດ',
      confirmEn: decision === 'APPROVED' ? 'Approve OT' : 'Reject',
      confirmColor: decision === 'APPROVED' ? '#16A34A' : '#DC2626',
      requireReason: decision === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decideOvertimeRequest(req.id, decision, reason ?? 'Verified & approved', true);
        await load();
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · ການລາພັກ, ນະໂຍບາຍວັນພັກ & ການເຮັດວຽກລ່ວງເວລາ (OT)' : 'GROUP 02 · LEAVE LEDGER & OVERTIME RECONCILIATION'}
        title={lang === 'lo' ? 'ລະບົບການລາພັກ, ຍອດຄົງເຫຼືອ & ການເຮັດວຽກລ່ວງເວລາ (OT)' : 'Leave Balances, Policies & Overtime (OT)'}
        description={
          lang === 'lo'
            ? 'ນະໂຍບາຍວັນພັກແບບຕັ້ງຄ່າໄດ້ (Configurable Effective-Dated Policies), ກວດວັນຊ້ອນທັບ & ຕັດວັນພັກລັດຖະການອັດຕະໂນມັດ, ພ້ອມ OT Reconciliation ທຽບກັບບັນທຶກລົງເວລາ.'
            : 'Configurable effective-dated leave policies, holiday/weekend exclusion, overlap detection, ledger-backed balances with optimistic locks, and attendance-reconciled overtime.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLvEmployeeId(employees[0]?.id ?? '');
                setLvTypeId(leaveTypes[0]?.id ?? '');
                setShowLeaveModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຂໍລາພັກ' : 'Request Leave'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOtEmployeeId(employees[0]?.id ?? '');
                setShowOtModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white whitespace-nowrap"
            >
              <Clock4 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຂໍເຮັດວຽກ OT' : 'Request OT'}</span>
            </button>
          </div>
        }
        footer={
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('leave')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                activeTab === 'leave'
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? `ການລາພັກ (${leaveRequests.length})` : `Leave (${leaveRequests.length})`}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('overtime')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                activeTab === 'overtime'
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Clock4 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? `ເຮັດວຽກ OT (${otRequests.length})` : `Overtime (${otRequests.length})`}</span>
            </button>
          </div>
        }
      />

      {activeTab === 'leave' && (
        <div className="space-y-6">
          {/* Configurable Policies & Balances Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard title={lang === 'lo' ? 'ນະໂຍບາຍວັນພັກ (Effective-Dated Policies)' : 'Configured Leave Policies'}>
              <div className="space-y-2 text-xs">
                {leavePolicies.length === 0 ? (
                  <div className="text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີນະໂຍບາຍວັນພັກ' : 'No leave policies configured.'}</div>
                ) : (
                  leavePolicies.map((pol) => {
                    const lt = typeMap.get(pol.leaveTypeId);
                    return (
                      <div key={pol.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {lang === 'lo' ? pol.policyNameLo : pol.policyNameEn}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {lt?.code ?? 'TYPE'} · From {pol.effectiveFrom} · {pol.accrualMethod}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-[#12365B] dark:text-sky-400 whitespace-nowrap">
                          {pol.annualEntitlementDays} d/yr
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </SectionCard>

            <SectionCard title={lang === 'lo' ? 'ຍອດວັນພັກຄົງເຫຼືອ (Leave Balances)' : 'Employee Leave Balances'}>
              <div className="space-y-2 text-xs">
                {balances.length === 0 ? (
                  <div className="text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນຍອດຄົງເຫຼືອ' : 'No leave balances recorded yet.'}</div>
                ) : (
                  balances.slice(0, 8).map((bal) => {
                    const emp = empMap.get(bal.employeeId);
                    const lt = typeMap.get(bal.leaveTypeId);
                    return (
                      <div key={bal.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-medium text-slate-900 dark:text-white">
                            {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : bal.employeeId}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 ml-2">{lt?.code ?? ''} ({bal.leaveYear})</span>
                        </div>
                        <div className="font-mono tabular-nums">
                          <span className="text-[#16A34A] font-semibold">{bal.remainingDays}</span>
                          <span className="text-slate-400"> / {bal.entitledDays} d</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </SectionCard>
          </div>

          {/* Leave Requests Table */}
          <SectionCard title={lang === 'lo' ? 'ລາຍການຄຳຂໍລາພັກ' : 'Leave Requests'} noPadding>
            {loading ? (
              <div className="p-6 text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
            ) : leaveRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍລາພັກ' : 'No leave requests yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'Code'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ & ປະເພດ' : 'Employee & Type'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ຈຳນວນ' : 'Dates / Days'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ອະນຸມັດ' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {leaveRequests.map((req) => {
                      const emp = empMap.get(req.employeeId);
                      const lt = typeMap.get(req.leaveTypeId);
                      return (
                        <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{req.requestCode}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : req.employeeId}
                            </div>
                            <div className="text-xs text-slate-500">{lt ? (lang === 'lo' ? lt.nameLo : lt.nameEn) : req.leaveTypeId} · {req.reason}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                            {req.startDate} → {req.endDate} ({req.totalDays}d)
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap"><StatusText status={req.status} /></td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {req.status === 'SUBMITTED' && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDecideLeave(req, 'APPROVED')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-[#16A34A] text-white"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDecideLeave(req, 'REJECTED')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-red-300 text-[#DC2626]"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>{lang === 'lo' ? 'ປະຕິເສດ' : 'Reject'}</span>
                                </button>
                              </div>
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
        </div>
      )}

      {activeTab === 'overtime' && (
        <div className="space-y-6">
          <SectionCard title={lang === 'lo' ? 'ຄຳຂໍເຮັດວຽກລ່ວງເວລາ (OT Requests)' : 'Overtime Requests'} noPadding>
            {otRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍ OT' : 'No overtime requests yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="px-4 py-3 text-left font-medium">Code</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ເວລາ' : 'Date / Time'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ຊົ່ວໂມງ / ອັດຕາ' : 'Hours / Rate'}</th>
                      <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                      <th className="px-4 py-3 text-right font-medium">{lang === 'lo' ? 'ອະນຸມັດ' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {otRequests.map((req) => {
                      const emp = empMap.get(req.employeeId);
                      return (
                        <tr key={req.id}>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">{req.requestCode}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {emp ? (lang === 'lo' ? emp.fullNameLo : emp.fullNameEn) : req.employeeId}
                            </div>
                            <div className="text-xs text-slate-500">{req.reason}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{req.workDate} · {req.startTime}–{req.endTime}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{req.requestedHours}h · x{req.rateMultiplier}</td>
                          <td className="px-4 py-3"><StatusText status={req.status} /></td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {req.status === 'SUBMITTED' && (
                              <div className="inline-flex gap-1.5">
                                <button type="button" onClick={() => handleDecideOt(req, 'APPROVED')} className="px-2.5 py-1 text-xs rounded bg-[#16A34A] text-white">
                                  {lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}
                                </button>
                                <button type="button" onClick={() => handleDecideOt(req, 'REJECTED')} className="px-2.5 py-1 text-xs rounded border border-red-300 text-[#DC2626]">
                                  {lang === 'lo' ? 'ປະຕິເສດ' : 'Reject'}
                                </button>
                              </div>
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

          <SectionCard title={lang === 'lo' ? 'ບັນທຶກ OT ທີ່ກວດສອບແລ້ວສຳລັບ Payroll (Verified OT Records)' : 'Attendance-Reconciled Verified OT Records'} noPadding>
            {otRecords.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">{lang === 'lo' ? 'ຍັງບໍ່ມີ OT ທີ່ກວດສອບແລ້ວ' : 'No verified OT records yet.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-4 py-2.5 text-left">Employee</th>
                      <th className="px-4 py-2.5 text-right">Approved</th>
                      <th className="px-4 py-2.5 text-right">Actual Attendance</th>
                      <th className="px-4 py-2.5 text-right">Verified for Payroll</th>
                      <th className="px-4 py-2.5 text-left">Multiplier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {otRecords.map((rec) => (
                      <tr key={rec.id}>
                        <td className="px-4 py-2.5">{rec.workDate}</td>
                        <td className="px-4 py-2.5">{empMap.get(rec.employeeId)?.employeeCode ?? rec.employeeId}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{rec.approvedHours}h</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{rec.actualAttendanceOtHours}h</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-[#16A34A] tabular-nums">{rec.verifiedHours}h</td>
                        <td className="px-4 py-2.5">x{rec.rateMultiplier} ({rec.rateCategory})</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* Submit Leave Modal */}
      {showLeaveModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowLeaveModal(false)}>
          <form onSubmit={handleSubmitLeave} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ຍື່ນຄຳຂໍລາພັກ' : 'Submit Leave Request'}</h2>
              <button type="button" onClick={() => setShowLeaveModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ພະນັກງານ *' : 'Employee *'}</label>
              <select value={lvEmployeeId} onChange={(e) => setLvEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ປະເພດການລາພັກ *' : 'Leave Type *'}</label>
              <select value={lvTypeId} onChange={(e) => setLvTypeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {leaveTypes.map((t) => <option key={t.id} value={t.id}>{t.code} — {lang === 'lo' ? t.nameLo : t.nameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1 font-medium">{lang === 'lo' ? 'ວັນເລີ່ມ *' : 'Start Date *'}</label>
                <input required type="date" value={lvStart} onChange={(e) => setLvStart(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">{lang === 'lo' ? 'ວັນສິ້ນສຸດ *' : 'End Date *'}</label>
                <input required type="date" disabled={lvHalfDay} value={lvHalfDay ? lvStart : lvEnd} onChange={(e) => setLvEnd(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono disabled:opacity-50" />
              </div>
            </div>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={lvHalfDay} onChange={(e) => setLvHalfDay(e.target.checked)} />
              <span>{lang === 'lo' ? 'ລາພັກເຄິ່ງມື້ (0.5 ວັນ)' : 'Half-day leave (0.5 day)'}</span>
            </label>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ເຫດຜົນ *' : 'Reason *'}</label>
              <textarea required rows={2} value={lvReason} onChange={(e) => setLvReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowLeaveModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ຍື່ນຄຳຂໍ' : 'Submit'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Submit OT Modal */}
      {showOtModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60" onClick={() => setShowOtModal(false)}>
          <form onSubmit={handleSubmitOt} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">{lang === 'lo' ? 'ຍື່ນຄຳຂໍເຮັດວຽກລ່ວງເວລາ (OT)' : 'Submit Overtime Request'}</h2>
              <button type="button" onClick={() => setShowOtModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ພະນັກງານ *' : 'Employee *'}</label>
              <select value={otEmployeeId} onChange={(e) => setOtEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} — {lang === 'lo' ? e.fullNameLo : e.fullNameEn}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block mb-1 font-medium">Date *</label>
                <input required type="date" value={otDate} onChange={(e) => setOtDate(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Start</label>
                <input required type="time" value={otStart} onChange={(e) => setOtStart(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">End</label>
                <input required type="time" value={otEnd} onChange={(e) => setOtEnd(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block mb-1 font-medium">Hours *</label>
                <input required type="number" step="0.5" min={0.5} value={otHours} onChange={(e) => setOtHours(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Category</label>
                <select value={otCategory} onChange={(e) => setOtCategory(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="WEEKDAY_DAY">WEEKDAY</option>
                  <option value="WEEKDAY_NIGHT">NIGHT</option>
                  <option value="WEEKEND">WEEKEND</option>
                  <option value="HOLIDAY">HOLIDAY</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Rate (x)</label>
                <input required type="number" step="0.1" min={1} value={otMultiplier} onChange={(e) => setOtMultiplier(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
              </div>
            </div>
            <div>
              <label className="block mb-1 font-medium">{lang === 'lo' ? 'ເຫດຜົນ *' : 'Reason *'}</label>
              <textarea required rows={2} value={otReason} onChange={(e) => setOtReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowOtModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#12365B] text-white font-medium">{lang === 'lo' ? 'ຍື່ນຄຳຂໍ OT' : 'Submit OT'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
