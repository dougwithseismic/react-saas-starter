DROP INDEX "meta_events_event_idx";--> statement-breakpoint
DROP INDEX "meta_events_due_idx";--> statement-breakpoint
ALTER TABLE "meta_events" ADD COLUMN "platform" text DEFAULT 'meta' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "meta_events_event_idx" ON "meta_events" USING btree ("platform","event_name","event_id");--> statement-breakpoint
CREATE INDEX "meta_events_due_idx" ON "meta_events" USING btree ("platform","status","next_attempt_at");