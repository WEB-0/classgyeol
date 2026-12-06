ALTER TABLE `teachers` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `teachers` ADD `registrationType` text DEFAULT 'allowlist' NOT NULL;--> statement-breakpoint
ALTER TABLE `teachers` ADD `registeredAt` integer;--> statement-breakpoint
ALTER TABLE `teachers` ADD `consentVersion` text;