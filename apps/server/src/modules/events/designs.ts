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
 * Deleting a design moves its events, and the series adding dates with
 * it, to the default, in the delete's own transaction. The default and the
 * Event page can't be deleted, and a draft can't be made the default. A
 * default unpublished later stops being it until it's published again:
 * the Event page is the default meanwhile, in the admin as on the site.
 * A new design or a copy keeps its source's page settings (head code,
 * share image, search, password, who gets in), as a duplicated page does.
 *
 * Locks, in one order: a series, then its dates (in their order), then the
 * design's page, as the series' own writes take them (a series adding a
 * date holds the series, and the date's design then needs the page). A
 * choice shares the page and a delete holds it, so a delete waits for a
 * choice, or the choice finds the design gone.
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
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  notInArray,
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
const pageAudiences = ["anyone", "unlisted"];
const withPage = inArray(events.audience, pageAudiences);
const base = designBases.event;
const designPages = or(eq(pages.slug, base), like(pages.slug, `${base}/%`));

const goneDesign = () =>
  new HTTPException(404, {
    message: "That design doesn't exist any more. Refresh the list.",
  });

/** What making a design needs of the pages: a page, then its publish. */
export type DesignPages = Pick<Pages, "create" | "publish" | "remove">;
/** The page settings a copy keeps. */
type PageSettings = NonNullable<Parameters<Pages["create"]>[2]>["settings"];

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

  /** A design's draft and its page settings, to copy. */
  async function designDraft(id: string) {
    const [row] = await db
      .select({
        title: pages.title,
        description: pages.description,
        content: pages.content,
        settings: {
          headCode: pages.headCode,
          shareImage: pages.shareImage,
          noindex: pages.noindex,
          inSiteSearch: pages.inSiteSearch,
          passwordHash: pages.passwordHash,
          access: pages.access,
        },
      })
      .from(pages)
      .where(and(eq(pages.id, id), designPages));
    if (!row) throw goneDesign();
    return { ...row, content: row.content as PageContent };
  }

  /** What an event that chose a design is listed with. */
  const userColumns = {
    id: events.id,
    title: events.title,
    startsAt: events.startsAt,
    timeZone: events.timeZone,
    designId: events.designId,
    seriesId: events.seriesId,
  };
  /** The events that chose a design, soonest first. */
  async function usersOf() {
    return db
      .select(userColumns)
      .from(events)
      .where(and(withPage, isNotNull(events.designId)))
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
      settings,
    }: {
      title: string;
      description: string;
      content: PageContent;
      settings?: PageSettings;
    },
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
      { description, content: withoutSplitTests(content), settings },
    );
    try {
      await pageService.publish(actorId, page.id);
    } catch (error) {
      // Nothing uses it yet, and a draft left behind would take the name
      // a retry asks for: it goes (by Designs' own delete, which may).
      await pageService
        .remove(page.id, { design: async () => undefined })
        .catch(() => undefined);
      throw error;
    }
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

    /**
     * A new design: a copy of the default's draft, or a starting design
     * with the default's page settings.
     */
    async create(
      pageService: DesignPages,
      actorId: string,
      input: EventDesignCreate,
    ) {
      const { title, starter } = eventDesignCreateSchema.parse(input);
      const defaultDraft = await designRows().then(({ defaultId }) =>
        defaultId ? designDraft(defaultId) : undefined,
      );
      const from = starter
        ? starters.find((each) => each.id === starter)
        : defaultDraft;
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
        // A starting design brings its layers, and the default's page
        // settings come too (a password, who gets in, noindex, head code),
        // so the events moved onto it stay as private and tracked as they were.
        settings: defaultDraft?.settings,
      });
    },

    /** A copy of a design's draft, under "(copy)". */
    async duplicate(pageService: DesignPages, actorId: string, id: string) {
      const row = await designDraft(id);
      return make(pageService, actorId, {
        title: copyName(row.title, pageLimits.title),
        description: row.description,
        content: row.content,
        settings: row.settings,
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
          // Before any lock: the Event page is refused without holding
          // every event that chose it.
          const [found] = await tx
            .select({ slug: pages.slug })
            .from(pages)
            .where(and(eq(pages.id, id), designPages));
          if (!found) throw goneDesign();
          if (found.slug === base)
            throw new HTTPException(400, {
              message:
                "The Event page can't be deleted: events show it when no other design is live.",
            });
          // The series and dates using it, then the page (the order at the
          // top): a series adding a date with it holds the series first.
          const held = (
            await tx
              .select({ id: seriesTable.id })
              .from(seriesTable)
              .where(eq(seriesTable.designId, id))
              .orderBy(asc(seriesTable.id))
              .for("update")
          ).map((row) => row.id);
          await tx
            .select({ id: events.id })
            .from(events)
            .where(eq(events.designId, id))
            .orderBy(
              asc(events.seriesId),
              asc(events.seriesIndex),
              asc(events.id),
            )
            .for("update");
          const page = await lockedDesign(tx, id, "update");
          if (!page) throw goneDesign();
          // A series that chose it since may be adding a date with it,
          // waiting on the page held here: it goes first.
          const [since] = await tx
            .select({ id: seriesTable.id })
            .from(seriesTable)
            .where(
              and(
                eq(seriesTable.designId, id),
                held.length ? notInArray(seriesTable.id, held) : undefined,
              ),
            )
            .limit(1);
          if (since)
            throw new HTTPException(409, {
              message:
                "A series just chose this design. Delete it again in a moment.",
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
          // Moved here rather than by the foreign keys, so the list is
          // the rows this changed.
          await tx
            .update(seriesTable)
            .set({ designId: null })
            .where(eq(seriesTable.designId, id));
          const moved = await tx
            .update(events)
            .set({ designId: null })
            .where(eq(events.designId, id))
            .returning({ ...userColumns, audience: events.audience });
          deleted = {
            moved: moved
              .filter((row) => pageAudiences.includes(row.audience))
              .sort(
                (a, b) =>
                  a.startsAt.getTime() - b.startsAt.getTime() ||
                  a.id.localeCompare(b.id),
              )
              .map((row) => userOf(row)),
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
        let title: string | null = null;
        if (designId !== null) {
          // The page last, shared until this commits: a delete waits, or
          // this finds the design gone.
          const page = await lockedDesign(tx, designId, "share");
          if (!page)
            throw new HTTPException(400, {
              message: "That design doesn't exist any more. Choose another.",
            });
          title = page.title;
        }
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
          design: title,
          event: event.title,
          dates: dates.length,
        };
      });
    },
  };
}

export type EventDesigns = ReturnType<typeof createEventDesigns>;
