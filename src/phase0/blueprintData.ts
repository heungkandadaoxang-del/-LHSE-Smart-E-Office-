export type Language = 'lo' | 'en';

export interface BilingualText {
  lo: string;
  en: string;
}

export interface DepartmentSpec {
  code: string;
  nameLo: string;
  nameEn: string;
  primaryFocus: BilingualText;
}

export interface OfficeSpec {
  code: string;
  nameLo: string;
  nameEn: string;
  province: BilingualText;
  role: BilingualText;
}

export interface ModuleGroupSpec {
  id: string;
  number: string;
  nameLo: string;
  nameEn: string;
  targetPhase: number;
  submodules: string[];
  hasWorkflow: boolean;
  hasExports: boolean;
  specialNotes: BilingualText;
}

export interface DatabaseDomainSpec {
  id: string;
  number: string;
  nameLo: string;
  nameEn: string;
  migrationBatch: string;
  targetPhase: number;
  tables: string[];
  keyConstraints: string;
}

export interface BaseColumnSpec {
  name: string;
  sqlType: string;
  constraint: string;
  purposeLo: string;
  purposeEn: string;
}

export const STANDARD_BASE_COLUMNS: BaseColumnSpec[] = [
  { name: 'id', sqlType: 'UUID PRIMARY KEY', constraint: 'DEFAULT gen_random_uuid()', purposeLo: 'ລະຫັດຫຼັກ UUID ປະຈຳແຖວ', purposeEn: 'Immutable UUID primary key' },
  { name: 'organization_id', sqlType: 'UUID', constraint: 'NOT NULL FK → organizations(id)', purposeLo: 'ຂອບເຂດອົງກອນ (Tenant Scope)', purposeEn: 'Organization scope boundary' },
  { name: 'office_id', sqlType: 'UUID', constraint: 'FK → offices(id)', purposeLo: 'ຂອບເຂດຫ້ອງການ (VTE-HQ / HSA-OFFICE)', purposeEn: 'Office location scope (VTE-HQ / HSA-OFFICE)' },
  { name: 'department_id', sqlType: 'UUID', constraint: 'FK → departments(id)', purposeLo: 'ຂອບເຂດພະແນກ (ADM-FIN..AUDIT)', purposeEn: 'Department scope (ADM-FIN..AUDIT)' },
  { name: 'created_by', sqlType: 'UUID', constraint: 'FK → users(id)', purposeLo: 'ຜູ້ສ້າງລາຍການ (ສຳລັບ ABAC & SoD)', purposeEn: 'Record creator / owner for ABAC & SoD' },
  { name: 'updated_by', sqlType: 'UUID', constraint: 'FK → users(id)', purposeLo: 'ຜູ້ແກ້ໄຂລ່າສຸດ', purposeEn: 'Last modifying user' },
  { name: 'status', sqlType: 'VARCHAR(30)', constraint: "NOT NULL DEFAULT 'DRAFT'", purposeLo: 'ສະຖານະລາຍການ ຫຼື ເວີກໂຟລ', purposeEn: 'Record lifecycle or workflow status' },
  { name: 'created_at', sqlType: 'TIMESTAMPTZ', constraint: 'NOT NULL DEFAULT now()', purposeLo: 'ວັນເວລາສ້າງ (UTC → Asia/Vientiane)', purposeEn: 'Creation timestamp (UTC / Asia/Vientiane)' },
  { name: 'updated_at', sqlType: 'TIMESTAMPTZ', constraint: 'NOT NULL DEFAULT now()', purposeLo: 'ວັນເວລາແກ້ໄຂລ່າສຸດ', purposeEn: 'Last update timestamp' },
  { name: 'version', sqlType: 'INTEGER', constraint: 'NOT NULL DEFAULT 1', purposeLo: 'ເລກເວີຊັນ Optimistic Locking', purposeEn: 'Optimistic concurrency locking counter' },
];

export const MONOREPO_BLUEPRINT = {
  root: 'lhse-smart-e-office/',
  webFeatures: [
    'dashboard',
    'approvals',
    'documents',
    'crm',
    'fly-ash',
    'procurement',
    'inventory',
    'finance',
    'hr',
    'payroll',
    'assets',
    'fleet',
    'projects',
    'contracts',
    'audit',
    'workspace',
    'ai',
    'reports',
    'settings',
  ],
  webLayers: ['app', 'layouts', 'components', 'features', 'hooks', 'services', 'stores', 'guards', 'locales', 'public'],
  apiModules: [
    'auth',
    'iam',
    'organization',
    'employees',
    'documents',
    'workflow',
    'finance',
    'fly-ash',
    'procurement',
    'inventory',
    'assets',
    'fleet',
    'payroll',
    'audit',
    'reports',
    'notifications',
    'ai-gateway',
  ],
  apiLayers: ['modules', 'common', 'security', 'events', 'database', 'tests'],
  packages: ['ui', 'shared-types', 'validation', 'permissions'],
  databaseDirs: ['schema', 'migrations', 'seeds'],
  infrastructureDirs: ['docker', 'nginx', 'monitoring', 'backup'],
  testDirs: ['integration', 'e2e', 'security', 'performance'],
};

export interface SecurityControlSpec {
  id: string;
  asvsLevel: 'L2' | 'L3';
  domain: BilingualText;
  control: BilingualText;
  verification: BilingualText;
  targetPhase: string;
}

export interface PhaseRoadmapItem {
  phase: number;
  titleLo: string;
  titleEn: string;
  status: 'WAITING_FOR_USER_APPROVAL' | 'NOT_STARTED';
  summaryLo: string;
  summaryEn: string;
}

export interface UatCheckItem {
  id: string;
  textLo: string;
  textEn: string;
  docRef: string;
}

export const LHSE_ORGANIZATION = {
  appNameEn: 'LHSE Smart E-Office',
  appNameLo: 'ລະບົບ LHSE Smart E-Office ຄົບວົງຈອນ',
  organization: 'LHSE Enterprise',
  headcountEstimate: 103,
  defaultLanguage: 'lo' as const,
  secondaryLanguage: 'en' as const,
  timezone: 'Asia/Vientiane',
  currency: 'LAK',
  zktecoExampleAssetId: 'LHSE-FSCAN.008',
  phaseStatus: 'WAITING_FOR_USER_APPROVAL' as const,
  approvalCommand: 'APPROVE PHASE 0 — START PHASE 1',
};

