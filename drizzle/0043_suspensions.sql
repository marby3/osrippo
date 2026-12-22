CREATE TABLE `suspensions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`days` integer NOT NULL,
	`note` text NOT NULL,
	`staff_note` text,
	`source_kind` text NOT NULL,
	`source_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`until` integer NOT NULL,
	`actor_user_id` text NOT NULL,
	`lifted_at` integer,
	`lifted_by` text,
	`lift_note` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "suspensions_days" CHECK("suspensions"."days" IN (1, 7, 30, 90)),
	CONSTRAINT "suspensions_until" CHECK("suspensions"."until" > "suspensions"."created_at")
);
--> statement-breakpoint
CREATE INDEX `suspensions_user` ON `suspensions` (`user_id`,`until`);--> statement-breakpoint
CREATE INDEX `suspensions_until` ON `suspensions` (`until`);