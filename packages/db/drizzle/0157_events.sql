CREATE TABLE "event_registration_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"registration_id" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_registrations" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"status" text NOT NULL,
	"newsletter" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "event_registrations_status" CHECK ("event_registrations"."status" in ('going', 'waitlist', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "community_event_series" ALTER COLUMN "space_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ALTER COLUMN "space_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "audience" text DEFAULT 'space' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "doors_open_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "venue_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "map_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "directions" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "accessibility" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "hosts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "agenda" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "faqs" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "refund_policy" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "event_registration_notices" ADD CONSTRAINT "event_registration_notices_registration_id_event_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."event_registrations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_registrations" ADD CONSTRAINT "event_registrations_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_registrations" ADD CONSTRAINT "event_registrations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_registration_notices_key_idx" ON "event_registration_notices" USING btree ("registration_id","key");--> statement-breakpoint
CREATE INDEX "event_registration_notices_unmailed_idx" ON "event_registration_notices" USING btree ("created_at") WHERE "event_registration_notices"."emailed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "event_registrations_email_idx" ON "event_registrations" USING btree ("event_id","email");--> statement-breakpoint
CREATE INDEX "event_registrations_status_idx" ON "event_registrations" USING btree ("event_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "event_registrations_user_idx" ON "event_registrations" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_events_slug_idx" ON "community_events" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "community_events_audience_idx" ON "community_events" USING btree ("audience","starts_at");--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_audience" CHECK ("community_events"."audience" in ('anyone', 'unlisted', 'space'));--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_audience_space" CHECK (("community_events"."audience" = 'space') = ("community_events"."space_id" is not null));--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_public_slug" CHECK ("community_events"."audience" = 'space' or "community_events"."slug" is not null);