export const LHSE_DEPARTMENTS: DepartmentSpec[] = [
  {
    code: 'ADM-FIN',
    nameLo: 'ພະແນກບໍລິຫານບັນຊີການເງິນ',
    nameEn: 'Administration, Accounting & Finance',
    primaryFocus: {
      lo: 'ບໍລິຫານທົ່ວໄປ, HR/ເງິນເດືອນ, ບັນຊີຄູ່, ງົບປະມານ ແລະ ການເງິນ',
      en: 'Administration, HR/Payroll, Double-Entry GL, Budgets & Treasury',
    },
  },
  {
    code: 'BIZ-PLAN',
    nameLo: 'ພະແນກທຸລະກິດແຜນການ',
    nameEn: 'Business & Planning',
    primaryFocus: {
      lo: 'ແຜນທຸລະກິດປະຈຳປີ, ລູກຄ້າ, ການຂາຍ, ຈັດຊື້ ແລະ ການຕິດຕາມໂຄງການ',
      en: 'Annual Business Plans, CRM/Sales, Procurement & Project Governance',
    },
  },
  {
    code: 'FLY-ASH',
    nameLo: 'ພະແນກທຸລະກິດຂີ້ເທົ່າລອຍ',
    nameEn: 'Fly Ash Business',
    primaryFocus: {
      lo: 'ຮັບ-ຈ່າຍຂີ້ເທົ່າລອຍ, ຕາຊັ່ງນ້ຳໜັກ, ຄຸນນະພາບ, ການຂົນສົ່ງ ແລະ ຄວາມປອດໄພໜ້າງານ',
      en: 'Fly Ash Receiving, Weighbridge, Quality Grades, Dispatch & Site Safety',
    },
  },
  {
    code: 'DEV',
    nameLo: 'ພະແນກພັດທະນາ',
    nameEn: 'Development Department',
    primaryFocus: {
      lo: 'ພັດທະນາໂຄງການໃໝ່, ວິສະວະກຳ, ລະບົບ IT ແລະ ນະວັດຕະກຳອົງກອນ',
      en: 'Project Development, Engineering, IT Systems & Enterprise Innovation',
    },
  },
  {
    code: 'AUDIT',
    nameLo: 'ຫ້ອງການກວດສອບພາຍໃນ',
    nameEn: 'Internal Audit Office',
    primaryFocus: {
      lo: 'ກວດສອບພາຍໃນຢ່າງເປັນອິດສະຫຼະ (Read-Only ຕໍ່ຂໍ້ມູນທຸລະກິດ), ປະເມີນຄວາມສ່ຽງ ແລະ CAPA',
      en: 'Independent Internal Audit (Scoped Read-Only on Business Data), Risk & CAPA',
    },
  },
];

export const LHSE_OFFICES: OfficeSpec[] = [
  {
    code: 'VTE-HQ',
    nameLo: 'ສຳນັກງານໃຫຍ່ ນະຄອນຫຼວງວຽງຈັນ',
    nameEn: 'Vientiane Head Office',
    province: { lo: 'ນະຄອນຫຼວງວຽງຈັນ', en: 'Vientiane Capital' },
    role: {
      lo: 'ສູນກາງບໍລິຫານ, ການເງິນ, ແຜນການ, ພັດທະນາ ແລະ ກວດສອບພາຍໃນ',
      en: 'Executive, Finance, HR, Planning, Development & Internal Audit HQ',
    },
  },
  {
    code: 'HSA-OFFICE',
    nameLo: 'ຫ້ອງການທຸລະກິດຂີ້ເທົ່າລອຍ ຫົງສາ',
    nameEn: 'Hongsa Fly Ash Office',
    province: { lo: 'ແຂວງໄຊຍະບູລີ', en: 'Xayaboury Province' },
    role: {
      lo: 'ສູນປະຕິບັດການຂີ້ເທົ່າລອຍ, ຕາຊັ່ງນ້ຳໜັກ, ຄັງສິນຄ້າ ແລະ ເຄື່ອງສະແກນນິ້ວມື ZKTeco LAN',
      en: 'Fly Ash Site Operations, Weighbridge, Stockyard & Local ZKTeco LAN',
    },
  },
];

