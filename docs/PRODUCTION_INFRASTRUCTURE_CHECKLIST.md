# LHSE Smart E-Office Enterprise — Production Infrastructure & Security Cutover Checklist (V3.2)

**Document Version:** V3.2 (Part A Release Hardening)  
**Cloud Project:** `rare-sorter-fsmzh`  
**Cloud SQL Instance:** `ai-studio-684f5164` (`asia-southeast1`)  
**Current Environment:** Staging / Preview (`APP_ENV=development` or `staging`)  
**Production Readiness:** **`BLOCKED`** until all 7 external prerequisites below are provisioned, verified live, and signed off.

---

## 1. Current Infrastructure Readiness Matrix (Honest 7-State)

| # | Control / External Service | Current Status | Code Implementation | Blocking Prerequisite |
| --- | --- | --- | --- | --- |
| 1 | Private Google Cloud Storage Bucket | `BLOCKED` | `src/lib/vaultStorage.ts` (`GcsVaultStorageProvider`) | Provision private GCS bucket with UBLA + PAP enforced; set `GCS_VAULT_BUCKET` |
| 2 | External Malware Scanner (ClamAV / HTTPS AV) | `BLOCKED` | `src/lib/malwareScanner.ts` (`scanBufferWithClamAvTcp`, `scanBufferWithHttpAv`) | Deploy ClamAV daemon (`CLAMAV_HOST`, `CLAMAV_PORT`) or HTTPS AV service (`MALWARE_SCANNER_ENDPOINT=https://...`) |
| 3 | Google Cloud KMS & 7-Domain Secret Manager Keys | `BLOCKED` | `src/lib/cryptoEnvelope.ts` (wired to MFA, HR Private, ZKTeco Agent, Vault Binary) | Provision Cloud KMS key (`GCP_KMS_KEY_RESOURCE`) + 7 unique Secret Manager domain keys (`MFA_ENCRYPTION_KEY`, `HR_PRIVATE_ENCRYPTION_KEY`, `ZKTECO_AGENT_ENCRYPTION_KEY`, `VAULT_ENCRYPTION_KEY`, `DOWNLOAD_TOKEN_SIGNING_KEY`, `SESSION_BINDING_SECRET`, `AUDIT_CHECKPOINT_KEY`) |
| 4 | Cloud SQL Non-Owner Audit DB Role & Secure Transport | `BLOCKED` | `migrations/0003_audit_roles_provision.sql`, `src/db/index.ts`, `src/lib/securityConfig.ts` | Apply `0003` as DBA, switch runtime connection to `lhse_app_runtime`, and connect via `/cloudsql/...` Unix socket, Cloud SQL Auth Proxy, or verified TLS (`DB_SSL_MODE=verify-full`) |
| 5 | Physical ZKTeco K50 Office Collectors (`VTE-HQ` & `HSA-OFFICE`) | `BLOCKED` | `scripts/zkteco-local-agent.ts` + `src/lib/zktecoAgentAuth.ts` + `zkteco_agents` / `zkteco_agent_nonces` | Deploy local LAN collector hosts at `VTE-HQ` and `HSA-OFFICE`, register office-scoped agents via Step-Up MFA, verify real K50 pushes & offline spool recovery |
| 6 | Cloud SQL PITR & GCS Backup / Restore Verification Drill | `BLOCKED` | `GET /api/security/status` (`backup-restore-verification`) + signed `audit_integrity_checkpoints` | Execute point-in-time recovery restore test in Cloud SQL and object-version restore test in GCS Vault; record signed checkpoint evidence |
| 7 | Owner Phase 2 & Phase 3 Final UAT Sign-Off (Human OAuth + MFA) | `BLOCKED` | `src/lib/featureGates.ts` | Complete live Google OAuth / dual-browser MFA UAT and `/docs/HRM_UAT_CHECKLIST.md`, obtain Owner/HR/Finance/Audit sign-offs |

---

## 2. Step-by-Step GCP Provisioning Runbook

### Step 1 — Private GCS Bucket (Document Vault & HR Files)
1. Create a private bucket in `asia-southeast1` (e.g., `lhse-eoffice-vault-prod`).
2. Enforce **Uniform Bucket-Level Access (UBLA)** and **Public Access Prevention (`enforced`)**.
3. Enable Object Versioning and Customer-Managed Encryption Key (CMEK) if required by LHSE IT policy.
4. Grant the backend runtime service account least-privilege `roles/storage.objectAdmin` scoped strictly to that bucket.
5. Set `GCS_VAULT_BUCKET=lhse-eoffice-vault-prod`.

