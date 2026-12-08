import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityTimeline,
  buildAttendanceDonutSegments,
  buildDepartmentBudgetSeries,
  buildMonthlyFinanceSeries,
  buildPayrollBreakdownSegments,
  buildPendingHrmRequestBars,
  buildTreasuryCompositionSegments,
  buildWorkflowValueByDepartment,
  filterDashboardByOffice,
  formatCompactLak,
} from './dashboardAnalytics.ts';
import type { AuditLogRecord, DashboardPayload, DepartmentRecord, WorkflowRequestRecord } from './types.ts';
import type { HrmDashboardPayload } from '../phase3/types.ts';
import type { FinanceDashboardPayload } from '../phase4/types.ts';

test('formatCompactLak formats billions, millions, thousands, and negatives cleanly', () => {
  assert.equal(formatCompactLak(0), '0');
  assert.equal(formatCompactLak(850), '850');
  assert.equal(formatCompactLak(45_500), '45.5K');
  assert.equal(formatCompactLak(12_500_000), '12.5M');
  assert.equal(formatCompactLak(2_450_000_000), '2.45B');
  assert.equal(formatCompactLak(-5_000_000), '-5.0M');
});

test('filterDashboardByOffice scopes employees, workflows, and audits accurately without mutating source', () => {
  const payload = {
    employees: [
      { id: 'e1', officeId: 'vte', status: 'ACTIVE' },
      { id: 'e2', officeId: 'hsa', status: 'ACTIVE' },
    ],
    workflows: [
      { id: 'w1', officeId: 'vte', departmentId: 'd1', status: 'APPROVED', amountLak: '1000000', createdAt: '2026-03-01T10:00:00Z' },
      { id: 'w2', officeId: 'hsa', departmentId: 'd2', status: 'SUBMITTED', amountLak: '2000000', createdAt: '2026-03-02T10:00:00Z' },
    ],
    recentAudits: [
      { id: 'a1', officeId: 'vte', createdAt: '2026-03-01T10:00:00Z' },
      { id: 'a2', officeId: null, createdAt: '2026-03-02T10:00:00Z' },
      { id: 'a3', officeId: 'hsa', createdAt: '2026-03-02T11:00:00Z' },
    ],
  } as unknown as DashboardPayload;

  const all = filterDashboardByOffice(payload, 'ALL');
  assert.equal(all.employees.length, 2);
  assert.equal(all.workflows.length, 2);
  assert.equal(all.recentAudits.length, 3);

  const vte = filterDashboardByOffice(payload, 'vte');
  assert.equal(vte.employees.length, 1);
  assert.equal(vte.workflows.length, 1);
  assert.equal(vte.recentAudits.length, 2); // vte + org-wide null officeId
});

test('buildWorkflowValueByDepartment aggregates approved, pending, and total LAK sorted descending', () => {
  const depts = [
    { id: 'd1', code: 'ADM-FIN', nameLo: 'ບໍລິຫານ', nameEn: 'Admin & Finance' },
    { id: 'd2', code: 'FLY-ASH', nameLo: 'ຂີ້ເທົ່າລອຍ', nameEn: 'Fly Ash' },
  ] as DepartmentRecord[];
  const workflows = [
    { id: 'w1', departmentId: 'd1', status: 'APPROVED', amountLak: '5000000' },
    { id: 'w2', departmentId: 'd2', status: 'SUBMITTED', amountLak: '12000000' },
    { id: 'w3', departmentId: 'd2', status: 'COMPLETED', amountLak: '8000000' },
  ] as WorkflowRequestRecord[];

  const rows = buildWorkflowValueByDepartment(depts, workflows);
  assert.equal(rows[0].code, 'FLY-ASH');
  assert.equal(rows[0].totalLak, 20_000_000);
  assert.equal(rows[0].approvedLak, 8_000_000);
  assert.equal(rows[0].pendingLak, 12_000_000);
  assert.equal(rows[0].requestCount, 2);
  assert.equal(rows[1].code, 'ADM-FIN');
  assert.equal(rows[1].totalLak, 5_000_000);
});

