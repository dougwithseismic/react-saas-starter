/*
 * Puts the site template's pages back as they ship: every template address is
 * replaced (draft and published) with the template's content. Pages at other
 * addresses are left alone. The template's answers library (authors, topics and
 * answers) is added where its addresses are free. For development; edits to
 * template pages are lost.
 *
 *   pnpm --filter @repo/server site:reset
 */
import {
  pageContentSchema,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { createDatabase, inArray, schema } from "@repo/db";
import { createAnswers } from "../src/modules/answers/service.js";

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
await db.transaction(async (tx) => {
  await tx.delete(schema.pages).where(
    inArray(
      schema.pages.slug,
      rows.map((row) => row.slug),
    ),
  );
  await tx.insert(schema.pages).values(rows);
});
await createAnswers(db, { appOrigin: "" }).installTemplate(null);
console.log(
  `Installed ${rows.length} template pages: ${rows.map((row) => row.slug).join(", ")}`,
);
await pool.end();
