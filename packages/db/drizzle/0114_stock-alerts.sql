CREATE TABLE "store_stock_alerts" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "store_stock_alerts" ADD CONSTRAINT "store_stock_alerts_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_stock_alerts_product_email_idx" ON "store_stock_alerts" USING btree ("product_id","email");--> statement-breakpoint
CREATE INDEX "store_stock_alerts_waiting_idx" ON "store_stock_alerts" USING btree ("product_id") WHERE "store_stock_alerts"."sent_at" is null;--> statement-breakpoint
CREATE INDEX "store_stock_alerts_email_idx" ON "store_stock_alerts" USING btree ("email");