ALTER TABLE "store_cart_items" ADD COLUMN "bump" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store_order_items" ADD COLUMN "bump" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "bump_product_id" text;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "bump_price" integer;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "bump_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_bump_product_id_store_products_id_fk" FOREIGN KEY ("bump_product_id") REFERENCES "public"."store_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_products_bump_idx" ON "store_products" USING btree ("bump_product_id");