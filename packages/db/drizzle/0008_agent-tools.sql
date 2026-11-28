CREATE TABLE "agent_tool_calls" (
	"id" text PRIMARY KEY NOT NULL,
	"tool" text NOT NULL,
	"user_id" text,
	"audience" text NOT NULL,
	"source" text NOT NULL,
	"ok" boolean NOT NULL,
	"duration_ms" integer NOT NULL,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_tool_settings" (
	"name" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"description" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tool_settings" ADD CONSTRAINT "agent_tool_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_tool_calls_created_idx" ON "agent_tool_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "agent_tool_calls_tool_created_idx" ON "agent_tool_calls" USING btree ("tool","created_at");