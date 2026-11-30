import { FormEvent, useCallback, useEffect, useState } from 'react';
import { KeyRound, LogOut, ShieldCheck, UserPlus, X } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { ROLE_DEFINITIONS, RoleCode } from '../../phase0/policyEngine';
import { DepartmentRecord, OfficeRecord, UserAccountRecord } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmAction } from '../../services/alertService';

interface IamPageProps {
  lang: Language;
  currentUserId?: string;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

export function IamPage({ lang, currentUserId, offices, departments, api, onRefresh }: IamPageProps) {
  const [users, setUsers] = useState<UserAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [showPreRegister, setShowPreRegister] = useState(false);
  const [creating, setCreating] = useState(false);

  // Pre-registration form state
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roleCode, setRoleCode] = useState<RoleCode>('EMPLOYEE');
  const [departmentId, setDepartmentId] = useState('');
  const [officeId, setOfficeId] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(await api.listUsers());
    } catch {
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleUpdateUser = async (
    user: UserAccountRecord,
    patch: {
      roleCode: RoleCode;
      officeId: string | null;
      departmentId: string | null;
      status?: 'ACTIVE' | 'INACTIVE';
    },
  ) => {
    setSavingId(user.id);
    try {
      await api.updateUserRole(user.id, patch);
      await loadUsers();
      await onRefresh();
      await alertSuccess('ປັບປຸງສິດຜູ້ໃຊ້ສຳເລັດ', 'User RBAC role & status updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update user role', lang);
    } finally {
      setSavingId(null);
    }
  };

  const handleAdminResetMfa = async (user: UserAccountRecord) => {
    const ok = await confirmAction({
      titleLo: `ຣີເຊັດ MFA ຂອງ ${user.displayName}?`,
      titleEn: `Reset MFA for ${user.displayName}?`,
      textLo: 'ລະບົບຈະລຶບ TOTP Secret ເດີມ, ຖອນທຸກ Session ຂອງຜູ້ໃຊ້ນີ້ ແລະ ບັງຄັບໃຫ້ຕັ້ງຄ່າ MFA ໃໝ່.',
      textEn: 'This clears the enrolled TOTP secret, revokes all active sessions, and requires re-enrollment.',
      confirmLo: 'ຢືນຢັນຣີເຊັດ MFA',
      confirmEn: 'Confirm MFA Reset',
      lang,
      destructive: true,
    });
    if (!ok) return;
    setSavingId(user.id);
    try {
      await api.adminResetUserMfa(user.id, 'Administrative MFA reset from IAM Governance console');
      await loadUsers();
      await onRefresh();
      await alertSuccess('ຣີເຊັດ MFA & ຖອນ Session ສຳເລັດ', 'User MFA reset and sessions revoked', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to reset user MFA', lang);
    } finally {
      setSavingId(null);
    }
  };

  const handleAdminRevokeSessions = async (user: UserAccountRecord) => {
    const ok = await confirmAction({
      titleLo: `ຖອນທຸກ Session ຂອງ ${user.displayName}?`,
      titleEn: `Revoke all sessions for ${user.displayName}?`,
      textLo: 'ຜູ້ໃຊ້ຈະຖືກອອກຈາກລະບົບທຸກອຸປະກອນທັນທີ.',
      textEn: 'The user will be signed out of all active devices immediately.',
      confirmLo: 'ຖອນທຸກ Session',
      confirmEn: 'Revoke All Sessions',
      lang,
      destructive: true,
    });
    if (!ok) return;
    setSavingId(user.id);
    try {
      const res = await api.adminRevokeUserSessions(user.id);
      await loadUsers();
      await onRefresh();
      await alertSuccess(
        `ຖອນທຸກ Session ສຳເລັດ (${res.revokedCount})`,
        `Revoked ${res.revokedCount} active session(s)`,
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to revoke user sessions', lang);
    } finally {
      setSavingId(null);
    }
  };

  const handlePreRegister = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await api.preRegisterUser({
        email: email.trim(),
        displayName: displayName.trim(),
        roleCode,
        departmentId: departmentId || null,
        officeId: officeId || null,
      });
      setShowPreRegister(false);
      setEmail('');
      setDisplayName('');
      setRoleCode('EMPLOYEE');
      setDepartmentId('');
      setOfficeId('');
      await loadUsers();
      await onRefresh();
      await alertSuccess(
        'ລົງທະບຽນບັນຊີທີ່ອະນຸຍາດລ່ວງໜ້າສຳເລັດ',
        'Authorized Google account pre-registered',
        lang,
      );
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to pre-register user', lang);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'lo' ? 'ຜູ້ໃຊ້, ບົດບາດ RBAC & ການແຍກໜ້າທີ່ (SoD)' : 'Users, RBAC Roles & Separation of Duties'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {lang === 'lo'
                ? 'ປິດການລົງທະບຽນອັດຕະໂນມັດແລ້ວ: ຜູ້ໃຊ້ໃໝ່ຕ້ອງໄດ້ຮັບການລົງທະບຽນລ່ວງໜ້າທີ່ໜ້ານີ້ກ່ອນຈຶ່ງສາມາດ Google Sign-In ໄດ້. ຫ້າມແກ້ໄຂສິດຕົນເອງ (SOD-01).'
                : 'Self-registration is disabled: administrators must pre-register authorized Google accounts here before sign-in. Self-role modification is prohibited (SOD-01).'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowPreRegister(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap shrink-0 transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>{lang === 'lo' ? 'ລົງທະບຽນບັນຊີທີ່ອະນຸຍາດ' : 'Pre-Register Account'}</span>
          </button>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ບັນຊີຜູ້ໃຊ້ທີ່ອະນຸຍາດໃນລະບົບ' : 'Authorized Enterprise Accounts'}
          </h2>
          <span className="text-xs font-mono text-slate-500">{users.length} accounts</span>
        </div>

        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left font-medium">{lang === 'lo' ? 'ຜູ້ໃຊ້' : 'User'}</th>
                  <th className="px-3 py-3 text-left font-medium">{lang === 'lo' ? 'ບົດບາດ RBAC' : 'RBAC Role'}</th>
                  <th className="px-3 py-3 text-left font-medium">{lang === 'lo' ? 'ພະແນກ' : 'Department'}</th>
                  <th className="px-3 py-3 text-left font-medium">{lang === 'lo' ? 'ຫ້ອງການ' : 'Office'}</th>
                  <th className="px-3 py-3 text-left font-medium">{lang === 'lo' ? 'ສະຖານະບັນຊີ' : 'Status'}</th>
                  <th className="px-3 py-3 text-left font-medium whitespace-nowrap">MFA State</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{lang === 'lo' ? 'ຄວາມປອດໄພ' : 'Security Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {users.map((u) => {
                  const isSelf = Boolean(currentUserId && u.id === currentUserId);
                  const isDisabled = savingId === u.id || isSelf;
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                          <span>{u.displayName}</span>
                          {isSelf && (
                            <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400">
                              (YOU · SOD-01)
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{u.email}</div>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Role for ${u.email}`}
                          disabled={isDisabled}
                          title={isSelf ? 'Self-role modification is blocked (SOD-01)' : undefined}
                          value={u.roleCode}
                          onChange={(e) =>
                            handleUpdateUser(u, {
                              roleCode: e.target.value as RoleCode,
                              officeId: u.officeId,
                              departmentId: u.departmentId,
                              status: u.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                            })
                          }
                          className="w-full max-w-[215px] px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                        >
                          {ROLE_DEFINITIONS.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.code} — {lang === 'lo' ? r.nameLo : r.nameEn}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Department for ${u.email}`}
                          disabled={isDisabled}
                          value={u.departmentId ?? ''}
                          onChange={(e) =>
                            handleUpdateUser(u, {
                              roleCode: u.roleCode,
                              officeId: u.officeId,
                              departmentId: e.target.value || null,
                              status: u.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                            })
                          }
                          className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                        >
                          <option value="">—</option>
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Office for ${u.email}`}
                          disabled={isDisabled}
                          value={u.officeId ?? ''}
                          onChange={(e) =>
                            handleUpdateUser(u, {
                              roleCode: u.roleCode,
                              officeId: e.target.value || null,
                              departmentId: u.departmentId,
                              status: u.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                            })
                          }
                          className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                        >
                          <option value="">—</option>
                          {offices.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Account status for ${u.email}`}
                          disabled={isDisabled}
                          value={u.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE'}
                          onChange={(e) =>
                            handleUpdateUser(u, {
                              roleCode: u.roleCode,
                              officeId: u.officeId,
                              departmentId: u.departmentId,
                              status: e.target.value as 'ACTIVE' | 'INACTIVE',
                            })
                          }
                          className="px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="INACTIVE">INACTIVE</option>
                        </select>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs whitespace-nowrap">
                        <span
                          className={
                            u.mfaState === 'ENROLLED' || u.mfaEnabled
                              ? 'text-[#16A34A] dark:text-emerald-400 font-semibold'
                              : u.mfaState === 'RESET_PENDING'
                                ? 'text-[#DC2626] dark:text-red-400 font-semibold'
                                : 'text-[#D97706] dark:text-amber-400'
                          }
                        >
                          {u.mfaState ?? (u.mfaEnabled ? 'ENROLLED' : 'NOT_ENROLLED')}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDisabled}
                            onClick={() => handleAdminResetMfa(u)}
                            title={isSelf ? 'Blocked on self (SOD-01)' : 'Admin Reset MFA & Revoke Sessions'}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>{lang === 'lo' ? 'ຣີເຊັດ MFA' : 'Reset MFA'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isDisabled}
                            onClick={() => handleAdminRevokeSessions(u)}
                            title={isSelf ? 'Use Logout All in MFA Modal' : 'Force Revoke All Sessions'}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-200 dark:border-red-900 text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40"
                          >
                            <LogOut className="w-3 h-3" />
                            <span>{lang === 'lo' ? 'ຖອນ Session' : 'Revoke'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#12365B] dark:text-blue-400" />
          {lang === 'lo' ? 'ມາດຕະຖານ 13 ບົດບາດ RBAC ຂອງ LHSE' : 'LHSE 13-Role RBAC Policy Reference'}
        </h2>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {ROLE_DEFINITIONS.map((role) => (
            <div key={role.code} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="font-semibold text-[#12365B] dark:text-blue-400">{role.code}</span>
                <span className="text-slate-500">{role.defaultScope}</span>
              </div>
              <div className="mt-1 text-sm font-medium text-slate-900 dark:text-white">
                {lang === 'lo' ? role.nameLo : role.nameEn}
              </div>
              <p className="mt-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                {role.permissions.join(', ')}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Pre-Register Authorized Account Modal */}
      {showPreRegister && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ລົງທະບຽນບັນຊີທີ່ອະນຸຍາດລ່ວງໜ້າ' : 'Pre-Register Authorized Account'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowPreRegister(false)}
        >
          <form
            onSubmit={handlePreRegister}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ລົງທະບຽນບັນຊີ Google ທີ່ອະນຸຍາດລ່ວງໜ້າ' : 'Pre-Register Authorized Google Account'}
              </h2>
              <button
                type="button"
                onClick={() => setShowPreRegister(false)}
                aria-label="Close modal"
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ອີເມວ Google ທີ່ອະນຸຍາດ *' : 'Authorized Google Email *'}
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຊື່ ແລະ ນາມສະກຸນ *' : 'Display Name *'}
                </label>
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ບົດບາດ RBAC *' : 'Assigned RBAC Role *'}
                </label>
                <select
                  value={roleCode}
                  onChange={(e) => setRoleCode(e.target.value as RoleCode)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {ROLE_DEFINITIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} — {lang === 'lo' ? r.nameLo : r.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'lo' ? 'ພະແນກ' : 'Department Scope'}
                  </label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">—</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'lo' ? 'ຫ້ອງການ' : 'Office Scope'}
                  </label>
                  <select
                    value={officeId}
                    onChange={(e) => setOfficeId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">—</option>
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowPreRegister(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ບັນທຶກບັນຊີທີ່ອະນຸຍາດ' : 'Pre-Register User'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
