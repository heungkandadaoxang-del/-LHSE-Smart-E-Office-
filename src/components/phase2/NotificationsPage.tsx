import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bell, CheckCheck, CheckCircle2, Megaphone, ShieldAlert, X } from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  DepartmentRecord,
  NotificationCategory,
  NotificationRecord,
  NotificationSeverity,
  OfficeRecord,
} from '../../phase1/types';
import { EnterpriseRoute } from '../../config/navigation';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess } from '../../services/alertService';
import { KpiCard, PageHeader, SectionCard } from '../ui/EnterprisePrimitives';

interface NotificationsPageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onNavigate: (route: EnterpriseRoute) => void;
  onRefresh: () => Promise<void>;
}

const CATEGORIES: NotificationCategory[] = ['WORKFLOW', 'CORRESPONDENCE', 'DOCUMENT', 'MEETING', 'SECURITY', 'SYSTEM'];

export function NotificationsPage({
  lang,
  offices,
  departments,
  api,
  onNavigate,
  onRefresh,
}: NotificationsPageProps) {
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [readFilter, setReadFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | NotificationCategory>('ALL');
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Broadcast form
  const [category, setCategory] = useState<NotificationCategory>('SYSTEM');
  const [severity, setSeverity] = useState<NotificationSeverity>('INFO');
  const [departmentId, setDepartmentId] = useState('');
  const [officeId, setOfficeId] = useState('');
  const [titleLo, setTitleLo] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [messageLo, setMessageLo] = useState('');
  const [messageEn, setMessageEn] = useState('');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await api.listNotifications());
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const unreadCount = items.filter((n) => !n.isRead).length;
  const urgentCount = items.filter((n) => n.severity === 'URGENT' || n.severity === 'WARNING').length;
  const securityCount = items.filter((n) => n.category === 'SECURITY').length;

  const filtered = useMemo(() => {
    return items.filter((n) => {
      if (readFilter === 'UNREAD' && n.isRead) return false;
      if (categoryFilter !== 'ALL' && n.category !== categoryFilter) return false;
      return true;
    });
  }, [items, readFilter, categoryFilter]);

  const handleMarkRead = async (id: string) => {
    try {
      await api.markNotificationRead(id);
      await loadNotifications();
      await onRefresh();
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to mark notification read', lang);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      await loadNotifications();
      await onRefresh();
      await alertSuccess('ອ່ານແຈ້ງເຕືອນທັງໝົດແລ້ວ', 'All notifications marked as read', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to update notifications', lang);
    }
  };

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createNotification({
        category,
        severity,
        departmentId: departmentId || null,
        officeId: officeId || null,
        titleLo: titleLo.trim(),
        titleEn: titleEn.trim() || titleLo.trim(),
        messageLo: messageLo.trim(),
        messageEn: messageEn.trim() || messageLo.trim(),
        targetRoute: 'notifications',
      });
      setShowBroadcast(false);
      setTitleLo('');
      setTitleEn('');
      setMessageLo('');
      setMessageEn('');
      await loadNotifications();
      await onRefresh();
      await alertSuccess('ສົ່ງແຈ້ງເຕືອນອົງກອນສຳເລັດ', 'Enterprise notification dispatched', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to send notification', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const isValidRoute = (route: string): route is EnterpriseRoute =>
    [
      'dashboard',
      'workflows',
      'notifications',
      'employees',
      'organization',
      'correspondence',
      'document-vault',
      'meetings',
      'iam',
      'audit',
      'security-verification',
      'reporting',
      'settings',
      'architecture',
    ].includes(route);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 01 · ສູນແຈ້ງເຕືອນອົງກອນ (PHASE 2)' : 'GROUP 01 · NOTIFICATION CENTER (PHASE 2)'}
        title={lang === 'lo' ? 'ສູນແຈ້ງເຕືອນ & ຂ່າວສານພາຍໃນ' : 'Enterprise Notification Center'}
        description={
          lang === 'lo'
            ? 'ຕິດຕາມການແຈ້ງເຕືອນຄຳຂໍອະນຸມັດ, ໜັງສືເຂົ້າ-ອອກ, ກອງປະຊຸມ ແລະ ເຫດການຄວາມປອດໄພ (ແຍກສິດສະເພາະຜູ້ຮັບແຕ່ລະຄົນ).'
            : 'Real-time recipient-scoped notifications across approvals, correspondence, meetings, and security alerts with strict ownership isolation.'
        }
        actions={
          <>
            <button
              type="button"
              disabled={unreadCount === 0}
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCheck className="w-4 h-4" />
              <span>{lang === 'lo' ? 'ໝາຍວ່າອ່ານທັງໝົດ' : 'Mark All Read'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowBroadcast(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap"
            >
              <Megaphone className="w-4 h-4" />
              <span>{lang === 'lo' ? 'ສົ່ງແຈ້ງເຕືອນໃໝ່' : 'Send Announcement'}</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ແຈ້ງເຕືອນທັງໝົດ' : 'Total Notifications'}
          value={items.length}
          icon={Bell}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຍັງບໍ່ໄດ້ອ່ານ (UNREAD)' : 'Unread Alerts'}
          value={unreadCount}
          icon={CheckCircle2}
          tone="accent"
        />
        <KpiCard
          label={lang === 'lo' ? 'ສຳຄັນ / ດ່ວນ' : 'Warning / Urgent'}
          value={urgentCount}
          icon={ShieldAlert}
          tone="warning"
        />
        <KpiCard
          label={lang === 'lo' ? 'ຄວາມປອດໄພ (SECURITY)' : 'Security Events'}
          value={securityCount}
          icon={ShieldAlert}
          tone="success"
        />
      </div>

      <SectionCard
        title={lang === 'lo' ? 'ກ່ອງຂໍ້ຄວາມແຈ້ງເຕືອນຂອງທ່ານ' : 'Your Scoped Notification Feed'}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | NotificationCategory)}
              className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">{lang === 'lo' ? 'ທຸກໝວດໝູ່' : 'All Categories'}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['ALL', 'UNREAD'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setReadFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    readFilter === tab
                      ? 'bg-white dark:bg-slate-700 text-[#12365B] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab === 'ALL'
                    ? lang === 'lo'
                      ? 'ທັງໝົດ'
                      : 'All'
                    : lang === 'lo'
                      ? 'ຍັງບໍ່ອ່ານ'
                      : 'Unread'}
                </button>
              ))}
            </div>
          </div>
        }
        noPadding
      >
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ບໍ່ມີລາຍການແຈ້ງເຕືອນ' : 'No notifications to display.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((n) => (
              <article
                key={n.id}
                className={`p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
                  !n.isRead ? 'bg-sky-50/40 dark:bg-sky-950/15' : ''
                }`}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono">
                    <span
                      className={
                        n.severity === 'URGENT'
                          ? 'text-[#DC2626] font-semibold'
                          : n.severity === 'WARNING'
                            ? 'text-[#D97706] font-semibold'
                            : 'text-[#2879C5] dark:text-sky-400 font-semibold'
                      }
                    >
                      {n.category} · {n.severity}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500 tabular-nums">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                    {!n.isRead && (
                      <span className="text-[10px] font-semibold text-[#12365B] dark:text-sky-300">
                        • NEW
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {lang === 'lo' ? n.titleLo : n.titleEn}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {lang === 'lo' ? n.messageLo : n.messageEn}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {lang === 'lo' ? 'ໝາຍວ່າອ່ານແລ້ວ' : 'Mark Read'}
                    </button>
                  )}
                  {n.targetRoute && n.targetRoute !== 'notifications' && isValidRoute(n.targetRoute) && (
                    <button
                      type="button"
                      onClick={() => onNavigate(n.targetRoute as EnterpriseRoute)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#12365B]/10 text-[#12365B] dark:bg-sky-500/15 dark:text-sky-300 hover:bg-[#12365B]/15 whitespace-nowrap"
                    >
                      <span>{lang === 'lo' ? 'ເປີດໜ້າ' : 'Open'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Broadcast Modal */}
      {showBroadcast && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ສົ່ງແຈ້ງເຕືອນອົງກອນ' : 'Send Enterprise Announcement'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowBroadcast(false)}
        >
          <form
            onSubmit={handleBroadcast}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ສົ່ງແຈ້ງເຕືອນ / ປະກາດອົງກອນ' : 'Send Enterprise Announcement'}
              </h2>
              <button type="button" onClick={() => setShowBroadcast(false)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ໝວດໝູ່' : 'Category'}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as NotificationCategory)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລະດັບຄວາມສຳຄັນ' : 'Severity'}
                </label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as NotificationSeverity)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="INFO">INFO</option>
                  <option value="WARNING">WARNING</option>
                  <option value="URGENT">URGENT</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເປົ້າໝາຍພະແນກ (ວ່າງ=ທຸກພະແນກ)' : 'Target Department (Blank=All)'}
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? 'ທຸກພະແນກ' : 'All Departments'}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເປົ້າໝາຍຫ້ອງການ (ວ່າງ=ທຸກຫ້ອງການ)' : 'Target Office (Blank=All)'}
                </label>
                <select
                  value={officeId}
                  onChange={(e) => setOfficeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{lang === 'lo' ? 'ທຸກຫ້ອງການ' : 'All Offices'}</option>
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫົວຂໍ້ (ລາວ) *' : 'Title (Lao) *'}
                </label>
                <input
                  required
                  value={titleLo}
                  onChange={(e) => setTitleLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫົວຂໍ້ (ອັງກິດ)' : 'Title (English)'}
                </label>
                <input
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຂໍ້ຄວາມ (ລາວ) *' : 'Message (Lao) *'}
                </label>
                <textarea
                  required
                  rows={2}
                  value={messageLo}
                  onChange={(e) => setMessageLo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຂໍ້ຄວາມ (ອັງກິດ)' : 'Message (English)'}
                </label>
                <textarea
                  rows={2}
                  value={messageEn}
                  onChange={(e) => setMessageEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowBroadcast(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ສົ່ງແຈ້ງເຕືອນ' : 'Send Announcement'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
