CREATE TABLE "affiliate_coupons" (
	"id" text PRIMARY KEY NOT NULL,
	"affiliate_id" text NOT NULL,
	"code" text NOT NULL,
	"stripe_promotion_code_id" text NOT NULL,
	"stripe_coupon_id" text NOT NULL,
	"discount" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deactivated_at" timestamp with time zone,
	CONSTRAINT "affiliate_coupons_code_unique" UNIQUE("code"),
	CONSTRAINT "affiliate_coupons_stripe_promotion_code_id_unique" UNIQUE("stripe_promotion_code_id")
);
--> statement-breakpoint
ALTER TABLE "affiliate_groups" ADD COLUMN "coupon_discount" jsonb;--> statement-breakpoint
ALTER TABLE "affiliate_groups" ADD COLUMN "stripe_coupon_id" text;--> statement-breakpoint
ALTER TABLE "affiliate_referrals" ADD COLUMN "coupon_id" text;--> statement-breakpoint
ALTER TABLE "affiliate_coupons" ADD CONSTRAINT "affiliate_coupons_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_coupons" ADD CONSTRAINT "affiliate_coupons_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_coupons_affiliate_idx" ON "affiliate_coupons" USING btree ("affiliate_id");--> statement-breakpoint
ALTER TABLE "affiliate_referrals" ADD CONSTRAINT "affiliate_referrals_coupon_id_affiliate_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."affiliate_coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_referrals_coupon_idx" ON "affiliate_referrals" USING btree ("coupon_id");