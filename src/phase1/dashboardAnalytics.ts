import { AuditLogRecord, DashboardPayload, DepartmentRecord, WorkflowRequestRecord } from './types';
import { HrmDashboardPayload } from '../phase3/types';
import { FinanceDashboardPayload } from '../phase4/types';

export interface DepartmentWorkflowValueRow {
  departmentId: string;
  code: string;
  nameLo: string;
  nameEn: string;
  requestCount: number;
  totalLak: number;
  approvedLak: number;
  pendingLak: number;
}

export interface ActivityTimelinePoint {
  dateKey: string;
  shortLabel: string;
  workflowCount: number;
  auditCount: number;
  total: number;
}

export interface DonutChartSegment {
  id: string;
  labelLo: string;
  labelEn: string;
  value: number;
  percent: number;
  color: string;
}

export interface CategoryBarDatum {
  id: string;
  labelLo: string;
  labelEn: string;
  value: number;
  color: string;
}

export interface MonthlyFinanceDatum {
  month: string;
  revenue: number;
  expense: number;
  net: number;
}

export interface DepartmentBudgetDatum {
  departmentId: string;
  code: string;
  nameLo: string;
  nameEn: string;
  budget: number;
  actual: number;
  utilizationPercent: number;
  overBudget: boolean;
}

export function toSafeNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatCompactLak(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 1 : 2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(abs >= 100_000_000 ? 0 : 1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  }
  return `${sign}${Math.round(abs)}`;
}

export function filterDashboardByOffice(
  data: DashboardPayload | null,
  selectedOfficeId: string,
): {
  employees: DashboardPayload['employees'];
  workflows: WorkflowRequestRecord[];
  recentAudits: AuditLogRecord[];
} {
  if (!data) {
    return { employees: [], workflows: [], recentAudits: [] };
  }
  if (!selectedOfficeId || selectedOfficeId === 'ALL') {
    return {
      employees: data.employees,
      workflows: data.workflows,
      recentAudits: data.recentAudits,
    };
  }
  return {
    employees: data.employees.filter((e) => e.officeId === selectedOfficeId),
    workflows: data.workflows.filter((w) => w.officeId === selectedOfficeId),
    recentAudits: data.recentAudits.filter((a) => !a.officeId || a.officeId === selectedOfficeId),
  };
}

export function buildWorkflowValueByDepartment(
  departments: DepartmentRecord[],
  workflows: WorkflowRequestRecord[],
): DepartmentWorkflowValueRow[] {
  const map = new Map<string, DepartmentWorkflowValueRow>();
  for (const dept of departments) {
    map.set(dept.id, {
      departmentId: dept.id,
      code: dept.code,
      nameLo: dept.nameLo,
      nameEn: dept.nameEn,
      requestCount: 0,
      totalLak: 0,
      approvedLak: 0,
      pendingLak: 0,
    });
  }

  for (const wf of workflows) {
    const row = map.get(wf.departmentId);
    if (!row) continue;
    const amount = toSafeNumber(wf.amountLak);
    row.requestCount += 1;
    row.totalLak += amount;
    if (wf.status === 'APPROVED' || wf.status === 'COMPLETED') {
      row.approvedLak += amount;
    } else if (wf.status === 'SUBMITTED' || wf.status === 'UNDER_REVIEW' || wf.status === 'DRAFT') {
      row.pendingLak += amount;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.totalLak !== a.totalLak) return b.totalLak - a.totalLak;
    return b.requestCount - a.requestCount;
  });
}

function extractDateKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export function buildActivityTimeline(
  workflows: WorkflowRequestRecord[],
  audits: AuditLogRecord[],
  maxPoints = 7,
): ActivityTimelinePoint[] {
  const buckets = new Map<string, { workflowCount: number; auditCount: number }>();

  for (const wf of workflows) {
    const key = extractDateKey(wf.createdAt);
    if (!key) continue;
    const entry = buckets.get(key) ?? { workflowCount: 0, auditCount: 0 };
    entry.workflowCount += 1;
    buckets.set(key, entry);
  }

  for (const log of audits) {
    const key = extractDateKey(log.createdAt);
    if (!key) continue;
    const entry = buckets.get(key) ?? { workflowCount: 0, auditCount: 0 };
    entry.auditCount += 1;
    buckets.set(key, entry);
  }

  const sortedKeys = Array.from(buckets.keys()).sort();
  if (sortedKeys.length === 0) return [];

  // Build a continuous window of up to `maxPoints` days ending at the latest recorded event date
  const latestKey = sortedKeys[sortedKeys.length - 1];
  const latestDate = new Date(`${latestKey}T00:00:00Z`);
  const span = Math.max(Math.min(maxPoints, 7), 1);

  const points: ActivityTimelinePoint[] = [];
  for (let offset = span - 1; offset >= 0; offset -= 1) {
    const dt = new Date(latestDate.getTime() - offset * 86_400_000);
    const dateKey = dt.toISOString().slice(0, 10);
    const hit = buckets.get(dateKey) ?? { workflowCount: 0, auditCount: 0 };
    const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const day = String(dt.getUTCDate()).padStart(2, '0');
    points.push({
      dateKey,
      shortLabel: `${day}/${month}`,
      workflowCount: hit.workflowCount,
      auditCount: hit.auditCount,
      total: hit.workflowCount + hit.auditCount,
    });
  }

  return points;
}

export function buildAttendanceDonutSegments(
  attendance: HrmDashboardPayload['attendanceToday'] | null | undefined,
): DonutChartSegment[] {
  const present = Math.max(0, attendance?.present ?? 0);
  const late = Math.max(0, attendance?.late ?? 0);
  const onLeave = Math.max(0, attendance?.onLeave ?? 0);
  const absent = Math.max(0, attendance?.absent ?? 0);
  const total = present + late + onLeave + absent;

  const raw = [
    { id: 'PRESENT', labelLo: 'ມາວຽກປົກກະຕິ', labelEn: 'Present', value: present, color: '#16A34A' },
    { id: 'LATE', labelLo: 'ມາຊ້າ', labelEn: 'Late', value: late, color: '#D97706' },
    { id: 'ON_LEAVE', labelLo: 'ລາພັກ', labelEn: 'On Leave', value: onLeave, color: '#2879C5' },
    { id: 'ABSENT', labelLo: 'ຂາດວຽກ', labelEn: 'Absent', value: absent, color: '#DC2626' },
  ];

  return raw.map((item) => ({
    ...item,
    percent: total > 0 ? Math.round((item.value / total) * 100) : 0,
  }));
}

export function buildPendingHrmRequestBars(hrm: HrmDashboardPayload | null): CategoryBarDatum[] {
  return [
    {
      id: 'LEAVE',
      labelLo: 'ຄຳຂໍລາພັກ',
      labelEn: 'Leave Requests',
      value: Math.max(0, hrm?.pendingLeaveRequests ?? 0),
      color: '#2879C5',
    },
    {
      id: 'OVERTIME',
      labelLo: 'ເຮັດວຽກລ່ວງເວລາ (OT)',
      labelEn: 'Overtime (OT)',
      value: Math.max(0, hrm?.pendingOvertimeRequests ?? 0),
      color: '#12365B',
    },
    {
      id: 'WELFARE',
      labelLo: 'ສະຫວັດດີການ',
      labelEn: 'Welfare',
      value: Math.max(0, hrm?.pendingWelfareRequests ?? 0),
      color: '#7C3AED',
    },
    {
      id: 'TRIPS',
      labelLo: 'ໄປວຽກຕ່າງແຂວງ',
      labelEn: 'Business Trips',
      value: Math.max(0, hrm?.pendingBusinessTrips ?? 0),
      color: '#0D9488',
    },
  ];
}

