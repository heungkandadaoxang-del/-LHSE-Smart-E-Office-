# LHSE Smart E-Office Enterprise — Phase 3 Final UAT Sign-Off Checklist (V3.1)

**Document Version:** V3.1  
**Baseline Commit:** `29e6e3ec4b351be088e2c648d857eee4edb67339`  
**Gate Status:** **STOPPED AT PHASE 3 FINAL UAT GATE — AWAITING OWNER SIGN-OFF BEFORE PHASE 4**  
**Production Release:** **PROHIBITED UNTIL ALL EXTERNAL PREREQUISITES AND UAT SIGNOFFS ARE COMPLETE**

---

## 1. Automated Pre-UAT Verification Summary (Completed)

| Gate | Scope | Automated Result | Status |
| --- | --- | --- | --- |
| Build & Typecheck | `vite build` + TypeScript (`npm run lint`) | Verified clean (`0` errors) | `VERIFIED` |
| Automated Test Suite | 5 test suites (`architectureRules`, `domainLogic`, `securityVerification`, `hrmPayroll`, `v31SecurityHardening`) | **54 / 54 passed** | `VERIFIED` |
| Cloud SQL Schema | 53 live PostgreSQL tables (`orgs=1`, `offices=2`, `depts=5`, `users=1` intact) | Applied & live-queried | `VERIFIED` |
| Production Feature Gates | `APP_ENV=production` fail-closed (`503 FEATURE_GATE_LOCKED`) without UAT flags | Unit-tested (`V3.1-01`) | `VERIFIED` |
| External Infrastructure | GCS, ClamAV/HTTP AV, Cloud KMS, Non-owner DB Role, Physical ZKTeco K50 | External GCP/hardware provisioning required | `BLOCKED` |

---

## 2. Human UAT Execution Checklist (Lao / English)

### A. Authentication, MFA & Session Isolation (Phase 2 Carry-Forward)
- [ ] **UAT-AUTH-01:** ອອກຈາກລະບົບ (Logout) ແລະ Login ຄືນດ້ວຍບັນຊີ Google ທີ່ອະນຸຍາດ (Authorized Google Sign-In)
- [ ] **UAT-AUTH-02:** ຕັ້ງຄ່າ Authenticator App ແລະ ຢືນຢັນ Step-Up MFA (TOTP Enroll & Verify)
- [ ] **UAT-AUTH-03:** ທົດສອບ Login ຈາກ Browser ທີ 2 ແລະ ຢືນຢັນວ່າ MFA ແຍກຕາມແຕ່ລະ Session (Per-session MFA isolation)
- [ ] **UAT-AUTH-04:** ຢືນຢັນວ່າບັນຊີທີ່ບໍ່ໄດ້ຮັບອະນຸຍາດຖືກປະຕິເສດ (Unauthorized email rejected — no auto-registration / no auto-promotion)

### B. HRM Core, Private Profiles & IT Admin Isolation
- [ ] **UAT-HRM-01:** ສ້າງ ແລະ ແກ້ໄຂຂໍ້ມູນພະນັກງານ, ສັນຍາຈ້າງ, ແລະ ເອກະສານ HR ໃນຂອບເຂດ `VTE-HQ` ແລະ `HSA-OFFICE` (Employee Master, Contracts & HR Documents)
- [ ] **UAT-HRM-02:** ເປີດເບິ່ງຂໍ້ມູນສ່ວນຕົວພະນັກງານ (ບັດປະຈຳຕົວ, ບັນຊີທະນາຄານ, ເງິນເດືອນ) ດ້ວຍ `HR_ADMIN` + Step-Up MFA ແລະ ກວດສອບວ່າ `PRIVATE_PROFILE_READ` / `PRIVATE_PROFILE_REVEAL` ຖືກບັນທຶກໃນ Audit Log
- [ ] **UAT-HRM-03:** ທົດສອບດ້ວຍ `SUPER_ADMIN` (IT Admin) ວ່າ **ບໍ່ສາມາດ** ເຂົ້າເບິ່ງ Private Profile, ຂໍ້ມູນເງິນເດືອນ, ສະລິບເງິນເດືອນ, ຫຼື ລາຍງານ HR/Payroll ໄດ້ (IT Admin privacy isolation)
- [ ] **UAT-HRM-04:** ທົດສອບດ້ວຍ `EMPLOYEE` ວ່າເຫັນໄດ້ສະເພາະຂໍ້ມູນຕົນເອງ ແລະ ບໍ່ສາມາດເຂົ້າເບິ່ງຂໍ້ມູນພະນັກງານຄົນອື່ນໄດ້

