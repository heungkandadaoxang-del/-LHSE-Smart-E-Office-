import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  approvalActions,
  auditLogs,
  departments,
  employeeAssignments,
  employees,
  offices,
  organizations,
  OrganizationTaxPayrollConfig,
  users,
  workflowRequests,
} from './schema.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { AssignmentChangeType } from '../phase1/domainLogic.ts';
import {
  computeAuditChainHash,
  redactSensitiveMetadata,
  verifyAuditHashChain,
} from '../phase1/securityPolicy.ts';

const OWNER_EMAIL = 'heungkandadaoxang@gmail.com';

const DEFAULT_TAX_CONFIG: OrganizationTaxPayrollConfig = {
  vatRatePercent: 10,
  ssoEmployeePercent: 5.5,
  ssoEmployerPercent: 6,
  payrollCutoffDay: 25,
  dateFormat: 'DD/MM/YYYY',
  workingHoursPerDay: 8,
  pitBracketsLak: [
    { upToLak: 1300000, ratePercent: 0 },
    { upToLak: 5000000, ratePercent: 5 },
    { upToLak: 15000000, ratePercent: 10 },
    { upToLak: 25000000, ratePercent: 15 },
    { upToLak: 65000000, ratePercent: 20 },
    { upToLak: null, ratePercent: 25 },
  ],
};

function wrapDbError(context: string, error: unknown): never {
  console.error(`[LHSE DB] ${context}:`, error);
  throw new Error('Database operation could not be completed. Please try again.', { cause: error });
}

