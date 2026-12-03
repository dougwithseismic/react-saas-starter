CREATE TABLE "plan_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"plan" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"order_id" text NOT NULL,
	"order_item_id" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_grants_order_item_id_unique" UNIQUE("order_item_id"),
	CONSTRAINT "plan_grants_ends_after_start" CHECK ("plan_grants"."ends_at" > "plan_grants"."starts_at")
);
--> statement-breakpoint
DROP INDEX "experiments_live_page_unique";--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "store_order_id" text;--> statement-breakpoint
ALTER TABLE "experiments" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "store_bundle_items" ADD COLUMN "plan" text;--> statement-breakpoint
ALTER TABLE "store_bundle_items" ADD COLUMN "months" integer;--> statement-breakpoint
ALTER TABLE "store_order_items" ADD COLUMN "plan" text;--> statement-breakpoint
ALTER TABLE "store_order_items" ADD COLUMN "months" integer;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "stripe_subscription_id" text;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "stripe_invoice_id" text;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "upgrade_floor" integer;--> statement-breakpoint
ALTER TABLE "plan_grants" ADD CONSTRAINT "plan_grants_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plan_grants_org_idx" ON "plan_grants" USING btree ("organization_id","ends_at");--> statement-breakpoint
CREATE INDEX "store_orders_invoice_idx" ON "store_orders" USING btree ("stripe_invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "experiments_live_page_unique" ON "experiments" USING btree ("page_id",coalesce("product_id", '')) WHERE "experiments"."kind" = 'page' and "experiments"."status" in ('running', 'paused');