export function buildPayrollBreakdownSegments(
  run: HrmDashboardPayload['latestPayrollRun'] | null | undefined,
): DonutChartSegment[] {
  if (!run) return [];
  const net = Math.max(0, toSafeNumber(run.totalNetLak));
  const tax = Math.max(0, toSafeNumber(run.totalTaxLak));
  const ssoEmp = Math.max(0, toSafeNumber(run.totalSsoEmployeeLak));
  const total = net + tax + ssoEmp;
  const raw = [
    { id: 'NET', labelLo: 'ເງິນເດືອນສຸດທິ (Net Pay)', labelEn: 'Net Pay', value: net, color: '#16A34A' },
    { id: 'TAX', labelLo: 'ອາກອນລາຍໄດ້ (PIT)', labelEn: 'Income Tax', value: tax, color: '#D97706' },
    { id: 'SSO', labelLo: 'ປະກັນສັງຄົມ (SSO)', labelEn: 'Social Security', value: ssoEmp, color: '#2879C5' },
  ];
  return raw.map((item) => ({
    ...item,
    percent: total > 0 ? Math.round((item.value / total) * 100) : 0,
  }));
}

export function buildMonthlyFinanceSeries(
  rows: FinanceDashboardPayload['monthlyRevenueVsExpense'] | null | undefined,
): MonthlyFinanceDatum[] {
  return (rows ?? []).map((row) => {
    const revenue = toSafeNumber(row.revenueBase);
    const expense = toSafeNumber(row.expenseBase);
    return {
      month: row.month,
      revenue,
      expense,
      net: revenue - expense,
    };
  });
}

export function buildDepartmentBudgetSeries(
  rows: FinanceDashboardPayload['departmentSpendSummary'] | null | undefined,
): DepartmentBudgetDatum[] {
  return (rows ?? []).map((row) => {
    const budget = Math.max(0, toSafeNumber(row.budgetBase));
    const actual = Math.max(0, toSafeNumber(row.actualBase));
    const utilizationPercent = budget > 0 ? Math.round((actual / budget) * 100) : actual > 0 ? 100 : 0;
    return {
      departmentId: row.departmentId,
      code: row.code,
      nameLo: row.nameLo,
      nameEn: row.nameEn,
      budget,
      actual,
      utilizationPercent,
      overBudget: budget > 0 && actual > budget,
    };
  });
}

export function buildTreasuryCompositionSegments(
  finance: FinanceDashboardPayload | null | undefined,
): DonutChartSegment[] {
  if (!finance) return [];
  const cash = Math.max(0, toSafeNumber(finance.cashAndBankTotalBase));
  const ar = Math.max(0, toSafeNumber(finance.arOutstandingBase));
  const ap = Math.max(0, toSafeNumber(finance.apOutstandingBase));
  const budgetRem = Math.max(0, toSafeNumber(finance.budgetRemainingBase));
  const total = cash + ar + ap + budgetRem;

  const raw = [
    { id: 'CASH', labelLo: 'ເງິນສົດ & ທະນາຄານ', labelEn: 'Cash & Bank', value: cash, color: '#12365B' },
    { id: 'AR', labelLo: 'ລູກໜີ້ຄ້າງຮັບ (AR)', labelEn: 'Receivables (AR)', value: ar, color: '#16A34A' },
    { id: 'AP', labelLo: 'ເຈົ້າໜີ້ຄ້າງຈ່າຍ (AP)', labelEn: 'Payables (AP)', value: ap, color: '#D97706' },
    { id: 'BUDGET', labelLo: 'ງົບປະມານຄົງເຫຼືອ', labelEn: 'Remaining Budget', value: budgetRem, color: '#2879C5' },
  ];

  return raw.map((item) => ({
    ...item,
    percent: total > 0 ? Math.round((item.value / total) * 100) : 0,
  }));
}
