import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, Copy, KeyRound, ShieldCheck, ShieldAlert, X } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { MfaSetupResponse, MfaStatusResponse, WorkspaceMode } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';

interface MfaModalProps {
  open: boolean;
  lang: Language;
  mode: WorkspaceMode;
  api: EnterpriseApi;
  onClose: () => void;
  onVerified: () => Promise<void>;
}

export function MfaModal({ open, lang, mode, api, onClose, onVerified }: MfaModalProps) {
  const [status, setStatus] = useState<MfaStatusResponse | null>(null);
  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copiedField, setCopiedField] = useState<'secret' | 'uri' | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setSetupData(null);
    setCode('');
    api
      .getMfaStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) setStatus(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, api]);

  if (!open) return null;

  const handleStartSetup = async () => {
    setLoading(true);
    try {
      const res = await api.setupMfa();
      setSetupData(res);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to start MFA setup', lang);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (text: string, field: 'secret' | 'uri') => {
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
      const updatedStatus = await api.getMfaStatus();
      setStatus(updatedStatus);
      setSetupData(null);
      setCode('');
      await onVerified();
      await alertSuccess(
        'ຢືນຢັນ MFA (TOTP) ສຳເລັດ',
        'MFA session verified (valid for 12 hours)',
        lang,
      );
      onClose();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'MFA verification failed', lang);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'lo' ? 'ການຢືນຢັນຕົວຕົນ 2 ຂັ້ນຕອນ (MFA TOTP)' : 'Two-Factor Authentication (MFA TOTP)'}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#12365B]/10 dark:bg-sky-500/10 flex items-center justify-center text-[#12365B] dark:text-sky-400">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ຢືນຢັນຕົວຕົນ 2 ຂັ້ນຕອນ (RFC 6238 TOTP MFA)' : 'Enterprise Two-Factor Authentication (TOTP MFA)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'lo'
                  ? 'ບັງຄັບໃຊ້ກ່ອນການອະນຸມັດ, ປະຕິເສດ ຫຼື ປິດງານຄຳຂໍ (Fail-Closed)'
                  : 'Required for all workflow approvals, rejections, and completions (fail-closed)'}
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

        {/* Status Summary */}
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-2">
          {loading && !status ? (
            <p className="text-xs text-slate-500">{lang === 'lo' ? 'ກຳລັງກວດສອບສະຖານະ MFA...' : 'Checking MFA status...'}</p>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  {lang === 'lo' ? 'ສະຖານະ Session MFA ປັດຈຸບັນ:' : 'Current Session MFA Status:'}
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
                      <span>REQUIRED</span>
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  {lang === 'lo' ? 'ການລົງທະບຽນ Authenticator:' : 'TOTP Enrollment:'}
                </span>
                <span className="font-mono text-slate-900 dark:text-white">
                  {status?.mfaEnabled
                    ? lang === 'lo'
                      ? 'ລົງທະບຽນແລ້ວ (ACTIVE)'
                      : 'Enrolled (ACTIVE)'
                    : lang === 'lo'
                      ? 'ຍັງບໍ່ໄດ້ລົງທະບຽນ'
                      : 'Not Enrolled Yet'}
                </span>
              </div>
              {status?.mfaVerifiedAt && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">
                    {lang === 'lo' ? 'ຢືນຢັນລ່າສຸດ:' : 'Last Verified:'}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {new Date(status.mfaVerifiedAt).toLocaleString()}
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Setup Secret Step */}
        {!setupData ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {status?.mfaEnabled
                ? lang === 'lo'
                  ? 'ປ້ອນລະຫັດ 6 ຕົວເລກຈາກ Google Authenticator / Authy ຫຼື ຕັ້ງຄ່າລະຫັດໃໝ່.'
                  : 'Enter a 6-digit code from Google Authenticator / Authy, or re-enroll a new secret.'
                : lang === 'lo'
                  ? 'ກົດປຸ່ມເພື່ອສ້າງລະຫັດ TOTP Secret ສຳລັບ Google Authenticator ຫຼື Authy.'
                  : 'Generate your personal TOTP secret key to bind Google Authenticator or Authy.'}
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={handleStartSetup}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#12365B] text-[#12365B] dark:border-sky-500 dark:text-sky-400 hover:bg-[#12365B]/5 whitespace-nowrap shrink-0"
            >
              {status?.mfaEnabled
                ? lang === 'lo'
                  ? 'ຕັ້ງຄ່າ Secret ໃໝ່'
                  : 'Rotate TOTP Secret'
                : lang === 'lo'
                  ? 'ເລີ່ມຕັ້ງຄ່າ TOTP'
                  : 'Setup TOTP Key'}
            </button>
          </div>
        ) : (
          <div className="p-4 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 space-y-3">
            <div className="text-xs font-semibold text-[#12365B] dark:text-sky-300">
              {lang === 'lo'
                ? 'ຂັ້ນຕອນທີ 1: ເພີ່ມລະຫັດລັບນີ້ໃສ່ແອັບ Google Authenticator ຫຼື Authy'
                : 'Step 1: Add this Base32 Secret Key to Google Authenticator or Authy'}
            </div>
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <code className="text-xs font-mono font-bold tracking-wider text-slate-900 dark:text-white break-all">
                {setupData.secret}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(setupData.secret, 'secret')}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedField === 'secret' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <span className="truncate font-mono">{setupData.otpauthUri}</span>
              <button
                type="button"
                onClick={() => handleCopy(setupData.otpauthUri, 'uri')}
                className="text-[#12365B] dark:text-sky-400 hover:underline shrink-0"
              >
                {copiedField === 'uri' ? 'URI Copied' : 'Copy otpauth URI'}
              </button>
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
                  ? 'ໂໝດ Demo Preview: ປ້ອນຕົວເລກ 6 ຕົວໃດກໍໄດ້ເພື່ອທົດສອບ Flow (ໃນລະບົບຈິງ Server ກວດສອບ HMAC-SHA1 RFC 6238 ຢ່າງເຂັ້ມງວດ).'
                  : 'Demo Preview Mode: enter any 6 digits to test the UI flow (Live mode strictly validates RFC 6238 HMAC-SHA1 TOTP on the server).'}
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
                    ? 'ຢືນຢັນລະຫັດ MFA'
                    : 'Verify MFA Code'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
