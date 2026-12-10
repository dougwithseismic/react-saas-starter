/*
 * Event designs (PRD 155, part C): the pages a site draws its events'
 * pages with. The Event page (`events/event`) is the first; others are
 * system pages at `events/event/<name>`, made here and edited in the page
 * editor. Each event has a design or none (`design_id`), and none follows
 * the default: the page Site settings names (`design_defaults.event`), or
 * the Event page. An event whose design is a draft, or gone, is drawn with
 * the default.
 *
 * A series' dates take the design the series has (its `design_id`) as
 * they're added, so choosing one for "this and following" dates holds for
 * the dates still to come.
 *
 * Deleting a design moves its events to the default: the foreign keys set
 * them to null in the delete itself. The default and the Event page can't
 * be deleted, and a draft can't be made the default. A default unpublished
 * later stops being it until it's published again: the Event page is the
 * default meanwhile, in the admin as on the site.
 *
 * Locks: whatever uses a design takes its page's row first (choose and
 * setDefault share it, remove holds it), so a delete waits for them, or
 * they find the design gone.
 */
import {
  type DesignStarter,
  designBases,
  designSlugFor,
  type EventDesignCreate,
  type EventDesignDeleted,
  type EventDesignList,
  type EventDesignUser,
  eventDesignChoiceSchema,
  eventDesignCreateSchema,
  eventDesignRenameSchema,
  eventDesignStarters,
  eventPageSlugs,
  isEventDesignSlug,
  type PageContent,
  pageLimits,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { copyName } from "../experiments/service.js";
import { withoutSplitTests } from "../experiments/tree.js";
import type { Pages } from "../pages/service.js";

const {
  communityEvents: events,
  communityEventSeries: seriesTable,
  pages,
  siteSettings,
} = schema;

/** Events with a page of their own: the only ones a design draws. */
const withPage = inArray(events.audience, ["anyone", "unlisted"]);
const base = designBases.event;
const designPages = or(eq(pages.slug, base), like(pages.slug, `${base}/%`));

const goneDesign = () =>
  new HTTPException(404, {
    message: "That design doesn't exist any more. Refresh the list.",
  });

/** What making a design needs of the pages: a page, then its publish. */
export type DesignPages = Pick<Pages, "create" | "publish" | "remove">;

export function createEventDesigns(
  db: Database,
  {
    starters = eventDesignStarters,
  }: {
    /** What New design can start as besides the default (part B adds them). */
    starters?: readonly DesignStarter[];
  } = {},
) {
  /** The page Site settings names as the default, if any. */
  async function chosenDefault() {
    const [row] = await db
      .select({ defaults: siteSettings.designDefaults })
      .from(siteSettings)
      .where(eq(siteSettings.id, "site"));
    return row?.defaults.event ?? null;
  }

  /** A design's page, locked for the transaction it's in. */
  async function lockedDesign(
    tx: Transaction,
    id: string,
    strength: "share" | "update",
  ) {
    const [page] = await tx
      .select({
        slug: pages.slug,
        title: pages.title,
        publishedAt: pages.publishedAt,
      })
      .from(pages)
      .where(eq(pages.id, id))
      .for(strength);
    return page && isEventDesignSlug(page.slug) ? page : null;
  }

  /** Every design's page, and which is the default. */
  async function designRows() {
    const [rows, chosen] = await Promise.all([
      db
        .select({
          id: pages.id,
          slug: pages.slug,
          title: pages.title,
          publishedAt: pages.publishedAt,
          updatedAt: pages.updatedAt,
        })
        .from(pages)
        .where(designPages),
      chosenDefault(),
    ]);
    // The one named, while it's there and live (as pageFor draws it);
    // else the Event page.
    const defaultId =
      rows.find((row) => row.id === chosen && row.publishedAt)?.id ??
      rows.find((row) => row.slug === base)?.id ??
      null;
    return { rows, defaultId };
  }

  /** A design's draft, to copy. */
  async function designDraft(id: string) {
    const [row] = await db
      .select({
        title: pages.title,
        description: pages.description,
        content: pages.content,
      })
      .from(pages)
      .where(and(eq(pages.id, id), designPages));
    if (!row) throw goneDesign();
    return { ...row, content: row.content as PageContent };
  }

  /** The events that chose a design, soonest first. */
  async function usersOf(
    designIds?: string[],
    from: Pick<Database, "select"> = db,
  ) {
    return from
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        timeZone: events.timeZone,
        designId: events.designId,
        seriesId: events.seriesId,
      })
      .from(events)
      .where(
        and(
          withPage,
          designIds
            ? inArray(events.designId, designIds)
            : isNotNull(events.designId),
        ),
      )
      .orderBy(asc(events.startsAt), asc(events.id));
  }
  type User = Awaited<ReturnType<typeof usersOf>>[number];
  /** How the caller may read an event's title (a read-only account's hidden). */
  type TitleOf = (row: User) => string;
  const userOf = (row: User, titleOf: TitleOf = (each) => each.title) =>
    ({
      id: row.id,
      title: titleOf(row),
      startsAt: row.startsAt.toISOString(),
      timeZone: row.timeZone,
    }) satisfies EventDesignUser;

  /** A new design's page, published: it shows nowhere until an event chooses it. */
  async function make(
    pageService: DesignPages,
    actorId: string,
    {
      title,
      description,
      content,
    }: { title: string; description: string; content: PageContent },
  ) {
    const taken = new Set(
      (
        await db.select({ slug: pages.slug }).from(pages).where(designPages)
      ).map((row) => row.slug),
    );
    // A copy joins none of its source's split tests, as a duplicate page doesn't.
    const page = await pageService.create(
      actorId,
      { title, slug: designSlugFor("event", title, taken) },
      { description, content: withoutSplitTests(content) },
    );
    await pageService.publish(actorId, page.id);
    return { id: page.id, slug: page.slug, title: page.title };
  }

  return {
    /** The designs for Admin → Events → Designs: the default first. */
    async list({
      titleOf,
    }: {
      titleOf?: TitleOf;
    } = {}): Promise<EventDesignList> {
      const [{ rows, defaultId }, users, [following]] = await Promise.all([
        designRows(),
        usersOf(),
        db
          .select({ n: count() })
          .from(events)
          .where(and(withPage, isNull(events.designId))),
      ]);
      const designs = rows
        .map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title,
          published: row.publishedAt !== null,
          updatedAt: row.updatedAt.toISOString(),
          isDefault: row.id === defaultId,
          events: users
            .filter((user) => user.designId === row.id)
            .map((user) => userOf(user, titleOf)),
        }))
        .sort(
          (a, b) =>
            Number(b.isDefault) - Number(a.isDefault) ||
            a.title.localeCompare(b.title) ||
            a.slug.localeCompare(b.slug),
        );
      return {
        designs,
        following: following?.n ?? 0,
        starters: starters.map(({ id, name, description }) => ({
          id,
          name,
          description,
        })),
      };
    },

    /**
     * The design page `/events/<slug>` is drawn with: the event's own if
     * it's live, else the default if it's live, else the Event page.
     */
    async pageFor(eventSlug: string): Promise<string> {
      // One round trip on every event page: the live designs among the
      // event's own and the default, its own first.
      const [row] = await db
        .select({ slug: pages.slug })
        .from(events)
        .leftJoin(siteSettings, eq(siteSettings.id, "site"))
        .innerJoin(
          pages,
          and(
            or(
              eq(pages.id, events.designId),
              eq(pages.id, sql`${siteSettings.designDefaults}->>'event'`),
            ),
            isNotNull(pages.publishedAt),
            designPages,
          ),
        )
        .where(eq(events.slug, eventSlug))
        .orderBy(desc(sql`${pages.id} is not distinct from ${events.designId}`))
        .limit(1);
      return row?.slug ?? eventPageSlugs.event;
    },

    /**
     * Whether the default design is live, so events have a page to show:
     * the one named if it's live, else the Event page if it is.
     */
    async defaultLive() {
      const [live] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(
          and(
            designPages,
            isNotNull(pages.publishedAt),
            or(
              eq(pages.slug, base),
              eq(
                pages.id,
                sql`(select ${siteSettings.designDefaults}->>'event' from ${siteSettings} where ${siteSettings.id} = 'site')`,
              ),
            ),
          ),
        )
        .limit(1);
      return Boolean(live);
    },

    /** A new design: a copy of the default's draft, or a starting design. */
    async create(
      pageService: DesignPages,
      actorId: string,
      input: EventDesignCreate,
    ) {
      const { title, starter } = eventDesignCreateSchema.parse(input);
      const from = starter
        ? starters.find((each) => each.id === starter)
        : await designRows().then(({ defaultId }) =>
            defaultId ? designDraft(defaultId) : undefined,
          );
      if (!from)
        throw starter
          ? new HTTPException(400, {
              message: "That starting design isn't offered any more.",
            })
          : new HTTPException(409, {
              message:
                "Your site has no Event page to start from. Add it in Admin → Events first.",
            });
      return make(pageService, actorId, {
        title,
        description: from.description,
        content: from.content,
      });
    },

    /** A copy of a design's draft, under "(copy)". */
    async duplicate(pageService: DesignPages, actorId: string, id: string) {
      const row = await designDraft(id);
      return make(pageService, actorId, {
        title: copyName(row.title, pageLimits.title),
        description: row.description,
        content: row.content,
      });
    },

    /**
     * A design's name, live at once: it's only ever shown in the admin, so
     * there's nothing for visitors to wait on a publish for.
     */
    async rename(id: string, input: unknown, actorId: string) {
      const { title } = eventDesignRenameSchema.parse(input);
      const [row] = await db
        .select({ title: pages.title })
        .from(pages)
        .where(and(eq(pages.id, id), designPages));
      if (!row) throw goneDesign();
      await db
        .update(pages)
        .set({
          title,
          updatedAt: new Date(),
          updatedBy: actorId,
          published: sql`case when ${pages.published} is null then null else jsonb_set(${pages.published}, '{title}', to_jsonb(${title}::text)) end`,
        })
        .where(eq(pages.id, id));
      return { id, title, before: row.title };
    },

    /** The design every event without one of its own follows. */
    async setDefault(id: string) {
      const { defaultId } = await designRows();
      return db.transaction(async (tx) => {
        // Shared until this commits: a delete waits, then finds it the default.
        const page = await lockedDesign(tx, id, "share");
        if (!page) throw goneDesign();
        if (!page.publishedAt)
          throw new HTTPException(400, {
            message: "Publish this design first: the default can't be a draft.",
          });
        await tx
          .insert(siteSettings)
          .values({ id: "site", designDefaults: { event: id } })
          .onConflictDoUpdate({
            target: siteSettings.id,
            set: {
              designDefaults: sql`${siteSettings.designDefaults} || jsonb_build_object('event', ${id}::text)`,
            },
          });
        return { id, title: page.title, before: defaultId };
      });
    },

    /**
     * Deletes a design that isn't the default or the Event page. Its
     * events, and the series that add dates with it, move to the default.
     * Checked, and its events read, in the delete's own transaction.
     */
    async remove(
      pageService: DesignPages,
      id: string,
    ): Promise<EventDesignDeleted & { title: string }> {
      let deleted: EventDesignDeleted & { title: string } = {
        moved: [],
        title: "",
      };
      await pageService.remove(id, {
        design: async (tx) => {
          const page = await lockedDesign(tx, id, "update");
          if (!page) throw goneDesign();
          if (page.slug === base)
            throw new HTTPException(400, {
              message:
                "The Event page can't be deleted: events show it when no other design is live.",
            });
          const [settings] = await tx
            .select({ defaults: siteSettings.designDefaults })
            .from(siteSettings)
            .where(eq(siteSettings.id, "site"))
            .for("update");
          if (settings?.defaults.event === id) {
            if (page.publishedAt)
              throw new HTTPException(400, {
                message:
                  "This is the default design. Make another design the default first.",
              });
            // A draft named the default isn't it (the Event page is): the
            // name goes with it.
            await tx
              .update(siteSettings)
              .set({
                designDefaults: sql`${siteSettings.designDefaults} - 'event'`,
              })
              .where(eq(siteSettings.id, "site"));
          }
          deleted = {
            moved: (await usersOf([id], tx)).map((user) => userOf(user)),
            title: page.title,
          };
        },
      });
      return deleted;
    },

    /**
     * An event's design, or null for the default. With `following`, a
     * series' date takes its later dates with it, and the dates the series
     * adds from now on.
     */
    async choose(eventId: string, input: unknown) {
      const { designId, following } = eventDesignChoiceSchema.parse(input);
      return db.transaction(async (tx) => {
        let title: string | null = null;
        if (designId !== null) {
          // The page first, as a delete locks it: held until this commits,
          // so it can't be deleted in between.
          const page = await lockedDesign(tx, designId, "share");
          if (!page)
            throw new HTTPException(400, {
              message: "That design doesn't exist any more. Choose another.",
            });
          title = page.title;
        }
        const [event] = await tx
          .select({
            id: events.id,
            title: events.title,
            seriesId: events.seriesId,
            seriesIndex: events.seriesIndex,
          })
          .from(events)
          .where(eq(events.id, eventId))
          .for("update");
        if (!event)
          throw new HTTPException(404, {
            message: "That event doesn't exist any more.",
          });
        // This date and the series' later ones, by their place in it (as
        // its other "and following" changes go), with the series held so
        // a date it adds meanwhile takes the new design.
        const series =
          following && event.seriesId && event.seriesIndex !== null
            ? { id: event.seriesId, index: event.seriesIndex }
            : null;
        if (series)
          await tx
            .select({ id: seriesTable.id })
            .from(seriesTable)
            .where(eq(seriesTable.id, series.id))
            .for("update");
        const changed = await tx
          .update(events)
          .set({ designId })
          .where(
            series
              ? and(
                  eq(events.seriesId, series.id),
                  gte(events.seriesIndex, series.index),
                )
              : eq(events.id, eventId),
          )
          .returning({ id: events.id });
        if (series)
          await tx
            .update(seriesTable)
            .set({ designId })
            .where(eq(seriesTable.id, series.id));
        return {
          designId,
          design: title,
          event: event.title,
          dates: changed.length,
        };
      });
    },
  };
}

export type EventDesigns = ReturnType<typeof createEventDesigns>;
