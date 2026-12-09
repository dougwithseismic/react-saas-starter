CREATE TABLE "community_point_totals" (
	"user_id" text PRIMARY KEY NOT NULL,
	"reaction" integer DEFAULT 0 NOT NULL,
	"answer" integer DEFAULT 0 NOT NULL,
	"reaction_cap" integer DEFAULT 0 NOT NULL,
	"stale" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"counted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "community_point_totals" ADD CONSTRAINT "community_point_totals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The backfill: a row to count for every member who wrote a post or reply,
-- marked stale. The first read that needs one counts it (points.ts), and
-- the first all-members read (the directory, the all-time leaderboard)
-- counts every stale row at once, so the counting stays in one place.
INSERT INTO "community_point_totals" ("user_id")
SELECT DISTINCT "author_id" FROM "community_posts" WHERE "author_id" IS NOT NULL
ON CONFLICT ("user_id") DO NOTHING;
