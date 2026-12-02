CREATE TABLE "paywall_link_sends" (
	"subscriber_id" text NOT NULL,
	"day" text NOT NULL,
	"sends" integer DEFAULT 0 NOT NULL,
	"last_sent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "paywall_link_sends_subscriber_id_day_pk" PRIMARY KEY("subscriber_id","day")
);
--> statement-breakpoint
CREATE TABLE "paywall_readers" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"subscriber_id" text,
	"email_at" timestamp with time zone,
	"email_paywall" text,
	"link_sent_at" timestamp with time zone,
	"bound_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paywall_reads" (
	"subject" text NOT NULL,
	"month" text NOT NULL,
	"target" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "paywall_reads_subject_month_target_pk" PRIMARY KEY("subject","month","target")
);
--> statement-breakpoint
CREATE TABLE "paywall_source_reads" (
	"source" text NOT NULL,
	"day" text NOT NULL,
	"reads" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "paywall_source_reads_source_day_pk" PRIMARY KEY("source","day")
);
--> statement-breakpoint
ALTER TABLE "answers" ADD COLUMN "access" jsonb;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "paywall_meter" jsonb DEFAULT '{"reads":3}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "paywall_link_sends" ADD CONSTRAINT "paywall_link_sends_subscriber_id_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paywall_readers" ADD CONSTRAINT "paywall_readers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paywall_readers" ADD CONSTRAINT "paywall_readers_subscriber_id_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."subscribers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "paywall_readers_user_idx" ON "paywall_readers" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "paywall_readers_subscriber_idx" ON "paywall_readers" USING btree ("subscriber_id") WHERE "paywall_readers"."subscriber_id" is not null;--> statement-breakpoint
CREATE INDEX "paywall_readers_email_at_idx" ON "paywall_readers" USING btree ("email_at") WHERE "paywall_readers"."email_at" is not null;--> statement-breakpoint
CREATE INDEX "paywall_reads_month_idx" ON "paywall_reads" USING btree ("month");