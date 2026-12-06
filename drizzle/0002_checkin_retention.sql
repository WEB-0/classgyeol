CREATE TABLE `deletedCheckins` (
	`key` text PRIMARY KEY NOT NULL,
	`removedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `deleted_checkins_time_idx` ON `deletedCheckins` (`removedAt`);--> statement-breakpoint
CREATE INDEX `entities_kind_created_idx` ON `classEntities` (`kind`,`createdAt`);