/*
 * Designs (PRD 155, part C; PRD 156, part A2): the pages a site draws the
 * pages its own data makes with, one mechanism for every source (an
 * event, a product, a category). The source's own page (the Event page,
 * `events/event`) is its first design; others are system pages under it
 * (`events/event/<name>`), made here and edited in the page editor. Each
 * item has a design or none (`design_id`), and none follows the default:
 * the page Site settings names (`design_defaults.<source>`), or the first
 * design. An item whose design is a draft, or gone, is drawn with the
 * default.
 *
 * Deleting a design moves its items to the default, in the delete's own
 * transaction. The default and the first design can't be deleted, and a
 * draft can't be made the default. A default unpublished later stops
 * being it until it's published again: the first design is the default
 * meanwhile, in the admin as on the site. A new design or a copy keeps its
 * source's page settings (head code, share image, search, password, who
 * gets in), as a duplicated page does.
 *
 * Locks, in one order: what adds items with a design (an event's series),
 * then the items (in the source's order), then the design's page, then
 * Site settings. A choice shares the page and a delete holds it, so a
 * delete waits for a choice, or the choice finds the design gone.
 */
import {
  courseAddress,
  coursePageSlugs,
  type DesignCreate,
  type DesignSourceId,
  type DesignStarter,
  designChoiceSchema,
  designCreateSchema,
  designRenameSchema,
  designSample,
  designSlugFor,
  designSourceOf,
  designSources,
  eventPageSlugs,
  eventsAddress,
  type PageContent,
  pageLimits,
  splitLanguage,
  storeAddress,
} from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  not,
  notInArray,
  or,
  type PgTable,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { copyName } from "../experiments/service.js";
import { withoutSplitTests } from "../experiments/tree.js";
import type { Pages } from "./service.js";

const { pages, siteSettings } = schema;

/** What making a design needs of the pages: a page, then its publish. */
export type DesignPages = Pick<Pages, "create" | "publish" | "remove">;
/** The page settings a copy keeps. */
type PageSettings = NonNullable<Parameters<Pages["create"]>[2]>["settings"];

/** An item a design lists, as read: at least its id, title and design. */
type UserRow = { id: string; title: string; designId: string | null };

/**
 * A source's items, as designs read and write them. `Row` is what its
 * `users` columns read; `User` is how its Designs tab lists one.
 */
export type DesignSource<Row extends UserRow, User> = {
  id: DesignSourceId;
  /** Its Designs tab's list of each design's items (`events`). */
  key: string;
  /** The items' table (its design is `designId`), and its id, address and design. */
  items: PgTable;
  item: { id: AnyPgColumn; slug: AnyPgColumn; designId: AnyPgColumn };
  /** Items with a page of their own: the only ones a design draws. */
  withPage?: SQL;
  /**
   * An item drawn with the first design whatever it chose, while this
   * holds: a product in a split test of the Product page's own (PRD 93,
   * part D2), so the test keeps the page it's of.
   */
  pinned?: SQL;
  /** What an item that chose a design is read with, and in what order. */
  users: Record<keyof Row, AnyPgColumn>;
  order: SQL[];
  /** How its items are locked: the order its own writes take them in. */
  lockOrder: AnyPgColumn[];
  /** How an item is listed, with its title as the caller may read it. */
  userOf: (row: Row, title: string) => User;
  /**
   * What adds items with the design it has (an event's series and the
   * dates it adds): held before the items, cleared with them, and a
   * delete refused while one chose the design since.
   */
  adders?: {
    /** Its design is `designId`, as an item's is. */
    table: PgTable;
    id: AnyPgColumn;
    designId: AnyPgColumn;
    /** Why a delete was refused for one that chose the design meanwhile. */
    chose: string;
  };
  /** What New design can start as besides the default. */
  starters?: readonly DesignStarter[];
  says: {
    /** Refusing to delete the first design. */
    firstStays: string;
    /** New design with no first design to copy. */
    nothingToCopy: string;
    /** Choosing for an item that's gone. */
    itemGone: string;
  };
};

