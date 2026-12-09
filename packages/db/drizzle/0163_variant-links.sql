ALTER TABLE "experiment_assignments" ADD COLUMN "link_id" text;--> statement-breakpoint
ALTER TABLE "experiment_assignments" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "short_link_swaps" ADD COLUMN "pin_experiment_id" text;--> statement-breakpoint
ALTER TABLE "short_link_swaps" ADD COLUMN "pin_variant_key" text;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "pin_experiment_id" text;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "pin_variant_key" text;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "target_pins" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "experiment_assignments" ADD CONSTRAINT "experiment_assignments_link_id_short_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."short_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "experiment_assignments_link_idx" ON "experiment_assignments" USING btree ("link_id","experiment_id") WHERE "experiment_assignments"."link_id" is not null;