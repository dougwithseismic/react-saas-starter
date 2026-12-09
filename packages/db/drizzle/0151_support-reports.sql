ALTER TABLE "support_messages" ADD COLUMN "hello" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "support_conversations_created_idx" ON "support_conversations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "support_messages_created_idx" ON "support_messages" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "support_ratings_created_idx" ON "support_ratings" USING btree ("created_at");