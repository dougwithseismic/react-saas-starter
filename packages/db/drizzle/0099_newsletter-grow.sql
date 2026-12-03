CREATE TABLE "newsletter_referral_codes" (
	"subscriber_id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_referral_codes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "newsletter_referral_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"subscriber_id" text NOT NULL,
	"reward_id" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "newsletter_referral_rewards" (
	"id" text PRIMARY KEY NOT NULL,
	"referrals" integer NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"download_id" text,
	"course_id" text,
	"code" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_referral_rewards_referrals_unique" UNIQUE("referrals")
);
--> statement-breakpoint
CREATE TABLE "newsletter_referrals" (
	"id" text PRIMARY KEY NOT NULL,
	"referrer_id" text NOT NULL,
	"referred_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "newsletter_referrals_referred_id_unique" UNIQUE("referred_id")
);
--> statement-breakpoint
CREATE TABLE "newsletter_visits" (
	"id" text PRIMARY KEY NOT NULL,
	"campaign" text NOT NULL,
	"visitor_id" text NOT NULL,
	"user_id" text,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_welcome_emails" (
	"id" text PRIMARY KEY NOT NULL,
	"sequence" text NOT NULL,
	"step" integer NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"delay_days" integer DEFAULT 0 NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"preheader" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "newsletter_sends" ALTER COLUMN "post_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "newsletter_deliveries" ADD COLUMN "variant" text;--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD COLUMN "subject_b" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD COLUMN "subject_test" jsonb;--> statement-breakpoint
ALTER TABLE "newsletter_sends" ADD COLUMN "welcome_email_id" text;--> statement-breakpoint
ALTER TABLE "newsletter_sends" ADD COLUMN "subject_test" jsonb;--> statement-breakpoint
ALTER TABLE "newsletter_settings" ADD COLUMN "referrals_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "newsletter_referral_codes" ADD CONSTRAINT "newsletter_referral_codes_subscriber_id_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referral_grants" ADD CONSTRAINT "newsletter_referral_grants_subscriber_id_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referral_grants" ADD CONSTRAINT "newsletter_referral_grants_reward_id_newsletter_referral_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."newsletter_referral_rewards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referral_rewards" ADD CONSTRAINT "newsletter_referral_rewards_download_id_downloads_id_fk" FOREIGN KEY ("download_id") REFERENCES "public"."downloads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referral_rewards" ADD CONSTRAINT "newsletter_referral_rewards_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referral_rewards" ADD CONSTRAINT "newsletter_referral_rewards_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referrals" ADD CONSTRAINT "newsletter_referrals_referrer_id_subscribers_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_referrals" ADD CONSTRAINT "newsletter_referrals_referred_id_subscribers_id_fk" FOREIGN KEY ("referred_id") REFERENCES "public"."subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_visits" ADD CONSTRAINT "newsletter_visits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_welcome_emails" ADD CONSTRAINT "newsletter_welcome_emails_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_referral_grants_once" ON "newsletter_referral_grants" USING btree ("subscriber_id","reward_id");--> statement-breakpoint
CREATE INDEX "newsletter_referrals_referrer_idx" ON "newsletter_referrals" USING btree ("referrer_id","status");--> statement-breakpoint
CREATE INDEX "newsletter_visits_campaign_idx" ON "newsletter_visits" USING btree ("campaign","at");--> statement-breakpoint
CREATE INDEX "newsletter_visits_visitor_idx" ON "newsletter_visits" USING btree ("visitor_id","at");--> statement-breakpoint
CREATE INDEX "newsletter_visits_user_idx" ON "newsletter_visits" USING btree ("user_id","at");--> statement-breakpoint
ALTER TABLE "newsletter_sends" ADD CONSTRAINT "newsletter_sends_welcome_email_id_newsletter_welcome_emails_id_fk" FOREIGN KEY ("welcome_email_id") REFERENCES "public"."newsletter_welcome_emails"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_sends_one_welcome" ON "newsletter_sends" USING btree ("welcome_email_id") WHERE "newsletter_sends"."kind" = 'welcome';