### C. Attendance, ZKTeco K50 Office Agents & Device Isolation
- [ ] **UAT-ATT-01:** ທົດສອບດ້ວຍ `EMPLOYEE` ແລະ `DEPT_MANAGER` ວ່າ **ບໍ່ສາມາດ** ເຂົ້າເບິ່ງລາຍຊື່ເຄື່ອງສະແກນ (`devices`), ການຈັບຄູ່ (`device-mappings`), ຫຼື agent credentials ໄດ້ (`403`)
- [ ] **UAT-ATT-02:** ທົດສອບ Import ໄຟລ໌ CSV ຈາກເຄື່ອງ ZKTeco K50 ແລະ ຢືນຢັນການປ້ອງກັນຂໍ້ມູນຊ້ຳ (Deduplication) ແລະ ການຄຳນວນມາຊ້າ/ກັບກ່ອນ/ຂາດວຽກ
- [ ] **UAT-ATT-03:** ລົງທະບຽນ ZKTeco Office Collector Agent ສຳລັບ `VTE-HQ` ແລະ `HSA-OFFICE` ດ້ວຍ Step-Up MFA, ທົດສອບ HMAC Push, ທົດສອບການປະຕິເສດ Replay (`409`), ທົດສອບ Cross-Office Rejection (`403`), Key Rotation, ແລະ Revocation
- [ ] **UAT-ATT-04:** ທົດສອບວັນພັກສະເພາະສຳນັກງານ (`VTE-HQ` vs `HSA-OFFICE` office-specific holiday calculation)

### D. Leave, Overtime, Business Trips & Central Approvals
- [ ] **UAT-LV-01:** ຍື່ນຄຳຮ້ອງຂໍລາພັກ (Leave), ຂໍເຮັດວຽກລ່ວງເວລາ (OT), ໄປວຽກຕ່າງແຂວງ (Business Trip), ແລະ ສະຫວັດດີການ (Welfare) ແລະ ຢືນຢັນວ່າເຊື່ອມຕໍ່ກັບສູນອະນຸມັດກາງ (`workflow_requests`)
- [ ] **UAT-LV-02:** ຢືນຢັນການປະຕິເສດການອະນຸມັດຄຳຮ້ອງຂອງຕົນເອງ (Self-approval blocked — SOD-01)
- [ ] **UAT-LV-03:** ຢືນຢັນວ່າບໍ່ສາມາດແກ້ໄຂຂໍ້ມູນເຂົ້າ-ອອກວຽກ ຫຼື ຍື່ນ/ອະນຸມັດລາພັກ/OT ໃນງວດເງິນເດືອນທີ່ຖືກລັອກແລ້ວ (`409 PAYROLL_PERIOD_LOCKED`)

