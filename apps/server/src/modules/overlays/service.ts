/*
 * Overlays in the admin (PRD 79, part C; PRD 88). An overlay is a page
 * under `overlays/`, so editing, publishing, unpublishing and deleting one
 * are the page routes; this lists them, makes new ones from the gallery's
 * starters, shows a draft on a page for "Preview on page", and gathers what
 * the publish checks need.
 */
import {
  isOverlaySlug,
  type OverlayChecks,
  type OverlayCreate,
  type OverlaySummary,
  overlayCreateSchema,
  overlayName,
  overlayNamesIn,
  overlaySettingsOf,
  overlaySlugFor,
  overlayStarterContent,
  overlayStarterForm,
  overlayStarterInfo,
  overlayStarterSettings,
  overlayTargetCovers,
  overlayTargets,
  overlayTitleFor,
  type PageContent,
  type SiteOverlay,
} from "@repo/contracts";
import { type Database, desc, inArray, isNotNull, not, schema } from "@repo/db";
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

/** The forms an overlay's Form blocks show, by id. */
function formIdsIn(content: unknown): string[] {
  const ids = new Set<string>();
  for (const node of Object.values((content ?? {}) as Record<string, unknown>))
    if (
      (node as { type?: { resolvedName?: string } } | null)?.type
        ?.resolvedName === "Form"
    ) {
      const id = (node as { props?: { formId?: unknown } }).props?.formId;
      if (typeof id === "string" && id) ids.add(id);
    }
  return [...ids];
}

/** The page slugs a target can name: every page with an address. */
async function pageSlugs(db: Database) {
  return (
    await db.select({ slug: pages.slug }).from(pages).where(not(overlayPages))
  ).map((row) => row.slug);
}

/** Targets with no page there any more (renamed or deleted since). */
export function missingTargets(targets: string[], slugs: string[]) {
  return targets.filter(
    (target) => !slugs.some((slug) => overlayTargetCovers(target, slug)),
  );
}

export function createOverlays(
  db: Database,
  {
    pages: pageService,
    forms,
  }: {
    pages: Pick<Pages, "create" | "get">;
    forms: Pick<Forms, "create" | "get" | "remove">;
  },
) {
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

    /**
     * A new draft overlay from a starter, under a name of its own. A starter
     * that asks for something gets the form chosen, or a new draft form
     * named after the overlay.
     */
    async create(
      actorId: string,
      input: OverlayCreate,
      {
        madeForm,
      }: {
        /** Hears of the draft form made for it, once the overlay is made. */
        madeForm?: (form: { id: string; name: string }) => void;
      } = {},
    ): Promise<OverlaySummary> {
      const { starter, title, formId } = overlayCreateSchema.parse(input);
      const info = overlayStarterInfo(starter);
      const taken = await db
        .select({ slug: pages.slug, title: pages.title })
        .from(pages)
        .where(overlayPages);
      const name = overlayTitleFor(
        title ?? info.name,
        taken.map((row) => row.title),
      );
      const settings = overlayStarterSettings(starter);
      // A starter's pages ("Pricing nudge" on /pricing) that this site
      // doesn't have: it shows on every page instead.
      if (
        settings.pages.show === "only" &&
        missingTargets(settings.pages.include, await pageSlugs(db)).length
      )
        settings.pages = { show: "all", include: [], exclude: [] };
      let form: { id: string; name: string; made: boolean } | null = null;
      const definition = overlayStarterForm(starter);
      if (formId) {
        const chosen = await forms.get(formId).catch(() => null);
        if (!chosen)
          throw new HTTPException(400, {
            message: "That form doesn't exist any more. Choose another.",
          });
        form = { id: chosen.id, name: chosen.name, made: false };
      } else if (definition) {
        const made = await forms.create(
          { name: name.slice(0, 120) },
          actorId,
          definition,
        );
        form = { id: made.id, name: made.name, made: true };
      }
      const content = overlayStarterContent(starter, {
        title: name,
        formId: form?.id,
        settings,
      });
      const page = await pageService
        .create(
          actorId,
          {
            title: name,
            slug: overlaySlugFor(name, new Set(taken.map((row) => row.slug))),
          },
          { content },
        )
        .catch(async (error: unknown) => {
          // No overlay, so no new form left behind without one.
          if (form?.made) await forms.remove(form.id).catch(() => undefined);
          throw error;
        });
      if (form?.made) madeForm?.({ id: form.id, name: form.name });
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

    /**
     * What publishing its draft should warn about: whether any published
     * page, part or other overlay links to it, the targets with no page
     * there now, and its forms' states.
     */
    async checks(id: string): Promise<OverlayChecks> {
      const page = await pageService.get(id);
      const settings = overlaySettingsOf(page.content);
      if (!settings || !isOverlaySlug(page.slug))
        throw new HTTPException(404, { message: "That overlay doesn't exist" });
      const name = overlayName(page.slug);
      const [published, slugs] = await Promise.all([
        db
          .select({ id: pages.id, published: pages.published })
          .from(pages)
          .where(isNotNull(pages.publishedAt)),
        pageSlugs(db),
      ]);
      const linked = overlayNamesIn(
        published
          .filter((row) => row.id !== page.id)
          .map((row) => row.published?.content),
      ).has(name);
      const ids = formIdsIn(page.content);
      const found = ids.length
        ? await db
            .select({
              id: schema.forms.id,
              name: schema.forms.name,
              status: schema.forms.status,
            })
            .from(schema.forms)
            .where(inArray(schema.forms.id, ids))
        : [];
      return {
        linked,
        missingTargets: missingTargets(overlayTargets(settings), slugs),
        forms: ids.map((formId) => {
          const form = found.find((row) => row.id === formId);
          return form
            ? {
                id: form.id,
                name: form.name,
                status: form.status as "draft" | "live" | "closed",
              }
            : { id: formId, name: "", status: "missing" as const };
        }),
      };
    },
  };
}
export type Overlays = ReturnType<typeof createOverlays>;
