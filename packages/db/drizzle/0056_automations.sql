CREATE TABLE "automation_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"recipe" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text NOT NULL,
	"summary" text NOT NULL,
	"channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"output" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actor_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "automations" (
	"id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"weekday" integer DEFAULT 1 NOT NULL,
	"hour" integer DEFAULT 8 NOT NULL,
	"channels" jsonb DEFAULT '{"email":{"on":false,"adminIds":[]},"slack":{"on":false},"webhook":{"on":false,"endpointId":null}}'::jsonb NOT NULL,
	"enabled_at" timestamp with time zone,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paid_invoices" (
	"invoice_id" text PRIMARY KEY NOT NULL,
	"organization_id" text,
	"amount_paid" bigint NOT NULL,
	"tax" bigint DEFAULT 0 NOT NULL,
	"currency" text NOT NULL,
	"paid_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automations" ADD CONSTRAINT "automations_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "automation_runs_recipe_idx" ON "automation_runs" USING btree ("recipe","created_at");--> statement-breakpoint
CREATE INDEX "paid_invoices_paid_idx" ON "paid_invoices" USING btree ("paid_at");