### E. BigInt Payroll Engine, 7-State SoD & Employee Payslips
- [ ] **UAT-PAY-01:** ຢືນຢັນການຄຳນວນເງິນເດືອນດ້ວຍ BigInt (LAK integer), ປະກັນສັງຄົມ (SSO), ອາກອນລາຍໄດ້ສ່ວນບຸກຄົນ (Lao PIT ຂັ້ນໄດ), ຄ່າ OT, ແລະ ການຫັກມາຊ້າ/ຂາດວຽກ
- [ ] **UAT-PAY-02:** ຢືນຢັນວ່າການສ້າງ Payroll Run ຊ້ຳໃນງວດດຽວກັນຖືກປະຕິເສດ (`409 PAYROLL_DUPLICATE_RUN`)
- [ ] **UAT-PAY-03:** ດຳເນີນວົງຈອນ 7 ຂັ້ນຕອນ: `DRAFT → CALCULATED → HR_REVIEWED → FINANCE_REVIEWED → APPROVED → FINALIZED → PAID` ໂດຍແຍກບົດບາດ (SoD) ແລະ ຢືນຢັນ Step-Up MFA ໃນຂັ້ນ `APPROVED`, `FINALIZED`, ແລະ `PAID`
- [ ] **UAT-PAY-04:** ຢືນຢັນວ່າພະນັກງານ (`EMPLOYEE`) **ບໍ່ເຫັນ** ສະລິບເງິນເດືອນໃນສະຖານະ `DRAFT`/`CALCULATED`/`HR_REVIEWED`/`FINANCE_REVIEWED`/`APPROVED` ແລະ ເຫັນໄດ້ສະເພາະເມື່ອງວດເປັນ `FINALIZED` ຫຼື `PAID` ເທົ່ານັ້ນ
- [ ] **UAT-PAY-05:** ຢືນຢັນວ່າບັນທຶກ GL Journal ດຸ່ນດ່ຽງ (`Total Debit === Total Credit`) ແລະ ການປັບປຸງຍ້ອນຫຼັງ (Retro Adjustment) ບໍ່ແກ້ໄຂງວດທີ່ Finalized ແລ້ວ

### F. 14 HRM & Payroll Reports & Formula-Safe Exports
- [ ] **UAT-RPT-01:** ທົດສອບລາຍງານທັງ 14 ປະເພດ ແລະ ຢືນຢັນວ່າ `DEPT_MANAGER` ຖືກບັງຄັບຂອບເຂດພະແນກຕົນເອງ (server-side department filter pinning)
- [ ] **UAT-RPT-02:** ທົດສອບ Export CSV / Excel / PDF ວ່າບໍ່ມີຊ່ອງໂຫວ່ Formula Injection (`=`, `+`, `-`, `@`, `\t`, `\r`) ແລະ ມີການບັນທຶກ `HRM_REPORT_EXPORT` ໃນ Audit Log

### G. Security Verification Dashboard & Audit Hash Chain
- [ ] **UAT-SEC-01:** ກວດສອບໜ້າ Security Verification (`/api/security/status`) ວ່າສະແດງສະຖານະຈິງ (`VERIFIED` / `IMPLEMENTED` / `PARTIAL` / `BLOCKED`) ໂດຍບໍ່ປອມແປງສະຖານະ
- [ ] **UAT-SEC-02:** ກວດສອບ Audit Hash Chain Integrity ແລະ Signed Audit Checkpoints

---

## 3. Formal Owner Sign-Off Block (Required Before Phase 4)

| Role | Name | Decision (`APPROVED` / `REJECTED`) | Date | Signature / Note |
| --- | --- | --- | --- | --- |
| Project Owner / Executive Sponsor | | `PENDING` | | |
| HR Lead (ADM-FIN / HR) | | `PENDING` | | |
| Finance & Payroll Lead | | `PENDING` | | |
| Internal Audit (`AUDIT`) | | `PENDING` | | |
| Enterprise Security / Cloud Lead | | `PENDING` | | |

> **Gate Policy:** Phase 4 development MUST NOT begin and `PHASE3_UAT_APPROVED=true` MUST NOT be enabled in production until all required UAT sign-offs above are recorded and the external GCP prerequisites in `/docs/PRODUCTION_INFRASTRUCTURE_CHECKLIST.md` are provisioned and verified.
