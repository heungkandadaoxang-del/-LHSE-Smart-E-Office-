# LHSE Smart E-Office Enterprise V4.2 — Lao Labour Law Compliance Matrix

**Primary Legislation**: Lao Labour Law No. 43/NA, dated 24 December 2013 (Articles 51, 54, 55, 56, 57, 58, 98, 99) and Lao Social Security Law.
**Authoritative References**:
- Lao Official Gazette: `https://laoofficialgazette.gov.la/`
- ILO NATLEX (Lao PDR Labour Law): `https://natlex.ilo.org/dyn/natlex2/r/natlex/fe/details?p3_isn=96369`

> **Governance Rule**: Authoritative Lao-language legislation and newer Ministry of Labour and Social Welfare implementing regulations take precedence. No policy rule in PostgreSQL may be activated (`isActive = true`) until HR & Legal Counsel review and approve it (`legalVerificationStatus = 'HR_LEGAL_APPROVED'`).

---

## 1. Statutory & Enterprise Leave Type Compliance Matrix (14 Categories)

| # | Code | Lao Name | Category | Legal Reference | Eligibility & Entitlement Rules | Counting & Holiday Treatment | Salary & SSO Treatment | Deducts Annual? | Legal Sign-Off Status |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :-: | :---: |
| 1 | `ANNUAL_LEAVE` | ພັກປະຈຳປີ | `STATUTORY` | Law 43/NA Art. 57 | ≥ 1 year continuous service (`hasReachedOneYearAnniversary`); **15 working days** standard, **18 working days** ONLY with individual HR-approved hazard record | `WORKING_DAYS`; excludes weekly rest days, national holidays, substitute holidays, and approved customary holidays | `FULL_PAY` (100%); employer-caused unused leave compensation tracked separately | Yes (Own quota) | `LEGAL_REVIEW_REQUIRED` (in live DB until HR/Legal signs off) |
| 2 | `SICK_LEAVE` | ລາປ່ວຍ | `STATUTORY` | Law 43/NA Art. 56 | Monthly salaried: up to **30 paid working days/yr** with medical cert; Daily/Hourly/Piece-rate/Fixed-contract: requires **> 90 continuous days** | `WORKING_DAYS`; medical confidentiality enforced (`isMedicalConfidential = true`) | `FULL_PAY` (up to 30d); > 30d escalated to HR/SSO | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 3 | `PERSONAL_LEAVE` | ລາກິດສ່ວນຕົວ | `STATUTORY` | Law 43/NA Art. 58 | Qualifying events (marriage, immediate family bereavement, family hospitalization, spouse childbirth/miscarriage, natural disaster): **≥ 3 paid days per event** (NO unsupported 3-day annual cap) | `PER_EVENT` / `WORKING_DAYS` | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 4 | `MATERNITY_LEAVE` | ລາຄອດລູກ | `STATUTORY` | Law 43/NA Art. 98 & Social Security Law | Eligible female employees: **≥ 105 calendar days** with **≥ 42 days postpartum** floor | `CALENDAR_DAYS`; medical confidentiality enforced | `SSO_AND_EMPLOYER` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 5 | `MULTIPLE_BIRTH_LEAVE` | ລາຄອດລູກແຝດ | `STATUTORY` | Law 43/NA Art. 98 | Multiple/twin births: **≥ 120 calendar days** (≥ 42 days postpartum) | `CALENDAR_DAYS`; medical confidentiality enforced | `SSO_AND_EMPLOYER` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 6 | `MISCARRIAGE_LEAVE` | ລາພັກຫຼຸລູກ | `STATUTORY` | Law 43/NA Art. 98 | Physician-prescribed rest duration; routed directly to HR for privacy | `CALENDAR_DAYS`; medical confidentiality enforced | `SSO_AND_EMPLOYER` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 7 | `NURSING_BREAK` | ສິດພັກໃຫ້ນົມລູກ / ດູແລເດັກ | `STATUTORY` | Law 43/NA Art. 98–99 | Female employee with infant < 12 months: **1 paid hour/day** (`maxHourlyPerDay = 1.00`) | `HOURLY` (60 min/day) | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 8 | `CHILD_VACCINATION_LEAVE` | ລາພາລູກສັກວັກຊີນ | `STATUTORY` | Law 43/NA Art. 98–99 | Scheduled child vaccination with medical booklet proof | `WORKING_DAYS` / `HOURLY` | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 9 | `OCCUPATIONAL_INJURY_LEAVE` | ລາພັກອຸປະຕິເຫດແຮງງານ / ພະຍາດອາຊີບ | `STATUTORY` | Law 43/NA Art. 56, 99 & SSO Law | Strictly separated from ordinary 30-day sick leave quota | `CALENDAR_DAYS`; medical confidentiality enforced | `SSO_AND_EMPLOYER` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 10 | `UNPAID_LEAVE` | ລາພັກບໍ່ຮັບເງິນເດືອນ | `ENTERPRISE_BENEFIT` | LHSE Internal Policy | Prior Department + HR approval; triggers proportional BigInt payroll deduction | `WORKING_DAYS` | `UNPAID` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 11 | `TRAINING_LEAVE` | ລາຝຶກອົບຮົມວິຊາຊີບ | `ENTERPRISE_BENEFIT` | LHSE Training Policy | Approved professional training with invitation/syllabus | `WORKING_DAYS` | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 12 | `STUDY_LEAVE` | ລາສຶກສາຕໍ່ | `ENTERPRISE_BENEFIT` | LHSE Internal Policy | ≥ 1 year service + Executive MD & HR approval | `WORKING_DAYS` | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 13 | `COMPENSATORY_LEAVE` | ລາພັກຊົດເຊີຍ | `ENTERPRISE_BENEFIT` | LHSE Policy & Art. 51/54 | Earned from verified work on weekly rest/public holidays (ledger adjustment) | `WORKING_DAYS` | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |
| 14 | `SPECIAL_OFFICIAL_LEAVE` | ລາພັກພິເສດ / ໄປວຽກທາງການ | `ENTERPRISE_BENEFIT` | LHSE Enterprise Policy | Official mission / civic duty approved by MD/HR | `WORKING_DAYS` | `FULL_PAY` | **NO** | `LEGAL_REVIEW_REQUIRED` |

---

## 2. Weekly Rest & Public Holiday Rules (Articles 51, 54, 55)

- **Weekly Rest (`workDaysMask`)**: Configurable per employee in `employee_work_schedules` (supports 5-day Mon–Fri `1,2,3,4,5`, 6-day Mon–Sat `1,2,3,4,5,6`, and shift schedules).
- **Public & Substitute Holidays (`holiday_calendar`)**: Supports National holidays (`officeId = null`), Substitute holidays (when a public holiday falls on a weekly rest day), Customary holidays, and Office-specific holidays (`VTE-HQ` vs `HSA-OFFICE`).
- **Timezone**: All date parsing and boundary comparisons execute deterministically in `Asia/Vientiane` (`UTC+07:00`), including cross-year splitting (`yearlyBreakdown`) and leap years (e.g., 2024/2028 Feb 29).