export const MODULE_GROUPS: ModuleGroupSpec[] = [
  {
    id: 'g01-overview',
    number: '01',
    nameLo: 'ພາບລວມ ແລະ ສູນຄວບຄຸມ',
    nameEn: 'Overview & Command Center',
    targetPhase: 2,
    submodules: [
      'Application Center',
      'Personal Dashboard',
      'Executive Dashboard',
      'Analytics',
      'Command Center',
      'Approval Center',
      'Workflow Automation',
      'AI Assistant',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ຂໍ້ມູນແດຊບອດທັງໝົດດຶງຈາກຖານຂໍ້ມູນຈິງ; AI Assistant ຜ່ານ Backend Gemini ເທົ່ານັ້ນ',
      en: 'All dashboard metrics strictly DB-driven; AI Assistant via server-side Gemini proxy only',
    },
  },
  {
    id: 'g02-hr',
    number: '02',
    nameLo: 'ຊັບພະຍາກອນມະນຸດ ແລະ ເງິນເດືອນ',
    nameEn: 'Human Resources & Payroll',
    targetPhase: 3,
    submodules: [
      'Employee management',
      'Department management',
      'Organization chart',
      'Position management',
      'Attendance management',
      'ZKTeco device integration',
      'GPS attendance',
      'Shift management',
      'Leave management',
      'Overtime management',
      'Employee performance and KPI',
      'Training',
      'Payroll',
      'Payslip PDF',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ເກັບປະຫວັດການຍ້າຍພະແນກ/ຫ້ອງການ/ຕຳແໜ່ງ; ZKTeco ຜ່ານ Local Agent (LHSE-FSCAN.008)',
      en: 'Effective-dated assignment history; ZKTeco K50 via office Local Agent (LHSE-FSCAN.008)',
    },
  },
  {
    id: 'g03-finance',
    number: '03',
    nameLo: 'ບັນຊີ ແລະ ການເງິນ',
    nameEn: 'Accounting & Finance',
    targetPhase: 4,
    submodules: [
      'Revenue and expenses',
      'Chart of accounts',
      'Double-entry general ledger',
      'Journal entries',
      'Accounts payable',
      'Accounts receivable',
      'Budget management',
      'Payment requests',
      'Advance requests and settlements',
      'Bank reconciliation',
      'Capital and shareholders',
      'Financial reports',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ໃຊ້ DECIMAL(18,2) ເທົ່ານັ້ນ; ລາຍການທີ່ Post ແລ້ວແກ້ໄຂດ້ວຍ Reversal, ຫ້າມລຶບຖາວອນ',
      en: 'Strict DECIMAL(18,2) money types; posted entries corrected via reversals only, never deleted',
    },
  },
  {
    id: 'g04-business',
    number: '04',
    nameLo: 'ທຸລະກິດ ແລະ ລູກຄ້າ',
    nameEn: 'Business & Customers',
    targetPhase: 5,
    submodules: [
      'Customers',
      'Prospects',
      'Sales opportunities',
      'Customer activities',
      'Quotations',
      'Sales orders',
      'Invoices',
      'Optional POS (disabled by default)',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'POS ເປັນຟີເຈີເສີມທີ່ປິດໄວ້ໂດຍຄ່າເລີ່ມຕົ້ນໃນ system_settings',
      en: 'Optional POS feature flag disabled by default in system_settings',
    },
  },
  {
    id: 'g05-flyash',
    number: '05',
    nameLo: 'ທຸລະກິດຂີ້ເທົ່າລອຍ',
    nameEn: 'Fly Ash Business',
    targetPhase: 5,
    submodules: [
      'Fly ash receiving',
      'Product grade and quality records',
      'Stock management',
      'Weighbridge records',
      'Gross, tare and net weight',
      'Dispatch planning',
      'Delivery notes',
      'Transportation',
      'Customer contracts',
      'Sales volume reports',
      'Revenue and cost analysis',
      'Site safety and operational incident reporting',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ຮອງຮັບໜ້າງານຫົງສາ (HSA-OFFICE), ກວດສອບ Gross >= Tare ດ້ວຍ DECIMAL(14,3)',
      en: 'Built for HSA-OFFICE operations; enforces Gross >= Tare with DECIMAL(14,3) precision',
    },
  },
  {
    id: 'g06-procurement',
    number: '06',
    nameLo: 'ຈັດຊື້ ແລະ ສາງສິນຄ້າ',
    nameEn: 'Procurement & Inventory',
    targetPhase: 6,
    submodules: [
      'Product master',
      'Suppliers',
      'Purchase requests',
      'Supplier quotations',
      'Quotation comparison',
      'Purchase orders',
      'Goods receiving',
      'Inventory movements',
      'Warehouse transfer',
      'Stock adjustment',
      'Stock count',
      'Reorder alerts',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ແຍກສິດຜູ້ຂໍຊື້, ຜູ້ອະນຸມັດ PO ແລະ ຜູ້ຮັບສິນຄ້າເຂົ້າສາງ (SoD)',
      en: 'Enforces Segregation of Duties between PR requester, PO approver & GRN receiver',
    },
  },
  {
    id: 'g07-assets',
    number: '07',
    nameLo: 'ຊັບສິນຄົງທີ່ ແລະ ຍານພາຫະນະ',
    nameEn: 'Assets & Fleet',
    targetPhase: 6,
    submodules: [
      'Fixed assets',
      'Asset categories',
      'Asset assignment',
      'QR code asset identification',
      'Asset transfer',
      'Asset maintenance',
      'Depreciation',
      'Asset disposal',
      'Vehicle management',
      'Vehicle booking',
      'Driver assignment',
      'Fuel records',
      'Mileage',
      'Vehicle maintenance',
      'Insurance and registration expiration',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ຮອງຮັບ QR Code ລະບຸຊັບສິນ ແລະ ແຈ້ງເຕືອນປະກັນໄພ/ທະບຽນລົດໝົດອາຍຸ',
      en: 'QR code asset tagging and proactive insurance/registration expiry tracking',
    },
  },
  {
    id: 'g08-projects',
    number: '08',
    nameLo: 'ແຜນການ ແລະ ໂຄງການ',
    nameEn: 'Planning & Projects',
    targetPhase: 7,
    submodules: [
      'Annual business plans',
      'Projects',
      'Project budgets',
      'Milestones',
      'Tasks',
      'Kanban board',
      'Gantt chart',
      'Project expenses',
      'Risk register',
      'Progress reports',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ເຊື່ອມໂຍງງົບປະມານໂຄງການກັບບັນຊີ ແລະ ບົດລາຍງານຄວາມຄືບໜ້າ',
      en: 'Links project cost tracking with Finance budgets and milestone progress reports',
    },
  },
  {
    id: 'g09-edocument',
    number: '09',
    nameLo: 'ເອກະສານອີເລັກໂທຣນິກ',
    nameEn: 'E-Document',
    targetPhase: 7,
    submodules: [
      'Incoming letters',
      'Outgoing letters',
      'Internal documents',
      'Document routing',
      'Document approval',
      'Contracts',
      'Document repository',
      'Document version history',
      'Document access classification',
      'Meeting room booking',
      'Meeting minutes',
      'Corporate policies',
      'Internal electronic approval records',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ຈັດລະດັບຊັ້ນຄວາມລັບເອກະສານ (Public/Internal/Restricted/Confidential) ແລະ ປະຫວັດເວີຊັນ',
      en: 'Enforces 4-tier document access classification with full version history & private signed URLs',
    },
  },
  {
    id: 'g10-audit',
    number: '10',
    nameLo: 'ກວດສອບພາຍໃນ',
    nameEn: 'Internal Audit',
    targetPhase: 7,
    submodules: [
      'Audit plans',
      'Audit engagements',
      'Audit findings',
      'Risk assessment',
      'Corrective actions',
      'Evidence management',
      'Follow-up',
      'Audit reports',
      'Business audit trails',
    ],
    hasWorkflow: true,
    hasExports: true,
    specialNotes: {
      lo: 'ຜູ້ກວດສອບພາຍໃນມີສິດອ່ານຂ້າມໂມດູນແບບເປັນອິດສະຫຼະ ໂດຍບໍ່ສາມາດແກ້ໄຂຂໍ້ມູນທຸລະກິດ',
      en: 'Independent scoped read access across modules with zero business-record mutation privileges',
    },
  },
  {
    id: 'g11-collab',
    number: '11',
    nameLo: 'ການສື່ສານ ແລະ ຮ່ວມມື',
    nameEn: 'Collaboration',
    targetPhase: 8,
    submodules: [
      'Private chat',
      'Department group chat',
      'Workplace channels',
      'Announcements',
      'Calendar',
      'Internal notifications',
      'Web push notifications',
      'AI translation',
      'IT helpdesk',
    ],
    hasWorkflow: false,
    hasExports: false,
    specialNotes: {
      lo: 'Web Push ໃຊ້ Feature Detection ພ້ອມ Fallback ແຈ້ງເຕືອນພາຍໃນລະບົບ; ແປພາສາ ລາວ-ອັງກິດ',
      en: 'Feature-detected Web Push with in-app fallback; RBAC-protected channels & Lao-EN translation',
    },
  },
  {
    id: 'g12-reporting',
    number: '12',
    nameLo: 'ລາຍງານວິເຄາະ',
    nameEn: 'Enterprise Reporting',
    targetPhase: 8,
    submodules: [
      'Executive reports',
      'Department reports',
      'Office location reports',
      'HR reports',
      'Attendance reports',
      'Finance reports',
      'Procurement reports',
      'Fly ash reports',
      'Project reports',
      'Asset and fleet reports',
      'Custom reports',
    ],
    hasWorkflow: false,
    hasExports: true,
    specialNotes: {
      lo: 'ສົ່ງອອກ PDF (ຟອນລາວ), Excel, CSV ຕາມສິດຜູ້ໃຊ້; ລາຍງານການເງິນກົງກັບລາຍການທີ່ອະນຸມັດ',
      en: 'Role-scoped Lao PDF, Excel & CSV exports reconciling directly against approved source records',
    },
  },
  {
    id: 'g13-sysadmin',
    number: '13',
    nameLo: 'ຄຸ້ມຄອງລະບົບ',
    nameEn: 'System Administration',
    targetPhase: 1,
    submodules: [
      'Organization settings',
      'Office locations',
      'User management',
      'Role management',
      'Permission management',
      'Approval configurations',
      'System settings',
      'ZKTeco devices',
      'Integration APIs',
      'Security center',
      'Audit logs',
      'Backup and restore',
      'System monitoring',
    ],
    hasWorkflow: false,
    hasExports: true,
    specialNotes: {
      lo: 'Super Admin ບໍ່ໄດ້ຮັບສິດການເງິນ, ເງິນເດືອນ ຫຼື ເອກະສານລັບ HR ໂດຍອັດຕະໂນມັດ (SOD-02)',
      en: 'Super Admin excluded from Finance, Payroll & Confidential HR access by default (SOD-02)',
    },
  },
];

