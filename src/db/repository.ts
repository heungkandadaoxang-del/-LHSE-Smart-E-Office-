import crypto from 'crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  approvalActions,
  auditLogs,
  correspondenceRecords,
  departments,
  employeeAssignments,
  employees,
  MeetingActionItemJson,
  meetings,
  notifications,
  offices,
  organizations,
  OrganizationTaxPayrollConfig,
  users,
  vaultDocuments,
  workflowRequests,
} from './schema.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { AssignmentChangeType } from '../phase1/domainLogic.ts';
import {
  buildOtpAuthUri,
  computeAuditChainHash,
  computeDocumentSha256,
  evaluateUserSignInAuthorization,
  generateBase32Secret,
  redactSensitiveMetadata,
  verifyAuditHashChain,
  verifyTotpCode,
} from '../phase1/securityPolicy.ts';

const OWNER_EMAIL = 'heungkandadaoxang@gmail.com';

// Track last accepted TOTP step per user to prevent 30-second code replay
const lastUsedTotpStepByUser = new Map<string, number>();

export function sanitizeUserRecord<T extends { mfaSecret?: string | null }>(user: T): Omit<T, 'mfaSecret'> {
  const { mfaSecret: _secret, ...safe } = user;
  return safe;
}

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

function extractPgCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  if ('code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  if ('cause' in error) {
    return extractPgCode((error as { cause?: unknown }).cause);
  }
  return null;
}

