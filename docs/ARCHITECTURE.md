# LHSE Smart E-Office Enterprise — System Architecture (V3.1)

- **Architecture Pattern:** Modular Monolith with Explicit Domain Boundaries, Pluggable Security/Cloud Adapters & Office-Local Attendance Collector Agents
- **Document Version:** V3.1 (Actual Implemented Stack + Preserved Phase 0 Target Blueprint)
- **Live Runtime:** Single-port Node.js / Express + Vite SPA (`server.ts` on Port `3000`) connected to Cloud SQL PostgreSQL (`ai-studio-684f5164`, `asia-southeast1`)

---

## 1. Implemented V3.1 Runtime Architecture

```text
+-----------------------------------------------------------------------------------+
|                     CLIENTS (HTTPS / Browser Web Application)                     |
|   React 19 + TypeScript + Vite + Tailwind CSS + Lucide React + SweetAlert2        |
|   Bilingual UI (Lao primary / English secondary) + Local QR MFA (`qrcode`)        |
|   13-Group Enterprise Navigation Architecture (146 Submodules Blueprint)          |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS + Firebase ID Token + X-LHSE-Session-Id
                                          v
+-----------------------------------------------------------------------------------+
|                    MODULAR MONOLITH SERVER (`server.ts` - Express)                |
|                                                                                   |
|  [Security Pipeline] rawBody Capture -> Correlation ID -> Security Headers/CSP -> |
|                      TRUSTED_ORIGINS CSRF -> Firebase Revocation (`verifyIdToken`) |
|                      -> Persistent `user_sessions` -> Session-Bound MFA / Step-Up |
|                      -> Server-Side Feature Gates (`src/lib/featureGates.ts`)     |
|                      -> RBAC/ABAC/SoD Guards -> Zod Validation -> Audit Chain     |
|                                                                                   |
|  +-----------------------+ +-----------------------+ +-------------------------+  |
|  | Phase 1 Core          | | Phase 2 E-Office      | | Phase 3 HRM & Payroll   |  |
|  | - Org / Offices / Dept| | - Official Letters    | | - HRM Core & Private PII|  |
|  | - Employees/Transfers | | - Secure Doc Vault    | | - Attendance & ZKTeco   |  |
|  | - Central Workflows   | | - Meetings & Minutes  | | - Leave / OT / Trips    |  |
|  | - IAM / Audit / Conf  | | - Notification Center | | - BigInt Payroll + GL   |  |
|  +-----------------------+ +-----------------------+ | - 14 Scoped HR Reports  |  |
|                                                      +-------------------------+  |
+-----+--------------------+--------------------+--------------------+--------------+
      |                    |                    |                    |
      v                    v                    v                    v
+--------------+   +---------------+   +----------------+   +--------------------+
| Cloud SQL    |   | Vault Storage |   | Antivirus      |   | Google Cloud KMS   |
| PostgreSQL   |   | Adapter       |   | Adapter        |   | Envelope Adapter   |
| (Drizzle ORM |   | - GCS Adapter |   | - ClamAV TCP   |   | - MFA Secrets      |
|  53 Tables)  |   | - Local Enc.  |   | - HTTP AV      |   | - Private Profiles |
+--------------+   |   Fallback    |   | - Static Magic |   | - Vault Binaries   |
                   +---------------+   +----------------+   +--------------------+
                               ^
                               | Outbound HTTPS + Canonical Raw-Body HMAC-SHA256
                               | + Persistent Nonce Lock (`zkteco_agent_nonces`)
                 +-------------+------------------------------------+
                 |  OFFICE-LOCAL ZKTECO COLLECTOR AGENTS            |
                 |  `scripts/zkteco-local-agent.ts`                 |
                 |  - Independent agents at VTE-HQ & HSA-OFFICE     |
                 |  - ZKTeco K50 private LAN only (NO public 4370)  |
                 |  - AES-256-GCM EncryptedOfflineSpool + Ack Prune |
                 |  - Zero Biometric Templates Extracted/Sent       |
                 +--------------------------------------------------+
```

---

## 2. Actual Implemented Repository Structure (V3.1)