export const DATABASE_DOMAINS: DatabaseDomainSpec[] = [
  {
    id: 'db-org',
    number: '01',
    nameLo: 'ໂຄງສ້າງອົງກອນ',
    nameEn: 'Organization',
    migrationBatch: '0001_init_org_security_system',
    targetPhase: 1,
    tables: [
      'organizations',
      'offices',
      'departments',
      'positions',
      'employees',
      'employee_assignments',
      'reporting_relationships',
    ],
    keyConstraints: 'UUID PKs; offices & departments strictly separated; effective-dated assignment history',
  },
  {
    id: 'db-sec',
    number: '02',
    nameLo: 'ຄວາມປອດໄພ ແລະ ການກວດສອບ',
    nameEn: 'Security & Audit',
    migrationBatch: '0001_init_org_security_system',
    targetPhase: 1,
    tables: [
      'users',
      'roles',
      'permissions',
      'user_roles',
      'role_permissions',
      'access_scopes',
      'sessions',
      'audit_logs',
      'security_events',
    ],
    keyConstraints: 'Hashed session tokens; append-only SHA-256 hash-chained audit_logs with redaction',
  },
  {
    id: 'db-hr',
    number: '03',
    nameLo: 'ຊັບພະຍາກອນມະນຸດ ແລະ ເງິນເດືອນ',
    nameEn: 'HR, Attendance & Payroll',
    migrationBatch: '0003_hr_attendance_payroll',
    targetPhase: 3,
    tables: [
      'attendance_devices',
      'device_user_mappings',
      'raw_attendance_events',
      'attendance_records',
      'shifts',
      'leave_types',
      'leave_balances',
      'leave_requests',
      'overtime_requests',
      'payroll_periods',
      'payroll_runs',
      'payroll_items',
      'payslips',
      'performance_reviews',
      'training_records',
    ],
    keyConstraints: 'Immutable raw_attendance_events; DECIMAL(18,2) payroll_items; zero biometric templates',
  },
  {
    id: 'db-biz',
    number: '04',
    nameLo: 'ທຸລະກິດ ແລະ ລູກຄ້າ',
    nameEn: 'Business & Customers',
    migrationBatch: '0005_flyash_crm',
    targetPhase: 5,
    tables: [
      'customers',
      'prospects',
      'deals',
      'customer_activities',
      'quotations',
      'sales_orders',
      'sales_order_items',
      'invoices',
      'invoice_items',
      'payments',
    ],
    keyConstraints: 'DECIMAL(18,2) pricing/totals; referential links to Finance AR postings',
  },
  {
    id: 'db-flyash',
    number: '05',
    nameLo: 'ທຸລະກິດຂີ້ເທົ່າລອຍ',
    nameEn: 'Fly Ash Operations',
    migrationBatch: '0005_flyash_crm',
    targetPhase: 5,
    tables: [
      'ash_grades',
      'ash_receipts',
      'quality_tests',
      'weighbridge_records',
      'dispatches',
      'delivery_notes',
      'site_safety_incidents',
    ],
    keyConstraints: 'DECIMAL(14,3) gross/tare/net weights; CHECK(gross_weight_kg >= tare_weight_kg)',
  },
  {
    id: 'db-proc',
    number: '06',
    nameLo: 'ການຈັດຊື້',
    nameEn: 'Procurement',
    migrationBatch: '0006_procurement_inventory_assets',
    targetPhase: 6,
    tables: [
      'suppliers',
      'purchase_requests',
      'purchase_request_items',
      'supplier_quotations',
      'purchase_orders',
      'purchase_order_items',
      'goods_receipts',
      'goods_receipt_items',
    ],
    keyConstraints: '3-way matching chain PR -> PO -> GRN with SoD actor validation',
  },
  {
    id: 'db-inv',
    number: '07',
    nameLo: 'ສາງສິນຄ້າ',
    nameEn: 'Inventory',
    migrationBatch: '0006_procurement_inventory_assets',
    targetPhase: 6,
    tables: ['products', 'warehouses', 'stock_movements', 'stock_reservations', 'stock_counts'],
    keyConstraints: 'Immutable stock_movements ledger inside DB transactions; office-linked warehouses',
  },
  {
    id: 'db-fin',
    number: '08',
    nameLo: 'ບັນຊີ ແລະ ການເງິນ',
    nameEn: 'Accounting & Finance',
    migrationBatch: '0004_finance_ledger',
    targetPhase: 4,
    tables: [
      'accounts',
      'fiscal_periods',
      'journal_entries',
      'journal_lines',
      'budgets',
      'budget_allocations',
      'payment_requests',
      'advances',
      'bank_reconciliations',
    ],
    keyConstraints: 'Balanced SUM(debit)=SUM(credit) DECIMAL(18,2); reversals only on posted journals',
  },
  {
    id: 'db-proj',
    number: '09',
    nameLo: 'ແຜນການ ແລະ ໂຄງການ',
    nameEn: 'Planning & Projects',
    migrationBatch: '0007_projects_edocs_audit_collab',
    targetPhase: 7,
    tables: [
      'annual_business_plans',
      'projects',
      'project_members',
      'milestones',
      'tasks',
      'task_dependencies',
      'project_budgets',
      'project_costs',
      'project_risks',
    ],
    keyConstraints: 'Cycle-safe task dependencies; project cost rollups linked to budgets',
  },
  {
    id: 'db-assets',
    number: '10',
    nameLo: 'ຊັບສິນ ແລະ ຍານພາຫະນະ',
    nameEn: 'Assets & Fleet',
    migrationBatch: '0006_procurement_inventory_assets',
    targetPhase: 6,
    tables: [
      'asset_categories',
      'assets',
      'asset_assignments',
      'asset_movements',
      'depreciation_records',
      'maintenance_records',
      'vehicles',
      'vehicle_bookings',
      'fuel_logs',
      'mileage_logs',
    ],
    keyConstraints: 'Unique QR asset code tokens; expiry tracking for vehicle insurance/registration',
  },
  {
    id: 'db-docs',
    number: '11',
    nameLo: 'ເອກະສານອີເລັກໂທຣນິກ',
    nameEn: 'E-Documents',
    migrationBatch: '0007_projects_edocs_audit_collab',
    targetPhase: 7,
    tables: [
      'documents',
      'document_versions',
      'document_permissions',
      'document_routes',
      'incoming_letters',
      'outgoing_letters',
      'contracts',
      'meetings',
      'attachments',
    ],
    keyConstraints: '4-tier classification; private object keys + SHA-256 checksums + scan status',
  },
  {
    id: 'db-wf',
    number: '12',
    nameLo: 'ລະບົບເວີກໂຟລກາງ',
    nameEn: 'Central Workflows',
    migrationBatch: '0002_workflow_engine',
    targetPhase: 2,
    tables: [
      'workflow_definitions',
      'workflow_versions',
      'workflow_steps',
      'workflow_instances',
      'approval_tasks',
      'approval_actions',
      'delegation_rules',
    ],
    keyConstraints: 'Immutable workflow_versions; idempotency keys & optimistic version locking',
  },
  {
    id: 'db-collab',
    number: '13',
    nameLo: 'ການສື່ສານພາຍໃນ',
    nameEn: 'Collaboration',
    migrationBatch: '0007_projects_edocs_audit_collab',
    targetPhase: 8,
    tables: [
      'channels',
      'channel_members',
      'messages',
      'notifications',
      'push_subscriptions',
      'announcements',
      'helpdesk_tickets',
    ],
    keyConstraints: 'RBAC-enforced channel membership; user push subscriptions cleared on logout',
  },
  {
    id: 'db-audit',
    number: '14',
    nameLo: 'ກວດສອບພາຍໃນ',
    nameEn: 'Internal Audit',
    migrationBatch: '0007_projects_edocs_audit_collab',
    targetPhase: 7,
    tables: [
      'audit_plans',
      'audit_engagements',
      'audit_findings',
      'corrective_actions',
      'audit_evidence',
    ],
    keyConstraints: 'Isolated audit workspace; evidence linked to private encrypted attachments',
  },
  {
    id: 'db-sys',
    number: '15',
    nameLo: 'ຄຸ້ມຄອງລະບົບ',
    nameEn: 'System Administration',
    migrationBatch: '0001_init_org_security_system',
    targetPhase: 1,
    tables: ['system_settings', 'integrations', 'sync_jobs', 'backup_records', 'outbox_events'],
    keyConstraints: 'Transactional outbox_events; typed settings (pos.enabled=false by default)',
  },
];

