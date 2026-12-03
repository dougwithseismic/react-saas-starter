-- Notes on components (PRD 111) are comment threads with no page. Only
-- nullable columns, a dropped NOT NULL, a foreign key on a column that's
-- all null and an index: nothing is rewritten. Waits at most 5 s for the
-- table's lock, so a long query ahead of it fails the migration instead of
-- queueing every comment behind it; run it again when that's done.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "page_comment_threads" ALTER COLUMN "page_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "component" text;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "variant" text;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "pin" jsonb;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "design_task_id" text;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "fixed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD CONSTRAINT "page_comment_threads_design_task_id_design_tasks_id_fk" FOREIGN KEY ("design_task_id") REFERENCES "public"."design_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_comment_threads_component_idx" ON "page_comment_threads" USING btree ("component","last_activity_at");
