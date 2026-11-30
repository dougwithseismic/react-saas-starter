ALTER TABLE "forms" ADD COLUMN "screens" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "published_screens" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "form_submissions_attempt_idx" ON "form_submissions" USING btree ("form_id",("context" ->> 'attempt')) WHERE ("form_submissions"."context" ->> 'attempt') is not null;