CREATE TABLE `verified_speakers` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`display_name` text NOT NULL,
	`field` text,
	`granted_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	`withdrawn_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `verified_speakers_once` ON `verified_speakers` (`user_id`,`kind`,`display_name`,`granted_at`);