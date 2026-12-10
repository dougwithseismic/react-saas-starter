ALTER TABLE "community_event_series" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "design_defaults" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "community_event_series" ADD CONSTRAINT "community_event_series_design_id_pages_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_design_id_pages_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_event_series_design_idx" ON "community_event_series" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "community_events_design_idx" ON "community_events" USING btree ("design_id");