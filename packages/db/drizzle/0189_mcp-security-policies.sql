CREATE TABLE IF NOT EXISTS "api_security_policies" (
	"id" text PRIMARY KEY NOT NULL,
	"customer_api_enabled" boolean DEFAULT true NOT NULL,
	"customer_mcp_enabled" boolean DEFAULT true NOT NULL,
	"admin_api_keys_enabled" boolean DEFAULT true NOT NULL,
	"admin_mcp_keys_enabled" boolean DEFAULT true NOT NULL,
	"require_approval_for_destructive_mcp" boolean DEFAULT true NOT NULL,
	"max_key_expiry_days" integer,
	"default_rate_limit_per_minute" integer DEFAULT 120 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "api_security_events" (
	"id" text PRIMARY KEY NOT NULL,
	"surface" text NOT NULL,
	"event_type" text NOT NULL,
	"key_prefix" text,
	"organization_id" text,
	"ip_hash" text,
	"method" text,
	"path_or_tool" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "api_security_policies" ADD CONSTRAINT "api_security_policies_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_security_events_created_idx" ON "api_security_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_security_events_surface_type_idx" ON "api_security_events" USING btree ("surface","event_type","created_at");
