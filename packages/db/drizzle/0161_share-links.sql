ALTER TABLE "short_link_clicks" ADD COLUMN "arm" text;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "subject_kind" text;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "subject_id" text;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "preview" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "targets" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "rotation" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "rotation_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "rotation_shares" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "short_links_subject_idx" ON "short_links" USING btree ("subject_kind","subject_id") WHERE subject_id is not null and archived_at is null;