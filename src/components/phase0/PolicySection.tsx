import { useState } from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { Language, LHSE_DEPARTMENTS, LHSE_OFFICES } from '../../phase0/blueprintData';
import {
  ROLE_DEFINITIONS,
  PERMISSION_CATALOG,
  RoleCode,
  PermissionCode,
  evaluateAccessPolicy,
} from '../../phase0/policyEngine';

interface PolicySectionProps {
  lang: Language;
}

export function PolicySection({ lang }: PolicySectionProps) {
  const [role, setRole] = useState<RoleCode>('SUPER_ADMIN');
  const [permission, setPermission] = useState<PermissionCode>('payroll.approve');
  const [actorDept, setActorDept] = useState('DEV');
  const [resourceDept, setResourceDept] = useState('ADM-FIN');
  const [actorOffice, setActorOffice] = useState('VTE-HQ');
  const [resourceOffice, setResourceOffice] = useState('VTE-HQ');
  const [mfaVerified, setMfaVerified] = useState(true);
  const [isSelfApproval, setIsSelfApproval] = useState(false);
  const [samePayrollPreparer, setSamePayrollPreparer] = useState(false);

  const evaluation = evaluateAccessPolicy({
    role,
    permission,
    actorUserId: 'actor-1',
    resourceOwnerUserId: isSelfApproval ? 'actor-1' : 'owner-2',
    actorDepartmentCode: actorDept,
    resourceDepartmentCode: resourceDept,
    actorOfficeCode: actorOffice,
    resourceOfficeCode: resourceOffice,
    isSelfApprovalAttempt: isSelfApproval,
    sameActorPreparedPayroll: samePayrollPreparer,
    mfaVerified,
  });

  const keyColumns: PermissionCode[] = [
    'employee.manage',
    'leave.approve.department',
    'payroll.prepare',
    'payroll.approve',
    'finance.post',
    'procurement.approve',
    'flyash.approve',
    'document.read.confidential',
    'audit.read',
    'system.manage',
  ];

  return (
    <div className="space-y-6">
      {/* Live Policy & SoD Simulator */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="mb-5">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {lang === 'lo'
              ? 'ຕົວທົດສອບນະໂຍບາຍ RBAC / ABAC & Separation of Duties (SoD)'
              : 'Interactive RBAC / ABAC & Separation of Duties Simulator'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'lo'
              ? 'ທົດສອບກົດເກນຄວາມປອດໄພ Deny-by-Default ຈາກ policyEngine.ts ທີ່ຜ່ານ Unit Tests (ເຊັ່ນ Super Admin ຕ້ອງຖືກປະຕິເສດ payroll.approve ແລະ finance.post)'
              : 'Test the unit-tested deny-by-default policy engine live (e.g., verify Super Admin is blocked from payroll.approve & finance.post, and Internal Auditor is read-only).'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="sim-role" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {lang === 'lo' ? 'ບົດບາດຜູ້ໃຊ້ (Role)' : 'Actor Role'}
            </label>
            <select
              id="sim-role"
              value={role}
              onChange={(e) => setRole(e.target.value as RoleCode)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
            >
              {ROLE_DEFINITIONS.map((r) => (
                <option key={r.code} value={r.code}>
                  {lang === 'lo' ? `${r.nameLo} (${r.code})` : `${r.nameEn} (${r.code})`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-perm" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {lang === 'lo' ? 'ສິດທີ່ຮ້ອງຂໍ (Permission)' : 'Requested Permission'}
            </label>
            <select
              id="sim-perm"
              value={permission}
              onChange={(e) => setPermission(e.target.value as PermissionCode)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono"
            >
              {PERMISSION_CATALOG.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} ({p.module})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-actor-scope" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {lang === 'lo' ? 'ພະແນກ / ຫ້ອງການຜູ້ໃຊ້' : 'Actor Dept / Office'}
            </label>
            <div className="flex gap-2">
              <select
                id="sim-actor-scope"
                aria-label="Actor department"
                value={actorDept}
                onChange={(e) => setActorDept(e.target.value)}
                className="w-1/2 px-2 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              >
                {LHSE_DEPARTMENTS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.code}
                  </option>
                ))}
              </select>
              <select
                aria-label="Actor office"
                value={actorOffice}
                onChange={(e) => setActorOffice(e.target.value)}
                className="w-1/2 px-2 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              >
                {LHSE_OFFICES.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.code}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sim-res-scope" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {lang === 'lo' ? 'ພະແນກ / ຫ້ອງການຂໍ້ມູນເປົ້າໝາຍ' : 'Target Record Dept / Office'}
            </label>
            <div className="flex gap-2">
              <select
                id="sim-res-scope"
                aria-label="Target department"
                value={resourceDept}
                onChange={(e) => setResourceDept(e.target.value)}
                className="w-1/2 px-2 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              >
                {LHSE_DEPARTMENTS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.code}
                  </option>
                ))}
              </select>
              <select
                aria-label="Target office"
                value={resourceOffice}
                onChange={(e) => setResourceOffice(e.target.value)}
                className="w-1/2 px-2 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              >
                {LHSE_OFFICES.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.code}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Toggle Flags */}
        <div className="mt-4 flex flex-wrap items-center gap-6 text-xs text-slate-700 dark:text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={mfaVerified}
              onChange={(e) => setMfaVerified(e.target.checked)}
              className="rounded border-slate-300 text-[#123B78] focus:ring-[#2563EB]"
            />
            <span>{lang === 'lo' ? 'ຢືນຢັນ MFA (TOTP) ແລ້ວ' : 'MFA (TOTP) Verified'}</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isSelfApproval}
              onChange={(e) => setIsSelfApproval(e.target.checked)}
              className="rounded border-slate-300 text-[#123B78] focus:ring-[#2563EB]"
            />
            <span>{lang === 'lo' ? 'ຈຳລອງການອະນຸມັດຄຳຂໍຂອງຕົນເອງ (SOD-01)' : 'Simulate Self-Approval Attempt (SOD-01)'}</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={samePayrollPreparer}
              onChange={(e) => setSamePayrollPreparer(e.target.checked)}
              className="rounded border-slate-300 text-[#123B78] focus:ring-[#2563EB]"
            />
            <span>{lang === 'lo' ? 'ຜູ້ຈັດກຽມເງິນເດືອນຄົນດຽວກັນ (SOD-04)' : 'Same Actor Prepared Payroll (SOD-04)'}</span>
          </label>
        </div>

        {/* Evaluation Output */}
        <div
          data-testid="policy-result"
          className={`mt-5 p-4 rounded-lg border flex items-start gap-3 ${
            evaluation.allowed
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
              : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
          }`}
        >
          {evaluation.allowed ? (
            <ShieldCheck className="w-5 h-5 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-[#DC2626] dark:text-red-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold">
              <span className={evaluation.allowed ? 'text-[#059669] dark:text-emerald-400' : 'text-[#DC2626] dark:text-red-400'}>
                {evaluation.allowed ? 'ALLOWED' : 'DENIED'}
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-slate-700 dark:text-slate-300">{evaluation.policyRef}</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400">{evaluation.reasonCode}</span>
            </div>
            <p className="text-sm text-slate-900 dark:text-white mt-1">
              {lang === 'lo' ? evaluation.messageLo : evaluation.messageEn}
            </p>
          </div>
        </div>
      </section>

      {/* Role x Permission Matrix Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-6 pb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ຕາຕະລາງບົດບາດ ແລະ ສິດການເຂົ້າເຖິງ (13 ບົດບາດ)' : 'Role × Key Permission Matrix (13 Roles)'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'lo'
              ? 'ALLOW = ໄດ້ຮັບສິດຕາມຂອບເຂດ · — = ປະຕິເສດໂດຍຄ່າເລີ່ມຕົ້ນ · SoD-X = ຖືກບລັອກໂດຍກົດການແຍກໜ້າທີ່'
              : 'ALLOW = Permitted in scope · — = Denied by default · SoD-X = Explicitly blocked by Separation of Duties'}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-4 font-medium min-w-[190px]">{lang === 'lo' ? 'ບົດບາດ' : 'Role'}</th>
                <th className="py-2.5 px-2 font-medium">{lang === 'lo' ? 'ຂອບເຂດ' : 'Scope'}</th>
                {keyColumns.map((col) => (
                  <th key={col} className="py-2.5 px-2 font-mono font-medium whitespace-nowrap">
                    {col.replace('.department', '.dept').replace('.confidential', '.conf')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {ROLE_DEFINITIONS.map((r) => (
                <tr key={r.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {lang === 'lo' ? r.nameLo : r.nameEn}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {r.code}{r.isPrivileged ? ' · MFA' : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {r.defaultScope}
                  </td>
                  {keyColumns.map((perm) => {
                    const check = evaluateAccessPolicy({
                      role: r.code,
                      permission: perm,
                      actorUserId: 'a1',
                      resourceOwnerUserId: 'a2',
                      actorDepartmentCode: 'ADM-FIN',
                      resourceDepartmentCode: 'ADM-FIN',
                      actorOfficeCode: 'VTE-HQ',
                      resourceOfficeCode: 'VTE-HQ',
                      mfaVerified: true,
                    });
                    const isSod =
                      check.reasonCode === 'DENY_SOD_SUPER_ADMIN_ISOLATION' ||
                      check.reasonCode === 'DENY_SOD_AUDITOR_READ_ONLY';
                    return (
                      <td key={perm} className="py-2.5 px-2 font-mono whitespace-nowrap">
                        {check.allowed ? (
                          <span className="font-semibold text-[#059669] dark:text-emerald-400">ALLOW</span>
                        ) : isSod ? (
                          <span className="font-semibold text-[#DC2626] dark:text-red-400">SoD-X</span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
