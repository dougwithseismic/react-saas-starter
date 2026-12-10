CREATE TABLE "store_invoices" (
	"order_id" text PRIMARY KEY NOT NULL,
	"number" integer NOT NULL,
	"seller_name" text NOT NULL,
	"seller_address" text NOT NULL,
	"seller_tax_number" text NOT NULL,
	"note" text NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_email" text NOT NULL,
	"buyer_company" text NOT NULL,
	"buyer_tax_id" text NOT NULL,
	"buyer_address" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"amended_at" timestamp with time zone,
	CONSTRAINT "store_invoices_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "buyer_company" text;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "buyer_tax_id" jsonb;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "billing_address" jsonb;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "invoice_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "invoice_address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "tax_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "invoice_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "collect_tax_ids" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "visit" jsonb;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "visitor_id" text;--> statement-breakpoint
ALTER TABLE "store_invoices" ADD CONSTRAINT "store_invoices_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE cascade ON UPDATE no action;