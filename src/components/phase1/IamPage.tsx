import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { ROLE_DEFINITIONS, RoleCode } from '../../phase0/policyEngine';
import { DepartmentRecord, OfficeRecord, UserAccountRecord } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';

interface IamPageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

export function IamPage({ lang, offices, departments, api, onRefresh }: IamPageProps) {
  const [users, setUsers] = useState<UserAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    try {
      setUsers(await api.listUsers());
    } catch {
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [api]);

  const handleUpdateUser = async (
    user: UserAccountRecord,
    patch: { roleCode: RoleCode; officeId: string | null; departmentId: string | null },
  ) => {
    setSavingId(user.id);
    try {
      await api.updateUserRole(user.id, patch);
      await loadUsers();
      await onRefresh();
      await alertSuccess('ປັບປຸງສິດຜູ້ໃຊ້ສຳເລັດ', 'User RBAC role updated', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update user role', lang);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          {lang === 'lo' ? 'ຜູ້ໃຊ້, ບົດບາດ RBAC & ການແຍກໜ້າທີ່ (SoD)' : 'Users, RBAC Roles & Separation of Duties'}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {lang === 'lo'
            ? 'ກຳນົດບົດບາດ, ພະແນກ ແລະ ຫ້ອງການສຳລັບຜູ້ໃຊ້ແຕ່ລະຄົນ. Super Admin ບໍ່ມີສິດການເງິນ/ເງິນເດືອນໂດຍອັດຕະໂນມັດ (SOD-02) ແລະ Internal Auditor ອ່ານຢ່າງດຽວ (SOD-03).'
            : 'Manage user roles, department scopes, and office assignments. Enforces SOD-02 Super Admin domain isolation and SOD-03 Internal Auditor read-only governance.'}
        </p>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ບັນຊີຜູ້ໃຊ້ໃນລະບົບ' : 'Registered Enterprise Accounts'}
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
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຜູ້ໃຊ້' : 'User'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ບົດບາດ RBAC' : 'RBAC Role'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ພະແນກ' : 'Department'}</th>
                  <th className="px-5 py-3 text-left font-medium">{lang === 'lo' ? 'ຫ້ອງການ' : 'Office'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900 dark:text-white">{u.displayName}</div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-5 py-3.5">
                      <select
                        aria-label={`Role for ${u.email}`}
                        disabled={savingId === u.id}
                        value={u.roleCode}
                        onChange={(e) =>
                          handleUpdateUser(u, {
                            roleCode: e.target.value as RoleCode,
                            officeId: u.officeId,
                            departmentId: u.departmentId,
                          })
                        }
                        className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {ROLE_DEFINITIONS.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.code} — {lang === 'lo' ? r.nameLo : r.nameEn}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-5 py-3.5">
                      <select
                        aria-label={`Department for ${u.email}`}
                        disabled={savingId === u.id}
                        value={u.departmentId ?? ''}
                        onChange={(e) =>
                          handleUpdateUser(u, {
                            roleCode: u.roleCode,
                            officeId: u.officeId,
                            departmentId: e.target.value || null,
                          })
                        }
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">—</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-5 py-3.5">
                      <select
                        aria-label={`Office for ${u.email}`}
                        disabled={savingId === u.id}
                        value={u.officeId ?? ''}
                        onChange={(e) =>
                          handleUpdateUser(u, {
                            roleCode: u.roleCode,
                            officeId: e.target.value || null,
                            departmentId: u.departmentId,
                          })
                        }
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">—</option>
                        {offices.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.code}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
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
    </div>
  );
}
