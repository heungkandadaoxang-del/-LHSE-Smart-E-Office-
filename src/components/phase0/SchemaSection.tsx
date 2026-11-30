import { useMemo, useState } from 'react';
import { Search, Database } from 'lucide-react';
import { Language, DATABASE_DOMAINS, STANDARD_BASE_COLUMNS } from '../../phase0/blueprintData';

interface SchemaSectionProps {
  lang: Language;
  initialQuery?: string;
}

export function SchemaSection({ lang, initialQuery = '' }: SchemaSectionProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selectedBatch, setSelectedBatch] = useState<string>('ALL');

  const batches = useMemo(() => {
    const unique = Array.from(new Set(DATABASE_DOMAINS.map((d) => d.migrationBatch)));
    return ['ALL', ...unique];
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DATABASE_DOMAINS.filter((d) => {
      if (selectedBatch !== 'ALL' && d.migrationBatch !== selectedBatch) return false;
      if (!q) return true;
      return (
        d.nameLo.toLowerCase().includes(q) ||
        d.nameEn.toLowerCase().includes(q) ||
        d.keyConstraints.toLowerCase().includes(q) ||
        d.tables.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [query, selectedBatch]);

  const totalShownTables = filtered.reduce((acc, d) => acc + d.tables.length, 0);

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? 'ໂຄງສ້າງຖານຂໍ້ມູນກາງ PostgreSQL + Prisma (15 ໂດເມນ)'
                : 'Central Relational Database Schema (15 Domains)'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {lang === 'lo'
                ? '10 ຄໍລຳພື້ນຖານມາດຕະຖານ (UUID, Scope, Audit, status, version) · DECIMAL(18,2) ສຳລັບເງິນ · DECIMAL(14,3) ສຳລັບຕາຊັ່ງ'
                : '10-column base contract (UUID, org/office/dept scope, audit, status, version) · DECIMAL(18,2) money · DECIMAL(14,3) weights'}
            </p>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'lo' ? 'ຄົ້ນຫາຊື່ຕາຕະລາງ ເຊັ່ນ payroll_runs...' : 'Search tables (e.g. payroll_runs)...'}
              aria-label={lang === 'lo' ? 'ຄົ້ນຫາຕາຕະລາງຖານຂໍ້ມູນ' : 'Search database tables'}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {batches.map((batch) => {
              const active = selectedBatch === batch;
              const shortLabel = batch === 'ALL' ? (lang === 'lo' ? 'ທຸກ Migration' : 'All Batches') : batch.split('_')[0];
              return (
                <button
                  key={batch}
                  type="button"
                  onClick={() => setSelectedBatch(batch)}
                  title={batch}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#123B78] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {filtered.length} {lang === 'lo' ? 'ໂດເມນ' : 'domains'} · {totalShownTables} {lang === 'lo' ? 'ຕາຕະລາງ' : 'tables'}
          </span>
        </div>
      </section>

      {/* Canonical 10-Column Base Schema Contract */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {lang === 'lo'
              ? 'ມາດຕະຖານ 10 ຄໍລຳພື້ນຖານສຳລັບຕາຕະລາງປະຕິບັດການ (Standard Base Column Contract)'
              : 'Standard 10-Column Base Schema Contract (Operational & Scoped Tables)'}
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            PostgreSQL 16 · Prisma ORM
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
                <th className="py-2 px-4 font-medium w-44">{lang === 'lo' ? 'ຊື່ຄໍລຳ' : 'Column'}</th>
                <th className="py-2 px-4 font-medium w-44">{lang === 'lo' ? 'ຊະນິດຂໍ້ມູນ SQL' : 'SQL Type'}</th>
                <th className="py-2 px-4 font-medium w-60">{lang === 'lo' ? 'ຂໍ້ກຳນົດ / ຄ່າເລີ່ມຕົ້ນ' : 'Constraint / Default'}</th>
                <th className="py-2 px-4 font-medium">{lang === 'lo' ? 'ຈຸດປະສົງ' : 'Purpose'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {STANDARD_BASE_COLUMNS.map((col) => (
                <tr key={col.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2 px-4 font-mono font-semibold text-[#123B78] dark:text-blue-400 whitespace-nowrap">
                    {col.name}
                  </td>
                  <td className="py-2 px-4 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {col.sqlType}
                  </td>
                  <td className="py-2 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {col.constraint}
                  </td>
                  <td className="py-2 px-4 text-slate-600 dark:text-slate-300">
                    {lang === 'lo' ? col.purposeLo : col.purposeEn}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ບໍ່ພົບຕາຕະລາງທີ່ກົງກັບຄຳຄົ້ນຫາ' : 'No database tables match your filter'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedBatch('ALL');
            }}
            className="mt-3 px-4 py-2 text-xs font-medium rounded-lg bg-[#123B78] text-white hover:bg-[#0e2f60]"
          >
            {lang === 'lo' ? 'ລ້າງຕົວກອງ' : 'Reset filters'}
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 w-52">{lang === 'lo' ? 'ໂດເມນ / Migration' : 'Domain / Migration'}</th>
                  <th className="py-3 px-4">{lang === 'lo' ? 'ຕາຕະລາງຖານຂໍ້ມູນ (Normalized Tables)' : 'Normalized Tables'}</th>
                  <th className="py-3 px-4 w-72">{lang === 'lo' ? 'ກົດເກນຄວາມຖືກຕ້ອງຫຼັກ' : 'Key Integrity Constraints'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {filtered.map((domain) => (
                  <tr key={domain.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                        <Database className="w-3.5 h-3.5 text-[#123B78] dark:text-blue-400 shrink-0" />
                        <span>
                          {domain.number}. {lang === 'lo' ? domain.nameLo : domain.nameEn}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                        {domain.migrationBatch}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Phase {domain.targetPhase} · {domain.tables.length} tables
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-slate-800 dark:text-slate-200">
                        {domain.tables.map((t, i) => (
                          <span key={t}>
                            {t}
                            {i < domain.tables.length - 1 ? <span className="text-slate-300 dark:text-slate-600 ml-3">/</span> : null}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-4 px-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {domain.keyConstraints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
