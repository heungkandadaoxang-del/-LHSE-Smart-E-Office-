import { useMemo } from 'react';
import { Language } from '../../phase0/blueprintData';
import { DepartmentRecord, EmployeeRecord, OfficeRecord } from '../../phase1/types';
import { PositionRecord } from '../../phase3/types';

export type OrgSelection =
  | { type: 'ALL' }
  | { type: 'MD' }
  | { type: 'DEPUTY'; index: 1 | 2 | 3 }
  | { type: 'DEPT'; code: string };

interface LhseOrgChartDiagramProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  positions: PositionRecord[];
  employees: EmployeeRecord[];
  selection: OrgSelection;
  onSelect: (next: OrgSelection) => void;
}

export interface DeptVisualSpec {
  code: 'FLY-ASH' | 'ADM-FIN' | 'BIZ-PLAN' | 'DEV' | 'AUDIT';
  deputyIndex: 1 | 2 | 3;
  line1Lo: string;
  line2Lo: string;
  line3Lo?: string;
  titleEn: string;
  headerBgClass: string;
  bodyBgClass: string;
  borderClass: string;
  underlineClass: string;
  accentDotClass: string;
  iconHex: string;
}

export const LHSE_ORG_DEPARTMENTS: DeptVisualSpec[] = [
  {
    code: 'FLY-ASH',
    deputyIndex: 1,
    line1Lo: 'ພະແນກ',
    line2Lo: 'ທຸລະກິດຂີ້ເທົ່າລອຍ',
    titleEn: 'Fly Ash Business Dept',
    headerBgClass: 'bg-[#3DB38C]',
    bodyBgClass: 'bg-[#EBF7F2] dark:bg-emerald-950/35',
    borderClass: 'border-[#3DB38C]',
    underlineClass: 'bg-[#3DB38C]',
    accentDotClass: 'bg-[#3DB38C]',
    iconHex: '#3DB38C',
  },
  {
    code: 'ADM-FIN',
    deputyIndex: 1,
    line1Lo: 'ພະແນກ',
    line2Lo: 'ບໍລິຫານບັນຊີ',
    line3Lo: 'ແລະ ການເງິນ',
    titleEn: 'Admin, Accounting & Finance',
    headerBgClass: 'bg-[#32B9C7]',
    bodyBgClass: 'bg-[#EBF8FA] dark:bg-cyan-950/35',
    borderClass: 'border-[#32B9C7]',
    underlineClass: 'bg-[#32B9C7]',
    accentDotClass: 'bg-[#32B9C7]',
    iconHex: '#32B9C7',
  },
  {
    code: 'BIZ-PLAN',
    deputyIndex: 2,
    line1Lo: 'ພະແນກ',
    line2Lo: 'ທຸລະກິດແຜນການ',
    titleEn: 'Business & Planning Dept',
    headerBgClass: 'bg-[#8E6ED9]',
    bodyBgClass: 'bg-[#F3EFFC] dark:bg-violet-950/35',
    borderClass: 'border-[#8E6ED9]',
    underlineClass: 'bg-[#8E6ED9]',
    accentDotClass: 'bg-[#8E6ED9]',
    iconHex: '#8E6ED9',
  },
  {
    code: 'DEV',
    deputyIndex: 3,
    line1Lo: 'ພະແນກ',
    line2Lo: 'ພັດທະນາ',
    titleEn: 'Development Dept',
    headerBgClass: 'bg-[#F69240]',
    bodyBgClass: 'bg-[#FEF4EB] dark:bg-orange-950/35',
    borderClass: 'border-[#F69240]',
    underlineClass: 'bg-[#F69240]',
    accentDotClass: 'bg-[#F69240]',
    iconHex: '#F69240',
  },
  {
    code: 'AUDIT',
    deputyIndex: 3,
    line1Lo: 'ພະແນກ',
    line2Lo: 'ກວດສອບພາຍໃນ',
    titleEn: 'Internal Audit Dept',
    headerBgClass: 'bg-[#F2546A]',
    bodyBgClass: 'bg-[#FDEFF2] dark:bg-rose-950/35',
    borderClass: 'border-[#F2546A]',
    underlineClass: 'bg-[#F2546A]',
    accentDotClass: 'bg-[#F2546A]',
    iconHex: '#F2546A',
  },
];

export const DEPUTY_SUPERVISED_CODES: Record<1 | 2 | 3, string[]> = {
  1: ['FLY-ASH', 'ADM-FIN'],
  2: ['BIZ-PLAN'],
  3: ['DEV', 'AUDIT'],
};

