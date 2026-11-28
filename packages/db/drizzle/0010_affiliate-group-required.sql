-- Every affiliate belongs to a group. Those who had none were in the default
-- group: put them there, with a membership from the start so commissions
-- read the same group for any invoice.
INSERT INTO "affiliate_groups" ("id", "slug", "name", "description", "is_default") SELECT 'default', 'default', 'Everyone', 'Affiliates who joined without a group link or an invite.', true WHERE NOT EXISTS (SELECT 1 FROM "affiliate_groups" WHERE "is_default");--> statement-breakpoint
INSERT INTO "affiliate_group_memberships" ("id", "affiliate_id", "group_id", "changed_at") SELECT gen_random_uuid()::text, a."id", g."id", to_timestamp(0) FROM "affiliates" a CROSS JOIN (SELECT "id" FROM "affiliate_groups" WHERE "is_default") g WHERE a."group_id" IS NULL AND NOT EXISTS (SELECT 1 FROM "affiliate_group_memberships" m WHERE m."affiliate_id" = a."id");--> statement-breakpoint
UPDATE "affiliates" SET "group_id" = (SELECT "id" FROM "affiliate_groups" WHERE "is_default") WHERE "group_id" IS NULL;--> statement-breakpoint
ALTER TABLE "affiliates" ALTER COLUMN "group_id" SET NOT NULL;
