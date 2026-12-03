ALTER TABLE "design_tasks" ADD COLUMN "discarded" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "design_tasks" ADD COLUMN "apply_from" text;