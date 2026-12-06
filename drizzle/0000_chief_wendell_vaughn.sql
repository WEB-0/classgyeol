CREATE TABLE `authChallenges` (
	`idHash` text PRIMARY KEY NOT NULL,
	`nonce` text NOT NULL,
	`expiresAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `backupMetadata` (
	`id` text PRIMARY KEY NOT NULL,
	`classroomId` text NOT NULL,
	`objectKey` text NOT NULL,
	`sha256` text NOT NULL,
	`sizeBytes` integer NOT NULL,
	`createdAt` integer NOT NULL,
	`revision` integer NOT NULL,
	`reason` text NOT NULL,
	FOREIGN KEY (`classroomId`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `backup_class_date_idx` ON `backupMetadata` (`classroomId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `classEntities` (
	`key` text PRIMARY KEY NOT NULL,
	`classroomId` text NOT NULL,
	`kind` text NOT NULL,
	`entityId` text NOT NULL,
	`subjectSeat` integer,
	`source` text NOT NULL,
	`payloadJson` text NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`classroomId`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `entities_class_kind_idx` ON `classEntities` (`classroomId`,`kind`);--> statement-breakpoint
CREATE UNIQUE INDEX `entities_identity_unique` ON `classEntities` (`classroomId`,`kind`,`entityId`);--> statement-breakpoint
CREATE TABLE `classrooms` (
	`id` text PRIMARY KEY NOT NULL,
	`teacherId` text NOT NULL,
	`name` text NOT NULL,
	`academicYear` integer NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`stateJson` text NOT NULL,
	`lastMutationId` text NOT NULL,
	`updatedAt` integer NOT NULL,
	`lastBackupAt` integer,
	`lastBackupRevision` integer,
	`backupError` text,
	FOREIGN KEY (`teacherId`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classrooms_teacher_unique` ON `classrooms` (`teacherId`);--> statement-breakpoint
CREATE TABLE `loginAttempts` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`windowStart` integer NOT NULL,
	`blockedUntil` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`idHash` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`teacherId` text,
	`studentId` text,
	`classroomId` text,
	`studentCodeVersion` integer,
	`expiresAt` integer NOT NULL,
	`csrfToken` text NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sessions_expiry_idx` ON `sessions` (`expiresAt`);--> statement-breakpoint
CREATE INDEX `sessions_student_idx` ON `sessions` (`studentId`);--> statement-breakpoint
CREATE TABLE `students` (
	`id` text PRIMARY KEY NOT NULL,
	`classroomId` text NOT NULL,
	`seat` integer NOT NULL,
	`name` text NOT NULL,
	`codeHash` text NOT NULL,
	`codeVersion` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`classroomId`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `students_class_seat_unique` ON `students` (`classroomId`,`seat`);--> statement-breakpoint
CREATE UNIQUE INDEX `students_code_unique` ON `students` (`codeHash`);--> statement-breakpoint
CREATE TABLE `teachers` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teachers_email_unique` ON `teachers` (`email`);