import { FormEvent, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Undo2,
  XCircle,
} from 'lucide-react';
import { Language } from '../../../phase0/blueprintData';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../../../phase1/types';
import {
  HolidayCalendarRecord,
  LeaveAdjustmentRecord,
  LeaveBalanceDetailedRecord,
  LeaveBalanceLedgerRecord,
  LeaveRequestDetailedRecord,
} from '../../../phase3/types';
import { CompliantLeaveTypeView } from '../../../phase3/leaveDemoStore';
import { EnterpriseApi } from '../../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../../services/alertService';
import { SectionCard, StatusText } from '../../ui/EnterprisePrimitives';

// ============================================================================
// TAB 3: ຍອດການລາພັກ (LEAVE BALANCES, ENTITLEMENT GENERATION, ADJUSTMENTS & LEDGER)
// ============================================================================

interface BalancesTabProps {
  lang: Language;
  year: number;
  employees: EmployeeRecord[];
  leaveTypes: CompliantLeaveTypeView[];
  balances: LeaveBalanceDetailedRecord[];
  ledger: LeaveBalanceLedgerRecord[];
  adjustments: LeaveAdjustmentRecord[];
  api: EnterpriseApi;
  onReload: () => Promise<void>;
}

export function LeaveBalancesTab({
  lang,
  year,
  employees,
  leaveTypes,
  balances,
  ledger,
  adjustments,
  api,
  onReload,
}: BalancesTabProps) {
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const [filterEmpId, setFilterEmpId] = useState('ALL');
  const [showAdjForm, setShowAdjForm] = useState(false);
  const [adjEmpId, setAdjEmpId] = useState(employees[0]?.id ?? '');
  const [adjTypeId, setAdjTypeId] = useState(leaveTypes[0]?.id ?? '');
  const [adjMode, setAdjMode] = useState<LeaveAdjustmentRecord['adjustmentType']>('OPENING_BALANCE');
  const [adjDays, setAdjDays] = useState('2');
  const [adjReason, setAdjReason] = useState('');
  const [busy, setBusy] = useState(false);

  const filteredBalances = balances.filter((b) => filterEmpId === 'ALL' || b.employeeId === filterEmpId);
  const filteredLedger = ledger.filter((l) => filterEmpId === 'ALL' || l.employeeId === filterEmpId);

  const handleGenerateEntitlements = async () => {
    setBusy(true);
    try {
      const res = await api.generateLeaveEntitlementsV42(year, 'ANNUAL_LEAVE');
      await onReload();
      await alertSuccess(
        `ສ້າງສິດພັກປະຈຳປີ ${year}: ສຳເລັດ ${res.grantedCount}, ບໍ່ຄົບເງື່ອນໄຂ ${res.ineligibleCount}, ລໍຖ້າ HR ກວດ ${res.flaggedHrCount}`,
        `Generated ${year} entitlements: granted=${res.grantedCount}, ineligible=${res.ineligibleCount}, hrCheck=${res.flaggedHrCount}`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to generate entitlements', lang);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createLeaveAdjustmentV42({
        employeeId: adjEmpId || employees[0]?.id,
        leaveTypeId: adjTypeId || leaveTypes[0]?.id,
        leaveYear: year,
        adjustmentType: adjMode,
        deltaDays: Number(adjDays) || 1,
        reason: adjReason.trim(),
      });
      setShowAdjForm(false);
      setAdjReason('');
      await onReload();
      await alertSuccess('ສົ່ງຄຳຂໍປັບປຸງຍອດວັນພັກສຳເລັດ (ລໍຖ້າອະນຸມັດ)', 'Balance adjustment submitted for approval', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to create adjustment', lang);
    }
  };

  const handleDecideAdjustment = async (adj: LeaveAdjustmentRecord, decision: 'APPROVED' | 'REJECTED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: decision === 'APPROVED' ? 'ອະນຸມັດການປັບປຸງຍອດວັນພັກ?' : 'ປະຕິເສດການປັບປຸງຍອດ?',
      titleEn: decision === 'APPROVED' ? 'Approve Balance Adjustment?' : 'Reject Balance Adjustment?',
      textLo: `${adj.adjustmentType} (${adj.deltaDays} ວັນ) — ${adj.reason}`,
      textEn: `${adj.adjustmentType} (${adj.deltaDays}d) — ${adj.reason}`,
      confirmLo: decision === 'APPROVED' ? 'ອະນຸມັດ & ລົງ Ledger' : 'ປະຕິເສດ',
      confirmEn: decision === 'APPROVED' ? 'Approve & Post Ledger' : 'Reject',
      confirmColor: decision === 'APPROVED' ? '#16A34A' : '#DC2626',
      requireReason: decision === 'REJECTED',
      onConfirm: async (reason) => {
        await api.decideLeaveAdjustmentV42(adj.id, decision, reason ?? 'Verified & approved by HR/MD');
        await onReload();
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-slate-600 dark:text-slate-400">{lang === 'lo' ? 'ກັ່ນຕອງພະນັກງານ:' : 'Filter Employee:'}</span>
          <select
            value={filterEmpId}
            onChange={(e) => setFilterEmpId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="ALL">{lang === 'lo' ? `ພະນັກງານທັງໝົດ (${employees.length})` : `All Employees (${employees.length})`}</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeCode} · {lang === 'lo' ? e.fullNameLo : e.fullNameEn}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleGenerateEntitlements}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{lang === 'lo' ? `ສ້າງສິດປະຈຳປີ ${year} (ຕາມເງື່ອນໄຂ)` : `Generate ${year} Entitlements`}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAdjEmpId(employees[0]?.id ?? '');
              setAdjTypeId(leaveTypes[0]?.id ?? '');
              setShowAdjForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'lo' ? 'ນຳເຂົ້າຍອດຍົກມາ / ປັບປຸງຍອດ' : 'Opening Balance / Adjust'}</span>
          </button>
        </div>
      </div>

      {/* Adjustment / Opening Balance Form */}
      {showAdjForm && (
        <SectionCard
          title={lang === 'lo' ? 'ສະເໜີນຳເຂົ້າຍອດຍົກມາ / ປັບປຸງຍອດວັນພັກ (ຕ້ອງມີເຫດຜົນ & ການອະນຸມັດແຍກ)' : 'Opening Balance / Manual Adjustment Request (Reason & SoD Required)'}
        >
          <form onSubmit={handleCreateAdjustment} className="grid grid-cols-1 md:grid-cols-6 gap-3 text-xs items-end">
            <div className="md:col-span-2">
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</label>
              <select value={adjEmpId} onChange={(e) => setAdjEmpId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{e.employeeCode} — {e.fullNameLo}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ປະເພດວັນພັກ' : 'Leave Type'}</label>
              <select value={adjTypeId} onChange={(e) => setAdjTypeId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {leaveTypes.map((lt) => (
                  <option key={lt.id} value={lt.id}>{lang === 'lo' ? lt.nameLo : lt.nameEn}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ປະເພດທຸລະກຳ' : 'Adjustment Type'}</label>
              <select value={adjMode} onChange={(e) => setAdjMode(e.target.value as LeaveAdjustmentRecord['adjustmentType'])} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="OPENING_BALANCE">{lang === 'lo' ? 'ຍອດເລີ່ມຕົ້ນ (Opening)' : 'Opening Balance'}</option>
                <option value="CARRY_FORWARD">{lang === 'lo' ? 'ຍອດຍົກມາ (Carry-Forward)' : 'Carry-Forward'}</option>
                <option value="POSITIVE">{lang === 'lo' ? 'ເພີ່ມຍອດ (+)' : 'Positive Adjustment (+)'}</option>
                <option value="NEGATIVE">{lang === 'lo' ? 'ຫັກຍອດ (-)' : 'Negative Adjustment (-)'}</option>
                <option value="SETTLEMENT_COMPENSATION">{lang === 'lo' ? 'ຊົດເຊີຍວັນພັກຄົງເຫຼືອ' : 'Unused Settlement'}</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ຈຳນວນວັນ' : 'Days'}</label>
              <input type="number" step="0.25" min="0.25" max="90" value={adjDays} onChange={(e) => setAdjDays(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
            </div>
            <div>
              <button type="submit" className="w-full px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold">
                {lang === 'lo' ? 'ສົ່ງຂໍອະນຸມັດ' : 'Submit'}
              </button>
            </div>
            <div className="md:col-span-6">
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ເຫດຜົນປະກອບເອກະສານອ້າງອີງ (ບັງຄັບ ≥ 5 ຕົວອັກສອນ)' : 'Documented Justification (>= 5 chars)'}</label>
              <input
                type="text"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder={lang === 'lo' ? 'ເຊັ່ນ: ອີງຕາມບົດບັນທຶກກວດຍອດ HR ເລກທີ 012/HR-2026...' : 'e.g. Per HR reconciliation memo #012/HR-2026...'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                required
                minLength={5}
              />
            </div>
          </form>
        </SectionCard>
      )}

      {/* Pending Adjustments Approval Queue */}
      {adjustments.filter((a) => a.status === 'PENDING_APPROVAL').length > 0 && (
        <SectionCard title={lang === 'lo' ? 'ຄຳຂໍປັບປຸງຍອດລໍຖ້າອະນຸມັດ (SoD)' : 'Pending Balance Adjustments (SoD)'} noPadding>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {adjustments
              .filter((a) => a.status === 'PENDING_APPROVAL')
              .map((a) => (
                <div key={a.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {empMap.get(a.employeeId)?.fullNameLo ?? a.employeeId} · {a.adjustmentType} ({a.deltaDays}d)
                    </div>
                    <div className="text-slate-500 mt-0.5">{a.reason}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => handleDecideAdjustment(a, 'APPROVED')} className="px-2.5 py-1 rounded bg-[#16A34A] text-white font-medium">
                      {lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}
                    </button>
                    <button type="button" onClick={() => handleDecideAdjustment(a, 'REJECTED')} className="px-2.5 py-1 rounded border border-red-300 text-red-600">
                      {lang === 'lo' ? 'ປະຕິເສດ' : 'Reject'}
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </SectionCard>
      )}

      {/* 8-Category Detailed Balances Table */}
      <SectionCard
        title={lang === 'lo' ? `ຕາຕະລາງຍອດວັນພັກຄົງເຫຼືອ 8 ໝວດ (ປີ ${year})` : `8-Category Leave Balances (${year})`}
        subtitle={lang === 'lo' ? 'Available = Opening + Entitled + Carry-Forward + Manual Adjustments − Used − Approved Future − Pending − Settled/Expired' : 'Derived strictly from append-only leave_balance_ledger'}
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ & ປະເພດ' : 'Employee & Type'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຍອດຕົ້ນປີ' : 'Opening'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ສິດປະຈຳປີ' : 'Entitled'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຍົກມາ' : 'Carry Fwd'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ປັບປຸງ' : 'Adjust'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ລໍຖ້າ' : 'Pending'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ອະນຸມັດລ່ວງໜ້າ' : 'Appr. Future'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ໃຊ້ແລ້ວ' : 'Used'}</th>
                <th className="px-3 py-2.5 text-right font-semibold text-[#12365B] dark:text-sky-400">{lang === 'lo' ? 'ຄົງເຫຼືອໃຊ້ໄດ້' : 'Available'}</th>
                <th className="px-3 py-2.5 text-center font-medium">Ledger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {filteredBalances.map((b) => {
                const emp = empMap.get(b.employeeId);
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {emp ? `${emp.employeeCode} · ${lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}` : b.employeeId}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {lang === 'lo' ? b.leaveTypeNameLo : b.leaveTypeNameEn} ·{' '}
                        <span className={b.eligibilityStatus === 'ELIGIBLE' ? 'text-emerald-600' : 'text-amber-600'}>{b.eligibilityStatus}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{b.openingBalanceDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{b.entitledDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{b.carriedForwardDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{b.manualAdjustmentDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-600">{b.pendingDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-sky-600">{b.approvedFutureDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{b.usedDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-[#16A34A]">{b.availableDays}</td>
                    <td className="px-3 py-2.5 text-center">
                      {b.ledgerReconciled ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                          <ShieldCheck className="w-3.5 h-3.5" /> OK
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono text-red-600">Δ {b.ledgerDeltaDays}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Append-Only Ledger Viewer */}
      <SectionCard
        title={lang === 'lo' ? 'ບັນຊີເຄື່ອນໄຫວຍອດວັນພັກແບບຫ້າມແກ້ໄຂ (Append-Only Leave Balance Ledger)' : 'Immutable Append-Only Leave Balance Ledger'}
        subtitle={lang === 'lo' ? 'ທຸກການເຄື່ອນໄຫວຖືກບັນທຶກພ້ອມ Idempotency Key — ຫ້າມລຶບ ຫຼື ແກ້ໄຂຍ້ອນຫຼັງ' : 'Every balance change recorded with idempotency key — UPDATE/DELETE blocked by DB trigger'}
        noPadding
      >
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-3 py-2 text-left font-medium">{lang === 'lo' ? 'ເວລາ' : 'Timestamp'}</th>
                <th className="px-3 py-2 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ' : 'Employee'}</th>
                <th className="px-3 py-2 text-left font-medium">{lang === 'lo' ? 'ທຸລະກຳ' : 'Entry Type'}</th>
                <th className="px-3 py-2 text-right font-medium">{lang === 'lo' ? 'ປ່ຽນແປງ (ວັນ)' : 'Delta (d)'}</th>
                <th className="px-3 py-2 text-left font-medium">{lang === 'lo' ? 'ເຫດຜົນ / ອ້າງອີງ' : 'Reason'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {filteredLedger.slice(0, 60).map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">{l.createdAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">{empMap.get(l.employeeId)?.employeeCode ?? l.employeeId}</td>
                  <td className="px-3 py-2 font-mono text-[11px]">{l.entryType}</td>
                  <td className={`px-3 py-2 text-right font-mono font-semibold tabular-nums ${Number(l.deltaDays) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {Number(l.deltaDays) > 0 ? `+${l.deltaDays}` : l.deltaDays}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{l.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

// ============================================================================
// TAB 4: ປະຫວັດການລາພັກ (HISTORY, EDIT DRAFT, WITHDRAW, PARTIAL CANCEL & PRINT)
// ============================================================================

interface HistoryTabProps {
  lang: Language;
  employees: EmployeeRecord[];
  requests: LeaveRequestDetailedRecord[];
  api: EnterpriseApi;
  onReload: () => Promise<void>;
  onPrintRequest: (req: LeaveRequestDetailedRecord) => void;
}

export function LeaveHistoryTab({ lang, employees, requests, api, onReload, onPrintRequest }: HistoryTabProps) {
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [editingReq, setEditingReq] = useState<LeaveRequestDetailedRecord | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editReason, setEditReason] = useState('');

  const [partialCancelReq, setPartialCancelReq] = useState<LeaveRequestDetailedRecord | null>(null);
  const [selectedCancelDates, setSelectedCancelDates] = useState<string[]>([]);
  const [cancelReason, setCancelReason] = useState('');

  const filtered = requests.filter((r) => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const emp = empMap.get(r.employeeId);
      const hay = `${r.requestCode} ${r.leaveTypeNameLo} ${r.leaveTypeNameEn} ${emp?.fullNameLo ?? ''} ${emp?.employeeCode ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleSaveDraftUpdate = async (submitNow: boolean) => {
    if (!editingReq) return;
    try {
      await api.updateLeaveDraftV42(editingReq.id, {
        startDate: editStart,
        endDate: editEnd,
        reason: editReason,
        submitNow,
      });
      setEditingReq(null);
      await onReload();
      await alertSuccess(submitNow ? 'ສົ່ງຄຳຂໍລາພັກສຳເລັດ' : 'ບັນທຶກການແກ້ໄຂຮ່າງສຳເລັດ', submitNow ? 'Submitted leave request' : 'Draft updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update draft', lang);
    }
  };

  const handleWithdraw = async (req: LeaveRequestDetailedRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ຖອນຄຳຂໍລາພັກ ${req.requestCode}?`,
      titleEn: `Withdraw Leave Request ${req.requestCode}?`,
      textLo: 'ລະບົບຈະຄືນຍອດ Pending Reservation ເຂົ້າຍອດຄົງເຫຼືອທັນທີ.',
      textEn: 'Pending reservation will be released back to your available balance.',
      confirmLo: 'ຖອນຄຳຂໍ',
      confirmEn: 'Withdraw',
      confirmColor: '#D97706',
      requireReason: true,
      onConfirm: async (reason) => {
        await api.withdrawLeaveRequestV42(req.id, reason ?? 'Withdrawn by requester');
        await onReload();
      },
    });
  };

  const handleConfirmPartialCancel = async (e: FormEvent) => {
    e.preventDefault();
    if (!partialCancelReq) return;
    try {
      await api.decideLeaveRequestV42(partialCancelReq.id, {
        action: 'CANCEL_APPROVED',
        comment: cancelReason.trim(),
        partialCancelDates: selectedCancelDates.length > 0 ? selectedCancelDates : undefined,
        expectedVersion: partialCancelReq.version,
      });
      setPartialCancelReq(null);
      setSelectedCancelDates([]);
      setCancelReason('');
      await onReload();
      await alertSuccess('ຍົກເລີກ ແລະ ຄືນຍອດວັນພັກສຳເລັດ', 'Leave cancellation processed & balance reversed', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to cancel approved leave', lang);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'lo' ? 'ຄົ້ນຫາລະຫັດໃບລາ, ພະນັກງານ, ປະເພດ...' : 'Search request code, employee, leave type...'}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-64"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="ALL">{lang === 'lo' ? 'ທຸກສະຖານະ' : 'All Statuses'}</option>
            {['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'COMPLETED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'].map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>
        <div className="text-slate-500 font-mono">{filtered.length} / {requests.length} {lang === 'lo' ? 'ລາຍການ' : 'records'}</div>
      </div>

      {/* Inline Edit Draft / Returned Panel */}
      {editingReq && (
        <SectionCard title={`${lang === 'lo' ? 'ແກ້ໄຂຄຳຂໍລາພັກ' : 'Edit Leave Request'} ${editingReq.requestCode}`}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ວັນເລີ່ມ' : 'Start Date'}</label>
              <input type="date" value={editStart} onChange={(e) => setEditStart(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ວັນສິ້ນສຸດ' : 'End Date'}</label>
              <input type="date" value={editEnd} onChange={(e) => setEditEnd(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ເຫດຜົນ' : 'Reason'}</label>
              <input type="text" value={editReason} onChange={(e) => setEditReason(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-3">
            <button type="button" onClick={() => setEditingReq(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">
              {lang === 'lo' ? 'ປິດ' : 'Cancel'}
            </button>
            <button type="button" onClick={() => void handleSaveDraftUpdate(false)} className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs">
              {lang === 'lo' ? 'ບັນທຶກຮ່າງ' : 'Save Draft'}
            </button>
            <button type="button" onClick={() => void handleSaveDraftUpdate(true)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#12365B] text-white text-xs font-medium">
              <Send className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ສົ່ງຄຳຂໍອະນຸມັດ' : 'Submit Now'}</span>
            </button>
          </div>
        </SectionCard>
      )}

      {/* Partial / Full Approved Leave Cancellation Panel */}
      {partialCancelReq && (
        <SectionCard title={`${lang === 'lo' ? 'ຍົກເລີກໃບລາພັກທີ່ອະນຸມັດແລ້ວ (ເຕັມ ຫຼື ບາງວັນ)' : 'Cancel Approved Leave (Full or Partial)'} — ${partialCancelReq.requestCode}`}>
          <form onSubmit={handleConfirmPartialCancel} className="space-y-3 text-xs">
            <div className="text-slate-600 dark:text-slate-300">
              {lang === 'lo'
                ? 'ເລືອກສະເພາະວັນທີ່ຕ້ອງການຍົກເລີກ (ຫຼື ບໍ່ຕິກເລີຍເພື່ອຍົກເລີກທັງໝົດ):'
                : 'Select specific counted leave dates for partial cancellation (leave unchecked for full cancellation):'}
            </div>
            <div className="flex flex-wrap gap-2">
              {(partialCancelReq.days ?? [])
                .filter((d) => d.dayStatus === 'COUNTED_LEAVE')
                .map((d) => {
                  const checked = selectedCancelDates.includes(d.workDate);
                  return (
                    <label key={d.workDate} className={`px-2.5 py-1.5 rounded-lg border cursor-pointer font-mono ${checked ? 'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-700 dark:text-red-300' : 'border-slate-300 dark:border-slate-700'}`}>
                      <input
                        type="checkbox"
                        className="mr-1.5"
                        checked={checked}
                        onChange={() =>
                          setSelectedCancelDates((prev) =>
                            prev.includes(d.workDate) ? prev.filter((x) => x !== d.workDate) : [...prev, d.workDate],
                          )
                        }
                      />
                      {d.workDate} ({d.countedDays}d)
                    </label>
                  );
                })}
            </div>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={lang === 'lo' ? 'ລະບຸເຫດຜົນການຍົກເລີກ (ບັງຄັບ)...' : 'Mandatory cancellation reason...'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              required
              minLength={3}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPartialCancelReq(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
                {lang === 'lo' ? 'ປິດ' : 'Close'}
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-red-600 text-white font-semibold">
                {lang === 'lo'
                  ? selectedCancelDates.length > 0
                    ? `ຍົກເລີກບາງວັນ (${selectedCancelDates.length} ວັນ)`
                    : 'ຍົກເລີກທັງໝົດ & ຄືນຍອດ'
                  : selectedCancelDates.length > 0
                    ? `Cancel ${selectedCancelDates.length} Day(s)`
                    : 'Full Cancel & Reverse Balance'}
              </button>
            </div>
          </form>
        </SectionCard>
      )}

      {/* History Table */}
      <SectionCard title={lang === 'lo' ? 'ປະຫວັດຄຳຂໍລາພັກທັງໝົດ' : 'Leave Request History'} noPadding>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'Code'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ພະນັກງານ & ປະເພດ' : 'Employee & Type'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ວັນທີ / ຮູບແບບ' : 'Dates / Mode'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຈຳນວນ' : 'Days'}</th>
                <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ການດຳເນີນການ' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {filtered.map((req) => {
                const emp = empMap.get(req.employeeId);
                return (
                  <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-3 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400 whitespace-nowrap">{req.requestCode}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {emp ? `${emp.employeeCode} · ${lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}` : req.employeeId}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {lang === 'lo' ? req.leaveTypeNameLo : req.leaveTypeNameEn}
                        {req.attachments && req.attachments.length > 0 && (
                          <span className="ml-2 inline-flex items-center gap-0.5 text-purple-600 dark:text-purple-400 font-medium">
                            <Lock className="w-3 h-3" /> {req.attachments.length} doc
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-xs">{req.reason}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                      <div>{req.startDate} → {req.endDate}</div>
                      <div className="text-[10px] text-slate-500">{req.durationMode}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">{req.totalDays} d</td>
                    <td className="px-3 py-2.5 whitespace-nowrap"><StatusText status={req.status} /></td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {(req.status === 'DRAFT' || req.status === 'RETURNED') && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingReq(req);
                              setEditStart(req.startDate);
                              setEditEnd(req.endDate);
                              setEditReason(req.reason);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px]"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>{lang === 'lo' ? 'ແກ້ໄຂ/ສົ່ງ' : 'Edit/Submit'}</span>
                          </button>
                        )}
                        {(req.status === 'SUBMITTED' || req.status === 'UNDER_REVIEW') && (
                          <button
                            type="button"
                            onClick={() => void handleWithdraw(req)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-300 text-amber-700 dark:text-amber-400 text-[11px]"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>{lang === 'lo' ? 'ຖອນຄຳຂໍ' : 'Withdraw'}</span>
                          </button>
                        )}
                        {req.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setPartialCancelReq(req);
                              setSelectedCancelDates([]);
                              setCancelReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-300 text-red-600 text-[11px]"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>{lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintRequest(req)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#12365B]/10 dark:bg-sky-900/40 text-[#12365B] dark:text-sky-300 text-[11px] font-medium"
                        >
                          <Printer className="w-3 h-3" />
                          <span>{lang === 'lo' ? 'ພິມໃບລາ' : 'Print'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

// ============================================================================
// TAB 5: ປະຕິທິນການລາພັກ (TEAM LEAVE CALENDAR & LAO HOLIDAY MANAGER)
// ============================================================================

interface CalendarTabProps {
  lang: Language;
  employees: EmployeeRecord[];
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  requests: LeaveRequestDetailedRecord[];
  holidays: HolidayCalendarRecord[];
  api: EnterpriseApi;
  onReload: () => Promise<void>;
}

export function LeaveCalendarTab({
  lang,
  employees,
  offices,
  requests,
  holidays,
  api,
  onReload,
}: CalendarTabProps) {
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const [viewYear, setViewYear] = useState(2026);
  const [viewMonth, setViewMonth] = useState(4); // 1-12; default April 2026 to showcase Pi Mai Lao + seeded leave
  const [showAddHoliday, setShowAddHoliday] = useState(false);
  const [holDate, setHolDate] = useState('2026-04-17');
  const [holNameLo, setHolNameLo] = useState('');
  const [holNameEn, setHolNameEn] = useState('');
  const [holOfficeId, setHolOfficeId] = useState('');
  const [holNational, setHolNational] = useState(true);

  const monthKey = `${viewYear}-${String(viewMonth).padStart(2, '0')}`;
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
  const firstDow = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay(); // 0=Sun

  const calendarCells = useMemo(() => {
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDow; i++) cells.push({ iso: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: `${monthKey}-${String(d).padStart(2, '0')}`, day: d });
    }
    return cells;
  }, [daysInMonth, firstDow, monthKey]);

  const activeLeaves = useMemo(
    () => requests.filter((r) => ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'COMPLETED'].includes(r.status)),
    [requests],
  );

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setViewMonth(m);
    setViewYear(y);
  };

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createHoliday({
        officeId: holOfficeId || null,
        holidayDate: holDate,
        nameLo: holNameLo.trim(),
        nameEn: holNameEn.trim(),
        isPaidHoliday: true,
        isNational: holNational,
      });
      setShowAddHoliday(false);
      setHolNameLo('');
      setHolNameEn('');
      await onReload();
      await alertSuccess('ເພີ່ມວັນພັກລັດຖະການ/ຊົດເຊີຍສຳເລັດ', 'Holiday added to leave calendar', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to add holiday', lang);
    }
  };

  const monthNamesLo = ['ມັງກອນ', 'ກຸມພາ', 'ມີນາ', 'ເມສາ', 'ພຶດສະພາ', 'ມິຖຸນາ', 'ກໍລະກົດ', 'ສິງຫາ', 'ກັນຍາ', 'ຕຸລາ', 'ພະຈິກ', 'ທັນວາ'];
  const dowLabels = lang === 'lo' ? ['ອາທິດ', 'ຈັນ', 'ອັງຄານ', 'ພຸດ', 'ພະຫັດ', 'ສຸກ', 'ເສົາ'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2">
          <button type="button" onClick={() => shiftMonth(-1)} className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="min-w-[180px] text-center font-semibold text-sm text-[#12365B] dark:text-white">
            {lang === 'lo' ? `ເດືອນ ${monthNamesLo[viewMonth - 1]} ${viewYear}` : `${viewYear}-${String(viewMonth).padStart(2, '0')}`}
          </div>
          <button type="button" onClick={() => shiftMonth(1)} className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
            <ChevronRight className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => { setViewYear(2026); setViewMonth(12); }} className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs">
            {lang === 'lo' ? 'ທັນວາ 2026' : 'Dec 2026'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowAddHoliday((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#12365B] text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{lang === 'lo' ? 'ເພີ່ມວັນພັກລັດຖະການ / ວັນພັກຊົດເຊີຍ' : 'Add Official / Substitute Holiday'}</span>
        </button>
      </div>

      {showAddHoliday && (
        <SectionCard title={lang === 'lo' ? 'ເພີ່ມວັນພັກລັດຖະການ / ວັນພັກຊົດເຊີຍ (ມາດຕາ 54–55)' : 'Add Lao Official / Substitute Holiday (Art. 54–55)'}>
          <form onSubmit={handleAddHoliday} className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs items-end">
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ວັນທີ' : 'Date'}</label>
              <input type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" required />
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ຊື່ວັນພັກ (ລາວ)' : 'Name (Lao)'}</label>
              <input type="text" value={holNameLo} onChange={(e) => setHolNameLo(e.target.value)} placeholder="ວັນພັກຊົດເຊີຍ..." className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" required />
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ຊື່ວັນພັກ (EN)' : 'Name (EN)'}</label>
              <input type="text" value={holNameEn} onChange={(e) => setHolNameEn(e.target.value)} placeholder="Substitute Holiday..." className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" required />
            </div>
            <div>
              <label className="block font-medium mb-1">{lang === 'lo' ? 'ຂອບເຂດຫ້ອງການ' : 'Office Scope'}</label>
              <select value={holOfficeId} onChange={(e) => setHolOfficeId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">{lang === 'lo' ? 'ທັງ 2 ຫ້ອງການ (VTE & HSA)' : 'All Offices (VTE & HSA)'}</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.code} — {o.nameLo}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 whitespace-nowrap">
                <input type="checkbox" checked={holNational} onChange={(e) => setHolNational(e.target.checked)} />
                <span>{lang === 'lo' ? 'ລັດຖະການ' : 'National'}</span>
              </label>
              <button type="submit" className="flex-1 px-3 py-2 rounded-lg bg-[#16A34A] text-white font-semibold">
                {lang === 'lo' ? 'ບັນທຶກ' : 'Save'}
              </button>
            </div>
          </form>
        </SectionCard>
      )}

      {/* Calendar Grid */}
      <SectionCard title={lang === 'lo' ? 'ປະຕິທິນການລາພັກທີມງານ & ວັນພັກລັດຖະການ' : 'Team Leave & Lao Public Holiday Calendar'} noPadding>
        <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-600 dark:text-slate-300">
          {dowLabels.map((d, idx) => (
            <div key={d} className={`px-2 py-2 text-center ${idx === 0 || idx === 6 ? 'text-red-500' : ''}`}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/80 dark:divide-slate-800">
          {calendarCells.map((cell, idx) => {
            if (!cell.iso) return <div key={`empty-${idx}`} className="min-h-[92px] bg-slate-50/40 dark:bg-slate-900/20" />;
            const isWeekend = idx % 7 === 0 || idx % 7 === 6;
            const dayHols = holidays.filter((h) => h.holidayDate === cell.iso);
            const dayLeaves = activeLeaves.filter((r) => cell.iso! >= r.startDate && cell.iso! <= r.endDate);
            return (
              <div key={cell.iso} className={`min-h-[92px] p-1.5 text-[11px] ${isWeekend ? 'bg-slate-50/70 dark:bg-slate-900/40' : ''}`}>
                <div className={`font-mono font-semibold mb-1 ${dayHols.length > 0 ? 'text-amber-600' : isWeekend ? 'text-red-500' : 'text-slate-700 dark:text-slate-300'}`}>
                  {cell.day}
                </div>
                <div className="space-y-1">
                  {dayHols.map((h) => (
                    <div key={h.id} className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 truncate font-medium" title={h.nameLo}>
                      {lang === 'lo' ? h.nameLo : h.nameEn}
                    </div>
                  ))}
                  {dayLeaves.slice(0, 3).map((r) => (
                    <div
                      key={r.id}
                      className={`px-1.5 py-0.5 rounded truncate ${
                        r.status === 'APPROVED' || r.status === 'COMPLETED'
                          ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200'
                          : 'bg-sky-100 dark:bg-sky-900/40 text-sky-900 dark:text-sky-200'
                      }`}
                      title={`${empMap.get(r.employeeId)?.fullNameLo ?? ''} (${r.leaveTypeNameLo})`}
                    >
                      {empMap.get(r.employeeId)?.employeeCode ?? r.requestCode} · {r.leaveTypeCode.replace('_LEAVE', '')}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* Lao Official Holidays List */}
      <SectionCard title={lang === 'lo' ? `ລາຍການວັນພັກລັດຖະການ & ວັນພັກຊົດເຊີຍ (${holidays.length})` : `Configured Lao Official & Substitute Holidays (${holidays.length})`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {holidays.map((h) => (
            <div key={h.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-white truncate">{lang === 'lo' ? h.nameLo : h.nameEn}</div>
                <div className="font-mono text-[11px] text-slate-500">{h.holidayDate} · {h.isNational ? (lang === 'lo' ? 'ວັນພັກລັດຖະການ' : 'National') : (lang === 'lo' ? 'ປະເພນີ/ອົງກອນ' : 'Customary')}</div>
              </div>
              <CalendarIcon className="w-4 h-4 text-amber-500 shrink-0" />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
