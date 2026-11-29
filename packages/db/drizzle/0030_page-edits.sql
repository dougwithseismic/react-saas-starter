CREATE TABLE "page_edits" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"status" text NOT NULL,
	"note" text NOT NULL,
	"fields" jsonb NOT NULL,
	"base_updated_at" timestamp with time zone NOT NULL,
	"user_id" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_edits" ADD CONSTRAINT "page_edits_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_edits" ADD CONSTRAINT "page_edits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_edits" ADD CONSTRAINT "page_edits_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_edits_page_status_idx" ON "page_edits" USING btree ("page_id","status");--> statement-breakpoint
CREATE INDEX "page_edits_status_created_idx" ON "page_edits" USING btree ("status","created_at");