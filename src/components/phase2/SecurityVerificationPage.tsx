import { useMemo, useState } from 'react';
import {
  AlertTriangle,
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

type VerificationStatus = 'PASS' | 'PARTIAL' | 'BLOCKED';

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
    categoryLo: 'Firebase Revocation (V2.2)',
    categoryEn: 'Firebase Token Revocation (V2.2)',
    controlLo: 'ບັງຄັບ verifyIdToken(token, true) ແບບ Fail-Closed ໃນ Production (503 AUTH_PROVIDER_UNAVAILABLE)',
    controlEn: 'Fail-Closed verifyIdToken(token, true) in Production (No Downgrade Cache)',
    status: 'PASS',
    methodLo: 'ທົດສອບ Unit + Server Config Audit',
    methodEn: 'Unit Suite + Auth Provider Policy Test',
    notesLo: 'ລຶບ Cache ທີ່ຫຼຸດລະດັບ checkRevoked ອອກຖາວອນ; ໃນ Production ຫາກ ADC/IAM ຂັດຂ້ອງຈະຕອບ 503 ແທນການຍອມຮັບ Token ທີ່ອາດຖືກຖອນສິດ.',
    notesEn: 'Removed permanent checkRevoked downgrade cache; production fails closed with 503 AUTH_PROVIDER_UNAVAILABLE if IAM revocation verification cannot run.',
  },
  {
    id: 'SEC-02',
    categoryLo: 'Human Google OAuth UAT',
    categoryEn: 'Interactive Google OAuth UAT',
    controlLo: 'ການທົດສອບ Logout / Login Google Account ຈິງ ແລະ ການແຍກ Session ຂ້າມ Browser (Owner UAT)',
    controlEn: 'Owner-Operated Google OAuth Login & Cross-Browser Session MFA UAT',
    status: 'PARTIAL',
    methodLo: 'ລໍຖ້າເຈົ້າຂອງລະບົບທົດສອບຕົວຈິງ (PENDING)',
    methodEn: 'Pending Owner Execution Outside Sandbox',
    notesLo: 'Server API, Session Table ແລະ Client Redirect Fallback ຜ່ານການທົດສອບແລ້ວ; ແຕ່ການກົດ Google OAuth ຈິງຕ້ອງໃຫ້ເຈົ້າຂອງລະບົບປະຕິບັດຕາມ Checklist 14 ຂໍ້.',
    notesEn: 'Backend session/MFA guards pass automated verification; interactive human Google OAuth consent and dual-browser login remain PENDING owner execution.',
  },
  {
    id: 'SEC-03',
    categoryLo: 'Persistent Sessions (V2.2)',
    categoryEn: 'Persistent PostgreSQL Sessions (V2.2)',
    controlLo: 'ຕາຕະລາງ user_sessions ຮອງຮັບ Multi-Instance, Logout, Logout-All, Revoke & Rotate',
    controlEn: 'PostgreSQL user_sessions Store (Survives Restarts, Multi-Instance Safe)',
    status: 'PASS',
    methodLo: 'Cloud SQL Migration + Unit Tests',
    methodEn: 'Cloud SQL Table + Automated Policy Suite',
    notesLo: 'ຍົກເລີກການເກັບ Revocation ໃນ RAM; ທຸກ Session ຜູກມັດໃນ Cloud SQL ພ້ອມ X-LHSE-Session-Id ໃນ Memory ເທົ່ານັ້ນ (ບໍ່ໃຊ້ localStorage).',
    notesEn: 'Replaced volatile in-memory revocation map with PostgreSQL user_sessions; session IDs stay strictly in JS memory (never localStorage).',
  },
  {
    id: 'SEC-04',
    categoryLo: 'MFA Cryptography (V2.2)',
    categoryEn: 'MFA AES-256-GCM Encryption & Local QR (V2.2)',
    controlLo: 'ເຂົ້າລະຫັດ MFA Secret ດ້ວຍ AES-256-GCM Envelope + AAD ແລະ ສ້າງ QR Code ພາຍໃນ Browser',
    controlEn: 'AES-256-GCM Envelope Encryption (AAD User-Bound) & 100% Local QR',
    status: 'PASS',
    methodLo: 'Unit Crypto + Cross-User Tamper Test',
    methodEn: 'Envelope Crypto & Tamper Detection Tests',
    notesLo: 'ເກັບ mfa_secret_encrypted ດ້ວຍ Per-Record DEK + User AAD, ບໍ່ເຄີຍເກັບ Plaintext ແລະ ບໍ່ສົ່ງ Secret ໄປ Third-Party QR API.',
    notesEn: 'Secrets use per-record DEK wrapped by MFA_ENCRYPTION_KEY with user-ID AAD; QR codes render locally via qrcode package with zero external calls.',
  },
  {
    id: 'SEC-05',
    categoryLo: 'MFA State Machine & Replay (V2.2)',
    categoryEn: 'Session-Bound MFA, Step-Up, Rate Limit & Replay Guard',
    controlLo: 'ຜູກມັດ MFA ຕາມ Session, ບັງຄັບ Step-Up 15 ນາທີ, ປ້ອງກັນ TOTP Replay & Rate Limit ໃນ DB',
    controlEn: 'Session-Bound MFA Isolation, 15-Min Step-Up, Atomic DB Replay & Rate Limit',
    status: 'PASS',
    methodLo: 'Automated Security Test Suite (17 Scenarios)',
    methodEn: '17-Scenario Automated Security Suite',
    notesLo: 'Session B ບໍ່ສືບທອດ MFA ຈາກ Session A; ປ້ອນຜິດ 5 ຄັ້ງ/5 ນາທີ -> Lockout 60s/300s/900s + ບັນທຶກ security_events + ແຈ້ງເຕືອນ Admin.',
    notesEn: 'MFA verification is stored per user_sessions row; atomic mfa_last_accepted_step blocks replay; persistent security_rate_limits enforces escalating cooldowns.',
  },
  {
    id: 'SEC-06',
    categoryLo: 'No Hardcoded Owner (V2.2)',
    categoryEn: 'Bootstrap Owner Governance & Last-Admin Guard',
    controlLo: 'ລຶບອີເມວສ່ວນຕົວທີ່ Hardcode ອອກຈາກ Source Code -> BOOTSTRAP_OWNER_EMAIL + ກັນ Last-Admin Lockout',
    controlEn: 'Removed Hardcoded Owner Email -> BOOTSTRAP_OWNER_EMAIL & Last-Admin Guard',
    status: 'PASS',
    methodLo: 'Static Source Verification + Unit Tests',
    methodEn: 'Static Code Audit + IAM Policy Tests',
    notesLo: 'ບໍ່ມີອີເມວສ່ວນຕົວໃນ Source Code; ປິດ First-User Auto Promotion & Self-Registration ແລະ ຫ້າມປິດບັນຊີ Executive/Admin ຄົນສຸດທ້າຍ.',
    notesEn: 'Zero hardcoded personal emails in repository; bootstrap owner requires explicit env var; repository blocks deactivating the final active executive/admin.',
  },
  {
    id: 'SEC-07',
    categoryLo: 'Auth Error Classification (V2.2)',
    categoryEn: 'Strict Auth & Infrastructure Error Classification',
    controlLo: 'ແຍກ 401 (Invalid Token) / 403 (Unauthorized) / 429 (Rate Limit) / 503 (DB/Provider) + X-Correlation-Id',
    controlEn: 'Distinct 401 / 403 / 429 / 503 Responses with X-Correlation-Id',
    status: 'PASS',
    methodLo: 'Unit + Live HTTP Probe',
    methodEn: 'Unit Tests + Live HTTP Verification',
    notesLo: 'ຄວາມຂັດຂ້ອງຂອງຖານຂໍ້ມູນ ຫຼື Identity Provider ຕອບ 503 ພ້ອມ Correlation ID ຢ່າງຊັດເຈນ, ບໍ່ປອມເປັນ 401 ຫຼື 403.',
    notesEn: 'Database connectivity or identity provider outages return 503 with X-Correlation-Id rather than misleading 401/403 authentication errors.',
  },
  {
    id: 'SEC-08',
    categoryLo: 'RBAC / ABAC & SoD',
    categoryEn: 'RBAC/ABAC Isolation, SoD & Classification Downgrade Guard',
    controlLo: 'ປ້ອງກັນຂ້າມພະແນກ/ຫ້ອງການ, SOD-01/02/03 ແລະ ຫ້າມຫຼຸດລະດັບຄວາມລັບ RESTRICTED ໂດຍບໍ່ມີສິດ',
    controlEn: 'Cross-Dept/Office Isolation, SoD & Document Classification Downgrade Guard',
    status: 'PASS',
    methodLo: 'Automated Policy Suite',
    methodEn: 'Automated Policy Suite',
    notesLo: 'ບັງຄັບ canChangeDocumentClassification ປ້ອງກັນການຫຼຸດລະດັບ CONFIDENTIAL/RESTRICTED ເປັນ PUBLIC ໂດຍບຸກຄົນທີ່ບໍ່ແມ່ນ Executive/Admin.',
    notesEn: 'Enforces department/office ABAC boundaries, all 3 SoD rules, and prevents unauthorized downgrade of CONFIDENTIAL/RESTRICTED vault classifications.',
  },
  {
    id: 'SEC-09',
    categoryLo: 'Document Vault Binary Pipeline (V2.2)',
    categoryEn: 'Real Binary Upload, Magic-Byte/EICAR Check & Signed Downloads',
    controlLo: 'ອັບໂຫຼດໄຟລ໌ຈິງ, ກວດ Magic Bytes/Spoof/EICAR, ເຂົ້າລະຫັດ AES-256-GCM, ດາວໂຫຼດ Signed Token 60s & Versioning',
    controlEn: 'Multipart Binary Upload, Magic-Byte/EICAR Rejection, Signed Tokens & Versioning',
    status: 'PASS',
    methodLo: 'Unit Binary Inspector + Live HTTP Probe',
    methodEn: 'Binary Inspector Suite + Live Token Tests',
    notesLo: 'ປະຕິເສດ EXE/ELF/HTML/SVG/EICAR/ໄຟລ໌ປອມນາມສະກຸນ; ຄຳນວນ SHA-256 ຈາກ Raw Bytes; ບັນທຶກ vault_document_versions & vault_document_access_logs.',
    notesEn: 'Rejects executables, HTML/SVG scripts, spoofed PDFs, and EICAR signatures; computes raw-byte SHA-256; issues 60s session-bound download tokens.',
  },
  {
    id: 'SEC-10',
    categoryLo: 'Audit & Security Headers (V2.2)',
    categoryEn: 'Advisory-Locked Audit Hash Chain, CSP & Production Headers',
    controlLo: 'pg_advisory_xact_lock ປ້ອງກັນ Race Condition ໃນ Hash Chain + Firebase-Compatible CSP + HSTS + TRUSTED_ORIGINS',
    controlEn: 'Serialized Audit Hash Chain, Firebase-Safe CSP, HSTS & Explicit TRUSTED_ORIGINS',
    status: 'PASS',
    methodLo: 'Unit + Live HTTP Header Inspection',
    methodEn: 'Unit Tests + Live HTTP Header Audit',
    notesLo: 'ຕິດຕັ້ງ CSP, frame-ancestors, Referrer-Policy, Permissions-Policy, X-Content-Type-Options ແລະ HSTS (Prod HTTPS); Redact ຄ່າລັບໃນ Audit Log.',
    notesEn: 'Serializes SHA-256 audit hash-chain appends via pg_advisory_xact_lock; sets Firebase-compatible CSP, HSTS on HTTPS prod, and strict TRUSTED_ORIGINS CSRF checks.',
  },
  {
    id: 'INFRA-01',
    categoryLo: 'GCP Cloud Storage (Infrastructure)',
    categoryEn: 'Private Google Cloud Storage Bucket (VAULT_GCS_BUCKET)',
    controlLo: 'ຍ້າຍ Object Storage ຈາກ Private Server Vault ໄປຍັງ GCS Private Bucket + IAM Workload Identity',
    controlEn: 'Provision Private GCS Bucket (Uniform Bucket-Level Access, No Public ACL)',
    status: 'BLOCKED',
    methodLo: 'ຕ້ອງການ Provision ໃນ Google Cloud Project',
    methodEn: 'Requires GCP Bucket Provisioning',
    notesLo: 'ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ VAULT_GCS_BUCKET ໃນສະພາບແວດລ້ອມ Sandbox; ປັດຈຸບັນໃຊ້ Private AES-256-GCM Vault (.private-vault/) ຊົ່ວຄາວ.',
    notesEn: 'VAULT_GCS_BUCKET is not provisioned in this workspace; files currently use encrypted private server storage until GCP bucket IAM is configured.',
  },
  {
    id: 'INFRA-02',
    categoryLo: 'External Malware Scanner (Infrastructure)',
    categoryEn: 'External Antivirus Engine (ClamAV / Cloud Security Scanner)',
    controlLo: 'ເຊື່ອມຕໍ່ External Antivirus Engine ຜ່ານ VAULT_MALWARE_SCANNER_URL',
    controlEn: 'Connect Dedicated Antivirus Engine (ClamAV / Managed AV API)',
    status: 'BLOCKED',
    methodLo: 'ຕ້ອງການ Deploy ບໍລິການ AV ພາຍນອກ',
    methodEn: 'Requires External AV Service Deployment',
    notesLo: 'ການກວດ Magic Bytes, ປະເພດໄຟລ໌ອັນຕະລາຍ ແລະ EICAR Signature ເຮັດວຽກແລ້ວ; ແຕ່ External AV Engine ຍັງຢູ່ໃນສະຖານະ BLOCKED.',
    notesEn: 'Static magic-byte, spoof, and EICAR signature blocking are active; dedicated external antivirus scanning remains BLOCKED until provisioned.',
  },
  {
    id: 'INFRA-03',
    categoryLo: 'Cloud KMS & DB Append-Only Role',
    categoryEn: 'Google Cloud KMS Key & PostgreSQL Append-Only Audit Role',
    controlLo: 'ເຊື່ອມຕໍ່ Cloud KMS ສຳລັບ MFA KEK ແລະ ແຍກ DB Role ຫ້າມ UPDATE/DELETE audit_logs',
    controlEn: 'Cloud KMS Key Binding & Dedicated Non-Owner Append-Only DB Role',
    status: 'BLOCKED',
    methodLo: 'ຕ້ອງການ IAM / DBA Role ໃນ GCP Production',
    methodEn: 'Requires GCP Production IAM & DBA Setup',
    notesLo: 'SHA-256 Hash Chain ເປັນ Tamper-Evident (ກວດພົບການແກ້ໄຂ), ແຕ່ Immutability ແທ້ຈິງຕ້ອງການ DB Role ທີ່ຖອນສິດ UPDATE/DELETE ແລະ Cloud KMS.',
    notesEn: 'Hash chain provides tamper-evidence and AES-256-GCM supports external KEK; true storage immutability and KMS key rotation require production GCP IAM/DBA setup.',
  },
];

