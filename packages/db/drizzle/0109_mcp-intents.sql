-- MCP intents and missing capabilities (PRD 113, part B): the intent an
-- agent gives in a tool's context argument, the setting that offers it, and
-- what agents asked for and didn't find. New tables, nullable columns, a
-- defaulted boolean and two partial indexes of the few calls that carry an
-- intent or name no tool: nothing is rewritten. agent_tool_calls is busy, so
-- its changes fail rather than queue every tool call behind a long query.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "agent_capability_groups" (
	"key" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"built_tool" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_capability_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"group_key" text NOT NULL,
	"goal" text,
	"wanted" text,
	"rating" integer,
	"feedback" text,
	"suggested" text[] NOT NULL,
	"user_id" text,
	"caller_key" text,
	"harness" text,
	"client_version" text,
	"session_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "intent" text;--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD COLUMN "intent_source" text;--> statement-breakpoint
ALTER TABLE "mcp_analytics_settings" ADD COLUMN "context_parameter" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_capability_groups" ADD CONSTRAINT "agent_capability_groups_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_capability_requests" ADD CONSTRAINT "agent_capability_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_capability_requests_created_idx" ON "agent_capability_requests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "agent_capability_requests_group_idx" ON "agent_capability_requests" USING btree ("group_key","created_at");--> statement-breakpoint
CREATE INDEX "agent_capability_requests_caller_idx" ON "agent_capability_requests" USING btree ("caller_key","created_at");--> statement-breakpoint
CREATE INDEX "agent_tool_calls_intent_idx" ON "agent_tool_calls" USING btree ("created_at") WHERE "agent_tool_calls"."intent" is not null;--> statement-breakpoint
CREATE INDEX "agent_tool_calls_unknown_idx" ON "agent_tool_calls" USING btree ("created_at") WHERE "agent_tool_calls"."error_type" = 'unknown_tool';