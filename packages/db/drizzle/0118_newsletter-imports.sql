CREATE TABLE "newsletter_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"platform" text NOT NULL,
	"kind" text NOT NULL,
	"rows" integer NOT NULL,
	"counts" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "newsletter_imports" ADD CONSTRAINT "newsletter_imports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "newsletter_imports_created_idx" ON "newsletter_imports" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "newsletter_posts" ADD CONSTRAINT "newsletter_posts_origin_unique" UNIQUE("origin");