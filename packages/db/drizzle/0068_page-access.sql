CREATE TABLE "page_folder_access" (
	"folder" text PRIMARY KEY NOT NULL,
	"access" jsonb NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "access" jsonb;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "default_paywall" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "page_folder_access" ADD CONSTRAINT "page_folder_access_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;