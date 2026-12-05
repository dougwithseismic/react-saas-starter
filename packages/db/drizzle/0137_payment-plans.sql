CREATE TABLE "store_order_instalments" (
	"invoice_id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"payment_intent_id" text,
	"status" text NOT NULL,
	"amount" integer DEFAULT 0 NOT NULL,
	"subtotal" integer DEFAULT 0 NOT NULL,
	"tax" integer DEFAULT 0 NOT NULL,
	"hosted_invoice_url" text,
	"paid_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"stripe_event_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_carts" ADD COLUMN "instalments" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "instalments" integer;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "instalment_amount" integer;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "instalments_paid" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "plan_ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "instalments" integer;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "instalment_price" integer;--> statement-breakpoint
ALTER TABLE "store_order_instalments" ADD CONSTRAINT "store_order_instalments_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_order_instalments_order_idx" ON "store_order_instalments" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "store_order_instalments_payment_idx" ON "store_order_instalments" USING btree ("payment_intent_id");