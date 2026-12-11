/*
 * Event designs (PRD 155, part C): the general designs (`../pages/
 * designs.ts`) for events. The Event page (`events/event`) is the first;
 * the default is `design_defaults.event`. Only events with a page of their
 * own (anyone's or unlisted) are drawn with one.
 *
 * What's the event's own is its series: a series' dates take the design
 * the series has (its `design_id`) as they're added, so choosing one for
 * "this and following" dates holds for the dates still to come. Deleting a
 * design moves the series adding dates with it to the default too.
 *
 * Locks, in one order: a series, then its dates (in their order), then the
 * design's page, as the series' own writes take them (a series adding a
 * date holds the series, and the date's design then needs the page).
 */
import {
  type DesignStarter,
  type EventDesignList,
  type EventDesignUser,
  eventDesignChoiceSchema,
  eventDesignStarters,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  gte,
  inArray,
  or,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { createDesigns, type TitleOf } from "../pages/designs.js";

const { communityEvents: events, communityEventSeries: seriesTable } = schema;

/** What an event that chose a design is listed with. */
const users = {
  id: events.id,
  title: events.title,
  startsAt: events.startsAt,
  timeZone: events.timeZone,
  designId: events.designId,
  seriesId: events.seriesId,
};
type EventUserRow = {
  id: string;
  title: string;
  startsAt: Date;
  timeZone: string;
  designId: string | null;
  seriesId: string | null;
};

export function createEventDesigns(
  db: Database,
  {
    starters = eventDesignStarters,
  }: {
    /** What New design can start as besides the default (part B adds them). */
    starters?: readonly DesignStarter[];
  } = {},
) {
  const designs = createDesigns<EventUserRow, EventDesignUser>(db, {
    id: "event",
    key: "events",
    items: events,
    item: { id: events.id, slug: events.slug, designId: events.designId },
    // Events with a page of their own: the only ones a design draws.
    withPage: inArray(events.audience, ["anyone", "unlisted"]),
    users,
    // Soonest first.
    order: [asc(events.startsAt), asc(events.id)],
    lockOrder: [events.seriesId, events.seriesIndex, events.id],
    userOf: (row, title) => ({
      id: row.id,
      title,
      startsAt: row.startsAt.toISOString(),
      timeZone: row.timeZone,
    }),
    adders: {
      table: seriesTable,
      id: seriesTable.id,
      designId: seriesTable.designId,
      chose: "A series just chose this design. Delete it again in a moment.",
    },
    starters,
    says: {
      firstStays:
        "The Event page can't be deleted: events show it when no other design is live.",
      nothingToCopy:
        "Your site has no Event page to start from. Add it in Admin → Events first.",
      itemGone: "That event doesn't exist any more.",
    },
  });

  return {
    ...designs,

    /** The designs for Admin → Events → Designs: the default first. */
    list: designs.list as (options?: {
      titleOf?: TitleOf<EventUserRow>;
    }) => Promise<EventDesignList>,

    /**
     * An event's design, or null for the default. With `following`, a
     * series' date takes its later dates with it, and the dates the series
     * adds from now on.
     */
    async choose(eventId: string, input: unknown) {
      const choice = eventDesignChoiceSchema.parse(input);
      const { following } = choice;
      const gone = () =>
        new HTTPException(404, {
          message: "That event doesn't exist any more.",
        });
      // Read first to know its series, which is held before its dates (the
      // order at the top), as the series' other changes hold them.
      const [found] = await db
        .select({ seriesId: events.seriesId, seriesIndex: events.seriesIndex })
        .from(events)
        .where(eq(events.id, eventId));
      if (!found) throw gone();
      const series =
        following && found.seriesId && found.seriesIndex !== null
          ? { id: found.seriesId, index: found.seriesIndex }
          : null;
      const at = new Date();
      return db.transaction(async (tx) => {
        // Held so a date the series adds meanwhile takes the new design.
        if (series)
          await tx
            .select({ id: seriesTable.id })
            .from(seriesTable)
            .where(eq(seriesTable.id, series.id))
            .for("update");
        // This date and, with `following`, the series' later ones still to
        // come, in order: the dates its other "and following" changes take.
        const dates = await tx
          .select({ id: events.id, title: events.title })
          .from(events)
          .where(
            series
              ? and(
                  eq(events.seriesId, series.id),
                  gte(events.seriesIndex, series.index),
                  or(eq(events.id, eventId), gt(events.startsAt, at)),
                )
              : eq(events.id, eventId),
          )
          .orderBy(asc(events.seriesIndex), asc(events.id))
          .for("update");
        const event = dates.find((date) => date.id === eventId);
        if (!event) throw gone();
        // The page last (the order at the top).
        const { designId, design } = await designs.hold(tx, choice.designId);
        await tx
          .update(events)
          .set({ designId })
          .where(
            inArray(
              events.id,
              dates.map((date) => date.id),
            ),
          );
        if (series)
          await tx
            .update(seriesTable)
            .set({ designId })
            .where(eq(seriesTable.id, series.id));
        return {
          designId,
          design,
          event: event.title,
          dates: dates.length,
        };
      });
    },
  };
}

export type EventDesigns = ReturnType<typeof createEventDesigns>;
