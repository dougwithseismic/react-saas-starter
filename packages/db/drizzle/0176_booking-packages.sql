CREATE TABLE "booking_credits" (
	"id" text PRIMARY KEY NOT NULL,
	"package_id" text,
	"type_id" text,
	"title" text NOT NULL,
	"user_id" text NOT NULL,
	"order_id" text NOT NULL,
	"order_item_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"sessions" integer NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"voided" integer DEFAULT 0 NOT NULL,
	"expiry_days" integer,
	"paid_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"mail_pending" text,
	"mailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "booking_packages" (
	"id" text PRIMARY KEY NOT NULL,
	"type_id" text NOT NULL,
	"title" text NOT NULL,
	"sessions" integer NOT NULL,
	"price" integer NOT NULL,
	"expiry_days" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"product_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "credit_id" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "credit_back" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_credits" ADD CONSTRAINT "booking_credits_package_id_booking_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."booking_packages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_credits" ADD CONSTRAINT "booking_credits_type_id_booking_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."booking_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_credits" ADD CONSTRAINT "booking_credits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_credits" ADD CONSTRAINT "booking_credits_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_credits" ADD CONSTRAINT "booking_credits_order_item_id_store_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."store_order_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_packages" ADD CONSTRAINT "booking_packages_type_id_booking_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."booking_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_packages" ADD CONSTRAINT "booking_packages_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_credits_item_idx" ON "booking_credits" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "booking_credits_user_idx" ON "booking_credits" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "booking_credits_package_idx" ON "booking_credits" USING btree ("package_id","created_at");--> statement-breakpoint
CREATE INDEX "booking_credits_order_idx" ON "booking_credits" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "booking_credits_mail_idx" ON "booking_credits" USING btree ("updated_at") WHERE "booking_credits"."mail_pending" is not null;--> statement-breakpoint
CREATE INDEX "booking_packages_type_idx" ON "booking_packages" USING btree ("type_id");--> statement-breakpoint
CREATE INDEX "booking_packages_position_idx" ON "booking_packages" USING btree ("position","created_at");--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_credit_id_booking_credits_id_fk" FOREIGN KEY ("credit_id") REFERENCES "public"."booking_credits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_credit_idx" ON "bookings" USING btree ("credit_id");