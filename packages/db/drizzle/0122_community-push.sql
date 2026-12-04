CREATE TABLE "community_push_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "community_event_notices" ADD COLUMN "pushed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_notifications" ADD COLUMN "pushed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_push_subscriptions" ADD CONSTRAINT "community_push_subscriptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_push_subscriptions_endpoint_idx" ON "community_push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "community_push_subscriptions_user_idx" ON "community_push_subscriptions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "community_notifications_unpushed_idx" ON "community_notifications" USING btree ("user_id","created_at") WHERE "community_notifications"."pushed_at" is null;