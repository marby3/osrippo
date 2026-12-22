CREATE TABLE `contact_attempts` (
	`id` integer PRIMARY KEY NOT NULL,
	`ip_hash` text NOT NULL,
	`in_total` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `contact_attempts_ip` ON `contact_attempts` (`ip_hash`);--> statement-breakpoint
CREATE INDEX `contact_attempts_created` ON `contact_attempts` (`created_at`);