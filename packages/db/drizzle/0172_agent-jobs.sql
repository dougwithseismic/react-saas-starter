CREATE TABLE "agent_job_schedules" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"instructions" text NOT NULL,
	"cadence" text NOT NULL,
	"weekday" integer DEFAULT 1 NOT NULL,
	"hour" integer DEFAULT 8 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"next_due_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"title" text NOT NULL,
	"schedule_id" text,
	"flow_id" text,
	"step_row_id" text,
	"step_id" text,
	"instructions" text NOT NULL,
	"person_email" text,
	"person_name" text,
	"user_id" text,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"claims" integer DEFAULT 0 NOT NULL,
	"claim_token_hash" text,
	"claimed_by" text,
	"claimed_at" timestamp with time zone,
	"lease_until" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"summary" text,
	"cancelled_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_job_schedules" ADD CONSTRAINT "agent_job_schedules_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_job_schedules" ADD CONSTRAINT "agent_job_schedules_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_schedule_id_agent_job_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."agent_job_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_flow_id_automation_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."automation_flows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_step_row_id_automation_flow_steps_id_fk" FOREIGN KEY ("step_row_id") REFERENCES "public"."automation_flow_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_claimed_by_user_id_fk" FOREIGN KEY ("claimed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_cancelled_by_user_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_job_schedules_due_idx" ON "agent_job_schedules" USING btree ("next_due_at") WHERE enabled;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_jobs_step_row_idx" ON "agent_jobs" USING btree ("step_row_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_jobs_schedule_due_idx" ON "agent_jobs" USING btree ("schedule_id","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_jobs_schedule_open_idx" ON "agent_jobs" USING btree ("schedule_id") WHERE status in ('waiting', 'claimed');--> statement-breakpoint
CREATE INDEX "agent_jobs_queue_idx" ON "agent_jobs" USING btree ("created_at") WHERE status in ('waiting', 'claimed');--> statement-breakpoint
CREATE INDEX "agent_jobs_status_idx" ON "agent_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "agent_jobs_recent_idx" ON "agent_jobs" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "agent_jobs_finished_idx" ON "agent_jobs" USING btree ("finished_at");--> statement-breakpoint
CREATE INDEX "agent_jobs_user_idx" ON "agent_jobs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "agent_jobs_flow_idx" ON "agent_jobs" USING btree ("flow_id");