/** How the caller may read an item's title (a read-only account's hidden). */
export type TitleOf<Row> = (row: Row) => string;

const goneDesign = () =>
  new HTTPException(404, {
    message: "That design doesn't exist any more. Refresh the list.",
  });

/**
 * Visibility flags from the live design page that draws an item (or /shop):
 * matches `SeoEntry` (`noindex`, `private`, `unsearched`), derived from the
 * winning design's published snapshot and password.
 */
export type DesignPageFlags = {
  noindex?: true;
  private?: true;
  unsearched?: true;
};

/**
 * The sitemap, search and share-card flags a published page carries: a
 * password-protected page is always `noindex` and `private` (stays out of
 * the sitemap, llms files, site search and share cards); `noindex` keeps it
 * out of the sitemap and llms files; `inSiteSearch: false` keeps it out of
 * site search.
 */
export function pageSeoFlags(row: {
  published: { noindex?: boolean; inSiteSearch?: false } | null;
  passwordHash: string | null;
}): DesignPageFlags {
  const isPrivate = row.passwordHash !== null;
  return {
    ...(row.published?.noindex || isPrivate ? { noindex: true as const } : {}),
    ...(isPrivate ? { private: true as const } : {}),
    ...(row.published?.inSiteSearch === false
      ? { unsearched: true as const }
      : {}),
  };
}

