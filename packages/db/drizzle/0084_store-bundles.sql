CREATE TABLE "store_bundle_items" (
	"id" text PRIMARY KEY NOT NULL,
	"bundle_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"product_id" text,
	"variant_id" text,
	"course_id" text,
	"quantity" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_cart_items" ADD COLUMN "choices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "store_order_items" ADD COLUMN "bundle_line_id" text;--> statement-breakpoint
ALTER TABLE "store_order_items" ADD COLUMN "course_id" text;--> statement-breakpoint
ALTER TABLE "store_order_items" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_bundle_items" ADD CONSTRAINT "store_bundle_items_bundle_id_store_products_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_bundle_items" ADD CONSTRAINT "store_bundle_items_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_bundle_items" ADD CONSTRAINT "store_bundle_items_variant_id_store_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."store_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_bundle_items" ADD CONSTRAINT "store_bundle_items_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_bundle_items_bundle_idx" ON "store_bundle_items" USING btree ("bundle_id","position");--> statement-breakpoint
CREATE INDEX "store_bundle_items_product_idx" ON "store_bundle_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "store_bundle_items_course_idx" ON "store_bundle_items" USING btree ("course_id");--> statement-breakpoint
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_order_items_course_idx" ON "store_order_items" USING btree ("course_id");