export async function getPrimaryOrganization() {
  try {
    const existing = await db.select().from(organizations).where(eq(organizations.code, 'LHSE')).limit(1);
    if (existing.length > 0) return existing[0];

    const inserted = await db
      .insert(organizations)
      .values({
        code: 'LHSE',
        nameLo: 'ບໍລິສັດ LHSE Enterprise',
        nameEn: 'LHSE Enterprise',
        defaultLanguage: 'lo',
        secondaryLanguage: 'en',
        timezone: 'Asia/Vientiane',
        currency: 'LAK',
        targetHeadcount: 103,
        taxConfigJson: DEFAULT_TAX_CONFIG,
        status: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: organizations.code,
        set: { updatedAt: new Date() },
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError('getPrimaryOrganization', error);
  }
}

export async function getOrCreateUser(uid: string, email: string, displayName: string) {
  try {
    const org = await getPrimaryOrganization();
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const updated = await db
        .update(users)
        .set({
          email,
          displayName: displayName || existing[0].displayName,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.uid, uid))
        .returning();
      return updated[0];
    }

    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const isOwner = email.toLowerCase() === OWNER_EMAIL.toLowerCase() || count === 0;
    const defaultOffice = await db.select().from(offices).where(eq(offices.code, 'VTE-HQ')).limit(1);
    const defaultDept = await db.select().from(departments).where(eq(departments.code, 'ADM-FIN')).limit(1);

    const inserted = await db
      .insert(users)
      .values({
        uid,
        organizationId: org.id,
        officeId: defaultOffice[0]?.id ?? null,
        departmentId: defaultDept[0]?.id ?? null,
        email,
        displayName: displayName || email.split('@')[0] || 'LHSE User',
        roleCode: isOwner ? 'EXECUTIVE_MD' : 'EMPLOYEE',
        mfaVerified: true,
        lastLoginAt: new Date(),
        status: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    wrapDbError('getOrCreateUser', error);
  }
}

export async function writeAuditLog(params: {
  organizationId: string;
  officeId?: string | null;
  departmentId?: string | null;
  actorUserId?: string | null;
  actorEmail: string;
  actorRole: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  summaryLo: string;
  summaryEn: string;
  metadataJson?: Record<string, unknown>;
}) {
  try {
    const latest = await db
      .select({ metadataJson: auditLogs.metadataJson })
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, params.organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    const prevMeta = latest[0]?.metadataJson as Record<string, unknown> | null | undefined;
    const prevHash = typeof prevMeta?.chainHash === 'string' ? prevMeta.chainHash : 'GENESIS';
    const sanitizedMeta = redactSensitiveMetadata(params.metadataJson);
    const chainHash = computeAuditChainHash(prevHash, {
      organizationId: params.organizationId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      module: params.module,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summaryEn: params.summaryEn,
    });

    const [row] = await db
      .insert(auditLogs)
      .values({
        organizationId: params.organizationId,
        officeId: params.officeId ?? null,
        departmentId: params.departmentId ?? null,
        actorUserId: params.actorUserId ?? null,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        module: params.module,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        summaryLo: params.summaryLo,
        summaryEn: params.summaryEn,
        metadataJson: {
          ...sanitizedMeta,
          prevHash,
          chainHash,
        },
        createdBy: params.actorUserId ?? null,
        updatedBy: params.actorUserId ?? null,
        status: 'RECORDED',
      })
      .returning();
    return row;
  } catch (error) {
    wrapDbError('writeAuditLog', error);
  }
}

export async function getDashboardData() {
  try {
    const org = await getPrimaryOrganization();
    const [officeRows, deptRows, empRows, wfRows, recentAudits, userRows] = await Promise.all([
      db.select().from(offices).where(eq(offices.organizationId, org.id)).orderBy(offices.code),
      db.select().from(departments).where(eq(departments.organizationId, org.id)).orderBy(departments.code),
      db.select().from(employees).where(eq(employees.organizationId, org.id)).orderBy(desc(employees.createdAt)),
      db.select().from(workflowRequests).where(eq(workflowRequests.organizationId, org.id)).orderBy(desc(workflowRequests.createdAt)),
      db.select().from(auditLogs).where(eq(auditLogs.organizationId, org.id)).orderBy(desc(auditLogs.createdAt)).limit(12),
      db.select().from(users).where(eq(users.organizationId, org.id)).orderBy(desc(users.createdAt)),
    ]);

    return {
      organization: org,
      offices: officeRows,
      departments: deptRows,
      employees: empRows,
      workflows: wfRows,
      recentAudits,
      usersCount: userRows.length,
    };
  } catch (error) {
    wrapDbError('getDashboardData', error);
  }
}

export async function listOffices() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(offices).where(eq(offices.organizationId, org.id)).orderBy(offices.code);
  } catch (error) {
    wrapDbError('listOffices', error);
  }
}

export async function createOffice(
  actor: { id: string; email: string; roleCode: string },
  data: {
    code: string;
    nameLo: string;
    nameEn: string;
    provinceLo: string;
    provinceEn: string;
    addressLo: string;
    addressEn: string;
    roleSummaryLo: string;
    roleSummaryEn: string;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const [created] = await db
      .insert(offices)
      .values({
        organizationId: org.id,
        code: data.code.toUpperCase(),
        nameLo: data.nameLo,
        nameEn: data.nameEn,
        provinceLo: data.provinceLo,
        provinceEn: data.provinceEn,
        addressLo: data.addressLo,
        addressEn: data.addressEn,
        roleSummaryLo: data.roleSummaryLo,
        roleSummaryEn: data.roleSummaryEn,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ORGANIZATION',
      action: 'OFFICE_CREATE',
      entityType: 'offices',
      entityId: created.id,
      summaryLo: `ສ້າງຫ້ອງການໃໝ່ ${created.code} (${created.nameLo})`,
      summaryEn: `Created office ${created.code} (${created.nameEn})`,
    });

    return created;
  } catch (error) {
    wrapDbError('createOffice', error);
  }
}

export async function updateOffice(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  data: Partial<{
    nameLo: string;
    nameEn: string;
    provinceLo: string;
    provinceEn: string;
    addressLo: string;
    addressEn: string;
    roleSummaryLo: string;
    roleSummaryEn: string;
    status: string;
  }>,
) {
  try {
    const [updated] = await db
      .update(offices)
      .set({
        ...data,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${offices.version} + 1`,
      })
      .where(eq(offices.id, id))
      .returning();
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ORGANIZATION',
      action: 'OFFICE_UPDATE',
      entityType: 'offices',
      entityId: updated.id,
      summaryLo: `ແກ້ໄຂຂໍ້ມູນຫ້ອງການ ${updated.code}`,
      summaryEn: `Updated office ${updated.code}`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateOffice', error);
  }
}

export async function deleteOffice(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const assigned = await db.select({ count: sql<number>`count(*)::int` }).from(employees).where(eq(employees.officeId, id));
    if ((assigned[0]?.count ?? 0) > 0) {
      throw new Error('OFFICE_HAS_EMPLOYEES');
    }
    const [deleted] = await db.delete(offices).where(eq(offices.id, id)).returning();
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ORGANIZATION',
      action: 'OFFICE_DELETE',
      entityType: 'offices',
      entityId: deleted.id,
      summaryLo: `ລຶບຫ້ອງການ ${deleted.code} (${deleted.nameLo})`,
      summaryEn: `Deleted office ${deleted.code} (${deleted.nameEn})`,
    });
    return deleted;
  } catch (error) {
    if (error instanceof Error && error.message === 'OFFICE_HAS_EMPLOYEES') {
      throw error;
    }
    wrapDbError('deleteOffice', error);
  }
}

export async function listDepartments() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(departments).where(eq(departments.organizationId, org.id)).orderBy(departments.code);
  } catch (error) {
    wrapDbError('listDepartments', error);
  }
}

export async function createDepartment(
  actor: { id: string; email: string; roleCode: string },
  data: {
    code: string;
    nameLo: string;
    nameEn: string;
    focusLo: string;
    focusEn: string;
    headcountTarget: number;
    officeId?: string | null;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const [created] = await db
      .insert(departments)
      .values({
        organizationId: org.id,
        officeId: data.officeId ?? null,
        code: data.code.toUpperCase(),
        nameLo: data.nameLo,
        nameEn: data.nameEn,
        focusLo: data.focusLo,
        focusEn: data.focusEn,
        headcountTarget: data.headcountTarget,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      departmentId: created.id,
      officeId: created.officeId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ORGANIZATION',
      action: 'DEPARTMENT_CREATE',
      entityType: 'departments',
      entityId: created.id,
      summaryLo: `ສ້າງພະແນກໃໝ່ ${created.code} (${created.nameLo})`,
      summaryEn: `Created department ${created.code} (${created.nameEn})`,
    });

    return created;
  } catch (error) {
    wrapDbError('createDepartment', error);
  }
}

export async function updateDepartment(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  data: Partial<{
    nameLo: string;
    nameEn: string;
    focusLo: string;
    focusEn: string;
    headcountTarget: number;
    officeId: string | null;
    status: string;
  }>,
) {
  try {
    const [updated] = await db
      .update(departments)
      .set({
        ...data,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${departments.version} + 1`,
      })
      .where(eq(departments.id, id))
      .returning();
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      departmentId: updated.id,
      officeId: updated.officeId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ORGANIZATION',
      action: 'DEPARTMENT_UPDATE',
      entityType: 'departments',
      entityId: updated.id,
      summaryLo: `ແກ້ໄຂຂໍ້ມູນພະແນກ ${updated.code}`,
      summaryEn: `Updated department ${updated.code}`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateDepartment', error);
  }
}

export async function deleteDepartment(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const assigned = await db.select({ count: sql<number>`count(*)::int` }).from(employees).where(eq(employees.departmentId, id));
    if ((assigned[0]?.count ?? 0) > 0) {
      throw new Error('DEPARTMENT_HAS_EMPLOYEES');
    }
    const [deleted] = await db.delete(departments).where(eq(departments.id, id)).returning();
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      departmentId: deleted.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'ORGANIZATION',
      action: 'DEPARTMENT_DELETE',
      entityType: 'departments',
      entityId: deleted.id,
      summaryLo: `ລຶບພະແນກ ${deleted.code} (${deleted.nameLo})`,
      summaryEn: `Deleted department ${deleted.code} (${deleted.nameEn})`,
    });
    return deleted;
  } catch (error) {
    if (error instanceof Error && error.message === 'DEPARTMENT_HAS_EMPLOYEES') {
      throw error;
    }
    wrapDbError('deleteDepartment', error);
  }
}

