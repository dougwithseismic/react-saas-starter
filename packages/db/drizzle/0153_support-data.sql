ALTER TABLE "support_contacts" DROP CONSTRAINT "support_contacts_user_id_user_id_fk";
--> statement-breakpoint
DROP INDEX "data_exports_account_building";--> statement-breakpoint
DROP INDEX "data_exports_organization_building";--> statement-breakpoint
ALTER TABLE "data_exports" ADD COLUMN "kind" text DEFAULT 'account' NOT NULL;--> statement-breakpoint
UPDATE "data_exports" SET "kind" = 'organization' WHERE "organization_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "support_contacts" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "support_conversations" ADD COLUMN "import_key" text;--> statement-breakpoint
ALTER TABLE "support_contacts" ADD CONSTRAINT "support_contacts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "data_exports_support_building" ON "data_exports" USING btree ("kind") WHERE "data_exports"."kind" = 'support' and "data_exports"."status" in ('pending', 'building');--> statement-breakpoint
CREATE UNIQUE INDEX "support_conversations_import_key_idx" ON "support_conversations" USING btree ("import_key") WHERE "support_conversations"."import_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "data_exports_account_building" ON "data_exports" USING btree ("user_id") WHERE "data_exports"."kind" = 'account' and "data_exports"."status" in ('pending', 'building');--> statement-breakpoint
CREATE UNIQUE INDEX "data_exports_organization_building" ON "data_exports" USING btree ("organization_id") WHERE "data_exports"."kind" = 'organization' and "data_exports"."status" in ('pending', 'building');