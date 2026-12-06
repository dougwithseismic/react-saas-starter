CREATE TABLE "video_markers" (
	"id" text PRIMARY KEY NOT NULL,
	"video_key" text NOT NULL,
	"at" double precision NOT NULL,
	"label" text NOT NULL,
	"public" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "video_views" (
	"id" text PRIMARY KEY NOT NULL,
	"video_key" text NOT NULL,
	"visitor_id" text NOT NULL,
	"path" text NOT NULL,
	"device" text NOT NULL,
	"duration" double precision NOT NULL,
	"watched" double precision DEFAULT 0 NOT NULL,
	"deepest" double precision DEFAULT 0 NOT NULL,
	"coverage" double precision DEFAULT 0 NOT NULL,
	"buckets" integer[] NOT NULL,
	"seeks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"skips" integer DEFAULT 0 NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "videos" (
	"key" text PRIMARY KEY NOT NULL,
	"title" text,
	"duration" double precision,
	"path" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "video_markers" ADD CONSTRAINT "video_markers_video_key_videos_key_fk" FOREIGN KEY ("video_key") REFERENCES "public"."videos"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_markers" ADD CONSTRAINT "video_markers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_views" ADD CONSTRAINT "video_views_video_key_videos_key_fk" FOREIGN KEY ("video_key") REFERENCES "public"."videos"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "video_markers_video_idx" ON "video_markers" USING btree ("video_key","at");--> statement-breakpoint
CREATE INDEX "video_views_video_idx" ON "video_views" USING btree ("video_key","started_at");--> statement-breakpoint
CREATE INDEX "video_views_time_idx" ON "video_views" USING btree ("started_at");