export async function listEmployees() {
  try {
    const org = await getPrimaryOrganization();
    return await db
      .select()
      .from(employees)
      .where(eq(employees.organizationId, org.id))
      .orderBy(employees.employeeCode);
  } catch (error) {
    wrapDbError('listEmployees', error);
  }
}

export async function getEmployeeById(employeeId: string) {
  try {
    const [row] = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getEmployeeById', error);
  }
}

export async function getEmployeeAssignments(employeeId: string) {
  try {
    return await db
      .select()
      .from(employeeAssignments)
      .where(eq(employeeAssignments.employeeId, employeeId))
      .orderBy(desc(employeeAssignments.effectiveDate), desc(employeeAssignments.createdAt));
  } catch (error) {
    wrapDbError('getEmployeeAssignments', error);
  }
}

export async function createEmployee(
  actor: { id: string; email: string; roleCode: string },
  data: {
    employeeCode: string;
    fullNameLo: string;
    fullNameEn: string;
    email: string;
    phone: string;
    officeId: string;
    departmentId: string;
    positionLo: string;
    positionEn: string;
    employmentType: string;
    reportingManagerId: string | null;
    hireDate: string;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const created = await db.transaction(async (tx) => {
      const [emp] = await tx
        .insert(employees)
        .values({
          organizationId: org.id,
          officeId: data.officeId,
          departmentId: data.departmentId,
          employeeCode: data.employeeCode.toUpperCase(),
          fullNameLo: data.fullNameLo,
          fullNameEn: data.fullNameEn,
          email: data.email,
          phone: data.phone,
          positionLo: data.positionLo,
          positionEn: data.positionEn,
          employmentType: data.employmentType,
          reportingManagerId: data.reportingManagerId,
          hireDate: data.hireDate,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        })
        .returning();

      await tx.insert(employeeAssignments).values({
        organizationId: org.id,
        employeeId: emp.id,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        positionLo: emp.positionLo,
        positionEn: emp.positionEn,
        reportingManagerId: emp.reportingManagerId,
        changeType: 'HIRE',
        effectiveDate: emp.hireDate,
        endDate: null,
        reason: 'Initial appointment / ບັນຈຸເຂົ້າເຮັດວຽກ',
        isCurrent: true,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      });

      return emp;
    });

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HR',
      action: 'EMPLOYEE_CREATE',
      entityType: 'employees',
      entityId: created.id,
      summaryLo: `ເພີ່ມພະນັກງານໃໝ່ ${created.employeeCode} — ${created.fullNameLo}`,
      summaryEn: `Created employee ${created.employeeCode} — ${created.fullNameEn}`,
    });

    return created;
  } catch (error) {
    wrapDbError('createEmployee', error);
  }
}

