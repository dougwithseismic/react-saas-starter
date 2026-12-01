CREATE TABLE "app_events" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"key" text,
	"payload" jsonb NOT NULL,
	"test" boolean DEFAULT false NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_events_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "guard_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"guard" text NOT NULL,
	"outcome" text NOT NULL,
	"message" text NOT NULL,
	"error" text,
	"stack" text,
	"input" jsonb,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hook_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"manual" boolean DEFAULT false NOT NULL,
	"outcome" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"error" text,
	"stack" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hook_attempts_run_attempt_unique" UNIQUE("run_id","attempt")
);
--> statement-breakpoint
CREATE TABLE "hook_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"event_name" text NOT NULL,
	"hook" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now(),
	"last_error" text,
	"finished_at" timestamp with time zone,
	"test" boolean DEFAULT false NOT NULL,
	"claim_token" text,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hook_runs_event_hook_unique" UNIQUE("event_id","hook")
);
--> statement-breakpoint
ALTER TABLE "hook_attempts" ADD CONSTRAINT "hook_attempts_run_id_hook_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."hook_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hook_runs" ADD CONSTRAINT "hook_runs_event_id_app_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."app_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_events_occurred_idx" ON "app_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "guard_runs_created_idx" ON "guard_runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "hook_runs_due_idx" ON "hook_runs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "hook_runs_event_hook_idx" ON "hook_runs" USING btree ("event_name","hook","created_at");--> statement-breakpoint
CREATE INDEX "hook_runs_created_idx" ON "hook_runs" USING btree ("created_at");