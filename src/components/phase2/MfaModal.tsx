import { FormEvent, useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { MfaSetupResponse, MfaStatusResponse, SessionRecord, WorkspaceMode } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmAction } from '../../services/alertService';

interface MfaModalProps {
  open: boolean;
  lang: Language;
  mode: WorkspaceMode;
  api: EnterpriseApi;
  onClose: () => void;
  onVerified: () => Promise<void>;
}

type ModalTab = 'totp' | 'recovery' | 'sessions';

export function MfaModal({ open, lang, mode, api, onClose, onVerified }: MfaModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('totp');
  const [status, setStatus] = useState<MfaStatusResponse | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [rotationCode, setRotationCode] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copiedField, setCopiedField] = useState<'secret' | 'uri' | 'recovery' | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const [mfaRes, sessionList] = await Promise.all([
        api.getMfaStatus(),
        api.listSessions().catch(() => []),
      ]);
      setStatus(mfaRes);
      setSessions(sessionList);
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!open) return;
    setActiveTab('totp');
    setSetupData(null);
    setQrDataUrl(null);
    setCode('');
    setRotationCode('');
    setRecoveryCode('');
    loadState();
  }, [open, loadState]);

  // Generate QR code 100% locally using the qrcode library (zero external QR API calls)
  useEffect(() => {
    let active = true;
    if (!setupData?.otpauthUri) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(setupData.otpauthUri, {
      width: 196,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [setupData?.otpauthUri]);

  if (!open) return null;

  const isAlreadyEnrolled = status?.mfaState === 'ENROLLED' || Boolean(status?.mfaEnabled);

  const handleStartSetup = async () => {
    if (isAlreadyEnrolled && mode === 'live' && !/^\d{6}$/.test(rotationCode.trim())) {
      await alertError(
        lang === 'lo'
          ? 'ກະລຸນາປ້ອນລະຫັດ TOTP ປັດຈຸບັນ 6 ຕົວເລກກ່ອນໝູນວຽນ Secret ໃໝ່ (ຫ້າມທັບ Secret ໂດຍບໍ່ຢືນຢັນ).'
          : 'Enter your current 6-digit TOTP code before rotating an active authenticator secret.',
        lang,
      );
      return;
    }
    setLoading(true);
    try {
      const res = await api.setupMfa(isAlreadyEnrolled ? rotationCode.trim() : undefined);
      setSetupData(res);
      setRotationCode('');
      await loadState();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to start MFA setup', lang);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (text: string, field: 'secret' | 'uri' | 'recovery') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      await alertError(
        lang === 'lo' ? 'ກະລຸນາປ້ອນລະຫັດ 6 ຕົວເລກ' : 'Please enter a valid 6-digit TOTP code.',
        lang,
      );
      return;
    }
    setVerifying(true);
    try {
      await api.verifyMfa(cleaned);
      await loadState();
      setSetupData(null);
      setQrDataUrl(null);
      setCode('');
      await onVerified();
      await alertSuccess(
        'ຢືນຢັນ MFA ປະຈຳ Session ສຳເລັດ',
        'Session-bound MFA & 15-minute step-up authorization verified',
        lang,
      );
      onClose();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'MFA verification failed', lang);
    } finally {
      setVerifying(false);
    }
  };

  const handleRecoveryReset = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = recoveryCode.trim();
    if (cleaned.length < 8) {
      await alertError(
        lang === 'lo' ? 'ກະລຸນາປ້ອນ Recovery Code ໃຫ້ຄົບຖ້ວນ' : 'Please enter your full recovery code.',
        lang,
      );
      return;
    }
    const ok = await confirmAction({
      titleLo: 'ຢືນຢັນການຣີເຊັດ MFA ດ້ວຍ Recovery Code?',
      titleEn: 'Reset MFA using Recovery Code?',
      textLo: 'ລະບົບຈະຖອນທຸກ Session ທີ່ເປີດຢູ່ ແລະ ໃຫ້ທ່ານຕັ້ງຄ່າ Authenticator ໃໝ່.',
      textEn: 'All active sessions will be revoked and you will need to enroll a new authenticator.',
      confirmLo: 'ຢືນຢັນຣີເຊັດ MFA',
      confirmEn: 'Confirm MFA Reset',
      lang,
      destructive: true,
    });
    if (!ok) return;

    setVerifying(true);
    try {
      await api.recoverMfa(cleaned);
      setRecoveryCode('');
      await loadState();
      await onVerified();
      await alertSuccess(
        'ຣີເຊັດ MFA ສຳເລັດ — ກະລຸນາຕັ້ງຄ່າ Authenticator ໃໝ່',
        'MFA reset complete — all prior sessions revoked; enroll a new authenticator',
        lang,
      );
      setActiveTab('totp');
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Recovery code verification failed', lang);
    } finally {
      setVerifying(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await api.revokeSession(sessionId);
      await loadState();
      await alertSuccess('ຖອນ Session ສຳເລັດ', 'Session revoked in PostgreSQL store', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to revoke session', lang);
    }
  };

  const handleRotateSession = async () => {
    try {
      await api.rotateSession();
      await loadState();
      await onVerified();
      await alertSuccess(
        'ໝູນວຽນ Session ໃໝ່ສຳເລັດ (ຕ້ອງຢືນຢັນ MFA ໃໝ່)',
        'Session rotated — re-verify MFA for this new session',
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to rotate session', lang);
    }
  };

  const handleLogoutAll = async () => {
    const ok = await confirmAction({
      titleLo: 'ອອກຈາກລະບົບທຸກອຸປະກອນ?',
      titleEn: 'Sign out of all devices?',
      textLo: 'ລະບົບຈະຖອນທຸກ Session ໃນ PostgreSQL ແລະ Firebase Refresh Tokens ທັນທີ.',
      textEn: 'All active PostgreSQL sessions and Firebase refresh tokens will be revoked immediately.',
      confirmLo: 'ອອກຈາກທຸກອຸປະກອນ',
      confirmEn: 'Logout All Devices',
      lang,
      destructive: true,
    });
    if (!ok) return;

    try {
      const res = await api.logoutAll();
      await loadState();
      await alertSuccess(
        `ຖອນທຸກ Session ສຳເລັດ (${res.revokedCount} sessions)`,
        `Logged out all devices (${res.revokedCount} sessions revoked)`,
        lang,
      );
      if (mode === 'live') {
        onClose();
      }
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to logout all devices', lang);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'lo' ? 'ຄວາມປອດໄພ MFA & Session' : 'Enterprise MFA & Session Security'}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#12365B]/10 dark:bg-sky-500/10 flex items-center justify-center text-[#12365B] dark:text-sky-400">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ຢືນຢັນ MFA (TOTP) & ຈັດການ Session' : 'Session-Bound MFA (TOTP) & Active Sessions'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'lo'
                  ? 'ເຂົ້າລະຫັດ AES-256-GCM · ຜູກມັດຕາມ Session · ຢືນຢັນ Step-Up 15 ນາທີສຳລັບການອະນຸມັດ ແລະ IAM'
                  : 'AES-256-GCM encrypted secrets · Session-bound MFA · 15-min step-up for high-risk actions'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MFA modal"
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(
            [
              { id: 'totp', labelLo: 'TOTP MFA & QR', labelEn: 'TOTP MFA & Local QR' },
              { id: 'recovery', labelLo: 'ຣີເຊັດດ້ວຍ Recovery', labelEn: 'Recovery Reset' },
              { id: 'sessions', labelLo: `Sessions (${sessions.filter((s) => s.status === 'ACTIVE').length})`, labelEn: `Active Sessions (${sessions.filter((s) => s.status === 'ACTIVE').length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'lo' ? tab.labelLo : tab.labelEn}
            </button>
          ))}
        </div>

        {/* Status Summary Banner */}
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-2 text-xs">
          {loading && !status ? (
            <p className="text-slate-500">{lang === 'lo' ? 'ກຳລັງກວດສອບສະຖານະ MFA...' : 'Checking MFA status...'}</p>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">
                  {lang === 'lo' ? 'ສະຖານະ MFA ປະຈຳ Session:' : 'Current Session MFA:'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-mono font-semibold ${
                    status?.mfaVerified
                      ? 'text-[#16A34A] dark:text-emerald-400'
                      : 'text-[#D97706] dark:text-amber-400'
                  }`}
                >
                  {status?.mfaVerified ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>VERIFIED ({status.method})</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>REQUIRED FOR THIS SESSION</span>
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">
                  {lang === 'lo' ? 'ສະຖານະການລົງທະບຽນ (State Machine):' : 'Enrollment State:'}
                </span>
                <span className="font-mono text-slate-900 dark:text-white">
                  {status?.mfaState ?? 'NOT_ENROLLED'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">
                  {lang === 'lo' ? 'Step-Up 15 ນາທີ (IAM / ຕັ້ງຄ່າ):' : '15-Min Step-Up Window:'}
                </span>
                <span
                  className={`font-mono font-semibold ${
                    status?.stepUpVerified
                      ? 'text-[#16A34A] dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {status?.stepUpVerified && status.stepUpExpiresAt
                    ? `ACTIVE until ${new Date(status.stepUpExpiresAt).toLocaleTimeString()}`
                    : 'EXPIRED / REQUIRED'}
                </span>
              </div>
              {status?.sessionId && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Session ID:</span>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    {status.sessionId.slice(0, 12)}… · {status.encryptionMode ?? 'AES-256-GCM'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* TAB 1: TOTP MFA & Local QR */}
        {activeTab === 'totp' && (
          <div className="space-y-4">
            {!setupData ? (
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {isAlreadyEnrolled
                      ? lang === 'lo'
                        ? 'ປ້ອນລະຫັດ 6 ຕົວເລກດ້ານລຸ່ມເພື່ອຢືນຢັນ Session ນີ້ ຫຼື ຢືນຢັນລະຫັດປັດຈຸບັນເພື່ອໝູນວຽນ Secret ໃໝ່.'
                        : 'Verify this session below, or provide your current TOTP code to safely rotate your authenticator secret.'
                      : lang === 'lo'
                        ? 'ກົດປຸ່ມເພື່ອສ້າງ QR Code ພາຍໃນເຄື່ອງ (ບໍ່ສົ່ງ Secret ອອກພາຍນອກ) ສຳລັບ Google Authenticator / Authy.'
                        : 'Generate a local QR code (never sent to external QR APIs) to enroll Google Authenticator or Authy.'}
                  </p>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleStartSetup}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#12365B] text-[#12365B] dark:border-sky-500 dark:text-sky-400 hover:bg-[#12365B]/5 whitespace-nowrap shrink-0"
                  >
                    {isAlreadyEnrolled
                      ? lang === 'lo'
                        ? 'ໝູນວຽນ Secret ໃໝ່'
                        : 'Rotate Secret'
                      : lang === 'lo'
                        ? 'ສ້າງ QR ຕັ້ງຄ່າ MFA'
                        : 'Generate Local QR'}
                  </button>
                </div>

                {isAlreadyEnrolled && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={rotationCode}
                      onChange={(e) => setRotationCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                      placeholder={lang === 'lo' ? 'ລະຫັດປັດຈຸບັນ 6 ຕົວ (ສຳລັບໝູນວຽນ Secret)' : 'Current 6-digit code (required to rotate)'}
                      className="flex-1 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 space-y-3">
                <div className="text-xs font-semibold text-[#12365B] dark:text-sky-300">
                  {lang === 'lo'
                    ? 'ຂັ້ນຕອນທີ 1: ສະແກນ QR Code (ສ້າງພາຍໃນ Browser 100%) ດ້ວຍ Google Authenticator / Authy'
                    : 'Step 1: Scan this locally generated QR Code with Google Authenticator or Authy'}
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4">
                  {qrDataUrl && (
                    <div className="p-2 bg-white rounded-lg border border-slate-200 shrink-0">
                      <img
                        src={qrDataUrl}
                        alt="Local TOTP QR Code"
                        width={156}
                        height={156}
                        className="w-[156px] h-[156px] block"
                      />
                    </div>
                  )}
                  <div className="flex-1 w-full space-y-2.5 min-w-0">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {lang === 'lo' ? 'ລະຫັດ Base32 (ປ້ອນດ້ວຍມື):' : 'Manual Base32 Key:'}
                      </div>
                      <div className="flex items-center justify-between gap-2 p-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <code className="text-xs font-mono font-bold tracking-wider text-slate-900 dark:text-white break-all">
                          {setupData.secret}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(setupData.secret, 'secret')}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-slate-100 dark:bg-slate-800 shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedField === 'secret' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>

                    {setupData.recoveryCode && (
                      <div className="p-2.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-1">
                        <div className="text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                          {lang === 'lo'
                            ? 'Recovery Code (ສະແດງຄັ້ງດຽວ — ກະລຸນາເກັບໄວ້ໃນທີ່ປອດໄພ):'
                            : 'One-Time Recovery Code (Save Securely — Shown Once):'}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <code className="text-xs font-mono font-bold text-amber-950 dark:text-amber-200">
                            {setupData.recoveryCode}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(setupData.recoveryCode!, 'recovery')}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-amber-200/70 dark:bg-amber-900 text-amber-950 dark:text-amber-100 shrink-0"
                          >
                            <Copy className="w-3 h-3" />
                            <span>{copiedField === 'recovery' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Verify 6-digit Code Form */}
            <form onSubmit={handleVerify} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label htmlFor="mfa-totp-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {lang === 'lo' ? 'ລະຫັດຢືນຢັນ 6 ຕົວເລກ (TOTP Code)' : '6-Digit Authenticator Code (TOTP)'}
                </label>
                <input
                  id="mfa-totp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-4 py-2.5 text-center text-lg font-mono tracking-[0.4em] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-[#2879C5]"
                />
                {mode === 'demo' && (
                  <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                    {lang === 'lo'
                      ? 'ໂໝດ Demo Preview: ປ້ອນຕົວເລກ 6 ຕົວໃດກໍໄດ້ (ລະບົບຈິງກວດ HMAC-SHA1 RFC 6238, ປ້ອງກັນ Replay ໃນ PostgreSQL ແລະ ຈຳກັດອັດຕາ 5 ຄັ້ງ/5 ນາທີ).'
                      : 'Demo Preview Mode: enter any 6 digits (Live mode validates RFC 6238 TOTP, atomic PostgreSQL replay prevention, and persistent rate limiting).'}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  {lang === 'lo' ? 'ປິດ' : 'Close'}
                </button>
                <button
                  type="submit"
                  disabled={verifying || code.length !== 6}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white disabled:opacity-60"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {verifying
                      ? lang === 'lo'
                        ? 'ກຳລັງຢືນຢັນ...'
                        : 'Verifying...'
                      : lang === 'lo'
                        ? 'ຢືນຢັນ MFA ປະຈຳ Session'
                        : 'Verify Session MFA'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 2: Recovery Code Reset */}
        {activeTab === 'recovery' && (
          <form onSubmit={handleRecoveryReset} className="space-y-4">
            <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
              {lang === 'lo'
                ? 'ໃຊ້ Recovery Code ເມື່ອທ່ານສູນເສຍອຸປະກອນ Authenticator. ການຣີເຊັດຈະຖອນທຸກ Session ໃນຖານຂໍ້ມູນ ແລະ ບັນທຶກ Security Event ທັນທີ.'
                : 'Use your one-time Recovery Code if you lost your authenticator device. Resetting MFA revokes all active sessions and logs a security event.'}
            </div>
            <div>
              <label htmlFor="mfa-recovery-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'lo' ? 'ລະຫັດກູ້ຄືນ MFA (Recovery Code)' : 'One-Time Recovery Code'}
              </label>
              <input
                id="mfa-recovery-code"
                type="text"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                placeholder="LHSE-XXXX-XXXX-XXXX"
                className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={verifying || recoveryCode.trim().length < 8}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#DC2626] hover:bg-red-700 text-white disabled:opacity-60"
              >
                {lang === 'lo' ? 'ຢືນຢັນຣີເຊັດ MFA' : 'Verify Recovery & Reset MFA'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: Active Sessions Management */}
        {activeTab === 'sessions' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {lang === 'lo'
                  ? 'Session ທັງໝົດຖືກບັນທຶກໃນ Cloud SQL (user_sessions) ຮອງຮັບຫຼາຍ Instance ແລະ ຄົງຢູ່ຫຼັງ Restart Server.'
                  : 'Sessions are persisted in PostgreSQL (user_sessions) across server restarts and multi-instance deployments.'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRotateSession}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ໝູນວຽນ Session' : 'Rotate Session'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogoutAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#DC2626] hover:bg-red-700 text-white"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{lang === 'lo' ? 'ອອກທຸກອຸປະກອນ' : 'Logout All'}</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {sessions.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">
                  {lang === 'lo' ? 'ບໍ່ພົບ Session' : 'No sessions recorded.'}
                </div>
              ) : (
                sessions.map((s) => (
                  <div key={s.id} className="p-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <MonitorSmartphone className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-white">
                          <span className="truncate">{s.deviceLabel}</span>
                          {s.isCurrent && (
                            <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">(CURRENT)</span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {s.id.slice(0, 10)} · IP {s.ipAddress} · {s.status} · MFA:{' '}
                          {s.mfaVerifiedAt ? 'VERIFIED' : 'NONE'}
                        </div>
                      </div>
                    </div>
                    {s.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded border border-red-300 dark:border-red-800 text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                      >
                        {lang === 'lo' ? 'ຖອນສິດ' : 'Revoke'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
