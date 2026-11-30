import { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, OfficeRecord } from '../../phase1/types';
import { ErpReportCode, ErpReportResponse } from '../../phase4/types';
import { sanitizeCsvCell } from '../../phase4/accountingEngine';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError } from '../../services/alertService';
import { PageHeader, SectionCard } from '../ui/EnterprisePrimitives';

const REPORT_CATALOG: Array<{ code: ErpReportCode; group: string; labelLo: string; labelEn: string }> = [
  { code: 'TRIAL_BALANCE', group: 'Accounting', labelLo: '1. ໃບດຸ່ນດ່ຽງ (Trial Balance)', labelEn: '1. Trial Balance' },
  { code: 'GENERAL_LEDGER', group: 'Accounting', labelLo: '2. ບັນຊີແຍກປະເພດ (General Ledger)', labelEn: '2. General Ledger' },
  { code: 'JOURNAL_REGISTER', group: 'Accounting', labelLo: '3. ທະບຽນໃບບັນທຶກບັນຊີ (Journal Register)', labelEn: '3. Journal Register' },
  { code: 'BALANCE_SHEET', group: 'Statements', labelLo: '4. ໃບສະຫຼຸບຊັບສົມບັດ (Balance Sheet)', labelEn: '4. Balance Sheet' },
  { code: 'INCOME_STATEMENT', group: 'Statements', labelLo: '5. ໃບລາຍງານຜົນໄດ້ຮັບ (Income Statement)', labelEn: '5. Income Statement (P&L)' },
  { code: 'CASH_FLOW_STATEMENT', group: 'Statements', labelLo: '6. ໃບລາຍງານກະແສເງິນສົດ (Cash Flow)', labelEn: '6. Cash Flow Statement' },
  { code: 'CASHBOOK', group: 'Treasury', labelLo: '7. ປຶ້ມຄັງເງິນສົດ (Cashbook)', labelEn: '7. Cashbook' },
  { code: 'BANKBOOK', group: 'Treasury', labelLo: '8. ປຶ້ມບັນຊີທະນາຄານ (Bankbook)', labelEn: '8. Bankbook' },
  { code: 'BUDGET_VS_ACTUAL', group: 'Budget', labelLo: '9. ງົບປະມານ ທຽບ ໃຊ້ຈ່າຍຈິງ', labelEn: '9. Budget vs Actual' },
  { code: 'BUDGET_COMMITMENT', group: 'Budget', labelLo: '10. ການຈອງ ແລະ ຜູກພັນງົບປະມານ', labelEn: '10. Budget Commitment' },
  { code: 'AR_AGING', group: 'AR / AP', labelLo: '11. ອາຍຸໜີ້ລູກໜີ້ (AR Aging)', labelEn: '11. AR Aging Report' },
  { code: 'AP_AGING', group: 'AR / AP', labelLo: '12. ອາຍຸໜີ້ເຈົ້າໜີ້ (AP Aging)', labelEn: '12. AP Aging Report' },
  { code: 'CUSTOMER_STATEMENT', group: 'AR / AP', labelLo: '13. ໃບແຈ້ງຍອດລູກຄ້າ', labelEn: '13. Customer Statement' },
  { code: 'SUPPLIER_STATEMENT', group: 'AR / AP', labelLo: '14. ໃບແຈ້ງຍອດຜູ້ສະໜອງ', labelEn: '14. Supplier Statement' },
  { code: 'SALES_REPORT', group: 'Operations', labelLo: '15. ລາຍງານການຂາຍ (Sales)', labelEn: '15. Sales Report' },
  { code: 'PROCUREMENT_REPORT', group: 'Operations', labelLo: '16. ລາຍງານການຈັດຊື້ (Procurement)', labelEn: '16. Procurement Report' },
  { code: 'INVENTORY_MOVEMENT', group: 'Inventory', labelLo: '17. ການເຄື່ອນໄຫວສາງສິນຄ້າ', labelEn: '17. Inventory Movement' },
  { code: 'INVENTORY_VALUATION', group: 'Inventory', labelLo: '18. ມູນຄ່າສາງສິນຄ້າຄົງເຫຼືອ', labelEn: '18. Inventory Valuation' },
  { code: 'PAYROLL_POSTING_RECONCILIATION', group: 'Integration', labelLo: '19. ກະທົບຍອດ Payroll → GL', labelEn: '19. Payroll-to-GL Reconciliation' },
];

interface FinancialReportsPageProps {
  lang: Language;
  initialReport?: ErpReportCode;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
}

