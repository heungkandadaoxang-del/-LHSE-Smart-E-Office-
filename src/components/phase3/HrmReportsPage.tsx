import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, OfficeRecord } from '../../phase1/types';
import { HrmReportCode, HrmReportResponse } from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';
import { PageHeader, SectionCard } from '../ui/EnterprisePrimitives';

interface HrmReportsPageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
}

const REPORT_CATALOG: Array<{ code: HrmReportCode; group: string; lo: string; en: string }> = [
  { code: 'EMPLOYEE_DIRECTORY', group: 'HR', lo: '01. ລາຍຊື່ພະນັກງານທັງໝົດ', en: '01. Employee Directory' },
  { code: 'HEADCOUNT_DEPT_OFFICE', group: 'HR', lo: '02. ຈຳນວນພະນັກງານຕາມພະແນກ & ຫ້ອງການ', en: '02. Headcount by Dept & Office' },
  { code: 'CONTRACT_EXPIRATION', group: 'HR', lo: '03. ລາຍງານສັນຍາຈ້າງໃກ້ໝົດອາຍຸ', en: '03. Contract Expiration Report' },
  { code: 'DAILY_ATTENDANCE', group: 'ATT', lo: '04. ລາຍງານການລົງເວລາປະຈຳວັນ', en: '04. Daily Attendance Report' },
  { code: 'MONTHLY_ATTENDANCE_SUMMARY', group: 'ATT', lo: '05. ສະຫຼຸບການລົງເວລາປະຈຳເດືອນ', en: '05. Monthly Attendance Summary' },
  { code: 'LATE_ABSENCE_REPORT', group: 'ATT', lo: '06. ລາຍງານມາຊ້າ ແລະ ຂາດວຽກ', en: '06. Late & Absence Report' },
  { code: 'LEAVE_BALANCE_REPORT', group: 'LEAVE', lo: '07. ລາຍງານຍອດວັນພັກຄົງເຫຼືອ', en: '07. Leave Balance Report' },
  { code: 'LEAVE_USAGE_REPORT', group: 'LEAVE', lo: '08. ລາຍງານການນຳໃຊ້ວັນພັກ', en: '08. Leave Usage Report' },
  { code: 'OVERTIME_SUMMARY_REPORT', group: 'OT', lo: '09. ສະຫຼຸບການເຮັດວຽກລ່ວງເວລາ (OT)', en: '09. Overtime Summary Report' },
  { code: 'MONTHLY_PAYROLL_SUMMARY', group: 'PAYROLL', lo: '10. ສະຫຼຸບເງິນເດືອນປະຈຳເດືອນ', en: '10. Monthly Payroll Summary' },
  { code: 'PAYROLL_TAX_SSO_REPORT', group: 'PAYROLL', lo: '11. ລາຍງານອາກອນ PIT & ປະກັນສັງຄົມ SSO', en: '11. Payroll Tax & SSO Report' },
  { code: 'TRAINING_PARTICIPATION_REPORT', group: 'TALENT', lo: '12. ລາຍງານການຝຶກອົບຮົມ & ໃບຢັ້ງຢືນ', en: '12. Training Participation Report' },
  { code: 'WELFARE_DISBURSEMENT_REPORT', group: 'WELFARE', lo: '13. ລາຍງານການເບີກສະຫວັດດີການ', en: '13. Welfare Disbursement Report' },
  { code: 'BUSINESS_TRIP_EXPENSE_REPORT', group: 'TRIP', lo: '14. ລາຍງານຄ່າໃຊ້ຈ່າຍການໄປວຽກ', en: '14. Business Trip Expense Report' },
];

function escapeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @, leading tab/CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function escapeXml(val: unknown): string {
  const raw = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function HrmReportsPage({ lang, offices, departments, api }: HrmReportsPageProps) {
  const [selectedCode, setSelectedCode] = useState<HrmReportCode>('EMPLOYEE_DIRECTORY');
  const [officeId, setOfficeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [report, setReport] = useState<HrmReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(
    async (markExport = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.generateHrmReport(selectedCode, {
          officeId: officeId || undefined,
          departmentId: departmentId || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          export: markExport || undefined,
        });
        setReport(res);
        return res;
      } catch (err) {
        setReport(null);
        setError(err instanceof Error ? err.message : 'Unable to generate report.');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [api, selectedCode, officeId, departmentId, dateFrom, dateTo],
  );

  useEffect(() => {
    loadReport(false);
  }, [loadReport]);

  const handleExportCsv = async () => {
    const res = await loadReport(true);
    if (!res) {
      await alertError(lang === 'lo' ? 'ບໍ່ມີສິດສົ່ງອອກລາຍງານນີ້' : 'Not authorized to export this report', lang);
      return;
    }
    const header = res.columns.map((c) => escapeCsvCell(lang === 'lo' ? c.labelLo : c.labelEn)).join(',');
    const body = res.rows
      .map((row) => res.columns.map((c) => escapeCsvCell(row[c.key])).join(','))
      .join('\r\n');
    const csv = `\uFEFF${header}\r\n${body}`;
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `LHSE_${res.reportCode}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
    await alertSuccess('ສົ່ງອອກໄຟລ໌ CSV ສຳເລັດ (UTF-8 BOM)', 'Exported UTF-8 CSV report', lang);
  };

  const handleExportExcel = async () => {
    const res = await loadReport(true);
    if (!res) {
      await alertError(lang === 'lo' ? 'ບໍ່ມີສິດສົ່ງອອກລາຍງານນີ້' : 'Not authorized to export this report', lang);
      return;
    }
    const headerCells = res.columns
      .map((c) => `<Cell><Data ss:Type="String">${escapeXml(lang === 'lo' ? c.labelLo : c.labelEn)}</Data></Cell>`)
      .join('');
    const dataRows = res.rows
      .map((row) => {
        const cells = res.columns
          .map((c) => {
            const v = row[c.key];
            const isNum = typeof v === 'number' && Number.isFinite(v);
            return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(v ?? '')}</Data></Cell>`;
          })
          .join('');
        return `<Row>${cells}</Row>`;
      })
      .join('');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${escapeXml(res.reportCode.slice(0, 30))}">
    <Table>
      <Row>${headerCells}</Row>
      ${dataRows}
    </Table>
  </Worksheet>
</Workbook>`;
    triggerBlobDownload(
      new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
      `LHSE_${res.reportCode}_${new Date().toISOString().slice(0, 10)}.xls`,
    );
    await alertSuccess('ສົ່ງອອກໄຟລ໌ Excel (.xls) ສຳເລັດ', 'Exported Excel SpreadsheetML report', lang);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · 14 ລາຍງານຊັບພະຍາກອນມະນຸດ & ເງິນເດືອນ' : 'GROUP 02 · 14 AUTHORIZED HRM & PAYROLL REPORTS'}
        title={lang === 'lo' ? 'ສູນລາຍງານ HRM, ການລົງເວລາ, ວັນພັກ & ເງິນເດືອນ (14 ລາຍງານ)' : '14 HRM, Attendance, Leave & Payroll Reports'}
        description={
          lang === 'lo'
            ? 'ກັ່ນຕອງຕາມຫ້ອງການ (VTE-HQ / HSA-OFFICE), ພະແນກ ແລະ ຊ່ວງວັນທີ ພ້ອມ Export CSV (UTF-8), Excel (.xls ປອດໄພຈາກ Formula Injection) ແລະ ພິມ PDF. ທຸກການສົ່ງອອກຖືກບັນທຶກ Audit Log.'
            : 'Filter by office, department, and date range with formula-safe UTF-8 CSV, Excel SpreadsheetML (.xls), and printable PDF export. Every report export is RBAC-checked and audit-logged.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadReport(false)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'lo' ? 'ໂຫຼດໃໝ່' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={Boolean(error) || loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2879C5] text-white hover:bg-[#1E63A6] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={Boolean(error) || loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#16A34A] text-white hover:bg-[#15803D] disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={Boolean(error) || loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF / Print</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: 14 Reports Selector */}
        <div className="lg:col-span-4 space-y-2">
          <SectionCard title={lang === 'lo' ? 'ເລືອກລາຍງານ (14 ລາຍການ)' : 'Report Catalog (14)'} noPadding>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-[560px] overflow-y-auto">
              {REPORT_CATALOG.map((item) => {
                const active = selectedCode === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => setSelectedCode(item.code)}
                    className={`w-full text-left px-4 py-2.5 text-xs transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-[#12365B] text-white font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="truncate">{lang === 'lo' ? item.lo : item.en}</span>
                    <span
                      className={`font-mono text-[10px] shrink-0 ${
                        active ? 'text-sky-200' : 'text-slate-400'
                      }`}
                    >
                      {item.group}
                    </span>
                  </button>
                );
              })}
            </div>
          </SectionCard>
        </div>

        {/* Right: Filters + Report Output */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-500 mb-1">{lang === 'lo' ? 'ຫ້ອງການ' : 'Office'}</label>
              <select
                value={officeId}
                onChange={(e) => setOfficeId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{lang === 'lo' ? 'ທັງໝົດ' : 'All Offices'}</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">{lang === 'lo' ? 'ພະແນກ' : 'Department'}</label>
              <select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{lang === 'lo' ? 'ທັງໝົດ' : 'All Depts'}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">{lang === 'lo' ? 'ຈາກວັນທີ' : 'Date From'}</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">{lang === 'lo' ? 'ເຖິງວັນທີ' : 'Date To'}</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
          </div>

          {error ? (
            <div className="p-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex items-start gap-3 text-sm text-amber-950 dark:text-amber-200">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{lang === 'lo' ? 'ບໍ່ສາມາດເປີດລາຍງານນີ້ໄດ້' : 'Report Access Restricted'}</div>
                <p className="text-xs mt-1">{error}</p>
              </div>
            </div>
          ) : (
            <SectionCard
              title={report ? (lang === 'lo' ? report.titleLo : report.titleEn) : 'Loading...'}
              subtitle={
                report
                  ? `${report.rows.length} rows · Generated ${new Date(report.generatedAt).toLocaleString()}`
                  : undefined
              }
              noPadding
            >
              {loading ? (
                <div className="p-8 text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງສ້າງລາຍງານ...' : 'Generating report...'}</div>
              ) : !report || report.rows.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  {lang === 'lo' ? 'ບໍ່ພົບຂໍ້ມູນສຳລັບເງື່ອນໄຂການກັ່ນຕອງນີ້' : 'No records found for selected filters.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        {report.columns.map((col) => (
                          <th key={col.key} className="px-3.5 py-2.5 text-left font-medium whitespace-nowrap">
                            {lang === 'lo' ? col.labelLo : col.labelEn}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                      {report.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          {report.columns.map((col) => (
                            <td key={col.key} className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                              {String(row[col.key] ?? '—')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {report?.totals && Object.keys(report.totals).length > 0 && (
                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap gap-4 text-xs font-mono">
                  {Object.entries(report.totals).map(([k, v]) => (
                    <div key={k}>
                      <span className="text-slate-500">{k}: </span>
                      <span className="font-bold text-slate-900 dark:text-white">{String(v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
