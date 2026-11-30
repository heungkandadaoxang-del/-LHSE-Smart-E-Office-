# LHSE Smart E-Office Enterprise — ZKTeco K50 Office Collector Agent Setup Guide (V3.1)

**Document Version:** V3.1  
**Baseline Commit:** `29e6e3ec4b351be088e2c648d857eee4edb67339`  
**Target Hardware:** ZKTeco K50 (TCP Port 4370, LAN-only)  
**Target Offices:** `VTE-HQ` (Vientiane Headquarters) & `HSA-OFFICE` (Hongsa Fly Ash Office, Xayaboury Province)  
**Hardware Verification Status:** `BLOCKED` (awaiting physical ZKTeco K50 LAN pairing at VTE-HQ and HSA-OFFICE)

---

## 1. Security Architecture & Network Isolation

1. **Zero Public Port 4370 Exposure:** ZKTeco K50 biometric terminals MUST remain strictly on each office's private LAN / dedicated attendance VLAN. Never port-forward TCP 4370 to the public internet or connect the cloud server directly to device IPs.
2. **Outbound HTTPS Collector Model:** Each office deploys an independent local collector agent (`scripts/zkteco-local-agent.ts`) inside the office LAN. The agent polls the local ZKTeco K50 device over LAN and pushes signed attendance punch batches outbound over HTTPS to:
   - `POST /api/hrm/attendance/agent-push`
3. **Zero Biometric Templates Stored or Transmitted:** The collector agent reads ONLY punch metadata (`deviceUserId`, `punchTimestamp`, `punchType`, `verifyMode`, `rawPayload`). Fingerprint templates, facial templates, and raw biometric data are NEVER extracted, transmitted, or stored in Cloud SQL.
4. **Per-Office Cryptographic Isolation:** Each office collector has its own agent registration (`zkteco_agents` table) bound to a single `officeId` and an optional explicit `allowedDeviceIds[]` allowlist. The legacy single org-wide `ZKTECO_AGENT_SHARED_SECRET` is deprecated and must not be used in production.

---

## 2. Cryptographic Signing & Anti-Replay Protocol

Every `POST /api/hrm/attendance/agent-push` request is verified against the exact raw HTTP request body (`req.rawBody`) captured before JSON parsing:

### Required Request Headers
| Header | Purpose |
| --- | --- |
| `x-lhse-agent-id` | Registered office collector agent identifier (`agentCode` or agent UUID) |
| `x-lhse-timestamp` | Unix timestamp in seconds (or ISO-8601 UTC string); enforced within `±300s` (`ZKTECO_AGENT_MAX_SKEW_SECONDS`) |
| `x-lhse-nonce` | Unique per-request cryptographic nonce (`>= 16` chars); persisted in `zkteco_agent_nonces` with unique constraint `(agent_id, nonce)` |
| `x-lhse-signature` | Lowercase hex HMAC-SHA256 signature computed with the agent's active (or grace-period previous) signing key |

### Canonical String Format
```text
POST\n/api/hrm/attendance/agent-push\n<timestamp>\n<nonce>\n<sha256_hex(raw_request_body)>
```

### Server-Side Enforcement
- **HTTPS Mandatory in Production:** When `APP_ENV=production`, non-HTTPS requests fail closed (`403 AGENT_HTTPS_REQUIRED`).
- **Rate Limiting:** Dedicated per-IP/agent rate limiter protects the ingestion endpoint.
- **Batch Size Cap:** Batches exceeding `ZKTECO_AGENT_MAX_BATCH_SIZE` (default `500` punches) are rejected (`400`).
- **Replay Protection:** Duplicate `(agent_id, nonce)` submissions are atomically rejected via PostgreSQL unique constraint (`409 AGENT_REPLAY_DETECTED`) and logged to `security_events`.
- **Cross-Office & Cross-Device Rejection:** An agent registered for `VTE-HQ` cannot submit events for `HSA-OFFICE` or for any device outside its `allowedDeviceIds` list (`403 AGENT_SCOPE_DENIED`).
- **Deduplication:** Individual punches are deduplicated using deterministic `(deviceId, deviceUserId, punchTimestamp, punchType)` hash keys.

