ALTER TABLE "affiliate_commissions" ADD COLUMN "uncapped" bigint;--> statement-breakpoint
ALTER TABLE "affiliate_commissions" ADD COLUMN "cap" text;--> statement-breakpoint
ALTER TABLE "affiliate_commissions" ADD COLUMN "cap_limit" bigint;--> statement-breakpoint
ALTER TABLE "affiliate_group_rate_changes" ADD COLUMN "caps" jsonb;--> statement-breakpoint
ALTER TABLE "affiliate_groups" ADD COLUMN "caps" jsonb;--> statement-breakpoint
CREATE INDEX "affiliate_commissions_affiliate_earned_idx" ON "affiliate_commissions" USING btree ("affiliate_id","earned_at");