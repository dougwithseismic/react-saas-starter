import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { migratedHeroBadges } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";

// Migration 0054 swaps the home hero's search for the feature badges, only
// where the hero still has the template's words.
test("the hero badges migration changes only heroes with the template's search", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const ids = [`hero_old_${suffix}`, `hero_own_${suffix}`];
  const templateId = `hero_tpl_${suffix}`;
  const updatedAt = new Date("2026-11-01T10:00:00.000Z");
  const hero = (placeholder: string) => ({
    ROOT: {
      type: { resolvedName: "Container" },
      props: {},
      nodes: ["homehero-1"],
    },
    "homehero-1": {
      type: { resolvedName: "HomeHero" },
      props: {
        title: "The hard parts",
        placeholder,
        button: "Search",
        action: "/answers",
        stats: [{ value: "24", label: "Server modules" }],
      },
      parent: "ROOT",
    },
  });
  const props = (content: unknown) =>
    (content as Record<string, { props: Record<string, unknown> }>)[
      "homehero-1"
    ]?.props;
  const migration = readFileSync(
    new URL(
      "../../../../packages/db/drizzle/0054_hero-badges.sql",
      import.meta.url,
    ),
    "utf8",
  );

  try {
    const old = hero("Search the answers...");
    const own = hero("Find anything");
    await db.insert(schema.pages).values([
      {
        id: ids[0] as string,
        slug: `hero-old-${suffix}`,
        title: "Home",
        content: old,
        published: { title: "Home", description: "", content: old },
        updatedAt,
      },
      {
        id: ids[1] as string,
        slug: `hero-own-${suffix}`,
        title: "Home",
        content: own,
        published: { title: "Home", description: "", content: own },
        updatedAt,
      },
    ]);
    await db.insert(schema.pageTranslations).values([
      {
        pageId: ids[0] as string,
        language: "fr",
        title: "Accueil",
        content: hero("Rechercher dans les réponses..."),
        updatedAt,
      },
      {
        pageId: ids[0] as string,
        language: "de",
        title: "Start",
        content: old,
        updatedAt,
      },
    ]);
    await db.insert(schema.pageTemplates).values({
      id: templateId,
      name: "Home",
      content: old,
      sections: ["Home hero"],
      settings: { headCode: "", noindex: false, inSiteSearch: true },
    });

    // Run twice: the second run finds nothing left to change.
    await pool.query(migration);
    await pool.query(migration);

    const pages = await db
      .select()
      .from(schema.pages)
      .where(inArray(schema.pages.id, ids));
    const changed = pages.find((page) => page.id === ids[0]);
    const kept = pages.find((page) => page.id === ids[1]);
    assert.ok(changed && kept);
    for (const content of [changed.content, changed.published?.content]) {
      const next = props(content);
      assert.deepEqual(next?.badges, migratedHeroBadges);
      assert.equal(next?.placeholder, undefined);
      assert.equal(next?.button, undefined);
      assert.equal(next?.action, undefined);
      // The rest of the hero stays as it was.
      assert.equal(next?.title, "The hard parts");
      assert.deepEqual(next?.stats, [{ value: "24", label: "Server modules" }]);
    }
    assert.equal(changed.updatedAt.toISOString(), updatedAt.toISOString());
    assert.deepEqual(kept.content, own);
    assert.deepEqual(kept.published?.content, own);

    const translations = await db
      .select()
      .from(schema.pageTranslations)
      .where(eq(schema.pageTranslations.pageId, ids[0] as string));
    const fr = translations.find((row) => row.language === "fr");
    const de = translations.find((row) => row.language === "de");
    assert.equal(
      props(fr?.content)?.placeholder,
      "Rechercher dans les réponses...",
    );
    assert.equal(props(fr?.content)?.badges, undefined);
    assert.deepEqual(props(de?.content)?.badges, migratedHeroBadges);

    const [saved] = await db
      .select()
      .from(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, templateId));
    assert.deepEqual(props(saved?.content)?.badges, migratedHeroBadges);
  } finally {
    await db
      .delete(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, templateId));
    await db.delete(schema.pages).where(inArray(schema.pages.id, ids));
    await pool.end();
  }
});
