import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Clock4,
  CreditCard,
  Factory,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  FolderKanban,
  FolderLock,
  GanttChartSquare,
  GraduationCap,
  HeartHandshake,
  Kanban,
  Landmark,
  Layers,
  LayoutDashboard,
  LucideIcon,
  Mail,
  MessageSquare,
  Network,
  Package,
  PackageCheck,
  PhoneCall,
  Plane,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Target,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';

export type EnterpriseRoute =
  | 'dashboard'
  | 'workflows'
  | 'notifications'
  | 'hrm-dashboard'
  | 'employees'
  | 'hrm-employee-import'
  | 'organization'
  | 'hrm-org-chart'
  | 'hrm-positions'
  | 'hrm-contracts'
  | 'hrm-transfers'
  | 'hrm-attendance'
  | 'hrm-shifts'
  | 'hrm-holidays'
  | 'hrm-leave'
  | 'hrm-overtime'
  | 'hrm-payroll'
  | 'hrm-payslips'
  | 'hrm-performance'
  | 'hrm-training'
  | 'hrm-welfare'
  | 'hrm-business-trips'
  | 'hrm-reports'
  // Phase 4 — Accounting, Finance, Treasury & Budget (Group 03)
  | 'erp-finance-dashboard'
  | 'erp-accounts'
  | 'erp-journals'
  | 'erp-general-ledger'
  | 'erp-periods'
  | 'erp-budgets'
  | 'erp-receivables'
  | 'erp-payables'
  | 'erp-banks'
  | 'erp-payments'
  | 'erp-reports'
  // Phase 4 — CRM & Sales (Group 04)
  | 'erp-customers'
  | 'erp-prospects'
  | 'erp-opportunities'
  | 'erp-activities'
  | 'erp-quotations'
  | 'erp-sales-orders'
  | 'erp-sales-invoices'
  // Phase 4 — Procurement & Inventory (Group 06)
  | 'erp-pr'
  | 'erp-rfq'
  | 'erp-po'
  | 'erp-grn'
  | 'erp-suppliers'
  | 'erp-products'
  | 'erp-warehouses'
  | 'erp-movements'
  | 'erp-transfers'
  | 'erp-counts'
  | 'erp-inventory-reports'
  | 'correspondence'
  | 'document-vault'
  | 'meetings'
  | 'iam'
  | 'audit'
  | 'security-verification'
  | 'reporting'
  | 'settings'
  | 'architecture'
  | 'mod-finance'
  | 'mod-business'
  | 'mod-flyash'
  | 'mod-procurement'
  | 'mod-assets'
  | 'mod-projects'
  | 'mod-edocument'
  | 'mod-collab';

export interface SidebarChildItem {
  route: EnterpriseRoute;
  labelLo: string;
  labelEn: string;
  icon: LucideIcon;
  phaseBadge?: 'LIVE' | 'PHASE 3+' | 'PHASE 4+' | 'PHASE 5+' | 'PHASE 6+' | 'PHASE 7+' | 'PHASE 8';
}

export interface SidebarGroupConfig {
  id: string;
  number: string;
  moduleGroupId: string;
  labelLo: string;
  labelEn: string;
  shortLo: string;
  shortEn: string;
  icon: LucideIcon;
  defaultRoute: EnterpriseRoute;
  children: SidebarChildItem[];
}

/**
 * Complete 13-Group Enterprise Sidebar matching Phase 0 MODULE_GROUPS (Groups 01–13).
 */
