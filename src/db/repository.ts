import crypto from 'crypto';
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  approvalActions,
  auditIntegrityCheckpoints,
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
  securityEvents,
  securityRateLimits,
  users,
  userSessions,
  vaultDocumentAccessLogs,
  vaultDocuments,
  vaultDocumentVersions,
  workflowRequests,
} from './schema.ts';
import { RoleCode } from '../phase0/policyEngine.ts';
import { AssignmentChangeType } from '../phase1/domainLogic.ts';
import { computeNextEmployeeCode } from '../phase1/employeeCodeGenerator.ts';
import { validateEmployeePhotoDataUrl } from '../phase1/employeePhoto.ts';
import {
  buildOtpAuthUri,
  computeAuditChainHash,
  computeDocumentSha256,
  evaluateMfaEnrollmentGuard,
  evaluateMfaRateLimitFailure,
  evaluateUserSignInAuthorization,
  generateBase32Secret,
  MfaLifecycleState,
  RECENT_AUTH_MAX_AGE_MS,
  redactSensitiveMetadata,
  SESSION_DEFAULT_TTL_MS,
  verifyAuditHashChain,
  verifyTotpCode,
} from '../phase1/securityPolicy.ts';
import {
  decryptSecretEnvelopeAsync,
  encryptSecretEnvelopeAsync,
  generateRecoveryCode,
  hashRecoveryCode,
  SecurityCheckState,
  signAuditIntegrityCheckpoint,
  signSessionBindingToken,
  verifyAuditIntegrityCheckpoint,
  verifyRecoveryCodeHash,
  verifySessionBindingToken,
} from '../lib/cryptoEnvelope.ts';
import { deleteEncryptedPrivateBlob } from '../lib/vaultStorage.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getConfiguredBootstrapOwnerEmail(): string {
  return (process.env.BOOTSTRAP_OWNER_EMAIL || '').trim().toLowerCase();
}

export function sanitizeUserRecord<
  T extends {
    mfaSecret?: string | null;
    mfaSecretEncrypted?: string | null;
    mfaPendingSecretEncrypted?: string | null;
    mfaRecoveryCodeHash?: string | null;
  },
>(
  user: T,
): Omit<T, 'mfaSecret' | 'mfaSecretEncrypted' | 'mfaPendingSecretEncrypted' | 'mfaRecoveryCodeHash'> {
  const {
    mfaSecret: _s1,
    mfaSecretEncrypted: _s2,
    mfaPendingSecretEncrypted: _s3,
    mfaRecoveryCodeHash: _s4,
    ...safe
  } = user;
  return safe;
}

export function sanitizeVaultDocumentRecord<T extends { storageObjectKey?: string | null }>(
  doc: T,
): Omit<T, 'storageObjectKey'> & { hasBinaryFile: boolean } {
  const { storageObjectKey, ...safe } = doc;
  return {
    ...safe,
    hasBinaryFile: Boolean(storageObjectKey),
  };
}

export async function writeSecurityEvent(params: {
  organizationId: string;
  officeId?: string | null;
  departmentId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string;
  eventType: string;
  severity?: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  correlationId?: string;
  ipAddress?: string;
  detailsJson?: Record<string, unknown>;
}) {
  try {
    const [row] = await db
      .insert(securityEvents)
      .values({
        organizationId: params.organizationId,
        officeId: params.officeId ?? null,
        departmentId: params.departmentId ?? null,
        actorUserId: params.actorUserId ?? null,
        actorEmail: params.actorEmail ?? '',
        eventType: params.eventType,
        severity: params.severity ?? 'INFO',
        correlationId: params.correlationId ?? '',
        ipAddress: (params.ipAddress ?? '').slice(0, 64),
        detailsJson: redactSensitiveMetadata(params.detailsJson),
        createdBy: params.actorUserId ?? null,
        updatedBy: params.actorUserId ?? null,
        status: 'RECORDED',
      })
      .returning();
    return row;
  } catch (error) {
    console.error('[LHSE SecurityEvent] Failed to record security event:', params.eventType, error);
    return null;
  }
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
 * Strict Authorized Sign-In Resolution (V2.2):
 * - ZERO hardcoded personal emails in source code (bootstrap email comes strictly from BOOTSTRAP_OWNER_EMAIL env)
 * - NO First-User Auto-Promotion
 * - NO Automatic Unauthorized User Registration
 */
export async function resolveAuthorizedUser(
  uid: string,
  email: string,
  displayName: string,
  authFlags: { emailVerified: boolean; correlationId?: string; ipAddress?: string },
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
      configuredOwnerEmail: getConfiguredBootstrapOwnerEmail(),
    });

    if (!decision.allowed) {
      await Promise.all([
        writeAuditLog({
          organizationId: org.id,
          actorEmail: normalizedEmail,
          actorRole: 'UNAUTHENTICATED',
          module: 'AUTH',
          action: 'UNAUTHORIZED_SIGNIN_BLOCKED',
          entityType: 'users',
          entityId: uid,
          summaryLo: `ບລັອກການເຂົ້າສູ່ລະບົບຂອງບັນຊີທີ່ບໍ່ໄດ້ຮັບອະນຸຍາດ ${normalizedEmail} (${decision.code})`,
          summaryEn: `Blocked unauthorized sign-in attempt for ${normalizedEmail} (${decision.code})`,
          metadataJson: { reasonCode: decision.code, correlationId: authFlags.correlationId },
        }).catch(() => undefined),
        writeSecurityEvent({
          organizationId: org.id,
          actorEmail: normalizedEmail,
          eventType: 'UNAUTHORIZED_SIGNIN_BLOCKED',
          severity: 'WARNING',
          correlationId: authFlags.correlationId,
          ipAddress: authFlags.ipAddress,
          detailsJson: { reasonCode: decision.code },
        }),
      ]);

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
        metadataJson: { correlationId: authFlags.correlationId },
      });
      return bound;
    }

    // BOOTSTRAP_CONFIGURED_OWNER only (explicit BOOTSTRAP_OWNER_EMAIL env, never arbitrary first user)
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
        mfaState: 'NOT_ENROLLED',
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
      summaryLo: `ເປີດໃຊ້ງານບັນຊີເຈົ້າຂອງລະບົບຈາກ environment configuration ${createdOwner.email}`,
      summaryEn: `Bootstrapped environment-configured organization executive ${createdOwner.email}`,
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

// --- V2.2 Persistent PostgreSQL Session Management (Multi-Instance & Restart Durable) ---

function deriveDeviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes('edg/')) return 'Microsoft Edge';
  if (ua.includes('chrome/')) return 'Google Chrome';
  if (ua.includes('firefox/')) return 'Mozilla Firefox';
  if (ua.includes('safari/') && !ua.includes('chrome/')) return 'Apple Safari';
  if (ua.includes('curl/')) return 'API Client (cURL)';
  return 'Web Browser';
}

export async function resolveOrCreatePersistentSession(params: {
  user: { id: string; organizationId: string; officeId: string | null; departmentId: string | null };
  firebaseUid: string;
  tokenAuthTime: number;
  sessionBindingToken?: string;
  legacyRequestedSessionId?: string;
  ipAddress: string;
  userAgent: string;
}) {
  try {
    const now = new Date();

    // 1. V3.0 Hardened HMAC-Signed Session Binding Token: NEVER trust an arbitrary forged client UUID!
    if (params.sessionBindingToken && params.sessionBindingToken.trim().length > 0) {
      const verified = verifySessionBindingToken(params.sessionBindingToken, params.user.id);
      if (!verified.valid || !verified.sessionId || !verified.tokenHash || !UUID_REGEX.test(verified.sessionId)) {
        const err = new Error('Invalid or forged session binding token. Please sign in again.');
        (err as Error & { code?: string }).code = 'INVALID_SESSION_BINDING';
        throw err;
      }

      const [bound] = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.id, verified.sessionId))
        .limit(1);

      if (!bound || bound.userId !== params.user.id) {
        const err = new Error('Bound session does not match authenticated account.');
        (err as Error & { code?: string }).code = 'INVALID_SESSION_BINDING';
        throw err;
      }

      if (bound.bindingTokenHash && bound.bindingTokenHash !== verified.tokenHash) {
        const err = new Error('Session binding credential mismatch.');
        (err as Error & { code?: string }).code = 'INVALID_SESSION_BINDING';
        throw err;
      }

      if (bound.status === 'ACTIVE' && bound.revokedAt === null && bound.expiresAt > now) {
        if (now.getTime() - bound.lastActivityAt.getTime() > 60_000) {
          await db
            .update(userSessions)
            .set({ lastActivityAt: now, updatedAt: now })
            .where(eq(userSessions.id, bound.id));
        }
      }
      return { session: bound, issuedBindingToken: params.sessionBindingToken.trim() };
    }

    // Reject unauthenticated arbitrary client UUID header attempts (prevents session ID spoofing)
    if (params.legacyRequestedSessionId && params.legacyRequestedSessionId.trim().length > 0) {
      const err = new Error('Unsigned session identifier header is rejected. Server-signed session binding token required.');
      (err as Error & { code?: string }).code = 'INVALID_SESSION_BINDING';
      throw err;
    }

    // 2. First authenticated request for a browser/device login: check if an existing session matches
    //    this exact login event (userId + firebaseUid + tokenAuthTime + userAgent).
    //    Different devices/browsers create distinct concurrent sessions cleanly!
    const normalizedUa = params.userAgent.slice(0, 240);
    const [latestForAuth] = await db
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, params.user.id),
          eq(userSessions.firebaseUid, params.firebaseUid),
          eq(userSessions.tokenAuthTime, params.tokenAuthTime),
          eq(userSessions.userAgent, normalizedUa),
        ),
      )
      .orderBy(desc(userSessions.createdAt))
      .limit(1);

    if (latestForAuth) {
      // If revoked (logout/rotation), return it so replay is rejected by evaluateSessionValidity
      if (latestForAuth.status !== 'ACTIVE' || latestForAuth.revokedAt !== null) {
        return { session: latestForAuth, issuedBindingToken: null };
      }

      // Issue or refresh server-signed binding token for this active login session
      const loginEventId = latestForAuth.loginEventId || crypto.randomBytes(12).toString('hex');
      const signed = signSessionBindingToken(latestForAuth.id, params.user.id, loginEventId);
      if (!latestForAuth.bindingTokenHash || now.getTime() - latestForAuth.lastActivityAt.getTime() > 60_000) {
        await db
          .update(userSessions)
          .set({
            loginEventId,
            bindingTokenHash: signed.tokenHash,
            lastActivityAt: now,
            updatedAt: now,
          })
          .where(eq(userSessions.id, latestForAuth.id));
      }
      return {
        session: { ...latestForAuth, loginEventId, bindingTokenHash: signed.tokenHash },
        issuedBindingToken: signed.token,
      };
    }

    // 3. Create a fresh persistent PostgreSQL session with server-generated UUID, loginEventId, and HMAC binding token
    const sessionId = crypto.randomUUID();
    const loginEventId = crypto.randomBytes(12).toString('hex');
    const signed = signSessionBindingToken(sessionId, params.user.id, loginEventId);
    const expiresAt = new Date(now.getTime() + SESSION_DEFAULT_TTL_MS);

    const [created] = await db
      .insert(userSessions)
      .values({
        id: sessionId,
        organizationId: params.user.organizationId,
        officeId: params.user.officeId,
        departmentId: params.user.departmentId,
        userId: params.user.id,
        firebaseUid: params.firebaseUid,
        tokenAuthTime: params.tokenAuthTime,
        loginEventId,
        bindingTokenHash: signed.tokenHash,
        deviceLabel: deriveDeviceLabel(params.userAgent),
        ipAddress: params.ipAddress.slice(0, 64),
        userAgent: normalizedUa,
        expiresAt,
        lastActivityAt: now,
        mfaVerifiedAt: null,
        mfaMethod: 'NONE',
        stepUpVerifiedAt: null,
        revokedAt: null,
        revocationReason: null,
        createdBy: params.user.id,
        updatedBy: params.user.id,
        status: 'ACTIVE',
      })
      .returning();

    return { session: created, issuedBindingToken: signed.token };
  } catch (error) {
    if (error instanceof Error && (error as Error & { code?: string }).code === 'INVALID_SESSION_BINDING') {
      throw error;
    }
    wrapDbError('resolveOrCreatePersistentSession', error);
  }
}