export function createDesigns<Row extends UserRow, User>(
  db: Database,
  source: DesignSource<Row, User>,
) {
  const { id: sourceId, items, item, withPage, adders } = source;
  const starters = source.starters ?? [];
  const { base } = designSources[sourceId];
  const designPages = or(eq(pages.slug, base), like(pages.slug, `${base}/%`));
  /** The page Site settings names as the default, in a query. */
  const namedDefault = sql`(select ${siteSettings.designDefaults}->>${sourceId}::text from ${siteSettings} where ${siteSettings.id} = 'site')`;
  /** A design page that's published, so visitors can be shown it. */
  const liveDesign = and(
    isNotNull(pages.publishedAt),
    isNotNull(pages.published),
    designPages,
  );
  /** An item's own design or the named default: what `pageFor` tries first. */
  const ownOrDefault = or(
    eq(pages.id, item.designId),
    eq(pages.id, namedDefault),
  );

  /** The page Site settings names as the default, if any. */
  async function chosenDefault() {
    const [row] = await db
      .select({ defaults: siteSettings.designDefaults })
      .from(siteSettings)
      .where(eq(siteSettings.id, "site"));
    return row?.defaults[sourceId] ?? null;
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
    return page && designSourceOf(page.slug) === sourceId ? page : null;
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
    // else the first design.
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

  /** The items among `where` with a page, as a design lists them. */
  async function usersWhere(
    run: Database | Transaction,
    where: SQL | undefined,
  ) {
    return (await run
      .select(source.users)
      .from(items)
      .where(and(withPage, where))
      .orderBy(...source.order)) as Row[];
  }
  const userOf = (row: Row, titleOf: TitleOf<Row> = (each) => each.title) =>
    source.userOf(row, titleOf(row));

  /** A new design's page, published: it shows nowhere until an item chooses it. */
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
      { title, slug: designSlugFor(sourceId, title, taken) },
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

  /**
   * The design an item is about to take, shared until the transaction
   * commits (a delete waits, or this finds it gone), and its title; null
   * for the default. Taken after the item, as the order at the top says.
   * The first design is the default's: the page every default falls back
   * to, and one a template reset puts back as a new page, which would
   * clear a choice of it by id.
   */
  async function hold(
    tx: Transaction,
    designId: string | null,
  ): Promise<{ designId: string | null; design: string | null }> {
    const none = { designId: null, design: null };
    if (designId === null) return none;
    const page = await lockedDesign(tx, designId, "share");
    if (!page)
      throw new HTTPException(400, {
        message: "That design doesn't exist any more. Choose another.",
      });
    return page.slug === base ? none : { designId, design: page.title };
  }

  /**
   * The default design's visibility flags when live (the named default if
   * it's live, else the first design if it is), or null when neither is.
   */
  async function defaultPage(): Promise<DesignPageFlags | null> {
    const [row] = await db
      .select({
        published: pages.published,
        passwordHash: pages.passwordHash,
      })
      .from(pages)
      .where(
        and(liveDesign, or(eq(pages.id, namedDefault), eq(pages.slug, base))),
      )
      .orderBy(desc(sql`${pages.id} is not distinct from ${namedDefault}`))
      .limit(1);
    return row ? pageSeoFlags(row) : null;
  }

  return {
    /**
     * The designs for the source's Designs tab: the default first, each
     * with how many items chose it and the first of them (`designSample`)
     * under the source's key (`events`).
     */
    async list({ titleOf }: { titleOf?: TitleOf<Row> } = {}) {
      // Each design's first items, in the source's order.
      const ranked = db
        .select({
          ...source.users,
          at: sql<number>`row_number() over (partition by ${item.designId} order by ${sql.join(source.order, sql`, `)})`.as(
            "at",
          ),
        })
        .from(items)
        .where(and(withPage, isNotNull(item.designId)))
        .as("ranked");
      // Its columns are the source's own, which the types can't follow.
      const at = sql`${sql.identifier("ranked")}.${sql.identifier("at")}`;
      const [{ rows, defaultId }, sample, counts] = await Promise.all([
        designRows(),
        db
          .select()
          .from(ranked as never)
          .where(sql`${at} <= ${designSample}`)
          .orderBy(at) as unknown as Promise<Row[]>,
        // How many chose each, and (no design) follow the default.
        db
          .select({ designId: item.designId, n: count() })
          .from(items)
          .where(withPage)
          .groupBy(item.designId) as Promise<
          { designId: string | null; n: number }[]
        >,
      ]);
      const uses = new Map(counts.map((each) => [each.designId, each.n]));
      const designs = rows
        .map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title,
          published: row.publishedAt !== null,
          updatedAt: row.updatedAt.toISOString(),
          isDefault: row.id === defaultId,
          uses: uses.get(row.id) ?? 0,
          [source.key]: sample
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
        following: uses.get(null) ?? 0,
        starters: starters.map(({ id, name, description }) => ({
          id,
          name,
          description,
        })),
      };
    },

    /** Every design's id and name, to find one by either. */
    async names() {
      const { rows } = await designRows();
      return rows.map(({ id, title }) => ({ id, title }));
    },

    /**
     * The design an item's page is drawn with: its own if it's live, else
     * the default if it's live, else the first design. No item (the shop's
     * own page, /shop) is the default's.
     */
    async pageFor(slug: string | null): Promise<string> {
      // One round trip on every item's page: the live designs among the
      // item's own and the default, its own first.
      const [row] =
        slug === null
          ? await db
              .select({ slug: pages.slug, pinned: sql<boolean>`false` })
              .from(pages)
              .where(and(eq(pages.id, namedDefault), liveDesign))
          : await db
              .select({
                slug: pages.slug,
                pinned: source.pinned ?? sql<boolean>`false`,
              })
              .from(items)
              .innerJoin(pages, and(ownOrDefault, liveDesign))
              .where(eq(item.slug, slug))
              .orderBy(
                desc(sql`${pages.id} is not distinct from ${item.designId}`),
              )
              .limit(1);
      return row && !row.pinned ? row.slug : base;
    },

    defaultPage,

    /**
     * Whether the default design is live, so items have a page to show:
     * the one named if it's live, else the first design if it is.
     */
    async defaultLive() {
      return (await defaultPage()) !== null;
    },

    /**
     * The items with a live page to show, keyed by id, with the winning
     * design page's SEO and access flags (as `pageFor` picks it: the item's
     * own design if live, else the named default if live, else the first
     * design; an item pinned to the first design always uses that one). For
     * the sitemap, llms files, share cards and site search, so an item on
     * its own published design is listed while the default isn't live, and
     * inherits its design page's noindex, password and leave-out-of-search
     * settings.
     */
    async withLivePage(): Promise<Map<string, DesignPageFlags>> {
      const priority = source.pinned
        ? sql<number>`case
            when ${source.pinned} then case when ${pages.slug} = ${base} then 0 else 3 end
            when ${pages.id} is not distinct from ${item.designId} then 0
            when ${pages.id} is not distinct from ${namedDefault} then 1
            else 2
          end`
        : sql<number>`case
            when ${pages.id} is not distinct from ${item.designId} then 0
            when ${pages.id} is not distinct from ${namedDefault} then 1
            else 2
          end`;
      const rows = await db
        .selectDistinctOn([item.id], {
          id: item.id,
          published: pages.published,
          passwordHash: pages.passwordHash,
        })
        .from(items)
        .innerJoin(
          pages,
          and(
            liveDesign,
            or(
              eq(pages.slug, base),
              and(source.pinned ? not(source.pinned) : undefined, ownOrDefault),
            ),
          ),
        )
        .where(withPage)
        .orderBy(asc(item.id), asc(priority));
      return new Map(rows.map((row) => [row.id as string, pageSeoFlags(row)]));
    },

    /**
     * A new design: a copy of the default's draft, or a starting design
     * with the default's page settings.
     */
    async create(
      pageService: DesignPages,
      actorId: string,
      input: DesignCreate,
    ) {
      const { title, starter } = designCreateSchema.parse(input);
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
          : new HTTPException(409, { message: source.says.nothingToCopy });
      return make(pageService, actorId, {
        title,
        description: from.description,
        content: from.content,
        // A starting design brings its layers, and the default's page
        // settings come too (a password, who gets in, noindex, head code),
        // so the items moved onto it stay as private and tracked as they were.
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
      const { title } = designRenameSchema.parse(input);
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

    /** The design every item without one of its own follows. */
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
          .values({ id: "site", designDefaults: { [sourceId]: id } })
          .onConflictDoUpdate({
            target: siteSettings.id,
            set: {
              designDefaults: sql`${siteSettings.designDefaults} || jsonb_build_object(${sourceId}::text, ${id}::text)`,
            },
          });
        return { id, title: page.title, before: defaultId };
      });
    },

    /**
     * Deletes a design that isn't the default or the first design. Its
     * items, and what adds items with it, move to the default. Checked,
     * and its items read, in the delete's own transaction.
     */
    async remove(
      pageService: DesignPages,
      id: string,
    ): Promise<{ moved: User[]; title: string }> {
      let deleted: { moved: User[]; title: string } = {
        moved: [],
        title: "",
      };
      await pageService.remove(id, {
        design: async (tx) => {
          // Before any lock: the first design is refused without holding
          // every item that chose it.
          const [found] = await tx
            .select({ slug: pages.slug })
            .from(pages)
            .where(and(eq(pages.id, id), designPages));
          if (!found) throw goneDesign();
          if (found.slug === base)
            throw new HTTPException(400, { message: source.says.firstStays });
          // What adds items with it and its items, then the page (the
          // order at the top): a series adding a date with it holds the
          // series first.
          const held = adders
            ? (
                await tx
                  .select({ id: adders.id })
                  .from(adders.table)
                  .where(eq(adders.designId, id))
                  .orderBy(asc(adders.id))
                  .for("update")
              ).map((row) => row.id as string)
            : [];
          await tx
            .select({ id: item.id })
            .from(items)
            .where(eq(item.designId, id))
            .orderBy(...source.lockOrder.map((column) => asc(column)))
            .for("update");
          const page = await lockedDesign(tx, id, "update");
          if (!page) throw goneDesign();
          if (adders) {
            // One that chose it since may be adding an item with it,
            // waiting on the page held here: it goes first.
            const [since] = await tx
              .select({ id: adders.id })
              .from(adders.table)
              .where(
                and(
                  eq(adders.designId, id),
                  held.length ? notInArray(adders.id, held) : undefined,
                ),
              )
              .limit(1);
            if (since) throw new HTTPException(409, { message: adders.chose });
          }
          const [settings] = await tx
            .select({ defaults: siteSettings.designDefaults })
            .from(siteSettings)
            .where(eq(siteSettings.id, "site"))
            .for("update");
          if (settings?.defaults[sourceId] === id) {
            if (page.publishedAt)
              throw new HTTPException(400, {
                message:
                  "This is the default design. Make another design the default first.",
              });
            // A draft named the default isn't it (the first design is):
            // the name goes with it.
            await tx
              .update(siteSettings)
              .set({
                designDefaults: sql`${siteSettings.designDefaults} - ${sourceId}::text`,
              })
              .where(eq(siteSettings.id, "site"));
          }
          // Moved here rather than by the foreign keys, so the list is
          // the rows this changed.
          if (adders)
            await tx
              .update(adders.table)
              .set({ designId: null })
              .where(eq(adders.designId, id));
          const moved = await tx
            .update(items)
            .set({ designId: null })
            .where(eq(item.designId, id))
            .returning({ id: item.id });
          deleted = {
            moved: moved.length
              ? (
                  await usersWhere(
                    tx,
                    inArray(
                      item.id,
                      moved.map((row) => row.id as string),
                    ),
                  )
                ).map((row) => userOf(row))
              : [],
            title: page.title,
          };
        },
      });
      return deleted;
    },

    /**
     * An item's design, by its id or address, or null for the default. A
     * source whose items take others with them (an event's series)
     * chooses with `hold` instead.
     */
    async choose(ref: string, input: unknown) {
      const choice = designChoiceSchema.parse(input);
      return db.transaction(async (tx) => {
        // Only an item with a page has a design; its id first, then its
        // address.
        const [found] = (await tx
          .select({ id: item.id, title: source.users.title })
          .from(items)
          .where(and(withPage, or(eq(item.id, ref), eq(item.slug, ref))))
          .orderBy(desc(sql`${item.id} = ${ref}`))
          .limit(1)
          .for("update")) as { id: string; title: string }[];
        if (!found)
          throw new HTTPException(404, { message: source.says.itemGone });
        const { designId, design } = await hold(tx, choice.designId);
        await tx.update(items).set({ designId }).where(eq(item.id, found.id));
        return { id: found.id, designId, design, item: found.title };
      });
    },

    hold,
  };
}

