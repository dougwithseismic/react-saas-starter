CREATE TABLE "billing_yearly_offers" (
	"id" text PRIMARY KEY NOT NULL,
	"subscription_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"renews_at" timestamp with time zone NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL,
	"emailed_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"dismissed_by" text
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "price_interval" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "price_interval_count" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "price_amount" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "price_currency" text;--> statement-breakpoint
ALTER TABLE "billing_yearly_offers" ADD CONSTRAINT "billing_yearly_offers_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_yearly_offers" ADD CONSTRAINT "billing_yearly_offers_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_yearly_offers" ADD CONSTRAINT "billing_yearly_offers_dismissed_by_user_id_fk" FOREIGN KEY ("dismissed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_yearly_offers_renewal_idx" ON "billing_yearly_offers" USING btree ("subscription_id","renews_at");--> statement-breakpoint
CREATE INDEX "billing_yearly_offers_org_idx" ON "billing_yearly_offers" USING btree ("organization_id");