export const SECURITY_CONTROLS: SecurityControlSpec[] = [
  {
    id: 'SEC-01',
    asvsLevel: 'L3',
    domain: { lo: 'ການຢືນຢັນຕົວຕົນ ແລະ MFA', en: 'Authentication, Argon2id & MFA' },
    control: {
      lo: 'Session Cookie ແບບ HttpOnly/Secure/SameSite, Argon2id, ແລະ ບັງຄັບ TOTP MFA ສຳລັບບັນຊີສິດສູງ',
      en: 'Opaque HttpOnly/Secure/SameSite session cookies, Argon2id hashing & mandatory TOTP MFA for privileged roles',
    },
    verification: {
      lo: 'ຫ້າມເກັບ Token ຫຼື ລະຫັດຜ່ານໃນ localStorage; ກວດສອບ session revocation ຝັ່ງ Server',
      en: 'Zero auth tokens in localStorage; server-side revocation & lockout verification',
    },
    targetPhase: 'Phase 1',
  },
  {
    id: 'SEC-02',
    asvsLevel: 'L3',
    domain: { lo: 'ການແຍກໜ້າທີ່ (SoD) ແລະ IDOR/BOLA', en: 'RBAC/ABAC, SoD & IDOR/BOLA' },
    control: {
      lo: 'ປະຕິເສດໂດຍຄ່າເລີ່ມຕົ້ນ (Deny-by-Default) ທຸກ API, ລາຍງານ, Export, WebSocket ແລະ AI; ແຍກສິດ Super Admin ອອກຈາກການເງິນ/ເງິນເດືອນ',
      en: 'Deny-by-default across APIs, exports, search, WS & AI; Super Admin excluded from Finance/Payroll/Confidential HR',
    },
    verification: {
      lo: 'ທົດສອບ Automated Policy Engine ໃນ Phase 0 + API Integration Tests ໃນ Phase 1+',
      en: 'Unit-tested Policy Engine in Phase 0 + API IDOR/SoD integration tests in Phase 1+',
    },
    targetPhase: 'Phase 0–1',
  },
  {
    id: 'SEC-03',
    asvsLevel: 'L2',
    domain: { lo: 'CSRF, CORS, CSP ແລະ Input Validation', en: 'CSRF, Strict CORS, CSP & Zod' },
    control: {
      lo: 'CSRF Token ທຸກ Mutation, Strict CORS Allowlist, Content-Security-Policy, Rate Limiting ແລະ Parameterized Prisma Queries',
      en: 'Session-bound CSRF tokens, strict CORS allowlist, CSP headers, rate limiting & strict Zod + Prisma parameterization',
    },
    verification: {
      lo: 'Security headers & malformed payload rejection tests ໃນ Express middleware',
      en: 'Automated header inspection and malformed/injection payload test suite',
    },
    targetPhase: 'Phase 1',
  },
  {
    id: 'SEC-04',
    asvsLevel: 'L3',
    domain: { lo: 'ໄຟລ໌ແນບ ແລະ ການເກັບຮັກສາສ່ວນຕົວ', en: 'Private Object Storage & Quarantine' },
    control: {
      lo: 'ກວດສອບ Magic Bytes + ຂະໜາດໄຟລ໌, ກັກກັນສະແກນ Malware, ເກັບໃນ Private S3 ແລະ ດາວໂຫຼດດ້ວຍ Signed URL ອາຍຸສັ້ນ',
      en: 'Magic-byte MIME checks, malware quarantine adapter, private S3 bucket & short-lived authorized signed URLs',
    },
    verification: {
      lo: 'Adapter contract tests; Preview ລະບຸ DEV_LOCAL_ADAPTER ຢ່າງຊັດເຈນ',
      en: 'Storage adapter verification; preview explicitly surfaces DEV_LOCAL_ADAPTER state',
    },
    targetPhase: 'Phase 1 / 7',
  },
  {
    id: 'SEC-05',
    asvsLevel: 'L3',
    domain: { lo: 'ຂອບເຂດ ZKTeco K50 (LHSE-FSCAN.008)', en: 'ZKTeco K50 Biometric Boundary' },
    control: {
      lo: 'Local Attendance Agent ສົ່ງຂໍ້ມູນອອກ HTTPS ຈາກ LAN ຫ້ອງການ; ຫ້າມເປີດ Port ສູ່ອິນເຕີເນັດ ແລະ ຫ້າມອັບໂຫຼດລາຍນິ້ວມື',
      en: 'Outbound HTTPS Local Agent from office LANs; zero public device ports; zero biometric templates uploaded',
    },
    verification: {
      lo: 'Payload schema rejects biometric fields; ອຸປະກອນສະແດງ OFFLINE ຈົນກວ່າຈະຢືນຢັນ Heartbeat ຈິງ',
      en: 'Strict ingress schema rejects biometric fields; devices never marked online without verified sync',
    },
    targetPhase: 'Phase 3',
  },
  {
    id: 'SEC-06',
    asvsLevel: 'L3',
    domain: { lo: 'ຄວາມປອດໄພ AI Assistant (Gemini)', en: 'Server-Side Gemini AI & DLP Guard' },
    control: {
      lo: 'ເອີ້ນຜ່ານ Backend ເທົ່ານັ້ນ, ກັ່ນຕອງ RBAC ກ່ອນດຶງຂໍ້ມູນ, ປ້ອງກັນ Prompt Injection, ຫ້າມສົ່ງເງິນເດືອນ/ຂໍ້ມູນລັບ ແລະ ຫ້າມ AI ອະນຸມັດອັດຕະໂນມັດ',
      en: 'Server-side Gemini only; RBAC pre-filtering; prompt-injection isolation; payroll/biometric DLP block; read/draft-only',
    },
    verification: {
      lo: 'Tool registry enforces zero write tools; redaction unit tests before AI prompt assembly',
      en: 'AI tool registry enforces read/draft-only + DLP redaction tests',
    },
    targetPhase: 'Phase 8',
  },
  {
    id: 'SEC-07',
    asvsLevel: 'L3',
    domain: { lo: 'ບັນທຶກການກວດສອບ ແລະ ການສຳຮອງຂໍ້ມູນ', en: 'Audit Integrity & Encrypted Backups' },
    control: {
      lo: 'Audit Logs ແບບ Append-Only ພ້ອມ Redact ຄ່າລັບ + Hash Chain; ການສຳຮອງຂໍ້ມູນເຂົ້າລະຫັດ ແລະ ທົດສອບກູ້ຄືນ',
      en: 'Append-only redacted audit logs with SHA-256 hash chain; encrypted backups & scheduled restore drills',
    },
    verification: {
      lo: 'Audit redactor tests + hash-chain verifier + backup_records drill logs',
      en: 'Redaction unit tests, hash-chain integrity check & documented restore drills',
    },
    targetPhase: 'Phase 1 / 8',
  },
];

