-- Open a pull request (PRD 112, part B): a ship task's review board and the
-- pull request's address, and the site setting that makes Ship publish only
-- approved boards. New nullable columns and a defaulted boolean: nothing is
-- rewritten.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "design_tasks" ADD COLUMN "board_id" text;--> statement-breakpoint
ALTER TABLE "design_tasks" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "ship_requires_approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "design_tasks" ADD CONSTRAINT "design_tasks_board_id_review_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."review_boards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "design_tasks_board_idx" ON "design_tasks" USING btree ("board_id","created_at");