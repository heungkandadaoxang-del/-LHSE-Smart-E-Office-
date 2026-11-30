import {
  Award,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Clock4,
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
  Landmark,
  LayoutDashboard,
  LucideIcon,
  Mail,
  MessageSquare,
  Network,
  Package,
  Plane,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Target,
  Truck,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';

export type EnterpriseRoute =
  | 'dashboard'
  | 'workflows'
  | 'notifications'
  | 'hrm-dashboard'
  | 'employees'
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
    defaultRoute: 'mod-finance',
    children: [
      { route: 'mod-finance', labelLo: 'ບັນຊີຄູ່, ງົບປະມານ & ຂໍເບີກຈ່າຍ', labelEn: 'Finance & Expense Queue', icon: Landmark, phaseBadge: 'PHASE 4+' },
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
    defaultRoute: 'mod-business',
    children: [
      { route: 'mod-business', labelLo: 'ລູກຄ້າ, ໃບສະເໜີລາຄາ & ການຂາຍ', labelEn: 'CRM & Sales Workspace', icon: Briefcase, phaseBadge: 'PHASE 5+' },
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
    defaultRoute: 'mod-procurement',
    children: [
      { route: 'mod-procurement', labelLo: 'ໃບຂໍຈັດຊື້ (PR/PO) & ສາງສິນຄ້າ', labelEn: 'Procurement & Stock Hub', icon: Package, phaseBadge: 'PHASE 6+' },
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
      { route: 'audit', labelLo: 'ບັນທຶກກວດສອບ & Hash Chain', labelEn: 'Immutable Audit Trail', icon: FileCheck2, phaseBadge: 'LIVE' },
      { route: 'security-verification', labelLo: 'ຄວາມປອດໄພ & ສະຖານະ V3.2', labelEn: 'V3.2 Security & Infra Status', icon: ShieldAlert, phaseBadge: 'LIVE' },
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
