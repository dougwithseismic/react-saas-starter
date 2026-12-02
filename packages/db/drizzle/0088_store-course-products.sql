ALTER TABLE "affiliate_commissions" ADD COLUMN "store_order_id" text;--> statement-breakpoint
ALTER TABLE "affiliate_flags" ADD COLUMN "store_order_id" text;--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN "referral" jsonb;--> statement-breakpoint
ALTER TABLE "store_products" ADD COLUMN "course_id" text;--> statement-breakpoint
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_store_order_id_store_orders_id_fk" FOREIGN KEY ("store_order_id") REFERENCES "public"."store_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_flags" ADD CONSTRAINT "affiliate_flags_store_order_id_store_orders_id_fk" FOREIGN KEY ("store_order_id") REFERENCES "public"."store_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_commissions_store_order_idx" ON "affiliate_commissions" USING btree ("store_order_id");--> statement-breakpoint
CREATE INDEX "affiliate_flags_store_order_idx" ON "affiliate_flags" USING btree ("store_order_id");--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_course_id_unique" UNIQUE("course_id");