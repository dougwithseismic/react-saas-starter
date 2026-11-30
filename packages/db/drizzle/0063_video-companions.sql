ALTER TABLE "media_assets" ADD COLUMN "poster_id" text;--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "captions_id" text;--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "alternate_id" text;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_poster_id_media_assets_id_fk" FOREIGN KEY ("poster_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_captions_id_media_assets_id_fk" FOREIGN KEY ("captions_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_alternate_id_media_assets_id_fk" FOREIGN KEY ("alternate_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_assets_poster_idx" ON "media_assets" USING btree ("poster_id");--> statement-breakpoint
CREATE INDEX "media_assets_captions_idx" ON "media_assets" USING btree ("captions_id");--> statement-breakpoint
CREATE INDEX "media_assets_alternate_idx" ON "media_assets" USING btree ("alternate_id");