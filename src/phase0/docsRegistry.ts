import masterRequirementsRaw from '../../docs/MASTER_REQUIREMENTS.md?raw';
import architectureRaw from '../../docs/ARCHITECTURE.md?raw';
import databaseSchemaRaw from '../../docs/DATABASE_SCHEMA.md?raw';
import permissionMatrixRaw from '../../docs/PERMISSION_MATRIX.md?raw';
import workflowRulesRaw from '../../docs/WORKFLOW_RULES.md?raw';
import securityRaw from '../../docs/SECURITY.md?raw';
import phaseStatusRaw from '../../docs/PHASE_STATUS.md?raw';
import testReportRaw from '../../docs/TEST_REPORT.md?raw';
import changelogRaw from '../../docs/CHANGELOG.md?raw';

export interface PhaseDocItem {
  id: string;
  filename: string;
  titleLo: string;
  titleEn: string;
  content: string;
}

export const PHASE0_DOCS: PhaseDocItem[] = [
  {
    id: 'master-requirements',
    filename: 'docs/MASTER_REQUIREMENTS.md',
    titleLo: 'ຄວາມຕ້ອງການຫຼັກຂອງລະບົບ',
    titleEn: 'Master Requirements',
    content: masterRequirementsRaw,
  },
  {
    id: 'architecture',
    filename: 'docs/ARCHITECTURE.md',
    titleLo: 'ສະຖາປັດຕະຍະກຳລະບົບ',
    titleEn: 'System Architecture',
    content: architectureRaw,
  },
  {
    id: 'database-schema',
    filename: 'docs/DATABASE_SCHEMA.md',
    titleLo: 'ໂຄງສ້າງຖານຂໍ້ມູນກາງ',
    titleEn: 'Database Schema',
    content: databaseSchemaRaw,
  },
  {
    id: 'permission-matrix',
    filename: 'docs/PERMISSION_MATRIX.md',
    titleLo: 'ຕາຕະລາງສິດ ແລະ ການແຍກໜ້າທີ່',
    titleEn: 'Permission Matrix & SoD',
    content: permissionMatrixRaw,
  },
  {
    id: 'workflow-rules',
    filename: 'docs/WORKFLOW_RULES.md',
    titleLo: 'ກົດເກນເວີກໂຟລ ແລະ SweetAlert2',
    titleEn: 'Workflow Rules & SweetAlert2',
    content: workflowRulesRaw,
  },
  {
    id: 'security',
    filename: 'docs/SECURITY.md',
    titleLo: 'ມາດຕະຖານຄວາມປອດໄພ ASVS L2/L3',
    titleEn: 'Security Architecture',
    content: securityRaw,
  },
  {
    id: 'phase-status',
    filename: 'docs/PHASE_STATUS.md',
    titleLo: 'ສະຖານະໄລຍະ ແລະ UAT Gate',
    titleEn: 'Phase Status & UAT Gate',
    content: phaseStatusRaw,
  },
  {
    id: 'test-report',
    filename: 'docs/TEST_REPORT.md',
    titleLo: 'ລາຍງານຜົນການທົດສອບ',
    titleEn: 'Test & Verification Report',
    content: testReportRaw,
  },
  {
    id: 'changelog',
    filename: 'docs/CHANGELOG.md',
    titleLo: 'ບັນທຶກການປ່ຽນແປງ',
    titleEn: 'Changelog',
    content: changelogRaw,
  },
];
