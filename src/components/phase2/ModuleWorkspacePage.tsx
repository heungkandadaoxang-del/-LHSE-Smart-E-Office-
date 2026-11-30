import { useMemo } from 'react';
import { ArrowRight, CheckSquare, FolderKanban, ShieldCheck, Users } from 'lucide-react';
import { Language, MODULE_GROUPS } from '../../phase0/blueprintData';
import { DashboardPayload, WorkflowRequestRecord } from '../../phase1/types';
import { EnterpriseRoute } from '../../config/navigation';
import { formatLakCurrency } from '../../phase1/domainLogic';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type ModuleHubRoute =
  | 'mod-finance'
  | 'mod-business'
  | 'mod-flyash'
  | 'mod-procurement'
  | 'mod-assets'
  | 'mod-projects'
  | 'mod-edocument'
  | 'mod-collab';

interface RouteMapping {
  groupId: string;
  departmentCode?: string;
  officeCode?: string;
  workflowModules: WorkflowRequestRecord['moduleCode'][];
}

const ROUTE_MAPPING: Record<ModuleHubRoute, RouteMapping> = {
  'mod-finance': {
    groupId: 'g03-finance',
    departmentCode: 'ADM-FIN',
    workflowModules: ['EXPENSE_CLAIM'],
  },
  'mod-business': {
    groupId: 'g04-business',
    departmentCode: 'BIZ-PLAN',
    workflowModules: ['PROCUREMENT_PR', 'EXPENSE_CLAIM'],
  },
  'mod-flyash': {
    groupId: 'g05-flyash',
    departmentCode: 'FLY-ASH',
    officeCode: 'HSA-OFFICE',
    workflowModules: ['FLY_ASH_DISPATCH'],
  },
  'mod-procurement': {
    groupId: 'g06-procurement',
    departmentCode: 'ADM-FIN',
    workflowModules: ['PROCUREMENT_PR'],
  },
  'mod-assets': {
    groupId: 'g07-assets',
    departmentCode: 'ADM-FIN',
    workflowModules: ['PROCUREMENT_PR', 'EXPENSE_CLAIM'],
  },
  'mod-projects': {
    groupId: 'g08-projects',
    departmentCode: 'DEV',
    workflowModules: ['PROCUREMENT_PR', 'EMPLOYEE_TRANSFER'],
  },
  'mod-edocument': {
    groupId: 'g09-edocument',
    workflowModules: ['HR_LEAVE', 'EMPLOYEE_TRANSFER', 'PROCUREMENT_PR'],
  },
  'mod-collab': {
    groupId: 'g11-collab',
    workflowModules: ['HR_LEAVE'],
  },
};

interface ModuleWorkspacePageProps {
  route: ModuleHubRoute;
  lang: Language;
  data: DashboardPayload | null;
  onNavigate: (route: EnterpriseRoute) => void;
}

