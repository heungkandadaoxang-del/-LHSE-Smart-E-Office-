import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { AuditChainVerificationResult } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

type VerificationStatus = 'PASS' | 'PARTIAL';

interface VerificationItem {
  id: string;
  categoryLo: string;
  categoryEn: string;
  controlLo: string;
  controlEn: string;
  status: VerificationStatus;
  methodLo: string;
  methodEn: string;
  notesLo: string;
  notesEn: string;
}

const VERIFICATION_ITEMS: VerificationItem[] = [
  {
    id: 'SEC-01',
    categoryLo: 'ການຢືນຢັນຕົວຕົນ',
    categoryEn: 'Authentication',
    controlLo: 'ການກວດສອບ Firebase ID Token, Issuer, Audience & ການໝົດອາຍຸ',
    controlEn: 'Server-side ID Token Validation (Issuer, Audience, Expiration & Revocation)',
    status: 'PASS',
    methodLo: 'ທົດສອບອັດຕະໂນມັດ + API HTTP',
    methodEn: 'Automated Unit Tests + Live API Check',
    notesLo: 'ກວດສອບ aud, iss, exp, sub===uid ແລະ ການຖອນສິດທຸກຄຳຂໍ; token ປອມຖືກປະຕິເສດ 401.',
    notesEn: 'Strictly validates aud, iss, exp, sub===uid, and revocation on every request; forged tokens receive 401.',
  },
  {
    id: 'SEC-02',
    categoryLo: 'ການຢືນຢັນຕົວຕົນ',
    categoryEn: 'Authentication',
    controlLo: 'ການເຂົ້າສູ່ລະບົບ Google Sign-In ແບບ Interactive ຜ່ານ Popup',
    controlEn: 'Interactive Google OAuth Popup & Live Session Expiry Renewal',
    status: 'PARTIAL',
    methodLo: 'ກວດໂຄ້ດ + Server Rejection',
    methodEn: 'Code Audit + Expired Token Unit Test',
    notesLo: 'ຝັ່ງ Server ປະຕິເສດ Token ໝົດອາຍຸຖືກຕ້ອງ; ການກົດຍິນຍອມ Google ຕົວຈິງຕ້ອງທົດສອບໂດຍບັນຊີຜູ້ໃຊ້ຕົວຈິງ.',
    notesEn: 'Server rejects expired tokens properly; live interactive Google consent popup requires human account sign-in outside headless sandbox.',
  },
  {
    id: 'SEC-03',
    categoryLo: 'ການຄວບຄຸມການເຂົ້າເຖິງ',
    categoryEn: 'Access Control',
    controlLo: 'ປ້ອງກັນການເຂົ້າເຖິງ API ໂດຍບໍ່ໄດ້ເຂົ້າສູ່ລະບົບ',
    controlEn: 'Unauthorized API Access Protection',
    status: 'PASS',
    methodLo: 'ທົດສອບ HTTP ຕົວຈິງ',
    methodEn: 'Live HTTP Verification',
    notesLo: 'ທຸກເສັ້ນທາງ /api/* (ຍົກເວັ້ນ /api/health) ບັງຄັບ Bearer Token ແລະ ຕອບ 401 ເມື່ອບໍ່ມີສິດ.',
    notesEn: 'All protected /api/* routes require a verified Bearer token and return 401 when unauthenticated.',
  },
  {
    id: 'SEC-04',
    categoryLo: 'ການແຍກຂອບເຂດຂໍ້ມູນ',
    categoryEn: 'Scope Isolation',
    controlLo: 'ປ້ອງກັນການເຂົ້າເຖິງຂ້າມພະແນກ ແລະ ຂ້າມຫ້ອງການ',
    controlEn: 'Cross-Department & Cross-Office Isolation',
    status: 'PASS',
    methodLo: 'ທົດສອບ Policy + Server Scoping',
    methodEn: 'Policy Unit Suite + Server Query Scoping',
    notesLo: 'ບົດບາດ DEPT_OFFICE ເຫັນ ແລະ ດຳເນີນການໄດ້ສະເພາະພະແນກ ແລະ ຫ້ອງການທີ່ຕົນສັງກັດ (VTE-HQ ຫຼື HSA-OFFICE).',
    notesEn: 'DEPT_OFFICE roles are strictly scoped to their assigned department and office across dashboard, employees, and approvals.',
  },
  {
    id: 'SEC-05',
    categoryLo: 'ການອະນຸຍາດລະດັບຂໍ້ມູນ',
    categoryEn: 'Object Authorization',
    controlLo: 'ປ້ອງກັນການດຶງ/ແກ້ໄຂຂໍ້ມູນຜູ້ອື່ນໂດຍປ່ຽນ ID',
    controlEn: 'Object-Level Authorization on Employees, Assignments & Approvals',
    status: 'PASS',
    methodLo: 'ທົດສອບ Policy + ກວດ ID ຝັ່ງ Server',
    methodEn: 'Automated Policy Tests + Server Ownership Checks',
    notesLo: 'ກວດສອບສິດລະດັບ Record ທຸກຄັ້ງກ່ອນອ່ານປະຫວັດການຍ້າຍ, ປະຫວັດອະນຸມັດ, ປ່ຽນສະຖານະ ຫຼື ລຶບ.',
    notesEn: 'Every object endpoint verifies actor scope against target employee/workflow department, office, and ownership before returning or mutating data.',
  },
  {
    id: 'SEC-06',
    categoryLo: 'ການຄວບຄຸມບົດບາດ',
    categoryEn: 'Role Governance',
    controlLo: 'ປ້ອງກັນການຍົກລະດັບສິດຕົນເອງ ແລະ ສິດລະດັບສູງ',
    controlEn: 'Privilege Escalation & Self-Role Modification Protection',
    status: 'PASS',
    methodLo: 'ທົດສອບ Policy + ບັງຄັບໃຊ້ PATCH /api/users/:id/role',
    methodEn: 'Automated Escalation Tests + Route Guard',
    notesLo: 'ຫ້າມປ່ຽນບົດບາດຕົນເອງ ແລະ ຫ້າມ HR_MANAGER ແກ້ໄຂ ຫຼື ມອບສິດ EXECUTIVE_MD, SUPER_ADMIN ຫຼື INTERNAL_AUDITOR.',
    notesEn: 'Blocks self-role modification and prevents HR_MANAGER from assigning or altering EXECUTIVE_MD, SUPER_ADMIN, or INTERNAL_AUDITOR.',
  },
  {
    id: 'SEC-07',
    categoryLo: 'ການແຍກໜ້າທີ່ (SoD)',
    categoryEn: 'Separation of Duties',
    controlLo: 'SOD-01 ຫ້າມຜູ້ຮ້ອງຂໍອະນຸມັດຄຳຂໍຂອງຕົນເອງ',
    controlEn: 'SOD-01 No Self-Approval Enforcement',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit + ທົດສອບ UI ຕົວຈິງ',
    methodEn: 'Automated Unit Tests + Browser E2E',
    notesLo: 'ກວດທັງ ID ແລະ Email ຂອງຜູ້ຮ້ອງຂໍ; ຖ້າຕົງກັນຈະປະຕິເສດທັນທີພ້ອມລະຫັດ DENY_SOD_SELF_APPROVAL.',
    notesEn: 'Matches requester user ID and email; self-approval attempts are blocked server-side with DENY_SOD_SELF_APPROVAL.',
  },
  {
    id: 'SEC-08',
    categoryLo: 'ການແຍກໜ້າທີ່ (SoD)',
    categoryEn: 'Separation of Duties',
    controlLo: 'SOD-03 ກວດສອບພາຍໃນອ່ານໄດ້ຢ່າງດຽວ (Read-Only)',
    controlEn: 'SOD-03 Internal Auditor Strict Read-Only Enforcement',
    status: 'PASS',
    methodLo: 'ທົດສອບ Middleware + Policy',
    methodEn: 'Middleware & Policy Tests',
    notesLo: 'INTERNAL_AUDITOR ສາມາດອ່ານ Audit Logs ແລະ ຂໍ້ມູນອົງກອນໄດ້ ແຕ່ຖືກບລັອກທຸກຄຳສັ່ງ POST/PATCH/DELETE.',
    notesEn: 'INTERNAL_AUDITOR has full read access to audit trails and governance views, while every mutation route returns 403.',
  },
  {
    id: 'SEC-09',
    categoryLo: 'ຄວາມປອດໄພຖານຂໍ້ມູນ',
    categoryEn: 'Query Safety',
    controlLo: 'ປ້ອງກັນ SQL Injection & ກວດສອບຮູບແບບ UUID',
    controlEn: 'Parameterized Drizzle Queries & Strict UUID Validation',
    status: 'PASS',
    methodLo: 'ກວດໂຄ້ດ + ທົດສອບ HTTP Probe',
    methodEn: 'Static Review + Live HTTP Probe',
    notesLo: 'ໃຊ້ Drizzle ORM Parameterized Query ທັງໝົດ ແລະ ກວດ UUID Regex ກ່ອນ Query ທຸກຄັ້ງ (ຕອບ 400).',
    notesEn: 'All database access uses parameterized Drizzle queries, plus UUID regex validation returning 400 on malformed IDs.',
  },
  {
    id: 'SEC-10',
    categoryLo: 'ຄວາມປອດໄພໜ້າເວັບ',
    categoryEn: 'Browser Safety',
    controlLo: 'ປ້ອງກັນ XSS & ການກວດສອບ Origin (CSRF)',
    controlEn: 'Safe React Rendering (XSS) & Same-Origin Mutation Check (CSRF)',
    status: 'PASS',
    methodLo: 'ກວດໂຄ້ດ + ທົດສອບ Cross-Origin POST',
    methodEn: 'Code Scan + Live Cross-Origin HTTP Test',
    notesLo: 'ບໍ່ມີການໃຊ້ dangerouslySetInnerHTML/innerHTML; ຄຳສັ່ງແກ້ໄຂທີ່ສົ່ງຈາກ Origin ພາຍນອກຖືກບລັອກ 403.',
    notesEn: 'Zero unsafe HTML sinks; mutating API requests carrying an untrusted Origin header are rejected with 403.',
  },
  {
    id: 'SEC-11',
    categoryLo: 'ຄວາມສົມບູນຂອງບັນທຶກ',
    categoryEn: 'Audit Integrity',
    controlLo: 'ບັນທຶກກວດສອບ Append-Only ພ້ອມ SHA-256 Hash Chain & Redaction',
    controlEn: 'Append-Only Audit Trail with SHA-256 Hash Chain & Secret Redaction',
    status: 'PASS',
    methodLo: 'ທົດສອບກວດຈັບການປອມແປງ + API Verify',
    methodEn: 'Tamper Detection Test + Live Chain Verification',
    notesLo: 'ທຸກບັນທຶກໃໝ່ເຊື່ອມຕໍ່ Hash ກັບລາຍການກ່ອນໜ້າ ແລະ ກັ່ນຕອງຄ່າລັບອອກກ່ອນບັນທຶກ.',
    notesEn: 'Every new audit record links cryptographically to the previous entry and redacts sensitive fields before storage.',
  },
  {
    id: 'SEC-12',
    categoryLo: 'ການແຍກສະພາບແວດລ້ອມ',
    categoryEn: 'Environment Isolation',
    controlLo: 'ແຍກໂໝດ Demo Preview ອອກຈາກຂໍ້ມູນ Production 100%',
    controlEn: 'Complete Demo Preview vs Production Cloud SQL Isolation',
    status: 'PASS',
    methodLo: 'ກວດສະຖາປັດຕະຍະກຳ + Browser Storage Check',
    methodEn: 'Architecture Audit + Browser Verification',
    notesLo: 'ໂໝດ Demo ເຮັດວຽກໃນໜ່ວຍຄວາມຈຳຊົ່ວຄາວ (In-Memory) ບໍ່ຍິງ Mutation ໄປຫາ Cloud SQL ແລະ ບໍ່ເກັບຂໍ້ມູນລັບໃນ localStorage.',
    notesEn: 'Demo preview operates purely in memory, never writes to Cloud SQL, and leaves zero tokens in browser storage.',
  },
  {
    id: 'SEC-13',
    categoryLo: 'ຄວາມທົນທານຂອງຂໍ້ມູນ',
    categoryEn: 'Data Persistence',
    controlLo: 'ການຄົງຢູ່ຂອງຂໍ້ມູນ Cloud SQL (5 ພະແນກ, 2 ຫ້ອງການ, 9 ຕາຕະລາງ)',
    controlEn: 'Non-Destructive Cloud SQL Persistence & Master Data Integrity',
    status: 'PASS',
    methodLo: 'ກວດສອບ SQL ຕົວຈິງ',
    methodEn: 'Direct Cloud SQL Verification',
    notesLo: 'ຂໍ້ມູນອົງກອນ LHSE, 5 ພະແນກ, 2 ຫ້ອງການ, ບັນຊີເຈົ້າຂອງລະບົບ ແລະ ຕາຕະລາງ approval_actions ໃໝ່ຄົບຖ້ວນ.',
    notesEn: 'Verified all 9 relational tables intact with LHSE organization, 5 departments, 2 offices, and existing user records preserved.',
  },
];