function wrapDbError(context: string, error: unknown): never {
  const pgCode = extractPgCode(error);
  console.error(`[LHSE DB] ${context}:`, pgCode ?? (error instanceof Error ? error.message : 'Unknown DB error'));
  if (pgCode === '23505') {
    const err = new Error('A record with the same unique code already exists.');
    (err as Error & { code?: string }).code = 'DB_UNIQUE_VIOLATION';
    throw err;
  }
  if (pgCode === '23503') {
    const err = new Error('Referenced organization, office, department, or manager record was not found.');
    (err as Error & { code?: string }).code = 'DB_FOREIGN_KEY_VIOLATION';
    throw err;
  }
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

/**
 * Strict Authorized Sign-In Resolution:
 * - NO First-User Auto-Promotion
 * - NO Automatic Unauthorized User Registration
 * Only existing authorized UIDs, pre-registered ACTIVE enterprise emails, or the explicitly configured OWNER_EMAIL may sign in.
 */
export async function resolveAuthorizedUser(
  uid: string,
  email: string,
  displayName: string,
  authFlags: { emailVerified: boolean },
) {
  try {
    const org = await getPrimaryOrganization();
    const normalizedEmail = email.trim().toLowerCase();

    const [byUid] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    const [byEmail] = byUid
      ? [undefined]
      : await db
          .select()
          .from(users)
          .where(sql`lower(${users.email}) = ${normalizedEmail}`)
          .limit(1);

    const decision = evaluateUserSignInAuthorization({
      uid,
      email: normalizedEmail,
      emailVerified: authFlags.emailVerified,
      existingByUid: byUid ? { id: byUid.id, status: byUid.status } : null,
      existingByEmail: byEmail ? { id: byEmail.id, uid: byEmail.uid, status: byEmail.status } : null,
      configuredOwnerEmail: OWNER_EMAIL,
    });

    if (!decision.allowed) {
      await writeAuditLog({
        organizationId: org.id,
        actorEmail: normalizedEmail,
        actorRole: 'UNAUTHENTICATED',
        module: 'AUTH',
        action: 'UNAUTHORIZED_SIGNIN_BLOCKED',
        entityType: 'users',
        entityId: uid,
        summaryLo: `ບລັອກການເຂົ້າສູ່ລະບົບຂອງບັນຊີທີ່ບໍ່ໄດ້ຮັບອະນຸຍາດ ${normalizedEmail} (${decision.code})`,
        summaryEn: `Blocked unauthorized sign-in attempt for ${normalizedEmail} (${decision.code})`,
        metadataJson: { reasonCode: decision.code },
      }).catch(() => undefined);

      const err = new Error(decision.reason);
      (err as Error & { code?: string }).code = decision.code;
      throw err;
    }

    if (decision.mode === 'EXISTING_UID' && byUid) {
      const [updated] = await db
        .update(users)
        .set({
          email: normalizedEmail,
          displayName: displayName || byUid.displayName,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byUid.id))
        .returning();
      return updated;
    }

    if (decision.mode === 'BIND_PREAUTHORIZED_EMAIL' && byEmail) {
      const [bound] = await db
        .update(users)
        .set({
          uid,
          email: normalizedEmail,
          displayName: displayName || byEmail.displayName,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
          version: sql`${users.version} + 1`,
        })
        .where(eq(users.id, byEmail.id))
        .returning();

      await writeAuditLog({
        organizationId: org.id,
        officeId: bound.officeId,
        departmentId: bound.departmentId,
        actorUserId: bound.id,
        actorEmail: bound.email,
        actorRole: bound.roleCode,
        module: 'AUTH',
        action: 'USER_UID_BOUND',
        entityType: 'users',
        entityId: bound.id,
        summaryLo: `ຢືນຢັນ ແລະ ຜູກບັນຊີ Google ກັບບັນຊີທີ່ລົງທະບຽນລ່ວງໜ້າ ${bound.email}`,
        summaryEn: `Bound verified Google account to pre-authorized user ${bound.email}`,
      });
      return bound;
    }

    // BOOTSTRAP_CONFIGURED_OWNER only (explicit OWNER_EMAIL, never arbitrary first user)
    const defaultOffice = await db.select().from(offices).where(eq(offices.code, 'VTE-HQ')).limit(1);
    const defaultDept = await db.select().from(departments).where(eq(departments.code, 'ADM-FIN')).limit(1);

    const [createdOwner] = await db
      .insert(users)
      .values({
        uid,
        organizationId: org.id,
        officeId: defaultOffice[0]?.id ?? null,
        departmentId: defaultDept[0]?.id ?? null,
        email: normalizedEmail,
        displayName: displayName || normalizedEmail.split('@')[0] || 'LHSE Executive',
        roleCode: 'EXECUTIVE_MD',
        mfaVerified: false,
        mfaEnabled: false,
        lastLoginAt: new Date(),
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: createdOwner.officeId,
      departmentId: createdOwner.departmentId,
      actorUserId: createdOwner.id,
      actorEmail: createdOwner.email,
      actorRole: createdOwner.roleCode,
      module: 'AUTH',
      action: 'OWNER_BOOTSTRAPPED',
      entityType: 'users',
      entityId: createdOwner.id,
      summaryLo: `ເປີດໃຊ້ງານບັນຊີເຈົ້າຂອງລະບົບທີ່ກຳນົດໄວ້ ${createdOwner.email}`,
      summaryEn: `Bootstrapped explicitly configured organization owner ${createdOwner.email}`,
    });

    return createdOwner;
  } catch (error) {
    if (
      error instanceof Error &&
      ['UNAUTHORIZED_USER_REGISTRATION_DISABLED', 'ACCOUNT_INACTIVE', 'TOKEN_EMAIL_UNVERIFIED'].includes(
        (error as Error & { code?: string }).code ?? '',
      )
    ) {
      throw error;
    }
    wrapDbError('resolveAuthorizedUser', error);
  }
}

/**
 * Admin/HR pre-registration of authorized enterprise Google accounts (replaces open self-registration).
 */
export async function preRegisterAuthorizedUser(
  actor: { id: string; email: string; roleCode: string },
  data: {
    email: string;
    displayName: string;
    roleCode: RoleCode;
    officeId: string | null;
    departmentId: string | null;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const normalizedEmail = data.email.trim().toLowerCase();

    const existing = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);
    if (existing.length > 0) {
      const dupErr = new Error('An enterprise account with this email is already registered.');
      (dupErr as Error & { code?: string }).code = 'DB_UNIQUE_VIOLATION';
      throw dupErr;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid: `pending:${crypto.randomUUID()}`,
        organizationId: org.id,
        officeId: data.officeId,
        departmentId: data.departmentId,
        email: normalizedEmail,
        displayName: data.displayName.trim(),
        roleCode: data.roleCode,
        mfaVerified: false,
        mfaEnabled: false,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'IAM',
      action: 'USER_PRE_REGISTERED',
      entityType: 'users',
      entityId: created.id,
      summaryLo: `ອະນຸຍາດລົງທະບຽນບັນຊີຜູ້ໃຊ້ລ່ວງໜ້າ ${created.email} (${created.roleCode})`,
      summaryEn: `Pre-authorized enterprise account ${created.email} (${created.roleCode})`,
    });

    return sanitizeUserRecord(created);
  } catch (error) {
    if (error instanceof Error && (error as Error & { code?: string }).code === 'DB_UNIQUE_VIOLATION') {
      throw error;
    }
    wrapDbError('preRegisterAuthorizedUser', error);
  }
}

