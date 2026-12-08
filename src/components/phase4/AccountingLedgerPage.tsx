import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Eye,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Unlock,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  AccountingPeriodRecord,
  ChartOfAccountRecord,
  CostCenterRecord,
  ErpReportResponse,
  FiscalYearRecord,
  JournalEntryRecord,
  PostingRuleRecord,
} from '../../phase4/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmWorkflowAction } from '../../services/alertService';
import { PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type AccountingTab = 'accounts' | 'journals' | 'general-ledger' | 'periods' | 'posting-rules';

interface AccountingLedgerPageProps {
  lang: Language;
  initialTab?: AccountingTab;
  selectedJournalId?: string | null;
  api: EnterpriseApi;
  onOpenMfa: () => void;
  onSelectJournal?: (id: string | null) => void;
}

export function AccountingLedgerPage({
  lang,
  initialTab = 'journals',
  selectedJournalId = null,
  api,
  onOpenMfa,
  onSelectJournal,
}: AccountingLedgerPageProps) {
  const [tab, setTab] = useState<AccountingTab>(initialTab);
  const [accounts, setAccounts] = useState<ChartOfAccountRecord[]>([]);
  const [fiscalYears, setFiscalYears] = useState<FiscalYearRecord[]>([]);
  const [periods, setPeriods] = useState<AccountingPeriodRecord[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenterRecord[]>([]);
  const [journals, setJournals] = useState<JournalEntryRecord[]>([]);
  const [postingRules, setPostingRules] = useState<PostingRuleRecord[]>([]);
  const [glReport, setGlReport] = useState<ErpReportResponse | null>(null);
  const [activeJournal, setActiveJournal] = useState<JournalEntryRecord | null>(null);
  const [loading, setLoading] = useState(true);

  // Forms
  const [accCode, setAccCode] = useState('');
  const [accNameLo, setAccNameLo] = useState('');
  const [accNameEn, setAccNameEn] = useState('');
  const [accType, setAccType] = useState<ChartOfAccountRecord['accountType']>('EXPENSE');

  const [fyCode, setFyCode] = useState(`FY${new Date().getFullYear()}`);
  const [fyStart, setFyStart] = useState(`${new Date().getFullYear()}-01-01`);
  const [fyEnd, setFyEnd] = useState(`${new Date().getFullYear()}-12-31`);

  const [jvPeriodId, setJvPeriodId] = useState('');
  const [jvDate, setJvDate] = useState(new Date().toISOString().slice(0, 10));
  const [jvDescLo, setJvDescLo] = useState('');
  const [jvRef, setJvRef] = useState('');
  const [jvDebitAccId, setJvDebitAccId] = useState('');
  const [jvCreditAccId, setJvCreditAccId] = useState('');
  const [jvAmount, setJvAmount] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [coa, per, cc, jvs, rules] = await Promise.all([
        api.listChartOfAccounts(),
        api.listAccountingPeriods(),
        api.listCostCenters(),
        api.listJournalEntries(),
        api.listPostingRules(),
      ]);
      setAccounts(coa);
      setFiscalYears(per.fiscalYears);
      setPeriods(per.periods);
      setCostCenters(cc);
      setJournals(jvs);
      setPostingRules(rules);

      if (!jvPeriodId && per.periods.length > 0) {
        const openP = per.periods.find((p) => p.status === 'OPEN') ?? per.periods[0];
        setJvPeriodId(openP.id);
      }
      if (!jvDebitAccId && coa.length > 0) setJvDebitAccId(coa[0].id);
      if (!jvCreditAccId && coa.length > 1) setJvCreditAccId(coa[1].id);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to load accounting records', lang);
    } finally {
      setLoading(false);
    }
  }, [api, lang, jvPeriodId, jvDebitAccId, jvCreditAccId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedJournalId) {
      api
        .getJournalEntryById(selectedJournalId)
        .then((res) => setActiveJournal(res))
        .catch(() => setActiveJournal(null));
    }
  }, [selectedJournalId, api]);

  useEffect(() => {
    if (tab === 'general-ledger') {
      api.generateErpReport('GENERAL_LEDGER').then(setGlReport).catch(() => null);
    }
  }, [tab, api]);

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createChartOfAccount({
        accountCode: accCode,
        nameLo: accNameLo,
        nameEn: accNameEn || accNameLo,
        accountType: accType,
      });
      setAccCode('');
      setAccNameLo('');
      setAccNameEn('');
      await alertSuccess('ເພີ່ມບັນຊີໃໝ່ສຳເລັດ', 'Chart of Account created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create account', lang);
    }
  };

  const handleCreateFiscalYear = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createFiscalYear({
        yearCode: fyCode,
        nameLo: `ສົກປີງົບປະມານ ${fyCode}`,
        nameEn: `Fiscal Year ${fyCode}`,
        startDate: fyStart,
        endDate: fyEnd,
        isCurrent: true,
        generateMonthlyPeriods: true,
      });
      await alertSuccess('ສ້າງສົກປີ ແລະ 12 ງວດບັນຊີສຳເລັດ', 'Fiscal year & 12 periods generated', lang);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create fiscal year';
      await alertError(msg, lang);
      if (msg.toLowerCase().includes('step-up') || msg.toLowerCase().includes('mfa')) onOpenMfa();
    }
  };

  const handlePeriodStatus = async (period: AccountingPeriodRecord, nextStatus: AccountingPeriodRecord['status']) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ປ່ຽນສະຖານະງວດ ${period.periodCode} ເປັນ ${nextStatus}?`,
      titleEn: `Change period ${period.periodCode} to ${nextStatus}?`,
      textLo: 'ຕ້ອງຢືນຢັນ Step-Up MFA. ງວດທີ່ LOCKED ຫຼື CLOSED ຈະບໍ່ສາມາດ Post ລາຍການບັນຊີໄດ້.',
      textEn: 'Step-Up MFA required. CLOSED or LOCKED periods reject any journal posting.',
      confirmLo: `ຢືນຢັນ ${nextStatus}`,
      confirmEn: `Confirm ${nextStatus}`,
      requireReason: nextStatus === 'OPEN',
      onConfirm: async (reason) => {
        await api.updateAccountingPeriodStatus(period.id, nextStatus, reason);
        await loadAll();
      },
    });
  };

  const handleCreateJournal = async (e: FormEvent) => {
    e.preventDefault();
    if (!jvPeriodId || !jvDebitAccId || !jvCreditAccId || !jvAmount) {
      await alertError(lang === 'lo' ? 'ກະລຸນາເລືອກງວດ, ບັນຊີ Debit/Credit ແລະ ຈຳນວນເງິນ' : 'Please select period, Debit/Credit accounts and amount.', lang);
      return;
    }
    try {
      const created = await api.createJournalEntry({
        accountingPeriodId: jvPeriodId,
        entryDate: jvDate,
        descriptionLo: jvDescLo,
        descriptionEn: jvDescLo,
        referenceNo: jvRef,
        lines: [
          { accountId: jvDebitAccId, debitOriginal: jvAmount, creditOriginal: '0', description: jvDescLo },
          { accountId: jvCreditAccId, debitOriginal: '0', creditOriginal: jvAmount, description: jvDescLo },
        ],
      });
      setJvDescLo('');
      setJvRef('');
      setJvAmount('');
      setActiveJournal(created);
      await alertSuccess('ສ້າງໃບບັນທຶກບັນຊີຄູ່ (Draft) ສຳເລັດ', 'Balanced double-entry journal draft created', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to create journal entry', lang);
    }
  };

  const handleSubmitJournal = async (jv: JournalEntryRecord) => {
    try {
      const updated = await api.submitJournalEntry(jv.id);
      setActiveJournal(updated);
      await alertSuccess('ສົ່ງໃບບັນຊີເພື່ອກວດສອບສຳເລັດ', 'Journal submitted for review', lang);
      await loadAll();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Submit failed', lang);
    }
  };

  const handleReviewJournal = async (jv: JournalEntryRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ກວດສອບ (Review) ໃບບັນຊີ ${jv.journalNumber}?`,
      titleEn: `Review journal ${jv.journalNumber}?`,
      textLo: 'ລະບົບບັງຄັບ SoD (ຜູ້ກວດສອບຕ້ອງບໍ່ແມ່ນຜູ້ສ້າງ).',
      textEn: 'Enforces SoD (Reviewer must not be the preparer).',
      confirmLo: 'ຢືນຢັນ Review',
      confirmEn: 'Confirm Review',
      onConfirm: async () => {
        const updated = await api.reviewJournalEntry(jv.id);
        setActiveJournal(updated);
        await loadAll();
      },
    });
  };

  const handleApproveJournal = async (jv: JournalEntryRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ອະນຸມັດ (Approve) ໃບບັນຊີ ${jv.journalNumber}?`,
      titleEn: `Approve journal ${jv.journalNumber}?`,
      textLo: 'ຕ້ອງຢືນຢັນ Step-Up MFA ແລະ SoD ກ່ອນອະນຸຍາດ Post ເຂົ້າ GL.',
      textEn: 'Requires Step-Up MFA and SoD before posting to GL.',
      confirmLo: 'ຢືນຢັນ Approve',
      confirmEn: 'Approve Journal',
      onConfirm: async () => {
        try {
          const updated = await api.approveJournalEntry(jv.id);
          setActiveJournal(updated);
          await loadAll();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Approval failed';
          if (msg.toLowerCase().includes('mfa')) onOpenMfa();
          throw err;
        }
      },
    });
  };

  const handlePostJournal = async (jv: JournalEntryRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `Post ໃບບັນຊີ ${jv.journalNumber} ເຂົ້າ General Ledger?`,
      titleEn: `Post journal ${jv.journalNumber} to General Ledger?`,
      textLo: 'ລະບົບບັງຄັບ Separation of Duties (ຜູ້ Post ຕ້ອງບໍ່ແມ່ນຜູ້ສ້າງ) ແລະ Step-Up MFA. ຫຼັງ Post ແລ້ວບໍ່ສາມາດແກ້ໄຂໄດ້.',
      textEn: 'Enforces Preparer ≠ Poster SoD and Step-Up MFA. Posted journals are immutable and can only be reversed.',
      confirmLo: 'Post ເຂົ້າ GL',
      confirmEn: 'Post to GL',
      onConfirm: async () => {
        try {
          const posted = await api.postJournalEntry(jv.id);
          setActiveJournal(posted);
          await loadAll();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Posting failed';
          if (msg.toLowerCase().includes('mfa')) onOpenMfa();
          throw err;
        }
      },
    });
  };

  const handleReverseJournal = async (jv: JournalEntryRecord) => {
    await confirmWorkflowAction({
      lang,
      titleLo: `ສ້າງລາຍການກັບຄືນ (Reversal) ສຳລັບ ${jv.journalNumber}?`,
      titleEn: `Create Reversal Journal for ${jv.journalNumber}?`,
      textLo: 'ລະບົບຈະສ້າງໃບບັນຊີຄູ່ກັບດ້ານ Debit/Credit ອັດຕະໂນມັດ ໂດຍບໍ່ລຶບລາຍການເດີມ.',
      textEn: 'Creates an immutable mirror reversal entry without deleting or mutating the original journal.',
      confirmLo: 'ຢືນຢັນ Reverse',
      confirmEn: 'Confirm Reversal',
      confirmColor: '#DC2626',
      requireReason: true,
      onConfirm: async (reason) => {
        await api.reverseJournalEntry(jv.id, reason ?? 'Correction reversal');
        await loadAll();
      },
    });
  };

  const tabs: Array<{ id: AccountingTab; labelLo: string; labelEn: string }> = [
    { id: 'accounts', labelLo: 'ຜັງບັນຊີ (COA)', labelEn: 'Chart of Accounts' },
    { id: 'journals', labelLo: 'ບັນທຶກບັນຊີຄູ່ (JV)', labelEn: 'Journal Entries' },
    { id: 'general-ledger', labelLo: 'ບັນຊີແຍກປະເພດ (GL)', labelEn: 'General Ledger' },
    { id: 'periods', labelLo: 'ສົກປີ & ປິດງວດ', labelEn: 'Fiscal Years & Periods' },
    { id: 'posting-rules', labelLo: 'ກົດລົງບັນຊີ & Cost Centers', labelEn: 'Posting Rules & Cost Centers' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 03 · 4A ບັນຊີຫຼັກ (DOUBLE-ENTRY ACCOUNTING)' : 'GROUP 03 · 4A ACCOUNTING FOUNDATION'}
        title={lang === 'lo' ? 'ຜັງບັນຊີ, ບັນທຶກບັນຊີຄູ່, GL & ປິດງວດບັນຊີ' : 'Chart of Accounts, Double-Entry Journals, GL & Period Lock'}
        description={
          lang === 'lo'
            ? 'ບັງຄັບສົມດຸນ Debit = Credit ດ້ວຍ BigInt ລະດັບ Server, ຫ້າມແກ້ໄຂລາຍການທີ່ Post ແລ້ວ, ໃຊ້ Reversal ເທົ່ານັ້ນ ແລະ ປ້ອງກັນການລົງບັນຊີໃນງວດທີ່ປິດ.'
            : 'Strict BigInt server-enforced Debit = Credit balance, immutable posted entries with reversal-only corrections, SoD posting, and period lock enforcement.'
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
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  tab === t.id
                    ? 'bg-[#12365B] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                }`}
              >
                {lang === 'lo' ? t.labelLo : t.labelEn}
              </button>
            ))}
          </div>
        }
      />

      {/* TAB: CHART OF ACCOUNTS */}
      {tab === 'accounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ເພີ່ມບັນຊີໃໝ່ (COA)' : 'Add Chart of Account'}>
            <form onSubmit={handleCreateAccount} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເລກບັນຊີ' : 'Account Code'}
                </label>
                <input
                  required
                  value={accCode}
                  onChange={(e) => setAccCode(e.target.value)}
                  placeholder="e.g. 1110, 5110"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ບັນຊີ (ລາວ)' : 'Account Name (Lao)'}
                </label>
                <input
                  required
                  value={accNameLo}
                  onChange={(e) => setAccNameLo(e.target.value)}
                  placeholder="ເງິນສົດໃນຄັງ"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ບັນຊີ (EN)' : 'Account Name (English)'}
                </label>
                <input
                  value={accNameEn}
                  onChange={(e) => setAccNameEn(e.target.value)}
                  placeholder="Cash on Hand"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ປະເພດບັນຊີ' : 'Account Type'}
                </label>
                <select
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as ChartOfAccountRecord['accountType'])}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="ASSET">ASSET (ຊັບສິນ)</option>
                  <option value="LIABILITY">LIABILITY (ໜີ້ສິນ)</option>
                  <option value="EQUITY">EQUITY (ທຶນ)</option>
                  <option value="REVENUE">REVENUE (ລາຍຮັບ)</option>
                  <option value="EXPENSE">EXPENSE (ລາຍຈ່າຍ)</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ບັນທຶກບັນຊີ' : 'Create Account'}</span>
              </button>
            </form>
          </SectionCard>

          <SectionCard
            title={lang === 'lo' ? `ຜັງບັນຊີອົງກອນ (${accounts.length})` : `Chart of Accounts (${accounts.length})`}
            className="lg:col-span-2"
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Code</th>
                    <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ຊື່ບັນຊີ' : 'Account Name'}</th>
                    <th className="px-4 py-2.5 text-left font-medium">Type</th>
                    <th className="px-4 py-2.5 text-left font-medium">Normal</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {accounts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        {lang === 'lo' ? 'ຍັງບໍ່ມີຜັງບັນຊີ — ກະລຸນາເພີ່ມບັນຊີຕາມມາດຕະຖານບັນຊີ ສປປ ລາວ' : 'No accounts configured yet. Add your Lao accounting COA accounts.'}
                      </td>
                    </tr>
                  ) : (
                    accounts.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">{a.accountCode}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-white">{lang === 'lo' ? a.nameLo : a.nameEn}</div>
                          <div className="text-[11px] text-slate-500">{lang === 'lo' ? a.nameEn : a.nameLo}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono">{a.accountType}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{a.normalBalance}</td>
                        <td className="px-4 py-2.5"><StatusText status={a.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* TAB: DOUBLE-ENTRY JOURNALS */}
      {tab === 'journals' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <SectionCard title={lang === 'lo' ? 'ສ້າງໃບບັນທຶກບັນຊີຄູ່ (Draft JV)' : 'Prepare Balanced Journal Entry'}>
              <form onSubmit={handleCreateJournal} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium mb-1">{lang === 'lo' ? 'ງວດບັນຊີ' : 'Period'}</label>
                    <select
                      required
                      value={jvPeriodId}
                      onChange={(e) => setJvPeriodId(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="">— Select —</option>
                      {periods.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.periodCode} ({p.status})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">{lang === 'lo' ? 'ວັນທີ' : 'Entry Date'}</label>
                    <input
                      type="date"
                      required
                      value={jvDate}
                      onChange={(e) => setJvDate(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ບັນຊີ Debit (Dr)' : 'Debit Account (Dr)'}</label>
                  <select
                    required
                    value={jvDebitAccId}
                    onChange={(e) => setJvDebitAccId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">— Select Debit Account —</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.accountCode} · {lang === 'lo' ? a.nameLo : a.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ບັນຊີ Credit (Cr)' : 'Credit Account (Cr)'}</label>
                  <select
                    required
                    value={jvCreditAccId}
                    onChange={(e) => setJvCreditAccId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">— Select Credit Account —</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.accountCode} · {lang === 'lo' ? a.nameLo : a.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium mb-1">{lang === 'lo' ? 'ຈຳນວນເງິນ (LAK)' : 'Amount (LAK)'}</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={jvAmount}
                      onChange={(e) => setJvAmount(e.target.value)}
                      placeholder="1000000"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">{lang === 'lo' ? 'ເລກອ້າງອີງ' : 'Reference #'}</label>
                    <input
                      value={jvRef}
                      onChange={(e) => setJvRef(e.target.value)}
                      placeholder="REF-001"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">{lang === 'lo' ? 'ຄຳອະທິບາຍລາຍການ' : 'Journal Description'}</label>
                  <input
                    required
                    value={jvDescLo}
                    onChange={(e) => setJvDescLo(e.target.value)}
                    placeholder={lang === 'lo' ? 'ບັນທຶກຄ່າໃຊ້ຈ່າຍບໍລິຫານ...' : 'Record operating expense...'}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white font-medium"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ສ້າງ Draft JV (Debit = Credit)' : 'Create Balanced Draft JV'}</span>
                </button>
              </form>
            </SectionCard>

            <SectionCard
              title={lang === 'lo' ? `ທະບຽນໃບບັນທຶກບັນຊີ (${journals.length})` : `Journal Entry Register (${journals.length})`}
              className="lg:col-span-2"
              noPadding
            >
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-2.5 text-left font-medium">Journal #</th>
                      <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ວັນທີ' : 'Date'}</th>
                      <th className="px-4 py-2.5 text-left font-medium">{lang === 'lo' ? 'ລາຍລະອຽດ' : 'Description'}</th>
                      <th className="px-4 py-2.5 text-right font-medium">Dr / Cr (LAK)</th>
                      <th className="px-4 py-2.5 text-left font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຈັດການ' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {journals.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          {lang === 'lo' ? 'ຍັງບໍ່ມີໃບບັນທຶກບັນຊີຄູ່' : 'No journal entries recorded yet.'}
                        </td>
                      </tr>
                    ) : (
                      journals.map((jv) => (
                        <tr key={jv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#12365B] dark:text-sky-400">
                            {jv.journalNumber}
                          </td>
                          <td className="px-4 py-2.5 font-mono">{jv.entryDate}</td>
                          <td className="px-4 py-2.5 max-w-[220px] truncate">{lang === 'lo' ? jv.descriptionLo : jv.descriptionEn}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">{Number(jv.totalDebitBase).toLocaleString()}</td>
                          <td className="px-4 py-2.5"><StatusText status={jv.status} /></td>
                          <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={async () => {
                                const detail = await api.getJournalEntryById(jv.id);
                                setActiveJournal(detail);
                                onSelectJournal?.(jv.id);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Eye className="w-3 h-3" />
                              <span>{lang === 'lo' ? 'ເບິ່ງ' : 'View'}</span>
                            </button>
                            {jv.status === 'DRAFT' && (
                              <button
                                type="button"
                                onClick={() => handleSubmitJournal(jv)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#2879C5] text-white hover:bg-[#1E63A6]"
                              >
                                <Send className="w-3 h-3" />
                                <span>{lang === 'lo' ? 'ສົ່ງກວດ' : 'Submit'}</span>
                              </button>
                            )}
                            {jv.status === 'SUBMITTED' && (
                              <button
                                type="button"
                                onClick={() => handleReviewJournal(jv)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-600 text-white hover:bg-amber-700"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{lang === 'lo' ? 'ກວດສອບ' : 'Review'}</span>
                              </button>
                            )}
                            {jv.status === 'REVIEWED' && (
                              <button
                                type="button"
                                onClick={() => handleApproveJournal(jv)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#12365B] text-white hover:bg-[#0D2744]"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}</span>
                              </button>
                            )}
                            {jv.status === 'APPROVED' && (
                              <button
                                type="button"
                                onClick={() => handlePostJournal(jv)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#16A34A] text-white hover:bg-emerald-700"
                              >
                                <Send className="w-3 h-3" />
                                <span>Post</span>
                              </button>
                            )}
                            {jv.status === 'POSTED' && !jv.reversedByJournalId && (
                              <button
                                type="button"
                                onClick={() => handleReverseJournal(jv)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#DC2626] text-white hover:bg-red-700"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reverse</span>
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

          {activeJournal && (
            <SectionCard
              title={`${activeJournal.journalNumber} — ${lang === 'lo' ? activeJournal.descriptionLo : activeJournal.descriptionEn}`}
              subtitle={`Type: ${activeJournal.journalType} · Date: ${activeJournal.entryDate} · Status: ${activeJournal.status}`}
              action={<StatusText status={activeJournal.status} />}
              noPadding
            >
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-2 text-left font-medium">#</th>
                      <th className="px-4 py-2 text-left font-medium">Account</th>
                      <th className="px-4 py-2 text-left font-medium">Description</th>
                      <th className="px-4 py-2 text-right font-medium">Debit (LAK)</th>
                      <th className="px-4 py-2 text-right font-medium">Credit (LAK)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                    {(activeJournal.lines ?? []).map((ln) => (
                      <tr key={ln.lineNumber}>
                        <td className="px-4 py-2">{ln.lineNumber}</td>
                        <td className="px-4 py-2">{ln.accountCode ?? ln.accountId} {ln.accountNameEn ? `· ${ln.accountNameEn}` : ''}</td>
                        <td className="px-4 py-2 font-sans">{ln.description}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{Number(ln.debitBase).toLocaleString()}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{Number(ln.creditBase).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* TAB: GENERAL LEDGER */}
      {tab === 'general-ledger' && (
        <SectionCard
          title={lang === 'lo' ? 'ບັນຊີແຍກປະເພດທົ່ວໄປ (General Ledger — Posted Only)' : 'General Ledger Inquiry (Posted Entries Only)'}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  {(glReport?.columns ?? []).map((c) => (
                    <th key={c.key} className="px-4 py-2.5 text-left font-medium">
                      {lang === 'lo' ? c.labelLo : c.labelEn}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                {(glReport?.rows ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center font-sans text-slate-500">
                      {lang === 'lo' ? 'ຍັງບໍ່ມີລາຍການ GL ທີ່ Post ແລ້ວ' : 'No posted General Ledger lines yet.'}
                    </td>
                  </tr>
                ) : (
                  glReport!.rows.map((r, i) => (
                    <tr key={i}>
                      {glReport!.columns.map((c) => (
                        <td key={c.key} className="px-4 py-2.5 tabular-nums">
                          {String(r[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* TAB: FISCAL YEARS & PERIODS */}
      {tab === 'periods' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SectionCard title={lang === 'lo' ? 'ສ້າງສົກປີງົບປະມານ & 12 ງວດ' : 'Create Fiscal Year (12 Monthly Periods)'}>
            <form onSubmit={handleCreateFiscalYear} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Year Code</label>
                <input
                  required
                  value={fyCode}
                  onChange={(e) => setFyCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Start Date</label>
                  <input type="date" required value={fyStart} onChange={(e) => setFyStart(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">End Date</label>
                  <input type="date" required value={fyEnd} onChange={(e) => setFyEnd(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                </div>
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#12365B] text-white font-medium">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ສ້າງສົກປີ & ງວດ (Step-Up MFA)' : 'Generate Fiscal Year (Step-Up MFA)'}</span>
              </button>
              <p className="text-[11px] text-slate-500">
                {fiscalYears.length} {lang === 'lo' ? 'ສົກປີໃນລະບົບ' : 'fiscal year(s) configured.'}
              </p>
            </form>
          </SectionCard>

          <SectionCard
            title={lang === 'lo' ? `ງວດບັນຊີ (${periods.length})` : `Accounting Periods (${periods.length})`}
            className="lg:col-span-2"
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Code</th>
                    <th className="px-4 py-2.5 text-left font-medium">Range</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Period Control (Step-Up MFA)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {periods.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{p.periodCode}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{p.startDate} → {p.endDate}</td>
                      <td className="px-4 py-2.5"><StatusText status={p.status} /></td>
                      <td className="px-4 py-2.5 text-right space-x-1.5">
                        {p.status === 'OPEN' && (
                          <button type="button" onClick={() => handlePeriodStatus(p, 'CLOSED')} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400 text-amber-700 dark:text-amber-300">
                            <CheckCircle2 className="w-3 h-3" /> Close
                          </button>
                        )}
                        {p.status !== 'LOCKED' && (
                          <button type="button" onClick={() => handlePeriodStatus(p, 'LOCKED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#DC2626] text-white">
                            <Lock className="w-3 h-3" /> Lock
                          </button>
                        )}
                        {p.status !== 'OPEN' && (
                          <button type="button" onClick={() => handlePeriodStatus(p, 'OPEN')} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700">
                            <Unlock className="w-3 h-3" /> Reopen
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* TAB: POSTING RULES & COST CENTERS */}
      {tab === 'posting-rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SectionCard title={lang === 'lo' ? `ກົດການລົງບັນຊີອັດຕະໂນມັດ (${postingRules.length})` : `Accounting Posting Rules (${postingRules.length})`}>
            {postingRules.length === 0 ? (
              <p className="text-xs text-slate-500">
                {lang === 'lo' ? 'ຍັງບໍ່ມີ Posting Rules — ລະບົບຮອງຮັບ Payroll-to-GL, AR/AP & Inventory Posting ຜ່ານ Idempotency Outbox.' : 'No posting rules configured yet. Supports idempotent Payroll-to-GL, AR/AP & Inventory postings.'}
              </p>
            ) : (
              <ul className="space-y-2 text-xs">
                {postingRules.map((r) => (
                  <li key={r.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="font-mono font-semibold text-[#12365B] dark:text-sky-400">{r.ruleCode} · {r.sourceEventType}</div>
                      <div>{lang === 'lo' ? r.nameLo : r.nameEn}</div>
                    </div>
                    <StatusText status={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={lang === 'lo' ? `ສູນຕົ້ນທຶນ Cost Centers (${costCenters.length})` : `Cost Centers (${costCenters.length})`}>
            {costCenters.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Layers className="w-4 h-4" />
                <span>{lang === 'lo' ? 'ຍັງບໍ່ມີ Cost Center' : 'No cost centers created yet.'}</span>
              </div>
            ) : (
              <ul className="space-y-2 text-xs">
                {costCenters.map((c) => (
                  <li key={c.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="font-mono font-semibold">{c.code}</div>
                      <div>{lang === 'lo' ? c.nameLo : c.nameEn}</div>
                    </div>
                    <StatusText status={c.status} />
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