---

## 3. Agent Lifecycle Management (Step-Up MFA Required)

Only `HR_ADMIN` and `SUPER_ADMIN` with an active **Step-Up MFA** session may manage collector agents:

| Action | Endpoint | Notes |
| --- | --- | --- |
| List registered agents | `GET /api/hrm/attendance/agents` | Returns metadata & status only (never returns secret keys) |
| Provision office agent | `POST /api/hrm/attendance/agents` | Binds `officeId`, `allowedDeviceIds`, returns one-time generated signing secret & stores encrypted envelope |
| Rotate agent key | `POST /api/hrm/attendance/agents/:id/rotate` | Issues new secret while keeping previous secret valid during configurable grace window (e.g., 24h) |
| Revoke agent immediately | `POST /api/hrm/attendance/agents/:id/revoke` | Immediately invalidates primary and previous keys; subsequent pushes return `401/403` |

---

## 4. Office Collector Deployment (`scripts/zkteco-local-agent.ts`)

### 4.1 Prerequisites on Local Office Host (VTE-HQ & HSA-OFFICE)
- Dedicated Linux/Windows mini-PC or office server on the same private VLAN as the ZKTeco K50 terminal.
- Node.js 20+ LTS and outbound HTTPS (TCP 443) access to the LHSE Smart E-Office Enterprise URL.
- Local encrypted spool directory (e.g., `/var/lib/lhse-zk-agent/spool`) with `0700` OS permissions.

### 4.2 Environment Variables (Local Collector Host)
```bash
LHSE_SERVER_URL=https://eoffice.lhse.la
LHSE_AGENT_ID=VTE-HQ-AGENT-01
LHSE_AGENT_SECRET=<one-time-secret-from-registration>
LHSE_AGENT_OFFICE_CODE=VTE-HQ
LHSE_AGENT_SPOOL_DIR=/var/lib/lhse-zk-agent/spool
LHSE_AGENT_SPOOL_KEY=<32-byte-base64-local-spool-encryption-key>
ZKTECO_DEVICE_IP=192.168.10.201
ZKTECO_DEVICE_PORT=4370
```

### 4.3 Encrypted Offline Spool Behavior
- `EncryptedOfflineSpool` encrypts queued attendance punch payloads on disk with **AES-256-GCM** using `LHSE_AGENT_SPOOL_KEY` whenever WAN connectivity is unavailable.
- `pushBufferedEventsToServer()` signs each spooled batch using the canonical HMAC-SHA256 helper and **only deletes/prunes a batch file after receiving an HTTP 2xx acknowledgement** from `/api/hrm/attendance/agent-push`.
- If the server returns `409 AGENT_REPLAY_DETECTED`, `429`, or `5xx`, the agent retains the encrypted batch and retries with a fresh nonce and timestamp on the next cycle.

---

## 5. Fallback CSV Import & Hardware Pairing Verification

Until physical ZKTeco K50 LAN pairing is completed at `VTE-HQ` and `HSA-OFFICE`:
- HR officers may upload exported ZKTeco CSV/DAT punch logs via `POST /api/hrm/attendance/import-csv` (requires `HR_OFFICER`/`HR_ADMIN`).
- Hardware end-to-end verification remains truthfully marked **`BLOCKED`** until:
  1. One `VTE-HQ` agent and one `HSA-OFFICE` agent are provisioned via `POST /api/hrm/attendance/agents`.
  2. Test punches from physical K50 terminals are pushed over HTTPS and verified in `attendance_raw_events` and `attendance_daily_records`.
  3. Offline disconnect/reconnect spool replay and key rotation with grace window are verified in UAT.
