ALTER TABLE "support_settings" ADD COLUMN "greeting" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_settings" ADD COLUMN "reply_time" text DEFAULT 'hours' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_settings" ADD COLUMN "hours" jsonb;--> statement-breakpoint
ALTER TABLE "support_settings" ADD COLUMN "pages" jsonb DEFAULT '{"mode":"all","paths":[]}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "support_settings" ADD COLUMN "team_faces" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "support_settings" ADD COLUMN "suggestions" boolean DEFAULT true NOT NULL;