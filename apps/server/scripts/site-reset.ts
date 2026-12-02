/*
 * Puts the site template's pages back as they ship: every template address is
 * replaced (draft and published) with the template's content. Pages at other
 * addresses are left alone. The template's answers library (authors, topics and
 * answers) and glossary are added where their addresses and names are free,
 * its sample products to a store with nothing in it, the sample course on a
 * site with no courses, and the sample spaces and posts (by the first admin)
 * to a community with no spaces. For development; edits to template pages
 * are lost.
 *
 *   pnpm --filter @repo/server site:reset
 */
import {
  pageContentSchema,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { createDatabase, type Database, inArray, schema } from "@repo/db";
import { createAnswers } from "../src/modules/answers/service.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../src/modules/community/samples.js";
import { installSampleCourse } from "../src/modules/courses/service.js";
import { createGlossary } from "../src/modules/glossary/service.js";
import { sitePatchActor } from "../src/modules/pages/template-patch.js";
import { createStoreSamples } from "../src/modules/store/samples.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL");

const rows = siteTemplate.map((page) => {
  const content = templateContent(page);
  const check = pageContentSchema.safeParse(content);
  if (!check.success)
    throw new Error(
      `Template page "${page.slug}" is invalid: ${check.error.issues.map((issue) => issue.message).join("; ")}`,
    );
  const at = new Date();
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
const community = await db.transaction(async (tx) => {
  await tx.delete(schema.pages).where(
    inArray(
      schema.pages.slug,
      rows.map((row) => row.slug),
    ),
  );
  await tx.insert(schema.pages).values(rows);
  const within = tx as unknown as Database;
  await createAnswers(within).installTemplate(null);
  await createGlossary(within).installTemplate(null);
  await installSampleCourse(tx, { actorId: null });
  return installCommunitySamples(tx);
});
const samples = createStoreSamples(db);
console.log(
  `Installed ${rows.length} template pages: ${rows.map((row) => row.slug).join(", ")}`,
);
console.log(samples.describe(await samples.install(sitePatchActor), true));
console.log(describeCommunitySamples(community, true));
await pool.end();