export async function beginUserMfaSetup(actor: { id: string; email: string; roleCode: string; organizationId: string }) {
  try {
    const secret = generateBase32Secret(20);
    const otpauthUri = buildOtpAuthUri(actor.email, secret, 'LHSE Smart E-Office');

    await db
      .update(users)
      .set({
        mfaSecret: secret,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(users.id, actor.id));

    await writeAuditLog({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'AUTH',
      action: 'MFA_SETUP_INITIATED',
      entityType: 'users',
      entityId: actor.id,
      summaryLo: `ເລີ່ມຕັ້ງຄ່າ MFA TOTP ສຳລັບບັນຊີ ${actor.email}`,
      summaryEn: `Initiated RFC 6238 TOTP MFA enrollment for ${actor.email}`,
    });

    return {
      secret,
      otpauthUri,
      issuer: 'LHSE Smart E-Office',
      accountEmail: actor.email,
    };
  } catch (error) {
    wrapDbError('beginUserMfaSetup', error);
  }
}

export async function verifyUserMfaTotp(
  actor: { id: string; email: string; roleCode: string; organizationId: string; officeId: string | null; departmentId: string | null },
  code: string,
) {
  try {
    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row || !row.mfaSecret) {
      const err = new Error('MFA setup has not been initiated for this account. Run MFA setup first.');
      (err as Error & { code?: string }).code = 'MFA_NOT_ENROLLED';
      throw err;
    }

    const check = verifyTotpCode(row.mfaSecret, code);
    if (!check.valid || check.matchedStep === undefined) {
      await writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AUTH',
        action: 'MFA_VERIFY_FAILED',
        entityType: 'users',
        entityId: actor.id,
        summaryLo: `ລະຫັດ MFA TOTP ບໍ່ຖືກຕ້ອງສຳລັບ ${actor.email}`,
        summaryEn: `Invalid TOTP MFA verification code for ${actor.email}`,
      }).catch(() => undefined);

      const err = new Error('Invalid or expired 6-digit authenticator code.');
      (err as Error & { code?: string }).code = 'INVALID_MFA_CODE';
      throw err;
    }

    const lastStep = lastUsedTotpStepByUser.get(actor.id);
    if (lastStep !== undefined && check.matchedStep <= lastStep) {
      const err = new Error('This 6-digit code was already used. Wait for the next 30-second code.');
      (err as Error & { code?: string }).code = 'MFA_CODE_REPLAYED';
      throw err;
    }
    lastUsedTotpStepByUser.set(actor.id, check.matchedStep);

    const verifiedAt = new Date();
    const [updated] = await db
      .update(users)
      .set({
        mfaEnabled: true,
        mfaVerified: true,
        mfaVerifiedAt: verifiedAt,
        updatedBy: actor.id,
        updatedAt: verifiedAt,
      })
      .where(eq(users.id, actor.id))
      .returning();

    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'AUTH',
      action: 'MFA_VERIFIED',
      entityType: 'users',
      entityId: actor.id,
      summaryLo: `ຢືນຢັນຕົວຕົນ 2 ຂັ້ນຕອນ (MFA TOTP) ສຳເລັດສຳລັບ ${actor.email}`,
      summaryEn: `Verified RFC 6238 TOTP MFA session for ${actor.email}`,
    });

    await createNotification({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      recipientUserId: actor.id,
      category: 'SECURITY',
      severity: 'INFO',
      titleLo: 'ຢືນຢັນ MFA 2FA ສຳເລັດ',
      titleEn: 'MFA 2FA Session Verified',
      messageLo: 'ບັນຊີຂອງທ່ານໄດ້ຮັບການຢືນຢັນ MFA TOTP ແລ້ວ ແລະ ສາມາດດຳເນີນການອະນຸມັດທີ່ສຳຄັນໄດ້.',
      messageEn: 'Your active session is now MFA-verified and cleared for sensitive approval actions.',
      targetRoute: 'security-verification',
      entityType: 'users',
      entityId: actor.id,
      actorUserId: actor.id,
    }).catch(() => undefined);

    return sanitizeUserRecord(updated);
  } catch (error) {
    if (
      error instanceof Error &&
      ['MFA_NOT_ENROLLED', 'INVALID_MFA_CODE', 'MFA_CODE_REPLAYED'].includes(
        (error as Error & { code?: string }).code ?? '',
      )
    ) {
      throw error;
    }
    wrapDbError('verifyUserMfaTotp', error);
  }
}

