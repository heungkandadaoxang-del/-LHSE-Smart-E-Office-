import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CalendarCheck2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  UserCheck,
  Users,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../../phase1/types';
import {
  buildEmployeeDetailsCsv,
  buildSafeAiWorkforceContext,
  calculateTenureYears,
  computeEmployeeIntelligence,
  EmployeeAiInsightPayload,
  evaluateEmployeeProfileCompleteness,
  filterEmployeeDetails,
} from '../../phase3/employeeAiAnalytics';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';
import { EmployeeDetailInspector } from './EmployeeDetailInspector';
import { EmployeeImportCenter } from './EmployeeImportCenter';

interface EmployeeDataAiHubPageProps {
  lang: Language;
  employees: EmployeeRecord[];
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

type EmployeeHubTab = 'dashboard-ai' | 'details' | 'import';

const QUICK_AI_QUESTIONS_LO = [
  'ພະແນກໃດຍັງຂາດພະນັກງານຫຼາຍທີ່ສຸດເມື່ອທຽບກັບເປົ້າໝາຍ?',
  'ສະຫຼຸບຈຸດອ່ອນຂອງຄວາມຄົບຖ້ວນຂໍ້ມູນພະນັກງານທີ່ HR ຄວນແກ້ໄຂກ່ອນ',
  'ວິເຄາະສັດສ່ວນພະນັກງານວຽງຈັນ ທຽບກັບ ຫົງສາ ແລະ ອາຍຸງານ',
];

const QUICK_AI_QUESTIONS_EN = [
  'Which department has the largest headcount gap against target?',
  'Summarize top employee profile data completeness gaps HR should fix first',
  'Analyze Vientiane HQ vs Hongsa staffing balance and tenure distribution',
];

function renderInlineBoldText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderFormattedAiAnswer(answer: string) {
  const lines = answer.split('\n');
  return (
    <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        const bulletMatch = /^(?:\*|-|•)\s+(.*)$/.exec(line);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[#2879C5] font-bold leading-5 select-none">•</span>
              <span className="flex-1">{renderInlineBoldText(bulletMatch[1])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBoldText(line)}</p>;
      })}
    </div>
  );
}

