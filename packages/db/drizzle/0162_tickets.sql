CREATE TABLE "event_ticket_tiers" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"capacity" integer,
	"sales_start" timestamp with time zone,
	"sales_end" timestamp with time zone,
	"min_per_order" integer DEFAULT 1 NOT NULL,
	"max_per_order" integer DEFAULT 10 NOT NULL,
	"access_code" text,
	"pay_what_you_want" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"tier_id" text,
	"tier_name" text NOT NULL,
	"order_id" text,
	"order_item_id" text,
	"buyer_email" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"price" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"code" text NOT NULL,
	"void_reason" text,
	"voided_at" timestamp with time zone,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_tickets_code_unique" UNIQUE("code"),
	CONSTRAINT "event_tickets_status" CHECK ("event_tickets"."status" in ('held', 'valid', 'void'))
);
--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "event_id" text;--> statement-breakpoint
ALTER TABLE "event_ticket_tiers" ADD CONSTRAINT "event_ticket_tiers_id_store_variants_id_fk" FOREIGN KEY ("id") REFERENCES "public"."store_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_ticket_tiers" ADD CONSTRAINT "event_ticket_tiers_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_tier_id_event_ticket_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."event_ticket_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_order_item_id_store_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."store_order_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_ticket_tiers_event_idx" ON "event_ticket_tiers" USING btree ("event_id","position");--> statement-breakpoint
CREATE INDEX "event_tickets_event_idx" ON "event_tickets" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "event_tickets_tier_idx" ON "event_tickets" USING btree ("tier_id","status");--> statement-breakpoint
CREATE INDEX "event_tickets_order_idx" ON "event_tickets" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "event_tickets_email_idx" ON "event_tickets" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "event_tickets_unmailed_idx" ON "event_tickets" USING btree ("created_at") WHERE "event_tickets"."emailed_at" is null and "event_tickets"."status" = 'valid';--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_event_id_unique" UNIQUE("event_id");