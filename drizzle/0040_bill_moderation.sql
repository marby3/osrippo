ALTER TABLE `bills` ADD `moderation_status` text DEFAULT 'visible' NOT NULL;--> statement-breakpoint
ALTER TABLE `bills` ADD `moderation_actor` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `moderation_actor_user_id` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `moderation_reason` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `moderation_note` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `moderation_changed_at` integer;