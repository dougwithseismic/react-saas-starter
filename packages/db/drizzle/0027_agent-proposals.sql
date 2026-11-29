CREATE TABLE "agent_tool_proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"tool" text NOT NULL,
	"input" jsonb NOT NULL,
	"user_id" text,
	"source" text NOT NULL,
	"status" text NOT NULL,
	"result" jsonb,
	"error_code" text,
	"error_message" text,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_tool_settings" ADD COLUMN "requires_approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_tool_proposals" ADD CONSTRAINT "agent_tool_proposals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tool_proposals" ADD CONSTRAINT "agent_tool_proposals_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_tool_proposals_status_created_idx" ON "agent_tool_proposals" USING btree ("status","created_at");