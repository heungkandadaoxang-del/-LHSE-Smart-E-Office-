import { AuditLogRecord } from './types';

export interface AuditLogFilterCriteria {
  search: string;
  module: string;
  action: string;
  actorRole: string;
  dateFrom: string;
  dateTo: string;
}

export interface AuditBreakdownItem {
  key: string;
  count: number;
  percentage: number;
}

export interface AuditLogStatsSummary {
  totalEvents: number;
  todayEvents: number;
  uniqueActors: number;
  uniqueModules: number;
  highSensitivityCount: number;
  byModule: AuditBreakdownItem[];
  byRole: AuditBreakdownItem[];
}

export interface ExtractedAuditChainMeta {
  chainHash: string | null;
  prevHash: string | null;
  correlationId: string | null;
  extraFields: Array<{ key: string; value: string }>;
}

const VIENTIANE_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Vientiane',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const VIENTIANE_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Vientiane',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const HIGH_SENSITIVITY_MODULES = new Set(['IAM', 'SECURITY', 'SETTINGS', 'VAULT', 'PAYROLL']);
const HIGH_SENSITIVITY_ACTION_TOKENS = [
  'ROLE',
  'MFA',
  'DELETE',
  'REVOKE',
  'LOCK',
  'CHECKPOINT',
  'APPROVE',
  'REJECT',
  'POST',
  'CLOSE',
  'SETTINGS',
  'ZONE_UPDATE',
  'EXPORT',
  'PASSWORD',
  'PERMISSION',
];

const REDACTED_KEY_PATTERN = /(secret|password|token|private|authorization|cookie|totp|recovery)/i;

export function toVientianeDateString(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  return VIENTIANE_DATE_FORMATTER.format(parsed);
}

export function formatVientianeTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  return VIENTIANE_DATETIME_FORMATTER.format(parsed);
}

export function isHighSensitivityAuditEvent(log: AuditLogRecord): boolean {
  const mod = (log.module || '').toUpperCase();
  const act = (log.action || '').toUpperCase();
  if (HIGH_SENSITIVITY_MODULES.has(mod)) {
    return true;
  }
  return HIGH_SENSITIVITY_ACTION_TOKENS.some((token) => act.includes(token));
}

export function filterAuditLogs(
  logs: AuditLogRecord[],
  criteria: Partial<AuditLogFilterCriteria>,
): AuditLogRecord[] {
  const search = (criteria.search ?? '').trim().toLowerCase();
  const moduleFilter = (criteria.module ?? 'ALL').trim();
  const actionFilter = (criteria.action ?? 'ALL').trim();
  const roleFilter = (criteria.actorRole ?? 'ALL').trim();
  const dateFrom = (criteria.dateFrom ?? '').trim();
  const dateTo = (criteria.dateTo ?? '').trim();

  return logs.filter((log) => {
    if (moduleFilter && moduleFilter !== 'ALL' && log.module !== moduleFilter) {
      return false;
    }
    if (actionFilter && actionFilter !== 'ALL' && log.action !== actionFilter) {
      return false;
    }
    if (roleFilter && roleFilter !== 'ALL' && log.actorRole !== roleFilter) {
      return false;
    }
    if (dateFrom || dateTo) {
      const logDate = toVientianeDateString(log.createdAt);
      if (!logDate) return false;
      if (dateFrom && logDate < dateFrom) return false;
      if (dateTo && logDate > dateTo) return false;
    }
    if (!search) {
      return true;
    }
    const metaChain = extractAuditChainMeta(log).chainHash ?? '';
    return (
      log.action.toLowerCase().includes(search) ||
      log.module.toLowerCase().includes(search) ||
      log.actorEmail.toLowerCase().includes(search) ||
      log.actorRole.toLowerCase().includes(search) ||
      log.entityType.toLowerCase().includes(search) ||
      log.entityId.toLowerCase().includes(search) ||
      log.summaryLo.toLowerCase().includes(search) ||
      log.summaryEn.toLowerCase().includes(search) ||
      metaChain.toLowerCase().includes(search)
    );
  });
}

