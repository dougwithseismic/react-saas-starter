CREATE TABLE "short_link_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"link_id" text NOT NULL,
	"from_destination" text,
	"to_destination" text NOT NULL,
	"source" text NOT NULL,
	"changed_by" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "short_link_clicks" (
	"id" text PRIMARY KEY NOT NULL,
	"link_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"referrer" text,
	"country" text,
	"device" text,
	"system" text,
	"browser" text,
	"visitor_id" text,
	"visitor_key" text NOT NULL,
	"user_id" text,
	"first" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "short_link_days" (
	"link_id" text NOT NULL,
	"day" date NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"scans" integer DEFAULT 0 NOT NULL,
	"unique_clicks" integer DEFAULT 0 NOT NULL,
	"unique_scans" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "short_link_days_link_id_day_pk" PRIMARY KEY("link_id","day")
);
--> statement-breakpoint
CREATE TABLE "short_link_swaps" (
	"id" text PRIMARY KEY NOT NULL,
	"link_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"to_destination" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "short_links" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"destination" text NOT NULL,
	"utm" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"expires_at" timestamp with time zone,
	"max_clicks" integer,
	"fallback" text,
	"qr" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"health_state" text DEFAULT 'unchecked' NOT NULL,
	"health_status" smallint,
	"health_reason" text,
	"health_checked_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "short_links_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "short_link_changes" ADD CONSTRAINT "short_link_changes_link_id_short_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."short_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_link_changes" ADD CONSTRAINT "short_link_changes_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_link_clicks" ADD CONSTRAINT "short_link_clicks_link_id_short_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."short_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_link_clicks" ADD CONSTRAINT "short_link_clicks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_link_days" ADD CONSTRAINT "short_link_days_link_id_short_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."short_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_link_swaps" ADD CONSTRAINT "short_link_swaps_link_id_short_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."short_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_link_swaps" ADD CONSTRAINT "short_link_swaps_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_links" ADD CONSTRAINT "short_links_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "short_link_changes_link_idx" ON "short_link_changes" USING btree ("link_id","at");--> statement-breakpoint
CREATE INDEX "short_link_clicks_link_idx" ON "short_link_clicks" USING btree ("link_id","at");--> statement-breakpoint
CREATE INDEX "short_link_clicks_visitor_idx" ON "short_link_clicks" USING btree ("visitor_id","at");--> statement-breakpoint
CREATE INDEX "short_link_clicks_user_idx" ON "short_link_clicks" USING btree ("user_id","at");--> statement-breakpoint
CREATE INDEX "short_link_clicks_key_idx" ON "short_link_clicks" USING btree ("link_id","visitor_key");--> statement-breakpoint
CREATE INDEX "short_link_days_day_idx" ON "short_link_days" USING btree ("day","link_id");--> statement-breakpoint
CREATE INDEX "short_link_swaps_due_idx" ON "short_link_swaps" USING btree ("at") WHERE applied_at is null;--> statement-breakpoint
CREATE INDEX "short_link_swaps_link_idx" ON "short_link_swaps" USING btree ("link_id","at");--> statement-breakpoint
CREATE INDEX "short_links_created_idx" ON "short_links" USING btree ("created_at");