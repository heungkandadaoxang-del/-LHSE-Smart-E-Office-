# LHSE Smart E-Office — System Architecture

- **Architecture Pattern:** Modular Monolith with Explicit Domain Boundaries & Integration Adapters
- **Document Version:** 1.0 (Phase 0 Baseline)
- **Status:** WAITING_FOR_USER_APPROVAL

---

## 1. High-Level System Architecture

```text
+-----------------------------------------------------------------------------------+
|                        CLIENTS (HTTPS / TLS 1.3 + PWA Shell)                      |
|   Desktop Web (Chrome/Edge/Firefox/Safari)  |  Mobile Web / Installable PWA       |
|   React 19 + TypeScript + Vite + Tailwind CSS + TanStack Query/Table + RHF + Zod  |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS (HttpOnly Session Cookie + CSRF Token)
                                          v
+-----------------------------------------------------------------------------------+
|                        REVERSE PROXY / EDGE (Prod: Nginx/Cloud Run)               |
|   TLS Termination | Strict CORS | CSP & Security Headers | Rate Limiting          |
+-----------------------------------------+-----------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
|                MODULAR MONOLITH API SERVER (Node.js + Express + TS)               |
|                                                                                   |
|  [Security Pipeline] Request ID -> AuthN -> Session Check -> CSRF -> RBAC/ABAC -> |
|                      SoD Guard -> Zod Validation -> Idempotency -> Audit Hook     |
|                                                                                   |
|  +--------------+ +--------------+ +--------------+ +--------------+ +----------+ |
|  | Org & Core   | | HR & Payroll | | Finance & GL | | Fly Ash Ops  | | CRM/Biz  | |
|  +--------------+ +--------------+ +--------------+ +--------------+ +----------+ |
|  +--------------+ +--------------+ +--------------+ +--------------+ +----------+ |
|  | Procurement  | | Assets/Fleet | | Projects     | | E-Document   | | Audit    | |
|  +--------------+ +--------------+ +--------------+ +--------------+ +----------+ |
|  +--------------+ +--------------+ +--------------+ +--------------+              |
|  | Workflow Eng | | Collaboration| | Reporting    | | AI Assistant |              |
|  +--------------+ +--------------+ +--------------+ +--------------+              |
+-----+--------------------+--------------------+--------------------+--------------+
      |                    |                    |                    |
      v                    v                    v                    v
+------------+     +---------------+     +-------------+     +------------------+
| PostgreSQL |     | Object Store  |     | Job Queue   |     | Gemini API       |
| (Prisma    |     | (Private S3   |     | (Redis +    |     | (Server-Side     |
|  ORM +     |     |  Adapter /    |     |  BullMQ     |     |  Redacted Proxy) |
|  Migrations|     |  Signed URLs) |     |  Adapter)   |     +------------------+
+------------+     +---------------+     +-------------+
                           ^
                           | Outbound HTTPS (mTLS / Signed Agent Token)
                 +---------+-------------------------------+
                 |  OFFICE LAN ATTENDANCE AGENT (Separate) |
                 |  VTE-HQ & HSA-OFFICE LANs               |
                 |  - ZKTeco K50 LAN Pull (LHSE-FSCAN.008) |
                 |  - Verified ADMS Push Receiver (Opt.)   |
                 |  - Offline SQLite Queue + Retry         |
                 |  - Zero Biometric Templates Uploaded    |
                 +-----------------------------------------+
```

---

## 2. Target Repository Layout (Phase 1+ Monorepo Blueprint)

```text
lhse-smart-e-office/
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   ├── layouts/
│   │   │   ├── components/
│   │   │   ├── features/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── approvals/
│   │   │   │   ├── documents/
│   │   │   │   ├── crm/
│   │   │   │   ├── fly-ash/
│   │   │   │   ├── procurement/
│   │   │   │   ├── inventory/
│   │   │   │   ├── finance/
│   │   │   │   ├── hr/
│   │   │   │   ├── payroll/
│   │   │   │   ├── assets/
│   │   │   │   ├── fleet/
│   │   │   │   ├── projects/
│   │   │   │   ├── contracts/
│   │   │   │   ├── audit/
│   │   │   │   ├── workspace/
│   │   │   │   ├── ai/
│   │   │   │   ├── reports/
│   │   │   │   └── settings/
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   ├── stores/
│   │   │   ├── guards/
│   │   │   └── locales/
│   │   └── public/
│   └── api/
│       ├── src/
│       │   ├── modules/
│       │   │   ├── auth/
│       │   │   ├── iam/
│       │   │   ├── organization/
│       │   │   ├── employees/
│       │   │   ├── documents/
│       │   │   ├── workflow/
│       │   │   ├── finance/
│       │   │   ├── fly-ash/
│       │   │   ├── procurement/
│       │   │   ├── inventory/
│       │   │   ├── assets/
│       │   │   ├── fleet/
│       │   │   ├── payroll/
│       │   │   ├── audit/
│       │   │   ├── reports/
│       │   │   ├── notifications/
│       │   │   └── ai-gateway/
│       │   ├── common/
│       │   ├── security/
│       │   ├── events/
│       │   └── database/
│       └── tests/
├── packages/
│   ├── ui/
│   ├── shared-types/
│   ├── validation/
│   └── permissions/
├── database/
│   ├── schema/
│   ├── migrations/
│   └── seeds/
├── infrastructure/
│   ├── docker/
│   ├── nginx/
│   ├── monitoring/
│   └── backup/
├── tests/
│   ├── integration/
│   ├── e2e/
│   ├── security/
│   └── performance/
├── docs/
├── .env.example
├── docker-compose.yml
└── README.md
```

