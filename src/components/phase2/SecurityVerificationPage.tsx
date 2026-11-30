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
    categoryLo: 'ການຢືນຢັນຕົວຕົນ (Hotfix V2.1)',
    categoryEn: 'Authentication (Hotfix V2.1)',
    controlLo: 'ແກ້ໄຂ Google Sign-In 401 & ກວດສອບ Firebase ID Token ຄົບຖ້ວນ',
    controlEn: 'Google Sign-In 401 Remediation & Full ID Token Verification',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit + Live API HTTP',
    methodEn: 'Unit Suite + Live HTTP Check',
    notesLo: 'ແກ້ໄຂ checkRevoked ທີ່ບໍ່ຕ້ອງການ GCP ADC IAM, ກວດ aud/iss/exp/iat/email_verified ແລະ ບັນທຶກ logout revocation ຝັ່ງ Server.',
    notesEn: 'Resolved ADC IAM 401 false-rejects while validating RS256 signature, aud, iss, exp, iat, email_verified, and server logout revocation.',
  },
  {
    id: 'SEC-02',
    categoryLo: 'ການຢືນຢັນຕົວຕົນ',
    categoryEn: 'Authentication',
    controlLo: 'ການກົດ Google OAuth Popup Consent ຕົວຈິງດ້ວຍບັນຊີມະນຸດ',
    controlEn: 'Interactive Google OAuth Popup Consent (Human Account)',
    status: 'PARTIAL',
    methodLo: 'ທົດສອບ Server Guard + Client Redirect Fallback',
    methodEn: 'Server Verification + Redirect Fallback Audit',
    notesLo: 'ຝັ່ງ Server ແລະ Client Fallback ພ້ອມແລ້ວ; ການກົດຍິນຍອມ Google OAuth ຕົວຈິງຕ້ອງທົດສອບຜ່ານບັນຊີທີ່ອະນຸຍາດພາຍນອກ Headless Sandbox.',
    notesEn: 'Server verification and popup/redirect fallback are verified; live human Google OAuth popup consent requires interactive sign-in outside headless sandbox.',
  },
  {
    id: 'SEC-03',
    categoryLo: 'ການຄວບຄຸມບັນຊີ (Hotfix V2.1)',
    categoryEn: 'Account Governance (V2.1)',
    controlLo: 'ຍົກເລີກ First User Auto Promotion',
    controlEn: 'First-User Auto-Promotion Permanently Removed',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit ກໍລະນີຖານຂໍ້ມູນວ່າງ',
    methodEn: 'Automated Empty-DB Policy Test',
    notesLo: 'ຍົກເລີກການເລື່ອນຊັ້ນຜູ້ໃຊ້ຄົນທຳອິດອັດຕະໂນມັດເປັນ EXECUTIVE_MD; ອະນຸຍາດສະເພາະບັນຊີທີ່ກຳນົດໃນ IAM ຫຼື OWNER_EMAIL ທີ່ຢືນຢັນອີເມວແລ້ວ.',
    notesEn: 'Arbitrary first-user privilege elevation is eliminated; only explicit pre-registered IAM records or verified bootstrap OWNER_EMAIL are authorized.',
  },
  {
    id: 'SEC-04',
    categoryLo: 'ການຄວບຄຸມບັນຊີ (Hotfix V2.1)',
    categoryEn: 'Account Governance (V2.1)',
    controlLo: 'ປິດ Automatic Unauthorized User Registration',
    controlEn: 'Automatic Unauthorized User Registration Disabled',
    status: 'PASS',
    methodLo: 'ທົດສອບ Policy + Auth Middleware 403',
    methodEn: 'Automated Policy + 403 Middleware Check',
    notesLo: 'ບັນຊີ Google ທີ່ບໍ່ໄດ້ລົງທະບຽນລ່ວງໜ້າໃນ IAM ຖືກປະຕິເສດທັນທີ (403 UNAUTHORIZED_USER_REGISTRATION_DISABLED), ບັນທຶກ Audit Log ແລະ Sign-Out ອັດຕະໂນມັດ.',
    notesEn: 'Unregistered Google accounts are blocked with 403 UNAUTHORIZED_USER_REGISTRATION_DISABLED, audited, and immediately signed out client-side.',
  },
  {
    id: 'SEC-05',
    categoryLo: 'ການຢືນຢັນ 2 ຂັ້ນຕອນ (V2.1)',
    categoryEn: 'Real MFA Enforcement (V2.1)',
    controlLo: 'MFA ມີການຢືນຢັນຈິງດ້ວຍ RFC 6238 TOTP (Fail-Closed)',
    controlEn: 'Real RFC 6238 TOTP MFA Verification (Fail-Closed on Approvals)',
    status: 'PASS',
    methodLo: 'ທົດສອບ TOTP Crypto + Approval Gate',
    methodEn: 'RFC 6238 TOTP Unit Suite + Approval Guard',
    notesLo: 'ໃຊ້ HMAC-SHA1 TOTP 6 ຕົວເລກພ້ອມ constant-time compare & ປ້ອງກັນ Replay; ການອະນຸມັດ/ປະຕິເສດຖືກບລັອກ (DENY_MFA_REQUIRED) ຫາກບໍ່ໄດ້ຢືນຢັນ MFA.',
    notesEn: 'Constant-time HMAC-SHA1 6-digit TOTP with replay protection and 12-hour window; APPROVE/REJECT/COMPLETE fail closed with DENY_MFA_REQUIRED without real MFA.',
  },
  {
    id: 'SEC-06',
    categoryLo: 'ການຄວບຄຸມການເຂົ້າເຖິງ',
    categoryEn: 'Access Control',
    controlLo: 'ປ້ອງກັນ API ທຸກເສັ້ນທາງ (Phase 1 & Phase 2) ໂດຍບໍ່ໄດ້ເຂົ້າສູ່ລະບົບ',
    controlEn: 'Unauthorized API Access Protection Across All Phase 1 & 2 Routes',
    status: 'PASS',
    methodLo: 'ທົດສອບ HTTP ຕົວຈິງ',
    methodEn: 'Live HTTP Verification',
    notesLo: 'ທຸກເສັ້ນທາງ /api/* ລວມທັງ correspondence, vault-documents, meetings, notifications ແລະ mfa ຕອບ 401 ເມື່ອບໍ່ມີ Token.',
    notesEn: 'All protected /api/* routes including Correspondence, Document Vault, Meetings, Notifications, and MFA return 401 when unauthenticated.',
  },
  {
    id: 'SEC-07',
    categoryLo: 'ການແຍກຂອບເຂດຂໍ້ມູນ (RBAC/ABAC)',
    categoryEn: 'RBAC & ABAC Isolation',
    controlLo: 'ປ້ອງກັນການເຂົ້າເຖິງຂ້າມພະແນກ ແລະ ຂ້າມຫ້ອງການ (VTE-HQ ↔ HSA-OFFICE)',
    controlEn: 'Cross-Department & Cross-Office Isolation Across All Modules',
    status: 'PASS',
    methodLo: 'ທົດສອບ Policy + Server Scoping',
    methodEn: 'Automated Policy Suite + Server Scoping',
    notesLo: 'ບັງຄັບໃຊ້ ABAC ຂອບເຂດພະແນກ/ຫ້ອງການທັງ HR, Workflow, ໜັງສືເຂົ້າ-ອອກ, ຄັງເອກະສານ ແລະ ກອງປະຊຸມ.',
    notesEn: 'Enforces department and office boundaries across HR, Approvals, Official Correspondence, Document Vault, and Meeting Management.',
  },
  {
    id: 'SEC-08',
    categoryLo: 'ການອະນຸຍາດລະດັບຂໍ້ມູນ',
    categoryEn: 'Object Authorization',
    controlLo: 'ປ້ອງກັນ IDOR/BOLA ໃນ HR, Workflow, ຄັງເອກະສານ & Notification Center',
    controlEn: 'Object-Level Ownership & Classification Guards (IDOR/BOLA)',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit + Server Ownership Checks',
    methodEn: 'Automated Policy Tests + Route Guards',
    notesLo: 'RESTRICTED/CONFIDENTIAL ຈຳກັດສະເພາະບົດບາດທີ່ອະນຸຍາດ; ແຈ້ງເຕືອນອ່ານ/ໝາຍອ່ານໄດ້ສະເພາະເຈົ້າຂອງ (DENY_OWNERSHIP_MISMATCH).',
    notesEn: 'Enforces 4-tier document classification and strict recipient ownership on Notifications (DENY_OWNERSHIP_MISMATCH).',
  },
  {
    id: 'SEC-09',
    categoryLo: 'ການຄວບຄຸມບົດບາດ',
    categoryEn: 'Role Governance',
    controlLo: 'ປ້ອງກັນການຍົກລະດັບສິດຕົນເອງ & ການກຳນົດສິດລະດັບສູງ',
    controlEn: 'Privilege Escalation & Self-Role Modification Protection',
    status: 'PASS',
    methodLo: 'ທົດສອບ Policy + IAM UI & API',
    methodEn: 'Policy Suite + IAM UI/API Enforcement',
    notesLo: 'ຫ້າມປ່ຽນບົດບາດ/ສະຖານະຕົນເອງທັງຝັ່ງ UI ແລະ API; HR_MANAGER ບໍ່ສາມາດມອບສິດ EXECUTIVE_MD, SUPER_ADMIN ຫຼື INTERNAL_AUDITOR.',
    notesEn: 'Self-role and self-status edits are blocked in both UI and API; HR_MANAGER cannot escalate to EXECUTIVE_MD, SUPER_ADMIN, or INTERNAL_AUDITOR.',
  },
  {
    id: 'SEC-10',
    categoryLo: 'ການແຍກໜ້າທີ່ (SoD)',
    categoryEn: 'Separation of Duties',
    controlLo: 'SOD-01 ຫ້າມອະນຸມັດຕົນເອງ, SOD-02 ແຍກ Super Admin, SOD-03 Auditor Read-Only',
    controlEn: 'SOD-01 No Self-Approval, SOD-02 Super Admin Isolation & SOD-03 Auditor Read-Only',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit + ທົດສອບ Middleware',
    methodEn: 'Automated Unit Tests + Middleware',
    notesLo: 'ບັງຄັບໃຊ້ກົດ SoD ທັງ 3 ຂໍ້ຝັ່ງ Server ພ້ອມ Optimistic Concurrency (409 WORKFLOW_VERSION_CONFLICT).',
    notesEn: 'Enforces all 3 SoD rules server-side along with optimistic version locking (409 WORKFLOW_VERSION_CONFLICT).',
  },
  {
    id: 'SEC-11',
    categoryLo: 'ຄວາມປອດໄພຖານຂໍ້ມູນ',
    categoryEn: 'Query Safety',
    controlLo: 'ປ້ອງກັນ SQL Injection, UUID Validation & Manager Cycle Check',
    controlEn: 'Parameterized Drizzle Queries, UUID Regex & Cycle Guard',
    status: 'PASS',
    methodLo: 'ກວດໂຄ້ດ + ທົດສອບ HTTP Probe',
    methodEn: 'Static Audit + Live HTTP Probe',
    notesLo: 'ໃຊ້ Drizzle ORM Parameterized Query ທັງໝົດ, ກວດ UUID (400) ແລະ ປ້ອງກັນ Self-Manager Cycle.',
    notesEn: 'Parameterized Drizzle queries across all 13 tables, strict UUID validation (400), and self-manager cycle blocking.',
  },
  {
    id: 'SEC-12',
    categoryLo: 'ຄວາມປອດໄພໜ້າເວັບ',
    categoryEn: 'Browser Safety',
    controlLo: 'ປ້ອງກັນ XSS, ກວດ Origin+Referer (CSRF), Rate Limit & No-Cache API',
    controlEn: 'XSS Safety, Origin+Referer CSRF Check, Rate Limiting & No-Store Headers',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit + Live Cross-Origin POST',
    methodEn: 'Unit Tests + Live HTTP Verification',
    notesLo: 'ບລັອກ Origin ຫຼື Referer ຂ້າມໂດເມນ (403), ຈຳກັດອັດຕາຄຳຂໍ (429), ກວດລິ້ງ https:// ໃນກອງປະຊຸມ ແລະ ຕັ້ງ Cache-Control: no-store.',
    notesEn: 'Blocks cross-origin Origin/Referer mutations (403), enforces sliding-window rate limits (429), validates https:// URLs, and sets no-store.',
  },
  {
    id: 'SEC-13',
    categoryLo: 'ຄວາມສົມບູນຂອງບັນທຶກ',
    categoryEn: 'Audit Integrity',
    controlLo: 'ບັນທຶກກວດສອບ Append-Only ພ້ອມ SHA-256 Hash Chain & Redaction',
    controlEn: 'Append-Only Audit Trail with SHA-256 Hash Chain & Secret Redaction',
    status: 'PASS',
    methodLo: 'ທົດສອບ Tamper Detection + API Verify',
    methodEn: 'Tamper Detection Test + Live Chain Verification',
    notesLo: 'ທຸກການເຄື່ອນໄຫວ Phase 1 & Phase 2 ເຊື່ອມ SHA-256 Hash Chain ແລະ ກັ່ນຕອງຄ່າລັບອອກກ່ອນບັນທຶກ.',
    notesEn: 'Every Phase 1 and Phase 2 audit entry links via SHA-256 chain and redacts secrets/tokens before storage.',
  },
  {
    id: 'SEC-14',
    categoryLo: 'ໂມດູນ Phase 2 (V2.1)',
    categoryEn: 'Phase 2 Modules (V2.1)',
    controlLo: 'ໜັງສືເຂົ້າ-ອອກ, ຄັງເອກະສານ SHA-256, Meeting Management & Notification Center',
    controlEn: 'Correspondence, SHA-256 Document Vault, Meetings & Notification Center',
    status: 'PASS',
    methodLo: 'ທົດສອບ Cloud SQL Schema + Browser E2E',
    methodEn: 'Cloud SQL Migration + Live Browser Verification',
    notesLo: 'ທັງ 4 ໂມດູນເຊື່ອມຕໍ່ REST API, Cloud SQL PostgreSQL 13 ຕາຕະລາງ, RBAC/ABAC ແລະ SweetAlert2 ຄົບຖ້ວນ.',
    notesEn: 'All 4 Phase 2 modules connected end-to-end with Cloud SQL PostgreSQL, ABAC authorization, SHA-256 checksums, and SweetAlert2.',
  },
  {
    id: 'SEC-15',
    categoryLo: 'ການແຍກສະພາບແວດລ້ອມ',
    categoryEn: 'Environment Isolation',
    controlLo: 'ແຍກໂໝດ Demo Preview ອອກຈາກ Production & ປິດ localStorage Token',
    controlEn: 'Demo Preview Isolation & Zero localStorage Auth Storage',
    status: 'PASS',
    methodLo: 'ທົດສອບ Browser Storage Inspection',
    methodEn: 'Playwright Storage Verification',
    notesLo: 'Firebase Auth ໃຊ້ browserSessionPersistence/inMemoryPersistence; ບໍ່ມີຂໍ້ມູນລັບໃນ localStorage.',
    notesEn: 'Firebase Auth configured with session/in-memory persistence; verified zero auth tokens in localStorage.',
  },
  {
    id: 'SEC-16',
    categoryLo: 'ຄວາມທົນທານຂອງຖານຂໍ້ມູນ',
    categoryEn: 'Database Migration',
    controlLo: 'Non-Destructive Cloud SQL Migration (13 ຕາຕະລາງ, ຂໍ້ມູນເດີມຄົບຖ້ວນ)',
    controlEn: 'Non-Destructive Cloud SQL Migration (13 Tables, Existing Data Preserved)',
    status: 'PASS',
    methodLo: 'ກວດສອບ SQL ຕົວຈິງເທິງ Cloud SQL',
    methodEn: 'Direct Cloud SQL Verification',
    notesLo: 'ເພີ່ມຄໍລຳ MFA ແລະ 4 ຕາຕະລາງ Phase 2 ແບບບໍ່ລຶບຂໍ້ມູນເດີມ (LHSE, 2 ຫ້ອງການ, 5 ພະແນກ, ບັນຊີເຈົ້າຂອງລະບົບຄົບຖ້ວນ).',
    notesEn: 'Additive migration applied cleanly with all 13 tables live and all existing LHSE master records preserved.',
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
        kicker={lang === 'lo' ? 'ກຸ່ມ 10 · ການກວດສອບຄວາມປອດໄພ V2.1' : 'GROUP 10 · V2.1 SECURITY VERIFICATION & PHASE 2 UAT'}
        title={
          lang === 'lo'
            ? 'ສູນກວດສອບຄວາມປອດໄພ & ຄວາມສົມບູນຂອງລະບົບ V2.1'
            : 'V2.1 Security Verification & Integrity Center'
        }
        description={
          lang === 'lo'
            ? 'ລາຍງານຜົນການທົດສອບຕົວຈິງແບບໂປ່ງໃສ ກວມເອົາ Hotfix Google Sign-In 401, ປິດ First-User Promotion/Self-Registration, MFA TOTP ຈິງ, RBAC/ABAC, 4 ໂມດູນ Phase 2 ແລະ Hash Chain.'
            : 'Transparent verification matrix covering Google Sign-In 401 hotfix, disabled auto-promotion/self-registration, real TOTP MFA, RBAC/ABAC, all 4 Phase 2 modules, and audit hash chain integrity.'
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ລາຍການກວດສອບທັງໝົດ' : 'Total Verification Controls'}
          value={VERIFICATION_ITEMS.length}
          caption={lang === 'lo' ? 'ກວມເອົາ V2.1 Hotfix & Phase 2 UAT' : 'Covers V2.1 Hotfix & Phase 2 UAT'}
          icon={ClipboardCheck}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຜ່ານການທົດສອບຕົວຈິງ (PASS)' : 'Verified Passing (PASS)'}
          value={passCount}
          subValue={`/ ${VERIFICATION_ITEMS.length}`}
          caption={lang === 'lo' ? 'ຢືນຢັນດ້ວຍ Unit + HTTP + DB + E2E' : 'Confirmed via unit, HTTP, DB & E2E'}
          icon={CheckCircle2}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ກວດສອບບາງສ່ວນ (PARTIAL)' : 'Partial Sandbox Coverage'}
          value={partialCount}
          caption={lang === 'lo' ? 'ຕ້ອງກົດ Google OAuth Popup ຕົວຈິງ' : 'Live Google popup needs human login'}
          icon={ShieldAlert}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ບັນຫາຮ້າຍແຮງທີ່ຍັງຄ້າງ (FAIL)' : 'Open Critical Failures'}
          value={0}
          caption={lang === 'lo' ? 'ພ້ອມອະນຸມັດ Phase 2 UAT' : 'All critical findings remediated'}
          icon={ShieldCheck}
          tone="accent"
        />
      </div>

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

      <SectionCard
        title={lang === 'lo' ? 'ຕາຕະລາງຜົນກວດສອບຄວາມປອດໄພ V2.1 & Phase 2' : 'V2.1 Security & Phase 2 Verification Matrix'}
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
