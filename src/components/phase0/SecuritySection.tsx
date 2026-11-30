import { Shield, Cpu, HardDrive, Bot } from 'lucide-react';
import { Language, SECURITY_CONTROLS, LHSE_ORGANIZATION, MONOREPO_BLUEPRINT } from '../../phase0/blueprintData';

interface SecuritySectionProps {
  lang: Language;
}

const ADAPTER_ROWS = [
  {
    capability: 'PostgreSQL + Prisma',
    prod: 'Cloud SQL PostgreSQL 16 (versioned Prisma migrations)',
    preview: 'Cloud SQL PostgreSQL (provisioned in Phase 1)',
    disclosure: 'Real DB health status surfaced',
  },
  {
    capability: 'Private Object Storage',
    prod: 'Private S3 / GCS Bucket + ClamAV Quarantine + <=60s Signed URLs',
    preview: 'Typed LocalEncryptedDevAdapter',
    disclosure: 'Explicitly labeled DEV_LOCAL_ADAPTER',
  },
  {
    capability: 'Background Jobs',
    prod: 'Redis + BullMQ Worker Queues',
    preview: 'PostgreSQL Transactional Outbox Adapter',
    disclosure: 'Explicitly labeled OUTBOX_FALLBACK',
  },
  {
    capability: 'ZKTeco K50 (LHSE-FSCAN.008)',
    prod: 'Separate Local Attendance Agent on VTE-HQ & HSA-OFFICE LANs',
    preview: 'Signed Agent Webhook Ingress + USB/Excel Import Adapter',
    disclosure: 'Devices default OFFLINE until verified sync',
  },
  {
    capability: 'Gemini AI Assistant',
    prod: 'Server-side @google/genai via /api/ai/* with RBAC & DLP',
    preview: 'Server-side @google/genai when GEMINI_API_KEY configured',
    disclosure: 'Shows NOT_CONFIGURED if key absent',
  },
];