```text
/
├── server.ts                            # Express API server, rawBody capture, security headers, Vite mount
├── migrations/
│   ├── 0002_v22_security_hardening.sql  # V2.2 sessions, MFA rate limits, vault versions/logs (+ rollback)
│   ├── 0003_audit_roles_provision.sql   # Hardened non-owner audit DB role & triggers (zero literal passwords)
│   └── 0004_v31_security_hardening.sql  # V3.1 zkteco_agents & zkteco_agent_nonces (+ rollback)
├── scripts/
│   └── zkteco-local-agent.ts            # Office-local collector with EncryptedOfflineSpool & HMAC push
├── src/
│   ├── db/
│   │   ├── index.ts                     # Cloud SQL PostgreSQL connection pool
│   │   ├── schema.ts                    # Drizzle ORM schema (53 live PostgreSQL tables)
│   │   ├── repository.ts                # Core Org, IAM, Sessions, MFA, Vault, Audit & DB Role Inspection
│   │   └── hrmRepository.ts             # Phase 3 HRM, ZKTeco Agents/Nonces, Attendance, Leave/OT, Payroll, Reports
│   ├── lib/
│   │   ├── firebase.ts                  # Client Firebase Auth (session/memory persistence)
│   │   ├── firebase-admin.ts            # Server Firebase Admin verification + fail-closed revocation
│   │   ├── cryptoEnvelope.ts            # 5-domain keys + Cloud KMS (`v31:kms-aes256gcm`, `LHSE31`) + round-trip probe
│   │   ├── featureGates.ts              # Server-side Phase 3 production fail-closed feature gates
│   │   ├── vaultStorage.ts              # Magic-byte/EICAR inspection + GCS & encrypted local blob adapters
│   │   ├── antivirusScanner.ts          # ClamAV TCP, HTTP AV & static fallback adapters
│   │   └── zktecoAgentAuth.ts           # Canonical HMAC-SHA256 signing/verification, skew, rotation & scope guards
│   ├── middleware/
│   │   └── auth.ts                      # AuthN, session verification, MFA & 15-min Step-Up enforcement
│   ├── routes/
│   │   └── hrmRoutes.ts                 # Phase 3 HRM, Attendance, Agent Lifecycle/Push, Leave/OT, Payroll, Reports API
│   ├── phase0/                          # Preserved Phase 0 architecture blueprint & verification tests
│   ├── phase1/                          # Core security policy, domain logic & verification tests
│   ├── phase3/                          # HRM policy, Attendance engine, Leave/OT engine, BigInt Payroll engine & tests
│   ├── components/                      # Enterprise Dashboard, Phase 1/2/3 UI modules & Security Verification UI
│   ├── context/                         # AuthContext, LanguageContext
│   └── services/                        # apiClient (in-memory session ID), alertService (SweetAlert2)
└── docs/                                # 13 enterprise architecture, security, UAT & operations documents
```

---

## 3. Integration Adapter Strategy (Honest Preview vs Production Parity)

Unavailable external cloud services are **never** faked as `CONNECTED` or `VERIFIED`:

| Capability | Production Adapter | Preview / Staging Behavior | Live Status in Preview |
| :--- | :--- | :--- | :--- |
| **Database** | Cloud SQL PostgreSQL 16 (non-owner `lhse_app_runtime`) | Cloud SQL PostgreSQL 16 (53 live tables, preview admin user) | DB `CONNECTED`, Audit Role `BLOCKED` |
| **Vault Object Storage** | Private GCS Bucket (`GcsVaultStorageAdapter`, UBLA + PAP) | Encrypted private `.private-vault/` directory | `BLOCKED` (GCS unprovisioned) |
| **Antivirus Scanning** | External ClamAV TCP / HTTP AV (`fail-closed` quarantine) | Static magic-byte, extension mismatch & EICAR screening | `BLOCKED` (External AV unprovisioned) |
| **Key Management** | Google Cloud KMS (`KMS_KEY_RESOURCE_NAME`) + Secret Manager | Local envelope encryption with 5-domain keys | `BLOCKED` (KMS key unprovisioned) |
| **ZKTeco K50 Hardware** | Office-local `scripts/zkteco-local-agent.ts` (`VTE-HQ` & `HSA-OFFICE`) | Signed webhook endpoint + CSV/DAT import | `BLOCKED` (Physical K50 LAN pairing pending) |
| **Phase 3 Feature Gates** | `APP_ENV=production` requires `PHASE2_UAT_APPROVED`, `PHASE3_UAT_APPROVED` & module flags | Enabled in `development`/`staging` for UAT | `VERIFIED` (Unit & Live `/api/health`) |

---

## 4. Preserved Phase 0 Long-Term Target Blueprint

The Phase 0 monorepo topology (`apps/web`, `apps/api`, `packages/*`, `infrastructure/*`), 13-group navigation (146 submodules), 15-domain database blueprint (122 tables), and strict module boundary rules remain preserved as the multi-phase roadmap for Phase 4+ (Finance GL, CRM, Fly Ash Operations, Procurement, Inventory, Assets, Fleet, Projects, and Internal Audit working papers).