export function ModuleWorkspacePage({
  route,
  lang,
  data,
  onNavigate,
}: ModuleWorkspacePageProps) {
  const mapping = ROUTE_MAPPING[route];
  const moduleGroup = useMemo(
    () => MODULE_GROUPS.find((g) => g.id === mapping.groupId) ?? MODULE_GROUPS[0],
    [mapping.groupId],
  );

  const relatedDept = useMemo(
    () => data?.departments.find((d) => d.code === mapping.departmentCode) ?? null,
    [data?.departments, mapping.departmentCode],
  );

  const relatedOffice = useMemo(
    () => data?.offices.find((o) => o.code === mapping.officeCode) ?? null,
    [data?.offices, mapping.officeCode],
  );

  const relatedEmployees = useMemo(() => {
    const list = data?.employees ?? [];
    if (relatedDept) return list.filter((e) => e.departmentId === relatedDept.id);
    if (relatedOffice) return list.filter((e) => e.officeId === relatedOffice.id);
    return list;
  }, [data?.employees, relatedDept, relatedOffice]);

  const relatedWorkflows = useMemo(() => {
    const list = data?.workflows ?? [];
    return list.filter(
      (w) =>
        mapping.workflowModules.includes(w.moduleCode) ||
        (relatedDept && w.departmentId === relatedDept.id),
    );
  }, [data?.workflows, mapping.workflowModules, relatedDept]);

  const pendingCount = relatedWorkflows.filter(
    (w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW',
  ).length;

  const phaseLabel = `Phase ${moduleGroup.targetPhase}`;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`${lang === 'lo' ? 'ກຸ່ມ' : 'GROUP'} ${moduleGroup.number} · ${phaseLabel} · ${moduleGroup.submodules.length} ${lang === 'lo' ? 'ໂມດູນຍ່ອຍ' : 'Submodules'}`}
        title={lang === 'lo' ? moduleGroup.nameLo : moduleGroup.nameEn}
        description={
          lang === 'lo'
            ? moduleGroup.specialNotes.lo
            : moduleGroup.specialNotes.en
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເປີດສູນອະນຸມັດກາງ' : 'Open Approval Center'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('architecture')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເອກະສານສະຖາປັດຕະຍະກຳ' : 'Architecture Blueprint'}</span>
            </button>
          </>
        }
      />

      {/* Live Metrics Connected to Real DB Records */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ໂມດູນຍ່ອຍໃນກຸ່ມນີ້' : 'Blueprint Submodules'}
          value={moduleGroup.submodules.length}
          caption={`${lang === 'lo' ? 'ກຳນົດການພັດທະນາ:' : 'Target:'} ${phaseLabel}`}
          icon={FolderKanban}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ພະນັກງານທີ່ກ່ຽວຂ້ອງ' : 'Assigned Staff'}
          value={relatedEmployees.length}
          subValue={relatedDept ? `/ ${relatedDept.headcountTarget}` : undefined}
          caption={
            relatedDept
              ? `${relatedDept.code} — ${lang === 'lo' ? relatedDept.nameLo : relatedDept.nameEn}`
              : lang === 'lo'
                ? 'ທົ່ວອົງກອນ LHSE'
                : 'Organization-wide'
          }
          icon={Users}
          tone="accent"
          onClick={() => onNavigate('employees')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄຳຂໍອະນຸມັດທີ່ກ່ຽວຂ້ອງ' : 'Linked Approval Requests'}
          value={relatedWorkflows.length}
          caption={`${pendingCount} ${lang === 'lo' ? 'ລາຍການລໍຖ້າອະນຸມັດ' : 'pending review'}`}
          icon={CheckSquare}
          tone="warning"
          onClick={() => onNavigate('workflows')}
        />
        <KpiCard
          label={lang === 'lo' ? 'ການຄວບຄຸມສິດ & ກວດສອບ' : 'RBAC & Audit Scope'}
          value="SoD"
          caption={lang === 'lo' ? 'ບັງຄັບ SOD-01 & ແຍກຫ້ອງການ/ພະແນກ' : 'SOD-01 & Dept/Office isolation active'}
          icon={ShieldCheck}
          tone="success"
          onClick={() => onNavigate('iam')}
        />
      </div>

      {/* Main Split: Live Linked Workflows + Exact Phase 0 Submodule Catalog */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <SectionCard
          className="lg:col-span-7"
          title={lang === 'lo' ? 'ຄຳຂໍອະນຸມັດຕົວຈິງທີ່ເຊື່ອມໂຍງກັບກຸ່ມນີ້' : 'Live Linked Approval Requests'}
          subtitle={
            lang === 'lo'
              ? 'ຂໍ້ມູນສົດຈາກສູນອະນຸມັດກາງສຳລັບກຸ່ມວຽກນີ້'
              : 'Real workflow requests routed through the Central Approval Engine'
          }
          action={
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="text-xs font-medium text-[#2879C5] dark:text-sky-400 hover:underline inline-flex items-center gap-1"
            >
              <span>{lang === 'lo' ? 'ໄປທີ່ສູນອະນຸມັດ' : 'Manage'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          {relatedWorkflows.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              <p>
                {lang === 'lo'
                  ? 'ຍັງບໍ່ມີຄຳຂໍອະນຸມັດສຳລັບກຸ່ມນີ້. ທ່ານສາມາດສ້າງຄຳຂໍໃໝ່ໄດ້ທີ່ສູນອະນຸມັດກາງ.'
                  : 'No approval requests recorded for this group yet. Submit one in the Central Approval Center.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('workflows')}
                className="mt-3 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744]"
              >
                {lang === 'lo' ? 'ສ້າງຄຳຂໍອະນຸມັດ' : 'Submit Request'}
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {relatedWorkflows.slice(0, 6).map((wf) => (
                <li key={wf.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-[#12365B] dark:text-sky-400">{wf.requestCode}</span>
                      <span>·</span>
                      <span>{wf.moduleCode}</span>
                    </div>
                    <div className="mt-0.5 text-sm font-medium text-slate-900 dark:text-white truncate">
                      {lang === 'lo' ? wf.titleLo : wf.titleEn}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">{formatLakCurrency(wf.amountLak)}</span>
                    <StatusText status={wf.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
          title={
            lang === 'lo'
              ? `ລາຍຊື່ ${moduleGroup.submodules.length} ໂມດູນຍ່ອຍ (Phase 0 Baseline)`
              : `${moduleGroup.submodules.length} Submodules (Phase 0 Baseline)`
          }
          subtitle={
            lang === 'lo'
              ? `${moduleGroup.hasWorkflow ? 'ຮອງຮັບ Approval Workflow' : 'ໂມດູນຂໍ້ມູນ'} · ${moduleGroup.hasExports ? 'ຮອງຮັບ Export' : ''}`
              : `${moduleGroup.hasWorkflow ? 'Workflow-enabled' : 'Core Module'} · ${moduleGroup.hasExports ? 'Exports enabled' : ''}`
          }
        >
          <ul className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-[360px] overflow-y-auto pr-1">
            {moduleGroup.submodules.map((subName, idx) => (
              <li key={subName} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-[#2879C5] dark:text-sky-400">
                    {moduleGroup.number}.{String(idx + 1).padStart(2, '0')}
                  </div>
                  <div className="text-sm text-slate-800 dark:text-slate-200 mt-0.5">
                    {subName}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 shrink-0 mt-0.5">
                  {phaseLabel}
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
      </div>
    </div>
  );
}
