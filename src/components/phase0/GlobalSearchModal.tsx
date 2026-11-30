import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Search, X } from 'lucide-react';
import {
  Language,
  MODULE_GROUPS,
  DATABASE_DOMAINS,
  LHSE_DEPARTMENTS,
  LHSE_OFFICES,
} from '../../phase0/blueprintData';
import { ROLE_DEFINITIONS, PERMISSION_CATALOG } from '../../phase0/policyEngine';
import { PHASE0_DOCS } from '../../phase0/docsRegistry';
import { recordRecentSearch, removeRecentSearch } from '../../phase0/recentSearches';

export interface SearchJumpTarget {
  tab: 'overview' | 'modules' | 'schema' | 'policy' | 'workflow' | 'security' | 'docs';
  query?: string;
  docId?: string;
}

interface GlobalSearchModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onSelect: (target: SearchJumpTarget) => void;
}

interface SearchHit {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  target: SearchJumpTarget;
}

export function GlobalSearchModal({ open, lang, onClose, onSelect }: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<SearchHit[]>(() => {
    const items: SearchHit[] = [];

    for (const d of LHSE_DEPARTMENTS) {
      items.push({
        id: `dept-${d.code}`,
        category: lang === 'lo' ? 'ພະແນກ' : 'Department',
        title: `${d.code} — ${lang === 'lo' ? d.nameLo : d.nameEn}`,
        subtitle: lang === 'lo' ? d.primaryFocus.lo : d.primaryFocus.en,
        target: { tab: 'overview' },
      });
    }

    for (const o of LHSE_OFFICES) {
      items.push({
        id: `office-${o.code}`,
        category: lang === 'lo' ? 'ຫ້ອງການ' : 'Office',
        title: `${o.code} — ${lang === 'lo' ? o.nameLo : o.nameEn}`,
        subtitle: lang === 'lo' ? o.role.lo : o.role.en,
        target: { tab: 'overview' },
      });
    }

    for (const g of MODULE_GROUPS) {
      items.push({
        id: g.id,
        category: `Group ${g.number}`,
        title: lang === 'lo' ? `${g.nameLo} (${g.nameEn})` : g.nameEn,
        subtitle: g.submodules.join(', '),
        target: { tab: 'modules', query: g.nameEn },
      });
    }

    for (const db of DATABASE_DOMAINS) {
      items.push({
        id: db.id,
        category: `DB ${db.number}`,
        title: `${lang === 'lo' ? db.nameLo : db.nameEn} (${db.tables.length} tables)`,
        subtitle: db.tables.join(', '),
        target: { tab: 'schema', query: db.tables[0] },
      });
    }

    for (const r of ROLE_DEFINITIONS) {
      items.push({
        id: `role-${r.code}`,
        category: 'RBAC Role',
        title: `${lang === 'lo' ? r.nameLo : r.nameEn} (${r.code})`,
        subtitle: `${r.defaultScope} · ${r.permissions.join(', ')}`,
        target: { tab: 'policy' },
      });
    }

    for (const p of PERMISSION_CATALOG) {
      items.push({
        id: `perm-${p.code}`,
        category: 'Permission',
        title: p.code,
        subtitle: `${p.module} · ${lang === 'lo' ? p.labelLo : p.labelEn}`,
        target: { tab: 'policy' },
      });
    }

    items.push({
      id: 'zkteco-k50',
      category: 'Hardware / Security',
      title: 'ZKTeco K50 — LHSE-FSCAN.008',
      subtitle: 'Local Attendance Agent (LAN Pull / Verified ADMS / USB Excel) — Zero Biometrics Uploaded',
      target: { tab: 'security' },
    });

    for (const doc of PHASE0_DOCS) {
      items.push({
        id: `doc-${doc.id}`,
        category: 'Doc',
        title: doc.filename,
        subtitle: lang === 'lo' ? doc.titleLo : doc.titleEn,
        target: { tab: 'docs', docId: doc.id },
      });
    }

    return items;
  }, [lang]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 10);
    return allItems
      .filter((item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q) || item.category.toLowerCase().includes(q))
      .slice(0, 12);
  }, [allItems, query]);

  const handleSelectHit = (hit: SearchHit) => {
    const term = query.trim();
    if (term) {
      setRecentSearches((prev) => recordRecentSearch(prev, term));
    }
    onSelect(hit.target);
    onClose();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && query.trim()) {
      e.preventDefault();
      setRecentSearches((prev) => recordRecentSearch(prev, query));
      if (results.length > 0) {
        onSelect(results[0].target);
        onClose();
      }
    }
  };

  const handleApplyRecent = (term: string) => {
    setQuery(term);
    setRecentSearches((prev) => recordRecentSearch(prev, term));
    inputRef.current?.focus();
  };

  const handleRemoveRecent = (term: string) => {
    setRecentSearches((prev) => removeRecentSearch(prev, term));
  };

  if (!open) return null;

  const showRecentSection = query.trim() === '' && recentSearches.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'lo' ? 'ຄົ້ນຫາແຜນແມ່ບົດທົ່ວລະບົບ' : 'Global Blueprint Search'}
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-slate-950/60"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={
              lang === 'lo'
                ? 'ຄົ້ນຫາໂມດູນ, ຕາຕະລາງຖານຂໍ້ມູນ, ບົດບາດ, LHSE-FSCAN.008 ຫຼື ເອກະສານ...'
                : 'Search modules, tables, roles, LHSE-FSCAN.008, or docs...'
            }
            className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'lo' ? 'ປິດໜ້າຕ່າງຄົ້ນຫາ' : 'Close search'}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto">
          {showRecentSection && (
            <section
              aria-label={lang === 'lo' ? 'ຄົ້ນຫາຫຼ້າສຸດ' : 'Recent searches'}
              className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30"
            >
              <div className="flex items-center justify-between px-4 py-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium">
                  {lang === 'lo' ? 'ຄົ້ນຫາຫຼ້າສຸດ' : 'Recent searches'}
                </span>
                <button
                  type="button"
                  onClick={() => setRecentSearches([])}
                  className="text-xs font-medium text-[#2563EB] dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  {lang === 'lo' ? 'ລ້າງທັງໝົດ' : 'Clear all'}
                </button>
              </div>
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {recentSearches.map((term) => (
                  <li key={term} className="flex items-center justify-between gap-2 px-4 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors">
                    <button
                      type="button"
                      onClick={() => handleApplyRecent(term)}
                      className="flex-1 min-w-0 py-2.5 flex items-center gap-2.5 text-left text-sm text-slate-800 dark:text-slate-200"
                    >
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{term}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveRecent(term)}
                      aria-label={lang === 'lo' ? `ລຶບຄຳຄົ້ນຫາ "${term}"` : `Remove recent search "${term}"`}
                      className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {results.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {lang === 'lo' ? 'ບໍ່ພົບຂໍ້ມູນທີ່ກົງກັບຄຳຄົ້ນຫາ' : 'No matching blueprint entries found.'}
              </div>
            ) : (
              results.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => handleSelectHit(hit)}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-start justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{hit.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{hit.subtitle}</div>
                  </div>
                  <span className="text-[11px] font-mono text-[#123B78] dark:text-blue-400 whitespace-nowrap shrink-0 pt-0.5">
                    {hit.category}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
