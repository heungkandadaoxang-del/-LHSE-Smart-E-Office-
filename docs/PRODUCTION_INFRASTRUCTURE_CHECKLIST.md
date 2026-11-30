# LHSE Smart E-Office Enterprise — Production Infrastructure & Security Cutover Checklist (V3.1)

**Document Version:** V3.1  
**Cloud Project:** `rare-sorter-fsmzh`  
**Cloud SQL Instance:** `ai-studio-684f5164` (`asia-southeast1`)  
**Current Environment:** Staging / Preview (`APP_ENV=development` or `staging`)  
**Production Readiness:** **`BLOCKED`** until all 6 external prerequisites below are provisioned, verified, and signed off.

---

## 1. Current Infrastructure Readiness Matrix (Honest 7-State)

| # | Control / External Service | Current Status | Code Implementation | Blocking Prerequisite |
| --- | --- | --- | --- | --- |
| 1 | Private Google Cloud Storage Bucket | `BLOCKED` | `src/lib/vaultStorage.ts` (`GcsVaultStorageAdapter`) | Provision private GCS bucket with UBLA + PAP enforced; set `VAULT_STORAGE_BACKEND=gcs`, `GCS_VAULT_BUCKET` |
| 2 | External Antivirus Engine (ClamAV / HTTP AV) | `BLOCKED` | `src/lib/antivirusScanner.ts` (`ClamAvTcpScanner`, `HttpAntivirusScanner`) | Deploy ClamAV daemon or managed HTTP AV scanner; set `ANTIVIRUS_MODE=clamav_tcp` or `http` and verify fail-closed quarantine |
| 3 | Google Cloud KMS Key Ring & CryptoKey | `BLOCKED` | `src/lib/cryptoEnvelope.ts` (wired to MFA, Private Profile, Vault Binary) | Provision Cloud KMS key in `asia-southeast1`; grant service account `roles/cloudkms.cryptoKeyEncrypterDecrypter`; set `KMS_KEY_RESOURCE_NAME`; verify live DEK round-trip (`roundTripVerified: true`) |
| 4 | Cloud SQL Non-Owner Audit DB Role | `BLOCKED` | `migrations/0003_audit_roles_provision.sql` + `inspectAuditDbRoleSeparation()` | Execute `0003` as Cloud SQL admin, configure IAM DB Auth or Secret Manager password for `lhse_app_runtime`, switch `DATABASE_URL` off `ai_studio_admin` |
| 5 | ZKTeco K50 Office Collector Agents (`VTE-HQ` & `HSA-OFFICE`) | `BLOCKED` | `scripts/zkteco-local-agent.ts` + `src/lib/zktecoAgentAuth.ts` + `zkteco_agents` / `zkteco_agent_nonces` | Deploy local LAN collector hosts at `VTE-HQ` and `HSA-OFFICE`, register office-scoped agents via Step-Up MFA, verify real K50 pushes & offline spool recovery |
| 6 | Owner Phase 2 & Phase 3 Final UAT Sign-Off | `BLOCKED` | `src/lib/featureGates.ts` | Complete `/docs/HRM_UAT_CHECKLIST.md`, obtain Owner/HR/Finance/Audit sign-offs, then enable production feature gate flags |

---

## 2. Step-by-Step GCP Provisioning Runbook

### Step 1 — Private GCS Bucket (Document Vault & HR Files)
1. Create a private bucket in `asia-southeast1` (e.g., `lhse-eoffice-vault-prod`).
2. Enforce **Uniform Bucket-Level Access (UBLA)** and **Public Access Prevention (`enforced`)**.
3. Enable Object Versioning and Customer-Managed Encryption Key (CMEK) if required by LHSE IT policy.
4. Grant the backend runtime service account least-privilege `roles/storage.objectAdmin` scoped strictly to that bucket.
5. Set environment variables:
   - `VAULT_STORAGE_BACKEND=gcs`
   - `GCS_VAULT_BUCKET=lhse-eoffice-vault-prod`

### Step 2 — External Antivirus Engine (Fail-Closed Quarantine)
1. Deploy ClamAV (`clamd` TCP 3310) on private VPC / Cloud Run sidecar OR an internal HTTP AV scanning service.
2. Set `ANTIVIRUS_MODE=clamav_tcp` (with `CLAMAV_HOST`, `CLAMAV_PORT`) or `ANTIVIRUS_MODE=http` (with `ANTIVIRUS_HTTP_URL`, `ANTIVIRUS_HTTP_TOKEN`).
3. Verify via EICAR test upload that:
   - Infected files are rejected/quarantined (`status = QUARANTINED`), never downloadable.
   - Scanner timeout/outage fails closed (blocks download/release rather than allowing unscanned files).

### Step 3 — Google Cloud KMS & Secret Manager
1. Create KMS KeyRing `lhse-eoffice-ring` and symmetric CryptoKey `lhse-envelope-key` in `asia-southeast1` with automatic 90-day rotation.
2. Store all 5 separated domain keys (`SESSION_SIGNING_KEY`, `MFA_ENCRYPTION_KEY`, `AUDIT_CHECKPOINT_SIGNING_KEY`, `VAULT_DOWNLOAD_TOKEN_SECRET`, `PRIVATE_PROFILE_ENCRYPTION_KEY`) in **Google Secret Manager** — never in `.env` files or git.
3. Set `KMS_KEY_RESOURCE_NAME=projects/<project>/locations/asia-southeast1/keyRings/lhse-eoffice-ring/cryptoKeys/lhse-envelope-key`.
4. Confirm `GET /api/security/status` reports `kms.status === 'VERIFIED'` and `kms.roundTripVerified === true`.
5. Run envelope re-wrap (`rewrapSecretEnvelopeAsync`) if migrating existing staging secrets onto KMS wrapping.

### Step 4 — Cloud SQL Audit Role Separation (Zero Literal Passwords)
1. Review `/migrations/0003_audit_roles_provision.sql` — note it creates `lhse_app_runtime` with `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT` and attaches append-only protection triggers on `audit_logs`, `security_events`, and `audit_integrity_checkpoints`.
2. Execute `0003_audit_roles_provision.sql` as the Cloud SQL administrative owner.
3. Grant login capability via **Cloud SQL IAM Database Authentication** (recommended) OR assign a high-entropy password from Secret Manager using `gcloud sql users set-password` (never commit passwords in SQL or code).
4. Update the runtime `DATABASE_URL` to connect as `lhse_app_runtime`.
5. Verify via `GET /api/security/status` that `auditDbRole.status === 'VERIFIED'`, `isOwner === false`, `canUpdate === false`, `canDelete === false`, `canTruncate === false`, and `inheritedPrivilegedRoles.length === 0`.

### Step 5 — ZKTeco K50 Office Collectors
Follow `/docs/ZKTECO_AGENT_SETUP.md` to deploy independent collectors at `VTE-HQ` and `HSA-OFFICE`. Keep TCP port 4370 strictly inside each office LAN.

### Step 6 — Production Feature Gate Activation (Only After Owner Sign-Off)
In `APP_ENV=production`, all Phase 3 HRM, Payroll, and ZKTeco Agent routes fail closed (`503 FEATURE_GATE_LOCKED`) unless ALL required flags are explicitly enabled:
```bash
APP_ENV=production
PHASE2_UAT_APPROVED=true
PHASE3_UAT_APPROVED=true
HRM_ENABLED=true
PAYROLL_ENABLED=true
ZKTECO_AGENT_ENABLED=true
```
Verify `/api/health` and `/api/security/status` after cutover before opening production access to LHSE employees.
