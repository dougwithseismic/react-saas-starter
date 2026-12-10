ALTER TABLE "store_orders" ADD COLUMN "door_payment" text;--> statement-breakpoint
ALTER TABLE "event_ticket_settings" ADD COLUMN "door_version" integer;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "checked_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "checked_in_by" text;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "checked_in_name" text;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "check_in_key" text;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_checked_in_by_user_id_fk" FOREIGN KEY ("checked_in_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_tickets_event_updated_idx" ON "event_tickets" USING btree ("event_id","updated_at");--> statement-breakpoint
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_door_payment" CHECK ("store_orders"."door_payment" is null or "store_orders"."door_payment" in ('cash', 'card'));