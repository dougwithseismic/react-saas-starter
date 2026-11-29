ALTER TABLE "experiment_assignments" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "country_header" text DEFAULT '' NOT NULL;