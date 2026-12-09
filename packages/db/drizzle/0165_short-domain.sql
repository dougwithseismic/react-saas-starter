CREATE TABLE "short_link_domains" (
	"host" text PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"records" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reason" text,
	"provider_ref" text,
	"checked_at" timestamp with time zone,
	"live_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "imported_from" text;--> statement-breakpoint
ALTER TABLE "short_link_domains" ADD CONSTRAINT "short_link_domains_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;