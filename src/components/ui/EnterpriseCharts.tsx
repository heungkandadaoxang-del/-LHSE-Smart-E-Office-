import { useMemo, useState } from 'react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentCapacitySummary, formatLakCurrency } from '../../phase1/domainLogic';
import {
  ActivityTimelinePoint,
  CategoryBarDatum,
  DepartmentBudgetDatum,
  DepartmentWorkflowValueRow,
  DonutChartSegment,
  MonthlyFinanceDatum,
  formatCompactLak,
} from '../../phase1/dashboardAnalytics';
import { OfficeRecord, WorkflowRequestRecord } from '../../phase1/types';

// ============================================================================
// 1. DEPARTMENT HEADCOUNT VS TARGET (GROUPED VERTICAL BAR CHART)
// ============================================================================

interface DepartmentHeadcountChartProps {
  lang: Language;
  rows: DepartmentCapacitySummary[];
  onSelectDepartment?: (code: string) => void;
}

export function DepartmentHeadcountChart({
  lang,
  rows,
  onSelectDepartment,
}: DepartmentHeadcountChartProps) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const maxTarget = useMemo(
    () => Math.max(10, ...rows.map((r) => Math.max(r.headcountTarget, r.activeCount))),
    [rows],
  );

  const activeRow = rows.find((r) => r.code === hoveredCode) ?? rows[0] ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#12365B] dark:bg-sky-400" />
            <span>{lang === 'lo' ? 'ໃນທະບຽນປັດຈຸບັນ' : 'Registered Staff'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#2879C5]/25 dark:bg-sky-400/25 border border-[#2879C5]/40" />
            <span>{lang === 'lo' ? 'ແຜນກຳລັງພົນ (103)' : 'Planned Target (103)'}</span>
          </span>
        </div>
        {activeRow && (
          <div className="font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
            {activeRow.code}:{' '}
            <strong className="text-[#12365B] dark:text-sky-400">{activeRow.activeCount}</strong> /{' '}
            {activeRow.headcountTarget} ({activeRow.utilizationPercent}%)
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 560 220"
          role="img"
          aria-label={lang === 'lo' ? 'ກຣາຟກຳລັງພົນຕາມ 5 ພະແນກ' : 'Department headcount vs target chart'}
          className="w-full h-[220px]"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((step) => {
            const y = 180 - step * 150;
            const val = Math.round(maxTarget * step);
            return (
              <g key={step}>
                <line
                  x1="36"
                  x2="548"
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray={step === 0 ? undefined : '3 3'}
                />
                <text
                  x="28"
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {rows.map((row, idx) => {
            const slotW = 500 / Math.max(rows.length, 1);
            const groupX = 44 + idx * slotW;
            const barW = Math.min(28, slotW * 0.28);
            const targetH = Math.max(4, (row.headcountTarget / maxTarget) * 150);
            const activeH = Math.max(row.activeCount > 0 ? 6 : 2, (row.activeCount / maxTarget) * 150);
            const isHovered = hoveredCode === row.code;

            return (
              <g
                key={row.code}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCode(row.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onClick={() => onSelectDepartment?.(row.code)}
              >
                <rect
                  x={groupX + 2}
                  y={22}
                  width={slotW - 12}
                  height={164}
                  rx="6"
                  className={
                    isHovered
                      ? 'fill-[#2879C5]/8 dark:fill-sky-400/10 transition-colors'
                      : 'fill-transparent'
                  }
                />
                <rect
                  x={groupX + slotW / 2 - barW - 2}
                  y={180 - targetH}
                  width={barW}
                  height={targetH}
                  rx="4"
                  className="fill-[#2879C5]/25 dark:fill-sky-400/25 stroke-[#2879C5]/50 dark:stroke-sky-400/40"
                />
                <rect
                  x={groupX + slotW / 2 + 2}
                  y={180 - activeH}
                  width={barW}
                  height={activeH}
                  rx="4"
                  className={
                    isHovered
                      ? 'fill-[#2879C5] dark:fill-sky-300 transition-colors'
                      : 'fill-[#12365B] dark:fill-sky-400 transition-colors'
                  }
                />
                <text
                  x={groupX + slotW / 2 - barW / 2 - 2}
                  y={174 - targetH}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {row.headcountTarget}
                </text>
                <text
                  x={groupX + slotW / 2 + barW / 2 + 2}
                  y={174 - activeH}
                  textAnchor="middle"
                  className="fill-[#12365B] dark:fill-sky-300 text-[10px] font-mono font-semibold"
                >
                  {row.activeCount}
                </text>
                <text
                  x={groupX + slotW / 2}
                  y="202"
                  textAnchor="middle"
                  className="fill-slate-700 dark:fill-slate-300 text-[11px] font-mono font-semibold"
                >
                  {row.code}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// ============================================================================
// 2. WORKFLOW PIPELINE STATUS DONUT CHART
// ============================================================================

interface WorkflowPipelineDonutChartProps {
  lang: Language;
  workflows: WorkflowRequestRecord[];
}

export function WorkflowPipelineDonutChart({ lang, workflows }: WorkflowPipelineDonutChartProps) {
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null);

  const buckets = useMemo(() => {
    const groups = [
      {
        id: 'PENDING',
        labelLo: 'ລໍຖ້າ / ກຳລັງກວດສອບ',
        labelEn: 'Pending / Under Review',
        color: '#D97706',
        swatchClass: 'bg-amber-600',
        items: workflows.filter((w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW' || w.status === 'DRAFT'),
      },
      {
        id: 'APPROVED',
        labelLo: 'ອະນຸມັດ / ສຳເລັດ',
        labelEn: 'Approved / Completed',
        color: '#16A34A',
        swatchClass: 'bg-emerald-600',
        items: workflows.filter((w) => w.status === 'APPROVED' || w.status === 'COMPLETED'),
      },
      {
        id: 'RETURNED',
        labelLo: 'ສົ່ງຄືນ / ປະຕິເສດ',
        labelEn: 'Returned / Rejected',
        color: '#DC2626',
        swatchClass: 'bg-red-600',
        items: workflows.filter((w) => w.status === 'RETURNED' || w.status === 'REJECTED' || w.status === 'CANCELLED'),
      },
    ];
    return groups.map((g) => ({
      ...g,
      count: g.items.length,
      totalLak: g.items.reduce((acc, w) => acc + (w.amountLak ? Number(w.amountLak) || 0 : 0), 0),
    }));
  }, [workflows]);

  const total = workflows.length;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const activeBucket = buckets.find((b) => b.id === selectedBucket) ?? null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 shrink-0">
        <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90" role="img" aria-label="Workflow status distribution">
          <circle
            cx="72"
            cy="72"
            r={radius}
            fill="none"
            strokeWidth="16"
            className="stroke-slate-100 dark:stroke-slate-800"
          />
          {total > 0 &&
            buckets.map((bucket) => {
              if (bucket.count === 0) return null;
              const segLen = (bucket.count / total) * circumference;
              const dashOffset = -cumulativeOffset;
              cumulativeOffset += segLen;
              const isActive = selectedBucket === null || selectedBucket === bucket.id;
              return (
                <circle
                  key={bucket.id}
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke={bucket.color}
                  strokeWidth={selectedBucket === bucket.id ? 19 : 16}
                  strokeDasharray={`${segLen} ${circumference - segLen}`}
                  strokeDashoffset={dashOffset}
                  opacity={isActive ? 1 : 0.35}
                  className="cursor-pointer transition-all duration-150"
                  onClick={() => setSelectedBucket((prev) => (prev === bucket.id ? null : bucket.id))}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {activeBucket ? activeBucket.count : total}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {activeBucket
              ? activeBucket.id
              : lang === 'lo'
                ? 'ຄຳຂໍທັງໝົດ'
                : 'Total Requests'}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5">
        {buckets.map((b) => {
          const pct = total > 0 ? Math.round((b.count / total) * 100) : 0;
          const isSelected = selectedBucket === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedBucket((prev) => (prev === b.id ? null : b.id))}
              className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                isSelected
                  ? 'border-[#2879C5] bg-[#2879C5]/5 dark:bg-sky-500/10'
                  : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${b.swatchClass}`} />
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {lang === 'lo' ? b.labelLo : b.labelEn}
                  </span>
                </div>
                <div className="mt-0.5 pl-4 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatLakCurrency(b.totalLak)}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-sm font-bold text-slate-900 dark:text-white">{b.count}</div>
                <div className="text-[11px] text-slate-500">{pct}%</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 3. OFFICE FOOTPRINT SVG COMPARISON CHART
// ============================================================================

interface OfficeFootprintChartProps {
  lang: Language;
  offices: OfficeRecord[];
  staffByOffice: Map<string, number>;
  workflowsByOffice: Map<string, number>;
}

export function OfficeFootprintChart({
  lang,
  offices,
  staffByOffice,
  workflowsByOffice,
}: OfficeFootprintChartProps) {
  const totalStaff = Array.from(staffByOffice.values()).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      {offices.map((office) => {
        const staffCount = staffByOffice.get(office.id) ?? 0;
        const wfCount = workflowsByOffice.get(office.id) ?? 0;
        const sharePct = totalStaff > 0 ? Math.round((staffCount / totalStaff) * 100) : 0;
        const isHq = office.code === 'VTE-HQ';
        const barWidth = Math.max(staffCount > 0 ? 8 : 0, sharePct);

        return (
          <div
            key={office.id}
            className="pb-4 last:pb-0 border-b last:border-b-0 border-slate-200/80 dark:border-slate-800"
          >
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <span className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                  {office.code}
                </span>
                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                <span className="text-sm font-medium text-slate-900 dark:text-white">
                  {lang === 'lo' ? office.nameLo : office.nameEn}
                </span>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                {staffCount} {lang === 'lo' ? 'ຄົນ' : 'staff'} ({sharePct}%)
              </span>
            </div>

            <svg
              viewBox="0 0 100 6"
              preserveAspectRatio="none"
              role="img"
              aria-label={`${office.code} ${sharePct}%`}
              className="mt-2 h-2 w-full rounded-full overflow-hidden"
            >
              <rect x="0" y="0" width="100" height="6" rx="3" className="fill-slate-100 dark:fill-slate-800" />
              <rect
                x="0"
                y="0"
                width={barWidth}
                height="6"
                rx="3"
                className={isHq ? 'fill-[#12365B] dark:fill-sky-400' : 'fill-[#2879C5] dark:fill-teal-400'}
              />
            </svg>

            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate">{lang === 'lo' ? office.provinceLo : office.provinceEn}</span>
              <span className="font-mono tabular-nums shrink-0">
                {wfCount} {lang === 'lo' ? 'ຄຳຂໍອະນຸມັດ' : 'workflows'}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// 4. WORKFLOW VALUE BY DEPARTMENT (HORIZONTAL STACKED SVG BAR CHART)
// ============================================================================

interface WorkflowValueByDeptChartProps {
  lang: Language;
  rows: DepartmentWorkflowValueRow[];
  onSelectDepartment?: (code: string) => void;
}

export function WorkflowValueByDeptChart({
  lang,
  rows,
  onSelectDepartment,
}: WorkflowValueByDeptChartProps) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const maxVal = useMemo(() => Math.max(1, ...rows.map((r) => r.totalLak)), [rows]);
  const hasAnyValue = rows.some((r) => r.totalLak > 0 || r.requestCount > 0);
  const active = rows.find((r) => r.code === hoveredCode) ?? rows[0] ?? null;

  if (!hasAnyValue) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {lang === 'lo'
          ? 'ຍັງບໍ່ມີມູນຄ່າຄຳຂໍອະນຸມັດຕາມພະແນກໃນຂອບເຂດທີ່ເລືອກ'
          : 'No workflow request amounts recorded in the current filter.'}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
            <span>{lang === 'lo' ? 'ອະນຸມັດແລ້ວ' : 'Approved'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
            <span>{lang === 'lo' ? 'ລໍຖ້າອະນຸມັດ' : 'Pending'}</span>
          </span>
        </div>
        {active && (
          <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {active.code}: <strong>{formatLakCurrency(active.totalLak)}</strong> ({active.requestCount})
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 560 210"
          role="img"
          aria-label={lang === 'lo' ? 'ກຣາຟມູນຄ່າຄຳຂໍອະນຸມັດຕາມ 5 ພະແນກ' : 'Workflow LAK value by department'}
          className="w-full h-[210px]"
        >
          {rows.slice(0, 5).map((row, idx) => {
            const y = 14 + idx * 38;
            const trackW = 350;
            const totalW = row.totalLak > 0 ? Math.max(8, (row.totalLak / maxVal) * trackW) : 0;
            const approvedW = row.totalLak > 0 ? (row.approvedLak / row.totalLak) * totalW : 0;
            const pendingW = Math.max(0, totalW - approvedW);
            const isHovered = hoveredCode === row.code;

            return (
              <g
                key={row.code}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCode(row.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onClick={() => onSelectDepartment?.(row.code)}
              >
                <rect
                  x="0"
                  y={y - 4}
                  width="560"
                  height="32"
                  rx="6"
                  className={isHovered ? 'fill-slate-100/80 dark:fill-slate-800/60' : 'fill-transparent'}
                />
                <text
                  x="8"
                  y={y + 15}
                  className="fill-slate-800 dark:fill-slate-200 text-[11px] font-mono font-semibold"
                >
                  {row.code}
                </text>
                <rect
                  x="86"
                  y={y + 3}
                  width={trackW}
                  height="16"
                  rx="4"
                  className="fill-slate-100 dark:fill-slate-800"
                />
                {approvedW > 0 && (
                  <rect
                    x="86"
                    y={y + 3}
                    width={approvedW}
                    height="16"
                    rx="4"
                    className="fill-emerald-600 dark:fill-emerald-500"
                  />
                )}
                {pendingW > 0 && (
                  <rect
                    x={86 + approvedW}
                    y={y + 3}
                    width={pendingW}
                    height="16"
                    rx="4"
                    className="fill-amber-500 dark:fill-amber-400"
                  />
                )}
                <text
                  x="552"
                  y={y + 15}
                  textAnchor="end"
                  className="fill-slate-700 dark:fill-slate-300 text-[11px] font-mono font-semibold"
                >
                  {formatCompactLak(row.totalLak)} ({row.requestCount})
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// ============================================================================
// 5. ACTIVITY & AUDIT TIMELINE AREA/LINE CHART
// ============================================================================

interface ActivityTimelineAreaChartProps {
  lang: Language;
  points: ActivityTimelinePoint[];
}

export function ActivityTimelineAreaChart({ lang, points }: ActivityTimelineAreaChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {lang === 'lo'
          ? 'ຍັງບໍ່ມີປະຫວັດການເຄື່ອນໄຫວໃນຊ່ວງນີ້'
          : 'No timestamped workflow or audit activity recorded yet.'}
      </div>
    );
  }

  const maxY = Math.max(4, ...points.map((p) => Math.max(p.total, p.auditCount, p.workflowCount)));
  const chartLeft = 36;
  const chartRight = 528;
  const chartTop = 20;
  const chartBottom = 175;
  const chartW = chartRight - chartLeft;
  const chartH = chartBottom - chartTop;

  const getX = (idx: number) =>
    points.length === 1 ? chartLeft + chartW / 2 : chartLeft + (idx / (points.length - 1)) * chartW;
  const getY = (val: number) => chartBottom - (val / maxY) * chartH;

  const auditCoords = points.map((p, i) => ({ x: getX(i), y: getY(p.auditCount) }));
  const wfCoords = points.map((p, i) => ({ x: getX(i), y: getY(p.workflowCount) }));

  const auditLinePath = auditCoords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
  const auditAreaPath = `${auditLinePath} L ${auditCoords[auditCoords.length - 1].x} ${chartBottom} L ${auditCoords[0].x} ${chartBottom} Z`;
  const wfLinePath = wfCoords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#2879C5]" />
            <span>{lang === 'lo' ? 'ບັນທຶກ Audit' : 'Audit Events'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
            <span>{lang === 'lo' ? 'ຄຳຂໍອະນຸມັດ' : 'Workflows'}</span>
          </span>
        </div>
        {activePoint && (
          <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {activePoint.dateKey} · Audit <strong>{activePoint.auditCount}</strong> · WF{' '}
            <strong className="text-emerald-700 dark:text-emerald-400">{activePoint.workflowCount}</strong>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 560 210"
          role="img"
          aria-label={lang === 'lo' ? 'ກຣາຟທ່າອ່ຽງກິດຈະກຳ ແລະ ບັນທຶກກວດສອບ' : 'Activity and audit timeline chart'}
          className="w-full h-[210px]"
        >
          <defs>
            <linearGradient id="lhseAuditAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2879C5" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2879C5" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((step) => {
            const y = chartBottom - step * chartH;
            return (
              <g key={step}>
                <line
                  x1={chartLeft}
                  x2={chartRight}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray={step === 0 ? undefined : '3 3'}
                />
                <text
                  x={chartLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {Math.round(maxY * step)}
                </text>
              </g>
            );
          })}

          <path d={auditAreaPath} fill="url(#lhseAuditAreaGrad)" />
          <path d={auditLinePath} fill="none" stroke="#2879C5" strokeWidth="2.5" strokeLinejoin="round" />
          <path d={wfLinePath} fill="none" stroke="#16A34A" strokeWidth="2.25" strokeLinejoin="round" strokeDasharray="5 3" />

          {points.map((pt, i) => {
            const x = getX(i);
            const isHovered = hoveredIdx === i;
            return (
              <g
                key={pt.dateKey}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {isHovered && (
                  <line
                    x1={x}
                    x2={x}
                    y1={chartTop}
                    y2={chartBottom}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeDasharray="2 2"
                  />
                )}
                <circle
                  cx={x}
                  cy={auditCoords[i].y}
                  r={isHovered ? 5 : 3.5}
                  className="fill-[#2879C5] stroke-white dark:stroke-slate-900"
                  strokeWidth="1.5"
                />
                <circle
                  cx={x}
                  cy={wfCoords[i].y}
                  r={isHovered ? 4.5 : 3}
                  className="fill-emerald-600 stroke-white dark:stroke-slate-900"
                  strokeWidth="1.5"
                />
                <rect x={x - 24} y={chartTop} width="48" height={chartH + 24} fill="transparent" />
                <text
                  x={x}
                  y="196"
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {pt.shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// ============================================================================
// 6. GENERIC METRIC DONUT CHART (ATTENDANCE / PAYROLL / TREASURY)
// ============================================================================

interface MetricDonutChartProps {
  lang: Language;
  segments: DonutChartSegment[];
  centerLabelLo: string;
  centerLabelEn: string;
  formatValue?: (val: number) => string;
  emptyLo?: string;
  emptyEn?: string;
}

export function MetricDonutChart({
  lang,
  segments,
  centerLabelLo,
  centerLabelEn,
  formatValue = (v) => v.toLocaleString('en-US'),
  emptyLo = 'ຍັງບໍ່ມີຂໍ້ມູນສະຖິຕິ',
  emptyEn = 'No data available yet.',
}: MetricDonutChartProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const active = segments.find((s) => s.id === selectedId) ?? null;

  if (total <= 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {lang === 'lo' ? emptyLo : emptyEn}
      </div>
    );
  }

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 shrink-0">
        <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90" role="img" aria-label={centerLabelEn}>
          <circle
            cx="72"
            cy="72"
            r={radius}
            fill="none"
            strokeWidth="16"
            className="stroke-slate-100 dark:stroke-slate-800"
          />
          {segments.map((seg) => {
            if (seg.value <= 0) return null;
            const segLen = (seg.value / total) * circumference;
            const dashOffset = -offset;
            offset += segLen;
            const isHighlighted = selectedId === null || selectedId === seg.id;
            return (
              <circle
                key={seg.id}
                cx="72"
                cy="72"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={selectedId === seg.id ? 19 : 16}
                strokeDasharray={`${segLen} ${circumference - segLen}`}
                strokeDashoffset={dashOffset}
                opacity={isHighlighted ? 1 : 0.35}
                className="cursor-pointer transition-all duration-150"
                onClick={() => setSelectedId((prev) => (prev === seg.id ? null : seg.id))}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
          <span className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white leading-tight">
            {active ? formatCompactLak(active.value) : formatCompactLak(total)}
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[84px]">
            {active
              ? lang === 'lo'
                ? active.labelLo
                : active.labelEn
              : lang === 'lo'
                ? centerLabelLo
                : centerLabelEn}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {segments.map((seg) => {
          const isSelected = selectedId === seg.id;
          return (
            <button
              key={seg.id}
              type="button"
              onClick={() => setSelectedId((prev) => (prev === seg.id ? null : seg.id))}
              className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                isSelected
                  ? 'border-[#2879C5] bg-[#2879C5]/5 dark:bg-sky-500/10'
                  : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <svg className="w-2.5 h-2.5 shrink-0" viewBox="0 0 10 10" aria-hidden="true">
                  <rect width="10" height="10" rx="2" fill={seg.color} />
                </svg>
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                  {lang === 'lo' ? seg.labelLo : seg.labelEn}
                </span>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  {formatValue(seg.value)}
                </span>
                <span className="ml-2 text-[11px] text-slate-500">({seg.percent}%)</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 7. CATEGORY VERTICAL COLUMN CHART (PENDING HRM QUEUES)
// ============================================================================

interface CategoryColumnChartProps {
  lang: Language;
  items: CategoryBarDatum[];
  onSelectCategory?: (id: string) => void;
}

export function CategoryColumnChart({ lang, items, onSelectCategory }: CategoryColumnChartProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const maxVal = Math.max(4, ...items.map((i) => i.value));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox="0 0 480 205"
        role="img"
        aria-label={lang === 'lo' ? 'ກຣາຟຄຳຂໍລໍຖ້າອະນຸມັດ HRM' : 'Pending HRM requests chart'}
        className="w-full h-[205px]"
      >
        {[0, 0.5, 1].map((step) => {
          const y = 160 - step * 130;
          return (
            <g key={step}>
              <line
                x1="34"
                x2="468"
                y1={y}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray={step === 0 ? undefined : '3 3'}
              />
              <text
                x="26"
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
              >
                {Math.round(maxVal * step)}
              </text>
            </g>
          );
        })}

        {items.map((item, idx) => {
          const slotW = 420 / Math.max(items.length, 1);
          const centerX = 42 + idx * slotW + slotW / 2;
          const barW = Math.min(44, slotW * 0.45);
          const barH = item.value > 0 ? Math.max(8, (item.value / maxVal) * 130) : 3;
          const isHovered = hoveredId === item.id;

          return (
            <g
              key={item.id}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredId(item.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => onSelectCategory?.(item.id)}
            >
              <rect
                x={centerX - barW / 2 - 8}
                y={18}
                width={barW + 16}
                height={146}
                rx="6"
                className={isHovered ? 'fill-slate-100/80 dark:fill-slate-800/50' : 'fill-transparent'}
              />
              <rect
                x={centerX - barW / 2}
                y={160 - barH}
                width={barW}
                height={barH}
                rx="5"
                fill={item.color}
                opacity={isHovered ? 1 : 0.88}
              />
              <text
                x={centerX}
                y={152 - barH}
                textAnchor="middle"
                className="fill-slate-900 dark:fill-white text-[11px] font-mono font-bold"
              >
                {item.value}
              </text>
              <text
                x={centerX}
                y="182"
                textAnchor="middle"
                className="fill-slate-600 dark:fill-slate-300 text-[10px] font-medium"
              >
                {lang === 'lo' ? item.labelLo : item.labelEn}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ============================================================================
// 8. MONTHLY REVENUE VS EXPENSE + NET RESULT COMBO CHART (FINANCE ERP)
// ============================================================================

interface MonthlyFinanceComboChartProps {
  lang: Language;
  rows: MonthlyFinanceDatum[];
}

export function MonthlyFinanceComboChart({ lang, rows }: MonthlyFinanceComboChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (rows.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {lang === 'lo'
          ? 'ຍັງບໍ່ມີລາຍການບັນຊີຄູ່ທີ່ Post ໃນສົກປີນີ້. ກະລຸນາບັນທຶກ JV ທຳອິດເພື່ອສະແດງກຣາຟລາຍຮັບ-ລາຍຈ່າຍ.'
          : 'No posted revenue or expense journal entries yet. Post balanced journal entries to populate this chart.'}
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...rows.flatMap((r) => [Math.abs(r.revenue), Math.abs(r.expense), Math.abs(r.net)]),
  );

  const left = 52;
  const right = 548;
  const top = 20;
  const bottom = 185;
  const plotW = right - left;
  const plotH = bottom - top;
  const slotW = plotW / Math.max(rows.length, 1);
  const barW = Math.min(22, slotW * 0.28);

  const netLinePoints = rows.map((row, idx) => {
    const cx = left + idx * slotW + slotW / 2;
    const clampedNet = Math.max(0, row.net);
    const cy = bottom - (clampedNet / maxVal) * plotH;
    return { x: cx, y: cy, row };
  });

  const netPath = netLinePoints.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
  const active = hoveredIdx !== null ? rows[hoveredIdx] : rows[rows.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
            <span>{lang === 'lo' ? 'ລາຍຮັບ' : 'Revenue'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#2879C5]" />
            <span>{lang === 'lo' ? 'ລາຍຈ່າຍ' : 'Expense'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#12365B] dark:bg-amber-400" />
            <span>{lang === 'lo' ? 'ກຳໄລສຸດທິ' : 'Net Result'}</span>
          </span>
        </div>
        {active && (
          <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {active.month} · Rev <strong className="text-emerald-700 dark:text-emerald-400">{formatCompactLak(active.revenue)}</strong> · Exp{' '}
            <strong className="text-[#2879C5] dark:text-sky-400">{formatCompactLak(active.expense)}</strong> · Net{' '}
            <strong className={active.net >= 0 ? 'text-slate-900 dark:text-white' : 'text-red-600 dark:text-red-400'}>
              {formatCompactLak(active.net)}
            </strong>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 560 220"
          role="img"
          aria-label={lang === 'lo' ? 'ກຣາຟລາຍຮັບ-ລາຍຈ່າຍລາຍເດືອນ' : 'Monthly revenue vs expense chart'}
          className="w-full h-[220px]"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((step) => {
            const y = bottom - step * plotH;
            return (
              <g key={step}>
                <line
                  x1={left}
                  x2={right}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray={step === 0 ? undefined : '3 3'}
                />
                <text
                  x={left - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {formatCompactLak(maxVal * step)}
                </text>
              </g>
            );
          })}

          {rows.map((row, idx) => {
            const cx = left + idx * slotW + slotW / 2;
            const revH = row.revenue > 0 ? Math.max(4, (row.revenue / maxVal) * plotH) : 2;
            const expH = row.expense > 0 ? Math.max(4, (row.expense / maxVal) * plotH) : 2;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={row.month}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={left + idx * slotW + 2}
                  y={top}
                  width={Math.max(8, slotW - 4)}
                  height={plotH + 2}
                  rx="6"
                  className={isHovered ? 'fill-slate-100/80 dark:fill-slate-800/50' : 'fill-transparent'}
                />
                <rect
                  x={cx - barW - 2}
                  y={bottom - revH}
                  width={barW}
                  height={revH}
                  rx="4"
                  className="fill-emerald-600 dark:fill-emerald-500"
                />
                <rect
                  x={cx + 2}
                  y={bottom - expH}
                  width={barW}
                  height={expH}
                  rx="4"
                  className="fill-[#2879C5] dark:fill-sky-400"
                />
                <text
                  x={cx}
                  y="206"
                  textAnchor="middle"
                  className="fill-slate-600 dark:fill-slate-300 text-[10px] font-mono font-semibold"
                >
                  {row.month}
                </text>
              </g>
            );
          })}

          {netLinePoints.length > 1 && (
            <path
              d={netPath}
              fill="none"
              className="stroke-[#12365B] dark:stroke-amber-400"
              strokeWidth="2.25"
              strokeLinejoin="round"
            />
          )}
          {netLinePoints.map((pt, idx) => (
            <circle
              key={pt.row.month}
              cx={pt.x}
              cy={pt.y}
              r={hoveredIdx === idx ? 5 : 3.5}
              className="fill-[#12365B] dark:fill-amber-400 stroke-white dark:stroke-slate-900"
              strokeWidth="1.5"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}

// ============================================================================
// 9. DEPARTMENT BUDGET VS ACTUAL UTILIZATION CHART (FINANCE ERP)
// ============================================================================

interface DepartmentBudgetBarChartProps {
  lang: Language;
  rows: DepartmentBudgetDatum[];
}

export function DepartmentBudgetBarChart({ lang, rows }: DepartmentBudgetBarChartProps) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {lang === 'lo' ? 'ຍັງບໍ່ມີງົບປະມານພະແນກໃນຖານຂໍ້ມູນ' : 'No department budget allocations recorded yet.'}
      </div>
    );
  }

  const maxVal = Math.max(1, ...rows.flatMap((r) => [r.budget, r.actual]));
  const active = rows.find((r) => r.code === hoveredCode) ?? rows[0] ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#2879C5]/25 border border-[#2879C5]/50" />
            <span>{lang === 'lo' ? 'ງົບປະມານຈັດສັນ' : 'Allocated Budget'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#12365B] dark:bg-sky-400" />
            <span>{lang === 'lo' ? 'ໃຊ້ຈ່າຍຈິງ' : 'Actual Spend'}</span>
          </span>
        </div>
        {active && (
          <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {active.code}: <strong>{formatCompactLak(active.actual)}</strong> / {formatCompactLak(active.budget)} (
            {active.utilizationPercent}%{active.overBudget ? (lang === 'lo' ? ' · ເກີນງົບ' : ' · Over') : ''})
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 560 220"
          role="img"
          aria-label={lang === 'lo' ? 'ກຣາຟງົບປະມານທຽບໃຊ້ຈ່າຍຈິງຕາມ 5 ພະແນກ' : 'Department budget vs actual spend chart'}
          className="w-full h-[220px]"
        >
          {[0, 0.5, 1].map((step) => {
            const y = 180 - step * 150;
            return (
              <g key={step}>
                <line
                  x1="50"
                  x2="548"
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray={step === 0 ? undefined : '3 3'}
                />
                <text
                  x="42"
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {formatCompactLak(maxVal * step)}
                </text>
              </g>
            );
          })}

          {rows.map((row, idx) => {
            const slotW = 490 / Math.max(rows.length, 1);
            const cx = 54 + idx * slotW + slotW / 2;
            const barW = Math.min(26, slotW * 0.28);
            const budgetH = row.budget > 0 ? Math.max(4, (row.budget / maxVal) * 150) : 2;
            const actualH = row.actual > 0 ? Math.max(4, (row.actual / maxVal) * 150) : 2;
            const isHovered = hoveredCode === row.code;

            return (
              <g
                key={row.code}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCode(row.code)}
                onMouseLeave={() => setHoveredCode(null)}
              >
                <rect
                  x={cx - slotW / 2 + 4}
                  y={22}
                  width={Math.max(12, slotW - 8)}
                  height={162}
                  rx="6"
                  className={isHovered ? 'fill-slate-100/80 dark:fill-slate-800/50' : 'fill-transparent'}
                />
                <rect
                  x={cx - barW - 2}
                  y={180 - budgetH}
                  width={barW}
                  height={budgetH}
                  rx="4"
                  className="fill-[#2879C5]/25 dark:fill-sky-400/25 stroke-[#2879C5]/50"
                />
                <rect
                  x={cx + 2}
                  y={180 - actualH}
                  width={barW}
                  height={actualH}
                  rx="4"
                  className={
                    row.overBudget
                      ? 'fill-red-600 dark:fill-red-500'
                      : 'fill-[#12365B] dark:fill-sky-400'
                  }
                />
                <text
                  x={cx + barW / 2 + 2}
                  y={173 - actualH}
                  textAnchor="middle"
                  className={`text-[10px] font-mono font-semibold ${
                    row.overBudget
                      ? 'fill-red-600 dark:fill-red-400'
                      : 'fill-[#12365B] dark:fill-sky-300'
                  }`}
                >
                  {row.utilizationPercent}%
                </text>
                <text
                  x={cx}
                  y="202"
                  textAnchor="middle"
                  className="fill-slate-700 dark:fill-slate-300 text-[11px] font-mono font-semibold"
                >
                  {row.code}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
