-- Waits at most 5 s for a lock (agent_tool_calls' ALTERs and indexes), so a
-- long query ahead of it fails the migration instead of queueing every tool
-- call behind it; run it again when that's done. Migrations run in one
-- transaction, so it's reset at the end.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "mcp_analytics_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"capture_arguments" boolean DEFAULT false NOT NULL,
	"send_to_posthog" boolean DEFAULT true NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_callers_daily" (
	"day" date NOT NULL,
	"harness" text NOT NULL,
	"callers" integer NOT NULL,
	"sessions" integer NOT NULL,
	CONSTRAINT "mcp_callers_daily_day_harness_pk" PRIMARY KEY("day","harness")
);
--> statement-breakpoint
CREATE TABLE "mcp_list_counts" (
	"day" date NOT NULL,
	"harness" text NOT NULL,
	"client_version" text DEFAULT '' NOT NULL,
	"method" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "mcp_list_counts_day_harness_client_version_method_pk" PRIMARY KEY("day","harness","client_version","method")
);
--> statement-breakpoint
CREATE TABLE "mcp_usage_daily" (
	"day" date NOT NULL,
	"tool" text NOT NULL,
	"harness" text NOT NULL,
	"client_version" text DEFAULT '' NOT NULL,
	"calls" integer NOT NULL,
	"errors" integer NOT NULL,
	"p50_ms" integer NOT NULL,
	"p95_ms" integer NOT NULL,
	"latency" integer[] NOT NULL,
	CONSTRAINT "mcp_usage_daily_day_tool_harness_client_version_pk" PRIMARY KEY("day","tool","harness","client_version")
);
--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "client_name" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "client_version" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "harness" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "protocol_version" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "error_type" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "error_message" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "caller_key" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "session_key" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "arg_keys" text[];--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "arguments" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "response" text;--> statement-breakpoint
ALTER TABLE "mcp_analytics_settings" ADD CONSTRAINT "mcp_analytics_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_tool_calls_caller_idx" ON "agent_tool_calls" USING btree ("caller_key","harness","created_at");--> statement-breakpoint
CREATE INDEX "agent_tool_calls_session_idx" ON "agent_tool_calls" USING btree ("session_key","created_at");--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
