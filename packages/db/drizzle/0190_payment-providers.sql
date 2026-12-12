ALTER TABLE "billing_customers" ADD COLUMN IF NOT EXISTS "provider" text DEFAULT 'stripe' NOT NULL;
--> statement-breakpoint
ALTER TABLE "billing_customers" ADD COLUMN IF NOT EXISTS "provider_customer_id" text;
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "provider" text DEFAULT 'stripe' NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN IF NOT EXISTS "tax_code" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payment_provider_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"external_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"organization_id" text,
	"status" text DEFAULT 'applied' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_provider_events_dedupe_uidx" ON "payment_provider_events" USING btree ("provider","external_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_provider_events_received_idx" ON "payment_provider_events" USING btree ("received_at");