export async function getSessionById(sessionId: string) {
  try {
    if (!UUID_REGEX.test(sessionId)) return null;
    const [row] = await db.select().from(userSessions).where(eq(userSessions.id, sessionId)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError('getSessionById', error);
  }
}

export async function listUserSessions(userId: string) {
  try {
    return await db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, userId))
      .orderBy(desc(userSessions.createdAt))
      .limit(25);
  } catch (error) {
    wrapDbError('listUserSessions', error);
  }
}

export async function revokeSessionById(
  sessionId: string,
  actor: { id: string; email: string; roleCode: string; organizationId: string },
  reason: string,
  correlationId?: string,
) {
  try {
    const now = new Date();
    const [revoked] = await db
      .update(userSessions)
      .set({
        status: 'REVOKED',
        revokedAt: now,
        revocationReason: reason.slice(0, 80),
        mfaVerifiedAt: null,
        stepUpVerifiedAt: null,
        updatedBy: actor.id,
        updatedAt: now,
        version: sql`${userSessions.version} + 1`,
      })
      .where(eq(userSessions.id, sessionId))
      .returning();

    if (!revoked) return null;

    await writeAuditLog({
      organizationId: revoked.organizationId,
      officeId: revoked.officeId,
      departmentId: revoked.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'AUTH',
      action: 'SESSION_REVOKED',
      entityType: 'user_sessions',
      entityId: revoked.id,
      summaryLo: `ຖອນສິດ Session ${revoked.id.slice(0, 8)} (${reason})`,
      summaryEn: `Revoked session ${revoked.id.slice(0, 8)} (${reason})`,
      metadataJson: { reason, targetUserId: revoked.userId, correlationId },
    });

    return revoked;
  } catch (error) {
    wrapDbError('revokeSessionById', error);
  }
}

export async function revokeAllUserSessions(
  targetUserId: string,
  actor: { id: string; email: string; roleCode: string; organizationId: string },
  reason: string,
  correlationId?: string,
) {
  try {
    const now = new Date();
    const revokedRows = await db.transaction(async (tx) => {
      const rows = await tx
        .update(userSessions)
        .set({
          status: 'REVOKED',
          revokedAt: now,
          revocationReason: reason.slice(0, 80),
          mfaVerifiedAt: null,
          stepUpVerifiedAt: null,
          updatedBy: actor.id,
          updatedAt: now,
          version: sql`${userSessions.version} + 1`,
        })
        .where(and(eq(userSessions.userId, targetUserId), eq(userSessions.status, 'ACTIVE')))
        .returning({ id: userSessions.id });

      await tx
        .update(users)
        .set({
          sessionsRevokedBefore: now,
          mfaVerified: false,
          mfaVerifiedAt: null,
          updatedBy: actor.id,
          updatedAt: now,
          version: sql`${users.version} + 1`,
        })
        .where(eq(users.id, targetUserId));

      return rows;
    });

    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AUTH',
        action: 'SESSIONS_REVOKED_ALL',
        entityType: 'users',
        entityId: targetUserId,
        summaryLo: `ຖອນສິດທຸກ Session ຂອງບັນຊີ (${revokedRows.length} sessions, ${reason})`,
        summaryEn: `Revoked all sessions for user (${revokedRows.length} active sessions invalidated, reason: ${reason})`,
        metadataJson: { revokedCount: revokedRows.length, reason, correlationId },
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'SESSIONS_REVOKED_ALL',
        severity: 'WARNING',
        correlationId,
        detailsJson: { targetUserId, revokedCount: revokedRows.length, reason },
      }),
    ]);

    return { revokedCount: revokedRows.length, revokedBefore: now.toISOString() };
  } catch (error) {
    wrapDbError('revokeAllUserSessions', error);
  }
}

export async function rotatePersistentSession(
  currentSessionId: string,
  actor: { id: string; uid: string; email: string; roleCode: string; organizationId: string; officeId: string | null; departmentId: string | null },
  tokenAuthTime: number,
  ipAddress: string,
  userAgent: string,
  correlationId?: string,
) {
  try {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_DEFAULT_TTL_MS);
    const newSessionId = crypto.randomUUID();
    const loginEventId = crypto.randomBytes(12).toString('hex');
    const signed = signSessionBindingToken(newSessionId, actor.id, loginEventId);

    const newSession = await db.transaction(async (tx) => {
      const [oldSession] = await tx
        .select()
        .from(userSessions)
        .where(and(eq(userSessions.id, currentSessionId), eq(userSessions.userId, actor.id)))
        .limit(1);

      if (oldSession && oldSession.status === 'ACTIVE') {
        await tx
          .update(userSessions)
          .set({
            status: 'REVOKED',
            revokedAt: now,
            revocationReason: 'SESSION_ROTATED',
            updatedBy: actor.id,
            updatedAt: now,
            version: sql`${userSessions.version} + 1`,
          })
          .where(eq(userSessions.id, oldSession.id));
      }

      const [inserted] = await tx
        .insert(userSessions)
        .values({
          id: newSessionId,
          organizationId: actor.organizationId,
          officeId: actor.officeId,
          departmentId: actor.departmentId,
          userId: actor.id,
          firebaseUid: actor.uid,
          tokenAuthTime,
          loginEventId,
          bindingTokenHash: signed.tokenHash,
          deviceLabel: deriveDeviceLabel(userAgent),
          ipAddress: ipAddress.slice(0, 64),
          userAgent: userAgent.slice(0, 240),
          expiresAt,
          lastActivityAt: now,
          mfaVerifiedAt: oldSession?.mfaVerifiedAt ?? null,
          mfaMethod: oldSession?.mfaMethod ?? 'NONE',
          stepUpVerifiedAt: oldSession?.stepUpVerifiedAt ?? null,
          revokedAt: null,
          revocationReason: null,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        })
        .returning();

      return inserted;
    });

    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'AUTH',
      action: 'SESSION_ROTATED',
      entityType: 'user_sessions',
      entityId: newSession.id,
      summaryLo: `ໝູນວຽນ Session ID ໃໝ່ເພື່ອຄວາມປອດໄພ (${newSession.id.slice(0, 8)})`,
      summaryEn: `Rotated persistent session to ${newSession.id.slice(0, 8)}`,
      metadataJson: { previousSessionId: currentSessionId, correlationId },
    });

    return { session: newSession, issuedBindingToken: signed.token };
  } catch (error) {
    wrapDbError('rotatePersistentSession', error);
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

async function decryptUserSecretSafeAsync(
  encryptedEnvelope: string | null | undefined,
  legacyPlaintext: string | null | undefined,
  userId: string,
): Promise<{ secret: string | null; isLegacyPlaintext: boolean }> {
  if (encryptedEnvelope) {
    return {
      secret: await decryptSecretEnvelopeAsync(encryptedEnvelope, `mfa:${userId}`, { domain: 'mfa' }),
      isLegacyPlaintext: false,
    };
  }
  if (legacyPlaintext) {
    return { secret: legacyPlaintext, isLegacyPlaintext: true };
  }
  return { secret: null, isLegacyPlaintext: false };
}

/**
 * V3.1 Secure MFA Enrollment & Rotation (Cloud KMS-aware AES-256-GCM envelope):
 * - Requires recent authentication (`auth_time` <= 15 min)
 * - If already ENROLLED, requires active session step-up MFA OR valid current TOTP code
 * - Encrypts the new secret into `mfa_pending_secret_encrypted` using KMS-aware AES-256-GCM envelope encryption
 * - NEVER overwrites an active `mfa_secret_encrypted` before verification succeeds
 */
export async function beginUserMfaSetup(
  actor: {
    id: string;
    email: string;
    roleCode: string;
    organizationId: string;
    officeId: string | null;
    departmentId: string | null;
    stepUpVerified?: boolean;
  },
  options: {
    tokenAuthTimeSec: number | undefined;
    currentTotpCode?: string;
    correlationId?: string;
    ipAddress?: string;
  },
) {
  try {
    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row) {
      const err = new Error('User account not found.');
      (err as Error & { code?: string }).code = 'USER_NOT_FOUND';
      throw err;
    }

    const currentMfaState: MfaLifecycleState =
      (row.mfaState as MfaLifecycleState) || (row.mfaEnabled ? 'ENROLLED' : 'NOT_ENROLLED');

    let currentTotpVerified = false;
    if (currentMfaState === 'ENROLLED' && options.currentTotpCode) {
      const active = await decryptUserSecretSafeAsync(row.mfaSecretEncrypted, row.mfaSecret, actor.id);
      if (active.secret) {
        const check = verifyTotpCode(active.secret, options.currentTotpCode);
        currentTotpVerified = check.valid;
      }
    }

    const guard = evaluateMfaEnrollmentGuard({
      currentMfaState,
      tokenAuthTimeSec: options.tokenAuthTimeSec,
      sessionStepUpVerified: Boolean(actor.stepUpVerified),
      currentTotpCodeVerified: currentTotpVerified,
    });
    if (!guard.allowed) {
      await writeSecurityEvent({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'MFA_SETUP_GUARD_BLOCKED',
        severity: 'WARNING',
        correlationId: options.correlationId,
        ipAddress: options.ipAddress,
        detailsJson: { code: guard.code, currentMfaState },
      });
      const err = new Error(guard.reason);
      (err as Error & { code?: string }).code = guard.code;
      throw err;
    }

    const secret = generateBase32Secret(20);
    const otpauthUri = buildOtpAuthUri(actor.email, secret, 'LHSE Smart E-Office');
    const encryptedPending = await encryptSecretEnvelopeAsync(secret, `mfa:${actor.id}`, { domain: 'mfa' });
    const recoveryCode = generateRecoveryCode();
    const recoveryCodeHash = hashRecoveryCode(recoveryCode);
    const nextState: MfaLifecycleState = currentMfaState === 'ENROLLED' ? 'ENROLLED' : 'PENDING_ENROLLMENT';

    await db
      .update(users)
      .set({
        mfaState: nextState,
        mfaPendingSecretEncrypted: encryptedPending,
        // Keep active mfaSecretEncrypted untouched until verification completes; store recovery hash
        mfaRecoveryCodeHash: recoveryCodeHash,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(users.id, actor.id));

    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AUTH',
        action: currentMfaState === 'ENROLLED' ? 'MFA_ROTATION_INITIATED' : 'MFA_SETUP_INITIATED',
        entityType: 'users',
        entityId: actor.id,
        summaryLo: `ເລີ່ມຕັ້ງຄ່າ MFA TOTP (AES-256-GCM Encrypted Pending Secret) ສຳລັບ ${actor.email}`,
        summaryEn: `Initiated encrypted RFC 6238 TOTP MFA enrollment for ${actor.email} (${nextState})`,
        metadataJson: { previousState: currentMfaState, nextState, correlationId: options.correlationId },
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'MFA_SETUP_INITIATED',
        severity: 'INFO',
        correlationId: options.correlationId,
        ipAddress: options.ipAddress,
        detailsJson: { previousState: currentMfaState, nextState },
      }),
    ]);

    return {
      secret,
      otpauthUri,
      issuer: 'LHSE Smart E-Office',
      accountEmail: actor.email,
      mfaState: nextState,
      recoveryCode,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'USER_NOT_FOUND',
        'MFA_DISABLED_BY_ADMIN',
        'AUTH_REAUTH_REQUIRED',
        'MFA_CURRENT_VERIFICATION_REQUIRED',
        'ENCRYPTION_KEY_UNAVAILABLE',
        'ENCRYPTION_KEY_INVALID',
      ].includes((error as Error & { code?: string }).code ?? '')
    ) {
      throw error;
    }
    wrapDbError('beginUserMfaSetup', error);
  }
}

