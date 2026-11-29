ALTER TABLE "experiment_assignments" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "experiment_assignments" ADD COLUMN "revenue" bigint;--> statement-breakpoint
ALTER TABLE "experiment_assignments" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "experiments" ADD COLUMN "reward" text DEFAULT 'conversions' NOT NULL;--> statement-breakpoint
ALTER TABLE "experiments" ADD COLUMN "context" text;