export const PHASE_ROADMAP: PhaseRoadmapItem[] = [
  {
    phase: 0,
    titleLo: 'ວິເຄາະຄວາມຕ້ອງການ ແລະ ສະຖາປັດຕະຍະກຳ',
    titleEn: 'Requirement Analysis & Enterprise Architecture',
    status: 'WAITING_FOR_USER_APPROVAL',
    summaryLo: 'ເອກະສານ 9 ສະບັບ, ໂຄງສ້າງຖານຂໍ້ມູນ 15 ໂດເມນ, RBAC/SoD, ເວີກໂຟລ, ຄວາມປອດໄພ ASVS L2/L3 ແລະ Blueprint Console',
    summaryEn: '9 governance docs, 15-domain schema, RBAC/SoD policy engine, workflow state machine, ASVS L2/L3 security & Blueprint Console',
  },
  {
    phase: 1,
    titleLo: 'ພື້ນຖານລະບົບ, ຖານຂໍ້ມູນ, Auth/RBAC ແລະ App Shell',
    titleEn: 'Platform Foundation, PostgreSQL/Prisma, Auth/RBAC & App Shell',
    status: 'NOT_STARTED',
    summaryLo: 'Cloud SQL PostgreSQL, Prisma 0001, Session/MFA/CSRF, RBAC/SoD Middleware, Audit Logs, ອົງກອນ/ຫ້ອງການ/ພະແນກ, SweetAlert2 alertService',
    summaryEn: 'Cloud SQL PostgreSQL, Prisma 0001, Sessions/MFA/CSRF, RBAC/SoD middleware, Audit Logs, Org/Offices/Depts, SweetAlert2 alertService',
  },
  {
    phase: 2,
    titleLo: 'ລະບົບເວີກໂຟລກາງ, ສູນອະນຸມັດ ແລະ HR ຫຼັກ',
    titleEn: 'Central Workflow Engine, Approval Center & Core HR',
    status: 'NOT_STARTED',
    summaryLo: 'Workflow Engine ພ້ອມ Versioning/Idempotency, Approval Center, ພະນັກງານ, ປະຫວັດການຍ້າຍ, ຕຳແໜ່ງ ແລະ ຜັງອົງກອນ',
    summaryEn: 'Versioned Workflow Engine, Approval Center, Employee master, Assignment History, Positions & Org Chart',
  },
  {
    phase: 3,
    titleLo: 'ເຂົ້າ-ອອກວຽກ, ZKTeco K50, ລາພັກ, OT ແລະ ເງິນເດືອນ',
    titleEn: 'Attendance, ZKTeco K50 Agent, Leave, Overtime & Payroll',
    status: 'NOT_STARTED',
    summaryLo: 'ZKTeco Local Agent (LHSE-FSCAN.008), GPS Geofence, ກະວຽກ, ລາພັກ, OT, KPI, Payroll DECIMAL ແລະ Payslip PDF ຟອນລາວ',
    summaryEn: 'ZKTeco Local Agent (LHSE-FSCAN.008), GPS geofence, Shifts, Leave, OT, KPI, Payroll & Lao PDF Payslips',
  },
  {
    phase: 4,
    titleLo: 'ບັນຊີຄູ່ ແລະ ການເງິນ',
    titleEn: 'Double-Entry Accounting & Finance',
    status: 'NOT_STARTED',
    summaryLo: 'ຜັງບັນຊີ, General Ledger, Journal Entries + Reversals, AP/AR, ງົບປະມານ, ຂໍເບີກຈ່າຍ, ເງິນລ່ວງໜ້າ ແລະ Bank Reconciliation',
    summaryEn: 'Chart of Accounts, Double-Entry GL, Journals + Reversals, AP/AR, Budgets, Payment/Advance Requests & Bank Reconciliation',
  },
  {
    phase: 5,
    titleLo: 'ທຸລະກິດຂີ້ເທົ່າລອຍ ແລະ ລູກຄ້າ/ການຂາຍ',
    titleEn: 'Fly Ash Operations & Business CRM',
    status: 'NOT_STARTED',
    summaryLo: 'ຮັບຂີ້ເທົ່າລອຍ, ຄຸນນະພາບ, ຕາຊັ່ງ Gross/Tare/Net, ຈັດສົ່ງ, ຄວາມປອດໄພໜ້າງານ, ລູກຄ້າ, ໃບສະເໜີລາຄາ, ໃບສັ່ງຂາຍ ແລະ ໃບເກັບເງິນ',
    summaryEn: 'Fly Ash Receiving, Quality Grades, Weighbridge Gross/Tare/Net, Dispatch, Site Safety, CRM, Quotations, Orders & Invoices',
  },
  {
    phase: 6,
    titleLo: 'ຈັດຊື້, ສາງສິນຄ້າ, ຊັບສິນຄົງທີ່ ແລະ ຍານພາຫະນະ',
    titleEn: 'Procurement, Inventory, Fixed Assets & Fleet',
    status: 'NOT_STARTED',
    summaryLo: 'PR/Quotation/PO/GRN, ການເຄື່ອນໄຫວສາງ, ຊັບສິນ QR Code, ຄ່າຫຼຸ້ຍຫ້ຽນ, ຈອງລົດ, ນ້ຳມັນ, ເລກໄມ ແລະ ແຈ້ງເຕືອນປະກັນໄພ',
    summaryEn: 'PR/PO/GRN, Stock Movements, QR Fixed Assets, Depreciation, Fleet Booking, Fuel/Mileage & Expiry Alerts',
  },
  {
    phase: 7,
    titleLo: 'ໂຄງການ, ເອກະສານອີເລັກໂທຣນິກ ແລະ ກວດສອບພາຍໃນ',
    titleEn: 'Projects, E-Document & Internal Audit',
    status: 'NOT_STARTED',
    summaryLo: 'ແຜນປະຈຳປີ, Kanban/Gantt, ຄວາມສ່ຽງ, ໜັງສືເຂົ້າ-ອອກ, ຊັ້ນຄວາມລັບ, ຫ້ອງປະຊຸມ, Audit Plans/Findings/CAPA',
    summaryEn: 'Annual Plans, Kanban/Gantt, Risk Register, Incoming/Outgoing Letters, Document Classification, Meetings & Internal Audit',
  },
  {
    phase: 8,
    titleLo: 'ການສື່ສານ, AI Assistant, ລາຍງານວິເຄາະ ແລະ PWA Hardening',
    titleEn: 'Collaboration, Gemini AI, Reporting & PWA Hardening',
    status: 'NOT_STARTED',
    summaryLo: 'Chat/Channels/Helpdesk, Gemini AI (RBAC + DLP), ລາຍງານ 11 ກຸ່ມ + ຟອນລາວ PDF/Excel/CSV, PWA Offline Shell & Security Audit',
    summaryEn: 'Chat/Channels/Helpdesk, Gemini AI (RBAC + DLP), 11 Report Suites + Lao PDF/Excel/CSV, PWA & Security Verification',
  },
];

