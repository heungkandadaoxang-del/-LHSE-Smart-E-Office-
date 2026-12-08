import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { Language, LHSE_ORGANIZATION } from './phase0/blueprintData';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DashboardPayload } from './phase1/types';
import {
  ENTERPRISE_SIDEBAR_GROUPS,
  EnterpriseRoute,
  ROUTE_PATH_MAP,
  findRouteMeta,
  resolvePathToRoute,
} from './config/navigation';
import { LoginPortal } from './components/phase1/LoginPortal';
import { DashboardPage } from './components/phase1/DashboardPage';
import { OrganizationPage } from './components/phase1/OrganizationPage';
import { EmployeesPage } from './components/phase1/EmployeesPage';
import { WorkflowsPage } from './components/phase1/WorkflowsPage';
import { IamPage } from './components/phase1/IamPage';
import { AuditLogsPage } from './components/phase1/AuditLogsPage';
import { SettingsPage } from './components/phase1/SettingsPage';
import { ArchitectureDocsPage, Phase0SubTab } from './components/phase1/ArchitectureDocsPage';
import { SecurityVerificationPage } from './components/phase2/SecurityVerificationPage';
import { ReportingPage } from './components/phase2/ReportingPage';
import { ModuleWorkspacePage } from './components/phase2/ModuleWorkspacePage';
import { CorrespondencePage } from './components/phase2/CorrespondencePage';
import { DocumentVaultPage } from './components/phase2/DocumentVaultPage';
import { MeetingsPage } from './components/phase2/MeetingsPage';
import { NotificationsPage } from './components/phase2/NotificationsPage';
import { MfaModal } from './components/phase2/MfaModal';
import { GlobalSearchModal, SearchJumpTarget } from './components/phase0/GlobalSearchModal';
import { HrmDashboardPage } from './components/phase3/HrmDashboardPage';
import { HrmOrgStructurePage } from './components/phase3/HrmOrgStructurePage';
import { HrmAttendancePage } from './components/phase3/HrmAttendancePage';
import { HrmLeaveOtPage } from './components/phase3/HrmLeaveOtPage';
import { HrmPayrollPage } from './components/phase3/HrmPayrollPage';
import { HrmTalentWelfarePage } from './components/phase3/HrmTalentWelfarePage';
import { HrmReportsPage } from './components/phase3/HrmReportsPage';
import { EmployeeDataAiHubPage } from './components/phase3/EmployeeDataAiHubPage';
import { FinanceDashboardPage } from './components/phase4/FinanceDashboardPage';
import { AccountingLedgerPage } from './components/phase4/AccountingLedgerPage';
import { TreasuryBudgetPage } from './components/phase4/TreasuryBudgetPage';
import { ArApPage } from './components/phase4/ArApPage';
import { CrmSalesPage } from './components/phase4/CrmSalesPage';
import { ProcurementSuppliersPage } from './components/phase4/ProcurementSuppliersPage';
import { InventoryWarehousePage } from './components/phase4/InventoryWarehousePage';
import { FinancialReportsPage } from './components/phase4/FinancialReportsPage';

const MOBILE_SHORTCUT_ITEMS: Array<{
  route: EnterpriseRoute;
  labelLo: string;
  labelEn: string;
}> = [
  { route: 'dashboard', labelLo: 'ໜ້າຫຼັກ', labelEn: 'Home' },
  { route: 'workflows', labelLo: 'ອະນຸມັດ', labelEn: 'Approve' },
  { route: 'employees', labelLo: 'ພະນັກງານ', labelEn: 'Staff' },
  { route: 'reporting', labelLo: 'ລາຍງານ', labelEn: 'Reports' },
  { route: 'security-verification', labelLo: 'ກວດສອບ', labelEn: 'Security' },
];

