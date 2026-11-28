CREATE TABLE "affiliate_flags" (
	"id" text PRIMARY KEY NOT NULL,
	"affiliate_id" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"organization_id" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"raised_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	CONSTRAINT "affiliate_flags_subject_key" UNIQUE("affiliate_id","kind","subject")
);
--> statement-breakpoint
CREATE TABLE "affiliate_rate_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"affiliate_id" text NOT NULL,
	"rate" jsonb,
	"changed_by" text,
	"changed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "affiliate_referred_payments" (
	"invoice_id" text PRIMARY KEY NOT NULL,
	"affiliate_id" text NOT NULL,
	"organization_id" text,
	"tag" text,
	"currency" text NOT NULL,
	"amount_paid" bigint NOT NULL,
	"base" bigint NOT NULL,
	"paid_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "affiliate_visits" ADD COLUMN "tag" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliate_visits" DROP CONSTRAINT "affiliate_visits_affiliate_id_day_pk";--> statement-breakpoint
ALTER TABLE "affiliate_visits" ADD CONSTRAINT "affiliate_visits_affiliate_id_day_tag_pk" PRIMARY KEY("affiliate_id","day","tag");--> statement-breakpoint
ALTER TABLE "affiliate_commissions" ADD COLUMN "tag" text;--> statement-breakpoint
ALTER TABLE "affiliate_referrals" ADD COLUMN "tag" text;--> statement-breakpoint
ALTER TABLE "affiliate_referrals" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "affiliate_signups" ADD COLUMN "tag" text;--> statement-breakpoint
ALTER TABLE "affiliates" ADD COLUMN "notify_decisions" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliates" ADD COLUMN "notify_commissions" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliates" ADD COLUMN "notify_payouts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliate_flags" ADD CONSTRAINT "affiliate_flags_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_flags" ADD CONSTRAINT "affiliate_flags_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_flags" ADD CONSTRAINT "affiliate_flags_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_rate_changes" ADD CONSTRAINT "affiliate_rate_changes_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_rate_changes" ADD CONSTRAINT "affiliate_rate_changes_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_referred_payments" ADD CONSTRAINT "affiliate_referred_payments_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_referred_payments" ADD CONSTRAINT "affiliate_referred_payments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_flags_status_idx" ON "affiliate_flags" USING btree ("status");--> statement-breakpoint
CREATE INDEX "affiliate_rate_changes_affiliate_idx" ON "affiliate_rate_changes" USING btree ("affiliate_id","changed_at");--> statement-breakpoint
CREATE INDEX "affiliate_referred_payments_paid_idx" ON "affiliate_referred_payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "affiliate_referred_payments_affiliate_idx" ON "affiliate_referred_payments" USING btree ("affiliate_id","paid_at");