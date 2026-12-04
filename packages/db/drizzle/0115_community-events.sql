CREATE TABLE "community_event_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"event_id" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"read_at" timestamp with time zone,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community_event_rsvps" (
	"event_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_event_rsvps_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "community_events" (
	"id" text PRIMARY KEY NOT NULL,
	"space_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"cover" jsonb,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"time_zone" text NOT NULL,
	"place" text NOT NULL,
	"meeting_url" text DEFAULT '' NOT NULL,
	"stream_url" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"host_id" text,
	"capacity" integer,
	"published_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	"chat_summary" text DEFAULT '' NOT NULL,
	"recording" text DEFAULT '' NOT NULL,
	"replay_lesson_id" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "community_member_settings" ADD COLUMN "event_emails" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "community_member_settings" ADD COLUMN "calendar_token" text;--> statement-breakpoint
ALTER TABLE "community_event_notices" ADD CONSTRAINT "community_event_notices_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_notices" ADD CONSTRAINT "community_event_notices_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_rsvps" ADD CONSTRAINT "community_event_rsvps_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_rsvps" ADD CONSTRAINT "community_event_rsvps_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_space_id_community_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."community_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_replay_lesson_id_course_lessons_id_fk" FOREIGN KEY ("replay_lesson_id") REFERENCES "public"."course_lessons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_event_notices_key_idx" ON "community_event_notices" USING btree ("user_id","key");--> statement-breakpoint
CREATE INDEX "community_event_notices_user_idx" ON "community_event_notices" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "community_event_notices_unmailed_idx" ON "community_event_notices" USING btree ("created_at") WHERE "community_event_notices"."emailed_at" is null;--> statement-breakpoint
CREATE INDEX "community_event_rsvps_status_idx" ON "community_event_rsvps" USING btree ("event_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "community_event_rsvps_user_idx" ON "community_event_rsvps" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "community_events_starts_idx" ON "community_events" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "community_events_space_idx" ON "community_events" USING btree ("space_id");--> statement-breakpoint
ALTER TABLE "community_member_settings" ADD CONSTRAINT "community_member_settings_calendar_token_unique" UNIQUE("calendar_token");