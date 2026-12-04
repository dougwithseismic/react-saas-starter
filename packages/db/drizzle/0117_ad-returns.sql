CREATE TABLE "ad_accounts" (
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"currency" text,
	"imported_at" timestamp with time zone,
	"error" text,
	"error_at" timestamp with time zone,
	CONSTRAINT "ad_accounts_platform_account_id_pk" PRIMARY KEY("platform","account_id")
);
--> statement-breakpoint
CREATE TABLE "ad_spend" (
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"day" date NOT NULL,
	"campaign_id" text NOT NULL,
	"campaign_name" text NOT NULL,
	"ad_set_id" text NOT NULL,
	"ad_set_name" text NOT NULL,
	"ad_id" text NOT NULL,
	"ad_name" text NOT NULL,
	"currency" text NOT NULL,
	"spend" bigint NOT NULL,
	"impressions" integer NOT NULL,
	"clicks" integer NOT NULL,
	"purchases" integer DEFAULT 0 NOT NULL,
	"purchase_value" bigint DEFAULT 0 NOT NULL,
	"imported_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ad_spend_platform_account_id_ad_id_day_pk" PRIMARY KEY("platform","account_id","ad_id","day")
);
--> statement-breakpoint
CREATE TABLE "ad_visits" (
	"id" text PRIMARY KEY NOT NULL,
	"platform" text NOT NULL,
	"visitor_id" text NOT NULL,
	"user_id" text,
	"campaign" text,
	"content" text,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exchange_rates" (
	"day" date NOT NULL,
	"currency" text NOT NULL,
	"per_euro" double precision NOT NULL,
	CONSTRAINT "exchange_rates_currency_day_pk" PRIMARY KEY("currency","day")
);
--> statement-breakpoint
ALTER TABLE "paid_invoices" ADD COLUMN "amount_refunded" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_visits" ADD CONSTRAINT "ad_visits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_spend_day_idx" ON "ad_spend" USING btree ("day");--> statement-breakpoint
CREATE INDEX "ad_visits_visitor_idx" ON "ad_visits" USING btree ("visitor_id","at");--> statement-breakpoint
CREATE INDEX "ad_visits_user_idx" ON "ad_visits" USING btree ("user_id","at");--> statement-breakpoint
CREATE INDEX "ad_visits_at_idx" ON "ad_visits" USING btree ("at");