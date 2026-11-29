CREATE TABLE "web_vitals" (
	"id" text PRIMARY KEY NOT NULL,
	"metric" text NOT NULL,
	"value" double precision NOT NULL,
	"path" text NOT NULL,
	"device" text NOT NULL,
	"experiments" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "web_vitals_time_idx" ON "web_vitals" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "web_vitals_path_idx" ON "web_vitals" USING btree ("path","occurred_at");--> statement-breakpoint
CREATE INDEX "web_vitals_experiments_idx" ON "web_vitals" USING gin ("experiments");