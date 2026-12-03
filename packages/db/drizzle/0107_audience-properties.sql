CREATE TABLE "audience_properties" (
	"visitor_id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"email" text,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audience_properties" ADD CONSTRAINT "audience_properties_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audience_properties_email_idx" ON "audience_properties" USING btree ("email");--> statement-breakpoint
CREATE INDEX "audience_properties_user_idx" ON "audience_properties" USING btree ("user_id");