CREATE TABLE "subscription_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"email" text NOT NULL,
	"plan" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text,
	"state" text DEFAULT 'waiting' NOT NULL,
	"organization_id" text,
	"user_id" text,
	"requested_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_error" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscription_claims" ADD CONSTRAINT "subscription_claims_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subscription_claims_email_idx" ON "subscription_claims" USING btree ("email");--> statement-breakpoint
CREATE INDEX "subscription_claims_org_idx" ON "subscription_claims" USING btree ("organization_id");