async function checkPersistentMfaCooldown(bucketKeys: string[]): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const nowMs = Date.now();
  const rows = await db
    .select()
    .from(securityRateLimits)
    .where(inArray(securityRateLimits.bucketKey, bucketKeys));
  let maxRetry = 0;
  for (const r of rows) {
    if (r.cooldownUntil && r.cooldownUntil.getTime() > nowMs) {
      maxRetry = Math.max(maxRetry, Math.ceil((r.cooldownUntil.getTime() - nowMs) / 1000));
    }
  }
  return { blocked: maxRetry > 0, retryAfterSeconds: maxRetry };
}

async function recordPersistentMfaFailure(params: {
  organizationId: string;
  bucketKey: string;
  scopeType: 'MFA_ACCOUNT' | 'MFA_IP';
  actorUserId: string;
}) {
  const now = new Date();
  const nowMs = now.getTime();
  const [existing] = await db
    .select()
    .from(securityRateLimits)
    .where(eq(securityRateLimits.bucketKey, params.bucketKey))
    .limit(1);

  const decision = evaluateMfaRateLimitFailure({
    previousFailedCount: existing?.failedCount ?? 0,
    previousWindowStartedAtMs: existing?.windowStartedAt ? existing.windowStartedAt.getTime() : nowMs,
    previousCooldownUntilMs: existing?.cooldownUntil ? existing.cooldownUntil.getTime() : null,
    previousEscalationLevel: existing?.escalationLevel ?? 0,
    nowMs,
  });

  if (existing) {
    await db
      .update(securityRateLimits)
      .set({
        failedCount: decision.nextFailedCount,
        windowStartedAt: new Date(decision.nextWindowStartedAtMs),
        cooldownUntil: decision.nextCooldownUntilMs ? new Date(decision.nextCooldownUntilMs) : null,
        escalationLevel: decision.nextEscalationLevel,
        updatedBy: params.actorUserId,
        updatedAt: now,
        version: sql`${securityRateLimits.version} + 1`,
      })
      .where(eq(securityRateLimits.id, existing.id));
  } else {
    await db.insert(securityRateLimits).values({
      organizationId: params.organizationId,
      bucketKey: params.bucketKey,
      scopeType: params.scopeType,
      failedCount: decision.nextFailedCount,
      windowStartedAt: new Date(decision.nextWindowStartedAtMs),
      cooldownUntil: decision.nextCooldownUntilMs ? new Date(decision.nextCooldownUntilMs) : null,
      escalationLevel: decision.nextEscalationLevel,
      createdBy: params.actorUserId,
      updatedBy: params.actorUserId,
      status: 'ACTIVE',
    });
  }

  return decision;
}

