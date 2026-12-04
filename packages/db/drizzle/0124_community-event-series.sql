CREATE TABLE "community_event_series" (
	"id" text PRIMARY KEY NOT NULL,
	"space_id" text NOT NULL,
	"every" text NOT NULL,
	"time_zone" text NOT NULL,
	"anchor_at" timestamp with time zone NOT NULL,
	"anchor_index" integer DEFAULT 0 NOT NULL,
	"minutes" integer NOT NULL,
	"last_index" integer DEFAULT 0 NOT NULL,
	"until" timestamp with time zone,
	"host_id" text,
	"template" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community_event_series_rsvps" (
	"series_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_event_series_rsvps_series_id_user_id_pk" PRIMARY KEY("series_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "series_id" text;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "series_index" integer;--> statement-breakpoint
ALTER TABLE "community_event_series" ADD CONSTRAINT "community_event_series_space_id_community_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."community_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_series" ADD CONSTRAINT "community_event_series_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_series" ADD CONSTRAINT "community_event_series_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_series_rsvps" ADD CONSTRAINT "community_event_series_rsvps_series_id_community_event_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."community_event_series"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_series_rsvps" ADD CONSTRAINT "community_event_series_rsvps_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_event_series_space_idx" ON "community_event_series" USING btree ("space_id");--> statement-breakpoint
CREATE INDEX "community_event_series_rsvps_user_idx" ON "community_event_series_rsvps" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "community_events" ADD CONSTRAINT "community_events_series_id_community_event_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."community_event_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_events_series_idx" ON "community_events" USING btree ("series_id","series_index");