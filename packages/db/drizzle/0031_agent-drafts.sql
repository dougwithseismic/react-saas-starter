ALTER TABLE "answers" ADD COLUMN "sources" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "answers" ADD COLUMN "agent_drafted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "answers" ADD COLUMN "agent_revision" jsonb;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "agent_drafted_at" timestamp with time zone;