export function EmployeeDataAiHubPage({
  lang,
  employees,
  offices,
  departments,
  api,
  onRefresh,
}: EmployeeDataAiHubPageProps) {
  const [activeTab, setActiveTab] = useState<EmployeeHubTab>('dashboard-ai');

  // Details tab filters
  const [search, setSearch] = useState('');
  const [officeFilter, setOfficeFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [readinessFilter, setReadinessFilter] = useState<'ALL' | 'COMPLETE' | 'NEEDS_UPDATE'>('ALL');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(employees[0]?.id ?? null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Server-side Gemini AI state
  const [aiBriefing, setAiBriefing] = useState<EmployeeAiInsightPayload | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiBriefingError, setAiBriefingError] = useState<string | null>(null);

  const [aiQuestion, setAiQuestion] = useState('');
  const [askingAi, setAskingAi] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<{
    question: string;
    answer: string;
    generatedAt: string;
    model: string;
  } | null>(null);
  const [aiAskError, setAiAskError] = useState<string | null>(null);

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const intelligence = useMemo(
    () => computeEmployeeIntelligence(employees, offices, departments, 103),
    [employees, offices, departments],
  );

  const safeAiContext = useMemo(
    () => buildSafeAiWorkforceContext(intelligence, employees, offices),
    [intelligence, employees, offices],
  );

  const filteredEmployees = useMemo(
    () =>
      filterEmployeeDetails(employees, {
        search,
        officeId: officeFilter,
        departmentId: deptFilter,
        employmentType: typeFilter,
        readiness: readinessFilter,
      }),
    [employees, search, officeFilter, deptFilter, typeFilter, readinessFilter],
  );

  useEffect(() => {
    if (filteredEmployees.length === 0) {
      setSelectedEmpId(null);
      return;
    }
    if (!selectedEmpId || !filteredEmployees.some((e) => e.id === selectedEmpId)) {
      setSelectedEmpId(filteredEmployees[0].id);
    }
  }, [filteredEmployees, selectedEmpId]);

  const selectedEmployee = useMemo(
    () => filteredEmployees.find((e) => e.id === selectedEmpId) ?? null,
    [filteredEmployees, selectedEmpId],
  );

  const hasDetailFilters =
    search.trim().length > 0 ||
    officeFilter !== 'ALL' ||
    deptFilter !== 'ALL' ||
    typeFilter !== 'ALL' ||
    readinessFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearch('');
    setOfficeFilter('ALL');
    setDeptFilter('ALL');
    setTypeFilter('ALL');
    setReadinessFilter('ALL');
  };

  const handleRunAiAnalysis = async () => {
    setAnalyzingAi(true);
    setAiBriefingError(null);
    try {
      const result = await api.analyzeEmployeesWithAi(safeAiContext, lang);
      setAiBriefing(result);
    } catch (err) {
      setAiBriefingError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດວິເຄາະຂໍ້ມູນພະນັກງານດ້ວຍ AI ໄດ້ໃນຂະນະນີ້'
            : 'Unable to run AI workforce analysis.',
      );
    } finally {
      setAnalyzingAi(false);
    }
  };

  const submitAiQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (trimmed.length < 2) return;
    setAskingAi(true);
    setAiAskError(null);
    try {
      const res = await api.askEmployeesAi(safeAiContext, trimmed, lang);
      setAiAnswer({
        question: trimmed,
        answer: res.answer,
        generatedAt: res.generatedAt,
        model: res.model,
      });
      setAiQuestion('');
    } catch (err) {
      setAiAskError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດຕອບຄຳຖາມ AI ໄດ້ໃນຂະນະນີ້'
            : 'Unable to answer AI question.',
      );
    } finally {
      setAskingAi(false);
    }
  };

  const handleAskFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitAiQuestion(aiQuestion);
  };

  const handleExportCsv = () => {
    const csv = buildEmployeeDetailsCsv(filteredEmployees, offices, departments);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lhse-employee-data-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setExportNotice(
      lang === 'lo'
        ? `ສົ່ງອອກ CSV ສຳເລັດ (${filteredEmployees.length} ຄົນ · UTF-8)`
        : `Exported ${filteredEmployees.length} employee records to UTF-8 CSV.`,
    );
    setTimeout(() => setExportNotice(null), 3500);
  };

  const jumpToDepartmentDetails = (departmentId: string) => {
    setDeptFilter(departmentId);
    setReadinessFilter('ALL');
    setActiveTab('details');
  };

  const jumpToNeedsUpdateDetails = () => {
    setDeptFilter('ALL');
    setOfficeFilter('ALL');
    setReadinessFilter('NEEDS_UPDATE');
    setActiveTab('details');
  };

  const quickQuestions = lang === 'lo' ? QUICK_AI_QUESTIONS_LO : QUICK_AI_QUESTIONS_EN;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 02 · ຊັບພະຍາກອນມະນຸດ & ການວິເຄາະອັດສະລິຍະ' : 'GROUP 02 · HUMAN RESOURCES INTELLIGENCE'}
        title={lang === 'lo' ? 'ຂໍ້ມູນພະນັກງານ — Dashboard AI & ລາຍລະອຽດ' : 'Employee Data — AI Dashboard & Details'}
        description={
          lang === 'lo'
            ? 'ສູນວິເຄາະກຳລັງຄົນດ້ວຍ AI, ຕິດຕາມອັດຕາພະນັກງານທຽບເປົ້າໝາຍ 103 ຄົນ, ກວດສອບຄວາມຄົບຖ້ວນຂອງຂໍ້ມູນ HR, ເບິ່ງລາຍລະອຽດລາຍບຸກຄົນ ແລະ ນຳເຂົ້າຂໍ້ມູນ Excel.'
            : 'Workforce intelligence dashboard with server-side AI insights, department target tracking (103 target headcount), 360-degree employee details, and Excel master import.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredEmployees.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#2879C5]" />
              <span>{lang === 'lo' ? 'ສົ່ງອອກ CSV' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('dashboard-ai');
                void handleRunAiAnalysis();
              }}
              disabled={analyzingAi}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {analyzingAi ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
              <span>
                {analyzingAi
                  ? lang === 'lo'
                    ? 'ກຳລັງວິເຄາະດ້ວຍ AI...'
                    : 'Analyzing with AI...'
                  : lang === 'lo'
                    ? 'ວິເຄາະຂໍ້ມູນດ້ວຍ AI'
                    : 'Run AI Analysis'}
              </span>
            </button>
          </>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label={lang === 'lo' ? 'ແຖບຍ່ອຍຂໍ້ມູນພະນັກງານ' : 'Employee Data Tabs'}
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'dashboard-ai'}
                onClick={() => setActiveTab('dashboard-ai')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'dashboard-ai'
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'Dashboard AI' : 'AI Dashboard'}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'details'}
                onClick={() => setActiveTab('details')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'details'
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ລາຍລະອຽດພະນັກງານ' : 'Employee Details'}</span>
                <span className="font-mono text-[11px] opacity-80 tabular-nums">({employees.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'import'}
                onClick={() => setActiveTab('import')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'import'
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{lang === 'lo' ? 'ນຳເຂົ້າຂໍ້ມູນ Excel' : 'Import Excel'}</span>
              </button>
            </div>
            {exportNotice && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {exportNotice}
              </span>
            )}
          </div>
        }
      />

      {/* TAB 1: DASHBOARD AI */}
      {activeTab === 'dashboard-ai' && (
        <div className="space-y-6">
          {/* 4 KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label={lang === 'lo' ? 'ພະນັກງານປັດຈຸບັນ / ເປົ້າໝາຍ' : 'Active / Target Headcount'}
              value={intelligence.activeEmployees}
              subValue={`/ ${intelligence.targetHeadcount}`}
              caption={
                lang === 'lo'
                  ? `ບັນລຸ ${intelligence.fillRatePercent}% ຂອງແຜນກຳລັງຄົນ`
                  : `${intelligence.fillRatePercent}% of workforce plan filled`
              }
              icon={Users}
              tone="primary"
              onClick={() => setActiveTab('details')}
            />
            <KpiCard
              label={lang === 'lo' ? 'ຄວາມຄົບຖ້ວນຂໍ້ມູນ HR' : 'HR Data Completeness'}
              value={`${intelligence.avgCompletenessPercent}%`}
              subValue={`(${intelligence.completeProfilesCount}/${intelligence.totalEmployees})`}
              caption={
                lang === 'lo'
                  ? `ຕ້ອງອັບເດດເພີ່ມ ${intelligence.needsUpdateCount} ຄົນ`
                  : `${intelligence.needsUpdateCount} profiles need updates`
              }
              icon={UserCheck}
              tone={intelligence.needsUpdateCount > 0 ? 'warning' : 'success'}
              onClick={jumpToNeedsUpdateDetails}
            />
            <KpiCard
              label={lang === 'lo' ? 'ອາຍຸງານສະເລ່ຍ & ສິດພັກປະຈຳປີ' : 'Avg Tenure & Art. 57 Eligible'}
              value={intelligence.avgTenureYears}
              subValue={lang === 'lo' ? 'ປີ' : 'yrs'}
              caption={
                lang === 'lo'
                  ? `ຄົບເງື່ອນໄຂພັກປະຈຳປີ (>=1 ປີ): ${intelligence.eligibleAnnualLeaveCount} ຄົນ`
                  : `Annual leave eligible (>=1 yr): ${intelligence.eligibleAnnualLeaveCount}`
              }
              icon={CalendarCheck2}
              tone="accent"
            />
            <KpiCard
              label={lang === 'lo' ? 'ຂໍ້ມູນຍັງຂາດ (ຮູບ/ອີເມວ/ເບີໂທ)' : 'Missing Key HR Fields'}
              value={
                intelligence.dataQualityGaps.missingPhoto +
                intelligence.dataQualityGaps.missingEmail +
                intelligence.dataQualityGaps.missingPhone
              }
              subValue={lang === 'lo' ? 'ລາຍການ' : 'fields'}
              caption={
                lang === 'lo'
                  ? `ຂາດຮູບ 3×4: ${intelligence.dataQualityGaps.missingPhoto} · ຂາດອີເມວ: ${intelligence.dataQualityGaps.missingEmail}`
                  : `No photo: ${intelligence.dataQualityGaps.missingPhoto} · No email: ${intelligence.dataQualityGaps.missingEmail}`
              }
              icon={AlertTriangle}
              tone={intelligence.needsUpdateCount > 0 ? 'warning' : 'success'}
              onClick={jumpToNeedsUpdateDetails}
            />
          </div>

          {/* AI Executive Intelligence Panel */}
          <SectionCard
            title={lang === 'lo' ? 'Dashboard AI — ຜູ້ຊ່ວຍວິເຄາະກຳລັງຄົນອັດສະລິຍະ' : 'AI Workforce Analyst'}
            subtitle={
              lang === 'lo'
                ? 'ປະມວນຜົນຜ່ານ Server-Side AI ໂດຍໃຊ້ຂໍ້ມູນສະຫຼຸບທີ່ປອດໄພ (ບໍ່ສົ່ງເບີໂທ ຫຼື ຂໍ້ມູນສ່ວນຕົວລັບ)'
                : 'Server-side AI analysis over DLP-safe aggregated workforce metrics (no private PII transmitted)'
            }
            action={
              <button
                type="button"
                onClick={() => void handleRunAiAnalysis()}
                disabled={analyzingAi}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {analyzingAi ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                <span>
                  {aiBriefing
                    ? lang === 'lo'
                      ? 'ວິເຄາະໃໝ່'
                      : 'Refresh AI Briefing'
                    : lang === 'lo'
                      ? 'ສ້າງບົດວິເຄາະ AI'
                      : 'Generate AI Briefing'}
                </span>
              </button>
            }
          >
            <div className="space-y-5">
              {aiBriefingError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{aiBriefingError}</span>
                </div>
              )}

              {aiBriefing ? (
                <div className="space-y-5">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#12365B] dark:text-sky-400">
                        {lang === 'lo' ? 'ບົດສະຫຼຸບສຳລັບຜູ້ບໍລິຫານ (Executive AI Summary)' : 'Executive AI Summary'}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums">
                        {aiBriefing.model} · {new Date(aiBriefing.generatedAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                      {lang === 'lo' ? aiBriefing.executiveSummaryLo : aiBriefing.executiveSummaryEn}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Key Findings */}
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {lang === 'lo' ? 'ຂໍ້ຄົ້ນພົບຫຼັກຈາກຂໍ້ມູນພະນັກງານ' : 'Key Workforce Findings'}
                      </h3>
                      <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                        {aiBriefing.keyFindings.map((finding, idx) => (
                          <div key={idx} className="p-3.5 space-y-1">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white">
                              {idx + 1}. {lang === 'lo' ? finding.titleLo : finding.titleEn}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              {lang === 'lo' ? finding.detailLo : finding.detailEn}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Actionable Recommendations + Watchlist */}
                    <div className="space-y-4">
                      <div className="space-y-2.5">
                        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {lang === 'lo' ? 'ຄຳແນະນຳສຳລັບຝ່າຍ HR & ຜູ້ບໍລິຫານ' : 'Prioritized HR Recommendations'}
                        </h3>
                        <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          {aiBriefing.recommendations.map((rec, idx) => (
                            <div key={idx} className="p-3.5 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                                <span className="font-semibold text-[#12365B] dark:text-sky-400">
                                  {rec.targetArea}
                                </span>
                                <span
                                  className={
                                    rec.priority === 'HIGH'
                                      ? 'font-semibold text-red-600 dark:text-red-400'
                                      : rec.priority === 'MEDIUM'
                                        ? 'font-semibold text-amber-600 dark:text-amber-400'
                                        : 'text-slate-500'
                                  }
                                >
                                  {rec.priority}
                                </span>
                              </div>
                              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                {lang === 'lo' ? rec.actionLo : rec.actionEn}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>

                      {(lang === 'lo' ? aiBriefing.complianceWatchlistLo : aiBriefing.complianceWatchlistEn).length > 0 && (
                        <div className="space-y-1.5">
                          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {lang === 'lo' ? 'ຂໍ້ຄວນຕິດຕາມດ້ານກົດໝາຍແຮງງານ & ຂໍ້ມູນ HR' : 'Compliance & Data Readiness Watchlist'}
                          </h3>
                          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                            {(lang === 'lo'
                              ? aiBriefing.complianceWatchlistLo
                              : aiBriefing.complianceWatchlistEn
                            ).map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#2879C5] shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {lang === 'lo'
                        ? 'ພ້ອມວິເຄາະໂຄງສ້າງພະນັກງານ LHSE ແບບອັດຕະໂນມັດ'
                        : 'Ready to generate an executive AI workforce briefing'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'lo'
                        ? 'ກົດ "ສ້າງບົດວິເຄາະ AI" ເພື່ອໃຫ້ AI ສະຫຼຸບຊ່ອງຫວ່າງກຳລັງຄົນຕາມພະແນກ, ອາຍຸງານ, ສິດລາພັກມາດຕາ 57 ແລະ ຄວາມຄົບຖ້ວນຂອງຂໍ້ມູນ HR.'
                        : 'Click "Generate AI Briefing" to analyze staffing gaps, tenure distribution, Art. 57 eligibility, and HR profile completeness.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Interactive AI Q&A Prompt Bar */}
              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                <form onSubmit={handleAskFormSubmit} className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="employee-ai-question" className="sr-only">
                    {lang === 'lo' ? 'ຖາມ AI ກ່ຽວກັບຂໍ້ມູນພະນັກງານ' : 'Ask AI about employee data'}
                  </label>
                  <input
                    id="employee-ai-question"
                    type="text"
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    placeholder={
                      lang === 'lo'
                        ? 'ຖາມ AI ກ່ຽວກັບຂໍ້ມູນພະນັກງານ (ຕົວຢ່າງ: ພະແນກໃດຂາດຄົນຫຼາຍສຸດ?)...'
                        : 'Ask AI about workforce metrics (e.g. Which department needs hiring most?)...'
                    }
                    className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={askingAi || aiQuestion.trim().length < 2}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#2879C5] hover:bg-[#1E63A6] text-white transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {askingAi ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>{lang === 'lo' ? 'ຖາມ AI' : 'Ask AI'}</span>
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2">
                  {quickQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={askingAi}
                      onClick={() => void submitAiQuestion(q)}
                      className="text-left text-[11px] px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#2879C5] hover:text-[#12365B] dark:hover:text-sky-300 transition-colors disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                {aiAskError && (
                  <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                    {aiAskError}
                  </div>
                )}

                {aiAnswer && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {lang === 'lo' ? 'ຄຳຖາມ:' : 'Q:'} {aiAnswer.question}
                      </span>
                      <span className="font-mono tabular-nums">{aiAnswer.model}</span>
                    </div>
                    {renderFormattedAiAnswer(aiAnswer.answer)}
                  </div>
                )}
              </div>
            </div>
          </SectionCard>

          {/* Deterministic Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Department Headcount vs Target */}
            <div className="lg:col-span-7">
              <SectionCard
                title={lang === 'lo' ? 'ອັດຕາພະນັກງານຕາມພະແນກ ທຽບກັບເປົ້າໝາຍ' : 'Department Headcount vs Target'}
                subtitle={
                  lang === 'lo'
                    ? 'ຄລິກພະແນກເພື່ອເປີດເບິ່ງລາຍຊື່ ແລະ ລາຍລະອຽດພະນັກງານໃນພະແນກນັ້ນ'
                    : 'Click any department to open its filtered employee roster'
                }
              >
                <div className="space-y-4">
                  {intelligence.byDepartment.map((dept) => (
                    <button
                      key={dept.departmentId}
                      type="button"
                      onClick={() => jumpToDepartmentDetails(dept.departmentId)}
                      className="w-full text-left group space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 truncate">
                          <span className="font-mono font-semibold text-[#12365B] dark:text-sky-400 group-hover:underline">
                            {dept.code}
                          </span>
                          <span className="text-slate-400"> · </span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {lang === 'lo' ? dept.nameLo : dept.nameEn}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                          <span className="font-bold text-slate-900 dark:text-white">{dept.actual}</span>
                          <span> / {dept.target}</span>
                          <span className="text-slate-400"> ({dept.fillPercent}%)</span>
                        </div>
                      </div>
                      <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#2879C5] transition-all"
                          style={{ width: `${Math.max(dept.fillPercent, dept.actual > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {lang === 'lo' ? `ຂໍ້ມູນຄົບຖ້ວນ: ${dept.completeCount}/${dept.actual}` : `Complete profiles: ${dept.completeCount}/${dept.actual}`}
                        </span>
                        <span className="font-mono tabular-nums">
                          {dept.gap > 0
                            ? lang === 'lo'
                              ? `ຍັງຂາດ ${dept.gap} ຕຳແໜ່ງ`
                              : `${dept.gap} open seats`
                            : lang === 'lo'
                              ? 'ຄົບຕາມເປົ້າໝາຍ'
                              : 'At target'}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </SectionCard>
            </div>

            {/* Office, Contract & Tenure Breakdown */}
            <div className="lg:col-span-5 space-y-6">
              <SectionCard
                title={lang === 'lo' ? 'ການກະຈາຍຕາມຫ້ອງການ & ປະເພດສັນຍາ' : 'Office & Employment Type Breakdown'}
              >
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {lang === 'lo' ? 'ສະຖານທີ່ຫ້ອງການ' : 'Offices'}
                    </div>
                    {intelligence.byOffice.map((off) => (
                      <div key={off.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-800 dark:text-slate-200 truncate">
                            {lang === 'lo' ? off.labelLo : off.labelEn}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                            {off.count} ({off.percentage}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#12365B] dark:bg-sky-500"
                            style={{ width: `${Math.max(off.percentage, off.count > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {lang === 'lo' ? 'ປະເພດການຈ້າງງານ' : 'Employment Classification'}
                    </div>
                    {intelligence.byEmploymentType.map((item) => (
                      <div key={item.key} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 dark:text-slate-300">
                          {lang === 'lo' ? item.labelLo : item.labelEn}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                          {item.count} ({item.percentage}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </SectionCard>

              <SectionCard
                title={lang === 'lo' ? 'ຊ່ວງອາຍຸງານພະນັກງານ (Tenure)' : 'Workforce Tenure Distribution'}
              >
                <div className="space-y-2.5">
                  {intelligence.tenureBands.map((band) => (
                    <div key={band.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 dark:text-slate-300">
                          {lang === 'lo' ? band.labelLo : band.labelEn}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {band.count} ({band.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                          style={{ width: `${Math.max(band.percentage, band.count > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EMPLOYEE DETAILS (MASTER-DETAIL) */}
      {activeTab === 'details' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="sm:col-span-2 relative">
              <label htmlFor="emp-detail-search" className="sr-only">
                {lang === 'lo' ? 'ຄົ້ນຫາພະນັກງານ' : 'Search employees'}
              </label>
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="emp-detail-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'lo'
                    ? 'ຄົ້ນຫາລະຫັດ LHSE, ຊື່, ຕຳແໜ່ງ, ອີເມວ ຫຼື ເບີໂທ...'
                    : 'Search code, name, position, email, or phone...'
                }
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມຫ້ອງການ' : 'Filter by office'}
              value={officeFilter}
              onChange={(e) => setOfficeFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກຫ້ອງການ' : 'All Offices'}</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} · {lang === 'lo' ? o.nameLo : o.nameEn}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມພະແນກ' : 'Filter by department'}
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກພະແນກ' : 'All Departments'}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} · {lang === 'lo' ? d.nameLo : d.nameEn}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມປະເພດສັນຍາ' : 'Filter by employment type'}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກປະເພດສັນຍາ' : 'All Contract Types'}</option>
              <option value="FULL_TIME">{lang === 'lo' ? 'ພະນັກງານປະຈຳ (Full-Time)' : 'Full-Time'}</option>
              <option value="CONTRACT">{lang === 'lo' ? 'ສັນຍາຈ້າງ (Contract)' : 'Contract'}</option>
              <option value="PROBATION">{lang === 'lo' ? 'ທົດລອງວຽກ (Probation)' : 'Probation'}</option>
            </select>

            <select
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງຄວາມຄົບຖ້ວນຂໍ້ມູນ' : 'Filter by profile readiness'}
              value={readinessFilter}
              onChange={(e) => setReadinessFilter(e.target.value as 'ALL' | 'COMPLETE' | 'NEEDS_UPDATE')}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກສະຖານະຂໍ້ມູນ' : 'All Data States'}</option>
              <option value="COMPLETE">{lang === 'lo' ? 'ຂໍ້ມູນຄົບ 100%' : 'Complete (100%)'}</option>
              <option value="NEEDS_UPDATE">{lang === 'lo' ? 'ຕ້ອງອັບເດດເພີ່ມ' : 'Needs HR Update'}</option>
            </select>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Left: Master Roster Table */}
            <div className="xl:col-span-7">
              <SectionCard
                title={lang === 'lo' ? 'ລາຍຊື່ພະນັກງານ' : 'Employee Roster'}
                subtitle={
                  lang === 'lo'
                    ? `ສະແດງ ${filteredEmployees.length} ຈາກທັງໝົດ ${employees.length} ຄົນ`
                    : `Showing ${filteredEmployees.length} of ${employees.length} employees`
                }
                action={
                  hasDetailFilters ? (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ລ້າງຕົວກັ່ນຕອງ' : 'Reset'}</span>
                    </button>
                  ) : undefined
                }
                noPadding
              >
                {filteredEmployees.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    {lang === 'lo' ? 'ບໍ່ພົບພະນັກງານຕາມເງື່ອນໄຂທີ່ຄົ້ນຫາ' : 'No employees match the current filters.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ / ຊື່' : 'Employee'}</th>
                          <th className="px-3 py-2.5 text-left font-medium">{lang === 'lo' ? 'ພະແນກ / ຫ້ອງການ' : 'Dept / Office'}</th>
                          <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ອາຍຸງານ' : 'Tenure'}</th>
                          <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ຄວາມຄົບ' : 'Ready'}</th>
                          <th className="px-3 py-2.5 text-right font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                        {filteredEmployees.map((emp) => {
                          const dept = deptMap.get(emp.departmentId);
                          const off = officeMap.get(emp.officeId);
                          const check = evaluateEmployeeProfileCompleteness(emp);
                          const tenure = calculateTenureYears(emp.hireDate);
                          const isSelected = emp.id === selectedEmpId;

                          return (
                            <tr
                              key={emp.id}
                              onClick={() => setSelectedEmpId(emp.id)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#2879C5]/8 dark:bg-sky-500/15'
                                  : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="px-3 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedEmpId(emp.id)}
                                  className="text-left block w-full"
                                >
                                  <div className="font-mono font-semibold text-[#12365B] dark:text-sky-400">
                                    {emp.employeeCode}
                                  </div>
                                  <div className="font-medium text-slate-900 dark:text-white">
                                    {lang === 'lo' ? emp.fullNameLo : emp.fullNameEn}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                                    {lang === 'lo' ? emp.positionLo : emp.positionEn}
                                  </div>
                                </button>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                                  {dept?.code ?? '—'}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {off?.code ?? '—'}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {tenure} {lang === 'lo' ? 'ປີ' : 'y'}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                <span
                                  className={
                                    check.isComplete
                                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                      : 'font-semibold text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  {check.scorePercent}%
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <StatusText status={emp.status} />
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

            {/* Right: 360-Degree Employee Detail Inspector */}
            <div className="xl:col-span-5 xl:sticky xl:top-20">
              <EmployeeDetailInspector
                lang={lang}
                employee={selectedEmployee}
                offices={offices}
                departments={departments}
                employees={employees}
                api={api}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EXISTING EXCEL IMPORT CENTER (PRESERVED INTACT) */}
      {activeTab === 'import' && (
        <EmployeeImportCenter
          lang={lang}
          offices={offices}
          departments={departments}
          api={api}
          onCommitted={onRefresh}
        />
      )}
    </div>
  );
}