function buildBreakdown(counts: Map<string, number>, total: number): AuditBreakdownItem[] {
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({
      key,
      count,
      percentage: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    }));
}

export function computeAuditLogStats(
  logs: AuditLogRecord[],
  nowIso: string = new Date().toISOString(),
): AuditLogStatsSummary {
  const todayStr = toVientianeDateString(nowIso);
  const actors = new Set<string>();
  const moduleCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();

  let todayEvents = 0;
  let highSensitivityCount = 0;

  for (const log of logs) {
    if (log.actorEmail) {
      actors.add(log.actorEmail.toLowerCase());
    }
    const modKey = log.module || 'UNKNOWN';
    moduleCounts.set(modKey, (moduleCounts.get(modKey) ?? 0) + 1);

    const roleKey = log.actorRole || 'UNKNOWN';
    roleCounts.set(roleKey, (roleCounts.get(roleKey) ?? 0) + 1);

    if (todayStr && toVientianeDateString(log.createdAt) === todayStr) {
      todayEvents += 1;
    }
    if (isHighSensitivityAuditEvent(log)) {
      highSensitivityCount += 1;
    }
  }

  return {
    totalEvents: logs.length,
    todayEvents,
    uniqueActors: actors.size,
    uniqueModules: moduleCounts.size,
    highSensitivityCount,
    byModule: buildBreakdown(moduleCounts, logs.length),
    byRole: buildBreakdown(roleCounts, logs.length),
  };
}

export function extractAuditChainMeta(log: AuditLogRecord): ExtractedAuditChainMeta {
  const meta = log.metadataJson && typeof log.metadataJson === 'object' ? log.metadataJson : {};
  const chainHash = typeof meta._chainHash === 'string'
    ? meta._chainHash
    : typeof meta.chainHash === 'string'
      ? meta.chainHash
      : null;
  const prevHash = typeof meta._prevHash === 'string'
    ? meta._prevHash
    : typeof meta.prevHash === 'string'
      ? meta.prevHash
      : null;
  const correlationId = typeof meta.correlationId === 'string' ? meta.correlationId : null;

  const extraFields: Array<{ key: string; value: string }> = [];
  for (const [key, rawVal] of Object.entries(meta)) {
    if (key === '_chainHash' || key === '_prevHash' || key === 'chainHash' || key === 'prevHash' || key === 'correlationId') {
      continue;
    }
    if (REDACTED_KEY_PATTERN.test(key)) {
      extraFields.push({ key, value: '[REDACTED]' });
      continue;
    }
    if (rawVal === null || rawVal === undefined) {
      extraFields.push({ key, value: '—' });
    } else if (typeof rawVal === 'object') {
      extraFields.push({ key, value: JSON.stringify(rawVal) });
    } else {
      extraFields.push({ key, value: String(rawVal) });
    }
  }

  return {
    chainHash,
    prevHash,
    correlationId,
    extraFields,
  };
}

function escapeCsvCell(raw: string): string {
  const safeFormula = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safeFormula)) {
    return `"${safeFormula.replace(/"/g, '""')}"`;
  }
  return safeFormula;
}

export function buildAuditLogsCsv(logs: AuditLogRecord[]): string {
  const headers = [
    'Event ID',
    'Timestamp (Asia/Vientiane)',
    'Module',
    'Action',
    'Actor Email',
    'Actor Role',
    'Entity Type',
    'Entity ID',
    'Status',
    'Summary (Lao)',
    'Summary (English)',
    'SHA-256 Chain Hash',
  ];

  const rows = logs.map((log) => {
    const chain = extractAuditChainMeta(log).chainHash ?? '';
    return [
      log.id,
      formatVientianeTimestamp(log.createdAt),
      log.module,
      log.action,
      log.actorEmail,
      log.actorRole,
      log.entityType,
      log.entityId,
      log.status,
      log.summaryLo,
      log.summaryEn,
      chain,
    ]
      .map((cell) => escapeCsvCell(String(cell ?? '')))
      .join(',');
  });

  return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
}
