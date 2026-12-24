-- 自分で決める名前（Issue #290。設計書 docs/spec/290.md）
CREATE TABLE `name_resets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`source_kind` text NOT NULL,
	`source_id` integer NOT NULL,
	`actor_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `name_resets_user` ON `name_resets` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `user_name_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`reset` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `user_name_logs_user` ON `user_name_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `user_name_logs_key` ON `user_name_logs` (`name_key`);--> statement-breakpoint
CREATE INDEX `user_name_logs_created` ON `user_name_logs` (`created_at`);--> statement-breakpoint
-- 通報の理由に「名前に問題がある」を足す。CHECK を変えるには作り直すしかない。3つとも、ほかの表から参照されていないので、行は写すだけで残る。
-- 手で直した所：D1 では効かない PRAGMA foreign_keys を外し、CHECK の列から仮の表の名前を外した
CREATE TABLE `__new_bill_reports` (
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
	CONSTRAINT "bill_reports_reason" CHECK(`reason` IN ('attack', 'spam', 'name', 'other', 'none'))
);
--> statement-breakpoint
INSERT INTO `__new_bill_reports`("id", "bill_id", "user_id", "reason", "note", "counted", "rev", "created_at") SELECT "id", "bill_id", "user_id", "reason", "note", "counted", "rev", "created_at" FROM `bill_reports`;--> statement-breakpoint
DROP TABLE `bill_reports`;--> statement-breakpoint
ALTER TABLE `__new_bill_reports` RENAME TO `bill_reports`;--> statement-breakpoint
CREATE INDEX `bill_reports_user` ON `bill_reports` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `bill_reports_bill_id_user_id_unique` ON `bill_reports` (`bill_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `__new_commentary_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`commentary_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`note` text,
	`counted` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`commentary_id`) REFERENCES `expert_commentaries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "commentary_reports_reason" CHECK(`reason` IN ('attack', 'spam', 'name', 'other', 'none'))
);
--> statement-breakpoint
INSERT INTO `__new_commentary_reports`("id", "commentary_id", "user_id", "reason", "note", "counted", "created_at") SELECT "id", "commentary_id", "user_id", "reason", "note", "counted", "created_at" FROM `commentary_reports`;--> statement-breakpoint
DROP TABLE `commentary_reports`;--> statement-breakpoint
ALTER TABLE `__new_commentary_reports` RENAME TO `commentary_reports`;--> statement-breakpoint
CREATE INDEX `commentary_reports_user` ON `commentary_reports` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `commentary_reports_once` ON `commentary_reports` (`commentary_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `__new_toben_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`note` text,
	`counted` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "toben_reports_kind" CHECK(`target_kind` IN ('question', 'answer')),
	CONSTRAINT "toben_reports_reason" CHECK(`reason` IN ('attack', 'spam', 'name', 'other', 'none'))
);
--> statement-breakpoint
INSERT INTO `__new_toben_reports`("id", "target_kind", "target_id", "user_id", "reason", "note", "counted", "created_at") SELECT "id", "target_kind", "target_id", "user_id", "reason", "note", "counted", "created_at" FROM `toben_reports`;--> statement-breakpoint
DROP TABLE `toben_reports`;--> statement-breakpoint
ALTER TABLE `__new_toben_reports` RENAME TO `toben_reports`;--> statement-breakpoint
CREATE INDEX `toben_reports_user` ON `toben_reports` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `toben_reports_once` ON `toben_reports` (`target_kind`,`target_id`,`user_id`);--> statement-breakpoint
-- user は列を足すだけ（作り直さない）
ALTER TABLE `user` ADD `name_key` text;--> statement-breakpoint
ALTER TABLE `user` ADD `name_changed_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `user_name_key_unique` ON `user` (`name_key`);