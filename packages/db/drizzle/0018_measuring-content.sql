CREATE TABLE "first_touches" (
	"visitor_id" text PRIMARY KEY NOT NULL,
	"landing_path" text NOT NULL,
	"referrer" text,
	"utm" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"user_id" text,
	"signed_up_at" timestamp with time zone,
	"organization_id" text,
	"paid_at" timestamp with time zone,
	CONSTRAINT "first_touches_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "first_touches_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
ALTER TABLE "first_touches" ADD CONSTRAINT "first_touches_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "first_touches" ADD CONSTRAINT "first_touches_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "first_touches_seen_idx" ON "first_touches" USING btree ("first_seen_at");--> statement-breakpoint
CREATE INDEX "first_touches_landing_idx" ON "first_touches" USING btree ("landing_path","first_seen_at");