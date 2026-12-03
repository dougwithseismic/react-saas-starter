ALTER TABLE "page_preview_links" ADD COLUMN "compare_before" text;--> statement-breakpoint
ALTER TABLE "page_preview_links" ADD COLUMN "compare_after" text;--> statement-breakpoint
ALTER TABLE "page_preview_links" ADD CONSTRAINT "page_preview_links_compare_pair" CHECK (("page_preview_links"."compare_before" is null) = ("page_preview_links"."compare_after" is null));