export const PHASE0_UAT_CHECKLIST: UatCheckItem[] = [
  {
    id: 'uat-1',
    textLo: 'ຢືນຢັນໂຄງສ້າງ LHSE: 5 ພະແນກ (ADM-FIN, BIZ-PLAN, FLY-ASH, DEV, AUDIT) ແລະ 2 ຫ້ອງການແຍກກັນ (VTE-HQ, HSA-OFFICE)',
    textEn: 'Confirm LHSE structure: 5 departments (ADM-FIN, BIZ-PLAN, FLY-ASH, DEV, AUDIT) and 2 separate offices (VTE-HQ, HSA-OFFICE)',
    docRef: 'MASTER_REQUIREMENTS.md',
  },
  {
    id: 'uat-2',
    textLo: 'ຢືນຢັນຄ່າເລີ່ມຕົ້ນ: ພາສາລາວ (ຫຼັກ) / ອັງກິດ (ສຳຮອງ), ເວລາ Asia/Vientiane, ສະກຸນເງິນ LAK (DECIMAL)',
    textEn: 'Confirm defaults: Lao primary / English secondary, Asia/Vientiane timezone, LAK currency (DECIMAL)',
    docRef: 'MASTER_REQUIREMENTS.md',
  },
  {
    id: 'uat-3',
    textLo: 'ຢືນຢັນຂອບເຂດ 13 ກຸ່ມໂມດູນ ແລະ ລຳດັບການພັດທະນາ Phase 1–8',
    textEn: 'Confirm all 13 enterprise module groups and Phase 1–8 delivery sequence',
    docRef: 'PHASE_STATUS.md',
  },
  {
    id: 'uat-4',
    textLo: 'ຢືນຢັນໂຄງສ້າງຖານຂໍ້ມູນ PostgreSQL/Prisma 15 ໂດເມນ, ປະຫວັດການຍ້າຍພະນັກງານ ແລະ ນະໂຍບາຍ Reversal ການເງິນ',
    textEn: 'Confirm 15-domain PostgreSQL/Prisma schema, assignment history tables, and financial reversal-only policy',
    docRef: 'DATABASE_SCHEMA.md',
  },
  {
    id: 'uat-5',
    textLo: 'ຢືນຢັນຕາຕະລາງ RBAC & SoD (Super Admin ບໍ່ມີສິດການເງິນ/ເງິນເດືອນ/HR ລັບ; Internal Auditor ອ່ານຢ່າງດຽວ; ຫ້າມອະນຸມັດຕົນເອງ)',
    textEn: 'Confirm RBAC & SoD matrix (Super Admin isolated from Finance/Payroll/Confidential HR; Internal Auditor read-only; no self-approval)',
    docRef: 'PERMISSION_MATRIX.md',
  },
  {
    id: 'uat-6',
    textLo: 'ຢືນຢັນສະຖານະເວີກໂຟລກາງ (Draft → Submitted → Under Review → Approved → Completed + Returned/Rejected/Cancelled/Expired) ແລະ ນະໂຍບາຍ SweetAlert2',
    textEn: 'Confirm Central Workflow state machine and SweetAlert2 confirmation/reason policy',
    docRef: 'WORKFLOW_RULES.md',
  },
  {
    id: 'uat-7',
    textLo: 'ຢືນຢັນສະຖາປັດຕະຍະກຳ ZKTeco K50 (LHSE-FSCAN.008) ຜ່ານ Local Agent ແລະ ຂອບເຂດຫ້າມອັບໂຫຼດລາຍນິ້ວມື',
    textEn: 'Confirm ZKTeco K50 (LHSE-FSCAN.008) Local Agent architecture and zero-biometric-template boundary',
    docRef: 'ARCHITECTURE.md',
  },
  {
    id: 'uat-8',
    textLo: 'ຢືນຢັນມາດຕະຖານຄວາມປອດໄພ OWASP ASVS L2/L3 ແລະ ຂອບເຂດ Gemini AI (ຫ້າມອະນຸມັດອັດຕະໂນມັດ/ຫ້າມສົ່ງເງິນເດືອນ)',
    textEn: 'Confirm OWASP ASVS L2/L3 security profile and Gemini AI DLP / non-autonomous boundaries',
    docRef: 'SECURITY.md',
  },
];