function EnterpriseShell() {
  const {
    mode,
    currentUser,
    organization,
    loading: authLoading,
    authError,
    popupBlocked,
    api,
    signInWithGoogle,
    signInWithGoogleRedirect,
    enterDemoPreview,
    exitWorkspace,
    refreshProfile,
  } = useAuth();

  const initialResolved = useMemo(() => resolvePathToRoute(window.location.pathname), []);
  const [lang, setLang] = useState<Language>('lo');
  const [darkMode, setDarkMode] = useState(false);
  const [activeRoute, setActiveRoute] = useState<EnterpriseRoute>(initialResolved.route);
  const [selectedJournalId, setSelectedJournalId] = useState<string | null>(initialResolved.journalId ?? null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(initialResolved.customerId ?? null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    g01: true,
    g02: true,
    g03: true,
    g04: true,
    g06: true,
    g09: true,
    g10: true,
    g11: true,
    g12: true,
    g13: true,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mfaModalOpen, setMfaModalOpen] = useState(false);

  const [archInitialSubTab, setArchInitialSubTab] = useState<Phase0SubTab>('overview');
  const [archDocId, setArchDocId] = useState('master-requirements');
  const [archModulesQuery, setArchModulesQuery] = useState('');
  const [archSchemaQuery, setArchSchemaQuery] = useState('');
  const [archSeedKey, setArchSeedKey] = useState(0);

  const [dashboardData, setDashboardData] = useState<DashboardPayload | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    if (mode === 'unauthenticated') return;
    setDataLoading(true);
    setDataError(null);
    try {
      const payload = await api.getDashboard();
      setDashboardData(payload);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setDataLoading(false);
    }
  }, [api, mode]);

  useEffect(() => {
    if (mode !== 'unauthenticated') {
      refreshWorkspaceData();
    } else {
      setDashboardData(null);
    }
  }, [mode, refreshWorkspaceData]);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolvePathToRoute(window.location.pathname);
      setActiveRoute(resolved.route);
      setSelectedJournalId(resolved.journalId ?? null);
      setSelectedCustomerId(resolved.customerId ?? null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback((route: EnterpriseRoute) => {
    setActiveRoute(route);
    setSelectedJournalId(null);
    setSelectedCustomerId(null);
    const mappedPath = ROUTE_PATH_MAP[route];
    if (mappedPath && window.location.pathname !== mappedPath) {
      window.history.pushState({}, '', mappedPath);
    }
    const meta = findRouteMeta(route);
    setExpandedGroups((prev) => ({ ...prev, [meta.group.id]: true }));
    setMobileMenuOpen(false);
  }, []);

  const handleGlobalJump = (target: SearchJumpTarget) => {
    navigateTo('architecture');
    setArchInitialSubTab(target.tab as Phase0SubTab);
    if (target.docId) setArchDocId(target.docId);
    if (target.tab === 'modules' && target.query) setArchModulesQuery(target.query);
    if (target.tab === 'schema' && target.query) setArchSchemaQuery(target.query);
    setArchSeedKey((k) => k + 1);
  };

  const filteredSidebarGroups = useMemo(() => {
    const q = sidebarFilter.trim().toLowerCase();
    if (!q) return ENTERPRISE_SIDEBAR_GROUPS;
    return ENTERPRISE_SIDEBAR_GROUPS.filter(
      (g) =>
        g.number.includes(q) ||
        g.labelLo.toLowerCase().includes(q) ||
        g.labelEn.toLowerCase().includes(q) ||
        g.children.some(
          (c) =>
            c.labelLo.toLowerCase().includes(q) ||
            c.labelEn.toLowerCase().includes(q),
        ),
    );
  }, [sidebarFilter]);

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  if (mode === 'unauthenticated') {
    return (
      <LoginPortal
        lang={lang}
        darkMode={darkMode}
        loading={authLoading}
        authError={authError}
        popupBlocked={popupBlocked}
        onChangeLang={setLang}
        onToggleDark={() => setDarkMode((d) => !d)}
        onSignInWithGoogle={signInWithGoogle}
        onSignInWithRedirect={signInWithGoogleRedirect}
        onEnterDemoPreview={enterDemoPreview}
      />
    );
  }

  const routeMeta = findRouteMeta(activeRoute);
  const offices = dashboardData?.offices ?? [];
  const departments = dashboardData?.departments ?? [];
  const employees = dashboardData?.employees ?? [];
  const workflows = dashboardData?.workflows ?? [];
  const unreadNotificationsCount = dashboardData?.unreadNotificationsCount ?? 0;
  const pendingApprovalCount = workflows.filter(
    (w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW',
  ).length;

  const renderSidebarNav = (isMobileDrawer: boolean) => (
    <div className="flex-1 flex flex-col min-h-0">
      {(!sidebarCollapsed || isMobileDrawer) && (
        <div className="px-3 pt-3 pb-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={sidebarFilter}
              onChange={(e) => setSidebarFilter(e.target.value)}
              placeholder={lang === 'lo' ? 'ກັ່ນຕອງ 13 ກຸ່ມ...' : 'Filter 13 groups...'}
              aria-label={lang === 'lo' ? 'ກັ່ນຕອງເມນູ 13 ກຸ່ມ' : 'Filter 13 sidebar groups'}
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-slate-800/80 border border-slate-700/80 text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#2879C5]"
            />
          </div>
        </div>
      )}

      <nav
        aria-label={lang === 'lo' ? 'ເມນູຫຼັກ 13 ກຸ່ມ LHSE' : 'LHSE 13-Group Enterprise Navigation'}
        className="flex-1 px-2.5 py-2 space-y-1 overflow-y-auto sidebar-scroll"
      >
        {filteredSidebarGroups.map((group) => {
          const GroupIcon = group.icon;
          const groupHasActive = group.children.some((c) => c.route === activeRoute);
          const isSingleChild = group.children.length === 1;
          const isExpanded =
            sidebarFilter.trim().length > 0 ||
            Boolean(expandedGroups[group.id]) ||
            groupHasActive;

          if (sidebarCollapsed && !isMobileDrawer) {
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => navigateTo(group.defaultRoute)}
                title={`${group.number}. ${lang === 'lo' ? group.labelLo : group.labelEn}`}
                className={`w-full flex items-center justify-center p-2.5 rounded-lg transition-colors ${
                  groupHasActive
                    ? 'bg-[#12365B] text-white border border-[#2879C5]/50'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <GroupIcon className="w-4 h-4 shrink-0" />
              </button>
            );
          }

          if (isSingleChild) {
            const child = group.children[0];
            const active = activeRoute === child.route;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => navigateTo(child.route)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#12365B] text-white'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <GroupIcon className="w-4 h-4 shrink-0 text-sky-400/90" />
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">{group.number}</span>
                  <span className="truncate">{lang === 'lo' ? group.labelLo : group.labelEn}</span>
                </span>
              </button>
            );
          }

          return (
            <div key={group.id} className="space-y-0.5">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isExpanded}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  groupHasActive
                    ? 'text-white bg-slate-800/70'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <GroupIcon className="w-4 h-4 shrink-0 text-sky-400/90" />
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">{group.number}</span>
                  <span className="truncate">{lang === 'lo' ? group.labelLo : group.labelEn}</span>
                </span>
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </button>

              {isExpanded && (
                <div className="pl-5 space-y-0.5 py-0.5">
                  {group.children.map((child) => {
                    const ChildIcon = child.icon;
                    const active = activeRoute === child.route;
                    return (
                      <button
                        key={child.route}
                        type="button"
                        onClick={() => navigateTo(child.route)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                          active
                            ? 'bg-[#12365B] text-white font-medium'
                            : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <ChildIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{lang === 'lo' ? child.labelLo : child.labelEn}</span>
                        </span>
                        {child.route === 'workflows' && pendingApprovalCount > 0 && (
                          <span className="font-mono text-[10px] font-semibold text-amber-300 tabular-nums shrink-0">
                            {pendingApprovalCount}
                          </span>
                        )}
                        {child.route === 'notifications' && unreadNotificationsCount > 0 && (
                          <span className="font-mono text-[10px] font-semibold text-sky-300 tabular-nums shrink-0">
                            {unreadNotificationsCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7FB] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop 13-Group Enterprise Sidebar */}
      <aside
        aria-label={lang === 'lo' ? 'ແຖບນຳທາງ LHSE' : 'LHSE Enterprise Sidebar'}
        className={`hidden md:flex flex-col shrink-0 bg-[#0F172A] text-slate-200 border-r border-slate-800 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[70px]' : 'w-[280px]'
        }`}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#12365B] border border-[#2879C5]/50 flex items-center justify-center font-mono text-xs font-bold text-white shrink-0">
              LH
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-semibold text-sm text-white truncate whitespace-nowrap leading-tight">
                  {LHSE_ORGANIZATION.appNameEn}
                </div>
                <div className="font-mono text-[10px] text-sky-400/90 truncate">
                  13-Group Enterprise
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors shrink-0"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {renderSidebarNav(false)}

        {!sidebarCollapsed && currentUser && (
          <div className="p-3.5 border-t border-slate-800 text-xs text-slate-400 space-y-1 shrink-0">
            <div className="font-medium text-slate-100 truncate">{currentUser.displayName}</div>
            <div className="font-mono text-[11px] text-sky-400 truncate">{currentUser.roleCode}</div>
            <button
              type="button"
              onClick={exitWorkspace}
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ອອກຈາກລະບົບ' : 'Sign out'}</span>
            </button>
          </div>
        )}
      </aside>

      {/* Mobile Drawer (All 13 Groups) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-slate-950/60"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-[290px] max-w-[85vw] h-full bg-[#0F172A] text-slate-100 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[#12365B] border border-[#2879C5]/50 flex items-center justify-center font-mono text-[11px] font-bold text-white">
                  LH
                </div>
                <span className="font-semibold text-sm text-white">{LHSE_ORGANIZATION.appNameEn}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav(true)}
            <div className="p-3.5 border-t border-slate-800 shrink-0">
              <button
                type="button"
                onClick={exitWorkspace}
                className="flex items-center gap-2 text-xs text-slate-300 hover:text-white"
              >
                <LogOut className="w-4 h-4" />
                <span>{lang === 'lo' ? 'ອອກຈາກລະບົບ' : 'Sign out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {gmpQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* Isolated Demo Banner — strictly shown only in Demo Preview mode */}
        {mode === 'demo' && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900 px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <span>
              {lang === 'lo'
                ? 'ໂໝດຂໍ້ມູນຕົວຢ່າງ (ISOLATED DEMO PREVIEW) — ຂໍ້ມູນນີ້ແຍກອອກຈາກລະບົບຈິງ 100%.'
                : 'ISOLATED DEMO PREVIEW — Sample data is completely separated from production records.'}
            </span>
            <button
              type="button"
              onClick={signInWithGoogle}
              className="font-semibold text-[#12365B] dark:text-sky-300 hover:underline whitespace-nowrap"
            >
              {lang === 'lo' ? 'ເຂົ້າສູ່ລະບົບດ້ວຍ Google →' : 'Sign in with Google →'}
            </button>
          </div>
        )}

        {/* Top Breadcrumb & Controls Header */}
        <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#0F172A] border-b border-slate-200/90 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={lang === 'lo' ? 'ເປີດເມນູ 13 ກຸ່ມ' : 'Open 13-group menu'}
              className="md:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="font-mono text-xs text-[#2879C5] dark:text-sky-400 hidden sm:inline shrink-0">
                {routeMeta.group.number}
              </span>
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:inline truncate max-w-[200px]">
                {lang === 'lo' ? routeMeta.group.labelLo : routeMeta.group.labelEn}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-semibold text-[#12365B] dark:text-white truncate">
                {lang === 'lo' ? routeMeta.item.labelLo : routeMeta.item.labelEn}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMfaModalOpen(true)}
              aria-label={lang === 'lo' ? 'ຢືນຢັນ MFA & Session' : 'Session MFA & Active Sessions'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                currentUser?.mfaVerified
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">
                {currentUser?.mfaVerified
                  ? currentUser.stepUpVerified
                    ? 'MFA · Step-Up'
                    : 'Session MFA'
                  : 'Verify MFA'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('notifications')}
              aria-label={lang === 'lo' ? 'ສູນແຈ້ງເຕືອນ' : 'Notification Center'}
              className="relative p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#DC2626] text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={lang === 'lo' ? 'ຄົ້ນຫາທົ່ວລະບົບ (Ctrl+K)' : 'Global search (Ctrl+K)'}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'lo' ? 'ຄົ້ນຫາ' : 'Search'}</span>
              <kbd className="hidden md:inline font-mono text-[10px] text-slate-500 dark:text-slate-400">Ctrl+K</kbd>
            </button>

            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg" role="group" aria-label="Language switch">
              <button
                type="button"
                onClick={() => setLang('lo')}
                aria-pressed={lang === 'lo'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  lang === 'lo'
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                ລາວ
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  lang === 'en'
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Active Enterprise Viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1380px] w-full mx-auto pb-20 md:pb-10">
          {activeRoute === 'dashboard' && (
            <DashboardPage
              lang={lang}
              api={api}
              data={dashboardData}
              loading={dataLoading}
              error={dataError}
              onNavigate={navigateTo}
              onRetry={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'organization' && (
            <OrganizationPage
              lang={lang}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'hrm-dashboard' && (
            <HrmDashboardPage lang={lang} api={api} onNavigate={navigateTo} />
          )}
          {(activeRoute === 'employees' || activeRoute === 'hrm-transfers') && (
            <EmployeesPage
              lang={lang}
              initialTab="directory"
              employees={employees}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'hrm-employee-import' && (
            <EmployeeDataAiHubPage
              lang={lang}
              employees={employees}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {(activeRoute === 'hrm-org-chart' ||
            activeRoute === 'hrm-positions' ||
            activeRoute === 'hrm-contracts') && (
            <HrmOrgStructurePage
              lang={lang}
              initialTab={
                activeRoute === 'hrm-positions'
                  ? 'positions'
                  : activeRoute === 'hrm-contracts'
                    ? 'contracts'
                    : 'org-chart'
              }
              offices={offices}
              departments={departments}
              employees={employees}
              api={api}
            />
          )}
          {(activeRoute === 'hrm-attendance' ||
            activeRoute === 'hrm-shifts' ||
            activeRoute === 'hrm-holidays') && (
            <HrmAttendancePage
              lang={lang}
              initialTab={
                activeRoute === 'hrm-shifts'
                  ? 'shifts'
                  : activeRoute === 'hrm-holidays'
                    ? 'holidays'
                    : 'attendance'
              }
              offices={offices}
              departments={departments}
              employees={employees}
              api={api}
            />
          )}
          {(activeRoute === 'hrm-leave' || activeRoute === 'hrm-overtime') && (
            <HrmLeaveOtPage
              lang={lang}
              initialTab={activeRoute === 'hrm-overtime' ? 'overtime' : 'leave'}
              employees={employees}
              offices={offices}
              departments={departments}
              api={api}
            />
          )}
          {(activeRoute === 'hrm-payroll' || activeRoute === 'hrm-payslips') && (
            <HrmPayrollPage
              lang={lang}
              initialTab={activeRoute === 'hrm-payslips' ? 'payslips' : 'payroll'}
              employees={employees}
              api={api}
              onOpenMfa={() => setMfaModalOpen(true)}
            />
          )}
          {(activeRoute === 'hrm-performance' ||
            activeRoute === 'hrm-training' ||
            activeRoute === 'hrm-welfare' ||
            activeRoute === 'hrm-business-trips') && (
            <HrmTalentWelfarePage
              lang={lang}
              initialTab={
                activeRoute === 'hrm-training'
                  ? 'training'
                  : activeRoute === 'hrm-welfare'
                    ? 'welfare'
                    : activeRoute === 'hrm-business-trips'
                      ? 'business-trips'
                      : 'performance'
              }
              employees={employees}
              api={api}
            />
          )}
          {activeRoute === 'hrm-reports' && (
            <HrmReportsPage
              lang={lang}
              offices={offices}
              departments={departments}
              api={api}
            />
          )}
          {activeRoute === 'workflows' && (
            <WorkflowsPage
              lang={lang}
              workflows={workflows}
              offices={offices}
              departments={departments}
              mfaVerified={currentUser?.mfaVerified}
              onOpenMfa={() => setMfaModalOpen(true)}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'notifications' && (
            <NotificationsPage
              lang={lang}
              offices={offices}
              departments={departments}
              api={api}
              onNavigate={navigateTo}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'correspondence' && (
            <CorrespondencePage
              lang={lang}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'document-vault' && (
            <DocumentVaultPage
              lang={lang}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'meetings' && (
            <MeetingsPage
              lang={lang}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'iam' && (
            <IamPage
              lang={lang}
              currentUserId={currentUser?.id}
              offices={offices}
              departments={departments}
              api={api}
              onRefresh={refreshWorkspaceData}
            />
          )}
          {activeRoute === 'audit' && <AuditLogsPage lang={lang} api={api} />}
          {activeRoute === 'security-verification' && (
            <SecurityVerificationPage lang={lang} api={api} />
          )}
          {activeRoute === 'reporting' && <ReportingPage lang={lang} data={dashboardData} />}
          {activeRoute === 'settings' && (
            <SettingsPage
              lang={lang}
              organization={dashboardData?.organization ?? organization}
              api={api}
              onRefresh={async () => {
                await refreshWorkspaceData();
                await refreshProfile();
              }}
            />
          )}
          {activeRoute === 'architecture' && (
            <ArchitectureDocsPage
              key={archSeedKey}
              lang={lang}
              initialSubTab={archInitialSubTab}
              initialDocId={archDocId}
              initialModulesQuery={archModulesQuery}
              initialSchemaQuery={archSchemaQuery}
            />
          )}
          {/* PHASE 4 ENTERPRISE ERP WORKSPACES */}
          {activeRoute === 'erp-finance-dashboard' && (
            <FinanceDashboardPage lang={lang} api={api} onNavigate={navigateTo} />
          )}
          {(activeRoute === 'erp-accounts' ||
            activeRoute === 'erp-journals' ||
            activeRoute === 'erp-general-ledger' ||
            activeRoute === 'erp-periods') && (
            <AccountingLedgerPage
              lang={lang}
              initialTab={
                activeRoute === 'erp-accounts'
                  ? 'accounts'
                  : activeRoute === 'erp-general-ledger'
                    ? 'general-ledger'
                    : activeRoute === 'erp-periods'
                      ? 'periods'
                      : 'journals'
              }
              selectedJournalId={selectedJournalId}
              api={api}
              onOpenMfa={() => setMfaModalOpen(true)}
              onSelectJournal={(id) => {
                setSelectedJournalId(id);
                if (id) window.history.pushState({}, '', `/finance/journals/${id}`);
              }}
            />
          )}
          {(activeRoute === 'erp-banks' ||
            activeRoute === 'erp-payments' ||
            activeRoute === 'erp-budgets') && (
            <TreasuryBudgetPage
              lang={lang}
              initialTab={
                activeRoute === 'erp-payments'
                  ? 'payments'
                  : activeRoute === 'erp-budgets'
                    ? 'budgets'
                    : 'banks'
              }
              offices={offices}
              departments={departments}
              api={api}
              onOpenMfa={() => setMfaModalOpen(true)}
            />
          )}
          {(activeRoute === 'erp-receivables' ||
            activeRoute === 'erp-payables' ||
            activeRoute === 'erp-sales-invoices') && (
            <ArApPage
              lang={lang}
              initialTab={activeRoute === 'erp-payables' ? 'payables' : 'receivables'}
              api={api}
            />
          )}
          {(activeRoute === 'erp-customers' ||
            activeRoute === 'erp-prospects' ||
            activeRoute === 'erp-opportunities' ||
            activeRoute === 'erp-activities' ||
            activeRoute === 'erp-quotations' ||
            activeRoute === 'erp-sales-orders') && (
            <CrmSalesPage
              lang={lang}
              initialTab={
                activeRoute === 'erp-prospects'
                  ? 'prospects'
                  : activeRoute === 'erp-opportunities'
                    ? 'opportunities'
                    : activeRoute === 'erp-activities'
                      ? 'activities'
                      : activeRoute === 'erp-quotations'
                        ? 'quotations'
                        : activeRoute === 'erp-sales-orders'
                          ? 'orders'
                          : 'customers'
              }
              selectedCustomerId={selectedCustomerId}
              api={api}
              onSelectCustomer={(id) => {
                setSelectedCustomerId(id);
                if (id) window.history.pushState({}, '', `/crm/customers/${id}`);
              }}
            />
          )}
          {(activeRoute === 'erp-pr' ||
            activeRoute === 'erp-rfq' ||
            activeRoute === 'erp-po' ||
            activeRoute === 'erp-grn' ||
            activeRoute === 'erp-suppliers') && (
            <ProcurementSuppliersPage
              lang={lang}
              initialTab={
                activeRoute === 'erp-rfq'
                  ? 'rfq'
                  : activeRoute === 'erp-po'
                    ? 'orders'
                    : activeRoute === 'erp-grn'
                      ? 'receipts'
                      : activeRoute === 'erp-suppliers'
                        ? 'suppliers'
                        : 'requests'
              }
              api={api}
              onOpenMfa={() => setMfaModalOpen(true)}
            />
          )}
          {(activeRoute === 'erp-products' ||
            activeRoute === 'erp-warehouses' ||
            activeRoute === 'erp-movements' ||
            activeRoute === 'erp-transfers' ||
            activeRoute === 'erp-counts') && (
            <InventoryWarehousePage
              lang={lang}
              initialTab={
                activeRoute === 'erp-products'
                  ? 'products'
                  : activeRoute === 'erp-movements'
                    ? 'movements'
                    : activeRoute === 'erp-transfers'
                      ? 'transfers'
                      : activeRoute === 'erp-counts'
                        ? 'counts'
                        : 'warehouses'
              }
              offices={offices}
              api={api}
              onOpenMfa={() => setMfaModalOpen(true)}
            />
          )}
          {(activeRoute === 'erp-reports' || activeRoute === 'erp-inventory-reports') && (
            <FinancialReportsPage
              lang={lang}
              initialReport={activeRoute === 'erp-inventory-reports' ? 'INVENTORY_VALUATION' : 'TRIAL_BALANCE'}
              offices={offices}
              departments={departments}
              api={api}
            />
          )}
          {(activeRoute === 'mod-finance' ||
            activeRoute === 'mod-business' ||
            activeRoute === 'mod-flyash' ||
            activeRoute === 'mod-procurement' ||
            activeRoute === 'mod-assets' ||
            activeRoute === 'mod-projects' ||
            activeRoute === 'mod-edocument' ||
            activeRoute === 'mod-collab') && (
            <ModuleWorkspacePage
              route={activeRoute}
              lang={lang}
              data={dashboardData}
              onNavigate={navigateTo}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation (5 Primary Shortcuts) */}
      <nav
        aria-label={lang === 'lo' ? 'ເມນູລຸ່ມມືຖື' : 'Mobile bottom navigation'}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white dark:bg-[#0F172A] border-t border-slate-200 dark:border-slate-800 grid grid-cols-5"
      >
        {MOBILE_SHORTCUT_ITEMS.map((shortcut) => {
          const meta = findRouteMeta(shortcut.route);
          const Icon = meta.item.icon;
          const active = activeRoute === shortcut.route;
          return (
            <button
              key={shortcut.route}
              type="button"
              onClick={() => navigateTo(shortcut.route)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'text-[#12365B] dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[68px]">
                {lang === 'lo' ? shortcut.labelLo : shortcut.labelEn}
              </span>
            </button>
          );
        })}
      </nav>

      <GlobalSearchModal
        open={searchOpen}
        lang={lang}
        onClose={() => setSearchOpen(false)}
        onSelect={handleGlobalJump}
      />

      <MfaModal
        open={mfaModalOpen}
        lang={lang}
        mode={mode}
        api={api}
        onClose={() => setMfaModalOpen(false)}
        onVerified={async () => {
          await refreshProfile();
          await refreshWorkspaceData();
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <EnterpriseShell />
    </AuthProvider>
  );
}