function ExecutiveAvatarIcon({
  className,
  cutoutHex,
}: {
  className?: string;
  cutoutHex: string;
}) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <circle cx="32" cy="19" r="10.5" fill="currentColor" />
      <path
        d="M12 53C12 41.5 20.5 34 32 34C43.5 34 52 41.5 52 53V55H12V53Z"
        fill="currentColor"
      />
      <path d="M26.5 35L32 45.5L37.5 35L34.5 34H29.5L26.5 35Z" fill={cutoutHex} />
      <path d="M32 37.5L30.2 42.5L32 45.5L33.8 42.5L32 37.5Z" fill="currentColor" opacity="0.92" />
    </svg>
  );
}

function DepartmentGlyph({ code, color }: { code: DeptVisualSpec['code']; color: string }) {
  switch (code) {
    case 'FLY-ASH':
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className="w-8 h-8">
          <path d="M24 10L41 37H7L24 10Z" fill={color} />
          <circle cx="24" cy="21" r="1.8" fill="#FFFFFF" />
          <circle cx="19" cy="29" r="1.8" fill="#FFFFFF" />
          <circle cx="29" cy="28" r="1.8" fill="#FFFFFF" />
          <circle cx="24" cy="32.5" r="1.5" fill="#FFFFFF" />
          <circle cx="15" cy="33.5" r="1.4" fill="#FFFFFF" />
          <circle cx="33" cy="33" r="1.4" fill="#FFFFFF" />
        </svg>
      );
    case 'ADM-FIN':
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className="w-8 h-8">
          <ellipse cx="26.5" cy="14" rx="9.5" ry="3.8" stroke={color} strokeWidth="2.8" fill="none" />
          <path d="M17 14V20.5C17 22.6 21.2 24.3 26.5 24.3C31.8 24.3 36 22.6 36 20.5V14" stroke={color} strokeWidth="2.8" />
          <path d="M17 20.5V26.5C17 28.6 21.2 30.3 26.5 30.3C31.8 30.3 36 28.6 36 26.5V20.5" stroke={color} strokeWidth="2.8" />
          <ellipse cx="20.5" cy="29" rx="8.8" ry="3.6" fill="#FFFFFF" stroke={color} strokeWidth="2.8" />
          <path d="M11.7 29V35.2C11.7 37.2 15.6 38.8 20.5 38.8C25.4 38.8 29.3 37.2 29.3 35.2V29" stroke={color} strokeWidth="2.8" />
        </svg>
      );
    case 'BIZ-PLAN':
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className="w-8 h-8">
          <rect x="10" y="29" width="6.5" height="10" rx="1.2" fill={color} />
          <rect x="20.5" y="23" width="6.5" height="16" rx="1.2" fill={color} />
          <rect x="31" y="17" width="6.5" height="22" rx="1.2" fill={color} />
          <path d="M11 23L21 16L27 19L37 10" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M31.5 10H37V15.5" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'DEV':
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className="w-8 h-8">
          {/* Perfectly centered 8-tooth cog around (24, 24) */}
          <g fill={color}>
            <circle cx="24" cy="24" r="11.5" />
            <rect x="21" y="7" width="6" height="34" rx="1.6" />
            <rect x="7" y="21" width="34" height="6" rx="1.6" />
            <rect x="21" y="7" width="6" height="34" rx="1.6" transform="rotate(45 24 24)" />
            <rect x="7" y="21" width="34" height="6" rx="1.6" transform="rotate(45 24 24)" />
          </g>
          <circle cx="24" cy="24" r="6" fill="#FFFFFF" />
        </svg>
      );
    case 'AUDIT':
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className="w-8 h-8">
          <circle cx="21.5" cy="21.5" r="10.5" stroke={color} strokeWidth="3.8" />
          <path d="M29.5 29.5L39 39" stroke={color} strokeWidth="4.2" strokeLinecap="round" />
        </svg>
      );
  }
}

