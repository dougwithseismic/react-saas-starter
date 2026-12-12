CREATE TABLE "cancellation_feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"subscription_id" text NOT NULL,
	"plan" text NOT NULL,
	"monthly_value" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'gbp' NOT NULL,
	"reason" text NOT NULL,
	"comment" text,
	"offer_shown" text DEFAULT 'none' NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dunning_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"step" integer NOT NULL,
	"amount_due" integer NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cancellation_feedback" ADD CONSTRAINT "cancellation_feedback_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_notices" ADD CONSTRAINT "dunning_notices_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cancellation_feedback_org_idx" ON "cancellation_feedback" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "cancellation_feedback_created_idx" ON "cancellation_feedback" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "dunning_notices_invoice_step_uidx" ON "dunning_notices" USING btree ("invoice_id","step");--> statement-breakpoint
CREATE INDEX "dunning_notices_org_idx" ON "dunning_notices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "dunning_notices_pending_due_idx" ON "dunning_notices" USING btree ("due_at") WHERE "dunning_notices"."status" = 'pending';