export async function transferEmployee(
  employeeId: string,
  actor: { id: string; email: string; roleCode: string },
  data: {
    officeId: string;
    departmentId: string;
    positionLo: string;
    positionEn: string;
    reportingManagerId: string | null;
    changeType: AssignmentChangeType;
    effectiveDate: string;
    reason: string;
  },
) {
  try {
    const result = await db.transaction(async (tx) => {
      const [currentEmp] = await tx.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
      if (!currentEmp) return null;

      await tx
        .update(employeeAssignments)
        .set({
          isCurrent: false,
          endDate: data.effectiveDate,
          updatedBy: actor.id,
          updatedAt: new Date(),
          version: sql`${employeeAssignments.version} + 1`,
        })
        .where(and(eq(employeeAssignments.employeeId, employeeId), eq(employeeAssignments.isCurrent, true)));

      const [newAssignment] = await tx
        .insert(employeeAssignments)
        .values({
          organizationId: currentEmp.organizationId,
          employeeId,
          officeId: data.officeId,
          departmentId: data.departmentId,
          positionLo: data.positionLo,
          positionEn: data.positionEn,
          reportingManagerId: data.reportingManagerId,
          changeType: data.changeType,
          effectiveDate: data.effectiveDate,
          endDate: null,
          reason: data.reason,
          isCurrent: true,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        })
        .returning();

      const [updatedEmp] = await tx
        .update(employees)
        .set({
          officeId: data.officeId,
          departmentId: data.departmentId,
          positionLo: data.positionLo,
          positionEn: data.positionEn,
          reportingManagerId: data.reportingManagerId,
          updatedBy: actor.id,
          updatedAt: new Date(),
          version: sql`${employees.version} + 1`,
        })
        .where(eq(employees.id, employeeId))
        .returning();

      return { employee: updatedEmp, assignment: newAssignment };
    });

    if (!result) return null;

    await writeAuditLog({
      organizationId: result.employee.organizationId,
      officeId: result.employee.officeId,
      departmentId: result.employee.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HR',
      action: `EMPLOYEE_${data.changeType}`,
      entityType: 'employee_assignments',
      entityId: result.assignment.id,
      summaryLo: `ບັນທຶກການຍ້າຍ/ປ່ຽນແປງ (${data.changeType}) ຂອງ ${result.employee.employeeCode}`,
      summaryEn: `Recorded ${data.changeType} for ${result.employee.employeeCode}`,
      metadataJson: {
        employeeId,
        effectiveDate: data.effectiveDate,
        reason: data.reason,
      },
    });

    return result;
  } catch (error) {
    wrapDbError('transferEmployee', error);
  }
}