export const ENTERPRISE_SIDEBAR_GROUPS: SidebarGroupConfig[] = [
  {
    id: 'g01',
    number: '01',
    moduleGroupId: 'g01-overview',
    labelLo: 'ພາບລວມ ແລະ ສູນຄວບຄຸມ',
    labelEn: 'Overview & Command Center',
    shortLo: 'ພາບລວມ',
    shortEn: 'Overview',
    icon: LayoutDashboard,
    defaultRoute: 'dashboard',
    children: [
      { route: 'dashboard', labelLo: 'ແດຊບອດບໍລິຫານອົງກອນ', labelEn: 'Enterprise Dashboard', icon: LayoutDashboard, phaseBadge: 'LIVE' },
      { route: 'workflows', labelLo: 'ສູນອະນຸມັດກາງ', labelEn: 'Approval Center', icon: CheckSquare, phaseBadge: 'LIVE' },
      { route: 'notifications', labelLo: 'ສູນແຈ້ງເຕືອນອົງກອນ', labelEn: 'Notification Center', icon: Bell, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g02',
    number: '02',
    moduleGroupId: 'g02-hr',
    labelLo: 'ຊັບພະຍາກອນມະນຸດ ແລະ ເງິນເດືອນ',
    labelEn: 'Human Resources & Payroll',
    shortLo: 'HR',
    shortEn: 'HR',
    icon: Users,
    defaultRoute: 'hrm-dashboard',
    children: [
      { route: 'hrm-dashboard', labelLo: 'ພາບລວມຊັບພະຍາກອນມະນຸດ', labelEn: 'HRM Dashboard', icon: LayoutDashboard, phaseBadge: 'LIVE' },
      { route: 'employees', labelLo: 'ທະບຽນພະນັກງານ', labelEn: 'Employee Directory', icon: Users, phaseBadge: 'LIVE' },
      { route: 'hrm-employee-import', labelLo: 'ຂໍ້ມູນພະນັກງານ (Dashboard AI)', labelEn: 'Employee Data & AI Dashboard', icon: BarChart3, phaseBadge: 'LIVE' },
      { route: 'organization', labelLo: 'ພະແນກ & ຫ້ອງການ', labelEn: 'Departments & Offices', icon: Building2, phaseBadge: 'LIVE' },
      { route: 'hrm-org-chart', labelLo: 'ໂຄງສ້າງ ແລະ ຜັງອົງກອນ', labelEn: 'Org Structure & Chart', icon: Network, phaseBadge: 'LIVE' },
      { route: 'hrm-positions', labelLo: 'ຕຳແໜ່ງງານ', labelEn: 'Job Positions', icon: Award, phaseBadge: 'LIVE' },
      { route: 'hrm-contracts', labelLo: 'ສັນຍາຈ້າງງານ', labelEn: 'Employment Contracts', icon: FileText, phaseBadge: 'LIVE' },
      { route: 'hrm-transfers', labelLo: 'ການໂອນຍ້າຍ ແລະ ແຕ່ງຕັ້ງ', labelEn: 'Transfers & Assignments', icon: UserCheck, phaseBadge: 'LIVE' },
      { route: 'hrm-attendance', labelLo: 'ການລົງເວລາ & ZKTeco K50', labelEn: 'Attendance & ZKTeco K50', icon: Fingerprint, phaseBadge: 'LIVE' },
      { route: 'hrm-shifts', labelLo: 'ຕາຕະລາງກະເຮັດວຽກ', labelEn: 'Work Shift Schedules', icon: Clock, phaseBadge: 'LIVE' },
      { route: 'hrm-holidays', labelLo: 'ປະຕິທິນວັນພັກ', labelEn: 'Holiday Calendar', icon: CalendarDays, phaseBadge: 'LIVE' },
      { route: 'hrm-leave', labelLo: 'ການລາພັກ & ຍອດຄົງເຫຼືອ', labelEn: 'Leave & Balances', icon: Calendar, phaseBadge: 'LIVE' },
      { route: 'hrm-overtime', labelLo: 'ການເຮັດວຽກລ່ວງເວລາ (OT)', labelEn: 'Overtime (OT)', icon: Clock4, phaseBadge: 'LIVE' },
      { route: 'hrm-payroll', labelLo: 'ລະບົບຄິດໄລ່ເງິນເດືອນ', labelEn: 'Payroll Engine', icon: Wallet, phaseBadge: 'LIVE' },
      { route: 'hrm-payslips', labelLo: 'ໃບເງິນເດືອນສ່ວນຕົວ', labelEn: 'My Payslips', icon: Receipt, phaseBadge: 'LIVE' },
      { route: 'hrm-performance', labelLo: 'ປະເມີນຜົນງານ (KPI)', labelEn: 'Performance KPI', icon: Target, phaseBadge: 'LIVE' },
      { route: 'hrm-training', labelLo: 'ການຝຶກອົບຮົມ & ໃບຢັ້ງຢືນ', labelEn: 'Training & Certificates', icon: GraduationCap, phaseBadge: 'LIVE' },
      { route: 'hrm-welfare', labelLo: 'ສະຫວັດດີການພະນັກງານ', labelEn: 'Employee Welfare', icon: HeartHandshake, phaseBadge: 'LIVE' },
      { route: 'hrm-business-trips', labelLo: 'ການເດີນທາງໄປວຽກ', labelEn: 'Business Trips', icon: Plane, phaseBadge: 'LIVE' },
      { route: 'hrm-reports', labelLo: 'ລາຍງານ HRM & Payroll (14)', labelEn: '14 HRM & Payroll Reports', icon: FileSpreadsheet, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g03',
    number: '03',
    moduleGroupId: 'g03-finance',
    labelLo: 'ບັນຊີ ແລະ ການເງິນ',
    labelEn: 'Accounting & Finance',
    shortLo: 'ການເງິນ',
    shortEn: 'Finance',
    icon: Landmark,
    defaultRoute: 'erp-finance-dashboard',
    children: [
      { route: 'erp-finance-dashboard', labelLo: 'ແດຊບອດບັນຊີ & ການເງິນ', labelEn: 'Finance Dashboard', icon: LayoutDashboard, phaseBadge: 'LIVE' },
      { route: 'erp-accounts', labelLo: 'ຜັງບັນຊີ (COA)', labelEn: 'Chart of Accounts', icon: Layers, phaseBadge: 'LIVE' },
      { route: 'erp-journals', labelLo: 'ບັນທຶກບັນຊີຄູ່ (JV)', labelEn: 'Journal Entries', icon: BookOpen, phaseBadge: 'LIVE' },
      { route: 'erp-general-ledger', labelLo: 'ບັນຊີແຍກປະເພດ (GL)', labelEn: 'General Ledger', icon: FileText, phaseBadge: 'LIVE' },
      { route: 'erp-periods', labelLo: 'ສົກປີ & ປິດງວດບັນຊີ', labelEn: 'Fiscal Years & Periods', icon: CalendarClock, phaseBadge: 'LIVE' },
      { route: 'erp-budgets', labelLo: 'ງົບປະມານ & ການຈອງງົບ', labelEn: 'Budgets & Reservations', icon: Wallet, phaseBadge: 'LIVE' },
      { route: 'erp-receivables', labelLo: 'ລູກໜີ້ຄ້າງຮັບ (AR)', labelEn: 'Accounts Receivable', icon: ArrowDownLeft, phaseBadge: 'LIVE' },
      { route: 'erp-payables', labelLo: 'ເຈົ້າໜີ້ຄ້າງຈ່າຍ (AP)', labelEn: 'Accounts Payable', icon: ArrowUpRight, phaseBadge: 'LIVE' },
      { route: 'erp-banks', labelLo: 'ທະນາຄານ & ຄັງເງິນສົດ', labelEn: 'Banks & Cashbook', icon: Landmark, phaseBadge: 'LIVE' },
      { route: 'erp-payments', labelLo: 'ຄຳຂໍຈ່າຍ & ຢືນຢັນໂອນ', labelEn: 'Payment Governance', icon: CreditCard, phaseBadge: 'LIVE' },
      { route: 'erp-reports', labelLo: 'ລາຍງານການເງິນ (19)', labelEn: '19 ERP Financial Reports', icon: FileSpreadsheet, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g04',
    number: '04',
    moduleGroupId: 'g04-business',
    labelLo: 'ທຸລະກິດ ແລະ ລູກຄ້າ',
    labelEn: 'Business & Customers',
    shortLo: 'ທຸລະກິດ',
    shortEn: 'CRM',
    icon: Briefcase,
    defaultRoute: 'erp-customers',
    children: [
      { route: 'erp-customers', labelLo: 'ທະບຽນລູກຄ້າ (CRM 360°)', labelEn: 'Customers (360°)', icon: Building2, phaseBadge: 'LIVE' },
      { route: 'erp-prospects', labelLo: 'ລູກຄ້າມຸ່ງຫວັງ (Prospects)', labelEn: 'Prospects & Leads', icon: UserPlus, phaseBadge: 'LIVE' },
      { route: 'erp-opportunities', labelLo: 'ກະດານ Kanban ໂອກາດຂາຍ', labelEn: 'Kanban Opportunities', icon: Kanban, phaseBadge: 'LIVE' },
      { route: 'erp-activities', labelLo: 'ກິດຈະກຳຕິດຕໍ່ລູກຄ້າ', labelEn: 'Sales Activities', icon: PhoneCall, phaseBadge: 'LIVE' },
      { route: 'erp-quotations', labelLo: 'ໃບສະເໜີລາຄາ (Quotations)', labelEn: 'Quotations', icon: FileText, phaseBadge: 'LIVE' },
      { route: 'erp-sales-orders', labelLo: 'ໃບສັ່ງຂາຍ (Sales Orders)', labelEn: 'Sales Orders', icon: ShoppingCart, phaseBadge: 'LIVE' },
      { route: 'erp-sales-invoices', labelLo: 'ໃບແຈ້ງໜີ້ການຂາຍ', labelEn: 'Sales Invoices (AR)', icon: Receipt, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g05',
    number: '05',
    moduleGroupId: 'g05-flyash',
    labelLo: 'ທຸລະກິດຂີ້ເທົ່າລອຍ',
    labelEn: 'Fly Ash Business',
    shortLo: 'ຂີ້ເທົ່າລອຍ',
    shortEn: 'Fly Ash',
    icon: Factory,
    defaultRoute: 'mod-flyash',
    children: [
      { route: 'mod-flyash', labelLo: 'ໜ້າງານຫົງສາ, ຕາຊັ່ງ & ຈັດສົ່ງ', labelEn: 'Hongsa Fly Ash Operations', icon: Factory, phaseBadge: 'PHASE 5+' },
    ],
  },
  {
    id: 'g06',
    number: '06',
    moduleGroupId: 'g06-procurement',
    labelLo: 'ຈັດຊື້ ແລະ ສາງສິນຄ້າ',
    labelEn: 'Procurement & Inventory',
    shortLo: 'ຈັດຊື້',
    shortEn: 'Procure',
    icon: Package,
    defaultRoute: 'erp-pr',
    children: [
      { route: 'erp-pr', labelLo: 'ໃບຂໍຈັດຊື້ (PR)', labelEn: 'Purchase Requests', icon: ClipboardList, phaseBadge: 'LIVE' },
      { route: 'erp-rfq', labelLo: 'ໃບສອບຖາມລາຄາ (RFQ)', labelEn: 'RFQs', icon: FileText, phaseBadge: 'LIVE' },
      { route: 'erp-po', labelLo: 'ໃບສັ່ງຊື້ (PO)', labelEn: 'Purchase Orders', icon: ShoppingBag, phaseBadge: 'LIVE' },
      { route: 'erp-grn', labelLo: 'ໃບຮັບສິນຄ້າ (GRN)', labelEn: 'Goods Receipts', icon: PackageCheck, phaseBadge: 'LIVE' },
      { route: 'erp-suppliers', labelLo: 'ທະບຽນຜູ້ສະໜອງ', labelEn: 'Suppliers', icon: Truck, phaseBadge: 'LIVE' },
      { route: 'erp-products', labelLo: 'ສິນຄ້າ & ວັດສະດຸ', labelEn: 'Products & UOMs', icon: Package, phaseBadge: 'LIVE' },
      { route: 'erp-warehouses', labelLo: 'ສາງສິນຄ້າ & ຍອດຄົງເຫຼືອ', labelEn: 'Warehouses & Stock', icon: Warehouse, phaseBadge: 'LIVE' },
      { route: 'erp-movements', labelLo: 'ບັນຊີເຄື່ອນໄຫວສາງ', labelEn: 'Stock Movements', icon: Layers, phaseBadge: 'LIVE' },
      { route: 'erp-transfers', labelLo: 'ໂອນສິນຄ້າຂ້າມສາງ', labelEn: 'Stock Transfers', icon: ArrowLeftRight, phaseBadge: 'LIVE' },
      { route: 'erp-counts', labelLo: 'ກວດນັບສາງ & ປັບຍອດ', labelEn: 'Stock Counts', icon: ClipboardCheck, phaseBadge: 'LIVE' },
      { route: 'erp-inventory-reports', labelLo: 'ລາຍງານສາງ & ມູນຄ່າ', labelEn: 'Inventory Reports', icon: FileSpreadsheet, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g07',
    number: '07',
    moduleGroupId: 'g07-assets',
    labelLo: 'ຊັບສິນຄົງທີ່ ແລະ ຍານພາຫະນະ',
    labelEn: 'Assets & Fleet',
    shortLo: 'ຊັບສິນ',
    shortEn: 'Assets',
    icon: Truck,
    defaultRoute: 'mod-assets',
    children: [
      { route: 'mod-assets', labelLo: 'ຊັບສິນ QR Code & ຍານພາຫະນະ', labelEn: 'Fixed Assets & Fleet', icon: Truck, phaseBadge: 'PHASE 6+' },
    ],
  },
  {
    id: 'g08',
    number: '08',
    moduleGroupId: 'g08-projects',
    labelLo: 'ແຜນການ ແລະ ໂຄງການ',
    labelEn: 'Planning & Projects',
    shortLo: 'ໂຄງການ',
    shortEn: 'Projects',
    icon: GanttChartSquare,
    defaultRoute: 'mod-projects',
    children: [
      { route: 'mod-projects', labelLo: 'ແຜນທຸລະກິດ, Kanban & Gantt', labelEn: 'Annual Plans & Projects', icon: GanttChartSquare, phaseBadge: 'PHASE 7+' },
    ],
  },
  {
    id: 'g09',
    number: '09',
    moduleGroupId: 'g09-edocument',
    labelLo: 'ເອກະສານອີເລັກໂທຣນິກ',
    labelEn: 'E-Document',
    shortLo: 'ເອກະສານ',
    shortEn: 'E-Doc',
    icon: FileText,
    defaultRoute: 'correspondence',
    children: [
      { route: 'correspondence', labelLo: 'ລະບົບໜັງສືເຂົ້າ-ອອກ', labelEn: 'Official Correspondence', icon: Mail, phaseBadge: 'LIVE' },
      { route: 'document-vault', labelLo: 'ຄັງເອກະສານປອດໄພ', labelEn: 'Secure Document Vault', icon: FolderLock, phaseBadge: 'LIVE' },
      { route: 'mod-edocument', labelLo: 'ສັນຍາ & ພາບລວມ E-Doc', labelEn: 'Contracts & E-Doc Hub', icon: FileText, phaseBadge: 'PHASE 7+' },
    ],
  },
  {
    id: 'g10',
    number: '10',
    moduleGroupId: 'g10-audit',
    labelLo: 'ກວດສອບພາຍໃນ',
    labelEn: 'Internal Audit',
    shortLo: 'ກວດສອບ',
    shortEn: 'Audit',
    icon: ClipboardCheck,
    defaultRoute: 'audit',
    children: [
      { route: 'audit', labelLo: 'ໂມດູນ Audit Log & Hash Chain', labelEn: 'Audit Log & Hash Chain', icon: FileCheck2, phaseBadge: 'LIVE' },
      { route: 'security-verification', labelLo: 'ຄວາມປອດໄພ & ສະຖານະ V4.1', labelEn: 'V4.1 Security & Infra Status', icon: ShieldAlert, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g11',
    number: '11',
    moduleGroupId: 'g11-collab',
    labelLo: 'ການສື່ສານ ແລະ ຮ່ວມມື',
    labelEn: 'Collaboration',
    shortLo: 'ສື່ສານ',
    shortEn: 'Collab',
    icon: MessageSquare,
    defaultRoute: 'meetings',
    children: [
      { route: 'meetings', labelLo: 'ຈັດການກອງປະຊຸມ & ບົດບັນທຶກ', labelEn: 'Meeting Management', icon: Calendar, phaseBadge: 'LIVE' },
      { route: 'mod-collab', labelLo: 'ປະກາດ, ຫ້ອງສົນທະນາ & Helpdesk', labelEn: 'Workplace Collaboration', icon: MessageSquare, phaseBadge: 'PHASE 8' },
    ],
  },
  {
    id: 'g12',
    number: '12',
    moduleGroupId: 'g12-reporting',
    labelLo: 'ລາຍງານວິເຄາະ',
    labelEn: 'Enterprise Reporting',
    shortLo: 'ລາຍງານ',
    shortEn: 'Reports',
    icon: BarChart3,
    defaultRoute: 'reporting',
    children: [
      { route: 'reporting', labelLo: 'ລາຍງານຜູ້ບໍລິຫານ & Export CSV', labelEn: 'Executive Reports & CSV', icon: BarChart3, phaseBadge: 'LIVE' },
    ],
  },
  {
    id: 'g13',
    number: '13',
    moduleGroupId: 'g13-sysadmin',
    labelLo: 'ຄຸ້ມຄອງລະບົບ',
    labelEn: 'System Administration',
    shortLo: 'ລະບົບ',
    shortEn: 'Admin',
    icon: Settings,
    defaultRoute: 'iam',
    children: [
      { route: 'iam', labelLo: 'ຜູ້ໃຊ້ & ບົດບາດ RBAC/SoD', labelEn: 'Users & RBAC Governance', icon: ShieldCheck, phaseBadge: 'LIVE' },
      { route: 'settings', labelLo: 'ຕັ້ງຄ່າອົງກອນ, ພາສີ & ເງິນເດືອນ', labelEn: 'Organization & Tax Settings', icon: Settings, phaseBadge: 'LIVE' },
      { route: 'architecture', labelLo: 'ສະຖາປັດຕະຍະກຳ & ເອກະສານ Phase 0', labelEn: 'Architecture & Phase 0 Docs', icon: FolderKanban, phaseBadge: 'LIVE' },
    ],
  },
];

export function findRouteMeta(route: EnterpriseRoute): {
  group: SidebarGroupConfig;
  item: SidebarChildItem;
} {
  for (const group of ENTERPRISE_SIDEBAR_GROUPS) {
    const found = group.children.find((c) => c.route === route);
    if (found) return { group, item: found };
  }
  return {
    group: ENTERPRISE_SIDEBAR_GROUPS[0],
    item: ENTERPRISE_SIDEBAR_GROUPS[0].children[0],
  };
}

export const ROUTE_PATH_MAP: Partial<Record<EnterpriseRoute, string>> = {
  dashboard: '/',
  'hrm-employee-import': '/employees/intelligence',
  'erp-finance-dashboard': '/finance/dashboard',
  'erp-accounts': '/finance/accounts',
  'erp-journals': '/finance/journals',
  'erp-general-ledger': '/finance/general-ledger',
  'erp-periods': '/finance/periods',
  'erp-budgets': '/finance/budgets',
  'erp-receivables': '/finance/receivables',
  'erp-payables': '/finance/payables',
  'erp-banks': '/finance/banks',
  'erp-payments': '/finance/payments',
  'erp-reports': '/finance/reports',
  'erp-customers': '/crm/customers',
  'erp-prospects': '/crm/prospects',
  'erp-opportunities': '/crm/opportunities',
  'erp-activities': '/crm/activities',
  'erp-quotations': '/sales/quotations',
  'erp-sales-orders': '/sales/orders',
  'erp-sales-invoices': '/sales/invoices',
  'erp-pr': '/procurement/requests',
  'erp-rfq': '/procurement/rfq',
  'erp-po': '/procurement/orders',
  'erp-grn': '/procurement/receipts',
  'erp-suppliers': '/procurement/suppliers',
  'erp-products': '/inventory/products',
  'erp-warehouses': '/inventory/warehouses',
  'erp-movements': '/inventory/movements',
  'erp-transfers': '/inventory/transfers',
  'erp-counts': '/inventory/counts',
  'erp-inventory-reports': '/inventory/reports',
  audit: '/audit-logs',
};

export function resolvePathToRoute(pathname: string): {
  route: EnterpriseRoute;
  journalId?: string;
  customerId?: string;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/audit' || clean === '/audit-logs') return { route: 'audit' };
  if (clean === '/finance' || clean === '/finance/dashboard') return { route: 'erp-finance-dashboard' };
  const journalMatch = /^\/finance\/journals\/([^/]+)$/.exec(clean);
  if (journalMatch) return { route: 'erp-journals', journalId: journalMatch[1] };
  const customerMatch = /^\/crm\/customers\/([^/]+)$/.exec(clean);
  if (customerMatch) return { route: 'erp-customers', customerId: customerMatch[1] };

  for (const [route, path] of Object.entries(ROUTE_PATH_MAP)) {
    if (path === clean) return { route: route as EnterpriseRoute };
  }
  return { route: 'dashboard' };
}
