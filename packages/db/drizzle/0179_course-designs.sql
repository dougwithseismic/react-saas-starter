ALTER TABLE "courses" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_design_id_pages_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "courses_design_idx" ON "courses" USING btree ("design_id");