export async function deleteEmployee(employeeId: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const deleted = await db.transaction(async (tx) => {
      const [emp] = await tx.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
      if (!emp) return null;
      await tx.delete(employeeAssignments).where(eq(employeeAssignments.employeeId, employeeId));
      await tx.delete(employees).where(eq(employees.id, employeeId));
      return emp;
    });
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.officeId,
      departmentId: deleted.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HR',
      action: 'EMPLOYEE_DELETE',
      entityType: 'employees',
      entityId: deleted.id,
      summaryLo: `ລຶບທະບຽນພະນັກງານ ${deleted.employeeCode} (${deleted.fullNameLo})`,
      summaryEn: `Deleted employee record ${deleted.employeeCode} (${deleted.fullNameEn})`,
    });

    return deleted;
  } catch (error) {
    wrapDbError('deleteEmployee', error);
  }
}

export async function listWorkflowRequests() {
  try {
    const org = await getPrimaryOrganization();
    return await db
      .select()
      .from(workflowRequests)
      .where(eq(workflowRequests.organizationId, org.id))
      .orderBy(desc(workflowRequests.createdAt));
  } catch (error) {
    wrapDbError('listWorkflowRequests', error);
  }
}

export async function createWorkflowRequest(
  actor: { id: string; email: string; displayName: string; roleCode: string },
  data: {
    officeId: string;
    departmentId: string;
    moduleCode: string;
    titleLo: string;
    titleEn: string;
    description: string;
    amountLak: string | null;
    currentApproverRole: string;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const requestCode = `WF-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
    const [created] = await db
      .insert(workflowRequests)
      .values({
        organizationId: org.id,
        officeId: data.officeId,
        departmentId: data.departmentId,
        requestCode,
        moduleCode: data.moduleCode,
        titleLo: data.titleLo,
        titleEn: data.titleEn,
        description: data.description,
        amountLak: data.amountLak,
        requesterUserId: actor.id,
        requesterName: actor.displayName,
        currentApproverRole: data.currentApproverRole,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'SUBMITTED',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'WORKFLOW',
      action: 'WORKFLOW_SUBMIT',
      entityType: 'workflow_requests',
      entityId: created.id,
      summaryLo: `ສົ່ງຄຳຂໍອະນຸມັດ ${created.requestCode}: ${created.titleLo}`,
      summaryEn: `Submitted workflow request ${created.requestCode}: ${created.titleEn}`,
    });

    return created;
  } catch (error) {
    wrapDbError('createWorkflowRequest', error);
  }
}

export async function getWorkflowRequestById(id: string) {
  try {
    const [row] = await db.select().from(workflowRequests).where(eq(workflowRequests.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getWorkflowRequestById', error);
  }
}

export async function listApprovalActions(workflowRequestId: string) {
  try {
    return await db
      .select()
      .from(approvalActions)
      .where(eq(approvalActions.workflowRequestId, workflowRequestId))
      .orderBy(desc(approvalActions.createdAt));
  } catch (error) {
    wrapDbError('listApprovalActions', error);
  }
}

export async function updateWorkflowRequestStatus(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  previousStatus: string,
  nextStatus: string,
  action: string,
  reason?: string,
) {
  try {
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(workflowRequests)
        .set({
          status: nextStatus,
          lastActionReason: reason ?? null,
          updatedBy: actor.id,
          updatedAt: new Date(),
          version: sql`${workflowRequests.version} + 1`,
        })
        .where(eq(workflowRequests.id, id))
        .returning();
      if (!row) return null;

      await tx.insert(approvalActions).values({
        organizationId: row.organizationId,
        officeId: row.officeId,
        departmentId: row.departmentId,
        workflowRequestId: row.id,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action,
        fromStatus: previousStatus,
        toStatus: nextStatus,
        comment: reason ?? '',
        idempotencyKey: `wf-${row.id}-v${row.version}-${action}`,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'RECORDED',
      });

      return row;
    });
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'WORKFLOW',
      action: `WORKFLOW_${action}`,
      entityType: 'workflow_requests',
      entityId: updated.id,
      summaryLo: `ປ່ຽນສະຖານະ ${updated.requestCode} ເປັນ ${nextStatus}`,
      summaryEn: `Transitioned ${updated.requestCode} to ${nextStatus}`,
      metadataJson: { action, previousStatus, nextStatus, reason: reason ?? null },
    });

    return updated;
  } catch (error) {
    wrapDbError('updateWorkflowRequestStatus', error);
  }
}

export async function deleteWorkflowRequest(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const [deleted] = await db.delete(workflowRequests).where(eq(workflowRequests.id, id)).returning();
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.officeId,
      departmentId: deleted.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'WORKFLOW',
      action: 'WORKFLOW_DELETE',
      entityType: 'workflow_requests',
      entityId: deleted.id,
      summaryLo: `ລຶບຄຳຂໍ ${deleted.requestCode}`,
      summaryEn: `Deleted workflow request ${deleted.requestCode}`,
    });
    return deleted;
  } catch (error) {
    wrapDbError('deleteWorkflowRequest', error);
  }
}

export async function listUsers() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(users).where(eq(users.organizationId, org.id)).orderBy(desc(users.createdAt));
  } catch (error) {
    wrapDbError('listUsers', error);
  }
}

export async function getUserById(userId: string) {
  try {
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getUserById', error);
  }
}

export async function updateUserRoleAndScope(
  userId: string,
  actor: { id: string; email: string; roleCode: string },
  data: { roleCode: RoleCode; officeId: string | null; departmentId: string | null; status?: string },
) {
  try {
    const [updated] = await db
      .update(users)
      .set({
        roleCode: data.roleCode,
        officeId: data.officeId,
        departmentId: data.departmentId,
        ...(data.status ? { status: data.status } : {}),
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${users.version} + 1`,
      })
      .where(eq(users.id, userId))
      .returning();
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'IAM',
      action: 'USER_ROLE_UPDATE',
      entityType: 'users',
      entityId: updated.id,
      summaryLo: `ປັບປຸງບົດບາດຜູ້ໃຊ້ ${updated.email} ເປັນ ${updated.roleCode}`,
      summaryEn: `Updated user ${updated.email} role to ${updated.roleCode}`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateUserRoleAndScope', error);
  }
}