export function FinancialReportsPage({
  lang,
  initialReport = 'TRIAL_BALANCE',
  offices,
  departments,
  api,
}: FinancialReportsPageProps) {
  const [reportCode, setReportCode] = useState<ErpReportCode>(initialReport);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [officeId, setOfficeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [report, setReport] = useState<ErpReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setReportCode(initialReport);
  }, [initialReport]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.generateErpReport(reportCode, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        officeId: officeId || undefined,
        departmentId: departmentId || undefined,
      });
      setReport(res);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to generate ERP report', lang);
    } finally {
      setLoading(false);
    }
  }, [api, reportCode, startDate, endDate, officeId, departmentId, lang]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportCsv = () => {
    if (!report) return;
    const header = report.columns.map((c) => sanitizeCsvCell(lang === 'lo' ? c.labelLo : c.labelEn)).join(',');
    const rows = report.rows.map((r) => report.columns.map((c) => sanitizeCsvCell(r[c.key])).join(','));
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LHSE_${report.reportCode}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 03 & 06 · 19 ລາຍງານບັນຊີ, ການເງິນ, ຈັດຊື້ & ສາງສິນຄ້າ' : 'GROUP 03 & 06 · 19 ENTERPRISE ERP REPORTS'}
        title={lang === 'lo' ? 'ສູນລາຍງານບັນຊີ, ການເງິນ ແລະ ການດຳເນີນງານ (19 ລາຍງານ)' : 'Enterprise Financial & Operational Reports Center (19 Reports)'}
        description={
          lang === 'lo'
            ? 'ຄິດໄລ່ຈາກຂໍ້ມູນ PostgreSQL ຈິງ 100% ພ້ອມຕົວກັ່ນຕອງວັນທີ/ສຳນັກງານ/ພະແນກ ແລະ ສົ່ງອອກ CSV ທີ່ປ້ອງກັນ Formula Injection.'
            : '100% real PostgreSQL ledger & operational queries with date/office/department filters and formula-injection-safe CSV export.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={loadReport} disabled={loading} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'lo' ? 'ຄິດໄລ່ໃໝ່' : 'Run Report'}</span>
            </button>
            <button type="button" onClick={handleExportCsv} disabled={!report} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white disabled:opacity-50">
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ສົ່ງອອກ CSV (Safe)' : 'Export Safe CSV'}</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <SectionCard title={lang === 'lo' ? 'ເລືອກ 19 ລາຍງານ' : '19 ERP Reports'} noPadding>
          <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
            {REPORT_CATALOG.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => setReportCode(item.code)}
                className={`w-full text-left px-4 py-2.5 text-xs transition-colors flex items-center justify-between gap-2 ${
                  reportCode === item.code
                    ? 'bg-[#12365B] text-white font-medium'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="truncate">{lang === 'lo' ? item.labelLo : item.labelEn}</span>
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0 opacity-70" />
              </button>
            ))}
          </div>
        </SectionCard>

        <div className="lg:col-span-3 space-y-4">
          <SectionCard title={lang === 'lo' ? 'ຕົວກັ່ນຕອງລາຍງານ' : 'Report Filters'}>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Start Date" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label="End Date" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
              <select value={officeId} onChange={(e) => setOfficeId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">{lang === 'lo' ? 'ທຸກສຳນັກງານ' : 'All Offices'}</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.code}</option>)}
              </select>
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="">{lang === 'lo' ? 'ທຸກພະແນກ' : 'All Departments'}</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
              </select>
            </div>
          </SectionCard>

          <SectionCard
            title={report ? (lang === 'lo' ? report.titleLo : report.titleEn) : 'Loading...'}
            subtitle={report ? `${report.rows.length} rows · Generated ${new Date(report.generatedAt).toLocaleString()}` : undefined}
            noPadding
          >
            {loading ? (
              <div className="p-8 text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງຄິດໄລ່ລາຍງານຈາກ PostgreSQL...' : 'Querying PostgreSQL ledger...'}</div>
            ) : !report || report.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {report?.notes || (lang === 'lo' ? 'ຍັງບໍ່ມີຂໍ້ມູນສຳລັບລາຍງານນີ້' : 'No matching records for this report yet.')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      {report.columns.map((c) => (
                        <th key={c.key} className="px-4 py-2.5 text-left font-medium whitespace-nowrap">
                          {lang === 'lo' ? c.labelLo : c.labelEn}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-mono">
                    {report.rows.map((row, idx) => (
                      <tr key={idx}>
                        {report.columns.map((c) => (
                          <td key={c.key} className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                            {row[c.key] === null || row[c.key] === undefined ? '—' : String(row[c.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {report?.totals && Object.keys(report.totals).length > 0 && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-wrap gap-4 font-mono text-xs">
                {Object.entries(report.totals).map(([k, v]) => (
                  <span key={k}>
                    <span className="text-slate-500">{k}:</span> <strong>{String(v)}</strong>
                  </span>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
