ALTER TABLE "experiment_variants" ADD COLUMN "base" jsonb;--> statement-breakpoint
-- Variants made before this column were copied from the page at some point
-- that wasn't recorded; treat the page visitors see now as their starting
-- point, which is how they were compared until now.
UPDATE "experiment_variants" AS v
SET "base" = coalesce(p."published"->'content', p."content")
FROM "experiments" AS e
JOIN "pages" AS p ON p."id" = e."page_id"
WHERE v."experiment_id" = e."id"
  AND e."kind" = 'page'
  AND v."key" <> 'a'
  AND v."content" IS NOT NULL;
