CREATE TABLE `readable_extras` (
	`law_id` text NOT NULL,
	`seq` integer NOT NULL,
	`part` integer NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`law_num` text,
	`size` integer NOT NULL,
	`blocks` text NOT NULL,
	PRIMARY KEY(`law_id`, `seq`, `part`),
	FOREIGN KEY (`law_id`) REFERENCES `readable_laws`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `readable_laws` ADD `extras_updated` text;