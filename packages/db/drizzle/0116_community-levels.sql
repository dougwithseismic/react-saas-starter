CREATE TABLE "community_point_adjustments" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"points" integer NOT NULL,
	"reason" text NOT NULL,
	"by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community_point_reviews" (
	"user_a" text NOT NULL,
	"user_b" text NOT NULL,
	"dismissed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"by_id" text,
	CONSTRAINT "community_point_reviews_user_a_user_b_pk" PRIMARY KEY("user_a","user_b")
);
--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_settings" ADD COLUMN "levels" jsonb;--> statement-breakpoint
ALTER TABLE "community_point_adjustments" ADD CONSTRAINT "community_point_adjustments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_point_adjustments" ADD CONSTRAINT "community_point_adjustments_by_id_user_id_fk" FOREIGN KEY ("by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_point_reviews" ADD CONSTRAINT "community_point_reviews_user_a_user_id_fk" FOREIGN KEY ("user_a") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_point_reviews" ADD CONSTRAINT "community_point_reviews_user_b_user_id_fk" FOREIGN KEY ("user_b") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_point_reviews" ADD CONSTRAINT "community_point_reviews_by_id_user_id_fk" FOREIGN KEY ("by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_point_adjustments_user_idx" ON "community_point_adjustments" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "community_point_adjustments_created_idx" ON "community_point_adjustments" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "community_posts_answer_idx" ON "community_posts" USING btree ("answer_id") WHERE "community_posts"."answer_id" is not null;--> statement-breakpoint
CREATE INDEX "community_reactions_created_idx" ON "community_reactions" USING btree ("created_at");