export async function listAuditLogs(limit = 100) {
  try {
    const org = await getPrimaryOrganization();
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, org.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(Math.min(Math.max(limit, 1), 250));
  } catch (error) {
    wrapDbError('listAuditLogs', error);
  }
}

export async function verifyAuditChainInDb() {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, org.id))
      .orderBy(asc(auditLogs.createdAt));
    return verifyAuditHashChain(rows);
  } catch (error) {
    wrapDbError('verifyAuditChainInDb', error);
  }
}

export async function updateOrganizationSettings(
  actor: { id: string; email: string; roleCode: string },
  data: {
    nameLo: string;
    nameEn: string;
    defaultLanguage: string;
    secondaryLanguage: string;
    timezone: string;
    currency: string;
    targetHeadcount: number;
    taxConfigJson: OrganizationTaxPayrollConfig;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const [updated] = await db
      .update(organizations)
      .set({
        nameLo: data.nameLo,
        nameEn: data.nameEn,
        defaultLanguage: data.defaultLanguage,
        secondaryLanguage: data.secondaryLanguage,
        timezone: data.timezone,
        currency: data.currency,
        targetHeadcount: data.targetHeadcount,
        taxConfigJson: data.taxConfigJson,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${organizations.version} + 1`,
      })
      .where(eq(organizations.id, org.id))
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'SETTINGS',
      action: 'ORG_SETTINGS_UPDATE',
      entityType: 'organizations',
      entityId: org.id,
      summaryLo: 'ປັບປຸງການຕັ້ງຄ່າອົງກອນ, ພາສີ ແລະ ເງິນເດືອນ',
      summaryEn: 'Updated organization, tax, and payroll configuration',
    });

    return updated;
  } catch (error) {
    wrapDbError('updateOrganizationSettings', error);
  }
}
