import { useState } from 'react';
import { Language } from '../../phase0/blueprintData';
import { OverviewSection } from '../phase0/OverviewSection';
import { ModulesSection } from '../phase0/ModulesSection';
import { SchemaSection } from '../phase0/SchemaSection';
import { PolicySection } from '../phase0/PolicySection';
import { WorkflowSection } from '../phase0/WorkflowSection';
import { SecuritySection } from '../phase0/SecuritySection';
import { DocsViewerSection } from '../phase0/DocsViewerSection';

export type Phase0SubTab = 'overview' | 'modules' | 'schema' | 'policy' | 'workflow' | 'security' | 'docs';

interface ArchitectureDocsPageProps {
  lang: Language;
  initialSubTab?: Phase0SubTab;
  initialDocId?: string;
  initialModulesQuery?: string;
  initialSchemaQuery?: string;
}

const SUB_TABS: Array<{ id: Phase0SubTab; lo: string; en: string }> = [
  { id: 'overview', lo: 'ພາບລວມແຜນແມ່ບົດ', en: 'Blueprint Overview' },
  { id: 'modules', lo: '13 ກຸ່ມໂມດູນ (146)', en: '13 Module Groups (146)' },
  { id: 'schema', lo: '15 ໂດເມນຖານຂໍ້ມູນ (122)', en: '15 DB Domains (122)' },
  { id: 'policy', lo: 'ຈຳລອງ RBAC/SoD', en: 'RBAC/SoD Simulator' },
  { id: 'workflow', lo: 'ກວດສອບເວີກໂຟລ', en: 'Workflow Validator' },
  { id: 'security', lo: 'ASVS & ZKTeco K50', en: 'ASVS & ZKTeco K50' },
  { id: 'docs', lo: 'ເອກະສານ 9 ສະບັບ', en: '9 Architecture Docs' },
];

export function ArchitectureDocsPage({
  lang,
  initialSubTab = 'overview',
  initialDocId = 'master-requirements',
  initialModulesQuery = '',
  initialSchemaQuery = '',
}: ArchitectureDocsPageProps) {
  const [subTab, setSubTab] = useState<Phase0SubTab>(initialSubTab);
  const [selectedDocId, setSelectedDocId] = useState(initialDocId);
  const [checkedUatIds, setCheckedUatIds] = useState<string[]>([
    'uat-1',
    'uat-2',
    'uat-3',
    'uat-4',
    'uat-5',
    'uat-6',
    'uat-7',
    'uat-8',
  ]);

  const handleToggleUat = (id: string) => {
    setCheckedUatIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <p className="text-xs font-mono text-[#059669] font-semibold">
              PHASE 0 APPROVED · PHASE 1 ACTIVE
            </p>
            <h1 className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? 'ຄັງສະຖາປັດຕະຍະກຳ & ເອກະສານພາຍໃນ (Architecture & Phase 0 Baseline)'
                : 'Internal Architecture & Approved Phase 0 Documentation'}
            </h1>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'lo'
              ? '13 ກຸ່ມໂມດູນ · 146 ໂມດູນຍ່ອຍ · 15 ໂດເມນ · 122 ຕາຕະລາງ · 9 ເອກະສານ'
              : '13 groups · 146 submodules · 15 DB domains · 122 tables · 9 docs'}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {SUB_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'lo' ? t.lo : t.en}
            </button>
          ))}
        </div>
      </section>

      {subTab === 'overview' && (
        <OverviewSection
          lang={lang}
          checkedUatIds={checkedUatIds}
          onToggleUat={handleToggleUat}
          onOpenDoc={(docId) => {
            setSelectedDocId(docId);
            setSubTab('docs');
          }}
          onNavigateTab={(tab) => setSubTab(tab as Phase0SubTab)}
        />
      )}
      {subTab === 'modules' && <ModulesSection lang={lang} initialQuery={initialModulesQuery} />}
      {subTab === 'schema' && <SchemaSection lang={lang} initialQuery={initialSchemaQuery} />}
      {subTab === 'policy' && <PolicySection lang={lang} />}
      {subTab === 'workflow' && <WorkflowSection lang={lang} />}
      {subTab === 'security' && <SecuritySection lang={lang} />}
      {subTab === 'docs' && (
        <DocsViewerSection lang={lang} selectedDocId={selectedDocId} onSelectDoc={setSelectedDocId} />
      )}
    </div>
  );
}
