CREATE TABLE "store_abandoned_checkouts" (
	"order_id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"consent" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_recovery_links" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"step_row_id" text,
	"discount_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_recovery_links_step_row_id_unique" UNIQUE("step_row_id")
);
--> statement-breakpoint
ALTER TABLE "store_carts" ADD COLUMN "recovery_link_id" text;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "recovery_link_id" text;--> statement-breakpoint
ALTER TABLE "store_abandoned_checkouts" ADD CONSTRAINT "store_abandoned_checkouts_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_recovery_links" ADD CONSTRAINT "store_recovery_links_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_recovery_links" ADD CONSTRAINT "store_recovery_links_discount_id_store_discounts_id_fk" FOREIGN KEY ("discount_id") REFERENCES "public"."store_discounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_abandoned_checkouts_created_idx" ON "store_abandoned_checkouts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "store_abandoned_checkouts_email_idx" ON "store_abandoned_checkouts" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "store_recovery_links_order_idx" ON "store_recovery_links" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_recovery_link_id_store_recovery_links_id_fk" FOREIGN KEY ("recovery_link_id") REFERENCES "public"."store_recovery_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_orders_recovery_idx" ON "store_orders" USING btree ("recovery_link_id") WHERE "store_orders"."recovery_link_id" is not null;