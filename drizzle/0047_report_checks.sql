CREATE TABLE `name_report_checks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_kind` text NOT NULL,
	`source_id` integer NOT NULL,
	`last_report_id` integer NOT NULL,
	`actor_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `name_report_checks_source` ON `name_report_checks` (`source_kind`,`source_id`,`last_report_id`);--> statement-breakpoint
CREATE TABLE `report_checks` (
	`kind` text NOT NULL,
	`target_id` integer NOT NULL,
	`last_report_id` integer NOT NULL,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `target_id`)
);
