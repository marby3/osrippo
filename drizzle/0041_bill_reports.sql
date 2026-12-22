CREATE TABLE `bill_reports` (
	`id` integer PRIMARY KEY NOT NULL,
	`bill_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`note` text,
	`counted` integer NOT NULL,
	`rev` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`bill_id`) REFERENCES `bills`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bill_reports_reason" CHECK("bill_reports"."reason" IN ('attack', 'spam', 'other', 'none'))
);
--> statement-breakpoint
CREATE INDEX `bill_reports_user` ON `bill_reports` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `bill_reports_bill_id_user_id_unique` ON `bill_reports` (`bill_id`,`user_id`);--> statement-breakpoint
ALTER TABLE `bill_moderation_logs` ADD `subject` text;--> statement-breakpoint
CREATE TRIGGER `bills_moderation_log` AFTER UPDATE OF `moderation_status` ON `bills`
WHEN NEW.`moderation_status` <> OLD.`moderation_status`
BEGIN
	INSERT INTO `bill_moderation_logs` (`bill_id`, `subject`, `action`, `actor`, `actor_user_id`, `reason`, `note`, `created_at`)
	VALUES (
		NEW.`id`,
		'bill',
		CASE NEW.`moderation_status` WHEN 'auto_hidden' THEN 'auto_hide' WHEN 'hidden' THEN 'hide' WHEN 'restored' THEN 'restore' END,
		NEW.`moderation_actor`,
		NEW.`moderation_actor_user_id`,
		NEW.`moderation_reason`,
		NEW.`moderation_note`,
		NEW.`moderation_changed_at`
	);
END;