export async function clearUserMfaSession(userId: string) {
  try {
    await db
      .update(users)
      .set({
        mfaVerified: false,
        mfaVerifiedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  } catch (error) {
    wrapDbError('clearUserMfaSession', error);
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
    return await db.transaction(async (tx) => {
      // Serialize hash-chain appends per transaction to eliminate concurrent chain forks
      await tx.execute(sql`SELECT pg_advisory_xact_lock(918273645)`);

      const latest = await tx
        .select({ metadataJson: auditLogs.metadataJson })
        .from(auditLogs)
        .where(eq(auditLogs.organizationId, params.organizationId))
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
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

      const [row] = await tx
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
    });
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
  expectedVersion?: number,
) {
  try {
    const updated = await db.transaction(async (tx) => {
      const whereClause =
        typeof expectedVersion === 'number'
          ? and(eq(workflowRequests.id, id), eq(workflowRequests.version, expectedVersion))
          : eq(workflowRequests.id, id);

      const [row] = await tx
        .update(workflowRequests)
        .set({
          status: nextStatus,
          lastActionReason: reason ?? null,
          updatedBy: actor.id,
          updatedAt: new Date(),
          version: sql`${workflowRequests.version} + 1`,
        })
        .where(whereClause)
        .returning();
      if (!row) {
        if (typeof expectedVersion === 'number') {
          const conflictErr = new Error('Workflow request was updated concurrently by another user. Please refresh.');
          (conflictErr as Error & { code?: string }).code = 'WORKFLOW_VERSION_CONFLICT';
          throw conflictErr;
        }
        return null;
      }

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
      metadataJson: { action, previousStatus, nextStatus, reason: reason ?? null, version: updated.version },
    });

    return updated;
  } catch (error) {
    if (error instanceof Error && (error as Error & { code?: string }).code === 'WORKFLOW_VERSION_CONFLICT') {
      throw error;
    }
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
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.organizationId, org.id))
      .orderBy(desc(users.createdAt));
    return rows.map((u) => sanitizeUserRecord(u));
  } catch (error) {
    wrapDbError('listUsers', error);
  }
}

export async function getUserById(userId: string) {
  try {
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ? sanitizeUserRecord(row) : null;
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
      summaryLo: `ປັບປຸງບົດບາດຜູ້ໃຊ້ ${updated.email} ເປັນ ${updated.roleCode} (${updated.status})`,
      summaryEn: `Updated user ${updated.email} role to ${updated.roleCode} (${updated.status})`,
    });

    return sanitizeUserRecord(updated);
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
      .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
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

// --- Phase 2 Module 1: Incoming & Outgoing Official Correspondence ---

export async function listCorrespondence() {
  try {
    const org = await getPrimaryOrganization();
    return await db
      .select()
      .from(correspondenceRecords)
      .where(eq(correspondenceRecords.organizationId, org.id))
      .orderBy(desc(correspondenceRecords.createdAt));
  } catch (error) {
    wrapDbError('listCorrespondence', error);
  }
}

export async function getCorrespondenceById(id: string) {
  try {
    const [row] = await db
      .select()
      .from(correspondenceRecords)
      .where(eq(correspondenceRecords.id, id))
      .limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getCorrespondenceById', error);
  }
}

export async function createCorrespondence(
  actor: { id: string; email: string; roleCode: string },
  data: {
    officeId: string;
    departmentId: string;
    direction: 'INCOMING' | 'OUTGOING';
    subjectLo: string;
    subjectEn: string;
    senderOrg: string;
    recipientOrg: string;
    referenceNo: string;
    priority: 'NORMAL' | 'URGENT' | 'CONFIDENTIAL';
    documentDate: string;
    dueDate: string | null;
    assignedToName: string;
    summary: string;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const prefix = data.direction === 'INCOMING' ? 'IN' : 'OUT';
    const documentNo = `${prefix}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;

    const [created] = await db
      .insert(correspondenceRecords)
      .values({
        organizationId: org.id,
        officeId: data.officeId,
        departmentId: data.departmentId,
        documentNo,
        direction: data.direction,
        subjectLo: data.subjectLo,
        subjectEn: data.subjectEn,
        senderOrg: data.senderOrg,
        recipientOrg: data.recipientOrg,
        referenceNo: data.referenceNo,
        priority: data.priority,
        documentDate: data.documentDate,
        dueDate: data.dueDate,
        assignedToName: data.assignedToName,
        summary: data.summary,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'REGISTERED',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'CORRESPONDENCE',
      action: `CORRESPONDENCE_${created.direction}_CREATE`,
      entityType: 'correspondence_records',
      entityId: created.id,
      summaryLo: `ລົງທະບຽນໜັງສື ${created.documentNo}: ${created.subjectLo}`,
      summaryEn: `Registered ${created.direction.toLowerCase()} correspondence ${created.documentNo}: ${created.subjectEn}`,
    });

    return created;
  } catch (error) {
    wrapDbError('createCorrespondence', error);
  }
}

export async function updateCorrespondenceStatus(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  status: 'REGISTERED' | 'IN_REVIEW' | 'DISPATCHED' | 'ARCHIVED',
) {
  try {
    const [updated] = await db
      .update(correspondenceRecords)
      .set({
        status,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${correspondenceRecords.version} + 1`,
      })
      .where(eq(correspondenceRecords.id, id))
      .returning();
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'CORRESPONDENCE',
      action: 'CORRESPONDENCE_STATUS_UPDATE',
      entityType: 'correspondence_records',
      entityId: updated.id,
      summaryLo: `ປ່ຽນສະຖານະໜັງສື ${updated.documentNo} ເປັນ ${status}`,
      summaryEn: `Updated correspondence ${updated.documentNo} status to ${status}`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateCorrespondenceStatus', error);
  }
}

