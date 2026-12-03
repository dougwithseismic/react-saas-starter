-- Clear resolved (PRD 111, part B) archives notes instead of deleting them.
-- Two nullable columns and a foreign key on a column that's all null:
-- nothing is rewritten. Waits at most 5 s for the table's lock, so a long
-- query ahead of it fails the migration instead of queueing every comment
-- behind it; run it again when that's done.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "archived_by" text;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD CONSTRAINT "page_comment_threads_archived_by_user_id_fk" FOREIGN KEY ("archived_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;