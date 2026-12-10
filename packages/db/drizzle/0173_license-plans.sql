CREATE TABLE "license_plans" (
	"plan_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"activation_limit" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "license_keys" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "license_keys" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "license_keys" ADD CONSTRAINT "license_keys_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "license_keys_organization_idx" ON "license_keys" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "license_keys" ADD CONSTRAINT "license_keys_one_source" CHECK (("license_keys"."order_id" is null) <> ("license_keys"."organization_id" is null));