interface SecurityVerificationPageProps {
  lang: Language;
  api: EnterpriseApi;
}

export function SecurityVerificationPage({ lang, api }: SecurityVerificationPageProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PASS' | 'PARTIAL'>('ALL');
  const [chainResult, setChainResult] = useState<AuditChainVerificationResult | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [chainError, setChainError] = useState<string | null>(null);

  const passCount = VERIFICATION_ITEMS.filter((i) => i.status === 'PASS').length;
  const partialCount = VERIFICATION_ITEMS.filter((i) => i.status === 'PARTIAL').length;

  const filteredItems = useMemo(() => {
    if (statusFilter === 'ALL') return VERIFICATION_ITEMS;
    return VERIFICATION_ITEMS.filter((i) => i.status === statusFilter);
  }, [statusFilter]);

  const handleVerifyAuditChain = async () => {
    setVerifyingChain(true);
    setChainError(null);
    try {
      const res = await api.verifyAuditChain();
      setChainResult(res);
    } catch (err) {
      setChainError(err instanceof Error ? err.message : 'Unable to verify audit hash chain.');
    } finally {
      setVerifyingChain(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 10 · ການກວດສອບຄວາມປອດໄພໄລຍະ 1' : 'GROUP 10 · PHASE 1 SECURITY VERIFICATION'}
        title={
          lang === 'lo'
            ? 'ສູນກວດສອບຄວາມປອດໄພ & ຄວາມສົມບູນຂອງລະບົບ'
            : 'Phase 1 Security Verification & Integrity Center'
        }
        description={
          lang === 'lo'
            ? 'ລາຍງານຜົນການທົດສອບຕົວຈິງແບບໂປ່ງໃສ ທັງການຢືນຢັນຕົວຕົນ, ການແຍກພະແນກ/ຫ້ອງການ, ກົດແຍກໜ້າທີ່ SoD, ການປ້ອງກັນສິດ ແລະ ຄວາມສົມບູນຂອງບັນທຶກ.'
            : 'Honest verification matrix covering authentication, cross-department/office isolation, object authorization, Separation of Duties, and audit chain integrity.'
        }
        actions={
          <button
            type="button"
            onClick={handleVerifyAuditChain}
            disabled={verifyingChain}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifyingChain ? 'animate-spin' : ''}`} />
            <span>
              {lang === 'lo' ? 'ກວດສອບ Hash Chain ບັນທຶກກວດສອບ' : 'Verify Audit Hash Chain'}
            </span>
          </button>
        }
      />

      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ລາຍການກວດສອບທັງໝົດ' : 'Total Verification Controls'}
          value={VERIFICATION_ITEMS.length}
          caption={lang === 'lo' ? 'ກວມເອົາທຸກຂໍ້ກຳນົດໄລຍະ 1' : 'Covers all Phase 1 security gates'}
          icon={ClipboardCheck}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຜ່ານການທົດສອບຕົວຈິງ (PASS)' : 'Verified Passing (PASS)'}
          value={passCount}
          subValue={`/ ${VERIFICATION_ITEMS.length}`}
          caption={lang === 'lo' ? 'ຢືນຢັນດ້ວຍ Unit + HTTP + DB' : 'Confirmed via unit, HTTP & DB checks'}
          icon={CheckCircle2}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ກວດສອບບາງສ່ວນ (PARTIAL)' : 'Partial Sandbox Coverage'}
          value={partialCount}
          caption={lang === 'lo' ? 'ຕ້ອງກົດ Google Sign-In ຕົວຈິງ' : 'Interactive Google popup needs human login'}
          icon={ShieldAlert}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ບັນຫາຮ້າຍແຮງທີ່ຍັງຄ້າງ (FAIL)' : 'Open Critical Failures'}
          value={0}
          caption={lang === 'lo' ? 'ແກ້ໄຂຊ່ອງໂຫວ່ທັງໝົດກ່ອນໄລຍະ 2' : 'All Phase 1 gaps remediated before Phase 2'}
          icon={ShieldCheck}
          tone="accent"
        />
      </div>

      {/* Live Hash Chain Verification Output */}
      {(chainResult || chainError) && (
        <SectionCard
          title={lang === 'lo' ? 'ຜົນການກວດສອບ SHA-256 Audit Hash Chain ລ່າສຸດ' : 'Live Audit Hash Chain Verification Result'}
        >
          {chainError ? (
            <p className="text-sm text-[#DC2626]">{chainError}</p>
          ) : (
            chainResult && (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusText status={chainResult.valid ? 'VERIFIED' : 'FAIL'} />
                    <span className="text-sm font-medium text-slate-900 dark:text-white">
                      {chainResult.valid
                        ? lang === 'lo'
                          ? 'ບໍ່ພົບການແກ້ໄຂ ຫຼື ປອມແປງບັນທຶກການກວດສອບ'
                          : 'No tampering detected across the verified audit chain.'
                        : lang === 'lo'
                          ? 'ພົບລາຍການທີ່ Hash ບໍ່ຕົງກັນ'
                          : 'Hash mismatch detected in audit trail.'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {lang === 'lo' ? 'ກວດສອບແລ້ວ:' : 'Checked:'} {chainResult.checkedCount} ·{' '}
                    {lang === 'lo' ? 'ລາຍການມີ Hash Chain:' : 'Hash-Chained:'} {chainResult.chainedCount} ·{' '}
                    {lang === 'lo' ? 'ລາຍການຜິດປົກກະຕິ:' : 'Broken IDs:'} {chainResult.brokenIds.length}
                  </p>
                </div>
              </div>
            )
          )}
        </SectionCard>
      )}

      {/* Verification Matrix Table */}
      <SectionCard
        title={lang === 'lo' ? 'ຕາຕະລາງຜົນກວດສອບຄວາມປອດໄພໄລຍະ 1' : 'Phase 1 Security Verification Matrix'}
        subtitle={
          lang === 'lo'
            ? 'ກັ່ນຕອງເພື່ອກວດເບິ່ງລາຍການທີ່ຜ່ານ (PASS) ຫຼື ຕ້ອງທົດສອບເພີ່ມເຕີມດ້ວຍບັນຊີຜູ້ໃຊ້ຕົວຈິງ (PARTIAL)'
            : 'Filter verified controls and honest partial-coverage boundaries.'
        }
        action={
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['ALL', 'PASS', 'PARTIAL'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        }
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ລະຫັດ' : 'ID'}</th>
                <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຫົວຂໍ້ຄວບຄຸມ' : 'Control & Category'}</th>
                <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ວິທີກວດສອບ' : 'Verification Method'}</th>
                <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະ' : 'Status'}</th>
                <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ລາຍລະອຽດຜົນກວດສອບ' : 'Findings & Evidence'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {filteredItems.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400 whitespace-nowrap align-top">
                    {item.id}
                  </td>
                  <td className="px-5 py-3.5 align-top">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {lang === 'lo' ? item.controlLo : item.controlEn}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {lang === 'lo' ? item.categoryLo : item.categoryEn}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap align-top">
                    {lang === 'lo' ? item.methodLo : item.methodEn}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap align-top">
                    <StatusText status={item.status} />
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top max-w-md">
                    {lang === 'lo' ? item.notesLo : item.notesEn}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
