-- 招待コードを決めた人数まで使えるようにする（Issue #274。設計書 docs/spec/274.md）
CREATE TABLE `invite_requirement_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`required` integer NOT NULL,
	`actor_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- ここから手で直した所（drizzle-kit の出力では、前の行の使った記録が消え、D1 では foreign_keys=OFF も効かない）。
-- invites を指す表がないうちに作り直し、使った記録は写しから invite_uses に移す
CREATE TABLE `__new_invites` (
	`code` text PRIMARY KEY NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`max_uses` integer DEFAULT 1 NOT NULL,
	`used_count` integer DEFAULT 0 NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invites_max_uses" CHECK(`max_uses` BETWEEN 1 AND 1000),
	CONSTRAINT "invites_used_count" CHECK(`used_count` BETWEEN 0 AND `max_uses`)
);
--> statement-breakpoint
INSERT INTO `__new_invites` (`code`, `created_by`, `created_at`, `max_uses`, `used_count`, `revoked_at`) SELECT `code`, `created_by`, `created_at`, 1, CASE WHEN `used_at` IS NULL AND `used_by` IS NULL THEN 0 ELSE 1 END, `revoked_at` FROM `invites`;
--> statement-breakpoint
CREATE TABLE `__old_invite_uses` AS SELECT `used_by`, `code`, coalesce(`used_at`, `created_at`) AS `used_at` FROM `invites` WHERE `used_by` IS NOT NULL;
--> statement-breakpoint
DROP TABLE `invites`;
--> statement-breakpoint
ALTER TABLE `__new_invites` RENAME TO `invites`;
--> statement-breakpoint
CREATE TABLE `invite_uses` (
	`user_id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`used_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`code`) REFERENCES `invites`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `invite_uses` (`user_id`, `code`, `used_at`) SELECT `used_by`, `code`, `used_at` FROM `__old_invite_uses`;
--> statement-breakpoint
DROP TABLE `__old_invite_uses`;