export async function deleteCorrespondence(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const [deleted] = await db
      .delete(correspondenceRecords)
      .where(eq(correspondenceRecords.id, id))
      .returning();
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.officeId,
      departmentId: deleted.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'CORRESPONDENCE',
      action: 'CORRESPONDENCE_DELETE',
      entityType: 'correspondence_records',
      entityId: deleted.id,
      summaryLo: `ລຶບທະບຽນໜັງສື ${deleted.documentNo}`,
      summaryEn: `Deleted correspondence record ${deleted.documentNo}`,
    });

    return deleted;
  } catch (error) {
    wrapDbError('deleteCorrespondence', error);
  }
}

// --- Phase 2 Module 2: Secure Enterprise Document Vault ---

export async function listVaultDocuments() {
  try {
    const org = await getPrimaryOrganization();
    return await db
      .select()
      .from(vaultDocuments)
      .where(eq(vaultDocuments.organizationId, org.id))
      .orderBy(desc(vaultDocuments.createdAt));
  } catch (error) {
    wrapDbError('listVaultDocuments', error);
  }
}

export async function getVaultDocumentById(id: string) {
  try {
    const [row] = await db.select().from(vaultDocuments).where(eq(vaultDocuments.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getVaultDocumentById', error);
  }
}

export async function createVaultDocument(
  actor: { id: string; email: string; displayName: string; roleCode: string },
  data: {
    officeId: string;
    departmentId: string;
    titleLo: string;
    titleEn: string;
    category: 'POLICY' | 'CONTRACT' | 'FINANCE' | 'HR' | 'OPERATIONS' | 'AUDIT';
    classification: 'PUBLIC' | 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    description: string;
    retentionUntil: string | null;
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const docCode = `DOC-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
    const sha256Checksum = computeDocumentSha256({
      docCode,
      fileName: data.fileName,
      mimeType: data.mimeType,
      fileSizeBytes: data.fileSizeBytes,
      titleEn: data.titleEn,
      description: data.description,
    });

    const [created] = await db
      .insert(vaultDocuments)
      .values({
        organizationId: org.id,
        officeId: data.officeId,
        departmentId: data.departmentId,
        docCode,
        titleLo: data.titleLo,
        titleEn: data.titleEn,
        category: data.category,
        classification: data.classification,
        fileName: data.fileName,
        mimeType: data.mimeType,
        fileSizeBytes: data.fileSizeBytes,
        sha256Checksum,
        description: data.description,
        retentionUntil: data.retentionUntil,
        ownerUserId: actor.id,
        ownerName: actor.displayName,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_DOC_CREATE',
      entityType: 'vault_documents',
      entityId: created.id,
      summaryLo: `ບັນທຶກເອກະສານປອດໄພ ${created.docCode} (${created.classification}): ${created.titleLo}`,
      summaryEn: `Stored secure vault document ${created.docCode} (${created.classification}): ${created.titleEn}`,
      metadataJson: { classification: created.classification, sha256Checksum: created.sha256Checksum },
    });

    return created;
  } catch (error) {
    wrapDbError('createVaultDocument', error);
  }
}

export async function updateVaultDocument(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  data: Partial<{
    classification: string;
    description: string;
    retentionUntil: string | null;
    status: string;
  }>,
) {
  try {
    const [updated] = await db
      .update(vaultDocuments)
      .set({
        ...data,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${vaultDocuments.version} + 1`,
      })
      .where(eq(vaultDocuments.id, id))
      .returning();
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_DOC_UPDATE',
      entityType: 'vault_documents',
      entityId: updated.id,
      summaryLo: `ປັບປຸງເອກະສານປອດໄພ ${updated.docCode} (v${updated.version})`,
      summaryEn: `Updated vault document ${updated.docCode} (v${updated.version})`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateVaultDocument', error);
  }
}

