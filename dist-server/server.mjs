var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server.ts
import "dotenv/config";
import crypto9 from "crypto";
import fs4 from "fs";
import express2 from "express";
import multer from "multer";
import path4 from "path";
import { fileURLToPath as fileURLToPath2 } from "url";
import { z as z2 } from "zod";

// src/middleware/auth.ts
import crypto6 from "crypto";

// src/lib/firebase-admin.ts
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// src/lib/securityConfig.ts
var SecurityConfigurationError = class extends Error {
  constructor(code, message, violations = []) {
    super(message);
    this.name = "SecurityConfigurationError";
    this.code = code;
    this.violations = violations;
  }
};
var VALID_APP_ENVS = /* @__PURE__ */ new Set(["development", "staging", "production", "test"]);
var VALID_NODE_ENVS = /* @__PURE__ */ new Set(["development", "staging", "production", "test"]);
function normalizeEnvToken(raw) {
  if (raw === void 0) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}
function resolveSecurityEnvironment(env = process.env) {
  const rawAppEnv = normalizeEnvToken(env.APP_ENV);
  const rawNodeEnv = normalizeEnvToken(env.NODE_ENV);
  if (rawAppEnv !== null && !VALID_APP_ENVS.has(rawAppEnv)) {
    throw new SecurityConfigurationError(
      "SECURITY_CONFIG_INVALID_ENV",
      `Invalid APP_ENV value "${env.APP_ENV}". Allowed values: development, staging, production.`,
      [`Invalid APP_ENV="${env.APP_ENV}"`]
    );
  }
  if (rawNodeEnv !== null && !VALID_NODE_ENVS.has(rawNodeEnv)) {
    throw new SecurityConfigurationError(
      "SECURITY_CONFIG_INVALID_ENV",
      `Invalid NODE_ENV value "${env.NODE_ENV}". Allowed values: development, staging, production, test.`,
      [`Invalid NODE_ENV="${env.NODE_ENV}"`]
    );
  }
  if (rawAppEnv === "production" && rawNodeEnv !== null && rawNodeEnv !== "production") {
    throw new SecurityConfigurationError(
      "SECURITY_CONFIG_ENV_CONFLICT",
      `Inconsistent environment configuration: APP_ENV=production cannot be combined with NODE_ENV=${rawNodeEnv}.`,
      [`APP_ENV=production conflicts with NODE_ENV=${rawNodeEnv}`]
    );
  }
  if (rawAppEnv === "development" && rawNodeEnv === "production") {
    throw new SecurityConfigurationError(
      "SECURITY_CONFIG_ENV_CONFLICT",
      "Inconsistent environment configuration: APP_ENV=development cannot be combined with NODE_ENV=production.",
      ["APP_ENV=development conflicts with NODE_ENV=production"]
    );
  }
  if (rawAppEnv === "test" && rawNodeEnv === "production") {
    throw new SecurityConfigurationError(
      "SECURITY_CONFIG_ENV_CONFLICT",
      "Inconsistent environment configuration: APP_ENV=test cannot be combined with NODE_ENV=production.",
      ["APP_ENV=test conflicts with NODE_ENV=production"]
    );
  }
  let appEnv = "development";
  if (rawAppEnv === "production" || rawAppEnv === null && rawNodeEnv === "production") {
    appEnv = "production";
  } else if (rawAppEnv === "staging" || rawAppEnv === null && rawNodeEnv === "staging") {
    appEnv = "staging";
  } else {
    appEnv = "development";
  }
  return {
    appEnv,
    isProduction: appEnv === "production",
    isStaging: appEnv === "staging",
    isDevelopment: appEnv === "development",
    rawAppEnv,
    rawNodeEnv
  };
}
function isProductionEnvironment(env = process.env) {
  return resolveSecurityEnvironment(env).isProduction;
}
function isLoopbackHost(host) {
  const lower = host.trim().toLowerCase();
  return lower === "127.0.0.1" || lower === "localhost" || lower === "::1";
}
function evaluateDatabaseTransportSecurity(env = process.env) {
  const host = (env.DB_SOCKET_PATH || env.SQL_HOST || "").trim();
  const transportModeRaw = (env.DB_TRANSPORT_MODE || "").trim().toLowerCase();
  const sslModeRaw = (env.DB_SSL_MODE || "").trim().toLowerCase();
  const rejectUnauthorizedDisabled = (env.DB_SSL_REJECT_UNAUTHORIZED || "").trim().toLowerCase() === "false" || (env.NODE_TLS_REJECT_UNAUTHORIZED || "").trim() === "0";
  if (rejectUnauthorizedDisabled) {
    return {
      mode: "INVALID_INSECURE_TLS",
      approvedForProduction: false,
      tlsEnabled: false,
      certificateVerificationEnforced: false,
      host: host || "(unset)",
      sslMode: sslModeRaw || "disabled",
      status: "FAILED",
      detail: "TLS certificate verification is explicitly disabled (DB_SSL_REJECT_UNAUTHORIZED=false or NODE_TLS_REJECT_UNAUTHORIZED=0). Refused."
    };
  }
  const isCloudSqlUnixSocket = host.startsWith("/cloudsql/") || /^\/app\/cloudsql\/[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$/i.test(host);
  if (isCloudSqlUnixSocket) {
    return {
      mode: "CLOUD_SQL_UNIX_SOCKET",
      approvedForProduction: true,
      tlsEnabled: true,
      certificateVerificationEnforced: true,
      host,
      sslMode: "unix-socket-iam",
      status: "VERIFIED",
      detail: "Connected via authorized Cloud SQL Unix domain socket."
    };
  }
  if (transportModeRaw === "cloud_sql_proxy" || transportModeRaw === "cloud_sql_connector") {
    if (!host || !isLoopbackHost(host)) {
      return {
        mode: "INVALID_INSECURE_TLS",
        approvedForProduction: false,
        tlsEnabled: false,
        certificateVerificationEnforced: false,
        host: host || "(unset)",
        sslMode: sslModeRaw || "proxy-invalid-host",
        status: "FAILED",
        detail: `DB_TRANSPORT_MODE=${transportModeRaw} requires a loopback host (127.0.0.1/localhost), got "${host || "(unset)"}".`
      };
    }
    return {
      mode: "CLOUD_SQL_AUTH_PROXY",
      approvedForProduction: true,
      tlsEnabled: true,
      certificateVerificationEnforced: true,
      host,
      sslMode: "cloud-sql-auth-proxy",
      status: "VERIFIED",
      detail: `Approved Cloud SQL Auth Proxy / Connector loopback transport (${host}).`
    };
  }
  const verifiedTlsModes = /* @__PURE__ */ new Set(["require", "verify-ca", "verify-full"]);
  if (verifiedTlsModes.has(sslModeRaw)) {
    const hasCustomCa = Boolean((env.DB_SSL_CA_CERT || "").trim() || (env.DB_SSL_CA_FILE || "").trim());
    return {
      mode: "TLS_VERIFIED",
      approvedForProduction: true,
      tlsEnabled: true,
      certificateVerificationEnforced: true,
      host: host || "(unset)",
      sslMode: sslModeRaw,
      status: "VERIFIED",
      detail: hasCustomCa ? `PostgreSQL TCP connection configured with verified TLS (${sslModeRaw}, custom CA pinned, rejectUnauthorized=true).` : `PostgreSQL TCP connection configured with verified TLS (${sslModeRaw}, system trust store, rejectUnauthorized=true).`
    };
  }
  if (sslModeRaw === "disable" || sslModeRaw === "allow" || sslModeRaw === "prefer") {
    return {
      mode: "UNENCRYPTED_TCP",
      approvedForProduction: false,
      tlsEnabled: false,
      certificateVerificationEnforced: false,
      host: host || "(unset)",
      sslMode: sslModeRaw,
      status: "BLOCKED",
      detail: `DB_SSL_MODE=${sslModeRaw} permits unencrypted or unverified PostgreSQL TCP transport. Production requires /cloudsql socket, Cloud SQL Auth Proxy, or verified TLS.`
    };
  }
  return {
    mode: "UNENCRYPTED_TCP",
    approvedForProduction: false,
    tlsEnabled: false,
    certificateVerificationEnforced: false,
    host: host || "(unset)",
    sslMode: "unset",
    status: "BLOCKED",
    detail: "PostgreSQL TCP transport lacks verified TLS (DB_SSL_MODE=verify-full|verify-ca|require), Cloud SQL Auth Proxy, or /cloudsql Unix socket."
  };
}
var REQUIRED_CRYPTO_ENV_VARS = [
  "MFA_ENCRYPTION_KEY",
  "HR_PRIVATE_ENCRYPTION_KEY",
  "ZKTECO_AGENT_ENCRYPTION_KEY",
  "VAULT_ENCRYPTION_KEY",
  "DOWNLOAD_TOKEN_SIGNING_KEY",
  "SESSION_BINDING_SECRET",
  "AUDIT_CHECKPOINT_KEY"
];
var SIGNING_ONLY_CRYPTO_ENV_VARS = [
  "DOWNLOAD_TOKEN_SIGNING_KEY",
  "SESSION_BINDING_SECRET",
  "AUDIT_CHECKPOINT_KEY"
];
var KMS_RESOURCE_REGEX = /^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/;
function isValidSecretStrength(val) {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.length >= 32;
}
function validateStartupSecurityConfig(env = process.env) {
  const resolved = resolveSecurityEnvironment(env);
  const databaseTransport = evaluateDatabaseTransportSecurity(env);
  const errors = [];
  const warnings = [];
  if (databaseTransport.mode === "INVALID_INSECURE_TLS") {
    errors.push(databaseTransport.detail);
  }
  const kmsResource = (env.GCP_KMS_KEY_RESOURCE || "").trim();
  if (kmsResource && !KMS_RESOURCE_REGEX.test(kmsResource)) {
    errors.push(
      "GCP_KMS_KEY_RESOURCE format is invalid. Expected projects/<project>/locations/<region>/keyRings/<ring>/cryptoKeys/<key>."
    );
  }
  const httpAvUrl = (env.MALWARE_SCANNER_ENDPOINT || "").trim();
  if (httpAvUrl) {
    try {
      const parsed = new URL(httpAvUrl);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        errors.push("MALWARE_SCANNER_ENDPOINT must use http:// or https://.");
      }
      if (host === "169.254.169.254" || host === "metadata.google.internal" || host === "metadata") {
        errors.push("MALWARE_SCANNER_ENDPOINT cannot target cloud metadata endpoints.");
      }
      if (resolved.isProduction && parsed.protocol !== "https:") {
        errors.push("MALWARE_SCANNER_ENDPOINT must use https:// in production.");
      }
    } catch {
      errors.push("MALWARE_SCANNER_ENDPOINT is not a valid URL.");
    }
  }
  if (resolved.isProduction) {
    if ((env.FIREBASE_REQUIRE_REVOCATION || "").trim().toLowerCase() === "false") {
      errors.push("FIREBASE_REQUIRE_REVOCATION=false is forbidden in production. Token revocation is mandatory.");
    }
    const keysToRequire = kmsResource ? SIGNING_ONLY_CRYPTO_ENV_VARS : REQUIRED_CRYPTO_ENV_VARS;
    const seenValues = /* @__PURE__ */ new Map();
    for (const keyName of keysToRequire) {
      const raw = env[keyName];
      if (!isValidSecretStrength(raw)) {
        errors.push(`Missing or weak production secret ${keyName} (minimum 32 characters / 256-bit key required).`);
      }
    }
    for (const keyName of REQUIRED_CRYPTO_ENV_VARS) {
      const raw = (env[keyName] || "").trim();
      if (raw.length >= 32) {
        const existing = seenValues.get(raw);
        if (existing) {
          errors.push(`Cryptographic key reuse detected between ${existing} and ${keyName}. Each domain must have a unique key.`);
        } else {
          seenValues.set(raw, keyName);
        }
      }
    }
    if (!(env.GCS_VAULT_BUCKET || "").trim()) {
      errors.push("GCS_VAULT_BUCKET is required in production. Ephemeral local vault storage is prohibited.");
    }
    const hasClamAv = Boolean((env.CLAMAV_HOST || "").trim());
    const hasHttpAv = Boolean(httpAvUrl);
    if (!hasClamAv && !hasHttpAv) {
      errors.push("External malware scanner (CLAMAV_HOST or MALWARE_SCANNER_ENDPOINT) is required in production.");
    }
    const trustedOrigins = (env.TRUSTED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (trustedOrigins.length === 0) {
      errors.push("TRUSTED_ORIGINS must be explicitly configured with HTTPS origins in production.");
    } else {
      for (const origin of trustedOrigins) {
        if (origin === "*" || !origin.startsWith("https://")) {
          errors.push(`Invalid production TRUSTED_ORIGINS entry "${origin}". Only explicit https:// origins are allowed.`);
        }
      }
    }
    if (!databaseTransport.approvedForProduction) {
      errors.push(`Database transport is not approved for production: ${databaseTransport.detail}`);
    }
    if ((env.ZKTECO_AGENT_SHARED_SECRET || "").trim().length > 0) {
      errors.push("Deprecated ZKTECO_AGENT_SHARED_SECRET is forbidden in production. Use office-scoped zkteco_agents credentials.");
    }
  } else {
    if (!databaseTransport.approvedForProduction) {
      warnings.push(`Non-production DB transport (${databaseTransport.mode}): ${databaseTransport.detail}`);
    }
    if (!(env.GCS_VAULT_BUCKET || "").trim()) {
      warnings.push("GCS_VAULT_BUCKET unset: using non-production encrypted local vault (.private-vault/).");
    }
    if (!(env.CLAMAV_HOST || "").trim() && !httpAvUrl) {
      warnings.push("External malware scanner unset: uploaded files stay QUARANTINED until external AV is provisioned.");
    }
  }
  return {
    valid: errors.length === 0,
    environment: resolved.appEnv,
    errors,
    warnings,
    databaseTransport
  };
}
function assertStartupSecurityConfig(env = process.env) {
  const result = validateStartupSecurityConfig(env);
  if (!result.valid) {
    throw new SecurityConfigurationError(
      "SECURITY_STARTUP_VALIDATION_FAILED",
      `LHSE startup blocked (${result.environment}): ${result.errors.join(" | ")}`,
      result.errors
    );
  }
  return result;
}

// src/lib/firebase-admin.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
function loadFirebaseProjectId() {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const candidates = [
    path.resolve(__dirname, "../../firebase-applet-config.json"),
    path.resolve(__dirname, "../firebase-applet-config.json"),
    path.resolve(process.cwd(), "firebase-applet-config.json")
  ];
  const configPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!configPath) {
    throw new Error("Firebase configuration file firebase-applet-config.json not found.");
  }
  const raw = fs.readFileSync(configPath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed.projectId) {
    throw new Error("Firebase projectId missing from firebase-applet-config.json.");
  }
  return parsed.projectId;
}
var FIREBASE_PROJECT_ID = loadFirebaseProjectId();
if (!getApps().length) {
  initializeApp({
    projectId: FIREBASE_PROJECT_ID
  });
}
var adminAuth = getAuth();
function isStrictProductionRevocationRequired(env = process.env) {
  if (isProductionEnvironment(env)) {
    return true;
  }
  return (env.FIREBASE_REQUIRE_REVOCATION || "").trim().toLowerCase() === "true";
}
function isAdminInfrastructureError(error) {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  return code === "app/invalid-credential" || code === "auth/insufficient-permission" || code === "auth/internal-error" || message.includes("Could not load the default credentials") || message.includes("Unable to detect a Project Id") || message.includes("PERMISSION_DENIED") || message.includes("ENOTFOUND") || message.includes("EAI_AGAIN") || message.includes("ETIMEDOUT") || message.includes("metadata.google.internal");
}
async function verifyFirebaseIdToken(token, options) {
  const verifier = options?.verifier ?? adminAuth;
  const env = options?.env ?? process.env;
  const isProd = isProductionEnvironment(env);
  const strictRequired = isProd ? true : options?.strictRequired ?? isStrictProductionRevocationRequired(env);
  try {
    const decoded = await verifier.verifyIdToken(token, true);
    return {
      decoded,
      enforcementMode: "STRICT_IDENTITY_TOOLKIT",
      identityToolkitChecked: true
    };
  } catch (err) {
    if (!isAdminInfrastructureError(err)) {
      throw err;
    }
    if (strictRequired) {
      const unavailableErr = new Error(
        "Authentication revocation service is temporarily unavailable. Protected access is fail-closed."
      );
      unavailableErr.code = "AUTH_PROVIDER_UNAVAILABLE";
      unavailableErr.statusCode = 503;
      throw unavailableErr;
    }
    const decoded = await verifier.verifyIdToken(token, false);
    return {
      decoded,
      enforcementMode: "PREVIEW_POSTGRES_SESSION_REVOCATION",
      identityToolkitChecked: false
    };
  }
}
async function verifyFirebaseRevocationCapability(options) {
  const env = options?.env ?? process.env;
  const resolved = resolveSecurityEnvironment(env);
  const strictRequired = isStrictProductionRevocationRequired(env);
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const client = options?.adminClient ?? adminAuth;
  try {
    await client.listUsers(1);
    return {
      projectId: FIREBASE_PROJECT_ID,
      environment: resolved.appEnv,
      strictRequired,
      iamRevocationVerified: true,
      status: "VERIFIED",
      detail: "Firebase Admin Identity Toolkit IAM permissions verified live (upstream token revocation operational).",
      checkedAt
    };
  } catch (err) {
    if (isAdminInfrastructureError(err)) {
      return {
        projectId: FIREBASE_PROJECT_ID,
        environment: resolved.appEnv,
        strictRequired,
        iamRevocationVerified: false,
        status: strictRequired ? "FAILED" : "BLOCKED",
        detail: strictRequired ? "Mandatory production Firebase Identity Toolkit IAM revocation capability is unavailable; protected routes fail closed (503)." : "Firebase Admin ADC/IAM credentials are not provisioned in this non-production runtime; PostgreSQL persistent session revocation remains enforced.",
        checkedAt
      };
    }
    return {
      projectId: FIREBASE_PROJECT_ID,
      environment: resolved.appEnv,
      strictRequired,
      iamRevocationVerified: false,
      status: "FAILED",
      detail: "Firebase Admin revocation capability check returned an unexpected error.",
      checkedAt
    };
  }
}
async function revokeFirebaseRefreshTokensIfAvailable(uid, options) {
  const env = options?.env ?? process.env;
  const strictRequired = isStrictProductionRevocationRequired(env);
  const client = options?.adminClient ?? adminAuth;
  try {
    await client.revokeRefreshTokens(uid);
    return { upstreamRevoked: true };
  } catch (err) {
    if (isAdminInfrastructureError(err)) {
      if (strictRequired) {
        const unavailableErr = new Error(
          "Upstream authentication revocation service is unavailable in production."
        );
        unavailableErr.code = "AUTH_PROVIDER_UNAVAILABLE";
        unavailableErr.statusCode = 503;
        throw unavailableErr;
      }
      return {
        upstreamRevoked: false,
        reason: "Identity Toolkit IAM credential unavailable in this runtime; PostgreSQL session revocation enforced."
      };
    }
    throw err;
  }
}
function getFirebaseRevocationPolicySummary(env = process.env) {
  const resolved = resolveSecurityEnvironment(env);
  const strictRequired = isStrictProductionRevocationRequired(env);
  return {
    projectId: FIREBASE_PROJECT_ID,
    strictRequired,
    appEnv: resolved.appEnv,
    nodeEnv: resolved.rawNodeEnv || "development",
    productionBypassAllowed: false,
    persistentSessionStore: "POSTGRESQL_CLOUD_SQL"
  };
}

// src/db/repository.ts
import crypto5 from "crypto";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";

// src/db/index.ts
import fs2 from "fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  approvalActions: () => approvalActions,
  approvalActionsRelations: () => approvalActionsRelations,
  attendanceAdjustments: () => attendanceAdjustments,
  attendanceDailyRecords: () => attendanceDailyRecords,
  attendanceDeviceMappings: () => attendanceDeviceMappings,
  attendanceDevices: () => attendanceDevices,
  attendanceImportBatches: () => attendanceImportBatches,
  attendanceRawEvents: () => attendanceRawEvents,
  auditIntegrityCheckpoints: () => auditIntegrityCheckpoints,
  auditLogs: () => auditLogs,
  businessTripRequests: () => businessTripRequests,
  correspondenceRecords: () => correspondenceRecords,
  departments: () => departments,
  departmentsRelations: () => departmentsRelations,
  employeeAssignments: () => employeeAssignments,
  employeeAssignmentsRelations: () => employeeAssignmentsRelations,
  employeePrivateProfiles: () => employeePrivateProfiles,
  employees: () => employees,
  employeesRelations: () => employeesRelations,
  employmentContracts: () => employmentContracts,
  holidayCalendars: () => holidayCalendars,
  leaveBalances: () => leaveBalances,
  leavePolicies: () => leavePolicies,
  leaveRequests: () => leaveRequests,
  leaveTransactions: () => leaveTransactions,
  leaveTypes: () => leaveTypes,
  meetings: () => meetings,
  notifications: () => notifications,
  notificationsRelations: () => notificationsRelations,
  offices: () => offices,
  officesRelations: () => officesRelations,
  organizations: () => organizations,
  organizationsRelations: () => organizationsRelations,
  overtimeRecords: () => overtimeRecords,
  overtimeRequests: () => overtimeRequests,
  payrollAdjustments: () => payrollAdjustments,
  payrollItemDetails: () => payrollItemDetails,
  payrollItems: () => payrollItems,
  payrollPeriods: () => payrollPeriods,
  payrollRuns: () => payrollRuns,
  performanceCycles: () => performanceCycles,
  performanceEvaluations: () => performanceEvaluations,
  positions: () => positions,
  salaryComponents: () => salaryComponents,
  salaryStructures: () => salaryStructures,
  securityEvents: () => securityEvents,
  securityRateLimits: () => securityRateLimits,
  shiftAssignments: () => shiftAssignments,
  shiftDefinitions: () => shiftDefinitions,
  trainingPrograms: () => trainingPrograms,
  trainingRecords: () => trainingRecords,
  userSessions: () => userSessions,
  userSessionsRelations: () => userSessionsRelations,
  users: () => users,
  vaultDocumentAccessLogs: () => vaultDocumentAccessLogs,
  vaultDocumentAccessLogsRelations: () => vaultDocumentAccessLogsRelations,
  vaultDocumentVersions: () => vaultDocumentVersions,
  vaultDocumentVersionsRelations: () => vaultDocumentVersionsRelations,
  vaultDocuments: () => vaultDocuments,
  welfareRequests: () => welfareRequests,
  workflowRequests: () => workflowRequests,
  zktecoAgentNonces: () => zktecoAgentNonces,
  zktecoAgents: () => zktecoAgents
});
import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";
var organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 30 }).notNull().unique(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  defaultLanguage: varchar("default_language", { length: 10 }).notNull().default("lo"),
  secondaryLanguage: varchar("secondary_language", { length: 10 }).notNull().default("en"),
  timezone: varchar("timezone", { length: 64 }).notNull().default("Asia/Vientiane"),
  currency: varchar("currency", { length: 10 }).notNull().default("LAK"),
  targetHeadcount: integer("target_headcount").notNull().default(103),
  taxConfigJson: jsonb("tax_config_json").$type().notNull(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var offices = pgTable("offices", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  code: varchar("code", { length: 30 }).notNull().unique(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  provinceLo: text("province_lo").notNull(),
  provinceEn: text("province_en").notNull(),
  addressLo: text("address_lo").notNull().default(""),
  addressEn: text("address_en").notNull().default(""),
  roleSummaryLo: text("role_summary_lo").notNull().default(""),
  roleSummaryEn: text("role_summary_en").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var departments = pgTable("departments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id"),
  code: varchar("code", { length: 30 }).notNull().unique(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  focusLo: text("focus_lo").notNull().default(""),
  focusEn: text("focus_en").notNull().default(""),
  headcountTarget: integer("headcount_target").notNull().default(20),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  uid: text("uid").notNull().unique(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  roleCode: varchar("role_code", { length: 40 }).notNull().default("EMPLOYEE"),
  mfaVerified: boolean("mfa_verified").notNull().default(false),
  mfaEnabled: boolean("mfa_enabled").notNull().default(false),
  // Legacy nullable column retained non-destructively; V2.2 stores AES-256-GCM envelope ciphertext in mfa_secret_encrypted
  mfaSecret: text("mfa_secret"),
  mfaState: varchar("mfa_state", { length: 30 }).notNull().default("NOT_ENROLLED"),
  // NOT_ENROLLED | PENDING_ENROLLMENT | ENROLLED | RESET_PENDING | DISABLED
  mfaSecretEncrypted: text("mfa_secret_encrypted"),
  mfaPendingSecretEncrypted: text("mfa_pending_secret_encrypted"),
  mfaLastAcceptedStep: integer("mfa_last_accepted_step"),
  mfaRecoveryCodeHash: text("mfa_recovery_code_hash"),
  mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
  sessionsRevokedBefore: timestamp("sessions_revoked_before", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }).defaultNow(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var userSessions = pgTable("user_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  firebaseUid: text("firebase_uid").notNull(),
  tokenAuthTime: integer("token_auth_time").notNull(),
  loginEventId: varchar("login_event_id", { length: 64 }),
  bindingTokenHash: varchar("binding_token_hash", { length: 128 }),
  deviceLabel: text("device_label").notNull().default("Web Browser"),
  ipAddress: varchar("ip_address", { length: 64 }).notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).defaultNow().notNull(),
  mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
  mfaMethod: varchar("mfa_method", { length: 30 }).notNull().default("NONE"),
  stepUpVerifiedAt: timestamp("step_up_verified_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revocationReason: varchar("revocation_reason", { length: 80 }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  // ACTIVE | REVOKED | EXPIRED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var securityRateLimits = pgTable("security_rate_limits", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  bucketKey: varchar("bucket_key", { length: 180 }).notNull().unique(),
  scopeType: varchar("scope_type", { length: 30 }).notNull().default("MFA_ACCOUNT"),
  failedCount: integer("failed_count").notNull().default(0),
  windowStartedAt: timestamp("window_started_at", { withTimezone: true }).defaultNow().notNull(),
  cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  escalationLevel: integer("escalation_level").notNull().default(0),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var securityEvents = pgTable("security_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  actorUserId: uuid("actor_user_id"),
  actorEmail: text("actor_email").notNull().default(""),
  eventType: varchar("event_type", { length: 60 }).notNull(),
  severity: varchar("severity", { length: 20 }).notNull().default("INFO"),
  // INFO | WARNING | HIGH | CRITICAL
  correlationId: varchar("correlation_id", { length: 64 }).notNull().default(""),
  ipAddress: varchar("ip_address", { length: 64 }).notNull().default(""),
  detailsJson: jsonb("details_json").$type(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var employees = pgTable("employees", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  employeeCode: varchar("employee_code", { length: 30 }).notNull().unique(),
  fullNameLo: text("full_name_lo").notNull(),
  fullNameEn: text("full_name_en").notNull(),
  email: text("email").notNull(),
  phone: varchar("phone", { length: 40 }).notNull().default(""),
  positionLo: text("position_lo").notNull(),
  positionEn: text("position_en").notNull(),
  employmentType: varchar("employment_type", { length: 30 }).notNull().default("FULL_TIME"),
  reportingManagerId: uuid("reporting_manager_id"),
  hireDate: varchar("hire_date", { length: 20 }).notNull(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var employeeAssignments = pgTable("employee_assignments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  positionLo: text("position_lo").notNull(),
  positionEn: text("position_en").notNull(),
  reportingManagerId: uuid("reporting_manager_id"),
  changeType: varchar("change_type", { length: 40 }).notNull().default("HIRE"),
  effectiveDate: varchar("effective_date", { length: 20 }).notNull(),
  endDate: varchar("end_date", { length: 20 }),
  reason: text("reason").notNull().default(""),
  isCurrent: boolean("is_current").notNull().default(true),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var workflowRequests = pgTable("workflow_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  requestCode: varchar("request_code", { length: 40 }).notNull().unique(),
  moduleCode: varchar("module_code", { length: 40 }).notNull(),
  titleLo: text("title_lo").notNull(),
  titleEn: text("title_en").notNull(),
  description: text("description").notNull().default(""),
  amountLak: numeric("amount_lak", { precision: 18, scale: 2 }),
  requesterUserId: uuid("requester_user_id").references(() => users.id),
  requesterName: text("requester_name").notNull(),
  currentApproverRole: varchar("current_approver_role", { length: 40 }).notNull().default("DEPT_MANAGER"),
  lastActionReason: text("last_action_reason"),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SUBMITTED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  actorUserId: uuid("actor_user_id"),
  actorEmail: text("actor_email").notNull(),
  actorRole: varchar("actor_role", { length: 40 }).notNull(),
  module: varchar("module", { length: 40 }).notNull(),
  action: varchar("action", { length: 60 }).notNull(),
  entityType: varchar("entity_type", { length: 60 }).notNull(),
  entityId: text("entity_id").notNull(),
  summaryLo: text("summary_lo").notNull(),
  summaryEn: text("summary_en").notNull(),
  metadataJson: jsonb("metadata_json").$type(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var approvalActions = pgTable("approval_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  workflowRequestId: uuid("workflow_request_id").references(() => workflowRequests.id, { onDelete: "cascade" }).notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id),
  actorEmail: text("actor_email").notNull(),
  actorRole: varchar("actor_role", { length: 40 }).notNull(),
  action: varchar("action", { length: 40 }).notNull(),
  fromStatus: varchar("from_status", { length: 30 }).notNull(),
  toStatus: varchar("to_status", { length: 30 }).notNull(),
  comment: text("comment").notNull().default(""),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull().unique(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var correspondenceRecords = pgTable("correspondence_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  documentNo: varchar("document_no", { length: 40 }).notNull().unique(),
  direction: varchar("direction", { length: 20 }).notNull(),
  // INCOMING | OUTGOING
  subjectLo: text("subject_lo").notNull(),
  subjectEn: text("subject_en").notNull(),
  senderOrg: text("sender_org").notNull(),
  recipientOrg: text("recipient_org").notNull(),
  referenceNo: varchar("reference_no", { length: 80 }).notNull().default(""),
  priority: varchar("priority", { length: 20 }).notNull().default("NORMAL"),
  documentDate: varchar("document_date", { length: 20 }).notNull(),
  dueDate: varchar("due_date", { length: 20 }),
  assignedToName: text("assigned_to_name").notNull().default(""),
  summary: text("summary").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("REGISTERED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var vaultDocuments = pgTable("vault_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  docCode: varchar("doc_code", { length: 40 }).notNull().unique(),
  titleLo: text("title_lo").notNull(),
  titleEn: text("title_en").notNull(),
  category: varchar("category", { length: 30 }).notNull().default("POLICY"),
  classification: varchar("classification", { length: 20 }).notNull().default("INTERNAL"),
  fileName: text("file_name").notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull().default("application/pdf"),
  fileSizeBytes: integer("file_size_bytes").notNull().default(0),
  sha256Checksum: varchar("sha256_checksum", { length: 64 }).notNull(),
  storageProvider: varchar("storage_provider", { length: 40 }).notNull().default("METADATA_ONLY"),
  storageObjectKey: text("storage_object_key"),
  scanStatus: varchar("scan_status", { length: 40 }).notNull().default("EXTERNAL_AV_BLOCKED"),
  quarantineReason: text("quarantine_reason"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  currentVersionNumber: integer("current_version_number").notNull().default(1),
  description: text("description").notNull().default(""),
  retentionUntil: varchar("retention_until", { length: 20 }),
  ownerUserId: uuid("owner_user_id").references(() => users.id),
  ownerName: text("owner_name").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  // ACTIVE | QUARANTINED | ARCHIVED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var vaultDocumentVersions = pgTable("vault_document_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  documentId: uuid("document_id").references(() => vaultDocuments.id, { onDelete: "cascade" }).notNull(),
  versionNumber: integer("version_number").notNull().default(1),
  fileName: text("file_name").notNull(),
  detectedMimeType: varchar("detected_mime_type", { length: 120 }).notNull(),
  claimedMimeType: varchar("claimed_mime_type", { length: 120 }).notNull().default(""),
  fileSizeBytes: integer("file_size_bytes").notNull().default(0),
  sha256Checksum: varchar("sha256_checksum", { length: 64 }).notNull(),
  storageProvider: varchar("storage_provider", { length: 40 }).notNull().default("LOCAL_PRIVATE_ENCRYPTED"),
  storageObjectKey: text("storage_object_key").notNull(),
  storageGeneration: varchar("storage_generation", { length: 80 }),
  scanStatus: varchar("scan_status", { length: 40 }).notNull().default("QUARANTINED"),
  scannerEngine: varchar("scanner_engine", { length: 40 }).notNull().default("NONE_UNPROVISIONED"),
  scannedAt: timestamp("scanned_at", { withTimezone: true }),
  scannerEvidenceJson: jsonb("scanner_evidence_json").$type(),
  scanNotes: text("scan_notes").notNull().default(""),
  uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var vaultDocumentAccessLogs = pgTable("vault_document_access_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  documentId: uuid("document_id").references(() => vaultDocuments.id, { onDelete: "cascade" }).notNull(),
  versionNumber: integer("version_number").notNull().default(1),
  actorUserId: uuid("actor_user_id"),
  actorEmail: text("actor_email").notNull(),
  actorRole: varchar("actor_role", { length: 40 }).notNull(),
  action: varchar("action", { length: 40 }).notNull(),
  // UPLOAD | PREVIEW | DOWNLOAD | DOWNLOAD_DENIED | QUARANTINE | RELEASE_QUARANTINE | ARCHIVE | CLASSIFICATION_CHANGE
  ipAddress: varchar("ip_address", { length: 64 }).notNull().default(""),
  correlationId: varchar("correlation_id", { length: 64 }).notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var meetings = pgTable("meetings", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  meetingCode: varchar("meeting_code", { length: 40 }).notNull().unique(),
  titleLo: text("title_lo").notNull(),
  titleEn: text("title_en").notNull(),
  meetingType: varchar("meeting_type", { length: 30 }).notNull().default("DEPARTMENT"),
  scheduledStart: varchar("scheduled_start", { length: 40 }).notNull(),
  scheduledEnd: varchar("scheduled_end", { length: 40 }).notNull(),
  location: text("location").notNull(),
  meetingUrl: text("meeting_url").notNull().default(""),
  chairpersonName: text("chairperson_name").notNull(),
  attendeesText: text("attendees_text").notNull().default(""),
  agenda: text("agenda").notNull().default(""),
  minutes: text("minutes").notNull().default(""),
  actionItemsJson: jsonb("action_items_json").$type().notNull(),
  organizerUserId: uuid("organizer_user_id").references(() => users.id),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SCHEDULED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  recipientUserId: uuid("recipient_user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  category: varchar("category", { length: 30 }).notNull().default("SYSTEM"),
  severity: varchar("severity", { length: 20 }).notNull().default("INFO"),
  titleLo: text("title_lo").notNull(),
  titleEn: text("title_en").notNull(),
  messageLo: text("message_lo").notNull(),
  messageEn: text("message_en").notNull(),
  targetRoute: varchar("target_route", { length: 60 }).notNull().default("dashboard"),
  entityType: varchar("entity_type", { length: 60 }),
  entityId: text("entity_id"),
  isRead: boolean("is_read").notNull().default(false),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var organizationsRelations = relations(organizations, ({ many }) => ({
  offices: many(offices),
  departments: many(departments),
  users: many(users),
  userSessions: many(userSessions),
  securityRateLimits: many(securityRateLimits),
  securityEvents: many(securityEvents),
  employees: many(employees),
  workflowRequests: many(workflowRequests),
  approvalActions: many(approvalActions),
  auditLogs: many(auditLogs),
  correspondenceRecords: many(correspondenceRecords),
  vaultDocuments: many(vaultDocuments),
  vaultDocumentVersions: many(vaultDocumentVersions),
  vaultDocumentAccessLogs: many(vaultDocumentAccessLogs),
  meetings: many(meetings),
  notifications: many(notifications)
}));
var officesRelations = relations(offices, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [offices.organizationId],
    references: [organizations.id]
  }),
  employees: many(employees),
  assignments: many(employeeAssignments)
}));
var departmentsRelations = relations(departments, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [departments.organizationId],
    references: [organizations.id]
  }),
  primaryOffice: one(offices, {
    fields: [departments.officeId],
    references: [offices.id]
  }),
  employees: many(employees),
  assignments: many(employeeAssignments)
}));
var employeesRelations = relations(employees, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [employees.organizationId],
    references: [organizations.id]
  }),
  office: one(offices, {
    fields: [employees.officeId],
    references: [offices.id]
  }),
  department: one(departments, {
    fields: [employees.departmentId],
    references: [departments.id]
  }),
  assignments: many(employeeAssignments)
}));
var employeeAssignmentsRelations = relations(employeeAssignments, ({ one }) => ({
  employee: one(employees, {
    fields: [employeeAssignments.employeeId],
    references: [employees.id]
  }),
  office: one(offices, {
    fields: [employeeAssignments.officeId],
    references: [offices.id]
  }),
  department: one(departments, {
    fields: [employeeAssignments.departmentId],
    references: [departments.id]
  })
}));
var approvalActionsRelations = relations(approvalActions, ({ one }) => ({
  workflowRequest: one(workflowRequests, {
    fields: [approvalActions.workflowRequestId],
    references: [workflowRequests.id]
  })
}));
var notificationsRelations = relations(notifications, ({ one }) => ({
  recipient: one(users, {
    fields: [notifications.recipientUserId],
    references: [users.id]
  })
}));
var userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id]
  })
}));
var vaultDocumentVersionsRelations = relations(vaultDocumentVersions, ({ one }) => ({
  document: one(vaultDocuments, {
    fields: [vaultDocumentVersions.documentId],
    references: [vaultDocuments.id]
  })
}));
var vaultDocumentAccessLogsRelations = relations(vaultDocumentAccessLogs, ({ one }) => ({
  document: one(vaultDocuments, {
    fields: [vaultDocumentAccessLogs.documentId],
    references: [vaultDocuments.id]
  })
}));
var auditIntegrityCheckpoints = pgTable("audit_integrity_checkpoints", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  latestAuditId: uuid("latest_audit_id"),
  latestChainHash: varchar("latest_chain_hash", { length: 128 }).notNull(),
  chainedCount: integer("chained_count").notNull().default(0),
  signature: varchar("signature", { length: 128 }).notNull(),
  keyVersion: varchar("key_version", { length: 80 }).notNull(),
  backupVerificationRef: text("backup_verification_ref").notNull().default(""),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("VERIFIED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var positions = pgTable("positions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  code: varchar("code", { length: 40 }).notNull().unique(),
  titleLo: text("title_lo").notNull(),
  titleEn: text("title_en").notNull(),
  gradeLevel: varchar("grade_level", { length: 30 }).notNull().default("G1"),
  reportsToPositionId: uuid("reports_to_position_id"),
  headcountBudget: integer("headcount_budget").notNull().default(1),
  description: text("description").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var employmentContracts = pgTable("employment_contracts", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  positionId: uuid("position_id").references(() => positions.id),
  contractNo: varchar("contract_no", { length: 50 }).notNull().unique(),
  contractType: varchar("contract_type", { length: 30 }).notNull().default("PERMANENT"),
  // PERMANENT | FIXED_TERM | PROBATION | CONSULTANT
  startDate: varchar("start_date", { length: 20 }).notNull(),
  endDate: varchar("end_date", { length: 20 }),
  probationEndDate: varchar("probation_end_date", { length: 20 }),
  baseSalaryLak: numeric("base_salary_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  vaultDocumentId: uuid("vault_document_id").references(() => vaultDocuments.id),
  notes: text("notes").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  // DRAFT | ACTIVE | EXPIRING_SOON | EXPIRED | TERMINATED | RENEWED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var employeePrivateProfiles = pgTable("employee_private_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull().unique(),
  dateOfBirth: varchar("date_of_birth", { length: 20 }),
  gender: varchar("gender", { length: 20 }).notNull().default("UNSPECIFIED"),
  nationality: varchar("nationality", { length: 60 }).notNull().default("Lao"),
  nationalIdEncrypted: text("national_id_encrypted"),
  passportNoEncrypted: text("passport_no_encrypted"),
  socialSecurityNo: varchar("social_security_no", { length: 60 }).notNull().default(""),
  taxIdentificationNo: varchar("tax_identification_no", { length: 60 }).notNull().default(""),
  bankName: varchar("bank_name", { length: 120 }).notNull().default(""),
  bankAccountNoEncrypted: text("bank_account_no_encrypted"),
  bankAccountLast4: varchar("bank_account_last4", { length: 8 }).notNull().default(""),
  residentialAddress: text("residential_address").notNull().default(""),
  emergencyContactName: text("emergency_contact_name").notNull().default(""),
  emergencyContactRelation: varchar("emergency_contact_relation", { length: 60 }).notNull().default(""),
  emergencyContactPhone: varchar("emergency_contact_phone", { length: 40 }).notNull().default(""),
  educationSummary: text("education_summary").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var attendanceDevices = pgTable("attendance_devices", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  deviceCode: varchar("device_code", { length: 40 }).notNull().unique(),
  deviceName: text("device_name").notNull(),
  model: varchar("model", { length: 60 }).notNull().default("ZKTeco K50"),
  serialNumber: varchar("serial_number", { length: 80 }).notNull().default(""),
  lanIpAddress: varchar("lan_ip_address", { length: 64 }).notNull().default(""),
  lanPort: integer("lan_port").notNull().default(4370),
  agentEndpointUrl: text("agent_endpoint_url").notNull().default(""),
  syncMode: varchar("sync_mode", { length: 30 }).notNull().default("LOCAL_AGENT_PUSH"),
  // LOCAL_AGENT_PUSH | MANUAL_BATCH_IMPORT
  connectivityStatus: varchar("connectivity_status", { length: 30 }).notNull().default("BLOCKED"),
  // CONNECTED | BLOCKED | FAILED | OFFLINE
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
  lastError: text("last_error").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var attendanceDeviceMappings = pgTable("attendance_device_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  deviceId: uuid("device_id").references(() => attendanceDevices.id, { onDelete: "cascade" }).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  deviceUserPin: varchar("device_user_pin", { length: 60 }).notNull(),
  cardNumber: varchar("card_number", { length: 60 }).notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var attendanceImportBatches = pgTable("attendance_import_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  deviceId: uuid("device_id").references(() => attendanceDevices.id),
  batchCode: varchar("batch_code", { length: 50 }).notNull().unique(),
  sourceType: varchar("source_type", { length: 40 }).notNull().default("ZKTECO_AGENT"),
  // ZKTECO_AGENT | CSV_UPLOAD | SYNTHETIC_TEST
  totalRows: integer("total_rows").notNull().default(0),
  importedRows: integer("imported_rows").notNull().default(0),
  duplicateRows: integer("duplicate_rows").notNull().default(0),
  unmappedRows: integer("unmapped_rows").notNull().default(0),
  errorRows: integer("error_rows").notNull().default(0),
  summaryJson: jsonb("summary_json").$type(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("COMPLETED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var attendanceRawEvents = pgTable("attendance_raw_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  deviceId: uuid("device_id").references(() => attendanceDevices.id),
  batchId: uuid("batch_id").references(() => attendanceImportBatches.id),
  employeeId: uuid("employee_id").references(() => employees.id),
  deviceUserPin: varchar("device_user_pin", { length: 60 }).notNull(),
  sourceEventUid: varchar("source_event_uid", { length: 160 }).notNull().unique(),
  punchTimestamp: timestamp("punch_timestamp", { withTimezone: true }).notNull(),
  punchType: varchar("punch_type", { length: 20 }).notNull().default("CHECK_IN"),
  // CHECK_IN | CHECK_OUT | BREAK_OUT | BREAK_IN | OT_IN | OT_OUT
  verifyMethod: varchar("verify_method", { length: 30 }).notNull().default("FINGERPRINT"),
  // FINGERPRINT | FACE | CARD | PIN | WEB_PORTAL
  rawPayloadJson: jsonb("raw_payload_json").$type(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var shiftDefinitions = pgTable("shift_definitions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  code: varchar("code", { length: 30 }).notNull().unique(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  startTime: varchar("start_time", { length: 10 }).notNull(),
  // HH:mm in Asia/Vientiane
  endTime: varchar("end_time", { length: 10 }).notNull(),
  // HH:mm (may be < startTime for overnight)
  isOvernight: boolean("is_overnight").notNull().default(false),
  breakMinutes: integer("break_minutes").notNull().default(60),
  graceLateMinutes: integer("grace_late_minutes").notNull().default(15),
  graceEarlyLeaveMinutes: integer("grace_early_leave_minutes").notNull().default(10),
  standardWorkMinutes: integer("standard_work_minutes").notNull().default(480),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var shiftAssignments = pgTable("shift_assignments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  shiftId: uuid("shift_id").references(() => shiftDefinitions.id).notNull(),
  effectiveFrom: varchar("effective_from", { length: 20 }).notNull(),
  effectiveTo: varchar("effective_to", { length: 20 }),
  workDaysMask: varchar("work_days_mask", { length: 30 }).notNull().default("MON,TUE,WED,THU,FRI"),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var attendanceDailyRecords = pgTable("attendance_daily_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  shiftId: uuid("shift_id").references(() => shiftDefinitions.id),
  workDate: varchar("work_date", { length: 20 }).notNull(),
  // YYYY-MM-DD (Asia/Vientiane)
  firstCheckInAt: timestamp("first_check_in_at", { withTimezone: true }),
  lastCheckOutAt: timestamp("last_check_out_at", { withTimezone: true }),
  workedMinutes: integer("worked_minutes").notNull().default(0),
  lateMinutes: integer("late_minutes").notNull().default(0),
  earlyLeaveMinutes: integer("early_leave_minutes").notNull().default(0),
  overtimeMinutes: integer("overtime_minutes").notNull().default(0),
  attendanceState: varchar("attendance_state", { length: 30 }).notNull().default("PRESENT"),
  // PRESENT | LATE | EARLY_LEAVE | MISSING_CHECKOUT | ABSENT | ON_LEAVE | HOLIDAY | BUSINESS_TRIP
  sourceSummary: varchar("source_summary", { length: 60 }).notNull().default("ZKTECO"),
  isAdjusted: boolean("is_adjusted").notNull().default(false),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var attendanceAdjustments = pgTable("attendance_adjustments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  dailyRecordId: uuid("daily_record_id").references(() => attendanceDailyRecords.id, { onDelete: "cascade" }).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id).notNull(),
  adjustedCheckInAt: timestamp("adjusted_check_in_at", { withTimezone: true }),
  adjustedCheckOutAt: timestamp("adjusted_check_out_at", { withTimezone: true }),
  adjustedState: varchar("adjusted_state", { length: 30 }).notNull(),
  reason: text("reason").notNull(),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("APPLIED"),
  // PENDING | APPLIED | REJECTED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var holidayCalendars = pgTable("holiday_calendars", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id"),
  holidayDate: varchar("holiday_date", { length: 20 }).notNull(),
  year: integer("year").notNull(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  isPaidHoliday: boolean("is_paid_holiday").notNull().default(true),
  isNational: boolean("is_national").notNull().default(true),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var leaveTypes = pgTable("leave_types", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id"),
  departmentId: uuid("department_id"),
  code: varchar("code", { length: 30 }).notNull().unique(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  isPaid: boolean("is_paid").notNull().default(true),
  requiresAttachment: boolean("requires_attachment").notNull().default(false),
  allowHalfDay: boolean("allow_half_day").notNull().default(true),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var leavePolicies = pgTable("leave_policies", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  leaveTypeId: uuid("leave_type_id").references(() => leaveTypes.id, { onDelete: "cascade" }).notNull(),
  policyNameLo: text("policy_name_lo").notNull(),
  policyNameEn: text("policy_name_en").notNull(),
  effectiveFrom: varchar("effective_from", { length: 20 }).notNull(),
  effectiveTo: varchar("effective_to", { length: 20 }),
  annualEntitlementDays: numeric("annual_entitlement_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  accrualMethod: varchar("accrual_method", { length: 30 }).notNull().default("ANNUAL_UPFRONT"),
  // ANNUAL_UPFRONT | MONTHLY_ACCRUAL | PER_EVENT
  maxCarryForwardDays: numeric("max_carry_forward_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  minNoticeDays: integer("min_notice_days").notNull().default(0),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var leaveBalances = pgTable("leave_balances", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  leaveTypeId: uuid("leave_type_id").references(() => leaveTypes.id).notNull(),
  leaveYear: integer("leave_year").notNull(),
  entitledDays: numeric("entitled_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  carriedForwardDays: numeric("carried_forward_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  usedDays: numeric("used_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  pendingDays: numeric("pending_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  remainingDays: numeric("remaining_days", { precision: 6, scale: 2 }).notNull().default("0.00"),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var leaveRequests = pgTable("leave_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  requestCode: varchar("request_code", { length: 40 }).notNull().unique(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  requesterUserId: uuid("requester_user_id").references(() => users.id),
  leaveTypeId: uuid("leave_type_id").references(() => leaveTypes.id).notNull(),
  workflowRequestId: uuid("workflow_request_id").references(() => workflowRequests.id),
  startDate: varchar("start_date", { length: 20 }).notNull(),
  endDate: varchar("end_date", { length: 20 }).notNull(),
  totalDays: numeric("total_days", { precision: 6, scale: 2 }).notNull(),
  isHalfDay: boolean("is_half_day").notNull().default(false),
  reason: text("reason").notNull(),
  attachmentVaultDocId: uuid("attachment_vault_doc_id").references(() => vaultDocuments.id),
  decisionByUserId: uuid("decision_by_user_id").references(() => users.id),
  decisionReason: text("decision_reason"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SUBMITTED"),
  // DRAFT | SUBMITTED | APPROVED | REJECTED | CANCELLED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var leaveTransactions = pgTable("leave_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  leaveTypeId: uuid("leave_type_id").references(() => leaveTypes.id).notNull(),
  leaveRequestId: uuid("leave_request_id").references(() => leaveRequests.id),
  leaveYear: integer("leave_year").notNull(),
  txType: varchar("tx_type", { length: 30 }).notNull(),
  // ACCRUAL | DEDUCTION | REVERSAL | CARRY_FORWARD | MANUAL_ADJUSTMENT
  deltaDays: numeric("delta_days", { precision: 6, scale: 2 }).notNull(),
  reason: text("reason").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("POSTED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var overtimeRequests = pgTable("overtime_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  requestCode: varchar("request_code", { length: 40 }).notNull().unique(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  requesterUserId: uuid("requester_user_id").references(() => users.id),
  workflowRequestId: uuid("workflow_request_id").references(() => workflowRequests.id),
  workDate: varchar("work_date", { length: 20 }).notNull(),
  startTime: varchar("start_time", { length: 10 }).notNull(),
  endTime: varchar("end_time", { length: 10 }).notNull(),
  requestedHours: numeric("requested_hours", { precision: 6, scale: 2 }).notNull(),
  rateCategory: varchar("rate_category", { length: 40 }).notNull().default("WEEKDAY_OT"),
  // Configurable categories: WEEKDAY_OT | WEEKEND_OT | HOLIDAY_OT | NIGHT_OT
  rateMultiplier: numeric("rate_multiplier", { precision: 5, scale: 2 }).notNull().default("1.50"),
  reason: text("reason").notNull(),
  decisionByUserId: uuid("decision_by_user_id").references(() => users.id),
  decisionReason: text("decision_reason"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SUBMITTED"),
  // SUBMITTED | APPROVED | VERIFIED | REJECTED | CANCELLED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var overtimeRecords = pgTable("overtime_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  overtimeRequestId: uuid("overtime_request_id").references(() => overtimeRequests.id, { onDelete: "cascade" }).notNull().unique(),
  employeeId: uuid("employee_id").references(() => employees.id).notNull(),
  dailyRecordId: uuid("daily_record_id").references(() => attendanceDailyRecords.id),
  workDate: varchar("work_date", { length: 20 }).notNull(),
  approvedHours: numeric("approved_hours", { precision: 6, scale: 2 }).notNull(),
  actualAttendanceOtHours: numeric("actual_attendance_ot_hours", { precision: 6, scale: 2 }).notNull().default("0.00"),
  verifiedHours: numeric("verified_hours", { precision: 6, scale: 2 }).notNull(),
  rateCategory: varchar("rate_category", { length: 40 }).notNull(),
  rateMultiplier: numeric("rate_multiplier", { precision: 5, scale: 2 }).notNull(),
  verifiedByUserId: uuid("verified_by_user_id").references(() => users.id),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("VERIFIED"),
  // VERIFIED | PAID_IN_PAYROLL | VOIDED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var salaryStructures = pgTable("salary_structures", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  effectiveFrom: varchar("effective_from", { length: 20 }).notNull(),
  effectiveTo: varchar("effective_to", { length: 20 }),
  baseSalaryLak: numeric("base_salary_lak", { precision: 18, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).notNull().default("LAK"),
  payFrequency: varchar("pay_frequency", { length: 20 }).notNull().default("MONTHLY"),
  workingDaysPerMonth: integer("working_days_per_month").notNull().default(22),
  workingHoursPerDay: numeric("working_hours_per_day", { precision: 4, scale: 2 }).notNull().default("8.00"),
  ssoCapLak: numeric("sso_cap_lak", { precision: 18, scale: 2 }).notNull().default("4500000.00"),
  ssoEmployeeRatePercent: numeric("sso_employee_rate_percent", { precision: 5, scale: 2 }).notNull().default("5.50"),
  ssoEmployerRatePercent: numeric("sso_employer_rate_percent", { precision: 5, scale: 2 }).notNull().default("6.00"),
  isCurrent: boolean("is_current").notNull().default(true),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var salaryComponents = pgTable("salary_components", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  salaryStructureId: uuid("salary_structure_id").references(() => salaryStructures.id, { onDelete: "cascade" }).notNull(),
  componentCode: varchar("component_code", { length: 40 }).notNull(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  componentType: varchar("component_type", { length: 20 }).notNull(),
  // ALLOWANCE | BONUS | DEDUCTION
  amountLak: numeric("amount_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  isTaxable: boolean("is_taxable").notNull().default(true),
  isSsoEligible: boolean("is_sso_eligible").notNull().default(false),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var payrollPeriods = pgTable("payroll_periods", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id"),
  periodCode: varchar("period_code", { length: 20 }).notNull().unique(),
  // e.g., 2026-11
  periodYear: integer("period_year").notNull(),
  periodMonth: integer("period_month").notNull(),
  startDate: varchar("start_date", { length: 20 }).notNull(),
  endDate: varchar("end_date", { length: 20 }).notNull(),
  cutoffDate: varchar("cutoff_date", { length: 20 }).notNull(),
  payDate: varchar("pay_date", { length: 20 }).notNull(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("OPEN"),
  // OPEN | LOCKED | CLOSED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var payrollRuns = pgTable("payroll_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  payrollPeriodId: uuid("payroll_period_id").references(() => payrollPeriods.id).notNull(),
  runCode: varchar("run_code", { length: 40 }).notNull().unique(),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull().unique(),
  employeeCount: integer("employee_count").notNull().default(0),
  totalGrossLak: numeric("total_gross_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  totalDeductionsLak: numeric("total_deductions_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  totalTaxLak: numeric("total_tax_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  totalSsoEmployeeLak: numeric("total_sso_employee_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  totalSsoEmployerLak: numeric("total_sso_employer_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  totalNetLak: numeric("total_net_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  taxPolicySnapshotJson: jsonb("tax_policy_snapshot_json").$type(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id),
  hrReviewedByUserId: uuid("hr_reviewed_by_user_id").references(() => users.id),
  hrReviewedAt: timestamp("hr_reviewed_at", { withTimezone: true }),
  financeReviewedByUserId: uuid("finance_reviewed_by_user_id").references(() => users.id),
  financeReviewedAt: timestamp("finance_reviewed_at", { withTimezone: true }),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  finalizedByUserId: uuid("finalized_by_user_id").references(() => users.id),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }),
  paidByUserId: uuid("paid_by_user_id").references(() => users.id),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  financeJournalPayloadJson: jsonb("finance_journal_payload_json").$type(),
  notes: text("notes").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("DRAFT"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var payrollItems = pgTable("payroll_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  payrollRunId: uuid("payroll_run_id").references(() => payrollRuns.id, { onDelete: "cascade" }).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id).notNull(),
  payslipNo: varchar("payslip_no", { length: 50 }).notNull().unique(),
  baseSalaryLak: numeric("base_salary_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  allowancesLak: numeric("allowances_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  overtimeLak: numeric("overtime_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  bonusLak: numeric("bonus_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  grossPayLak: numeric("gross_pay_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  absenceDeductionLak: numeric("absence_deduction_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  otherDeductionsLak: numeric("other_deductions_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  ssoEmployeeLak: numeric("sso_employee_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  ssoEmployerLak: numeric("sso_employer_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  taxableIncomeLak: numeric("taxable_income_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  incomeTaxLak: numeric("income_tax_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  totalDeductionsLak: numeric("total_deductions_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  netPayLak: numeric("net_pay_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  workedDays: numeric("worked_days", { precision: 5, scale: 2 }).notNull().default("0.00"),
  unpaidLeaveDays: numeric("unpaid_leave_days", { precision: 5, scale: 2 }).notNull().default("0.00"),
  verifiedOtHours: numeric("verified_ot_hours", { precision: 6, scale: 2 }).notNull().default("0.00"),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("CALCULATED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var payrollItemDetails = pgTable("payroll_item_details", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  payrollItemId: uuid("payroll_item_id").references(() => payrollItems.id, { onDelete: "cascade" }).notNull(),
  lineCode: varchar("line_code", { length: 40 }).notNull(),
  labelLo: text("label_lo").notNull(),
  labelEn: text("label_en").notNull(),
  lineType: varchar("line_type", { length: 20 }).notNull(),
  // EARNING | DEDUCTION | TAX | SSO_EMPLOYEE | SSO_EMPLOYER
  amountLak: numeric("amount_lak", { precision: 18, scale: 2 }).notNull(),
  formulaNotes: text("formula_notes").notNull().default(""),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var payrollAdjustments = pgTable("payroll_adjustments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  payrollRunId: uuid("payroll_run_id").references(() => payrollRuns.id, { onDelete: "cascade" }).notNull(),
  payrollItemId: uuid("payroll_item_id").references(() => payrollItems.id),
  employeeId: uuid("employee_id").references(() => employees.id).notNull(),
  adjustmentType: varchar("adjustment_type", { length: 30 }).notNull(),
  // RETRO_EARNING | RETRO_DEDUCTION | TAX_CORRECTION | BONUS_CORRECTION
  deltaAmountLak: numeric("delta_amount_lak", { precision: 18, scale: 2 }).notNull(),
  reason: text("reason").notNull(),
  appliedInPeriodId: uuid("applied_in_period_id").references(() => payrollPeriods.id),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("RECORDED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var performanceCycles = pgTable("performance_cycles", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id"),
  cycleCode: varchar("cycle_code", { length: 40 }).notNull().unique(),
  nameLo: text("name_lo").notNull(),
  nameEn: text("name_en").notNull(),
  cycleYear: integer("cycle_year").notNull(),
  startDate: varchar("start_date", { length: 20 }).notNull(),
  endDate: varchar("end_date", { length: 20 }).notNull(),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("OPEN"),
  // DRAFT | OPEN | CLOSED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var performanceEvaluations = pgTable("performance_evaluations", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  cycleId: uuid("cycle_id").references(() => performanceCycles.id, { onDelete: "cascade" }).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  evaluatorUserId: uuid("evaluator_user_id").references(() => users.id),
  kpiGoalsJson: jsonb("kpi_goals_json").$type().notNull(),
  selfScore: numeric("self_score", { precision: 5, scale: 2 }),
  supervisorScore: numeric("supervisor_score", { precision: 5, scale: 2 }),
  finalScore: numeric("final_score", { precision: 5, scale: 2 }),
  ratingBand: varchar("rating_band", { length: 30 }).notNull().default("PENDING"),
  selfAssessmentNotes: text("self_assessment_notes").notNull().default(""),
  supervisorComments: text("supervisor_comments").notNull().default(""),
  hrReviewComments: text("hr_review_comments").notNull().default(""),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SELF_ASSESSMENT"),
  // SELF_ASSESSMENT | SUPERVISOR_REVIEW | HR_REVIEW | ACKNOWLEDGED | COMPLETED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var trainingPrograms = pgTable("training_programs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id),
  departmentId: uuid("department_id").references(() => departments.id),
  programCode: varchar("program_code", { length: 40 }).notNull().unique(),
  titleLo: text("title_lo").notNull(),
  titleEn: text("title_en").notNull(),
  provider: text("provider").notNull(),
  category: varchar("category", { length: 40 }).notNull().default("TECHNICAL"),
  // TECHNICAL | SAFETY | COMPLIANCE | LEADERSHIP | FINANCE
  startDate: varchar("start_date", { length: 20 }).notNull(),
  endDate: varchar("end_date", { length: 20 }).notNull(),
  durationHours: numeric("duration_hours", { precision: 6, scale: 2 }).notNull().default("8.00"),
  costPerSeatLak: numeric("cost_per_seat_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  location: text("location").notNull().default("VTE-HQ"),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SCHEDULED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var trainingRecords = pgTable("training_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  programId: uuid("program_id").references(() => trainingPrograms.id, { onDelete: "cascade" }).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  completionStatus: varchar("completion_status", { length: 30 }).notNull().default("ENROLLED"),
  // ENROLLED | IN_PROGRESS | COMPLETED | FAILED | CANCELLED
  scorePercent: numeric("score_percent", { precision: 5, scale: 2 }),
  certificateNo: varchar("certificate_no", { length: 80 }).notNull().default(""),
  certificateVaultDocId: uuid("certificate_vault_doc_id").references(() => vaultDocuments.id),
  completedDate: varchar("completed_date", { length: 20 }),
  expiryDate: varchar("expiry_date", { length: 20 }),
  costLak: numeric("cost_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var welfareRequests = pgTable("welfare_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  requestCode: varchar("request_code", { length: 40 }).notNull().unique(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  requesterUserId: uuid("requester_user_id").references(() => users.id),
  workflowRequestId: uuid("workflow_request_id").references(() => workflowRequests.id),
  benefitType: varchar("benefit_type", { length: 40 }).notNull(),
  // MEDICAL | HOUSING | EDUCATION | EMERGENCY_GRANT | UNIFORM | BEREAVEMENT
  amountLak: numeric("amount_lak", { precision: 18, scale: 2 }).notNull(),
  requestDate: varchar("request_date", { length: 20 }).notNull(),
  description: text("description").notNull(),
  attachmentVaultDocId: uuid("attachment_vault_doc_id").references(() => vaultDocuments.id),
  decisionByUserId: uuid("decision_by_user_id").references(() => users.id),
  decisionReason: text("decision_reason"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SUBMITTED"),
  // SUBMITTED | APPROVED | REJECTED | DISBURSED | CANCELLED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var businessTripRequests = pgTable("business_trip_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  officeId: uuid("office_id").references(() => offices.id).notNull(),
  departmentId: uuid("department_id").references(() => departments.id).notNull(),
  requestCode: varchar("request_code", { length: 40 }).notNull().unique(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
  requesterUserId: uuid("requester_user_id").references(() => users.id),
  workflowRequestId: uuid("workflow_request_id").references(() => workflowRequests.id),
  destination: text("destination").notNull(),
  destinationOfficeId: uuid("destination_office_id").references(() => offices.id),
  purpose: text("purpose").notNull(),
  departureDate: varchar("departure_date", { length: 20 }).notNull(),
  returnDate: varchar("return_date", { length: 20 }).notNull(),
  estimatedExpenseLak: numeric("estimated_expense_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  actualExpenseLak: numeric("actual_expense_lak", { precision: 18, scale: 2 }),
  perDiemLak: numeric("per_diem_lak", { precision: 18, scale: 2 }).notNull().default("0.00"),
  transportMode: varchar("transport_mode", { length: 40 }).notNull().default("COMPANY_VEHICLE"),
  decisionByUserId: uuid("decision_by_user_id").references(() => users.id),
  decisionReason: text("decision_reason"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  updatedBy: uuid("updated_by"),
  status: varchar("status", { length: 30 }).notNull().default("SUBMITTED"),
  // SUBMITTED | APPROVED | IN_PROGRESS | COMPLETED | REJECTED | CANCELLED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  version: integer("version").notNull().default(1)
});
var zktecoAgents = pgTable(
  "zkteco_agents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
    officeId: uuid("office_id").references(() => offices.id).notNull(),
    agentCode: varchar("agent_code", { length: 60 }).notNull().unique(),
    agentName: varchar("agent_name", { length: 160 }).notNull(),
    authorizedDeviceIdsJson: jsonb("authorized_device_ids_json").$type().notNull().default([]),
    credentialKeyId: varchar("credential_key_id", { length: 60 }).notNull(),
    secretEncrypted: text("secret_encrypted").notNull(),
    previousCredentialKeyId: varchar("previous_credential_key_id", { length: 60 }),
    previousSecretEncrypted: text("previous_secret_encrypted"),
    previousSecretExpiresAt: timestamp("previous_secret_expires_at", { withTimezone: true }),
    allowedCidr: varchar("allowed_cidr", { length: 120 }).notNull().default(""),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revocationReason: text("revocation_reason").notNull().default(""),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    status: varchar("status", { length: 30 }).notNull().default("ACTIVE"),
    // ACTIVE | ROTATING | REVOKED | EXPIRED
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    version: integer("version").notNull().default(1)
  },
  (table) => [index("idx_zkteco_agents_org_office").on(table.organizationId, table.officeId, table.status)]
);
var zktecoAgentNonces = pgTable(
  "zkteco_agent_nonces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
    agentId: uuid("agent_id").references(() => zktecoAgents.id, { onDelete: "cascade" }).notNull(),
    nonce: varchar("nonce", { length: 128 }).notNull(),
    requestTimestampSec: integer("request_timestamp_sec").notNull(),
    bodySha256: varchar("body_sha256", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("uq_zkteco_agent_nonce").on(table.agentId, table.nonce),
    index("idx_zkteco_agent_nonces_expires_at").on(table.expiresAt)
  ]
);

// src/db/index.ts
function buildSecurePgPoolConfig(env = process.env) {
  const transport = evaluateDatabaseTransportSecurity(env);
  const isProd = isProductionEnvironment(env);
  if (transport.mode === "INVALID_INSECURE_TLS") {
    throw new SecurityConfigurationError("DB_INSECURE_TLS_FORBIDDEN", transport.detail, [transport.detail]);
  }
  if (isProd && !transport.approvedForProduction) {
    throw new SecurityConfigurationError(
      "DB_PRODUCTION_TRANSPORT_UNAPPROVED",
      `Refusing unapproved production database transport: ${transport.detail}`,
      [transport.detail]
    );
  }
  const host = (env.DB_SOCKET_PATH || env.SQL_HOST || "").trim() || void 0;
  const port = env.SQL_PORT ? Number(env.SQL_PORT) : void 0;
  let ssl = void 0;
  if (transport.mode === "TLS_VERIFIED") {
    let ca;
    if (env.DB_SSL_CA_CERT?.trim()) {
      ca = env.DB_SSL_CA_CERT.replace(/\\n/g, "\n");
    } else if (env.DB_SSL_CA_FILE?.trim()) {
      ca = fs2.readFileSync(env.DB_SSL_CA_FILE.trim(), "utf8");
    }
    ssl = {
      rejectUnauthorized: true,
      ...ca ? { ca } : {}
    };
  }
  const poolConfig = {
    host,
    ...port && Number.isInteger(port) ? { port } : {},
    user: env.SQL_USER,
    password: env.SQL_PASSWORD,
    database: env.SQL_DB_NAME,
    ...ssl ? { ssl } : {},
    max: Number(env.DB_POOL_MAX) || 10,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 15e3,
    statement_timeout: 15e3
  };
  return { poolConfig, transport };
}
function getDatabaseTransportStatus(env = process.env) {
  return evaluateDatabaseTransportSecurity(env);
}
var createPool = () => {
  if (!global._postgresPool) {
    const { poolConfig } = buildSecurePgPoolConfig(process.env);
    global._postgresPool = new Pool(poolConfig);
    global._postgresPool.on("error", (err) => {
      console.error("[LHSE DB] Unexpected error on idle PostgreSQL pool client:", err.message);
    });
  }
  return global._postgresPool;
};
var pool = createPool();
var db = drizzle(pool, { schema: schema_exports });

// src/phase1/securityPolicy.ts
import crypto from "crypto";

// src/phase0/policyEngine.ts
var ROLE_DEFINITIONS = [
  {
    code: "EMPLOYEE",
    nameLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0E97\u0EBB\u0EC8\u0EA7\u0EC4\u0E9B",
    nameEn: "Employee",
    isPrivileged: false,
    defaultScope: "SELF",
    permissions: ["employee.read.self", "attendance.read.self", "leave.create", "procurement.request"]
  },
  {
    code: "DEPT_MANAGER",
    nameLo: "\u0EAB\u0EBB\u0EA7\u0EDC\u0EC9\u0EB2\u0E9E\u0EB0\u0EC1\u0E99\u0E81",
    nameEn: "Department Manager",
    isPrivileged: false,
    defaultScope: "DEPT_OFFICE",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "attendance.read.self",
      "attendance.correct",
      "leave.create",
      "leave.approve.department",
      "procurement.request",
      "procurement.approve"
    ]
  },
  {
    code: "HR_OFFICER",
    nameLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99 HR",
    nameEn: "HR Officer",
    isPrivileged: false,
    defaultScope: "ORG",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "employee.manage",
      "attendance.read.self",
      "attendance.correct",
      "leave.create"
    ]
  },
  {
    code: "HR_MANAGER",
    nameLo: "\u0E9C\u0EB9\u0EC9\u0E88\u0EB1\u0E94\u0E81\u0EB2\u0E99 HR",
    nameEn: "HR Manager",
    isPrivileged: true,
    defaultScope: "ORG",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "employee.manage",
      "attendance.read.self",
      "attendance.correct",
      "leave.create",
      "leave.approve.department",
      "payroll.prepare",
      "document.read.confidential"
    ]
  },
  {
    code: "PAYROLL_OFFICER",
    nameLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99",
    nameEn: "Payroll Officer",
    isPrivileged: true,
    defaultScope: "ORG",
    permissions: ["employee.read.self", "attendance.read.self", "leave.create", "payroll.prepare"]
  },
  {
    code: "FINANCE_OFFICER",
    nameLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0E9A\u0EB1\u0E99\u0E8A\u0EB5-\u0E81\u0EB2\u0E99\u0EC0\u0E87\u0EB4\u0E99",
    nameEn: "Finance Officer",
    isPrivileged: false,
    defaultScope: "ORG",
    permissions: ["employee.read.self", "attendance.read.self", "leave.create", "finance.read"]
  },
  {
    code: "FINANCE_MANAGER",
    nameLo: "\u0E9C\u0EB9\u0EC9\u0E88\u0EB1\u0E94\u0E81\u0EB2\u0E99\u0E9A\u0EB1\u0E99\u0E8A\u0EB5-\u0E81\u0EB2\u0E99\u0EC0\u0E87\u0EB4\u0E99",
    nameEn: "Finance Manager",
    isPrivileged: true,
    defaultScope: "ORG",
    permissions: [
      "employee.read.self",
      "attendance.read.self",
      "leave.create",
      "finance.read",
      "finance.post",
      "payroll.approve",
      "procurement.approve",
      "document.read.confidential"
    ]
  },
  {
    code: "FLY_ASH_SUPERVISOR",
    nameLo: "\u0EAB\u0EBB\u0EA7\u0EDC\u0EC9\u0EB2\u0EDC\u0EC9\u0EB2\u0E87\u0EB2\u0E99\u0E82\u0EB5\u0EC9\u0EC0\u0E97\u0EBB\u0EC8\u0EB2\u0EA5\u0EAD\u0E8D (\u0EAB\u0EBB\u0E87\u0EAA\u0EB2)",
    nameEn: "Fly Ash Site Supervisor (Hongsa)",
    isPrivileged: false,
    defaultScope: "DEPT_OFFICE",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "attendance.read.self",
      "attendance.correct",
      "leave.create",
      "leave.approve.department",
      "flyash.operate",
      "flyash.approve"
    ]
  },
  {
    code: "PROCUREMENT_OFFICER",
    nameLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0E88\u0EB1\u0E94\u0E8A\u0EB7\u0EC9",
    nameEn: "Procurement Officer",
    isPrivileged: false,
    defaultScope: "ORG",
    permissions: ["employee.read.self", "attendance.read.self", "leave.create", "procurement.request"]
  },
  {
    code: "PROJECT_MANAGER",
    nameLo: "\u0E9C\u0EB9\u0EC9\u0E88\u0EB1\u0E94\u0E81\u0EB2\u0E99\u0EC2\u0E84\u0E87\u0E81\u0EB2\u0E99",
    nameEn: "Project Manager",
    isPrivileged: false,
    defaultScope: "DEPT_OFFICE",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "attendance.read.self",
      "leave.create",
      "procurement.request"
    ]
  },
  {
    code: "EXECUTIVE_MD",
    nameLo: "\u0E9C\u0EB9\u0EC9\u0EAD\u0EB3\u0E99\u0EA7\u0E8D\u0E81\u0EB2\u0E99 / \u0E9C\u0EB9\u0EC9\u0E9A\u0ECD\u0EA5\u0EB4\u0EAB\u0EB2\u0E99\u0EA5\u0EB0\u0E94\u0EB1\u0E9A\u0EAA\u0EB9\u0E87",
    nameEn: "Executive / Managing Director",
    isPrivileged: true,
    defaultScope: "ORG",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "attendance.read.self",
      "leave.approve.department",
      "payroll.approve",
      "finance.read",
      "procurement.approve",
      "flyash.approve",
      "document.read.confidential",
      "audit.read"
    ]
  },
  {
    code: "INTERNAL_AUDITOR",
    nameLo: "\u0E9C\u0EB9\u0EC9\u0E81\u0EA7\u0E94\u0EAA\u0EAD\u0E9A\u0E9E\u0EB2\u0E8D\u0EC3\u0E99",
    nameEn: "Internal Auditor",
    isPrivileged: true,
    defaultScope: "ORG",
    permissions: [
      "employee.read.self",
      "employee.read.department",
      "attendance.read.self",
      "finance.read",
      "document.read.confidential",
      "audit.read",
      "audit.manage"
    ]
  },
  {
    code: "SUPER_ADMIN",
    nameLo: "\u0E9C\u0EB9\u0EC9\u0E94\u0EB9\u0EC1\u0EA5\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0EAA\u0EB9\u0E87\u0EAA\u0EB8\u0E94",
    nameEn: "Super Admin",
    isPrivileged: true,
    defaultScope: "ORG",
    permissions: ["employee.read.self", "attendance.read.self", "system.manage"]
  }
];

// src/phase0/workflowEngine.ts
var WORKFLOW_TRANSITIONS = [
  {
    from: "DRAFT",
    to: "SUBMITTED",
    action: "SUBMIT",
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmSubmit",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAA\u0EC9\u0EB2\u0E87\u0E84\u0EB3\u0E82\u0ECD \u0EAB\u0EBC\u0EB7 \u0E9C\u0EB9\u0EC9\u0EC4\u0E94\u0EC9\u0EAE\u0EB1\u0E9A\u0EA1\u0EAD\u0E9A\u0EDD\u0EB2\u0E8D",
    actorRuleEn: "Requester or delegated creator"
  },
  {
    from: "DRAFT",
    to: "CANCELLED",
    action: "CANCEL",
    requiresReason: false,
    requiresIdempotencyKey: false,
    sweetAlertHelper: "confirmCancel",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAA\u0EC9\u0EB2\u0E87\u0E84\u0EB3\u0E82\u0ECD",
    actorRuleEn: "Requester (owner)"
  },
  {
    from: "SUBMITTED",
    to: "UNDER_REVIEW",
    action: "CLAIM_REVIEW",
    requiresReason: false,
    requiresIdempotencyKey: false,
    sweetAlertHelper: "showLoading",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0E9E\u0EB4\u0E88\u0EB2\u0EA5\u0EB0\u0E99\u0EB2\u0E97\u0EB5\u0EC8\u0E96\u0EB7\u0E81\u0EA1\u0EAD\u0E9A\u0EDD\u0EB2\u0E8D \u0EAB\u0EBC\u0EB7 \u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0EAD\u0EB1\u0E94\u0E95\u0EB0\u0EC2\u0E99\u0EA1\u0EB1\u0E94",
    actorRuleEn: "Assigned reviewer or automatic queue routing"
  },
  {
    from: "SUBMITTED",
    to: "CANCELLED",
    action: "CANCEL",
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmCancel",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAA\u0EC9\u0EB2\u0E87\u0E84\u0EB3\u0E82\u0ECD (\u0E81\u0EC8\u0EAD\u0E99\u0E81\u0EB2\u0E99\u0E9E\u0EB4\u0E88\u0EB2\u0EA5\u0EB0\u0E99\u0EB2\u0EAA\u0EB3\u0EC0\u0EA5\u0EB1\u0E94)",
    actorRuleEn: "Requester before review completes"
  },
  {
    from: "UNDER_REVIEW",
    to: "APPROVED",
    action: "APPROVE",
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmApprove",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94\u0E97\u0EB5\u0EC8\u0EA1\u0EB5\u0EAA\u0EB4\u0E94 (\u0E81\u0EA7\u0E94\u0EAA\u0EAD\u0E9A SoD \u0EC1\u0EA5\u0EC9\u0EA7)",
    actorRuleEn: "Authorized approver (SoD verified)"
  },
  {
    from: "UNDER_REVIEW",
    to: "RETURNED",
    action: "RETURN",
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmReject",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94\u0E97\u0EB5\u0EC8\u0EA1\u0EB5\u0EAA\u0EB4\u0E94",
    actorRuleEn: "Authorized reviewer"
  },
  {
    from: "UNDER_REVIEW",
    to: "REJECTED",
    action: "REJECT",
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmReject",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94\u0E97\u0EB5\u0EC8\u0EA1\u0EB5\u0EAA\u0EB4\u0E94",
    actorRuleEn: "Authorized reviewer"
  },
  {
    from: "UNDER_REVIEW",
    to: "EXPIRED",
    action: "EXPIRE",
    requiresReason: false,
    requiresIdempotencyKey: false,
    sweetAlertHelper: "showWarning",
    actorRuleLo: "\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0E95\u0EB4\u0E94\u0E95\u0EB2\u0EA1 SLA \u0EAD\u0EB1\u0E94\u0E95\u0EB0\u0EC2\u0E99\u0EA1\u0EB1\u0E94",
    actorRuleEn: "Workflow SLA scheduler"
  },
  {
    from: "RETURNED",
    to: "SUBMITTED",
    action: "RESUBMIT",
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmSubmit",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAA\u0EC9\u0EB2\u0E87\u0E84\u0EB3\u0E82\u0ECD (\u0EAB\u0EBC\u0EB1\u0E87\u0EC1\u0E81\u0EC9\u0EC4\u0E82\u0EC1\u0EA5\u0EC9\u0EA7)",
    actorRuleEn: "Requester after revision"
  },
  {
    from: "RETURNED",
    to: "CANCELLED",
    action: "CANCEL",
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmCancel",
    actorRuleLo: "\u0E9C\u0EB9\u0EC9\u0EAA\u0EC9\u0EB2\u0E87\u0E84\u0EB3\u0E82\u0ECD",
    actorRuleEn: "Requester (owner)"
  },
  {
    from: "APPROVED",
    to: "COMPLETED",
    action: "COMPLETE",
    requiresReason: false,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "showSuccess",
    actorRuleLo: "Domain Service \u0E97\u0EB5\u0EC8\u0E94\u0EB3\u0EC0\u0E99\u0EB5\u0E99\u0E81\u0EB2\u0E99 (\u0EC0\u0E8A\u0EB1\u0EC8\u0E99 Post GL / \u0E88\u0EC8\u0EB2\u0E8D\u0EC0\u0E87\u0EB4\u0E99 / GRN)",
    actorRuleEn: "Fulfilling domain service (GL Post / Payment / GRN)"
  },
  {
    from: "APPROVED",
    to: "CANCELLED",
    action: "PRIVILEGED_CANCEL",
    requiresReason: true,
    requiresIdempotencyKey: true,
    sweetAlertHelper: "confirmCancel",
    actorRuleLo: "\u0EAA\u0EB4\u0E94\u0E9E\u0EB4\u0EC0\u0EAA\u0E94 Override (\u0E9A\u0EB1\u0E99\u0E97\u0EB6\u0E81 Audit \u0E9A\u0EB1\u0E87\u0E84\u0EB1\u0E9A)",
    actorRuleEn: "Authorized privileged override (audited)"
  }
];
function validateWorkflowTransition(input) {
  const rule = WORKFLOW_TRANSITIONS.find((t) => t.from === input.from && t.to === input.to);
  if (!rule) {
    return {
      valid: false,
      errorCode: "INVALID_TRANSITION",
      messageLo: `\u0E9A\u0ECD\u0EC8\u0EAD\u0EB0\u0E99\u0EB8\u0E8D\u0EB2\u0E94\u0EC3\u0EAB\u0EC9\u0E9B\u0EC8\u0EBD\u0E99\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0\u0E88\u0EB2\u0E81 ${input.from} \u0EC4\u0E9B ${input.to}`,
      messageEn: `Invalid workflow transition from ${input.from} to ${input.to}.`
    };
  }
  if (rule.requiresReason && (!input.reason || input.reason.trim().length < 5)) {
    return {
      valid: false,
      errorCode: "REASON_REQUIRED",
      matchedRule: rule,
      messageLo: `\u0E95\u0EC9\u0EAD\u0E87\u0EA5\u0EB0\u0E9A\u0EB8\u0EC0\u0EAB\u0E94\u0E9C\u0EBB\u0E99\u0EA2\u0EC8\u0EB2\u0E87\u0EDC\u0EC9\u0EAD\u0E8D 5 \u0E95\u0EBB\u0EA7\u0EAD\u0EB1\u0E81\u0EAA\u0EAD\u0E99\u0EAA\u0EB3\u0EA5\u0EB1\u0E9A\u0E81\u0EB2\u0E99\u0E9B\u0EC8\u0EBD\u0E99\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0 ${rule.action}`,
      messageEn: `A reason of at least 5 characters is mandatory for ${rule.action}.`
    };
  }
  if (rule.requiresIdempotencyKey && (!input.idempotencyKey || input.idempotencyKey.trim().length === 0)) {
    return {
      valid: false,
      errorCode: "IDEMPOTENCY_KEY_REQUIRED",
      matchedRule: rule,
      messageLo: `\u0E95\u0EC9\u0EAD\u0E87\u0EA1\u0EB5 Idempotency-Key \u0EAA\u0EB3\u0EA5\u0EB1\u0E9A\u0E81\u0EB2\u0E99\u0E94\u0EB3\u0EC0\u0E99\u0EB5\u0E99\u0E81\u0EB2\u0E99 ${rule.action} \u0EC0\u0E9E\u0EB7\u0EC8\u0EAD\u0E9B\u0EC9\u0EAD\u0E87\u0E81\u0EB1\u0E99\u0E81\u0EB2\u0E99\u0E81\u0EBB\u0E94\u0E8A\u0EC9\u0EB3`,
      messageEn: `An Idempotency-Key is required for ${rule.action} to prevent duplicate execution.`
    };
  }
  return {
    valid: true,
    matchedRule: rule,
    messageLo: `\u0E96\u0EB7\u0E81\u0E95\u0EC9\u0EAD\u0E87: \u0EAD\u0EB0\u0E99\u0EB8\u0E8D\u0EB2\u0E94 ${input.from} \u2192 ${input.to} (${rule.action}) \u0E9C\u0EC8\u0EB2\u0E99 ${rule.sweetAlertHelper}`,
    messageEn: `Valid transition: ${input.from} \u2192 ${input.to} (${rule.action}) via ${rule.sweetAlertHelper}.`
  };
}

// src/phase1/domainLogic.ts
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var DECIMAL_LAK_RE = /^\d{1,15}(\.\d{1,2})?$/;
function validateTransferInput(input) {
  if (!ISO_DATE_RE.test(input.effectiveDate)) {
    return {
      valid: false,
      errorLo: "\u0EA7\u0EB1\u0E99\u0E97\u0EB5\u0EA1\u0EB5\u0E9C\u0EBB\u0E99\u0E9A\u0EB1\u0E87\u0E84\u0EB1\u0E9A\u0EC3\u0E8A\u0EC9\u0E95\u0EC9\u0EAD\u0E87\u0EC0\u0E9B\u0EB1\u0E99\u0EAE\u0EB9\u0E9A\u0EC1\u0E9A\u0E9A YYYY-MM-DD",
      errorEn: "Effective date must use YYYY-MM-DD format."
    };
  }
  if (input.reason.trim().length < 5) {
    return {
      valid: false,
      errorLo: "\u0E81\u0EB0\u0EA5\u0EB8\u0E99\u0EB2\u0EA5\u0EB0\u0E9A\u0EB8\u0EC0\u0EAB\u0E94\u0E9C\u0EBB\u0E99\u0E81\u0EB2\u0E99\u0E9B\u0EC8\u0EBD\u0E99\u0EC1\u0E9B\u0E87\u0EA2\u0EC8\u0EB2\u0E87\u0EDC\u0EC9\u0EAD\u0E8D 5 \u0E95\u0EBB\u0EA7\u0EAD\u0EB1\u0E81\u0EAA\u0EAD\u0E99",
      errorEn: "Please provide a transfer reason of at least 5 characters."
    };
  }
  const officeChanged = input.currentOfficeId !== input.nextOfficeId;
  const deptChanged = input.currentDepartmentId !== input.nextDepartmentId;
  const positionChanged = input.currentPositionLo.trim() !== input.nextPositionLo.trim() || input.currentPositionEn.trim() !== input.nextPositionEn.trim();
  const managerChanged = (input.currentReportingManagerId ?? null) !== (input.nextReportingManagerId ?? null);
  if (!officeChanged && !deptChanged && !positionChanged && !managerChanged) {
    return {
      valid: false,
      errorLo: "\u0E95\u0EC9\u0EAD\u0E87\u0EA1\u0EB5\u0E81\u0EB2\u0E99\u0E9B\u0EC8\u0EBD\u0E99\u0EC1\u0E9B\u0E87\u0EA2\u0EC8\u0EB2\u0E87\u0EDC\u0EC9\u0EAD\u0E8D 1 \u0EA5\u0EB2\u0E8D\u0E81\u0EB2\u0E99 (\u0EAB\u0EC9\u0EAD\u0E87\u0E81\u0EB2\u0E99, \u0E9E\u0EB0\u0EC1\u0E99\u0E81, \u0E95\u0EB3\u0EC1\u0EDC\u0EC8\u0E87 \u0EAB\u0EBC\u0EB7 \u0E9C\u0EB9\u0EC9\u0E9A\u0EB1\u0E87\u0E84\u0EB1\u0E9A\u0E9A\u0EB1\u0E99\u0E8A\u0EB2)",
      errorEn: "At least one field (office, department, position, or manager) must change."
    };
  }
  let changeType = "POSITION_CHANGE";
  if (officeChanged) changeType = "OFFICE_TRANSFER";
  else if (deptChanged) changeType = "DEPT_REASSIGNMENT";
  else if (positionChanged) changeType = "POSITION_CHANGE";
  else if (managerChanged) changeType = "MANAGER_CHANGE";
  return { valid: true, changeType };
}
function validateLakAmount(raw) {
  if (raw === null || raw === void 0 || raw.trim() === "") {
    return { valid: true, normalized: null };
  }
  const cleaned = raw.trim().replace(/,/g, "");
  if (!DECIMAL_LAK_RE.test(cleaned)) {
    return { valid: false, normalized: null };
  }
  const [intPart, decPart = "00"] = cleaned.split(".");
  return { valid: true, normalized: `${intPart}.${decPart.padEnd(2, "0")}` };
}
var WORKFLOW_APPROVER_ROLES_LIST = [
  "EXECUTIVE_MD",
  "DEPT_MANAGER",
  "HR_MANAGER",
  "FINANCE_MANAGER",
  "FLY_ASH_SUPERVISOR",
  "PROJECT_MANAGER"
];
function validateServerWorkflowAction(params) {
  if (params.role === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      messageLo: "\u0E96\u0EB7\u0E81\u0E9A\u0EA5\u0EB1\u0EAD\u0E81\u0EC2\u0E94\u0E8D SOD-03: \u0E9C\u0EB9\u0EC9\u0E81\u0EA7\u0E94\u0EAA\u0EAD\u0E9A\u0E9E\u0EB2\u0E8D\u0EC3\u0E99\u0E9A\u0ECD\u0EC8\u0EAA\u0EB2\u0EA1\u0EB2\u0E94\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94 \u0EAB\u0EBC\u0EB7 \u0EC1\u0E81\u0EC9\u0EC4\u0E82\u0E84\u0EB3\u0E82\u0ECD\u0E97\u0EB8\u0EA5\u0EB0\u0E81\u0EB4\u0E94",
      messageEn: "Blocked by SOD-03: Internal Auditor cannot approve or mutate business workflows."
    };
  }
  const isSelf = params.requesterUserId !== null && params.requesterUserId === params.actorUserId;
  if ((params.action === "APPROVE" || params.action === "COMPLETE") && isSelf) {
    return {
      allowed: false,
      code: "DENY_SOD_SELF_APPROVAL",
      messageLo: "\u0E96\u0EB7\u0E81\u0E9A\u0EA5\u0EB1\u0EAD\u0E81\u0EC2\u0E94\u0E8D SOD-01: \u0EAB\u0EC9\u0EB2\u0EA1\u0E9C\u0EB9\u0EC9\u0EAA\u0EC9\u0EB2\u0E87\u0E84\u0EB3\u0E82\u0ECD\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94\u0E84\u0EB3\u0E82\u0ECD\u0E82\u0EAD\u0E87\u0E95\u0EBB\u0E99\u0EC0\u0EAD\u0E87",
      messageEn: "Blocked by SOD-01: requesters may not approve their own requests."
    };
  }
  if ((params.action === "APPROVE" || params.action === "REJECT" || params.action === "COMPLETE") && params.mfaVerified !== true) {
    return {
      allowed: false,
      code: "DENY_MFA_REQUIRED",
      messageLo: "\u0E95\u0EC9\u0EAD\u0E87\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99\u0E95\u0EBB\u0EA7\u0E95\u0EBB\u0E99 2 \u0E82\u0EB1\u0EC9\u0E99\u0E95\u0EAD\u0E99 (MFA TOTP) \u0E81\u0EC8\u0EAD\u0E99\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94 \u0EAB\u0EBC\u0EB7 \u0E9B\u0EB0\u0E95\u0EB4\u0EC0\u0EAA\u0E94\u0E84\u0EB3\u0E82\u0ECD",
      messageEn: "Real MFA verification (TOTP / 2FA) is required before approving, rejecting, or completing requests."
    };
  }
  const rule = WORKFLOW_TRANSITIONS.find(
    (t) => t.from === params.currentStatus && t.action === params.action
  );
  if (!rule) {
    return {
      allowed: false,
      code: "INVALID_TRANSITION",
      messageLo: `\u0E9A\u0ECD\u0EC8\u0EAD\u0EB0\u0E99\u0EB8\u0E8D\u0EB2\u0E94\u0E81\u0EB2\u0E99\u0E94\u0EB3\u0EC0\u0E99\u0EB5\u0E99\u0E81\u0EB2\u0E99 ${params.action} \u0E88\u0EB2\u0E81\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0 ${params.currentStatus}`,
      messageEn: `Action ${params.action} is not permitted from status ${params.currentStatus}.`
    };
  }
  const transition = validateWorkflowTransition({
    from: params.currentStatus,
    to: rule.to,
    reason: params.reason,
    idempotencyKey: `wf-${params.actorUserId}-${Date.now()}`
  });
  if (!transition.valid) {
    return {
      allowed: false,
      code: transition.errorCode ?? "INVALID_TRANSITION",
      messageLo: transition.messageLo,
      messageEn: transition.messageEn
    };
  }
  return {
    allowed: true,
    code: "ALLOWED",
    nextStatus: rule.to,
    messageLo: transition.messageLo,
    messageEn: transition.messageEn
  };
}

// src/phase1/securityPolicy.ts
var MAX_CLOCK_SKEW_SECONDS = 300;
var MFA_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1e3;
var MFA_STEP_UP_MAX_AGE_MS = 15 * 60 * 1e3;
var RECENT_AUTH_MAX_AGE_MS = 15 * 60 * 1e3;
var SESSION_DEFAULT_TTL_MS = 12 * 60 * 60 * 1e3;
function validateDecodedIdTokenClaims(decoded, expectedProjectId, nowSeconds = Math.floor(Date.now() / 1e3)) {
  if (!decoded.uid || !decoded.sub || decoded.uid !== decoded.sub) {
    return { valid: false, code: "TOKEN_MISSING_SUBJECT", error: "Token subject mismatch or missing." };
  }
  if (decoded.aud !== expectedProjectId) {
    return { valid: false, code: "TOKEN_AUDIENCE_MISMATCH", error: "Token audience does not match project." };
  }
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (decoded.iss !== expectedIssuer) {
    return { valid: false, code: "TOKEN_ISSUER_MISMATCH", error: "Token issuer is invalid." };
  }
  if (typeof decoded.exp !== "number" || decoded.exp <= nowSeconds) {
    return { valid: false, code: "TOKEN_EXPIRED", error: "Session token has expired." };
  }
  if (typeof decoded.iat === "number" && decoded.iat > nowSeconds + MAX_CLOCK_SKEW_SECONDS) {
    return { valid: false, code: "TOKEN_ISSUED_IN_FUTURE", error: "Token issue timestamp is invalid." };
  }
  if (!decoded.email || typeof decoded.email !== "string" || !decoded.email.includes("@")) {
    return { valid: false, code: "TOKEN_MISSING_EMAIL", error: "Verified enterprise email claim is required." };
  }
  if (decoded.email_verified !== true) {
    return {
      valid: false,
      code: "TOKEN_EMAIL_UNVERIFIED",
      error: "Email address must be verified before accessing enterprise records."
    };
  }
  return { valid: true };
}
function evaluateUserSignInAuthorization(params) {
  if (!params.emailVerified) {
    return {
      allowed: false,
      code: "TOKEN_EMAIL_UNVERIFIED",
      reason: "Email address must be verified before signing into LHSE Enterprise."
    };
  }
  if (params.existingByUid) {
    if (params.existingByUid.status !== "ACTIVE") {
      return {
        allowed: false,
        code: "ACCOUNT_INACTIVE",
        reason: "Your enterprise account is inactive. Contact System Administration."
      };
    }
    return {
      allowed: true,
      mode: "EXISTING_UID",
      code: "ALLOWED",
      reason: "Authorized existing enterprise account."
    };
  }
  if (params.existingByEmail) {
    if (params.existingByEmail.status !== "ACTIVE") {
      return {
        allowed: false,
        code: "ACCOUNT_INACTIVE",
        reason: "Your pre-registered enterprise account is currently inactive."
      };
    }
    return {
      allowed: true,
      mode: "BIND_PREAUTHORIZED_EMAIL",
      code: "ALLOWED",
      reason: "Pre-authorized enterprise account matched by verified email."
    };
  }
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedOwner = params.configuredOwnerEmail.trim().toLowerCase();
  if (normalizedOwner && normalizedEmail === normalizedOwner) {
    return {
      allowed: true,
      mode: "BOOTSTRAP_CONFIGURED_OWNER",
      code: "ALLOWED",
      reason: "Explicitly configured deployment bootstrap executive verified."
    };
  }
  return {
    allowed: false,
    code: "UNAUTHORIZED_USER_REGISTRATION_DISABLED",
    reason: "Self-registration is disabled. Your Google account is not pre-authorized in LHSE IAM. Contact System Administration or HR to register your account."
  };
}
function isTokenIssuedBeforeRevocation(decoded, revokedBeforeSeconds) {
  if (!revokedBeforeSeconds) return false;
  const authTime = typeof decoded.auth_time === "number" ? decoded.auth_time : 0;
  const issuedAt = typeof decoded.iat === "number" ? decoded.iat : authTime;
  return issuedAt <= revokedBeforeSeconds || authTime > 0 && authTime <= revokedBeforeSeconds;
}
function evaluateSessionValidity(params) {
  const nowMs = params.nowMs ?? Date.now();
  if (params.session.userId !== params.expectedUserId || params.session.firebaseUid !== params.expectedFirebaseUid) {
    return { valid: false, code: "SESSION_IDENTITY_MISMATCH", reason: "Session does not belong to authenticated user." };
  }
  if (params.session.status === "REVOKED" || params.session.revokedAt !== null) {
    return { valid: false, code: "SESSION_REVOKED", reason: "This session has been revoked. Please sign in again." };
  }
  const expiresMs = params.session.expiresAt instanceof Date ? params.session.expiresAt.getTime() : Date.parse(params.session.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs || params.session.status === "EXPIRED") {
    return { valid: false, code: "SESSION_EXPIRED", reason: "Your enterprise session has expired. Please sign in again." };
  }
  if (params.session.status !== "ACTIVE") {
    return { valid: false, code: "SESSION_REVOKED", reason: "Session is not active." };
  }
  return { valid: true, code: "ALLOWED", reason: "Active bound session." };
}
var BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function generateBase32Secret(numBytes = 20) {
  const bytes = crypto.randomBytes(numBytes);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = value << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[value >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[value << 5 - bits & 31];
  }
  return output;
}
function decodeBase32(secret) {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = value << 5 | idx;
    bits += 5;
    if (bits >= 8) {
      out.push(value >>> bits - 8 & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
function generateTotpCode(base32Secret, timestampMs = Date.now(), stepSeconds = 30, digits = 6) {
  const key = decodeBase32(base32Secret);
  const counter = Math.floor(timestampMs / 1e3 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 4294967296), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const binary = (hmac[offset] & 127) << 24 | (hmac[offset + 1] & 255) << 16 | (hmac[offset + 2] & 255) << 8 | hmac[offset + 3] & 255;
  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, "0");
}
function verifyTotpCode(base32Secret, submittedCode, options) {
  const normalized = submittedCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized) || !base32Secret) {
    return { valid: false };
  }
  const timestampMs = options?.timestampMs ?? Date.now();
  const stepSeconds = options?.stepSeconds ?? 30;
  const window = options?.window ?? 1;
  const currentStep = Math.floor(timestampMs / 1e3 / stepSeconds);
  const submittedBuf = Buffer.from(normalized, "utf8");
  for (let delta = -window; delta <= window; delta += 1) {
    const candidateMs = (currentStep + delta) * stepSeconds * 1e3;
    const expected = generateTotpCode(base32Secret, candidateMs, stepSeconds);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (expectedBuf.length === submittedBuf.length && crypto.timingSafeEqual(expectedBuf, submittedBuf)) {
      return { valid: true, matchedStep: currentStep + delta };
    }
  }
  return { valid: false };
}
function buildOtpAuthUri(email, base32Secret, issuer = "LHSE Smart E-Office") {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${base32Secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}
function isMfaSessionActive(params) {
  const nowMs = params.nowMs ?? Date.now();
  if (params.sessionStatus && params.sessionStatus !== "ACTIVE") {
    return { verified: false, method: "NONE", stepUpVerified: false, stepUpExpiresAt: null };
  }
  if (params.sessionRevokedAt) {
    return { verified: false, method: "NONE", stepUpVerified: false, stepUpExpiresAt: null };
  }
  if (params.firebaseSecondFactor) {
    const authTimeMs = typeof params.tokenAuthTimeSec === "number" ? params.tokenAuthTimeSec * 1e3 : nowMs;
    const stepUpFresh = nowMs - authTimeMs <= MFA_STEP_UP_MAX_AGE_MS;
    return {
      verified: true,
      method: "FIREBASE_2FA",
      stepUpVerified: stepUpFresh,
      stepUpExpiresAt: stepUpFresh ? new Date(authTimeMs + MFA_STEP_UP_MAX_AGE_MS).toISOString() : null
    };
  }
  const effectiveEnabled = params.mfaState ? params.mfaState === "ENROLLED" : params.mfaEnabled;
  if (!effectiveEnabled || !params.sessionMfaVerifiedAt) {
    return { verified: false, method: "NONE", stepUpVerified: false, stepUpExpiresAt: null };
  }
  const verifiedMs = params.sessionMfaVerifiedAt instanceof Date ? params.sessionMfaVerifiedAt.getTime() : Date.parse(params.sessionMfaVerifiedAt);
  if (!Number.isFinite(verifiedMs) || nowMs - verifiedMs > MFA_SESSION_MAX_AGE_MS) {
    return { verified: false, method: "NONE", stepUpVerified: false, stepUpExpiresAt: null };
  }
  if (typeof params.tokenAuthTimeSec === "number") {
    const authTimeMs = params.tokenAuthTimeSec * 1e3;
    if (verifiedMs + 6e4 < authTimeMs) {
      return { verified: false, method: "NONE", stepUpVerified: false, stepUpExpiresAt: null };
    }
  }
  const stepUpSource = params.sessionStepUpVerifiedAt ?? params.sessionMfaVerifiedAt;
  const stepUpMs = stepUpSource instanceof Date ? stepUpSource.getTime() : Date.parse(stepUpSource);
  const stepUpVerified = Number.isFinite(stepUpMs) && nowMs - stepUpMs <= MFA_STEP_UP_MAX_AGE_MS;
  return {
    verified: true,
    method: "TOTP",
    stepUpVerified,
    stepUpExpiresAt: stepUpVerified ? new Date(stepUpMs + MFA_STEP_UP_MAX_AGE_MS).toISOString() : null
  };
}
function evaluateMfaEnrollmentGuard(params) {
  const nowMs = params.nowMs ?? Date.now();
  if (params.currentMfaState === "DISABLED") {
    return {
      allowed: false,
      code: "MFA_DISABLED_BY_ADMIN",
      reason: "MFA enrollment is currently disabled on this account. Contact System Administration."
    };
  }
  if (typeof params.tokenAuthTimeSec !== "number") {
    return {
      allowed: false,
      code: "AUTH_REAUTH_REQUIRED",
      reason: "Recent authentication timestamp is required before enrolling MFA. Please sign in again."
    };
  }
  const authAgeMs = nowMs - params.tokenAuthTimeSec * 1e3;
  if (authAgeMs > RECENT_AUTH_MAX_AGE_MS) {
    return {
      allowed: false,
      code: "AUTH_REAUTH_REQUIRED",
      reason: "Recent sign-in (within 15 minutes) is required before enrolling or rotating MFA. Please sign in again."
    };
  }
  if (params.currentMfaState === "ENROLLED") {
    if (!params.sessionStepUpVerified && !params.currentTotpCodeVerified) {
      return {
        allowed: false,
        code: "MFA_CURRENT_VERIFICATION_REQUIRED",
        reason: "This account already has an active MFA factor. Verify your current MFA code (step-up) before rotating to a new secret."
      };
    }
  }
  return { allowed: true, code: "ALLOWED", reason: "Authorized to initiate pending MFA enrollment." };
}
var MFA_RATE_WINDOW_MS = 5 * 60 * 1e3;
var MFA_MAX_FAILED_ATTEMPTS = 5;
function evaluateMfaRateLimitFailure(params) {
  const nowMs = params.nowMs ?? Date.now();
  if (params.previousCooldownUntilMs && params.previousCooldownUntilMs > nowMs) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((params.previousCooldownUntilMs - nowMs) / 1e3)),
      nextFailedCount: params.previousFailedCount,
      nextWindowStartedAtMs: params.previousWindowStartedAtMs,
      nextCooldownUntilMs: params.previousCooldownUntilMs,
      nextEscalationLevel: params.previousEscalationLevel,
      shouldEmitSecurityEvent: false,
      shouldNotifyAdmins: false
    };
  }
  const windowExpired = nowMs - params.previousWindowStartedAtMs > MFA_RATE_WINDOW_MS;
  const nextFailedCount = windowExpired ? 1 : params.previousFailedCount + 1;
  const nextWindowStartedAtMs = windowExpired ? nowMs : params.previousWindowStartedAtMs;
  if (nextFailedCount >= MFA_MAX_FAILED_ATTEMPTS) {
    const nextEscalationLevel = Math.min(params.previousEscalationLevel + 1, 5);
    const cooldownSec = nextEscalationLevel === 1 ? 60 : nextEscalationLevel === 2 ? 300 : 900;
    const nextCooldownUntilMs = nowMs + cooldownSec * 1e3;
    return {
      blocked: true,
      retryAfterSeconds: cooldownSec,
      nextFailedCount: 0,
      nextWindowStartedAtMs: nowMs,
      nextCooldownUntilMs,
      nextEscalationLevel,
      shouldEmitSecurityEvent: true,
      shouldNotifyAdmins: nextEscalationLevel >= 1
    };
  }
  return {
    blocked: false,
    retryAfterSeconds: 0,
    nextFailedCount,
    nextWindowStartedAtMs,
    nextCooldownUntilMs: null,
    nextEscalationLevel: params.previousEscalationLevel,
    shouldEmitSecurityEvent: nextFailedCount >= 3,
    shouldNotifyAdmins: false
  };
}
var ORG_WIDE_EMPLOYEE_READ_ROLES = /* @__PURE__ */ new Set([
  "EXECUTIVE_MD",
  "HR_MANAGER",
  "HR_OFFICER",
  "PAYROLL_OFFICER",
  "FINANCE_MANAGER",
  "INTERNAL_AUDITOR"
]);
var ORG_WIDE_WORKFLOW_READ_ROLES = /* @__PURE__ */ new Set([
  "EXECUTIVE_MD",
  "HR_MANAGER",
  "FINANCE_MANAGER",
  "FINANCE_OFFICER",
  "PROCUREMENT_OFFICER",
  "INTERNAL_AUDITOR"
]);
var ORG_WIDE_WORKFLOW_CREATE_ROLES = /* @__PURE__ */ new Set([
  "EXECUTIVE_MD",
  "HR_MANAGER",
  "HR_OFFICER",
  "FINANCE_MANAGER",
  "FINANCE_OFFICER",
  "PROCUREMENT_OFFICER"
]);
var WORKFLOW_APPROVER_ROLES = new Set(WORKFLOW_APPROVER_ROLES_LIST);
var PRIVILEGED_ADMIN_ROLES = /* @__PURE__ */ new Set([
  "EXECUTIVE_MD",
  "SUPER_ADMIN",
  "INTERNAL_AUDITOR"
]);
function isValidWorkflowApproverRole(role) {
  return WORKFLOW_APPROVER_ROLES.has(role);
}
function getRoleScope(roleCode) {
  const def = ROLE_DEFINITIONS.find((r) => r.code === roleCode);
  return def?.defaultScope ?? "SELF";
}
function canCreateWorkflowForScope(actor, target) {
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      reason: "Blocked by SOD-03: Internal Auditor cannot create operational workflow requests."
    };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot submit operational finance, HR, or procurement requests."
    };
  }
  if (!isValidWorkflowApproverRole(target.currentApproverRole)) {
    return {
      allowed: false,
      code: "INVALID_APPROVER_ROLE",
      reason: `Role ${target.currentApproverRole} is not a valid workflow approver role.`
    };
  }
  if (ORG_WIDE_WORKFLOW_CREATE_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: "ALLOWED", reason: "Authorized org-wide submission scope." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (!deptMatches || !officeMatches) {
    return {
      allowed: false,
      code: "DENY_SCOPE_MISMATCH",
      reason: "Forbidden: you may only submit requests for your assigned department and office."
    };
  }
  return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
}
function canReadEmployeeRecord(actor, employee) {
  const isOwnRecord = actor.email.toLowerCase() === employee.email.toLowerCase();
  if (actor.roleCode === "SUPER_ADMIN") {
    if (isOwnRecord) {
      return { allowed: true, code: "ALLOWED", reason: "Own employee record." };
    }
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot access confidential HR records of other employees."
    };
  }
  if (ORG_WIDE_EMPLOYEE_READ_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: "ALLOWED", reason: "Authorized org-wide HR/Executive/Audit read scope." };
  }
  const scope = getRoleScope(actor.roleCode);
  if (scope === "DEPT_OFFICE") {
    if (isOwnRecord) return { allowed: true, code: "ALLOWED", reason: "Own record." };
    const deptMatches = Boolean(actor.departmentId && actor.departmentId === employee.departmentId);
    const officeMatches = Boolean(actor.officeId && actor.officeId === employee.officeId);
    if (deptMatches && officeMatches) {
      return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
    }
    return {
      allowed: false,
      code: "DENY_SCOPE_MISMATCH",
      reason: "Access denied: cross-department or cross-office employee access is blocked."
    };
  }
  if (isOwnRecord) {
    return { allowed: true, code: "ALLOWED", reason: "Own employee record." };
  }
  return {
    allowed: false,
    code: "DENY_OWNERSHIP_MISMATCH",
    reason: "Access denied: employees may only view their own HR profile and assignment history."
  };
}
function canReadWorkflowRecord(actor, workflow) {
  const isOwner = workflow.requesterUserId !== null && workflow.requesterUserId === actor.id;
  if (actor.roleCode === "SUPER_ADMIN") {
    if (isOwner) return { allowed: true, code: "ALLOWED", reason: "Own workflow request." };
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot inspect business/finance approval queues of other users."
    };
  }
  if (ORG_WIDE_WORKFLOW_READ_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: "ALLOWED", reason: "Authorized org-wide approval/audit read scope." };
  }
  const scope = getRoleScope(actor.roleCode);
  if (scope === "DEPT_OFFICE") {
    if (isOwner) return { allowed: true, code: "ALLOWED", reason: "Own workflow request." };
    const deptMatches = Boolean(actor.departmentId && actor.departmentId === workflow.departmentId);
    const officeMatches = Boolean(actor.officeId && actor.officeId === workflow.officeId);
    if (deptMatches && officeMatches) {
      return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
    }
    return {
      allowed: false,
      code: "DENY_SCOPE_MISMATCH",
      reason: "Access denied: cross-department or cross-office workflow access is blocked."
    };
  }
  if (isOwner) {
    return { allowed: true, code: "ALLOWED", reason: "Own workflow request." };
  }
  return {
    allowed: false,
    code: "DENY_OWNERSHIP_MISMATCH",
    reason: "Access denied: you may only view your own submitted workflow requests."
  };
}
function canActOnWorkflowRecord(actor, workflow, action) {
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      reason: "Blocked by SOD-03: Internal Auditor has read-only access to business workflows."
    };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot approve or mutate business/finance workflow requests."
    };
  }
  const isOwner = workflow.requesterUserId !== null && workflow.requesterUserId === actor.id;
  if (action === "SUBMIT" || action === "RESUBMIT" || action === "CANCEL") {
    if (isOwner || actor.roleCode === "EXECUTIVE_MD") {
      return { allowed: true, code: "ALLOWED", reason: "Requester lifecycle action permitted." };
    }
    return {
      allowed: false,
      code: "DENY_OWNERSHIP_MISMATCH",
      reason: "Only the requester or Executive MD can submit, resubmit, or cancel this request."
    };
  }
  if (!WORKFLOW_APPROVER_ROLES.has(actor.roleCode)) {
    return {
      allowed: false,
      code: "DENY_ROLE_SCOPE",
      reason: `Forbidden: role ${actor.roleCode} does not hold approval authority for ${action}.`
    };
  }
  const scope = getRoleScope(actor.roleCode);
  if (scope === "DEPT_OFFICE") {
    const deptMatches = Boolean(actor.departmentId && actor.departmentId === workflow.departmentId);
    const officeMatches = Boolean(actor.officeId && actor.officeId === workflow.officeId);
    if (!deptMatches || !officeMatches) {
      return {
        allowed: false,
        code: "DENY_SCOPE_MISMATCH",
        reason: "Forbidden: cannot approve or act on requests from another department or office."
      };
    }
  }
  return { allowed: true, code: "ALLOWED", reason: "Authorized approver within valid scope." };
}
function validateRoleChangeAuthorization(params) {
  if (params.actorRole === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      reason: "Blocked by SOD-03: Internal Auditor cannot modify user roles."
    };
  }
  if (params.actorUserId === params.targetUserId) {
    return {
      allowed: false,
      code: "DENY_SELF_ROLE_CHANGE",
      reason: "Blocked: users cannot modify or escalate their own RBAC role."
    };
  }
  const canManagePrivileged = params.actorRole === "EXECUTIVE_MD" || params.actorRole === "SUPER_ADMIN";
  if (!canManagePrivileged && (PRIVILEGED_ADMIN_ROLES.has(params.nextRole) || PRIVILEGED_ADMIN_ROLES.has(params.targetCurrentRole))) {
    return {
      allowed: false,
      code: "DENY_PRIVILEGE_ESCALATION",
      reason: "Blocked: only Executive MD or Super Admin may assign or modify Executive, Super Admin, or Internal Auditor roles."
    };
  }
  if (params.actorRole !== "EXECUTIVE_MD" && params.actorRole !== "SUPER_ADMIN" && params.actorRole !== "HR_MANAGER") {
    return {
      allowed: false,
      code: "DENY_ROLE_SCOPE",
      reason: `Forbidden: role ${params.actorRole} cannot manage user roles.`
    };
  }
  return { allowed: true, code: "ALLOWED", reason: "Role update authorized." };
}
function isTrustedMutationOrigin(originHeader, hostHeader, refererHeader, trustedOriginsCsv) {
  const candidate = originHeader || refererHeader;
  if (!candidate) return true;
  let parsedUrl;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    return false;
  }
  const allowlist = (trustedOriginsCsv ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowlist.length > 0) {
    return allowlist.includes(parsedUrl.origin.toLowerCase());
  }
  if (!hostHeader) return false;
  const normalizedHost = hostHeader.split(",")[0].trim().toLowerCase();
  return parsedUrl.host.toLowerCase() === normalizedHost;
}
function buildProductionSecurityHeaders(options) {
  const frameAncestors = options.trustedFrameAncestors?.trim() || (options.isProduction ? "'none'" : "'self' https://*.google.com https://*.googleusercontent.com");
  const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${frameAncestors}`,
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com",
    "connect-src 'self' https://*.googleapis.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com https://accounts.google.com https://*.firebaseio.com",
    "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://*.web.app",
    "form-action 'self'"
  ];
  const headers = {
    "Content-Security-Policy": cspDirectives.join("; "),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups"
  };
  if (options.isProduction && options.isHttps) {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}
function createRateLimiter(options) {
  const buckets = /* @__PURE__ */ new Map();
  return {
    consume(key, nowMs = Date.now()) {
      if (buckets.size > 2e3) {
        for (const [k, b] of buckets.entries()) {
          if (b.resetAt <= nowMs) buckets.delete(k);
        }
      }
      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= nowMs) {
        buckets.set(key, { count: 1, resetAt: nowMs + options.windowMs });
        return {
          allowed: true,
          remaining: Math.max(0, options.maxRequests - 1),
          retryAfterSeconds: Math.ceil(options.windowMs / 1e3)
        };
      }
      if (existing.count >= options.maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1e3))
        };
      }
      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, options.maxRequests - existing.count),
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1e3))
      };
    }
  };
}
var SENSITIVE_KEY_RE = /(pass(word|code)?|secret|token|authorization|cookie|credential|api[-_]?key|biometric|recovery[-_]?code|dek|kek)/i;
function redactSensitiveMetadata(input) {
  if (!input) return {};
  const result = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      result[key] = "[REDACTED]";
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      result[key] = redactSensitiveMetadata(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}
function computeAuditChainHash(prevHash, entry) {
  const canonical = JSON.stringify({
    prevHash,
    organizationId: entry.organizationId,
    actorEmail: entry.actorEmail,
    actorRole: entry.actorRole,
    module: entry.module,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    summaryEn: entry.summaryEn
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}
function verifyAuditHashChain(orderedOldestFirst) {
  let prevHash = "GENESIS";
  let chainedCount = 0;
  const brokenIds = [];
  for (const row of orderedOldestFirst) {
    const meta = row.metadataJson ?? {};
    const storedHash = typeof meta.chainHash === "string" ? meta.chainHash : null;
    const storedPrev = typeof meta.prevHash === "string" ? meta.prevHash : null;
    if (!storedHash) continue;
    chainedCount += 1;
    const expected = computeAuditChainHash(storedPrev ?? prevHash, row);
    if (storedHash !== expected || chainedCount > 1 && storedPrev !== prevHash) {
      brokenIds.push(row.id);
    }
    prevHash = storedHash;
  }
  return {
    valid: brokenIds.length === 0,
    checkedCount: orderedOldestFirst.length,
    chainedCount,
    brokenIds
  };
}
var ORG_WIDE_CORRESPONDENCE_ROLES = /* @__PURE__ */ new Set([
  "EXECUTIVE_MD",
  "HR_MANAGER",
  "FINANCE_MANAGER",
  "INTERNAL_AUDITOR"
]);
function canReadCorrespondenceRecord(actor, record) {
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot inspect operational correspondence."
    };
  }
  if (ORG_WIDE_CORRESPONDENCE_ROLES.has(actor.roleCode)) {
    return { allowed: true, code: "ALLOWED", reason: "Authorized org-wide correspondence read scope." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === record.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === record.officeId);
  if (record.priority === "CONFIDENTIAL" && getRoleScope(actor.roleCode) === "SELF") {
    return {
      allowed: false,
      code: "DENY_CONFIDENTIAL_CLASSIFICATION",
      reason: "Confidential correspondence requires management, executive, or audit clearance."
    };
  }
  if (deptMatches && officeMatches) {
    return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
  }
  return {
    allowed: false,
    code: "DENY_SCOPE_MISMATCH",
    reason: "Access denied: cross-department or cross-office correspondence access is blocked."
  };
}
function canMutateCorrespondenceRecord(actor, target) {
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      reason: "Blocked by SOD-03: Internal Auditor has read-only access to correspondence."
    };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot mutate operational correspondence."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "FINANCE_MANAGER") {
    return { allowed: true, code: "ALLOWED", reason: "Org-wide correspondence management role." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (deptMatches && officeMatches) {
    return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
  }
  return {
    allowed: false,
    code: "DENY_SCOPE_MISMATCH",
    reason: "Forbidden: you may only register or update correspondence for your assigned department and office."
  };
}
var RESTRICTED_VAULT_ROLES = /* @__PURE__ */ new Set([
  "EXECUTIVE_MD",
  "INTERNAL_AUDITOR",
  "FINANCE_MANAGER",
  "HR_MANAGER"
]);
var CLASSIFICATION_RANK = {
  PUBLIC: 0,
  INTERNAL: 1,
  CONFIDENTIAL: 2,
  RESTRICTED: 3
};
function canReadVaultDocument(actor, doc) {
  const isOwner = doc.ownerUserId !== null && doc.ownerUserId === actor.id;
  if (actor.roleCode === "SUPER_ADMIN") {
    if (isOwner || doc.classification === "PUBLIC") {
      return { allowed: true, code: "ALLOWED", reason: "Public or own document." };
    }
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot access internal/confidential business vault documents."
    };
  }
  if (doc.classification === "PUBLIC") {
    return { allowed: true, code: "ALLOWED", reason: "Public organization document." };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: true, code: "ALLOWED", reason: "Executive / Internal Audit clearance." };
  }
  if (isOwner) {
    return { allowed: true, code: "ALLOWED", reason: "Document owner." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === doc.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === doc.officeId);
  if (doc.classification === "RESTRICTED") {
    if (RESTRICTED_VAULT_ROLES.has(actor.roleCode) && deptMatches && officeMatches) {
      return { allowed: true, code: "ALLOWED", reason: "Department manager clearance for restricted document." };
    }
    return {
      allowed: false,
      code: "DENY_RESTRICTED_CLASSIFICATION",
      reason: "Access denied: RESTRICTED vault documents require Executive, Audit, or scoped Manager clearance."
    };
  }
  if (doc.classification === "CONFIDENTIAL") {
    if (getRoleScope(actor.roleCode) !== "SELF" && deptMatches && officeMatches) {
      return { allowed: true, code: "ALLOWED", reason: "Scoped supervisory clearance for confidential document." };
    }
    return {
      allowed: false,
      code: "DENY_CONFIDENTIAL_CLASSIFICATION",
      reason: "Access denied: CONFIDENTIAL vault documents are restricted to authorized department leadership."
    };
  }
  if (deptMatches && officeMatches) {
    return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
  }
  return {
    allowed: false,
    code: "DENY_SCOPE_MISMATCH",
    reason: "Access denied: cross-department or cross-office vault document access is blocked."
  };
}
function canMutateVaultDocument(actor, target) {
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      reason: "Blocked by SOD-03: Internal Auditor cannot upload or modify operational vault documents."
    };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot upload or alter business vault documents."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "FINANCE_MANAGER") {
    return { allowed: true, code: "ALLOWED", reason: "Org-wide document governance role." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (target.classification === "RESTRICTED" && getRoleScope(actor.roleCode) === "SELF") {
    return {
      allowed: false,
      code: "DENY_RESTRICTED_CLASSIFICATION",
      reason: "Only managers or executives may classify documents as RESTRICTED."
    };
  }
  if (deptMatches && officeMatches) {
    return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
  }
  return {
    allowed: false,
    code: "DENY_SCOPE_MISMATCH",
    reason: "Forbidden: cannot store documents for another department or office."
  };
}
function canChangeDocumentClassification(actor, existing, nextClassification) {
  const existingRead = canReadVaultDocument(actor, existing);
  if (!existingRead.allowed) return existingRead;
  const existingMutate = canMutateVaultDocument(actor, existing);
  if (!existingMutate.allowed) return existingMutate;
  const proposedMutate = canMutateVaultDocument(actor, {
    departmentId: existing.departmentId,
    officeId: existing.officeId,
    classification: nextClassification
  });
  if (!proposedMutate.allowed) return proposedMutate;
  const currentRank = CLASSIFICATION_RANK[existing.classification] ?? 1;
  const nextRank = CLASSIFICATION_RANK[nextClassification] ?? 1;
  if (nextRank < currentRank && currentRank >= CLASSIFICATION_RANK.CONFIDENTIAL) {
    if (actor.roleCode !== "EXECUTIVE_MD") {
      return {
        allowed: false,
        code: "DENY_CLASSIFICATION_DOWNGRADE",
        reason: "Blocked: downgrading CONFIDENTIAL or RESTRICTED documents requires Executive MD authority."
      };
    }
    if (!actor.mfaVerified || actor.stepUpVerified === false) {
      return {
        allowed: false,
        code: "DENY_STEP_UP_MFA_REQUIRED",
        reason: "Step-up MFA verification (within 15 minutes) is required to downgrade document classification."
      };
    }
  }
  return { allowed: true, code: "ALLOWED", reason: "Classification transition authorized." };
}
function canReadMeetingRecord(actor, meeting) {
  if (actor.roleCode === "SUPER_ADMIN") {
    if (meeting.organizerUserId === actor.id) {
      return { allowed: true, code: "ALLOWED", reason: "Own organized meeting." };
    }
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot read private executive/departmental meetings."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "INTERNAL_AUDITOR" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "FINANCE_MANAGER") {
    return { allowed: true, code: "ALLOWED", reason: "Authorized org-wide meeting visibility." };
  }
  if (meeting.organizerUserId && meeting.organizerUserId === actor.id) {
    return { allowed: true, code: "ALLOWED", reason: "Meeting organizer." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === meeting.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === meeting.officeId);
  if (deptMatches && officeMatches) {
    return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
  }
  return {
    allowed: false,
    code: "DENY_SCOPE_MISMATCH",
    reason: "Access denied: cross-department or cross-office meeting access is blocked."
  };
}
function canMutateMeetingRecord(actor, target) {
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return {
      allowed: false,
      code: "DENY_SOD_AUDITOR_READ_ONLY",
      reason: "Blocked by SOD-03: Internal Auditor cannot modify operational meetings."
    };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_SOD_SUPER_ADMIN_ISOLATION",
      reason: "Blocked by SOD-02: Super Admin cannot mutate business meetings."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "FINANCE_MANAGER") {
    return { allowed: true, code: "ALLOWED", reason: "Org-wide meeting organizer authority." };
  }
  const deptMatches = Boolean(actor.departmentId && actor.departmentId === target.departmentId);
  const officeMatches = Boolean(actor.officeId && actor.officeId === target.officeId);
  if (deptMatches && officeMatches) {
    return { allowed: true, code: "ALLOWED", reason: "Within assigned department and office scope." };
  }
  return {
    allowed: false,
    code: "DENY_SCOPE_MISMATCH",
    reason: "Forbidden: cannot schedule or modify meetings for another department or office."
  };
}
function computeDocumentSha256(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

// src/lib/cryptoEnvelope.ts
import crypto2 from "crypto";
import { KeyManagementServiceClient } from "@google-cloud/kms";
var ALL_CRYPTO_DOMAINS = [
  "mfa",
  "hr_private",
  "zkteco_agent",
  "vault",
  "download_token",
  "session_binding",
  "audit_checkpoint"
];
var ENVELOPE_PREFIX_V22 = "v22:aes256gcm";
var ENVELOPE_PREFIX_V30 = "v30:aes256gcm";
var ENVELOPE_PREFIX_V31_KMS = "v31:kms-aes256gcm";
var DOMAIN_ENV_MAP = {
  mfa: { primary: "MFA_ENCRYPTION_KEY", previous: "MFA_ENCRYPTION_KEY_PREVIOUS" },
  hr_private: { primary: "HR_PRIVATE_ENCRYPTION_KEY", previous: "HR_PRIVATE_ENCRYPTION_KEY_PREVIOUS" },
  zkteco_agent: { primary: "ZKTECO_AGENT_ENCRYPTION_KEY", previous: "ZKTECO_AGENT_ENCRYPTION_KEY_PREVIOUS" },
  vault: { primary: "VAULT_ENCRYPTION_KEY", previous: "VAULT_ENCRYPTION_KEY_PREVIOUS" },
  download_token: { primary: "DOWNLOAD_TOKEN_SIGNING_KEY", previous: "DOWNLOAD_TOKEN_SIGNING_KEY_PREVIOUS" },
  session_binding: { primary: "SESSION_BINDING_SECRET", previous: "SESSION_BINDING_SECRET_PREVIOUS" },
  audit_checkpoint: { primary: "AUDIT_CHECKPOINT_KEY", previous: "AUDIT_CHECKPOINT_KEY_PREVIOUS" }
};
var cachedDevKeys = /* @__PURE__ */ new Map();
var kmsClientSingleton = null;
function getKmsClient() {
  if (!kmsClientSingleton) {
    kmsClientSingleton = new KeyManagementServiceClient();
  }
  return kmsClientSingleton;
}
function getConfiguredKmsResource(env = process.env) {
  return (env.GCP_KMS_KEY_RESOURCE || "").trim();
}
function isValidKmsResourceFormat(resourceName) {
  return /^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/.test(resourceName);
}
function parseExternalKeyMaterial(raw, envVarLabel = "ENCRYPTION_KEY") {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32 && trimmed.length >= 43) {
    return b64;
  }
  if (trimmed.length >= 32) {
    return crypto2.createHash("sha256").update(trimmed, "utf8").digest();
  }
  const err = new Error(`${envVarLabel} must be a 32-byte hex/base64 key or >= 32-character secret.`);
  err.code = "ENCRYPTION_KEY_INVALID";
  throw err;
}
function resolveDomainKey(domain, options) {
  const env = options?.env ?? process.env;
  const mapping = DOMAIN_ENV_MAP[domain];
  const configured = options?.overrideKey ?? env[mapping.primary] ?? "";
  const previousList = [];
  if (options?.previousOverrideKeys?.length) {
    for (const prev of options.previousOverrideKeys) {
      if (prev.trim().length > 0) {
        previousList.push(parseExternalKeyMaterial(prev, `${mapping.previous}`));
      }
    }
  } else if (env[mapping.previous]?.trim()) {
    for (const piece of env[mapping.previous].split(",")) {
      if (piece.trim().length > 0) {
        previousList.push(parseExternalKeyMaterial(piece, mapping.previous));
      }
    }
  }
  if (configured.trim().length > 0) {
    const key = parseExternalKeyMaterial(configured, mapping.primary);
    const keyFingerprint = crypto2.createHash("sha256").update(key).digest("hex").slice(0, 8);
    return {
      key,
      keyVersion: `ext-${domain}-${keyFingerprint}`,
      previousKeys: previousList,
      mode: "EXTERNAL_KEK",
      domain
    };
  }
  const isProd = isProductionEnvironment(env);
  if (!isProd && domain !== "mfa" && env.MFA_ENCRYPTION_KEY?.trim()) {
    const base = parseExternalKeyMaterial(env.MFA_ENCRYPTION_KEY, "MFA_ENCRYPTION_KEY");
    const derived = crypto2.createHmac("sha256", base).update(`lhse-domain:${domain}`).digest();
    const fp = crypto2.createHash("sha256").update(derived).digest("hex").slice(0, 8);
    return {
      key: derived,
      keyVersion: `derived-${domain}-${fp}`,
      previousKeys: previousList,
      mode: "EXTERNAL_KEK",
      domain
    };
  }
  if (isProd) {
    const err = new Error(
      `Production cryptographic key ${mapping.primary} is not configured for domain "${domain}". Failing closed.`
    );
    err.code = "ENCRYPTION_KEY_UNAVAILABLE";
    throw err;
  }
  let devKey = cachedDevKeys.get(domain);
  if (!devKey) {
    const runtimeSeed = `${env.DATABASE_URL || "lhse-dev"}:${env.APP_URL || "local"}:v30-domain:${domain}`;
    devKey = crypto2.createHash("sha256").update(runtimeSeed, "utf8").digest();
    cachedDevKeys.set(domain, devKey);
  }
  if (domain === "mfa" || domain === "vault" || domain === "download_token") {
    const legacySeed = `${env.DATABASE_URL || "lhse-dev"}:${env.APP_URL || "local"}:v22-kek`;
    previousList.push(crypto2.createHash("sha256").update(legacySeed, "utf8").digest());
  }
  return {
    key: devKey,
    keyVersion: `dev-${domain}-v30`,
    previousKeys: previousList,
    mode: "DEV_EPHEMERAL_FALLBACK",
    domain
  };
}
function getDomainKeyStatuses(env = process.env) {
  return ALL_CRYPTO_DOMAINS.map((domain) => {
    const mapping = DOMAIN_ENV_MAP[domain];
    const configured = Boolean(env[mapping.primary] && env[mapping.primary].trim().length >= 32);
    const rotationKeyConfigured = Boolean(env[mapping.previous] && env[mapping.previous].trim().length >= 32);
    return {
      domain,
      envVar: mapping.primary,
      configured,
      rotationKeyConfigured,
      status: configured ? "CONFIGURED" : "BLOCKED"
    };
  });
}
function getEncryptionKeyConfigurationStatus(env = process.env) {
  const domains = getDomainKeyStatuses(env);
  const allProductionDomainsConfigured = domains.every((d) => d.configured);
  const anyConfigured = domains.some((d) => d.configured);
  const kmsConfigured = getConfiguredKmsResource(env).length > 0;
  let mode = "DEV_FALLBACK_ONLY";
  if (kmsConfigured) {
    mode = "GCP_KMS";
  } else if (anyConfigured) {
    mode = "EXTERNAL_ENV_KEK";
  }
  let status = "BLOCKED";
  if (allProductionDomainsConfigured && kmsConfigured) {
    status = "CONFIGURED";
  } else if (anyConfigured || kmsConfigured) {
    status = "PARTIAL";
  }
  return {
    configuredExternalKey: allProductionDomainsConfigured,
    kmsConfigured,
    mode,
    domains,
    allProductionDomainsConfigured,
    status
  };
}
async function verifyKmsConnectivity(options) {
  const env = options?.env ?? process.env;
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const resourceName = getConfiguredKmsResource(env);
  if (!resourceName) {
    return {
      configured: false,
      connected: false,
      roundTripVerified: false,
      resourceName: null,
      primaryKeyVersion: null,
      status: "BLOCKED",
      detail: "GCP_KMS_KEY_RESOURCE is not configured. Cloud KMS envelope wrapping is not active in this runtime.",
      checkedAt
    };
  }
  if (!isValidKmsResourceFormat(resourceName)) {
    return {
      configured: true,
      connected: false,
      roundTripVerified: false,
      resourceName,
      primaryKeyVersion: null,
      status: "FAILED",
      detail: "GCP_KMS_KEY_RESOURCE format is invalid. Expected projects/<p>/locations/<l>/keyRings/<r>/cryptoKeys/<k>.",
      checkedAt
    };
  }
  try {
    const client = options?.client ?? getKmsClient();
    if (!client.getCryptoKey) {
      throw new Error("KMS client does not implement getCryptoKey.");
    }
    const [cryptoKey] = await client.getCryptoKey({ name: resourceName });
    const primaryState = cryptoKey?.primary?.state ?? "UNKNOWN";
    const primaryKeyVersion = cryptoKey?.primary?.name ? String(cryptoKey.primary.name) : null;
    if (String(primaryState) !== "ENABLED") {
      return {
        configured: true,
        connected: false,
        roundTripVerified: false,
        resourceName,
        primaryKeyVersion,
        status: "FAILED",
        detail: `Cloud KMS key reachable but primary version state is ${String(primaryState)} (expected ENABLED).`,
        checkedAt
      };
    }
    if (options?.skipRoundTrip || !client.encrypt || !client.decrypt) {
      return {
        configured: true,
        connected: true,
        roundTripVerified: false,
        resourceName,
        primaryKeyVersion,
        status: "CONNECTED",
        detail: "Cloud KMS CryptoKey verified ENABLED via metadata API; encrypt/decrypt round-trip not yet executed.",
        checkedAt
      };
    }
    const probePlaintext = crypto2.randomBytes(32);
    const probeAad = `lhse-kms-probe:${checkedAt}`;
    const wrapped = await wrapDekWithCloudKms(probePlaintext, probeAad, { env, client });
    const unwrapped = await unwrapDekWithCloudKms(wrapped.wrappedDek, probeAad, { env, client });
    const matched = unwrapped.length === probePlaintext.length && crypto2.timingSafeEqual(unwrapped, probePlaintext);
    if (!matched) {
      return {
        configured: true,
        connected: true,
        roundTripVerified: false,
        resourceName,
        primaryKeyVersion: wrapped.keyVersionName || primaryKeyVersion,
        status: "FAILED",
        detail: "Cloud KMS round-trip probe returned mismatched plaintext.",
        checkedAt
      };
    }
    return {
      configured: true,
      connected: true,
      roundTripVerified: true,
      resourceName,
      primaryKeyVersion: wrapped.keyVersionName || primaryKeyVersion,
      status: "VERIFIED",
      detail: "Cloud KMS CryptoKey verified ENABLED and live encrypt/decrypt DEK round-trip succeeded.",
      checkedAt
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "KMS connectivity probe failed";
    return {
      configured: true,
      connected: false,
      roundTripVerified: false,
      resourceName,
      primaryKeyVersion: null,
      status: "FAILED",
      detail: `Cloud KMS live verification failed: ${msg.slice(0, 180)}`,
      checkedAt
    };
  }
}
async function wrapDekWithCloudKms(dek, aadContext, options) {
  const env = options?.env ?? process.env;
  const resourceName = getConfiguredKmsResource(env);
  if (!resourceName) {
    const err = new Error("Cloud KMS key resource is not configured.");
    err.code = "KMS_NOT_CONFIGURED";
    throw err;
  }
  const client = options?.client ?? getKmsClient();
  const [result] = await client.encrypt({
    name: resourceName,
    plaintext: dek,
    additionalAuthenticatedData: Buffer.from(aadContext, "utf8")
  });
  if (!result.ciphertext) {
    throw new Error("Cloud KMS encrypt returned empty ciphertext.");
  }
  return {
    wrappedDek: Buffer.from(result.ciphertext),
    keyVersionName: result.name || resourceName
  };
}
async function unwrapDekWithCloudKms(wrappedDek, aadContext, options) {
  const env = options?.env ?? process.env;
  const resourceName = options?.resourceNameOverride || getConfiguredKmsResource(env);
  if (!resourceName) {
    const err = new Error("Cloud KMS key resource is not configured.");
    err.code = "KMS_NOT_CONFIGURED";
    throw err;
  }
  const client = options?.client ?? getKmsClient();
  const [result] = await client.decrypt({
    name: resourceName,
    ciphertext: wrappedDek,
    additionalAuthenticatedData: Buffer.from(aadContext, "utf8")
  });
  if (!result.plaintext) {
    throw new Error("Cloud KMS decrypt returned empty plaintext.");
  }
  return Buffer.from(result.plaintext);
}
function encryptSecretEnvelope(plaintext, aadContext, overrideKey, domain = "mfa", env = process.env) {
  const resolved = resolveDomainKey(domain, { overrideKey, env });
  const dek = crypto2.randomBytes(32);
  const dataIv = crypto2.randomBytes(12);
  const dataCipher = crypto2.createCipheriv("aes-256-gcm", dek, dataIv);
  dataCipher.setAAD(Buffer.from(aadContext, "utf8"));
  const dataCiphertext = Buffer.concat([dataCipher.update(plaintext, "utf8"), dataCipher.final()]);
  const dataTag = dataCipher.getAuthTag();
  const wrapIv = crypto2.randomBytes(12);
  const wrapCipher = crypto2.createCipheriv("aes-256-gcm", resolved.key, wrapIv);
  wrapCipher.setAAD(Buffer.from(`dek:${domain}:${aadContext}`, "utf8"));
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();
  return [
    ENVELOPE_PREFIX_V30,
    resolved.keyVersion,
    wrapIv.toString("base64url"),
    wrapTag.toString("base64url"),
    wrappedDek.toString("base64url"),
    dataIv.toString("base64url"),
    dataTag.toString("base64url"),
    dataCiphertext.toString("base64url")
  ].join(":");
}
function tryDecryptEnvelopeWithKey(kek, isV30, domain, aadContext, parts) {
  const [, , , wrapIvB64, wrapTagB64, wrappedDekB64, dataIvB64, dataTagB64, dataCtB64] = parts;
  const wrapAad = isV30 ? `dek:${domain}:${aadContext}` : `dek:${aadContext}`;
  const wrapDecipher = crypto2.createDecipheriv("aes-256-gcm", kek, Buffer.from(wrapIvB64, "base64url"));
  wrapDecipher.setAAD(Buffer.from(wrapAad, "utf8"));
  wrapDecipher.setAuthTag(Buffer.from(wrapTagB64, "base64url"));
  const dek = Buffer.concat([wrapDecipher.update(Buffer.from(wrappedDekB64, "base64url")), wrapDecipher.final()]);
  const dataDecipher = crypto2.createDecipheriv("aes-256-gcm", dek, Buffer.from(dataIvB64, "base64url"));
  dataDecipher.setAAD(Buffer.from(aadContext, "utf8"));
  dataDecipher.setAuthTag(Buffer.from(dataTagB64, "base64url"));
  const plaintext = Buffer.concat([dataDecipher.update(Buffer.from(dataCtB64, "base64url")), dataDecipher.final()]);
  return plaintext.toString("utf8");
}
function decryptSecretEnvelope(envelope, aadContext, overrideKey, domain = "mfa", previousOverrideKeys, env = process.env) {
  const parts = envelope.split(":");
  const prefix = `${parts[0]}:${parts[1]}`;
  const isV30 = prefix === ENVELOPE_PREFIX_V30;
  const isV22 = prefix === ENVELOPE_PREFIX_V22;
  if (parts.length !== 9 || !isV30 && !isV22) {
    const err = new Error("Invalid or unsupported secret encryption envelope.");
    err.code = "ENCRYPTION_ENVELOPE_INVALID";
    throw err;
  }
  const resolved = resolveDomainKey(domain, { overrideKey, previousOverrideKeys, env });
  const candidateKeys = [resolved.key, ...resolved.previousKeys];
  let lastError;
  for (const candidate of candidateKeys) {
    try {
      return tryDecryptEnvelopeWithKey(candidate, isV30, domain, aadContext, parts);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Failed to decrypt secret envelope.");
}
async function encryptSecretEnvelopeAsync(plaintext, aadContext, options) {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? "mfa";
  const kmsResource = getConfiguredKmsResource(env);
  if (kmsResource) {
    const dek = crypto2.randomBytes(32);
    const dataIv = crypto2.randomBytes(12);
    const dataCipher = crypto2.createCipheriv("aes-256-gcm", dek, dataIv);
    dataCipher.setAAD(Buffer.from(aadContext, "utf8"));
    const dataCiphertext = Buffer.concat([dataCipher.update(plaintext, "utf8"), dataCipher.final()]);
    const dataTag = dataCipher.getAuthTag();
    const wrapAad = `dek:${domain}:${aadContext}`;
    const wrapped = await wrapDekWithCloudKms(dek, wrapAad, { env, client: options?.kmsClient });
    const keyVersionB64 = Buffer.from(wrapped.keyVersionName, "utf8").toString("base64url");
    return [
      ENVELOPE_PREFIX_V31_KMS,
      "gcp-kms",
      keyVersionB64,
      wrapped.wrappedDek.toString("base64url"),
      dataIv.toString("base64url"),
      dataTag.toString("base64url"),
      dataCiphertext.toString("base64url")
    ].join(":");
  }
  return encryptSecretEnvelope(plaintext, aadContext, options?.overrideKey, domain, env);
}
async function decryptSecretEnvelopeAsync(envelope, aadContext, options) {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? "mfa";
  if (envelope.startsWith(`${ENVELOPE_PREFIX_V31_KMS}:`)) {
    const parts = envelope.split(":");
    if (parts.length !== 8) {
      const err = new Error("Malformed v31 KMS encryption envelope.");
      err.code = "ENCRYPTION_ENVELOPE_INVALID";
      throw err;
    }
    const [, , provider, keyVersionB64, wrappedDekB64, dataIvB64, dataTagB64, dataCtB64] = parts;
    if (provider !== "gcp-kms") {
      const err = new Error(`Unsupported KMS envelope provider: ${provider}`);
      err.code = "ENCRYPTION_ENVELOPE_INVALID";
      throw err;
    }
    const keyVersionName = Buffer.from(keyVersionB64, "base64url").toString("utf8");
    const cryptoKeyResource = keyVersionName.replace(/\/cryptoKeyVersions\/[^/]+$/, "") || getConfiguredKmsResource(env);
    const wrapAad = `dek:${domain}:${aadContext}`;
    const dek = await unwrapDekWithCloudKms(Buffer.from(wrappedDekB64, "base64url"), wrapAad, {
      env,
      client: options?.kmsClient,
      resourceNameOverride: cryptoKeyResource
    });
    const dataDecipher = crypto2.createDecipheriv("aes-256-gcm", dek, Buffer.from(dataIvB64, "base64url"));
    dataDecipher.setAAD(Buffer.from(aadContext, "utf8"));
    dataDecipher.setAuthTag(Buffer.from(dataTagB64, "base64url"));
    const plaintext = Buffer.concat([dataDecipher.update(Buffer.from(dataCtB64, "base64url")), dataDecipher.final()]);
    return plaintext.toString("utf8");
  }
  return decryptSecretEnvelope(
    envelope,
    aadContext,
    options?.overrideKey,
    domain,
    options?.previousOverrideKeys,
    env
  );
}
async function decryptSecretEnvelopeWithLegacyFallbackAsync(envelope, aadContext, options) {
  const domainsToTry = [
    options.primaryDomain,
    ...(options.legacyDomains ?? []).filter((d) => d !== options.primaryDomain)
  ];
  let lastError;
  for (let i = 0; i < domainsToTry.length; i += 1) {
    const domain = domainsToTry[i];
    try {
      const plaintext = await decryptSecretEnvelopeAsync(envelope, aadContext, {
        ...options,
        domain
      });
      return {
        plaintext,
        matchedDomain: domain,
        usedLegacyFallback: i > 0
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Failed to decrypt secret envelope across configured domains.");
}
function encryptBinaryBuffer(buffer, aadContext, overrideKey, domain = "vault", env = process.env) {
  const resolved = resolveDomainKey(domain, { overrideKey, env });
  const dek = crypto2.randomBytes(32);
  const dataIv = crypto2.randomBytes(12);
  const dataCipher = crypto2.createCipheriv("aes-256-gcm", dek, dataIv);
  dataCipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, "utf8"));
  const ciphertext = Buffer.concat([dataCipher.update(buffer), dataCipher.final()]);
  const dataTag = dataCipher.getAuthTag();
  const wrapIv = crypto2.randomBytes(12);
  const wrapCipher = crypto2.createCipheriv("aes-256-gcm", resolved.key, wrapIv);
  wrapCipher.setAAD(Buffer.from(`blob-dek:${domain}:${aadContext}`, "utf8"));
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();
  return Buffer.concat([Buffer.from("LHSE30", "ascii"), wrapIv, wrapTag, wrappedDek, dataIv, dataTag, ciphertext]);
}
function decryptBinaryBuffer(encrypted, aadContext, overrideKey, domain = "vault", previousOverrideKeys, env = process.env) {
  const header = encrypted.subarray(0, 6).toString("ascii");
  const resolved = resolveDomainKey(domain, { overrideKey, previousOverrideKeys, env });
  const candidateKeys = [resolved.key, ...resolved.previousKeys];
  if (header === "LHSE30" && encrypted.length >= 94) {
    const wrapIv = encrypted.subarray(6, 18);
    const wrapTag = encrypted.subarray(18, 34);
    const wrappedDek = encrypted.subarray(34, 66);
    const dataIv = encrypted.subarray(66, 78);
    const dataTag = encrypted.subarray(78, 94);
    const ciphertext = encrypted.subarray(94);
    let lastErr;
    for (const candidate of candidateKeys) {
      try {
        const wrapDecipher = crypto2.createDecipheriv("aes-256-gcm", candidate, wrapIv);
        wrapDecipher.setAAD(Buffer.from(`blob-dek:${domain}:${aadContext}`, "utf8"));
        wrapDecipher.setAuthTag(wrapTag);
        const dek = Buffer.concat([wrapDecipher.update(wrappedDek), wrapDecipher.final()]);
        const dataDecipher = crypto2.createDecipheriv("aes-256-gcm", dek, dataIv);
        dataDecipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, "utf8"));
        dataDecipher.setAuthTag(dataTag);
        return Buffer.concat([dataDecipher.update(ciphertext), dataDecipher.final()]);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("Failed to decrypt LHSE30 encrypted vault blob.");
  }
  if (header === "LHSE22" && encrypted.length >= 34) {
    const iv = encrypted.subarray(6, 18);
    const tag = encrypted.subarray(18, 34);
    const ciphertext = encrypted.subarray(34);
    const mfaResolved = resolveDomainKey("mfa", { overrideKey, env });
    const legacyCandidates = [...candidateKeys, mfaResolved.key, ...mfaResolved.previousKeys];
    let lastErr;
    for (const candidate of legacyCandidates) {
      try {
        const decipher = crypto2.createDecipheriv("aes-256-gcm", candidate, iv);
        decipher.setAAD(Buffer.from(`blob:${aadContext}`, "utf8"));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("Failed to decrypt legacy LHSE22 vault blob.");
  }
  throw new Error("Corrupted encrypted vault blob.");
}
async function encryptBinaryBufferAsync(buffer, aadContext, options) {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? "vault";
  const kmsResource = getConfiguredKmsResource(env);
  if (kmsResource) {
    const dek = crypto2.randomBytes(32);
    const dataIv = crypto2.randomBytes(12);
    const dataCipher = crypto2.createCipheriv("aes-256-gcm", dek, dataIv);
    dataCipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, "utf8"));
    const ciphertext = Buffer.concat([dataCipher.update(buffer), dataCipher.final()]);
    const dataTag = dataCipher.getAuthTag();
    const wrapped = await wrapDekWithCloudKms(dek, `blob-dek:${domain}:${aadContext}`, {
      env,
      client: options?.kmsClient
    });
    const headerMeta = Buffer.from(
      JSON.stringify({ provider: "gcp-kms", keyVersion: wrapped.keyVersionName, domain }),
      "utf8"
    );
    const headerLenBuf = Buffer.alloc(2);
    headerLenBuf.writeUInt16BE(headerMeta.length, 0);
    const wrappedLenBuf = Buffer.alloc(2);
    wrappedLenBuf.writeUInt16BE(wrapped.wrappedDek.length, 0);
    return Buffer.concat([
      Buffer.from("LHSE31", "ascii"),
      headerLenBuf,
      headerMeta,
      wrappedLenBuf,
      wrapped.wrappedDek,
      dataIv,
      dataTag,
      ciphertext
    ]);
  }
  return encryptBinaryBuffer(buffer, aadContext, options?.overrideKey, domain, env);
}
async function decryptBinaryBufferAsync(encrypted, aadContext, options) {
  const env = options?.env ?? process.env;
  const domain = options?.domain ?? "vault";
  const magic = encrypted.subarray(0, 6).toString("ascii");
  if (magic === "LHSE31" && encrypted.length >= 38) {
    let offset = 6;
    const headerLen = encrypted.readUInt16BE(offset);
    offset += 2;
    if (offset + headerLen + 2 > encrypted.length) {
      throw new Error("Corrupted LHSE31 header length.");
    }
    const headerMeta = JSON.parse(encrypted.subarray(offset, offset + headerLen).toString("utf8"));
    offset += headerLen;
    const wrappedLen = encrypted.readUInt16BE(offset);
    offset += 2;
    if (offset + wrappedLen + 28 > encrypted.length) {
      throw new Error("Corrupted LHSE31 wrapped DEK payload.");
    }
    const wrappedDek = encrypted.subarray(offset, offset + wrappedLen);
    offset += wrappedLen;
    const dataIv = encrypted.subarray(offset, offset + 12);
    offset += 12;
    const dataTag = encrypted.subarray(offset, offset + 16);
    offset += 16;
    const ciphertext = encrypted.subarray(offset);
    if (headerMeta.provider !== "gcp-kms") {
      throw new Error(`Unsupported LHSE31 provider: ${headerMeta.provider || "unknown"}`);
    }
    const cryptoKeyResource = (headerMeta.keyVersion || "").replace(/\/cryptoKeyVersions\/[^/]+$/, "") || getConfiguredKmsResource(env);
    const dek = await unwrapDekWithCloudKms(wrappedDek, `blob-dek:${domain}:${aadContext}`, {
      env,
      client: options?.kmsClient,
      resourceNameOverride: cryptoKeyResource
    });
    const dataDecipher = crypto2.createDecipheriv("aes-256-gcm", dek, dataIv);
    dataDecipher.setAAD(Buffer.from(`blob:${domain}:${aadContext}`, "utf8"));
    dataDecipher.setAuthTag(dataTag);
    return Buffer.concat([dataDecipher.update(ciphertext), dataDecipher.final()]);
  }
  return decryptBinaryBuffer(
    encrypted,
    aadContext,
    options?.overrideKey,
    domain,
    options?.previousOverrideKeys,
    env
  );
}
function signSessionBindingToken(sessionId, userId, loginEventId, overrideKey) {
  const { key } = resolveDomainKey("session_binding", { overrideKey });
  const payload = `${sessionId}.${userId}.${loginEventId}`;
  const sig = crypto2.createHmac("sha256", key).update(payload).digest("base64url");
  const token = `${sessionId}.${loginEventId}.${sig}`;
  const tokenHash = crypto2.createHash("sha256").update(token, "utf8").digest("hex");
  return { token, tokenHash };
}
function verifySessionBindingToken(token, expectedUserId, overrideKey, previousOverrideKeys) {
  const parts = (token || "").trim().split(".");
  if (parts.length !== 3) return { valid: false };
  const [sessionId, loginEventId, providedSig] = parts;
  if (!sessionId || !loginEventId || !providedSig) return { valid: false };
  const resolved = resolveDomainKey("session_binding", { overrideKey, previousOverrideKeys });
  const payload = `${sessionId}.${expectedUserId}.${loginEventId}`;
  for (const key of [resolved.key, ...resolved.previousKeys]) {
    const expectedSig = crypto2.createHmac("sha256", key).update(payload).digest("base64url");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length === b.length && crypto2.timingSafeEqual(a, b)) {
      const tokenHash = crypto2.createHash("sha256").update(token.trim(), "utf8").digest("hex");
      return { valid: true, sessionId, loginEventId, tokenHash };
    }
  }
  return { valid: false };
}
function signAuditIntegrityCheckpoint(payload, overrideKey) {
  const resolved = resolveDomainKey("audit_checkpoint", { overrideKey });
  const canonical = JSON.stringify({
    organizationId: payload.organizationId,
    latestAuditId: payload.latestAuditId,
    latestChainHash: payload.latestChainHash,
    chainedCount: payload.chainedCount,
    capturedAt: payload.capturedAt
  });
  const signature = crypto2.createHmac("sha256", resolved.key).update(canonical).digest("hex");
  return { signature, keyVersion: resolved.keyVersion };
}
function verifyAuditIntegrityCheckpoint(payload, signature, overrideKey, previousOverrideKeys) {
  const resolved = resolveDomainKey("audit_checkpoint", { overrideKey, previousOverrideKeys });
  const canonical = JSON.stringify({
    organizationId: payload.organizationId,
    latestAuditId: payload.latestAuditId,
    latestChainHash: payload.latestChainHash,
    chainedCount: payload.chainedCount,
    capturedAt: payload.capturedAt
  });
  for (const key of [resolved.key, ...resolved.previousKeys]) {
    const expected = crypto2.createHmac("sha256", key).update(canonical).digest("hex");
    const a = Buffer.from(signature, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length === b.length && crypto2.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}
function hashRecoveryCode(code) {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const salt = crypto2.randomBytes(16).toString("hex");
  const derived = crypto2.scryptSync(normalized, salt, 32).toString("hex");
  return `scrypt:${salt}:${derived}`;
}
function verifyRecoveryCodeHash(code, storedHash) {
  if (!storedHash || !storedHash.startsWith("scrypt:")) return false;
  const [, salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const derived = crypto2.scryptSync(normalized, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  return derived.length === expected.length && crypto2.timingSafeEqual(derived, expected);
}
function generateRecoveryCode() {
  const raw = crypto2.randomBytes(10).toString("hex").toUpperCase();
  return `${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}

// src/lib/vaultStorage.ts
import crypto4 from "crypto";
import fs3 from "fs/promises";
import path3 from "path";
import { Storage } from "@google-cloud/storage";

// src/lib/malwareScanner.ts
import crypto3 from "crypto";
import net from "net";
import path2 from "path";
var DEFAULT_VAULT_MAX_FILE_BYTES = Number(process.env.VAULT_MAX_FILE_BYTES) || 10 * 1024 * 1024;
var MAX_ARCHIVE_ENTRIES = 500;
var MAX_ARCHIVE_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
var MAX_ARCHIVE_COMPRESSION_RATIO = 100;
var ALLOWED_EXTENSIONS = /* @__PURE__ */ new Set([".pdf", ".png", ".jpg", ".jpeg", ".docx", ".xlsx", ".txt", ".csv"]);
var BLOCKED_EXTENSIONS = /* @__PURE__ */ new Set([
  ".exe",
  ".dll",
  ".bat",
  ".cmd",
  ".sh",
  ".ps1",
  ".js",
  ".mjs",
  ".cjs",
  ".html",
  ".htm",
  ".svg",
  ".php",
  ".jar",
  ".msi",
  ".scr",
  ".com",
  ".vbs",
  ".hta"
]);
function sanitizeUploadFileName(rawName) {
  const base = path2.basename(rawName || "document.bin").replace(/[\x00-\x1f<>:"/\\|?*]+/g, "_").trim();
  return base.slice(0, 180) || "document.bin";
}
function isScanStatusDownloadable(scanStatus) {
  return scanStatus === "CLEAN";
}
function inspectZipArchiveLimits(buffer) {
  let entryCount = 0;
  let totalUncompressedBytes = 0;
  let totalCompressedBytes = 0;
  for (let i = 0; i <= buffer.length - 46; i++) {
    if (buffer[i] === 80 && buffer[i + 1] === 75 && buffer[i + 2] === 1 && buffer[i + 3] === 2) {
      entryCount += 1;
      const compSize = buffer.readUInt32LE(i + 20);
      const uncompSize = buffer.readUInt32LE(i + 24);
      const nameLen = buffer.readUInt16LE(i + 28);
      const extraLen = buffer.readUInt16LE(i + 30);
      const commentLen = buffer.readUInt16LE(i + 32);
      if (i + 46 + nameLen <= buffer.length) {
        const entryName = buffer.subarray(i + 46, i + 46 + nameLen).toString("utf8");
        if (entryName.includes("..") || entryName.startsWith("/") || entryName.startsWith("\\")) {
          return {
            safe: false,
            reason: "Archive contains unsafe path traversal entry.",
            entryCount,
            totalUncompressedBytes,
            compressionRatio: 0
          };
        }
      }
      totalCompressedBytes += compSize;
      totalUncompressedBytes += uncompSize;
      if (entryCount > MAX_ARCHIVE_ENTRIES) {
        return {
          safe: false,
          reason: `Archive exceeds maximum entry limit (${MAX_ARCHIVE_ENTRIES}).`,
          entryCount,
          totalUncompressedBytes,
          compressionRatio: totalCompressedBytes > 0 ? totalUncompressedBytes / totalCompressedBytes : 0
        };
      }
      if (totalUncompressedBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
        return {
          safe: false,
          reason: `Archive exceeds maximum uncompressed size (${Math.round(MAX_ARCHIVE_UNCOMPRESSED_BYTES / (1024 * 1024))} MB).`,
          entryCount,
          totalUncompressedBytes,
          compressionRatio: totalCompressedBytes > 0 ? totalUncompressedBytes / totalCompressedBytes : 0
        };
      }
      i += 45 + nameLen + extraLen + commentLen;
    }
  }
  const compressionRatio = totalCompressedBytes > 0 ? Number((totalUncompressedBytes / totalCompressedBytes).toFixed(2)) : 1;
  if (totalUncompressedBytes > 1024 * 1024 && compressionRatio > MAX_ARCHIVE_COMPRESSION_RATIO) {
    return {
      safe: false,
      reason: `Archive compression ratio (${compressionRatio}x) exceeds safety limit (${MAX_ARCHIVE_COMPRESSION_RATIO}x).`,
      entryCount,
      totalUncompressedBytes,
      compressionRatio
    };
  }
  return { safe: true, entryCount, totalUncompressedBytes, compressionRatio };
}
function runStaticFileChecks(params) {
  const maxBytes = params.maxBytes ?? DEFAULT_VAULT_MAX_FILE_BYTES;
  const sanitizedFileName = sanitizeUploadFileName(params.fileName);
  const ext = path2.extname(sanitizedFileName).toLowerCase();
  const fileSizeBytes = params.buffer.length;
  const sha256Checksum = crypto3.createHash("sha256").update(params.buffer).digest("hex");
  if (fileSizeBytes === 0) {
    return {
      passed: false,
      code: "EMPTY_FILE_REJECTED",
      reason: "Empty files cannot be uploaded to the Secure Document Vault.",
      sanitizedFileName,
      detectedMimeType: "application/octet-stream",
      fileSizeBytes,
      sha256Checksum,
      scanStatus: "QUARANTINED",
      scanNotes: "Zero-byte file rejected."
    };
  }
  if (fileSizeBytes > maxBytes) {
    return {
      passed: false,
      code: "FILE_TOO_LARGE",
      reason: `File exceeds maximum allowed vault upload size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      sanitizedFileName,
      detectedMimeType: "application/octet-stream",
      fileSizeBytes,
      sha256Checksum,
      scanStatus: "QUARANTINED",
      scanNotes: "File size limit exceeded."
    };
  }
  if (BLOCKED_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      passed: false,
      code: "UNSAFE_FILE_REJECTED",
      reason: `File extension "${ext || "none"}" is blocked. Allowed formats: PDF, PNG, JPG, DOCX, XLSX, TXT, CSV.`,
      sanitizedFileName,
      detectedMimeType: "application/octet-stream",
      fileSizeBytes,
      sha256Checksum,
      scanStatus: "QUARANTINED",
      scanNotes: `Disallowed extension: ${ext}`
    };
  }
  const head = params.buffer.subarray(0, Math.min(params.buffer.length, 64));
  const headAscii = head.toString("latin1");
  const isMzExe = head.length >= 2 && head[0] === 77 && head[1] === 90;
  const isElf = head.length >= 4 && head[0] === 127 && head[1] === 69 && head[2] === 76 && head[3] === 70;
  const isMachO = head.length >= 4 && (head[0] === 207 && head[1] === 250 || head[0] === 254 && head[1] === 237);
  const isShebang = headAscii.startsWith("#!");
  const isHtmlOrScript = /<(script|html|svg|iframe|object|embed)\b/i.test(headAscii);
  if (isMzExe || isElf || isMachO || isShebang || isHtmlOrScript) {
    return {
      passed: false,
      code: "UNSAFE_FILE_REJECTED",
      reason: "File binary signature matches an executable, script, or active HTML/SVG payload and was rejected.",
      sanitizedFileName,
      detectedMimeType: "application/octet-stream",
      fileSizeBytes,
      sha256Checksum,
      scanStatus: "INFECTED",
      scanNotes: "Blocked executable/script magic-byte signature."
    };
  }
  const sampleText = params.buffer.subarray(0, Math.min(params.buffer.length, 4096)).toString("latin1");
  if (sampleText.includes("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")) {
    return {
      passed: false,
      code: "MALWARE_SIGNATURE_DETECTED",
      reason: "Malware test signature (EICAR) detected; file quarantined and blocked.",
      sanitizedFileName,
      detectedMimeType: "application/octet-stream",
      fileSizeBytes,
      sha256Checksum,
      scanStatus: "INFECTED",
      scanNotes: "EICAR standard antivirus test signature matched."
    };
  }
  let detectedMimeType = "";
  let archiveStats;
  if (headAscii.startsWith("%PDF-")) {
    detectedMimeType = "application/pdf";
  } else if (head.length >= 8 && head[0] === 137 && head[1] === 80 && head[2] === 78 && head[3] === 71) {
    detectedMimeType = "image/png";
  } else if (head.length >= 3 && head[0] === 255 && head[1] === 216 && head[2] === 255) {
    detectedMimeType = "image/jpeg";
  } else if (head.length >= 4 && head[0] === 80 && head[1] === 75 && head[2] === 3 && head[3] === 4) {
    const zipCheck = inspectZipArchiveLimits(params.buffer);
    archiveStats = {
      entryCount: zipCheck.entryCount,
      totalUncompressedBytes: zipCheck.totalUncompressedBytes,
      compressionRatio: zipCheck.compressionRatio
    };
    if (!zipCheck.safe) {
      return {
        passed: false,
        code: "UNSAFE_ARCHIVE_REJECTED",
        reason: zipCheck.reason || "Office archive exceeded safety limits.",
        sanitizedFileName,
        detectedMimeType: "application/zip",
        fileSizeBytes,
        sha256Checksum,
        scanStatus: "QUARANTINED",
        scanNotes: zipCheck.reason || "Archive bomb or path traversal blocked.",
        archiveStats
      };
    }
    if (ext === ".docx") {
      detectedMimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    } else if (ext === ".xlsx") {
      detectedMimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    }
  } else if (ext === ".txt" || ext === ".csv") {
    const hasNul = params.buffer.subarray(0, Math.min(params.buffer.length, 4096)).includes(0);
    if (!hasNul) {
      detectedMimeType = ext === ".csv" ? "text/csv" : "text/plain";
    }
  }
  const expectedByExt = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".txt": "text/plain",
    ".csv": "text/csv"
  };
  if (!detectedMimeType || detectedMimeType !== expectedByExt[ext]) {
    return {
      passed: false,
      code: "UNSAFE_FILE_REJECTED",
      reason: `File content signature does not match extension "${ext}". Spoofed or unsupported file types are blocked.`,
      sanitizedFileName,
      detectedMimeType: detectedMimeType || "application/octet-stream",
      fileSizeBytes,
      sha256Checksum,
      scanStatus: "QUARANTINED",
      scanNotes: `Magic-byte mismatch for extension ${ext}.`
    };
  }
  return {
    passed: true,
    code: "STATIC_CHECKS_PASSED",
    reason: "Static binary signature, extension/MIME match, archive limits, and SHA-256 checks passed.",
    sanitizedFileName,
    detectedMimeType,
    fileSizeBytes,
    sha256Checksum,
    scanStatus: "SCANNING",
    scanNotes: "Static binary checks passed; forwarding to external malware scanner.",
    archiveStats
  };
}
function validateHttpScannerUrl(rawUrl, isProd = false) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("MALWARE_SCANNER_ENDPOINT must use http:// or https://");
  }
  if (isProd && parsed.protocol !== "https:") {
    throw new Error("MALWARE_SCANNER_ENDPOINT must use https:// in production");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host === "metadata.google.internal" || host === "metadata") {
    throw new Error("Blocked metadata endpoint in MALWARE_SCANNER_ENDPOINT");
  }
  return parsed;
}
async function scanBufferWithClamAvTcp(buffer, host, port, timeoutMs = 8e3) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let responseData = "";
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => finish({ verdict: "SCAN_FAILED", rawReply: "ClamAV TCP timeout" }));
    socket.on("error", (err) => finish({ verdict: "SCAN_FAILED", rawReply: `ClamAV error: ${err.message}` }));
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(chunk.length, 0);
        socket.write(lenBuf);
        socket.write(chunk);
      }
      const endBuf = Buffer.alloc(4, 0);
      socket.write(endBuf);
    });
    socket.on("data", (chunk) => {
      responseData += chunk.toString("utf8");
    });
    socket.on("end", () => {
      const cleaned = responseData.replace(/\0/g, "").trim();
      if (/stream:\s*OK$/i.test(cleaned)) {
        finish({ verdict: "CLEAN", rawReply: cleaned });
      } else if (/FOUND$/i.test(cleaned)) {
        finish({ verdict: "INFECTED", rawReply: cleaned });
      } else {
        finish({ verdict: "SCAN_FAILED", rawReply: cleaned || "Unexpected ClamAV response" });
      }
    });
  });
}
async function pingClamAvTcp(host, port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let reply = "";
    let settled = false;
    const finish = (ok, msg) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, reply: msg });
    };
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => finish(false, "ClamAV PING timeout"));
    socket.on("error", (err) => finish(false, err.message));
    socket.on("connect", () => socket.write("zPING\0"));
    socket.on("data", (chunk) => {
      reply += chunk.toString("utf8");
    });
    socket.on("end", () => {
      const cleaned = reply.replace(/\0/g, "").trim();
      finish(cleaned === "PONG", cleaned || "Empty PING response");
    });
  });
}
async function scanBufferWithHttpAv(buffer, fileName, endpoint, apiKey, fetchImpl = fetch, env = process.env) {
  try {
    const safeUrl = validateHttpScannerUrl(endpoint, isProductionEnvironment(env));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8e3);
    try {
      const headers = {
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(fileName)
      };
      if (apiKey?.trim()) {
        headers["Authorization"] = `Bearer ${apiKey.trim()}`;
      }
      const res = await fetchImpl(safeUrl.toString(), {
        method: "POST",
        headers,
        body: new Uint8Array(buffer),
        signal: controller.signal
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { verdict: "SCAN_FAILED", rawReply: `HTTP AV returned ${res.status}`, evidence: body };
      }
      const status = String(body.status || body.verdict || "").toUpperCase();
      if (status === "CLEAN" || status === "OK" || body.clean === true) {
        return { verdict: "CLEAN", rawReply: "HTTP AV verified CLEAN", evidence: body };
      }
      if (status === "INFECTED" || status === "MALWARE" || body.infected === true) {
        return { verdict: "INFECTED", rawReply: String(body.signature || "Malware detected"), evidence: body };
      }
      return { verdict: "SCAN_FAILED", rawReply: "Unrecognized HTTP AV verdict", evidence: body };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      verdict: "SCAN_FAILED",
      rawReply: err instanceof Error ? err.message : "HTTP AV request failed"
    };
  }
}
function getConfiguredScannerEngine(env = process.env) {
  if (env.CLAMAV_HOST?.trim()) {
    const port = Number(env.CLAMAV_PORT) || 3310;
    return { engine: "CLAMAV_TCP", target: `${env.CLAMAV_HOST.trim()}:${port}` };
  }
  if (env.MALWARE_SCANNER_ENDPOINT?.trim()) {
    return { engine: "HTTP_AV_SERVICE", target: env.MALWARE_SCANNER_ENDPOINT.trim() };
  }
  return { engine: "NONE_UNPROVISIONED", target: null };
}
async function verifyMalwareScannerConnectivity(options) {
  const env = options?.env ?? process.env;
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const cfg = getConfiguredScannerEngine(env);
  if (cfg.engine === "NONE_UNPROVISIONED") {
    return {
      configured: false,
      connected: false,
      engine: "NONE_UNPROVISIONED",
      target: null,
      status: "BLOCKED",
      detail: "Neither CLAMAV_HOST nor MALWARE_SCANNER_ENDPOINT is provisioned. External malware scanning is BLOCKED.",
      checkedAt
    };
  }
  if (cfg.engine === "CLAMAV_TCP") {
    const host = env.CLAMAV_HOST.trim();
    const port = Number(env.CLAMAV_PORT) || 3310;
    const ping = await pingClamAvTcp(host, port);
    return {
      configured: true,
      connected: ping.ok,
      engine: "CLAMAV_TCP",
      target: `${host}:${port}`,
      status: ping.ok ? "CONNECTED" : "FAILED",
      detail: ping.ok ? `ClamAV daemon responded PONG at ${host}:${port}` : `ClamAV PING failed: ${ping.reply}`,
      checkedAt
    };
  }
  try {
    const url = validateHttpScannerUrl(env.MALWARE_SCANNER_ENDPOINT.trim(), isProductionEnvironment(env));
    const healthUrl = new URL("/health", url.origin);
    const fetchImpl = options?.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3e3);
    try {
      const res = await fetchImpl(healthUrl.toString(), { method: "GET", signal: controller.signal });
      return {
        configured: true,
        connected: res.ok,
        engine: "HTTP_AV_SERVICE",
        target: url.origin,
        status: res.ok ? "CONNECTED" : "FAILED",
        detail: res.ok ? `HTTP malware scanner health check passed (${res.status}).` : `HTTP malware scanner health check returned ${res.status}.`,
        checkedAt
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      configured: true,
      connected: false,
      engine: "HTTP_AV_SERVICE",
      target: cfg.target,
      status: "FAILED",
      detail: `HTTP malware scanner probe failed: ${err instanceof Error ? err.message : "unreachable"}`,
      checkedAt
    };
  }
}
async function scanUploadedBuffer(params) {
  const env = params.env ?? process.env;
  const scannedAt = (/* @__PURE__ */ new Date()).toISOString();
  const lifecycleTrail = ["UPLOADING", "QUARANTINED"];
  const staticRes = runStaticFileChecks({
    fileName: params.fileName,
    claimedMimeType: params.claimedMimeType,
    buffer: params.buffer,
    maxBytes: params.maxBytes
  });
  if (!staticRes.passed) {
    lifecycleTrail.push(staticRes.scanStatus);
    return {
      allowedToStore: false,
      releasedForDownload: false,
      code: staticRes.code,
      reason: staticRes.reason,
      sanitizedFileName: staticRes.sanitizedFileName,
      detectedMimeType: staticRes.detectedMimeType,
      fileSizeBytes: staticRes.fileSizeBytes,
      sha256Checksum: staticRes.sha256Checksum,
      lifecycleTrail,
      scanStatus: staticRes.scanStatus,
      scannerEngine: "NONE_UNPROVISIONED",
      scannedAt,
      scanNotes: staticRes.scanNotes,
      scannerEvidenceJson: {
        stage: "STATIC_BINARY_INSPECTION",
        code: staticRes.code,
        sha256: staticRes.sha256Checksum,
        archiveStats: staticRes.archiveStats ?? null,
        scannedAt
      }
    };
  }
  lifecycleTrail.push("SCANNING");
  if (params.externalScannerOverride) {
    const extRes = await params.externalScannerOverride(params.buffer, staticRes.sanitizedFileName);
    lifecycleTrail.push(extRes.verdict);
    return {
      allowedToStore: extRes.verdict !== "INFECTED",
      releasedForDownload: extRes.verdict === "CLEAN",
      code: extRes.verdict === "CLEAN" ? "SCAN_CLEAN" : extRes.verdict === "INFECTED" ? "MALWARE_SIGNATURE_DETECTED" : "MALWARE_SCAN_FAILED",
      reason: extRes.verdict === "CLEAN" ? "File passed static inspection and external malware scanning." : extRes.verdict === "INFECTED" ? `Malware detected by ${extRes.engine}: ${extRes.rawReply}` : `External malware scan failed (${extRes.rawReply}); file remains quarantined.`,
      sanitizedFileName: staticRes.sanitizedFileName,
      detectedMimeType: staticRes.detectedMimeType,
      fileSizeBytes: staticRes.fileSizeBytes,
      sha256Checksum: staticRes.sha256Checksum,
      lifecycleTrail,
      scanStatus: extRes.verdict,
      scannerEngine: extRes.engine,
      scannedAt,
      scanNotes: `${extRes.engine}: ${extRes.rawReply}`,
      scannerEvidenceJson: {
        engine: extRes.engine,
        verdict: extRes.verdict,
        rawReply: extRes.rawReply,
        sha256: staticRes.sha256Checksum,
        archiveStats: staticRes.archiveStats ?? null,
        evidence: extRes.evidence ?? null,
        scannedAt
      }
    };
  }
  const cfg = getConfiguredScannerEngine(env);
  if (cfg.engine === "CLAMAV_TCP") {
    const host = env.CLAMAV_HOST.trim();
    const port = Number(env.CLAMAV_PORT) || 3310;
    const clam = await scanBufferWithClamAvTcp(params.buffer, host, port);
    lifecycleTrail.push(clam.verdict);
    return {
      allowedToStore: clam.verdict !== "INFECTED",
      releasedForDownload: clam.verdict === "CLEAN",
      code: clam.verdict === "CLEAN" ? "SCAN_CLEAN" : clam.verdict === "INFECTED" ? "MALWARE_SIGNATURE_DETECTED" : "MALWARE_SCAN_FAILED",
      reason: clam.verdict === "CLEAN" ? "File verified CLEAN by ClamAV TCP INSTREAM engine." : clam.verdict === "INFECTED" ? `ClamAV detected malware: ${clam.rawReply}` : `ClamAV scan failed (${clam.rawReply}); file quarantined and blocked from download.`,
      sanitizedFileName: staticRes.sanitizedFileName,
      detectedMimeType: staticRes.detectedMimeType,
      fileSizeBytes: staticRes.fileSizeBytes,
      sha256Checksum: staticRes.sha256Checksum,
      lifecycleTrail,
      scanStatus: clam.verdict,
      scannerEngine: "CLAMAV_TCP",
      scannedAt,
      scanNotes: `CLAMAV_TCP (${host}:${port}): ${clam.rawReply}`,
      scannerEvidenceJson: {
        engine: "CLAMAV_TCP",
        target: `${host}:${port}`,
        verdict: clam.verdict,
        rawReply: clam.rawReply,
        sha256: staticRes.sha256Checksum,
        archiveStats: staticRes.archiveStats ?? null,
        scannedAt
      }
    };
  }
  if (cfg.engine === "HTTP_AV_SERVICE") {
    const httpAv = await scanBufferWithHttpAv(
      params.buffer,
      staticRes.sanitizedFileName,
      env.MALWARE_SCANNER_ENDPOINT.trim(),
      env.MALWARE_SCANNER_API_KEY,
      fetch,
      env
    );
    lifecycleTrail.push(httpAv.verdict);
    return {
      allowedToStore: httpAv.verdict !== "INFECTED",
      releasedForDownload: httpAv.verdict === "CLEAN",
      code: httpAv.verdict === "CLEAN" ? "SCAN_CLEAN" : httpAv.verdict === "INFECTED" ? "MALWARE_SIGNATURE_DETECTED" : "MALWARE_SCAN_FAILED",
      reason: httpAv.verdict === "CLEAN" ? "File verified CLEAN by external HTTP AV service." : httpAv.verdict === "INFECTED" ? `External HTTP AV detected malware: ${httpAv.rawReply}` : `External HTTP AV scan failed (${httpAv.rawReply}); file quarantined and blocked from download.`,
      sanitizedFileName: staticRes.sanitizedFileName,
      detectedMimeType: staticRes.detectedMimeType,
      fileSizeBytes: staticRes.fileSizeBytes,
      sha256Checksum: staticRes.sha256Checksum,
      lifecycleTrail,
      scanStatus: httpAv.verdict,
      scannerEngine: "HTTP_AV_SERVICE",
      scannedAt,
      scanNotes: `HTTP_AV_SERVICE: ${httpAv.rawReply}`,
      scannerEvidenceJson: {
        engine: "HTTP_AV_SERVICE",
        verdict: httpAv.verdict,
        rawReply: httpAv.rawReply,
        sha256: staticRes.sha256Checksum,
        archiveStats: staticRes.archiveStats ?? null,
        evidence: httpAv.evidence ?? null,
        scannedAt
      }
    };
  }
  const terminalStatus = isProductionEnvironment(env) ? "SCAN_FAILED" : "QUARANTINED";
  lifecycleTrail.push(terminalStatus);
  return {
    allowedToStore: true,
    releasedForDownload: false,
    code: "EXTERNAL_AV_UNPROVISIONED",
    reason: "Static binary checks passed, but external malware scanner (ClamAV/HTTP AV) is not provisioned. File is stored encrypted in quarantine and blocked from download until verified CLEAN.",
    sanitizedFileName: staticRes.sanitizedFileName,
    detectedMimeType: staticRes.detectedMimeType,
    fileSizeBytes: staticRes.fileSizeBytes,
    sha256Checksum: staticRes.sha256Checksum,
    lifecycleTrail,
    scanStatus: terminalStatus,
    scannerEngine: "NONE_UNPROVISIONED",
    scannedAt,
    scanNotes: "Static magic-byte, archive, and EICAR checks passed. External AV engine is not provisioned (BLOCKED); download remains blocked until verified CLEAN.",
    scannerEvidenceJson: {
      engine: "NONE_UNPROVISIONED",
      verdict: terminalStatus,
      staticChecksPassed: true,
      sha256: staticRes.sha256Checksum,
      archiveStats: staticRes.archiveStats ?? null,
      scannedAt
    }
  };
}

// src/lib/vaultStorage.ts
var PRIVATE_VAULT_DIR = path3.resolve(process.cwd(), ".private-vault");
var gcsStorageSingleton = null;
function getGcsClient() {
  if (!gcsStorageSingleton) {
    gcsStorageSingleton = new Storage();
  }
  return gcsStorageSingleton;
}
function createGcsPrivateStorageProvider(bucketName, storageClient) {
  const client = storageClient ?? getGcsClient();
  const bucket = client.bucket(bucketName);
  return {
    providerName: "GCS_PRIVATE",
    async upload({ objectKey, encryptedBuffer, sha256Plaintext, contentType }) {
      const file = bucket.file(objectKey);
      await file.save(encryptedBuffer, {
        resumable: false,
        contentType: "application/octet-stream",
        validation: "crc32c",
        metadata: {
          cacheControl: "no-store, private",
          metadata: {
            lhseEncrypted: "aes-256-gcm-v30",
            lhseSha256Plaintext: sha256Plaintext,
            lhseOriginalContentType: contentType
          }
        }
      });
      const [meta] = await file.getMetadata();
      return {
        storageProvider: "GCS_PRIVATE",
        storageObjectKey: objectKey,
        storageGeneration: meta.generation ? String(meta.generation) : null
      };
    },
    async download(objectKey) {
      const file = bucket.file(objectKey);
      const [bytes] = await file.download({ validation: "crc32c" });
      return bytes;
    },
    async delete(objectKey) {
      const file = bucket.file(objectKey);
      await file.delete({ ignoreNotFound: true });
    },
    async getMetadata(objectKey) {
      const file = bucket.file(objectKey);
      const [exists] = await file.exists();
      if (!exists) return { sizeBytes: 0, generation: null, exists: false };
      const [meta] = await file.getMetadata();
      return {
        sizeBytes: Number(meta.size || 0),
        generation: meta.generation ? String(meta.generation) : null,
        exists: true
      };
    },
    async verifyConnectivity() {
      const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
      try {
        const [meta] = await bucket.getMetadata();
        const ubla = Boolean(meta?.iamConfiguration?.uniformBucketLevelAccess?.enabled);
        const pap = String(meta?.iamConfiguration?.publicAccessPrevention || "unspecified");
        const strictlyPrivate = ubla && pap === "enforced";
        return {
          configured: true,
          connected: true,
          provider: "GCS_PRIVATE",
          bucketName,
          uniformBucketLevelAccess: ubla,
          publicAccessPrevention: pap,
          status: strictlyPrivate ? "CONNECTED" : "PARTIAL",
          detail: strictlyPrivate ? `Private GCS bucket "${bucketName}" verified connected (Uniform Bucket-Level Access + Public Access Prevention enforced).` : `GCS bucket "${bucketName}" reachable, but strict private controls incomplete (UBLA=${ubla}, PAP=${pap}).`,
          checkedAt
        };
      } catch (err) {
        return {
          configured: true,
          connected: false,
          provider: "GCS_PRIVATE",
          bucketName,
          uniformBucketLevelAccess: null,
          publicAccessPrevention: null,
          status: "FAILED",
          detail: `GCS bucket "${bucketName}" verification failed: ${err instanceof Error ? err.message.slice(0, 180) : "unreachable"}`,
          checkedAt
        };
      }
    }
  };
}
function createLocalDevStorageProvider() {
  return {
    providerName: "LOCAL_PRIVATE_ENCRYPTED",
    async upload({ objectKey, encryptedBuffer }) {
      const fullPath = path3.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path3.sep)) {
        throw new Error("Invalid private storage object path.");
      }
      await fs3.mkdir(path3.dirname(fullPath), { recursive: true });
      await fs3.writeFile(fullPath, encryptedBuffer, { mode: 384 });
      return {
        storageProvider: "LOCAL_PRIVATE_ENCRYPTED",
        storageObjectKey: objectKey,
        storageGeneration: `local-${Date.now()}`
      };
    },
    async download(objectKey) {
      const fullPath = path3.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path3.sep)) {
        throw new Error("Invalid storage object key.");
      }
      return await fs3.readFile(fullPath);
    },
    async delete(objectKey) {
      const fullPath = path3.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path3.sep)) return;
      await fs3.unlink(fullPath).catch(() => void 0);
    },
    async getMetadata(objectKey) {
      const fullPath = path3.resolve(PRIVATE_VAULT_DIR, objectKey);
      if (!fullPath.startsWith(PRIVATE_VAULT_DIR + path3.sep)) {
        return { sizeBytes: 0, generation: null, exists: false };
      }
      try {
        const st = await fs3.stat(fullPath);
        return { sizeBytes: st.size, generation: String(st.mtimeMs), exists: true };
      } catch {
        return { sizeBytes: 0, generation: null, exists: false };
      }
    },
    async verifyConnectivity() {
      return {
        configured: false,
        connected: false,
        provider: "LOCAL_PRIVATE_ENCRYPTED",
        bucketName: null,
        uniformBucketLevelAccess: null,
        publicAccessPrevention: null,
        status: "BLOCKED",
        detail: "GCS_VAULT_BUCKET is not provisioned. Non-production encrypted local storage (.private-vault/) is active for staging/development only.",
        checkedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
  };
}
function createUnavailableStorageProvider() {
  const failClosed = () => {
    const err = new Error(
      "Private Google Cloud Storage vault bucket (GCS_VAULT_BUCKET) is required in production. Refusing local ephemeral fallback."
    );
    err.code = "STORAGE_SERVICE_UNAVAILABLE";
    err.statusCode = 503;
    throw err;
  };
  return {
    providerName: "UNAVAILABLE",
    async upload() {
      return failClosed();
    },
    async download() {
      return failClosed();
    },
    async delete() {
      return failClosed();
    },
    async getMetadata() {
      return failClosed();
    },
    async verifyConnectivity() {
      return {
        configured: false,
        connected: false,
        provider: "UNAVAILABLE",
        bucketName: null,
        uniformBucketLevelAccess: null,
        publicAccessPrevention: null,
        status: "BLOCKED",
        detail: "Production fail-closed: GCS_VAULT_BUCKET is not configured. Document storage is unavailable.",
        checkedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
  };
}
function resolveVaultStorageProvider(env = process.env, storageClient) {
  const bucketName = (env.GCS_VAULT_BUCKET || "").trim();
  if (bucketName.length > 0) {
    return createGcsPrivateStorageProvider(bucketName, storageClient);
  }
  if (isProductionEnvironment(env)) {
    return createUnavailableStorageProvider();
  }
  return createLocalDevStorageProvider();
}
async function checkVaultInfrastructureLive(env = process.env) {
  const provider = resolveVaultStorageProvider(env);
  const [storageCheck, scannerCheck] = await Promise.all([
    provider.verifyConnectivity(),
    verifyMalwareScannerConnectivity({ env })
  ]);
  return {
    gcsBucketConfigured: storageCheck.configured,
    gcsConnected: storageCheck.connected,
    externalAvConfigured: scannerCheck.configured,
    externalAvConnected: scannerCheck.connected,
    activeStorageProvider: storageCheck.provider === "GCS_PRIVATE" && !storageCheck.connected ? "UNAVAILABLE" : storageCheck.provider,
    gcsStatus: storageCheck.status,
    malwareScannerStatus: scannerCheck.status,
    detail: `${storageCheck.detail} | ${scannerCheck.detail}`
  };
}
function getVaultInfrastructureStatus(env = process.env) {
  const gcsBucketConfigured = Boolean(env.GCS_VAULT_BUCKET?.trim());
  const externalAvConfigured = Boolean(env.CLAMAV_HOST?.trim() || env.MALWARE_SCANNER_ENDPOINT?.trim());
  const activeStorageProvider = gcsBucketConfigured ? "GCS_PRIVATE" : isProductionEnvironment(env) ? "UNAVAILABLE" : "LOCAL_PRIVATE_ENCRYPTED";
  return {
    gcsBucketConfigured,
    gcsConnected: false,
    // Synchronous snapshot never claims CONNECTED without live verification
    externalAvConfigured,
    externalAvConnected: false,
    activeStorageProvider,
    gcsStatus: gcsBucketConfigured ? "CONFIGURED" : "BLOCKED",
    malwareScannerStatus: externalAvConfigured ? "CONFIGURED" : "BLOCKED"
  };
}
async function storeEncryptedPrivateBlob(params) {
  const objectKey = `${params.organizationId}/${params.documentId}/v${params.versionNumber}-${crypto4.randomUUID()}.enc`;
  const sha256Checksum = crypto4.createHash("sha256").update(params.buffer).digest("hex");
  const encrypted = await encryptBinaryBufferAsync(params.buffer, objectKey, {
    domain: "vault",
    env: params.env,
    kmsClient: params.kmsClient
  });
  const provider = params.providerOverride ?? resolveVaultStorageProvider(params.env ?? process.env);
  const uploaded = await provider.upload({
    objectKey,
    encryptedBuffer: encrypted,
    sha256Plaintext: sha256Checksum,
    contentType: params.contentType || "application/octet-stream"
  });
  return {
    ...uploaded,
    sha256Checksum
  };
}
async function readEncryptedPrivateBlob(storageObjectKey, options) {
  const env = options?.env ?? process.env;
  const provider = options?.providerOverride ?? (options?.storageProvider === "LOCAL_PRIVATE_ENCRYPTED" && !isProductionEnvironment(env) ? createLocalDevStorageProvider() : resolveVaultStorageProvider(env));
  const encrypted = await provider.download(storageObjectKey);
  const plaintext = await decryptBinaryBufferAsync(encrypted, storageObjectKey, {
    domain: "vault",
    env,
    kmsClient: options?.kmsClient
  });
  if (options?.expectedSha256) {
    const actualSha = crypto4.createHash("sha256").update(plaintext).digest("hex");
    if (actualSha !== options.expectedSha256) {
      const err = new Error("Vault blob SHA-256 integrity mismatch.");
      err.code = "VAULT_CHECKSUM_MISMATCH";
      throw err;
    }
  }
  return plaintext;
}
async function deleteEncryptedPrivateBlob(storageObjectKey, options) {
  if (!storageObjectKey) return;
  const env = options?.env ?? process.env;
  const provider = options?.providerOverride ?? (options?.storageProvider === "LOCAL_PRIVATE_ENCRYPTED" && !isProductionEnvironment(env) ? createLocalDevStorageProvider() : resolveVaultStorageProvider(env));
  await provider.delete(storageObjectKey).catch(() => void 0);
}
function createSignedDownloadToken(payload, ttlMs = 6e4, overrideKey) {
  const resolved = resolveDomainKey("download_token", { overrideKey });
  const full = {
    ...payload,
    expMs: Date.now() + ttlMs,
    nonce: crypto4.randomBytes(12).toString("hex"),
    keyVersion: resolved.keyVersion
  };
  const bodyB64 = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = crypto4.createHmac("sha256", resolved.key).update(bodyB64).digest("base64url");
  return {
    token: `${bodyB64}.${sig}`,
    expiresAt: new Date(full.expMs).toISOString()
  };
}
function verifySignedDownloadToken(token, nowMs = Date.now(), overrideKey, previousOverrideKeys) {
  const [bodyB64, sigB64] = (token || "").split(".");
  if (!bodyB64 || !sigB64) {
    return { valid: false, code: "INVALID_DOWNLOAD_TOKEN" };
  }
  try {
    const resolved = resolveDomainKey("download_token", { overrideKey, previousOverrideKeys });
    const sigBuf = Buffer.from(sigB64, "utf8");
    let signatureMatched = false;
    for (const candidate of [resolved.key, ...resolved.previousKeys]) {
      const expectedSig = crypto4.createHmac("sha256", candidate).update(bodyB64).digest("base64url");
      const expBuf = Buffer.from(expectedSig, "utf8");
      if (sigBuf.length === expBuf.length && crypto4.timingSafeEqual(sigBuf, expBuf)) {
        signatureMatched = true;
        break;
      }
    }
    if (!signatureMatched) {
      return { valid: false, code: "INVALID_DOWNLOAD_TOKEN" };
    }
    const parsed = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8"));
    if (!parsed.docId || !parsed.userId || !parsed.sessionId || typeof parsed.versionNumber !== "number" || typeof parsed.expMs !== "number") {
      return { valid: false, code: "INVALID_DOWNLOAD_TOKEN" };
    }
    if (parsed.expMs <= nowMs) {
      return { valid: false, code: "DOWNLOAD_TOKEN_EXPIRED" };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, code: "INVALID_DOWNLOAD_TOKEN" };
  }
}

// src/db/repository.ts
var UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function getConfiguredBootstrapOwnerEmail() {
  return (process.env.BOOTSTRAP_OWNER_EMAIL || "").trim().toLowerCase();
}
function sanitizeUserRecord(user) {
  const {
    mfaSecret: _s1,
    mfaSecretEncrypted: _s2,
    mfaPendingSecretEncrypted: _s3,
    mfaRecoveryCodeHash: _s4,
    ...safe
  } = user;
  return safe;
}
function sanitizeVaultDocumentRecord(doc) {
  const { storageObjectKey, ...safe } = doc;
  return {
    ...safe,
    hasBinaryFile: Boolean(storageObjectKey)
  };
}
async function writeSecurityEvent(params) {
  try {
    const [row] = await db.insert(securityEvents).values({
      organizationId: params.organizationId,
      officeId: params.officeId ?? null,
      departmentId: params.departmentId ?? null,
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? "",
      eventType: params.eventType,
      severity: params.severity ?? "INFO",
      correlationId: params.correlationId ?? "",
      ipAddress: (params.ipAddress ?? "").slice(0, 64),
      detailsJson: redactSensitiveMetadata(params.detailsJson),
      createdBy: params.actorUserId ?? null,
      updatedBy: params.actorUserId ?? null,
      status: "RECORDED"
    }).returning();
    return row;
  } catch (error) {
    console.error("[LHSE SecurityEvent] Failed to record security event:", params.eventType, error);
    return null;
  }
}
var DEFAULT_TAX_CONFIG = {
  vatRatePercent: 10,
  ssoEmployeePercent: 5.5,
  ssoEmployerPercent: 6,
  payrollCutoffDay: 25,
  dateFormat: "DD/MM/YYYY",
  workingHoursPerDay: 8,
  pitBracketsLak: [
    { upToLak: 13e5, ratePercent: 0 },
    { upToLak: 5e6, ratePercent: 5 },
    { upToLak: 15e6, ratePercent: 10 },
    { upToLak: 25e6, ratePercent: 15 },
    { upToLak: 65e6, ratePercent: 20 },
    { upToLak: null, ratePercent: 25 }
  ]
};
function extractPgCode(error) {
  if (!error || typeof error !== "object") return null;
  if ("code" in error && typeof error.code === "string") {
    return error.code;
  }
  if ("cause" in error) {
    return extractPgCode(error.cause);
  }
  return null;
}
function wrapDbError(context, error) {
  const pgCode = extractPgCode(error);
  console.error(`[LHSE DB] ${context}:`, pgCode ?? (error instanceof Error ? error.message : "Unknown DB error"));
  if (pgCode === "23505") {
    const err = new Error("A record with the same unique code already exists.");
    err.code = "DB_UNIQUE_VIOLATION";
    throw err;
  }
  if (pgCode === "23503") {
    const err = new Error("Referenced organization, office, department, or manager record was not found.");
    err.code = "DB_FOREIGN_KEY_VIOLATION";
    throw err;
  }
  throw new Error("Database operation could not be completed. Please try again.", { cause: error });
}
async function getPrimaryOrganization() {
  try {
    const existing = await db.select().from(organizations).where(eq(organizations.code, "LHSE")).limit(1);
    if (existing.length > 0) return existing[0];
    const inserted = await db.insert(organizations).values({
      code: "LHSE",
      nameLo: "\u0E9A\u0ECD\u0EA5\u0EB4\u0EAA\u0EB1\u0E94 LHSE Enterprise",
      nameEn: "LHSE Enterprise",
      defaultLanguage: "lo",
      secondaryLanguage: "en",
      timezone: "Asia/Vientiane",
      currency: "LAK",
      targetHeadcount: 103,
      taxConfigJson: DEFAULT_TAX_CONFIG,
      status: "ACTIVE"
    }).onConflictDoUpdate({
      target: organizations.code,
      set: { updatedAt: /* @__PURE__ */ new Date() }
    }).returning();
    return inserted[0];
  } catch (error) {
    wrapDbError("getPrimaryOrganization", error);
  }
}
async function resolveAuthorizedUser(uid, email, displayName, authFlags) {
  try {
    const org = await getPrimaryOrganization();
    const normalizedEmail = email.trim().toLowerCase();
    const [byUid] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    const [byEmail] = byUid ? [void 0] : await db.select().from(users).where(sql`lower(${users.email}) = ${normalizedEmail}`).limit(1);
    const decision = evaluateUserSignInAuthorization({
      uid,
      email: normalizedEmail,
      emailVerified: authFlags.emailVerified,
      existingByUid: byUid ? { id: byUid.id, status: byUid.status } : null,
      existingByEmail: byEmail ? { id: byEmail.id, uid: byEmail.uid, status: byEmail.status } : null,
      configuredOwnerEmail: getConfiguredBootstrapOwnerEmail()
    });
    if (!decision.allowed) {
      await Promise.all([
        writeAuditLog({
          organizationId: org.id,
          actorEmail: normalizedEmail,
          actorRole: "UNAUTHENTICATED",
          module: "AUTH",
          action: "UNAUTHORIZED_SIGNIN_BLOCKED",
          entityType: "users",
          entityId: uid,
          summaryLo: `\u0E9A\u0EA5\u0EB1\u0EAD\u0E81\u0E81\u0EB2\u0E99\u0EC0\u0E82\u0EBB\u0EC9\u0EB2\u0EAA\u0EB9\u0EC8\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0E82\u0EAD\u0E87\u0E9A\u0EB1\u0E99\u0E8A\u0EB5\u0E97\u0EB5\u0EC8\u0E9A\u0ECD\u0EC8\u0EC4\u0E94\u0EC9\u0EAE\u0EB1\u0E9A\u0EAD\u0EB0\u0E99\u0EB8\u0E8D\u0EB2\u0E94 ${normalizedEmail} (${decision.code})`,
          summaryEn: `Blocked unauthorized sign-in attempt for ${normalizedEmail} (${decision.code})`,
          metadataJson: { reasonCode: decision.code, correlationId: authFlags.correlationId }
        }).catch(() => void 0),
        writeSecurityEvent({
          organizationId: org.id,
          actorEmail: normalizedEmail,
          eventType: "UNAUTHORIZED_SIGNIN_BLOCKED",
          severity: "WARNING",
          correlationId: authFlags.correlationId,
          ipAddress: authFlags.ipAddress,
          detailsJson: { reasonCode: decision.code }
        })
      ]);
      const err = new Error(decision.reason);
      err.code = decision.code;
      throw err;
    }
    if (decision.mode === "EXISTING_UID" && byUid) {
      const [updated] = await db.update(users).set({
        email: normalizedEmail,
        displayName: displayName || byUid.displayName,
        lastLoginAt: /* @__PURE__ */ new Date(),
        updatedAt: /* @__PURE__ */ new Date()
      }).where(eq(users.id, byUid.id)).returning();
      return updated;
    }
    if (decision.mode === "BIND_PREAUTHORIZED_EMAIL" && byEmail) {
      const [bound] = await db.update(users).set({
        uid,
        email: normalizedEmail,
        displayName: displayName || byEmail.displayName,
        lastLoginAt: /* @__PURE__ */ new Date(),
        updatedAt: /* @__PURE__ */ new Date(),
        version: sql`${users.version} + 1`
      }).where(eq(users.id, byEmail.id)).returning();
      await writeAuditLog({
        organizationId: org.id,
        officeId: bound.officeId,
        departmentId: bound.departmentId,
        actorUserId: bound.id,
        actorEmail: bound.email,
        actorRole: bound.roleCode,
        module: "AUTH",
        action: "USER_UID_BOUND",
        entityType: "users",
        entityId: bound.id,
        summaryLo: `\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99 \u0EC1\u0EA5\u0EB0 \u0E9C\u0EB9\u0E81\u0E9A\u0EB1\u0E99\u0E8A\u0EB5 Google \u0E81\u0EB1\u0E9A\u0E9A\u0EB1\u0E99\u0E8A\u0EB5\u0E97\u0EB5\u0EC8\u0EA5\u0EBB\u0E87\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0EA5\u0EC8\u0EA7\u0E87\u0EDC\u0EC9\u0EB2 ${bound.email}`,
        summaryEn: `Bound verified Google account to pre-authorized user ${bound.email}`,
        metadataJson: { correlationId: authFlags.correlationId }
      });
      return bound;
    }
    const defaultOffice = await db.select().from(offices).where(eq(offices.code, "VTE-HQ")).limit(1);
    const defaultDept = await db.select().from(departments).where(eq(departments.code, "ADM-FIN")).limit(1);
    const [createdOwner] = await db.insert(users).values({
      uid,
      organizationId: org.id,
      officeId: defaultOffice[0]?.id ?? null,
      departmentId: defaultDept[0]?.id ?? null,
      email: normalizedEmail,
      displayName: displayName || normalizedEmail.split("@")[0] || "LHSE Executive",
      roleCode: "EXECUTIVE_MD",
      mfaState: "NOT_ENROLLED",
      mfaVerified: false,
      mfaEnabled: false,
      lastLoginAt: /* @__PURE__ */ new Date(),
      status: "ACTIVE"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: createdOwner.officeId,
      departmentId: createdOwner.departmentId,
      actorUserId: createdOwner.id,
      actorEmail: createdOwner.email,
      actorRole: createdOwner.roleCode,
      module: "AUTH",
      action: "OWNER_BOOTSTRAPPED",
      entityType: "users",
      entityId: createdOwner.id,
      summaryLo: `\u0EC0\u0E9B\u0EB5\u0E94\u0EC3\u0E8A\u0EC9\u0E87\u0EB2\u0E99\u0E9A\u0EB1\u0E99\u0E8A\u0EB5\u0EC0\u0E88\u0EBB\u0EC9\u0EB2\u0E82\u0EAD\u0E87\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0E88\u0EB2\u0E81 environment configuration ${createdOwner.email}`,
      summaryEn: `Bootstrapped environment-configured organization executive ${createdOwner.email}`
    });
    return createdOwner;
  } catch (error) {
    if (error instanceof Error && ["UNAUTHORIZED_USER_REGISTRATION_DISABLED", "ACCOUNT_INACTIVE", "TOKEN_EMAIL_UNVERIFIED"].includes(
      error.code ?? ""
    )) {
      throw error;
    }
    wrapDbError("resolveAuthorizedUser", error);
  }
}
function deriveDeviceLabel(userAgent) {
  const ua = userAgent.toLowerCase();
  if (ua.includes("edg/")) return "Microsoft Edge";
  if (ua.includes("chrome/")) return "Google Chrome";
  if (ua.includes("firefox/")) return "Mozilla Firefox";
  if (ua.includes("safari/") && !ua.includes("chrome/")) return "Apple Safari";
  if (ua.includes("curl/")) return "API Client (cURL)";
  return "Web Browser";
}
async function resolveOrCreatePersistentSession(params) {
  try {
    const now = /* @__PURE__ */ new Date();
    if (params.sessionBindingToken && params.sessionBindingToken.trim().length > 0) {
      const verified = verifySessionBindingToken(params.sessionBindingToken, params.user.id);
      if (!verified.valid || !verified.sessionId || !verified.tokenHash || !UUID_REGEX.test(verified.sessionId)) {
        const err = new Error("Invalid or forged session binding token. Please sign in again.");
        err.code = "INVALID_SESSION_BINDING";
        throw err;
      }
      const [bound] = await db.select().from(userSessions).where(eq(userSessions.id, verified.sessionId)).limit(1);
      if (!bound || bound.userId !== params.user.id) {
        const err = new Error("Bound session does not match authenticated account.");
        err.code = "INVALID_SESSION_BINDING";
        throw err;
      }
      if (bound.bindingTokenHash && bound.bindingTokenHash !== verified.tokenHash) {
        const err = new Error("Session binding credential mismatch.");
        err.code = "INVALID_SESSION_BINDING";
        throw err;
      }
      if (bound.status === "ACTIVE" && bound.revokedAt === null && bound.expiresAt > now) {
        if (now.getTime() - bound.lastActivityAt.getTime() > 6e4) {
          await db.update(userSessions).set({ lastActivityAt: now, updatedAt: now }).where(eq(userSessions.id, bound.id));
        }
      }
      return { session: bound, issuedBindingToken: params.sessionBindingToken.trim() };
    }
    if (params.legacyRequestedSessionId && params.legacyRequestedSessionId.trim().length > 0) {
      const err = new Error("Unsigned session identifier header is rejected. Server-signed session binding token required.");
      err.code = "INVALID_SESSION_BINDING";
      throw err;
    }
    const normalizedUa = params.userAgent.slice(0, 240);
    const [latestForAuth] = await db.select().from(userSessions).where(
      and(
        eq(userSessions.userId, params.user.id),
        eq(userSessions.firebaseUid, params.firebaseUid),
        eq(userSessions.tokenAuthTime, params.tokenAuthTime),
        eq(userSessions.userAgent, normalizedUa)
      )
    ).orderBy(desc(userSessions.createdAt)).limit(1);
    if (latestForAuth) {
      if (latestForAuth.status !== "ACTIVE" || latestForAuth.revokedAt !== null) {
        return { session: latestForAuth, issuedBindingToken: null };
      }
      const loginEventId2 = latestForAuth.loginEventId || crypto5.randomBytes(12).toString("hex");
      const signed2 = signSessionBindingToken(latestForAuth.id, params.user.id, loginEventId2);
      if (!latestForAuth.bindingTokenHash || now.getTime() - latestForAuth.lastActivityAt.getTime() > 6e4) {
        await db.update(userSessions).set({
          loginEventId: loginEventId2,
          bindingTokenHash: signed2.tokenHash,
          lastActivityAt: now,
          updatedAt: now
        }).where(eq(userSessions.id, latestForAuth.id));
      }
      return {
        session: { ...latestForAuth, loginEventId: loginEventId2, bindingTokenHash: signed2.tokenHash },
        issuedBindingToken: signed2.token
      };
    }
    const sessionId = crypto5.randomUUID();
    const loginEventId = crypto5.randomBytes(12).toString("hex");
    const signed = signSessionBindingToken(sessionId, params.user.id, loginEventId);
    const expiresAt = new Date(now.getTime() + SESSION_DEFAULT_TTL_MS);
    const [created] = await db.insert(userSessions).values({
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
      mfaMethod: "NONE",
      stepUpVerifiedAt: null,
      revokedAt: null,
      revocationReason: null,
      createdBy: params.user.id,
      updatedBy: params.user.id,
      status: "ACTIVE"
    }).returning();
    return { session: created, issuedBindingToken: signed.token };
  } catch (error) {
    if (error instanceof Error && error.code === "INVALID_SESSION_BINDING") {
      throw error;
    }
    wrapDbError("resolveOrCreatePersistentSession", error);
  }
}
async function getSessionById(sessionId) {
  try {
    if (!UUID_REGEX.test(sessionId)) return null;
    const [row] = await db.select().from(userSessions).where(eq(userSessions.id, sessionId)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError("getSessionById", error);
  }
}
async function listUserSessions(userId) {
  try {
    return await db.select().from(userSessions).where(eq(userSessions.userId, userId)).orderBy(desc(userSessions.createdAt)).limit(25);
  } catch (error) {
    wrapDbError("listUserSessions", error);
  }
}
async function revokeSessionById(sessionId, actor, reason, correlationId) {
  try {
    const now = /* @__PURE__ */ new Date();
    const [revoked] = await db.update(userSessions).set({
      status: "REVOKED",
      revokedAt: now,
      revocationReason: reason.slice(0, 80),
      mfaVerifiedAt: null,
      stepUpVerifiedAt: null,
      updatedBy: actor.id,
      updatedAt: now,
      version: sql`${userSessions.version} + 1`
    }).where(eq(userSessions.id, sessionId)).returning();
    if (!revoked) return null;
    await writeAuditLog({
      organizationId: revoked.organizationId,
      officeId: revoked.officeId,
      departmentId: revoked.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "AUTH",
      action: "SESSION_REVOKED",
      entityType: "user_sessions",
      entityId: revoked.id,
      summaryLo: `\u0E96\u0EAD\u0E99\u0EAA\u0EB4\u0E94 Session ${revoked.id.slice(0, 8)} (${reason})`,
      summaryEn: `Revoked session ${revoked.id.slice(0, 8)} (${reason})`,
      metadataJson: { reason, targetUserId: revoked.userId, correlationId }
    });
    return revoked;
  } catch (error) {
    wrapDbError("revokeSessionById", error);
  }
}
async function revokeAllUserSessions(targetUserId, actor, reason, correlationId) {
  try {
    const now = /* @__PURE__ */ new Date();
    const revokedRows = await db.transaction(async (tx) => {
      const rows = await tx.update(userSessions).set({
        status: "REVOKED",
        revokedAt: now,
        revocationReason: reason.slice(0, 80),
        mfaVerifiedAt: null,
        stepUpVerifiedAt: null,
        updatedBy: actor.id,
        updatedAt: now,
        version: sql`${userSessions.version} + 1`
      }).where(and(eq(userSessions.userId, targetUserId), eq(userSessions.status, "ACTIVE"))).returning({ id: userSessions.id });
      await tx.update(users).set({
        sessionsRevokedBefore: now,
        mfaVerified: false,
        mfaVerifiedAt: null,
        updatedBy: actor.id,
        updatedAt: now,
        version: sql`${users.version} + 1`
      }).where(eq(users.id, targetUserId));
      return rows;
    });
    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "AUTH",
        action: "SESSIONS_REVOKED_ALL",
        entityType: "users",
        entityId: targetUserId,
        summaryLo: `\u0E96\u0EAD\u0E99\u0EAA\u0EB4\u0E94\u0E97\u0EB8\u0E81 Session \u0E82\u0EAD\u0E87\u0E9A\u0EB1\u0E99\u0E8A\u0EB5 (${revokedRows.length} sessions, ${reason})`,
        summaryEn: `Revoked all sessions for user (${revokedRows.length} active sessions invalidated, reason: ${reason})`,
        metadataJson: { revokedCount: revokedRows.length, reason, correlationId }
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "SESSIONS_REVOKED_ALL",
        severity: "WARNING",
        correlationId,
        detailsJson: { targetUserId, revokedCount: revokedRows.length, reason }
      })
    ]);
    return { revokedCount: revokedRows.length, revokedBefore: now.toISOString() };
  } catch (error) {
    wrapDbError("revokeAllUserSessions", error);
  }
}
async function rotatePersistentSession(currentSessionId, actor, tokenAuthTime, ipAddress, userAgent, correlationId) {
  try {
    const now = /* @__PURE__ */ new Date();
    const expiresAt = new Date(now.getTime() + SESSION_DEFAULT_TTL_MS);
    const newSessionId = crypto5.randomUUID();
    const loginEventId = crypto5.randomBytes(12).toString("hex");
    const signed = signSessionBindingToken(newSessionId, actor.id, loginEventId);
    const newSession = await db.transaction(async (tx) => {
      const [oldSession] = await tx.select().from(userSessions).where(and(eq(userSessions.id, currentSessionId), eq(userSessions.userId, actor.id))).limit(1);
      if (oldSession && oldSession.status === "ACTIVE") {
        await tx.update(userSessions).set({
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "SESSION_ROTATED",
          updatedBy: actor.id,
          updatedAt: now,
          version: sql`${userSessions.version} + 1`
        }).where(eq(userSessions.id, oldSession.id));
      }
      const [inserted] = await tx.insert(userSessions).values({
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
        mfaMethod: oldSession?.mfaMethod ?? "NONE",
        stepUpVerifiedAt: oldSession?.stepUpVerifiedAt ?? null,
        revokedAt: null,
        revocationReason: null,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "ACTIVE"
      }).returning();
      return inserted;
    });
    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "AUTH",
      action: "SESSION_ROTATED",
      entityType: "user_sessions",
      entityId: newSession.id,
      summaryLo: `\u0EDD\u0EB9\u0E99\u0EA7\u0EBD\u0E99 Session ID \u0EC3\u0EDD\u0EC8\u0EC0\u0E9E\u0EB7\u0EC8\u0EAD\u0E84\u0EA7\u0EB2\u0EA1\u0E9B\u0EAD\u0E94\u0EC4\u0E9E (${newSession.id.slice(0, 8)})`,
      summaryEn: `Rotated persistent session to ${newSession.id.slice(0, 8)}`,
      metadataJson: { previousSessionId: currentSessionId, correlationId }
    });
    return { session: newSession, issuedBindingToken: signed.token };
  } catch (error) {
    wrapDbError("rotatePersistentSession", error);
  }
}
async function preRegisterAuthorizedUser(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const normalizedEmail = data.email.trim().toLowerCase();
    const existing = await db.select().from(users).where(sql`lower(${users.email}) = ${normalizedEmail}`).limit(1);
    if (existing.length > 0) {
      const dupErr = new Error("An enterprise account with this email is already registered.");
      dupErr.code = "DB_UNIQUE_VIOLATION";
      throw dupErr;
    }
    const [created] = await db.insert(users).values({
      uid: `pending:${crypto5.randomUUID()}`,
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
      status: "ACTIVE"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "IAM",
      action: "USER_PRE_REGISTERED",
      entityType: "users",
      entityId: created.id,
      summaryLo: `\u0EAD\u0EB0\u0E99\u0EB8\u0E8D\u0EB2\u0E94\u0EA5\u0EBB\u0E87\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0E9A\u0EB1\u0E99\u0E8A\u0EB5\u0E9C\u0EB9\u0EC9\u0EC3\u0E8A\u0EC9\u0EA5\u0EC8\u0EA7\u0E87\u0EDC\u0EC9\u0EB2 ${created.email} (${created.roleCode})`,
      summaryEn: `Pre-authorized enterprise account ${created.email} (${created.roleCode})`
    });
    return sanitizeUserRecord(created);
  } catch (error) {
    if (error instanceof Error && error.code === "DB_UNIQUE_VIOLATION") {
      throw error;
    }
    wrapDbError("preRegisterAuthorizedUser", error);
  }
}
async function decryptUserSecretSafeAsync(encryptedEnvelope, legacyPlaintext, userId) {
  if (encryptedEnvelope) {
    return {
      secret: await decryptSecretEnvelopeAsync(encryptedEnvelope, `mfa:${userId}`, { domain: "mfa" }),
      isLegacyPlaintext: false
    };
  }
  if (legacyPlaintext) {
    return { secret: legacyPlaintext, isLegacyPlaintext: true };
  }
  return { secret: null, isLegacyPlaintext: false };
}
async function beginUserMfaSetup(actor, options) {
  try {
    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row) {
      const err = new Error("User account not found.");
      err.code = "USER_NOT_FOUND";
      throw err;
    }
    const currentMfaState = row.mfaState || (row.mfaEnabled ? "ENROLLED" : "NOT_ENROLLED");
    let currentTotpVerified = false;
    if (currentMfaState === "ENROLLED" && options.currentTotpCode) {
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
      currentTotpCodeVerified: currentTotpVerified
    });
    if (!guard.allowed) {
      await writeSecurityEvent({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "MFA_SETUP_GUARD_BLOCKED",
        severity: "WARNING",
        correlationId: options.correlationId,
        ipAddress: options.ipAddress,
        detailsJson: { code: guard.code, currentMfaState }
      });
      const err = new Error(guard.reason);
      err.code = guard.code;
      throw err;
    }
    const secret = generateBase32Secret(20);
    const otpauthUri = buildOtpAuthUri(actor.email, secret, "LHSE Smart E-Office");
    const encryptedPending = await encryptSecretEnvelopeAsync(secret, `mfa:${actor.id}`, { domain: "mfa" });
    const recoveryCode = generateRecoveryCode();
    const recoveryCodeHash = hashRecoveryCode(recoveryCode);
    const nextState = currentMfaState === "ENROLLED" ? "ENROLLED" : "PENDING_ENROLLMENT";
    await db.update(users).set({
      mfaState: nextState,
      mfaPendingSecretEncrypted: encryptedPending,
      // Keep active mfaSecretEncrypted untouched until verification completes; store recovery hash
      mfaRecoveryCodeHash: recoveryCodeHash,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq(users.id, actor.id));
    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "AUTH",
        action: currentMfaState === "ENROLLED" ? "MFA_ROTATION_INITIATED" : "MFA_SETUP_INITIATED",
        entityType: "users",
        entityId: actor.id,
        summaryLo: `\u0EC0\u0EA5\u0EB5\u0EC8\u0EA1\u0E95\u0EB1\u0EC9\u0E87\u0E84\u0EC8\u0EB2 MFA TOTP (AES-256-GCM Encrypted Pending Secret) \u0EAA\u0EB3\u0EA5\u0EB1\u0E9A ${actor.email}`,
        summaryEn: `Initiated encrypted RFC 6238 TOTP MFA enrollment for ${actor.email} (${nextState})`,
        metadataJson: { previousState: currentMfaState, nextState, correlationId: options.correlationId }
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "MFA_SETUP_INITIATED",
        severity: "INFO",
        correlationId: options.correlationId,
        ipAddress: options.ipAddress,
        detailsJson: { previousState: currentMfaState, nextState }
      })
    ]);
    return {
      secret,
      otpauthUri,
      issuer: "LHSE Smart E-Office",
      accountEmail: actor.email,
      mfaState: nextState,
      recoveryCode
    };
  } catch (error) {
    if (error instanceof Error && [
      "USER_NOT_FOUND",
      "MFA_DISABLED_BY_ADMIN",
      "AUTH_REAUTH_REQUIRED",
      "MFA_CURRENT_VERIFICATION_REQUIRED",
      "ENCRYPTION_KEY_UNAVAILABLE",
      "ENCRYPTION_KEY_INVALID"
    ].includes(error.code ?? "")) {
      throw error;
    }
    wrapDbError("beginUserMfaSetup", error);
  }
}
async function checkPersistentMfaCooldown(bucketKeys) {
  const nowMs = Date.now();
  const rows = await db.select().from(securityRateLimits).where(inArray(securityRateLimits.bucketKey, bucketKeys));
  let maxRetry = 0;
  for (const r of rows) {
    if (r.cooldownUntil && r.cooldownUntil.getTime() > nowMs) {
      maxRetry = Math.max(maxRetry, Math.ceil((r.cooldownUntil.getTime() - nowMs) / 1e3));
    }
  }
  return { blocked: maxRetry > 0, retryAfterSeconds: maxRetry };
}
async function recordPersistentMfaFailure(params) {
  const now = /* @__PURE__ */ new Date();
  const nowMs = now.getTime();
  const [existing] = await db.select().from(securityRateLimits).where(eq(securityRateLimits.bucketKey, params.bucketKey)).limit(1);
  const decision = evaluateMfaRateLimitFailure({
    previousFailedCount: existing?.failedCount ?? 0,
    previousWindowStartedAtMs: existing?.windowStartedAt ? existing.windowStartedAt.getTime() : nowMs,
    previousCooldownUntilMs: existing?.cooldownUntil ? existing.cooldownUntil.getTime() : null,
    previousEscalationLevel: existing?.escalationLevel ?? 0,
    nowMs
  });
  if (existing) {
    await db.update(securityRateLimits).set({
      failedCount: decision.nextFailedCount,
      windowStartedAt: new Date(decision.nextWindowStartedAtMs),
      cooldownUntil: decision.nextCooldownUntilMs ? new Date(decision.nextCooldownUntilMs) : null,
      escalationLevel: decision.nextEscalationLevel,
      updatedBy: params.actorUserId,
      updatedAt: now,
      version: sql`${securityRateLimits.version} + 1`
    }).where(eq(securityRateLimits.id, existing.id));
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
      status: "ACTIVE"
    });
  }
  return decision;
}
async function resetPersistentMfaRateLimit(bucketKey, actorUserId) {
  await db.update(securityRateLimits).set({
    failedCount: 0,
    cooldownUntil: null,
    escalationLevel: 0,
    windowStartedAt: /* @__PURE__ */ new Date(),
    updatedBy: actorUserId,
    updatedAt: /* @__PURE__ */ new Date()
  }).where(eq(securityRateLimits.bucketKey, bucketKey)).catch(() => void 0);
}
async function verifyUserMfaTotp(actor, params) {
  try {
    const userBucket = `mfa:user:${actor.id}`;
    const ipBucket = `mfa:ip:${params.ipAddress || "unknown"}`;
    const cooldown = await checkPersistentMfaCooldown([userBucket, ipBucket]);
    if (cooldown.blocked) {
      const err = new Error(
        `Too many failed MFA attempts. Temporary cooldown active \u2014 retry after ${cooldown.retryAfterSeconds}s.`
      );
      err.code = "MFA_RATE_LIMITED";
      err.retryAfterSeconds = cooldown.retryAfterSeconds;
      throw err;
    }
    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row) {
      const err = new Error("User account not found.");
      err.code = "USER_NOT_FOUND";
      throw err;
    }
    if (row.mfaState === "DISABLED") {
      const err = new Error("MFA is disabled on this account by System Administration.");
      err.code = "MFA_DISABLED_BY_ADMIN";
      throw err;
    }
    const pendingSecret = row.mfaPendingSecretEncrypted ? await decryptSecretEnvelopeAsync(row.mfaPendingSecretEncrypted, `mfa:${actor.id}`, { domain: "mfa" }) : null;
    const activeDecrypted = await decryptUserSecretSafeAsync(row.mfaSecretEncrypted, row.mfaSecret, actor.id);
    if (!pendingSecret && !activeDecrypted.secret) {
      const err = new Error("MFA setup has not been initiated for this account. Run MFA setup first.");
      err.code = "MFA_NOT_ENROLLED";
      throw err;
    }
    let matchedStep;
    let promotedPending = false;
    let migratedLegacy = false;
    if (pendingSecret) {
      const pendingCheck = verifyTotpCode(pendingSecret, params.code);
      if (pendingCheck.valid && pendingCheck.matchedStep !== void 0) {
        matchedStep = pendingCheck.matchedStep;
        promotedPending = true;
      }
    }
    if (matchedStep === void 0 && activeDecrypted.secret) {
      const activeCheck = verifyTotpCode(activeDecrypted.secret, params.code);
      if (activeCheck.valid && activeCheck.matchedStep !== void 0) {
        matchedStep = activeCheck.matchedStep;
        migratedLegacy = activeDecrypted.isLegacyPlaintext;
      }
    }
    if (matchedStep === void 0) {
      const [userRl, ipRl] = await Promise.all([
        recordPersistentMfaFailure({
          organizationId: actor.organizationId,
          bucketKey: userBucket,
          scopeType: "MFA_ACCOUNT",
          actorUserId: actor.id
        }),
        recordPersistentMfaFailure({
          organizationId: actor.organizationId,
          bucketKey: ipBucket,
          scopeType: "MFA_IP",
          actorUserId: actor.id
        })
      ]);
      await writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "AUTH",
        action: "MFA_VERIFY_FAILED",
        entityType: "users",
        entityId: actor.id,
        summaryLo: `\u0EA5\u0EB0\u0EAB\u0EB1\u0E94 MFA TOTP \u0E9A\u0ECD\u0EC8\u0E96\u0EB7\u0E81\u0E95\u0EC9\u0EAD\u0E87\u0EAA\u0EB3\u0EA5\u0EB1\u0E9A ${actor.email}`,
        summaryEn: `Invalid TOTP MFA verification code for ${actor.email}`,
        metadataJson: {
          correlationId: params.correlationId,
          failedCount: userRl.nextFailedCount,
          blocked: userRl.blocked || ipRl.blocked
        }
      }).catch(() => void 0);
      if (userRl.shouldEmitSecurityEvent || ipRl.shouldEmitSecurityEvent) {
        await writeSecurityEvent({
          organizationId: actor.organizationId,
          officeId: actor.officeId,
          departmentId: actor.departmentId,
          actorUserId: actor.id,
          actorEmail: actor.email,
          eventType: userRl.blocked || ipRl.blocked ? "MFA_BRUTE_FORCE_COOLDOWN" : "MFA_REPEATED_FAILURES",
          severity: userRl.blocked || ipRl.blocked ? "HIGH" : "WARNING",
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          detailsJson: {
            escalationLevel: Math.max(userRl.nextEscalationLevel, ipRl.nextEscalationLevel),
            retryAfterSeconds: Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds)
          }
        });
      }
      if (userRl.shouldNotifyAdmins || ipRl.shouldNotifyAdmins) {
        const admins = await db.select({ id: users.id }).from(users).where(
          and(
            eq(users.organizationId, actor.organizationId),
            eq(users.status, "ACTIVE"),
            inArray(users.roleCode, ["EXECUTIVE_MD", "SUPER_ADMIN"])
          )
        );
        for (const admin of admins) {
          await createNotification({
            organizationId: actor.organizationId,
            recipientUserId: admin.id,
            category: "SECURITY",
            severity: "URGENT",
            titleLo: `\u0EC1\u0E88\u0EC9\u0E87\u0EC0\u0E95\u0EB7\u0EAD\u0E99\u0E84\u0EA7\u0EB2\u0EA1\u0E9B\u0EAD\u0E94\u0EC4\u0E9E: \u0E9E\u0EB0\u0E8D\u0EB2\u0E8D\u0EB2\u0EA1 MFA \u0E9C\u0EB4\u0E94\u0E9E\u0EB2\u0E94\u0EAB\u0EBC\u0EB2\u0E8D\u0E84\u0EB1\u0EC9\u0E87 (${actor.email})`,
            titleEn: `Security Alert: Repeated MFA Failures (${actor.email})`,
            messageLo: `\u0E9A\u0EB1\u0E99\u0E8A\u0EB5 ${actor.email} \u0E96\u0EB7\u0E81\u0EA5\u0EB1\u0EAD\u0E81\u0E8A\u0EBB\u0EC8\u0EA7\u0E84\u0EB2\u0EA7 ${Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds)} \u0EA7\u0EB4\u0E99\u0EB2\u0E97\u0EB5 \u0EAB\u0EBC\u0EB1\u0E87\u0E88\u0EB2\u0E81\u0E9B\u0EC9\u0EAD\u0E99\u0EA5\u0EB0\u0EAB\u0EB1\u0E94 MFA \u0E9C\u0EB4\u0E94 5 \u0E84\u0EB1\u0EC9\u0E87.`,
            messageEn: `Account ${actor.email} triggered temporary MFA cooldown (${Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds)}s) after 5 failed attempts.`,
            targetRoute: "security-verification",
            entityType: "users",
            entityId: actor.id,
            actorUserId: actor.id
          }).catch(() => void 0);
        }
      }
      if (userRl.blocked || ipRl.blocked) {
        const retrySec = Math.max(userRl.retryAfterSeconds, ipRl.retryAfterSeconds);
        const err2 = new Error(`Too many failed MFA attempts. Temporary cooldown active (${retrySec}s).`);
        err2.code = "MFA_RATE_LIMITED";
        err2.retryAfterSeconds = retrySec;
        throw err2;
      }
      const err = new Error("Invalid or expired 6-digit authenticator code.");
      err.code = "INVALID_MFA_CODE";
      throw err;
    }
    const verifiedAt = /* @__PURE__ */ new Date();
    const migratedEncryptedSecret = !promotedPending && migratedLegacy && activeDecrypted.secret ? await encryptSecretEnvelopeAsync(activeDecrypted.secret, `mfa:${actor.id}`, { domain: "mfa" }) : null;
    const atomicResult = await db.transaction(async (tx) => {
      const nextEncryptedSecret = promotedPending ? row.mfaPendingSecretEncrypted : migratedEncryptedSecret ?? row.mfaSecretEncrypted;
      const [updatedUser] = await tx.update(users).set({
        mfaState: "ENROLLED",
        mfaEnabled: true,
        mfaSecret: null,
        // Always scrub legacy plaintext column once verified in V2.2
        mfaSecretEncrypted: nextEncryptedSecret,
        ...promotedPending ? { mfaPendingSecretEncrypted: null } : {},
        mfaLastAcceptedStep: matchedStep,
        mfaVerified: true,
        mfaVerifiedAt: verifiedAt,
        updatedBy: actor.id,
        updatedAt: verifiedAt,
        version: sql`${users.version} + 1`
      }).where(
        and(
          eq(users.id, actor.id),
          or(sql`${users.mfaLastAcceptedStep} IS NULL`, sql`${users.mfaLastAcceptedStep} < ${matchedStep}`)
        )
      ).returning();
      if (!updatedUser) {
        return null;
      }
      const [updatedSession] = await tx.update(userSessions).set({
        mfaVerifiedAt: verifiedAt,
        mfaMethod: "TOTP",
        stepUpVerifiedAt: verifiedAt,
        lastActivityAt: verifiedAt,
        updatedBy: actor.id,
        updatedAt: verifiedAt,
        version: sql`${userSessions.version} + 1`
      }).where(
        and(
          eq(userSessions.id, params.sessionId),
          eq(userSessions.userId, actor.id),
          eq(userSessions.status, "ACTIVE")
        )
      ).returning();
      return { updatedUser, updatedSession };
    });
    if (!atomicResult) {
      await writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "MFA_REPLAY_BLOCKED",
        severity: "HIGH",
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        detailsJson: { matchedStep }
      });
      const err = new Error("This 6-digit code was already used. Wait for the next 30-second code.");
      err.code = "MFA_CODE_REPLAYED";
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
      module: "AUTH",
      action: promotedPending ? "MFA_ENROLLED_AND_VERIFIED" : "MFA_VERIFIED",
      entityType: "user_sessions",
      entityId: params.sessionId,
      summaryLo: `\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99 MFA TOTP \u0E9C\u0EB9\u0E81\u0E81\u0EB1\u0E9A Session ${params.sessionId.slice(0, 8)} \u0EAA\u0EB3\u0EC0\u0EA5\u0EB1\u0E94`,
      summaryEn: `Verified session-bound RFC 6238 TOTP MFA on session ${params.sessionId.slice(0, 8)}`,
      metadataJson: { promotedPending, sessionId: params.sessionId, correlationId: params.correlationId }
    });
    await createNotification({
      organizationId: actor.organizationId,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      recipientUserId: actor.id,
      category: "SECURITY",
      severity: "INFO",
      titleLo: "\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99 MFA 2FA \u0EAA\u0EB3\u0EC0\u0EA5\u0EB1\u0E94",
      titleEn: "Session-Bound MFA Verified",
      messageLo: `Session ${params.sessionId.slice(0, 8)} \u0EC4\u0E94\u0EC9\u0EAE\u0EB1\u0E9A\u0E81\u0EB2\u0E99\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99 MFA TOTP \u0EC1\u0EA5\u0EB0 Step-Up 15 \u0E99\u0EB2\u0E97\u0EB5\u0EC1\u0EA5\u0EC9\u0EA7.`,
      messageEn: `Session ${params.sessionId.slice(0, 8)} is now MFA-verified with 15-minute step-up clearance.`,
      targetRoute: "security-verification",
      entityType: "user_sessions",
      entityId: params.sessionId,
      actorUserId: actor.id
    }).catch(() => void 0);
    return {
      user: sanitizeUserRecord(atomicResult.updatedUser),
      session: atomicResult.updatedSession,
      verifiedAt: verifiedAt.toISOString()
    };
  } catch (error) {
    if (error instanceof Error && [
      "USER_NOT_FOUND",
      "MFA_DISABLED_BY_ADMIN",
      "MFA_NOT_ENROLLED",
      "INVALID_MFA_CODE",
      "MFA_CODE_REPLAYED",
      "MFA_RATE_LIMITED",
      "ENCRYPTION_KEY_UNAVAILABLE"
    ].includes(error.code ?? "")) {
      throw error;
    }
    wrapDbError("verifyUserMfaTotp", error);
  }
}
async function recoverMfaWithCode(actor, params) {
  try {
    if (!params.tokenAuthTimeSec || Date.now() - params.tokenAuthTimeSec * 1e3 > RECENT_AUTH_MAX_AGE_MS) {
      const err = new Error("Recent sign-in (within 15 minutes) is required before using an MFA recovery code.");
      err.code = "AUTH_REAUTH_REQUIRED";
      throw err;
    }
    const [row] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!row || !verifyRecoveryCodeHash(params.recoveryCode, row.mfaRecoveryCodeHash)) {
      await writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "MFA_RECOVERY_FAILED",
        severity: "HIGH",
        correlationId: params.correlationId,
        ipAddress: params.ipAddress
      });
      const err = new Error("Invalid MFA recovery code.");
      err.code = "INVALID_RECOVERY_CODE";
      throw err;
    }
    const now = /* @__PURE__ */ new Date();
    await db.transaction(async (tx) => {
      await tx.update(users).set({
        mfaState: "RESET_PENDING",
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
        version: sql`${users.version} + 1`
      }).where(eq(users.id, actor.id));
      await tx.update(userSessions).set({
        status: "REVOKED",
        revokedAt: now,
        revocationReason: "MFA_RECOVERY_RESET",
        mfaVerifiedAt: null,
        stepUpVerifiedAt: null,
        updatedBy: actor.id,
        updatedAt: now
      }).where(and(eq(userSessions.userId, actor.id), eq(userSessions.status, "ACTIVE")));
    });
    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "AUTH",
        action: "MFA_RECOVERY_RESET",
        entityType: "users",
        entityId: actor.id,
        summaryLo: `\u0EA3\u0EB5\u0EC0\u0E8A\u0EB1\u0E94 MFA \u0E94\u0EC9\u0EA7\u0E8D\u0EA5\u0EB0\u0EAB\u0EB1\u0E94\u0E81\u0EB9\u0EC9\u0E84\u0EB7\u0E99 \u0EC1\u0EA5\u0EB0 \u0E96\u0EAD\u0E99\u0EAA\u0EB4\u0E94\u0E97\u0EB8\u0E81 Session \u0E82\u0EAD\u0E87 ${actor.email}`,
        summaryEn: `Reset MFA via recovery code and revoked all active sessions for ${actor.email}`,
        metadataJson: { correlationId: params.correlationId }
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "MFA_RECOVERY_RESET",
        severity: "HIGH",
        correlationId: params.correlationId,
        ipAddress: params.ipAddress
      })
    ]);
    return { reset: true, mfaState: "RESET_PENDING" };
  } catch (error) {
    if (error instanceof Error && ["AUTH_REAUTH_REQUIRED", "INVALID_RECOVERY_CODE"].includes(error.code ?? "")) {
      throw error;
    }
    wrapDbError("recoverMfaWithCode", error);
  }
}
async function adminResetUserMfa(targetUserId, actor, params) {
  try {
    if (targetUserId === actor.id) {
      const err = new Error("Administrators cannot reset their own MFA via admin reset. Use MFA rotation or recovery.");
      err.code = "DENY_SELF_MFA_RESET";
      throw err;
    }
    const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!target) return null;
    const now = /* @__PURE__ */ new Date();
    await db.transaction(async (tx) => {
      await tx.update(users).set({
        mfaState: "RESET_PENDING",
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
        version: sql`${users.version} + 1`
      }).where(eq(users.id, targetUserId));
      await tx.update(userSessions).set({
        status: "REVOKED",
        revokedAt: now,
        revocationReason: "ADMIN_MFA_RESET",
        mfaVerifiedAt: null,
        stepUpVerifiedAt: null,
        updatedBy: actor.id,
        updatedAt: now
      }).where(and(eq(userSessions.userId, targetUserId), eq(userSessions.status, "ACTIVE")));
    });
    await Promise.all([
      writeAuditLog({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "IAM",
        action: "ADMIN_MFA_RESET",
        entityType: "users",
        entityId: targetUserId,
        summaryLo: `\u0E9C\u0EB9\u0EC9\u0E9A\u0ECD\u0EA5\u0EB4\u0EAB\u0EB2\u0E99\u0EA3\u0EB5\u0EC0\u0E8A\u0EB1\u0E94 MFA \u0EC1\u0EA5\u0EB0 \u0E96\u0EAD\u0E99\u0EAA\u0EB4\u0E94\u0E97\u0EB8\u0E81 Session \u0E82\u0EAD\u0E87 ${target.email}`,
        summaryEn: `Administrator reset MFA and revoked all sessions for ${target.email}`,
        metadataJson: { reason: params.reason, correlationId: params.correlationId }
      }),
      writeSecurityEvent({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        eventType: "ADMIN_MFA_RESET",
        severity: "HIGH",
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        detailsJson: { targetUserId, targetEmail: target.email, reason: params.reason }
      }),
      createNotification({
        organizationId: actor.organizationId,
        recipientUserId: targetUserId,
        category: "SECURITY",
        severity: "URGENT",
        titleLo: "MFA \u0E82\u0EAD\u0E87\u0E97\u0EC8\u0EB2\u0E99\u0E96\u0EB7\u0E81\u0EA3\u0EB5\u0EC0\u0E8A\u0EB1\u0E94\u0EC2\u0E94\u0E8D\u0E9C\u0EB9\u0EC9\u0E9A\u0ECD\u0EA5\u0EB4\u0EAB\u0EB2\u0E99\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A",
        titleEn: "Your MFA Was Reset by System Administration",
        messageLo: "\u0E81\u0EB0\u0EA5\u0EB8\u0E99\u0EB2\u0EC0\u0E82\u0EBB\u0EC9\u0EB2\u0EAA\u0EB9\u0EC8\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0EC3\u0EDD\u0EC8 \u0EC1\u0EA5\u0EB0 \u0EA5\u0EBB\u0E87\u0E97\u0EB0\u0E9A\u0EBD\u0E99 MFA Authenticator \u0E84\u0EB7\u0E99\u0EC3\u0EDD\u0EC8.",
        messageEn: "All prior sessions were revoked. Please sign in again and re-enroll your MFA authenticator.",
        targetRoute: "security-verification",
        entityType: "users",
        entityId: targetUserId,
        actorUserId: actor.id
      }).catch(() => void 0)
    ]);
    return { reset: true, targetUserId, targetUid: target.uid, mfaState: "RESET_PENDING" };
  } catch (error) {
    if (error instanceof Error && error.code === "DENY_SELF_MFA_RESET") {
      throw error;
    }
    wrapDbError("adminResetUserMfa", error);
  }
}
async function writeAuditLog(params) {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(918273645)`);
      const latest = await tx.select({ metadataJson: auditLogs.metadataJson }).from(auditLogs).where(eq(auditLogs.organizationId, params.organizationId)).orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(1);
      const prevMeta = latest[0]?.metadataJson;
      const prevHash = typeof prevMeta?.chainHash === "string" ? prevMeta.chainHash : "GENESIS";
      const sanitizedMeta = redactSensitiveMetadata(params.metadataJson);
      const chainHash = computeAuditChainHash(prevHash, {
        organizationId: params.organizationId,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        module: params.module,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        summaryEn: params.summaryEn
      });
      const [row] = await tx.insert(auditLogs).values({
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
          chainHash
        },
        createdBy: params.actorUserId ?? null,
        updatedBy: params.actorUserId ?? null,
        status: "RECORDED"
      }).returning();
      return row;
    });
  } catch (error) {
    wrapDbError("writeAuditLog", error);
  }
}
async function getDashboardData() {
  try {
    const org = await getPrimaryOrganization();
    const [officeRows, deptRows, empRows, wfRows, recentAudits, userRows] = await Promise.all([
      db.select().from(offices).where(eq(offices.organizationId, org.id)).orderBy(offices.code),
      db.select().from(departments).where(eq(departments.organizationId, org.id)).orderBy(departments.code),
      db.select().from(employees).where(eq(employees.organizationId, org.id)).orderBy(desc(employees.createdAt)),
      db.select().from(workflowRequests).where(eq(workflowRequests.organizationId, org.id)).orderBy(desc(workflowRequests.createdAt)),
      db.select().from(auditLogs).where(eq(auditLogs.organizationId, org.id)).orderBy(desc(auditLogs.createdAt)).limit(12),
      db.select().from(users).where(eq(users.organizationId, org.id)).orderBy(desc(users.createdAt))
    ]);
    return {
      organization: org,
      offices: officeRows,
      departments: deptRows,
      employees: empRows,
      workflows: wfRows,
      recentAudits,
      usersCount: userRows.length
    };
  } catch (error) {
    wrapDbError("getDashboardData", error);
  }
}
async function listOffices() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(offices).where(eq(offices.organizationId, org.id)).orderBy(offices.code);
  } catch (error) {
    wrapDbError("listOffices", error);
  }
}
async function createOffice(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const [created] = await db.insert(offices).values({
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
      status: "ACTIVE"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: created.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "ORGANIZATION",
      action: "OFFICE_CREATE",
      entityType: "offices",
      entityId: created.id,
      summaryLo: `\u0EAA\u0EC9\u0EB2\u0E87\u0EAB\u0EC9\u0EAD\u0E87\u0E81\u0EB2\u0E99\u0EC3\u0EDD\u0EC8 ${created.code} (${created.nameLo})`,
      summaryEn: `Created office ${created.code} (${created.nameEn})`
    });
    return created;
  } catch (error) {
    wrapDbError("createOffice", error);
  }
}
async function updateOffice(id, actor, data) {
  try {
    const [updated] = await db.update(offices).set({
      ...data,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${offices.version} + 1`
    }).where(eq(offices.id, id)).returning();
    if (!updated) return null;
    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "ORGANIZATION",
      action: "OFFICE_UPDATE",
      entityType: "offices",
      entityId: updated.id,
      summaryLo: `\u0EC1\u0E81\u0EC9\u0EC4\u0E82\u0E82\u0ECD\u0EC9\u0EA1\u0EB9\u0E99\u0EAB\u0EC9\u0EAD\u0E87\u0E81\u0EB2\u0E99 ${updated.code}`,
      summaryEn: `Updated office ${updated.code}`
    });
    return updated;
  } catch (error) {
    wrapDbError("updateOffice", error);
  }
}
async function deleteOffice(id, actor) {
  try {
    const assigned = await db.select({ count: sql`count(*)::int` }).from(employees).where(eq(employees.officeId, id));
    if ((assigned[0]?.count ?? 0) > 0) {
      throw new Error("OFFICE_HAS_EMPLOYEES");
    }
    const [deleted] = await db.delete(offices).where(eq(offices.id, id)).returning();
    if (!deleted) return null;
    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "ORGANIZATION",
      action: "OFFICE_DELETE",
      entityType: "offices",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0EAB\u0EC9\u0EAD\u0E87\u0E81\u0EB2\u0E99 ${deleted.code} (${deleted.nameLo})`,
      summaryEn: `Deleted office ${deleted.code} (${deleted.nameEn})`
    });
    return deleted;
  } catch (error) {
    if (error instanceof Error && error.message === "OFFICE_HAS_EMPLOYEES") {
      throw error;
    }
    wrapDbError("deleteOffice", error);
  }
}
async function listDepartments() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(departments).where(eq(departments.organizationId, org.id)).orderBy(departments.code);
  } catch (error) {
    wrapDbError("listDepartments", error);
  }
}
async function createDepartment(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const [created] = await db.insert(departments).values({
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
      status: "ACTIVE"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      departmentId: created.id,
      officeId: created.officeId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "ORGANIZATION",
      action: "DEPARTMENT_CREATE",
      entityType: "departments",
      entityId: created.id,
      summaryLo: `\u0EAA\u0EC9\u0EB2\u0E87\u0E9E\u0EB0\u0EC1\u0E99\u0E81\u0EC3\u0EDD\u0EC8 ${created.code} (${created.nameLo})`,
      summaryEn: `Created department ${created.code} (${created.nameEn})`
    });
    return created;
  } catch (error) {
    wrapDbError("createDepartment", error);
  }
}
async function updateDepartment(id, actor, data) {
  try {
    const [updated] = await db.update(departments).set({
      ...data,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${departments.version} + 1`
    }).where(eq(departments.id, id)).returning();
    if (!updated) return null;
    await writeAuditLog({
      organizationId: updated.organizationId,
      departmentId: updated.id,
      officeId: updated.officeId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "ORGANIZATION",
      action: "DEPARTMENT_UPDATE",
      entityType: "departments",
      entityId: updated.id,
      summaryLo: `\u0EC1\u0E81\u0EC9\u0EC4\u0E82\u0E82\u0ECD\u0EC9\u0EA1\u0EB9\u0E99\u0E9E\u0EB0\u0EC1\u0E99\u0E81 ${updated.code}`,
      summaryEn: `Updated department ${updated.code}`
    });
    return updated;
  } catch (error) {
    wrapDbError("updateDepartment", error);
  }
}
async function deleteDepartment(id, actor) {
  try {
    const assigned = await db.select({ count: sql`count(*)::int` }).from(employees).where(eq(employees.departmentId, id));
    if ((assigned[0]?.count ?? 0) > 0) {
      throw new Error("DEPARTMENT_HAS_EMPLOYEES");
    }
    const [deleted] = await db.delete(departments).where(eq(departments.id, id)).returning();
    if (!deleted) return null;
    await writeAuditLog({
      organizationId: deleted.organizationId,
      departmentId: deleted.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "ORGANIZATION",
      action: "DEPARTMENT_DELETE",
      entityType: "departments",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0E9E\u0EB0\u0EC1\u0E99\u0E81 ${deleted.code} (${deleted.nameLo})`,
      summaryEn: `Deleted department ${deleted.code} (${deleted.nameEn})`
    });
    return deleted;
  } catch (error) {
    if (error instanceof Error && error.message === "DEPARTMENT_HAS_EMPLOYEES") {
      throw error;
    }
    wrapDbError("deleteDepartment", error);
  }
}
async function listEmployees() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(employees).where(eq(employees.organizationId, org.id)).orderBy(employees.employeeCode);
  } catch (error) {
    wrapDbError("listEmployees", error);
  }
}
async function getEmployeeById(employeeId) {
  try {
    const [row] = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError("getEmployeeById", error);
  }
}
async function getEmployeeAssignments(employeeId) {
  try {
    return await db.select().from(employeeAssignments).where(eq(employeeAssignments.employeeId, employeeId)).orderBy(desc(employeeAssignments.effectiveDate), desc(employeeAssignments.createdAt));
  } catch (error) {
    wrapDbError("getEmployeeAssignments", error);
  }
}
async function createEmployee(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const created = await db.transaction(async (tx) => {
      const [emp] = await tx.insert(employees).values({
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
        status: "ACTIVE"
      }).returning();
      await tx.insert(employeeAssignments).values({
        organizationId: org.id,
        employeeId: emp.id,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        positionLo: emp.positionLo,
        positionEn: emp.positionEn,
        reportingManagerId: emp.reportingManagerId,
        changeType: "HIRE",
        effectiveDate: emp.hireDate,
        endDate: null,
        reason: "Initial appointment / \u0E9A\u0EB1\u0E99\u0E88\u0EB8\u0EC0\u0E82\u0EBB\u0EC9\u0EB2\u0EC0\u0EAE\u0EB1\u0E94\u0EA7\u0EBD\u0E81",
        isCurrent: true,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "ACTIVE"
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
      module: "HR",
      action: "EMPLOYEE_CREATE",
      entityType: "employees",
      entityId: created.id,
      summaryLo: `\u0EC0\u0E9E\u0EB5\u0EC8\u0EA1\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0EC3\u0EDD\u0EC8 ${created.employeeCode} \u2014 ${created.fullNameLo}`,
      summaryEn: `Created employee ${created.employeeCode} \u2014 ${created.fullNameEn}`
    });
    return created;
  } catch (error) {
    wrapDbError("createEmployee", error);
  }
}
async function transferEmployee(employeeId, actor, data) {
  try {
    const result = await db.transaction(async (tx) => {
      const [currentEmp] = await tx.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
      if (!currentEmp) return null;
      await tx.update(employeeAssignments).set({
        isCurrent: false,
        endDate: data.effectiveDate,
        updatedBy: actor.id,
        updatedAt: /* @__PURE__ */ new Date(),
        version: sql`${employeeAssignments.version} + 1`
      }).where(and(eq(employeeAssignments.employeeId, employeeId), eq(employeeAssignments.isCurrent, true)));
      const [newAssignment] = await tx.insert(employeeAssignments).values({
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
        status: "ACTIVE"
      }).returning();
      const [updatedEmp] = await tx.update(employees).set({
        officeId: data.officeId,
        departmentId: data.departmentId,
        positionLo: data.positionLo,
        positionEn: data.positionEn,
        reportingManagerId: data.reportingManagerId,
        updatedBy: actor.id,
        updatedAt: /* @__PURE__ */ new Date(),
        version: sql`${employees.version} + 1`
      }).where(eq(employees.id, employeeId)).returning();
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
      module: "HR",
      action: `EMPLOYEE_${data.changeType}`,
      entityType: "employee_assignments",
      entityId: result.assignment.id,
      summaryLo: `\u0E9A\u0EB1\u0E99\u0E97\u0EB6\u0E81\u0E81\u0EB2\u0E99\u0E8D\u0EC9\u0EB2\u0E8D/\u0E9B\u0EC8\u0EBD\u0E99\u0EC1\u0E9B\u0E87 (${data.changeType}) \u0E82\u0EAD\u0E87 ${result.employee.employeeCode}`,
      summaryEn: `Recorded ${data.changeType} for ${result.employee.employeeCode}`,
      metadataJson: {
        employeeId,
        effectiveDate: data.effectiveDate,
        reason: data.reason
      }
    });
    return result;
  } catch (error) {
    wrapDbError("transferEmployee", error);
  }
}
async function deleteEmployee(employeeId, actor) {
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
      module: "HR",
      action: "EMPLOYEE_DELETE",
      entityType: "employees",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99 ${deleted.employeeCode} (${deleted.fullNameLo})`,
      summaryEn: `Deleted employee record ${deleted.employeeCode} (${deleted.fullNameEn})`
    });
    return deleted;
  } catch (error) {
    wrapDbError("deleteEmployee", error);
  }
}
async function listWorkflowRequests() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(workflowRequests).where(eq(workflowRequests.organizationId, org.id)).orderBy(desc(workflowRequests.createdAt));
  } catch (error) {
    wrapDbError("listWorkflowRequests", error);
  }
}
async function createWorkflowRequest(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const requestCode = `WF-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(Date.now()).slice(-5)}`;
    const [created] = await db.insert(workflowRequests).values({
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
      status: "SUBMITTED"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "WORKFLOW",
      action: "WORKFLOW_SUBMIT",
      entityType: "workflow_requests",
      entityId: created.id,
      summaryLo: `\u0EAA\u0EBB\u0EC8\u0E87\u0E84\u0EB3\u0E82\u0ECD\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94 ${created.requestCode}: ${created.titleLo}`,
      summaryEn: `Submitted workflow request ${created.requestCode}: ${created.titleEn}`
    });
    return created;
  } catch (error) {
    wrapDbError("createWorkflowRequest", error);
  }
}
async function getWorkflowRequestById(id) {
  try {
    const [row] = await db.select().from(workflowRequests).where(eq(workflowRequests.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError("getWorkflowRequestById", error);
  }
}
async function listApprovalActions(workflowRequestId) {
  try {
    return await db.select().from(approvalActions).where(eq(approvalActions.workflowRequestId, workflowRequestId)).orderBy(desc(approvalActions.createdAt));
  } catch (error) {
    wrapDbError("listApprovalActions", error);
  }
}
async function updateWorkflowRequestStatus(id, actor, previousStatus, nextStatus, action, reason, expectedVersion) {
  try {
    const updated = await db.transaction(async (tx) => {
      const whereClause = typeof expectedVersion === "number" ? and(eq(workflowRequests.id, id), eq(workflowRequests.version, expectedVersion)) : eq(workflowRequests.id, id);
      const [row] = await tx.update(workflowRequests).set({
        status: nextStatus,
        lastActionReason: reason ?? null,
        updatedBy: actor.id,
        updatedAt: /* @__PURE__ */ new Date(),
        version: sql`${workflowRequests.version} + 1`
      }).where(whereClause).returning();
      if (!row) {
        if (typeof expectedVersion === "number") {
          const conflictErr = new Error("Workflow request was updated concurrently by another user. Please refresh.");
          conflictErr.code = "WORKFLOW_VERSION_CONFLICT";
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
        comment: reason ?? "",
        idempotencyKey: `wf-${row.id}-v${row.version}-${action}`,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "RECORDED"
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
      module: "WORKFLOW",
      action: `WORKFLOW_${action}`,
      entityType: "workflow_requests",
      entityId: updated.id,
      summaryLo: `\u0E9B\u0EC8\u0EBD\u0E99\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0 ${updated.requestCode} \u0EC0\u0E9B\u0EB1\u0E99 ${nextStatus}`,
      summaryEn: `Transitioned ${updated.requestCode} to ${nextStatus}`,
      metadataJson: { action, previousStatus, nextStatus, reason: reason ?? null, version: updated.version }
    });
    return updated;
  } catch (error) {
    if (error instanceof Error && error.code === "WORKFLOW_VERSION_CONFLICT") {
      throw error;
    }
    wrapDbError("updateWorkflowRequestStatus", error);
  }
}
async function deleteWorkflowRequest(id, actor) {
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
      module: "WORKFLOW",
      action: "WORKFLOW_DELETE",
      entityType: "workflow_requests",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0E84\u0EB3\u0E82\u0ECD ${deleted.requestCode}`,
      summaryEn: `Deleted workflow request ${deleted.requestCode}`
    });
    return deleted;
  } catch (error) {
    wrapDbError("deleteWorkflowRequest", error);
  }
}
async function listUsers() {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db.select().from(users).where(eq(users.organizationId, org.id)).orderBy(desc(users.createdAt));
    return rows.map((u) => sanitizeUserRecord(u));
  } catch (error) {
    wrapDbError("listUsers", error);
  }
}
async function getUserById(userId) {
  try {
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ? sanitizeUserRecord(row) : null;
  } catch (error) {
    wrapDbError("getUserById", error);
  }
}
async function updateUserRoleAndScope(userId, actor, data) {
  try {
    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) return null;
    const isCurrentlyAdmin = existing.roleCode === "EXECUTIVE_MD" || existing.roleCode === "SUPER_ADMIN";
    const nextStatus = data.status ?? existing.status;
    const willStillBeActiveAdmin = nextStatus === "ACTIVE" && (data.roleCode === "EXECUTIVE_MD" || data.roleCode === "SUPER_ADMIN");
    if (isCurrentlyAdmin && !willStillBeActiveAdmin) {
      const [{ count }] = await db.select({ count: sql`count(*)::int` }).from(users).where(
        and(
          eq(users.organizationId, existing.organizationId),
          eq(users.status, "ACTIVE"),
          inArray(users.roleCode, ["EXECUTIVE_MD", "SUPER_ADMIN"])
        )
      );
      if ((count ?? 0) <= 1) {
        const err = new Error("Cannot demote or deactivate the last active Executive / Super Admin account.");
        err.code = "LAST_ADMIN_LOCKOUT_PREVENTED";
        throw err;
      }
    }
    const now = /* @__PURE__ */ new Date();
    const isDeactivating = data.status === "INACTIVE" && existing.status !== "INACTIVE";
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(users).set({
        roleCode: data.roleCode,
        officeId: data.officeId,
        departmentId: data.departmentId,
        ...data.status ? { status: data.status } : {},
        ...isDeactivating ? { sessionsRevokedBefore: now, mfaVerified: false, mfaVerifiedAt: null } : {},
        updatedBy: actor.id,
        updatedAt: now,
        version: sql`${users.version} + 1`
      }).where(eq(users.id, userId)).returning();
      if (isDeactivating) {
        await tx.update(userSessions).set({
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "ACCOUNT_DEACTIVATED",
          mfaVerifiedAt: null,
          stepUpVerifiedAt: null,
          updatedBy: actor.id,
          updatedAt: now
        }).where(and(eq(userSessions.userId, userId), eq(userSessions.status, "ACTIVE")));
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
      module: "IAM",
      action: isDeactivating ? "USER_DEACTIVATED_AND_SESSIONS_REVOKED" : "USER_ROLE_UPDATE",
      entityType: "users",
      entityId: updated.id,
      summaryLo: `\u0E9B\u0EB1\u0E9A\u0E9B\u0EB8\u0E87\u0E9A\u0EBB\u0E94\u0E9A\u0EB2\u0E94\u0E9C\u0EB9\u0EC9\u0EC3\u0E8A\u0EC9 ${updated.email} \u0EC0\u0E9B\u0EB1\u0E99 ${updated.roleCode} (${updated.status})`,
      summaryEn: `Updated user ${updated.email} role to ${updated.roleCode} (${updated.status})`
    });
    return sanitizeUserRecord(updated);
  } catch (error) {
    if (error instanceof Error && error.code === "LAST_ADMIN_LOCKOUT_PREVENTED") {
      throw error;
    }
    wrapDbError("updateUserRoleAndScope", error);
  }
}
async function listAuditLogs(limit = 100) {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(auditLogs).where(eq(auditLogs.organizationId, org.id)).orderBy(desc(auditLogs.createdAt)).limit(Math.min(Math.max(limit, 1), 250));
  } catch (error) {
    wrapDbError("listAuditLogs", error);
  }
}
async function verifyAuditChainInDb() {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db.select().from(auditLogs).where(eq(auditLogs.organizationId, org.id)).orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
    return verifyAuditHashChain(rows);
  } catch (error) {
    wrapDbError("verifyAuditChainInDb", error);
  }
}
async function updateOrganizationSettings(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const [updated] = await db.update(organizations).set({
      nameLo: data.nameLo,
      nameEn: data.nameEn,
      defaultLanguage: data.defaultLanguage,
      secondaryLanguage: data.secondaryLanguage,
      timezone: data.timezone,
      currency: data.currency,
      targetHeadcount: data.targetHeadcount,
      taxConfigJson: data.taxConfigJson,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${organizations.version} + 1`
    }).where(eq(organizations.id, org.id)).returning();
    await writeAuditLog({
      organizationId: org.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "SETTINGS",
      action: "ORG_SETTINGS_UPDATE",
      entityType: "organizations",
      entityId: org.id,
      summaryLo: "\u0E9B\u0EB1\u0E9A\u0E9B\u0EB8\u0E87\u0E81\u0EB2\u0E99\u0E95\u0EB1\u0EC9\u0E87\u0E84\u0EC8\u0EB2\u0EAD\u0EBB\u0E87\u0E81\u0EAD\u0E99, \u0E9E\u0EB2\u0EAA\u0EB5 \u0EC1\u0EA5\u0EB0 \u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99",
      summaryEn: "Updated organization, tax, and payroll configuration"
    });
    return updated;
  } catch (error) {
    wrapDbError("updateOrganizationSettings", error);
  }
}
async function listCorrespondence() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(correspondenceRecords).where(eq(correspondenceRecords.organizationId, org.id)).orderBy(desc(correspondenceRecords.createdAt));
  } catch (error) {
    wrapDbError("listCorrespondence", error);
  }
}
async function getCorrespondenceById(id) {
  try {
    const [row] = await db.select().from(correspondenceRecords).where(eq(correspondenceRecords.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError("getCorrespondenceById", error);
  }
}
async function createCorrespondence(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const prefix = data.direction === "INCOMING" ? "IN" : "OUT";
    const documentNo = `${prefix}-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(Date.now()).slice(-5)}`;
    const [created] = await db.insert(correspondenceRecords).values({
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
      status: "REGISTERED"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "CORRESPONDENCE",
      action: `CORRESPONDENCE_${created.direction}_CREATE`,
      entityType: "correspondence_records",
      entityId: created.id,
      summaryLo: `\u0EA5\u0EBB\u0E87\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0EDC\u0EB1\u0E87\u0EAA\u0EB7 ${created.documentNo}: ${created.subjectLo}`,
      summaryEn: `Registered ${created.direction.toLowerCase()} correspondence ${created.documentNo}: ${created.subjectEn}`
    });
    return created;
  } catch (error) {
    wrapDbError("createCorrespondence", error);
  }
}
async function updateCorrespondenceStatus(id, actor, status) {
  try {
    const [updated] = await db.update(correspondenceRecords).set({
      status,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${correspondenceRecords.version} + 1`
    }).where(eq(correspondenceRecords.id, id)).returning();
    if (!updated) return null;
    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "CORRESPONDENCE",
      action: "CORRESPONDENCE_STATUS_UPDATE",
      entityType: "correspondence_records",
      entityId: updated.id,
      summaryLo: `\u0E9B\u0EC8\u0EBD\u0E99\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0\u0EDC\u0EB1\u0E87\u0EAA\u0EB7 ${updated.documentNo} \u0EC0\u0E9B\u0EB1\u0E99 ${status}`,
      summaryEn: `Updated correspondence ${updated.documentNo} status to ${status}`
    });
    return updated;
  } catch (error) {
    wrapDbError("updateCorrespondenceStatus", error);
  }
}
async function deleteCorrespondence(id, actor) {
  try {
    const [deleted] = await db.delete(correspondenceRecords).where(eq(correspondenceRecords.id, id)).returning();
    if (!deleted) return null;
    await writeAuditLog({
      organizationId: deleted.organizationId,
      officeId: deleted.officeId,
      departmentId: deleted.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "CORRESPONDENCE",
      action: "CORRESPONDENCE_DELETE",
      entityType: "correspondence_records",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0EDC\u0EB1\u0E87\u0EAA\u0EB7 ${deleted.documentNo}`,
      summaryEn: `Deleted correspondence record ${deleted.documentNo}`
    });
    return deleted;
  } catch (error) {
    wrapDbError("deleteCorrespondence", error);
  }
}
async function listVaultDocuments() {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db.select().from(vaultDocuments).where(eq(vaultDocuments.organizationId, org.id)).orderBy(desc(vaultDocuments.createdAt));
    return rows.map((row) => sanitizeVaultDocumentRecord(row));
  } catch (error) {
    wrapDbError("listVaultDocuments", error);
  }
}
async function getVaultDocumentById(id) {
  try {
    const [row] = await db.select().from(vaultDocuments).where(eq(vaultDocuments.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError("getVaultDocumentById", error);
  }
}
async function createVaultDocument(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const docCode = `DOC-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(Date.now()).slice(-5)}`;
    const sha256Checksum = computeDocumentSha256({
      docCode,
      fileName: data.fileName,
      mimeType: data.mimeType,
      fileSizeBytes: data.fileSizeBytes,
      titleEn: data.titleEn,
      description: data.description
    });
    const [created] = await db.insert(vaultDocuments).values({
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
      storageProvider: "METADATA_ONLY",
      storageObjectKey: null,
      scanStatus: "EXTERNAL_AV_BLOCKED",
      currentVersionNumber: 1,
      description: data.description,
      retentionUntil: data.retentionUntil,
      ownerUserId: actor.id,
      ownerName: actor.displayName,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: "ACTIVE"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "DOCUMENT_VAULT",
      action: "VAULT_DOC_CREATE",
      entityType: "vault_documents",
      entityId: created.id,
      summaryLo: `\u0E9A\u0EB1\u0E99\u0E97\u0EB6\u0E81\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0EC0\u0EAD\u0E81\u0EB0\u0EAA\u0EB2\u0E99 ${created.docCode} (${created.classification}): ${created.titleLo}`,
      summaryEn: `Registered vault document metadata ${created.docCode} (${created.classification}): ${created.titleEn}`,
      metadataJson: { classification: created.classification, sha256Checksum: created.sha256Checksum }
    });
    return sanitizeVaultDocumentRecord(created);
  } catch (error) {
    wrapDbError("createVaultDocument", error);
  }
}
async function createVaultDocumentWithBinary(actor, data) {
  try {
    const docCode = `DOC-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(Date.now()).slice(-5)}`;
    const docInitialStatus = data.scanStatus === "CLEAN" ? "ACTIVE" : "QUARANTINED";
    const created = await db.transaction(async (tx) => {
      const [doc] = await tx.insert(vaultDocuments).values({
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
        quarantineReason: data.scanStatus === "CLEAN" ? null : data.scanNotes,
        currentVersionNumber: 1,
        description: data.description,
        retentionUntil: data.retentionUntil,
        ownerUserId: actor.id,
        ownerName: actor.displayName,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: docInitialStatus
      }).returning();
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
        scannerEngine: data.scannerEngine ?? "NONE_UNPROVISIONED",
        scannedAt: data.scannedAt ? new Date(data.scannedAt) : /* @__PURE__ */ new Date(),
        scannerEvidenceJson: data.scannerEvidenceJson ?? null,
        scanNotes: data.scanNotes,
        uploadedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "ACTIVE"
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
        action: "UPLOAD",
        ipAddress: data.ipAddress.slice(0, 64),
        correlationId: data.correlationId.slice(0, 64),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "RECORDED"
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
      module: "DOCUMENT_VAULT",
      action: "VAULT_BINARY_UPLOAD",
      entityType: "vault_documents",
      entityId: created.id,
      summaryLo: `\u0EAD\u0EB1\u0E9A\u0EC2\u0EAB\u0EBC\u0E94\u0EC4\u0E9F\u0EA5\u0ECC\u0E9B\u0EAD\u0E94\u0EC4\u0E9E ${created.docCode} (${created.fileName}, ${created.classification})`,
      summaryEn: `Uploaded encrypted vault binary ${created.docCode} (${created.fileName}, ${created.classification})`,
      metadataJson: {
        classification: created.classification,
        detectedMimeType: created.mimeType,
        fileSizeBytes: created.fileSizeBytes,
        sha256Checksum: created.sha256Checksum,
        storageProvider: created.storageProvider,
        scanStatus: created.scanStatus,
        correlationId: data.correlationId
      }
    });
    return sanitizeVaultDocumentRecord(created);
  } catch (error) {
    wrapDbError("createVaultDocumentWithBinary", error);
  }
}
async function addVaultDocumentVersion(documentId, actor, data) {
  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(vaultDocuments).where(eq(vaultDocuments.id, documentId)).limit(1);
      if (!existing) return null;
      const nextVersionNumber = (existing.currentVersionNumber ?? 1) + 1;
      const [ver] = await tx.insert(vaultDocumentVersions).values({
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
        scannerEngine: data.scannerEngine ?? "NONE_UNPROVISIONED",
        scannedAt: data.scannedAt ? new Date(data.scannedAt) : /* @__PURE__ */ new Date(),
        scannerEvidenceJson: data.scannerEvidenceJson ?? null,
        scanNotes: data.scanNotes,
        uploadedByUserId: actor.id,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "ACTIVE"
      }).returning();
      const [updatedDoc] = await tx.update(vaultDocuments).set({
        fileName: data.fileName,
        mimeType: data.detectedMimeType,
        fileSizeBytes: data.fileSizeBytes,
        sha256Checksum: data.sha256Checksum,
        storageProvider: data.storageProvider,
        storageObjectKey: data.storageObjectKey,
        scanStatus: data.scanStatus,
        status: data.scanStatus === "CLEAN" ? "ACTIVE" : "QUARANTINED",
        quarantineReason: data.scanStatus === "CLEAN" ? null : data.scanNotes,
        currentVersionNumber: nextVersionNumber,
        updatedBy: actor.id,
        updatedAt: /* @__PURE__ */ new Date(),
        version: sql`${vaultDocuments.version} + 1`
      }).where(eq(vaultDocuments.id, existing.id)).returning();
      await tx.insert(vaultDocumentAccessLogs).values({
        organizationId: existing.organizationId,
        officeId: existing.officeId,
        departmentId: existing.departmentId,
        documentId: existing.id,
        versionNumber: nextVersionNumber,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: "UPLOAD",
        ipAddress: data.ipAddress.slice(0, 64),
        correlationId: data.correlationId.slice(0, 64),
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "RECORDED"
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
      module: "DOCUMENT_VAULT",
      action: "VAULT_VERSION_UPLOAD",
      entityType: "vault_document_versions",
      entityId: result.version.id,
      summaryLo: `\u0EAD\u0EB1\u0E9A\u0EC2\u0EAB\u0EBC\u0E94\u0EC0\u0EA7\u0EB5\u0E8A\u0EB1\u0E99\u0EC3\u0EDD\u0EC8 v${result.version.versionNumber} \u0E82\u0EAD\u0E87 ${result.document.docCode}`,
      summaryEn: `Uploaded version v${result.version.versionNumber} for ${result.document.docCode}`,
      metadataJson: {
        versionNumber: result.version.versionNumber,
        sha256Checksum: result.version.sha256Checksum,
        correlationId: data.correlationId
      }
    });
    return result;
  } catch (error) {
    wrapDbError("addVaultDocumentVersion", error);
  }
}
async function getVaultDocumentVersion(documentId, versionNumber) {
  try {
    if (typeof versionNumber === "number") {
      const [row] = await db.select().from(vaultDocumentVersions).where(
        and(
          eq(vaultDocumentVersions.documentId, documentId),
          eq(vaultDocumentVersions.versionNumber, versionNumber)
        )
      ).limit(1);
      return row ?? null;
    }
    const [latest] = await db.select().from(vaultDocumentVersions).where(eq(vaultDocumentVersions.documentId, documentId)).orderBy(desc(vaultDocumentVersions.versionNumber)).limit(1);
    return latest ?? null;
  } catch (error) {
    wrapDbError("getVaultDocumentVersion", error);
  }
}
async function listVaultDocumentVersions(documentId) {
  try {
    const rows = await db.select().from(vaultDocumentVersions).where(eq(vaultDocumentVersions.documentId, documentId)).orderBy(desc(vaultDocumentVersions.versionNumber));
    return rows.map(({ storageObjectKey: _key, ...safe }) => safe);
  } catch (error) {
    wrapDbError("listVaultDocumentVersions", error);
  }
}
async function listVaultDocumentAccessLogs(documentId) {
  try {
    return await db.select().from(vaultDocumentAccessLogs).where(eq(vaultDocumentAccessLogs.documentId, documentId)).orderBy(desc(vaultDocumentAccessLogs.createdAt)).limit(100);
  } catch (error) {
    wrapDbError("listVaultDocumentAccessLogs", error);
  }
}
async function recordVaultAccessLog(params) {
  try {
    const [row] = await db.insert(vaultDocumentAccessLogs).values({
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
      status: "RECORDED"
    }).returning();
    return row;
  } catch (error) {
    console.error("[LHSE VaultAccessLog] Failed to log access:", error);
    return null;
  }
}
async function quarantineOrReleaseVaultDocument(id, actor, params) {
  try {
    const [existing] = await db.select().from(vaultDocuments).where(eq(vaultDocuments.id, id)).limit(1);
    if (!existing) return null;
    if (!params.quarantine && existing.scanStatus === "INFECTED") {
      const err = new Error("Infected documents cannot be released from quarantine.");
      err.code = "VAULT_INFECTED_RELEASE_BLOCKED";
      throw err;
    }
    const latestVer = await getVaultDocumentVersion(id, existing.currentVersionNumber);
    const verifiedClean = latestVer?.scanStatus === "CLEAN";
    const [updated] = await db.update(vaultDocuments).set({
      status: params.quarantine ? "QUARANTINED" : verifiedClean ? "ACTIVE" : "QUARANTINED",
      scanStatus: params.quarantine ? "QUARANTINED" : verifiedClean ? "CLEAN" : existing.scanStatus,
      quarantineReason: params.quarantine ? params.reason : verifiedClean ? null : "External AV verification (CLEAN) is still required before download.",
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${vaultDocuments.version} + 1`
    }).where(eq(vaultDocuments.id, id)).returning();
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
        action: params.quarantine ? "QUARANTINE" : "RELEASE_QUARANTINE",
        ipAddress: params.ipAddress,
        correlationId: params.correlationId
      }),
      writeAuditLog({
        organizationId: updated.organizationId,
        officeId: updated.officeId,
        departmentId: updated.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "DOCUMENT_VAULT",
        action: params.quarantine ? "VAULT_DOC_QUARANTINE" : "VAULT_DOC_RELEASE",
        entityType: "vault_documents",
        entityId: updated.id,
        summaryLo: params.quarantine ? `\u0E81\u0EB1\u0E81\u0E81\u0EB1\u0E99\u0EC0\u0EAD\u0E81\u0EB0\u0EAA\u0EB2\u0E99 ${updated.docCode}: ${params.reason}` : `\u0E9B\u0EBB\u0E94\u0E81\u0EB2\u0E99\u0E81\u0EB1\u0E81\u0E81\u0EB1\u0E99\u0EC0\u0EAD\u0E81\u0EB0\u0EAA\u0EB2\u0E99 ${updated.docCode}`,
        summaryEn: params.quarantine ? `Quarantined vault document ${updated.docCode}: ${params.reason}` : `Released vault document ${updated.docCode} from quarantine`,
        metadataJson: { reason: params.reason, correlationId: params.correlationId }
      })
    ]);
    return sanitizeVaultDocumentRecord(updated);
  } catch (error) {
    wrapDbError("quarantineOrReleaseVaultDocument", error);
  }
}
async function updateVaultDocument(id, actor, data, context) {
  try {
    const [existing] = await db.select().from(vaultDocuments).where(eq(vaultDocuments.id, id)).limit(1);
    if (!existing) return null;
    const archivedAtUpdate = data.status === "ARCHIVED" ? { archivedAt: /* @__PURE__ */ new Date() } : data.status === "ACTIVE" ? { archivedAt: null } : {};
    const [updated] = await db.update(vaultDocuments).set({
      ...data,
      ...archivedAtUpdate,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${vaultDocuments.version} + 1`
    }).where(eq(vaultDocuments.id, id)).returning();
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
        action: "CLASSIFICATION_CHANGE",
        ipAddress: context?.ipAddress ?? "",
        correlationId: context?.correlationId ?? ""
      });
    } else if (data.status === "ARCHIVED" && existing.status !== "ARCHIVED") {
      await recordVaultAccessLog({
        organizationId: updated.organizationId,
        officeId: updated.officeId,
        departmentId: updated.departmentId,
        documentId: updated.id,
        versionNumber: updated.currentVersionNumber,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        action: "ARCHIVE",
        ipAddress: context?.ipAddress ?? "",
        correlationId: context?.correlationId ?? ""
      });
    }
    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "DOCUMENT_VAULT",
      action: "VAULT_DOC_UPDATE",
      entityType: "vault_documents",
      entityId: updated.id,
      summaryLo: `\u0E9B\u0EB1\u0E9A\u0E9B\u0EB8\u0E87\u0EC0\u0EAD\u0E81\u0EB0\u0EAA\u0EB2\u0E99\u0E9B\u0EAD\u0E94\u0EC4\u0E9E ${updated.docCode} (v${updated.version})`,
      summaryEn: `Updated vault document ${updated.docCode} (v${updated.version})`,
      metadataJson: {
        previousClassification: existing.classification,
        nextClassification: updated.classification,
        status: updated.status
      }
    });
    return sanitizeVaultDocumentRecord(updated);
  } catch (error) {
    wrapDbError("updateVaultDocument", error);
  }
}
async function deleteVaultDocument(id, actor) {
  try {
    const versions = await db.select({ storageObjectKey: vaultDocumentVersions.storageObjectKey }).from(vaultDocumentVersions).where(eq(vaultDocumentVersions.documentId, id));
    const [deleted] = await db.delete(vaultDocuments).where(eq(vaultDocuments.id, id)).returning();
    if (!deleted) return null;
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
      module: "DOCUMENT_VAULT",
      action: "VAULT_DOC_DELETE",
      entityType: "vault_documents",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0EC0\u0EAD\u0E81\u0EB0\u0EAA\u0EB2\u0E99\u0E9B\u0EAD\u0E94\u0EC4\u0E9E ${deleted.docCode}`,
      summaryEn: `Deleted vault document ${deleted.docCode}`
    });
    return sanitizeVaultDocumentRecord(deleted);
  } catch (error) {
    wrapDbError("deleteVaultDocument", error);
  }
}
async function listMeetings() {
  try {
    const org = await getPrimaryOrganization();
    return await db.select().from(meetings).where(eq(meetings.organizationId, org.id)).orderBy(desc(meetings.scheduledStart), desc(meetings.createdAt));
  } catch (error) {
    wrapDbError("listMeetings", error);
  }
}
async function getMeetingById(id) {
  try {
    const [row] = await db.select().from(meetings).where(eq(meetings.id, id)).limit(1);
    return row ?? null;
  } catch (error) {
    wrapDbError("getMeetingById", error);
  }
}
async function createMeeting(actor, data) {
  try {
    const org = await getPrimaryOrganization();
    const meetingCode = `MTG-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(Date.now()).slice(-5)}`;
    const [created] = await db.insert(meetings).values({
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
      status: "SCHEDULED"
    }).returning();
    await writeAuditLog({
      organizationId: org.id,
      officeId: created.officeId,
      departmentId: created.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "MEETINGS",
      action: "MEETING_CREATE",
      entityType: "meetings",
      entityId: created.id,
      summaryLo: `\u0E99\u0EB1\u0E94\u0EDD\u0EB2\u0E8D\u0E81\u0EAD\u0E87\u0E9B\u0EB0\u0E8A\u0EB8\u0EA1 ${created.meetingCode}: ${created.titleLo}`,
      summaryEn: `Scheduled meeting ${created.meetingCode}: ${created.titleEn}`
    });
    return created;
  } catch (error) {
    wrapDbError("createMeeting", error);
  }
}
async function updateMeeting(id, actor, data) {
  try {
    const [updated] = await db.update(meetings).set({
      ...data,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${meetings.version} + 1`
    }).where(eq(meetings.id, id)).returning();
    if (!updated) return null;
    await writeAuditLog({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "MEETINGS",
      action: "MEETING_UPDATE",
      entityType: "meetings",
      entityId: updated.id,
      summaryLo: `\u0E9B\u0EB1\u0E9A\u0E9B\u0EB8\u0E87\u0E81\u0EAD\u0E87\u0E9B\u0EB0\u0E8A\u0EB8\u0EA1 ${updated.meetingCode} (${updated.status})`,
      summaryEn: `Updated meeting ${updated.meetingCode} (${updated.status})`
    });
    return updated;
  } catch (error) {
    wrapDbError("updateMeeting", error);
  }
}
async function deleteMeeting(id, actor) {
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
      module: "MEETINGS",
      action: "MEETING_DELETE",
      entityType: "meetings",
      entityId: deleted.id,
      summaryLo: `\u0EA5\u0EB6\u0E9A\u0E81\u0EAD\u0E87\u0E9B\u0EB0\u0E8A\u0EB8\u0EA1 ${deleted.meetingCode}`,
      summaryEn: `Deleted meeting ${deleted.meetingCode}`
    });
    return deleted;
  } catch (error) {
    wrapDbError("deleteMeeting", error);
  }
}
async function listNotificationsForUser(userId, limit = 100) {
  try {
    return await db.select().from(notifications).where(eq(notifications.recipientUserId, userId)).orderBy(desc(notifications.createdAt)).limit(Math.min(Math.max(limit, 1), 200));
  } catch (error) {
    wrapDbError("listNotificationsForUser", error);
  }
}
async function countUnreadNotifications(userId) {
  try {
    const [{ count }] = await db.select({ count: sql`count(*)::int` }).from(notifications).where(and(eq(notifications.recipientUserId, userId), eq(notifications.isRead, false)));
    return count ?? 0;
  } catch (error) {
    wrapDbError("countUnreadNotifications", error);
  }
}
async function createNotification(params) {
  try {
    const [row] = await db.insert(notifications).values({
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
      status: "ACTIVE"
    }).returning();
    return row;
  } catch (error) {
    wrapDbError("createNotification", error);
  }
}
async function notifyScopedUsers(params) {
  try {
    const orgUsers = await db.select({ id: users.id, departmentId: users.departmentId, officeId: users.officeId, roleCode: users.roleCode, status: users.status }).from(users).where(and(eq(users.organizationId, params.organizationId), eq(users.status, "ACTIVE")));
    const targets = orgUsers.filter((u) => {
      if (u.roleCode === "EXECUTIVE_MD") return true;
      if (params.departmentId && u.departmentId === params.departmentId) return true;
      if (!params.departmentId) return true;
      return false;
    });
    for (const target of targets) {
      await createNotification({
        ...params,
        recipientUserId: target.id
      });
    }
    return targets.length;
  } catch (error) {
    console.error("[LHSE Notify] Failed to broadcast scoped notifications:", error);
    return 0;
  }
}
async function markNotificationRead(id, userId) {
  try {
    const [existing] = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    if (!existing) return { found: false, forbidden: false, row: null };
    if (existing.recipientUserId !== userId) {
      return { found: true, forbidden: true, row: null };
    }
    const [updated] = await db.update(notifications).set({
      isRead: true,
      readAt: /* @__PURE__ */ new Date(),
      updatedBy: userId,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql`${notifications.version} + 1`
    }).where(eq(notifications.id, id)).returning();
    return { found: true, forbidden: false, row: updated };
  } catch (error) {
    wrapDbError("markNotificationRead", error);
  }
}
async function markAllNotificationsRead(userId) {
  try {
    const updated = await db.update(notifications).set({
      isRead: true,
      readAt: /* @__PURE__ */ new Date(),
      updatedBy: userId,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and(eq(notifications.recipientUserId, userId), eq(notifications.isRead, false))).returning({ id: notifications.id });
    return updated.length;
  } catch (error) {
    wrapDbError("markAllNotificationsRead", error);
  }
}
function evaluateAuditRolePrivilegeSnapshot(params) {
  const checkedAt = params.checkedAt ?? (/* @__PURE__ */ new Date()).toISOString();
  const inheritedRoles = params.inheritedRoles ?? [];
  const runtimeIsSuperuser = Boolean(params.runtimeIsSuperuser);
  const canTruncateAuditLogs = Boolean(params.canTruncateAuditLogs);
  const canUpdateCheckpoints = Boolean(params.canUpdateCheckpoints);
  const canDeleteCheckpoints = Boolean(params.canDeleteCheckpoints);
  const ownsAnyAuditTable = params.runtimeRole === params.auditTableOwner || (params.securityEventsOwner ? params.runtimeRole === params.securityEventsOwner : false) || (params.checkpointsOwner ? params.runtimeRole === params.checkpointsOwner : false);
  const inheritsOwnerRole = inheritedRoles.some(
    (r) => r === params.auditTableOwner || r === "lhse_schema_migrator" || r === "cloudsqlsuperuser" || r === "postgres"
  );
  const runtimeIsOwner = ownsAnyAuditTable || inheritsOwnerRole;
  const trueDbImmutabilityEnforced = !runtimeIsOwner && !runtimeIsSuperuser && !params.canUpdateAuditLogs && !params.canDeleteAuditLogs && !canTruncateAuditLogs && !params.canUpdateSecurityEvents && !params.canDeleteSecurityEvents && !canUpdateCheckpoints && !canDeleteCheckpoints;
  let status = "BLOCKED";
  let detail = `Connected PostgreSQL runtime role "${params.runtimeRole}" owns/inherits audit table privileges or holds UPDATE/DELETE/TRUNCATE permissions. Run migrations/0003_audit_roles_provision.sql as DBA and switch runtime connection to non-owner role "${params.expectedRuntimeRole}".`;
  if (trueDbImmutabilityEnforced && params.immutableTriggersInstalled) {
    status = "VERIFIED";
    detail = `Non-owner role "${params.runtimeRole}" verified strictly append-only across audit_logs, security_events, and audit_integrity_checkpoints with immutability triggers active.`;
  } else if (trueDbImmutabilityEnforced || params.immutableTriggersInstalled) {
    status = "PARTIAL";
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
    checkedAt
  };
}
async function inspectAuditDbRoleSeparation() {
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const expectedRuntimeRole = (process.env.DB_EXPECTED_RUNTIME_ROLE || "lhse_app_runtime").trim();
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
    const row = result.rows?.[0] ?? {};
    const rawInherited = row.inherited_roles;
    const inheritedRoles = Array.isArray(rawInherited) ? rawInherited.map(String) : typeof rawInherited === "string" && rawInherited.startsWith("{") ? rawInherited.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean) : [];
    return evaluateAuditRolePrivilegeSnapshot({
      runtimeRole: String(row.runtime_role || "unknown"),
      expectedRuntimeRole,
      auditTableOwner: String(row.audit_owner || "unknown"),
      securityEventsOwner: String(row.sec_owner || "unknown"),
      checkpointsOwner: String(row.chk_owner || "unknown"),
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
      checkedAt
    });
  } catch (error) {
    return {
      runtimeRole: "unknown",
      expectedRuntimeRole,
      auditTableOwner: "unknown",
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
      status: "FAILED",
      detail: `Failed to inspect PostgreSQL audit privileges: ${error instanceof Error ? error.message.slice(0, 120) : "query error"}`,
      checkedAt
    };
  }
}
async function createAuditIntegrityCheckpoint(actor, backupVerificationRef = "") {
  try {
    const chainCheck = await verifyAuditChainInDb();
    const [latestRow] = await db.select({ id: auditLogs.id, metadataJson: auditLogs.metadataJson }).from(auditLogs).where(eq(auditLogs.organizationId, actor.organizationId)).orderBy(desc(auditLogs.createdAt)).limit(1);
    const latestChainHash = typeof latestRow?.metadataJson?.chainHash === "string" ? latestRow.metadataJson.chainHash : "GENESIS";
    const capturedAtIso = (/* @__PURE__ */ new Date()).toISOString();
    const signed = signAuditIntegrityCheckpoint({
      organizationId: actor.organizationId,
      latestAuditId: latestRow?.id ?? null,
      latestChainHash,
      chainedCount: chainCheck.chainedCount,
      capturedAt: capturedAtIso
    });
    const [created] = await db.insert(auditIntegrityCheckpoints).values({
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
      status: chainCheck.valid ? "VERIFIED" : "FAILED"
    }).returning();
    return { checkpoint: created, chainVerification: chainCheck };
  } catch (error) {
    wrapDbError("createAuditIntegrityCheckpoint", error);
  }
}
async function listAuditIntegrityCheckpoints(limit = 20) {
  try {
    const org = await getPrimaryOrganization();
    const rows = await db.select().from(auditIntegrityCheckpoints).where(eq(auditIntegrityCheckpoints.organizationId, org.id)).orderBy(desc(auditIntegrityCheckpoints.capturedAt)).limit(Math.min(Math.max(limit, 1), 100));
    return rows.map((row) => ({
      ...row,
      signatureValid: verifyAuditIntegrityCheckpoint(
        {
          organizationId: row.organizationId,
          latestAuditId: row.latestAuditId,
          latestChainHash: row.latestChainHash,
          chainedCount: row.chainedCount,
          capturedAt: row.capturedAt.toISOString()
        },
        row.signature
      )
    }));
  } catch (error) {
    wrapDbError("listAuditIntegrityCheckpoints", error);
  }
}

// src/middleware/auth.ts
function getClientIp(req) {
  return (req.ip || req.socket.remoteAddress || "unknown").slice(0, 64);
}
function attachCorrelationId(req, res, next) {
  const incoming = req.headers["x-correlation-id"];
  const correlationId = typeof incoming === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : crypto6.randomUUID();
  req.correlationId = correlationId;
  res.setHeader("X-Correlation-Id", correlationId);
  next();
}
var requireAuth = async (req, res, next) => {
  const correlationId = req.correlationId || crypto6.randomUUID();
  req.correlationId = correlationId;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      code: "AUTH_MISSING_TOKEN",
      error: "Unauthorized: Missing Bearer token",
      correlationId
    });
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) {
    return res.status(401).json({
      code: "AUTH_INVALID_TOKEN",
      error: "Unauthorized: Invalid Bearer token format",
      correlationId
    });
  }
  let decodedToken;
  try {
    const verification = await verifyFirebaseIdToken(token);
    decodedToken = verification.decoded;
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "AUTH_INVALID_TOKEN";
    console.error(`[LHSE Auth][${correlationId}] Firebase verification failed:`, code);
    if (code === "AUTH_PROVIDER_UNAVAILABLE") {
      return res.status(503).json({
        code: "AUTH_PROVIDER_UNAVAILABLE",
        error: "Authentication revocation service is temporarily unavailable. Please try again shortly.",
        correlationId
      });
    }
    if (code === "auth/user-disabled") {
      return res.status(403).json({
        code: "ACCOUNT_DISABLED",
        error: "This account has been disabled.",
        correlationId
      });
    }
    if (code === "auth/id-token-revoked") {
      return res.status(401).json({
        code: "TOKEN_REVOKED",
        error: "Session token has been revoked. Please sign in again.",
        correlationId
      });
    }
    if (code === "auth/id-token-expired") {
      return res.status(401).json({
        code: "TOKEN_EXPIRED",
        error: "Session token has expired. Please refresh or sign in again.",
        correlationId
      });
    }
    return res.status(401).json({
      code: "AUTH_INVALID_TOKEN",
      error: "Unauthorized: Invalid or expired authentication token.",
      correlationId
    });
  }
  const claimCheck = validateDecodedIdTokenClaims(decodedToken, FIREBASE_PROJECT_ID);
  if (!claimCheck.valid) {
    return res.status(401).json({
      code: claimCheck.code,
      error: claimCheck.error ?? "Unauthorized: Invalid token claims",
      correlationId
    });
  }
  req.user = decodedToken;
  let syncedUser;
  try {
    syncedUser = await resolveAuthorizedUser(
      decodedToken.uid,
      decodedToken.email,
      decodedToken.name ?? decodedToken.email.split("@")[0] ?? "LHSE User",
      {
        emailVerified: decodedToken.email_verified === true,
        correlationId,
        ipAddress: getClientIp(req)
      }
    );
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "DATABASE_UNAVAILABLE";
    console.error(`[LHSE Auth][${correlationId}] Account authorization stage error:`, code);
    if (code === "UNAUTHORIZED_USER_REGISTRATION_DISABLED") {
      return res.status(403).json({
        code: "UNAUTHORIZED_USER_REGISTRATION_DISABLED",
        error: "Self-registration is disabled. Your Google account is not pre-authorized in LHSE IAM. Contact System Administration or HR.",
        correlationId
      });
    }
    if (code === "ACCOUNT_INACTIVE") {
      return res.status(403).json({
        code: "ACCOUNT_INACTIVE",
        error: "Your enterprise account is currently inactive. Contact System Administration.",
        correlationId
      });
    }
    if (code === "TOKEN_EMAIL_UNVERIFIED") {
      return res.status(401).json({
        code: "TOKEN_EMAIL_UNVERIFIED",
        error: "Email address must be verified before accessing enterprise records.",
        correlationId
      });
    }
    return res.status(503).json({
      code: "DATABASE_UNAVAILABLE",
      error: "Enterprise identity service is temporarily unavailable. Please try again shortly.",
      correlationId
    });
  }
  if (syncedUser.status !== "ACTIVE") {
    return res.status(403).json({
      code: "ACCOUNT_INACTIVE",
      error: "Your enterprise account is currently inactive. Contact System Administration.",
      correlationId
    });
  }
  const revokedBeforeSec = syncedUser.sessionsRevokedBefore ? Math.floor(new Date(syncedUser.sessionsRevokedBefore).getTime() / 1e3) : void 0;
  if (isTokenIssuedBeforeRevocation(decodedToken, revokedBeforeSec)) {
    return res.status(401).json({
      code: "SESSION_REVOKED",
      error: "All prior sessions were revoked. Please sign in again.",
      correlationId
    });
  }
  let sessionRecord;
  let issuedBindingToken = null;
  try {
    const sessionBindingToken = typeof req.headers["x-lhse-session-token"] === "string" ? req.headers["x-lhse-session-token"].trim() : void 0;
    const legacyRequestedSessionId = !sessionBindingToken && typeof req.headers["x-lhse-session-id"] === "string" ? req.headers["x-lhse-session-id"].trim() : void 0;
    const resolved = await resolveOrCreatePersistentSession({
      user: syncedUser,
      firebaseUid: decodedToken.uid,
      tokenAuthTime: decodedToken.auth_time ?? decodedToken.iat ?? Math.floor(Date.now() / 1e3),
      sessionBindingToken,
      legacyRequestedSessionId,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers["user-agent"] ?? "").slice(0, 240)
    });
    sessionRecord = resolved.session;
    issuedBindingToken = resolved.issuedBindingToken;
  } catch (error) {
    const errCode = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "SESSION_STORE_UNAVAILABLE";
    if (errCode === "INVALID_SESSION_BINDING") {
      return res.status(401).json({
        code: "INVALID_SESSION_BINDING",
        error: "Session binding credential is invalid or forged. Please sign in again.",
        correlationId
      });
    }
    console.error(`[LHSE Auth][${correlationId}] Persistent session resolution failed`);
    return res.status(503).json({
      code: "SESSION_STORE_UNAVAILABLE",
      error: "Session service is temporarily unavailable. Please try again shortly.",
      correlationId
    });
  }
  const sessionCheck = evaluateSessionValidity({
    session: sessionRecord,
    expectedUserId: syncedUser.id,
    expectedFirebaseUid: decodedToken.uid
  });
  if (!sessionCheck.valid) {
    return res.status(401).json({
      code: sessionCheck.code,
      error: sessionCheck.reason,
      correlationId
    });
  }
  const mfaState = syncedUser.mfaState || (syncedUser.mfaEnabled ? "ENROLLED" : "NOT_ENROLLED");
  const sessionMfa = isMfaSessionActive({
    firebaseSecondFactor: decodedToken.firebase?.sign_in_second_factor ?? null,
    mfaEnabled: Boolean(syncedUser.mfaEnabled),
    mfaState,
    sessionStatus: sessionRecord.status,
    sessionRevokedAt: sessionRecord.revokedAt,
    sessionMfaVerifiedAt: sessionRecord.mfaVerifiedAt,
    sessionStepUpVerifiedAt: sessionRecord.stepUpVerifiedAt,
    tokenAuthTimeSec: decodedToken.auth_time
  });
  res.setHeader("X-LHSE-Session-Id", sessionRecord.id);
  if (issuedBindingToken) {
    res.setHeader("X-LHSE-Session-Token", issuedBindingToken);
  }
  req.dbUser = {
    id: syncedUser.id,
    uid: syncedUser.uid,
    organizationId: syncedUser.organizationId,
    officeId: syncedUser.officeId,
    departmentId: syncedUser.departmentId,
    email: syncedUser.email,
    displayName: syncedUser.displayName,
    roleCode: syncedUser.roleCode,
    mfaState,
    mfaVerified: sessionMfa.verified,
    mfaEnabled: mfaState === "ENROLLED",
    mfaVerifiedAt: sessionRecord.mfaVerifiedAt ? new Date(sessionRecord.mfaVerifiedAt).toISOString() : null,
    mfaMethod: sessionMfa.method,
    sessionId: sessionRecord.id,
    stepUpVerified: sessionMfa.stepUpVerified,
    stepUpExpiresAt: sessionMfa.stepUpExpiresAt,
    status: syncedUser.status
  };
  return next();
};
function requireStepUpMfa(operationLabel) {
  return (req, res, next) => {
    const user = req.dbUser;
    if (!user) {
      return res.status(401).json({ code: "AUTH_REQUIRED", error: "Unauthorized", correlationId: req.correlationId });
    }
    if (!user.mfaVerified || !user.stepUpVerified) {
      return res.status(403).json({
        code: "DENY_STEP_UP_MFA_REQUIRED",
        error: `Recent session-bound MFA verification (within 15 minutes) is required for ${operationLabel}.`,
        correlationId: req.correlationId
      });
    }
    return next();
  };
}
function requireRoles(allowedRoles, options) {
  return (req, res, next) => {
    const role = req.dbUser?.roleCode;
    if (!role) {
      return res.status(401).json({ code: "AUTH_REQUIRED", error: "Unauthorized", correlationId: req.correlationId });
    }
    const isReadMethod = req.method === "GET" || req.method === "HEAD";
    if (role === "INTERNAL_AUDITOR") {
      if (isReadMethod && options?.allowAuditorRead && allowedRoles.includes("INTERNAL_AUDITOR")) {
        return next();
      }
      return res.status(403).json({
        code: "DENY_SOD_AUDITOR_READ_ONLY",
        error: "Blocked by SOD-03: Internal Auditor has read-only access to business records.",
        correlationId: req.correlationId
      });
    }
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        code: "DENY_ROLE_SCOPE",
        error: `Forbidden: role ${role} is not authorized for this action.`,
        correlationId: req.correlationId
      });
    }
    return next();
  };
}

// src/db/hrmRepository.ts
import crypto7 from "crypto";
import { and as and2, desc as desc2, eq as eq2, gte, inArray as inArray2, lte, sql as sql2 } from "drizzle-orm";

// src/phase3/attendanceEngine.ts
var VIENTIANE_OFFSET_MS = 7 * 60 * 60 * 1e3;
function toVientianeParts(dateInput) {
  const utcMs = typeof dateInput === "string" ? Date.parse(dateInput) : dateInput.getTime();
  if (!Number.isFinite(utcMs)) {
    throw new Error(`Invalid timestamp: ${String(dateInput)}`);
  }
  const local = new Date(utcMs + VIENTIANE_OFFSET_MS);
  const yyyy = local.getUTCFullYear();
  const mm = String(local.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(local.getUTCDate()).padStart(2, "0");
  const hh = String(local.getUTCHours()).padStart(2, "0");
  const min = String(local.getUTCMinutes()).padStart(2, "0");
  return {
    date: `${yyyy}-${mm}-${dd}`,
    time: `${hh}:${min}`,
    minutesOfDay: local.getUTCHours() * 60 + local.getUTCMinutes()
  };
}
function vientianeLocalToUtcMs(workDate, hhmm, addDays = 0) {
  const [y, m, d] = workDate.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  const localUtcEpoch = Date.UTC(y, m - 1, d + addDays, h, min, 0, 0);
  return localUtcEpoch - VIENTIANE_OFFSET_MS;
}
function buildSourceEventUid(deviceCode, deviceUserPin, punchTimestampIso, punchType) {
  const ms = Date.parse(punchTimestampIso);
  const normalizedTs = Number.isFinite(ms) ? Math.floor(ms / 1e3) : punchTimestampIso.trim();
  return `${deviceCode.trim().toUpperCase()}::${deviceUserPin.trim()}::${normalizedTs}::${punchType.trim().toUpperCase()}`;
}
function normalizeAndDeduplicatePunches(inputs, existingSourceUids = /* @__PURE__ */ new Set()) {
  const seen = new Set(existingSourceUids);
  const uniqueEvents = [];
  const invalidRows = [];
  let duplicateCount = 0;
  for (let i = 0; i < inputs.length; i++) {
    const raw = inputs[i];
    if (!raw.deviceCode?.trim() || !raw.deviceUserPin?.trim() || !raw.punchTimestampIso?.trim()) {
      invalidRows.push({ index: i, reason: "Missing deviceCode, deviceUserPin, or punchTimestampIso" });
      continue;
    }
    const punchMs = Date.parse(raw.punchTimestampIso);
    if (!Number.isFinite(punchMs)) {
      invalidRows.push({ index: i, reason: `Invalid punch timestamp: ${raw.punchTimestampIso}` });
      continue;
    }
    const punchType = raw.punchType ?? "CHECK_IN";
    const verifyMethod = raw.verifyMethod ?? "FINGERPRINT";
    const uid = raw.sourceEventUid?.trim() || buildSourceEventUid(raw.deviceCode, raw.deviceUserPin, new Date(punchMs).toISOString(), punchType);
    if (seen.has(uid)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(uid);
    const vt = toVientianeParts(new Date(punchMs));
    uniqueEvents.push({
      sourceEventUid: uid,
      deviceCode: raw.deviceCode.trim().toUpperCase(),
      deviceUserPin: raw.deviceUserPin.trim(),
      punchTimestampIso: new Date(punchMs).toISOString(),
      punchMs,
      vientianeDate: vt.date,
      vientianeTime: vt.time,
      punchType,
      verifyMethod
    });
  }
  uniqueEvents.sort((a, b) => a.punchMs - b.punchMs);
  return { uniqueEvents, duplicateCount, invalidRows };
}
function parseZktecoBatchText(csvText, defaultDeviceCode) {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /pin|timestamp|device/i.test(line)) continue;
    const cols = line.includes("	") ? line.split("	") : line.split(",");
    const trimmed = cols.map((c) => c.trim().replace(/^"|"$/g, ""));
    if (trimmed.length >= 3) {
      const looksLikeIso = (val) => /^\d{4}-\d{2}-\d{2}/.test(val);
      if (looksLikeIso(trimmed[1])) {
        result.push({
          deviceCode: defaultDeviceCode,
          deviceUserPin: trimmed[0],
          punchTimestampIso: trimmed[1].includes("T") ? trimmed[1] : `${trimmed[1].replace(" ", "T")}+07:00`,
          punchType: trimmed[2]?.toUpperCase() || "CHECK_IN",
          verifyMethod: trimmed[3]?.toUpperCase() || "FINGERPRINT"
        });
      } else {
        result.push({
          deviceCode: trimmed[0] || defaultDeviceCode,
          deviceUserPin: trimmed[1],
          punchTimestampIso: trimmed[2].includes("T") ? trimmed[2] : `${trimmed[2].replace(" ", "T")}+07:00`,
          punchType: trimmed[3]?.toUpperCase() || "CHECK_IN",
          verifyMethod: trimmed[4]?.toUpperCase() || "FINGERPRINT"
        });
      }
    }
  }
  return result;
}
function computeDailyAttendance(params) {
  const { workDate, shift, isHoliday, isOnApprovedLeave, isOnBusinessTrip } = params;
  const shiftStartMs = vientianeLocalToUtcMs(workDate, shift.startTime, 0);
  const shiftEndMs = vientianeLocalToUtcMs(workDate, shift.endTime, shift.isOvernight ? 1 : 0);
  const windowStartMs = shiftStartMs - 4 * 60 * 60 * 1e3;
  const windowEndMs = shiftEndMs + 8 * 60 * 60 * 1e3;
  const validPunches = params.punchTimestampsIso.map((ts) => Date.parse(ts)).filter((ms) => Number.isFinite(ms) && ms >= windowStartMs && ms <= windowEndMs).sort((a, b) => a - b);
  if (validPunches.length === 0) {
    const state = isHoliday ? "HOLIDAY" : isOnApprovedLeave ? "ON_LEAVE" : isOnBusinessTrip ? "BUSINESS_TRIP" : "ABSENT";
    return {
      workDate,
      firstCheckInAt: null,
      lastCheckOutAt: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      attendanceState: state
    };
  }
  const firstInMs = validPunches[0];
  const lastOutMs = validPunches.length >= 2 ? validPunches[validPunches.length - 1] : null;
  const lateRawMinutes = Math.max(0, Math.round((firstInMs - shiftStartMs) / 6e4));
  const lateMinutes = lateRawMinutes > shift.graceLateMinutes ? lateRawMinutes : 0;
  if (lastOutMs === null || lastOutMs - firstInMs < 6e4) {
    return {
      workDate,
      firstCheckInAt: new Date(firstInMs).toISOString(),
      lastCheckOutAt: null,
      workedMinutes: 0,
      lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      attendanceState: "MISSING_CHECKOUT"
    };
  }
  const grossMinutes = Math.max(0, Math.round((lastOutMs - firstInMs) / 6e4));
  const appliedBreak = grossMinutes > shift.breakMinutes + 120 ? shift.breakMinutes : 0;
  const workedMinutes = Math.max(0, grossMinutes - appliedBreak);
  const earlyRawMinutes = Math.max(0, Math.round((shiftEndMs - lastOutMs) / 6e4));
  const earlyLeaveMinutes = earlyRawMinutes > shift.graceEarlyLeaveMinutes ? earlyRawMinutes : 0;
  const overtimeMinutes = Math.max(0, workedMinutes - shift.standardWorkMinutes);
  let attendanceState = "PRESENT";
  if (lateMinutes > 0) {
    attendanceState = "LATE";
  } else if (earlyLeaveMinutes > 0) {
    attendanceState = "EARLY_LEAVE";
  }
  return {
    workDate,
    firstCheckInAt: new Date(firstInMs).toISOString(),
    lastCheckOutAt: new Date(lastOutMs).toISOString(),
    workedMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    overtimeMinutes,
    attendanceState
  };
}
function validateAttendanceAdjustmentInput(params) {
  if (!params.reason || params.reason.trim().length < 5) {
    return { valid: false, error: "A clear audit reason (minimum 5 characters) is mandatory for attendance adjustments." };
  }
  if (params.adjustedCheckInAt && params.adjustedCheckOutAt) {
    const inMs = Date.parse(params.adjustedCheckInAt);
    const outMs = Date.parse(params.adjustedCheckOutAt);
    if (!Number.isFinite(inMs) || !Number.isFinite(outMs) || outMs <= inMs) {
      return { valid: false, error: "Adjusted check-out time must be strictly after check-in time." };
    }
  }
  return { valid: true };
}

// src/phase3/leaveAndOtEngine.ts
function resolveEffectiveLeavePolicy(policies, leaveTypeId, asOfDate) {
  const matching = policies.filter(
    (p) => p.leaveTypeId === leaveTypeId && p.effectiveFrom <= asOfDate && (!p.effectiveTo || p.effectiveTo >= asOfDate)
  ).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return matching[0] ?? null;
}
function calculateLeaveDays(params) {
  const { startDate, endDate, isHalfDay = false, holidayDates = /* @__PURE__ */ new Set() } = params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { valid: false, totalDays: 0, error: "Invalid date format (expected YYYY-MM-DD)." };
  }
  if (endDate < startDate) {
    return { valid: false, totalDays: 0, error: "Leave end date cannot be earlier than start date." };
  }
  if (isHalfDay) {
    if (startDate !== endDate) {
      return { valid: false, totalDays: 0, error: "Half-day leave must start and end on the same calendar date." };
    }
    return { valid: true, totalDays: 0.5 };
  }
  let count = 0;
  const cursor = /* @__PURE__ */ new Date(`${startDate}T00:00:00Z`);
  const end = /* @__PURE__ */ new Date(`${endDate}T00:00:00Z`);
  let safetyDays = 0;
  while (cursor <= end && safetyDays < 366) {
    const dow = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    if (dow !== 0 && dow !== 6 && !holidayDates.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safetyDays += 1;
  }
  if (count <= 0) {
    return { valid: false, totalDays: 0, error: "Selected date range contains only weekends or public holidays." };
  }
  return { valid: true, totalDays: count };
}
function detectLeaveOverlap(existingRequests, proposedStart, proposedEnd, excludeRequestId) {
  for (const req of existingRequests) {
    if (excludeRequestId && req.id === excludeRequestId) continue;
    if (req.status !== "SUBMITTED" && req.status !== "APPROVED") continue;
    if (proposedStart <= req.endDate && proposedEnd >= req.startDate) {
      return { hasOverlap: true, conflictingRequestId: req.id };
    }
  }
  return { hasOverlap: false };
}
function computeLeaveBalanceFromLedger(params) {
  const { policy, monthsElapsedInYear = 12, transactions, pendingRequestDays } = params;
  const cappedCarry = Math.min(Math.max(0, params.carriedForwardDays), policy.maxCarryForwardDays);
  let entitledDays = policy.annualEntitlementDays;
  if (policy.accrualMethod === "MONTHLY_ACCRUAL") {
    const months = Math.min(12, Math.max(0, monthsElapsedInYear));
    entitledDays = Number((policy.annualEntitlementDays * months / 12).toFixed(2));
  }
  let ledgerNetDelta = 0;
  let usedDays = 0;
  for (const tx of transactions) {
    ledgerNetDelta += tx.deltaDays;
    if (tx.txType === "DEDUCTION") {
      usedDays += Math.abs(tx.deltaDays);
    } else if (tx.txType === "REVERSAL") {
      usedDays = Math.max(0, usedDays - Math.abs(tx.deltaDays));
    }
  }
  const remainingDays = Number((entitledDays + cappedCarry + ledgerNetDelta - pendingRequestDays).toFixed(2));
  return {
    entitledDays: Number(entitledDays.toFixed(2)),
    carriedForwardDays: Number(cappedCarry.toFixed(2)),
    usedDays: Number(usedDays.toFixed(2)),
    pendingDays: Number(Math.max(0, pendingRequestDays).toFixed(2)),
    remainingDays
  };
}
function validateLeaveSubmission(params) {
  const days = calculateLeaveDays({
    startDate: params.startDate,
    endDate: params.endDate,
    isHalfDay: params.isHalfDay,
    holidayDates: params.holidayDates
  });
  if (!days.valid) {
    return { valid: false, code: "INVALID_LEAVE_DATES", totalDays: 0, error: days.error };
  }
  if (params.minNoticeDays && params.minNoticeDays > 0 && params.todayIso) {
    const diffDays = Math.floor((Date.parse(`${params.startDate}T00:00:00Z`) - Date.parse(`${params.todayIso}T00:00:00Z`)) / 864e5);
    if (diffDays < params.minNoticeDays) {
      return {
        valid: false,
        code: "LEAVE_MIN_NOTICE_VIOLATION",
        totalDays: days.totalDays,
        error: `This leave policy requires at least ${params.minNoticeDays} days advance notice.`
      };
    }
  }
  const overlap = detectLeaveOverlap(params.existingRequests, params.startDate, params.endDate);
  if (overlap.hasOverlap) {
    return {
      valid: false,
      code: "LEAVE_OVERLAP_DETECTED",
      totalDays: days.totalDays,
      error: "Leave dates overlap with an existing submitted or approved leave request."
    };
  }
  if (params.isPaidLeaveType && days.totalDays > params.availableRemainingDays) {
    return {
      valid: false,
      code: "INSUFFICIENT_LEAVE_BALANCE",
      totalDays: days.totalDays,
      error: `Requested ${days.totalDays} day(s) exceeds available leave balance (${params.availableRemainingDays} days).`
    };
  }
  return { valid: true, code: "LEAVE_VALID", totalDays: days.totalDays };
}
function reconcileOvertimeWithAttendance(params) {
  const actualHours = Number((Math.max(0, params.actualAttendanceOtMinutes) / 60).toFixed(2));
  const approved = Number(Math.max(0, params.approvedHours).toFixed(2));
  if (actualHours === 0) {
    return {
      verifiedHours: params.allowAttendanceCapOverride ? approved : 0,
      actualAttendanceOtHours: 0,
      discrepancyHours: approved,
      reconciliationStatus: "NO_ATTENDANCE_LOG"
    };
  }
  const verified = params.allowAttendanceCapOverride ? approved : Math.min(approved, actualHours);
  return {
    verifiedHours: Number(verified.toFixed(2)),
    actualAttendanceOtHours: actualHours,
    discrepancyHours: Number(Math.max(0, approved - actualHours).toFixed(2)),
    reconciliationStatus: actualHours >= approved ? "MATCHED" : "CAPPED_TO_ATTENDANCE"
  };
}

// src/phase3/payrollEngine.ts
var SCALE = 100n;
function parseDecimalToCents(raw) {
  if (raw === null || raw === void 0) return 0n;
  const str = String(raw).trim();
  if (!str) return 0n;
  const negative = str.startsWith("-");
  const unsigned = negative ? str.slice(1) : str;
  if (!/^\d+(\.\d+)?$/.test(unsigned)) {
    throw new Error(`Invalid decimal monetary value: "${raw}"`);
  }
  const [intPart, fracPart = ""] = unsigned.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const thirdDigit = fracPart.length > 2 ? Number(fracPart[2]) : 0;
  let cents = BigInt(intPart) * SCALE + BigInt(paddedFrac);
  if (thirdDigit >= 5) cents += 1n;
  return negative ? -cents : cents;
}
function formatCentsToDecimal(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / SCALE;
  const frac = abs % SCALE;
  return `${negative ? "-" : ""}${whole.toString()}.${frac.toString().padStart(2, "0")}`;
}
function multiplyCentsByPercent(cents, ratePercent) {
  if (cents <= 0n) return 0n;
  const rateScaled = parseDecimalToCents(ratePercent);
  if (rateScaled <= 0n) return 0n;
  const numerator = cents * rateScaled;
  const denom = 10000n;
  return (numerator + denom / 2n) / denom;
}
function validatePitBrackets(brackets) {
  const errors = [];
  if (!Array.isArray(brackets) || brackets.length === 0) {
    errors.push("Progressive income tax brackets (pitBracketsLak) are missing or empty.");
    return { valid: false, code: "PAYROLL_POLICY_INVALID", errors };
  }
  let prevUpper = -1;
  let openTopCount = 0;
  for (let idx = 0; idx < brackets.length; idx++) {
    const b = brackets[idx];
    if (!b || typeof b !== "object") {
      errors.push(`PIT bracket #${idx + 1} is malformed.`);
      continue;
    }
    if (typeof b.ratePercent !== "number" || !Number.isFinite(b.ratePercent) || b.ratePercent < 0 || b.ratePercent > 100) {
      errors.push(`PIT bracket #${idx + 1} has invalid ratePercent (${String(b.ratePercent)}). Expected 0..100.`);
    }
    if (b.upToLak === null) {
      openTopCount += 1;
      if (idx !== brackets.length - 1) {
        errors.push(`Open-ended top PIT bracket (upToLak: null) must be the final bracket.`);
      }
    } else {
      if (typeof b.upToLak !== "number" || !Number.isFinite(b.upToLak) || b.upToLak <= 0) {
        errors.push(`PIT bracket #${idx + 1} upToLak must be a positive number or null.`);
      } else if (prevUpper !== null && b.upToLak <= prevUpper) {
        errors.push(`PIT bracket #${idx + 1} upToLak (${b.upToLak}) must strictly exceed previous bound (${prevUpper}).`);
      } else {
        prevUpper = b.upToLak;
      }
    }
  }
  if (openTopCount !== 1) {
    errors.push("PIT brackets must terminate with exactly one top open-ended bracket (upToLak: null).");
  }
  return {
    valid: errors.length === 0,
    code: errors.length === 0 ? "PAYROLL_POLICY_VALID" : "PAYROLL_POLICY_INVALID",
    errors
  };
}
function validatePayrollPolicyConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object") {
    return { valid: false, code: "PAYROLL_POLICY_INVALID", errors: ["Organization tax/payroll policy configuration is missing."] };
  }
  const bracketCheck = validatePitBrackets(config.pitBracketsLak);
  errors.push(...bracketCheck.errors);
  if (typeof config.ssoEmployeePercent !== "number" || !Number.isFinite(config.ssoEmployeePercent) || config.ssoEmployeePercent < 0 || config.ssoEmployeePercent > 30) {
    errors.push("ssoEmployeePercent must be a number between 0 and 30.");
  }
  if (typeof config.ssoEmployerPercent !== "number" || !Number.isFinite(config.ssoEmployerPercent) || config.ssoEmployerPercent < 0 || config.ssoEmployerPercent > 30) {
    errors.push("ssoEmployerPercent must be a number between 0 and 30.");
  }
  if (typeof config.workingHoursPerDay !== "number" || !Number.isFinite(config.workingHoursPerDay) || config.workingHoursPerDay < 4 || config.workingHoursPerDay > 16) {
    errors.push("workingHoursPerDay must be between 4 and 16.");
  }
  return {
    valid: errors.length === 0,
    code: errors.length === 0 ? "PAYROLL_POLICY_VALID" : "PAYROLL_POLICY_INVALID",
    errors
  };
}
function validatePayrollPeriodDates(period) {
  const errors = [];
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  for (const [k, v] of Object.entries(period)) {
    if (!isoRe.test(v)) errors.push(`Payroll period ${k} must be YYYY-MM-DD.`);
  }
  if (errors.length === 0) {
    if (period.startDate > period.endDate) errors.push("Payroll period startDate cannot be after endDate.");
    if (period.cutoffDate < period.startDate) errors.push("Payroll period cutoffDate cannot precede startDate.");
    if (period.payDate < period.cutoffDate) errors.push("Payroll period payDate cannot precede cutoffDate.");
  }
  return {
    valid: errors.length === 0,
    code: errors.length === 0 ? "PAYROLL_PERIOD_VALID" : "PAYROLL_POLICY_INVALID",
    errors
  };
}
function validateEmployeePayrollInput(input) {
  const errors = [];
  const bracketCheck = validatePitBrackets(input.pitBracketsLak);
  errors.push(...bracketCheck.errors);
  try {
    const baseCents = parseDecimalToCents(input.baseSalaryLak);
    if (baseCents < 0n) errors.push(`Base salary cannot be negative (${input.baseSalaryLak}).`);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Invalid baseSalaryLak");
  }
  if (!Number.isInteger(input.workingDaysPerMonth) || input.workingDaysPerMonth < 1 || input.workingDaysPerMonth > 31) {
    errors.push(`workingDaysPerMonth (${input.workingDaysPerMonth}) must be an integer between 1 and 31.`);
  }
  try {
    const wh = parseDecimalToCents(input.workingHoursPerDay);
    if (wh < 100n || wh > 2400n) errors.push("workingHoursPerDay must be between 1.00 and 24.00.");
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Invalid workingHoursPerDay");
  }
  try {
    const unpaid = parseDecimalToCents(input.unpaidAbsenceDays);
    if (unpaid < 0n) errors.push("unpaidAbsenceDays cannot be negative.");
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Invalid unpaidAbsenceDays");
  }
  try {
    const cap = parseDecimalToCents(input.ssoCapLak);
    const empRate = parseDecimalToCents(input.ssoEmployeeRatePercent);
    const erRate = parseDecimalToCents(input.ssoEmployerRatePercent);
    if (cap < 0n) errors.push("ssoCapLak cannot be negative.");
    if (empRate < 0n || empRate > 3000n) errors.push("ssoEmployeeRatePercent must be between 0% and 30%.");
    if (erRate < 0n || erRate > 3000n) errors.push("ssoEmployerRatePercent must be between 0% and 30%.");
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Invalid SSO configuration");
  }
  for (const comp of input.components || []) {
    try {
      const amt = parseDecimalToCents(comp.amountLak);
      if (amt < 0n) errors.push(`Salary component ${comp.componentCode} amount cannot be negative.`);
    } catch (e) {
      errors.push(`Salary component ${comp.componentCode}: ${e instanceof Error ? e.message : "invalid decimal"}`);
    }
  }
  for (const ot of input.verifiedOvertimes || []) {
    try {
      const hrs = parseDecimalToCents(ot.verifiedHours);
      const mult = parseDecimalToCents(ot.rateMultiplier);
      if (hrs < 0n) errors.push(`OT ${ot.rateCategory} verifiedHours cannot be negative.`);
      if (mult < 100n || mult > 500n) errors.push(`OT ${ot.rateCategory} rateMultiplier must be between 1.00x and 5.00x.`);
    } catch (e) {
      errors.push(`OT ${ot.rateCategory}: ${e instanceof Error ? e.message : "invalid decimal"}`);
    }
  }
  return {
    valid: errors.length === 0,
    code: errors.length === 0 ? "PAYROLL_INPUT_VALID" : "PAYROLL_POLICY_INVALID",
    errors
  };
}
function calculateProgressiveIncomeTaxCents(taxableIncomeCents, brackets) {
  const check = validatePitBrackets(brackets);
  if (!check.valid) {
    const err = new Error(`Invalid PIT tax policy: ${check.errors.join(" ")}`);
    err.code = "PAYROLL_POLICY_INVALID";
    throw err;
  }
  if (taxableIncomeCents <= 0n) return 0n;
  const sorted = [...brackets].sort((a, b) => {
    if (a.upToLak === null) return 1;
    if (b.upToLak === null) return -1;
    return a.upToLak - b.upToLak;
  });
  let totalTaxCents = 0n;
  let lowerBoundCents = 0n;
  for (const bracket of sorted) {
    if (taxableIncomeCents <= lowerBoundCents) break;
    const upperBoundCents = bracket.upToLak === null ? taxableIncomeCents : parseDecimalToCents(bracket.upToLak);
    const sliceTop = taxableIncomeCents < upperBoundCents ? taxableIncomeCents : upperBoundCents;
    if (sliceTop > lowerBoundCents) {
      const sliceAmount = sliceTop - lowerBoundCents;
      totalTaxCents += multiplyCentsByPercent(sliceAmount, bracket.ratePercent);
    }
    lowerBoundCents = upperBoundCents;
  }
  return totalTaxCents;
}
function calculateEmployeePayslip(input) {
  const validation = validateEmployeePayrollInput(input);
  if (!validation.valid) {
    const err = new Error(`Payroll policy validation failed: ${validation.errors.join(" ")}`);
    err.code = "PAYROLL_POLICY_INVALID";
    throw err;
  }
  const details = [];
  const baseSalaryCents = parseDecimalToCents(input.baseSalaryLak);
  const workingDays = input.workingDaysPerMonth;
  const workingHoursPerDayScaled = parseDecimalToCents(input.workingHoursPerDay);
  const totalMonthlyHoursScaled = BigInt(workingDays) * workingHoursPerDayScaled;
  details.push({
    lineCode: "BASE_SALARY",
    labelLo: "\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99\u0E9E\u0EB7\u0EC9\u0E99\u0E96\u0EB2\u0E99",
    labelEn: "Base Salary",
    lineType: "EARNING",
    amountLak: formatCentsToDecimal(baseSalaryCents),
    formulaNotes: `${workingDays} working days/month`
  });
  let allowancesCents = 0n;
  let bonusCents = 0n;
  let otherDeductionsCents = 0n;
  let taxableComponentsCents = 0n;
  let ssoEligibleAllowancesCents = 0n;
  for (const comp of input.components) {
    const amt = parseDecimalToCents(comp.amountLak);
    if (amt <= 0n) continue;
    if (comp.componentType === "ALLOWANCE") {
      allowancesCents += amt;
      if (comp.isTaxable) taxableComponentsCents += amt;
      if (comp.isSsoEligible) ssoEligibleAllowancesCents += amt;
      details.push({
        lineCode: comp.componentCode,
        labelLo: comp.nameLo,
        labelEn: comp.nameEn,
        lineType: "EARNING",
        amountLak: formatCentsToDecimal(amt),
        formulaNotes: comp.isTaxable ? "Taxable allowance" : "Non-taxable allowance"
      });
    } else if (comp.componentType === "BONUS") {
      bonusCents += amt;
      if (comp.isTaxable) taxableComponentsCents += amt;
      details.push({
        lineCode: comp.componentCode,
        labelLo: comp.nameLo,
        labelEn: comp.nameEn,
        lineType: "EARNING",
        amountLak: formatCentsToDecimal(amt),
        formulaNotes: "Bonus"
      });
    } else if (comp.componentType === "DEDUCTION") {
      otherDeductionsCents += amt;
      details.push({
        lineCode: comp.componentCode,
        labelLo: comp.nameLo,
        labelEn: comp.nameEn,
        lineType: "DEDUCTION",
        amountLak: formatCentsToDecimal(amt),
        formulaNotes: "Scheduled deduction"
      });
    }
  }
  let overtimeCents = 0n;
  let totalVerifiedOtScaled = 0n;
  for (const ot of input.verifiedOvertimes) {
    const hrsScaled = parseDecimalToCents(ot.verifiedHours);
    const multScaled = parseDecimalToCents(ot.rateMultiplier);
    if (hrsScaled <= 0n || multScaled <= 0n) continue;
    totalVerifiedOtScaled += hrsScaled;
    const denom = totalMonthlyHoursScaled * SCALE;
    const otPayCents = denom > 0n ? (baseSalaryCents * hrsScaled * multScaled + denom / 2n) / denom : 0n;
    overtimeCents += otPayCents;
    details.push({
      lineCode: `OT_${ot.rateCategory}`,
      labelLo: `\u0E84\u0EC8\u0EB2\u0EA5\u0EC8\u0EA7\u0E87\u0EC0\u0EA7\u0EA5\u0EB2 (${ot.rateCategory})`,
      labelEn: `Verified Overtime (${ot.rateCategory})`,
      lineType: "EARNING",
      amountLak: formatCentsToDecimal(otPayCents),
      formulaNotes: `${formatCentsToDecimal(hrsScaled)} hrs \xD7 ${formatCentsToDecimal(multScaled)}x`
    });
  }
  const unpaidDaysScaled = parseDecimalToCents(input.unpaidAbsenceDays);
  let absenceDeductionCents = 0n;
  if (unpaidDaysScaled > 0n) {
    const denom = BigInt(workingDays) * SCALE;
    absenceDeductionCents = (baseSalaryCents * unpaidDaysScaled + denom / 2n) / denom;
    details.push({
      lineCode: "ABSENCE_DEDUCTION",
      labelLo: "\u0EAB\u0EB1\u0E81\u0E82\u0EB2\u0E94\u0EA7\u0EBD\u0E81 / \u0EA5\u0EB2\u0E9E\u0EB1\u0E81\u0E9A\u0ECD\u0EC8\u0EAE\u0EB1\u0E9A\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99",
      labelEn: "Unpaid Absence / Leave Deduction",
      lineType: "DEDUCTION",
      amountLak: formatCentsToDecimal(absenceDeductionCents),
      formulaNotes: `${formatCentsToDecimal(unpaidDaysScaled)} / ${workingDays} days`
    });
  }
  const grossPayCents = baseSalaryCents + allowancesCents + overtimeCents + bonusCents;
  const ssoCapCents = parseDecimalToCents(input.ssoCapLak);
  const ssoBaseUncapped = baseSalaryCents + ssoEligibleAllowancesCents - absenceDeductionCents;
  const ssoBasePositive = ssoBaseUncapped > 0n ? ssoBaseUncapped : 0n;
  const ssoContributableCents = ssoCapCents > 0n && ssoBasePositive > ssoCapCents ? ssoCapCents : ssoBasePositive;
  const ssoEmployeeCents = multiplyCentsByPercent(ssoContributableCents, input.ssoEmployeeRatePercent);
  const ssoEmployerCents = multiplyCentsByPercent(ssoContributableCents, input.ssoEmployerRatePercent);
  if (ssoEmployeeCents > 0n) {
    details.push({
      lineCode: "SSO_EMPLOYEE",
      labelLo: `\u0E9B\u0EB0\u0E81\u0EB1\u0E99\u0EAA\u0EB1\u0E87\u0E84\u0EBB\u0EA1 (\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99 ${input.ssoEmployeeRatePercent}%)`,
      labelEn: `Social Security Employee (${input.ssoEmployeeRatePercent}%)`,
      lineType: "SSO_EMPLOYEE",
      amountLak: formatCentsToDecimal(ssoEmployeeCents),
      formulaNotes: `Base ${formatCentsToDecimal(ssoContributableCents)} LAK`
    });
  }
  if (ssoEmployerCents > 0n) {
    details.push({
      lineCode: "SSO_EMPLOYER",
      labelLo: `\u0E9B\u0EB0\u0E81\u0EB1\u0E99\u0EAA\u0EB1\u0E87\u0E84\u0EBB\u0EA1 (\u0E99\u0EB2\u0E8D\u0E88\u0EC9\u0EB2\u0E87 ${input.ssoEmployerRatePercent}%)`,
      labelEn: `Social Security Employer (${input.ssoEmployerRatePercent}%)`,
      lineType: "SSO_EMPLOYER",
      amountLak: formatCentsToDecimal(ssoEmployerCents),
      formulaNotes: `Employer contribution on ${formatCentsToDecimal(ssoContributableCents)} LAK`
    });
  }
  const rawTaxable = baseSalaryCents - absenceDeductionCents + taxableComponentsCents + overtimeCents - ssoEmployeeCents;
  const taxableIncomeCents = rawTaxable > 0n ? rawTaxable : 0n;
  const incomeTaxCents = calculateProgressiveIncomeTaxCents(taxableIncomeCents, input.pitBracketsLak);
  if (incomeTaxCents > 0n) {
    details.push({
      lineCode: "INCOME_TAX_PIT",
      labelLo: "\u0EAD\u0EB2\u0E81\u0EAD\u0E99\u0EA5\u0EB2\u0E8D\u0EC4\u0E94\u0EC9\u0EAA\u0EC8\u0EA7\u0E99\u0E9A\u0EB8\u0E81\u0E84\u0EBB\u0E99 (PIT)",
      labelEn: "Personal Income Tax (Progressive)",
      lineType: "TAX",
      amountLak: formatCentsToDecimal(incomeTaxCents),
      formulaNotes: `Taxable base ${formatCentsToDecimal(taxableIncomeCents)} LAK`
    });
  }
  const totalDeductionsCents = absenceDeductionCents + otherDeductionsCents + ssoEmployeeCents + incomeTaxCents;
  const netPayCents = grossPayCents - totalDeductionsCents;
  return {
    employeeId: input.employeeId,
    baseSalaryLak: formatCentsToDecimal(baseSalaryCents),
    allowancesLak: formatCentsToDecimal(allowancesCents),
    overtimeLak: formatCentsToDecimal(overtimeCents),
    bonusLak: formatCentsToDecimal(bonusCents),
    grossPayLak: formatCentsToDecimal(grossPayCents),
    absenceDeductionLak: formatCentsToDecimal(absenceDeductionCents),
    otherDeductionsLak: formatCentsToDecimal(otherDeductionsCents),
    ssoEmployeeLak: formatCentsToDecimal(ssoEmployeeCents),
    ssoEmployerLak: formatCentsToDecimal(ssoEmployerCents),
    taxableIncomeLak: formatCentsToDecimal(taxableIncomeCents),
    incomeTaxLak: formatCentsToDecimal(incomeTaxCents),
    totalDeductionsLak: formatCentsToDecimal(totalDeductionsCents),
    netPayLak: formatCentsToDecimal(netPayCents),
    workedDays: formatCentsToDecimal(parseDecimalToCents(input.workedDays)),
    unpaidLeaveDays: formatCentsToDecimal(unpaidDaysScaled),
    verifiedOtHours: formatCentsToDecimal(totalVerifiedOtScaled),
    details
  };
}
function aggregatePayrollRunTotals(runCode, periodCode, items) {
  let totalGross = 0n;
  let totalDeductions = 0n;
  let totalTax = 0n;
  let totalSsoEmployee = 0n;
  let totalSsoEmployer = 0n;
  let totalNet = 0n;
  let totalAbsenceAndOther = 0n;
  for (const item of items) {
    totalGross += parseDecimalToCents(item.grossPayLak);
    totalDeductions += parseDecimalToCents(item.totalDeductionsLak);
    totalTax += parseDecimalToCents(item.incomeTaxLak);
    totalSsoEmployee += parseDecimalToCents(item.ssoEmployeeLak);
    totalSsoEmployer += parseDecimalToCents(item.ssoEmployerLak);
    totalNet += parseDecimalToCents(item.netPayLak);
    totalAbsenceAndOther += parseDecimalToCents(item.absenceDeductionLak) + parseDecimalToCents(item.otherDeductionsLak);
  }
  const netWageExpense = totalGross - totalAbsenceAndOther;
  const totalDebit = netWageExpense + totalSsoEmployer;
  const totalCredit = totalNet + totalTax + totalSsoEmployee + totalSsoEmployer;
  const financeJournalPayload = {
    adapterVersion: "LHSE-FIN-PAYROLL-V1",
    runCode,
    periodCode,
    currency: "LAK",
    balanced: totalDebit === totalCredit,
    totalDebitLak: formatCentsToDecimal(totalDebit),
    totalCreditLak: formatCentsToDecimal(totalCredit),
    entries: [
      { accountCode: "6110-SALARIES", side: "DEBIT", labelEn: "Salaries, Allowances & Overtime Expense", amountLak: formatCentsToDecimal(netWageExpense) },
      { accountCode: "6120-SSO-ER", side: "DEBIT", labelEn: "Employer Social Security Contribution Expense", amountLak: formatCentsToDecimal(totalSsoEmployer) },
      { accountCode: "2110-SAL-PAYABLE", side: "CREDIT", labelEn: "Net Salaries Payable to Employees", amountLak: formatCentsToDecimal(totalNet) },
      { accountCode: "2120-PIT-PAYABLE", side: "CREDIT", labelEn: "Personal Income Tax Withholding Payable", amountLak: formatCentsToDecimal(totalTax) },
      { accountCode: "2130-SSO-PAYABLE", side: "CREDIT", labelEn: "Social Security Payable (Employee + Employer)", amountLak: formatCentsToDecimal(totalSsoEmployee + totalSsoEmployer) }
    ]
  };
  return {
    employeeCount: items.length,
    totalGrossLak: formatCentsToDecimal(totalGross),
    totalDeductionsLak: formatCentsToDecimal(totalDeductions),
    totalTaxLak: formatCentsToDecimal(totalTax),
    totalSsoEmployeeLak: formatCentsToDecimal(totalSsoEmployee),
    totalSsoEmployerLak: formatCentsToDecimal(totalSsoEmployer),
    totalNetLak: formatCentsToDecimal(totalNet),
    financeJournalPayload
  };
}
function isPayrollRunImmutable(status) {
  return status === "FINALIZED" || status === "PAID";
}

// src/phase3/hrmPolicy.ts
var HR_ROLES = ["HR_MANAGER", "HR_OFFICER"];
var FINANCE_ROLES = ["FINANCE_MANAGER", "FINANCE_OFFICER", "PAYROLL_OFFICER"];
var EXECUTIVE_ROLES = ["EXECUTIVE_MD"];
function isSensitiveCompensationAuthorized(role) {
  return role === "EXECUTIVE_MD" || role === "HR_MANAGER" || role === "FINANCE_MANAGER" || role === "FINANCE_OFFICER" || role === "PAYROLL_OFFICER" || role === "INTERNAL_AUDITOR";
}
function canReadEmployeePrivateProfile(actor, targetEmployee) {
  if (actor.organizationId !== targetEmployee.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization access is denied." };
  }
  const isSelf = actor.linkedEmployeeId && actor.linkedEmployeeId === targetEmployee.id || targetEmployee.email && targetEmployee.email.toLowerCase() === actor.email.toLowerCase();
  if (isSelf) {
    return { allowed: true, code: "ALLOW_SELF", reason: "Employee viewing own private profile." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_IT_ADMIN_PRIVATE_HR",
      reason: "IT Administrator is blocked from accessing confidential employee private profiles and bank records."
    };
  }
  if (HR_ROLES.includes(actor.roleCode) || FINANCE_ROLES.includes(actor.roleCode) || EXECUTIVE_ROLES.includes(actor.roleCode) || actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: true, code: "ALLOW_AUTHORIZED_ROLE", reason: "Authorized HR/Finance/Executive/Audit access." };
  }
  return {
    allowed: false,
    code: "DENY_PRIVATE_PROFILE_SCOPE",
    reason: `Role ${actor.roleCode} is not authorized to view another employee's confidential private profile.`
  };
}
function canMutateEmployeePrivateProfile(actor, targetEmployee) {
  if (actor.organizationId !== targetEmployee.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization mutation denied." };
  }
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: false, code: "DENY_SOD_AUDITOR_READ_ONLY", reason: "Internal Auditor is read-only (SOD-03)." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_IT_ADMIN_PRIVATE_HR",
      reason: "IT Administrator cannot modify confidential employee private profiles or bank details."
    };
  }
  if (actor.roleCode === "HR_MANAGER" || actor.roleCode === "HR_OFFICER" || actor.roleCode === "EXECUTIVE_MD") {
    return { allowed: true, code: "ALLOW_HR_MUTATE", reason: "Authorized HR/Executive private profile update." };
  }
  return { allowed: false, code: "DENY_ROLE_SCOPE", reason: "Only authorized HR personnel may update private profiles." };
}
function canReadCompensationOrPayslip(actor, target) {
  if (actor.organizationId !== target.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization payroll access denied." };
  }
  const isSelf = actor.linkedEmployeeId && actor.linkedEmployeeId === target.employeeId || target.employeeEmail && target.employeeEmail.toLowerCase() === actor.email.toLowerCase();
  if (isSelf) {
    return { allowed: true, code: "ALLOW_SELF_PAYSLIP", reason: "Employee accessing own payslip/compensation." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_IT_ADMIN_PAYROLL",
      reason: "IT Administrator is strictly blocked from accessing employee salary and payroll records."
    };
  }
  if (isSensitiveCompensationAuthorized(actor.roleCode)) {
    return { allowed: true, code: "ALLOW_COMPENSATION_ROLE", reason: "Authorized HR/Finance/Executive/Audit role." };
  }
  return {
    allowed: false,
    code: "DENY_PAYROLL_SCOPE",
    reason: `Role ${actor.roleCode} cannot view another employee's salary or payslip.`
  };
}
function canReadHrmOperationalRecord(actor, record) {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization access denied." };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "HR_OFFICER" || actor.roleCode === "FINANCE_MANAGER" || actor.roleCode === "FINANCE_OFFICER" || actor.roleCode === "PAYROLL_OFFICER" || actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: true, code: "ALLOW_ORG_HRM_READ", reason: "Organization-level HRM read access." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_IT_ADMIN_HR_RECORDS",
      reason: "IT Administrator cannot browse personal HR attendance, leave, or evaluation records."
    };
  }
  if (actor.roleCode === "DEPT_MANAGER" || actor.roleCode === "PROCUREMENT_OFFICER" || actor.roleCode === "FLY_ASH_SUPERVISOR") {
    if (actor.roleCode === "DEPT_MANAGER") {
      if (actor.departmentId && actor.departmentId === record.departmentId) {
        return { allowed: true, code: "ALLOW_DEPT_SCOPE", reason: "Department manager within department scope." };
      }
      return {
        allowed: false,
        code: "DENY_CROSS_DEPARTMENT",
        reason: "Department manager cannot access HRM records outside their assigned department."
      };
    }
  }
  const isOwner = record.requesterUserId && record.requesterUserId === actor.id || actor.linkedEmployeeId && record.employeeId && actor.linkedEmployeeId === record.employeeId;
  if (isOwner) {
    return { allowed: true, code: "ALLOW_SELF", reason: "Employee accessing own HRM record." };
  }
  return {
    allowed: false,
    code: "DENY_SELF_ONLY",
    reason: "Employees may only view their own HRM records."
  };
}
function canApproveHrmRequest(actor, record) {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization approval denied." };
  }
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: false, code: "DENY_SOD_AUDITOR_READ_ONLY", reason: "Internal Auditor is read-only (SOD-03)." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return { allowed: false, code: "DENY_IT_ADMIN_APPROVAL", reason: "IT Administrator cannot approve HR requests." };
  }
  if (record.requesterUserId && record.requesterUserId === actor.id || actor.linkedEmployeeId && record.employeeId && actor.linkedEmployeeId === record.employeeId) {
    return {
      allowed: false,
      code: "DENY_SOD_SELF_APPROVAL",
      reason: "Separation of duties violation: requester cannot approve their own HRM request."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER") {
    return { allowed: true, code: "ALLOW_EXECUTIVE_HR_APPROVAL", reason: "Authorized executive/HR approval." };
  }
  if (actor.roleCode === "DEPT_MANAGER") {
    if (actor.departmentId && actor.departmentId === record.departmentId) {
      return { allowed: true, code: "ALLOW_DEPT_APPROVAL", reason: "Department manager within department scope." };
    }
    return {
      allowed: false,
      code: "DENY_CROSS_DEPARTMENT",
      reason: "Department manager cannot approve requests belonging to another department."
    };
  }
  return {
    allowed: false,
    code: "DENY_ROLE_SCOPE",
    reason: `Role ${actor.roleCode} is not permitted to approve HRM requests.`
  };
}
function evaluatePayrollTransitionAuthorization(params) {
  const { actor, currentStatus, targetStatus, runActors } = params;
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: false, code: "DENY_SOD_AUDITOR_READ_ONLY", reason: "Internal Auditor cannot modify payroll runs." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return { allowed: false, code: "DENY_IT_ADMIN_PAYROLL", reason: "IT Administrator cannot operate payroll runs." };
  }
  const ALLOWED_NEXT = {
    DRAFT: ["CALCULATED"],
    CALCULATED: ["HR_REVIEWED"],
    HR_REVIEWED: ["FINANCE_REVIEWED"],
    FINANCE_REVIEWED: ["APPROVED"],
    APPROVED: ["FINALIZED"],
    FINALIZED: ["PAID"],
    PAID: []
  };
  if (!ALLOWED_NEXT[currentStatus]?.includes(targetStatus)) {
    return {
      allowed: false,
      code: "INVALID_PAYROLL_TRANSITION",
      reason: `Cannot transition payroll run from ${currentStatus} to ${targetStatus}.`
    };
  }
  if (targetStatus === "CALCULATED") {
    if (!["HR_MANAGER", "HR_OFFICER", "FINANCE_MANAGER", "EXECUTIVE_MD"].includes(actor.roleCode)) {
      return { allowed: false, code: "DENY_ROLE_SCOPE", reason: "Only HR/Finance/Executive may calculate payroll." };
    }
    return { allowed: true, code: "ALLOW_PAYROLL_CALCULATE", reason: "Payroll calculation permitted." };
  }
  if (targetStatus === "HR_REVIEWED") {
    if (!["HR_MANAGER", "EXECUTIVE_MD"].includes(actor.roleCode)) {
      return { allowed: false, code: "DENY_ROLE_SCOPE", reason: "Only HR Manager may complete HR payroll review." };
    }
    if (runActors.createdByUserId && runActors.createdByUserId === actor.id) {
      return {
        allowed: false,
        code: "DENY_SOD_PAYROLL_CREATOR_REVIEW",
        reason: "Separation of duties: payroll preparer cannot also sign off HR review."
      };
    }
    return { allowed: true, code: "ALLOW_HR_REVIEW", reason: "HR payroll review authorized." };
  }
  if (targetStatus === "FINANCE_REVIEWED") {
    if (!["FINANCE_MANAGER", "FINANCE_OFFICER", "PAYROLL_OFFICER", "EXECUTIVE_MD"].includes(actor.roleCode)) {
      return { allowed: false, code: "DENY_ROLE_SCOPE", reason: "Only Finance Manager/Finance Officer/Payroll Officer may complete Finance review." };
    }
    if (runActors.createdByUserId && runActors.createdByUserId === actor.id || runActors.hrReviewedByUserId && runActors.hrReviewedByUserId === actor.id) {
      return {
        allowed: false,
        code: "DENY_SOD_PAYROLL_FINANCE_REVIEW",
        reason: "Separation of duties: Finance reviewer must be independent from payroll creator and HR reviewer."
      };
    }
    return { allowed: true, code: "ALLOW_FINANCE_REVIEW", reason: "Finance payroll review authorized." };
  }
  if (targetStatus === "APPROVED") {
    if (actor.roleCode !== "EXECUTIVE_MD") {
      return { allowed: false, code: "DENY_ROLE_SCOPE", reason: "Only Managing Director (EXECUTIVE_MD) may approve payroll." };
    }
    if (runActors.createdByUserId === actor.id || runActors.hrReviewedByUserId === actor.id || runActors.financeReviewedByUserId === actor.id) {
      return {
        allowed: false,
        code: "DENY_SOD_PAYROLL_APPROVAL",
        reason: "Separation of duties: final payroll approver must be independent from preparer and reviewers."
      };
    }
    if (!actor.mfaVerified || !actor.stepUpVerified) {
      return {
        allowed: false,
        code: "DENY_STEP_UP_MFA_REQUIRED",
        reason: "Session-bound Step-Up MFA verification (within 15 min) is required to approve payroll."
      };
    }
    return { allowed: true, code: "ALLOW_PAYROLL_APPROVE", reason: "Executive payroll approval authorized." };
  }
  if (targetStatus === "FINALIZED" || targetStatus === "PAID") {
    if (!["FINANCE_MANAGER", "EXECUTIVE_MD"].includes(actor.roleCode)) {
      return {
        allowed: false,
        code: "DENY_ROLE_SCOPE",
        reason: "Only Finance Manager or Managing Director may finalize or mark payroll paid."
      };
    }
    if (!actor.mfaVerified || !actor.stepUpVerified) {
      return {
        allowed: false,
        code: "DENY_STEP_UP_MFA_REQUIRED",
        reason: "Session-bound Step-Up MFA verification is required to finalize or disburse payroll."
      };
    }
    return { allowed: true, code: `ALLOW_PAYROLL_${targetStatus}`, reason: `Payroll ${targetStatus} authorized.` };
  }
  return { allowed: false, code: "DENY_ROLE_SCOPE", reason: "Unauthorized payroll operation." };
}
function canAccessHrmReport(actor, reportCode, isExport) {
  const isPayrollReport = reportCode === "MONTHLY_PAYROLL_SUMMARY" || reportCode === "PAYROLL_TAX_SSO_REPORT";
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_IT_ADMIN_HR_REPORTS",
      reason: "IT Administrator is not authorized to view or export confidential HRM/Payroll reports."
    };
  }
  if (isPayrollReport) {
    if (!isSensitiveCompensationAuthorized(actor.roleCode)) {
      return {
        allowed: false,
        code: "DENY_PAYROLL_REPORT_SCOPE",
        reason: `Role ${actor.roleCode} is not authorized to access payroll or tax/SSO reports.`
      };
    }
    if (isExport && (!actor.mfaVerified || !actor.stepUpVerified)) {
      return {
        allowed: false,
        code: "DENY_STEP_UP_MFA_REQUIRED",
        reason: "Session-bound Step-Up MFA is required to export payroll or tax/SSO reports."
      };
    }
    return { allowed: true, code: "ALLOW_PAYROLL_REPORT", reason: "Authorized payroll report access." };
  }
  if (actor.roleCode === "EMPLOYEE") {
    return {
      allowed: false,
      code: "DENY_REPORT_ROLE_SCOPE",
      reason: "Standard employees cannot generate organization-wide HRM reports."
    };
  }
  return { allowed: true, code: "ALLOW_HRM_REPORT", reason: "Authorized HRM report access." };
}
function canReadAttendanceInfrastructure(actor) {
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "HR_OFFICER" || actor.roleCode === "SUPER_ADMIN" || actor.roleCode === "INTERNAL_AUDITOR") {
    return {
      allowed: true,
      code: "ALLOW_ATTENDANCE_INFRA_READ",
      reason: "Authorized HR/IT/Executive/Auditor access to attendance device infrastructure."
    };
  }
  return {
    allowed: false,
    code: "DENY_ATTENDANCE_INFRA_SCOPE",
    reason: `Role ${actor.roleCode} is not authorized to view internal ZKTeco device IPs, ports, agent URLs, or biometric PIN mappings.`
  };
}
function canManageAttendanceInfrastructure(actor) {
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: false, code: "DENY_SOD_AUDITOR_READ_ONLY", reason: "Internal Auditor is read-only (SOD-03)." };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "HR_OFFICER" || actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: true,
      code: "ALLOW_ATTENDANCE_INFRA_MANAGE",
      reason: "Authorized HR/IT/Executive attendance infrastructure administration."
    };
  }
  return {
    allowed: false,
    code: "DENY_ATTENDANCE_INFRA_SCOPE",
    reason: `Role ${actor.roleCode} cannot modify ZKTeco attendance devices, collector agents, or device PIN mappings.`
  };
}
function canSubmitHrmRequestForTarget(actor, targetEmployee) {
  if (actor.organizationId !== targetEmployee.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization submission is denied." };
  }
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: false, code: "DENY_SOD_AUDITOR_READ_ONLY", reason: "Internal Auditor is read-only (SOD-03)." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return {
      allowed: false,
      code: "DENY_IT_ADMIN_HR_MUTATION",
      reason: "IT Administrator cannot submit personal HR requests on behalf of employees."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "HR_OFFICER") {
    return { allowed: true, code: "ALLOW_ORG_HR_SUBMIT", reason: "Authorized HR/Executive submission." };
  }
  const isSelf = actor.linkedEmployeeId && actor.linkedEmployeeId === targetEmployee.id || targetEmployee.email && targetEmployee.email.toLowerCase() === actor.email.toLowerCase();
  if (isSelf) {
    return { allowed: true, code: "ALLOW_SELF_SUBMIT", reason: "Employee submitting own HRM request." };
  }
  if (actor.roleCode === "DEPT_MANAGER") {
    if (actor.departmentId && actor.departmentId === targetEmployee.departmentId) {
      return {
        allowed: true,
        code: "ALLOW_DEPT_MANAGER_SUBMIT",
        reason: "Department Manager submitting request within assigned department."
      };
    }
    return {
      allowed: false,
      code: "DENY_CROSS_DEPARTMENT",
      reason: "Department Manager cannot submit HRM requests for employees outside their department."
    };
  }
  return {
    allowed: false,
    code: "DENY_SELF_ONLY",
    reason: "Users may only submit HRM requests for their own employee profile."
  };
}
function canAdjustAttendanceRecord(actor, record) {
  if (actor.organizationId !== record.organizationId) {
    return { allowed: false, code: "DENY_ORG_MISMATCH", reason: "Cross-organization attendance adjustment denied." };
  }
  if (actor.roleCode === "INTERNAL_AUDITOR") {
    return { allowed: false, code: "DENY_SOD_AUDITOR_READ_ONLY", reason: "Internal Auditor is read-only (SOD-03)." };
  }
  if (actor.roleCode === "SUPER_ADMIN") {
    return { allowed: false, code: "DENY_IT_ADMIN_HR_MUTATION", reason: "IT Administrator cannot adjust employee attendance." };
  }
  if (actor.linkedEmployeeId && actor.linkedEmployeeId === record.employeeId && actor.roleCode !== "EXECUTIVE_MD") {
    return {
      allowed: false,
      code: "DENY_SOD_SELF_ATTENDANCE_ADJUST",
      reason: "Separation of duties: users cannot adjust their own attendance record."
    };
  }
  if (actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "HR_MANAGER" || actor.roleCode === "HR_OFFICER") {
    return { allowed: true, code: "ALLOW_HR_ATTENDANCE_ADJUST", reason: "Authorized HR/Executive attendance adjustment." };
  }
  if (actor.roleCode === "DEPT_MANAGER") {
    if (actor.departmentId && actor.departmentId === record.departmentId) {
      return { allowed: true, code: "ALLOW_DEPT_ATTENDANCE_ADJUST", reason: "Department Manager within department scope." };
    }
    return {
      allowed: false,
      code: "DENY_CROSS_DEPARTMENT",
      reason: "Department Manager cannot adjust attendance for employees in another department."
    };
  }
  return {
    allowed: false,
    code: "DENY_ROLE_SCOPE",
    reason: `Role ${actor.roleCode} is not permitted to adjust attendance records.`
  };
}
function canViewPayslipForRunStatus(actor, target, runOrItemStatus) {
  const base = canReadCompensationOrPayslip(actor, target);
  if (!base.allowed) return base;
  const isCompRole = isSensitiveCompensationAuthorized(actor.roleCode);
  if (!isCompRole) {
    const released = runOrItemStatus === "FINALIZED" || runOrItemStatus === "PAID";
    if (!released) {
      return {
        allowed: false,
        code: "DENY_UNRELEASED_PAYSLIP",
        reason: "Payslips are only accessible to employees after the payroll run is FINALIZED or PAID."
      };
    }
  }
  return base;
}
function resolveScopedReportFilters(actor, reportCode, isExport, requested) {
  const base = canAccessHrmReport(actor, reportCode, isExport);
  const effectiveFilters = {
    officeId: requested.officeId ?? null,
    departmentId: requested.departmentId ?? null,
    employeeId: requested.employeeId ?? null,
    status: requested.status ?? null,
    dateFrom: requested.dateFrom ?? null,
    dateTo: requested.dateTo ?? null,
    periodId: requested.periodId ?? null
  };
  if (!base.allowed) {
    return { allowed: false, code: base.code, reason: base.reason, effectiveFilters };
  }
  if (actor.roleCode === "DEPT_MANAGER") {
    if (!actor.departmentId) {
      return {
        allowed: false,
        code: "DENY_DEPT_SCOPE_UNASSIGNED",
        reason: "Department Manager has no assigned department scope.",
        effectiveFilters
      };
    }
    if (requested.departmentId && requested.departmentId !== actor.departmentId) {
      return {
        allowed: false,
        code: "DENY_CROSS_DEPARTMENT",
        reason: "Department Manager cannot filter HRM reports for another department.",
        effectiveFilters
      };
    }
    effectiveFilters.departmentId = actor.departmentId;
  }
  return { allowed: true, code: base.code, reason: base.reason, effectiveFilters };
}
function maskSensitiveString(value, visibleTail = 4) {
  const clean = (value || "").trim();
  if (!clean) return "\u2014";
  if (clean.length <= visibleTail) return "\u2022\u2022\u2022\u2022";
  return `${"\u2022".repeat(Math.min(8, clean.length - visibleTail))}${clean.slice(-visibleTail)}`;
}

// src/db/hrmRepository.ts
function shortCode(prefix) {
  const d = /* @__PURE__ */ new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rnd = crypto7.randomBytes(2).toString("hex").toUpperCase();
  return `${prefix}-${ymd}-${rnd}`;
}
async function assertDateNotInLockedPayrollPeriod(organizationId, dateStr) {
  const lockedPeriods = await db.select({ id: payrollPeriods.id, periodCode: payrollPeriods.periodCode, status: payrollPeriods.status }).from(payrollPeriods).where(
    and2(
      eq2(payrollPeriods.organizationId, organizationId),
      inArray2(payrollPeriods.status, ["LOCKED", "CLOSED"]),
      lte(payrollPeriods.startDate, dateStr),
      gte(payrollPeriods.endDate, dateStr)
    )
  ).limit(1);
  if (lockedPeriods.length > 0) {
    const p = lockedPeriods[0];
    throw Object.assign(
      new Error(`Date ${dateStr} falls within ${p.status} payroll period ${p.periodCode}. Mutations are blocked.`),
      { code: "PAYROLL_PERIOD_LOCKED", statusCode: 409 }
    );
  }
}
async function createLinkedCentralWorkflow(params) {
  const [wf] = await db.insert(workflowRequests).values({
    organizationId: params.organizationId,
    officeId: params.officeId,
    departmentId: params.departmentId,
    requestCode: shortCode("WFH"),
    moduleCode: params.workflowType,
    titleLo: params.titleLo,
    titleEn: params.titleEn,
    description: JSON.stringify(params.metadataJson),
    requesterUserId: params.actor.id,
    requesterName: params.actor.email,
    amountLak: params.amountLak ?? "0",
    currentApproverRole: "DEPT_MANAGER",
    status: "SUBMITTED",
    createdBy: params.actor.id,
    updatedBy: params.actor.id
  }).returning({ id: workflowRequests.id });
  return wf.id;
}
async function syncLinkedCentralWorkflowStatus(workflowRequestId, status, actorId) {
  if (!workflowRequestId) return;
  const mappedStatus = status === "VERIFIED" || status === "DISBURSED" || status === "COMPLETED" ? "APPROVED" : status;
  await db.update(workflowRequests).set({
    status: mappedStatus,
    updatedBy: actorId,
    updatedAt: /* @__PURE__ */ new Date(),
    version: sql2`${workflowRequests.version} + 1`
  }).where(eq2(workflowRequests.id, workflowRequestId)).catch(() => void 0);
}
async function findLinkedEmployeeIdByEmail(email) {
  const [emp] = await db.select({ id: employees.id }).from(employees).where(sql2`LOWER(${employees.email}) = LOWER(${email})`).limit(1);
  return emp?.id ?? null;
}
async function getHrmDashboardData(actor) {
  const org = await getPrimaryOrganization();
  const todayVt = toVientianeParts(/* @__PURE__ */ new Date()).date;
  const in30DaysDate = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const [
    allDepts,
    allOffices,
    allEmps,
    todayAtt,
    recentAtt,
    pendingLeaves,
    pendingOts,
    pendingWelfares,
    pendingTrips,
    allContracts,
    devices,
    latestRuns
  ] = await Promise.all([
    db.select().from(departments).where(eq2(departments.organizationId, org.id)),
    db.select().from(offices).where(eq2(offices.organizationId, org.id)),
    db.select().from(employees).where(and2(eq2(employees.organizationId, org.id), eq2(employees.status, "ACTIVE"))),
    db.select().from(attendanceDailyRecords).where(and2(eq2(attendanceDailyRecords.organizationId, org.id), eq2(attendanceDailyRecords.workDate, todayVt))),
    db.select().from(attendanceDailyRecords).where(eq2(attendanceDailyRecords.organizationId, org.id)).orderBy(desc2(attendanceDailyRecords.workDate)).limit(600),
    db.select().from(leaveRequests).where(and2(eq2(leaveRequests.organizationId, org.id), eq2(leaveRequests.status, "SUBMITTED"))),
    db.select().from(overtimeRequests).where(and2(eq2(overtimeRequests.organizationId, org.id), eq2(overtimeRequests.status, "SUBMITTED"))),
    db.select().from(welfareRequests).where(and2(eq2(welfareRequests.organizationId, org.id), eq2(welfareRequests.status, "SUBMITTED"))),
    db.select().from(businessTripRequests).where(and2(eq2(businessTripRequests.organizationId, org.id), eq2(businessTripRequests.status, "SUBMITTED"))),
    db.select().from(employmentContracts).where(and2(eq2(employmentContracts.organizationId, org.id), eq2(employmentContracts.status, "ACTIVE"))),
    db.select().from(attendanceDevices).where(eq2(attendanceDevices.organizationId, org.id)),
    db.select().from(payrollRuns).where(eq2(payrollRuns.organizationId, org.id)).orderBy(desc2(payrollRuns.createdAt)).limit(1)
  ]);
  const scopedEmps = allEmps.filter(
    (e) => canReadHrmOperationalRecord(actor, {
      organizationId: e.organizationId,
      officeId: e.officeId,
      departmentId: e.departmentId,
      employeeId: e.id
    }).allowed
  );
  const scopedTodayAtt = todayAtt.filter((a) => canReadHrmOperationalRecord(actor, a).allowed);
  const scopedRecentAtt = recentAtt.filter((a) => canReadHrmOperationalRecord(actor, a).allowed);
  const deptHeadcount = allDepts.map((d) => ({
    departmentId: d.id,
    code: d.code,
    nameLo: d.nameLo,
    nameEn: d.nameEn,
    active: scopedEmps.filter((e) => e.departmentId === d.id).length,
    target: d.headcountTarget
  }));
  const officeHeadcount = allOffices.map((o) => ({
    officeId: o.id,
    code: o.code,
    nameLo: o.nameLo,
    nameEn: o.nameEn,
    active: scopedEmps.filter((e) => e.officeId === o.id).length
  }));
  const attendanceToday = {
    date: todayVt,
    present: scopedTodayAtt.filter((a) => a.attendanceState === "PRESENT").length,
    late: scopedTodayAtt.filter((a) => a.attendanceState === "LATE").length,
    absent: scopedTodayAtt.filter((a) => a.attendanceState === "ABSENT").length,
    onLeave: scopedTodayAtt.filter((a) => a.attendanceState === "ON_LEAVE").length,
    missingCheckout: scopedTodayAtt.filter((a) => a.attendanceState === "MISSING_CHECKOUT").length
  };
  const monthMap = /* @__PURE__ */ new Map();
  for (const row of scopedRecentAtt) {
    const ym = row.workDate.slice(0, 7);
    const cur = monthMap.get(ym) ?? { month: ym, present: 0, late: 0, absent: 0, leave: 0 };
    if (row.attendanceState === "PRESENT") cur.present += 1;
    else if (row.attendanceState === "LATE") cur.late += 1;
    else if (row.attendanceState === "ABSENT") cur.absent += 1;
    else if (row.attendanceState === "ON_LEAVE") cur.leave += 1;
    monthMap.set(ym, cur);
  }
  const monthlyAttendanceTrend = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
  const expiringContracts30Days = allContracts.filter(
    (c) => c.endDate && c.endDate >= todayVt && c.endDate <= in30DaysDate && canReadHrmOperationalRecord(actor, c).allowed
  ).length;
  const canSeePayroll = isSensitiveCompensationAuthorized(actor.roleCode);
  const latestRun = canSeePayroll && latestRuns[0] ? latestRuns[0] : null;
  return {
    plannedWorkforce: org.targetHeadcount,
    activeEmployeesCount: scopedEmps.length,
    departmentHeadcount: deptHeadcount,
    officeHeadcount,
    attendanceToday,
    pendingLeaveRequests: pendingLeaves.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    pendingOvertimeRequests: pendingOts.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    pendingWelfareRequests: pendingWelfares.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    pendingBusinessTrips: pendingTrips.filter((r) => canReadHrmOperationalRecord(actor, r).allowed).length,
    expiringContracts30Days,
    zktecoDevicesCount: devices.length,
    zktecoConnectedCount: devices.filter((d) => d.connectivityStatus === "CONNECTED").length,
    latestPayrollRun: latestRun,
    monthlyAttendanceTrend,
    viewerRole: actor.roleCode
  };
}
async function listPositions(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(positions).where(eq2(positions.organizationId, org.id)).orderBy(positions.code);
  if (!actor) return rows;
  if (actor.roleCode === "DEPT_MANAGER" && actor.departmentId) {
    return rows.filter((p) => p.departmentId === actor.departmentId);
  }
  return rows;
}
async function createPosition(actor, data) {
  const [created] = await db.insert(positions).values({
    organizationId: actor.organizationId,
    officeId: data.officeId ?? null,
    departmentId: data.departmentId,
    code: data.code.toUpperCase(),
    titleLo: data.titleLo,
    titleEn: data.titleEn,
    gradeLevel: data.gradeLevel,
    reportsToPositionId: data.reportsToPositionId ?? null,
    headcountBudget: data.headcountBudget,
    description: data.description,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: created.officeId,
    departmentId: created.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ORG",
    action: "POSITION_CREATE",
    entityType: "positions",
    entityId: created.id,
    summaryLo: `\u0EAA\u0EC9\u0EB2\u0E87\u0E95\u0EB3\u0EC1\u0EDC\u0EC8\u0E87\u0E87\u0EB2\u0E99\u0EC3\u0EDD\u0EC8 ${created.code} (${created.titleLo})`,
    summaryEn: `Created position ${created.code} (${created.titleEn})`
  });
  return created;
}
async function deletePosition(id, actor) {
  const [deleted] = await db.delete(positions).where(eq2(positions.id, id)).returning();
  if (!deleted) return null;
  await writeAuditLog({
    organizationId: actor.organizationId,
    departmentId: deleted.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ORG",
    action: "POSITION_DELETE",
    entityType: "positions",
    entityId: deleted.id,
    summaryLo: `\u0EA5\u0EB6\u0E9A\u0E95\u0EB3\u0EC1\u0EDC\u0EC8\u0E87\u0E87\u0EB2\u0E99 ${deleted.code}`,
    summaryEn: `Deleted position ${deleted.code}`
  });
  return deleted;
}
async function listEmploymentContracts(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(employmentContracts).where(eq2(employmentContracts.organizationId, org.id)).orderBy(desc2(employmentContracts.createdAt));
  return rows.filter((row) => canReadHrmOperationalRecord(actor, row).allowed).map((row) => {
    const canSeeSalary = canReadCompensationOrPayslip(actor, {
      employeeId: row.employeeId,
      organizationId: row.organizationId,
      officeId: row.officeId,
      departmentId: row.departmentId
    }).allowed;
    return {
      ...row,
      baseSalaryLak: canSeeSalary ? row.baseSalaryLak : null
    };
  });
}
async function createEmploymentContract(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const [created] = await db.insert(employmentContracts).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    employeeId: emp.id,
    positionId: data.positionId ?? null,
    contractNo: shortCode("CTR"),
    contractType: data.contractType,
    startDate: data.startDate,
    endDate: data.endDate ?? null,
    probationEndDate: data.probationEndDate ?? null,
    baseSalaryLak: formatCentsToDecimal(parseDecimalToCents(data.baseSalaryLak)),
    notes: data.notes,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_CONTRACT",
    action: "CONTRACT_CREATE",
    entityType: "employment_contracts",
    entityId: created.id,
    summaryLo: `\u0EAA\u0EC9\u0EB2\u0E87\u0EAA\u0EB1\u0E99\u0E8D\u0EB2\u0E88\u0EC9\u0EB2\u0E87\u0E87\u0EB2\u0E99 ${created.contractNo} (${created.contractType})`,
    summaryEn: `Created employment contract ${created.contractNo} (${created.contractType})`
  });
  return created;
}
async function getEmployeePrivateProfileForActor(employeeId, revealSensitive) {
  const [row] = await db.select().from(employeePrivateProfiles).where(eq2(employeePrivateProfiles.employeeId, employeeId)).limit(1);
  if (!row) return null;
  const decryptSafe = async (enc) => {
    if (!enc) return "";
    try {
      const res = await decryptSecretEnvelopeWithLegacyFallbackAsync(enc, `emp-private:${employeeId}`, {
        primaryDomain: "hr_private",
        legacyDomains: ["mfa"]
      });
      return res.plaintext;
    } catch {
      return "";
    }
  };
  const [nationalIdPlain, passportPlain, bankPlain] = await Promise.all([
    decryptSafe(row.nationalIdEncrypted),
    decryptSafe(row.passportNoEncrypted),
    decryptSafe(row.bankAccountNoEncrypted)
  ]);
  return {
    id: row.id,
    employeeId: row.employeeId,
    dateOfBirth: row.dateOfBirth,
    gender: row.gender,
    nationality: row.nationality,
    nationalIdMasked: revealSensitive ? nationalIdPlain || "\u2014" : maskSensitiveString(nationalIdPlain, 4),
    passportNoMasked: revealSensitive ? passportPlain || "\u2014" : maskSensitiveString(passportPlain, 4),
    socialSecurityNo: row.socialSecurityNo,
    taxIdentificationNo: row.taxIdentificationNo,
    bankName: row.bankName,
    bankAccountMasked: revealSensitive ? bankPlain || (row.bankAccountLast4 ? `\u2022\u2022\u2022\u2022${row.bankAccountLast4}` : "\u2014") : row.bankAccountLast4 ? `\u2022\u2022\u2022\u2022\u2022\u2022${row.bankAccountLast4}` : maskSensitiveString(bankPlain, 4),
    residentialAddress: row.residentialAddress,
    emergencyContactName: row.emergencyContactName,
    emergencyContactRelation: row.emergencyContactRelation,
    emergencyContactPhone: row.emergencyContactPhone,
    educationSummary: row.educationSummary
  };
}
async function upsertEmployeePrivateProfile(actor, employeeId, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const [existing] = await db.select().from(employeePrivateProfiles).where(eq2(employeePrivateProfiles.employeeId, employeeId)).limit(1);
  const aad = `emp-private:${employeeId}`;
  const [encNational, encPassport, encBank] = await Promise.all([
    data.nationalId?.trim() ? encryptSecretEnvelopeAsync(data.nationalId.trim(), aad, { domain: "hr_private" }) : Promise.resolve(existing?.nationalIdEncrypted ?? null),
    data.passportNo?.trim() ? encryptSecretEnvelopeAsync(data.passportNo.trim(), aad, { domain: "hr_private" }) : Promise.resolve(existing?.passportNoEncrypted ?? null),
    data.bankAccountNo?.trim() ? encryptSecretEnvelopeAsync(data.bankAccountNo.trim(), aad, { domain: "hr_private" }) : Promise.resolve(existing?.bankAccountNoEncrypted ?? null)
  ]);
  const bankLast4 = data.bankAccountNo?.trim() ? data.bankAccountNo.trim().slice(-4) : existing?.bankAccountLast4 ?? "";
  if (existing) {
    await db.update(employeePrivateProfiles).set({
      dateOfBirth: data.dateOfBirth !== void 0 ? data.dateOfBirth : existing.dateOfBirth,
      gender: data.gender ?? existing.gender,
      nationality: data.nationality ?? existing.nationality,
      nationalIdEncrypted: encNational,
      passportNoEncrypted: encPassport,
      socialSecurityNo: data.socialSecurityNo ?? existing.socialSecurityNo,
      taxIdentificationNo: data.taxIdentificationNo ?? existing.taxIdentificationNo,
      bankName: data.bankName ?? existing.bankName,
      bankAccountNoEncrypted: encBank,
      bankAccountLast4: bankLast4,
      residentialAddress: data.residentialAddress ?? existing.residentialAddress,
      emergencyContactName: data.emergencyContactName ?? existing.emergencyContactName,
      emergencyContactRelation: data.emergencyContactRelation ?? existing.emergencyContactRelation,
      emergencyContactPhone: data.emergencyContactPhone ?? existing.emergencyContactPhone,
      educationSummary: data.educationSummary ?? existing.educationSummary,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql2`${employeePrivateProfiles.version} + 1`
    }).where(eq2(employeePrivateProfiles.id, existing.id));
  } else {
    await db.insert(employeePrivateProfiles).values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      dateOfBirth: data.dateOfBirth ?? null,
      gender: data.gender ?? "UNSPECIFIED",
      nationality: data.nationality ?? "Lao",
      nationalIdEncrypted: encNational,
      passportNoEncrypted: encPassport,
      socialSecurityNo: data.socialSecurityNo ?? "",
      taxIdentificationNo: data.taxIdentificationNo ?? "",
      bankName: data.bankName ?? "",
      bankAccountNoEncrypted: encBank,
      bankAccountLast4: bankLast4,
      residentialAddress: data.residentialAddress ?? "",
      emergencyContactName: data.emergencyContactName ?? "",
      emergencyContactRelation: data.emergencyContactRelation ?? "",
      emergencyContactPhone: data.emergencyContactPhone ?? "",
      educationSummary: data.educationSummary ?? "",
      createdBy: actor.id,
      updatedBy: actor.id,
      status: "ACTIVE"
    });
  }
  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_PRIVATE_PROFILE",
    action: "PRIVATE_PROFILE_UPSERT",
    entityType: "employee_private_profiles",
    entityId: employeeId,
    summaryLo: `\u0EAD\u0EB1\u0E9A\u0EC0\u0E94\u0E94\u0E82\u0ECD\u0EC9\u0EA1\u0EB9\u0E99\u0EAA\u0EC8\u0EA7\u0E99\u0E95\u0EBB\u0EA7\u0EA5\u0EB1\u0E9A\u0E82\u0EAD\u0E87\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99 ${emp.employeeCode}`,
    summaryEn: `Updated encrypted private HR profile for employee ${emp.employeeCode}`
  });
  return getEmployeePrivateProfileForActor(employeeId, false);
}
async function listAttendanceDevices(actor) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  return db.select().from(attendanceDevices).where(eq2(attendanceDevices.organizationId, org.id)).orderBy(attendanceDevices.deviceCode);
}
async function getAttendanceDeviceById(deviceId) {
  const [device] = await db.select().from(attendanceDevices).where(eq2(attendanceDevices.id, deviceId)).limit(1);
  return device ?? null;
}
async function createAttendanceDevice(actor, data) {
  const [created] = await db.insert(attendanceDevices).values({
    organizationId: actor.organizationId,
    officeId: data.officeId,
    deviceCode: data.deviceCode.toUpperCase(),
    deviceName: data.deviceName,
    model: data.model || "ZKTeco K50",
    serialNumber: data.serialNumber,
    lanIpAddress: data.lanIpAddress,
    lanPort: data.lanPort || 4370,
    agentEndpointUrl: data.agentEndpointUrl,
    syncMode: data.syncMode,
    connectivityStatus: "BLOCKED",
    // Honest default until live local collector heartbeat verifies connectivity
    lastError: "Awaiting live office-local ZKTeco collector agent heartbeat.",
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: created.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ZKTECO",
    action: "ZKTECO_DEVICE_CREATE",
    entityType: "attendance_devices",
    entityId: created.id,
    summaryLo: `\u0EA5\u0EBB\u0E87\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0EC0\u0E84\u0EB7\u0EC8\u0EAD\u0E87\u0EAA\u0EB0\u0EC1\u0E81\u0E99\u0E99\u0EB4\u0EC9\u0EA7\u0EA1\u0EB7 ${created.deviceCode} (${created.model})`,
    summaryEn: `Registered ZKTeco attendance device ${created.deviceCode} (${created.model})`
  });
  return created;
}
function sanitizeZktecoAgent(row) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    officeId: row.officeId,
    agentCode: row.agentCode,
    agentName: row.agentName,
    authorizedDeviceIds: row.authorizedDeviceIdsJson,
    credentialKeyId: row.credentialKeyId,
    previousCredentialKeyId: row.previousCredentialKeyId,
    previousSecretExpiresAt: row.previousSecretExpiresAt,
    allowedCidr: row.allowedCidr,
    expiresAt: row.expiresAt,
    lastHeartbeatAt: row.lastHeartbeatAt,
    lastSyncAt: row.lastSyncAt,
    revokedAt: row.revokedAt,
    revocationReason: row.revocationReason,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt
  };
}
async function listZktecoAgents(actor) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(zktecoAgents).where(eq2(zktecoAgents.organizationId, org.id)).orderBy(zktecoAgents.agentCode);
  return rows.map(sanitizeZktecoAgent);
}
async function registerZktecoAgent(actor, data) {
  const agentCode = data.agentCode.trim().toUpperCase();
  const credentialKeyId = `kid-${crypto7.randomBytes(6).toString("hex")}`;
  const oneTimeSecret = crypto7.randomBytes(32).toString("hex");
  const secretEncrypted = await encryptSecretEnvelopeAsync(oneTimeSecret, `zkteco-agent:${agentCode}`, {
    domain: "zkteco_agent"
  });
  const validityDays = Math.min(Math.max(data.validityDays ?? 180, 7), 365);
  const expiresAt = new Date(Date.now() + validityDays * 864e5);
  const [created] = await db.insert(zktecoAgents).values({
    organizationId: actor.organizationId,
    officeId: data.officeId,
    agentCode,
    agentName: data.agentName.trim(),
    authorizedDeviceIdsJson: data.authorizedDeviceIds,
    credentialKeyId,
    secretEncrypted,
    allowedCidr: (data.allowedCidr || "").trim(),
    expiresAt,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  await writeAuditLog({
    organizationId: actor.organizationId,
    officeId: created.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ZKTECO",
    action: "ZKTECO_AGENT_REGISTER",
    entityType: "zkteco_agents",
    entityId: created.id,
    summaryLo: `\u0EA5\u0EBB\u0E87\u0E97\u0EB0\u0E9A\u0EBD\u0E99 Agent \u0E9B\u0EB0\u0E88\u0EB3\u0EAA\u0EB3\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99 ${created.agentCode} (keyId=${credentialKeyId})`,
    summaryEn: `Registered office-scoped ZKTeco agent ${created.agentCode} (keyId=${credentialKeyId})`
  });
  return { agent: sanitizeZktecoAgent(created), oneTimeSecret };
}
async function rotateZktecoAgentCredential(actor, agentId, graceHours = 24) {
  const [existing] = await db.select().from(zktecoAgents).where(eq2(zktecoAgents.id, agentId)).limit(1);
  if (!existing) throw Object.assign(new Error("ZKTeco agent not found"), { code: "NOT_FOUND" });
  if (existing.status === "REVOKED") {
    throw Object.assign(new Error("Cannot rotate a revoked agent. Register a new agent identity."), { code: "INVALID_STATE" });
  }
  const nextKeyId = `kid-${crypto7.randomBytes(6).toString("hex")}`;
  const oneTimeSecret = crypto7.randomBytes(32).toString("hex");
  const nextSecretEncrypted = await encryptSecretEnvelopeAsync(oneTimeSecret, `zkteco-agent:${existing.agentCode}`, {
    domain: "zkteco_agent"
  });
  const now = /* @__PURE__ */ new Date();
  const prevExpires = new Date(now.getTime() + Math.min(Math.max(graceHours, 1), 168) * 36e5);
  const nextExpires = new Date(now.getTime() + 180 * 864e5);
  const [updated] = await db.update(zktecoAgents).set({
    previousCredentialKeyId: existing.credentialKeyId,
    previousSecretEncrypted: existing.secretEncrypted,
    previousSecretExpiresAt: prevExpires,
    credentialKeyId: nextKeyId,
    secretEncrypted: nextSecretEncrypted,
    expiresAt: nextExpires,
    status: "ROTATING",
    updatedBy: actor.id,
    updatedAt: now,
    version: sql2`${zktecoAgents.version} + 1`
  }).where(eq2(zktecoAgents.id, agentId)).returning();
  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ZKTECO",
    action: "ZKTECO_AGENT_ROTATE",
    entityType: "zkteco_agents",
    entityId: updated.id,
    summaryLo: `\u0EDD\u0EB9\u0E99\u0EA7\u0EBD\u0E99\u0E81\u0EB0\u0EC1\u0E88 Agent ${updated.agentCode} \u2192 ${nextKeyId}`,
    summaryEn: `Rotated ZKTeco agent ${updated.agentCode} credential to ${nextKeyId} (grace=${graceHours}h)`
  });
  return { agent: sanitizeZktecoAgent(updated), oneTimeSecret };
}
async function revokeZktecoAgent(actor, agentId, reason) {
  const [existing] = await db.select().from(zktecoAgents).where(eq2(zktecoAgents.id, agentId)).limit(1);
  if (!existing) throw Object.assign(new Error("ZKTeco agent not found"), { code: "NOT_FOUND" });
  const now = /* @__PURE__ */ new Date();
  const [updated] = await db.update(zktecoAgents).set({
    status: "REVOKED",
    revokedAt: now,
    revocationReason: reason,
    previousSecretEncrypted: null,
    previousCredentialKeyId: null,
    previousSecretExpiresAt: null,
    updatedBy: actor.id,
    updatedAt: now,
    version: sql2`${zktecoAgents.version} + 1`
  }).where(eq2(zktecoAgents.id, agentId)).returning();
  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ZKTECO",
    action: "ZKTECO_AGENT_REVOKE",
    entityType: "zkteco_agents",
    entityId: updated.id,
    summaryLo: `\u0E96\u0EAD\u0E99\u0EAA\u0EB4\u0E94 Agent ${updated.agentCode}: ${reason}`,
    summaryEn: `Revoked ZKTeco collector agent ${updated.agentCode}: ${reason}`
  });
  return sanitizeZktecoAgent(updated);
}
async function loadZktecoAgentForVerification(agentIdOrCode) {
  const trimmed = agentIdOrCode.trim();
  if (!trimmed) return null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
  const [row] = await db.select().from(zktecoAgents).where(isUuid ? eq2(zktecoAgents.id, trimmed) : eq2(zktecoAgents.agentCode, trimmed.toUpperCase())).limit(1);
  if (!row) return null;
  const primaryRes = await decryptSecretEnvelopeWithLegacyFallbackAsync(
    row.secretEncrypted,
    `zkteco-agent:${row.agentCode}`,
    {
      primaryDomain: "zkteco_agent",
      legacyDomains: ["session_binding"]
    }
  );
  const primarySecret = primaryRes.plaintext;
  const previousSecret = row.previousSecretEncrypted ? await decryptSecretEnvelopeWithLegacyFallbackAsync(
    row.previousSecretEncrypted,
    `zkteco-agent:${row.agentCode}`,
    {
      primaryDomain: "zkteco_agent",
      legacyDomains: ["session_binding"]
    }
  ).then((r) => r.plaintext).catch(() => null) : null;
  return {
    id: row.id,
    organizationId: row.organizationId,
    officeId: row.officeId,
    agentCode: row.agentCode,
    authorizedDeviceIds: row.authorizedDeviceIdsJson ?? [],
    credentialKeyId: row.credentialKeyId,
    primarySecret,
    previousCredentialKeyId: row.previousCredentialKeyId,
    previousSecret,
    previousSecretExpiresAt: row.previousSecretExpiresAt,
    status: row.status,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt
  };
}
async function consumeZktecoAgentNonce(params) {
  const now = /* @__PURE__ */ new Date();
  const expiresAt = new Date(now.getTime() + (params.ttlSeconds ?? 900) * 1e3);
  try {
    await db.insert(zktecoAgentNonces).values({
      organizationId: params.organizationId,
      agentId: params.agentId,
      nonce: params.nonce,
      requestTimestampSec: params.requestTimestampSec,
      bodySha256: params.bodySha256,
      expiresAt
    });
    await db.update(zktecoAgents).set({ lastHeartbeatAt: now, lastSyncAt: now, updatedAt: now }).where(eq2(zktecoAgents.id, params.agentId));
    return { accepted: true, code: "NONCE_ACCEPTED" };
  } catch (err) {
    const pgCode = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
    const causeCode = typeof err === "object" && err !== null && "cause" in err && typeof err.cause === "object" ? String(err.cause?.code ?? "") : "";
    if (pgCode === "23505" || causeCode === "23505") {
      return { accepted: false, code: "AGENT_REPLAY_DETECTED" };
    }
    throw err;
  }
}
async function listDeviceMappings(actor) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  return db.select().from(attendanceDeviceMappings).where(eq2(attendanceDeviceMappings.organizationId, org.id));
}
async function upsertDeviceMapping(actor, data) {
  const [device] = await db.select().from(attendanceDevices).where(eq2(attendanceDevices.id, data.deviceId)).limit(1);
  if (!device) throw Object.assign(new Error("Attendance device not found"), { code: "NOT_FOUND" });
  const [existing] = await db.select().from(attendanceDeviceMappings).where(and2(eq2(attendanceDeviceMappings.deviceId, data.deviceId), eq2(attendanceDeviceMappings.deviceUserPin, data.deviceUserPin))).limit(1);
  if (existing) {
    const [updated] = await db.update(attendanceDeviceMappings).set({
      employeeId: data.employeeId,
      cardNumber: data.cardNumber,
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql2`${attendanceDeviceMappings.version} + 1`
    }).where(eq2(attendanceDeviceMappings.id, existing.id)).returning();
    return updated;
  }
  const [created] = await db.insert(attendanceDeviceMappings).values({
    organizationId: device.organizationId,
    officeId: device.officeId,
    deviceId: device.id,
    employeeId: data.employeeId,
    deviceUserPin: data.deviceUserPin,
    cardNumber: data.cardNumber,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listImportBatches(actor) {
  if (actor) {
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) {
      throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
    }
  }
  const org = await getPrimaryOrganization();
  return db.select().from(attendanceImportBatches).where(eq2(attendanceImportBatches.organizationId, org.id)).orderBy(desc2(attendanceImportBatches.createdAt)).limit(50);
}
async function listShifts() {
  const org = await getPrimaryOrganization();
  return db.select().from(shiftDefinitions).where(eq2(shiftDefinitions.organizationId, org.id)).orderBy(shiftDefinitions.code);
}
async function createShift(actor, data) {
  const [created] = await db.insert(shiftDefinitions).values({
    organizationId: actor.organizationId,
    officeId: data.officeId ?? null,
    departmentId: data.departmentId ?? null,
    code: data.code.toUpperCase(),
    nameLo: data.nameLo,
    nameEn: data.nameEn,
    startTime: data.startTime,
    endTime: data.endTime,
    isOvernight: data.isOvernight,
    breakMinutes: data.breakMinutes,
    graceLateMinutes: data.graceLateMinutes,
    graceEarlyLeaveMinutes: data.graceEarlyLeaveMinutes,
    standardWorkMinutes: data.standardWorkMinutes,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listShiftAssignments(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(shiftAssignments).where(eq2(shiftAssignments.organizationId, org.id));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function createShiftAssignment(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const [created] = await db.insert(shiftAssignments).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    employeeId: emp.id,
    shiftId: data.shiftId,
    effectiveFrom: data.effectiveFrom,
    effectiveTo: data.effectiveTo ?? null,
    workDaysMask: data.workDaysMask || "MON,TUE,WED,THU,FRI",
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listHolidays() {
  const org = await getPrimaryOrganization();
  return db.select().from(holidayCalendars).where(eq2(holidayCalendars.organizationId, org.id)).orderBy(holidayCalendars.holidayDate);
}
async function createHoliday(actor, data) {
  const year = Number(data.holidayDate.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
  const [created] = await db.insert(holidayCalendars).values({
    organizationId: actor.organizationId,
    officeId: data.officeId ?? null,
    holidayDate: data.holidayDate,
    year,
    nameLo: data.nameLo,
    nameEn: data.nameEn,
    isPaidHoliday: data.isPaidHoliday,
    isNational: data.isNational,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
var DEFAULT_DAY_SHIFT = {
  startTime: "08:00",
  endTime: "17:00",
  isOvernight: false,
  breakMinutes: 60,
  graceLateMinutes: 15,
  graceEarlyLeaveMinutes: 10,
  standardWorkMinutes: 480
};
async function recalculateDailyRecordForEmployeeDate(organizationId, employeeId, workDate, actorUserId, sourceSummary) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, employeeId)).limit(1);
  if (!emp) return null;
  const assignments = await db.select().from(shiftAssignments).where(and2(eq2(shiftAssignments.employeeId, employeeId), eq2(shiftAssignments.status, "ACTIVE")));
  const activeAssign = assignments.find((a) => a.effectiveFrom <= workDate && (!a.effectiveTo || a.effectiveTo >= workDate));
  let shiftRule = DEFAULT_DAY_SHIFT;
  let shiftId = null;
  if (activeAssign) {
    const [sd] = await db.select().from(shiftDefinitions).where(eq2(shiftDefinitions.id, activeAssign.shiftId)).limit(1);
    if (sd) {
      shiftId = sd.id;
      shiftRule = {
        startTime: sd.startTime,
        endTime: sd.endTime,
        isOvernight: sd.isOvernight,
        breakMinutes: sd.breakMinutes,
        graceLateMinutes: sd.graceLateMinutes,
        graceEarlyLeaveMinutes: sd.graceEarlyLeaveMinutes,
        standardWorkMinutes: sd.standardWorkMinutes
      };
    }
  }
  const dayStart = /* @__PURE__ */ new Date(`${workDate}T00:00:00+07:00`);
  const windowFrom = new Date(dayStart.getTime() - 12 * 36e5);
  const windowTo = new Date(dayStart.getTime() + 48 * 36e5);
  const rawPunches = await db.select().from(attendanceRawEvents).where(
    and2(
      eq2(attendanceRawEvents.employeeId, employeeId),
      gte(attendanceRawEvents.punchTimestamp, windowFrom),
      lte(attendanceRawEvents.punchTimestamp, windowTo)
    )
  );
  const [holidays, approvedLeaves] = await Promise.all([
    db.select().from(holidayCalendars).where(and2(eq2(holidayCalendars.organizationId, organizationId), eq2(holidayCalendars.holidayDate, workDate))),
    db.select().from(leaveRequests).where(
      and2(
        eq2(leaveRequests.employeeId, employeeId),
        eq2(leaveRequests.status, "APPROVED"),
        lte(leaveRequests.startDate, workDate),
        gte(leaveRequests.endDate, workDate)
      )
    )
  ]);
  const applicableHolidays = holidays.filter((h) => !h.officeId || h.officeId === emp.officeId);
  const computed = computeDailyAttendance({
    workDate,
    shift: shiftRule,
    punchTimestampsIso: rawPunches.map((p) => p.punchTimestamp.toISOString()),
    isHoliday: applicableHolidays.length > 0,
    isOnApprovedLeave: approvedLeaves.length > 0
  });
  const [existing] = await db.select().from(attendanceDailyRecords).where(and2(eq2(attendanceDailyRecords.employeeId, employeeId), eq2(attendanceDailyRecords.workDate, workDate))).limit(1);
  if (existing) {
    const [updated] = await db.update(attendanceDailyRecords).set({
      shiftId,
      firstCheckInAt: computed.firstCheckInAt ? new Date(computed.firstCheckInAt) : null,
      lastCheckOutAt: computed.lastCheckOutAt ? new Date(computed.lastCheckOutAt) : null,
      workedMinutes: computed.workedMinutes,
      lateMinutes: computed.lateMinutes,
      earlyLeaveMinutes: computed.earlyLeaveMinutes,
      overtimeMinutes: computed.overtimeMinutes,
      attendanceState: computed.attendanceState,
      sourceSummary,
      updatedBy: actorUserId,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql2`${attendanceDailyRecords.version} + 1`
    }).where(eq2(attendanceDailyRecords.id, existing.id)).returning();
    return updated;
  }
  const [created] = await db.insert(attendanceDailyRecords).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    employeeId: emp.id,
    shiftId,
    workDate,
    firstCheckInAt: computed.firstCheckInAt ? new Date(computed.firstCheckInAt) : null,
    lastCheckOutAt: computed.lastCheckOutAt ? new Date(computed.lastCheckOutAt) : null,
    workedMinutes: computed.workedMinutes,
    lateMinutes: computed.lateMinutes,
    earlyLeaveMinutes: computed.earlyLeaveMinutes,
    overtimeMinutes: computed.overtimeMinutes,
    attendanceState: computed.attendanceState,
    sourceSummary,
    isAdjusted: false,
    createdBy: actorUserId,
    updatedBy: actorUserId,
    status: "RECORDED"
  }).returning();
  return created;
}
async function ingestAttendanceBatch(params) {
  const device = params.deviceId ? (await db.select().from(attendanceDevices).where(eq2(attendanceDevices.id, params.deviceId)).limit(1))[0] : null;
  const defaultCode = device?.deviceCode || "ZK-BATCH";
  const rawInputs = params.events && params.events.length > 0 ? params.events : params.csvText ? parseZktecoBatchText(params.csvText, defaultCode) : [];
  const existingUidsRows = await db.select({ sourceEventUid: attendanceRawEvents.sourceEventUid }).from(attendanceRawEvents).where(eq2(attendanceRawEvents.organizationId, params.organizationId));
  const existingSet = new Set(existingUidsRows.map((r) => r.sourceEventUid));
  const { uniqueEvents, duplicateCount, invalidRows } = normalizeAndDeduplicatePunches(rawInputs, existingSet);
  const [mappings, allEmps] = await Promise.all([
    db.select().from(attendanceDeviceMappings).where(eq2(attendanceDeviceMappings.organizationId, params.organizationId)),
    db.select().from(employees).where(eq2(employees.organizationId, params.organizationId))
  ]);
  const pinToEmp = /* @__PURE__ */ new Map();
  for (const m of mappings) {
    const emp = allEmps.find((e) => e.id === m.employeeId);
    if (emp) pinToEmp.set(m.deviceUserPin.trim(), emp);
  }
  for (const emp of allEmps) {
    if (!pinToEmp.has(emp.employeeCode)) pinToEmp.set(emp.employeeCode, emp);
  }
  const batchCode = shortCode("ATTB");
  const [batch] = await db.insert(attendanceImportBatches).values({
    organizationId: params.organizationId,
    officeId: params.officeId,
    deviceId: device?.id ?? null,
    batchCode,
    sourceType: params.sourceType,
    totalRows: rawInputs.length,
    importedRows: 0,
    duplicateRows: duplicateCount,
    unmappedRows: 0,
    errorRows: invalidRows.length,
    createdBy: params.actor.id,
    updatedBy: params.actor.id,
    status: "PROCESSING"
  }).returning();
  let importedRows = 0;
  let unmappedRows = 0;
  const touchedPairs = /* @__PURE__ */ new Set();
  for (const ev of uniqueEvents) {
    const emp = pinToEmp.get(ev.deviceUserPin);
    if (!emp) unmappedRows += 1;
    await db.insert(attendanceRawEvents).values({
      organizationId: params.organizationId,
      officeId: emp?.officeId ?? params.officeId,
      departmentId: emp?.departmentId ?? null,
      deviceId: device?.id ?? null,
      batchId: batch.id,
      employeeId: emp?.id ?? null,
      deviceUserPin: ev.deviceUserPin,
      sourceEventUid: ev.sourceEventUid,
      punchTimestamp: new Date(ev.punchTimestampIso),
      punchType: ev.punchType,
      verifyMethod: ev.verifyMethod,
      rawPayloadJson: { deviceCode: ev.deviceCode, vientianeDate: ev.vientianeDate, vientianeTime: ev.vientianeTime },
      createdBy: params.actor.id,
      updatedBy: params.actor.id,
      status: "RECORDED"
    });
    importedRows += 1;
    if (emp) {
      touchedPairs.add(`${emp.id}::${ev.vientianeDate}`);
    }
  }
  for (const pair of touchedPairs) {
    const [employeeId, workDate] = pair.split("::");
    await recalculateDailyRecordForEmployeeDate(
      params.organizationId,
      employeeId,
      workDate,
      params.actor.id,
      params.sourceType
    );
  }
  if (device && params.sourceType === "ZKTECO_AGENT") {
    await db.update(attendanceDevices).set({
      connectivityStatus: "CONNECTED",
      lastSyncAt: /* @__PURE__ */ new Date(),
      lastHeartbeatAt: /* @__PURE__ */ new Date(),
      lastError: "",
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq2(attendanceDevices.id, device.id));
  }
  const [finalBatch] = await db.update(attendanceImportBatches).set({
    importedRows,
    unmappedRows,
    summaryJson: { invalidRows: invalidRows.slice(0, 20), recalculatedDays: touchedPairs.size },
    status: "COMPLETED",
    updatedAt: /* @__PURE__ */ new Date()
  }).where(eq2(attendanceImportBatches.id, batch.id)).returning();
  await writeAuditLog({
    organizationId: params.organizationId,
    officeId: params.officeId,
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleCode,
    module: "HRM_ATTENDANCE",
    action: "ATTENDANCE_BATCH_INGEST",
    entityType: "attendance_import_batches",
    entityId: finalBatch.id,
    summaryLo: `\u0E99\u0EB3\u0EC0\u0E82\u0EBB\u0EC9\u0EB2\u0E82\u0ECD\u0EC9\u0EA1\u0EB9\u0E99\u0EA5\u0EBB\u0E87\u0EC0\u0EA7\u0EA5\u0EB2 ${batchCode}: ${importedRows} \u0EA5\u0EB2\u0E8D\u0E81\u0EB2\u0E99 (\u0E8A\u0EC9\u0EB3 ${duplicateCount}, \u0E9A\u0ECD\u0EC8\u0E9E\u0EBB\u0E9A\u0EA5\u0EB0\u0EAB\u0EB1\u0E94 ${unmappedRows})`,
    summaryEn: `Ingested attendance batch ${batchCode} (${params.sourceType}): ${importedRows} imported, ${duplicateCount} duplicates, ${unmappedRows} unmapped`
  });
  return finalBatch;
}
async function listDailyAttendance(actor, filters) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(attendanceDailyRecords).where(eq2(attendanceDailyRecords.organizationId, org.id)).orderBy(desc2(attendanceDailyRecords.workDate)).limit(500);
  return rows.filter((r) => {
    if (!canReadHrmOperationalRecord(actor, r).allowed) return false;
    if (filters?.dateFrom && r.workDate < filters.dateFrom) return false;
    if (filters?.dateTo && r.workDate > filters.dateTo) return false;
    if (filters?.officeId && r.officeId !== filters.officeId) return false;
    if (filters?.departmentId && r.departmentId !== filters.departmentId) return false;
    if (filters?.employeeId && r.employeeId !== filters.employeeId) return false;
    return true;
  });
}
async function adjustDailyAttendance(actor, dailyRecordId, data) {
  const validation = validateAttendanceAdjustmentInput(data);
  if (!validation.valid) {
    throw Object.assign(new Error(validation.error || "Invalid attendance adjustment"), { code: "VALIDATION_ERROR" });
  }
  const [existing] = await db.select().from(attendanceDailyRecords).where(eq2(attendanceDailyRecords.id, dailyRecordId)).limit(1);
  if (!existing) throw Object.assign(new Error("Daily attendance record not found"), { code: "NOT_FOUND" });
  const adjustAuthz = canAdjustAttendanceRecord(actor, existing);
  if (!adjustAuthz.allowed) {
    throw Object.assign(new Error(adjustAuthz.reason), { code: adjustAuthz.code, statusCode: 403 });
  }
  await assertDateNotInLockedPayrollPeriod(existing.organizationId, existing.workDate);
  const [adj] = await db.insert(attendanceAdjustments).values({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    departmentId: existing.departmentId,
    dailyRecordId: existing.id,
    employeeId: existing.employeeId,
    adjustedCheckInAt: data.adjustedCheckInAt ? new Date(data.adjustedCheckInAt) : existing.firstCheckInAt,
    adjustedCheckOutAt: data.adjustedCheckOutAt ? new Date(data.adjustedCheckOutAt) : existing.lastCheckOutAt,
    adjustedState: data.adjustedState,
    reason: data.reason,
    approvedByUserId: actor.id,
    approvedAt: /* @__PURE__ */ new Date(),
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "APPLIED"
  }).returning();
  let workedMinutes = existing.workedMinutes;
  const inDate = adj.adjustedCheckInAt;
  const outDate = adj.adjustedCheckOutAt;
  if (inDate && outDate && outDate.getTime() > inDate.getTime()) {
    const gross = Math.round((outDate.getTime() - inDate.getTime()) / 6e4);
    workedMinutes = gross > 180 ? gross - 60 : gross;
  }
  const [updated] = await db.update(attendanceDailyRecords).set({
    firstCheckInAt: inDate,
    lastCheckOutAt: outDate,
    workedMinutes,
    attendanceState: data.adjustedState,
    isAdjusted: true,
    updatedBy: actor.id,
    updatedAt: /* @__PURE__ */ new Date(),
    version: sql2`${attendanceDailyRecords.version} + 1`
  }).where(eq2(attendanceDailyRecords.id, existing.id)).returning();
  await writeAuditLog({
    organizationId: existing.organizationId,
    officeId: existing.officeId,
    departmentId: existing.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_ATTENDANCE",
    action: "ATTENDANCE_ADJUSTMENT",
    entityType: "attendance_adjustments",
    entityId: adj.id,
    summaryLo: `\u0E9B\u0EB1\u0E9A\u0E9B\u0EB8\u0E87\u0E9A\u0EB1\u0E99\u0E97\u0EB6\u0E81\u0EC0\u0EA7\u0EA5\u0EB2\u0EA7\u0EB1\u0E99\u0E97\u0EB5 ${existing.workDate} \u2192 ${data.adjustedState} (${data.reason})`,
    summaryEn: `Adjusted daily attendance ${existing.workDate} -> ${data.adjustedState} (Reason: ${data.reason})`
  });
  return { record: updated, adjustment: adj };
}
async function listLeaveTypes() {
  const org = await getPrimaryOrganization();
  return db.select().from(leaveTypes).where(eq2(leaveTypes.organizationId, org.id)).orderBy(leaveTypes.code);
}
async function createLeaveType(actor, data) {
  const [created] = await db.insert(leaveTypes).values({
    organizationId: actor.organizationId,
    code: data.code.toUpperCase(),
    nameLo: data.nameLo,
    nameEn: data.nameEn,
    isPaid: data.isPaid,
    requiresAttachment: data.requiresAttachment,
    allowHalfDay: data.allowHalfDay,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listLeavePolicies() {
  const org = await getPrimaryOrganization();
  return db.select().from(leavePolicies).where(eq2(leavePolicies.organizationId, org.id)).orderBy(desc2(leavePolicies.effectiveFrom));
}
async function createLeavePolicy(actor, data) {
  const [created] = await db.insert(leavePolicies).values({
    organizationId: actor.organizationId,
    officeId: data.officeId ?? null,
    departmentId: data.departmentId ?? null,
    leaveTypeId: data.leaveTypeId,
    policyNameLo: data.policyNameLo,
    policyNameEn: data.policyNameEn,
    effectiveFrom: data.effectiveFrom,
    effectiveTo: data.effectiveTo ?? null,
    annualEntitlementDays: data.annualEntitlementDays.toFixed(2),
    accrualMethod: data.accrualMethod,
    maxCarryForwardDays: data.maxCarryForwardDays.toFixed(2),
    minNoticeDays: data.minNoticeDays,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listLeaveBalances(actor, leaveYear) {
  const org = await getPrimaryOrganization();
  const yr = leaveYear ?? (/* @__PURE__ */ new Date()).getFullYear();
  const rows = await db.select().from(leaveBalances).where(and2(eq2(leaveBalances.organizationId, org.id), eq2(leaveBalances.leaveYear, yr)));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function recalculateEmployeeLeaveBalance(employeeId, leaveTypeId, leaveYear, actorUserId) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, employeeId)).limit(1);
  if (!emp) return null;
  const [allPols, txs, pendingReqs] = await Promise.all([
    db.select().from(leavePolicies).where(and2(eq2(leavePolicies.organizationId, emp.organizationId), eq2(leavePolicies.leaveTypeId, leaveTypeId))),
    db.select().from(leaveTransactions).where(
      and2(
        eq2(leaveTransactions.employeeId, employeeId),
        eq2(leaveTransactions.leaveTypeId, leaveTypeId),
        eq2(leaveTransactions.leaveYear, leaveYear)
      )
    ),
    db.select().from(leaveRequests).where(
      and2(
        eq2(leaveRequests.employeeId, employeeId),
        eq2(leaveRequests.leaveTypeId, leaveTypeId),
        eq2(leaveRequests.status, "SUBMITTED")
      )
    )
  ]);
  const asOf = `${leaveYear}-06-30`;
  const effective = resolveEffectiveLeavePolicy(
    allPols.map((p) => ({
      id: p.id,
      leaveTypeId: p.leaveTypeId,
      effectiveFrom: p.effectiveFrom,
      effectiveTo: p.effectiveTo,
      annualEntitlementDays: Number(p.annualEntitlementDays),
      accrualMethod: p.accrualMethod,
      maxCarryForwardDays: Number(p.maxCarryForwardDays),
      minNoticeDays: p.minNoticeDays
    })),
    leaveTypeId,
    asOf
  );
  const policyConfig = effective ?? {
    id: "fallback-zero",
    leaveTypeId,
    effectiveFrom: `${leaveYear}-01-01`,
    effectiveTo: null,
    annualEntitlementDays: 0,
    accrualMethod: "ANNUAL_UPFRONT",
    maxCarryForwardDays: 0,
    minNoticeDays: 0
  };
  const pendingDays = pendingReqs.filter((r) => Number(r.startDate.slice(0, 4)) === leaveYear).reduce((acc, r) => acc + Number(r.totalDays), 0);
  const calc = computeLeaveBalanceFromLedger({
    policy: policyConfig,
    carriedForwardDays: 0,
    transactions: txs.map((t) => ({
      txType: t.txType,
      deltaDays: Number(t.deltaDays)
    })),
    pendingRequestDays: pendingDays
  });
  const [existing] = await db.select().from(leaveBalances).where(
    and2(
      eq2(leaveBalances.employeeId, employeeId),
      eq2(leaveBalances.leaveTypeId, leaveTypeId),
      eq2(leaveBalances.leaveYear, leaveYear)
    )
  ).limit(1);
  if (existing) {
    const [updated] = await db.update(leaveBalances).set({
      entitledDays: calc.entitledDays.toFixed(2),
      carriedForwardDays: calc.carriedForwardDays.toFixed(2),
      usedDays: calc.usedDays.toFixed(2),
      pendingDays: calc.pendingDays.toFixed(2),
      remainingDays: calc.remainingDays.toFixed(2),
      updatedBy: actorUserId,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql2`${leaveBalances.version} + 1`
    }).where(eq2(leaveBalances.id, existing.id)).returning();
    return updated;
  }
  const [created] = await db.insert(leaveBalances).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    employeeId: emp.id,
    leaveTypeId,
    leaveYear,
    entitledDays: calc.entitledDays.toFixed(2),
    carriedForwardDays: calc.carriedForwardDays.toFixed(2),
    usedDays: calc.usedDays.toFixed(2),
    pendingDays: calc.pendingDays.toFixed(2),
    remainingDays: calc.remainingDays.toFixed(2),
    createdBy: actorUserId,
    updatedBy: actorUserId,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listLeaveRequests(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(leaveRequests).where(eq2(leaveRequests.organizationId, org.id)).orderBy(desc2(leaveRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function getLeaveRequestById(id) {
  const [row] = await db.select().from(leaveRequests).where(eq2(leaveRequests.id, id)).limit(1);
  return row ?? null;
}
async function createLeaveRequest(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  await assertDateNotInLockedPayrollPeriod(emp.organizationId, data.startDate);
  await assertDateNotInLockedPayrollPeriod(emp.organizationId, data.endDate);
  const [lt] = await db.select().from(leaveTypes).where(eq2(leaveTypes.id, data.leaveTypeId)).limit(1);
  if (!lt) throw Object.assign(new Error("Leave type not found"), { code: "NOT_FOUND" });
  const leaveYear = Number(data.startDate.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
  const [existingReqs, holidays, balance] = await Promise.all([
    db.select().from(leaveRequests).where(eq2(leaveRequests.employeeId, emp.id)),
    db.select().from(holidayCalendars).where(eq2(holidayCalendars.organizationId, emp.organizationId)),
    recalculateEmployeeLeaveBalance(emp.id, lt.id, leaveYear, actor.id)
  ]);
  const officeApplicableHolidays = holidays.filter((h) => !h.officeId || h.officeId === emp.officeId);
  const check = validateLeaveSubmission({
    startDate: data.startDate,
    endDate: data.endDate,
    isHalfDay: data.isHalfDay,
    isPaidLeaveType: lt.isPaid,
    availableRemainingDays: Number(balance?.remainingDays ?? 0),
    existingRequests: existingReqs.map((r) => ({ id: r.id, startDate: r.startDate, endDate: r.endDate, status: r.status })),
    holidayDates: new Set(officeApplicableHolidays.map((h) => h.holidayDate))
  });
  if (!check.valid) {
    throw Object.assign(new Error(check.error || "Leave validation failed"), { code: check.code });
  }
  const requestCode = shortCode("LVR");
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: "HRM_LEAVE",
    titleLo: `\u0E84\u0EB3\u0E82\u0ECD\u0EA5\u0EB2\u0E9E\u0EB1\u0E81 ${requestCode} \u2014 ${emp.fullNameLo}`,
    titleEn: `Leave Request ${requestCode} \u2014 ${emp.fullNameEn}`,
    metadataJson: { sourceModule: "HRM_LEAVE", employeeId: emp.id, leaveTypeId: lt.id, startDate: data.startDate, endDate: data.endDate, totalDays: check.totalDays }
  });
  const [created] = await db.insert(leaveRequests).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    requestCode,
    employeeId: emp.id,
    requesterUserId: actor.id,
    leaveTypeId: lt.id,
    workflowRequestId,
    startDate: data.startDate,
    endDate: data.endDate,
    totalDays: check.totalDays.toFixed(2),
    isHalfDay: data.isHalfDay,
    reason: data.reason,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "SUBMITTED"
  }).returning();
  await recalculateEmployeeLeaveBalance(emp.id, lt.id, leaveYear, actor.id);
  await Promise.all([
    writeAuditLog({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "HRM_LEAVE",
      action: "LEAVE_SUBMIT",
      entityType: "leave_requests",
      entityId: created.id,
      summaryLo: `\u0E8D\u0EB7\u0EC8\u0E99\u0E84\u0EB3\u0E82\u0ECD\u0EA5\u0EB2\u0E9E\u0EB1\u0E81 ${created.requestCode} (${created.startDate} \u2192 ${created.endDate}, ${created.totalDays} \u0EA1\u0EB7\u0EC9)`,
      summaryEn: `Submitted leave request ${created.requestCode} (${created.startDate} to ${created.endDate}, ${created.totalDays} days)`
    }),
    notifyScopedUsers({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      category: "WORKFLOW",
      severity: "INFO",
      titleLo: `\u0E84\u0EB3\u0E82\u0ECD\u0EA5\u0EB2\u0E9E\u0EB1\u0E81\u0EC3\u0EDD\u0EC8 ${created.requestCode}`,
      titleEn: `New Leave Request ${created.requestCode}`,
      messageLo: `${emp.fullNameLo} \u0E82\u0ECD\u0EA5\u0EB2\u0E9E\u0EB1\u0E81 ${created.totalDays} \u0EA1\u0EB7\u0EC9 (${created.startDate} - ${created.endDate})`,
      messageEn: `${emp.fullNameEn} requested ${created.totalDays} day(s) leave (${created.startDate} - ${created.endDate})`,
      targetRoute: "hrm-leave",
      entityType: "leave_requests",
      entityId: created.id,
      actorUserId: actor.id
    })
  ]);
  return created;
}
async function decideLeaveRequest(actor, id, decision, reason, expectedVersion) {
  const [existing] = await db.select().from(leaveRequests).where(eq2(leaveRequests.id, id)).limit(1);
  if (!existing) throw Object.assign(new Error("Leave request not found"), { code: "NOT_FOUND" });
  if (existing.status !== "SUBMITTED") {
    throw Object.assign(new Error(`Leave request is already ${existing.status}`), { code: "INVALID_STATE" });
  }
  await assertDateNotInLockedPayrollPeriod(existing.organizationId, existing.startDate);
  const versionToCheck = expectedVersion ?? existing.version;
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(leaveRequests).set({
      status: decision,
      decisionByUserId: actor.id,
      decisionReason: reason,
      decidedAt: /* @__PURE__ */ new Date(),
      updatedBy: actor.id,
      updatedAt: /* @__PURE__ */ new Date(),
      version: sql2`${leaveRequests.version} + 1`
    }).where(and2(eq2(leaveRequests.id, id), eq2(leaveRequests.version, versionToCheck), eq2(leaveRequests.status, "SUBMITTED"))).returning();
    if (!row) {
      throw Object.assign(new Error("Concurrent modification detected. Reload and retry."), { code: "WORKFLOW_VERSION_CONFLICT" });
    }
    if (decision === "APPROVED") {
      const leaveYear2 = Number(row.startDate.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
      await tx.insert(leaveTransactions).values({
        organizationId: row.organizationId,
        officeId: row.officeId,
        departmentId: row.departmentId,
        employeeId: row.employeeId,
        leaveTypeId: row.leaveTypeId,
        leaveRequestId: row.id,
        leaveYear: leaveYear2,
        txType: "DEDUCTION",
        deltaDays: (-Math.abs(Number(row.totalDays))).toFixed(2),
        reason: `Approved leave ${row.requestCode}`,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "POSTED"
      });
    }
    return row;
  });
  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, decision, actor.id);
  const leaveYear = Number(updated.startDate.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
  await recalculateEmployeeLeaveBalance(updated.employeeId, updated.leaveTypeId, leaveYear, actor.id);
  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_LEAVE",
    action: `LEAVE_${decision}`,
    entityType: "leave_requests",
    entityId: updated.id,
    summaryLo: `${decision} \u0E84\u0EB3\u0E82\u0ECD\u0EA5\u0EB2\u0E9E\u0EB1\u0E81 ${updated.requestCode} (${reason})`,
    summaryEn: `${decision} leave request ${updated.requestCode}: ${reason}`
  });
  if (updated.requesterUserId) {
    await createNotification({
      organizationId: updated.organizationId,
      officeId: updated.officeId,
      departmentId: updated.departmentId,
      recipientUserId: updated.requesterUserId,
      category: "WORKFLOW",
      severity: decision === "REJECTED" ? "WARNING" : "INFO",
      titleLo: `\u0E84\u0EB3\u0E82\u0ECD\u0EA5\u0EB2\u0E9E\u0EB1\u0E81 ${updated.requestCode} \u2192 ${decision}`,
      titleEn: `Leave Request ${updated.requestCode} \u2192 ${decision}`,
      messageLo: reason || `\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0\u0E96\u0EB7\u0E81\u0EAD\u0EB1\u0E9A\u0EC0\u0E94\u0E94\u0EC0\u0E9B\u0EB1\u0E99 ${decision}`,
      messageEn: reason || `Status updated to ${decision}`,
      targetRoute: "hrm-leave",
      entityType: "leave_requests",
      entityId: updated.id,
      actorUserId: actor.id
    }).catch(() => void 0);
  }
  return updated;
}
async function listOvertimeRequests(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(overtimeRequests).where(eq2(overtimeRequests.organizationId, org.id)).orderBy(desc2(overtimeRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function getOvertimeRequestById(id) {
  const [row] = await db.select().from(overtimeRequests).where(eq2(overtimeRequests.id, id)).limit(1);
  return row ?? null;
}
async function createOvertimeRequest(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  await assertDateNotInLockedPayrollPeriod(emp.organizationId, data.workDate);
  const requestCode = shortCode("OTR");
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: "HRM_OVERTIME",
    titleLo: `\u0E84\u0EB3\u0E82\u0ECD OT ${requestCode} \u2014 ${emp.fullNameLo}`,
    titleEn: `Overtime Request ${requestCode} \u2014 ${emp.fullNameEn}`,
    metadataJson: { sourceModule: "HRM_OVERTIME", employeeId: emp.id, workDate: data.workDate, requestedHours: data.requestedHours, rateMultiplier: data.rateMultiplier }
  });
  const [created] = await db.insert(overtimeRequests).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    requestCode,
    employeeId: emp.id,
    requesterUserId: actor.id,
    workflowRequestId,
    workDate: data.workDate,
    startTime: data.startTime,
    endTime: data.endTime,
    requestedHours: data.requestedHours.toFixed(2),
    rateCategory: data.rateCategory,
    rateMultiplier: data.rateMultiplier.toFixed(2),
    reason: data.reason,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "SUBMITTED"
  }).returning();
  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_OVERTIME",
    action: "OT_SUBMIT",
    entityType: "overtime_requests",
    entityId: created.id,
    summaryLo: `\u0E8D\u0EB7\u0EC8\u0E99\u0E84\u0EB3\u0E82\u0ECD\u0EC0\u0EAE\u0EB1\u0E94\u0EA7\u0EBD\u0E81\u0EA5\u0EC8\u0EA7\u0E87\u0EC0\u0EA7\u0EA5\u0EB2 ${created.requestCode} (${created.requestedHours} \u0E8A\u0EBB\u0EC8\u0EA7\u0EC2\u0EA1\u0E87)`,
    summaryEn: `Submitted overtime request ${created.requestCode} (${created.requestedHours} hrs @ ${created.rateMultiplier}x)`
  });
  return created;
}
async function decideAndReconcileOvertime(actor, id, decision, reason, allowAttendanceCapOverride = false) {
  const [existing] = await db.select().from(overtimeRequests).where(eq2(overtimeRequests.id, id)).limit(1);
  if (!existing) throw Object.assign(new Error("Overtime request not found"), { code: "NOT_FOUND" });
  if (existing.status !== "SUBMITTED") {
    throw Object.assign(new Error(`Overtime request is already ${existing.status}`), { code: "INVALID_STATE" });
  }
  await assertDateNotInLockedPayrollPeriod(existing.organizationId, existing.workDate);
  let verifiedRecord = null;
  let finalStatus = decision;
  if (decision === "APPROVED") {
    const [daily] = await db.select().from(attendanceDailyRecords).where(and2(eq2(attendanceDailyRecords.employeeId, existing.employeeId), eq2(attendanceDailyRecords.workDate, existing.workDate))).limit(1);
    const recon = reconcileOvertimeWithAttendance({
      approvedHours: Number(existing.requestedHours),
      actualAttendanceOtMinutes: daily?.overtimeMinutes ?? 0,
      allowAttendanceCapOverride
    });
    finalStatus = "VERIFIED";
    const [rec] = await db.insert(overtimeRecords).values({
      organizationId: existing.organizationId,
      officeId: existing.officeId,
      departmentId: existing.departmentId,
      overtimeRequestId: existing.id,
      employeeId: existing.employeeId,
      dailyRecordId: daily?.id ?? null,
      workDate: existing.workDate,
      approvedHours: existing.requestedHours,
      actualAttendanceOtHours: recon.actualAttendanceOtHours.toFixed(2),
      verifiedHours: recon.verifiedHours.toFixed(2),
      rateCategory: existing.rateCategory,
      rateMultiplier: existing.rateMultiplier,
      verifiedByUserId: actor.id,
      verifiedAt: /* @__PURE__ */ new Date(),
      createdBy: actor.id,
      updatedBy: actor.id,
      status: "VERIFIED"
    }).returning();
    verifiedRecord = rec;
  }
  const [updated] = await db.update(overtimeRequests).set({
    status: finalStatus,
    decisionByUserId: actor.id,
    decisionReason: reason,
    decidedAt: /* @__PURE__ */ new Date(),
    updatedBy: actor.id,
    updatedAt: /* @__PURE__ */ new Date(),
    version: sql2`${overtimeRequests.version} + 1`
  }).where(eq2(overtimeRequests.id, id)).returning();
  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, finalStatus, actor.id);
  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_OVERTIME",
    action: `OT_${finalStatus}`,
    entityType: "overtime_requests",
    entityId: updated.id,
    summaryLo: `${finalStatus} \u0E84\u0EB3\u0E82\u0ECD OT ${updated.requestCode}`,
    summaryEn: `${finalStatus} overtime request ${updated.requestCode}`
  });
  return { request: updated, overtimeRecord: verifiedRecord };
}
async function listOvertimeRecords(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(overtimeRecords).where(eq2(overtimeRecords.organizationId, org.id)).orderBy(desc2(overtimeRecords.workDate));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function listSalaryStructures() {
  const org = await getPrimaryOrganization();
  const [structures, comps] = await Promise.all([
    db.select().from(salaryStructures).where(eq2(salaryStructures.organizationId, org.id)).orderBy(desc2(salaryStructures.effectiveFrom)),
    db.select().from(salaryComponents).where(eq2(salaryComponents.organizationId, org.id))
  ]);
  return structures.map((s) => ({
    ...s,
    components: comps.filter((c) => c.salaryStructureId === s.id)
  }));
}
async function createSalaryStructure(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const created = await db.transaction(async (tx) => {
    await tx.update(salaryStructures).set({ isCurrent: false, updatedBy: actor.id, updatedAt: /* @__PURE__ */ new Date() }).where(and2(eq2(salaryStructures.employeeId, emp.id), eq2(salaryStructures.isCurrent, true)));
    const [ss] = await tx.insert(salaryStructures).values({
      organizationId: emp.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      employeeId: emp.id,
      effectiveFrom: data.effectiveFrom,
      baseSalaryLak: formatCentsToDecimal(parseDecimalToCents(data.baseSalaryLak)),
      currency: "LAK",
      payFrequency: "MONTHLY",
      workingDaysPerMonth: data.workingDaysPerMonth || 22,
      workingHoursPerDay: (data.workingHoursPerDay || 8).toFixed(2),
      ssoCapLak: formatCentsToDecimal(parseDecimalToCents(data.ssoCapLak)),
      ssoEmployeeRatePercent: data.ssoEmployeeRatePercent.toFixed(2),
      ssoEmployerRatePercent: data.ssoEmployerRatePercent.toFixed(2),
      isCurrent: true,
      createdBy: actor.id,
      updatedBy: actor.id,
      status: "ACTIVE"
    }).returning();
    const insertedComps = [];
    for (const c of data.components) {
      const [comp] = await tx.insert(salaryComponents).values({
        organizationId: emp.organizationId,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        salaryStructureId: ss.id,
        componentCode: c.componentCode.toUpperCase(),
        nameLo: c.nameLo,
        nameEn: c.nameEn,
        componentType: c.componentType,
        amountLak: formatCentsToDecimal(parseDecimalToCents(c.amountLak)),
        isTaxable: c.isTaxable,
        isSsoEligible: c.isSsoEligible,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "ACTIVE"
      }).returning();
      insertedComps.push(comp);
    }
    return { ...ss, components: insertedComps };
  });
  await writeAuditLog({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_PAYROLL",
    action: "SALARY_STRUCTURE_CREATE",
    entityType: "salary_structures",
    entityId: created.id,
    summaryLo: `\u0E81\u0EB3\u0E99\u0EBB\u0E94\u0EC2\u0E84\u0E87\u0EAA\u0EC9\u0EB2\u0E87\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99\u0EC3\u0EDD\u0EC8\u0EAA\u0EB3\u0EA5\u0EB1\u0E9A ${emp.employeeCode} (\u0EA1\u0EB5\u0E9C\u0EBB\u0E99 ${created.effectiveFrom})`,
    summaryEn: `Configured salary structure for ${emp.employeeCode} effective ${created.effectiveFrom}`
  });
  return created;
}
async function listPayrollPeriods() {
  const org = await getPrimaryOrganization();
  return db.select().from(payrollPeriods).where(eq2(payrollPeriods.organizationId, org.id)).orderBy(desc2(payrollPeriods.periodCode));
}
async function createPayrollPeriod(actor, data) {
  const periodCheck = validatePayrollPeriodDates(data);
  if (!periodCheck.valid) {
    throw Object.assign(new Error(periodCheck.errors.join(" ")), { code: "PAYROLL_POLICY_INVALID" });
  }
  const periodCode = `${data.periodYear}-${String(data.periodMonth).padStart(2, "0")}`;
  const [created] = await db.insert(payrollPeriods).values({
    organizationId: actor.organizationId,
    periodCode,
    periodYear: data.periodYear,
    periodMonth: data.periodMonth,
    startDate: data.startDate,
    endDate: data.endDate,
    cutoffDate: data.cutoffDate,
    payDate: data.payDate,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "OPEN"
  }).returning();
  return created;
}
async function listPayrollRuns() {
  const org = await getPrimaryOrganization();
  return db.select().from(payrollRuns).where(eq2(payrollRuns.organizationId, org.id)).orderBy(desc2(payrollRuns.createdAt));
}
async function createAndCalculatePayrollRun(actor, data) {
  const org = await getPrimaryOrganization();
  const policyCheck = validatePayrollPolicyConfig(org.taxConfigJson);
  if (!policyCheck.valid) {
    throw Object.assign(
      new Error(`Organization payroll/tax policy is invalid: ${policyCheck.errors.join(" ")}`),
      { code: "PAYROLL_POLICY_INVALID" }
    );
  }
  const [period] = await db.select().from(payrollPeriods).where(eq2(payrollPeriods.id, data.payrollPeriodId)).limit(1);
  if (!period) throw Object.assign(new Error("Payroll period not found"), { code: "NOT_FOUND" });
  if (period.status === "LOCKED" || period.status === "CLOSED") {
    throw Object.assign(new Error(`Payroll period ${period.periodCode} is already ${period.status}.`), {
      code: "PAYROLL_PERIOD_LOCKED",
      statusCode: 409
    });
  }
  const periodDatesCheck = validatePayrollPeriodDates(period);
  if (!periodDatesCheck.valid) {
    throw Object.assign(new Error(periodDatesCheck.errors.join(" ")), { code: "PAYROLL_POLICY_INVALID" });
  }
  const idempotencyKey = (data.idempotencyKey?.trim() || `${period.periodCode}-${crypto7.randomUUID()}`).slice(0, 120);
  const [existingRun] = await db.select().from(payrollRuns).where(eq2(payrollRuns.idempotencyKey, idempotencyKey)).limit(1);
  if (existingRun) {
    return { run: existingRun, idempotentHit: true };
  }
  const [activeEmps, activeStructures, allComps, periodAtt, periodOts] = await Promise.all([
    db.select().from(employees).where(and2(eq2(employees.organizationId, org.id), eq2(employees.status, "ACTIVE"))),
    db.select().from(salaryStructures).where(and2(eq2(salaryStructures.organizationId, org.id), eq2(salaryStructures.isCurrent, true))),
    db.select().from(salaryComponents).where(eq2(salaryComponents.organizationId, org.id)),
    db.select().from(attendanceDailyRecords).where(
      and2(
        eq2(attendanceDailyRecords.organizationId, org.id),
        gte(attendanceDailyRecords.workDate, period.startDate),
        lte(attendanceDailyRecords.workDate, period.endDate)
      )
    ),
    db.select().from(overtimeRecords).where(
      and2(
        eq2(overtimeRecords.organizationId, org.id),
        eq2(overtimeRecords.status, "VERIFIED"),
        gte(overtimeRecords.workDate, period.startDate),
        lte(overtimeRecords.workDate, period.endDate)
      )
    )
  ]);
  const runCode = shortCode(`PR-${period.periodCode.replace("-", "")}`);
  const pitBrackets = org.taxConfigJson?.pitBracketsLak ?? [];
  const computedList = [];
  for (const emp of activeEmps) {
    const ss = activeStructures.find((s) => s.employeeId === emp.id);
    if (!ss) continue;
    const comps = allComps.filter((c) => c.salaryStructureId === ss.id);
    const empAtt = periodAtt.filter((a) => a.employeeId === emp.id);
    const absentDays = empAtt.filter((a) => a.attendanceState === "ABSENT").length;
    const workedDays = empAtt.filter((a) => ["PRESENT", "LATE", "EARLY_LEAVE", "BUSINESS_TRIP"].includes(a.attendanceState)).length || ss.workingDaysPerMonth;
    const empOts = periodOts.filter((o) => o.employeeId === emp.id);
    const slip = calculateEmployeePayslip({
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      baseSalaryLak: ss.baseSalaryLak,
      workingDaysPerMonth: ss.workingDaysPerMonth,
      workingHoursPerDay: ss.workingHoursPerDay,
      unpaidAbsenceDays: absentDays,
      workedDays,
      ssoCapLak: ss.ssoCapLak,
      ssoEmployeeRatePercent: ss.ssoEmployeeRatePercent,
      ssoEmployerRatePercent: ss.ssoEmployerRatePercent,
      components: comps.map((c) => ({
        componentCode: c.componentCode,
        nameLo: c.nameLo,
        nameEn: c.nameEn,
        componentType: c.componentType,
        amountLak: c.amountLak,
        isTaxable: c.isTaxable,
        isSsoEligible: c.isSsoEligible
      })),
      verifiedOvertimes: empOts.map((o) => ({
        verifiedHours: o.verifiedHours,
        rateMultiplier: o.rateMultiplier,
        rateCategory: o.rateCategory
      })),
      pitBracketsLak: pitBrackets
    });
    computedList.push({ emp, slip });
  }
  const totals = aggregatePayrollRunTotals(
    runCode,
    period.periodCode,
    computedList.map((c) => c.slip)
  );
  const createdRun = await db.transaction(async (tx) => {
    const existingPeriodRuns = await tx.select({ id: payrollRuns.id, runCode: payrollRuns.runCode, status: payrollRuns.status }).from(payrollRuns).where(
      and2(
        eq2(payrollRuns.organizationId, org.id),
        eq2(payrollRuns.payrollPeriodId, period.id),
        inArray2(payrollRuns.status, ["DRAFT", "CALCULATED", "HR_REVIEWED", "FINANCE_REVIEWED", "APPROVED", "FINALIZED", "PAID"])
      )
    ).limit(1);
    if (existingPeriodRuns.length > 0) {
      throw Object.assign(
        new Error(
          `A payroll run (${existingPeriodRuns[0].runCode}, status=${existingPeriodRuns[0].status}) already exists for period ${period.periodCode}. Use auditable payroll adjustments for finalized runs.`
        ),
        { code: "PAYROLL_DUPLICATE_RUN", statusCode: 409 }
      );
    }
    const [run] = await tx.insert(payrollRuns).values({
      organizationId: org.id,
      payrollPeriodId: period.id,
      runCode,
      idempotencyKey,
      employeeCount: totals.employeeCount,
      totalGrossLak: totals.totalGrossLak,
      totalDeductionsLak: totals.totalDeductionsLak,
      totalTaxLak: totals.totalTaxLak,
      totalSsoEmployeeLak: totals.totalSsoEmployeeLak,
      totalSsoEmployerLak: totals.totalSsoEmployerLak,
      totalNetLak: totals.totalNetLak,
      taxPolicySnapshotJson: {
        version: "v3.1",
        capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
        ...org.taxConfigJson
      },
      createdByUserId: actor.id,
      financeJournalPayloadJson: totals.financeJournalPayload,
      notes: data.notes || "",
      createdBy: actor.id,
      updatedBy: actor.id,
      status: "CALCULATED"
    }).returning();
    for (const { emp, slip } of computedList) {
      const [item] = await tx.insert(payrollItems).values({
        organizationId: org.id,
        officeId: emp.officeId,
        departmentId: emp.departmentId,
        payrollRunId: run.id,
        employeeId: emp.id,
        payslipNo: `${runCode}-${emp.employeeCode}`,
        baseSalaryLak: slip.baseSalaryLak,
        allowancesLak: slip.allowancesLak,
        overtimeLak: slip.overtimeLak,
        bonusLak: slip.bonusLak,
        grossPayLak: slip.grossPayLak,
        absenceDeductionLak: slip.absenceDeductionLak,
        otherDeductionsLak: slip.otherDeductionsLak,
        ssoEmployeeLak: slip.ssoEmployeeLak,
        ssoEmployerLak: slip.ssoEmployerLak,
        taxableIncomeLak: slip.taxableIncomeLak,
        incomeTaxLak: slip.incomeTaxLak,
        totalDeductionsLak: slip.totalDeductionsLak,
        netPayLak: slip.netPayLak,
        workedDays: slip.workedDays,
        unpaidLeaveDays: slip.unpaidLeaveDays,
        verifiedOtHours: slip.verifiedOtHours,
        createdBy: actor.id,
        updatedBy: actor.id,
        status: "CALCULATED"
      }).returning();
      for (const det of slip.details) {
        await tx.insert(payrollItemDetails).values({
          organizationId: org.id,
          officeId: emp.officeId,
          departmentId: emp.departmentId,
          payrollItemId: item.id,
          lineCode: det.lineCode,
          labelLo: det.labelLo,
          labelEn: det.labelEn,
          lineType: det.lineType,
          amountLak: det.amountLak,
          formulaNotes: det.formulaNotes,
          createdBy: actor.id,
          updatedBy: actor.id,
          status: "RECORDED"
        });
      }
    }
    return run;
  });
  await writeAuditLog({
    organizationId: org.id,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_PAYROLL",
    action: "PAYROLL_RUN_CALCULATED",
    entityType: "payroll_runs",
    entityId: createdRun.id,
    summaryLo: `\u0E84\u0EB3\u0E99\u0EA7\u0E99\u0E87\u0EA7\u0E94\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99 ${createdRun.runCode} (${createdRun.employeeCount} \u0E84\u0EBB\u0E99, \u0E8D\u0EAD\u0E94\u0EAA\u0EB8\u0E94\u0E97\u0EB4 ${createdRun.totalNetLak} LAK)`,
    summaryEn: `Calculated payroll run ${createdRun.runCode} (${createdRun.employeeCount} employees, Net ${createdRun.totalNetLak} LAK)`
  });
  return { run: createdRun, idempotentHit: false };
}
async function transitionPayrollRunStatus(actor, runId, targetStatus, notes) {
  const [run] = await db.select().from(payrollRuns).where(eq2(payrollRuns.id, runId)).limit(1);
  if (!run) throw Object.assign(new Error("Payroll run not found"), { code: "NOT_FOUND" });
  const authz = evaluatePayrollTransitionAuthorization({
    actor,
    currentStatus: run.status,
    targetStatus,
    runActors: {
      createdByUserId: run.createdByUserId,
      hrReviewedByUserId: run.hrReviewedByUserId,
      financeReviewedByUserId: run.financeReviewedByUserId,
      approvedByUserId: run.approvedByUserId
    }
  });
  if (!authz.allowed) {
    throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
  }
  if (targetStatus === "FINALIZED") {
    const snapCheck = validatePayrollPolicyConfig(
      run.taxPolicySnapshotJson
    );
    if (!snapCheck.valid) {
      throw Object.assign(
        new Error(`Cannot finalize payroll run without a valid versioned tax policy snapshot: ${snapCheck.errors.join(" ")}`),
        { code: "PAYROLL_POLICY_INVALID" }
      );
    }
  }
  const now = /* @__PURE__ */ new Date();
  const patch = {
    status: targetStatus,
    updatedBy: actor.id,
    updatedAt: now,
    notes: notes ? `${run.notes ? `${run.notes}
` : ""}[${targetStatus}] ${notes}` : run.notes
  };
  if (targetStatus === "HR_REVIEWED") {
    patch.hrReviewedByUserId = actor.id;
    patch.hrReviewedAt = now;
  } else if (targetStatus === "FINANCE_REVIEWED") {
    patch.financeReviewedByUserId = actor.id;
    patch.financeReviewedAt = now;
  } else if (targetStatus === "APPROVED") {
    patch.approvedByUserId = actor.id;
    patch.approvedAt = now;
  } else if (targetStatus === "FINALIZED") {
    patch.finalizedByUserId = actor.id;
    patch.finalizedAt = now;
  } else if (targetStatus === "PAID") {
    patch.paidByUserId = actor.id;
    patch.paidAt = now;
  }
  const [updated] = await db.update(payrollRuns).set({ ...patch, version: sql2`${payrollRuns.version} + 1` }).where(and2(eq2(payrollRuns.id, runId), eq2(payrollRuns.version, run.version))).returning();
  if (!updated) {
    throw Object.assign(new Error("Concurrent payroll update conflict. Reload and retry."), { code: "WORKFLOW_VERSION_CONFLICT" });
  }
  if (targetStatus === "FINALIZED" || targetStatus === "PAID") {
    await Promise.all([
      db.update(payrollItems).set({ status: targetStatus, updatedBy: actor.id, updatedAt: now }).where(eq2(payrollItems.payrollRunId, runId)),
      db.update(payrollPeriods).set({
        status: targetStatus === "PAID" ? "CLOSED" : "LOCKED",
        updatedBy: actor.id,
        updatedAt: now
      }).where(eq2(payrollPeriods.id, updated.payrollPeriodId))
    ]);
  }
  await writeAuditLog({
    organizationId: updated.organizationId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_PAYROLL",
    action: `PAYROLL_${targetStatus}`,
    entityType: "payroll_runs",
    entityId: updated.id,
    summaryLo: `\u0E9B\u0EC8\u0EBD\u0E99\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0\u0E87\u0EA7\u0E94\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99 ${updated.runCode} \u2192 ${targetStatus}`,
    summaryEn: `Transitioned payroll run ${updated.runCode} from ${run.status} to ${targetStatus}`
  });
  return updated;
}
async function listPayslipsForActor(actor, payrollRunId) {
  const org = await getPrimaryOrganization();
  const rows = payrollRunId ? await db.select().from(payrollItems).where(and2(eq2(payrollItems.organizationId, org.id), eq2(payrollItems.payrollRunId, payrollRunId))).orderBy(payrollItems.payslipNo) : await db.select().from(payrollItems).where(eq2(payrollItems.organizationId, org.id)).orderBy(desc2(payrollItems.createdAt)).limit(200);
  return rows.filter(
    (item) => canViewPayslipForRunStatus(
      actor,
      {
        employeeId: item.employeeId,
        organizationId: item.organizationId,
        officeId: item.officeId,
        departmentId: item.departmentId
      },
      item.status
    ).allowed
  );
}
async function getPayslipDetails(actor, payrollItemId) {
  const [item] = await db.select().from(payrollItems).where(eq2(payrollItems.id, payrollItemId)).limit(1);
  if (!item) return null;
  const authz = canViewPayslipForRunStatus(
    actor,
    {
      employeeId: item.employeeId,
      organizationId: item.organizationId,
      officeId: item.officeId,
      departmentId: item.departmentId
    },
    item.status
  );
  if (!authz.allowed) {
    throw Object.assign(new Error(authz.reason), { code: authz.code, statusCode: 403 });
  }
  const details = await db.select().from(payrollItemDetails).where(eq2(payrollItemDetails.payrollItemId, item.id));
  return { item, details };
}
async function createPayrollAdjustment(actor, runId, data) {
  const [run] = await db.select().from(payrollRuns).where(eq2(payrollRuns.id, runId)).limit(1);
  if (!run) throw Object.assign(new Error("Payroll run not found"), { code: "NOT_FOUND" });
  if (!isPayrollRunImmutable(run.status)) {
    throw Object.assign(new Error("Adjustments are recorded for FINALIZED or PAID payroll runs only."), { code: "INVALID_STATE" });
  }
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const [created] = await db.insert(payrollAdjustments).values({
    organizationId: run.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    payrollRunId: run.id,
    payrollItemId: data.payrollItemId ?? null,
    employeeId: emp.id,
    adjustmentType: data.adjustmentType,
    deltaAmountLak: formatCentsToDecimal(parseDecimalToCents(data.deltaAmountLak)),
    reason: data.reason,
    approvedByUserId: actor.id,
    approvedAt: /* @__PURE__ */ new Date(),
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "RECORDED"
  }).returning();
  await writeAuditLog({
    organizationId: run.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_PAYROLL",
    action: "PAYROLL_ADJUSTMENT_CREATE",
    entityType: "payroll_adjustments",
    entityId: created.id,
    summaryLo: `\u0E9A\u0EB1\u0E99\u0E97\u0EB6\u0E81\u0EA5\u0EB2\u0E8D\u0E81\u0EB2\u0E99\u0E9B\u0EB1\u0E9A\u0E9B\u0EB8\u0E87\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99\u0E8D\u0EC9\u0EAD\u0E99\u0EAB\u0EBC\u0EB1\u0E87 ${created.adjustmentType} (${created.deltaAmountLak} LAK)`,
    summaryEn: `Recorded auditable payroll adjustment ${created.adjustmentType} (${created.deltaAmountLak} LAK) against immutable run ${run.runCode}`
  });
  return created;
}
async function listPayrollAdjustments(payrollRunId) {
  const org = await getPrimaryOrganization();
  return payrollRunId ? db.select().from(payrollAdjustments).where(and2(eq2(payrollAdjustments.organizationId, org.id), eq2(payrollAdjustments.payrollRunId, payrollRunId))).orderBy(desc2(payrollAdjustments.createdAt)) : db.select().from(payrollAdjustments).where(eq2(payrollAdjustments.organizationId, org.id)).orderBy(desc2(payrollAdjustments.createdAt));
}
async function listPerformanceCycles() {
  const org = await getPrimaryOrganization();
  return db.select().from(performanceCycles).where(eq2(performanceCycles.organizationId, org.id)).orderBy(desc2(performanceCycles.cycleYear));
}
async function createPerformanceCycle(actor, data) {
  const [created] = await db.insert(performanceCycles).values({
    organizationId: actor.organizationId,
    cycleCode: data.cycleCode.toUpperCase(),
    nameLo: data.nameLo,
    nameEn: data.nameEn,
    cycleYear: data.cycleYear,
    startDate: data.startDate,
    endDate: data.endDate,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "OPEN"
  }).returning();
  return created;
}
async function listPerformanceEvaluations(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(performanceEvaluations).where(eq2(performanceEvaluations.organizationId, org.id)).orderBy(desc2(performanceEvaluations.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function createPerformanceEvaluation(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  const totalWeight = data.kpiGoalsJson.reduce((s, g) => s + g.weightPercent, 0) || 100;
  const selfScore = data.kpiGoalsJson.reduce((s, g) => s + g.selfScore * g.weightPercent / totalWeight, 0);
  const [created] = await db.insert(performanceEvaluations).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    cycleId: data.cycleId,
    employeeId: emp.id,
    evaluatorUserId: actor.id,
    kpiGoalsJson: data.kpiGoalsJson,
    selfScore: selfScore.toFixed(2),
    selfAssessmentNotes: data.selfAssessmentNotes,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "SUPERVISOR_REVIEW"
  }).returning();
  return created;
}
async function updatePerformanceEvaluation(actor, id, data) {
  const [existing] = await db.select().from(performanceEvaluations).where(eq2(performanceEvaluations.id, id)).limit(1);
  if (!existing) return null;
  const readAuthz = canReadHrmOperationalRecord(actor, existing);
  if (!readAuthz.allowed || actor.roleCode === "SUPER_ADMIN" || actor.roleCode === "INTERNAL_AUDITOR") {
    throw Object.assign(new Error("Not authorized to update this performance evaluation."), {
      code: "DENY_EVALUATION_UPDATE",
      statusCode: 403
    });
  }
  const isSelf = actor.linkedEmployeeId && actor.linkedEmployeeId === existing.employeeId;
  if (isSelf && data.status !== "ACKNOWLEDGED") {
    throw Object.assign(new Error("Employees may only acknowledge their own completed performance evaluation."), {
      code: "DENY_SOD_SELF_EVALUATION_SCORE",
      statusCode: 403
    });
  }
  const [updated] = await db.update(performanceEvaluations).set({
    supervisorScore: data.supervisorScore !== void 0 ? data.supervisorScore.toFixed(2) : existing.supervisorScore,
    finalScore: data.finalScore !== void 0 ? data.finalScore.toFixed(2) : existing.finalScore,
    ratingBand: data.ratingBand ?? existing.ratingBand,
    supervisorComments: data.supervisorComments ?? existing.supervisorComments,
    hrReviewComments: data.hrReviewComments ?? existing.hrReviewComments,
    acknowledgedAt: data.status === "ACKNOWLEDGED" ? /* @__PURE__ */ new Date() : existing.acknowledgedAt,
    status: data.status ?? existing.status,
    updatedBy: actor.id,
    updatedAt: /* @__PURE__ */ new Date(),
    version: sql2`${performanceEvaluations.version} + 1`
  }).where(eq2(performanceEvaluations.id, id)).returning();
  return updated;
}
async function listTrainingPrograms() {
  const org = await getPrimaryOrganization();
  return db.select().from(trainingPrograms).where(eq2(trainingPrograms.organizationId, org.id)).orderBy(desc2(trainingPrograms.startDate));
}
async function createTrainingProgram(actor, data) {
  const [created] = await db.insert(trainingPrograms).values({
    organizationId: actor.organizationId,
    programCode: shortCode("TRN"),
    titleLo: data.titleLo,
    titleEn: data.titleEn,
    provider: data.provider,
    category: data.category,
    startDate: data.startDate,
    endDate: data.endDate,
    durationHours: data.durationHours.toFixed(2),
    costPerSeatLak: formatCentsToDecimal(parseDecimalToCents(data.costPerSeatLak)),
    location: data.location,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "SCHEDULED"
  }).returning();
  return created;
}
async function listTrainingRecords(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(trainingRecords).where(eq2(trainingRecords.organizationId, org.id)).orderBy(desc2(trainingRecords.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function createTrainingRecord(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const [created] = await db.insert(trainingRecords).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    programId: data.programId,
    employeeId: emp.id,
    completionStatus: data.completionStatus,
    scorePercent: data.scorePercent !== null && data.scorePercent !== void 0 ? data.scorePercent.toFixed(2) : null,
    certificateNo: data.certificateNo,
    completedDate: data.completedDate ?? null,
    expiryDate: data.expiryDate ?? null,
    costLak: formatCentsToDecimal(parseDecimalToCents(data.costLak)),
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "ACTIVE"
  }).returning();
  return created;
}
async function listWelfareRequests(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(welfareRequests).where(eq2(welfareRequests.organizationId, org.id)).orderBy(desc2(welfareRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function getWelfareRequestById(id) {
  const [row] = await db.select().from(welfareRequests).where(eq2(welfareRequests.id, id)).limit(1);
  return row ?? null;
}
async function createWelfareRequest(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  const requestCode = shortCode("WLF");
  const amountLak = formatCentsToDecimal(parseDecimalToCents(data.amountLak));
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: "HRM_WELFARE",
    titleLo: `\u0E84\u0EB3\u0E82\u0ECD\u0EAA\u0EB0\u0EAB\u0EA7\u0EB1\u0E94\u0E94\u0EB5\u0E81\u0EB2\u0E99 ${requestCode} (${data.benefitType})`,
    titleEn: `Welfare Request ${requestCode} (${data.benefitType})`,
    amountLak,
    metadataJson: { sourceModule: "HRM_WELFARE", employeeId: emp.id, benefitType: data.benefitType }
  });
  const [created] = await db.insert(welfareRequests).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    requestCode,
    employeeId: emp.id,
    requesterUserId: actor.id,
    workflowRequestId,
    benefitType: data.benefitType,
    amountLak,
    requestDate: data.requestDate,
    description: data.description,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "SUBMITTED"
  }).returning();
  return created;
}
async function decideWelfareRequest(actor, id, status, reason) {
  const [updated] = await db.update(welfareRequests).set({
    status,
    decisionByUserId: actor.id,
    decisionReason: reason,
    decidedAt: /* @__PURE__ */ new Date(),
    updatedBy: actor.id,
    updatedAt: /* @__PURE__ */ new Date(),
    version: sql2`${welfareRequests.version} + 1`
  }).where(eq2(welfareRequests.id, id)).returning();
  if (!updated) return null;
  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, status, actor.id);
  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_WELFARE",
    action: `WELFARE_${status}`,
    entityType: "welfare_requests",
    entityId: updated.id,
    summaryLo: `${status} \u0E84\u0EB3\u0E82\u0ECD\u0EAA\u0EB0\u0EAB\u0EA7\u0EB1\u0E94\u0E94\u0EB5\u0E81\u0EB2\u0E99 ${updated.requestCode} (${updated.amountLak} LAK)`,
    summaryEn: `${status} welfare request ${updated.requestCode} (${updated.amountLak} LAK)`
  });
  return updated;
}
async function listBusinessTripRequests(actor) {
  const org = await getPrimaryOrganization();
  const rows = await db.select().from(businessTripRequests).where(eq2(businessTripRequests.organizationId, org.id)).orderBy(desc2(businessTripRequests.createdAt));
  return rows.filter((r) => canReadHrmOperationalRecord(actor, r).allowed);
}
async function getBusinessTripRequestById(id) {
  const [row] = await db.select().from(businessTripRequests).where(eq2(businessTripRequests.id, id)).limit(1);
  return row ?? null;
}
async function createBusinessTripRequest(actor, data) {
  const [emp] = await db.select().from(employees).where(eq2(employees.id, data.employeeId)).limit(1);
  if (!emp) throw Object.assign(new Error("Employee not found"), { code: "NOT_FOUND" });
  const submitAuthz = canSubmitHrmRequestForTarget(actor, emp);
  if (!submitAuthz.allowed) {
    throw Object.assign(new Error(submitAuthz.reason), { code: submitAuthz.code, statusCode: 403 });
  }
  const requestCode = shortCode("BTR");
  const estimatedExpenseLak = formatCentsToDecimal(parseDecimalToCents(data.estimatedExpenseLak));
  const workflowRequestId = await createLinkedCentralWorkflow({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    actor,
    workflowType: "HRM_BUSINESS_TRIP",
    titleLo: `\u0E81\u0EB2\u0E99\u0EC0\u0E94\u0EB5\u0E99\u0E97\u0EB2\u0E87\u0EA7\u0EBD\u0E81 ${requestCode} (${data.destination})`,
    titleEn: `Business Trip ${requestCode} (${data.destination})`,
    amountLak: estimatedExpenseLak,
    metadataJson: { sourceModule: "HRM_TRIPS", employeeId: emp.id, destination: data.destination, departureDate: data.departureDate, returnDate: data.returnDate }
  });
  const [created] = await db.insert(businessTripRequests).values({
    organizationId: emp.organizationId,
    officeId: emp.officeId,
    departmentId: emp.departmentId,
    requestCode,
    employeeId: emp.id,
    requesterUserId: actor.id,
    workflowRequestId,
    destination: data.destination,
    purpose: data.purpose,
    departureDate: data.departureDate,
    returnDate: data.returnDate,
    estimatedExpenseLak,
    perDiemLak: formatCentsToDecimal(parseDecimalToCents(data.perDiemLak)),
    transportMode: data.transportMode,
    createdBy: actor.id,
    updatedBy: actor.id,
    status: "SUBMITTED"
  }).returning();
  return created;
}
async function decideBusinessTripRequest(actor, id, status, reason, actualExpenseLak) {
  const [updated] = await db.update(businessTripRequests).set({
    status,
    decisionByUserId: actor.id,
    decisionReason: reason,
    decidedAt: /* @__PURE__ */ new Date(),
    ...actualExpenseLak !== void 0 ? { actualExpenseLak: formatCentsToDecimal(parseDecimalToCents(actualExpenseLak)) } : {},
    updatedBy: actor.id,
    updatedAt: /* @__PURE__ */ new Date(),
    version: sql2`${businessTripRequests.version} + 1`
  }).where(eq2(businessTripRequests.id, id)).returning();
  if (!updated) return null;
  await syncLinkedCentralWorkflowStatus(updated.workflowRequestId, status, actor.id);
  await writeAuditLog({
    organizationId: updated.organizationId,
    officeId: updated.officeId,
    departmentId: updated.departmentId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleCode,
    module: "HRM_TRIPS",
    action: `TRIP_${status}`,
    entityType: "business_trip_requests",
    entityId: updated.id,
    summaryLo: `${status} \u0E81\u0EB2\u0E99\u0EC0\u0E94\u0EB5\u0E99\u0E97\u0EB2\u0E87\u0EA7\u0EBD\u0E81 ${updated.requestCode} (${updated.destination})`,
    summaryEn: `${status} business trip ${updated.requestCode} (${updated.destination})`
  });
  return updated;
}
async function generateHrmReport(actor, reportCode, rawFilters, isExport = false) {
  const scopeDecision = resolveScopedReportFilters(actor, reportCode, isExport, rawFilters);
  if (!scopeDecision.allowed) {
    throw Object.assign(new Error(scopeDecision.reason), { code: scopeDecision.code, statusCode: 403 });
  }
  const filters = scopeDecision.effectiveFilters;
  const org = await getPrimaryOrganization();
  if (isExport) {
    await writeAuditLog({
      organizationId: org.id,
      officeId: actor.officeId,
      departmentId: actor.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "HRM_REPORTS",
      action: "HRM_REPORT_EXPORT",
      entityType: "hrm_reports",
      entityId: reportCode,
      summaryLo: `\u0EAA\u0EBB\u0EC8\u0E87\u0EAD\u0EAD\u0E81\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99 HRM ${reportCode}`,
      summaryEn: `Exported HRM report ${reportCode} with server-enforced scope filters`,
      metadataJson: { reportCode, filters }
    });
  }
  const [allOffices, allDepts, allEmps] = await Promise.all([
    db.select().from(offices).where(eq2(offices.organizationId, org.id)),
    db.select().from(departments).where(eq2(departments.organizationId, org.id)),
    db.select().from(employees).where(eq2(employees.organizationId, org.id))
  ]);
  const officeMap = new Map(allOffices.map((o) => [o.id, o]));
  const deptMap = new Map(allDepts.map((d) => [d.id, d]));
  const empMap = new Map(allEmps.map((e) => [e.id, e]));
  const matchScope = (r) => {
    if (!canReadHrmOperationalRecord(actor, r).allowed) return false;
    if (filters.officeId && r.officeId !== filters.officeId) return false;
    if (filters.departmentId && r.departmentId !== filters.departmentId) return false;
    if (filters.employeeId && r.employeeId && r.employeeId !== filters.employeeId) return false;
    return true;
  };
  const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
  const filtersApplied = {
    officeId: filters.officeId ?? null,
    departmentId: filters.departmentId ?? null,
    employeeId: filters.employeeId ?? null,
    status: filters.status ?? null,
    dateFrom: filters.dateFrom ?? null,
    dateTo: filters.dateTo ?? null,
    periodId: filters.periodId ?? null
  };
  switch (reportCode) {
    case "EMPLOYEE_DIRECTORY": {
      const rows = allEmps.filter((e) => matchScope({ organizationId: e.organizationId, officeId: e.officeId, departmentId: e.departmentId, employeeId: e.id })).filter((e) => !filters.status || e.status === filters.status).map((e) => ({
        employeeCode: e.employeeCode,
        fullNameLo: e.fullNameLo,
        fullNameEn: e.fullNameEn,
        office: officeMap.get(e.officeId)?.code ?? "\u2014",
        department: deptMap.get(e.departmentId)?.code ?? "\u2014",
        positionLo: e.positionLo,
        employmentType: e.employmentType,
        hireDate: e.hireDate,
        status: e.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0E97\u0EB0\u0E9A\u0EBD\u0E99\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0E97\u0EB1\u0E87\u0EDD\u0EBB\u0E94",
        titleEn: "Employee Directory Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "fullNameLo", labelLo: "\u0E8A\u0EB7\u0EC8-\u0E99\u0EB2\u0EA1\u0EAA\u0EB0\u0E81\u0EB8\u0E99 (\u0EA5\u0EB2\u0EA7)", labelEn: "Full Name (Lao)" },
          { key: "fullNameEn", labelLo: "\u0E8A\u0EB7\u0EC8-\u0E99\u0EB2\u0EA1\u0EAA\u0EB0\u0E81\u0EB8\u0E99 (EN)", labelEn: "Full Name (EN)" },
          { key: "office", labelLo: "\u0EAA\u0EB3\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Office" },
          { key: "department", labelLo: "\u0E9E\u0EB0\u0EC1\u0E99\u0E81", labelEn: "Department" },
          { key: "positionLo", labelLo: "\u0E95\u0EB3\u0EC1\u0EDC\u0EC8\u0E87", labelEn: "Position" },
          { key: "employmentType", labelLo: "\u0E9B\u0EB0\u0EC0\u0E9E\u0E94", labelEn: "Type" },
          { key: "hireDate", labelLo: "\u0EA7\u0EB1\u0E99\u0EC0\u0EA5\u0EB5\u0EC8\u0EA1\u0EA7\u0EBD\u0E81", labelEn: "Hire Date" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows,
        totals: { totalEmployees: rows.length }
      };
    }
    case "HEADCOUNT_DEPT_OFFICE": {
      const scoped = allEmps.filter(
        (e) => matchScope({ organizationId: e.organizationId, officeId: e.officeId, departmentId: e.departmentId, employeeId: e.id })
      );
      const visibleDepts = filters.departmentId ? allDepts.filter((d) => d.id === filters.departmentId) : allDepts;
      const rows = visibleDepts.map((d) => {
        const dEmps = scoped.filter((e) => e.departmentId === d.id);
        const vteCount = dEmps.filter((e) => officeMap.get(e.officeId)?.code === "VTE-HQ").length;
        const hsaCount = dEmps.filter((e) => officeMap.get(e.officeId)?.code === "HSA-OFFICE").length;
        return {
          departmentCode: d.code,
          departmentNameLo: d.nameLo,
          plannedTarget: d.headcountTarget,
          activeTotal: dEmps.length,
          vteHq: vteCount,
          hsaOffice: hsaCount,
          vacancyGap: Math.max(0, d.headcountTarget - dEmps.length)
        };
      });
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EAD\u0EB1\u0E94\u0E95\u0EB2\u0E81\u0EB3\u0EA5\u0EB1\u0E87\u0E9E\u0EBB\u0E99\u0E95\u0EB2\u0EA1\u0E9E\u0EB0\u0EC1\u0E99\u0E81 \u0EC1\u0EA5\u0EB0 \u0EAA\u0EB3\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99",
        titleEn: "Headcount by Department & Office Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "departmentCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94\u0E9E\u0EB0\u0EC1\u0E99\u0E81", labelEn: "Dept Code" },
          { key: "departmentNameLo", labelLo: "\u0E8A\u0EB7\u0EC8\u0E9E\u0EB0\u0EC1\u0E99\u0E81", labelEn: "Department" },
          { key: "plannedTarget", labelLo: "\u0EC1\u0E9C\u0E99\u0E81\u0EB3\u0EA5\u0EB1\u0E87\u0E9E\u0EBB\u0E99", labelEn: "Planned Target" },
          { key: "activeTotal", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99\u0E9B\u0EB1\u0E94\u0E88\u0EB8\u0E9A\u0EB1\u0E99", labelEn: "Active Total" },
          { key: "vteHq", labelLo: "VTE-HQ", labelEn: "VTE-HQ" },
          { key: "hsaOffice", labelLo: "HSA-OFFICE", labelEn: "HSA-OFFICE" },
          { key: "vacancyGap", labelLo: "\u0E95\u0EB3\u0EC1\u0EDC\u0EC8\u0E87\u0EAB\u0EA7\u0EC8\u0EB2\u0E87", labelEn: "Vacancy Gap" }
        ],
        rows,
        totals: { plannedWorkforce: visibleDepts.reduce((s, d) => s + d.headcountTarget, 0), totalActive: scoped.length }
      };
    }
    case "CONTRACT_EXPIRATION": {
      const contracts = await db.select().from(employmentContracts).where(eq2(employmentContracts.organizationId, org.id));
      const rows = contracts.filter((c) => matchScope(c)).filter((c) => !filters.status || c.status === filters.status).map((c) => ({
        contractNo: c.contractNo,
        employeeCode: empMap.get(c.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(c.employeeId)?.fullNameLo ?? "\u2014",
        department: deptMap.get(c.departmentId)?.code ?? "\u2014",
        contractType: c.contractType,
        startDate: c.startDate,
        endDate: c.endDate ?? "PERMANENT",
        status: c.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EAA\u0EB1\u0E99\u0E8D\u0EB2\u0E88\u0EC9\u0EB2\u0E87\u0E87\u0EB2\u0E99 \u0EC1\u0EA5\u0EB0 \u0E81\u0EB2\u0E99\u0EDD\u0EBB\u0E94\u0EAD\u0EB2\u0E8D\u0EB8",
        titleEn: "Contract Expiration Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "contractNo", labelLo: "\u0EC0\u0EA5\u0E81\u0EAA\u0EB1\u0E99\u0E8D\u0EB2", labelEn: "Contract No" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Emp Code" },
          { key: "employeeName", labelLo: "\u0E8A\u0EB7\u0EC8\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "department", labelLo: "\u0E9E\u0EB0\u0EC1\u0E99\u0E81", labelEn: "Dept" },
          { key: "contractType", labelLo: "\u0E9B\u0EB0\u0EC0\u0E9E\u0E94\u0EAA\u0EB1\u0E99\u0E8D\u0EB2", labelEn: "Type" },
          { key: "startDate", labelLo: "\u0EA7\u0EB1\u0E99\u0EC0\u0EA5\u0EB5\u0EC8\u0EA1", labelEn: "Start" },
          { key: "endDate", labelLo: "\u0EA7\u0EB1\u0E99\u0EDD\u0EBB\u0E94\u0EAD\u0EB2\u0E8D\u0EB8", labelEn: "End Date" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows,
        totals: { totalContracts: rows.length }
      };
    }
    case "DAILY_ATTENDANCE":
    case "LATE_ABSENCE_REPORT": {
      const att = await db.select().from(attendanceDailyRecords).where(eq2(attendanceDailyRecords.organizationId, org.id)).orderBy(desc2(attendanceDailyRecords.workDate)).limit(500);
      const filtered = att.filter((a) => {
        if (!matchScope(a)) return false;
        if (filters.dateFrom && a.workDate < filters.dateFrom) return false;
        if (filters.dateTo && a.workDate > filters.dateTo) return false;
        if (reportCode === "LATE_ABSENCE_REPORT" && !["LATE", "ABSENT", "EARLY_LEAVE", "MISSING_CHECKOUT"].includes(a.attendanceState)) {
          return false;
        }
        return true;
      });
      const rows = filtered.map((a) => ({
        workDate: a.workDate,
        employeeCode: empMap.get(a.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(a.employeeId)?.fullNameLo ?? "\u2014",
        office: officeMap.get(a.officeId)?.code ?? "\u2014",
        department: deptMap.get(a.departmentId)?.code ?? "\u2014",
        checkIn: a.firstCheckInAt ? toVientianeParts(a.firstCheckInAt).time : "\u2014",
        checkOut: a.lastCheckOutAt ? toVientianeParts(a.lastCheckOutAt).time : "\u2014",
        workedMinutes: a.workedMinutes,
        lateMinutes: a.lateMinutes,
        attendanceState: a.attendanceState
      }));
      return {
        reportCode,
        titleLo: reportCode === "LATE_ABSENCE_REPORT" ? "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EA1\u0EB2\u0E8A\u0EC9\u0EB2 \u0EC1\u0EA5\u0EB0 \u0E82\u0EB2\u0E94\u0EA7\u0EBD\u0E81" : "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EA5\u0EBB\u0E87\u0EC0\u0EA7\u0EA5\u0EB2\u0E9B\u0EB0\u0E88\u0EB3\u0EA7\u0EB1\u0E99",
        titleEn: reportCode === "LATE_ABSENCE_REPORT" ? "Late & Absence Report" : "Daily Attendance Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "workDate", labelLo: "\u0EA7\u0EB1\u0E99\u0E97\u0EB5", labelEn: "Date" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "office", labelLo: "\u0EAA\u0EB3\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Office" },
          { key: "department", labelLo: "\u0E9E\u0EB0\u0EC1\u0E99\u0E81", labelEn: "Dept" },
          { key: "checkIn", labelLo: "\u0EC0\u0E82\u0EBB\u0EC9\u0EB2", labelEn: "In" },
          { key: "checkOut", labelLo: "\u0EAD\u0EAD\u0E81", labelEn: "Out" },
          { key: "workedMinutes", labelLo: "\u0E99\u0EB2\u0E97\u0EB5\u0EC0\u0EAE\u0EB1\u0E94\u0EA7\u0EBD\u0E81", labelEn: "Worked Min" },
          { key: "lateMinutes", labelLo: "\u0E8A\u0EC9\u0EB2 (\u0E99\u0EB2\u0E97\u0EB5)", labelEn: "Late Min" },
          { key: "attendanceState", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "State" }
        ],
        rows,
        totals: { totalRecords: rows.length }
      };
    }
    case "MONTHLY_ATTENDANCE_SUMMARY": {
      const att = await db.select().from(attendanceDailyRecords).where(eq2(attendanceDailyRecords.organizationId, org.id));
      const scoped = att.filter((a) => {
        if (!matchScope(a)) return false;
        if (filters.dateFrom && a.workDate < filters.dateFrom) return false;
        if (filters.dateTo && a.workDate > filters.dateTo) return false;
        return true;
      });
      const byEmp = /* @__PURE__ */ new Map();
      for (const a of scoped) {
        const cur = byEmp.get(a.employeeId) ?? { present: 0, late: 0, absent: 0, leave: 0, otMin: 0 };
        if (a.attendanceState === "PRESENT") cur.present += 1;
        else if (a.attendanceState === "LATE") cur.late += 1;
        else if (a.attendanceState === "ABSENT") cur.absent += 1;
        else if (a.attendanceState === "ON_LEAVE") cur.leave += 1;
        cur.otMin += a.overtimeMinutes;
        byEmp.set(a.employeeId, cur);
      }
      const rows = Array.from(byEmp.entries()).map(([empId, stats]) => ({
        employeeCode: empMap.get(empId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(empId)?.fullNameLo ?? "\u2014",
        department: deptMap.get(empMap.get(empId)?.departmentId ?? "")?.code ?? "\u2014",
        presentDays: stats.present,
        lateDays: stats.late,
        absentDays: stats.absent,
        leaveDays: stats.leave,
        otHours: (stats.otMin / 60).toFixed(2)
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EAA\u0EB0\u0EAB\u0EBC\u0EB8\u0E9A\u0EA5\u0EBB\u0E87\u0EC0\u0EA7\u0EA5\u0EB2\u0E9B\u0EB0\u0E88\u0EB3\u0EC0\u0E94\u0EB7\u0EAD\u0E99",
        titleEn: "Monthly Attendance Summary Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "department", labelLo: "\u0E9E\u0EB0\u0EC1\u0E99\u0E81", labelEn: "Dept" },
          { key: "presentDays", labelLo: "\u0EA1\u0EB2\u0E9B\u0EBB\u0E81\u0E81\u0EB0\u0E95\u0EB4", labelEn: "Present" },
          { key: "lateDays", labelLo: "\u0EA1\u0EB2\u0E8A\u0EC9\u0EB2", labelEn: "Late" },
          { key: "absentDays", labelLo: "\u0E82\u0EB2\u0E94", labelEn: "Absent" },
          { key: "leaveDays", labelLo: "\u0EA5\u0EB2\u0E9E\u0EB1\u0E81", labelEn: "Leave" },
          { key: "otHours", labelLo: "\u0E8A\u0EBB\u0EC8\u0EA7\u0EC2\u0EA1\u0E87 OT", labelEn: "OT Hrs" }
        ],
        rows
      };
    }
    case "LEAVE_BALANCE_REPORT": {
      const [balances, types] = await Promise.all([
        db.select().from(leaveBalances).where(eq2(leaveBalances.organizationId, org.id)),
        db.select().from(leaveTypes).where(eq2(leaveTypes.organizationId, org.id))
      ]);
      const typeMap = new Map(types.map((t) => [t.id, t]));
      const rows = balances.filter((b) => matchScope(b)).map((b) => ({
        employeeCode: empMap.get(b.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(b.employeeId)?.fullNameLo ?? "\u2014",
        leaveType: typeMap.get(b.leaveTypeId)?.nameLo ?? "\u2014",
        leaveYear: b.leaveYear,
        entitledDays: b.entitledDays,
        usedDays: b.usedDays,
        pendingDays: b.pendingDays,
        remainingDays: b.remainingDays
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0E8D\u0EAD\u0E94\u0EA7\u0EB1\u0E99\u0EA5\u0EB2\u0E9E\u0EB1\u0E81\u0E84\u0EBB\u0E87\u0EC0\u0EAB\u0EBC\u0EB7\u0EAD",
        titleEn: "Leave Balance Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "leaveType", labelLo: "\u0E9B\u0EB0\u0EC0\u0E9E\u0E94\u0EA5\u0EB2\u0E9E\u0EB1\u0E81", labelEn: "Leave Type" },
          { key: "leaveYear", labelLo: "\u0E9B\u0EB5", labelEn: "Year" },
          { key: "entitledDays", labelLo: "\u0EAA\u0EB4\u0E94\u0E97\u0EB4", labelEn: "Entitled" },
          { key: "usedDays", labelLo: "\u0EC3\u0E8A\u0EC9\u0EC1\u0EA5\u0EC9\u0EA7", labelEn: "Used" },
          { key: "pendingDays", labelLo: "\u0EA5\u0ECD\u0E96\u0EC9\u0EB2", labelEn: "Pending" },
          { key: "remainingDays", labelLo: "\u0E84\u0EBB\u0E87\u0EC0\u0EAB\u0EBC\u0EB7\u0EAD", labelEn: "Remaining" }
        ],
        rows
      };
    }
    case "LEAVE_USAGE_REPORT": {
      const [reqs, types] = await Promise.all([
        db.select().from(leaveRequests).where(eq2(leaveRequests.organizationId, org.id)).orderBy(desc2(leaveRequests.startDate)),
        db.select().from(leaveTypes).where(eq2(leaveTypes.organizationId, org.id))
      ]);
      const typeMap = new Map(types.map((t) => [t.id, t]));
      const rows = reqs.filter((r) => matchScope(r)).filter((r) => (!filters.status || r.status === filters.status) && (!filters.dateFrom || r.startDate >= filters.dateFrom)).map((r) => ({
        requestCode: r.requestCode,
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(r.employeeId)?.fullNameLo ?? "\u2014",
        leaveType: typeMap.get(r.leaveTypeId)?.nameLo ?? "\u2014",
        startDate: r.startDate,
        endDate: r.endDate,
        totalDays: r.totalDays,
        status: r.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0E81\u0EB2\u0E99\u0EC3\u0E8A\u0EC9\u0EAA\u0EB4\u0E94\u0EA5\u0EB2\u0E9E\u0EB1\u0E81",
        titleEn: "Leave Usage Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "requestCode", labelLo: "\u0EC0\u0EA5\u0E81\u0E84\u0EB3\u0E82\u0ECD", labelEn: "Request" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "leaveType", labelLo: "\u0E9B\u0EB0\u0EC0\u0E9E\u0E94", labelEn: "Type" },
          { key: "startDate", labelLo: "\u0EC0\u0EA5\u0EB5\u0EC8\u0EA1", labelEn: "Start" },
          { key: "endDate", labelLo: "\u0EAA\u0EB4\u0EC9\u0E99\u0EAA\u0EB8\u0E94", labelEn: "End" },
          { key: "totalDays", labelLo: "\u0E88\u0EB3\u0E99\u0EA7\u0E99\u0EA1\u0EB7\u0EC9", labelEn: "Days" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows
      };
    }
    case "OVERTIME_SUMMARY_REPORT": {
      const recs = await db.select().from(overtimeRecords).where(eq2(overtimeRecords.organizationId, org.id)).orderBy(desc2(overtimeRecords.workDate));
      const rows = recs.filter((r) => matchScope(r)).filter((r) => (!filters.dateFrom || r.workDate >= filters.dateFrom) && (!filters.dateTo || r.workDate <= filters.dateTo)).map((r) => ({
        workDate: r.workDate,
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(r.employeeId)?.fullNameLo ?? "\u2014",
        rateCategory: r.rateCategory,
        approvedHours: r.approvedHours,
        actualAttendanceOtHours: r.actualAttendanceOtHours,
        verifiedHours: r.verifiedHours,
        rateMultiplier: r.rateMultiplier,
        status: r.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EAA\u0EB0\u0EAB\u0EBC\u0EB8\u0E9A\u0EC0\u0EAE\u0EB1\u0E94\u0EA7\u0EBD\u0E81\u0EA5\u0EC8\u0EA7\u0E87\u0EC0\u0EA7\u0EA5\u0EB2 (OT)",
        titleEn: "Overtime Summary Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "workDate", labelLo: "\u0EA7\u0EB1\u0E99\u0E97\u0EB5", labelEn: "Date" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "rateCategory", labelLo: "\u0EDD\u0EA7\u0E94\u0EAD\u0EB1\u0E94\u0E95\u0EB2", labelEn: "Category" },
          { key: "approvedHours", labelLo: "\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94 (\u0E8A\u0EA1)", labelEn: "Approved Hrs" },
          { key: "actualAttendanceOtHours", labelLo: "\u0EC0\u0EA7\u0EA5\u0EB2\u0E88\u0EB4\u0E87 (\u0E8A\u0EA1)", labelEn: "Actual Hrs" },
          { key: "verifiedHours", labelLo: "\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99\u0E88\u0EC8\u0EB2\u0E8D (\u0E8A\u0EA1)", labelEn: "Verified Hrs" },
          { key: "rateMultiplier", labelLo: "\u0E95\u0EBB\u0EA7\u0E84\u0EB9\u0E99", labelEn: "Multiplier" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows
      };
    }
    case "MONTHLY_PAYROLL_SUMMARY":
    case "PAYROLL_TAX_SSO_REPORT": {
      const items = await db.select().from(payrollItems).where(eq2(payrollItems.organizationId, org.id)).orderBy(desc2(payrollItems.createdAt));
      const scoped = items.filter(
        (i) => canReadCompensationOrPayslip(actor, {
          employeeId: i.employeeId,
          organizationId: i.organizationId,
          officeId: i.officeId,
          departmentId: i.departmentId
        }).allowed
      );
      let grossCents = 0n;
      let taxCents = 0n;
      let ssoEmpCents = 0n;
      let ssoErCents = 0n;
      let netCents = 0n;
      for (const i of scoped) {
        grossCents += parseDecimalToCents(i.grossPayLak);
        taxCents += parseDecimalToCents(i.incomeTaxLak);
        ssoEmpCents += parseDecimalToCents(i.ssoEmployeeLak);
        ssoErCents += parseDecimalToCents(i.ssoEmployerLak);
        netCents += parseDecimalToCents(i.netPayLak);
      }
      if (reportCode === "PAYROLL_TAX_SSO_REPORT") {
        const rows2 = scoped.map((i) => ({
          payslipNo: i.payslipNo,
          employeeCode: empMap.get(i.employeeId)?.employeeCode ?? "\u2014",
          employeeName: empMap.get(i.employeeId)?.fullNameLo ?? "\u2014",
          taxableIncomeLak: i.taxableIncomeLak,
          incomeTaxLak: i.incomeTaxLak,
          ssoEmployeeLak: i.ssoEmployeeLak,
          ssoEmployerLak: i.ssoEmployerLak,
          status: i.status
        }));
        return {
          reportCode,
          titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EAD\u0EB2\u0E81\u0EAD\u0E99\u0EA5\u0EB2\u0E8D\u0EC4\u0E94\u0EC9 (PIT) \u0EC1\u0EA5\u0EB0 \u0E9B\u0EB0\u0E81\u0EB1\u0E99\u0EAA\u0EB1\u0E87\u0E84\u0EBB\u0EA1 (SSO)",
          titleEn: "Payroll Income Tax & Social Security Report",
          generatedAt,
          filtersApplied,
          columns: [
            { key: "payslipNo", labelLo: "\u0EC0\u0EA5\u0E81\u0EC3\u0E9A\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99", labelEn: "Payslip No" },
            { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
            { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
            { key: "taxableIncomeLak", labelLo: "\u0E96\u0EB2\u0E99\u0EAD\u0EB2\u0E81\u0EAD\u0E99 (LAK)", labelEn: "Taxable (LAK)" },
            { key: "incomeTaxLak", labelLo: "\u0EAD\u0EB2\u0E81\u0EAD\u0E99 PIT (LAK)", labelEn: "Income Tax (LAK)" },
            { key: "ssoEmployeeLak", labelLo: "\u0E9B\u0E81\u0EAA \u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "SSO Employee" },
            { key: "ssoEmployerLak", labelLo: "\u0E9B\u0E81\u0EAA \u0E99\u0EB2\u0E8D\u0E88\u0EC9\u0EB2\u0E87", labelEn: "SSO Employer" },
            { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
          ],
          rows: rows2,
          totals: {
            totalTaxLak: formatCentsToDecimal(taxCents),
            totalSsoEmployeeLak: formatCentsToDecimal(ssoEmpCents),
            totalSsoEmployerLak: formatCentsToDecimal(ssoErCents)
          }
        };
      }
      const rows = scoped.map((i) => ({
        payslipNo: i.payslipNo,
        employeeCode: empMap.get(i.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(i.employeeId)?.fullNameLo ?? "\u2014",
        baseSalaryLak: i.baseSalaryLak,
        allowancesLak: i.allowancesLak,
        overtimeLak: i.overtimeLak,
        grossPayLak: i.grossPayLak,
        totalDeductionsLak: i.totalDeductionsLak,
        netPayLak: i.netPayLak,
        status: i.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0EAA\u0EB0\u0EAB\u0EBC\u0EB8\u0E9A\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99\u0E9B\u0EB0\u0E88\u0EB3\u0EC0\u0E94\u0EB7\u0EAD\u0E99",
        titleEn: "Monthly Payroll Summary Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "payslipNo", labelLo: "\u0EC0\u0EA5\u0E81\u0EC3\u0E9A\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99", labelEn: "Payslip No" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "baseSalaryLak", labelLo: "\u0EC0\u0E87\u0EB4\u0E99\u0EC0\u0E94\u0EB7\u0EAD\u0E99\u0E9E\u0EB7\u0EC9\u0E99\u0E96\u0EB2\u0E99", labelEn: "Base Salary" },
          { key: "allowancesLak", labelLo: "\u0EC0\u0E87\u0EB4\u0E99\u0EAD\u0EB8\u0E94\u0EDC\u0EB9\u0E99", labelEn: "Allowances" },
          { key: "overtimeLak", labelLo: "\u0E84\u0EC8\u0EB2 OT", labelEn: "OT" },
          { key: "grossPayLak", labelLo: "\u0EA5\u0EA7\u0EA1\u0EA5\u0EB2\u0E8D\u0EAE\u0EB1\u0E9A", labelEn: "Gross Pay" },
          { key: "totalDeductionsLak", labelLo: "\u0EA5\u0EA7\u0EA1\u0EAB\u0EB1\u0E81", labelEn: "Deductions" },
          { key: "netPayLak", labelLo: "\u0EAE\u0EB1\u0E9A\u0EAA\u0EB8\u0E94\u0E97\u0EB4 (LAK)", labelEn: "Net Pay (LAK)" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows,
        totals: {
          totalGrossLak: formatCentsToDecimal(grossCents),
          totalNetLak: formatCentsToDecimal(netCents)
        }
      };
    }
    case "TRAINING_PARTICIPATION_REPORT": {
      const [recs, progs] = await Promise.all([
        db.select().from(trainingRecords).where(eq2(trainingRecords.organizationId, org.id)),
        db.select().from(trainingPrograms).where(eq2(trainingPrograms.organizationId, org.id))
      ]);
      const progMap = new Map(progs.map((p) => [p.id, p]));
      const rows = recs.filter((r) => matchScope(r)).map((r) => ({
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(r.employeeId)?.fullNameLo ?? "\u2014",
        program: progMap.get(r.programId)?.titleLo ?? "\u2014",
        completionStatus: r.completionStatus,
        scorePercent: r.scorePercent ?? "\u2014",
        certificateNo: r.certificateNo || "\u2014",
        costLak: r.costLak
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0E81\u0EB2\u0E99\u0EC0\u0E82\u0EBB\u0EC9\u0EB2\u0EAE\u0EC8\u0EA7\u0EA1\u0E9D\u0EB6\u0E81\u0EAD\u0EBB\u0E9A\u0EAE\u0EBB\u0EA1",
        titleEn: "Training Participation Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "program", labelLo: "\u0EAB\u0EBC\u0EB1\u0E81\u0EAA\u0EB9\u0E94", labelEn: "Program" },
          { key: "completionStatus", labelLo: "\u0E9C\u0EBB\u0E99\u0E81\u0EB2\u0E99\u0EAD\u0EBB\u0E9A\u0EAE\u0EBB\u0EA1", labelEn: "Status" },
          { key: "scorePercent", labelLo: "\u0E84\u0EB0\u0EC1\u0E99\u0E99 %", labelEn: "Score %" },
          { key: "certificateNo", labelLo: "\u0EC3\u0E9A\u0EA2\u0EB1\u0EC9\u0E87\u0EA2\u0EB7\u0E99", labelEn: "Certificate" },
          { key: "costLak", labelLo: "\u0E84\u0EC8\u0EB2\u0EC3\u0E8A\u0EC9\u0E88\u0EC8\u0EB2\u0E8D (LAK)", labelEn: "Cost (LAK)" }
        ],
        rows
      };
    }
    case "WELFARE_DISBURSEMENT_REPORT": {
      const reqs = await db.select().from(welfareRequests).where(eq2(welfareRequests.organizationId, org.id));
      const rows = reqs.filter((r) => matchScope(r)).map((r) => ({
        requestCode: r.requestCode,
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(r.employeeId)?.fullNameLo ?? "\u2014",
        benefitType: r.benefitType,
        requestDate: r.requestDate,
        amountLak: r.amountLak,
        status: r.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0E81\u0EB2\u0E99\u0EC0\u0E9A\u0EB5\u0E81\u0E88\u0EC8\u0EB2\u0E8D\u0EAA\u0EB0\u0EAB\u0EA7\u0EB1\u0E94\u0E94\u0EB5\u0E81\u0EB2\u0E99\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99",
        titleEn: "Welfare Disbursement Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "requestCode", labelLo: "\u0EC0\u0EA5\u0E81\u0E84\u0EB3\u0E82\u0ECD", labelEn: "Request" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "benefitType", labelLo: "\u0E9B\u0EB0\u0EC0\u0E9E\u0E94", labelEn: "Benefit Type" },
          { key: "requestDate", labelLo: "\u0EA7\u0EB1\u0E99\u0E97\u0EB5", labelEn: "Date" },
          { key: "amountLak", labelLo: "\u0E88\u0EB3\u0E99\u0EA7\u0E99\u0EC0\u0E87\u0EB4\u0E99 (LAK)", labelEn: "Amount (LAK)" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows
      };
    }
    case "BUSINESS_TRIP_EXPENSE_REPORT": {
      const trips = await db.select().from(businessTripRequests).where(eq2(businessTripRequests.organizationId, org.id));
      const rows = trips.filter((r) => matchScope(r)).map((r) => ({
        requestCode: r.requestCode,
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "\u2014",
        employeeName: empMap.get(r.employeeId)?.fullNameLo ?? "\u2014",
        destination: r.destination,
        departureDate: r.departureDate,
        returnDate: r.returnDate,
        estimatedExpenseLak: r.estimatedExpenseLak,
        actualExpenseLak: r.actualExpenseLak ?? "\u2014",
        status: r.status
      }));
      return {
        reportCode,
        titleLo: "\u0EA5\u0EB2\u0E8D\u0E87\u0EB2\u0E99\u0E84\u0EC8\u0EB2\u0EC3\u0E8A\u0EC9\u0E88\u0EC8\u0EB2\u0E8D\u0E81\u0EB2\u0E99\u0EC0\u0E94\u0EB5\u0E99\u0E97\u0EB2\u0E87\u0EC4\u0E9B\u0EA7\u0EBD\u0E81",
        titleEn: "Business Trip Expense Report",
        generatedAt,
        filtersApplied,
        columns: [
          { key: "requestCode", labelLo: "\u0EC0\u0EA5\u0E81\u0E84\u0EB3\u0E82\u0ECD", labelEn: "Request" },
          { key: "employeeCode", labelLo: "\u0EA5\u0EB0\u0EAB\u0EB1\u0E94", labelEn: "Code" },
          { key: "employeeName", labelLo: "\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99", labelEn: "Employee" },
          { key: "destination", labelLo: "\u0E9B\u0EB2\u0E8D\u0E97\u0EB2\u0E87", labelEn: "Destination" },
          { key: "departureDate", labelLo: "\u0EA7\u0EB1\u0E99\u0EC4\u0E9B", labelEn: "Departure" },
          { key: "returnDate", labelLo: "\u0EA7\u0EB1\u0E99\u0E81\u0EB1\u0E9A", labelEn: "Return" },
          { key: "estimatedExpenseLak", labelLo: "\u0E84\u0EB2\u0E94\u0E84\u0EB0\u0EC0\u0E99 (LAK)", labelEn: "Est. Expense" },
          { key: "actualExpenseLak", labelLo: "\u0E88\u0EC8\u0EB2\u0E8D\u0E88\u0EB4\u0E87 (LAK)", labelEn: "Actual Expense" },
          { key: "status", labelLo: "\u0EAA\u0EB0\u0E96\u0EB2\u0E99\u0EB0", labelEn: "Status" }
        ],
        rows
      };
    }
  }
}

// src/lib/featureGates.ts
function parseBoolEnv(raw, defaultValue) {
  if (raw === void 0 || raw.trim() === "") return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  return defaultValue;
}
function resolveAppEnvironment(env = process.env) {
  return resolveSecurityEnvironment(env).appEnv;
}
function evaluateFeatureGate(feature, env = process.env) {
  const appEnv = resolveAppEnvironment(env);
  const isProd = appEnv === "production";
  const phase2UatApproved = parseBoolEnv(env.PHASE2_UAT_APPROVED, false);
  const phase3UatApproved = parseBoolEnv(env.PHASE3_UAT_APPROVED, false);
  const envVarMap = {
    hrm: "HRM_ENABLED",
    payroll: "PAYROLL_ENABLED",
    zkteco_agent: "ZKTECO_AGENT_ENABLED"
  };
  const flagValue = parseBoolEnv(env[envVarMap[feature]], !isProd);
  if (!flagValue) {
    return {
      feature,
      appEnv,
      allowed: false,
      flagValue,
      phase2UatApproved,
      phase3UatApproved,
      status: "DISABLED",
      code: "FEATURE_GATE_LOCKED",
      reason: `Feature "${feature}" is disabled on the server (${envVarMap[feature]}=false in ${appEnv}).`
    };
  }
  if (isProd) {
    if (!phase2UatApproved) {
      return {
        feature,
        appEnv,
        allowed: false,
        flagValue,
        phase2UatApproved,
        phase3UatApproved,
        status: "LOCKED",
        code: "FEATURE_GATE_LOCKED",
        reason: `Production access to "${feature}" is blocked until PHASE2_UAT_APPROVED=true.`
      };
    }
    if (!phase3UatApproved) {
      return {
        feature,
        appEnv,
        allowed: false,
        flagValue,
        phase2UatApproved,
        phase3UatApproved,
        status: "LOCKED",
        code: "FEATURE_GATE_LOCKED",
        reason: `Production access to "${feature}" is blocked until PHASE3_UAT_APPROVED=true.`
      };
    }
  }
  return {
    feature,
    appEnv,
    allowed: true,
    flagValue,
    phase2UatApproved,
    phase3UatApproved,
    status: "ENABLED",
    code: "FEATURE_GATE_ALLOWED",
    reason: `Feature "${feature}" is active in ${appEnv} environment.`
  };
}
function getFeatureGateSnapshot(env = process.env) {
  const appEnv = resolveAppEnvironment(env);
  const phase2UatApproved = parseBoolEnv(env.PHASE2_UAT_APPROVED, false);
  const phase3UatApproved = parseBoolEnv(env.PHASE3_UAT_APPROVED, false);
  return {
    appEnv,
    phase2UatApproved,
    phase3UatApproved,
    gates: {
      hrm: evaluateFeatureGate("hrm", env),
      payroll: evaluateFeatureGate("payroll", env),
      zkteco_agent: evaluateFeatureGate("zkteco_agent", env)
    }
  };
}
function requireFeatureGate(feature, envProvider = () => process.env) {
  return (_req, res, next) => {
    const decision = evaluateFeatureGate(feature, envProvider());
    if (!decision.allowed) {
      return res.status(503).json({
        code: decision.code,
        feature: decision.feature,
        environment: decision.appEnv,
        error: decision.reason,
        correlationId: res.getHeader("X-Correlation-Id")
      });
    }
    return next();
  };
}

// src/routes/hrmRoutes.ts
import express from "express";
import { z } from "zod";

// src/lib/zktecoAgentAuth.ts
import crypto8 from "crypto";
var DEFAULT_AGENT_MAX_SKEW_SECONDS = 300;
var DEFAULT_AGENT_MAX_BATCH_SIZE = 500;
function sha256Hex(body) {
  return crypto8.createHash("sha256").update(body).digest("hex");
}
function buildCanonicalAgentString(params) {
  return [
    params.method.toUpperCase(),
    params.path,
    params.agentId.trim(),
    params.keyId.trim(),
    String(params.timestampSec),
    params.nonce.trim(),
    params.bodySha256.toLowerCase()
  ].join("\n");
}
function verifyAgentRequestSignature(params) {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1e3);
  const maxSkewSeconds = params.maxSkewSeconds ?? DEFAULT_AGENT_MAX_SKEW_SECONDS;
  if (params.isProduction && !params.isHttps) {
    return {
      allowed: false,
      statusCode: 403,
      code: "AGENT_HTTPS_REQUIRED",
      reason: "ZKTeco collector agent requests MUST use HTTPS in production."
    };
  }
  const normalizedHeaders = {};
  for (const [k, v] of Object.entries(params.headers)) {
    normalizedHeaders[k.toLowerCase()] = v;
  }
  const getHeader = (name) => {
    const val = normalizedHeaders[name.toLowerCase()];
    return Array.isArray(val) ? String(val[0] || "").trim() : String(val || "").trim();
  };
  const agentIdHeader = getHeader("x-lhse-agent-id");
  const keyIdHeader = getHeader("x-lhse-key-id");
  const tsHeader = getHeader("x-lhse-timestamp");
  const nonceHeader = getHeader("x-lhse-nonce");
  const sigHeader = getHeader("x-lhse-signature");
  if (!agentIdHeader || !keyIdHeader || !tsHeader || !nonceHeader || !sigHeader) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_AUTH_HEADERS_MISSING",
      reason: "Missing required agent authentication headers (X-LHSE-Agent-Id, X-LHSE-Key-Id, X-LHSE-Timestamp, X-LHSE-Nonce, X-LHSE-Signature)."
    };
  }
  if (nonceHeader.length < 16 || nonceHeader.length > 128 || !/^[A-Za-z0-9._-]+$/.test(nonceHeader)) {
    return {
      allowed: false,
      statusCode: 400,
      code: "AGENT_NONCE_INVALID",
      reason: "X-LHSE-Nonce must be 16-128 URL-safe alphanumeric characters."
    };
  }
  const timestampSec = Number(tsHeader);
  if (!Number.isInteger(timestampSec) || Math.abs(nowSec - timestampSec) > maxSkewSeconds) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_TIMESTAMP_SKEW",
      reason: `Agent request timestamp exceeds allowed \xB1${maxSkewSeconds}s window.`
    };
  }
  if (params.agent.status === "REVOKED" || params.agent.revokedAt) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_REVOKED",
      reason: "Collector agent credential has been revoked."
    };
  }
  if (params.agent.status !== "ACTIVE" && params.agent.status !== "ROTATING") {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_INACTIVE",
      reason: `Collector agent is not active (status=${params.agent.status}).`
    };
  }
  if (params.agent.expiresAt.getTime() <= nowSec * 1e3) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_EXPIRED",
      reason: "Collector agent credential has expired and requires rotation."
    };
  }
  if (agentIdHeader !== params.agent.id && agentIdHeader !== params.agent.agentCode) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_IDENTITY_MISMATCH",
      reason: "Agent header identity does not match registered agent record."
    };
  }
  const candidateSecrets = [];
  if (keyIdHeader === params.agent.credentialKeyId && params.agent.primarySecret) {
    candidateSecrets.push({ keyId: params.agent.credentialKeyId, secret: params.agent.primarySecret });
  }
  if (params.agent.previousCredentialKeyId && keyIdHeader === params.agent.previousCredentialKeyId && params.agent.previousSecret && (!params.agent.previousSecretExpiresAt || params.agent.previousSecretExpiresAt.getTime() > nowSec * 1e3)) {
    candidateSecrets.push({ keyId: params.agent.previousCredentialKeyId, secret: params.agent.previousSecret });
  }
  if (candidateSecrets.length === 0) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AGENT_KEY_ID_INVALID",
      reason: "Provided X-LHSE-Key-Id is unknown or expired for this collector agent."
    };
  }
  const bodySha256 = sha256Hex(params.bodyBuffer);
  const canonical = buildCanonicalAgentString({
    method: params.method,
    path: params.path,
    agentId: agentIdHeader,
    keyId: keyIdHeader,
    timestampSec,
    nonce: nonceHeader,
    bodySha256
  });
  const providedSigBuf = Buffer.from(sigHeader.toLowerCase(), "utf8");
  for (const candidate of candidateSecrets) {
    const expectedSig = crypto8.createHmac("sha256", candidate.secret).update(canonical, "utf8").digest("hex");
    const expectedSigBuf = Buffer.from(expectedSig, "utf8");
    if (providedSigBuf.length === expectedSigBuf.length && crypto8.timingSafeEqual(providedSigBuf, expectedSigBuf)) {
      return {
        allowed: true,
        statusCode: 200,
        code: "AGENT_VERIFIED",
        reason: "Agent canonical HMAC signature verified.",
        matchedKeyId: candidate.keyId,
        nonce: nonceHeader,
        timestampSec,
        bodySha256
      };
    }
  }
  return {
    allowed: false,
    statusCode: 401,
    code: "INVALID_AGENT_SIGNATURE",
    reason: "Invalid ZKTeco agent canonical HMAC-SHA256 signature."
  };
}
function validateAgentPushScope(params) {
  const maxBatchSize = params.maxBatchSize ?? DEFAULT_AGENT_MAX_BATCH_SIZE;
  if (params.eventCount <= 0) {
    return {
      allowed: false,
      statusCode: 400,
      code: "AGENT_EMPTY_BATCH",
      reason: "Attendance push batch must contain at least one event."
    };
  }
  if (params.eventCount > maxBatchSize) {
    return {
      allowed: false,
      statusCode: 400,
      code: "AGENT_BATCH_TOO_LARGE",
      reason: `Batch size (${params.eventCount}) exceeds maximum allowed (${maxBatchSize} events per push).`
    };
  }
  if (params.requestedOfficeId !== params.agent.officeId) {
    return {
      allowed: false,
      statusCode: 403,
      code: "DENY_AGENT_CROSS_OFFICE",
      reason: "Office-scoped collector agent cannot push attendance events for a different office."
    };
  }
  if (params.requestedDeviceId) {
    if (params.deviceOfficeId && params.deviceOfficeId !== params.agent.officeId) {
      return {
        allowed: false,
        statusCode: 403,
        code: "DENY_AGENT_DEVICE_OFFICE_MISMATCH",
        reason: "Target ZKTeco device does not belong to this agent office."
      };
    }
    if (params.agent.authorizedDeviceIds.length > 0 && !params.agent.authorizedDeviceIds.includes(params.requestedDeviceId)) {
      return {
        allowed: false,
        statusCode: 403,
        code: "DENY_AGENT_UNAUTHORIZED_DEVICE",
        reason: "Target ZKTeco device is not authorized for this collector agent identity."
      };
    }
  }
  return {
    allowed: true,
    statusCode: 200,
    code: "ALLOW_AGENT_SCOPE",
    reason: "Agent office, device, and batch size validated."
  };
}

// src/routes/hrmRoutes.ts
var hrmRouter = express.Router();
hrmRouter.use(requireFeatureGate("hrm"));
var HR_ADMIN_ROLES = ["EXECUTIVE_MD", "HR_MANAGER", "HR_OFFICER"];
var COMPENSATION_READ_ROLES = ["EXECUTIVE_MD", "HR_MANAGER", "FINANCE_MANAGER", "FINANCE_OFFICER", "PAYROLL_OFFICER", "INTERNAL_AUDITOR"];
var COMPENSATION_MUTATE_ROLES = ["EXECUTIVE_MD", "HR_MANAGER", "FINANCE_MANAGER"];
var zktecoAgentPushLimiter = createRateLimiter({ windowMs: 6e4, maxRequests: 60 });
var uuidParamSchema = z.string().uuid();
async function buildHrmActor(req) {
  const u = req.dbUser;
  const linkedEmployeeId = await findLinkedEmployeeIdByEmail(u.email);
  return {
    id: u.id,
    email: u.email,
    roleCode: u.roleCode,
    organizationId: u.organizationId,
    officeId: u.officeId,
    departmentId: u.departmentId,
    mfaVerified: u.mfaVerified,
    stepUpVerified: u.stepUpVerified,
    linkedEmployeeId
  };
}
function handleHrmError(res, error, fallback) {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const statusCode = typeof error === "object" && error !== null && "statusCode" in error ? Number(error.statusCode) : 0;
  const msg = error instanceof Error ? error.message : fallback;
  const correlationId = res.getHeader("X-Correlation-Id");
  if (statusCode === 403 || code.startsWith("DENY_")) {
    return res.status(403).json({ code: code || "FORBIDDEN", error: msg, correlationId });
  }
  if (code === "NOT_FOUND") {
    return res.status(404).json({ code, error: msg, correlationId });
  }
  if (code === "WORKFLOW_VERSION_CONFLICT" || code === "DB_UNIQUE_VIOLATION" || code === "PAYROLL_DUPLICATE_RUN" || code === "PAYROLL_PERIOD_LOCKED" || code === "AGENT_REPLAY_DETECTED") {
    return res.status(409).json({ code, error: msg, correlationId });
  }
  if ([
    "VALIDATION_ERROR",
    "INVALID_STATE",
    "INVALID_LEAVE_DATES",
    "LEAVE_MIN_NOTICE_VIOLATION",
    "LEAVE_OVERLAP_DETECTED",
    "INSUFFICIENT_LEAVE_BALANCE",
    "INVALID_PAYROLL_TRANSITION",
    "PAYROLL_POLICY_INVALID"
  ].includes(code)) {
    return res.status(400).json({ code, error: msg, correlationId });
  }
  return res.status(500).json({ code: "INTERNAL_SERVER_ERROR", error: fallback, correlationId });
}
hrmRouter.get("/dashboard", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await getHrmDashboardData(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to load HRM dashboard");
  }
});
hrmRouter.get("/positions", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listPositions(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list positions");
  }
});
var positionSchema = z.object({
  officeId: z.string().uuid().nullable().optional(),
  departmentId: z.string().uuid(),
  code: z.string().trim().min(2).max(40),
  titleLo: z.string().trim().min(2).max(200),
  titleEn: z.string().trim().min(2).max(200),
  gradeLevel: z.string().trim().min(1).max(30).default("G1"),
  reportsToPositionId: z.string().uuid().nullable().optional(),
  headcountBudget: z.coerce.number().int().min(1).max(200).default(1),
  description: z.string().trim().max(1e3).default("")
});
hrmRouter.post("/positions", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = positionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid position payload", details: parsed.error.flatten() });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createPosition(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create position");
  }
});
hrmRouter.delete("/positions/:id", requireAuth, requireRoles(["EXECUTIVE_MD", "HR_MANAGER"]), async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const deleted = await deletePosition(req.params.id, actor);
    if (!deleted) return res.status(404).json({ error: "Position not found" });
    return res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    return handleHrmError(res, error, "Failed to delete position");
  }
});
hrmRouter.get("/contracts", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listEmploymentContracts(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list employment contracts");
  }
});
var contractSchema = z.object({
  employeeId: z.string().uuid(),
  positionId: z.string().uuid().nullable().optional(),
  contractType: z.enum(["PERMANENT", "FIXED_TERM", "PROBATION", "CONSULTANT"]).default("PERMANENT"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  probationEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  baseSalaryLak: z.string().trim().min(1).max(30),
  notes: z.string().trim().max(1e3).default("")
});
hrmRouter.post("/contracts", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = contractSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid contract payload", details: parsed.error.flatten() });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createEmploymentContract(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create employment contract");
  }
});
hrmRouter.get("/employees/:id/private-profile", requireAuth, async (req, res) => {
  if (!uuidParamSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ code: "INVALID_UUID", error: "Invalid employee identifier." });
  }
  try {
    const emp = await getEmployeeById(req.params.id);
    if (!emp) return res.status(404).json({ error: "Employee not found" });
    const actor = await buildHrmActor(req);
    const access = canReadEmployeePrivateProfile(actor, emp);
    if (!access.allowed) {
      return res.status(403).json({ code: access.code, error: access.reason });
    }
    const reveal = req.query.reveal === "1" && actor.stepUpVerified && isSensitiveCompensationAuthorized(actor.roleCode);
    const profile = await getEmployeePrivateProfileForActor(emp.id, reveal);
    await writeAuditLog({
      organizationId: actor.organizationId,
      officeId: emp.officeId,
      departmentId: emp.departmentId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleCode,
      module: "HRM_PRIVATE_PROFILE",
      action: reveal ? "PRIVATE_PROFILE_REVEAL" : "PRIVATE_PROFILE_READ",
      entityType: "employee_private_profiles",
      entityId: emp.id,
      summaryLo: `\u0EC0\u0E82\u0EBB\u0EC9\u0EB2\u0EC0\u0E9A\u0EB4\u0EC8\u0E87\u0E82\u0ECD\u0EC9\u0EA1\u0EB9\u0E99\u0EAA\u0EC8\u0EA7\u0E99\u0E95\u0EBB\u0EA7\u0E9E\u0EB0\u0E99\u0EB1\u0E81\u0E87\u0EB2\u0E99 ${emp.employeeCode} (${reveal ? "REVEAL" : "MASKED"})`,
      summaryEn: `Accessed private profile for employee ${emp.employeeCode} (${reveal ? "UNMASKED_STEP_UP" : "MASKED"})`,
      metadataJson: { reveal, correlationId: req.correlationId }
    });
    return res.json(profile ?? { employeeId: emp.id, empty: true });
  } catch (error) {
    return handleHrmError(res, error, "Failed to load private employee profile");
  }
});
var privateProfileSchema = z.object({
  dateOfBirth: z.string().max(20).nullable().optional(),
  gender: z.string().max(20).optional(),
  nationality: z.string().max(60).optional(),
  nationalId: z.string().max(60).optional(),
  passportNo: z.string().max(60).optional(),
  socialSecurityNo: z.string().max(60).optional(),
  taxIdentificationNo: z.string().max(60).optional(),
  bankName: z.string().max(120).optional(),
  bankAccountNo: z.string().max(60).optional(),
  residentialAddress: z.string().max(500).optional(),
  emergencyContactName: z.string().max(160).optional(),
  emergencyContactRelation: z.string().max(60).optional(),
  emergencyContactPhone: z.string().max(40).optional(),
  educationSummary: z.string().max(1e3).optional()
});
hrmRouter.put("/employees/:id/private-profile", requireAuth, async (req, res) => {
  const parsed = privateProfileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid private profile payload" });
  try {
    const emp = await getEmployeeById(req.params.id);
    if (!emp) return res.status(404).json({ error: "Employee not found" });
    const actor = await buildHrmActor(req);
    const access = canMutateEmployeePrivateProfile(actor, emp);
    if (!access.allowed) {
      return res.status(403).json({ code: access.code, error: access.reason });
    }
    return res.json(await upsertEmployeePrivateProfile(actor, emp.id, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to update employee private profile");
  }
});
hrmRouter.get("/attendance/devices", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listAttendanceDevices(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list attendance devices");
  }
});
var deviceSchema = z.object({
  officeId: z.string().uuid(),
  deviceCode: z.string().trim().min(2).max(40),
  deviceName: z.string().trim().min(2).max(160),
  model: z.string().trim().max(60).default("ZKTeco K50"),
  serialNumber: z.string().trim().max(80).default(""),
  lanIpAddress: z.string().trim().max(64).default(""),
  lanPort: z.coerce.number().int().min(1).max(65535).default(4370),
  agentEndpointUrl: z.string().trim().max(300).default(""),
  syncMode: z.enum(["LOCAL_AGENT_PUSH", "MANUAL_BATCH_IMPORT"]).default("LOCAL_AGENT_PUSH")
});
hrmRouter.post("/attendance/devices", requireAuth, requireRoles([...HR_ADMIN_ROLES, "SUPER_ADMIN"]), async (req, res) => {
  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid attendance device payload" });
  try {
    const actor = await buildHrmActor(req);
    const authz = canManageAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.status(201).json(await createAttendanceDevice(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to register attendance device");
  }
});
hrmRouter.get("/attendance/device-mappings", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listDeviceMappings(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list device mappings");
  }
});
hrmRouter.post(
  "/attendance/device-mappings",
  requireAuth,
  requireRoles([...HR_ADMIN_ROLES, "SUPER_ADMIN"]),
  async (req, res) => {
    const parsed = z.object({
      deviceId: z.string().uuid(),
      employeeId: z.string().uuid(),
      deviceUserPin: z.string().trim().min(1).max(60),
      cardNumber: z.string().trim().max(60).default("")
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid mapping payload" });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.status(201).json(await upsertDeviceMapping(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to save device mapping");
    }
  }
);
hrmRouter.get("/attendance/batches", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listImportBatches(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list attendance import batches");
  }
});
hrmRouter.get("/attendance/agents", requireAuth, requireFeatureGate("zkteco_agent"), async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const authz = canReadAttendanceInfrastructure(actor);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await listZktecoAgents(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list ZKTeco collector agents");
  }
});
hrmRouter.post(
  "/attendance/agents",
  requireAuth,
  requireFeatureGate("zkteco_agent"),
  requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
  requireStepUpMfa("registering an office-scoped ZKTeco collector agent"),
  async (req, res) => {
    const parsed = z.object({
      officeId: z.string().uuid(),
      agentCode: z.string().trim().min(3).max(60),
      agentName: z.string().trim().min(3).max(160),
      authorizedDeviceIds: z.array(z.string().uuid()).max(50).default([]),
      allowedCidr: z.string().trim().max(120).optional(),
      validityDays: z.coerce.number().int().min(7).max(365).default(180)
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid ZKTeco agent registration payload", details: parsed.error.flatten() });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.status(201).json(await registerZktecoAgent(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to register ZKTeco collector agent");
    }
  }
);
hrmRouter.post(
  "/attendance/agents/:id/rotate",
  requireAuth,
  requireFeatureGate("zkteco_agent"),
  requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
  requireStepUpMfa("rotating a ZKTeco collector agent credential"),
  async (req, res) => {
    if (!uuidParamSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: "INVALID_UUID", error: "Invalid agent identifier." });
    }
    const parsed = z.object({ graceHours: z.coerce.number().int().min(1).max(168).default(24) }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Invalid rotation payload" });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.json(await rotateZktecoAgentCredential(actor, req.params.id, parsed.data.graceHours));
    } catch (error) {
      return handleHrmError(res, error, "Failed to rotate ZKTeco agent credential");
    }
  }
);
hrmRouter.post(
  "/attendance/agents/:id/revoke",
  requireAuth,
  requireFeatureGate("zkteco_agent"),
  requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
  requireStepUpMfa("revoking a ZKTeco collector agent"),
  async (req, res) => {
    if (!uuidParamSchema.safeParse(req.params.id).success) {
      return res.status(400).json({ code: "INVALID_UUID", error: "Invalid agent identifier." });
    }
    const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Revocation reason (>= 5 chars) is required." });
    try {
      const actor = await buildHrmActor(req);
      const authz = canManageAttendanceInfrastructure(actor);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
      return res.json(await revokeZktecoAgent(actor, req.params.id, parsed.data.reason));
    } catch (error) {
      return handleHrmError(res, error, "Failed to revoke ZKTeco collector agent");
    }
  }
);
hrmRouter.post(
  "/attendance/agent-push",
  requireFeatureGate("zkteco_agent"),
  async (req, res) => {
    const agentIdHeader = String(req.headers["x-lhse-agent-id"] || "").trim();
    const limitResult = zktecoAgentPushLimiter.consume(`${agentIdHeader || "anon"}:${req.ip || "unknown"}`);
    if (!limitResult.allowed) {
      res.setHeader("Retry-After", String(limitResult.retryAfterSeconds));
      return res.status(429).json({
        code: "AGENT_RATE_LIMITED",
        error: "Too many attendance push requests from this agent."
      });
    }
    if (!agentIdHeader) {
      return res.status(401).json({
        code: "AGENT_AUTH_HEADERS_MISSING",
        error: "Missing X-LHSE-Agent-Id and canonical agent authentication headers."
      });
    }
    try {
      const agent = await loadZktecoAgentForVerification(agentIdHeader);
      if (!agent) {
        return res.status(401).json({
          code: "AGENT_UNKNOWN",
          error: "Unregistered or unknown ZKTeco collector agent identity."
        });
      }
      const maxSkew = Number(process.env.ZKTECO_AGENT_MAX_SKEW_SECONDS) || DEFAULT_AGENT_MAX_SKEW_SECONDS;
      const maxBatchSize = Number(process.env.ZKTECO_AGENT_MAX_BATCH_SIZE) || DEFAULT_AGENT_MAX_BATCH_SIZE;
      const isProd = resolveAppEnvironment() === "production";
      const isHttps = Boolean(req.secure || req.headers["x-forwarded-proto"] === "https");
      const rawBodyBuf = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
      const normalizedPath = req.originalUrl.split("?")[0];
      const sigResult = verifyAgentRequestSignature({
        method: req.method,
        path: normalizedPath,
        headers: req.headers,
        bodyBuffer: rawBodyBuf,
        agent,
        isProduction: isProd,
        isHttps,
        maxSkewSeconds: maxSkew
      });
      if (!sigResult.allowed) {
        await writeSecurityEvent({
          organizationId: agent.organizationId,
          eventType: "ZKTECO_AGENT_AUTH_REJECTED",
          severity: "WARNING",
          actorEmail: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          ipAddress: req.ip || "unknown",
          detailsJson: { agentCode: agent.agentCode, code: sigResult.code, reason: sigResult.reason }
        }).catch(() => {
        });
        return res.status(sigResult.statusCode).json({
          code: sigResult.code,
          error: sigResult.reason
        });
      }
      const parsed = z.object({
        officeId: z.string().uuid(),
        deviceId: z.string().uuid().optional(),
        events: z.array(
          z.object({
            deviceCode: z.string().min(1).max(60),
            deviceUserPin: z.string().min(1).max(60),
            punchTimestampIso: z.string().min(10).max(40),
            punchType: z.enum(["CHECK_IN", "CHECK_OUT", "BREAK_OUT", "BREAK_IN", "OT_IN", "OT_OUT"]).optional(),
            verifyMethod: z.enum(["FINGERPRINT", "FACE", "CARD", "PIN", "WEB_PORTAL"]).optional()
          })
        )
      }).safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid ZKTeco agent payload" });
      }
      let deviceOfficeId = null;
      if (parsed.data.deviceId) {
        const device = await getAttendanceDeviceById(parsed.data.deviceId);
        if (!device) {
          return res.status(404).json({ code: "NOT_FOUND", error: "Target attendance device not found." });
        }
        deviceOfficeId = device.officeId;
      }
      const scopeResult = validateAgentPushScope({
        agent,
        requestedOfficeId: parsed.data.officeId,
        requestedDeviceId: parsed.data.deviceId ?? null,
        deviceOfficeId,
        eventCount: parsed.data.events.length,
        maxBatchSize
      });
      if (!scopeResult.allowed) {
        await writeSecurityEvent({
          organizationId: agent.organizationId,
          eventType: "ZKTECO_AGENT_SCOPE_REJECTED",
          severity: "HIGH",
          actorEmail: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          ipAddress: req.ip || "unknown",
          detailsJson: {
            agentCode: agent.agentCode,
            code: scopeResult.code,
            requestedOfficeId: parsed.data.officeId,
            agentOfficeId: agent.officeId,
            requestedDeviceId: parsed.data.deviceId ?? null
          }
        }).catch(() => {
        });
        return res.status(scopeResult.statusCode).json({
          code: scopeResult.code,
          error: scopeResult.reason
        });
      }
      const nonceCheck = await consumeZktecoAgentNonce({
        organizationId: agent.organizationId,
        agentId: agent.id,
        nonce: sigResult.nonce,
        requestTimestampSec: sigResult.timestampSec,
        bodySha256: sigResult.bodySha256
      });
      if (!nonceCheck.accepted) {
        await writeSecurityEvent({
          organizationId: agent.organizationId,
          eventType: "ZKTECO_AGENT_REPLAY_BLOCKED",
          severity: "HIGH",
          actorEmail: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          ipAddress: req.ip || "unknown",
          detailsJson: { agentCode: agent.agentCode, nonce: sigResult.nonce }
        }).catch(() => {
        });
        return res.status(409).json({
          code: "AGENT_REPLAY_DETECTED",
          error: "Replay detected: agent request nonce was already consumed."
        });
      }
      const batch = await ingestAttendanceBatch({
        organizationId: agent.organizationId,
        officeId: agent.officeId,
        deviceId: parsed.data.deviceId ?? null,
        sourceType: "ZKTECO_AGENT",
        events: parsed.data.events,
        actor: {
          id: null,
          email: `agent:${agent.agentCode.toLowerCase()}@lhse.la`,
          roleCode: "SYSTEM_AGENT"
        }
      });
      return res.status(201).json({
        ...batch,
        verifiedAgentCode: agent.agentCode,
        verifiedKeyId: sigResult.matchedKeyId
      });
    } catch (error) {
      return handleHrmError(res, error, "Failed to process ZKTeco agent push");
    }
  }
);
hrmRouter.post("/attendance/import", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    officeId: z.string().uuid(),
    deviceId: z.string().uuid().nullable().optional(),
    sourceType: z.enum(["CSV_UPLOAD", "SYNTHETIC_TEST"]).default("CSV_UPLOAD"),
    csvText: z.string().min(5).max(5e5)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid attendance batch CSV payload" });
  try {
    const actor = await buildHrmActor(req);
    const batch = await ingestAttendanceBatch({
      organizationId: actor.organizationId,
      officeId: parsed.data.officeId,
      deviceId: parsed.data.deviceId ?? null,
      sourceType: parsed.data.sourceType,
      csvText: parsed.data.csvText,
      actor: { id: actor.id, email: actor.email, roleCode: actor.roleCode }
    });
    return res.status(201).json(batch);
  } catch (error) {
    return handleHrmError(res, error, "Failed to import attendance batch");
  }
});
hrmRouter.get("/attendance/daily", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(
      await listDailyAttendance(actor, {
        dateFrom: typeof req.query.dateFrom === "string" ? req.query.dateFrom : void 0,
        dateTo: typeof req.query.dateTo === "string" ? req.query.dateTo : void 0,
        officeId: typeof req.query.officeId === "string" ? req.query.officeId : void 0,
        departmentId: typeof req.query.departmentId === "string" ? req.query.departmentId : void 0,
        employeeId: typeof req.query.employeeId === "string" ? req.query.employeeId : void 0
      })
    );
  } catch (error) {
    return handleHrmError(res, error, "Failed to load daily attendance");
  }
});
hrmRouter.post(
  "/attendance/daily/:id/adjust",
  requireAuth,
  requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "HR_OFFICER", "DEPT_MANAGER"]),
  async (req, res) => {
    const parsed = z.object({
      adjustedCheckInAt: z.string().nullable().optional(),
      adjustedCheckOutAt: z.string().nullable().optional(),
      adjustedState: z.enum(["PRESENT", "LATE", "EARLY_LEAVE", "ABSENT", "ON_LEAVE", "HOLIDAY", "BUSINESS_TRIP"]),
      reason: z.string().trim().min(5).max(500)
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Adjustment reason (>=5 chars) and valid state are required." });
    try {
      const actor = await buildHrmActor(req);
      return res.json(await adjustDailyAttendance(actor, req.params.id, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to adjust attendance record");
    }
  }
);
hrmRouter.get("/shifts", requireAuth, async (_req, res) => {
  try {
    return res.json(await listShifts());
  } catch (error) {
    return handleHrmError(res, error, "Failed to list shifts");
  }
});
hrmRouter.post("/shifts", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    officeId: z.string().uuid().nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    code: z.string().trim().min(2).max(30),
    nameLo: z.string().trim().min(2).max(160),
    nameEn: z.string().trim().min(2).max(160),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
    isOvernight: z.boolean().default(false),
    breakMinutes: z.coerce.number().int().min(0).max(240).default(60),
    graceLateMinutes: z.coerce.number().int().min(0).max(120).default(15),
    graceEarlyLeaveMinutes: z.coerce.number().int().min(0).max(120).default(10),
    standardWorkMinutes: z.coerce.number().int().min(60).max(960).default(480)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid shift payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createShift(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create shift");
  }
});
hrmRouter.get("/shift-assignments", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listShiftAssignments(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list shift assignments");
  }
});
hrmRouter.post("/shift-assignments", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    employeeId: z.string().uuid(),
    shiftId: z.string().uuid(),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    workDaysMask: z.string().trim().min(3).max(30).default("MON,TUE,WED,THU,FRI")
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid shift assignment payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createShiftAssignment(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to assign shift");
  }
});
hrmRouter.get("/holidays", requireAuth, async (_req, res) => {
  try {
    return res.json(await listHolidays());
  } catch (error) {
    return handleHrmError(res, error, "Failed to list holidays");
  }
});
hrmRouter.post("/holidays", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    officeId: z.string().uuid().nullable().optional(),
    holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    nameLo: z.string().trim().min(2).max(200),
    nameEn: z.string().trim().min(2).max(200),
    isPaidHoliday: z.boolean().default(true),
    isNational: z.boolean().default(true)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid holiday payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createHoliday(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to add holiday");
  }
});
hrmRouter.get("/leave/types", requireAuth, async (_req, res) => {
  try {
    return res.json(await listLeaveTypes());
  } catch (error) {
    return handleHrmError(res, error, "Failed to list leave types");
  }
});
hrmRouter.post("/leave/types", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    code: z.string().trim().min(2).max(30),
    nameLo: z.string().trim().min(2).max(160),
    nameEn: z.string().trim().min(2).max(160),
    isPaid: z.boolean().default(true),
    requiresAttachment: z.boolean().default(false),
    allowHalfDay: z.boolean().default(true)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid leave type payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createLeaveType(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create leave type");
  }
});
hrmRouter.get("/leave/policies", requireAuth, async (_req, res) => {
  try {
    return res.json(await listLeavePolicies());
  } catch (error) {
    return handleHrmError(res, error, "Failed to list leave policies");
  }
});
hrmRouter.post("/leave/policies", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    leaveTypeId: z.string().uuid(),
    officeId: z.string().uuid().nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    policyNameLo: z.string().trim().min(2).max(200),
    policyNameEn: z.string().trim().min(2).max(200),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    annualEntitlementDays: z.coerce.number().min(0).max(365),
    accrualMethod: z.enum(["ANNUAL_UPFRONT", "MONTHLY_ACCRUAL", "PER_EVENT"]).default("ANNUAL_UPFRONT"),
    maxCarryForwardDays: z.coerce.number().min(0).max(60).default(0),
    minNoticeDays: z.coerce.number().int().min(0).max(60).default(0)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid leave policy payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createLeavePolicy(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create leave policy");
  }
});
hrmRouter.get("/leave/balances", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const year = req.query.year ? Number(req.query.year) : void 0;
    return res.json(await listLeaveBalances(actor, Number.isFinite(year) ? year : void 0));
  } catch (error) {
    return handleHrmError(res, error, "Failed to load leave balances");
  }
});
hrmRouter.get("/leave/requests", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listLeaveRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list leave requests");
  }
});
hrmRouter.post("/leave/requests", requireAuth, async (req, res) => {
  const parsed = z.object({
    employeeId: z.string().uuid(),
    leaveTypeId: z.string().uuid(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    isHalfDay: z.boolean().default(false),
    reason: z.string().trim().min(3).max(600)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid leave request payload" });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "INTERNAL_AUDITOR") {
      return res.status(403).json({ code: "DENY_SOD_AUDITOR_READ_ONLY", error: "Internal Auditor is read-only." });
    }
    if (actor.roleCode === "SUPER_ADMIN") {
      return res.status(403).json({ code: "DENY_SOD_SUPER_ADMIN_ISOLATION", error: "IT Admin cannot submit operational HR leave requests." });
    }
    return res.status(201).json(await createLeaveRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to submit leave request");
  }
});
hrmRouter.post("/leave/requests/:id/decide", requireAuth, async (req, res) => {
  const parsed = z.object({
    decision: z.enum(["APPROVED", "REJECTED", "CANCELLED"]),
    reason: z.string().trim().min(3).max(500),
    expectedVersion: z.coerce.number().int().min(1).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Decision and reason (>= 3 chars) are required." });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getLeaveRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Leave request not found" });
    if (parsed.data.decision !== "CANCELLED") {
      const authz = canApproveHrmRequest(actor, existing);
      if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    } else if (existing.requesterUserId !== actor.id && !HR_ADMIN_ROLES.includes(actor.roleCode)) {
      return res.status(403).json({ code: "DENY_OWNERSHIP_MISMATCH", error: "Only requester or HR may cancel leave." });
    }
    return res.json(await decideLeaveRequest(actor, existing.id, parsed.data.decision, parsed.data.reason, parsed.data.expectedVersion));
  } catch (error) {
    return handleHrmError(res, error, "Failed to process leave decision");
  }
});
hrmRouter.get("/overtime/requests", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listOvertimeRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list overtime requests");
  }
});
hrmRouter.get("/overtime/records", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listOvertimeRecords(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list verified overtime records");
  }
});
hrmRouter.post("/overtime/requests", requireAuth, async (req, res) => {
  const parsed = z.object({
    employeeId: z.string().uuid(),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
    requestedHours: z.coerce.number().min(0.5).max(16),
    rateCategory: z.string().trim().min(2).max(40).default("WEEKDAY_OT"),
    rateMultiplier: z.coerce.number().min(1).max(4).default(1.5),
    reason: z.string().trim().min(3).max(500)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid overtime request payload" });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "INTERNAL_AUDITOR") {
      return res.status(403).json({ code: "DENY_SOD_AUDITOR_READ_ONLY", error: "Internal Auditor is read-only." });
    }
    if (actor.roleCode === "SUPER_ADMIN") {
      return res.status(403).json({ code: "DENY_SOD_SUPER_ADMIN_ISOLATION", error: "IT Admin cannot submit operational overtime requests." });
    }
    return res.status(201).json(await createOvertimeRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to submit overtime request");
  }
});
hrmRouter.post("/overtime/requests/:id/decide", requireAuth, async (req, res) => {
  const parsed = z.object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    reason: z.string().trim().min(3).max(500),
    allowAttendanceCapOverride: z.boolean().default(false)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Decision and reason are required." });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getOvertimeRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Overtime request not found" });
    const authz = canApproveHrmRequest(actor, existing);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(
      await decideAndReconcileOvertime(actor, existing.id, parsed.data.decision, parsed.data.reason, parsed.data.allowAttendanceCapOverride)
    );
  } catch (error) {
    return handleHrmError(res, error, "Failed to decide overtime request");
  }
});
hrmRouter.use("/payroll", requireFeatureGate("payroll"));
hrmRouter.use("/payslips", requireFeatureGate("payroll"));
hrmRouter.get(
  "/payroll/salary-structures",
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (_req, res) => {
    try {
      return res.json(await listSalaryStructures());
    } catch (error) {
      return handleHrmError(res, error, "Failed to load salary structures");
    }
  }
);
hrmRouter.post(
  "/payroll/salary-structures",
  requireAuth,
  requireRoles(COMPENSATION_MUTATE_ROLES),
  async (req, res) => {
    const parsed = z.object({
      employeeId: z.string().uuid(),
      effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      baseSalaryLak: z.string().trim().min(1).max(30),
      workingDaysPerMonth: z.coerce.number().int().min(1).max(31).default(22),
      workingHoursPerDay: z.coerce.number().min(4).max(16).default(8),
      ssoCapLak: z.string().trim().default("4500000.00"),
      ssoEmployeeRatePercent: z.coerce.number().min(0).max(30).default(5.5),
      ssoEmployerRatePercent: z.coerce.number().min(0).max(30).default(6),
      components: z.array(
        z.object({
          componentCode: z.string().trim().min(2).max(40),
          nameLo: z.string().trim().min(1).max(160),
          nameEn: z.string().trim().min(1).max(160),
          componentType: z.enum(["ALLOWANCE", "BONUS", "DEDUCTION"]),
          amountLak: z.string().trim().min(1).max(30),
          isTaxable: z.boolean().default(true),
          isSsoEligible: z.boolean().default(false)
        })
      ).default([])
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid salary structure payload", details: parsed.error.flatten() });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createSalaryStructure(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to create salary structure");
    }
  }
);
hrmRouter.get(
  "/payroll/periods",
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (_req, res) => {
    try {
      return res.json(await listPayrollPeriods());
    } catch (error) {
      return handleHrmError(res, error, "Failed to list payroll periods");
    }
  }
);
hrmRouter.post(
  "/payroll/periods",
  requireAuth,
  requireRoles(COMPENSATION_MUTATE_ROLES),
  async (req, res) => {
    const parsed = z.object({
      periodYear: z.coerce.number().int().min(2020).max(2099),
      periodMonth: z.coerce.number().int().min(1).max(12),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      cutoffDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid payroll period payload" });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createPayrollPeriod(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to create payroll period");
    }
  }
);
hrmRouter.get(
  "/payroll/runs",
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (_req, res) => {
    try {
      return res.json(await listPayrollRuns());
    } catch (error) {
      return handleHrmError(res, error, "Failed to list payroll runs");
    }
  }
);
hrmRouter.post(
  "/payroll/runs",
  requireAuth,
  requireRoles(COMPENSATION_MUTATE_ROLES),
  async (req, res) => {
    const parsed = z.object({
      payrollPeriodId: z.string().uuid(),
      idempotencyKey: z.string().trim().max(120).optional(),
      notes: z.string().trim().max(1e3).optional()
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid payroll run payload" });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createAndCalculatePayrollRun(actor, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to calculate payroll run");
    }
  }
);
hrmRouter.post("/payroll/runs/:id/transition", requireAuth, async (req, res) => {
  const parsed = z.object({
    targetStatus: z.enum(["CALCULATED", "HR_REVIEWED", "FINANCE_REVIEWED", "APPROVED", "FINALIZED", "PAID"]),
    notes: z.string().trim().max(500).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid payroll transition payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.json(await transitionPayrollRunStatus(actor, req.params.id, parsed.data.targetStatus, parsed.data.notes));
  } catch (error) {
    return handleHrmError(res, error, "Failed to transition payroll run");
  }
});
hrmRouter.get(
  "/payroll/adjustments",
  requireAuth,
  requireRoles(COMPENSATION_READ_ROLES, { allowAuditorRead: true }),
  async (req, res) => {
    try {
      return res.json(await listPayrollAdjustments(typeof req.query.payrollRunId === "string" ? req.query.payrollRunId : void 0));
    } catch (error) {
      return handleHrmError(res, error, "Failed to list payroll adjustments");
    }
  }
);
hrmRouter.post(
  "/payroll/runs/:id/adjustments",
  requireAuth,
  requireRoles(["EXECUTIVE_MD", "FINANCE_MANAGER"]),
  requireStepUpMfa("recording a finalized payroll adjustment"),
  async (req, res) => {
    const parsed = z.object({
      employeeId: z.string().uuid(),
      payrollItemId: z.string().uuid().nullable().optional(),
      adjustmentType: z.enum(["RETRO_EARNING", "RETRO_DEDUCTION", "TAX_CORRECTION", "BONUS_CORRECTION"]),
      deltaAmountLak: z.string().trim().min(1).max(30),
      reason: z.string().trim().min(5).max(500)
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid payroll adjustment payload" });
    try {
      const actor = await buildHrmActor(req);
      return res.status(201).json(await createPayrollAdjustment(actor, req.params.id, parsed.data));
    } catch (error) {
      return handleHrmError(res, error, "Failed to record payroll adjustment");
    }
  }
);
hrmRouter.get("/payslips", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "SUPER_ADMIN") {
      return res.status(403).json({
        code: "DENY_IT_ADMIN_PAYROLL",
        error: "IT Administrator is strictly blocked from viewing employee payslips."
      });
    }
    const runId = typeof req.query.payrollRunId === "string" ? req.query.payrollRunId : void 0;
    return res.json(await listPayslipsForActor(actor, runId));
  } catch (error) {
    return handleHrmError(res, error, "Failed to load payslips");
  }
});
hrmRouter.get("/payslips/:id", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    const data = await getPayslipDetails(actor, req.params.id);
    if (!data) return res.status(404).json({ error: "Payslip not found" });
    return res.json(data);
  } catch (error) {
    return handleHrmError(res, error, "Failed to load payslip details");
  }
});
hrmRouter.get("/performance/cycles", requireAuth, async (_req, res) => {
  try {
    return res.json(await listPerformanceCycles());
  } catch (error) {
    return handleHrmError(res, error, "Failed to list performance cycles");
  }
});
hrmRouter.post("/performance/cycles", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    cycleCode: z.string().trim().min(2).max(40),
    nameLo: z.string().trim().min(2).max(200),
    nameEn: z.string().trim().min(2).max(200),
    cycleYear: z.coerce.number().int().min(2020).max(2099),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid performance cycle payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createPerformanceCycle(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create performance cycle");
  }
});
hrmRouter.get("/performance/evaluations", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listPerformanceEvaluations(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list performance evaluations");
  }
});
hrmRouter.post("/performance/evaluations", requireAuth, async (req, res) => {
  const parsed = z.object({
    cycleId: z.string().uuid(),
    employeeId: z.string().uuid(),
    kpiGoalsJson: z.array(
      z.object({
        title: z.string().min(2).max(200),
        weightPercent: z.coerce.number().min(1).max(100),
        selfScore: z.coerce.number().min(0).max(100),
        managerScore: z.coerce.number().min(0).max(100).default(0)
      })
    ).min(1),
    selfAssessmentNotes: z.string().trim().max(2e3).default("")
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid performance evaluation payload" });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "INTERNAL_AUDITOR") {
      return res.status(403).json({ code: "DENY_SOD_AUDITOR_READ_ONLY", error: "Internal Auditor is read-only." });
    }
    if (actor.roleCode === "SUPER_ADMIN") {
      return res.status(403).json({ code: "DENY_SOD_SUPER_ADMIN_ISOLATION", error: "IT Admin cannot create employee performance evaluations." });
    }
    return res.status(201).json(await createPerformanceEvaluation(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create performance evaluation");
  }
});
hrmRouter.patch("/performance/evaluations/:id", requireAuth, async (req, res) => {
  const parsed = z.object({
    supervisorScore: z.coerce.number().min(0).max(100).optional(),
    finalScore: z.coerce.number().min(0).max(100).optional(),
    ratingBand: z.string().trim().max(30).optional(),
    supervisorComments: z.string().trim().max(2e3).optional(),
    hrReviewComments: z.string().trim().max(2e3).optional(),
    status: z.enum(["SELF_ASSESSMENT", "SUPERVISOR_REVIEW", "HR_REVIEW", "ACKNOWLEDGED", "COMPLETED"]).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid evaluation update payload" });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "INTERNAL_AUDITOR") {
      return res.status(403).json({ code: "DENY_SOD_AUDITOR_READ_ONLY", error: "Internal Auditor is read-only." });
    }
    const updated = await updatePerformanceEvaluation(actor, req.params.id, parsed.data);
    if (!updated) return res.status(404).json({ error: "Performance evaluation not found" });
    return res.json(updated);
  } catch (error) {
    return handleHrmError(res, error, "Failed to update performance evaluation");
  }
});
hrmRouter.get("/training/programs", requireAuth, async (_req, res) => {
  try {
    return res.json(await listTrainingPrograms());
  } catch (error) {
    return handleHrmError(res, error, "Failed to list training programs");
  }
});
hrmRouter.post("/training/programs", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    titleLo: z.string().trim().min(2).max(200),
    titleEn: z.string().trim().min(2).max(200),
    provider: z.string().trim().min(2).max(200),
    category: z.enum(["TECHNICAL", "SAFETY", "COMPLIANCE", "LEADERSHIP", "FINANCE"]).default("TECHNICAL"),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    durationHours: z.coerce.number().min(1).max(1e3).default(8),
    costPerSeatLak: z.string().trim().default("0.00"),
    location: z.string().trim().max(200).default("VTE-HQ")
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid training program payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createTrainingProgram(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to create training program");
  }
});
hrmRouter.get("/training/records", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listTrainingRecords(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list training records");
  }
});
hrmRouter.post("/training/records", requireAuth, requireRoles(HR_ADMIN_ROLES), async (req, res) => {
  const parsed = z.object({
    programId: z.string().uuid(),
    employeeId: z.string().uuid(),
    completionStatus: z.enum(["ENROLLED", "IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED"]).default("ENROLLED"),
    scorePercent: z.coerce.number().min(0).max(100).nullable().optional(),
    certificateNo: z.string().trim().max(80).default(""),
    completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    costLak: z.string().trim().default("0.00")
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid training record payload" });
  try {
    const actor = await buildHrmActor(req);
    return res.status(201).json(await createTrainingRecord(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to record training participation");
  }
});
hrmRouter.get("/welfare", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listWelfareRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list welfare requests");
  }
});
hrmRouter.post("/welfare", requireAuth, async (req, res) => {
  const parsed = z.object({
    employeeId: z.string().uuid(),
    benefitType: z.enum(["MEDICAL", "HOUSING", "EDUCATION", "EMERGENCY_GRANT", "UNIFORM", "BEREAVEMENT"]),
    amountLak: z.string().trim().min(1).max(30),
    requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    description: z.string().trim().min(3).max(1e3)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid welfare request payload" });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "INTERNAL_AUDITOR") {
      return res.status(403).json({ code: "DENY_SOD_AUDITOR_READ_ONLY", error: "Internal Auditor is read-only." });
    }
    if (actor.roleCode === "SUPER_ADMIN") {
      return res.status(403).json({ code: "DENY_SOD_SUPER_ADMIN_ISOLATION", error: "IT Admin cannot submit employee welfare requests." });
    }
    return res.status(201).json(await createWelfareRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to submit welfare request");
  }
});
hrmRouter.post("/welfare/:id/decide", requireAuth, async (req, res) => {
  const parsed = z.object({
    status: z.enum(["APPROVED", "REJECTED", "DISBURSED"]),
    reason: z.string().trim().min(3).max(500)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Decision status and reason are required." });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getWelfareRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Welfare request not found" });
    const authz = canApproveHrmRequest(actor, existing);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(await decideWelfareRequest(actor, existing.id, parsed.data.status, parsed.data.reason));
  } catch (error) {
    return handleHrmError(res, error, "Failed to decide welfare request");
  }
});
hrmRouter.get("/business-trips", requireAuth, async (req, res) => {
  try {
    const actor = await buildHrmActor(req);
    return res.json(await listBusinessTripRequests(actor));
  } catch (error) {
    return handleHrmError(res, error, "Failed to list business trips");
  }
});
hrmRouter.post("/business-trips", requireAuth, async (req, res) => {
  const parsed = z.object({
    employeeId: z.string().uuid(),
    destination: z.string().trim().min(2).max(200),
    purpose: z.string().trim().min(3).max(1e3),
    departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    estimatedExpenseLak: z.string().trim().default("0.00"),
    perDiemLak: z.string().trim().default("0.00"),
    transportMode: z.enum(["COMPANY_VEHICLE", "AIR", "TRAIN", "PERSONAL_VEHICLE", "BUS"]).default("COMPANY_VEHICLE")
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid business trip payload" });
  try {
    const actor = await buildHrmActor(req);
    if (actor.roleCode === "INTERNAL_AUDITOR") {
      return res.status(403).json({ code: "DENY_SOD_AUDITOR_READ_ONLY", error: "Internal Auditor is read-only." });
    }
    if (actor.roleCode === "SUPER_ADMIN") {
      return res.status(403).json({ code: "DENY_SOD_SUPER_ADMIN_ISOLATION", error: "IT Admin cannot submit employee business trip requests." });
    }
    return res.status(201).json(await createBusinessTripRequest(actor, parsed.data));
  } catch (error) {
    return handleHrmError(res, error, "Failed to submit business trip request");
  }
});
hrmRouter.post("/business-trips/:id/decide", requireAuth, async (req, res) => {
  const parsed = z.object({
    status: z.enum(["APPROVED", "REJECTED", "COMPLETED"]),
    reason: z.string().trim().min(3).max(500),
    actualExpenseLak: z.string().trim().optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Decision status and reason are required." });
  try {
    const actor = await buildHrmActor(req);
    const existing = await getBusinessTripRequestById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Business trip request not found" });
    const authz = canApproveHrmRequest(actor, existing);
    if (!authz.allowed) return res.status(403).json({ code: authz.code, error: authz.reason });
    return res.json(
      await decideBusinessTripRequest(actor, existing.id, parsed.data.status, parsed.data.reason, parsed.data.actualExpenseLak)
    );
  } catch (error) {
    return handleHrmError(res, error, "Failed to decide business trip request");
  }
});
var VALID_REPORTS = [
  "EMPLOYEE_DIRECTORY",
  "HEADCOUNT_DEPT_OFFICE",
  "CONTRACT_EXPIRATION",
  "DAILY_ATTENDANCE",
  "MONTHLY_ATTENDANCE_SUMMARY",
  "LATE_ABSENCE_REPORT",
  "LEAVE_BALANCE_REPORT",
  "LEAVE_USAGE_REPORT",
  "OVERTIME_SUMMARY_REPORT",
  "MONTHLY_PAYROLL_SUMMARY",
  "PAYROLL_TAX_SSO_REPORT",
  "TRAINING_PARTICIPATION_REPORT",
  "WELFARE_DISBURSEMENT_REPORT",
  "BUSINESS_TRIP_EXPENSE_REPORT"
];
hrmRouter.get("/reports/:reportCode", requireAuth, async (req, res) => {
  const parsedCode = z.enum(VALID_REPORTS).safeParse(req.params.reportCode);
  if (!parsedCode.success) {
    return res.status(400).json({ code: "INVALID_REPORT_CODE", error: "Unknown HRM report code." });
  }
  if (parsedCode.data === "MONTHLY_PAYROLL_SUMMARY" || parsedCode.data === "PAYROLL_TAX_SSO_REPORT") {
    const payrollGate = evaluateFeatureGate("payroll");
    if (!payrollGate.allowed) {
      return res.status(503).json({
        code: payrollGate.code,
        feature: payrollGate.feature,
        environment: payrollGate.appEnv,
        error: payrollGate.reason,
        correlationId: res.getHeader("X-Correlation-Id")
      });
    }
  }
  try {
    const actor = await buildHrmActor(req);
    const isExport = req.query.export === "1";
    const authz = canAccessHrmReport(actor, parsedCode.data, isExport);
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    const report = await generateHrmReport(
      actor,
      parsedCode.data,
      {
        officeId: typeof req.query.officeId === "string" && req.query.officeId ? req.query.officeId : null,
        departmentId: typeof req.query.departmentId === "string" && req.query.departmentId ? req.query.departmentId : null,
        employeeId: typeof req.query.employeeId === "string" && req.query.employeeId ? req.query.employeeId : null,
        status: typeof req.query.status === "string" && req.query.status ? req.query.status : null,
        dateFrom: typeof req.query.dateFrom === "string" && req.query.dateFrom ? req.query.dateFrom : null,
        dateTo: typeof req.query.dateTo === "string" && req.query.dateTo ? req.query.dateTo : null,
        periodId: typeof req.query.periodId === "string" && req.query.periodId ? req.query.periodId : null
      },
      isExport
    );
    return res.json(report);
  } catch (error) {
    return handleHrmError(res, error, "Failed to generate HRM report");
  }
});

// server.ts
var __filename2 = fileURLToPath2(import.meta.url);
var __dirname2 = path4.dirname(__filename2);
var VALID_ROLE_CODES = ROLE_DEFINITIONS.map((r) => r.code);
var uuidSchema = z2.string().uuid();
var AUDIT_READ_ROLES = [
  "EXECUTIVE_MD",
  "INTERNAL_AUDITOR",
  "SUPER_ADMIN",
  "HR_MANAGER",
  "FINANCE_MANAGER"
];
var USER_DIRECTORY_READ_ROLES = [
  "EXECUTIVE_MD",
  "SUPER_ADMIN",
  "HR_MANAGER",
  "INTERNAL_AUDITOR"
];
var readRateLimiter = createRateLimiter({ windowMs: 6e4, maxRequests: 300 });
var mutationRateLimiter = createRateLimiter({ windowMs: 6e4, maxRequests: 80 });
var vaultUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: DEFAULT_VAULT_MAX_FILE_BYTES + 1024,
    files: 1
  }
});
function sendSafeServerError(res, error, fallbackMessage) {
  const errCode = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const errMsg = error instanceof Error ? error.message : fallbackMessage;
  const correlationId = res.getHeader("X-Correlation-Id");
  if (errCode === "MFA_RATE_LIMITED") {
    const retryAfter = typeof error === "object" && error !== null && "retryAfterSeconds" in error ? Number(error.retryAfterSeconds) || 60 : 60;
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json({
      code: "MFA_RATE_LIMITED",
      error: errMsg,
      retryAfterSeconds: retryAfter,
      correlationId
    });
  }
  if (errCode === "AUTH_REAUTH_REQUIRED" || errCode === "MFA_CURRENT_VERIFICATION_REQUIRED" || errCode === "MFA_DISABLED_BY_ADMIN" || errCode === "DENY_SELF_MFA_RESET" || errCode === "VAULT_INFECTED_RELEASE_BLOCKED") {
    return res.status(403).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === "DB_UNIQUE_VIOLATION" || errCode === "WORKFLOW_VERSION_CONFLICT" || errCode === "LAST_ADMIN_LOCKOUT_PREVENTED") {
    return res.status(409).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === "DB_FOREIGN_KEY_VIOLATION") {
    return res.status(400).json({ code: "DB_FOREIGN_KEY_VIOLATION", error: errMsg, correlationId });
  }
  if (errCode === "INVALID_MFA_CODE" || errCode === "MFA_NOT_ENROLLED" || errCode === "MFA_CODE_REPLAYED" || errCode === "INVALID_RECOVERY_CODE") {
    return res.status(400).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === "ENCRYPTION_KEY_UNAVAILABLE" || errCode === "ENCRYPTION_KEY_INVALID" || errCode === "STORAGE_SERVICE_UNAVAILABLE") {
    return res.status(503).json({ code: errCode, error: errMsg, correlationId });
  }
  if (errCode === "VAULT_CHECKSUM_MISMATCH") {
    return res.status(500).json({ code: "VAULT_CHECKSUM_MISMATCH", error: errMsg, correlationId });
  }
  return res.status(500).json({ code: "INTERNAL_SERVER_ERROR", error: fallbackMessage, correlationId });
}
function validateUuidParam(paramName = "id") {
  return (req, res, next) => {
    const raw = req.params[paramName];
    if (!uuidSchema.safeParse(raw).success) {
      return res.status(400).json({ code: "INVALID_UUID", error: `Invalid identifier format for ${paramName}` });
    }
    return next();
  };
}
var officeCreateSchema = z2.object({
  code: z2.string().trim().min(2).max(30),
  nameLo: z2.string().trim().min(2).max(200),
  nameEn: z2.string().trim().min(2).max(200),
  provinceLo: z2.string().trim().min(2).max(120),
  provinceEn: z2.string().trim().min(2).max(120),
  addressLo: z2.string().trim().max(300).default(""),
  addressEn: z2.string().trim().max(300).default(""),
  roleSummaryLo: z2.string().trim().max(400).default(""),
  roleSummaryEn: z2.string().trim().max(400).default("")
});
var departmentCreateSchema = z2.object({
  code: z2.string().trim().min(2).max(30),
  nameLo: z2.string().trim().min(2).max(200),
  nameEn: z2.string().trim().min(2).max(200),
  focusLo: z2.string().trim().max(400).default(""),
  focusEn: z2.string().trim().max(400).default(""),
  headcountTarget: z2.coerce.number().int().min(1).max(500),
  officeId: z2.string().uuid().nullable().optional()
});
var employeeCreateSchema = z2.object({
  employeeCode: z2.string().trim().min(3).max(30),
  fullNameLo: z2.string().trim().min(2).max(160),
  fullNameEn: z2.string().trim().min(2).max(160),
  email: z2.string().trim().email(),
  phone: z2.string().trim().max(40).default(""),
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  positionLo: z2.string().trim().min(2).max(160),
  positionEn: z2.string().trim().min(2).max(160),
  employmentType: z2.enum(["FULL_TIME", "CONTRACT", "PROBATION"]).default("FULL_TIME"),
  reportingManagerId: z2.string().uuid().nullable().optional(),
  hireDate: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});
var employeeTransferSchema = z2.object({
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  positionLo: z2.string().trim().min(2).max(160),
  positionEn: z2.string().trim().min(2).max(160),
  reportingManagerId: z2.string().uuid().nullable().optional(),
  effectiveDate: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z2.string().trim().min(5).max(500)
});
var workflowCreateSchema = z2.object({
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  moduleCode: z2.enum(["HR_LEAVE", "PROCUREMENT_PR", "EXPENSE_CLAIM", "EMPLOYEE_TRANSFER", "FLY_ASH_DISPATCH"]),
  titleLo: z2.string().trim().min(3).max(220),
  titleEn: z2.string().trim().min(3).max(220),
  description: z2.string().trim().max(1e3).default(""),
  amountLak: z2.string().trim().nullable().optional(),
  currentApproverRole: z2.enum(VALID_ROLE_CODES).default("DEPT_MANAGER")
});
var workflowTransitionSchema = z2.object({
  action: z2.enum(["SUBMIT", "CLAIM_REVIEW", "APPROVE", "RETURN", "REJECT", "RESUBMIT", "CANCEL", "COMPLETE"]),
  reason: z2.string().trim().max(500).optional()
});
var userPreRegisterSchema = z2.object({
  email: z2.string().trim().email().max(200),
  displayName: z2.string().trim().min(2).max(160),
  roleCode: z2.enum(VALID_ROLE_CODES),
  officeId: z2.string().uuid().nullable(),
  departmentId: z2.string().uuid().nullable()
});
var userRoleUpdateSchema = z2.object({
  roleCode: z2.enum(VALID_ROLE_CODES),
  officeId: z2.string().uuid().nullable(),
  departmentId: z2.string().uuid().nullable(),
  status: z2.enum(["ACTIVE", "INACTIVE"]).optional()
});
var mfaSetupSchema = z2.object({
  currentTotpCode: z2.string().trim().regex(/^\d{6}$/).optional()
});
var mfaVerifySchema = z2.object({
  code: z2.string().trim().regex(/^\d{6}$/, "MFA code must be a 6-digit number")
});
var mfaRecoverySchema = z2.object({
  recoveryCode: z2.string().trim().min(10).max(40)
});
var adminMfaResetSchema = z2.object({
  reason: z2.string().trim().min(5).max(300).default("Administrator security reset")
});
var orgSettingsSchema = z2.object({
  nameLo: z2.string().trim().min(2).max(200),
  nameEn: z2.string().trim().min(2).max(200),
  defaultLanguage: z2.enum(["lo", "en"]),
  secondaryLanguage: z2.enum(["lo", "en"]),
  timezone: z2.string().trim().min(3).max(64),
  currency: z2.enum(["LAK", "USD", "THB"]),
  targetHeadcount: z2.coerce.number().int().min(1).max(1e4),
  taxConfigJson: z2.object({
    vatRatePercent: z2.coerce.number().min(0).max(50),
    ssoEmployeePercent: z2.coerce.number().min(0).max(30),
    ssoEmployerPercent: z2.coerce.number().min(0).max(30),
    payrollCutoffDay: z2.coerce.number().int().min(1).max(31),
    dateFormat: z2.string().trim().min(6).max(20),
    workingHoursPerDay: z2.coerce.number().min(4).max(16),
    pitBracketsLak: z2.array(
      z2.object({
        upToLak: z2.number().nullable(),
        ratePercent: z2.number().min(0).max(60)
      })
    )
  })
});
var correspondenceCreateSchema = z2.object({
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  direction: z2.enum(["INCOMING", "OUTGOING"]),
  subjectLo: z2.string().trim().min(3).max(260),
  subjectEn: z2.string().trim().min(3).max(260),
  senderOrg: z2.string().trim().min(2).max(200),
  recipientOrg: z2.string().trim().min(2).max(200),
  referenceNo: z2.string().trim().max(80).default(""),
  priority: z2.enum(["NORMAL", "URGENT", "CONFIDENTIAL"]).default("NORMAL"),
  documentDate: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  assignedToName: z2.string().trim().max(160).default(""),
  summary: z2.string().trim().max(1500).default("")
});
var correspondenceStatusSchema = z2.object({
  status: z2.enum(["REGISTERED", "IN_REVIEW", "DISPATCHED", "ARCHIVED"])
});
var vaultDocCreateSchema = z2.object({
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  titleLo: z2.string().trim().min(3).max(240),
  titleEn: z2.string().trim().min(3).max(240),
  category: z2.enum(["POLICY", "CONTRACT", "FINANCE", "HR", "OPERATIONS", "AUDIT"]).default("POLICY"),
  classification: z2.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).default("INTERNAL"),
  fileName: z2.string().trim().min(3).max(220),
  mimeType: z2.string().trim().min(3).max(120).default("application/pdf"),
  fileSizeBytes: z2.coerce.number().int().min(0).max(2e8).default(0),
  description: z2.string().trim().max(1500).default(""),
  retentionUntil: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
});
var vaultUploadMetaSchema = z2.object({
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  titleLo: z2.string().trim().min(3).max(240),
  titleEn: z2.string().trim().min(3).max(240),
  category: z2.enum(["POLICY", "CONTRACT", "FINANCE", "HR", "OPERATIONS", "AUDIT"]).default("POLICY"),
  classification: z2.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).default("INTERNAL"),
  description: z2.string().trim().max(1500).default(""),
  retentionUntil: z2.string().trim().optional().transform((v) => v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
});
var vaultDocUpdateSchema = z2.object({
  classification: z2.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).optional(),
  description: z2.string().trim().max(1500).optional(),
  retentionUntil: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: z2.enum(["ACTIVE", "ARCHIVED"]).optional()
});
var vaultDownloadTokenSchema = z2.object({
  disposition: z2.enum(["attachment", "inline"]).default("attachment"),
  versionNumber: z2.coerce.number().int().min(1).optional()
});
var vaultQuarantineSchema = z2.object({
  quarantine: z2.boolean(),
  reason: z2.string().trim().min(3).max(400).default("Security review quarantine")
});
var safeUrlSchema = z2.string().trim().max(400).refine(
  (val) => val === "" || /^https:\/\//i.test(val),
  "Meeting URL must be empty or use https://"
);
var meetingActionItemSchema = z2.object({
  id: z2.string().trim().min(1).max(80),
  task: z2.string().trim().min(2).max(300),
  owner: z2.string().trim().min(1).max(140),
  dueDate: z2.string().trim().max(20).default(""),
  done: z2.boolean().default(false)
});
var meetingCreateSchema = z2.object({
  officeId: z2.string().uuid(),
  departmentId: z2.string().uuid(),
  titleLo: z2.string().trim().min(3).max(240),
  titleEn: z2.string().trim().min(3).max(240),
  meetingType: z2.enum(["EXECUTIVE", "DEPARTMENT", "PROJECT", "AUDIT", "OPERATIONS"]).default("DEPARTMENT"),
  scheduledStart: z2.string().trim().min(10).max(40),
  scheduledEnd: z2.string().trim().min(10).max(40),
  location: z2.string().trim().min(2).max(200),
  meetingUrl: safeUrlSchema.default(""),
  chairpersonName: z2.string().trim().min(2).max(160),
  attendeesText: z2.string().trim().max(600).default(""),
  agenda: z2.string().trim().max(2e3).default(""),
  minutes: z2.string().trim().max(4e3).default(""),
  actionItemsJson: z2.array(meetingActionItemSchema).max(50).default([])
});
var meetingUpdateSchema = z2.object({
  status: z2.enum(["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
  agenda: z2.string().trim().max(2e3).optional(),
  minutes: z2.string().trim().max(4e3).optional(),
  actionItemsJson: z2.array(meetingActionItemSchema).max(50).optional()
});
var notificationCreateSchema = z2.object({
  departmentId: z2.string().uuid().nullable().optional(),
  officeId: z2.string().uuid().nullable().optional(),
  category: z2.enum(["WORKFLOW", "CORRESPONDENCE", "DOCUMENT", "MEETING", "SECURITY", "SYSTEM"]).default("SYSTEM"),
  severity: z2.enum(["INFO", "WARNING", "URGENT"]).default("INFO"),
  titleLo: z2.string().trim().min(3).max(200),
  titleEn: z2.string().trim().min(3).max(200),
  messageLo: z2.string().trim().min(3).max(1e3),
  messageEn: z2.string().trim().min(3).max(1e3),
  targetRoute: z2.string().trim().min(2).max(60).default("notifications")
});
async function startServer() {
  const startupSecurity = assertStartupSecurityConfig();
  const isProd = startupSecurity.environment === "production";
  if (startupSecurity.warnings.length > 0 && !isProd) {
    console.warn(
      `[LHSE V3.2 Security] Non-production startup (${startupSecurity.environment}): ${startupSecurity.warnings.length} production readiness warning(s).`
    );
  }
  const app = express2();
  const port = Number(process.env.PORT) || 3e3;
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(attachCorrelationId);
  app.use(
    express2.json({
      limit: "1mb",
      verify: (req, _res, buf) => {
        req.rawBody = Buffer.from(buf);
      }
    })
  );
  app.use((req, res, next) => {
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
    const headers = buildProductionSecurityHeaders({
      isProduction: isProd,
      isHttps,
      trustedFrameAncestors: process.env.TRUSTED_FRAME_ANCESTORS
    });
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
    next();
  });
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store, private");
    res.setHeader("Pragma", "no-cache");
    const isMutation = req.method === "POST" || req.method === "PUT" || req.method === "PATCH" || req.method === "DELETE";
    const clientKey = `${req.ip || "unknown"}:${isMutation ? "mut" : "read"}`;
    const limitResult = isMutation ? mutationRateLimiter.consume(clientKey) : readRateLimiter.consume(clientKey);
    if (!limitResult.allowed) {
      res.setHeader("Retry-After", String(limitResult.retryAfterSeconds));
      return res.status(429).json({
        code: "RATE_LIMIT_EXCEEDED",
        error: "Too many requests. Please slow down and try again shortly.",
        correlationId: res.getHeader("X-Correlation-Id")
      });
    }
    if (isMutation) {
      const origin = req.headers.origin;
      const referer = req.headers.referer;
      const trustedOriginsCsv = process.env.TRUSTED_ORIGINS;
      const effectiveHost = isProd || trustedOriginsCsv && trustedOriginsCsv.trim().length > 0 ? req.headers.host : req.headers["x-forwarded-host"] ?? req.headers.host;
      if (!isTrustedMutationOrigin(origin, effectiveHost, referer, trustedOriginsCsv)) {
        return res.status(403).json({
          code: "DENY_CSRF_ORIGIN",
          error: "Cross-origin state-changing API requests are blocked.",
          correlationId: res.getHeader("X-Correlation-Id")
        });
      }
    }
    return next();
  });
  app.get("/api/health", (_req, res) => {
    const featureGates = getFeatureGateSnapshot();
    const dbTransport = getDatabaseTransportStatus();
    res.json({
      ok: true,
      service: "lhse-smart-e-office",
      phase: "3.2",
      environment: featureGates.appEnv,
      startupConfigValid: startupSecurity.valid,
      featureGates,
      security: {
        revocation: getFirebaseRevocationPolicySummary(),
        encryption: getEncryptionKeyConfigurationStatus(),
        vault: getVaultInfrastructureStatus(),
        databaseTransport: {
          mode: dbTransport.mode,
          approvedForProduction: dbTransport.approvedForProduction,
          tlsEnabled: dbTransport.tlsEnabled,
          certificateVerificationEnforced: dbTransport.certificateVerificationEnforced,
          status: dbTransport.status
        }
      }
    });
  });
  app.get(
    "/api/security/status",
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (_req, res) => {
      try {
        const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
        const [vaultLive, kmsLive, auditRoleLive, revocationLive, zktecoDevices, zktecoAgentsList] = await Promise.all([
          checkVaultInfrastructureLive(),
          verifyKmsConnectivity(),
          inspectAuditDbRoleSeparation(),
          verifyFirebaseRevocationCapability(),
          listAttendanceDevices().catch(() => []),
          listZktecoAgents().catch(() => [])
        ]);
        const encCfg = getEncryptionKeyConfigurationStatus();
        const revocation = getFirebaseRevocationPolicySummary();
        const dbTransport = getDatabaseTransportStatus();
        const featureGates = getFeatureGateSnapshot();
        const zktecoConnected = zktecoDevices.filter((d) => d.connectivityStatus === "CONNECTED").length;
        const activeAgents = zktecoAgentsList.filter((a) => a.status === "ACTIVE" || a.status === "ROTATING").length;
        const kmsItemStatus = kmsLive.roundTripVerified && encCfg.allProductionDomainsConfigured ? "VERIFIED" : kmsLive.connected && encCfg.allProductionDomainsConfigured ? "CONNECTED" : kmsLive.configured || encCfg.configuredExternalKey ? "PARTIAL" : "BLOCKED";
        const dbTransportStatus = dbTransport.status;
        const items = [
          {
            id: "gcs-private-vault",
            category: "STORAGE",
            titleLo: "Google Cloud Storage \u0E84\u0EB1\u0E87\u0EC0\u0EAD\u0E81\u0EB0\u0EAA\u0EB2\u0E99\u0EAA\u0EC8\u0EA7\u0E99\u0E95\u0EBB\u0EA7",
            titleEn: "Private Google Cloud Storage Vault Bucket",
            status: vaultLive.gcsStatus,
            detail: vaultLive.detail || `Active provider: ${vaultLive.activeStorageProvider}`,
            checkedAt,
            evidence: {
              activeStorageProvider: vaultLive.activeStorageProvider,
              gcsBucketConfigured: vaultLive.gcsBucketConfigured,
              gcsConnected: vaultLive.gcsConnected
            }
          },
          {
            id: "malware-scanner",
            category: "MALWARE",
            titleLo: "\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A\u0EAA\u0EB0\u0EC1\u0E81\u0E99\u0EC4\u0EA7\u0EA3\u0EB1\u0E94\u0E9E\u0EB2\u0E8D\u0E99\u0EAD\u0E81 (ClamAV / HTTP AV)",
            titleEn: "External Malware Scanning Engine (ClamAV / HTTP AV)",
            status: vaultLive.malwareScannerStatus,
            detail: vaultLive.externalAvConnected ? "External AV engine verified connected; only verified CLEAN files may be downloaded." : "External malware scanner is not provisioned/connected. Static binary checks active; unscanned files stay quarantined and blocked from download.",
            checkedAt,
            evidence: {
              externalAvConfigured: vaultLive.externalAvConfigured,
              externalAvConnected: vaultLive.externalAvConnected
            }
          },
          {
            id: "kms-and-domain-keys",
            category: "CRYPTO_KMS",
            titleLo: "Cloud KMS & \u0E81\u0EB2\u0E99\u0EC1\u0E8D\u0E81\u0E81\u0EB0\u0EC1\u0E88 7 \u0EC2\u0E94\u0EC0\u0EA1\u0E99 (MFA \xB7 HR Private \xB7 ZKTeco \xB7 Vault \xB7 Download \xB7 Session \xB7 Audit)",
            titleEn: "Google Cloud KMS Envelope Wrapping & 7-Domain Key Separation",
            status: kmsItemStatus,
            detail: `${kmsLive.detail} | Call-sites wired: MFA, HR Private Profile (hr_private), ZKTeco Agent Secret (zkteco_agent), Vault Binary. Domain keys configured: ${encCfg.domains.filter((d) => d.configured).length}/${encCfg.domains.length}.`,
            checkedAt,
            evidence: {
              kmsConfigured: kmsLive.configured,
              kmsConnected: kmsLive.connected,
              kmsRoundTripVerified: kmsLive.roundTripVerified,
              primaryKeyVersion: kmsLive.primaryKeyVersion,
              mode: encCfg.mode,
              domainCount: encCfg.domains.length
            }
          },
          {
            id: "session-binding-revocation",
            category: "AUTH_SESSION",
            titleLo: "\u0E81\u0EB2\u0E99\u0E9C\u0EB9\u0E81\u0EA1\u0EB1\u0E94 Session \u0E94\u0EC9\u0EA7\u0E8D HMAC & Live Firebase Revocation IAM Probe",
            titleEn: "HMAC Session Binding & Live Firebase Revocation Capability",
            status: revocationLive.status,
            detail: `${revocationLive.detail} | Production bypass allowed: ${revocation.productionBypassAllowed} (${revocation.persistentSessionStore}).`,
            checkedAt: revocationLive.checkedAt,
            evidence: {
              projectId: revocation.projectId,
              strictRequired: revocation.strictRequired,
              productionBypassAllowed: revocation.productionBypassAllowed,
              iamRevocationVerified: revocationLive.iamRevocationVerified,
              persistentSessionStore: revocation.persistentSessionStore
            }
          },
          {
            id: "database-transport-security",
            category: "DB_TRANSPORT",
            titleLo: "\u0E84\u0EA7\u0EB2\u0EA1\u0E9B\u0EAD\u0E94\u0EC4\u0E9E\u0E81\u0EB2\u0E99\u0EC0\u0E8A\u0EB7\u0EC8\u0EAD\u0EA1\u0E95\u0ECD\u0EC8 PostgreSQL (Cloud SQL Socket / Auth Proxy / Verified TLS)",
            titleEn: "PostgreSQL Transport Security (Cloud SQL Socket / Auth Proxy / Verified TLS)",
            status: dbTransportStatus,
            detail: dbTransport.detail,
            checkedAt,
            evidence: {
              mode: dbTransport.mode,
              tlsEnabled: dbTransport.tlsEnabled,
              rejectUnauthorized: dbTransport.certificateVerificationEnforced,
              approvedForProduction: dbTransport.approvedForProduction
            }
          },
          {
            id: "audit-db-role-separation",
            category: "AUDIT_DB",
            titleLo: "\u0E81\u0EB2\u0E99\u0EC1\u0E8D\u0E81\u0EAA\u0EB4\u0E94\u0E96\u0EB2\u0E99\u0E82\u0ECD\u0EC9\u0EA1\u0EB9\u0E99 Audit (Non-Owner Append-Only Role)",
            titleEn: "PostgreSQL Audit Table Role Separation",
            status: auditRoleLive.status,
            detail: auditRoleLive.detail,
            checkedAt: auditRoleLive.checkedAt,
            evidence: {
              runtimeRole: auditRoleLive.runtimeRole,
              auditTableOwner: auditRoleLive.auditTableOwner,
              runtimeIsSuperuser: auditRoleLive.runtimeIsSuperuser,
              inheritedRoles: auditRoleLive.inheritedRoles,
              canUpdateAuditLogs: auditRoleLive.canUpdateAuditLogs,
              canDeleteAuditLogs: auditRoleLive.canDeleteAuditLogs,
              canTruncateAuditLogs: auditRoleLive.canTruncateAuditLogs,
              immutableTriggersInstalled: auditRoleLive.immutableTriggersInstalled
            }
          },
          {
            id: "zkteco-k50-hardware",
            category: "ZKTECO",
            titleLo: "\u0EC0\u0E84\u0EB7\u0EC8\u0EAD\u0E87 ZKTeco K50 & Office-Scoped Signed Agents (VTE-HQ & HSA-OFFICE)",
            titleEn: "ZKTeco K50 Office-Local Biometric & Signed Collector Agents",
            status: zktecoConnected > 0 ? "CONNECTED" : "BLOCKED",
            detail: zktecoConnected > 0 ? `${zktecoConnected}/${zktecoDevices.length} office-local ZKTeco K50 terminals connected (${activeAgents} active signed collector agents).` : `Office-scoped canonical HMAC + nonce replay protection implemented (${zktecoDevices.length} devices, ${activeAgents} active signed agents); physical office LAN ZKTeco K50 connectivity is BLOCKED until local collector connects.`,
            checkedAt,
            evidence: {
              registeredDevices: zktecoDevices.length,
              connectedDevices: zktecoConnected,
              registeredAgents: zktecoAgentsList.length,
              activeAgents
            }
          },
          {
            id: "backup-restore-verification",
            category: "BACKUP_RESTORE",
            titleLo: "\u0E81\u0EB2\u0E99\u0E97\u0EBB\u0E94\u0EAA\u0EAD\u0E9A\u0EAA\u0EB3\u0EAE\u0EAD\u0E87 \u0EC1\u0EA5\u0EB0 \u0E81\u0EB9\u0EC9\u0E84\u0EB7\u0E99 Cloud SQL & GCS Vault",
            titleEn: "Cloud SQL Point-in-Time Recovery & GCS Backup Restore Drill",
            status: "BLOCKED",
            detail: "Automated Cloud SQL backup/restore drill and GCS object-versioning recovery verification have not yet been executed in target GCP production project.",
            checkedAt
          },
          {
            id: "phase3-feature-gates",
            category: "FEATURE_GATE",
            titleLo: "Server-Side Phase 3 Feature Gates (HRM \xB7 Payroll \xB7 ZKTeco)",
            titleEn: "Server-Side Phase 3 Feature Gates & Fail-Closed Production Guard",
            status: "VERIFIED",
            detail: `APP_ENV=${featureGates.appEnv} \xB7 HRM=${featureGates.gates.hrm.status} \xB7 PAYROLL=${featureGates.gates.payroll.status} \xB7 ZKTECO_AGENT=${featureGates.gates.zkteco_agent.status}. Production fails closed until PHASE2_UAT_APPROVED=true & PHASE3_UAT_APPROVED=true.`,
            checkedAt,
            evidence: {
              appEnv: featureGates.appEnv,
              hrm: featureGates.gates.hrm.status,
              payroll: featureGates.gates.payroll.status,
              zktecoAgent: featureGates.gates.zkteco_agent.status
            }
          },
          {
            id: "phase2-owner-uat",
            category: "UAT_GATE",
            titleLo: "\u0E81\u0EB2\u0E99\u0EA2\u0EB7\u0E99\u0EA2\u0EB1\u0E99 UAT \u0EC4\u0EA5\u0E8D\u0EB0 2 \u0EC2\u0E94\u0E8D\u0EC0\u0E88\u0EBB\u0EC9\u0EB2\u0E82\u0EAD\u0E87\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A (Live Google OAuth)",
            titleEn: "Phase 2 Owner Live Google OAuth UAT Gate",
            status: featureGates.phase2UatApproved ? "VERIFIED" : "PARTIAL",
            detail: featureGates.phase2UatApproved ? "APPROVED \u2014 Phase 2 Owner Live Google OAuth UAT sign-off enabled." : "PENDING \u2014 Requires human sign-in verification with real Google OAuth account and MFA authenticator.",
            checkedAt
          },
          {
            id: "phase3-staging-uat",
            category: "UAT_GATE",
            titleLo: "\u0E81\u0EB2\u0E99\u0E97\u0EBB\u0E94\u0EAA\u0EAD\u0E9A UAT \u0EC4\u0EA5\u0E8D\u0EB0 3 HRM & Payroll (Staging)",
            titleEn: "Phase 3 HRM, Attendance & Payroll Final UAT Gate",
            status: featureGates.phase3UatApproved ? "VERIFIED" : "IMPLEMENTED",
            detail: featureGates.phase3UatApproved ? "APPROVED \u2014 Phase 3 Final UAT sign-off enabled." : "PENDING \u2014 V3.2 release security hardening complete in staging; awaiting Owner Part A review and Phase 3 UAT sign-off before Phase 4.",
            checkedAt
          }
        ];
        const overallProductionReady = vaultLive.gcsConnected && vaultLive.externalAvConnected && kmsLive.roundTripVerified && encCfg.allProductionDomainsConfigured && revocationLive.iamRevocationVerified && dbTransport.approvedForProduction && auditRoleLive.trueDbImmutabilityEnforced && featureGates.phase2UatApproved && featureGates.phase3UatApproved;
        const snapshot = {
          version: "3.2.0-staging",
          environment: featureGates.appEnv,
          checkedAt,
          overallProductionReady,
          phase2OwnerUatStatus: featureGates.phase2UatApproved ? "APPROVED" : "PENDING",
          phase3StagingUatStatus: featureGates.phase3UatApproved ? "APPROVED" : "PENDING",
          items,
          featureGates,
          databaseTransport: {
            mode: dbTransport.mode,
            tlsEnabled: dbTransport.tlsEnabled,
            rejectUnauthorized: dbTransport.certificateVerificationEnforced,
            approvedForProduction: dbTransport.approvedForProduction,
            status: dbTransportStatus,
            detail: dbTransport.detail
          },
          auditDbRole: {
            runtimeRole: auditRoleLive.runtimeRole,
            expectedRuntimeRole: auditRoleLive.expectedRuntimeRole,
            auditTableOwner: auditRoleLive.auditTableOwner,
            runtimeIsOwner: auditRoleLive.runtimeIsOwner,
            runtimeIsSuperuser: auditRoleLive.runtimeIsSuperuser,
            inheritedRoles: auditRoleLive.inheritedRoles,
            canUpdateAuditLogs: auditRoleLive.canUpdateAuditLogs,
            canDeleteAuditLogs: auditRoleLive.canDeleteAuditLogs,
            canTruncateAuditLogs: auditRoleLive.canTruncateAuditLogs,
            canUpdateCheckpoints: auditRoleLive.canUpdateCheckpoints,
            canDeleteCheckpoints: auditRoleLive.canDeleteCheckpoints,
            immutableTriggersInstalled: auditRoleLive.immutableTriggersInstalled,
            trueDbImmutabilityEnforced: auditRoleLive.trueDbImmutabilityEnforced,
            status: auditRoleLive.status
          },
          cryptoDomains: encCfg.domains
        };
        return res.json(snapshot);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to evaluate live security status");
      }
    }
  );
  app.get("/api/me", requireAuth, async (req, res) => {
    try {
      const org = await getPrimaryOrganization();
      res.json({ user: req.dbUser, organization: org });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load profile");
    }
  });
  app.get("/api/auth/sessions", requireAuth, async (req, res) => {
    try {
      const sessions = await listUserSessions(req.dbUser.id);
      res.json(
        sessions.map((s) => ({
          ...s,
          isCurrent: s.id === req.dbUser.sessionId
        }))
      );
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list active sessions");
    }
  });
  app.post("/api/auth/logout", requireAuth, async (req, res) => {
    try {
      const actor = req.dbUser;
      await revokeSessionById(actor.sessionId, actor, "USER_LOGOUT", req.correlationId);
      await writeAuditLog({
        organizationId: actor.organizationId,
        officeId: actor.officeId,
        departmentId: actor.departmentId,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        module: "AUTH",
        action: "AUTH_LOGOUT",
        entityType: "user_sessions",
        entityId: actor.sessionId,
        summaryLo: `\u0EAD\u0EAD\u0E81\u0E88\u0EB2\u0E81\u0EA5\u0EB0\u0E9A\u0EBB\u0E9A \u0EC1\u0EA5\u0EB0 \u0E96\u0EAD\u0E99\u0EAA\u0EB4\u0E94 Session ${actor.sessionId.slice(0, 8)} \u0E82\u0EAD\u0E87 ${actor.email}`,
        summaryEn: `Signed out and persistently revoked session ${actor.sessionId.slice(0, 8)} for ${actor.email}`,
        metadataJson: { correlationId: req.correlationId }
      });
      return res.json({ signedOut: true, revokedSessionId: actor.sessionId });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to process logout");
    }
  });
  app.post("/api/auth/logout-all", requireAuth, async (req, res) => {
    try {
      const actor = req.dbUser;
      const [dbRevoked, upstream] = await Promise.all([
        revokeAllUserSessions(actor.id, actor, "USER_LOGOUT_ALL", req.correlationId),
        revokeFirebaseRefreshTokensIfAvailable(req.user.uid)
      ]);
      return res.json({
        signedOutAll: true,
        revokedCount: dbRevoked.revokedCount,
        revokedBefore: dbRevoked.revokedBefore,
        upstreamFirebaseRevoked: upstream.upstreamRevoked
      });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to revoke all sessions");
    }
  });
  app.post("/api/auth/sessions/:id/revoke", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const targetSession = await getSessionById(req.params.id);
      if (!targetSession) {
        return res.status(404).json({ error: "Session not found" });
      }
      const actor = req.dbUser;
      const isSelf = targetSession.userId === actor.id;
      const isAdmin = actor.roleCode === "EXECUTIVE_MD" || actor.roleCode === "SUPER_ADMIN";
      if (!isSelf && !isAdmin) {
        return res.status(403).json({
          code: "DENY_OWNERSHIP_MISMATCH",
          error: "Forbidden: you can only revoke your own sessions."
        });
      }
      const revoked = await revokeSessionById(
        targetSession.id,
        actor,
        isSelf ? "USER_REVOKED_SESSION" : "ADMIN_REVOKED_SESSION",
        req.correlationId
      );
      return res.json({ revoked: true, session: revoked });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to revoke session");
    }
  });
  app.post("/api/auth/sessions/rotate", requireAuth, async (req, res) => {
    try {
      const actor = req.dbUser;
      const { session: rotated, issuedBindingToken } = await rotatePersistentSession(
        actor.sessionId,
        actor,
        req.user?.auth_time ?? req.user?.iat ?? Math.floor(Date.now() / 1e3),
        req.ip || "unknown",
        String(req.headers["user-agent"] ?? ""),
        req.correlationId
      );
      res.setHeader("X-LHSE-Session-Id", rotated.id);
      res.setHeader("X-LHSE-Session-Token", issuedBindingToken);
      return res.json({ rotated: true, session: { ...rotated, isCurrent: true } });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to rotate session");
    }
  });
  app.get("/api/auth/mfa/status", requireAuth, (req, res) => {
    const u = req.dbUser;
    const enc = getEncryptionKeyConfigurationStatus();
    res.json({
      mfaState: u.mfaState,
      mfaEnabled: u.mfaEnabled,
      mfaVerified: u.mfaVerified,
      mfaVerifiedAt: u.mfaVerifiedAt,
      method: u.mfaMethod,
      sessionId: u.sessionId,
      sessionBound: true,
      stepUpVerified: u.stepUpVerified,
      stepUpExpiresAt: u.stepUpExpiresAt,
      encryptionMode: enc.mode
    });
  });
  app.post("/api/auth/mfa/setup", requireAuth, async (req, res) => {
    const parsed = mfaSetupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ code: "INVALID_MFA_CODE", error: "Invalid current MFA code format." });
    }
    try {
      const setup = await beginUserMfaSetup(req.dbUser, {
        tokenAuthTimeSec: req.user?.auth_time,
        currentTotpCode: parsed.data.currentTotpCode,
        correlationId: req.correlationId,
        ipAddress: req.ip || "unknown"
      });
      return res.json(setup);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to initialize MFA setup");
    }
  });
  app.post("/api/auth/mfa/verify", requireAuth, async (req, res) => {
    const parsed = mfaVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: "INVALID_MFA_CODE", error: "Please enter a valid 6-digit code." });
    }
    try {
      const result = await verifyUserMfaTotp(req.dbUser, {
        sessionId: req.dbUser.sessionId,
        code: parsed.data.code,
        ipAddress: req.ip || "unknown",
        correlationId: req.correlationId
      });
      return res.json({
        verified: true,
        user: result.user,
        sessionId: req.dbUser.sessionId,
        mfaVerifiedAt: result.verifiedAt,
        stepUpVerified: true,
        stepUpExpiresAt: new Date(Date.parse(result.verifiedAt) + 15 * 60 * 1e3).toISOString()
      });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to verify MFA code");
    }
  });
  app.post("/api/auth/mfa/recovery", requireAuth, async (req, res) => {
    const parsed = mfaRecoverySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: "INVALID_RECOVERY_CODE", error: "Please provide a valid MFA recovery code." });
    }
    try {
      const result = await recoverMfaWithCode(req.dbUser, {
        recoveryCode: parsed.data.recoveryCode,
        tokenAuthTimeSec: req.user?.auth_time,
        correlationId: req.correlationId,
        ipAddress: req.ip || "unknown"
      });
      await revokeFirebaseRefreshTokensIfAvailable(req.user.uid);
      return res.json(result);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to process MFA recovery");
    }
  });
  app.get("/api/dashboard", requireAuth, async (req, res) => {
    try {
      const actor = req.dbUser;
      const [data, unreadCount] = await Promise.all([
        getDashboardData(),
        countUnreadNotifications(actor.id)
      ]);
      const scopedEmployees = data.employees.filter((emp) => canReadEmployeeRecord(actor, emp).allowed);
      const scopedWorkflows = data.workflows.filter((wf) => canReadWorkflowRecord(actor, wf).allowed);
      const scopedAudits = AUDIT_READ_ROLES.includes(actor.roleCode) ? data.recentAudits : [];
      res.json({
        organization: data.organization,
        offices: data.offices,
        departments: data.departments,
        employees: scopedEmployees,
        workflows: scopedWorkflows,
        recentAudits: scopedAudits,
        usersCount: USER_DIRECTORY_READ_ROLES.includes(actor.roleCode) ? data.usersCount : 0,
        unreadNotificationsCount: unreadCount
      });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load dashboard");
    }
  });
  app.get("/api/offices", requireAuth, async (_req, res) => {
    try {
      res.json(await listOffices());
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list offices");
    }
  });
  app.post(
    "/api/offices",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
    async (req, res) => {
      const parsed = officeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid office payload", details: parsed.error.flatten() });
      }
      try {
        const created = await createOffice(req.dbUser, parsed.data);
        return res.status(201).json(created);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to create office");
      }
    }
  );
  app.patch(
    "/api/offices/:id",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
    async (req, res) => {
      const parsed = officeCreateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid office update payload" });
      }
      try {
        const updated = await updateOffice(req.params.id, req.dbUser, parsed.data);
        if (!updated) return res.status(404).json({ error: "Office not found" });
        return res.json(updated);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to update office");
      }
    }
  );
  app.delete(
    "/api/offices/:id",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN"]),
    async (req, res) => {
      try {
        const deleted = await deleteOffice(req.params.id, req.dbUser);
        if (!deleted) return res.status(404).json({ error: "Office not found" });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error) {
        if (error instanceof Error && error.message === "OFFICE_HAS_EMPLOYEES") {
          return res.status(409).json({
            error: "Cannot delete an office with active employee assignments. Transfer employees first."
          });
        }
        return sendSafeServerError(res, error, "Failed to delete office");
      }
    }
  );
  app.get("/api/departments", requireAuth, async (_req, res) => {
    try {
      res.json(await listDepartments());
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list departments");
    }
  });
  app.post(
    "/api/departments",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
    async (req, res) => {
      const parsed = departmentCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid department payload", details: parsed.error.flatten() });
      }
      try {
        const created = await createDepartment(req.dbUser, parsed.data);
        return res.status(201).json(created);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to create department");
      }
    }
  );
  app.patch(
    "/api/departments/:id",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "SUPER_ADMIN"]),
    async (req, res) => {
      const parsed = departmentCreateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid department update payload" });
      }
      try {
        const updated = await updateDepartment(req.params.id, req.dbUser, parsed.data);
        if (!updated) return res.status(404).json({ error: "Department not found" });
        return res.json(updated);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to update department");
      }
    }
  );
  app.delete(
    "/api/departments/:id",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN"]),
    async (req, res) => {
      try {
        const deleted = await deleteDepartment(req.params.id, req.dbUser);
        if (!deleted) return res.status(404).json({ error: "Department not found" });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error) {
        if (error instanceof Error && error.message === "DEPARTMENT_HAS_EMPLOYEES") {
          return res.status(409).json({
            error: "Cannot delete a department with assigned employees. Reassign employees first."
          });
        }
        return sendSafeServerError(res, error, "Failed to delete department");
      }
    }
  );
  app.get("/api/employees", requireAuth, async (req, res) => {
    try {
      const all = await listEmployees();
      const actor = req.dbUser;
      const scoped = all.filter((emp) => canReadEmployeeRecord(actor, emp).allowed);
      res.json(scoped);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list employees");
    }
  });
  app.get("/api/employees/:id/assignments", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const employee = await getEmployeeById(req.params.id);
      if (!employee) {
        return res.status(404).json({ error: "Employee not found" });
      }
      const access = canReadEmployeeRecord(req.dbUser, employee);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await getEmployeeAssignments(req.params.id));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load assignment history");
    }
  });
  app.post(
    "/api/employees",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "HR_OFFICER"]),
    async (req, res) => {
      const parsed = employeeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid employee payload", details: parsed.error.flatten() });
      }
      try {
        const created = await createEmployee(req.dbUser, {
          ...parsed.data,
          reportingManagerId: parsed.data.reportingManagerId ?? null
        });
        return res.status(201).json(created);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to create employee");
      }
    }
  );
  app.post(
    "/api/employees/:id/transfer",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "HR_OFFICER"]),
    async (req, res) => {
      const parsed = employeeTransferSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid transfer payload", details: parsed.error.flatten() });
      }
      if (parsed.data.reportingManagerId && parsed.data.reportingManagerId === req.params.id) {
        return res.status(400).json({
          code: "INVALID_MANAGER_CYCLE",
          error: "An employee cannot be assigned as their own reporting manager."
        });
      }
      try {
        const current = await getEmployeeById(req.params.id);
        if (!current) return res.status(404).json({ error: "Employee not found" });
        const check = validateTransferInput({
          currentOfficeId: current.officeId,
          currentDepartmentId: current.departmentId,
          currentPositionLo: current.positionLo,
          currentPositionEn: current.positionEn,
          currentReportingManagerId: current.reportingManagerId,
          nextOfficeId: parsed.data.officeId,
          nextDepartmentId: parsed.data.departmentId,
          nextPositionLo: parsed.data.positionLo,
          nextPositionEn: parsed.data.positionEn,
          nextReportingManagerId: parsed.data.reportingManagerId ?? null,
          effectiveDate: parsed.data.effectiveDate,
          reason: parsed.data.reason
        });
        if (!check.valid || !check.changeType) {
          return res.status(400).json({ error: check.errorEn, errorLo: check.errorLo });
        }
        const result = await transferEmployee(req.params.id, req.dbUser, {
          officeId: parsed.data.officeId,
          departmentId: parsed.data.departmentId,
          positionLo: parsed.data.positionLo,
          positionEn: parsed.data.positionEn,
          reportingManagerId: parsed.data.reportingManagerId ?? null,
          changeType: check.changeType,
          effectiveDate: parsed.data.effectiveDate,
          reason: parsed.data.reason
        });
        return res.json(result);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to record transfer");
      }
    }
  );
  app.delete(
    "/api/employees/:id",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER"]),
    async (req, res) => {
      try {
        const deleted = await deleteEmployee(req.params.id, req.dbUser);
        if (!deleted) return res.status(404).json({ error: "Employee not found" });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to delete employee");
      }
    }
  );
  app.get("/api/workflows", requireAuth, async (req, res) => {
    try {
      const all = await listWorkflowRequests();
      const actor = req.dbUser;
      const scoped = all.filter((wf) => canReadWorkflowRecord(actor, wf).allowed);
      res.json(scoped);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list workflow requests");
    }
  });
  app.get("/api/workflows/:id/actions", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const existing = await getWorkflowRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Workflow request not found" });
      const access = canReadWorkflowRecord(req.dbUser, existing);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await listApprovalActions(req.params.id));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load workflow timeline");
    }
  });
  app.post("/api/workflows", requireAuth, async (req, res) => {
    const parsed = workflowCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid workflow request", details: parsed.error.flatten() });
    }
    const scopeCheck = canCreateWorkflowForScope(req.dbUser, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
      currentApproverRole: parsed.data.currentApproverRole
    });
    if (!scopeCheck.allowed) {
      return res.status(403).json({ code: scopeCheck.code, error: scopeCheck.reason });
    }
    const lakCheck = validateLakAmount(parsed.data.amountLak);
    if (!lakCheck.valid) {
      return res.status(400).json({ error: "Amount must be a non-negative LAK decimal (max 2 decimals)." });
    }
    try {
      const created = await createWorkflowRequest(req.dbUser, {
        officeId: parsed.data.officeId,
        departmentId: parsed.data.departmentId,
        moduleCode: parsed.data.moduleCode,
        titleLo: parsed.data.titleLo,
        titleEn: parsed.data.titleEn,
        description: parsed.data.description,
        amountLak: lakCheck.normalized,
        currentApproverRole: parsed.data.currentApproverRole
      });
      await notifyScopedUsers({
        organizationId: created.organizationId,
        officeId: created.officeId,
        departmentId: created.departmentId,
        category: "WORKFLOW",
        severity: "INFO",
        titleLo: `\u0E84\u0EB3\u0E82\u0ECD\u0EAD\u0EB0\u0E99\u0EB8\u0EA1\u0EB1\u0E94\u0EC3\u0EDD\u0EC8 ${created.requestCode}`,
        titleEn: `New Approval Request ${created.requestCode}`,
        messageLo: `${req.dbUser.displayName} \u0EC4\u0E94\u0EC9\u0EAA\u0EBB\u0EC8\u0E87\u0E84\u0EB3\u0E82\u0ECD: ${created.titleLo}`,
        messageEn: `${req.dbUser.displayName} submitted: ${created.titleEn}`,
        targetRoute: "workflows",
        entityType: "workflow_requests",
        entityId: created.id,
        actorUserId: req.dbUser.id
      });
      return res.status(201).json(created);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to create workflow request");
    }
  });
  app.post("/api/workflows/:id/transition", requireAuth, validateUuidParam("id"), async (req, res) => {
    const parsed = workflowTransitionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid workflow transition payload" });
    }
    try {
      const existing = await getWorkflowRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Workflow request not found" });
      const scopeAndAuth = canActOnWorkflowRecord(
        req.dbUser,
        existing,
        parsed.data.action
      );
      if (!scopeAndAuth.allowed) {
        return res.status(403).json({
          code: scopeAndAuth.code,
          error: scopeAndAuth.reason
        });
      }
      const check = validateServerWorkflowAction({
        role: req.dbUser.roleCode,
        actorUserId: req.dbUser.id,
        requesterUserId: existing.requesterUserId,
        currentStatus: existing.status,
        action: parsed.data.action,
        reason: parsed.data.reason,
        mfaVerified: req.dbUser.mfaVerified
      });
      if (!check.allowed || !check.nextStatus) {
        return res.status(403).json({
          code: check.code,
          error: check.messageEn,
          errorLo: check.messageLo
        });
      }
      const updated = await updateWorkflowRequestStatus(
        req.params.id,
        req.dbUser,
        existing.status,
        check.nextStatus,
        parsed.data.action,
        parsed.data.reason,
        existing.version
      );
      if (updated && existing.requesterUserId) {
        await createNotification({
          organizationId: updated.organizationId,
          officeId: updated.officeId,
          departmentId: updated.departmentId,
          recipientUserId: existing.requesterUserId,
          category: "WORKFLOW",
          severity: check.nextStatus === "REJECTED" ? "WARNING" : "INFO",
          titleLo: `\u0E84\u0EB3\u0E82\u0ECD ${updated.requestCode} \u2192 ${check.nextStatus}`,
          titleEn: `Request ${updated.requestCode} \u2192 ${check.nextStatus}`,
          messageLo: `${req.dbUser.displayName} \u0EC4\u0E94\u0EC9\u0E94\u0EB3\u0EC0\u0E99\u0EB5\u0E99\u0E81\u0EB2\u0E99 ${parsed.data.action} \u0E95\u0ECD\u0EC8\u0E84\u0EB3\u0E82\u0ECD\u0E82\u0EAD\u0E87\u0E97\u0EC8\u0EB2\u0E99.`,
          messageEn: `${req.dbUser.displayName} performed ${parsed.data.action} on your request.`,
          targetRoute: "workflows",
          entityType: "workflow_requests",
          entityId: updated.id,
          actorUserId: req.dbUser.id
        }).catch(() => void 0);
      }
      return res.json(updated);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to transition workflow request");
    }
  });
  app.delete(
    "/api/workflows/:id",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "DEPT_MANAGER", "HR_MANAGER", "FINANCE_MANAGER"]),
    async (req, res) => {
      try {
        const existing = await getWorkflowRequestById(req.params.id);
        if (!existing) return res.status(404).json({ error: "Workflow request not found" });
        const access = canReadWorkflowRecord(req.dbUser, existing);
        if (!access.allowed) {
          return res.status(403).json({ code: access.code, error: access.reason });
        }
        const deleted = await deleteWorkflowRequest(req.params.id, req.dbUser);
        if (!deleted) return res.status(404).json({ error: "Workflow request not found" });
        return res.json({ deleted: true, id: deleted.id });
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to delete workflow request");
      }
    }
  );
  app.get(
    "/api/users",
    requireAuth,
    requireRoles(USER_DIRECTORY_READ_ROLES, { allowAuditorRead: true }),
    async (_req, res) => {
      try {
        res.json(await listUsers());
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to list users");
      }
    }
  );
  app.post(
    "/api/users",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN", "HR_MANAGER"]),
    requireStepUpMfa("pre-registering enterprise accounts"),
    async (req, res) => {
      const parsed = userPreRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid user pre-registration payload", details: parsed.error.flatten() });
      }
      const authz = validateRoleChangeAuthorization({
        actorUserId: req.dbUser.id,
        actorRole: req.dbUser.roleCode,
        targetUserId: "new-user",
        targetCurrentRole: "EMPLOYEE",
        nextRole: parsed.data.roleCode
      });
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      try {
        const created = await preRegisterAuthorizedUser(req.dbUser, parsed.data);
        return res.status(201).json(created);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to pre-register user");
      }
    }
  );
  app.patch(
    "/api/users/:id/role",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN", "HR_MANAGER"]),
    requireStepUpMfa("changing user roles or account status"),
    async (req, res) => {
      const parsed = userRoleUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid user role payload" });
      }
      try {
        const target = await getUserById(req.params.id);
        if (!target) return res.status(404).json({ error: "User not found" });
        const authz = validateRoleChangeAuthorization({
          actorUserId: req.dbUser.id,
          actorRole: req.dbUser.roleCode,
          targetUserId: target.id,
          targetCurrentRole: target.roleCode,
          nextRole: parsed.data.roleCode
        });
        if (!authz.allowed) {
          return res.status(403).json({ code: authz.code, error: authz.reason });
        }
        const updated = await updateUserRoleAndScope(req.params.id, req.dbUser, parsed.data);
        if (!updated) return res.status(404).json({ error: "User not found" });
        if (parsed.data.status === "INACTIVE" && target.uid && !target.uid.startsWith("pending:")) {
          await revokeFirebaseRefreshTokensIfAvailable(target.uid);
        }
        return res.json(updated);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to update user role");
      }
    }
  );
  app.post(
    "/api/users/:id/mfa-reset",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN"]),
    requireStepUpMfa("resetting user MFA"),
    async (req, res) => {
      const parsed = adminMfaResetSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Please provide a valid MFA reset reason." });
      }
      try {
        const result = await adminResetUserMfa(req.params.id, req.dbUser, {
          reason: parsed.data.reason,
          correlationId: req.correlationId,
          ipAddress: req.ip || "unknown"
        });
        if (!result) return res.status(404).json({ error: "User not found" });
        if (result.targetUid && !result.targetUid.startsWith("pending:")) {
          await revokeFirebaseRefreshTokensIfAvailable(result.targetUid);
        }
        return res.json(result);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to reset user MFA");
      }
    }
  );
  app.post(
    "/api/users/:id/revoke-sessions",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN"]),
    requireStepUpMfa("revoking user sessions"),
    async (req, res) => {
      try {
        const target = await getUserById(req.params.id);
        if (!target) return res.status(404).json({ error: "User not found" });
        const dbRes = await revokeAllUserSessions(target.id, req.dbUser, "ADMIN_FORCE_LOGOUT", req.correlationId);
        let upstreamRevoked = false;
        if (target.uid && !target.uid.startsWith("pending:")) {
          const up = await revokeFirebaseRefreshTokensIfAvailable(target.uid);
          upstreamRevoked = up.upstreamRevoked;
        }
        return res.json({ ...dbRes, upstreamFirebaseRevoked: upstreamRevoked });
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to revoke user sessions");
      }
    }
  );
  app.get("/api/correspondence", requireAuth, async (req, res) => {
    try {
      const all = await listCorrespondence();
      const actor = req.dbUser;
      res.json(all.filter((rec) => canReadCorrespondenceRecord(actor, rec).allowed));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list correspondence records");
    }
  });
  app.post("/api/correspondence", requireAuth, async (req, res) => {
    const parsed = correspondenceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid correspondence payload", details: parsed.error.flatten() });
    }
    const authz = canMutateCorrespondenceRecord(req.dbUser, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId
    });
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    try {
      const created = await createCorrespondence(req.dbUser, {
        ...parsed.data,
        dueDate: parsed.data.dueDate ?? null
      });
      await notifyScopedUsers({
        organizationId: created.organizationId,
        officeId: created.officeId,
        departmentId: created.departmentId,
        category: "CORRESPONDENCE",
        severity: created.priority === "URGENT" ? "URGENT" : "INFO",
        titleLo: `\u0EDC\u0EB1\u0E87\u0EAA\u0EB7 ${created.documentNo} (${created.direction})`,
        titleEn: `${created.direction} Correspondence ${created.documentNo}`,
        messageLo: `${created.subjectLo} \u2014 ${created.senderOrg} \u2192 ${created.recipientOrg}`,
        messageEn: `${created.subjectEn} \u2014 ${created.senderOrg} \u2192 ${created.recipientOrg}`,
        targetRoute: "correspondence",
        entityType: "correspondence_records",
        entityId: created.id,
        actorUserId: req.dbUser.id
      });
      return res.status(201).json(created);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to register correspondence");
    }
  });
  app.patch("/api/correspondence/:id/status", requireAuth, validateUuidParam("id"), async (req, res) => {
    const parsed = correspondenceStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid correspondence status payload" });
    }
    try {
      const existing = await getCorrespondenceById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Correspondence record not found" });
      const authz = canMutateCorrespondenceRecord(req.dbUser, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const updated = await updateCorrespondenceStatus(req.params.id, req.dbUser, parsed.data.status);
      return res.json(updated);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to update correspondence status");
    }
  });
  app.delete("/api/correspondence/:id", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const existing = await getCorrespondenceById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Correspondence record not found" });
      const authz = canMutateCorrespondenceRecord(req.dbUser, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const deleted = await deleteCorrespondence(req.params.id, req.dbUser);
      if (!deleted) return res.status(404).json({ error: "Correspondence record not found" });
      return res.json({ deleted: true, id: deleted.id });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to delete correspondence record");
    }
  });
  app.get("/api/vault-documents/status", requireAuth, async (_req, res) => {
    try {
      res.json(await checkVaultInfrastructureLive());
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to inspect vault infrastructure");
    }
  });
  app.get("/api/vault-documents", requireAuth, async (req, res) => {
    try {
      const all = await listVaultDocuments();
      const actor = req.dbUser;
      res.json(all.filter((doc) => canReadVaultDocument(actor, doc).allowed));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list vault documents");
    }
  });
  app.post("/api/vault-documents/upload", requireAuth, (req, res) => {
    vaultUploadMiddleware.single("file")(req, res, async (uploadErr) => {
      if (uploadErr) {
        const isLimit = uploadErr instanceof multer.MulterError && uploadErr.code === "LIMIT_FILE_SIZE";
        return res.status(400).json({
          code: isLimit ? "FILE_TOO_LARGE" : "UPLOAD_PARSE_ERROR",
          error: isLimit ? `File exceeds maximum allowed vault upload size (${Math.round(DEFAULT_VAULT_MAX_FILE_BYTES / (1024 * 1024))} MB).` : "Invalid multipart upload request."
        });
      }
      if (!req.file) {
        return res.status(400).json({ code: "MISSING_FILE", error: "A binary document file is required." });
      }
      const parsed = vaultUploadMetaSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid vault document metadata", details: parsed.error.flatten() });
      }
      const actor = req.dbUser;
      const authz = canMutateVaultDocument(actor, {
        departmentId: parsed.data.departmentId,
        officeId: parsed.data.officeId,
        classification: parsed.data.classification
      });
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const scan = await scanUploadedBuffer({
        fileName: req.file.originalname,
        claimedMimeType: req.file.mimetype,
        buffer: req.file.buffer
      });
      if (!scan.allowedToStore || scan.scanStatus === "INFECTED") {
        await writeSecurityEvent({
          organizationId: actor.organizationId,
          officeId: parsed.data.officeId,
          departmentId: parsed.data.departmentId,
          actorUserId: actor.id,
          actorEmail: actor.email,
          eventType: scan.scanStatus === "INFECTED" ? "VAULT_MALWARE_BLOCKED" : "VAULT_UNSAFE_UPLOAD_BLOCKED",
          severity: "HIGH",
          correlationId: req.correlationId,
          ipAddress: req.ip || "unknown",
          detailsJson: {
            code: scan.code,
            fileName: scan.sanitizedFileName,
            fileSizeBytes: scan.fileSizeBytes,
            scanStatus: scan.scanStatus,
            scannerEngine: scan.scannerEngine,
            scanNotes: scan.scanNotes
          }
        });
        return res.status(400).json({
          code: scan.code,
          error: scan.reason,
          scanStatus: scan.scanStatus,
          scannerEngine: scan.scannerEngine
        });
      }
      try {
        const docId = crypto9.randomUUID();
        const stored = await storeEncryptedPrivateBlob({
          organizationId: actor.organizationId,
          documentId: docId,
          versionNumber: 1,
          buffer: req.file.buffer,
          contentType: scan.detectedMimeType
        });
        const created = await createVaultDocumentWithBinary(actor, {
          id: docId,
          officeId: parsed.data.officeId,
          departmentId: parsed.data.departmentId,
          titleLo: parsed.data.titleLo,
          titleEn: parsed.data.titleEn,
          category: parsed.data.category,
          classification: parsed.data.classification,
          fileName: scan.sanitizedFileName,
          detectedMimeType: scan.detectedMimeType,
          claimedMimeType: req.file.mimetype || "",
          fileSizeBytes: scan.fileSizeBytes,
          sha256Checksum: scan.sha256Checksum,
          storageProvider: stored.storageProvider,
          storageObjectKey: stored.storageObjectKey,
          storageGeneration: stored.storageGeneration,
          scanStatus: scan.scanStatus,
          scannerEngine: scan.scannerEngine,
          scannedAt: scan.scannedAt,
          scannerEvidenceJson: scan.scannerEvidenceJson,
          scanNotes: scan.scanNotes,
          description: parsed.data.description,
          retentionUntil: parsed.data.retentionUntil,
          ipAddress: req.ip || "unknown",
          correlationId: req.correlationId || ""
        });
        return res.status(201).json(created);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to store encrypted vault file");
      }
    });
  });
  app.post(
    "/api/vault-documents/:id/versions",
    requireAuth,
    validateUuidParam("id"),
    (req, res) => {
      vaultUploadMiddleware.single("file")(req, res, async (uploadErr) => {
        if (uploadErr || !req.file) {
          return res.status(400).json({
            code: "UPLOAD_ERROR",
            error: "A valid file within the size limit is required to upload a new version."
          });
        }
        try {
          const existing = await getVaultDocumentById(req.params.id);
          if (!existing) return res.status(404).json({ error: "Vault document not found" });
          const actor = req.dbUser;
          const authz = canMutateVaultDocument(actor, existing);
          if (!authz.allowed) {
            return res.status(403).json({ code: authz.code, error: authz.reason });
          }
          const scan = await scanUploadedBuffer({
            fileName: req.file.originalname,
            claimedMimeType: req.file.mimetype,
            buffer: req.file.buffer
          });
          if (!scan.allowedToStore || scan.scanStatus === "INFECTED") {
            return res.status(400).json({ code: scan.code, error: scan.reason, scanStatus: scan.scanStatus });
          }
          const nextVersionNum = (existing.currentVersionNumber ?? 1) + 1;
          const stored = await storeEncryptedPrivateBlob({
            organizationId: actor.organizationId,
            documentId: existing.id,
            versionNumber: nextVersionNum,
            buffer: req.file.buffer,
            contentType: scan.detectedMimeType
          });
          const updated = await addVaultDocumentVersion(existing.id, actor, {
            fileName: scan.sanitizedFileName,
            detectedMimeType: scan.detectedMimeType,
            claimedMimeType: req.file.mimetype || "",
            fileSizeBytes: scan.fileSizeBytes,
            sha256Checksum: scan.sha256Checksum,
            storageProvider: stored.storageProvider,
            storageObjectKey: stored.storageObjectKey,
            storageGeneration: stored.storageGeneration,
            scanStatus: scan.scanStatus,
            scannerEngine: scan.scannerEngine,
            scannedAt: scan.scannedAt,
            scannerEvidenceJson: scan.scannerEvidenceJson,
            scanNotes: scan.scanNotes,
            ipAddress: req.ip || "unknown",
            correlationId: req.correlationId || ""
          });
          return res.status(201).json(updated);
        } catch (error) {
          return sendSafeServerError(res, error, "Failed to upload new document version");
        }
      });
    }
  );
  app.get("/api/vault-documents/:id/versions", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Vault document not found" });
      const access = canReadVaultDocument(req.dbUser, existing);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await listVaultDocumentVersions(existing.id));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list document versions");
    }
  });
  app.get("/api/vault-documents/:id/access-logs", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Vault document not found" });
      const access = canReadVaultDocument(req.dbUser, existing);
      if (!access.allowed) {
        return res.status(403).json({ code: access.code, error: access.reason });
      }
      return res.json(await listVaultDocumentAccessLogs(existing.id));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load document access history");
    }
  });
  app.post(
    "/api/vault-documents/:id/download-token",
    requireAuth,
    validateUuidParam("id"),
    async (req, res) => {
      const parsed = vaultDownloadTokenSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid download token request" });
      }
      try {
        const actor = req.dbUser;
        const existing = await getVaultDocumentById(req.params.id);
        if (!existing) return res.status(404).json({ error: "Vault document not found" });
        const access = canReadVaultDocument(actor, existing);
        if (!access.allowed) {
          await recordVaultAccessLog({
            organizationId: existing.organizationId,
            officeId: existing.officeId,
            departmentId: existing.departmentId,
            documentId: existing.id,
            versionNumber: existing.currentVersionNumber,
            actorUserId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.roleCode,
            action: "DOWNLOAD_DENIED",
            ipAddress: req.ip || "unknown",
            correlationId: req.correlationId || ""
          });
          return res.status(403).json({ code: access.code, error: access.reason });
        }
        const targetVersionNumber = parsed.data.versionNumber ?? existing.currentVersionNumber ?? 1;
        const versionRow = await getVaultDocumentVersion(existing.id, targetVersionNumber);
        if (!versionRow || !versionRow.storageObjectKey) {
          return res.status(404).json({
            code: "VAULT_VERSION_NOT_FOUND",
            error: `Requested version v${targetVersionNumber} binary does not exist.`
          });
        }
        if (existing.status === "QUARANTINED" || !isScanStatusDownloadable(versionRow.scanStatus)) {
          return res.status(403).json({
            code: "VAULT_SCAN_NOT_CLEAN",
            error: `Download blocked: file scan status is "${versionRow.scanStatus}". Only files verified CLEAN by an active malware scanner may be downloaded.`,
            scanStatus: versionRow.scanStatus
          });
        }
        if (existing.classification === "RESTRICTED" && (!actor.mfaVerified || !actor.stepUpVerified)) {
          return res.status(403).json({
            code: "DENY_STEP_UP_MFA_REQUIRED",
            error: "Downloading RESTRICTED vault documents requires recent (15-minute) session-bound MFA verification."
          });
        }
        const signed = createSignedDownloadToken({
          docId: existing.id,
          versionNumber: targetVersionNumber,
          userId: actor.id,
          sessionId: actor.sessionId,
          disposition: parsed.data.disposition
        });
        return res.json({
          token: signed.token,
          downloadUrl: `/api/vault-documents/download/${encodeURIComponent(signed.token)}`,
          expiresAt: signed.expiresAt,
          versionNumber: targetVersionNumber
        });
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to issue signed download token");
      }
    }
  );
  app.get("/api/vault-documents/download/:token", async (req, res) => {
    try {
      const check = verifySignedDownloadToken(req.params.token);
      if (!check.valid || !check.payload) {
        return res.status(check.code === "DOWNLOAD_TOKEN_EXPIRED" ? 401 : 403).json({
          code: check.code || "INVALID_DOWNLOAD_TOKEN",
          error: "Download link is invalid or has expired. Request a new authorized download."
        });
      }
      const { docId, versionNumber, userId, sessionId, disposition } = check.payload;
      const session = await getSessionById(sessionId);
      if (!session) {
        return res.status(401).json({ code: "SESSION_REVOKED", error: "Bound session is no longer active." });
      }
      const sessionCheck = evaluateSessionValidity({
        session,
        expectedUserId: userId,
        expectedFirebaseUid: session.firebaseUid
      });
      if (!sessionCheck.valid) {
        return res.status(401).json({ code: sessionCheck.code, error: sessionCheck.reason });
      }
      const [doc, user, ver] = await Promise.all([
        getVaultDocumentById(docId),
        getUserById(userId),
        getVaultDocumentVersion(docId, versionNumber)
      ]);
      if (!doc || !user || user.status !== "ACTIVE") {
        return res.status(404).json({ error: "Document or authorized account not found." });
      }
      if (user.organizationId !== doc.organizationId) {
        return res.status(403).json({ code: "DENY_ORG_MISMATCH", error: "Cross-organization download blocked." });
      }
      const mfaEval = isMfaSessionActive({
        mfaEnabled: Boolean(user.mfaEnabled),
        sessionStatus: session.status,
        sessionRevokedAt: session.revokedAt,
        sessionMfaVerifiedAt: session.mfaVerifiedAt,
        sessionStepUpVerifiedAt: session.stepUpVerifiedAt
      });
      const liveAccess = canReadVaultDocument(
        {
          id: user.id,
          email: user.email,
          roleCode: user.roleCode,
          officeId: user.officeId,
          departmentId: user.departmentId,
          mfaVerified: mfaEval.verified
        },
        doc
      );
      if (!liveAccess.allowed) {
        await recordVaultAccessLog({
          organizationId: doc.organizationId,
          officeId: doc.officeId,
          departmentId: doc.departmentId,
          documentId: doc.id,
          versionNumber,
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.roleCode,
          action: "DOWNLOAD_DENIED",
          ipAddress: req.ip || "unknown",
          correlationId: req.correlationId || ""
        });
        return res.status(403).json({ code: liveAccess.code, error: liveAccess.reason });
      }
      if (!ver || !ver.storageObjectKey) {
        return res.status(404).json({
          code: "VAULT_VERSION_NOT_FOUND",
          error: `Requested version v${versionNumber} binary was not found.`
        });
      }
      if (doc.status === "QUARANTINED" || !isScanStatusDownloadable(ver.scanStatus)) {
        return res.status(403).json({
          code: "VAULT_SCAN_NOT_CLEAN",
          error: `Download blocked: file scan status is "${ver.scanStatus}".`
        });
      }
      if (doc.classification === "RESTRICTED") {
        if (!mfaEval.verified || !mfaEval.stepUpVerified) {
          return res.status(403).json({
            code: "DENY_STEP_UP_MFA_REQUIRED",
            error: "Active session-bound Step-Up MFA verification is required immediately before downloading RESTRICTED documents."
          });
        }
      }
      const decryptedBytes = await readEncryptedPrivateBlob(ver.storageObjectKey, {
        storageProvider: ver.storageProvider,
        expectedSha256: ver.sha256Checksum || void 0
      });
      const fileName = ver.fileName || doc.fileName;
      const mimeType = ver.detectedMimeType || doc.mimeType || "application/octet-stream";
      await recordVaultAccessLog({
        organizationId: doc.organizationId,
        officeId: doc.officeId,
        departmentId: doc.departmentId,
        documentId: doc.id,
        versionNumber,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.roleCode,
        action: disposition === "inline" ? "PREVIEW" : "DOWNLOAD",
        ipAddress: req.ip || "unknown",
        correlationId: req.correlationId || ""
      });
      const safeFileName = fileName.replace(/["\\\r\n]/g, "_");
      res.setHeader("Content-Type", mimeType);
      res.setHeader("Content-Disposition", `${disposition}; filename="${safeFileName}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store, private");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      return res.send(decryptedBytes);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to stream authorized document");
    }
  });
  app.post(
    "/api/vault-documents/:id/quarantine",
    requireAuth,
    validateUuidParam("id"),
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "FINANCE_MANAGER", "DEPT_MANAGER"]),
    async (req, res) => {
      const parsed = vaultQuarantineSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid quarantine payload" });
      }
      try {
        const existing = await getVaultDocumentById(req.params.id);
        if (!existing) return res.status(404).json({ error: "Vault document not found" });
        const authz = canMutateVaultDocument(req.dbUser, existing);
        if (!authz.allowed) {
          return res.status(403).json({ code: authz.code, error: authz.reason });
        }
        const updated = await quarantineOrReleaseVaultDocument(existing.id, req.dbUser, {
          quarantine: parsed.data.quarantine,
          reason: parsed.data.reason,
          ipAddress: req.ip || "unknown",
          correlationId: req.correlationId || ""
        });
        return res.json(updated);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to update quarantine status");
      }
    }
  );
  app.post("/api/vault-documents", requireAuth, async (req, res) => {
    const parsed = vaultDocCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid vault document payload", details: parsed.error.flatten() });
    }
    const authz = canMutateVaultDocument(req.dbUser, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
      classification: parsed.data.classification
    });
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    try {
      const created = await createVaultDocument(req.dbUser, {
        ...parsed.data,
        retentionUntil: parsed.data.retentionUntil ?? null
      });
      return res.status(201).json(created);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to store vault document");
    }
  });
  app.patch("/api/vault-documents/:id", requireAuth, validateUuidParam("id"), async (req, res) => {
    const parsed = vaultDocUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid vault document update payload" });
    }
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Vault document not found" });
      if (parsed.data.classification && parsed.data.classification !== existing.classification) {
        const classAuth = canChangeDocumentClassification(req.dbUser, existing, parsed.data.classification);
        if (!classAuth.allowed) {
          return res.status(403).json({ code: classAuth.code, error: classAuth.reason });
        }
      } else {
        const authz = canMutateVaultDocument(req.dbUser, existing);
        if (!authz.allowed) {
          return res.status(403).json({ code: authz.code, error: authz.reason });
        }
      }
      const updated = await updateVaultDocument(req.params.id, req.dbUser, parsed.data, {
        ipAddress: req.ip || "unknown",
        correlationId: req.correlationId || ""
      });
      return res.json(updated);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to update vault document");
    }
  });
  app.delete("/api/vault-documents/:id", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const existing = await getVaultDocumentById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Vault document not found" });
      const authz = canMutateVaultDocument(req.dbUser, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const deleted = await deleteVaultDocument(req.params.id, req.dbUser);
      if (!deleted) return res.status(404).json({ error: "Vault document not found" });
      return res.json({ deleted: true, id: deleted.id });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to delete vault document");
    }
  });
  app.get("/api/meetings", requireAuth, async (req, res) => {
    try {
      const all = await listMeetings();
      const actor = req.dbUser;
      res.json(all.filter((m) => canReadMeetingRecord(actor, m).allowed));
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to list meetings");
    }
  });
  app.post("/api/meetings", requireAuth, async (req, res) => {
    const parsed = meetingCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid meeting payload", details: parsed.error.flatten() });
    }
    const authz = canMutateMeetingRecord(req.dbUser, {
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId
    });
    if (!authz.allowed) {
      return res.status(403).json({ code: authz.code, error: authz.reason });
    }
    try {
      const created = await createMeeting(req.dbUser, parsed.data);
      await notifyScopedUsers({
        organizationId: created.organizationId,
        officeId: created.officeId,
        departmentId: created.departmentId,
        category: "MEETING",
        severity: "INFO",
        titleLo: `\u0E99\u0EB1\u0E94\u0EDD\u0EB2\u0E8D\u0E81\u0EAD\u0E87\u0E9B\u0EB0\u0E8A\u0EB8\u0EA1 ${created.meetingCode}`,
        titleEn: `Meeting Scheduled ${created.meetingCode}`,
        messageLo: `${created.titleLo} \u2014 ${created.scheduledStart} (${created.location})`,
        messageEn: `${created.titleEn} \u2014 ${created.scheduledStart} (${created.location})`,
        targetRoute: "meetings",
        entityType: "meetings",
        entityId: created.id,
        actorUserId: req.dbUser.id
      });
      return res.status(201).json(created);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to schedule meeting");
    }
  });
  app.patch("/api/meetings/:id", requireAuth, validateUuidParam("id"), async (req, res) => {
    const parsed = meetingUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid meeting update payload" });
    }
    try {
      const existing = await getMeetingById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Meeting not found" });
      const authz = canMutateMeetingRecord(req.dbUser, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const updated = await updateMeeting(req.params.id, req.dbUser, parsed.data);
      return res.json(updated);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to update meeting");
    }
  });
  app.delete("/api/meetings/:id", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const existing = await getMeetingById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Meeting not found" });
      const authz = canMutateMeetingRecord(req.dbUser, existing);
      if (!authz.allowed) {
        return res.status(403).json({ code: authz.code, error: authz.reason });
      }
      const deleted = await deleteMeeting(req.params.id, req.dbUser);
      if (!deleted) return res.status(404).json({ error: "Meeting not found" });
      return res.json({ deleted: true, id: deleted.id });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to delete meeting");
    }
  });
  app.get("/api/notifications", requireAuth, async (req, res) => {
    try {
      const list = await listNotificationsForUser(req.dbUser.id, 100);
      res.json(list);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load notifications");
    }
  });
  app.post(
    "/api/notifications",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "HR_MANAGER", "FINANCE_MANAGER", "DEPT_MANAGER"]),
    async (req, res) => {
      const parsed = notificationCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid notification payload", details: parsed.error.flatten() });
      }
      try {
        const count = await notifyScopedUsers({
          organizationId: req.dbUser.organizationId,
          officeId: parsed.data.officeId ?? req.dbUser.officeId,
          departmentId: parsed.data.departmentId ?? null,
          category: parsed.data.category,
          severity: parsed.data.severity,
          titleLo: parsed.data.titleLo,
          titleEn: parsed.data.titleEn,
          messageLo: parsed.data.messageLo,
          messageEn: parsed.data.messageEn,
          targetRoute: parsed.data.targetRoute,
          actorUserId: req.dbUser.id
        });
        return res.status(201).json({ sentCount: count });
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to send notification");
      }
    }
  );
  app.patch("/api/notifications/:id/read", requireAuth, validateUuidParam("id"), async (req, res) => {
    try {
      const result = await markNotificationRead(req.params.id, req.dbUser.id);
      if (!result.found) return res.status(404).json({ error: "Notification not found" });
      if (result.forbidden) {
        return res.status(403).json({
          code: "DENY_OWNERSHIP_MISMATCH",
          error: "Forbidden: you may only acknowledge your own notifications."
        });
      }
      return res.json(result.row);
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to mark notification read");
    }
  });
  app.post("/api/notifications/read-all", requireAuth, async (req, res) => {
    try {
      const updatedCount = await markAllNotificationsRead(req.dbUser.id);
      return res.json({ updatedCount });
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to mark notifications read");
    }
  });
  app.get(
    "/api/audit-logs",
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (req, res) => {
      try {
        const limit = Number(req.query.limit ?? 100);
        res.json(await listAuditLogs(Number.isFinite(limit) ? limit : 100));
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to load audit logs");
      }
    }
  );
  app.get(
    "/api/audit-logs/verify",
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (_req, res) => {
      try {
        res.json(await verifyAuditChainInDb());
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to verify audit hash chain");
      }
    }
  );
  app.get(
    "/api/audit-logs/checkpoints",
    requireAuth,
    requireRoles(AUDIT_READ_ROLES, { allowAuditorRead: true }),
    async (_req, res) => {
      try {
        res.json(await listAuditIntegrityCheckpoints(25));
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to list audit integrity checkpoints");
      }
    }
  );
  app.post(
    "/api/audit-logs/checkpoints",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN", "FINANCE_MANAGER"]),
    requireStepUpMfa("capturing a signed audit integrity checkpoint"),
    async (req, res) => {
      try {
        const ref = typeof req.body?.backupVerificationRef === "string" ? req.body.backupVerificationRef.trim() : "";
        const result = await createAuditIntegrityCheckpoint(req.dbUser, ref);
        return res.status(201).json(result);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to create audit integrity checkpoint");
      }
    }
  );
  app.get("/api/settings", requireAuth, async (_req, res) => {
    try {
      res.json(await getPrimaryOrganization());
    } catch (error) {
      return sendSafeServerError(res, error, "Failed to load settings");
    }
  });
  app.put(
    "/api/settings",
    requireAuth,
    requireRoles(["EXECUTIVE_MD", "SUPER_ADMIN", "FINANCE_MANAGER"]),
    requireStepUpMfa("modifying enterprise tax and system settings"),
    async (req, res) => {
      const parsed = orgSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid organization settings", details: parsed.error.flatten() });
      }
      try {
        const updated = await updateOrganizationSettings(req.dbUser, parsed.data);
        return res.json(updated);
      } catch (error) {
        return sendSafeServerError(res, error, "Failed to update settings");
      }
    }
  );
  app.use("/api/hrm", hrmRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ code: "API_NOT_FOUND", error: "API endpoint not found" });
  });
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const candidateDistPaths = [
      path4.resolve(__dirname2, "dist"),
      path4.resolve(__dirname2, "../dist"),
      path4.resolve(process.cwd(), "dist")
    ];
    const distPath = candidateDistPaths.find((candidate) => fs4.existsSync(candidate)) ?? candidateDistPaths[0];
    app.use(express2.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path4.join(distPath, "index.html"));
    });
  }
  app.listen(port, "0.0.0.0", () => {
    console.log(`LHSE Smart E-Office V3.2 server listening on http://0.0.0.0:${port} (env=${startupSecurity.environment})`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start LHSE server:", err);
  process.exit(1);
});