async function resetPersistentMfaRateLimit(bucketKey: string, actorUserId: string) {
  await db
    .update(securityRateLimits)
    .set({
      failedCount: 0,
      cooldownUntil: null,
      escalationLevel: 0,
      windowStartedAt: new Date(),
      updatedBy: actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(securityRateLimits.bucketKey, bucketKey))
    .catch(() => undefined);
}

/**
 * V2.2 Persistent, Encrypted, Session-Bound TOTP Verification:
 * - Persistent PostgreSQL rate limiting per user & IP (5 failures / 5 min -> escalating cooldown)
 * - Decrypts AES-256-GCM envelope ciphertext
 * - Atomic PostgreSQL replay prevention via `users.mfa_last_accepted_step`
 * - Promotes `mfa_pending_secret_encrypted` to `mfa_secret_encrypted` only upon successful verification
 * - Marks ONLY the caller's current `user_sessions` row as MFA & step-up verified
 */
export async function verifyUserMfaTotp(
  actor: {
    id: string;
    email: string;
    roleCode: string;
    organizationId: string;
    officeId: string | null;
    departmentId: string | null;
  },
  params: {
    sessionId: string;
    code: string;
    ipAddress: string;
    correlationId?: string;
  },
) {
  try {
    const userBucket = `mfa:user:${actor.id}`;
    const ipBucket = `mfa:ip:${params.ipAddress || 'unknown'}`;

    const cooldown = await checkPersistentMfaCooldown([userBucket, ipBucket]);
    if (cooldown.blocked) {
      const err = new Error(
        `Too many failed MFA attempts. Temporary cooldown active — retry after ${cooldown.retryAfterSeconds}s.`,
      );
      (err as Error & { code?: string; retryAfterSeconds?: number }).code = 'MFA_RATE_LIMITED';
      (err as Error & { code?: string; retryAfterSeconds?: number }).retryAfterSeconds = cooldown.retryAfterSeconds;
      throw err;
    }

    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row) {
      const err = new Error('User account not found.');
      (err as Error & { code?: string }).code = 'USER_NOT_FOUND';
      throw err;
    }

    if (row.mfaState === 'DISABLED') {
      const err = new Error('MFA is disabled on this account by System Administration.');
      (err as Error & { code?: string }).code = 'MFA_DISABLED_BY_ADMIN';
      throw err;
    }

    const pendingSecret = row.mfaPendingSecretEncrypted
      ? await decryptSecretEnvelopeAsync(row.mfaPendingSecretEncrypted, `mfa:${actor.id}`, { domain: 'mfa' })
      : null;
    const activeDecrypted = await decryptUserSecretSafeAsync(row.mfaSecretEncrypted, row.mfaSecret, actor.id);

    if (!pendingSecret && !activeDecrypted.secret) {
      const err = new Error('MFA setup has not been initiated for this account. Run MFA setup first.');
      (err as Error & { code?: string }).code = 'MFA_NOT_ENROLLED';
      throw err;
    }

    let matchedStep: number | undefined;
    let promotedPending = false;
    let migratedLegacy = false;

    if (pendingSecret) {
      const pendingCheck = verifyTotpCode(pendingSecret, params.code);
      if (pendingCheck.valid && pendingCheck.matchedStep !== undefined) {
        matchedStep = pendingCheck.matchedStep;
        promotedPending = true;
      }
    }

    if (matchedStep === undefined && activeDecrypted.secret) {
      const activeCheck = verifyTotpCode(activeDecrypted.secret, params.code);
      if (activeCheck.valid && activeCheck.matchedStep !== undefined) {
        matchedStep = activeCheck.matchedStep;
        migratedLegacy = activeDecrypted.isLegacyPlaintext;
      }
    }

    if (matchedStep === undefined) {
      const [userRl, ipRl] = await Promise.all([
        recordPersistentMfaFailure({
          organizationId: actor.organizationId,
          bucketKey: userBucket,
          scopeType: 'MFA_ACCOUNT',
          actorUserId: actor.id,
        }),
        recordPersistentMfaFailure({
          organizationId: actor.organizationId,
          bucketKey: ipBucket,
          scopeType: 'MFA_IP',
          actorUserId: actor.id,
        }),
      ]);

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
        metadataJson: {
          correlationId: params.correlationId,
          failedCount: userRl.nextFailedCount,
          blocked: userRl.blocked || ipRl.blocked,
        },
      }).catch(() => undefined);

      if (userRl.shouldEmitSecurityEvent || ipRl.shouldEmitSecurityEvent) {
        await writeSecurityEvent({
          organizationId: actor.organizationId,
          officeId: actor.officeId,
          departmentId: actor.departmentId,
          actorUserId: actor.id,
          actorEmail: actor.email,
          eventType: userRl.blocked || ipRl.blocked ? 'MFA_BRUTE_FORCE_COOLDOWN' : 'MFA_REPEATED_FAILURES',
          severity: userRl.blocked || ipRl.blocked ? 'HIGH' : 'WARNING',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          detailsJson: {
            escalationLevel: Math.max(userRl.nextEscalationLevel, ipRl.nextEscalationLevel),
            retryAfterSeconds: Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds),
          },
        });
      }

      if (userRl.shouldNotifyAdmins || ipRl.shouldNotifyAdmins) {
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.organizationId, actor.organizationId),
              eq(users.status, 'ACTIVE'),
              inArray(users.roleCode, ['EXECUTIVE_MD', 'SUPER_ADMIN']),
            ),
          );
        for (const admin of admins) {
          await createNotification({
            organizationId: actor.organizationId,
            recipientUserId: admin.id,
            category: 'SECURITY',
            severity: 'URGENT',
            titleLo: `ແຈ້ງເຕືອນຄວາມປອດໄພ: ພະຍາຍາມ MFA ຜິດພາດຫຼາຍຄັ້ງ (${actor.email})`,
            titleEn: `Security Alert: Repeated MFA Failures (${actor.email})`,
            messageLo: `ບັນຊີ ${actor.email} ຖືກລັອກຊົ່ວຄາວ ${Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds)} ວິນາທີ ຫຼັງຈາກປ້ອນລະຫັດ MFA ຜິດ 5 ຄັ້ງ.`,
            messageEn: `Account ${actor.email} triggered temporary MFA cooldown (${Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds)}s) after 5 failed attempts.`,
            targetRoute: 'security-verification',
            entityType: 'users',
            entityId: actor.id,
            actorUserId: actor.id,
          }).catch(() => undefined);
        }
      }

      if (userRl.blocked || ipRl.blocked) {
        const retrySec = Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds);
        const err = new Error(`Too many failed MFA attempts. Temporary cooldown active (${retrySec}s).`);
        (err as Error & { code?: string; retryAfterSeconds?: number }).code = 'MFA_RATE_LIMITED';
        (err as Error & { code?: string; retryAfterSeconds?: number }).retryAfterSeconds = retrySec;
        throw err;
      }

      const err = new Error('Invalid or expired 6-digit authenticator code.');
      (err as Error & { code?: string }).code = 'INVALID_MFA_CODE';
      throw err;
    }

    // Atomic PostgreSQL replay check & secret promotion in a single transaction
    const verifiedAt = new Date();
    const migratedEncryptedSecret =
      !promotedPending && migratedLegacy && activeDecrypted.secret
        ? await encryptSecretEnvelopeAsync(activeDecrypted.secret, `mfa:${actor.id}`, { domain: 'mfa' })
        : null;

    const atomicResult = await db.transaction(async (tx) => {
      const nextEncryptedSecret = promotedPending
        ? row.mfaPendingSecretEncrypted
        : migratedEncryptedSecret ?? row.mfaSecretEncrypted;

      const [updatedUser] = await tx
        .update(users)
        .set({
          mfaState: 'ENROLLED',
          mfaEnabled: true,
          mfaSecret: null, // Always scrub legacy plaintext column once verified in V2.2
          mfaSecretEncrypted: nextEncryptedSecret,
          ...(promotedPending ? { mfaPendingSecretEncrypted: null } : {}),
          mfaLastAcceptedStep: matchedStep,
          mfaVerified: true,
          mfaVerifiedAt: verifiedAt,
          updatedBy: actor.id,
          updatedAt: verifiedAt,
          version: sql`${users.version} + 1`,
        })
        .where(
          and(
            eq(users.id, actor.id),
            or(sql`${users.mfaLastAcceptedStep} IS NULL`, sql`${users.mfaLastAcceptedStep} < ${matchedStep}`),
          ),
        )
        .returning();

      if (!updatedUser) {
        return null; // Concurrent or duplicate TOTP step replay detected atomically by PostgreSQL
      }

      const [updatedSession] = await tx
        .update(userSessions)
        .set({
          mfaVerifiedAt: verifiedAt,
          mfaMethod: 'TOTP',
          stepUpVerifiedAt: verifiedAt,
          lastActivityAt: verifiedAt,
          updatedBy: actor.id,
          updatedAt: verifiedAt,
          version: sql`${userSessions.version} + 1`,
        })
        .where(
          and(
            eq(userSessions.id, params.sessionId),
            eq(userSessions.userId, actor.id),
            eq(userSessions.status, 'ACTIVE'),
          ),
        )
        .returning();

      return { updatedUser, updatedSession };
    });

    if (!atomicResult) {
      await writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'MFA_REPLAY_BLOCKED',
        severity: 'HIGH',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        detailsJson: { matchedStep },
      });
      const err = new Error('This 6-digit code was already used. Wait for the next 30-second code.');
      (err as Error & { code?: string }).code = 'MFA_CODE_REPLAYED';
      throw err;
    }

    await resetPersistentMfaRateLimit(userBucket, actor.id);

    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'AUTH',
      action: promotedPending ? 'MFA_ENROLLED_AND_VERIFIED' : 'MFA_VERIFIED',
      entityType: 'user_sessions',
      entityId: params.sessionId,
      summaryLo: `ຢືນຢັນ MFA TOTP ຜູກກັບ Session ${params.sessionId.slice(0, 8)} ສຳເລັດ`,
      summaryEn: `Verified session-bound RFC 6238 TOTP MFA on session ${params.sessionId.slice(0, 8)}`,
      metadataJson: { promotedPending, sessionId: params.sessionId, correlationId: params.correlationId },
    });

    await createNotification({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      recipientUserId: actor.id,
      category: 'SECURITY',
      severity: 'INFO',
      titleLo: 'ຢືນຢັນ MFA 2FA ສຳເລັດ',
      titleEn: 'Session-Bound MFA Verified',
      messageLo: `Session ${params.sessionId.slice(0, 8)} ໄດ້ຮັບການຢືນຢັນ MFA TOTP ແລະ Step-Up 15 ນາທີແລ້ວ.`,
      messageEn: `Session ${params.sessionId.slice(0, 8)} is now MFA-verified with 15-minute step-up clearance.`,
      targetRoute: 'security-verification',
      entityType: 'user_sessions',
      entityId: params.sessionId,
      actorUserId: actor.id,
    }).catch(() => undefined);

    return {
      user: sanitizeUserRecord(atomicResult.updatedUser),
      session: atomicResult.updatedSession,
      verifiedAt: verifiedAt.toISOString(),
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'USER_NOT_FOUND',
        'MFA_DISABLED_BY_ADMIN',
        'MFA_NOT_ENROLLED',
        'INVALID_MFA_CODE',
        'MFA_CODE_REPLAYED',
        'MFA_RATE_LIMITED',
        'ENCRYPTION_KEY_UNAVAILABLE',
      ].includes((error as Error & { code?: string }).code ?? '')
    ) {
      throw error;
    }
    wrapDbError('verifyUserMfaTotp', error);
  }
}

export async function recoverMfaWithCode(
  actor: { id: string; email: string; roleCode: string; organizationId: string },
  params: { recoveryCode: string; tokenAuthTimeSec: number | undefined; correlationId?: string; ipAddress?: string },
) {
  try {
    if (!params.tokenAuthTimeSec || Date.now() - params.tokenAuthTimeSec * 1000 > RECENT_AUTH_MAX_AGE_MS) {
      const err = new Error('Recent sign-in (within 15 minutes) is required before using an MFA recovery code.');
      (err as Error & { code?: string }).code = 'AUTH_REAUTH_REQUIRED';
      throw err;
    }

    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row || !verifyRecoveryCodeHash(params.recoveryCode, row.mfaRecoveryCodeHash)) {
      await writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'MFA_RECOVERY_FAILED',
        severity: 'HIGH',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
      });
      const err = new Error('Invalid MFA recovery code.');
      (err as Error & { code?: string }).code = 'INVALID_RECOVERY_CODE';
      throw err;
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          mfaState: 'RESET_PENDING',
          mfaEnabled: false,
          mfaVerified: false,
          mfaVerifiedAt: null,
          mfaSecret: null,
          mfaSecretEncrypted: null,
          mfaPendingSecretEncrypted: null,
          mfaRecoveryCodeHash: null,
          sessionsRevokedBefore: now,
          updatedBy: actor.id,
          updatedAt: now,
          version: sql`${users.version} + 1`,
        })
        .where(eq(users.id, actor.id));

      await tx
        .update(userSessions)
        .set({
          status: 'REVOKED',
          revokedAt: now,
          revocationReason: 'MFA_RECOVERY_RESET',
          mfaVerifiedAt: null,
          stepUpVerifiedAt: null,
          updatedBy: actor.id,
          updatedAt: now,
        })
        .where(and(eq(userSessions.userId, actor.id), eq(userSessions.status, 'ACTIVE')));
    });

    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'AUTH',
        action: 'MFA_RECOVERY_RESET',
        entityType: 'users',
        entityId: actor.id,
        summaryLo: `ຣີເຊັດ MFA ດ້ວຍລະຫັດກູ້ຄືນ ແລະ ຖອນສິດທຸກ Session ຂອງ ${actor.email}`,
        summaryEn: `Reset MFA via recovery code and revoked all active sessions for ${actor.email}`,
        metadataJson: { correlationId: params.correlationId },
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'MFA_RECOVERY_RESET',
        severity: 'HIGH',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
      }),
    ]);

    return { reset: true, mfaState: 'RESET_PENDING' as const };
  } catch (error) {
    if (
      error instanceof Error &&
      ['AUTH_REAUTH_REQUIRED', 'INVALID_RECOVERY_CODE'].includes((error as Error & { code?: string }).code ?? '')
    ) {
      throw error;
    }
    wrapDbError('recoverMfaWithCode', error);
  }
}

