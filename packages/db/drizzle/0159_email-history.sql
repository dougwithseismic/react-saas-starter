CREATE TABLE "email_account_drafts" (
	"kind" text PRIMARY KEY NOT NULL,
	"design" jsonb NOT NULL,
	"subject" text NOT NULL,
	"preheader" text NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"number" integer NOT NULL,
	"event" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"changes" jsonb NOT NULL,
	"sealed" boolean DEFAULT false NOT NULL,
	"author_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_preview_links" ALTER COLUMN "page_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "email_templates" ADD COLUMN "design" jsonb;--> statement-breakpoint
ALTER TABLE "page_comment_threads" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "page_preview_links" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "email_account_drafts" ADD CONSTRAINT "email_account_drafts_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_versions" ADD CONSTRAINT "email_versions_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_versions_email_number_idx" ON "email_versions" USING btree ("email","number");--> statement-breakpoint
CREATE INDEX "email_versions_created_idx" ON "email_versions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "page_comment_threads_email_idx" ON "page_comment_threads" USING btree ("email");--> statement-breakpoint
CREATE INDEX "page_preview_links_email_idx" ON "page_preview_links" USING btree ("email");--> statement-breakpoint
ALTER TABLE "page_preview_links" ADD CONSTRAINT "page_preview_links_one_place" CHECK (("page_preview_links"."page_id" is null) <> ("page_preview_links"."email" is null));