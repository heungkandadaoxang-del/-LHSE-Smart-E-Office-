import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileEdit,
  MapPin,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Language } from '../../phase0/blueprintData';
import {
  DepartmentRecord,
  MeetingActionItem,
  MeetingRecord,
  MeetingStatus,
  MeetingType,
  OfficeRecord,
} from '../../phase1/types';
import { EnterpriseApi } from '../../services/apiClient';
import { alertError, alertSuccess, confirmDelete } from '../../services/alertService';
import { KpiCard, PageHeader, SectionCard, StatusText } from '../ui/EnterprisePrimitives';

interface MeetingsPageProps {
  lang: Language;
  offices: OfficeRecord[];
  departments: DepartmentRecord[];
  api: EnterpriseApi;
  onRefresh: () => Promise<void>;
}

const MEETING_TYPES: MeetingType[] = ['EXECUTIVE', 'DEPARTMENT', 'PROJECT', 'AUDIT', 'OPERATIONS'];

export function MeetingsPage({
  lang,
  offices,
  departments,
  api,
  onRefresh,
}: MeetingsPageProps) {
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | MeetingStatus>('ALL');
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Create form
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [titleLo, setTitleLo] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [meetingType, setMeetingType] = useState<MeetingType>('DEPARTMENT');
  const [scheduledStart, setScheduledStart] = useState('2026-12-08 09:00');
  const [scheduledEnd, setScheduledEnd] = useState('2026-12-08 10:30');
  const [location, setLocation] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [chairpersonName, setChairpersonName] = useState('');
  const [attendeesText, setAttendeesText] = useState('');
  const [agenda, setAgenda] = useState('');

  // Minutes editor modal
  const [editingMeeting, setEditingMeeting] = useState<MeetingRecord | null>(null);
  const [editStatus, setEditStatus] = useState<MeetingStatus>('SCHEDULED');
  const [editMinutes, setEditMinutes] = useState('');
  const [editItems, setEditItems] = useState<MeetingActionItem[]>([]);
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskOwner, setNewTaskOwner] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o])), [offices]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const loadMeetings = useCallback(async () => {
    setLoading(true);
    try {
      setMeetings(await api.listMeetings());
    } catch {
      setMeetings([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings]);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return meetings;
    return meetings.filter((m) => m.status === statusFilter);
  }, [meetings, statusFilter]);

  const scheduledCount = meetings.filter((m) => m.status === 'SCHEDULED' || m.status === 'IN_PROGRESS').length;
  const completedCount = meetings.filter((m) => m.status === 'COMPLETED').length;
  const openActionItemsCount = meetings.reduce(
    (sum, m) => sum + (m.actionItemsJson ?? []).filter((i) => !i.done).length,
    0,
  );

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createMeeting({
        officeId: officeId || offices[0]?.id,
        departmentId: departmentId || departments[0]?.id,
        titleLo: titleLo.trim(),
        titleEn: titleEn.trim() || titleLo.trim(),
        meetingType,
        scheduledStart: scheduledStart.trim(),
        scheduledEnd: scheduledEnd.trim(),
        location: location.trim(),
        meetingUrl: meetingUrl.trim(),
        chairpersonName: chairpersonName.trim(),
        attendeesText: attendeesText.trim(),
        agenda: agenda.trim(),
      });
      setShowCreate(false);
      setTitleLo('');
      setTitleEn('');
      setLocation('');
      setMeetingUrl('');
      setChairpersonName('');
      setAttendeesText('');
      setAgenda('');
      await loadMeetings();
      await onRefresh();
      await alertSuccess('ນັດໝາຍກອງປະຊຸມສຳເລັດ', 'Meeting scheduled successfully', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Failed to schedule meeting', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const openMinutesModal = (m: MeetingRecord) => {
    setEditingMeeting(m);
    setEditStatus(m.status);
    setEditMinutes(m.minutes ?? '');
    setEditItems(m.actionItemsJson ? [...m.actionItemsJson] : []);
    setNewTaskText('');
    setNewTaskOwner('');
    setNewTaskDue('');
  };

  const addActionItem = () => {
    if (newTaskText.trim().length < 2 || newTaskOwner.trim().length < 1) return;
    setEditItems((prev) => [
      ...prev,
      {
        id: `ai-${Date.now()}`,
        task: newTaskText.trim(),
        owner: newTaskOwner.trim(),
        dueDate: newTaskDue.trim(),
        done: false,
      },
    ]);
    setNewTaskText('');
    setNewTaskOwner('');
    setNewTaskDue('');
  };

  const handleSaveMinutes = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingMeeting) return;
    setSubmitting(true);
    try {
      await api.updateMeeting(editingMeeting.id, {
        status: editStatus,
        minutes: editMinutes.trim(),
        actionItemsJson: editItems,
      });
      setEditingMeeting(null);
      await loadMeetings();
      await onRefresh();
      await alertSuccess('ບັນທຶກລາຍລະອຽດກອງປະຊຸມສຳເລັດ', 'Meeting minutes & action items saved', lang);
    } catch (err) {
      await alertError(err instanceof Error ? err.message : 'Unable to save meeting updates', lang);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (m: MeetingRecord) => {
    await confirmDelete(async () => {
      await api.deleteMeeting(m.id);
      await loadMeetings();
      await onRefresh();
    }, lang);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={lang === 'lo' ? 'ກຸ່ມ 11 · ການສື່ສານ ແລະ ຮ່ວມມື (PHASE 2)' : 'GROUP 11 · COLLABORATION (PHASE 2)'}
        title={lang === 'lo' ? 'ລະບົບຈັດການກອງປະຊຸມ & ບົດບັນທຶກ' : 'Meeting Management & Minutes'}
        description={
          lang === 'lo'
            ? 'ນັດໝາຍກອງປະຊຸມລະຫວ່າງສຳນັກງານໃຫຍ່ວຽງຈັນ ແລະ ຫ້ອງການຫົງສາ, ບັນທຶກວາລະ, ມະຕິກອງປະຊຸມ ແລະ ຕິດຕາມ Action Items.'
            : 'Schedule cross-office meetings between VTE-HQ and HSA-OFFICE, capture formal minutes, and track department action items.'
        }
        actions={
          <button
            type="button"
            onClick={() => {
              setOfficeId(offices[0]?.id ?? '');
              setDepartmentId(departments[0]?.id ?? '');
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] hover:bg-[#0D2744] text-white whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'lo' ? 'ນັດໝາຍກອງປະຊຸມໃໝ່' : 'Schedule Meeting'}</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={lang === 'lo' ? 'ກອງປະຊຸມທັງໝົດ' : 'Total Meetings'}
          value={meetings.length}
          icon={Calendar}
          tone="primary"
        />
        <KpiCard
          label={lang === 'lo' ? 'ກຳລັງຈະມາເຖິງ / ດຳເນີນຢູ່' : 'Scheduled / In Progress'}
          value={scheduledCount}
          icon={Clock}
          tone="accent"
        />
        <KpiCard
          label={lang === 'lo' ? 'ສຳເລັດແລ້ວ (COMPLETED)' : 'Completed Meetings'}
          value={completedCount}
          icon={CheckCircle2}
          tone="success"
        />
        <KpiCard
          label={lang === 'lo' ? 'Action Items ຄ້າງດຳເນີນ' : 'Open Action Items'}
          value={openActionItemsCount}
          icon={ClipboardList}
          tone="warning"
        />
      </div>

      <SectionCard
        title={lang === 'lo' ? 'ຕາຕະລາງກອງປະຊຸມອົງກອນ' : 'Enterprise Meeting Schedule'}
        action={
          <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['ALL', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const).map((tab) => (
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
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{lang === 'lo' ? 'ກຳລັງໂຫຼດ...' : 'Loading...'}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'lo' ? 'ບໍ່ມີລາຍການກອງປະຊຸມໃນສະຖານະນີ້' : 'No meetings match this filter.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((m) => {
              const dept = deptMap.get(m.departmentId);
              const office = officeMap.get(m.officeId);
              const doneItems = (m.actionItemsJson ?? []).filter((i) => i.done).length;
              const totalItems = (m.actionItemsJson ?? []).length;
              return (
                <article key={m.id} className="p-5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-slate-500">
                      <span className="font-semibold text-[#12365B] dark:text-sky-400">{m.meetingCode}</span>
                      <span>·</span>
                      <span>{m.meetingType}</span>
                      <span>·</span>
                      <span>{dept?.code ?? '—'}</span>
                      <span>·</span>
                      <span>{office?.code ?? '—'}</span>
                      <span>·</span>
                      <StatusText status={m.status} />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {lang === 'lo' ? m.titleLo : m.titleEn}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {m.scheduledStart} – {m.scheduledEnd}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {m.location}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {m.chairpersonName}
                      </span>
                    </div>
                    {m.agenda && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line pt-1">
                        {m.agenda}
                      </p>
                    )}
                    {totalItems > 0 && (
                      <div className="pt-1 text-xs font-mono text-[#2879C5] dark:text-sky-400">
                        Action Items: {doneItems}/{totalItems} {lang === 'lo' ? 'ສຳເລັດ' : 'completed'}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openMinutesModal(m)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <FileEdit className="w-3.5 h-3.5" />
                      <span>{lang === 'lo' ? 'ບົດບັນທຶກ & Action Items' : 'Minutes & Actions'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m)}
                      aria-label={`Delete meeting ${m.meetingCode}`}
                      className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Schedule Meeting Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ນັດໝາຍກອງປະຊຸມໃໝ່' : 'Schedule Meeting'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'lo' ? 'ນັດໝາຍກອງປະຊຸມໃໝ່' : 'Schedule New Meeting'}
              </h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ປະເພດກອງປະຊຸມ *' : 'Meeting Type *'}
                </label>
                <select
                  value={meetingType}
                  onChange={(e) => setMeetingType(e.target.value as MeetingType)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {MEETING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ປະທານກອງປະຊຸມ *' : 'Chairperson *'}
                </label>
                <input
                  required
                  value={chairpersonName}
                  onChange={(e) => setChairpersonName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ພະແນກ *' : 'Department *'}
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {lang === 'lo' ? d.nameLo : d.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫ້ອງການ *' : 'Office *'}
                </label>
                <select
                  value={officeId}
                  onChange={(e) => setOfficeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {lang === 'lo' ? o.nameLo : o.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຫົວຂໍ້ກອງປະຊຸມ (ລາວ) *' : 'Meeting Title (Lao) *'}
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
                  {lang === 'lo' ? 'ຫົວຂໍ້ກອງປະຊຸມ (ອັງກິດ)' : 'Meeting Title (English)'}
                </label>
                <input
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເວລາເລີ່ມ *' : 'Start Time *'}
                </label>
                <input
                  required
                  value={scheduledStart}
                  onChange={(e) => setScheduledStart(e.target.value)}
                  placeholder="2026-12-08 09:00"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ເວລາສິ້ນສຸດ *' : 'End Time *'}
                </label>
                <input
                  required
                  value={scheduledEnd}
                  onChange={(e) => setScheduledEnd(e.target.value)}
                  placeholder="2026-12-08 10:30"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ສະຖານທີ່ / ຫ້ອງປະຊຸມ *' : 'Location / Room *'}
                </label>
                <input
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ລິ້ງອອນລາຍ (https:// ເທົ່ານັ້ນ)' : 'Online URL (https:// only)'}
                </label>
                <input
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ຜູ້ເຂົ້າຮ່ວມ' : 'Attendees'}
                </label>
                <input
                  value={attendeesText}
                  onChange={(e) => setAttendeesText(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'lo' ? 'ວາລະກອງປະຊຸມ' : 'Agenda'}
                </label>
                <textarea
                  rows={3}
                  value={agenda}
                  onChange={(e) => setAgenda(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ບັນທຶກນັດໝາຍ' : 'Schedule Meeting'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Minutes & Action Items Modal */}
      {editingMeeting && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'lo' ? 'ບົດບັນທຶກກອງປະຊຸມ' : 'Meeting Minutes & Action Items'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setEditingMeeting(null)}
        >
          <form
            onSubmit={handleSaveMinutes}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="font-mono text-xs text-[#2879C5]">{editingMeeting.meetingCode}</div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'lo' ? editingMeeting.titleLo : editingMeeting.titleEn}
                </h2>
              </div>
              <button type="button" onClick={() => setEditingMeeting(null)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ສະຖານະກອງປະຊຸມ' : 'Meeting Status'}
              </label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as MeetingStatus)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="SCHEDULED">SCHEDULED</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'lo' ? 'ບົດບັນທຶກ & ມະຕິກອງປະຊຸມ' : 'Formal Minutes & Resolutions'}
              </label>
              <textarea
                rows={4}
                value={editMinutes}
                onChange={(e) => setEditMinutes(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'lo' ? 'ລາຍການ Action Items' : 'Action Items'}
              </div>
              {editItems.map((item, idx) => (
                <label
                  key={item.id}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() =>
                      setEditItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, done: !it.done } : it)),
                      )
                    }
                    className="mt-0.5"
                  />
                  <div className="flex-1 min-w-0">
                    <div className={item.done ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}>
                      {item.task}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {item.owner} {item.dueDate ? `· Due ${item.dueDate}` : ''}
                    </div>
                  </div>
                </label>
              ))}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2">
                <input
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  placeholder={lang === 'lo' ? 'ເພີ່ມໜ້າວຽກໃໝ່...' : 'Add action item...'}
                  className="sm:col-span-6 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  value={newTaskOwner}
                  onChange={(e) => setNewTaskOwner(e.target.value)}
                  placeholder={lang === 'lo' ? 'ຜູ້ຮັບຜິດຊອບ' : 'Owner'}
                  className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="date"
                  value={newTaskDue}
                  onChange={(e) => setNewTaskDue(e.target.value)}
                  className="sm:col-span-2 px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={addActionItem}
                  className="sm:col-span-1 px-2 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingMeeting(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#12365B] text-white hover:bg-[#0D2744] disabled:opacity-60"
              >
                {lang === 'lo' ? 'ບັນທຶກການປ່ຽນແປງ' : 'Save Minutes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
