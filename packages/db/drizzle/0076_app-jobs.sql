CREATE TABLE "app_job_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"manual" boolean DEFAULT false NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"error" text,
	"stack" text,
	"lease_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "app_jobs" (
	"name" text PRIMARY KEY NOT NULL,
	"cron" text NOT NULL,
	"time_zone" text NOT NULL,
	"next_due_at" timestamp with time zone NOT NULL,
	"claim_token" text,
	"lease_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hook_runs" DROP CONSTRAINT "hook_runs_event_hook_unique";--> statement-breakpoint
ALTER TABLE "hook_runs" ADD COLUMN "replay" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "app_job_runs_due_once" ON "app_job_runs" USING btree ("job","due_at") WHERE not "app_job_runs"."manual";--> statement-breakpoint
CREATE INDEX "app_job_runs_job_idx" ON "app_job_runs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "app_job_runs_started_idx" ON "app_job_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "app_job_runs_running_idx" ON "app_job_runs" USING btree ("job","lease_until") WHERE "app_job_runs"."status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "hook_runs_event_hook_once" ON "hook_runs" USING btree ("event_id","hook") WHERE not "hook_runs"."replay";--> statement-breakpoint
CREATE INDEX "hook_runs_event_idx" ON "hook_runs" USING btree ("event_id");