export async function deleteVaultDocument(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const [deleted] = await db.delete(vaultDocuments).where(eq(vaultDocuments.id, id)).returning();
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.officeId,
      departmentId: deleted.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_DOC_DELETE',
      entityType: 'vault_documents',
      entityId: deleted.id,
      summaryLo: `ລຶບເອກະສານປອດໄພ ${deleted.docCode}`,
      summaryEn: `Deleted vault document ${deleted.docCode}`,
    });

    return deleted;
  } catch (error) {
    wrapDbError('deleteVaultDocument', error);
  }
}

// --- Phase 2 Module 3: Enterprise Meeting Management ---

export async function listMeetings() {
  try {
    const org = await getPrimaryOrganization();
    return await db
      .select()
      .from(meetings)
      .where(eq(meetings.organizationId, org.id))
      .orderBy(desc(meetings.scheduledStart), desc(meetings.createdAt));
  } catch (error) {
    wrapDbError('listMeetings', error);
  }
}

export async function getMeetingById(id: string) {
  try {
    const [row] = await db.select().from(meetings).where(eq(meetings.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getMeetingById', error);
  }
}

export async function createMeeting(
  actor: { id: string; email: string; roleCode: string },
  data: {
    officeId: string;
    departmentId: string;
    titleLo: string;
    titleEn: string;
    meetingType: 'EXECUTIVE' | 'DEPARTMENT' | 'PROJECT' | 'AUDIT' | 'OPERATIONS';
    scheduledStart: string;
    scheduledEnd: string;
    location: string;
    meetingUrl: string;
    chairpersonName: string;
    attendeesText: string;
    agenda: string;
    minutes: string;
    actionItemsJson: MeetingActionItemJson[];
  },
) {
  try {
    const org = await getPrimaryOrganization();
    const meetingCode = `MTG-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;

    const [created] = await db
      .insert(meetings)
      .values({
        organizationId: org.id,
        officeId: data.officeId,
        departmentId: data.departmentId,
        meetingCode,
        titleLo: data.titleLo,
        titleEn: data.titleEn,
        meetingType: data.meetingType,
        scheduledStart: data.scheduledStart,
        scheduledEnd: data.scheduledEnd,
        location: data.location,
        meetingUrl: data.meetingUrl,
        chairpersonName: data.chairpersonName,
        attendeesText: data.attendeesText,
        agenda: data.agenda,
        minutes: data.minutes,
        actionItemsJson: data.actionItemsJson,
        organizerUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'SCHEDULED',
      })
      .returning();

    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'MEETINGS',
      action: 'MEETING_CREATE',
      entityType: 'meetings',
      entityId: created.id,
      summaryLo: `ນັດໝາຍກອງປະຊຸມ ${created.meetingCode}: ${created.titleLo}`,
      summaryEn: `Scheduled meeting ${created.meetingCode}: ${created.titleEn}`,
    });

    return created;
  } catch (error) {
    wrapDbError('createMeeting', error);
  }
}

export async function updateMeeting(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  data: Partial<{
    status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
    minutes: string;
    agenda: string;
    actionItemsJson: MeetingActionItemJson[];
  }>,
) {
  try {
    const [updated] = await db
      .update(meetings)
      .set({
        ...data,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${meetings.version} + 1`,
      })
      .where(eq(meetings.id, id))
      .returning();
    if (!updated) return null;

    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'MEETINGS',
      action: 'MEETING_UPDATE',
      entityType: 'meetings',
      entityId: updated.id,
      summaryLo: `ປັບປຸງກອງປະຊຸມ ${updated.meetingCode} (${updated.status})`,
      summaryEn: `Updated meeting ${updated.meetingCode} (${updated.status})`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateMeeting', error);
  }
}

