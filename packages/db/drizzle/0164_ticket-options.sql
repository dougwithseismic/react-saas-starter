CREATE TABLE "event_ticket_settings" (
	"event_id" text PRIMARY KEY NOT NULL,
	"group_min" integer,
	"group_percent" integer,
	"fee_fixed" integer DEFAULT 0 NOT NULL,
	"fee_bps" integer DEFAULT 0 NOT NULL,
	"transfers" boolean DEFAULT true NOT NULL,
	"cancel_hours" integer,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_discounts" ADD COLUMN "event_id" text;--> statement-breakpoint
ALTER TABLE "store_discounts" ADD COLUMN "tier_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "fee" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "answers" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "discount_code" text;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "event_ticket_settings" ADD CONSTRAINT "event_ticket_settings_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_discounts" ADD CONSTRAINT "store_discounts_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;