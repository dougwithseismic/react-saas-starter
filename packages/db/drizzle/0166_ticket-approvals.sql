CREATE TABLE "event_ticket_waitlist" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"status" text NOT NULL,
	"tier_id" text,
	"offered_at" timestamp with time zone,
	"offer_until" timestamp with time zone,
	"order_id" text,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_ticket_waitlist_status" CHECK ("event_ticket_waitlist"."status" in ('waiting', 'offered', 'bought', 'lapsed', 'left', 'closed'))
);
--> statement-breakpoint
ALTER TABLE "event_tickets" DROP CONSTRAINT "event_tickets_status";--> statement-breakpoint
ALTER TABLE "event_ticket_tiers" ADD COLUMN "members" jsonb;--> statement-breakpoint
ALTER TABLE "event_ticket_tiers" ADD COLUMN "approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "request_id" text;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "approval_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "cancel_told_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_ticket_waitlist" ADD CONSTRAINT "event_ticket_waitlist_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_ticket_waitlist" ADD CONSTRAINT "event_ticket_waitlist_tier_id_event_ticket_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."event_ticket_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_ticket_waitlist" ADD CONSTRAINT "event_ticket_waitlist_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_ticket_waitlist_event_idx" ON "event_ticket_waitlist" USING btree ("event_id","status","created_at");--> statement-breakpoint
CREATE INDEX "event_ticket_waitlist_open_idx" ON "event_ticket_waitlist" USING btree ("status","offer_until") WHERE "event_ticket_waitlist"."status" in ('waiting', 'offered');--> statement-breakpoint
CREATE UNIQUE INDEX "event_ticket_waitlist_email_idx" ON "event_ticket_waitlist" USING btree ("event_id",lower("email")) WHERE "event_ticket_waitlist"."status" in ('waiting', 'offered');--> statement-breakpoint
CREATE INDEX "event_tickets_request_idx" ON "event_tickets" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "event_tickets_pending_idx" ON "event_tickets" USING btree ("approval_until") WHERE "event_tickets"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_status" CHECK ("event_tickets"."status" in ('held', 'pending', 'valid', 'void'));--> statement-breakpoint
-- Written by hand: tickets for an event (or a series' date) cancelled
-- before this migration count as told. Their holders heard when it was
-- cancelled, so the first tick after it doesn't email them again.
UPDATE "event_tickets" SET "cancel_told_at" = now()
WHERE "cancel_told_at" IS NULL
  AND "event_id" IN (SELECT "id" FROM "community_events" WHERE "cancelled_at" IS NOT NULL);
