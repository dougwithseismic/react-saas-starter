-- The site's Railway pages link the one-click Railway template.
--
-- Site pages are copied from the site template once, so the Deploy to
-- Railway guide still says to press the button in the README, and the
-- Railway integration page's first button still jumps to its demo steps.
-- The template now gives the guide's Deploy section a Deploy on Railway
-- button and makes it the integration page's first button (railwayTemplate
-- in site-template/sitemap.ts, carrying the starter's referral code).
--
-- This changes only a guide section whose first paragraph is still the
-- template's README sentence and that has no button yet, and only the
-- Railway hero whose title and first button are still the template's. A page
-- an admin has reworded is left alone, and so is a translation. The draft,
-- the published copy, translations, test variants (and the tree each was
-- copied from), audience rules and saved page templates change together,
-- and updated_at stays, so no page reads as changed. Run again, it finds
-- nothing to change.
CREATE FUNCTION "railway_links_0057"(tree jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(tree) IS DISTINCT FROM 'object' THEN tree ELSE coalesce((
    SELECT jsonb_object_agg(node.key, CASE
      WHEN node.value -> 'type' ->> 'resolvedName' = 'SolutionHero'
        AND node.value -> 'props' ->> 'title' = 'Deploy the whole product on Railway in one click.'
        AND node.value -> 'props' -> 'cta' = '{"label":"Try it in the demo","href":"#demo"}'::jsonb
      THEN jsonb_set(node.value, '{props,cta}', '{"label":"Deploy on Railway","href":"https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie"}'::jsonb)
      WHEN node.value -> 'type' ->> 'resolvedName' = 'CaseStudy'
        AND jsonb_typeof(node.value -> 'props' -> 'parts') = 'array'
        AND strpos((node.value -> 'props' -> 'parts')::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0
      THEN jsonb_set(node.value, '{props,parts}', (
        SELECT jsonb_agg(CASE
          WHEN part.value -> 'paragraphs' -> 0 ->> 'text' = 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.'
            AND NOT (part.value ? 'link')
          THEN jsonb_set(part.value, '{paragraphs,0,text}', to_jsonb('Press Deploy on Railway: it''s the quickest and recommended way. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.'::text))
            || jsonb_build_object(
              'link', '{"label":"Deploy on Railway","href":"https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie"}'::jsonb,
              'steps', coalesce((
                SELECT jsonb_agg(CASE
                  WHEN step.value ->> 'text' = 'Deploy the template from the README'
                  THEN jsonb_set(step.value, '{text}', to_jsonb('Press Deploy on Railway, then Deploy'::text))
                  ELSE step.value
                END ORDER BY step.n)
                FROM jsonb_array_elements(CASE
                  WHEN jsonb_typeof(part.value -> 'steps') = 'array' THEN part.value -> 'steps'
                  ELSE '[]'::jsonb
                END) WITH ORDINALITY AS step(value, n)
              ), '[]'::jsonb)
            )
          ELSE part.value
        END ORDER BY part.n)
        FROM jsonb_array_elements(node.value -> 'props' -> 'parts') WITH ORDINALITY AS part(value, n)
      ))
      ELSE node.value
    END)
    FROM jsonb_each(tree) AS node
  ), tree) END
$$;
--> statement-breakpoint
UPDATE "pages" SET "content" = "railway_links_0057"("content")
WHERE (strpos("content"::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos("content"::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "pages" SET "published" = jsonb_set("published", '{content}', "railway_links_0057"("published" -> 'content'))
WHERE (strpos(("published" -> 'content')::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos(("published" -> 'content')::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "page_translations" SET "content" = "railway_links_0057"("content")
WHERE (strpos("content"::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos("content"::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "page_translations" SET "published" = jsonb_set("published", '{content}', "railway_links_0057"("published" -> 'content'))
WHERE (strpos(("published" -> 'content')::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos(("published" -> 'content')::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "experiment_variants" SET "content" = "railway_links_0057"("content")
WHERE (strpos("content"::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos("content"::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "experiment_variants" SET "base" = "railway_links_0057"("base")
WHERE (strpos("base"::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos("base"::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "page_rules" SET "content" = "railway_links_0057"("content")
WHERE (strpos("content"::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos("content"::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
UPDATE "page_templates" SET "content" = "railway_links_0057"("content")
WHERE (strpos("content"::text, 'Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.') > 0 OR strpos("content"::text, 'Deploy the whole product on Railway in one click.') > 0);
--> statement-breakpoint
DROP FUNCTION "railway_links_0057"(jsonb);