test('buildActivityTimeline produces a continuous 7-day daily series from real workflow and audit dates', () => {
  const workflows = [
    { id: 'w1', createdAt: '2026-03-10T08:00:00Z' },
    { id: 'w2', createdAt: '2026-03-10T09:00:00Z' },
  ] as WorkflowRequestRecord[];
  const audits = [
    { id: 'a1', createdAt: '2026-03-08T12:00:00Z' },
    { id: 'a2', createdAt: '2026-03-10T14:00:00Z' },
  ] as AuditLogRecord[];

  const timeline = buildActivityTimeline(workflows, audits, 7);
  assert.equal(timeline.length, 7);
  assert.equal(timeline[timeline.length - 1].dateKey, '2026-03-10');
  assert.equal(timeline[timeline.length - 1].workflowCount, 2);
  assert.equal(timeline[timeline.length - 1].auditCount, 1);
  assert.equal(timeline[timeline.length - 1].total, 3);
  assert.equal(buildActivityTimeline([], []).length, 0);
});

test('HRM attendance, pending requests, and payroll breakdown aggregations calculate exact shares', () => {
  const segments = buildAttendanceDonutSegments({
    date: '2026-03-10',
    present: 80,
    late: 10,
    onLeave: 5,
    absent: 5,
    missingCheckout: 0,
  });
  assert.equal(segments.find((s) => s.id === 'PRESENT')?.percent, 80);
  assert.equal(segments.find((s) => s.id === 'LATE')?.percent, 10);

  const pending = buildPendingHrmRequestBars({
    pendingLeaveRequests: 4,
    pendingOvertimeRequests: 2,
    pendingWelfareRequests: 1,
    pendingBusinessTrips: 3,
  } as HrmDashboardPayload);
  assert.equal(pending.reduce((sum, item) => sum + item.value, 0), 10);

  const payroll = buildPayrollBreakdownSegments({
    id: 'run-1',
    runCode: 'PR-2026-03',
    status: 'FINALIZED',
    employeeCount: 10,
    totalGrossLak: '100000000',
    totalNetLak: '85000000',
    totalTaxLak: '10000000',
    totalSsoEmployeeLak: '5000000',
  } as HrmDashboardPayload['latestPayrollRun']);
  assert.equal(payroll.find((s) => s.id === 'NET')?.percent, 85);
  assert.equal(payroll.find((s) => s.id === 'TAX')?.percent, 10);
  assert.equal(payroll.find((s) => s.id === 'SSO')?.percent, 5);
});

test('Finance monthly combo series, department budget utilization, and treasury donut handle real data cleanly', () => {
  const monthly = buildMonthlyFinanceSeries([
    { month: '2026-01', revenueBase: '500000000', expenseBase: '320000000' },
    { month: '2026-02', revenueBase: '410000000', expenseBase: '450000000' },
  ]);
  assert.equal(monthly[0].net, 180_000_000);
  assert.equal(monthly[1].net, -40_000_000);

  const budgets = buildDepartmentBudgetSeries([
    { departmentId: 'd1', code: 'ADM-FIN', nameLo: 'ບໍລິຫານ', nameEn: 'Admin', budgetBase: '100000000', actualBase: '110000000' },
    { departmentId: 'd2', code: 'DEV', nameLo: 'ພັດທະນາ', nameEn: 'Dev', budgetBase: '200000000', actualBase: '100000000' },
  ]);
  assert.equal(budgets[0].overBudget, true);
  assert.equal(budgets[0].utilizationPercent, 110);
  assert.equal(budgets[1].overBudget, false);
  assert.equal(budgets[1].utilizationPercent, 50);

  const treasury = buildTreasuryCompositionSegments({
    cashAndBankTotalBase: '400000000',
    arOutstandingBase: '200000000',
    apOutstandingBase: '100000000',
    budgetRemainingBase: '300000000',
  } as FinanceDashboardPayload);
  assert.equal(treasury.find((t) => t.id === 'CASH')?.percent, 40);
  assert.equal(treasury.find((t) => t.id === 'BUDGET')?.percent, 30);
});
