ALTER TABLE "newsletter_posts" ADD COLUMN "kind" text DEFAULT 'post' NOT NULL;--> statement-breakpoint
CREATE INDEX "newsletter_posts_kind_idx" ON "newsletter_posts" USING btree ("kind","updated_at");--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD CONSTRAINT "newsletter_posts_kind" CHECK ("newsletter_posts"."kind" in ('post', 'campaign'));--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD CONSTRAINT "newsletter_posts_campaign_email_only" CHECK ("newsletter_posts"."kind" = 'post' or "newsletter_posts"."delivery" = 'email');