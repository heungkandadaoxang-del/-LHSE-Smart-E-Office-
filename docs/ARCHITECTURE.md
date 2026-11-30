# LHSE Smart E-Office Enterprise — System Architecture (V3.2)

- **Architecture Pattern:** Modular Monolith with Explicit Domain Boundaries, Centralized Startup Security Validation, Pluggable Cloud Adapters & Office-Local Attendance Collector Agents
- **Document Version:** V3.2 (Release Security Hardening — Actual Implemented Stack + Preserved Phase 0 Target Blueprint)
- **Live Runtime:** Single-port Node.js / Express (`tsx server.ts` in dev/staging; compiled `dist-server/server.mjs` + static `dist/` in production on Port `3000`) connected to Cloud SQL PostgreSQL (`ai-studio-684f5164`, `asia-southeast1`)

---

## 1. Implemented V3.2 Runtime Architecture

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
|            MODULAR MONOLITH SERVER (`server.ts` -> `dist-server/server.mjs`)      |
|                                                                                   |
|  [Startup Gate]    assertStartupSecurityConfig() (Unified APP_ENV/NODE_ENV,       |
|                    7-Domain Keys/KMS, GCS, HTTPS AV, TRUSTED_ORIGINS, DB TLS)     |
|  [Request Guard]   rawBody Capture -> Correlation ID -> Security Headers/CSP ->   |
|                    TRUSTED_ORIGINS CSRF -> Mandatory Prod Firebase Revocation ->  |
|                    Persistent `user_sessions` -> Session-Bound MFA / Step-Up ->   |
|                    Server-Side Feature Gates -> RBAC/ABAC/SoD -> Audit Chain      |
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
| Cloud SQL    |   | Vault Storage |   | Malware Scanner|   | Google Cloud KMS   |
| PostgreSQL   |   | Adapter       |   | Adapter        |   | & 7-Domain Keys    |
| (Socket/Proxy|   | - GCS Private |   | - ClamAV TCP   |   | - MFA / HR Private |
|  Verified TLS|   | - Local Enc.  |   | - HTTPS AV     |   | - ZKTeco / Vault   |
|  53 Tables)  |   |   (Non-Prod)  |   | - Static Checks|   | - Download/Sess/Aud|
+--------------+   +---------------+   +----------------+   +--------------------+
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

## 2. Actual Implemented Repository Structure (V3.2)

```text
/
├── server.ts                            # Express API server, V3.2 startup gate, rawBody capture, security headers
├── dist-server/server.mjs               # Compiled Node 22 ESM production backend bundle (`npm run build:server`)
├── migrations/
│   ├── 0002_v22_security_hardening.sql  # V2.2 sessions, MFA rate limits, vault versions/logs (+ rollback)
│   ├── 0003_audit_roles_provision.sql   # Hardened non-owner audit DB role & triggers (zero literal passwords)
│   └── 0004_v31_security_hardening.sql  # V3.1 zkteco_agents & zkteco_agent_nonces (+ rollback)
├── scripts/
│   ├── smoke-prod-startup.ts            # V3.2 compiled production startup fail-closed & HTTP smoke test
│   └── zkteco-local-agent.ts            # Office-local collector with EncryptedOfflineSpool & HMAC push
├── src/
│   ├── db/
│   │   ├── index.ts                     # Cloud SQL PostgreSQL pool with V3.2 verified TLS / socket / proxy guard
│   │   ├── schema.ts                    # Drizzle ORM schema (53 live PostgreSQL tables)
│   │   ├── repository.ts                # Core Org, IAM, Sessions, MFA, Vault, Audit & DB Role Inspection
│   │   └── hrmRepository.ts             # Phase 3 HRM, 7-domain HR Private & ZKTeco Agent encryption, Payroll, Reports
│   ├── lib/
│   │   ├── securityConfig.ts            # V3.2 centralized APP_ENV/NODE_ENV, DB transport & startup validator
│   │   ├── firebase.ts                  # Client Firebase Auth (session/memory persistence)
│   │   ├── firebase-admin.ts            # Mandatory prod revocation + live Identity Toolkit IAM capability probe
│   │   ├── cryptoEnvelope.ts            # 7-domain keys + Cloud KMS (`v31:kms-aes256gcm`, `LHSE31`) + domain migration
│   │   ├── featureGates.ts              # Server-side Phase 3 production fail-closed feature gates
│   │   ├── vaultStorage.ts              # Magic-byte/EICAR inspection + GCS & non-prod encrypted local blob adapters
│   │   ├── malwareScanner.ts            # ClamAV TCP, HTTPS AV & static inspection pipeline
│   │   └── zktecoAgentAuth.ts           # Canonical HMAC-SHA256 signing/verification, skew, rotation & scope guards
│   ├── middleware/
│   │   └── auth.ts                      # AuthN, session verification, MFA & 15-min Step-Up enforcement
│   ├── routes/
│   │   └── hrmRoutes.ts                 # Phase 3 HRM, Attendance, Agent Lifecycle/Push, Leave/OT, Payroll, Reports API
│   ├── phase0/                          # Preserved Phase 0 architecture blueprint & verification tests
│   ├── phase1/                          # Core security policy, domain logic & verification tests
│   ├── phase3/                          # HRM policy, Attendance/Leave/Payroll engines & V3.1/V3.2 security test suites
│   ├── components/                      # Enterprise Dashboard, Phase 1/2/3 UI modules & V3.2 Security Verification UI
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
