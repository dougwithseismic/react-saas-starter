ALTER TABLE "store_categories" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "store_categories" ADD CONSTRAINT "store_categories_design_id_pages_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_design_id_pages_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_categories_design_idx" ON "store_categories" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "store_products_design_idx" ON "store_products" USING btree ("design_id");