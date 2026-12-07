CREATE TABLE "review_asks" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"product_id" text,
	"course_id" text,
	"dismissed_at" timestamp with time zone,
	"email_status" text,
	"email_group" text,
	"email_tries" integer DEFAULT 0 NOT NULL,
	"email_tried_at" timestamp with time zone,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_asks_one_target" CHECK (("review_asks"."kind" = 'product' and "review_asks"."product_id" is not null and "review_asks"."course_id" is null)
        or ("review_asks"."kind" = 'course' and "review_asks"."course_id" is not null and "review_asks"."product_id" is null)
        or ("review_asks"."kind" = 'community' and "review_asks"."product_id" is null and "review_asks"."course_id" is null))
);
--> statement-breakpoint
CREATE TABLE "review_email_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"emails" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"ask_after_days" integer DEFAULT 7 NOT NULL,
	"member_days" integer DEFAULT 30 NOT NULL,
	"ask_by_email" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"product_id" text,
	"course_id" text,
	"user_id" text NOT NULL,
	"rating" integer NOT NULL,
	"body" text NOT NULL,
	"verified_by" text NOT NULL,
	"member_days" integer,
	"hidden_at" timestamp with time zone,
	"hidden_by" text,
	"hidden_reason" text DEFAULT '' NOT NULL,
	"hidden_told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_rating" CHECK ("reviews"."rating" between 1 and 5),
	CONSTRAINT "reviews_one_target" CHECK (("reviews"."kind" = 'product' and "reviews"."product_id" is not null and "reviews"."course_id" is null)
        or ("reviews"."kind" = 'course' and "reviews"."course_id" is not null and "reviews"."product_id" is null)
        or ("reviews"."kind" = 'community' and "reviews"."product_id" is null and "reviews"."course_id" is null))
);
--> statement-breakpoint
ALTER TABLE "review_asks" ADD CONSTRAINT "review_asks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_asks" ADD CONSTRAINT "review_asks_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_asks" ADD CONSTRAINT "review_asks_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_email_settings" ADD CONSTRAINT "review_email_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_hidden_by_user_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "review_asks_product_once" ON "review_asks" USING btree ("user_id","product_id") WHERE "review_asks"."product_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "review_asks_course_once" ON "review_asks" USING btree ("user_id","course_id") WHERE "review_asks"."course_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "review_asks_community_once" ON "review_asks" USING btree ("user_id") WHERE "review_asks"."kind" = 'community';--> statement-breakpoint
CREATE INDEX "review_asks_unsent_idx" ON "review_asks" USING btree ("email_tried_at") WHERE "review_asks"."email_status" = 'claimed';--> statement-breakpoint
CREATE INDEX "review_asks_group_idx" ON "review_asks" USING btree ("email_group") WHERE "review_asks"."email_group" is not null;--> statement-breakpoint
CREATE INDEX "review_asks_product_idx" ON "review_asks" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "review_asks_course_idx" ON "review_asks" USING btree ("course_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_product_once" ON "reviews" USING btree ("user_id","product_id") WHERE "reviews"."product_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_course_once" ON "reviews" USING btree ("user_id","course_id") WHERE "reviews"."course_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_community_once" ON "reviews" USING btree ("user_id") WHERE "reviews"."kind" = 'community';--> statement-breakpoint
CREATE INDEX "reviews_product_idx" ON "reviews" USING btree ("product_id","created_at") WHERE "reviews"."product_id" is not null;--> statement-breakpoint
CREATE INDEX "reviews_course_idx" ON "reviews" USING btree ("course_id","created_at") WHERE "reviews"."course_id" is not null;--> statement-breakpoint
CREATE INDEX "reviews_created_idx" ON "reviews" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "reviews_hidden_by_idx" ON "reviews" USING btree ("hidden_by");--> statement-breakpoint
CREATE INDEX "reviews_untold_idx" ON "reviews" USING btree ("hidden_at") WHERE "reviews"."hidden_at" is not null and "reviews"."hidden_told_at" is null;