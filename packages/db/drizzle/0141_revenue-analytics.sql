CREATE TABLE "subscription_changes" (
	"event_id" text PRIMARY KEY NOT NULL,
	"subscription_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"previous_status" text,
	"previous_plan" text,
	"previous_amount" integer,
	"previous_interval" text,
	"previous_interval_count" integer,
	"previous_quantity" integer,
	"previous_currency" text,
	"previous_ended_at" timestamp with time zone,
	"previous_event_at" timestamp with time zone,
	"previous_payment_failed_at" timestamp with time zone,
	"previous_period_end" timestamp with time zone,
	"status" text NOT NULL,
	"plan" text,
	"amount" integer,
	"interval" text,
	"interval_count" integer,
	"quantity" integer,
	"currency" text,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "cancellation_feedback" text;--> statement-breakpoint
CREATE INDEX "subscription_changes_at_idx" ON "subscription_changes" USING btree ("at","recorded_at");