/*
 * Overlays in the admin (PRD 79, part C). An overlay is a page under
 * `overlays/`, so editing, publishing, unpublishing and deleting one are
 * the page routes; this lists them, makes new ones from a starter, and
 * shows a draft on a page for "Preview on page".
 */
import {
  isOverlaySlug,
  type OverlayCreate,
  type OverlaySummary,
  overlayCreateSchema,
  overlayName,
  overlaySettingsOf,
  overlaySlugFor,
  overlayStarterContent,
  type PageContent,
  type SiteOverlay,
} from "@repo/contracts";
import { type Database, desc, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Forms } from "../forms/service.js";
import { draftState, type Pages } from "../pages/service.js";
import { overlayPages } from "./site.js";

const { pages } = schema;
type Row = typeof pages.$inferSelect;

function summary(row: Row): OverlaySummary {
  return {
    id: row.id,
    name: overlayName(row.slug),
    title: row.title,
    ...draftState(row),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    settings: overlaySettingsOf(row.content),
  };
}

export function createOverlays(
  db: Database,
  {
    pages: pageService,
    forms,
  }: {
    pages: Pick<Pages, "create" | "get">;
    forms: Pick<Forms, "create" | "get" | "publish" | "remove">;
  },
) {
  /**
   * A newsletter overlay's form: the one chosen, else a new published one
   * (`made`, to remove if the overlay can't be made after all).
   */
  async function newsletterForm(
    actorId: string,
    title: string,
    formId: string | undefined,
  ) {
    if (formId) {
      const form = await forms.get(formId).catch(() => null);
      if (!form)
        throw new HTTPException(400, {
          message: "That form doesn't exist any more. Choose another.",
        });
      return { id: form.id, made: false };
    }
    const form = await forms.create(
      { name: `${title} form`.slice(0, 120), template: "newsletter" },
      actorId,
    );
    await forms.publish(form.id);
    return { id: form.id, made: true };
  }

  return {
    /** Every overlay, most recently edited first. */
    async list(): Promise<OverlaySummary[]> {
      const rows = await db
        .select()
        .from(pages)
        .where(overlayPages)
        .orderBy(desc(pages.updatedAt), pages.id);
      return rows.map(summary);
    },

    /** A new draft overlay from a starter, under a name of its own. */
    async create(
      actorId: string,
      input: OverlayCreate,
    ): Promise<OverlaySummary> {
      const { title, kind, starter, formId } = overlayCreateSchema.parse(input);
      const taken = new Set(
        (
          await db.select({ slug: pages.slug }).from(pages).where(overlayPages)
        ).map((row) => row.slug),
      );
      const form =
        starter === "newsletter"
          ? await newsletterForm(actorId, title, formId)
          : null;
      const content = overlayStarterContent(starter, {
        kind,
        title,
        formId: form?.id,
      });
      const page = await pageService
        .create(
          actorId,
          { title, slug: overlaySlugFor(title, taken) },
          { content },
        )
        .catch(async (error: unknown) => {
          // No overlay, so no new form left behind without one.
          if (form?.made) await forms.remove(form.id).catch(() => undefined);
          throw error;
        });
      return {
        id: page.id,
        name: overlayName(page.slug),
        title: page.title,
        status: page.status,
        hasUnpublishedChanges: page.hasUnpublishedChanges,
        publishedAt: page.publishedAt,
        updatedAt: page.updatedAt,
        settings: overlaySettingsOf(page.content),
      };
    },

    /**
     * An overlay's draft as a page would carry it, for "Preview on page":
     * opened at once, whatever its triggers.
     */
    async preview(id: string): Promise<SiteOverlay> {
      const page = await pageService.get(id);
      const settings = overlaySettingsOf(page.content);
      if (!settings || !isOverlaySlug(page.slug))
        throw new HTTPException(404, { message: "That overlay doesn't exist" });
      return {
        id: page.id,
        name: overlayName(page.slug),
        title: page.title,
        settings,
        content: page.content as PageContent,
        targeted: false,
      };
    },
  };
}
export type Overlays = ReturnType<typeof createOverlays>;
