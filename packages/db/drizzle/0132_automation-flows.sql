CREATE TABLE "automation_flow_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"flow_id" text NOT NULL,
	"email" text NOT NULL,
	"user_id" text,
	"name" text,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"entry_key" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"step_id" text,
	"step_started_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"claim_id" text,
	"reason" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "automation_flow_steps" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"flow_id" text NOT NULL,
	"step_id" text NOT NULL,
	"outcome" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"email" text,
	"tries" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "automation_flows" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"trigger" jsonb NOT NULL,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"repeat" boolean DEFAULT false NOT NULL,
	"starter" text,
	"created_by" text,
	"created_by_agent" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_by_agent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enabled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "automation_tags" (
	"email" text NOT NULL,
	"tag" text NOT NULL,
	"flow_id" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_tags_email_tag_pk" PRIMARY KEY("email","tag")
);
--> statement-breakpoint
CREATE TABLE "automation_unsubscribes" (
	"email" text PRIMARY KEY NOT NULL,
	"flow_id" text,
	"step_id" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automation_flow_runs" ADD CONSTRAINT "automation_flow_runs_flow_id_automation_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."automation_flows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_flow_runs" ADD CONSTRAINT "automation_flow_runs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_flow_steps" ADD CONSTRAINT "automation_flow_steps_run_id_automation_flow_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."automation_flow_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_flow_steps" ADD CONSTRAINT "automation_flow_steps_flow_id_automation_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."automation_flows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_flows" ADD CONSTRAINT "automation_flows_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_flows" ADD CONSTRAINT "automation_flows_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_tags" ADD CONSTRAINT "automation_tags_flow_id_automation_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."automation_flows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_unsubscribes" ADD CONSTRAINT "automation_unsubscribes_flow_id_automation_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."automation_flows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "automation_flow_runs_entry_idx" ON "automation_flow_runs" USING btree ("flow_id","email","entry_key");--> statement-breakpoint
CREATE UNIQUE INDEX "automation_flow_runs_active_idx" ON "automation_flow_runs" USING btree ("flow_id","email") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "automation_flow_runs_due_idx" ON "automation_flow_runs" USING btree ("due_at") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "automation_flow_runs_flow_idx" ON "automation_flow_runs" USING btree ("flow_id","status","step_id");--> statement-breakpoint
CREATE INDEX "automation_flow_runs_email_idx" ON "automation_flow_runs" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "automation_flow_steps_once_idx" ON "automation_flow_steps" USING btree ("run_id","step_id");--> statement-breakpoint
CREATE INDEX "automation_flow_steps_flow_idx" ON "automation_flow_steps" USING btree ("flow_id","step_id","outcome");--> statement-breakpoint
CREATE INDEX "automation_flow_steps_sent_idx" ON "automation_flow_steps" USING btree ("email","sent_at") WHERE outcome = 'sent';--> statement-breakpoint
CREATE INDEX "automation_flow_steps_recent_idx" ON "automation_flow_steps" USING btree ("flow_id","updated_at");--> statement-breakpoint
CREATE INDEX "automation_flows_status_idx" ON "automation_flows" USING btree ("status");--> statement-breakpoint
CREATE INDEX "automation_tags_tag_idx" ON "automation_tags" USING btree ("tag");--> statement-breakpoint
CREATE INDEX "subscribers_confirmed_idx" ON "subscribers" USING btree ("confirmed_at");