export async function deleteMeeting(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const [deleted] = await db.delete(meetings).where(eq(meetings.id, id)).returning();
    if (!deleted) return null;

    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.officeId,
      departmentId: deleted.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'MEETINGS',
      action: 'MEETING_DELETE',
      entityType: 'meetings',
      entityId: deleted.id,
      summaryLo: `ລຶບກອງປະຊຸມ ${deleted.meetingCode}`,
      summaryEn: `Deleted meeting ${deleted.meetingCode}`,
    });

    return deleted;
  } catch (error) {
    wrapDbError('deleteMeeting', error);
  }
}

// --- Phase 2 Module 4: Enterprise Notification Center ---

export async function listNotificationsForUser(userId: string, limit = 100) {
  try {
    return await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(Math.min(Math.max(limit, 1), 200));
  } catch (error) {
    wrapDbError('listNotificationsForUser', error);
  }
}

export async function countUnreadNotifications(userId: string): Promise<number> {
  try {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.recipientUserId, userId), eq(notifications.isRead, false)));
    return count ?? 0;
  } catch (error) {
    wrapDbError('countUnreadNotifications', error);
  }
}

export async function createNotification(params: {
  organizationId: string;
  officeId?: string | null;
  departmentId?: string | null;
  recipientUserId: string;
  category: 'WORKFLOW' | 'CORRESPONDENCE' | 'DOCUMENT' | 'MEETING' | 'SECURITY' | 'SYSTEM';
  severity: 'INFO' | 'WARNING' | 'URGENT';
  titleLo: string;
  titleEn: string;
  messageLo: string;
  messageEn: string;
  targetRoute: string;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId?: string | null;
}) {
  try {
    const [row] = await db
      .insert(notifications)
      .values({
        organizationId: params.organizationId,
        officeId: params.officeId ?? null,
        departmentId: params.departmentId ?? null,
        recipientUserId: params.recipientUserId,
        category: params.category,
        severity: params.severity,
        titleLo: params.titleLo,
        titleEn: params.titleEn,
        messageLo: params.messageLo,
        messageEn: params.messageEn,
        targetRoute: params.targetRoute,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
        isRead: false,
        createdBy: params.actorUserId ?? null,
        updatedBy: params.actorUserId ?? null,
        status: 'ACTIVE',
      })
      .returning();
    return row;
  } catch (error) {
    wrapDbError('createNotification', error);
  }
}

