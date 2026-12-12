ALTER TABLE "org_api_keys" ADD COLUMN IF NOT EXISTS "allowed_ips" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
ALTER TABLE "org_api_keys" ADD COLUMN IF NOT EXISTS "rate_limit_per_minute" integer DEFAULT 120 NOT NULL;
--> statement-breakpoint
ALTER TABLE "org_api_keys" ADD COLUMN IF NOT EXISTS "last_used_ip" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "api_idempotency_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'api_idempotency_keys_organization_id_organization_id_fk'
	) THEN
		ALTER TABLE "api_idempotency_keys" ADD CONSTRAINT "api_idempotency_keys_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "api_idempotency_keys_org_key_idx" ON "api_idempotency_keys" USING btree ("organization_id","idempotency_key","method","path");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_idempotency_keys_expires_idx" ON "api_idempotency_keys" USING btree ("expires_at");
