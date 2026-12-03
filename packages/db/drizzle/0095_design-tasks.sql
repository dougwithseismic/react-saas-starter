CREATE TABLE "design_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"target" text,
	"target_name" text NOT NULL,
	"preset" text NOT NULL,
	"count" integer NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"view" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"note" text,
	"image" jsonb,
	"screenshots" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"variants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "design_tasks" ADD CONSTRAINT "design_tasks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_tasks" ADD CONSTRAINT "design_tasks_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "design_tasks_status_idx" ON "design_tasks" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "design_tasks_target_idx" ON "design_tasks" USING btree ("target","created_at");