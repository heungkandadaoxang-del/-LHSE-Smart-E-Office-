import { FormEvent, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Landmark, Plus, RefreshCw, Wallet, XCircle } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, OfficeRecord } from '../../phase1/types';
import {
  BankAccountRecord,
  BudgetRecord,
  CashAdvanceRecord,
  CashTransactionRecord,
  ChartOfAccountRecord,
  FiscalYearRecord,
  PaymentRecord,
  PaymentRequestRecord,
} from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type TreasuryTab = 'banks' | 'payments' | 'budgets';

interface TreasuryBudgetPageProps {
  lang: Language;
  initialTab?: TreasuryTab;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onOpenMfa: () => void;
}

export function TreasuryBudgetPage({
  lang,
  initialTab = 'banks',
  offices,
  departments,
  api,
  onOpenMfa,
}: TreasuryBudgetPageProps) {
  const [tab, setTab] = useState<TreasuryTab>(initialTab);
  const [banks, setBanks] = useState<BankAccountRecord[]>([]);
  const [cashTxns, setCashTxns] = useState<CashTransactionRecord[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [advances, setAdvances] = useState<CashAdvanceRecord[]>([]);
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [accounts, setAccounts] = useState<ChartOfAccountRecord[]>([]);
  const [fiscalYears, setFiscalYears] = useState<FiscalYearRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Bank form
  const [bankCode, setBankCode] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccName, setBankAccName] = useState('');
  const [bankAccNum, setBankAccNum] = useState('');
  const [bankOfficeId, setBankOfficeId] = useState('');
  const [bankOpening, setBankOpening] = useState('0');

  // Payment Request form
  const [payeeName, setPayeeName] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payPurpose, setPayPurpose] = useState('');

  // Budget form
  const [budCode, setBudCode] = useState('');
  const [budNameLo, setBudNameLo] = useState('');
  const [budFyId, setBudFyId] = useState('');
  const [budDeptId, setBudDeptId] = useState('');
  const [budAccId, setBudAccId] = useState('');
  const [budLineName, setBudLineName] = useState('');
  const [budAmount, setBudAmount] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [b, ct, pr, py, adv, bg, coa, per] = await Promise.all([
        api.listBankAccounts(),
        api.listCashTransactions(),
        api.listPaymentRequests(),
        api.listPayments(),
        api.listCashAdvances(),
        api.listBudgets(),
        api.listChartOfAccounts(),
        api.listAccountingPeriods(),
      ]);
      setBanks(b);
      setCashTxns(ct);
      setPaymentRequests(pr);
      setPayments(py);
      setAdvances(adv);
      setBudgets(bg);
      setAccounts(coa);
      setFiscalYears(per.fiscalYears);
      if (!budFyId && per.fiscalYears.length > 0) setBudFyId(per.fiscalYears[0].id);
      if (!budAccId && coa.length > 0) setBudAccId(coa[0].id);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load treasury & budget data', lang);
    } finally {
      setLoading(false);
    }
  }, [api, lang, budFyId, budAccId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateBank = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createBankAccount({
        accountCode: bankCode,
        bankName,
        accountNameLo: bankAccName,
        accountNameEn: bankAccName,
        accountNumberRaw: bankAccNum,
        officeId: bankOfficeId || null,
        openingBalance: bankOpening,
      });
      setBankCode('');
      setBankName('');
      setBankAccName('');
      setBankAccNum('');
      await alertSuccess('ເພີ່ມບັນຊີທະນາຄານ (Encrypted) ສຳເລັດ', 'Bank account registered with encrypted account number', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to register bank account', lang);
    }
  };

  const handleCreatePaymentRequest = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createPaymentRequest({ payeeName, requestedAmount: payAmount, purpose: payPurpose });
      setPayeeName('');
      setPayAmount('');
      setPayPurpose('');
      await alertSuccess('ສົ່ງຄຳຂໍເບີກຈ່າຍສຳເລັດ', 'Payment request submitted for approval', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to submit payment request', lang);
    }
  };

  const handleDecidePayment = async (req: PaymentRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    await confirmWorkflowAction({
      lang,
      titleLo: `${decision === 'APPROVED' ? 'ອະນຸມັດ' : 'ປະຕິເສດ'} ຄຳຂໍຈ່າຍ ${req.requestNumber}?`,
      titleEn: `${decision} payment request ${req.requestNumber}?`,
      textLo: 'ລະບົບບັງຄັບ Separation of Duties (ຜູ້ຂໍ ≠ ຜູ້ອະນຸມັດ) ແລະ Step-Up MFA.',
      textEn: 'Enforces Requester ≠ Approver SoD and Step-Up MFA.',
      confirmLo: decision === 'APPROVED' ? 'ອະນຸມັດ' : 'ປະຕິເສດ',
      confirmEn: decision,
      confirmColor: decision === 'REJECTED' ? '#DC2626' : '#16A34A',
      requireReason: decision === 'REJECTED',
      onConfirm: async (reason) => {
        try {
          await api.decidePaymentRequest(req.id, decision, reason);
          await loadAll();
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.toLowerCase().includes('mfa')) onOpenMfa();
          throw err;
        }
      },
    });
  };

  const handleConfirmDisbursement = async (req: PaymentRequestRecord) => {
    if (banks.length === 0) {
      await alertError(lang === 'lo' ? 'ກະລຸນາເພີ່ມບັນຊີທະນາຄານກ່ອນຢືນຢັນການຈ່າຍ' : 'Please register a bank account first.', lang);
      return;
    }
    await confirmWorkflowAction({
      lang,
      titleLo: `ຢືນຢັນການໂອນຈ່າຍ ${req.requestNumber}?`,
      titleEn: `Confirm Disbursement for ${req.requestNumber}?`,
      textLo: `ລະບຸເລກອ້າງອີງທະນາຄານ (Bank Ref). ຜູ້ຢືນຢັນຈ່າຍຕ້ອງບໍ່ແມ່ນຜູ້ຂໍ/ຜູ້ອະນຸມັດ.`,
      textEn: 'Provide bank transfer reference. Confirmer must be independent under SoD + Step-Up MFA.',
      confirmLo: 'ຢືນຢັນຈ່າຍເງິນ',
      confirmEn: 'Confirm Disbursement',
      requireReason: true,
      onConfirm: async (bankRef) => {
        await api.confirmPaymentDisbursement({
          paymentRequestId: req.id,
          bankAccountId: banks[0].id,
          paymentDate: new Date().toISOString().slice(0, 10),
          bankReferenceNo: bankRef ?? `REF-${Date.now()}`,
        });
        await loadAll();
      },
    });
  };

  const handleCreateBudget = async (e: FormEvent) => {
    e.preventDefault();
    if (!budFyId || !budAccId) {
      await alertError(lang === 'lo' ? 'ກະລຸນາສ້າງສົກປີ ແລະ ຜັງບັນຊີກ່ອນ' : 'Create a Fiscal Year and COA account first.', lang);
      return;
    }
    try {
      await api.createBudget({
        budgetCode: budCode,
        fiscalYearId: budFyId,
        nameLo: budNameLo,
        nameEn: budNameLo,
        budgetScope: budDeptId ? 'DEPARTMENT' : 'ANNUAL',
        departmentId: budDeptId || null,
        lines: [{ accountId: budAccId, lineNameLo: budLineName || budNameLo, allocatedBase: budAmount }],
      });
      setBudCode('');
      setBudNameLo('');
      setBudLineName('');
      setBudAmount('');
      await alertSuccess('ສ້າງງົບປະມານສຳເລັດ', 'Budget & allocation lines created', lang);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create budget';
      await alertError(msg, lang);
      if (msg.toLowerCase().includes('mfa')) onOpenMfa();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 03 · 4B ການເງິນ, ຄັງເງິນ & ງົບປະມານ' : 'GROUP 03 · 4B FINANCE, TREASURY & BUDGET'}
        title={lang === 'lo' ? 'ບັນຊີທະນາຄານ, ຄຳຂໍເບີກຈ່າຍ & ຄວບຄຸມງົບປະມານ' : 'Treasury Banks, Payment Governance & Budget Control'}
        description={
          lang === 'lo'
            ? 'ເຂົ້າລະຫັດເລກບັນຊີທະນາຄານ AES-256-GCM, ແຍກສິດ ຂໍຈ່າຍ / ອະນຸມັດ / ຢືນຢັນໂອນຈ່າຍ (SoD) ແລະ ຈອງງົບປະມານແບບ Transactional Lock.'
            : 'Encrypted bank account numbers, separated Payment Request → Approval → Disbursement Confirmation (SoD), and transactional budget reservations.'
        }
        actions={
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'lo' ? 'ໂຫຼດຄືນ' : 'Refresh'}</span>
          </button>
        }
        footer={
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'banks', lo: 'ທະນາຄານ & ຄັງເງິນສົດ', en: 'Banks & Cashbook' },
                { id: 'payments', lo: 'ຄຳຂໍຈ່າຍ & ຢືນຢັນໂອນຈ່າຍ', en: 'Payment Requests & Confirmations' },
                { id: 'budgets', lo: 'ງົບປະມານ & ການຈອງງົບ', en: 'Budgets & Commitments' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  tab === t.id
                    ? 'bg-[#12365B] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {lang === 'lo' ? t.lo : t.en}
              </button>
            ))}
          </div>
        }
      />

      {/* BANKS & CASH */}
      {tab === 'banks' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ລົງທະບຽນບັນຊີທະນາຄານ' : 'Register Bank / Cash Account'}>
            <form onSubmit={handleCreateBank} className="space-y-3 text-xs">
              <input required value={bankCode} onChange={(e) => setBankCode(e.target.value)} placeholder="Code (e.g. BCEL-LAK-01)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input required value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Bank Name (e.g. BCEL)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input required value={bankAccName} onChange={(e) => setBankAccName(e.target.value)} placeholder={lang === 'lo' ? 'ຊື່ບັນຊີ' : 'Account Name'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input required value={bankAccNum} onChange={(e) => setBankAccNum(e.target.value)} placeholder={lang === 'lo' ? 'ເລກບັນຊີ (ເຂົ້າລະຫັດ)' : 'Account Number (Encrypted)'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <select value={bankOfficeId} onChange={(e) => setBankOfficeId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Office (Optional) —</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.code} · {lang === 'lo' ? o.nameLo : o.nameEn}</option>)}
              </select>
              <input type="number" step="0.01" value={bankOpening} onChange={(e) => setBankOpening(e.target.value)} placeholder="Opening Balance (LAK)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Landmark className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ບັນທຶກບັນຊີທະນາຄານ' : 'Save Bank Account'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard title={lang === 'lo' ? `ບັນຊີທະນາຄານ & ຄັງເງິນ (${banks.length})` : `Bank & Cash Accounts (${banks.length})`} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Code</th>
                    <th className="px-4 py-2.5 text-left font-medium">Bank & Account</th>
                    <th className="px-4 py-2.5 text-left font-medium">Masked #</th>
                    <th className="px-4 py-2.5 text-right font-medium">Balance (LAK)</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {banks.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີບັນຊີທະນາຄານ' : 'No bank accounts registered yet.'}</td></tr>
                  ) : (
                    banks.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{b.accountCode}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{b.bankName}</div>
                          <div className="text-[11px] text-slate-500">{lang === 'lo' ? b.accountNameLo : b.accountNameEn}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{b.accountNumberMasked}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">{Number(b.currentBalance).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={b.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
              {cashTxns.length} {lang === 'lo' ? 'ລາຍການເຄື່ອນໄຫວເງິນສົດ/ທະນາຄານ' : 'cash/bank ledger transaction(s)'} · {advances.length} {lang === 'lo' ? 'ລາຍການເບີກລ່ວງໜ້າ' : 'cash advance(s)'}
            </div>
          </SectionCard>
        </div>
      )}

      {/* PAYMENTS */}
      {tab === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງຄຳຂໍເບີກຈ່າຍ (Payment Request)' : 'Submit Payment Request'}>
            <form onSubmit={handleCreatePaymentRequest} className="space-y-3 text-xs">
              <input required value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder={lang === 'lo' ? 'ຊື່ຜູ້ຮັບເງິນ (Payee)' : 'Payee Name'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input required type="number" step="0.01" min="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Amount (LAK)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <textarea required rows={3} value={payPurpose} onChange={(e) => setPayPurpose(e.target.value)} placeholder={lang === 'lo' ? 'ຈຸດປະສົງການເບີກຈ່າຍ' : 'Disbursement purpose'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ສົ່ງຄຳຂໍອະນຸມັດຈ່າຍ' : 'Submit Payment Request'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard title={lang === 'lo' ? `ຄຳຂໍເບີກຈ່າຍ (${paymentRequests.length}) & ຈ່າຍແລ້ວ (${payments.length})` : `Payment Requests (${paymentRequests.length}) & Confirmed (${payments.length})`} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Request #</th>
                    <th className="px-4 py-2.5 text-left font-medium">Payee & Purpose</th>
                    <th className="px-4 py-2.5 text-right font-medium">Amount (LAK)</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">SoD Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {paymentRequests.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍເບີກຈ່າຍ' : 'No payment requests yet.'}</td></tr>
                  ) : (
                    paymentRequests.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{r.requestNumber}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{r.payeeName}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[200px]">{r.purpose}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">{Number(r.requestedAmountBase).toLocaleString()}</td>
                        <td className="px-4 py-2.5"><StatusText status={r.status} /></td>
                        <td className="px-4 py-2.5 text-right space-x-1 whitespace-nowrap">
                          {r.status === 'PENDING_APPROVAL' && (
                            <>
                              <button type="button" onClick={() => handleDecidePayment(r, 'APPROVED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#16A34A] text-white">
                                <CheckCircle2 className="w-3 h-3" /> Approve
                              </button>
                              <button type="button" onClick={() => handleDecidePayment(r, 'REJECTED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#DC2626] text-white">
                                <XCircle className="w-3 h-3" /> Reject
                              </button>
                            </>
                          )}
                          {r.status === 'APPROVED' && (
                            <button type="button" onClick={() => handleConfirmDisbursement(r)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#2879C5] text-white">
                              Confirm Paid
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* BUDGETS */}
      {tab === 'budgets' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງງົບປະມານ (Step-Up MFA)' : 'Create Approved Budget'}>
            <form onSubmit={handleCreateBudget} className="space-y-3 text-xs">
              <input required value={budCode} onChange={(e) => setBudCode(e.target.value)} placeholder="Budget Code (e.g. BUD-2026-ADM)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input required value={budNameLo} onChange={(e) => setBudNameLo(e.target.value)} placeholder={lang === 'lo' ? 'ຊື່ງົບປະມານ' : 'Budget Title'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <select required value={budFyId} onChange={(e) => setBudFyId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Fiscal Year —</option>
                {fiscalYears.map((fy) => <option key={fy.id} value={fy.id}>{fy.yearCode}</option>)}
              </select>
              <select value={budDeptId} onChange={(e) => setBudDeptId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Annual / Organization-Wide —</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code} · {lang === 'lo' ? d.nameLo : d.nameEn}</option>)}
              </select>
              <select required value={budAccId} onChange={(e) => setBudAccId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">— Expense Account —</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.accountCode} · {lang === 'lo' ? a.nameLo : a.nameEn}</option>)}
              </select>
              <input value={budLineName} onChange={(e) => setBudLineName(e.target.value)} placeholder={lang === 'lo' ? 'ຊື່ໝວດງົບປະມານ' : 'Budget Line Label'} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              <input required type="number" step="0.01" min="1" value={budAmount} onChange={(e) => setBudAmount(e.target.value)} placeholder="Allocated Amount (LAK)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <Wallet className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ສ້າງງົບປະມານ' : 'Create Budget'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard title={lang === 'lo' ? `ແຜນງົບປະມານ & ຍອດຄົງເຫຼືອ (${budgets.length})` : `Budgets & Transactional Control (${budgets.length})`} className="lg:col-span-2" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Budget / Line</th>
                    <th className="px-4 py-2.5 text-right font-medium">Allocated</th>
                    <th className="px-4 py-2.5 text-right font-medium">Reserved (PR)</th>
                    <th className="px-4 py-2.5 text-right font-medium">Committed (PO)</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actual</th>
                    <th className="px-4 py-2.5 text-right font-medium">Available</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                  {budgets.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center font-sans text-slate-500">{lang === 'lo' ? 'ຍັງບໍ່ມີງົບປະມານ' : 'No budgets created yet.'}</td></tr>
                  ) : (
                    budgets.flatMap((b) =>
                      (b.lines ?? []).map((ln) => (
                        <tr key={ln.id}>
                          <td className="px-4 py-2.5 font-sans">
                            <div className="font-mono text-[11px] font-semibold text-[#12365B] dark:text-sky-400">{b.budgetCode}</div>
                            <div className="font-medium">{lang === 'lo' ? ln.lineNameLo : ln.lineNameEn}</div>
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{Number(ln.allocatedBase).toLocaleString()}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-amber-600">{Number(ln.reservedBase).toLocaleString()}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-[#2879C5]">{Number(ln.committedBase).toLocaleString()}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{Number(ln.actualBase).toLocaleString()}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums font-bold text-[#16A34A]">{Number(ln.availableBase ?? 0).toLocaleString()}</td>
                        </tr>
                      )),
                    )
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
