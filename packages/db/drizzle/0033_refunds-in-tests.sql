CREATE TABLE "experiment_payments" (
	"invoice_id" text PRIMARY KEY NOT NULL,
	"amount_paid" bigint DEFAULT 0 NOT NULL,
	"net" bigint DEFAULT 0 NOT NULL,
	"currency" text,
	"refunded" bigint DEFAULT 0 NOT NULL,
	"disputed" bigint DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"refunded_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "experiment_assignments" ADD COLUMN "revenue_invoice_id" text;--> statement-breakpoint
CREATE INDEX "experiment_assignments_invoice_idx" ON "experiment_assignments" USING btree ("revenue_invoice_id") WHERE "experiment_assignments"."revenue_invoice_id" is not null;