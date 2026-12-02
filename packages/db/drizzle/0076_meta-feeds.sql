CREATE TABLE "meta_events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_name" text NOT NULL,
	"event_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"test_code" text,
	"order_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "meta_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"test_event_code" text DEFAULT '' NOT NULL,
	"limited_data_use" boolean DEFAULT true NOT NULL,
	"paused_until" timestamp with time zone,
	"pause_reason" text,
	"paused_token" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_feed_categories" (
	"category_id" text PRIMARY KEY NOT NULL,
	"google_category" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_feed_fetches" (
	"id" text PRIMARY KEY NOT NULL,
	"feed_id" text NOT NULL,
	"format" text NOT NULL,
	"user_agent" text DEFAULT '' NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_feed_products" (
	"product_id" text PRIMARY KEY NOT NULL,
	"brand" text DEFAULT '' NOT NULL,
	"condition" text DEFAULT 'new' NOT NULL,
	"gender" text DEFAULT '' NOT NULL,
	"age_group" text DEFAULT '' NOT NULL,
	"google_category" text DEFAULT '' NOT NULL,
	"allow_digital" boolean DEFAULT false NOT NULL,
	"title_template" text DEFAULT '' NOT NULL,
	"description_template" text DEFAULT '' NOT NULL,
	"identifiers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_feeds" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"destination" text DEFAULT 'meta' NOT NULL,
	"token" text NOT NULL,
	"rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"title_template" text DEFAULT '{product}' NOT NULL,
	"description_template" text DEFAULT '{description}' NOT NULL,
	"labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"push" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"built_at" timestamp with time zone,
	"build_hash" text,
	"xml" text,
	"csv" text,
	"row_count" integer DEFAULT 0 NOT NULL,
	"held_count" integer DEFAULT 0 NOT NULL,
	"excluded_count" integer DEFAULT 0 NOT NULL,
	"report" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pushed_rows" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"pushed_at" timestamp with time zone,
	"push_status" text,
	"source_stamp" text,
	"push_failures" integer DEFAULT 0 NOT NULL,
	"push_retry_at" timestamp with time zone,
	"push_hold" jsonb,
	"push_archive_ok" integer,
	"push_batches" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "store_feeds_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "meta_events" ADD CONSTRAINT "meta_events_order_id_store_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meta_settings" ADD CONSTRAINT "meta_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_feed_categories" ADD CONSTRAINT "store_feed_categories_category_id_store_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."store_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_feed_fetches" ADD CONSTRAINT "store_feed_fetches_feed_id_store_feeds_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."store_feeds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_feed_products" ADD CONSTRAINT "store_feed_products_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_feeds" ADD CONSTRAINT "store_feeds_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_feeds" ADD CONSTRAINT "store_feeds_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meta_events_event_idx" ON "meta_events" USING btree ("event_name","event_id");--> statement-breakpoint
CREATE INDEX "meta_events_due_idx" ON "meta_events" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "meta_events_created_idx" ON "meta_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "meta_events_order_idx" ON "meta_events" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "store_feed_fetches_feed_idx" ON "store_feed_fetches" USING btree ("feed_id","fetched_at");