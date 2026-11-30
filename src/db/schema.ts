import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export interface OrganizationTaxPayrollConfig {
  vatRatePercent: number;
  ssoEmployeePercent: number;
  ssoEmployerPercent: number;
  payrollCutoffDay: number;
  dateFormat: string;
  workingHoursPerDay: number;
  pitBracketsLak: Array<{ upToLak: number | null; ratePercent: number }>;
}

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  defaultLanguage: varchar('default_language', { length: 10 }).notNull().default('lo'),
  secondaryLanguage: varchar('secondary_language', { length: 10 }).notNull().default('en'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Vientiane'),
  currency: varchar('currency', { length: 10 }).notNull().default('LAK'),
  targetHeadcount: integer('target_headcount').notNull().default(103),
  taxConfigJson: jsonb('tax_config_json').$type<OrganizationTaxPayrollConfig>().notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const offices = pgTable('offices', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  provinceLo: text('province_lo').notNull(),
  provinceEn: text('province_en').notNull(),
  addressLo: text('address_lo').notNull().default(''),
  addressEn: text('address_en').notNull().default(''),
  roleSummaryLo: text('role_summary_lo').notNull().default(''),
  roleSummaryEn: text('role_summary_en').notNull().default(''),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const departments = pgTable('departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id'),
  code: varchar('code', { length: 30 }).notNull().unique(),
  nameLo: text('name_lo').notNull(),
  nameEn: text('name_en').notNull(),
  focusLo: text('focus_lo').notNull().default(''),
  focusEn: text('focus_en').notNull().default(''),
  headcountTarget: integer('headcount_target').notNull().default(20),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  roleCode: varchar('role_code', { length: 40 }).notNull().default('EMPLOYEE'),
  mfaVerified: boolean('mfa_verified').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const employees = pgTable('employees', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  employeeCode: varchar('employee_code', { length: 30 }).notNull().unique(),
  fullNameLo: text('full_name_lo').notNull(),
  fullNameEn: text('full_name_en').notNull(),
  email: text('email').notNull(),
  phone: varchar('phone', { length: 40 }).notNull().default(''),
  positionLo: text('position_lo').notNull(),
  positionEn: text('position_en').notNull(),
  employmentType: varchar('employment_type', { length: 30 }).notNull().default('FULL_TIME'),
  reportingManagerId: uuid('reporting_manager_id'),
  hireDate: varchar('hire_date', { length: 20 }).notNull(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const employeeAssignments = pgTable('employee_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  employeeId: uuid('employee_id')
    .references(() => employees.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  positionLo: text('position_lo').notNull(),
  positionEn: text('position_en').notNull(),
  reportingManagerId: uuid('reporting_manager_id'),
  changeType: varchar('change_type', { length: 40 }).notNull().default('HIRE'),
  effectiveDate: varchar('effective_date', { length: 20 }).notNull(),
  endDate: varchar('end_date', { length: 20 }),
  reason: text('reason').notNull().default(''),
  isCurrent: boolean('is_current').notNull().default(true),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const workflowRequests = pgTable('workflow_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id')
    .references(() => offices.id)
    .notNull(),
  departmentId: uuid('department_id')
    .references(() => departments.id)
    .notNull(),
  requestCode: varchar('request_code', { length: 40 }).notNull().unique(),
  moduleCode: varchar('module_code', { length: 40 }).notNull(),
  titleLo: text('title_lo').notNull(),
  titleEn: text('title_en').notNull(),
  description: text('description').notNull().default(''),
  amountLak: numeric('amount_lak', { precision: 18, scale: 2 }),
  requesterUserId: uuid('requester_user_id').references(() => users.id),
  requesterName: text('requester_name').notNull(),
  currentApproverRole: varchar('current_approver_role', { length: 40 }).notNull().default('DEPT_MANAGER'),
  lastActionReason: text('last_action_reason'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('SUBMITTED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id'),
  departmentId: uuid('department_id'),
  actorUserId: uuid('actor_user_id'),
  actorEmail: text('actor_email').notNull(),
  actorRole: varchar('actor_role', { length: 40 }).notNull(),
  module: varchar('module', { length: 40 }).notNull(),
  action: varchar('action', { length: 60 }).notNull(),
  entityType: varchar('entity_type', { length: 60 }).notNull(),
  entityId: text('entity_id').notNull(),
  summaryLo: text('summary_lo').notNull(),
  summaryEn: text('summary_en').notNull(),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const approvalActions = pgTable('approval_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id)
    .notNull(),
  officeId: uuid('office_id').references(() => offices.id),
  departmentId: uuid('department_id').references(() => departments.id),
  workflowRequestId: uuid('workflow_request_id')
    .references(() => workflowRequests.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: uuid('actor_user_id').references(() => users.id),
  actorEmail: text('actor_email').notNull(),
  actorRole: varchar('actor_role', { length: 40 }).notNull(),
  action: varchar('action', { length: 40 }).notNull(),
  fromStatus: varchar('from_status', { length: 30 }).notNull(),
  toStatus: varchar('to_status', { length: 30 }).notNull(),
  comment: text('comment').notNull().default(''),
  idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull().unique(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  status: varchar('status', { length: 30 }).notNull().default('RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  version: integer('version').notNull().default(1),
});

export const organizationsRelations = relations(organizations, ({ many }) => ({
  offices: many(offices),
  departments: many(departments),
  users: many(users),
  employees: many(employees),
  workflowRequests: many(workflowRequests),
  approvalActions: many(approvalActions),
  auditLogs: many(auditLogs),
}));

export const officesRelations = relations(offices, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [offices.organizationId],
    references: [organizations.id],
  }),
  employees: many(employees),
  assignments: many(employeeAssignments),
}));

export const departmentsRelations = relations(departments, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [departments.organizationId],
    references: [organizations.id],
  }),
  primaryOffice: one(offices, {
    fields: [departments.officeId],
    references: [offices.id],
  }),
  employees: many(employees),
  assignments: many(employeeAssignments),
}));

export const employeesRelations = relations(employees, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [employees.organizationId],
    references: [organizations.id],
  }),
  office: one(offices, {
    fields: [employees.officeId],
    references: [offices.id],
  }),
  department: one(departments, {
    fields: [employees.departmentId],
    references: [departments.id],
  }),
  assignments: many(employeeAssignments),
}));

export const employeeAssignmentsRelations = relations(employeeAssignments, ({ one }) => ({
  employee: one(employees, {
    fields: [employeeAssignments.employeeId],
    references: [employees.id],
  }),
  office: one(offices, {
    fields: [employeeAssignments.officeId],
    references: [offices.id],
  }),
  department: one(departments, {
    fields: [employeeAssignments.departmentId],
    references: [departments.id],
  }),
}));

export const approvalActionsRelations = relations(approvalActions, ({ one }) => ({
  workflowRequest: one(workflowRequests, {
    fields: [approvalActions.workflowRequestId],
    references: [workflowRequests.id],
  }),
}));
