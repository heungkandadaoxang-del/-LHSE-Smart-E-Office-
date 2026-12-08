import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  History,
  Lock,
  Mail,
  Phone,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  DepartmentRecord,
  EmployeeAssignmentRecord,
  EmployeeRecord,
  OfficeRecord,
} from '../../phase1/types';
import {
  calculateTenureYears,
  evaluateEmployeeProfileCompleteness,
} from '../../phase3/employeeAiAnalytics';
import { EmployeePrivateProfileRecord } from '../../phase3/types';
import { EnterpriseApi } from '../../services/apiClient';
import { StatusText } from '../ui/EnterprisePrimitives';

interface EmployeeDetailInspectorProps {
  lang: Language;
  employee: EmployeeRecord | null;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  employees: EmployeeRecord[];
  api: EnterpriseApi;
}

export function EmployeeDetailInspector({
  lang,
  employee,
  offices,
  departments,
  employees,
  api,
}: EmployeeDetailInspectorProps) {
  const [assignments, setAssignments] = useState<EmployeeAssignmentRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [privateProfile, setPrivateProfile] = useState<EmployeePrivateProfileRecord | null>(null);
  const [privateProfileRestricted, setPrivateProfileRestricted] = useState(false);

  useEffect(() => {
    if (!employee) {
      setAssignments([]);
      setPrivateProfile(null);
      setPrivateProfileRestricted(false);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setPrivateProfile(null);
    setPrivateProfileRestricted(false);

    api
      .getEmployeeAssignments(employee.id)
      .then((rows) => {
        if (!cancelled) setAssignments(rows);
      })
      .catch(() => {
        if (!cancelled) setAssignments([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });

    api
      .getEmployeePrivateProfile(employee.id, false)
      .then((prof) => {
        if (!cancelled) {
          setPrivateProfile(prof && !('empty' in prof) ? prof : null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPrivateProfile(null);
          setPrivateProfileRestricted(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [employee?.id, api]);

  if (!employee) {
    return (
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
        <UserRound className="w-8 h-8 text-slate-400 mx-auto" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          {lang === 'lo' ? 'ເລືອກພະນັກງານເພື່ອເບິ່ງລາຍລະອຽດ' : 'Select an employee to inspect details'}
        </p>
        <p className="text-xs text-slate-500">
          {lang === 'lo'
            ? 'ຄລິກແຖວພະນັກງານດ້ານຊ້າຍ ເພື່ອເບິ່ງຂໍ້ມູນສ່ວນຕົວ, ຄວາມຄົບຖ້ວນຂອງຂໍ້ມູນ ແລະ ປະຫວັດການຍ້າຍຕຳແໜ່ງ.'
            : 'Click any row on the left to review full profile metadata, completeness checklist, and assignment history.'}
        </p>
      </div>
    );
  }

  const office = offices.find((o) => o.id === employee.officeId);
  const dept = departments.find((d) => d.id === employee.departmentId);
  const manager = employee.reportingManagerId
    ? employees.find((e) => e.id === employee.reportingManagerId)
    : null;
  const completeness = evaluateEmployeeProfileCompleteness(employee);
  const tenureYears = calculateTenureYears(employee.hireDate);
  const eligibleArt57 = tenureYears >= 1;

  const checklistItems = [
    { key: 'email' as const, labelLo: 'ອີເມວອົງກອນ', labelEn: 'Work Email' },
    { key: 'phone' as const, labelLo: 'ເບີໂທລະສັບ', labelEn: 'Phone Number' },
    { key: 'photo' as const, labelLo: 'ຮູບ 3×4 cm', labelEn: '3×4 cm Photo' },
    { key: 'hireDate' as const, labelLo: 'ວັນທີເລີ່ມວຽກ', labelEn: 'Hire Date' },
    { key: 'manager' as const, labelLo: 'ຜູ້ບັງຄັບບັນຊາ', labelEn: 'Reporting Manager' },
  ];

  return (
    <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Header Identity Strip */}
      <div className="p-5 border-b border-slate-200/80 dark:border-slate-800 flex items-start gap-4">
        <div className="w-[66px] h-[88px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
          {employee.photoDataUrl ? (
            <img
              src={employee.photoDataUrl}
              alt={`${employee.employeeCode} ${employee.fullNameEn}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="font-mono text-sm font-bold text-[#12365B] dark:text-sky-300">
              {employee.employeeCode.slice(-3)}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-mono font-semibold text-[#2879C5] dark:text-sky-400">
              {employee.employeeCode}
            </span>
            <StatusText status={employee.status} />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
            {employee.fullNameLo}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {employee.fullNameEn}
          </p>
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300 pt-0.5">
            {lang === 'lo' ? employee.positionLo : employee.positionEn}
          </p>
        </div>
      </div>

      {/* Core Metadata */}
      <div className="p-5 border-b border-slate-200/80 dark:border-slate-800 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-0.5">
            <div className="text-slate-500 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຫ້ອງການ' : 'Office'}</span>
            </div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {office ? `${office.code} · ${lang === 'lo' ? office.nameLo : office.nameEn}` : '—'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-slate-500 flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ພະແນກ' : 'Department'}</span>
            </div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {dept ? `${dept.code} · ${lang === 'lo' ? dept.nameLo : dept.nameEn}` : '—'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-slate-500 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ອີເມວ' : 'Email'}</span>
            </div>
            <div className="font-mono text-slate-800 dark:text-slate-200 break-all">
              {employee.email || '—'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-slate-500 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ເບີໂທ' : 'Phone'}</span>
            </div>
            <div className="font-mono text-slate-800 dark:text-slate-200">
              {employee.phone || '—'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-slate-500 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ວັນທີເລີ່ມວຽກ / ອາຍຸງານ' : 'Hire Date / Tenure'}</span>
            </div>
            <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {employee.hireDate || '—'} · {tenureYears} {lang === 'lo' ? 'ປີ' : 'yrs'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-slate-500 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5" />
              <span>{lang === 'lo' ? 'ຜູ້ບັງຄັບບັນຊາ' : 'Reporting Manager'}</span>
            </div>
            <div className="text-slate-900 dark:text-slate-100">
              {manager
                ? `${manager.employeeCode} · ${lang === 'lo' ? manager.fullNameLo : manager.fullNameEn}`
                : '—'}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-slate-500">
            {lang === 'lo' ? 'ສິດພັກປະຈຳປີ (ມາດຕາ 57 ກົດໝາຍແຮງງານ)' : 'Annual Leave Eligibility (Art. 57)'}
          </span>
          <span
            className={`font-medium ${
              eligibleArt57
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {eligibleArt57
              ? lang === 'lo'
                ? 'ຄົບເງື່ອນໄຂ (>= 1 ປີ)'
                : 'Eligible (>= 1 yr)'
              : lang === 'lo'
                ? 'ຍັງບໍ່ຄົບ 1 ປີ (< 1 ປີ)'
                : 'Under 1 year'}
          </span>
        </div>
      </div>

      {/* Data Completeness Checklist */}
      <div className="p-5 border-b border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-900 dark:text-white">
            {lang === 'lo' ? 'ຄວາມຄົບຖ້ວນຂອງຂໍ້ມູນ HR' : 'HR Profile Readiness'}
          </span>
          <span className="font-mono font-bold tabular-nums text-[#12365B] dark:text-sky-400">
            {completeness.scorePercent}%
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full ${
              completeness.isComplete ? 'bg-emerald-600' : 'bg-[#2879C5]'
            }`}
            style={{ width: `${completeness.scorePercent}%` }}
          />
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1">
          {checklistItems.map((item) => {
            const missing = completeness.missingFields.includes(item.key);
            return (
              <div key={item.key} className="flex items-center gap-1.5">
                {missing ? (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                <span
                  className={
                    missing
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }
                >
                  {lang === 'lo' ? item.labelLo : item.labelEn}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Admin-Approved Confidential HR: Mass Organizations & Demographics */}
      {!privateProfileRestricted && (
        <div className="p-5 border-b border-slate-200/80 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                {lang === 'lo'
                  ? 'ຂໍ້ມູນອົງການຈັດຕັ້ງ & ພື້ນຖານ (HR ລັບ)'
                  : 'Mass Organizations & Demographics (Confidential HR)'}
              </span>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
            {[
              { labelLo: 'ຊົນເຜົ່າ', labelEn: 'Ethnicity', value: privateProfile?.ethnicity },
              { labelLo: 'ສາສະໜາ', labelEn: 'Religion', value: privateProfile?.religion },
              { labelLo: 'ກຳມະບານ', labelEn: 'Trade Union', value: privateProfile?.tradeUnion },
              { labelLo: 'ຊາວໜຸ່ມ', labelEn: 'Youth Union', value: privateProfile?.youthUnion },
              { labelLo: 'ແມ່ຍິງ', labelEn: 'Women Union', value: privateProfile?.womenUnion },
              { labelLo: 'ພັກສຳຮອງ', labelEn: 'Reserve Party', value: privateProfile?.partyReserve },
              { labelLo: 'ພັກສົມບູນ', labelEn: 'Full Party', value: privateProfile?.partyFull },
            ].map((field) => (
              <div key={field.labelEn} className="space-y-0.5">
                <div className="text-[11px] text-slate-500">
                  {lang === 'lo' ? field.labelLo : field.labelEn}
                </div>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  {field.value && field.value.trim() ? field.value : '—'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assignment & Transfer History */}
      <div className="p-5 space-y-2.5 text-xs">
        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-[#2879C5]" />
          <span>{lang === 'lo' ? 'ປະຫວັດຕຳແໜ່ງ & ການຍ້າຍ' : 'Assignment & Transfer History'}</span>
        </div>
        {loadingHistory ? (
          <p className="text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດປະຫວັດ...' : 'Loading history...'}</p>
        ) : assignments.length === 0 ? (
          <p className="text-slate-500">
            {lang === 'lo' ? 'ຍັງບໍ່ມີປະຫວັດການຍ້າຍເພີ່ມເຕີມ' : 'No additional transfer records.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {assignments.slice(0, 5).map((item) => (
              <li key={item.id} className="py-2 space-y-0.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-[#12365B] dark:text-sky-400">
                    {item.changeType}
                  </span>
                  <span className="text-slate-500 tabular-nums">{item.effectiveDate}</span>
                </div>
                <div className="text-slate-800 dark:text-slate-200">
                  {lang === 'lo' ? item.positionLo : item.positionEn}
                </div>
                {item.reason && <div className="text-slate-500">{item.reason}</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
