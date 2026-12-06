import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";

export const teachers = sqliteTable("teachers", {
  id: text("id").primaryKey(), email: text("email").notNull(), name: text("name").notNull(),
  createdAt: integer("createdAt").notNull(),
  status: text("status").notNull().default("active"),
  registrationType: text("registrationType").notNull().default("allowlist"),
  registeredAt: integer("registeredAt"), consentVersion: text("consentVersion"),
}, t => [uniqueIndex("teachers_email_unique").on(t.email)]);
export const classrooms = sqliteTable("classrooms", {
  id: text("id").primaryKey(), teacherId: text("teacherId").notNull().references(() => teachers.id),
  name: text("name").notNull(), academicYear: integer("academicYear").notNull(),
  revision: integer("revision").notNull().default(1), stateJson: text("stateJson").notNull(),
  lastMutationId: text("lastMutationId").notNull(), updatedAt: integer("updatedAt").notNull(),
  lastBackupAt: integer("lastBackupAt"), lastBackupRevision: integer("lastBackupRevision"), backupError: text("backupError"),
}, t => [uniqueIndex("classrooms_teacher_unique").on(t.teacherId)]);
export const students = sqliteTable("students", {
  id: text("id").primaryKey(), classroomId: text("classroomId").notNull().references(() => classrooms.id),
  seat: integer("seat").notNull(), name: text("name").notNull(), codeHash: text("codeHash").notNull(),
  codeVersion: integer("codeVersion").notNull().default(1), active: integer("active").notNull().default(1),
  createdAt: integer("createdAt").notNull(), updatedAt: integer("updatedAt").notNull(),
}, t => [uniqueIndex("students_class_seat_unique").on(t.classroomId,t.seat), uniqueIndex("students_code_unique").on(t.codeHash)]);
export const sessions = sqliteTable("sessions", {
  idHash: text("idHash").primaryKey(), role: text("role").notNull(), teacherId: text("teacherId"),
  studentId: text("studentId"), classroomId: text("classroomId"), studentCodeVersion: integer("studentCodeVersion"),
  expiresAt: integer("expiresAt").notNull(), csrfToken: text("csrfToken").notNull(), createdAt: integer("createdAt").notNull(),
}, t => [index("sessions_expiry_idx").on(t.expiresAt),index("sessions_student_idx").on(t.studentId)]);
export const authChallenges = sqliteTable("authChallenges", {
  idHash: text("idHash").primaryKey(), nonce: text("nonce").notNull(), expiresAt: integer("expiresAt").notNull(),
});
export const loginAttempts = sqliteTable("loginAttempts", {
  key: text("key").primaryKey(), count: integer("count").notNull(), windowStart: integer("windowStart").notNull(), blockedUntil: integer("blockedUntil").notNull(),
});
export const classEntities = sqliteTable("classEntities", {
  key: text("key").primaryKey(), classroomId: text("classroomId").notNull().references(() => classrooms.id),
  kind: text("kind").notNull(), entityId: text("entityId").notNull(), subjectSeat: integer("subjectSeat"),
  source: text("source").notNull(), payloadJson: text("payloadJson").notNull(),
  createdAt: integer("createdAt").notNull(), updatedAt: integer("updatedAt").notNull(),
}, t => [index("entities_class_kind_idx").on(t.classroomId,t.kind),uniqueIndex("entities_identity_unique").on(t.classroomId,t.kind,t.entityId),index("entities_kind_created_idx").on(t.kind,t.createdAt)]);
// Short-lived receipts prevent a retried save or an older application backup from recreating deleted text.
export const deletedCheckins = sqliteTable("deletedCheckins", {
  key: text("key").primaryKey(),
  removedAt: integer("removedAt").notNull(),
}, t => [index("deleted_checkins_time_idx").on(t.removedAt)]);
export const backupMetadata = sqliteTable("backupMetadata", {
  id: text("id").primaryKey(), classroomId: text("classroomId").notNull().references(() => classrooms.id),
  objectKey: text("objectKey").notNull(), sha256: text("sha256").notNull(), sizeBytes: integer("sizeBytes").notNull(),
  createdAt: integer("createdAt").notNull(), revision: integer("revision").notNull(), reason: text("reason").notNull(),
}, t => [index("backup_class_date_idx").on(t.classroomId,t.createdAt)]);
