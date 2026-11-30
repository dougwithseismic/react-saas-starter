-- The home hero's search box becomes a badge for each feature.
--
-- Site pages are copied from the site template once, so the home hero keeps
-- the answers search it was installed with. The template now writes a
-- `badges` list (homeHeroBadges in site-template/home.ts), one per feature
-- linking to its page, and the hero no longer draws a search box.
--
-- This swaps the search for the badges only in a hero whose placeholder is
-- still the template's "Search the answers..." and that has no badges yet. A
-- hero an admin has reworded is left alone, and so is a translation whose
-- placeholder was translated. The draft, the published copy, translations,
-- test variants (and the tree each was copied from), audience rules and
-- saved page templates change together, and updated_at stays, so no page
-- reads as changed. Run again, it finds nothing to change.
CREATE FUNCTION "hero_badges_0054"(tree jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(tree) IS DISTINCT FROM 'object' THEN tree ELSE coalesce((
    SELECT jsonb_object_agg(node.key, CASE
      WHEN node.value -> 'type' ->> 'resolvedName' = 'HomeHero'
        AND node.value -> 'props' ->> 'placeholder' = 'Search the answers...'
        AND NOT (node.value -> 'props' ? 'badges')
      THEN jsonb_set(
        node.value,
        '{props}',
        ((node.value -> 'props') - 'placeholder' - 'button' - 'action')
          || jsonb_build_object('badges', '[{"label":"Sign-in and passkeys","href":"/features/authentication","icon":"shield"},{"label":"Organisations and roles","href":"/features/organisations","icon":"users"},{"label":"Stripe billing","href":"/features/billing","icon":"card"},{"label":"Affiliate program","href":"/features/affiliates","icon":"handshake"},{"label":"Admin panel","href":"/features/admin-panel","icon":"dashboard"},{"label":"Page editor","href":"/features/page-editor","icon":"pen"},{"label":"Forms","href":"/docs/forms","icon":"database"},{"label":"Form webhooks","href":"/docs/connect-forms","icon":"zap"},{"label":"Email","href":"/docs/email","icon":"mail"},{"label":"A/B and bandit tests","href":"/docs/ab-and-bandit-tests","icon":"flask"},{"label":"Analytics","href":"/docs/analytics-and-the-audience","icon":"chart"},{"label":"SEO and AI search","href":"/docs/search-engines-and-assistants","icon":"globe"},{"label":"Site search","href":"/docs/site-search","icon":"book"},{"label":"Answers and free tools","href":"/docs/answers-comparisons-and-free-tools","icon":"help"},{"label":"Embeds and slideshows","href":"/docs/embeds-tabs-and-slideshows","icon":"layers"},{"label":"Hover and scroll effects","href":"/docs/hover-press-and-scroll-effects","icon":"sparkles"},{"label":"Redirects and custom code","href":"/docs/redirects-and-custom-code","icon":"code"},{"label":"Cookie banner","href":"/docs/cookie-banner","icon":"lock"},{"label":"Agents and the API","href":"/docs/agents-and-the-api","icon":"bot"},{"label":"Deploy to Railway","href":"/docs/deploy-to-railway","icon":"rocket"}]'::jsonb)
      )
      ELSE node.value
    END)
    FROM jsonb_each(tree) AS node
  ), tree) END
$$;
--> statement-breakpoint
UPDATE "pages" SET "content" = "hero_badges_0054"("content")
WHERE strpos("content"::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "pages" SET "published" = jsonb_set("published", '{content}', "hero_badges_0054"("published" -> 'content'))
WHERE strpos(("published" -> 'content')::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "page_translations" SET "content" = "hero_badges_0054"("content")
WHERE strpos("content"::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "page_translations" SET "published" = jsonb_set("published", '{content}', "hero_badges_0054"("published" -> 'content'))
WHERE strpos(("published" -> 'content')::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "experiment_variants" SET "content" = "hero_badges_0054"("content")
WHERE strpos("content"::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "experiment_variants" SET "base" = "hero_badges_0054"("base")
WHERE strpos("base"::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "page_rules" SET "content" = "hero_badges_0054"("content")
WHERE strpos("content"::text, '"Search the answers..."') > 0;
--> statement-breakpoint
UPDATE "page_templates" SET "content" = "hero_badges_0054"("content")
WHERE strpos("content"::text, '"Search the answers..."') > 0;
--> statement-breakpoint
DROP FUNCTION "hero_badges_0054"(jsonb);
