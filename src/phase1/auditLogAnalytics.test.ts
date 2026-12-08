import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuditLogsCsv,
  computeAuditLogStats,
  extractAuditChainMeta,
  filterAuditLogs,
  isHighSensitivityAuditEvent,
  toVientianeDateString,
} from './auditLogAnalytics';
import { AuditLogRecord } from './types';

const SAMPLE_LOGS: AuditLogRecord[] = [
  {
    id: 'aud-1',
    organizationId: 'org-lhse',
    officeId: 'off-vte',
    departmentId: 'dept-hr',
    actorUserId: 'usr-1',
    actorEmail: 'md@lhse.la',
    actorRole: 'EXECUTIVE_MD',
    module: 'HRM',
    action: 'GPS_ATTENDANCE_CHECK_IN',
    entityType: 'gps_attendance_punches',
    entityId: 'gpsp-101',
    summaryLo: 'ລົງເວລາເຂົ້າວຽກດ້ວຍ GPS ຢູ່ໃນຂອບເຂດ',
    summaryEn: 'Recorded GPS check-in within geofence',
    metadataJson: {
      _chainHash: 'a1b2c3d4e5f60001',
      _prevHash: '0000000000000000',
      distanceMeters: 12,
      secretToken: 'should-not-leak',
    },
    status: 'RECORDED',
    createdAt: '2026-05-10T01:30:00.000Z', // 08:30 Asia/Vientiane on 2026-05-10
  },
  {
    id: 'aud-2',
    organizationId: 'org-lhse',
    officeId: 'off-vte',
    departmentId: 'dept-it',
    actorUserId: 'usr-2',
    actorEmail: 'admin@lhse.la',
    actorRole: 'SUPER_ADMIN',
    module: 'IAM',
    action: 'USER_ROLE_UPDATED',
    entityType: 'users',
    entityId: 'usr-9',
    summaryLo: 'ປັບປຸງບົດບາດຜູ້ໃຊ້ເປັນ HR_MANAGER',
    summaryEn: 'Updated user role to HR_MANAGER',
    metadataJson: {
      _chainHash: 'f6e5d4c3b2a10002',
      _prevHash: 'a1b2c3d4e5f60001',
      correlationId: 'corr-77',
    },
    status: 'RECORDED',
    createdAt: '2026-05-09T18:00:00.000Z', // 01:00 Asia/Vientiane on 2026-05-10!
  },
  {
    id: 'aud-3',
    organizationId: 'org-lhse',
    officeId: 'off-hs',
    departmentId: 'dept-fin',
    actorUserId: 'usr-3',
    actorEmail: 'finance@lhse.la',
    actorRole: 'FINANCE_MANAGER',
    module: 'FINANCE',
    action: 'JOURNAL_POSTED',
    entityType: 'journal_entries',
    entityId: 'jv-2026-01',
    summaryLo: '=SUM(A1:A2) ລົງບັນຊີຄູ່',
    summaryEn: '+Posted journal entry JV-2026-01',
    metadataJson: null,
    status: 'RECORDED',
    createdAt: '2026-05-08T10:00:00.000Z', // 17:00 Asia/Vientiane on 2026-05-08
  },
];

test('toVientianeDateString converts UTC timestamps accurately to Asia/Vientiane date', () => {
  assert.equal(toVientianeDateString('2026-05-09T18:00:00.000Z'), '2026-05-10');
  assert.equal(toVientianeDateString('2026-05-08T10:00:00.000Z'), '2026-05-08');
  assert.equal(toVientianeDateString('not-a-date'), '');
});

test('filterAuditLogs applies search, module, action, role, and Vientiane date range filters', () => {
  const byModule = filterAuditLogs(SAMPLE_LOGS, { module: 'IAM' });
  assert.equal(byModule.length, 1);
  assert.equal(byModule[0].id, 'aud-2');

  const byDateRange = filterAuditLogs(SAMPLE_LOGS, { dateFrom: '2026-05-10', dateTo: '2026-05-10' });
  assert.equal(byDateRange.length, 2);

  const byHashSearch = filterAuditLogs(SAMPLE_LOGS, { search: 'a1b2c3d4' });
  assert.equal(byHashSearch.length, 1);
  assert.equal(byHashSearch[0].id, 'aud-1');

  const byRoleAndAction = filterAuditLogs(SAMPLE_LOGS, {
    actorRole: 'FINANCE_MANAGER',
    action: 'JOURNAL_POSTED',
  });
  assert.equal(byRoleAndAction.length, 1);
  assert.equal(byRoleAndAction[0].id, 'aud-3');
});

test('computeAuditLogStats calculates totals, today count in Vientiane, and module/role breakdowns', () => {
  const stats = computeAuditLogStats(SAMPLE_LOGS, '2026-05-10T04:00:00.000Z');
  assert.equal(stats.totalEvents, 3);
  assert.equal(stats.todayEvents, 2);
  assert.equal(stats.uniqueActors, 3);
  assert.equal(stats.uniqueModules, 3);
  assert.equal(stats.highSensitivityCount, 2); // IAM + JOURNAL_POSTED
  assert.equal(stats.byModule.length, 3);
  assert.equal(stats.byRole.length, 3);
});

test('extractAuditChainMeta extracts chain hashes and redacts sensitive metadata keys', () => {
  const meta = extractAuditChainMeta(SAMPLE_LOGS[0]);
  assert.equal(meta.chainHash, 'a1b2c3d4e5f60001');
  assert.equal(meta.prevHash, '0000000000000000');
  const tokenField = meta.extraFields.find((f) => f.key === 'secretToken');
  assert.equal(tokenField?.value, '[REDACTED]');
  const distField = meta.extraFields.find((f) => f.key === 'distanceMeters');
  assert.equal(distField?.value, '12');

  assert.equal(isHighSensitivityAuditEvent(SAMPLE_LOGS[0]), false);
  assert.equal(isHighSensitivityAuditEvent(SAMPLE_LOGS[1]), true);
});

test('buildAuditLogsCsv adds UTF-8 BOM and neutralizes CSV formula injection', () => {
  const csv = buildAuditLogsCsv(SAMPLE_LOGS);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes("'=SUM(A1:A2) ລົງບັນຊີຄູ່"), true);
  assert.equal(csv.includes("'+Posted journal entry JV-2026-01"), true);
  assert.equal(csv.includes('a1b2c3d4e5f60001'), true);
});
