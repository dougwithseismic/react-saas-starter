/*
 * Puts the site template's pages back as they ship: every template address is
 * replaced (draft and published) with the template's content. Pages at other
 * addresses are left alone. The template's answers library (authors, topics and
 * answers) and glossary are added where their addresses and names are free,
 * its sample products to a store with nothing in it, the sample course on a
 * site with no courses, and the sample spaces and posts (by the first admin)
 * to a community with no spaces. The sample components the about page's
 * cards are made of (PRD 78, part A2) come first, as the site patch adds
 * them: one an admin deleted or changed is left alone, and the pages hold
 * instances only of the ones the site has. For development; edits to
 * template pages are lost.
 *
 *   pnpm --filter @repo/server site:reset
 */
import {
  pageContentSchema,
  siteTemplate,
  templateContent,
  withSampleComponents,
} from "@repo/contracts";
import { createDatabase, type Database, inArray, schema } from "@repo/db";
import { createAnswers } from "../src/modules/answers/service.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../src/modules/community/samples.js";
import {
  describeSampleComponents,
  installSampleComponents,
} from "../src/modules/components/samples.js";
import { installSampleCourse } from "../src/modules/courses/service.js";
import { createGlossary } from "../src/modules/glossary/service.js";
import {
  sitePatchActor,
  templatePoint,
} from "../src/modules/pages/template-patch.js";
import { createStoreSamples } from "../src/modules/store/samples.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL");

const at = new Date();
const rowsFor = (ready: ReadonlySet<string>) =>
  siteTemplate.map((page) => {
    const content = withSampleComponents(templateContent(page), ready);
    const check = pageContentSchema.safeParse(content);
    if (!check.success)
      throw new Error(
        `Template page "${page.slug}" is invalid: ${check.error.issues.map((issue) => issue.message).join("; ")}`,
      );
    return {
      id: crypto.randomUUID(),
      slug: page.slug,
      title: page.title,
      description: page.description,
      content,
      published: { title: page.title, description: page.description, content },
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    };
  });

const { db, pool } = createDatabase(url);
// In one transaction: a failure, or a glossary name taken meanwhile,
// leaves the site as it was.
const { rows, components, community } = await db.transaction(async (tx) => {
  const slugs = siteTemplate.map((page) => page.slug);
  // The pages it replaces first, then the components, as every write that
  // meets both takes them.
  await tx
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(inArray(schema.pages.slug, slugs))
    .orderBy(schema.pages.id)
    .for("update");
  const components = await installSampleComponents(tx, {
    apply: true,
    at,
    audit: { ...sitePatchActor, details: { siteReset: true, templatePoint } },
  });
  const rows = rowsFor(components.ready);
  await tx.delete(schema.pages).where(inArray(schema.pages.slug, slugs));
  await tx.insert(schema.pages).values(rows);
  const within = tx as unknown as Database;
  await createAnswers(within).installTemplate(null);
  await createGlossary(within).installTemplate(null);
  await installSampleCourse(tx, { actorId: null });
  return { rows, components, community: await installCommunitySamples(tx) };
});
const samples = createStoreSamples(db);
console.log(
  `Installed ${rows.length} template pages: ${rows.map((row) => row.slug).join(", ")}`,
);
console.log(describeSampleComponents(components, true));
console.log(samples.describe(await samples.install(sitePatchActor), true));
console.log(describeCommunitySamples(community, true));
await pool.end();
