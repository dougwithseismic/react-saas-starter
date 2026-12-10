CREATE TABLE "booking_calendar" (
	"id" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"busy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone,
	"tried_at" timestamp with time zone,
	"error" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking_types" ADD COLUMN "reminders" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_types" ADD COLUMN "remind_host" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "reminded" integer;--> statement-breakpoint
ALTER TABLE "booking_calendar" ADD CONSTRAINT "booking_calendar_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;