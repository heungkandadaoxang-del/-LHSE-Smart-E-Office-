import { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckSquare,
  FileCheck2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DashboardPayload } from '../../phase1/types';
import { buildDepartmentCapacityRows, formatLakCurrency } from '../../phase1/domainLogic';
import { EnterpriseRoute } from '../../config/navigation';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import {
  DepartmentHeadcountChart,
  OfficeFootprintChart,
  WorkflowPipelineDonutChart,
} from '../ui/EnterpriseCharts';

export type { EnterpriseRoute };

interface DashboardPageProps {
  lang: Language;
  data: DashboardPayload | null;
  loading: boolean;
  error: string | null;
  onNavigate: (route: EnterpriseRoute) => void;
  onRetry: () => void;
}

export function DashboardPage({
  lang,
  data,
  loading,
  error,
  onNavigate,
  onRetry,
}: DashboardPageProps) {
  const activeEmployees = useMemo(
    () => (data?.employees ?? []).filter((e) => e.status === 'ACTIVE'),
    [data?.employees],
  );

  const pendingWorkflows = useMemo(
    () =>
      (data?.workflows ?? []).filter(
        (w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW',
      ),
    [data?.workflows],
  );

  const deptCapacity = useMemo(
    () => buildDepartmentCapacityRows(data?.departments ?? [], data?.employees ?? []),
    [data?.departments, data?.employees],
  );

  const staffByOffice = useMemo(() => {
    const map = new Map<string, number>();
    for (const emp of activeEmployees) {
      map.set(emp.officeId, (map.get(emp.officeId) ?? 0) + 1);
    }
    return map;
  }, [activeEmployees]);

  const workflowsByOffice = useMemo(() => {
    const map = new Map<string, number>();
    for (const wf of data?.workflows ?? []) {
      map.set(wf.officeId, (map.get(wf.officeId) ?? 0) + 1);
    }
    return map;
  }, [data?.workflows]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-[#0F172A] border border-red-200 dark:border-red-900/60">
        <h2 className="text-base font-semibold text-[#DC2626] dark:text-red-400">
          {lang === 'lo' ? 'ບໍ່ສາມາດໂຫຼດຂໍ້ມູນໜ້າຫຼັກອົງກອນໄດ້' : 'Unable to load Enterprise Dashboard'}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744]"
        >
          {lang === 'lo' ? 'ລອງໃໝ່' : 'Retry'}
        </button>
      </div>
    );
  }

  const officeLookup = new Map(data.offices.map((o) => [o.id, o]));
  const deptLookup = new Map(data.departments.map((d) => [d.id, d]));

  return (
    <div className="space-y-6">
      {/* Executive Command Header */}
      <PageHeader
        kicker={`${data.organization.code} · ${data.organization.timezone} · ${data.organization.currency}`}
        title={
          lang === 'lo'
            ? 'ແດຊບອດບໍລິຫານອົງກອນ LHSE Smart E-Office'
            : 'LHSE Enterprise Command Dashboard'
        }
        description={
          lang === 'lo'
            ? `${data.organization.nameLo} — ພາບລວມກຳລັງພົນ 5 ພະແນກ, 2 ຫ້ອງການແຍກກັນ, ສູນອະນຸມັດກາງ ແລະ ການຄວບຄຸມຄວາມປອດໄພ RBAC/SoD`
            : `${data.organization.nameEn} — Unified command overview across 5 departments, 2 separate offices, central approvals, and audit trails.`
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors whitespace-nowrap"
            >
              {lang === 'lo' ? 'ຈັດການພະນັກງານ & ການຍ້າຍ' : 'Manage Employees'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E66AA] text-white transition-colors whitespace-nowrap"
            >
              {lang === 'lo' ? 'ສູນອະນຸມັດກາງ' : 'Approval Center'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reporting')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ລາຍງານ CSV' : 'Reports'}</span>
            </button>
          </>
        }
      />

      {/* Top 4 Single-Elevation KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ພະນັກງານໃນທະບຽນ / ແຜນອົງກອນ' : 'Active Staff / Target'}
          value={activeEmployees.length}
          subValue={`/ ${data.organization.targetHeadcount}`}
          caption={lang === 'lo' ? 'ກະຈາຍໃນ 5 ພະແນກຫຼັກ' : 'Across 5 core departments'}
          icon={Users}
          tone="primary"
          onClick={() => onNavigate('employees')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ພະແນກ / ຫ້ອງການແຍກກັນ' : 'Departments / Offices'}
          value={data.departments.length}
          subValue={`/ ${data.offices.length}`}
          caption="VTE-HQ · HSA-OFFICE"
          icon={Building2}
          tone="accent"
          onClick={() => onNavigate('organization')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄຳຂໍລໍຖ້າການອະນຸມັດ' : 'Pending Approvals'}
          value={pendingWorkflows.length}
          subValue={`/ ${data.workflows.length}`}
          caption={lang === 'lo' ? 'ບັງຄັບໃຊ້ SOD-01 ຫ້າມອະນຸມັດຕົນເອງ' : 'SOD-01 no self-approval active'}
          icon={CheckSquare}
          tone="warning"
          onClick={() => onNavigate('workflows')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ບັນທຶກກວດສອບ & ຄວາມປອດໄພ' : 'Immutable Audit Trail'}
          value={data.recentAudits.length}
          caption={lang === 'lo' ? 'SHA-256 Hash Chain & ຜົນກວດໄລຍະ 1' : 'SHA-256 Hash Chain verified'}
          icon={FileCheck2}
          tone="success"
          onClick={() => onNavigate('security-verification')}
        />
      </div>

      {/* Interactive Analytics Row: Department Headcount Chart + Approval Pipeline Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ກຣາຟກຳລັງພົນ 5 ພະແນກ ທຽບແຜນ 103 ຄົນ' : 'Department Capacity vs Target (103)'}
          subtitle={
            lang === 'lo'
              ? 'ເອົາເມົ້າຊີ້ ຫຼື ກົດແທ່ງກຣາຟເພື່ອໄປທີ່ໂຄງສ້າງພະແນກ'
              : 'Hover or click any department column to inspect structure'
          }
          action={
            <button
              type="button"
              onClick={() => onNavigate('organization')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>{lang === 'lo' ? 'ຈັດການ' : 'Manage'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <DepartmentHeadcountChart
            lang={lang}
            rows={deptCapacity}
            onSelectDepartment={() => onNavigate('organization')}
          />
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
          title={lang === 'lo' ? 'ສະຖານະສູນອະນຸມັດກາງ' : 'Approval Pipeline Status'}
          subtitle={lang === 'lo' ? 'ກົດແຕ່ລະໝວດເພື່ອເບິ່ງມູນຄ່າ LAK' : 'Click segments to inspect LAK totals'}
          action={
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>{lang === 'lo' ? 'ທັງໝົດ' : 'View all'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <WorkflowPipelineDonutChart lang={lang} workflows={data.workflows} />
        </SectionCard>
      </div>

      {/* Operational Split: Recent Approval Queue + Office Footprint */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ລາຍການອະນຸມັດລ່າສຸດ' : 'Recent Approval Queue'}
          action={
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>{lang === 'lo' ? 'ເປີດສູນອະນຸມັດ' : 'Open queue'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          {data.workflows.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              <p>{lang === 'lo' ? 'ຍັງບໍ່ມີຄຳຂໍອະນຸມັດໃນລະບົບ' : 'No workflow requests recorded yet.'}</p>
              <button
                type="button"
                onClick={() => onNavigate('workflows')}
                className="mt-3 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] text-white"
              >
                {lang === 'lo' ? 'ສ້າງຄຳຂໍທຳອິດ' : 'Submit First Request'}
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {data.workflows.slice(0, 5).map((wf) => {
                const dept = deptLookup.get(wf.departmentId);
                const office = officeLookup.get(wf.officeId);
                return (
                  <li
                    key={wf.id}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-[#12365B] dark:text-sky-400">
                          {wf.requestCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{dept?.code ?? '—'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{office?.code ?? '—'}</span>
                      </div>
                      <div className="mt-0.5 text-sm font-medium text-slate-900 dark:text-white truncate">
                        {lang === 'lo' ? wf.titleLo : wf.titleEn}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-xs font-mono tabular-nums">
                      <span className="text-slate-600 dark:text-slate-300">
                        {formatLakCurrency(wf.amountLak)}
                      </span>
                      <StatusText status={wf.status} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
          title={lang === 'lo' ? 'ສະຖານທີ່ຫ້ອງການ (ແຍກ Entity)' : 'Office Footprint (Separate Entity)'}
          subtitle={lang === 'lo' ? 'Vientiane HQ & Hongsa Fly Ash Site' : 'Vientiane HQ & Hongsa Fly Ash Site'}
        >
          <OfficeFootprintChart
            lang={lang}
            offices={data.offices}
            staffByOffice={staffByOffice}
            workflowsByOffice={workflowsByOffice}
          />
        </SectionCard>
      </div>

      {/* Bottom Governance Row: Immutable Audit Feed + Security Verification Quick Link */}
      <SectionCard
        title={lang === 'lo' ? 'ບັນທຶກການກວດສອບລ່າສຸດ (Append-Only Audit Feed)' : 'Recent Immutable Audit Feed'}
        action={
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('security-verification')}
              className="text-xs font-medium text-[#12365B] dark:text-sky-300 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຜົນກວດຄວາມປອດໄພ' : 'Security Check'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>{lang === 'lo' ? 'ເບິ່ງທັງໝົດ' : 'All logs'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      >
        {data.recentAudits.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ຍັງບໍ່ມີບັນທຶກການເຄື່ອນໄຫວ' : 'No audit events recorded yet.'}
          </div>
        ) : (
          <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
            {data.recentAudits.slice(0, 5).map((log) => (
              <li key={log.id} className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-[#12365B] dark:text-sky-400">{log.module}</span>
                    <span>·</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{log.action}</span>
                    <span>·</span>
                    <span className="truncate">{log.actorEmail}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 truncate">
                    {lang === 'lo' ? log.summaryLo : log.summaryEn}
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
