ALTER TABLE "newsletter_posts" ADD COLUMN "kind" text DEFAULT 'post' NOT NULL;--> statement-breakpoint
CREATE INDEX "newsletter_posts_kind_idx" ON "newsletter_posts" USING btree ("kind","updated_at");