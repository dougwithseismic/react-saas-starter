CREATE TABLE "ai_crawler_visits" (
	"id" text PRIMARY KEY NOT NULL,
	"bot_id" text NOT NULL,
	"bot_name" text NOT NULL,
	"provider" text NOT NULL,
	"intent" text NOT NULL,
	"path" text NOT NULL,
	"resource_kind" text NOT NULL,
	"status_code" integer NOT NULL,
	"user_agent" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_crawler_visits_time_idx" ON "ai_crawler_visits" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "ai_crawler_visits_bot_idx" ON "ai_crawler_visits" USING btree ("bot_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ai_crawler_visits_provider_idx" ON "ai_crawler_visits" USING btree ("provider","occurred_at");--> statement-breakpoint
CREATE INDEX "ai_crawler_visits_intent_idx" ON "ai_crawler_visits" USING btree ("intent","occurred_at");--> statement-breakpoint
CREATE INDEX "ai_crawler_visits_path_idx" ON "ai_crawler_visits" USING btree ("path","occurred_at");
