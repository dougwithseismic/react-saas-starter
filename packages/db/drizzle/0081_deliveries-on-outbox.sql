ALTER TABLE "webhook_deliveries" ALTER COLUMN "event_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "event_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD COLUMN "app_event_id" text;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD COLUMN "replay" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_app_event_id_app_events_id_fk" FOREIGN KEY ("app_event_id") REFERENCES "public"."app_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "automation_runs_event_ids_idx" ON "automation_runs" USING gin ("event_ids");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_deliveries_endpoint_app_event_once" ON "webhook_deliveries" USING btree ("endpoint_id","app_event_id") WHERE not "webhook_deliveries"."replay";--> statement-breakpoint
CREATE INDEX "webhook_deliveries_app_event_idx" ON "webhook_deliveries" USING btree ("app_event_id");--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_one_event" CHECK (num_nonnulls("webhook_deliveries"."event_id", "webhook_deliveries"."app_event_id") = 1);