*Runtime alignment note:* In AI Studio preview (single port `3000` Vite + Express entry), `server.ts` mounts `apps/api` Express modules alongside `vite.middlewares` serving the React frontend while preserving the exact logical package boundaries (`apps/web`, `apps/api`, `packages/*`, `database/*`, `infrastructure/*`). The ZKTeco K50 office LAN daemon remains an independently deployed agent outside public web exposure.

---

## 3. Module Boundary Rules

1. **No Cross-Module Table Mutations:** Module A must never directly write to Module B's tables. Cross-domain mutations occur exclusively through exported service interfaces inside a shared Prisma interactive transaction (`tx`) or via the transactional `outbox_events` table.
2. **Single Source of Truth for Master Data:**
   - `employees`, `departments`, `offices`, `positions` belong exclusively to `organization` / `hr`.
   - `accounts`, `fiscal_periods`, `journal_entries` belong exclusively to `finance`.
   - `products`, `warehouses` belong exclusively to `inventory`.
   - `workflow_definitions`, `workflow_instances`, `approval_tasks` belong exclusively to `workflows`.
3. **Standard Layered Flow:**
   `HTTP Request → Security/AuthN/CSRF → RBAC/ABAC + SoD → Zod Validator → Controller → Domain Service (Transaction + Audit + Outbox) → Repository (Prisma) → PostgreSQL`.

---

## 4. Integration Adapter Strategy (AI Studio Preview vs Production)

Per Section 3 of the Master Prompt, unavailable external infrastructure is never faked as connected. Every external dependency sits behind a typed adapter interface:

| Capability | Production Adapter | AI Studio Preview / Dev Adapter | Status Reporting |
| :--- | :--- | :--- | :--- |
| **Database** | Cloud SQL PostgreSQL 16 (Prisma) | Provisioned Cloud SQL PostgreSQL (Phase 1) | Real connection health check |
| **Object Storage** | Private S3 / GCS Bucket + Signed URLs | Local private storage adapter (disabled in stateless prod) | Explicitly marked `DEV_LOCAL_ADAPTER` |
| **Background Jobs** | Redis + BullMQ workers | PostgreSQL `outbox_events` synchronous/polled fallback | Explicitly marked `OUTBOX_FALLBACK` |
| **Auth / SSO** | Managed OIDC/SSO (Google/Azure/Keycloak) + MFA | Secure HttpOnly cookie session + Argon2id + TOTP MFA | Auth mode surfaced to Admin Monitoring |
| **ZKTeco K50** | Separate `zkteco-local-agent` on VTE-HQ & HSA-OFFICE LANs | Signed webhook ingress + USB/Excel import adapter | Devices default to `UNVERIFIED / OFFLINE` until real heartbeat |
| **AI Assistant** | Server-side `@google/genai` (Gemini) via `/api/ai/*` | Server-side `@google/genai` when `GEMINI_API_KEY` is configured | Graceful `NOT_CONFIGURED` state when key absent |

---

## 5. ZKTeco K50 Attendance Integration Architecture (`LHSE-FSCAN.008`)

- **Network Isolation:** Fingerprint devices remain strictly on private office VLANs (`VTE-HQ`, `HSA-OFFICE`). Device ports (e.g., TCP 4370) are NEVER forwarded to the public internet, and browsers NEVER connect directly to devices.
- **Multi-Adapter Ingestion Interface (`AttendanceIngressAdapter`):**
  1. **LAN Pull Adapter:** Local agent polls K50 devices on configured interval using verified protocol SDK, deduplicating via `(device_id, device_user_id, event_timestamp, punch_type)`.
  2. **ADMS Push Adapter (Optional):** Enabled per-device ONLY after firmware ADMS capability is explicitly verified and recorded on `attendance_devices`.
  3. **USB / Excel Import Adapter:** Validated server-side upload of exported attendance logs with dry-run preview and reconciliation queue.
- **Data Minimization:** Only `device_user_id`, `event_timestamp`, `punch_direction`, and `verify_mode` are transmitted. Fingerprint templates/biometric hashes are strictly forbidden from leaving the device.
- **Reconciliation & Immutability:** Raw punches are stored immutably in `raw_attendance_events`. Unmapped `device_user_id` values enter a reconciliation queue for HR review. Manual corrections create audited entries in `attendance_records` referencing the original raw event.

---

## 6. Deployment & Environment Topology

- **Environments:** Strict separation of `Development`, `Staging`, and `Production` with independent databases, secrets, object buckets, and OIDC clients.
- **Containerization:** Multi-stage `Dockerfile` (non-root Node 22 Alpine runtime), `docker-compose.yml` for local full-stack parity (Postgres, Redis, MinIO, App), and HTTPS reverse proxy configuration.
- **Zero-Downtime Migrations:** `prisma migrate deploy` executed as a pre-release job with automated encrypted backup snapshot before schema rollout.
