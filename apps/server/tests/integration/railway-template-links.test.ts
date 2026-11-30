import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  railwayTemplate,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";

type Tree = Record<
  string,
  { type: { resolvedName: string }; props: Record<string, unknown> }
>;

const oldParagraph =
  "Press the deploy button in the README. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.";

function template(slug: string): Tree {
  const page = siteTemplate.find((item) => item.slug === slug);
  assert.ok(page, `no template page ${slug}`);
  return structuredClone(templateContent(page)) as Tree;
}

function node(tree: Tree, name: string) {
  const found = Object.values(tree).find(
    (item) => item.type?.resolvedName === name,
  );
  assert.ok(found, `no ${name} node`);
  return found;
}

type Part = {
  paragraphs: { text: string }[];
  steps: { text: string }[];
  link?: unknown;
};

/** The guide as the template wrote it before the Railway button. */
function oldGuide(): Tree {
  const tree = template("guides/deploy-to-railway");
  const parts = node(tree, "CaseStudy").props.parts as Part[];
  const deploy = parts.find((part) => part.link);
  assert.ok(deploy);
  delete deploy.link;
  (deploy.paragraphs[0] as { text: string }).text = oldParagraph;
  (deploy.steps[0] as { text: string }).text =
    "Deploy the template from the README";
  return tree;
}

/** The Railway page as the template wrote it before the Railway button. */
function oldIntegration(): Tree {
  const tree = template("integrations/railway");
  node(tree, "SolutionHero").props.cta = {
    label: "Try it in the demo",
    href: "#demo",
  };
  return tree;
}

// Migration 0057 points the site's Railway pages at the one-click template,
// only where they still have the template's words.
test("the Railway template migration changes only untouched Railway pages", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const ids = {
    guide: `rw_guide_${suffix}`,
    railway: `rw_int_${suffix}`,
    reworded: `rw_own_${suffix}`,
    stripe: `rw_stripe_${suffix}`,
  };
  const templateId = `rw_tpl_${suffix}`;
  const updatedAt = new Date("2026-11-01T10:00:00.000Z");
  const reworded = oldGuide();
  const ownParts = node(reworded, "CaseStudy").props.parts as Part[];
  for (const part of ownParts) {
    if (part.paragraphs[0]?.text === oldParagraph) {
      (part.paragraphs[0] as { text: string }).text = `${oldParagraph} Ours.`;
    }
  }
  const stripe = template("integrations/stripe");
  const migration = readFileSync(
    new URL(
      "../../../../packages/db/drizzle/0057_railway-template-links.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const row = (id: string, content: Tree) => ({
    id,
    slug: id.replaceAll("_", "-"),
    title: "Page",
    content,
    published: { title: "Page", description: "", content },
    updatedAt,
  });

  try {
    await db
      .insert(schema.pages)
      .values([
        row(ids.guide, oldGuide()),
        row(ids.railway, oldIntegration()),
        row(ids.reworded, reworded),
        row(ids.stripe, stripe),
      ]);
    await db.insert(schema.pageTemplates).values({
      id: templateId,
      name: "Railway",
      content: oldIntegration(),
      sections: ["Solution hero"],
      settings: { headCode: "", noindex: false, inSiteSearch: true },
    });

    // Run twice: the second run finds nothing left to change.
    await pool.query(migration);
    await pool.query(migration);

    const pages = await db
      .select()
      .from(schema.pages)
      .where(inArray(schema.pages.id, Object.values(ids)));
    const byId = (id: string) => {
      const page = pages.find((item) => item.id === id);
      assert.ok(page);
      assert.equal(page.updatedAt.toISOString(), updatedAt.toISOString());
      return page;
    };

    // The untouched pages now match today's template exactly.
    const guide = byId(ids.guide);
    assert.deepEqual(guide.content, template("guides/deploy-to-railway"));
    assert.deepEqual(
      guide.published?.content,
      template("guides/deploy-to-railway"),
    );
    const railway = byId(ids.railway);
    assert.deepEqual(railway.content, template("integrations/railway"));
    assert.deepEqual(
      railway.published?.content,
      template("integrations/railway"),
    );
    assert.equal(
      (
        node(railway.content as Tree, "SolutionHero").props.cta as {
          href: string;
        }
      ).href,
      railwayTemplate,
    );

    // A reworded guide and another integration page are left alone.
    assert.deepEqual(byId(ids.reworded).content, reworded);
    assert.deepEqual(byId(ids.stripe).content, stripe);

    const [saved] = await db
      .select()
      .from(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, templateId));
    assert.deepEqual(saved?.content, template("integrations/railway"));
  } finally {
    await db
      .delete(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, templateId));
    await db
      .delete(schema.pages)
      .where(inArray(schema.pages.id, Object.values(ids)));
    await pool.end();
  }
});
