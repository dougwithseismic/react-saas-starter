CREATE TABLE "event_feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"score" integer NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_feedback_score" CHECK ("event_feedback"."score" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "event_message_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"detail" text,
	"tries" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone,
	"due_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_message_deliveries_status" CHECK ("event_message_deliveries"."status" in ('queued', 'sent', 'skipped', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "event_message_stops" (
	"event_id" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"preheader" text DEFAULT '' NOT NULL,
	"design" jsonb NOT NULL,
	"audience" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"recipients" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"sent_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_messages_status" CHECK ("event_messages"."status" in ('draft', 'sending', 'sent'))
);
--> statement-breakpoint
CREATE TABLE "event_ticket_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"email" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_ticket_notices_kind" CHECK ("event_ticket_notices"."kind" in ('day', 'hour', 'moved', 'thanks'))
);
--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "check_in_recorded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN "buyer_user_id" text;--> statement-breakpoint
ALTER TABLE "event_feedback" ADD CONSTRAINT "event_feedback_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_message_deliveries" ADD CONSTRAINT "event_message_deliveries_message_id_event_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."event_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_message_stops" ADD CONSTRAINT "event_message_stops_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_messages" ADD CONSTRAINT "event_messages_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_messages" ADD CONSTRAINT "event_messages_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_messages" ADD CONSTRAINT "event_messages_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_buyer_user_id_user_id_fk" FOREIGN KEY ("buyer_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_ticket_notices" ADD CONSTRAINT "event_ticket_notices_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_feedback_email_idx" ON "event_feedback" USING btree ("event_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "event_message_deliveries_email_idx" ON "event_message_deliveries" USING btree ("message_id","email");--> statement-breakpoint
CREATE INDEX "event_message_deliveries_queued_idx" ON "event_message_deliveries" USING btree ("due_at") WHERE "event_message_deliveries"."status" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "event_message_stops_idx" ON "event_message_stops" USING btree ("event_id","email");--> statement-breakpoint
CREATE INDEX "event_messages_event_idx" ON "event_messages" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE INDEX "event_messages_sending_idx" ON "event_messages" USING btree ("sent_at") WHERE "event_messages"."status" = 'sending';--> statement-breakpoint
CREATE UNIQUE INDEX "event_ticket_notices_key_idx" ON "event_ticket_notices" USING btree ("event_id","email","key");--> statement-breakpoint
CREATE INDEX "event_ticket_notices_unmailed_idx" ON "event_ticket_notices" USING btree ("created_at") WHERE "event_ticket_notices"."emailed_at" is null;--> statement-breakpoint
CREATE INDEX "event_tickets_issued_idx" ON "event_tickets" USING btree ("issued_at") WHERE "event_tickets"."issued_at" is not null;--> statement-breakpoint
CREATE INDEX "event_tickets_check_in_recorded_idx" ON "event_tickets" USING btree ("check_in_recorded_at") WHERE "event_tickets"."check_in_recorded_at" is not null;