### Step 2 — External Antivirus Engine (Fail-Closed Quarantine)
1. Deploy ClamAV (`clamd` TCP 3310) on private VPC / Cloud Run sidecar (`CLAMAV_HOST`, `CLAMAV_PORT`) OR an internal HTTPS AV scanning service (`MALWARE_SCANNER_ENDPOINT=https://...`, `MALWARE_SCANNER_API_KEY`).
2. Verify via EICAR test upload that infected files are quarantined/rejected (`INFECTED`) and scanner outages fail closed (`SCAN_FAILED`), never releasing unscanned files for download.

### Step 3 — Google Cloud KMS & 7-Domain Secret Manager Keys
1. Create KMS KeyRing `lhse-eoffice-ring` and symmetric CryptoKey `lhse-envelope-key` in `asia-southeast1` with automatic 90-day rotation.
2. Provision 7 distinct 256-bit keys in **Google Secret Manager** (never reused across domains, never committed to git):
   - `MFA_ENCRYPTION_KEY`
   - `HR_PRIVATE_ENCRYPTION_KEY`
   - `ZKTECO_AGENT_ENCRYPTION_KEY`
   - `VAULT_ENCRYPTION_KEY`
   - `DOWNLOAD_TOKEN_SIGNING_KEY`
   - `SESSION_BINDING_SECRET`
   - `AUDIT_CHECKPOINT_KEY`
3. Set `GCP_KMS_KEY_RESOURCE=projects/<project>/locations/asia-southeast1/keyRings/lhse-eoffice-ring/cryptoKeys/lhse-envelope-key`.
4. Confirm `GET /api/security/status` reports `kms-and-domain-keys === 'VERIFIED'` (`kmsRoundTripVerified: true`, `7/7` domains configured).

### Step 4 — Cloud SQL Transport Security & Non-Owner Audit Role
1. Review and execute `/migrations/0003_audit_roles_provision.sql` as the Cloud SQL administrative owner (contains zero literal passwords).
2. Enable Cloud SQL IAM Database Authentication or Secret Manager credentials for `lhse_app_runtime`.
3. Configure an approved production transport:
   - **Cloud Run / GKE:** `DB_SOCKET_PATH=/cloudsql/<project>:<region>:<instance>`
   - **Cloud SQL Auth Proxy:** `DB_TRANSPORT_MODE=cloud_sql_proxy` + `SQL_HOST=127.0.0.1`
   - **Direct Private TLS:** `DB_SSL_MODE=verify-full` + `DB_SSL_CA_FILE=/path/to/server-ca.pem` (`rejectUnauthorized: true` is always enforced)
4. Verify via `GET /api/security/status` that `database-transport-security === 'VERIFIED'` and `audit-db-role-separation === 'VERIFIED'`.

### Step 5 — Firebase Admin Revocation IAM Verification
1. Ensure the production runtime service account has Firebase Identity Toolkit Admin permissions (`roles/firebaseauth.viewer` or `roles/firebaseauth.admin` as needed for `verifyIdToken(token, true)` and `revokeRefreshTokens`).
2. Confirm `GET /api/security/status` reports `session-binding-revocation === 'VERIFIED'` (`iamRevocationVerified: true`).

### Step 6 — ZKTeco K50 Office Collectors & Backup Restore Drill
1. Follow `/docs/ZKTECO_AGENT_SETUP.md` to deploy independent collectors at `VTE-HQ` and `HSA-OFFICE` (keep TCP port 4370 strictly on private office LANs).
2. Perform a Cloud SQL Point-in-Time Recovery (PITR) restore drill into a staging clone and verify GCS Vault object-version recovery, recording the verified restore reference in a signed `audit_integrity_checkpoints` entry.

### Step 7 — Release Verification & Feature Gate Activation (Only After Owner Sign-Off)
Run `npm run verify:release` before deployment, then enable production flags strictly after Phase 2 & Phase 3 Owner UAT sign-off:
```bash
APP_ENV=production
NODE_ENV=production
TRUSTED_ORIGINS=https://eoffice.lhse.la
PHASE2_UAT_APPROVED=true
PHASE3_UAT_APPROVED=true
HRM_ENABLED=true
PAYROLL_ENABLED=true
ZKTECO_AGENT_ENABLED=true
```