export function LhseOrgChartDiagram({
  lang,
  offices,
  departments,
  positions,
  employees,
  selection,
  onSelect,
}: LhseOrgChartDiagramProps) {
  const deptByCode = useMemo(() => {
    const map = new Map<string, DepartmentRecord>();
    for (const d of departments) {
      map.set(d.code.toUpperCase(), d);
    }
    return map;
  }, [departments]);

  const statsByCode = useMemo(() => {
    const out = new Map<string, { positionsCount: number; employeesCount: number }>();
    for (const spec of LHSE_ORG_DEPARTMENTS) {
      const dept = deptByCode.get(spec.code);
      if (!dept) {
        out.set(spec.code, { positionsCount: 0, employeesCount: 0 });
        continue;
      }
      out.set(spec.code, {
        positionsCount: positions.filter((p) => p.departmentId === dept.id).length,
        employeesCount: employees.filter((e) => e.departmentId === dept.id).length,
      });
    }
    return out;
  }, [deptByCode, positions, employees]);

  const isDeptHighlighted = (spec: DeptVisualSpec): boolean => {
    if (selection.type === 'ALL' || selection.type === 'MD') return true;
    if (selection.type === 'DEPUTY') return spec.deputyIndex === selection.index;
    return selection.code === spec.code;
  };

  const isDeputyHighlighted = (idx: 1 | 2 | 3): boolean => {
    if (selection.type === 'ALL' || selection.type === 'MD') return true;
    if (selection.type === 'DEPUTY') return selection.index === idx;
    return DEPUTY_SUPERVISED_CODES[idx].includes(selection.code);
  };

  const toggleSelection = (next: OrgSelection) => {
    if (
      selection.type === next.type &&
      (next.type === 'ALL' ||
        next.type === 'MD' ||
        (next.type === 'DEPUTY' && selection.type === 'DEPUTY' && selection.index === next.index) ||
        (next.type === 'DEPT' && selection.type === 'DEPT' && selection.code === next.code))
    ) {
      onSelect({ type: 'ALL' });
      return;
    }
    onSelect(next);
  };

  const deputies: Array<{
    index: 1 | 2 | 3;
    labelLo: string;
    labelEn: string;
    leftClass: string;
  }> = [
    {
      index: 1,
      labelLo: 'ຮອງຜູ້ອຳນວຍການ ທ່ານທີ່ 1',
      labelEn: 'Deputy Managing Director 1',
      leftClass: 'left-[20%]',
    },
    {
      index: 2,
      labelLo: 'ຮອງຜູ້ອຳນວຍການ ທ່ານທີ່ 2',
      labelEn: 'Deputy Managing Director 2',
      leftClass: 'left-[50%]',
    },
    {
      index: 3,
      labelLo: 'ຮອງຜູ້ອຳນວຍການ ທ່ານທີ່ 3',
      labelEn: 'Deputy Managing Director 3',
      leftClass: 'left-[80%]',
    },
  ];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
      {/* Clean unboxed header metadata bar */}
      <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#12365B] dark:text-white">
            {lang === 'lo'
              ? 'ຜັງໂຄງສ້າງການຈັດຕັ້ງ ບໍລິສັດ LHSE Enterprise'
              : 'LHSE Enterprise Organizational Chart'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {offices.map((o) => `${o.code} (${lang === 'lo' ? o.nameLo : o.nameEn})`).join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-mono tabular-nums">
            {departments.length} {lang === 'lo' ? 'ພະແນກ' : 'Depts'} · {positions.length}{' '}
            {lang === 'lo' ? 'ຕຳແໜ່ງ' : 'Positions'} · {employees.length}{' '}
            {lang === 'lo' ? 'ພະນັກງານ' : 'Staff'}
          </span>
          {selection.type !== 'ALL' && (
            <button
              type="button"
              onClick={() => onSelect({ type: 'ALL' })}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-[#12365B] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {lang === 'lo' ? 'ສະແດງທຸກພະແນກ' : 'Show All'}
            </button>
          )}
        </div>
      </div>

      {/* Scroll-safe full-width 3-tier hierarchy canvas */}
      <div className="p-4 sm:p-5 overflow-x-auto bg-gradient-to-b from-white to-slate-50/50 dark:from-slate-900 dark:to-slate-950/60">
        <div className="min-w-[880px] max-w-[1140px] mx-auto select-none">
          {/* LEVEL 1: Managing Director (ຜູ້ອຳນວຍການ) */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => toggleSelection({ type: 'MD' })}
              className={`group relative w-[410px] px-6 py-4 rounded-2xl bg-[#0B54BC] shadow-[0_8px_20px_-6px_rgba(11,84,188,0.35)] text-white transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-400/50 ${
                selection.type === 'MD'
                  ? 'ring-4 ring-blue-300/75 dark:ring-sky-400/50 scale-[1.01]'
                  : 'hover:brightness-105'
              }`}
            >
              <div className="flex items-center justify-center gap-5">
                <ExecutiveAvatarIcon className="w-14 h-14 shrink-0 text-white" cutoutHex="#0B54BC" />
                <div className="w-[2px] h-12 bg-white/80 rounded-full shrink-0" aria-hidden="true" />
                <div className="text-center">
                  <div className="text-[26px] leading-tight font-bold tracking-tight">
                    {lang === 'lo' ? 'ຜູ້ອຳນວຍການ' : 'Managing Director'}
                  </div>
                  <div className="text-[15px] font-medium text-white/95 mt-0.5">
                    {lang === 'lo' ? '(ຜູ້ອຳນວຍການ)' : '(Executive MD)'}
                  </div>
                </div>
              </div>
            </button>
          </div>

          {/* LEVEL 1 -> LEVEL 2 CONNECTOR (exact centers: 500 -> 200, 500, 800) */}
          <div className="w-full h-11" aria-hidden="true">
            <svg viewBox="0 0 1000 44" className="w-full h-full overflow-visible" preserveAspectRatio="none">
              <line x1="500" y1="0" x2="500" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="200" y1="20" x2="800" y2="20" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="200" y1="19" x2="200" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="800" y1="19" x2="800" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <polygon points="193,33 207,33 200,43" fill="#1668C9" />
              <polygon points="493,33 507,33 500,43" fill="#1668C9" />
              <polygon points="793,33 807,33 800,43" fill="#1668C9" />
            </svg>
          </div>

          {/* LEVEL 2: 3 Deputy Managing Directors centered precisely at 20%, 50%, 80% */}
          <div className="relative w-full h-[116px]">
            {deputies.map((dep) => {
              const highlighted = isDeputyHighlighted(dep.index);
              const isSelected = selection.type === 'DEPUTY' && selection.index === dep.index;
              const supervisedDepts = DEPUTY_SUPERVISED_CODES[dep.index];
              const depStaffCount = supervisedDepts.reduce(
                (sum, c) => sum + (statsByCode.get(c)?.employeesCount ?? 0),
                0,
              );
              return (
                <button
                  key={dep.index}
                  type="button"
                  onClick={() => toggleSelection({ type: 'DEPUTY', index: dep.index })}
                  className={`absolute top-0 -translate-x-1/2 ${dep.leftClass} w-[28%] h-[116px] px-3.5 py-3 rounded-xl bg-[#3B8DE8] shadow-[0_6px_16px_-6px_rgba(59,141,232,0.35)] text-white border border-[#2B7CD8] flex flex-col items-center justify-center text-center transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-400/50 ${
                    isSelected
                      ? 'ring-4 ring-sky-300/80 scale-[1.02]'
                      : highlighted
                        ? 'hover:brightness-105'
                        : 'opacity-45 hover:opacity-80'
                  }`}
                >
                  <ExecutiveAvatarIcon className="w-9 h-9 text-white mb-1" cutoutHex="#3B8DE8" />
                  <div className="text-[16px] font-bold leading-snug tracking-tight">
                    {lang === 'lo' ? dep.labelLo : dep.labelEn}
                  </div>
                  <div className="text-[13px] font-medium text-white/95">
                    {lang === 'lo' ? '(ຜູ້ຊີ້ນຳ)' : '(Supervising Executive)'}
                  </div>
                  {depStaffCount > 0 && (
                    <div className="text-[11px] font-mono tabular-nums text-white/85 mt-0.5">
                      {supervisedDepts.length} {lang === 'lo' ? 'ພະແນກ' : 'depts'} · {depStaffCount}{' '}
                      {lang === 'lo' ? 'ຄົນ' : 'staff'}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* LEVEL 2 -> LEVEL 3 CONNECTORS (200 -> 100 & 300; 500 -> 500; 800 -> 700 & 900) */}
          <div className="w-full h-11" aria-hidden="true">
            <svg viewBox="0 0 1000 44" className="w-full h-full overflow-visible" preserveAspectRatio="none">
              {/* Deputy 1 (200) -> Col 1 (100) & Col 2 (300) */}
              <line x1="200" y1="0" x2="200" y2="20" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="100" y1="20" x2="300" y2="20" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="100" y1="19" x2="100" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="300" y1="19" x2="300" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />

              {/* Deputy 2 (500) -> Col 3 (500) */}
              <line x1="500" y1="0" x2="500" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />

              {/* Deputy 3 (800) -> Col 4 (700) & Col 5 (900) */}
              <line x1="800" y1="0" x2="800" y2="20" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="700" y1="20" x2="900" y2="20" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="700" y1="19" x2="700" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />
              <line x1="900" y1="19" x2="900" y2="37" stroke="#1668C9" strokeWidth="3.2" vectorEffect="non-scaling-stroke" />

              {/* 5 crisp arrowheads at mathematically exact centers (10%, 30%, 50%, 70%, 90%) */}
              <polygon points="93,33 107,33 100,43" fill="#1668C9" />
              <polygon points="293,33 307,33 300,43" fill="#1668C9" />
              <polygon points="493,33 507,33 500,43" fill="#1668C9" />
              <polygon points="693,33 707,33 700,43" fill="#1668C9" />
              <polygon points="893,33 907,33 900,43" fill="#1668C9" />
            </svg>
          </div>

          {/* LEVEL 3: 5 Equal-Width Department Columns with inner gutters so centers sit at exact 10/30/50/70/90% */}
          <div className="grid grid-cols-5">
            {LHSE_ORG_DEPARTMENTS.map((spec) => {
              const highlighted = isDeptHighlighted(spec);
              const isSelected = selection.type === 'DEPT' && selection.code === spec.code;
              const stats = statsByCode.get(spec.code) ?? { positionsCount: 0, employeesCount: 0 };

              return (
                <div key={spec.code} className="px-1.5 flex">
                  <button
                    type="button"
                    onClick={() => toggleSelection({ type: 'DEPT', code: spec.code })}
                    className={`group flex-1 flex flex-col rounded-xl border-2 ${spec.borderClass} overflow-hidden text-center transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-400/40 ${
                      isSelected
                        ? 'ring-4 ring-slate-900/15 dark:ring-white/25 -translate-y-0.5 shadow-md'
                        : highlighted
                          ? 'hover:-translate-y-0.5 hover:shadow-md'
                          : 'opacity-40 hover:opacity-80'
                    }`}
                  >
                    {/* Colored Top Header Band + White Circular Icon Medallion */}
                    <div className={`w-full py-3 flex items-center justify-center ${spec.headerBgClass}`}>
                      <div className="w-12 h-12 rounded-full bg-white shadow-xs flex items-center justify-center">
                        <DepartmentGlyph code={spec.code} color={spec.iconHex} />
                      </div>
                    </div>

                    {/* Soft Tinted Pastel Body */}
                    <div
                      className={`flex-1 w-full px-2.5 py-3.5 flex flex-col items-center justify-between min-h-[122px] ${spec.bodyBgClass}`}
                    >
                      <div className="w-full flex-1 flex flex-col items-center justify-center px-0.5">
                        {lang === 'lo' ? (
                          <div className="text-[#12365B] dark:text-slate-100 font-bold text-[14.5px] leading-snug">
                            <div>{spec.line1Lo}</div>
                            <div>{spec.line2Lo}</div>
                            {spec.line3Lo && <div>{spec.line3Lo}</div>}
                          </div>
                        ) : (
                          <div className="text-[#12365B] dark:text-slate-100 font-bold text-sm leading-snug">
                            {spec.titleEn}
                          </div>
                        )}
                        {/* Accent Divider Bar matching official chart */}
                        <div
                          className={`w-9 h-[2.5px] rounded-full mt-2.5 ${spec.underlineClass}`}
                          aria-hidden="true"
                        />
                      </div>

                      {/* Clean unboxed live DB metadata */}
                      <div className="mt-2.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>{spec.code}</span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {stats.employeesCount} {lang === 'lo' ? 'ຄົນ' : 'staff'}
                        </span>
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Subtle interactive hint footer */}
      <div className="px-6 py-2.5 bg-slate-50/70 dark:bg-slate-900/80 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          {lang === 'lo'
            ? 'ຄລິກທີ່ ຜູ້ອຳນວຍການ, ຮອງຜູ້ອຳນວຍການ ຫຼື ແຕ່ລະພະແນກ ເພື່ອກັ່ນຕອງລາຍຊື່ຕຳແໜ່ງ ແລະ ບຸກຄະລາກອນດ້ານລຸ່ມ.'
            : 'Click the Managing Director, any Deputy Director, or a Department card to filter positions and personnel below.'}
        </span>
        <span className="font-mono">VTE-HQ · HSA-OFFICE</span>
      </div>
    </div>
  );
}
