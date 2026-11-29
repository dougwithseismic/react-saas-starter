-- Plan prices on site pages follow billing.ts.
--
-- Site pages are copied from the site template once, so the home page's FAQ
-- answer to "Which plans does billing come with?" (also on the pricing page)
-- still names the prices billing had when the template was installed: "Team
-- at $49 a month" after Team moved to $10 a seat. The template now writes
-- plan tokens instead, filled in from billing.ts whenever a page renders.
--
-- This swaps that answer for the token version only where a stored string is
-- exactly the template's words, in either version the template has had. An
-- answer an admin has edited is a different string and is left alone. The
-- draft, the published copy, translations, test variants (and the tree each
-- was copied from) and audience rules change together, and updated_at stays,
-- so no page reads as changed. Run again, it finds nothing to change.
--
-- Pricing cards need nothing here: a card without a plan id is matched to
-- its plan by name when it renders (plan-facts.ts).
UPDATE "pages"
SET "content" = replace(
  replace("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
--> statement-breakpoint
UPDATE "pages"
SET "published" = replace(
  replace("published"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("published"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("published"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
--> statement-breakpoint
UPDATE "page_translations"
SET "content" = replace(
  replace("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
--> statement-breakpoint
UPDATE "page_translations"
SET "published" = replace(
  replace("published"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("published"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("published"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
--> statement-breakpoint
UPDATE "experiment_variants"
SET "content" = replace(
  replace("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
--> statement-breakpoint
UPDATE "experiment_variants"
SET "base" = replace(
  replace("base"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("base"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("base"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
--> statement-breakpoint
UPDATE "page_rules"
SET "content" = replace(
  replace("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'),
  '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."', '"Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file."'
)::jsonb
WHERE strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file."') > 0
  OR strpos("content"::text, '"Free at $0, Pro at $19 a month and Team at $10 a seat a month, as an example. You change their names, prices and limits in one file."') > 0;
