ALTER TABLE "store_products" ADD COLUMN "page_id" text;--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_order_items_product_idx" ON "store_order_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "store_orders_email_idx" ON "store_orders" USING btree (lower("email"));--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_page_id_unique" UNIQUE("page_id");