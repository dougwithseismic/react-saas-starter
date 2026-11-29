CREATE TABLE "page_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"segment" text NOT NULL,
	"value" text NOT NULL,
	"content" jsonb NOT NULL,
	"label" text NOT NULL,
	"experiment_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text
);
--> statement-breakpoint
ALTER TABLE "page_rules" ADD CONSTRAINT "page_rules_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_rules" ADD CONSTRAINT "page_rules_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_rules" ADD CONSTRAINT "page_rules_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "page_rules_page_audience" ON "page_rules" USING btree ("page_id","segment","value");