import { Building2, Eye, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { Language, LHSE_DEPARTMENTS, LHSE_OFFICES } from '../../phase0/blueprintData';

interface LoginPortalProps {
  lang: Language;
  darkMode: boolean;
  loading: boolean;
  authError: string | null;
  popupBlocked: boolean;
  onChangeLang: (lang: Language) => void;
  onToggleDark: () => void;
  onSignInWithGoogle: () => Promise<void>;
  onSignInWithRedirect: () => Promise<void>;
  onEnterDemoPreview: () => void;
}

export function LoginPortal({
  lang,
  darkMode,
  loading,
  authError,
  popupBlocked,
  onChangeLang,
  onToggleDark,
  onSignInWithGoogle,
  onSignInWithRedirect,
  onEnterDemoPreview,
}: LoginPortalProps) {
  return (
    <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="h-16 px-6 lg:px-10 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#12365B] border border-[#2879C5]/40 flex items-center justify-center font-mono text-xs font-bold text-white shrink-0">
            LH
          </div>
          <span className="font-semibold text-sm sm:text-base text-slate-900 dark:text-white whitespace-nowrap truncate">
            LHSE Smart E-Office
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg" role="group" aria-label="Language switch">
            <button
              type="button"
              onClick={() => onChangeLang('lo')}
              aria-pressed={lang === 'lo'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                lang === 'lo'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              ລາວ
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              aria-pressed={lang === 'en'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                lang === 'en'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Enterprise Identity & Org Scope */}
          <section className="lg:col-span-7 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[#2879C5] dark:text-sky-400">
                {lang === 'lo'
                  ? 'LHSE Enterprise · ລະບົບບໍລິຫານອົງກອນ V2.1'
                  : 'LHSE Enterprise · Smart E-Office Platform V2.1'}
              </p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#12365B] dark:text-white text-balance">
                {lang === 'lo'
                  ? 'ລະບົບ LHSE Smart E-Office ຄົບວົງຈອນ'
                  : 'LHSE Smart E-Office Enterprise Management System'}
              </h1>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'lo'
                  ? 'ລະບົບບໍລິຫານຈັດການອົງກອນສຳລັບ ~103 ພະນັກງານ ຄອບຄຸມ 5 ພະແນກ ແລະ 2 ສະຖານທີ່ຫ້ອງການແຍກກັນ ພ້ອມລະບົບຄວບຄຸມສິດ RBAC/SoD, ການອະນຸມັດກາງ ແລະ ບັນທຶກການກວດສອບທີ່ແກ້ໄຂບໍ່ໄດ້.'
                  : 'Unified enterprise platform for ~103 personnel across 5 departments and 2 separate office locations, with deny-by-default RBAC/SoD governance, central approval workflows, and immutable audit trails.'}
              </p>

              <div className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" />
                    {lang === 'lo' ? '2 ສະຖານທີ່ຫ້ອງການ' : '2 Office Locations'}
                  </h2>
                  <ul className="mt-3 space-y-2.5 text-sm">
                    {LHSE_OFFICES.map((office) => (
                      <li key={office.code}>
                        <div className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400">
                          {office.code}
                        </div>
                        <div className="text-slate-800 dark:text-slate-200 font-medium">
                          {lang === 'lo' ? office.nameLo : office.nameEn}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {lang === 'lo' ? '5 ພະແນກຫຼັກ' : '5 Organization Departments'}
                  </h2>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {LHSE_DEPARTMENTS.map((dept) => (
                      <li key={dept.code} className="flex items-baseline gap-2">
                        <span className="font-mono text-xs font-semibold text-[#12365B] dark:text-sky-400 w-20 shrink-0">
                          {dept.code}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          {lang === 'lo' ? dept.nameLo : dept.nameEn}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>Asia/Vientiane</span>
              <span aria-hidden="true">·</span>
              <span>LAK (DECIMAL)</span>
              <span aria-hidden="true">·</span>
              <span>{lang === 'lo' ? 'ພາສາລາວ / English' : 'Lao / English'}</span>
            </div>
          </section>

          {/* Right: Sign-In Card */}
          <section className="lg:col-span-5 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="w-10 h-10 rounded-lg bg-[#12365B]/10 dark:bg-sky-500/10 flex items-center justify-center text-[#12365B] dark:text-sky-400">
                <Lock className="w-5 h-5" />
              </div>
              <h2 className="mt-4 text-xl font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ເຂົ້າສູ່ລະບົບອົງກອນ' : 'Enterprise Sign-In'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                {lang === 'lo'
                  ? 'ຢືນຢັນຕົວຕົນຜ່ານບັນຊີ Google ຂອງອົງກອນເພື່ອເຂົ້າເຖິງຂໍ້ມູນຈິງຕາມສິດ RBAC.'
                  : 'Authenticate with your enterprise Google account to access persistent records governed by RBAC.'}
              </p>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
                >
                  {authError}
                </div>
              )}

              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={onSignInWithGoogle}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#12365B] hover:bg-[#0D2744] disabled:opacity-60 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {loading
                      ? lang === 'lo'
                        ? 'ກຳລັງຢືນຢັນຕົວຕົນ...'
                        : 'Authenticating...'
                      : lang === 'lo'
                        ? 'ເຂົ້າສູ່ລະບົບດ້ວຍ Google'
                        : 'Sign in with Google'}
                  </span>
                </button>

                {popupBlocked && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onSignInWithRedirect}
                    className="w-full py-2.5 px-4 rounded-lg border border-[#12365B] dark:border-sky-500 text-[#12365B] dark:text-sky-300 hover:bg-[#12365B]/5 text-sm font-medium transition-colors whitespace-nowrap"
                  >
                    {lang === 'lo'
                      ? 'ເຂົ້າສູ່ລະບົບດ້ວຍ Google (Redirect Mode)'
                      : 'Sign in with Google (Redirect Mode)'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onEnterDemoPreview}
                  className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'lo'
                      ? 'ທົດລອງລະບົບ (ຂໍ້ມູນຕົວຢ່າງແຍກຕ່າງຫາກ)'
                      : 'Explore Isolated Demo Preview'}
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
              <p>
                {lang === 'lo'
                  ? '• ອະນຸຍາດສະເພາະບັນຊີ Google ທີ່ລົງທະບຽນລ່ວງໜ້າໃນ IAM ເທົ່ານັ້ນ (ປິດການສະໝັກອັດຕະໂນມັດ).'
                  : '• Only pre-authorized IAM Google accounts may access live production data (self-registration disabled).'}
              </p>
              <p>
                {lang === 'lo'
                  ? '• ບັງຄັບໃຊ້ MFA (RFC 6238 TOTP) ຈິງສຳລັບການອະນຸມັດ ແລະ ບໍ່ເກັບໂທເຄັນໃນ localStorage.'
                  : '• Enforces real RFC 6238 TOTP MFA on approvals; auth tokens are never stored in localStorage.'}
              </p>
              <p>
                {lang === 'lo'
                  ? '• ໂໝດທົດລອງແມ່ນແຍກອອກຈາກຂໍ້ມູນການຜະລິດຢ່າງສິ້ນເຊີງ.'
                  : '• Demo preview data is completely isolated from production records.'}
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
