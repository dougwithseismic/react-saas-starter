/*
 * Every site template page put back as it ships, for site:reset and the
 * demo stage (scripts/site-reset.ts, scripts/demos-stage.ts): the sample
 * components the about page's cards are made of (PRD 78, part A2) first,
 * as the site patch adds them, then each template address's page replaced,
 * draft and published, holding instances only of the samples that are the
 * template's (installSampleComponents' `ready`).
 * Pages at other addresses are left alone.
 */
import {
  pageContentSchema,
  siteTemplate,
  templateContent,
  withSampleComponents,
} from "@repo/contracts";
import { inArray, schema, type Transaction } from "@repo/db";
import {
  installSampleComponents,
  type SampleComponents,
} from "../components/samples.js";
import { sitePatchActor, templatePoint } from "./template-patch.js";

/** The template's pages as rows, each checked like a save. */
export function templatePageRows(ready: ReadonlySet<string>, at: Date) {
  return siteTemplate.map((page) => {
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
}

/**
 * In `tx`: locks the template's pages, adds the sample components (audited
 * as the site patch, with `details`), and replaces every template page.
 * One an admin deleted or changed stays as it is, and the pages draw its
 * cards as plain layers.
 */
export async function resetTemplatePages(
  tx: Transaction,
  { at, details }: { at: Date; details: Record<string, unknown> },
): Promise<{ slugs: string[]; components: SampleComponents }> {
  const slugs = siteTemplate.map((page) => page.slug);
  // The pages it replaces first, then the components, as every write that
  // meets both takes them.
  const replaced = await tx
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(inArray(schema.pages.slug, slugs))
    .orderBy(schema.pages.id)
    .for("update");
  const components = await installSampleComponents(tx, {
    apply: true,
    at,
    // Instances on any other page are the site's own.
    owned: new Set(replaced.map((row) => row.id)),
    audit: { ...sitePatchActor, details: { ...details, templatePoint } },
  });
  await tx.delete(schema.pages).where(inArray(schema.pages.slug, slugs));
  await tx.insert(schema.pages).values(templatePageRows(components.ready, at));
  return { slugs, components };
}
