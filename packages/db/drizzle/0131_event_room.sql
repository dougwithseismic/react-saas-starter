CREATE TABLE "community_event_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"author_id" text,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"pinned_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"hidden_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_event_messages_kind" CHECK ("community_event_messages"."kind" in ('chat', 'question'))
);
--> statement-breakpoint
CREATE TABLE "community_event_presence" (
	"event_id" text NOT NULL,
	"user_id" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_event_presence_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "community_event_votes" (
	"message_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_event_votes_message_id_user_id_pk" PRIMARY KEY("message_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "room_summarised_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_events" ADD COLUMN "room_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "community_event_messages" ADD CONSTRAINT "community_event_messages_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_messages" ADD CONSTRAINT "community_event_messages_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_messages" ADD CONSTRAINT "community_event_messages_hidden_by_user_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_presence" ADD CONSTRAINT "community_event_presence_event_id_community_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."community_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_presence" ADD CONSTRAINT "community_event_presence_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_votes" ADD CONSTRAINT "community_event_votes_message_id_community_event_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."community_event_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_event_votes" ADD CONSTRAINT "community_event_votes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_event_messages_event_idx" ON "community_event_messages" USING btree ("event_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "community_event_messages_author_idx" ON "community_event_messages" USING btree ("author_id","event_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_event_messages_pinned_idx" ON "community_event_messages" USING btree ("event_id") WHERE "community_event_messages"."pinned_at" is not null;--> statement-breakpoint
CREATE INDEX "community_event_presence_seen_idx" ON "community_event_presence" USING btree ("event_id","last_seen_at");