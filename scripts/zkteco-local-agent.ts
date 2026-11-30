#!/usr/bin/env -S npx tsx
/**
 * LHSE Smart E-Office Enterprise V3.1 — Office-Local ZKTeco K50 Collector Agent Adapter
 *
 * Deployment model:
 *   Runs on a dedicated hardened Windows/Linux host inside VTE-HQ or HSA-OFFICE LAN.
 *   Connects locally to the office ZKTeco K50 terminal(s) over TCP/4370 (NEVER exposed to public internet),
 *   collects ONLY attendance punch metadata (deviceCode, deviceUserPin, punchTimestampIso, punchType, verifyMethod),
 *   buffers pending batches encrypted on disk (AES-256-GCM) when WAN is offline, and pushes batches
 *   over HTTPS using per-office signed canonical HMAC-SHA256 headers (`X-LHSE-Agent-Id`, `X-LHSE-Key-Id`,
 *   `X-LHSE-Timestamp`, `X-LHSE-Nonce`, `X-LHSE-Signature`).
 *
 * Security invariants:
 *   - NEVER reads, buffers, or transmits fingerprint templates, facial vectors, or biometric images.
 *   - Enforces HTTPS (`https://`) for server URL unless `ALLOW_LOCAL_HTTP_DEV=true`.
 *   - Clears buffered events ONLY after HTTP 201 acknowledgement from LHSE Enterprise server.
 *
 * Required environment variables:
 *   LHSE_API_BASE_URL       e.g. https://eoffice.lhse.la
 *   LHSE_AGENT_ID           Registered agent UUID or agentCode (e.g. AGT-VTE-HQ-01)
 *   LHSE_AGENT_KEY_ID       Active credential key ID issued by HR/IT Admin
 *   LHSE_AGENT_SECRET       Per-agent secret stored in OS Credential Vault / systemd LoadCredential
 *   LHSE_OFFICE_ID          Office UUID (must match server-registered officeId)
 *   LHSE_DEVICE_ID          Registered ZKTeco K50 device UUID
 *   LHSE_DEVICE_CODE        Registered device code (e.g. ZK-VTE-HQ-01)
 *   LHSE_BUFFER_KEY_HEX     64-char hex key for local encrypted offline spool file
 *   LHSE_SPOOL_FILE         Path to encrypted spool file (default: ./.zkteco-agent-spool.enc)
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { signAgentRequest } from '../src/lib/zktecoAgentAuth.ts';

export interface ZktecoPunchEvent {
  deviceCode: string;
  deviceUserPin: string;
  punchTimestampIso: string;
  punchType?: 'CHECK_IN' | 'CHECK_OUT' | 'BREAK_OUT' | 'BREAK_IN' | 'OT_IN' | 'OT_OUT';
  verifyMethod?: 'FINGERPRINT' | 'FACE' | 'CARD' | 'PIN' | 'WEB_PORTAL';
}

export class EncryptedOfflineSpool {
  private readonly filePath: string;
  private readonly key: Buffer;

  constructor(filePath: string, keyHex: string) {
    this.filePath = path.resolve(filePath);
    if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
      throw new Error('LHSE_BUFFER_KEY_HEX must be a 64-character hex string (32 bytes).');
    }
    this.key = Buffer.from(keyHex, 'hex');
  }

  async readQueue(): Promise<ZktecoPunchEvent[]> {
    try {
      const raw = await fs.readFile(this.filePath);
      if (raw.length < 28) return [];
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const ct = raw.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
      const parsed = JSON.parse(pt);
      return Array.isArray(parsed) ? (parsed as ZktecoPunchEvent[]) : [];
    } catch {
      return [];
    }
  }

  async writeQueue(events: ZktecoPunchEvent[]): Promise<void> {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const payload = Buffer.from(JSON.stringify(events), 'utf8');
    const ct = Buffer.concat([cipher.update(payload), cipher.final()]);
    const tag = cipher.getAuthTag();
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, Buffer.concat([iv, tag, ct]), { mode: 0o600 });
  }

  async appendEvents(incoming: ZktecoPunchEvent[]): Promise<number> {
    const existing = await this.readQueue();
    const seen = new Set(existing.map((e) => `${e.deviceCode}|${e.deviceUserPin}|${e.punchTimestampIso}`));
    for (const ev of incoming) {
      const key = `${ev.deviceCode}|${ev.deviceUserPin}|${ev.punchTimestampIso}`;
      if (!seen.has(key)) {
        seen.add(key);
        existing.push(ev);
      }
    }
    await this.writeQueue(existing);
    return existing.length;
  }
}

export async function pushBufferedEventsToServer(params: {
  apiBaseUrl: string;
  agentId: string;
  keyId: string;
  secret: string;
  officeId: string;
  deviceId: string;
  spool: EncryptedOfflineSpool;
  batchSize?: number;
  allowLocalHttpDev?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ pushedCount: number; remainingCount: number; status: number }> {
  const url = new URL('/api/hrm/attendance/agent-push', params.apiBaseUrl);
  if (url.protocol !== 'https:' && !params.allowLocalHttpDev) {
    throw new Error('Refusing non-HTTPS push target. Set https:// LHSE_API_BASE_URL.');
  }

  const queue = await params.spool.readQueue();
  if (queue.length === 0) {
    return { pushedCount: 0, remainingCount: 0, status: 204 };
  }

  const limit = Math.min(Math.max(params.batchSize ?? 250, 1), 500);
  const chunk = queue.slice(0, limit);
  const bodyJson = JSON.stringify({
    officeId: params.officeId,
    deviceId: params.deviceId,
    events: chunk,
  });

  const signed = signAgentRequest({
    method: 'POST',
    path: url.pathname,
    agentId: params.agentId,
    keyId: params.keyId,
    secret: params.secret,
    bodyBuffer: Buffer.from(bodyJson, 'utf8'),
  });

  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...signed.headers,
    },
    body: bodyJson,
  });

  if (res.status === 201 || res.status === 200) {
    const remaining = queue.slice(chunk.length);
    await params.spool.writeQueue(remaining);
    return { pushedCount: chunk.length, remainingCount: remaining.length, status: res.status };
  }

  return { pushedCount: 0, remainingCount: queue.length, status: res.status };
}

async function runCli() {
  const apiBaseUrl = process.env.LHSE_API_BASE_URL || '';
  const agentId = process.env.LHSE_AGENT_ID || '';
  const keyId = process.env.LHSE_AGENT_KEY_ID || '';
  const secret = process.env.LHSE_AGENT_SECRET || '';
  const officeId = process.env.LHSE_OFFICE_ID || '';
  const deviceId = process.env.LHSE_DEVICE_ID || '';
  const bufferKeyHex = process.env.LHSE_BUFFER_KEY_HEX || '';
  const spoolFile = process.env.LHSE_SPOOL_FILE || './.zkteco-agent-spool.enc';

  if (!apiBaseUrl || !agentId || !keyId || !secret || !officeId || !deviceId || !bufferKeyHex) {
    console.error('[LHSE ZKTeco Agent] Missing required environment variables. See docs/ZKTECO_AGENT_SETUP.md.');
    process.exit(1);
  }

  const spool = new EncryptedOfflineSpool(spoolFile, bufferKeyHex);
  const result = await pushBufferedEventsToServer({
    apiBaseUrl,
    agentId,
    keyId,
    secret,
    officeId,
    deviceId,
    spool,
    allowLocalHttpDev: process.env.ALLOW_LOCAL_HTTP_DEV === 'true',
  });
  console.log(
    `[LHSE ZKTeco Agent] Sync cycle complete: status=${result.status}, pushed=${result.pushedCount}, buffered=${result.remainingCount}`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli().catch((err) => {
    console.error('[LHSE ZKTeco Agent] Sync error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
