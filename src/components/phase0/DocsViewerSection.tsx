import { useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { PHASE0_DOCS } from '../../phase0/docsRegistry';

interface DocsViewerSectionProps {
  lang: Language;
  selectedDocId: string;
  onSelectDoc: (id: string) => void;
}

export function DocsViewerSection({ lang, selectedDocId, onSelectDoc }: DocsViewerSectionProps) {
  const [copied, setCopied] = useState(false);

  const activeDoc = PHASE0_DOCS.find((d) => d.id === selectedDocId) ?? PHASE0_DOCS[0];

  const handleCopyDoc = async () => {
    try {
      await navigator.clipboard.writeText(activeDoc.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Document Index */}
      <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <h1 className="text-sm font-semibold text-slate-900 dark:text-white px-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          {lang === 'lo' ? 'ເອກະສານໄລຍະ 0 ທັງ 9 ສະບັບ (docs/*.md)' : '9 Maintained Phase 0 Docs (docs/*.md)'}
        </h1>
        <nav aria-label="Phase 0 documents" className="mt-2 space-y-1">
          {PHASE0_DOCS.map((doc) => {
            const active = doc.id === activeDoc.id;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSelectDoc(doc.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-start gap-2.5 ${
                  active
                    ? 'bg-[#123B78] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FileText className={`w-4 h-4 shrink-0 mt-0.5 ${active ? 'text-blue-200' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">
                    {lang === 'lo' ? doc.titleLo : doc.titleEn}
                  </div>
                  <div className={`text-[11px] font-mono truncate ${active ? 'text-blue-200' : 'text-slate-500 dark:text-slate-400'}`}>
                    {doc.filename}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Live Raw Markdown Content */}
      <article className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{activeDoc.filename}</div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white truncate">
              {lang === 'lo' ? activeDoc.titleLo : activeDoc.titleEn}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleCopyDoc}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? (lang === 'lo' ? 'ສຳເນົາແລ້ວ' : 'Copied') : (lang === 'lo' ? 'ສຳເນົາ Markdown' : 'Copy Markdown')}</span>
          </button>
        </div>

        <div className="p-6 overflow-x-auto">
          <pre className="text-xs sm:text-[13px] font-mono leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
            {activeDoc.content}
          </pre>
        </div>
      </article>
    </div>
  );
}