const OWNER_UAT_CHECKLIST: Array<{ id: string; labelLo: string; labelEn: string }> = [
  { id: 'UAT-01', labelLo: 'Logout ອອກຈາກລະບົບ', labelEn: 'Logout from active session (revokes PostgreSQL session)' },
  { id: 'UAT-02', labelLo: 'Login ຄືນດ້ວຍ Google Account ທີ່ອະນຸຍາດ', labelEn: 'Sign in again with authorized Google account' },
  { id: 'UAT-03', labelLo: 'ກວດສອບ Dashboard ຫຼັງ Login', labelEn: 'Verify Executive Dashboard KPIs & master data after login' },
  { id: 'UAT-04', labelLo: 'ກົດ Verify MFA ຢູ່ມຸມຂວາເທິງ', labelEn: 'Open Verify MFA modal from top-right header' },
  { id: 'UAT-05', labelLo: 'ຕັ້ງຄ່າ Authenticator ແລະ ຢືນຢັນ MFA', labelEn: 'Scan local QR in Google Authenticator / Authy & verify 6-digit TOTP' },
  { id: 'UAT-06', labelLo: 'ທົດສອບ Login ຈາກອີກ Browser ໜຶ່ງ', labelEn: 'Sign in from a second browser / incognito profile' },
  { id: 'UAT-07', labelLo: 'ກວດສອບການແຍກ MFA ແຕ່ລະ Session', labelEn: 'Confirm Browser B requires independent session-bound MFA verification' },
  { id: 'UAT-08', labelLo: 'ກວດສອບສິດ Employee ແລະ Executive', labelEn: 'Verify Employee vs Executive RBAC/ABAC & SoD boundaries' },
  { id: 'UAT-09', labelLo: 'ທົດສອບໜັງສືເຂົ້າ-ອອກ', labelEn: 'Register and transition Official Correspondence record' },
  { id: 'UAT-10', labelLo: 'ທົດສອບ Upload ແລະ Download ເອກະສານຈິງ', labelEn: 'Upload real binary file, inspect SHA-256, & download via signed token' },
  { id: 'UAT-11', labelLo: 'ທົດສອບການປະຊຸມ', labelEn: 'Create meeting, agenda, minutes & action items' },
  { id: 'UAT-12', labelLo: 'ທົດສອບ Notification', labelEn: 'Send & mark read notifications in Notification Center' },
  { id: 'UAT-13', labelLo: 'ກວດສອບ Audit Hash Chain', labelEn: 'Run live SHA-256 Audit Hash Chain verification' },
  { id: 'UAT-14', labelLo: 'ກວດ Test Report ໃຫ້ກົງກັບ V2.2', labelEn: 'Confirm docs/TEST_REPORT.md matches V2.2 verification results' },
];

