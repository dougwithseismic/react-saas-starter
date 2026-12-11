import { withSampleComponents } from "@repo/contracts";
import {
  installSampleComponents,
  readySampleComponents,
} from "../components/samples.js";
import type { PagesRuntime } from "./service-shared.js";
import {
  publishedTemplateRow,
  templatePagesNow,
  templatePoint,
  templateRows,
} from "./template-patch.js";
import { recordFirstVersions } from "./versions.js";

export function createPagesTemplate(runtime: PagesRuntime) {
  const { db, pages, now } = runtime;

  /**
   * Adds the site template's pages, published, or only those with the
   * slugs in `only` (the store's system pages, PRD 93). Pages whose
   * address is already taken are left alone, so it never overwrites
   * anyone's work, and so are those in `leave` (a showcase whose form
   * can't be added, PRD 106). The whole template comes with its sample
   * components (PRD 78, part A2), which the about page's cards are
   * instances of: a missing one is added first, never one an admin
   * deleted, each add or update audited as the admin (`actorEmail`) in the
   * same transaction, and a page holds instances only of the ones whose
   * live copy is the template's. An older template's copy used on pages
   * that aren't the template's now is kept if the template's drops
   * something it had (`used`).
   */
  async function installTemplate(
    actorId: string,
    {
      only,
      actorEmail = "",
      leave = [],
    }: {
      only?: readonly string[];
      actorEmail?: string;
      leave?: readonly string[];
    } = {},
  ) {
    const at = now();
    const template = only
      ? templateRows().filter((page) => only.includes(page.slug))
      : templateRows();
    const chosen = template.filter((page) => !leave.includes(page.slug));
    const left = template
      .filter((page) => leave.includes(page.slug))
      .map((page) => page.slug);
    if (!chosen.length)
      return {
        created: [],
        skipped: left,
        components: [],
        updated: [],
        used: [],
      };
    const rowsFor = (ready: ReadonlySet<string>) =>
      chosen.map((page) => ({
        ...publishedTemplateRow(
          { ...page, content: withSampleComponents(page.content, ready) },
          at,
        ),
        updatedBy: actorId,
      }));
    const { created, components, updated, used } = await db.transaction(
      async (tx) => {
        const samples = only
          ? {
              ready: await readySampleComponents(tx),
              added: [],
              updated: [],
              kept: [],
            }
          : await installSampleComponents(tx, {
              apply: true,
              at,
              actorId,
              // Pages it doesn't write: only those that are the
              // template's now already fit its components.
              owned: await templatePagesNow(tx),
              audit: {
                actorId,
                actorEmail,
                details: { templateInstall: true, templatePoint },
              },
            });
        // An address, or a showcase's id, that's taken stays as it is.
        const inserted = await tx
          .insert(pages)
          .values(rowsFor(samples.ready))
          .onConflictDoNothing()
          .returning({
            id: pages.id,
            slug: pages.slug,
            published: pages.published,
          });
        // Published as they're added: each starts its history (PRD 81).
        await recordFirstVersions(tx, inserted, { actorId, at });
        return {
          created: inserted,
          components: samples.added,
          updated: samples.updated,
          used: samples.kept.flatMap((kept) =>
            kept.reason === "used"
              ? [{ name: kept.name, places: kept.places ?? [] }]
              : [],
          ),
        };
      },
    );
    return {
      created: created.map((row) => row.slug),
      skipped: [
        ...chosen
          .map((page) => page.slug)
          .filter((slug) => !created.some((row) => row.slug === slug)),
        ...left,
      ],
      /** The sample components it added, by name. */
      components,
      /** The older copies of them it brought up to the template, by name. */
      updated,
      /**
       * Older copies it left alone, used on the site's own pages (named),
       * which the template's copy would have broken.
       */
      used,
    };
  }

  return {
    installTemplate,
  };
}
