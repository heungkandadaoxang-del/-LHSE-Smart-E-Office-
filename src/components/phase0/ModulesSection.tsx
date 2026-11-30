import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Language, MODULE_GROUPS } from '../../phase0/blueprintData';

interface ModulesSectionProps {
  lang: Language;
  initialQuery?: string;
}

const UNIVERSAL_STANDARD_ITEMS = [
  { lo: 'ໜ້າລາຍການພ້ອມ Server-side Pagination, ຄົ້ນຫາ, ຈັດລຽງ ແລະ ກັ່ນຕອງ', en: 'List page with server-side pagination, search, sort & filters' },
  { lo: 'ໜ້າສ້າງລາຍການ ຫຼື Modal ທີ່ເຂົ້າເຖິງໄດ້ (WCAG 2.2 AA)', en: 'Accessible create page or modal with Zod validation' },
  { lo: 'ໜ້າແກ້ໄຂພ້ອມການກວດສອບຂໍ້ມູນ ແລະ Optimistic Locking', en: 'Edit page with validation & optimistic version locking' },
  { lo: 'ໜ້າລາຍລະອຽດພ້ອມຂໍ້ມູນທີ່ກ່ຽວຂ້ອງຂ້າມໂມດູນ', en: 'Detail page displaying cross-module related records' },
  { lo: 'ສະຖານະການອະນຸມັດຕາມ Central Workflow Engine', en: 'Approval status & progression where applicable' },
  { lo: 'ປະຫວັດກິດຈະກຳ ແລະ Audit Timeline ແບບແກ້ໄຂບໍ່ໄດ້', en: 'Activity history & immutable audit timeline' },
  { lo: 'ໄຟລ໌ແນບຜ່ານ Private Object Storage + Signed URL ອາຍຸສັ້ນ', en: 'Validated attachments via private storage & short-lived signed URLs' },
  { lo: 'ລາຍງານຕາມຂອບເຂດສິດຜູ້ໃຊ້ (Role-Scoped Reports)', en: 'Role-scoped analytical reports' },
  { lo: 'ສົ່ງອອກ PDF (ຟອນລາວ), Excel ແລະ CSV ຕາມສິດ', en: 'Authorized Lao-font PDF, Excel & CSV exports' },
  { lo: 'ສະຖານະ Loading, Empty, Error ແລະ Unauthorized (403)', en: 'Complete Loading, Empty, Error & Unauthorized states' },
  { lo: 'ຮອງຮັບ Desktop, Tablet ແລະ Mobile ຄົບຖ້ວນ', en: 'Responsive Desktop, Tablet & Mobile layouts' },
  { lo: 'ປຸ່ມ ແລະ ເມນູຕາມສິດ RBAC — ບໍ່ມີປຸ່ມຕາຍ (Zero Dead Buttons)', en: 'Permission-aware buttons & nav — zero dead controls' },
];

export function ModulesSection({ lang, initialQuery = '' }: ModulesSectionProps) {
  const [query, setQuery] = useState(initialQuery);
  const [phaseFilter, setPhaseFilter] = useState<number | 'ALL'>('ALL');

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MODULE_GROUPS.filter((g) => {
      if (phaseFilter !== 'ALL' && g.targetPhase !== phaseFilter) return false;
      if (!q) return true;
      return (
        g.nameLo.toLowerCase().includes(q) ||
        g.nameEn.toLowerCase().includes(q) ||
        g.specialNotes.lo.toLowerCase().includes(q) ||
        g.specialNotes.en.toLowerCase().includes(q) ||
        g.submodules.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [query, phaseFilter]);

  const phaseOptions: (number | 'ALL')[] = ['ALL', 1, 2, 3, 4, 5, 6, 7, 8];

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo' ? '13 ກຸ່ມໂມດູນລະບົບ LHSE Smart E-Office' : '13 Enterprise Module Groups Catalog'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {lang === 'lo'
                ? 'ຂອບເຂດໂມດູນທັງໝົດທີ່ວາງແຜນໄວ້ໃນໄລຍະ 0 ພ້ອມການຈັດແບ່ງລຳດັບການພັດທະນາ Phase 1–8'
                : 'Complete functional scope defined in Phase 0, mapped cleanly to Phase 1–8 incremental delivery.'}
            </p>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'lo' ? 'ຄົ້ນຫາໂມດູນ ເຊັ່ນ ZKTeco, Fly Ash...' : 'Filter modules (e.g. ZKTeco, Fly Ash)...'}
              aria-label={lang === 'lo' ? 'ຄົ້ນຫາໂມດູນ' : 'Filter modules'}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
        </div>

        {/* Phase Filter Segmented Bar */}
        <div className="mt-4 flex items-center gap-1 overflow-x-auto pb-1">
          {phaseOptions.map((opt) => {
            const active = phaseFilter === opt;
            return (
              <button
                key={String(opt)}
                type="button"
                onClick={() => setPhaseFilter(opt)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#123B78] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt === 'ALL' ? (lang === 'lo' ? 'ທັງໝົດ (13)' : 'All (13)') : `Phase ${opt}`}
              </button>
            );
          })}
        </div>
      </section>

      {filteredGroups.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ບໍ່ພົບໂມດູນທີ່ກົງກັບຄຳຄົ້ນຫາ' : 'No module groups match your filter'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setPhaseFilter('ALL');
            }}
            className="mt-3 px-4 py-2 text-xs font-medium rounded-lg bg-[#123B78] text-white hover:bg-[#0e2f60]"
          >
            {lang === 'lo' ? 'ລ້າງຕົວກອງ' : 'Reset filters'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredGroups.map((group) => (
            <article
              key={group.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    {group.number}. {lang === 'lo' ? group.nameLo : group.nameEn}
                  </h2>
                  <span className="text-xs font-mono text-[#123B78] dark:text-blue-400 whitespace-nowrap shrink-0">
                    Phase {group.targetPhase} · {group.submodules.length}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {lang === 'lo' ? group.nameEn : group.nameLo}
                </p>

                <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                  {group.submodules.map((sub) => (
                    <li key={sub} className="truncate" title={sub}>
                      • {sub}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'lo' ? group.specialNotes.lo : group.specialNotes.en}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Universal Module Page Standard */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
          {lang === 'lo'
            ? 'ມາດຕະຖານໜ້າໂມດູນສາກົນ 12 ຂໍ້ (Universal Module Page Standard)'
            : '12-Point Universal Module Page Standard'}
        </h2>
        <ol className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5 text-sm text-slate-700 dark:text-slate-300">
          {UNIVERSAL_STANDARD_ITEMS.map((item, idx) => (
            <li key={item.en} className="flex items-start gap-2.5">
              <span className="font-mono text-xs font-semibold text-[#123B78] dark:text-blue-400 w-6 shrink-0 pt-0.5 tabular-nums">
                {String(idx + 1).padStart(2, '0')}.
              </span>
              <span>{lang === 'lo' ? item.lo : item.en}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
