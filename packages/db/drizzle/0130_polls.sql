CREATE TABLE "poll_votes" (
	"poll_id" text NOT NULL,
	"answer_id" text NOT NULL,
	"voter" text NOT NULL,
	"user_id" text,
	"subscriber_id" text,
	"via" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "poll_votes_poll_id_voter_answer_id_pk" PRIMARY KEY("poll_id","voter","answer_id")
);
--> statement-breakpoint
ALTER TABLE "community_drafts" ADD COLUMN "poll" jsonb;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "poll" jsonb;--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD COLUMN "poll" jsonb;--> statement-breakpoint
ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_subscriber_id_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "poll_votes_user_idx" ON "poll_votes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "poll_votes_subscriber_idx" ON "poll_votes" USING btree ("subscriber_id");