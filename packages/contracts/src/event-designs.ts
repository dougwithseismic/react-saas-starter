/*
 * Designs (PRD 155, part C): a site draws its events' pages with several
 * designs, and each event picks one. A design is a system page like the
 * Event page, edited in the page editor, with no address of its own: the
 * Event page (`events/event`) is the first, and the others live under it
 * (`events/event/<name>`). An event with no design of its own follows the
 * default, whichever that is later; one whose design is gone or a draft
 * does too.
 *
 * Kept general for other sources (PRD 156): a source's designs are the
 * pages at its base slug and under it.
 */
import { z } from "zod";
import { slugFrom } from "./answers.js";
import type { DataSourceId } from "./data-fields.js";
import { eventPageSlugs } from "./events.js";
import { type PageContent, pageLimits } from "./pages.js";
import { eventStartingDesigns } from "./site-template/pages/event-designs.js";
import { storePageSlugs } from "./store.js";

/** The sources with designs: a post's page has one, its own (PRD 156). */
type DesignSourceId = Exclude<DataSourceId, "post" | "author">;

/** Each source's first design: the others are at `<base>/<name>`. */
export const designBases: Record<DesignSourceId, string> = {
  event: eventPageSlugs.event,
  // A product's and a category's page (PRD 156): one design each, so far.
  product: storePageSlugs.product,
  category: storePageSlugs.category,
};

/** A new design's slug: its source's base and its name, one not taken. */
export function designSlugFor(
  source: DesignSourceId,
  title: string,
  taken: ReadonlySet<string>,
) {
  const base = designBases[source];
  const name = slugFrom(title, 60) || "design";
  let slug = `${base}/${name}`;
  for (let n = 2; taken.has(slug); n++) slug = `${base}/${name}-${n}`;
  return slug;
}

/**
 * A starting design: what a new design can start as instead of a copy of
 * the default. `eventDesignStarters` are part B's (a workshop with a big
 * date, a conference with speakers first); Admin → Events → Designs offers
 * each one in New design.
 */
export type DesignStarter = {
  /** Kept in the address of nothing: only the API's `starter`. */
  id: string;
  name: string;
  description: string;
  content: PageContent;
};
export const eventDesignStarters: readonly DesignStarter[] =
  eventStartingDesigns;

/* Admin ------------------------------------------------------------------ */

const designTitle = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(pageLimits.title);

/** An event an admin chose a design for, as the Designs tab names it. */
export const eventDesignUserSchema = z.object({
  id: z.string(),
  title: z.string(),
  startsAt: z.string(),
  timeZone: z.string(),
});
export type EventDesignUser = z.infer<typeof eventDesignUserSchema>;

export const eventDesignSchema = z.object({
  /** The design's page. */
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  /** Live: a draft design's events show the default instead. */
  published: z.boolean(),
  updatedAt: z.string(),
  /** The one every event without a design of its own follows. */
  isDefault: z.boolean(),
  /** The events that chose it, soonest first. */
  events: z.array(eventDesignUserSchema),
});
export type EventDesign = z.infer<typeof eventDesignSchema>;

export const eventDesignStarterSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
});

export const eventDesignListSchema = z.object({
  /** The default first, then by name. */
  designs: z.array(eventDesignSchema),
  /** Events with no design of their own, which follow the default. */
  following: z.number().int(),
  /** What New design can start as besides the default. */
  starters: z.array(eventDesignStarterSchema),
});
export type EventDesignList = z.infer<typeof eventDesignListSchema>;

/** A new design: a copy of the default, or a starting design. */
export const eventDesignCreateSchema = z.object({
  title: designTitle,
  starter: z.string().max(100).optional(),
});
export type EventDesignCreate = z.infer<typeof eventDesignCreateSchema>;

export const eventDesignRenameSchema = z.object({ title: designTitle });

/** What deleting a design did: the events it moved to the default. */
export const eventDesignDeletedSchema = z.object({
  moved: z.array(eventDesignUserSchema),
});
export type EventDesignDeleted = z.infer<typeof eventDesignDeletedSchema>;

/**
 * An event's design, or null for the default. A date of a series can take
 * the dates after it with it, and the ones the series adds later.
 */
export const eventDesignChoiceSchema = z.object({
  designId: z.string().min(1).max(100).nullable(),
  following: z.boolean().default(false),
});
export type EventDesignChoice = z.input<typeof eventDesignChoiceSchema>;

/** An event's design as chosen, and how many dates took it. */
export const eventDesignChosenSchema = z.object({
  designId: z.string().nullable(),
  dates: z.number().int(),
});
export type EventDesignChosen = z.infer<typeof eventDesignChosenSchema>;

/** A design made (New design or Duplicate), for opening it in the editor. */
export const eventDesignMadeSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
});
