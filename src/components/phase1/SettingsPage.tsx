import { FormEvent, useEffect, useState } from 'react';
import { Save, SlidersHorizontal } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import { OrganizationRecord } from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';

interface SettingsPageProps {
  lang: Language;
  organization: OrganizationRecord | null;
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

export function SettingsPage({ lang, organization, api, onRefresh }: SettingsPageProps) {
  const [nameLo, setNameLo] = useState(organization?.nameLo ?? 'ບໍລິສັດ LHSE Enterprise');
  const [nameEn, setNameEn] = useState(organization?.nameEn ?? 'LHSE Enterprise');
  const [defaultLanguage, setDefaultLanguage] = useState(organization?.defaultLanguage ?? 'lo');
  const [secondaryLanguage, setSecondaryLanguage] = useState(organization?.secondaryLanguage ?? 'en');
  const [timezone, setTimezone] = useState(organization?.timezone ?? 'Asia/Vientiane');
  const [currency, setCurrency] = useState(organization?.currency ?? 'LAK');
  const [targetHeadcount, setTargetHeadcount] = useState(String(organization?.targetHeadcount ?? 103));
  const [vatRate, setVatRate] = useState(String(organization?.taxConfigJson.vatRatePercent ?? 10));
  const [ssoEmp, setSsoEmp] = useState(String(organization?.taxConfigJson.ssoEmployeePercent ?? 5.5));
  const [ssoEmployer, setSsoEmployer] = useState(String(organization?.taxConfigJson.ssoEmployerPercent ?? 6));
  const [cutoffDay, setCutoffDay] = useState(String(organization?.taxConfigJson.payrollCutoffDay ?? 25));
  const [dateFormat, setDateFormat] = useState(organization?.taxConfigJson.dateFormat ?? 'DD/MM/YYYY');
  const [workingHours, setWorkingHours] = useState(String(organization?.taxConfigJson.workingHoursPerDay ?? 8));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!organization) return;
    setNameLo(organization.nameLo);
    setNameEn(organization.nameEn);
    setDefaultLanguage(organization.defaultLanguage);
    setSecondaryLanguage(organization.secondaryLanguage);
    setTimezone(organization.timezone);
    setCurrency(organization.currency);
    setTargetHeadcount(String(organization.targetHeadcount));
    setVatRate(String(organization.taxConfigJson.vatRatePercent));
    setSsoEmp(String(organization.taxConfigJson.ssoEmployeePercent));
    setSsoEmployer(String(organization.taxConfigJson.ssoEmployerPercent));
    setCutoffDay(String(organization.taxConfigJson.payrollCutoffDay));
    setDateFormat(organization.taxConfigJson.dateFormat);
    setWorkingHours(String(organization.taxConfigJson.workingHoursPerDay));
  }, [organization]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSettings({
        nameLo: nameLo.trim(),
        nameEn: nameEn.trim(),
        defaultLanguage,
        secondaryLanguage,
        timezone,
        currency,
        targetHeadcount: Number(targetHeadcount) || 103,
        taxConfigJson: {
          vatRatePercent: Number(vatRate),
          ssoEmployeePercent: Number(ssoEmp),
          ssoEmployerPercent: Number(ssoEmployer),
          payrollCutoffDay: Number(cutoffDay),
          dateFormat,
          workingHoursPerDay: Number(workingHours),
          pitBracketsLak: organization?.taxConfigJson.pitBracketsLak ?? [
            { upToLak: 1300000, ratePercent: 0 },
            { upToLak: 5000000, ratePercent: 5 },
            { upToLak: 15000000, ratePercent: 10 },
            { upToLak: 25000000, ratePercent: 15 },
            { upToLak: 65000000, ratePercent: 20 },
            { upToLak: null, ratePercent: 25 },
          ],
        },
      });
      await onRefresh();
      await alertSuccess('ບັນທຶກການຕັ້ງຄ່າລະບົບສຳເລັດ', 'Organization settings saved', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save settings', lang);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <SlidersHorizontal className="w-5 h-5 text-[#12365B] dark:text-blue-400" />
              {lang === 'lo' ? 'ຕັ້ງຄ່າອົງກອນ, ພາສີ ແລະ ເງິນເດືອນ' : 'Organization, Tax & Payroll Configuration'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {lang === 'lo'
                ? 'ທຸກຄ່າວັນທີ, ເວລາ (Asia/Vientiane), ສະກຸນເງິນ (LAK), VAT, ປະກັນສັງຄົມ ແລະ ຮອບເງິນເດືອນສາມາດປັບແຕ່ງໄດ້.'
                : 'All date, timezone (Asia/Vientiane), currency (LAK), tax, and payroll rules are configurable without code changes.'}
            </p>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0f3165] text-white disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{lang === 'lo' ? 'ບັນທຶກການຕັ້ງຄ່າ' : 'Save Settings'}</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-slate-800">
            {lang === 'lo' ? 'ຂໍ້ມູນອົງກອນ ແລະ ພາສາ/ເວລາ' : 'Organization & Locale'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊື່ອົງກອນ (ລາວ)' : 'Organization Name (Lao)'}
              </label>
              <input
                required
                value={nameLo}
                onChange={(e) => setNameLo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊື່ອົງກອນ (ອັງກິດ)' : 'Organization Name (English)'}
              </label>
              <input
                required
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ພາສາຫຼັກ' : 'Default Language'}
              </label>
              <select
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="lo">Lao (lo)</option>
                <option value="en">English (en)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ພາສາສຳຮອງ' : 'Secondary Language'}
              </label>
              <select
                value={secondaryLanguage}
                onChange={(e) => setSecondaryLanguage(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="en">English (en)</option>
                <option value="lo">Lao (lo)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ເຂດເວລາ (Timezone)' : 'Timezone'}
              </label>
              <input
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ສະກຸນເງິນຫຼັກ' : 'Currency'}
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="LAK">LAK</option>
                <option value="USD">USD</option>
                <option value="THB">THB</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ແຜນກຳລັງພົນທັງໝົດ' : 'Target Headcount'}
              </label>
              <input
                type="number"
                min={1}
                value={targetHeadcount}
                onChange={(e) => setTargetHeadcount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຮູບແບບວັນທີ' : 'Date Format'}
              </label>
              <input
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-slate-800">
            {lang === 'lo' ? 'ພາສີ, ປະກັນສັງຄົມ ແລະ ກົດເງິນເດືອນ' : 'Tax, Social Security & Payroll Rules'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ອັດຕາອາກອນມູນຄ່າເພີ່ມ VAT (%)' : 'VAT Rate (%)'}
              </label>
              <input
                type="number"
                step="0.1"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ຊົ່ວໂມງເຮັດວຽກ/ມື້' : 'Working Hours / Day'}
              </label>
              <input
                type="number"
                step="0.5"
                value={workingHours}
                onChange={(e) => setWorkingHours(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ປະກັນສັງຄົມ ພະນັກງານ (%)' : 'SSO Employee (%)'}
              </label>
              <input
                type="number"
                step="0.1"
                value={ssoEmp}
                onChange={(e) => setSsoEmp(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ປະກັນສັງຄົມ ນາຍຈ້າງ (%)' : 'SSO Employer (%)'}
              </label>
              <input
                type="number"
                step="0.1"
                value={ssoEmployer}
                onChange={(e) => setSsoEmployer(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ວັນຕັດຍອດເງິນເດືອນປະຈຳເດືອນ (1–31)' : 'Monthly Payroll Cutoff Day (1–31)'}
              </label>
              <input
                type="number"
                min={1}
                max={31}
                value={cutoffDay}
                onChange={(e) => setCutoffDay(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </section>
      </div>
    </form>
  );
}