interface SecurityVerificationPageProps {
  lang: Language;
  api: EnterpriseApi;
}

export function SecurityVerificationPage({ lang, api }: SecurityVerificationPageProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | VerificationStatus>('ALL');
  const [chainResult, setChainResult] = useState<AuditChainVerificationResult | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [chainError, setChainError] = useState<string | null>(null);

  const passCount = VERIFICATION_ITEMS.filter((i) => i.status === 'PASS').length;
  const partialCount = VERIFICATION_ITEMS.filter((i) => i.status === 'PARTIAL').length;
  const blockedCount = VERIFICATION_ITEMS.filter((i) => i.status === 'BLOCKED').length;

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
        kicker={lang === 'lo' ? 'ກຸ່ມ 10 · ການກວດສອບຄວາມປອດໄພ V2.2' : 'GROUP 10 · V2.2 FINAL SECURITY HARDENING & UAT GATE'}
        title={
          lang === 'lo'
            ? 'ສູນກວດສອບຄວາມປອດໄພ & Phase 2 Final UAT Gate (V2.2)'
            : 'V2.2 Security Hardening & Phase 2 Final UAT Gate'
        }
        description={
          lang === 'lo'
            ? 'ລາຍງານຕາມຄວາມຈິງແບບໂປ່ງໃສ 100%: ແຍກຢ່າງຊັດເຈນລະຫວ່າງການທົດສອບທີ່ຜ່ານ (PASS), ລໍຖ້າເຈົ້າຂອງລະບົບທົດສອບ Google OAuth ຈິງ (PARTIAL/PENDING), ແລະ ໂຄງສ້າງ GCP ທີ່ຍັງບໍ່ທັນ Provision (BLOCKED).'
            : 'Transparent V2.2 evidence matrix distinguishing automated verified controls (PASS), owner-operated Google OAuth UAT steps (PARTIAL / PENDING), and unprovisioned GCP production infrastructure (BLOCKED).'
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
          label={lang === 'lo' ? 'ຜ່ານການທົດສອບລະດັບໂຄ້ດ/API (PASS)' : 'Verified Controls (PASS)'}
          value={passCount}
          subValue={`/ ${VERIFICATION_ITEMS.length}`}
          caption={lang === 'lo' ? 'Unit + HTTP + Cloud SQL 18 ຕາຕະລາງ' : 'Unit, HTTP & 18 Cloud SQL tables'}
          icon={CheckCircle2}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'ລໍຖ້າ Owner UAT (PARTIAL)' : 'Owner OAuth UAT (PARTIAL)'}
          value={partialCount}
          caption={lang === 'lo' ? '14 ຂັ້ນຕອນ UAT ດ້ານລຸ່ມ (PENDING)' : '14 owner UAT steps below (PENDING)'}
          icon={ShieldAlert}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ໂຄງສ້າງ GCP ທີ່ຍັງຄ້າງ (BLOCKED)' : 'GCP Infra Prerequisites (BLOCKED)'}
          value={blockedCount}
          caption={lang === 'lo' ? 'GCS Bucket · External AV · Cloud KMS' : 'GCS Bucket · External AV · Cloud KMS'}
          icon={AlertTriangle}
          tone="danger"
        />
        <KpiCard
          label={lang === 'lo' ? 'ສະຖານະ Phase 3' : 'Phase 3 Gate Status'}
          value="PAUSED"
          caption={lang === 'lo' ? 'ລໍຖ້າອະນຸມັດ Phase 2 UAT ຈາກເຈົ້າຂອງ' : 'Awaiting Phase 2 owner UAT sign-off'}
          icon={ShieldCheck}
          tone="primary"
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
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <StatusText status={chainResult.valid ? 'VERIFIED' : 'FAIL'} />
                  <span className="text-sm font-medium text-slate-900 dark:text-white">
                    {chainResult.valid
                      ? lang === 'lo'
                        ? 'ບໍ່ພົບການແກ້ໄຂ ຫຼື ປອມແປງບັນທຶກການກວດສອບ (Tamper-Evident Chain Valid)'
                        : 'No tampering detected across the verified audit chain (tamper-evident).'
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
            )
          )}
        </SectionCard>
      )}

      {/* Owner-Operated 14-Step V2.2 UAT Checklist */}
      <SectionCard
        title={lang === 'lo' ? 'ລາຍການກວດສອບ UAT V2.2 ສຳລັບເຈົ້າຂອງລະບົບ (14 ຂັ້ນຕອນ — PENDING)' : 'Owner-Operated V2.2 Live UAT Checklist (14 Steps — PENDING)'}
        subtitle={
          lang === 'lo'
            ? 'ຂັ້ນຕອນເຫຼົ່ານີ້ຕ້ອງປະຕິບັດດ້ວຍບັນຊີ Google ຕົວຈິງໂດຍເຈົ້າຂອງລະບົບ (ລະບົບບໍ່ໝາຍ PASS ອັດຕະໂນມັດແທນມະນຸດ).'
            : 'These live interactive steps must be executed by the system owner with real Google accounts and authenticator apps (never auto-marked PASS).'
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {OWNER_UAT_CHECKLIST.map((step) => (
            <div
              key={step.id}
              className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <ClipboardCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-white">
                    {lang === 'lo' ? step.labelLo : step.labelEn}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {step.id} · {lang === 'lo' ? step.labelEn : step.labelLo}
                  </div>
                </div>
              </div>
              <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                [ ] PENDING
              </span>
            </div>
          ))}
        </div>
      </SectionCard>

      {/* V2.2 Verification Matrix */}
      <SectionCard
        title={lang === 'lo' ? 'ຕາຕະລາງຜົນກວດສອບຄວາມປອດໄພ V2.2' : 'V2.2 Security Hardening & Infrastructure Matrix'}
        action={
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['ALL', 'PASS', 'PARTIAL', 'BLOCKED'] as const).map((tab) => (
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
