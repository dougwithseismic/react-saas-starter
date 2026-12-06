CREATE TABLE "media_removals" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "media_removals_created_idx" ON "media_removals" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "media_assets_deleted_idx" ON "media_assets" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "member_profiles_avatar_idx" ON "member_profiles" USING btree ("avatar_id");