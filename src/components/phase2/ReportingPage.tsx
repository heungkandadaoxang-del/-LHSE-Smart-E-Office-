import { useMemo } from 'react';
import { BarChart3, Building2, CheckSquare, Download, Printer, Users } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DashboardPayload } from '../../phase1/types';
import { buildDepartmentCapacityRows, formatLakCurrency } from '../../phase1/domainLogic';
import { KpiCard, PageHeader, SectionCard } from '../ui/EnterprisePrimitives';
import {
  DepartmentHeadcountChart,
  OfficeFootprintChart,
  WorkflowPipelineDonutChart,
} from '../ui/EnterpriseCharts';

interface ReportingPageProps {
  lang: Language;
  data: DashboardPayload | null;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  // Include UTF-8 BOM so Lao script opens cleanly in Microsoft Excel
  const csvBody = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReportingPage({ lang, data }: ReportingPageProps) {
  const departments = data?.departments ?? [];
  const offices = data?.offices ?? [];
  const employees = data?.employees ?? [];
  const workflows = data?.workflows ?? [];

  const deptCapacity = useMemo(
    () => buildDepartmentCapacityRows(departments, employees),
    [departments, employees],
  );

  const staffByOffice = useMemo(() => {
    const map = new Map<string, number>();
    for (const emp of employees) {
      if (emp.status === 'ACTIVE') {
        map.set(emp.officeId, (map.get(emp.officeId) ?? 0) + 1);
      }
    }
    return map;
  }, [employees]);

  const workflowsByOffice = useMemo(() => {
    const map = new Map<string, number>();
    for (const wf of workflows) {
      map.set(wf.officeId, (map.get(wf.officeId) ?? 0) + 1);
    }
    return map;
  }, [workflows]);

  const totalPendingLak = useMemo(
    () =>
      workflows
        .filter((w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW')
        .reduce((sum, w) => sum + (w.amountLak ? Number(w.amountLak) || 0 : 0), 0),
    [workflows],
  );

  const totalApprovedLak = useMemo(
    () =>
      workflows
        .filter((w) => w.status === 'APPROVED' || w.status === 'COMPLETED')
        .reduce((sum, w) => sum + (w.amountLak ? Number(w.amountLak) || 0 : 0), 0),
    [workflows],
  );

  const handleExportWorkforceCsv = () => {
    downloadCsvFile(
      'lhse-workforce-report.csv',
      ['Department Code', 'Department (Lao)', 'Department (English)', 'Registered Active', 'Target Headcount', 'Utilization %'],
      deptCapacity.map((d) => [d.code, d.nameLo, d.nameEn, d.activeCount, d.headcountTarget, d.utilizationPercent]),
    );
  };

  const handleExportWorkflowsCsv = () => {
    const deptLookup = new Map(departments.map((d) => [d.id, d.code]));
    const officeLookup = new Map(offices.map((o) => [o.id, o.code]));
    downloadCsvFile(
      'lhse-approvals-report.csv',
      ['Request Code', 'Module', 'Department', 'Office', 'Title (Lao)', 'Title (English)', 'Requester', 'Amount (LAK)', 'Status'],
      workflows.map((w) => [
        w.requestCode,
        w.moduleCode,
        deptLookup.get(w.departmentId) ?? '',
        officeLookup.get(w.officeId) ?? '',
        w.titleLo,
        w.titleEn,
        w.requesterName,
        w.amountLak ?? '0',
        w.status,
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 12 · ລາຍງານວິເຄາະອົງກອນ' : 'GROUP 12 · ENTERPRISE REPORTING'}
        title={lang === 'lo' ? 'ລາຍງານຜູ້ບໍລິຫານ & ສົ່ງອອກຂໍ້ມູນ (CSV)' : 'Executive Reporting & Export Suite'}
        description={
          lang === 'lo'
            ? 'ວິເຄາະກຳລັງພົນຕາມ 5 ພະແນກ, ປຽບທຽບ 2 ຫ້ອງການ (VTE-HQ ແລະ HSA-OFFICE) ແລະ ສະຫຼຸບມູນຄ່າຄຳຂໍອະນຸມັດຕົວຈິງຈາກຖານຂໍ້ມູນ.'
            : 'Live organizational analytics across all 5 departments, 2 offices (VTE-HQ & HSA-OFFICE), and real approval financial exposure.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={handleExportWorkforceCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'Export ກຳລັງພົນ CSV' : 'Export Workforce CSV'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportWorkflowsCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'Export ການອະນຸມັດ CSV' : 'Export Approvals CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ພິມລາຍງານ' : 'Print'}</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ພະນັກງານໃນທະບຽນ / ແຜນ' : 'Active Staff / Target'}
          value={employees.filter((e) => e.status === 'ACTIVE').length}
          subValue={`/ ${data?.organization.targetHeadcount ?? 103}`}
          caption={lang === 'lo' ? 'ກະຈາຍໃນ 5 ພະແນກຫຼັກ' : 'Across 5 enterprise departments'}
          icon={Users}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຫ້ອງການປະຕິບັດງານ' : 'Operational Sites'}
          value={offices.length}
          caption="VTE-HQ · HSA-OFFICE"
          icon={Building2}
          tone="accent"
        />
        <KpiCard
          label={lang === 'lo' ? 'ມູນຄ່າລໍຖ້າອະນຸມັດ (LAK)' : 'Pending Approval Value'}
          value={formatLakCurrency(totalPendingLak)}
          caption={lang === 'lo' ? 'ລວມ SUBMITTED + UNDER_REVIEW' : 'Submitted & under review requests'}
          icon={CheckSquare}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ມູນຄ່າອະນຸມັດແລ້ວ (LAK)' : 'Approved Value'}
          value={formatLakCurrency(totalApprovedLak)}
          caption={lang === 'lo' ? 'ລວມ APPROVED + COMPLETED' : 'Approved & completed requests'}
          icon={BarChart3}
          tone="success"
        />
      </div>

      {/* Interactive Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ກຣາຟປຽບທຽບກຳລັງພົນ 5 ພະແນກ ທຽບແຜນ 103 ຄົນ' : 'Department Headcount vs Target (103)'}
          subtitle={lang === 'lo' ? 'ເອົາເມົ້າຊີ້ໃສ່ແທ່ງກຣາຟເພື່ອເບິ່ງອັດຕາສ່ວນ' : 'Hover any bar to inspect department utilization'}
        >
          <DepartmentHeadcountChart lang={lang} rows={deptCapacity} />
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
          title={lang === 'lo' ? 'ສະຖານະຄຳຂໍອະນຸມັດ & ມູນຄ່າ LAK' : 'Approval Pipeline & Value'}
          subtitle={lang === 'lo' ? 'ກົດແຕ່ລະໝວດເພື່ອກວດມູນຄ່າສະເພາະ' : 'Click any segment to inspect LAK totals'}
        >
          <WorkflowPipelineDonutChart lang={lang} workflows={workflows} />
        </SectionCard>
      </div>

      {/* Multi-Office Footprint + Department Utilization Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-5"
          title={lang === 'lo' ? 'ການປຽບທຽບ 2 ຫ້ອງການ (VTE-HQ vs HSA-OFFICE)' : 'Multi-Office Comparison'}
          subtitle={lang === 'lo' ? 'ແຍກຂໍ້ມູນສະຖານທີ່ອອກຈາກພະແນກ' : 'Office entities tracked independently from departments'}
        >
          <OfficeFootprintChart
            lang={lang}
            offices={offices}
            staffByOffice={staffByOffice}
            workflowsByOffice={workflowsByOffice}
          />
        </SectionCard>

        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ຕາຕະລາງອັດຕາສ່ວນກຳລັງພົນຕາມພະແນກ' : 'Department Workforce Utilization'}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'Code'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຊື່ພະແນກ' : 'Department'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ໃນທະບຽນ' : 'Active'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ແຜນ' : 'Target'}</th>
                  <th className="px-5 py-3 text-right font-medium">{lang === 'lo' ? 'ອັດຕາ %' : 'Fill %'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {deptCapacity.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                      {row.code}
                    </td>
                    <td className="px-5 py-3 text-slate-800 dark:text-slate-200">
                      {lang === 'lo' ? row.nameLo : row.nameEn}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {row.activeCount}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {row.headcountTarget}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-[#2879C5] dark:text-sky-400 font-semibold">
                      {row.utilizationPercent}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