export async function adminResetUserMfa(
  targetUserId: string,
  actor: { id: string; email: string; roleCode: string; organizationId: string },
  params: { reason: string; correlationId?: string; ipAddress?: string },
) {
  try {
    if (targetUserId === actor.id) {
      const err = new Error('Administrators cannot reset their own MFA via admin reset. Use MFA rotation or recovery.');
      (err as Error & { code?: string }).code = 'DENY_SELF_MFA_RESET';
      throw err;
    }

    const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!target) return null;

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          mfaState: 'RESET_PENDING',
          mfaEnabled: false,
          mfaVerified: false,
          mfaVerifiedAt: null,
          mfaSecret: null,
          mfaSecretEncrypted: null,
          mfaPendingSecretEncrypted: null,
          mfaRecoveryCodeHash: null,
          sessionsRevokedBefore: now,
          updatedBy: actor.id,
          updatedAt: now,
          version: sql`${users.version} + 1`,
        })
        .where(eq(users.id, targetUserId));

      await tx
        .update(userSessions)
        .set({
          status: 'REVOKED',
          revokedAt: now,
          revocationReason: 'ADMIN_MFA_RESET',
          mfaVerifiedAt: null,
          stepUpVerifiedAt: null,
          updatedBy: actor.id,
          updatedAt: now,
        })
        .where(and(eq(userSessions.userId, targetUserId), eq(userSessions.status, 'ACTIVE')));
    });

    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'IAM',
        action: 'ADMIN_MFA_RESET',
        entityType: 'users',
        entityId: targetUserId,
        summaryLo: `ຜູ້ບໍລິຫານຣີເຊັດ MFA ແລະ ຖອນສິດທຸກ Session ຂອງ ${target.email}`,
        summaryEn: `Administrator reset MFA and revoked all sessions for ${target.email}`,
        metadataJson: { reason: params.reason, correlationId: params.correlationId },
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: 'ADMIN_MFA_RESET',
        severity: 'HIGH',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        detailsJson: { targetUserId, targetEmail: target.email, reason: params.reason },
      }),
      createNotification({
        organizationId: actor.organizationId,
        recipientUserId: targetUserId,
        category: 'SECURITY',
        severity: 'URGENT',
        titleLo: 'MFA ຂອງທ່ານຖືກຣີເຊັດໂດຍຜູ້ບໍລິຫານລະບົບ',
        titleEn: 'Your MFA Was Reset by System Administration',
        messageLo: 'ກະລຸນາເຂົ້າສູ່ລະບົບໃໝ່ ແລະ ລົງທະບຽນ MFA Authenticator ຄືນໃໝ່.',
        messageEn: 'All prior sessions were revoked. Please sign in again and re-enroll your MFA authenticator.',
        targetRoute: 'security-verification',
        entityType: 'users',
        entityId: targetUserId,
        actorUserId: actor.id,
      }).catch(() => undefined),
    ]);

    return { reset: true, targetUserId, targetUid: target.uid, mfaState: 'RESET_PENDING' as const };
  } catch (error) {
    if (error instanceof Error && (error as Error & { code?: string }).code === 'DENY_SELF_MFA_RESET') {
      throw error;
    }
    wrapDbError('adminResetUserMfa', error);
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

type DbTxLike = Pick<typeof db, 'execute' | 'select' | 'insert'>;

async function writeAuditLogWithExecutor(
  tx: DbTxLike,
  params: {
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
  },
) {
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
}

export async function writeAuditLog(
  params: {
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
  },
  existingTx?: DbTxLike,
) {
  try {
    if (existingTx) {
      return await writeAuditLogWithExecutor(existingTx, params);
    }
    return await db.transaction(async (tx) => writeAuditLogWithExecutor(tx, params));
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

export async function getNextEmployeeCode(): Promise<string> {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db
      .select({ employeeCode: employees.employeeCode })
      .from(employees)
      .where(eq(employees.organizationId, org.id));
    return computeNextEmployeeCode(rows.map((r) => r.employeeCode));
  } catch (error) {
    wrapDbError('getNextEmployeeCode', error);
  }
}

export async function createEmployee(
  actor: { id: string; email: string; roleCode: string },
  data: {
    employeeCode?: string;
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
    photoDataUrl?: string | null;
  },
) {
  try {
    const photoCheck = validateEmployeePhotoDataUrl(data.photoDataUrl);
    if (!photoCheck.valid) {
      throw Object.assign(new Error(photoCheck.error || 'Invalid employee 3x4 photo'), {
        code: 'INVALID_EMPLOYEE_PHOTO',
        statusCode: 400,
      });
    }

    const org = await getPrimaryOrganization();
    const created = await db.transaction(async (tx) => {
      const requestedCode = (data.employeeCode ?? '').trim().toUpperCase();
      let finalEmployeeCode = requestedCode;

      if (!finalEmployeeCode || finalEmployeeCode === 'AUTO') {
        // Advisory lock serialized per organization prevents duplicate LHSE-### codes under concurrent HR creates.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('lhse_employee_code_seq_' || ${org.id}))`);
        const existingRows = await tx
          .select({ employeeCode: employees.employeeCode })
          .from(employees)
          .where(eq(employees.organizationId, org.id));
        finalEmployeeCode = computeNextEmployeeCode(existingRows.map((r) => r.employeeCode));
      }

      const [emp] = await tx
        .insert(employees)
        .values({
          organizationId: org.id,
          officeId: data.officeId,
          departmentId: data.departmentId,
          employeeCode: finalEmployeeCode,
          fullNameLo: data.fullNameLo,
          fullNameEn: data.fullNameEn,
          email: data.email,
          phone: data.phone,
          positionLo: data.positionLo,
          positionEn: data.positionEn,
          employmentType: data.employmentType,
          reportingManagerId: data.reportingManagerId,
          hireDate: data.hireDate,
          photoDataUrl: photoCheck.normalized,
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

export async function updateEmployeePhoto(
  employeeId: string,
  actor: { id: string; email: string; roleCode: string },
  photoDataUrl: string | null,
) {
  try {
    const photoCheck = validateEmployeePhotoDataUrl(photoDataUrl);
    if (!photoCheck.valid) {
      throw Object.assign(new Error(photoCheck.error || 'Invalid employee 3x4 photo'), {
        code: 'INVALID_EMPLOYEE_PHOTO',
        statusCode: 400,
      });
    }
    const existing = await getEmployeeById(employeeId);
    if (!existing) {
      throw Object.assign(new Error('Employee not found'), { code: 'NOT_FOUND', statusCode: 404 });
    }
    const [updated] = await db
      .update(employees)
      .set({
        photoDataUrl: photoCheck.normalized,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: existing.version + 1,
      })
      .where(eq(employees.id, employeeId))
      .returning();

    await writeAuditLog({
      organizationId: existing.organizationId,
      officeId: existing.officeId,
      departmentId: existing.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'HR',
      action: photoCheck.normalized ? 'EMPLOYEE_PHOTO_UPDATE' : 'EMPLOYEE_PHOTO_REMOVE',
      entityType: 'employees',
      entityId: updated.id,
      summaryLo: `${photoCheck.normalized ? 'ອັບເດດ' : 'ລຶບ'}ຮູບ 3x4 cm ຂອງ ${updated.employeeCode}`,
      summaryEn: `${photoCheck.normalized ? 'Updated' : 'Removed'} 3x4 cm portrait photo for ${updated.employeeCode}`,
    });

    return updated;
  } catch (error) {
    wrapDbError('updateEmployeePhoto', error);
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
  actor: { id: string; email: string; roleCode: string; organizationId?: string },
  data: { roleCode: RoleCode; officeId: string | null; departmentId: string | null; status?: string },
) {
  try {
    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) return null;

    // Prevent administrator lockout: never allow removing or deactivating the last active EXECUTIVE_MD/SUPER_ADMIN
    const isCurrentlyAdmin = existing.roleCode === 'EXECUTIVE_MD' || existing.roleCode === 'SUPER_ADMIN';
    const nextStatus = data.status ?? existing.status;
    const willStillBeActiveAdmin =
      nextStatus === 'ACTIVE' && (data.roleCode === 'EXECUTIVE_MD' || data.roleCode === 'SUPER_ADMIN');

    if (isCurrentlyAdmin && !willStillBeActiveAdmin) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(
          and(
            eq(users.organizationId, existing.organizationId),
            eq(users.status, 'ACTIVE'),
            inArray(users.roleCode, ['EXECUTIVE_MD', 'SUPER_ADMIN']),
          ),
        );
      if ((count ?? 0) <= 1) {
        const err = new Error('Cannot demote or deactivate the last active Executive / Super Admin account.');
        (err as Error & { code?: string }).code = 'LAST_ADMIN_LOCKOUT_PREVENTED';
        throw err;
      }
    }

    const now = new Date();
    const isDeactivating = data.status === 'INACTIVE' && existing.status !== 'INACTIVE';

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(users)
        .set({
          roleCode: data.roleCode,
          officeId: data.officeId,
          departmentId: data.departmentId,
          ...(data.status ? { status: data.status } : {}),
          ...(isDeactivating ? { sessionsRevokedBefore: now, mfaVerified: false, mfaVerifiedAt: null } : {}),
          updatedBy: actor.id,
          updatedAt: now,
          version: sql`${users.version} + 1`,
        })
        .where(eq(users.id, userId))
        .returning();

      if (isDeactivating) {
        await tx
          .update(userSessions)
          .set({
            status: 'REVOKED',
            revokedAt: now,
            revocationReason: 'ACCOUNT_DEACTIVATED',
            mfaVerifiedAt: null,
            stepUpVerifiedAt: null,
            updatedBy: actor.id,
            updatedAt: now,
          })
          .where(and(eq(userSessions.userId, userId), eq(userSessions.status, 'ACTIVE')));
      }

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
      module: 'IAM',
      action: isDeactivating ? 'USER_DEACTIVATED_AND_SESSIONS_REVOKED' : 'USER_ROLE_UPDATE',
      entityType: 'users',
      entityId: updated.id,
      summaryLo: `ປັບປຸງບົດບາດຜູ້ໃຊ້ ${updated.email} ເປັນ ${updated.roleCode} (${updated.status})`,
      summaryEn: `Updated user ${updated.email} role to ${updated.roleCode} (${updated.status})`,
    });

    return sanitizeUserRecord(updated);
  } catch (error) {
    if (error instanceof Error && (error as Error & { code?: string }).code === 'LAST_ADMIN_LOCKOUT_PREVENTED') {
      throw error;
    }
    wrapDbError('updateUserRoleAndScope', error);
  }
}

export interface ListAuditLogsOptions {
  limit?: number;
  module?: string;
  action?: string;
  actorRole?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
}

export async function listAuditLogs(limitOrOptions: number | ListAuditLogsOptions = 200) {
  try {
    const org = await getPrimaryOrganization();
    const opts: ListAuditLogsOptions =
      typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : limitOrOptions;
    const safeLimit = Math.min(Math.max(opts.limit ?? 200, 1), 500);

    const conditions = [eq(auditLogs.organizationId, org.id)];
    if (opts.module && opts.module !== 'ALL') {
      conditions.push(eq(auditLogs.module, opts.module));
    }
    if (opts.action && opts.action !== 'ALL') {
      conditions.push(eq(auditLogs.action, opts.action));
    }
    if (opts.actorRole && opts.actorRole !== 'ALL') {
      conditions.push(eq(auditLogs.actorRole, opts.actorRole));
    }
    if (opts.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(opts.dateFrom)) {
      conditions.push(gte(auditLogs.createdAt, new Date(`${opts.dateFrom}T00:00:00+07:00`)));
    }
    if (opts.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(opts.dateTo)) {
      conditions.push(lte(auditLogs.createdAt, new Date(`${opts.dateTo}T23:59:59.999+07:00`)));
    }
    if (opts.q && opts.q.trim().length > 0) {
      const pattern = `%${opts.q.trim()}%`;
      const searchCond = or(
        ilike(auditLogs.action, pattern),
        ilike(auditLogs.module, pattern),
        ilike(auditLogs.actorEmail, pattern),
        ilike(auditLogs.entityType, pattern),
        ilike(auditLogs.entityId, pattern),
        ilike(auditLogs.summaryLo, pattern),
        ilike(auditLogs.summaryEn, pattern),
      );
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    return await db
      .select()
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit);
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

// --- Phase 2 Module 2: Secure Enterprise Document Vault (V2.2 Real Binary Storage, Versioning & Access Logs) ---

export async function listVaultDocuments() {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db
      .select()
      .from(vaultDocuments)
      .where(eq(vaultDocuments.organizationId, org.id))
      .orderBy(desc(vaultDocuments.createdAt));
    return rows.map((row) => sanitizeVaultDocumentRecord(row));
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
        storageProvider: 'METADATA_ONLY',
        storageObjectKey: null,
        scanStatus: 'EXTERNAL_AV_BLOCKED',
        currentVersionNumber: 1,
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
      summaryLo: `ບັນທຶກທະບຽນເອກະສານ ${created.docCode} (${created.classification}): ${created.titleLo}`,
      summaryEn: `Registered vault document metadata ${created.docCode} (${created.classification}): ${created.titleEn}`,
      metadataJson: { classification: created.classification, sha256Checksum: created.sha256Checksum },
    });

    return sanitizeVaultDocumentRecord(created);
  } catch (error) {
    wrapDbError('createVaultDocument', error);
  }
}

export async function createVaultDocumentWithBinary(
  actor: { id: string; email: string; displayName: string; roleCode: string; organizationId: string },
  data: {
    id: string;
    officeId: string;
    departmentId: string;
    titleLo: string;
    titleEn: string;
    category: 'POLICY' | 'CONTRACT' | 'FINANCE' | 'HR' | 'OPERATIONS' | 'AUDIT';
    classification: 'PUBLIC' | 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';
    fileName: string;
    detectedMimeType: string;
    claimedMimeType: string;
    fileSizeBytes: number;
    sha256Checksum: string;
    storageProvider: string;
    storageObjectKey: string;
    storageGeneration?: string | null;
    scanStatus: string;
    scannerEngine?: string;
    scannedAt?: string;
    scannerEvidenceJson?: Record<string, unknown>;
    scanNotes: string;
    description: string;
    retentionUntil: string | null;
    ipAddress: string;
    correlationId: string;
  },
) {
  try {
    const docCode = `DOC-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
    const docInitialStatus = data.scanStatus === 'CLEAN' ? 'ACTIVE' : 'QUARANTINED';
    const created = await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(vaultDocuments)
        .values({
          id: data.id,
          organizationId: actor.organizationId,
          officeId: data.officeId,
          departmentId: data.departmentId,
          docCode,
          titleLo: data.titleLo,
          titleEn: data.titleEn,
          category: data.category,
          classification: data.classification,
          fileName: data.fileName,
          mimeType: data.detectedMimeType,
          fileSizeBytes: data.fileSizeBytes,
          sha256Checksum: data.sha256Checksum,
          storageProvider: data.storageProvider,
          storageObjectKey: data.storageObjectKey,
          scanStatus: data.scanStatus,
          quarantineReason: data.scanStatus === 'CLEAN' ? null : data.scanNotes,
          currentVersionNumber: 1,
          description: data.description,
          retentionUntil: data.retentionUntil,
          ownerUserId: actor.id,
          ownerName: actor.displayName,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: docInitialStatus,
        })
        .returning();

      await tx.insert(vaultDocumentVersions).values({
        organizationId: actor.organizationId,
        officeId: data.officeId,
        departmentId: data.departmentId,
        documentId: doc.id,
        versionNumber: 1,
        fileName: data.fileName,
        detectedMimeType: data.detectedMimeType,
        claimedMimeType: data.claimedMimeType,
        fileSizeBytes: data.fileSizeBytes,
        sha256Checksum: data.sha256Checksum,
        storageProvider: data.storageProvider,
        storageObjectKey: data.storageObjectKey,
        storageGeneration: data.storageGeneration ?? null,
        scanStatus: data.scanStatus,
        scannerEngine: data.scannerEngine ?? 'NONE_UNPROVISIONED',
        scannedAt: data.scannedAt ? new Date(data.scannedAt) : new Date(),
        scannerEvidenceJson: data.scannerEvidenceJson ?? null,
        scanNotes: data.scanNotes,
        uploadedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'ACTIVE',
      });

      await tx.insert(vaultDocumentAccessLogs).values({
        organizationId: actor.organizationId,
        officeId: data.officeId,
        departmentId: data.departmentId,
        documentId: doc.id,
        versionNumber: 1,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: 'UPLOAD',
        ipAddress: data.ipAddress.slice(0, 64),
        correlationId: data.correlationId.slice(0, 64),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'RECORDED',
      });

      return doc;
    });

    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_BINARY_UPLOAD',
      entityType: 'vault_documents',
      entityId: created.id,
      summaryLo: `ອັບໂຫຼດໄຟລ໌ປອດໄພ ${created.docCode} (${created.fileName}, ${created.classification})`,
      summaryEn: `Uploaded encrypted vault binary ${created.docCode} (${created.fileName}, ${created.classification})`,
      metadataJson: {
        classification: created.classification,
        detectedMimeType: created.mimeType,
        fileSizeBytes: created.fileSizeBytes,
        sha256Checksum: created.sha256Checksum,
        storageProvider: created.storageProvider,
        scanStatus: created.scanStatus,
        correlationId: data.correlationId,
      },
    });

    return sanitizeVaultDocumentRecord(created);
  } catch (error) {
    wrapDbError('createVaultDocumentWithBinary', error);
  }
}

export async function addVaultDocumentVersion(
  documentId: string,
  actor: { id: string; email: string; roleCode: string; organizationId: string },
  data: {
    fileName: string;
    detectedMimeType: string;
    claimedMimeType: string;
    fileSizeBytes: number;
    sha256Checksum: string;
    storageProvider: string;
    storageObjectKey: string;
    storageGeneration?: string | null;
    scanStatus: string;
    scannerEngine?: string;
    scannedAt?: string;
    scannerEvidenceJson?: Record<string, unknown>;
    scanNotes: string;
    ipAddress: string;
    correlationId: string;
  },
) {
  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(vaultDocuments).where(eq(vaultDocuments.id, documentId)).limit(1);
      if (!existing) return null;
      const nextVersionNumber = (existing.currentVersionNumber ?? 1) + 1;

      const [ver] = await tx
        .insert(vaultDocumentVersions)
        .values({
          organizationId: existing.organizationId,
          officeId: existing.officeId,
          departmentId: existing.departmentId,
          documentId: existing.id,
          versionNumber: nextVersionNumber,
          fileName: data.fileName,
          detectedMimeType: data.detectedMimeType,
          claimedMimeType: data.claimedMimeType,
          fileSizeBytes: data.fileSizeBytes,
          sha256Checksum: data.sha256Checksum,
          storageProvider: data.storageProvider,
          storageObjectKey: data.storageObjectKey,
          storageGeneration: data.storageGeneration ?? null,
          scanStatus: data.scanStatus,
          scannerEngine: data.scannerEngine ?? 'NONE_UNPROVISIONED',
          scannedAt: data.scannedAt ? new Date(data.scannedAt) : new Date(),
          scannerEvidenceJson: data.scannerEvidenceJson ?? null,
          scanNotes: data.scanNotes,
          uploadedByUserId: actor.id,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: 'ACTIVE',
        })
        .returning();

      const [updatedDoc] = await tx
        .update(vaultDocuments)
        .set({
          fileName: data.fileName,
          mimeType: data.detectedMimeType,
          fileSizeBytes: data.fileSizeBytes,
          sha256Checksum: data.sha256Checksum,
          storageProvider: data.storageProvider,
          storageObjectKey: data.storageObjectKey,
          scanStatus: data.scanStatus,
          status: data.scanStatus === 'CLEAN' ? 'ACTIVE' : 'QUARANTINED',
          quarantineReason: data.scanStatus === 'CLEAN' ? null : data.scanNotes,
          currentVersionNumber: nextVersionNumber,
          updatedBy: actor.id,
          updatedAt: new Date(),
          version: sql`${vaultDocuments.version} + 1`,
        })
        .where(eq(vaultDocuments.id, existing.id))
        .returning();

      await tx.insert(vaultDocumentAccessLogs).values({
        organizationId: existing.organizationId,
        officeId: existing.officeId,
        departmentId: existing.departmentId,
        documentId: existing.id,
        versionNumber: nextVersionNumber,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: 'UPLOAD',
        ipAddress: data.ipAddress.slice(0, 64),
        correlationId: data.correlationId.slice(0, 64),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: 'RECORDED',
      });

      return { document: sanitizeVaultDocumentRecord(updatedDoc), version: ver };
    });

    if (!result) return null;

    await writeAuditLog({
      organizationId: result.document.organizationId,
      officeId: result.document.officeId,
      departmentId: result.document.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: 'DOCUMENT_VAULT',
      action: 'VAULT_VERSION_UPLOAD',
      entityType: 'vault_document_versions',
      entityId: result.version.id,
      summaryLo: `ອັບໂຫຼດເວີຊັນໃໝ່ v${result.version.versionNumber} ຂອງ ${result.document.docCode}`,
      summaryEn: `Uploaded version v${result.version.versionNumber} for ${result.document.docCode}`,
      metadataJson: {
        versionNumber: result.version.versionNumber,
        sha256Checksum: result.version.sha256Checksum,
        correlationId: data.correlationId,
      },
    });

    return result;
  } catch (error) {
    wrapDbError('addVaultDocumentVersion', error);
  }
}

export async function getVaultDocumentVersion(documentId: string, versionNumber?: number) {
  try {
    if (typeof versionNumber === 'number') {
      const [row] = await db
        .select()
        .from(vaultDocumentVersions)
        .where(
          and(
            eq(vaultDocumentVersions.documentId, documentId),
            eq(vaultDocumentVersions.versionNumber, versionNumber),
          ),
        )
        .limit(1);
      return row ?? null;
    }
    const [latest] = await db
      .select()
      .from(vaultDocumentVersions)
      .where(eq(vaultDocumentVersions.documentId, documentId))
      .orderBy(desc(vaultDocumentVersions.versionNumber))
      .limit(1);
    return latest ?? null;
  } catch (error) {
    wrapDbError('getVaultDocumentVersion', error);
  }
}

export async function listVaultDocumentVersions(documentId: string) {
  try {
    const rows = await db
      .select()
      .from(vaultDocumentVersions)
      .where(eq(vaultDocumentVersions.documentId, documentId))
      .orderBy(desc(vaultDocumentVersions.versionNumber));
    return rows.map(({ storageObjectKey: _key, ...safe }) => safe);
  } catch (error) {
    wrapDbError('listVaultDocumentVersions', error);
  }
}

export async function listVaultDocumentAccessLogs(documentId: string) {
  try {
    return await db
      .select()
      .from(vaultDocumentAccessLogs)
      .where(eq(vaultDocumentAccessLogs.documentId, documentId))
      .orderBy(desc(vaultDocumentAccessLogs.createdAt))
      .limit(100);
  } catch (error) {
    wrapDbError('listVaultDocumentAccessLogs', error);
  }
}

export async function recordVaultAccessLog(params: {
  organizationId: string;
  officeId?: string | null;
  departmentId?: string | null;
  documentId: string;
  versionNumber: number;
  actorUserId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  ipAddress: string;
  correlationId: string;
}) {
  try {
    const [row] = await db
      .insert(vaultDocumentAccessLogs)
      .values({
        organizationId: params.organizationId,
        officeId: params.officeId ?? null,
        departmentId: params.departmentId ?? null,
        documentId: params.documentId,
        versionNumber: params.versionNumber,
        actorUserId: params.actorUserId ?? null,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        action: params.action,
        ipAddress: params.ipAddress.slice(0, 64),
        correlationId: params.correlationId.slice(0, 64),
        createdBy: params.actorUserId ?? null,
        updatedBy: params.actorUserId ?? null,
        status: 'RECORDED',
      })
      .returning();
    return row;
  } catch (error) {
    console.error('[LHSE VaultAccessLog] Failed to log access:', error);
    return null;
  }
}

export async function quarantineOrReleaseVaultDocument(
  id: string,
  actor: { id: string; email: string; roleCode: string },
  params: { quarantine: boolean; reason: string; ipAddress: string; correlationId: string },
) {
  try {
    const [existing] = await db.select().from(vaultDocuments).where(eq(vaultDocuments.id, id)).limit(1);
    if (!existing) return null;

    if (!params.quarantine && existing.scanStatus === 'INFECTED') {
      const err = new Error('Infected documents cannot be released from quarantine.');
      (err as Error & { code?: string }).code = 'VAULT_INFECTED_RELEASE_BLOCKED';
      throw err;
    }

    const latestVer = await getVaultDocumentVersion(id, existing.currentVersionNumber);
    const verifiedClean = latestVer?.scanStatus === 'CLEAN';

    const [updated] = await db
      .update(vaultDocuments)
      .set({
        status: params.quarantine ? 'QUARANTINED' : verifiedClean ? 'ACTIVE' : 'QUARANTINED',
        scanStatus: params.quarantine ? 'QUARANTINED' : verifiedClean ? 'CLEAN' : existing.scanStatus,
        quarantineReason: params.quarantine
          ? params.reason
          : verifiedClean
            ? null
            : 'External AV verification (CLEAN) is still required before download.',
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${vaultDocuments.version} + 1`,
      })
      .where(eq(vaultDocuments.id, id))
      .returning();
    if (!updated) return null;

    await Promise.all([
      recordVaultAccessLog({
        organizationId: updated.organizationId,
        officeId: updated.officeId,
        departmentId: updated.departmentId,
        documentId: updated.id,
        versionNumber: updated.currentVersionNumber,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: params.quarantine ? 'QUARANTINE' : 'RELEASE_QUARANTINE',
        ipAddress: params.ipAddress,
        correlationId: params.correlationId,
      }),
      writeAuditLog({
        organizationId: updated.organizationId,
        officeId: updated.officeId,
        departmentId: updated.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: 'DOCUMENT_VAULT',
        action: params.quarantine ? 'VAULT_DOC_QUARANTINE' : 'VAULT_DOC_RELEASE',
        entityType: 'vault_documents',
        entityId: updated.id,
        summaryLo: params.quarantine
          ? `ກັກກັນເອກະສານ ${updated.docCode}: ${params.reason}`
          : `ປົດການກັກກັນເອກະສານ ${updated.docCode}`,
        summaryEn: params.quarantine
          ? `Quarantined vault document ${updated.docCode}: ${params.reason}`
          : `Released vault document ${updated.docCode} from quarantine`,
        metadataJson: { reason: params.reason, correlationId: params.correlationId },
      }),
    ]);

    return sanitizeVaultDocumentRecord(updated);
  } catch (error) {
    wrapDbError('quarantineOrReleaseVaultDocument', error);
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
  context?: { ipAddress?: string; correlationId?: string },
) {
  try {
    const [existing] = await db.select().from(vaultDocuments).where(eq(vaultDocuments.id, id)).limit(1);
    if (!existing) return null;

    const archivedAtUpdate =
      data.status === 'ARCHIVED' ? { archivedAt: new Date() } : data.status === 'ACTIVE' ? { archivedAt: null } : {};

    const [updated] = await db
      .update(vaultDocuments)
      .set({
        ...data,
        ...archivedAtUpdate,
        updatedBy: actor.id,
        updatedAt: new Date(),
        version: sql`${vaultDocuments.version} + 1`,
      })
      .where(eq(vaultDocuments.id, id))
      .returning();
    if (!updated) return null;

    if (data.classification && data.classification !== existing.classification) {
      await recordVaultAccessLog({
        organizationId: updated.organizationId,
        officeId: updated.officeId,
        departmentId: updated.departmentId,
        documentId: updated.id,
        versionNumber: updated.currentVersionNumber,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: 'CLASSIFICATION_CHANGE',
        ipAddress: context?.ipAddress ?? '',
        correlationId: context?.correlationId ?? '',
      });
    } else if (data.status === 'ARCHIVED' && existing.status !== 'ARCHIVED') {
      await recordVaultAccessLog({
        organizationId: updated.organizationId,
        officeId: updated.officeId,
        departmentId: updated.departmentId,
        documentId: updated.id,
        versionNumber: updated.currentVersionNumber,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: 'ARCHIVE',
        ipAddress: context?.ipAddress ?? '',
        correlationId: context?.correlationId ?? '',
      });
    }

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
      metadataJson: {
        previousClassification: existing.classification,
        nextClassification: updated.classification,
        status: updated.status,
      },
    });

    return sanitizeVaultDocumentRecord(updated);
  } catch (error) {
    wrapDbError('updateVaultDocument', error);
  }
}

export async function deleteVaultDocument(id: string, actor: { id: string; email: string; roleCode: string }) {
  try {
    const versions = await db
      .select({ storageObjectKey: vaultDocumentVersions.storageObjectKey })
      .from(vaultDocumentVersions)
      .where(eq(vaultDocumentVersions.documentId, id));

    const [deleted] = await db.delete(vaultDocuments).where(eq(vaultDocuments.id, id)).returning();
    if (!deleted) return null;

    // Clean up private encrypted blobs on disk
    await deleteEncryptedPrivateBlob(deleted.storageObjectKey);
    for (const v of versions) {
      await deleteEncryptedPrivateBlob(v.storageObjectKey);
    }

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

    return sanitizeVaultDocumentRecord(deleted);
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

// --- V3.0 Part A: Live Audit Database Role Separation Inspection & Signed Checkpoints ---

export interface AuditDbRoleInspection {
  runtimeRole: string;
  expectedRuntimeRole: string;
  auditTableOwner: string;
  runtimeIsOwner: boolean;
  runtimeIsSuperuser: boolean;
  inheritedRoles: string[];
  canUpdateAuditLogs: boolean;
  canDeleteAuditLogs: boolean;
  canTruncateAuditLogs: boolean;
  canUpdateSecurityEvents: boolean;
  canDeleteSecurityEvents: boolean;
  canUpdateCheckpoints: boolean;
  canDeleteCheckpoints: boolean;
  immutableTriggersInstalled: boolean;
  trueDbImmutabilityEnforced: boolean;
  status: SecurityCheckState;
  detail: string;
  checkedAt: string;
}

export function evaluateAuditRolePrivilegeSnapshot(params: {
  runtimeRole: string;
  expectedRuntimeRole: string;
  auditTableOwner: string;
  securityEventsOwner?: string;
  checkpointsOwner?: string;
  runtimeIsSuperuser?: boolean;
  inheritedRoles?: string[];
  canUpdateAuditLogs: boolean;
  canDeleteAuditLogs: boolean;
  canTruncateAuditLogs?: boolean;
  canUpdateSecurityEvents: boolean;
  canDeleteSecurityEvents: boolean;
  canUpdateCheckpoints?: boolean;
  canDeleteCheckpoints?: boolean;
  immutableTriggersInstalled: boolean;
  checkedAt?: string;
}): AuditDbRoleInspection {
  const checkedAt = params.checkedAt ?? new Date().toISOString();
  const inheritedRoles = params.inheritedRoles ?? [];
  const runtimeIsSuperuser = Boolean(params.runtimeIsSuperuser);
  const canTruncateAuditLogs = Boolean(params.canTruncateAuditLogs);
  const canUpdateCheckpoints = Boolean(params.canUpdateCheckpoints);
  const canDeleteCheckpoints = Boolean(params.canDeleteCheckpoints);

  const ownsAnyAuditTable =
    params.runtimeRole === params.auditTableOwner ||
    (params.securityEventsOwner ? params.runtimeRole === params.securityEventsOwner : false) ||
    (params.checkpointsOwner ? params.runtimeRole === params.checkpointsOwner : false);
  const inheritsOwnerRole = inheritedRoles.some(
    (r) =>
      r === params.auditTableOwner ||
      r === 'lhse_schema_migrator' ||
      r === 'cloudsqlsuperuser' ||
      r === 'postgres',
  );
  const runtimeIsOwner = ownsAnyAuditTable || inheritsOwnerRole;

  const trueDbImmutabilityEnforced =
    !runtimeIsOwner &&
    !runtimeIsSuperuser &&
    !params.canUpdateAuditLogs &&
    !params.canDeleteAuditLogs &&
    !canTruncateAuditLogs &&
    !params.canUpdateSecurityEvents &&
    !params.canDeleteSecurityEvents &&
    !canUpdateCheckpoints &&
    !canDeleteCheckpoints;

  let status: SecurityCheckState = 'BLOCKED';
  let detail =
    `Connected PostgreSQL runtime role "${params.runtimeRole}" owns/inherits audit table privileges or holds UPDATE/DELETE/TRUNCATE permissions. ` +
    `Run migrations/0003_audit_roles_provision.sql as DBA and switch runtime connection to non-owner role "${params.expectedRuntimeRole}".`;

  if (trueDbImmutabilityEnforced && params.immutableTriggersInstalled) {
    status = 'VERIFIED';
    detail = `Non-owner role "${params.runtimeRole}" verified strictly append-only across audit_logs, security_events, and audit_integrity_checkpoints with immutability triggers active.`;
  } else if (trueDbImmutabilityEnforced || params.immutableTriggersInstalled) {
    status = 'PARTIAL';
    detail = `Partial database audit protection on role "${params.runtimeRole}" (nonOwner=${!runtimeIsOwner}, triggers=${params.immutableTriggersInstalled}).`;
  }

  return {
    runtimeRole: params.runtimeRole,
    expectedRuntimeRole: params.expectedRuntimeRole,
    auditTableOwner: params.auditTableOwner,
    runtimeIsOwner,
    runtimeIsSuperuser,
    inheritedRoles,
    canUpdateAuditLogs: params.canUpdateAuditLogs,
    canDeleteAuditLogs: params.canDeleteAuditLogs,
    canTruncateAuditLogs,
    canUpdateSecurityEvents: params.canUpdateSecurityEvents,
    canDeleteSecurityEvents: params.canDeleteSecurityEvents,
    canUpdateCheckpoints,
    canDeleteCheckpoints,
    immutableTriggersInstalled: params.immutableTriggersInstalled,
    trueDbImmutabilityEnforced,
    status,
    detail,
    checkedAt,
  };
}

export async function inspectAuditDbRoleSeparation(): Promise<AuditDbRoleInspection> {
  const checkedAt = new Date().toISOString();
  const expectedRuntimeRole = (process.env.DB_EXPECTED_RUNTIME_ROLE || 'lhse_app_runtime').trim();
  try {
    const result = await db.execute(sql`
      SELECT
        current_user::text AS runtime_role,
        COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) AS is_superuser,
        COALESCE(
          (
            SELECT array_agg(r.rolname::text)
            FROM pg_auth_members m
            JOIN pg_roles r ON r.oid = m.roleid
            JOIN pg_roles u ON u.oid = m.member
            WHERE u.rolname = current_user
          ),
          ARRAY[]::text[]
        ) AS inherited_roles,
        COALESCE((SELECT tableowner::text FROM pg_tables WHERE schemaname = 'public' AND tablename = 'audit_logs'), 'unknown') AS audit_owner,
        COALESCE((SELECT tableowner::text FROM pg_tables WHERE schemaname = 'public' AND tablename = 'security_events'), 'unknown') AS sec_owner,
        COALESCE((SELECT tableowner::text FROM pg_tables WHERE schemaname = 'public' AND tablename = 'audit_integrity_checkpoints'), 'unknown') AS chk_owner,
        has_table_privilege(current_user, 'audit_logs', 'UPDATE') AS can_update_audit,
        has_table_privilege(current_user, 'audit_logs', 'DELETE') AS can_delete_audit,
        has_table_privilege(current_user, 'audit_logs', 'TRUNCATE') AS can_truncate_audit,
        has_table_privilege(current_user, 'security_events', 'UPDATE') AS can_update_sec,
        has_table_privilege(current_user, 'security_events', 'DELETE') AS can_delete_sec,
        has_table_privilege(current_user, 'audit_integrity_checkpoints', 'UPDATE') AS can_update_chk,
        has_table_privilege(current_user, 'audit_integrity_checkpoints', 'DELETE') AS can_delete_chk,
        (
          EXISTS(
            SELECT 1 FROM pg_trigger t JOIN pg_class c ON t.tgrelid = c.oid
            WHERE c.relname = 'audit_logs' AND t.tgname = 'trg_audit_logs_immutable' AND NOT t.tgisinternal
          )
          AND EXISTS(
            SELECT 1 FROM pg_trigger t JOIN pg_class c ON t.tgrelid = c.oid
            WHERE c.relname = 'security_events' AND t.tgname = 'trg_security_events_immutable' AND NOT t.tgisinternal
          )
          AND EXISTS(
            SELECT 1 FROM pg_trigger t JOIN pg_class c ON t.tgrelid = c.oid
            WHERE c.relname = 'audit_integrity_checkpoints' AND t.tgname = 'trg_audit_checkpoints_immutable' AND NOT t.tgisinternal
          )
        ) AS has_immutable_triggers
    `);

    const row = (result.rows?.[0] ?? {}) as Record<string, unknown>;
    const rawInherited = row.inherited_roles;
    const inheritedRoles = Array.isArray(rawInherited)
      ? rawInherited.map(String)
      : typeof rawInherited === 'string' && rawInherited.startsWith('{')
        ? rawInherited
            .slice(1, -1)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    return evaluateAuditRolePrivilegeSnapshot({
      runtimeRole: String(row.runtime_role || 'unknown'),
      expectedRuntimeRole,
      auditTableOwner: String(row.audit_owner || 'unknown'),
      securityEventsOwner: String(row.sec_owner || 'unknown'),
      checkpointsOwner: String(row.chk_owner || 'unknown'),
      runtimeIsSuperuser: Boolean(row.is_superuser),
      inheritedRoles,
      canUpdateAuditLogs: Boolean(row.can_update_audit),
      canDeleteAuditLogs: Boolean(row.can_delete_audit),
      canTruncateAuditLogs: Boolean(row.can_truncate_audit),
      canUpdateSecurityEvents: Boolean(row.can_update_sec),
      canDeleteSecurityEvents: Boolean(row.can_delete_sec),
      canUpdateCheckpoints: Boolean(row.can_update_chk),
      canDeleteCheckpoints: Boolean(row.can_delete_chk),
      immutableTriggersInstalled: Boolean(row.has_immutable_triggers),
      checkedAt,
    });
  } catch (error) {
    return {
      runtimeRole: 'unknown',
      expectedRuntimeRole,
      auditTableOwner: 'unknown',
      runtimeIsOwner: true,
      runtimeIsSuperuser: false,
      inheritedRoles: [],
      canUpdateAuditLogs: true,
      canDeleteAuditLogs: true,
      canTruncateAuditLogs: true,
      canUpdateSecurityEvents: true,
      canDeleteSecurityEvents: true,
      canUpdateCheckpoints: true,
      canDeleteCheckpoints: true,
      immutableTriggersInstalled: false,
      trueDbImmutabilityEnforced: false,
      status: 'FAILED',
      detail: `Failed to inspect PostgreSQL audit privileges: ${error instanceof Error ? error.message.slice(0, 120) : 'query error'}`,
      checkedAt,
    };
  }
}

export async function createAuditIntegrityCheckpoint(
  actor: { id: string; email: string; roleCode: string; organizationId: string },
  backupVerificationRef = '',
) {
  try {
    const chainCheck = await verifyAuditChainInDb();
    const [latestRow] = await db
      .select({ id: auditLogs.id, metadataJson: auditLogs.metadataJson })
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, actor.organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    const latestChainHash =
      typeof latestRow?.metadataJson?.chainHash === 'string'
        ? latestRow.metadataJson.chainHash
        : 'GENESIS';
    const capturedAtIso = new Date().toISOString();

    const signed = signAuditIntegrityCheckpoint({
      organizationId: actor.organizationId,
      latestAuditId: latestRow?.id ?? null,
      latestChainHash,
      chainedCount: chainCheck.chainedCount,
      capturedAt: capturedAtIso,
    });

    const [created] = await db
      .insert(auditIntegrityCheckpoints)
      .values({
        organizationId: actor.organizationId,
        latestAuditId: latestRow?.id ?? null,
        latestChainHash,
        chainedCount: chainCheck.chainedCount,
        signature: signed.signature,
        keyVersion: signed.keyVersion,
        backupVerificationRef: backupVerificationRef.slice(0, 240),
        capturedAt: new Date(capturedAtIso),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: chainCheck.valid ? 'VERIFIED' : 'FAILED',
      })
      .returning();

    return { checkpoint: created, chainVerification: chainCheck };
  } catch (error) {
    wrapDbError('createAuditIntegrityCheckpoint', error);
  }
}

export async function listAuditIntegrityCheckpoints(limit = 20) {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db
      .select()
      .from(auditIntegrityCheckpoints)
      .where(eq(auditIntegrityCheckpoints.organizationId, org.id))
      .orderBy(desc(auditIntegrityCheckpoints.capturedAt))
      .limit(Math.min(Math.max(limit, 1), 100));

    return rows.map((row) => ({
      ...row,
      signatureValid: verifyAuditIntegrityCheckpoint(
        {
          organizationId: row.organizationId,
          latestAuditId: row.latestAuditId,
          latestChainHash: row.latestChainHash,
          chainedCount: row.chainedCount,
          capturedAt: row.capturedAt.toISOString(),
        },
        row.signature,
      ),
    }));
  } catch (error) {
    wrapDbError('listAuditIntegrityCheckpoints', error);
  }
}

