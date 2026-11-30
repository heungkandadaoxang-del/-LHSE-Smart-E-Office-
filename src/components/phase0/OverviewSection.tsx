import { useState } from 'react';
import { Check, Copy, ArrowRight, CheckSquare, Square, Building2, MapPin, FileText } from 'lucide-react';
import {
  Language,
  LHSE_ORGANIZATION,
  LHSE_DEPARTMENTS,
  LHSE_OFFICES,
  PHASE_ROADMAP,
  PHASE0_UAT_CHECKLIST,
  PHASE1_BLOCKERS,
  PRODUCTION_RELEASE_GATES,
  getBlueprintTotals,
} from '../../phase0/blueprintData';

interface OverviewSectionProps {
  lang: Language;
  checkedUatIds: string[];
  onToggleUat: (id: string) => void;
  onOpenDoc: (docId: string) => void;
  onNavigateTab: (tab: string) => void;
}

export function OverviewSection({
  lang,
  checkedUatIds,
  onToggleUat,
  onOpenDoc,
  onNavigateTab,
}: OverviewSectionProps) {
  const [copied, setCopied] = useState(false);
  const totals = getBlueprintTotals();

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(LHSE_ORGANIZATION.approvalCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const uatDone = checkedUatIds.length;
  const uatTotal = PHASE0_UAT_CHECKLIST.length;

  return (
    <div className="space-y-8">
      {/* Phase 0 Header & Gate Banner */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 lg:p-8">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <p className="text-xs font-medium text-[#123B78] dark:text-blue-400">
              {lang === 'lo'
                ? 'ໄລຍະ 0 · ການວິເຄາະຄວາມຕ້ອງການ ແລະ ສະຖາປັດຕະຍະກຳລະບົບ · WAITING_FOR_USER_APPROVAL'
                : 'Phase 0 · Requirement Analysis & Enterprise Architecture · WAITING_FOR_USER_APPROVAL'}
            </p>
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance lao-leading">
              {lang === 'lo' ? LHSE_ORGANIZATION.appNameLo : LHSE_ORGANIZATION.appNameEn}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 lao-leading">
              {lang === 'lo'
                ? 'ແຜນແມ່ບົດສະຖາປັດຕະຍະກຳລະບົບບໍລິຫານອົງກອນຄົບວົງຈອນສຳລັບ LHSE Enterprise (~103 ພະນັກງານ, 5 ພະແນກ, 2 ຫ້ອງການແຍກກັນ). ໄລຍະນີ້ແມ່ນການກວດສອບເອກະສານ ແລະ ໂຄງສ້າງຫຼັກເທົ່ານັ້ນ — ຍັງບໍ່ທັນເລີ່ມພັດທະນາໄລຍະ 1.'
                : 'Master architecture and requirements blueprint for LHSE Enterprise (~103 employees, 5 departments, 2 separate offices). This workspace presents verified Phase 0 governance artifacts only — Phase 1 implementation is held pending owner approval.'}
            </p>
          </div>

          <div className="shrink-0 flex flex-col items-start lg:items-end gap-2">
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
              {lang === 'lo' ? 'ຄຳສັ່ງອະນຸມັດເພື່ອເລີ່ມໄລຍະ 1' : 'Gate Command to Authorize Phase 1'}
            </span>
            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
              <code className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {LHSE_ORGANIZATION.approvalCommand}
              </code>
              <button
                type="button"
                onClick={handleCopyCommand}
                aria-label={lang === 'lo' ? 'ສຳເນົາຄຳສັ່ງອະນຸມັດ' : 'Copy approval command'}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-[#123B78] text-white hover:bg-[#0e2f60] transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (lang === 'lo' ? 'ສຳເນົາແລ້ວ' : 'Copied') : (lang === 'lo' ? 'ສຳເນົາ' : 'Copy')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Structural Blueprint Metrics (100% derived from Phase 0 blueprint catalog) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6 pt-6 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onNavigateTab('modules')}
            className="text-left p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'lo' ? 'ກຸ່ມໂມດູນ / ໂມດູນຍ່ອຍ' : 'Module Groups / Sub-Modules'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {totals.moduleGroups} <span className="text-sm font-normal text-slate-500">/ {totals.submodules}</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('schema')}
            className="text-left p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'lo' ? 'ໂດເມນຖານຂໍ້ມູນ / ຕາຕະລາງ' : 'DB Domains / Normalized Tables'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {totals.databaseDomains} <span className="text-sm font-normal text-slate-500">/ {totals.databaseTables}</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('docs')}
            className="text-left p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'lo' ? 'ເອກະສານໄລຍະ 0 (docs/*.md)' : 'Maintained Phase 0 Docs'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {totals.documents} <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">{lang === 'lo' ? 'ຄົບຖ້ວນ' : 'complete'}</span>
            </div>
          </button>

          <div className="p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'lo' ? 'ຄວາມຄືບໜ້າການກວດ UAT' : 'Owner UAT Review Progress'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {uatDone} <span className="text-sm font-normal text-slate-500">/ {uatTotal}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Organization Blueprint: Separate Offices & Departments */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#123B78] dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? '5 ພະແນກຫຼັກຂອງ LHSE Enterprise' : '5 Organization Departments'}
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {lang === 'lo' ? '~103 ພະນັກງານ' : '~103 Employees'}
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {LHSE_DEPARTMENTS.map((dept) => (
              <div key={dept.code} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4">
                <span className="font-mono text-xs font-semibold text-[#123B78] dark:text-blue-400 w-24 shrink-0 pt-0.5">
                  {dept.code}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    {lang === 'lo' ? dept.nameLo : dept.nameEn}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {lang === 'lo' ? dept.primaryFocus.lo : dept.primaryFocus.en}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <MapPin className="w-4 h-4 text-[#123B78] dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? '2 ສະຖານທີ່ຫ້ອງການ (ແຍກ Entity ຈາກພະແນກ)' : '2 Office Locations (Separate Entity)'}
              </h2>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {LHSE_OFFICES.map((office) => (
                <div key={office.code} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#123B78] dark:text-blue-400">
                      {office.code}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'lo' ? office.province.lo : office.province.en}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">
                    {lang === 'lo' ? office.nameLo : office.nameEn}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {lang === 'lo' ? office.role.lo : office.role.en}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ພາສາຫຼັກ / ສຳຮອງ' : 'Primary / Secondary Lang'}</span>
              <span className="font-medium text-slate-900 dark:text-white">Lao (lo-LA) / English</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ເຂດເວລາ / ສະກຸນເງິນ' : 'Timezone / Currency'}</span>
              <span className="font-mono font-medium text-slate-900 dark:text-white">Asia/Vientiane · LAK</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">{lang === 'lo' ? 'ຕົວຢ່າງເຄື່ອງ ZKTeco K50' : 'ZKTeco K50 Asset ID'}</span>
              <span className="font-mono font-medium text-slate-900 dark:text-white">{LHSE_ORGANIZATION.zktecoExampleAssetId}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Phased Delivery Roadmap */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ແຜນການພັດທະນາແບ່ງເປັນໄລຍະ (Phase 0 – Phase 8)' : 'Phased Delivery Roadmap (Phase 0 – Phase 8)'}
          </h2>
          <button
            type="button"
            onClick={() => onOpenDoc('phase-status')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{lang === 'lo' ? 'ເປີດ PHASE_STATUS.md' : 'Open PHASE_STATUS.md'}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 w-20 whitespace-nowrap">{lang === 'lo' ? 'ໄລຍະ' : 'Phase'}</th>
                <th className="py-2.5 pr-4">{lang === 'lo' ? 'ຂອບເຂດຫຼັກ' : 'Scope'}</th>
                <th className="py-2.5 pr-4 w-52 hidden sm:table-cell">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {PHASE_ROADMAP.map((item) => (
                <tr key={item.phase} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums align-top whitespace-nowrap">
                    Phase {item.phase}
                  </td>
                  <td className="py-3 pr-4 align-top">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {lang === 'lo' ? item.titleLo : item.titleEn}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {lang === 'lo' ? item.summaryLo : item.summaryEn}
                    </div>
                    <div className="sm:hidden mt-1.5 font-mono text-[11px]">
                      {item.status === 'WAITING_FOR_USER_APPROVAL' ? (
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          WAITING_FOR_USER_APPROVAL
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">NOT_STARTED</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 pr-4 align-top font-mono text-xs whitespace-nowrap hidden sm:table-cell">
                    {item.status === 'WAITING_FOR_USER_APPROVAL' ? (
                      <span className="font-semibold text-amber-700 dark:text-amber-400">
                        WAITING_FOR_USER_APPROVAL
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">NOT_STARTED</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* UAT Checklist & Phase 1 Blockers */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {lang === 'lo' ? 'ລາຍການກວດສອບ UAT ໄລຍະ 0 (ສຳລັບເຈົ້າຂອງໂຄງການ)' : 'Phase 0 UAT Review Checklist'}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {uatDone}/{uatTotal}
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {PHASE0_UAT_CHECKLIST.map((item) => {
              const checked = checkedUatIds.includes(item.id);
              return (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    aria-label={lang === 'lo' ? item.textLo : item.textEn}
                    onClick={() => onToggleUat(item.id)}
                    className="mt-0.5 text-[#123B78] dark:text-blue-400 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] rounded"
                  >
                    {checked ? <CheckSquare className="w-4 h-4 text-[#059669] dark:text-emerald-400" /> : <Square className="w-4 h-4 text-slate-400" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${checked ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-800 dark:text-slate-200'}`}>
                      {lang === 'lo' ? item.textLo : item.textEn}
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                      docs/{item.docRef}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
              {lang === 'lo' ? 'ຄວາມສ່ຽງ ແລະ ເງື່ອນໄຂກ່ອນເລີ່ມໄລຍະ 1' : 'Phase 1 Blockers & Prerequisites'}
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {PHASE1_BLOCKERS.map((blk) => (
                <div key={blk.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="font-semibold text-amber-700 dark:text-amber-400">{blk.id}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-slate-500 dark:text-slate-400">{blk.severity}</span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">
                    {lang === 'lo' ? blk.titleLo : blk.titleEn}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {lang === 'lo' ? blk.detailLo : blk.detailEn}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('security')}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <span>{lang === 'lo' ? 'ກວດສອບມາດຕະຖານຄວາມປອດໄພ ASVS L2/L3' : 'Inspect OWASP ASVS L2/L3 Security Controls'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 16-Item Enterprise Production Go-Live Acceptance Gate */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? 'ເງື່ອນໄຂການຮັບຮອງຂຶ້ນ Production 16 ຂໍ້ (Production Go-Live Gate)'
                : '16-Item Enterprise Production Go-Live Acceptance Gate'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'lo'
                ? 'ທຸກຂໍ້ຕ້ອງຜ່ານການທົດສອບຈິງໃນໄລຍະ 1–8 ກ່ອນເປີດໃຊ້ງານ Production — ສະຖານະໄລຍະ 0 ແມ່ນ PENDING (ຍັງບໍ່ທັນຂຶ້ນລະບົບຈິງ)'
                : 'Mandatory verification criteria before Production launch across Phases 1–8 — all operational gates remain PENDING in Phase 0.'}
            </p>
          </div>
          <span className="text-xs font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
            0 / {PRODUCTION_RELEASE_GATES.length} VERIFIED IN PROD
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-800">
          {PRODUCTION_RELEASE_GATES.map((gate) => (
            <div
              key={gate.id}
              className="py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex items-baseline justify-between gap-3 text-xs"
            >
              <div className="min-w-0">
                <span className="font-mono font-semibold text-slate-500 dark:text-slate-400 mr-2">
                  {gate.id}
                </span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {lang === 'lo' ? gate.labelLo : gate.labelEn}
                </span>
              </div>
              <span
                className={`font-mono whitespace-nowrap shrink-0 ${
                  gate.isSecurityBlocker
                    ? 'font-semibold text-[#DC2626] dark:text-red-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {gate.targetPhase} · PENDING
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