export const PHASE1_BLOCKERS = [
  {
    id: 'BLK-01',
    severity: 'REQUIRED' as const,
    titleLo: 'ການອະນຸມັດໄລຍະ 0 ຈາກເຈົ້າຂອງໂຄງການ',
    titleEn: 'Project Owner Phase 0 Sign-Off',
    detailLo: 'ຕ້ອງໄດ້ຮັບຄຳສັ່ງ "APPROVE PHASE 0 — START PHASE 1" ກ່ອນເລີ່ມຂຽນໂຄດໄລຍະ 1',
    detailEn: 'Requires explicit "APPROVE PHASE 0 — START PHASE 1" instruction before implementing Phase 1',
  },
  {
    id: 'BLK-02',
    severity: 'INFRA' as const,
    titleLo: 'ການຈັດສັນຖານຂໍ້ມູນ PostgreSQL (Cloud SQL)',
    titleEn: 'Cloud SQL PostgreSQL Provisioning',
    detailLo: 'ໄລຍະ 1 ຈະຕ້ອງເປີດໃຊ້ Cloud SQL PostgreSQL ແລະ ລັນ Migration 0001_init_org_security_system',
    detailEn: 'Phase 1 requires provisioning Cloud SQL PostgreSQL and executing migration 0001_init_org_security_system',
  },
  {
    id: 'BLK-03',
    severity: 'CONFIG' as const,
    titleLo: 'ຮູບແບບ Authentication (Local Session + MFA ຫຼື OIDC/SSO)',
    titleEn: 'Authentication Mode Decision (Local Session + MFA vs OIDC/SSO)',
    detailLo: 'ກຳນົດວ່າຈະເລີ່ມໄລຍະ 1 ດ້ວຍ Session Auth (Argon2id + TOTP MFA) ຫຼື ເຊື່ອມ OIDC/SSO ພາຍນອກ',
    detailEn: 'Confirm whether Phase 1 launches with Argon2id + TOTP MFA HttpOnly sessions or external OIDC/SSO IdP',
  },
  {
    id: 'BLK-04',
    severity: 'ADAPTER' as const,
    titleLo: 'Private S3, Redis/BullMQ ແລະ ZKTeco K50 LAN Firmware',
    titleEn: 'Private S3, Redis/BullMQ & ZKTeco K50 LAN Firmware',
    detailLo: 'ໂຄງສ້າງພາຍນອກທີ່ຍັງບໍ່ມີໃນ Preview ຈະໃຊ້ Adapter ທີ່ລະບຸສະຖານະຈິງ ແລະ ບໍ່ແກ້ງວ່າເຊື່ອມຕໍ່ແລ້ວ',
    detailEn: 'Unavailable preview services will run behind typed integration adapters with explicit non-production labeling',
  },
];

export const PRODUCTION_RELEASE_GATES: {
  id: string;
  labelLo: string;
  labelEn: string;
  targetPhase: string;
  isSecurityBlocker?: boolean;
}[] = [
  { id: 'GATE-01', labelLo: 'ທຸກ Action Button ເຮັດວຽກຈິງ', labelEn: 'Every Action Button functions end-to-end (zero dead clicks)', targetPhase: 'Phase 1–8' },
  { id: 'GATE-02', labelLo: 'ທຸກໂມດູນເຊື່ອມ Database ຈິງ', labelEn: 'Every operational module connected to persistent PostgreSQL DB', targetPhase: 'Phase 1–8' },
  { id: 'GATE-03', labelLo: 'ທຸກໂມດູນມີ List, Detail ແລະ Report', labelEn: 'Every applicable module implements List, Detail & Report views', targetPhase: 'Phase 1–8' },
  { id: 'GATE-04', labelLo: 'ທົດສອບ RBAC ແລະ ການຂ້າມພະແນກ', labelEn: 'RBAC & cross-department / cross-office isolation tested', targetPhase: 'Phase 1–8' },
  { id: 'GATE-05', labelLo: 'ທົດສອບ IDOR, XSS, SQL Injection, CSRF', labelEn: 'IDOR, XSS, SQL Injection & CSRF defenses verified', targetPhase: 'Phase 1–8' },
  { id: 'GATE-06', labelLo: 'ທົດສອບ Approval Workflow', labelEn: 'Central Approval Workflow lifecycle & transitions verified', targetPhase: 'Phase 2–8' },
  { id: 'GATE-07', labelLo: 'ທົດສອບຄວາມຖືກຕ້ອງຂອງ Finance ແລະ Payroll', labelEn: 'Finance GL & Payroll DECIMAL reconciliation verified', targetPhase: 'Phase 3–4' },
  { id: 'GATE-08', labelLo: 'ທົດສອບການຈັດຊື້ ແລະ ຕັດສະຕັອກ', labelEn: 'Procurement PR/PO/GRN & transactional stock deduction verified', targetPhase: 'Phase 6' },
  { id: 'GATE-09', labelLo: 'ທົດສອບ SweetAlert2 ທຸກ Action', labelEn: 'SweetAlert2 confirmation & feedback verified on all mutations', targetPhase: 'Phase 1–8' },
  { id: 'GATE-10', labelLo: 'ທົດສອບ Desktop, Tablet, Mobile', labelEn: 'Desktop, Tablet & Mobile responsive layouts verified', targetPhase: 'Phase 1–8' },
  { id: 'GATE-11', labelLo: 'ທົດສອບ Chrome, Edge, Firefox, Safari', labelEn: 'Chrome, Edge, Firefox & Safari compatibility tested', targetPhase: 'Phase 8' },
  { id: 'GATE-12', labelLo: 'ທົດສອບ Load ແລະ Concurrent Users', labelEn: 'Load & concurrent user transaction safety tested', targetPhase: 'Phase 8' },
  { id: 'GATE-13', labelLo: 'ທົດສອບ Backup & Restore', labelEn: 'Encrypted backup & restore recovery drill verified', targetPhase: 'Phase 8' },
  { id: 'GATE-14', labelLo: 'ຜ່ານ Security Review ແລະ Penetration Test', labelEn: 'Passed Independent Security Review & Penetration Test', targetPhase: 'Phase 8', isSecurityBlocker: true },
  { id: 'GATE-15', labelLo: 'ຜ່ານ UAT ຈາກ 5 ພະແນກ', labelEn: 'Formal UAT sign-off from all 5 LHSE departments', targetPhase: 'Phase 8' },
  { id: 'GATE-16', labelLo: 'ມີຄູ່ມື User ແລະ Administrator', labelEn: 'User & System Administrator Manuals delivered (Lao/EN)', targetPhase: 'Phase 8' },
];

export function getBlueprintTotals() {
  const totalSubmodules = MODULE_GROUPS.reduce((sum, g) => sum + g.submodules.length, 0);
  const totalTables = DATABASE_DOMAINS.reduce((sum, d) => sum + d.tables.length, 0);
  return {
    departments: LHSE_DEPARTMENTS.length,
    offices: LHSE_OFFICES.length,
    moduleGroups: MODULE_GROUPS.length,
    submodules: totalSubmodules,
    databaseDomains: DATABASE_DOMAINS.length,
    databaseTables: totalTables,
    securityControls: SECURITY_CONTROLS.length,
    documents: 9,
  };
}