export function SecuritySection({ lang }: SecuritySectionProps) {
  return (
    <div className="space-y-6">
      {/* Honest Readiness Notice */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-start gap-3">
          <Shield className="w-5 h-5 text-[#123B78] dark:text-blue-400 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? 'ສະຖາປັດຕະຍະກຳຄວາມປອດໄພ (OWASP ASVS Level 2 / Level 3) ແລະ ໂຄງສ້າງພື້ນຖານ'
                : 'Enterprise Security Architecture (OWASP ASVS L2/L3) & Infrastructure Adapters'}
            </h1>
            <p className="text-sm text-amber-800 dark:text-amber-400 mt-1.5 font-medium">
              {lang === 'lo'
                ? 'ໝາຍເຫດຄວາມໂປ່ງໃສ: ໄລຍະ 0 ແມ່ນການອອກແບບສະຖາປັດຕະຍະກຳເທົ່ານັ້ນ — ລະບົບຍັງບໍ່ທັນໄດ້ຮັບການຢັ້ງຢືນຄວາມປອດໄພ ຫຼື ພ້ອມໃຊ້ງານ Production ຈົນກວ່າຈະສ້າງ ແລະ ທົດສອບຄົບໃນໄລຍະ 1–8.'
                : 'Honesty Statement: Phase 0 defines security architecture only — the system is NOT certified or production-ready until controls are implemented and verified across Phases 1–8.'}
            </p>
          </div>
        </div>
      </section>

      {/* OWASP ASVS Control Matrix */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-6 pb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ມາດຕະການຄວາມປອດໄພຫຼັກ (Super Security Profile)' : 'Super Security Profile Controls'}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium w-24">ID / ASVS</th>
                <th className="py-2.5 px-4 font-medium w-52">{lang === 'lo' ? 'ຂົງເຂດ' : 'Domain'}</th>
                <th className="py-2.5 px-4 font-medium">{lang === 'lo' ? 'ມາດຕະການບັງຄັບໃຊ້' : 'Mandatory Control'}</th>
                <th className="py-2.5 px-4 font-medium w-60">{lang === 'lo' ? 'ວິທີກວດສອບ' : 'Verification Strategy'}</th>
                <th className="py-2.5 px-4 font-medium w-24">{lang === 'lo' ? 'ໄລຍະ' : 'Phase'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {SECURITY_CONTROLS.map((ctrl) => (
                <tr key={ctrl.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                  <td className="py-3 px-4 font-mono whitespace-nowrap">
                    <span className="font-semibold text-slate-900 dark:text-white">{ctrl.id}</span>
                    <span className="text-slate-400 mx-1">·</span>
                    <span className={ctrl.asvsLevel === 'L3' ? 'font-semibold text-[#123B78] dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'}>
                      {ctrl.asvsLevel}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                    {lang === 'lo' ? ctrl.domain.lo : ctrl.domain.en}
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {lang === 'lo' ? ctrl.control.lo : ctrl.control.en}
                  </td>
                  <td className="py-3 px-4 text-slate-500 dark:text-slate-400 leading-relaxed">
                    {lang === 'lo' ? ctrl.verification.lo : ctrl.verification.en}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {ctrl.targetPhase}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Specialized Boundaries: ZKTeco K50 & Gemini AI */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-3">
            <Cpu className="w-4 h-4 text-[#123B78] dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {lang === 'lo'
                ? `ສະຖາປັດຕະຍະກຳ ZKTeco K50 (${LHSE_ORGANIZATION.zktecoExampleAssetId})`
                : `ZKTeco K50 Integration Boundary (${LHSE_ORGANIZATION.zktecoExampleAssetId})`}
            </h2>
          </div>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li>• {lang === 'lo' ? 'ໃຊ້ Local Attendance Agent ແຍກຕ່າງຫາກໃນເຄືອຂ່າຍ LAN ວຽງຈັນ ແລະ ຫົງສາ' : 'Separate Local Attendance Agent running on VTE-HQ & HSA-OFFICE LANs'}</li>
            <li>• {lang === 'lo' ? 'ຮອງຮັບ 3 Adapter: LAN Pull, ADMS Push (ເມື່ອຢືນຢັນ Firmware ແລ້ວ) ແລະ ນຳເຂົ້າ USB/Excel' : '3-adapter interface: LAN Pull, verified-firmware ADMS Push & USB/Excel import'}</li>
            <li>• {lang === 'lo' ? 'ຫ້າມເຊື່ອມຕໍ່ຈາກ Browser ໂດຍກົງ ແລະ ຫ້າມເປີດ Port ອຸປະກອນສູ່ອິນເຕີເນັດ' : 'Zero direct browser-to-device connections and zero exposed public device ports'}</li>
            <li>• {lang === 'lo' ? 'ຫ້າມອັບໂຫຼດແມ່ແບບລາຍນິ້ວມື (Biometric Templates) ຂຶ້ນ Cloud ຫຼື Gemini AI' : 'Strictly prohibits uploading fingerprint templates to central DB or Gemini AI'}</li>
            <li>• {lang === 'lo' ? 'ລະຫັດພະນັກງານທີ່ບໍ່ຮູ້ຈັກຈະເຂົ້າ Reconciliation Queue; ບໍ່ສະແດງ Online ຫາກຍັງບໍ່ຢືນຢັນ' : 'Unmapped employee IDs enter reconciliation queue; never shown Online without verified sync'}</li>
          </ul>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-3">
            <Bot className="w-4 h-4 text-[#123B78] dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {lang === 'lo' ? 'ຂອບເຂດຄວາມປອດໄພ Gemini AI Assistant' : 'Gemini AI Assistant Security & DLP Boundary'}
            </h2>
          </div>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li>• {lang === 'lo' ? 'ເອີ້ນໃຊ້ Gemini API ຜ່ານ Server-side Backend ເທົ່ານັ້ນ (ບໍ່ເປີດເຜີຍ API Key)' : 'Server-side Gemini API proxy only (zero client-exposed keys)'}</li>
            <li>• {lang === 'lo' ? 'ກວດສອບສິດ RBAC/ABAC ຂອງຜູ້ໃຊ້ກ່ອນດຶງຂໍ້ມູນມາສະຫຼຸບ ຫຼື ແປພາສາ' : 'Enforces requesting user RBAC/ABAC permissions strictly before context retrieval'}</li>
            <li>• {lang === 'lo' ? 'ຖືວ່າເອກະສານຜູ້ໃຊ້ເປັນ Untrusted Content ເພື່ອປ້ອງກັນ Prompt Injection' : 'Isolates user documents as untrusted data blocks to mitigate prompt injection'}</li>
            <li>• {lang === 'lo' ? 'ຫ້າມສົ່ງຂໍ້ມູນເງິນເດືອນ, ລາຍນິ້ວມື, ເອກະສານລັບ ຫຼື PII ອອກສູ່ AI ພາຍນອກ' : 'Blocks payroll details, biometrics, confidential docs & raw PII from external AI calls'}</li>
            <li>• {lang === 'lo' ? 'AI ຫ້າມອະນຸມັດຄຳຂໍ, ຈ່າຍເງິນ, ປ່ຽນເງິນເດືອນ, ລຶບຂໍ້ມູນ ຫຼື ແກ້ໄຂສິດໂດຍອັດຕະໂນມັດ' : 'Zero autonomous approvals, payments, salary changes, deletions, or permission mutations'}</li>
          </ul>
        </div>
      </section>

      {/* Infrastructure Adapter Matrix */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-6 pb-4 flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#123B78] dark:text-blue-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo'
              ? 'ຕາຕະລາງ Integration Adapters (AI Studio Preview ທຽບກັບ Production)'
              : 'Integration Adapter Strategy (AI Studio Preview vs Production)'}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium w-48">{lang === 'lo' ? 'ຄວາມສາມາດ' : 'Capability'}</th>
                <th className="py-2.5 px-4 font-medium">Production Target</th>
                <th className="py-2.5 px-4 font-medium">AI Studio Preview Adapter</th>
                <th className="py-2.5 px-4 font-medium w-56">{lang === 'lo' ? 'ການເປີດເຜີຍສະຖານະ' : 'Honest Status Policy'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {ADAPTER_ROWS.map((row) => (
                <tr key={row.capability} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{row.capability}</td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{row.prod}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{row.preview}</td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">{row.disclosure}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {/* Monorepo Target Directory Blueprint */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo'
              ? 'ໂຄງສ້າງ Monorepo ເປົ້າໝາຍ (lhse-smart-e-office/)'
              : 'Target Monorepo Directory Blueprint (lhse-smart-e-office/)'}
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            apps/web ({MONOREPO_BLUEPRINT.webFeatures.length}) · apps/api ({MONOREPO_BLUEPRINT.apiModules.length}) · packages ({MONOREPO_BLUEPRINT.packages.length})
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
          <div className="space-y-1.5">
            <div className="font-mono font-semibold text-[#123B78] dark:text-blue-400">apps/web/src/features/</div>
            <p className="font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
              {MONOREPO_BLUEPRINT.webFeatures.join(' · ')}
            </p>
            <div className="pt-2 font-mono font-semibold text-slate-500 dark:text-slate-400">layers</div>
            <p className="font-mono text-slate-600 dark:text-slate-400">
              {MONOREPO_BLUEPRINT.webLayers.join(' · ')}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono font-semibold text-[#123B78] dark:text-blue-400">apps/api/src/modules/</div>
            <p className="font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
              {MONOREPO_BLUEPRINT.apiModules.join(' · ')}
            </p>
            <div className="pt-2 font-mono font-semibold text-slate-500 dark:text-slate-400">layers</div>
            <p className="font-mono text-slate-600 dark:text-slate-400">
              {MONOREPO_BLUEPRINT.apiLayers.join(' · ')}
            </p>
          </div>
          <div className="space-y-2.5">
            <div>
              <div className="font-mono font-semibold text-[#123B78] dark:text-blue-400">packages/</div>
              <p className="font-mono text-slate-700 dark:text-slate-300">{MONOREPO_BLUEPRINT.packages.join(' · ')}</p>
            </div>
            <div>
              <div className="font-mono font-semibold text-[#123B78] dark:text-blue-400">database/</div>
              <p className="font-mono text-slate-700 dark:text-slate-300">{MONOREPO_BLUEPRINT.databaseDirs.join(' · ')}</p>
            </div>
            <div>
              <div className="font-mono font-semibold text-[#123B78] dark:text-blue-400">infrastructure/</div>
              <p className="font-mono text-slate-700 dark:text-slate-300">{MONOREPO_BLUEPRINT.infrastructureDirs.join(' · ')}</p>
            </div>
            <div>
              <div className="font-mono font-semibold text-[#123B78] dark:text-blue-400">tests/</div>
              <p className="font-mono text-slate-700 dark:text-slate-300">{MONOREPO_BLUEPRINT.testDirs.join(' · ')}</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
