CREATE TABLE "form_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"destination_id" text NOT NULL,
	"submission_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now(),
	"last_error" text,
	"sent_at" timestamp with time zone,
	"claim_token" text,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "form_deliveries_destination_submission_unique" UNIQUE("destination_id","submission_id")
);
--> statement-breakpoint
CREATE TABLE "form_destinations" (
	"id" text PRIMARY KEY NOT NULL,
	"form_id" text NOT NULL,
	"kind" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"config" jsonb NOT NULL,
	"last_status" text,
	"last_error" text,
	"last_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD COLUMN "form_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "form_deliveries" ADD CONSTRAINT "form_deliveries_destination_id_form_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."form_destinations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_deliveries" ADD CONSTRAINT "form_deliveries_submission_id_form_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."form_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_destinations" ADD CONSTRAINT "form_destinations_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_destinations" ADD CONSTRAINT "form_destinations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "form_deliveries_due_idx" ON "form_deliveries" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "form_deliveries_submission_idx" ON "form_deliveries" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "form_destinations_form_idx" ON "form_destinations" USING btree ("form_id");