export type Designs<Row extends UserRow, User> = ReturnType<
  typeof createDesigns<Row, User>
>;

/**
 * The design (or list) page slug that draws a store, event or course
 * address, or null for any other address. Used to unlock password-protected
 * design pages and recognise unlocked cookies on server render.
 */
export async function designPageSlugFor(
  path: string,
  deps: {
    store: {
      product: { pageFor: (slug: string | null) => Promise<string> };
      category: { pageFor: (slug: string | null) => Promise<string> };
    };
    events: { pageFor: (slug: string | null) => Promise<string> };
    courses: { pageFor: (slug: string | null) => Promise<string> };
    languages: () => Promise<readonly string[]>;
  },
): Promise<string | null> {
  const shopAt = storeAddress(path);
  if (shopAt) return deps.store[shopAt.kind].pageFor(shopAt.slug);
  const eventAt = eventsAddress(path);
  if (eventAt)
    return eventAt.kind === "event"
      ? deps.events.pageFor(eventAt.slug)
      : eventPageSlugs.list;
  const split = splitLanguage(path, await deps.languages());
  const courseAt = courseAddress(split.path);
  if (courseAt)
    return courseAt.kind === "course"
      ? deps.courses.pageFor(courseAt.slug)
      : coursePageSlugs.list;
  return null;
}
