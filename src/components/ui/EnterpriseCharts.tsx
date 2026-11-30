import { useMemo, useState } from 'react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentCapacitySummary, formatLakCurrency } from '../../phase1/domainLogic';
import { OfficeRecord, WorkflowRequestRecord } from '../../phase1/types';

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
    <div className="space-y-4">
      {/* Legend & Active Readout */}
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
            {activeRow.code}: <strong className="text-[#12365B] dark:text-sky-400">{activeRow.activeCount}</strong> /{' '}
            {activeRow.headcountTarget} ({activeRow.utilizationPercent}%)
          </div>
        )}
      </div>

      {/* Interactive Vertical Grouped Bar SVG */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 560 220"
          role="img"
          aria-label={lang === 'lo' ? 'ກຣາຟກຳລັງພົນຕາມ 5 ພະແນກ' : 'Department headcount vs target chart'}
          className="w-full h-[220px] min-w-[420px]"
        >
          {/* Gridlines */}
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
                {/* Hover highlight column */}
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
                {/* Target Bar */}
                <rect
                  x={groupX + slotW / 2 - barW - 2}
                  y={180 - targetH}
                  width={barW}
                  height={targetH}
                  rx="4"
                  className="fill-[#2879C5]/25 dark:fill-sky-400/25 stroke-[#2879C5]/50 dark:stroke-sky-400/40"
                />
                {/* Active Staff Bar */}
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
                {/* Target label */}
                <text
                  x={groupX + slotW / 2 - barW / 2 - 2}
                  y={174 - targetH}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {row.headcountTarget}
                </text>
                {/* Active label */}
                <text
                  x={groupX + slotW / 2 + barW / 2 + 2}
                  y={174 - activeH}
                  textAnchor="middle"
                  className="fill-[#12365B] dark:fill-sky-300 text-[10px] font-mono font-semibold"
                >
                  {row.activeCount}
                </text>
                {/* X-axis Code */}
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
        items: workflows.filter((w) => w.status === 'SUBMITTED' || w.status === 'UNDER_REVIEW' || w.status === 'DRAFT'),
      },
      {
        id: 'APPROVED',
        labelLo: 'ອະນຸມັດ / ສຳເລັດ',
        labelEn: 'Approved / Completed',
        color: '#16A34A',
        items: workflows.filter((w) => w.status === 'APPROVED' || w.status === 'COMPLETED'),
      },
      {
        id: 'RETURNED',
        labelLo: 'ສົ່ງຄືນ / ປະຕິເສດ',
        labelEn: 'Returned / Rejected',
        color: '#DC2626',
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
                  <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: b.color }} />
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

            <div className="mt-2 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isHq ? 'bg-[#12365B] dark:bg-sky-400' : 'bg-[#2879C5] dark:bg-teal-400'
                }`}
                style={{ width: `${Math.max(staffCount > 0 ? 8 : 0, sharePct)}%` }}
              />
            </div>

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
