CREATE TABLE "newsletter_podcast" (
	"id" text PRIMARY KEY NOT NULL,
	"show" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_podcast_feeds" (
	"user_id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_podcast_feeds_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD COLUMN "episode" jsonb;--> statement-breakpoint
ALTER TABLE "newsletter_podcast" ADD CONSTRAINT "newsletter_podcast_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_podcast_feeds" ADD CONSTRAINT "newsletter_podcast_feeds_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;