export async function notifyScopedUsers(params: {
  organizationId: string;
  officeId?: string | null;
  departmentId?: string | null;
  category: 'WORKFLOW' | 'CORRESPONDENCE' | 'DOCUMENT' | 'MEETING' | 'SECURITY' | 'SYSTEM';
  severity: 'INFO' | 'WARNING' | 'URGENT';
  titleLo: string;
  titleEn: string;
  messageLo: string;
  messageEn: string;
  targetRoute: string;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId: string;
}) {
  try {
    const orgUsers = await db
      .select({ id: users.id, departmentId: users.departmentId, officeId: users.officeId, roleCode: users.roleCode, status: users.status })
      .from(users)
      .where(and(eq(users.organizationId, params.organizationId), eq(users.status, 'ACTIVE')));

    const targets = orgUsers.filter((u) => {
      if (u.roleCode === 'EXECUTIVE_MD') return true;
      if (params.departmentId && u.departmentId === params.departmentId) return true;
      if (!params.departmentId) return true;
      return false;
    });

    for (const target of targets) {
      await createNotification({
        ...params,
        recipientUserId: target.id,
      });
    }
    return targets.length;
  } catch (error) {
    console.error('[LHSE Notify] Failed to broadcast scoped notifications:', error);
    return 0;
  }
}

export async function markNotificationRead(id: string, userId: string) {
  try {
    const [existing] = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    if (!existing) return { found: false as const, forbidden: false as const, row: null };
    if (existing.recipientUserId !== userId) {
      return { found: true as const, forbidden: true as const, row: null };
    }
    const [updated] = await db
      .update(notifications)
      .set({
        isRead: true,
        readAt: new Date(),
        updatedBy: userId,
        updatedAt: new Date(),
        version: sql`${notifications.version} + 1`,
      })
      .where(eq(notifications.id, id))
      .returning();
    return { found: true as const, forbidden: false as const, row: updated };
  } catch (error) {
    wrapDbError('markNotificationRead', error);
  }
}

export async function markAllNotificationsRead(userId: string) {
  try {
    const updated = await db
      .update(notifications)
      .set({
        isRead: true,
        readAt: new Date(),
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(notifications.recipientUserId, userId), eq(notifications.isRead, false)))
      .returning({ id: notifications.id });
    return updated.length;
  } catch (error) {
    wrapDbError('markAllNotificationsRead', error);
  }
}
