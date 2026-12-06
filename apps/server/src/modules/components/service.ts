/*
 * Reusable components (PRD 78). Each row holds a draft the editor shows
 * (draft variants included) and the published copy live pages render, set
 * only by a publish. Pages hold instances by id; what visitors get has them
 * expanded into plain layers by the server (live.ts), so the HTML is the
 * same as for layers placed by hand. Every publish is kept as a version. A
 * delete detaches every instance first and keeps the row, `deleted_at`
 * set, so an instance met later still has layers to become (settle.ts).
 */
import {
  applyVariant,
  type ComponentCreate,
  type ComponentData,
  type ComponentDeleted,
  type ComponentElsewhere,
  type ComponentInside,
  type ComponentList,
  type ComponentUpdate,
  type ComponentUsage,
  type ComponentVersion,
  type ComponentVersionSummary,
  componentDataSchema,
  componentIdsIn,
  componentInstanceBlock,
  componentLimits,
  componentVersionLimits,
  countInstances,
  expandInstances,
  freeName,
  instancesByVariant,
  instancesIn,
  type MediaRestored,
  type NamedComponent,
  type Nesting,
  nestingIssue,
  nothingElsewhere,
  type PageContent,
  pageHasAddress,
  pagePath,
  patchVariants,
  publishedCopy,
  readyVariants,
  type SiteComponent,
  sameTree,
  tidyComponent,
  unsafeComponentLink,
  variantNameIssue,
  variantsShownIn,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { Audit } from "../audit/service.js";
import type { RestoringMedia } from "../media/service.js";
import { componentIdsInTrees, nestedDrafts } from "./live.js";
import { dataOf, settleDeleted } from "./settle.js";

const {
  siteComponents: components,
  siteComponentVersions: versions,
  siteComponentPresence: presence,
  pages,
  pageTranslations,
  pageTemplates,
  pageVersions,
  experiments,
  experimentVariants,
  pageRules,
  user,
} = schema;
type Row = typeof components.$inferSelect;
type Executor = Database | Transaction;
type Usage = {
  pages: Map<string, ComponentUsage[]>;
  elsewhere: Map<string, ComponentElsewhere>;
};

/** How long a server keeps the published components before reading them again. */
const ttl = 10_000;

/**
 * How long before a read of the components a page's publish may have been
 * dated and still not committed: the site patch dates its writes when it
 * starts, and commits the pages and the components they hold together.
 */
const grace = 60_000;

/**
 * How long a deleted component's row stays once nothing holds it, so an
 * editor tab left open over a weekend still meets it (settle.ts).
 */
const purgeAfter = 7 * 24 * 60 * 60 * 1000;

/** How long the purge leaves one it found still held before looking again. */
const purgeRecheck = 24 * 60 * 60 * 1000;

/**
 * How many deleted components a purge run looks at: the run scans the six
 * kinds of row that can hold an instance once for all of them, then locks
 * and deletes each in its own transaction.
 */
const purgeBatch = 10;

/** The audit log's actor for the purge of deleted components. */
export const componentCleanupActor = {
  actorId: "component-cleanup",
  actorEmail: "Component cleanup",
} as const;

/** A published component as live pages render it, with when it went live. */
export type LiveComponent = ComponentData & { publishedAt: Date };
export type LiveComponents = ReadonlyMap<string, LiveComponent>;
/**
 * Published components as kept: when read, the ids pages held that a read
 * didn't find, and the publish times of pages it was read after seeing.
 */
type KeptLive = {
  at: number;
  value: Promise<LiveComponents>;
  missing: Set<string>;
  after: Set<number>;
};

/** A component to publish, with its draft variants to publish with it. */
export type ComponentPart = { id: string; variants?: readonly string[] };

/** What each component's instances are of, read in the database. */
const heldPath = `$.tree.* ? (@.type.resolvedName == "${componentInstanceBlock}").props.component`;

const notFound = () =>
  new HTTPException(404, { message: "That component doesn't exist" });
/** A delete's scans missed a page or translation that now holds it. */
class HoldersMoved extends Error {}
/** A draft saved elsewhere since the caller's `baseUpdatedAt` is refused. */
function checkBase(before: { updatedAt: Date }, baseUpdatedAt?: string) {
  if (
    baseUpdatedAt &&
    new Date(baseUpdatedAt).getTime() !== before.updatedAt.getTime()
  )
    throw new HTTPException(409, {
      message:
        "This component changed elsewhere since you opened it. Reload to see it.",
      cause: { code: "CONFLICT" },
    });
}
const nameTaken = (name: string) =>
  new HTTPException(409, {
    message: `There's a component called ${name} already. Pick another name.`,
  });

/**
 * Component data checked as a save's is; a 400 naming the first problem.
 * A link the site refuses (PRD 97 part B), in the main or a variant, is
 * refused as a page's save refuses it.
 */
function checked(data: unknown, refused: string): ComponentData {
  const parsed = componentDataSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message ?? "It doesn't fit";
    throw new HTTPException(400, { message: `${refused}: ${issue}.` });
  }
  const unsafe = unsafeComponentLink(parsed.data as ComponentData);
  if (unsafe) throw new HTTPException(400, { message: unsafe });
  return parsed.data as ComponentData;
}

/** Whether the draft differs from what live pages render (Ship reads it too). */
export function changed(row: Pick<Row, "draft" | "published">) {
  if (!row.published) return true;
  return !sameTree(
    publishedCopy(row.draft as ComponentData),
    row.published as ComponentData,
  );
}

function detail(row: Row, names: ReadonlyMap<string, string>): SiteComponent {
  const draft = row.draft as ComponentData;
  return {
    id: row.id,
    name: row.name,
    tree: draft.tree,
    props: draft.props,
    variants: draft.variants,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: (row.updatedBy && names.get(row.updatedBy)) ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    hasUnpublishedChanges: changed(row),
  };
}

/** Whether stored JSON has an instance in it, as a cheap first filter. */
const holdsInstances = (column: unknown) =>
  sql`${column}::text like ${`%${componentInstanceBlock}%`}`;

/** Whether stored JSON names a component (its id is a UUID), likewise. */
const holdsComponent = (id: string, ...columns: unknown[]) =>
  sql`(${sql.join(
    columns.map((column) => sql`${column}::text like ${`%${id}%`}`),
    sql` or `,
  )})`;

/** A Postgres pattern matching any of these ids, each taken literally. */
const anyOf = (ids: readonly string[]) =>
  ids.map((id) => id.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("|");

/**
 * Which of these components a row still holds an instance of (a page or
 * translation, draft or published, page version, template, split test
 * variant or audience): one scan of each kind of row for all of them,
 * reading each row's JSON once and listing the ids it names.
 */
async function heldAmong(db: Database, ids: readonly string[]) {
  const kinds: [unknown, ...unknown[]][] = [
    [pages, pages.content, pages.published],
    [pageTranslations, pageTranslations.content, pageTranslations.published],
    [pageVersions, pageVersions.snapshot],
    [pageTemplates, pageTemplates.content],
    [experimentVariants, experimentVariants.content, experimentVariants.base],
    [pageRules, pageRules.content],
    // Inside other components (part B2), deleted ones too: one whose last
    // published copy holds it shows it wherever an instance of it is met.
    [components, components.draft, components.published],
  ];
  const held = new Set<string>();
  for (const [table, ...columns] of kinds) {
    const open = ids.filter((id) => !held.has(id));
    if (open.length === 0) break;
    const { rows } = await db.execute<{ id: string }>(sql`
      select distinct (hit.ids)[1] as id
      from ${table},
        lateral regexp_matches(
          concat_ws(' ', ${sql.join(
            columns.map((column) => sql`${column}::text`),
            sql`, `,
          )}),
          ${anyOf(open)},
          'g'
        ) as hit(ids)`);
    for (const row of rows) held.add(row.id);
  }
  return held;
}

/** How a split test that holds a component counts, by its status. */
const testKind = (status: string): keyof ComponentElsewhere =>
  status === "draft" ? "draftTests" : "liveTests";

export function createComponents(
  db: Database,
  {
    now = () => new Date(),
    logger,
    audit,
  }: {
    now?: () => Date;
    logger?: Pick<Logger, "error">;
    /** Records each purge of a deleted component. */
    audit?: Pick<Audit, "record">;
  } = {},
) {
  let liveCache: KeptLive | null = null;
  let usageCache: { at: number; value: Promise<Usage> } | null = null;
  /**
   * Live pages read the components again, and the list reads where each is
   * used again; call it once a change commits (the app does after every
   * admin write and every scheduled run).
   */
  const forget = () => {
    liveCache = null;
    usageCache = null;
  };
  /** The list reads where each is used again (an agent's write, PRD 78). */
  const forgetUsage = () => {
    usageCache = null;
  };
  /**
   * The published components read now and kept. `wanted` are ids pages
   * held: any this read doesn't find are marked missing on it. `after` are
   * the publish times of pages already read, so this read is as new as
   * them (those still within `grace` of it are kept).
   */
  function readKept(
    wanted: Iterable<string> = [],
    after: Iterable<number> = [],
  ): KeptLive {
    const value = readLive(db);
    const at = Date.now();
    const current: KeptLive = {
      at,
      value,
      missing: new Set(),
      after: new Set([...after].filter((time) => time > at - grace)),
    };
    value.then(
      (found) => {
        for (const id of wanted) if (!found.has(id)) current.missing.add(id);
      },
      () => {
        if (liveCache === current) liveCache = null;
      },
    );
    liveCache = current;
    return current;
  }
  /**
   * The kept published components, read again once they're stale: still
   * looking for the ids found missing, and as new as the pages before.
   */
  function keptLive(): KeptLive {
    if (liveCache && Date.now() - liveCache.at <= ttl) return liveCache;
    return readKept(liveCache?.missing, liveCache?.after);
  }

  async function namesOf(ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (wanted.length === 0) return new Map<string, string>();
    const rows = await db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, wanted));
    return new Map(rows.map((row) => [row.id, row.name]));
  }
  async function shown(row: Row) {
    return detail(row, await namesOf([row.updatedBy]));
  }
  /** A component that isn't deleted; 404 otherwise. */
  async function find(id: string, tx: Executor = db, lock = false) {
    const query = tx
      .select()
      .from(components)
      .where(and(eq(components.id, id), isNull(components.deletedAt)));
    const [row] = await (lock ? query.for("update") : query);
    if (!row) throw notFound();
    return row;
  }
  /**
   * What each component that isn't deleted holds (part B2), its draft and
   * its published copy alike, with its name: read in the database, so a
   * save doesn't load every component's tree.
   */
  async function nesting(executor: Executor = db) {
    const { rows } = await executor.execute<{
      id: string;
      name: string;
      holds: string[];
    }>(sql`
      select ${components.id} as id, ${components.name} as name,
        array(
          select held #>> '{}'
          from jsonb_path_query(${components.draft}, ${heldPath}::jsonpath) as held
          union
          select held #>> '{}'
          from jsonb_path_query(coalesce(${components.published}, '{}'::jsonb), ${heldPath}::jsonpath) as held
        ) as holds
      from ${components}
      where ${components.deletedAt} is null`);
    return {
      holds: new Map(
        rows.map((row) => [row.id, new Set(row.holds)]),
      ) as Nesting,
      names: new Map(rows.map((row) => [row.id, row.name])),
    };
  }
  /**
   * Refuses a component's tree that holds a component holding it, through
   * any chain, or nests deeper than `componentLimits.depth` (part B2). What
   * its published copy holds counts until it's published again. One check
   * at a time across the servers, so two saves can't each make half a
   * cycle; taken after the rows a save locks, so it never waits on one.
   */
  async function checkNesting(
    tx: Transaction,
    component: {
      id: string;
      name: string;
      draft?: unknown;
      published?: unknown;
    },
    tree: PageContent,
  ) {
    const holds = componentIdsIn(tree);
    if (holds.size === 0) return;
    const held = new Set<string>();
    for (const copy of [component.draft, component.published]) {
      const data = dataOf(copy);
      if (data) for (const each of componentIdsIn(data.tree)) held.add(each);
    }
    // Holding nothing it didn't already can't close a loop or go deeper.
    if ([...holds].every((each) => held.has(each))) return;
    const live = dataOf(component.published);
    if (live) for (const each of componentIdsIn(live.tree)) holds.add(each);
    await tx.execute(
      sql`select pg_advisory_xact_lock(78, hashtext('component-nesting'))`,
    );
    const now = await nesting(tx);
    const issue = nestingIssue(component.id, holds, now.holds, (id) =>
      id === component.id ? component.name : (now.names.get(id) ?? "It"),
    );
    if (issue) throw new HTTPException(400, { message: `${issue}.` });
  }
  /**
   * A tree's instances of deleted components turned into plain layers, as a
   * page's are on a save (settle.ts): with `savedBy`, one naming a component
   * with no row is refused. `update` is locked for writing with them, in id
   * order.
   */
  const settled = (
    tx: Transaction,
    tree: PageContent,
    { savedBy, update }: { savedBy?: string; update?: string },
  ) =>
    componentIdsIn(tree).size === 0
      ? tree
      : settleDeleted(tx, tree, { savedBy, update: update ? [update] : [] });

  async function checkName(tx: Executor, name: string, except?: string) {
    const [taken] = await tx
      .select({ id: components.id })
      .from(components)
      .where(
        and(
          sql`lower(${components.name}) = lower(${name})`,
          isNull(components.deletedAt),
          except ? ne(components.id, except) : undefined,
        ),
      )
      .limit(1);
    if (taken) throw nameTaken(name);
  }
  /** `work`, with the name index's violation said as checkName says it. */
  async function withNameCheck<T>(name: string, work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken(name);
      throw error;
    }
  }

  /**
   * Where each component shows, kept like `live()` (ten seconds, and
   * forgotten on a write), so the list doesn't scan every page, split test,
   * audience and template each time it's asked for.
   */
  function usage(): Promise<Usage> {
    if (!usageCache || Date.now() - usageCache.at > ttl) {
      const value = scanUsage();
      const current = { at: Date.now(), value };
      value.catch(() => {
        if (usageCache === current) usageCache = null;
      });
      usageCache = current;
    }
    return usageCache.value;
  }
  /**
   * Where each component shows: the pages whose draft or published copy
   * holds an instance, and the split tests, audiences and templates that
   * do.
   */
  async function scanUsage(): Promise<Usage> {
    const [rows, copies, variants, rules, templates] = await Promise.all([
      db
        .select({
          id: pages.id,
          slug: pages.slug,
          title: pages.title,
          content: pages.content,
          published: pages.published,
        })
        .from(pages)
        .where(
          sql`(${holdsInstances(pages.content)} or ${holdsInstances(pages.published)})`,
        ),
      db
        .select({
          pageId: pageTranslations.pageId,
          published: pageTranslations.published,
        })
        .from(pageTranslations)
        .where(
          and(
            isNotNull(pageTranslations.publishedAt),
            holdsInstances(pageTranslations.published),
          ),
        ),
      db
        .select({
          experimentId: experimentVariants.experimentId,
          status: experiments.status,
          content: experimentVariants.content,
        })
        .from(experimentVariants)
        .innerJoin(
          experiments,
          eq(experiments.id, experimentVariants.experimentId),
        )
        .where(holdsInstances(experimentVariants.content)),
      db
        .select({ id: pageRules.id, content: pageRules.content })
        .from(pageRules)
        .where(holdsInstances(pageRules.content)),
      db
        .select({ id: pageTemplates.id, content: pageTemplates.content })
        .from(pageTemplates)
        .where(holdsInstances(pageTemplates.content)),
    ]);
    const liveTrees = new Map<string, PageContent[]>();
    for (const copy of copies)
      if (copy.published)
        liveTrees.set(copy.pageId, [
          ...(liveTrees.get(copy.pageId) ?? []),
          copy.published.content as PageContent,
        ]);
    const byComponent = new Map<string, ComponentUsage[]>();
    for (const row of rows) {
      const draft = row.content as PageContent;
      const live = [
        ...(row.published ? [row.published.content as PageContent] : []),
        ...(liveTrees.get(row.id) ?? []),
      ];
      const ids = componentIdsIn(draft);
      for (const tree of live)
        for (const id of componentIdsIn(tree)) ids.add(id);
      for (const id of ids) {
        const list = byComponent.get(id) ?? [];
        list.push({
          id: row.id,
          title: row.title,
          path: pageHasAddress(row.slug) ? pagePath(row.slug) : null,
          instances: countInstances(draft, id),
          variants: instancesByVariant(draft, id),
          instancesAt: instancesIn(draft, id),
          live: live.some((tree) => countInstances(tree, id) > 0),
        });
        byComponent.set(id, list);
      }
    }
    for (const list of byComponent.values())
      list.sort((a, b) => a.title.localeCompare(b.title));
    // Each test, audience and template once, however many instances.
    const elsewhere = new Map<string, ComponentElsewhere>();
    const seen = new Set<string>();
    const count = (
      ids: Iterable<string>,
      key: keyof ComponentElsewhere,
      owner: string,
    ) => {
      for (const id of ids) {
        if (seen.has(`${key}:${owner}:${id}`)) continue;
        seen.add(`${key}:${owner}:${id}`);
        const counts = elsewhere.get(id) ?? { ...nothingElsewhere };
        counts[key] += 1;
        elsewhere.set(id, counts);
      }
    };
    for (const variant of variants)
      count(
        componentIdsInTrees(variant.content),
        testKind(variant.status),
        variant.experimentId,
      );
    for (const rule of rules)
      count(componentIdsInTrees(rule.content), "audiences", rule.id);
    for (const template of templates)
      count(componentIdsInTrees(template.content), "templates", template.id);
    return { pages: byComponent, elsewhere };
  }

  /** Published components, read through `executor`. */
  async function readLive(executor: Executor): Promise<LiveComponents> {
    const rows = await executor
      .select({
        id: components.id,
        published: components.published,
        publishedAt: components.publishedAt,
      })
      .from(components)
      .where(isNotNull(components.published));
    return new Map(
      rows.flatMap((row) => {
        const data = dataOf(row.published);
        if (!data)
          logger?.error(
            { componentId: row.id },
            "A published component doesn't parse, so live pages leave its instances out",
          );
        return data && row.publishedAt
          ? [[row.id, { ...data, publishedAt: row.publishedAt }] as const]
          : [];
      }),
    );
  }

  /**
   * Publishes components' drafts inside `tx`, in id order (so two publishes
   * sharing components can't deadlock): each one's published copy, with the
   * draft variants named in its part made ready, and a version. Props and
   * overrides whose layer is gone are dropped from the draft here, not on
   * saves, so an undo in the editor brings them back; `tidy: false` (a
   * scheduled publish, which nobody watches) keeps them. A draft this
   * changes moves on (`updatedAt`, `updatedBy`), so an editor open on it
   * gets the "changed elsewhere" prompt rather than saving its old copy
   * over it. The caller forgets the live components once `tx` commits.
   */
  async function publishWithin(
    tx: Transaction,
    actorId: string,
    parts: readonly ComponentPart[],
    { tidy = true }: { tidy?: boolean } = {},
  ) {
    const wanted = new Map<string, Set<string>>();
    for (const part of parts)
      wanted.set(
        part.id,
        new Set([...(wanted.get(part.id) ?? []), ...(part.variants ?? [])]),
      );
    const done: { id: string; name: string }[] = [];
    for (const id of [...wanted.keys()].sort()) {
      const row = await find(id, tx, true);
      const readied = readyVariants(row.draft as ComponentData, [
        ...(wanted.get(id) ?? []),
      ]);
      const { data: tidied, dropped } = tidy
        ? tidyComponent(readied)
        : { data: readied, dropped: 0 };
      const draft = checked(tidied, `${row.name} can't be published`);
      const copy = publishedCopy(draft);
      const at = now();
      const moved = readied !== row.draft || dropped > 0;
      await tx
        .update(components)
        .set({
          draft,
          published: copy,
          publishedAt: at,
          publishedBy: actorId,
          ...(moved ? { updatedAt: at, updatedBy: actorId } : {}),
        })
        .where(eq(components.id, id));
      const [newest] = await tx
        .select({ number: versions.number })
        .from(versions)
        .where(eq(versions.componentId, id))
        .orderBy(desc(versions.number))
        .limit(1);
      const number = (newest?.number ?? 0) + 1;
      await tx.insert(versions).values({
        id: crypto.randomUUID(),
        componentId: id,
        number,
        name: row.name,
        snapshot: copy,
        publishedBy: actorId,
        createdAt: at,
      });
      // The newest `keep` stay; restoring an older one isn't offered.
      await tx
        .delete(versions)
        .where(
          and(
            eq(versions.componentId, id),
            sql`${versions.number} <= ${number - componentVersionLimits.keep}`,
          ),
        );
      done.push({ id, name: row.name });
    }
    return done;
  }

  /**
   * Detach all and delete, inside `tx`. Rows are locked in the one order
   * every write that meets components takes them in (overlay rename too),
   * so two of them never wait on each other in a circle: pages by id, then
   * translations, then the component (site_components by id), then split
   * tests' variants and audiences by id.
   */
  async function removeWithin(
    tx: Transaction,
    actorId: string,
    id: string,
  ): Promise<ComponentDeleted> {
    const holding = {
      pages: holdsComponent(id, pages.content, pages.published),
      copies: holdsComponent(
        id,
        pageTranslations.content,
        pageTranslations.published,
      ),
    };
    const pageRows = await tx
      .select()
      .from(pages)
      .where(holding.pages)
      .orderBy(pages.id)
      .for("update");
    const copies = await tx
      .select()
      .from(pageTranslations)
      .where(holding.copies)
      .orderBy(pageTranslations.pageId, pageTranslations.language)
      .for("update");
    // The component with the components whose mains hold it (part B2),
    // all locked for writing in id order.
    const holdingComponents = and(
      isNull(components.deletedAt),
      ne(components.id, id),
      holdsComponent(id, components.draft, components.published),
    );
    const holderIds = await tx
      .select({ id: components.id })
      .from(components)
      .where(holdingComponents);
    const locked = await tx
      .select()
      .from(components)
      .where(
        and(
          inArray(components.id, [id, ...holderIds.map((each) => each.id)]),
          isNull(components.deletedAt),
        ),
      )
      .orderBy(components.id)
      .for("update");
    const row = locked.find((each) => each.id === id);
    if (!row) throw notFound();
    const holders = locked.filter((each) => each.id !== id);
    // A save that put an instance on another page or translation committed
    // between those scans and this lock: start again, with it locked too.
    // From here on, a save that adds one waits for the delete (settleDeleted
    // reads the component FOR SHARE) and then turns it into plain layers.
    const lockedPages = new Set(pageRows.map((page) => page.id));
    const lockedCopies = new Set(
      copies.map((copy) => `${copy.pageId}:${copy.language}`),
    );
    const pagesNow = await tx
      .select({ id: pages.id })
      .from(pages)
      .where(holding.pages);
    const copiesNow = await tx
      .select({
        pageId: pageTranslations.pageId,
        language: pageTranslations.language,
      })
      .from(pageTranslations)
      .where(holding.copies);
    const holdersNow = await tx
      .select({ id: components.id })
      .from(components)
      .where(holdingComponents);
    if (
      pagesNow.some((page) => !lockedPages.has(page.id)) ||
      copiesNow.some(
        (copy) => !lockedCopies.has(`${copy.pageId}:${copy.language}`),
      ) ||
      holdersNow.some((each) => !holders.some((one) => one.id === each.id))
    )
      throw new HoldersMoved();
    const draft = new Map([[id, row.draft as ComponentData]]);
    const published = dataOf(row.published);
    const live = new Map(published ? [[id, published]] : []);
    const only = new Set([id]);
    const at = now();
    let instances = 0;
    const detach = <T>(tree: T, from: Map<string, ComponentData>): T => {
      if (!tree || countInstances(tree as PageContent, id) === 0) return tree;
      return expandInstances(tree as PageContent, from, {
        drafts: from === draft,
        only,
      }) as T;
    };
    // A page's or translation's change: the draft moves on as an edit,
    // the live copy as it was published. Null when neither held one.
    const detachCopy = <P extends { content: Record<string, unknown> }>(copy: {
      content: Record<string, unknown>;
      published: P | null;
    }) => {
      const content = detach(copy.content, draft);
      const was = copy.published;
      const shown = was ? detach(was.content, live) : undefined;
      const draftMoved = content !== copy.content;
      const liveMoved = !!was && shown !== was.content;
      if (!draftMoved && !liveMoved) return null;
      return {
        ...(draftMoved ? { content, updatedBy: actorId, updatedAt: at } : {}),
        ...(was && shown && liveMoved
          ? { published: { ...was, content: shown } }
          : {}),
      };
    };
    const touched = new Map<string, string>();
    for (const page of pageRows) {
      instances += countInstances(page.content as PageContent, id);
      const change = detachCopy(page);
      if (!change) continue;
      touched.set(page.id, page.title);
      await tx.update(pages).set(change).where(eq(pages.id, page.id));
    }
    for (const copy of copies) {
      const change = detachCopy(copy);
      if (!change) continue;
      await tx
        .update(pageTranslations)
        .set(change)
        .where(
          and(
            eq(pageTranslations.pageId, copy.pageId),
            eq(pageTranslations.language, copy.language),
          ),
        );
    }
    const elsewhere = { ...nothingElsewhere };
    for (const template of await tx
      .select({ id: pageTemplates.id, content: pageTemplates.content })
      .from(pageTemplates)
      .where(holdsComponent(id, pageTemplates.content))
      .orderBy(pageTemplates.id)
      .for("update")) {
      const content = detach(template.content, draft);
      if (content === template.content) continue;
      elsewhere.templates += 1;
      await tx
        .update(pageTemplates)
        .set({ content })
        .where(eq(pageTemplates.id, template.id));
    }
    // A draft test's variants are drafts, with the draft's look; a test
    // that has run shows visitors the live one. Its base is the page it
    // was copied from, detached the same way, so its edits still show.
    const tests = new Map<string, keyof ComponentElsewhere>();
    for (const variant of await tx
      .select({
        id: experimentVariants.id,
        experimentId: experimentVariants.experimentId,
        status: experiments.status,
        content: experimentVariants.content,
        base: experimentVariants.base,
      })
      .from(experimentVariants)
      .innerJoin(
        experiments,
        eq(experiments.id, experimentVariants.experimentId),
      )
      .where(
        holdsComponent(id, experimentVariants.content, experimentVariants.base),
      )
      .orderBy(experimentVariants.id)
      .for("update", { of: experimentVariants })) {
      const from = variant.status === "draft" ? draft : live;
      const content = detach(variant.content, from);
      const base = detach(variant.base, from);
      if (content === variant.content && base === variant.base) continue;
      tests.set(variant.experimentId, testKind(variant.status));
      await tx
        .update(experimentVariants)
        .set({ content, base, updatedAt: at })
        .where(eq(experimentVariants.id, variant.id));
    }
    for (const kind of tests.values()) elsewhere[kind] += 1;
    // An audience sees its content once the page is published; until
    // then it's a draft too.
    for (const rule of await tx
      .select({
        id: pageRules.id,
        content: pageRules.content,
        live: sql<boolean>`${pages.publishedAt} is not null`,
      })
      .from(pageRules)
      .innerJoin(pages, eq(pages.id, pageRules.pageId))
      .where(holdsComponent(id, pageRules.content))
      .orderBy(pageRules.id)
      .for("update", { of: pageRules })) {
      const content = detach(rule.content, rule.live ? live : draft);
      if (content === rule.content) continue;
      elsewhere.audiences += 1;
      await tx
        .update(pageRules)
        .set({ content })
        .where(eq(pageRules.id, rule.id));
    }
    // Components whose mains hold one (part B2): their drafts move on, so
    // an editor open on one is asked to reload, and their published copies
    // change as published. Props and variant settings of an instance's own
    // settings (its variant, values and overrides) go with it, with nothing
    // to set now.
    const ownSettings = new Set([
      "component",
      "variant",
      "values",
      "overrides",
    ]);
    const detachIn = (
      data: ComponentData,
      from: Map<string, ComponentData>,
    ): ComponentData => {
      const tree = detach(data.tree, from);
      if (tree === data.tree) return data;
      // An instance detached keeps its layer id, as its main's.
      const detached = (layer: string) =>
        data.tree[layer]?.type.resolvedName === componentInstanceBlock &&
        tree[layer]?.type.resolvedName !== componentInstanceBlock;
      // One left out (its component has nothing to show) takes its own.
      const kept = ({ layer, prop }: { layer: string; prop: string }) =>
        !(data.tree[layer] && !tree[layer]) &&
        !(detached(layer) && ownSettings.has(prop.split(".")[0] ?? ""));
      return {
        ...data,
        tree,
        props: data.props.filter(kept),
        variants: data.variants.map((variant) => ({
          ...variant,
          overrides: variant.overrides.filter(kept),
        })),
      };
    };
    const inside: ComponentDeleted["inside"] = [];
    for (const holder of holders) {
      const was = holder.draft as ComponentData;
      const wasLive = dataOf(holder.published);
      const nextDraft = detachIn(was, draft);
      const nextLive = wasLive && detachIn(wasLive, live);
      if (nextDraft === was && nextLive === wasLive) continue;
      inside.push({ id: holder.id, name: holder.name });
      await tx
        .update(components)
        .set({
          ...(nextDraft !== was
            ? { draft: nextDraft, updatedBy: actorId, updatedAt: at }
            : {}),
          ...(nextLive !== wasLive ? { published: nextLive } : {}),
        })
        .where(eq(components.id, holder.id));
    }
    await tx
      .update(components)
      .set({ deletedAt: at, deletedBy: actorId })
      .where(eq(components.id, id));
    await tx.delete(presence).where(eq(presence.componentId, id));
    return {
      pages: [...touched]
        .map(([pageId, title]) => ({ id: pageId, title }))
        .sort((a, b) => a.title.localeCompare(b.title)),
      instances,
      elsewhere,
      inside: inside.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  return {
    /** Every component's draft, with where it's used. */
    async list(): Promise<ComponentList> {
      const [rows, used] = await Promise.all([
        db
          .select()
          .from(components)
          .where(isNull(components.deletedAt))
          .orderBy(components.name),
        usage(),
      ]);
      const names = await namesOf(rows.map((row) => row.updatedBy));
      // The components each is inside (part B2), from the rows read here.
      const inside = new Map<string, ComponentInside[]>();
      for (const row of rows) {
        const draft = (row.draft as ComponentData).tree;
        const live = dataOf(row.published)?.tree;
        const held = componentIdsIn(draft);
        if (live) for (const id of componentIdsIn(live)) held.add(id);
        for (const id of held)
          inside.set(id, [
            ...(inside.get(id) ?? []),
            {
              id: row.id,
              name: row.name,
              instances: countInstances(draft, id),
              live: !!live && countInstances(live, id) > 0,
            },
          ]);
      }
      return {
        components: rows.map((row) => ({
          ...detail(row, names),
          usage: used.pages.get(row.id) ?? [],
          elsewhere: used.elsewhere.get(row.id) ?? nothingElsewhere,
          inside: inside.get(row.id) ?? [],
        })),
      };
    },

    async get(id: string): Promise<SiteComponent> {
      return shown(await find(id));
    },

    async create(actorId: string, input: ComponentCreate) {
      const { data } = tidyComponent(
        checked(
          {
            tree: input.tree,
            props: input.props ?? [],
            variants: input.variants ?? [],
          },
          "That can't be a component",
        ),
      );
      const at = now();
      const row = await withNameCheck(input.name, () =>
        db.transaction(async (tx) => {
          const [{ total } = { total: 0 }] = await tx
            .select({ total: sql<number>`count(*)::int` })
            .from(components)
            .where(isNull(components.deletedAt));
          if (total >= componentLimits.components)
            throw new HTTPException(400, {
              message: `A site can have up to ${componentLimits.components} components. Delete one first.`,
            });
          await checkName(tx, input.name);
          const id = crypto.randomUUID();
          const tree = await settled(tx, data.tree, { savedBy: actorId });
          await checkNesting(tx, { id, name: input.name }, tree);
          const [created] = await tx
            .insert(components)
            .values({
              id,
              name: input.name,
              draft: tree === data.tree ? data : { ...data, tree },
              createdBy: actorId,
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          return created;
        }),
      );
      if (!row) throw new Error("The component was not created");
      return shown(row);
    },

    /**
     * Saves a change to the draft. Props and overrides whose layer is gone
     * stay (an undo in the editor brings the layer back); a publish drops
     * them. A draft saved elsewhere since `baseUpdatedAt` is refused.
     */
    async update(
      actorId: string,
      id: string,
      { baseUpdatedAt, name, variant, ...change }: ComponentUpdate,
    ) {
      const row = await withNameCheck(name ?? "", () =>
        db.transaction(async (tx) => {
          // Its row with the components its new tree holds, in id order.
          const tree =
            change.tree &&
            (await settled(tx, change.tree, { savedBy: actorId, update: id }));
          const before = await find(id, tx, true);
          checkBase(before, baseUpdatedAt);
          if (name !== undefined) await checkName(tx, name, id);
          const base = before.draft as ComponentData;
          // One variant's change, made to the variants as they are now.
          const variants = variant
            ? patchVariants(base.variants, variant)
            : change.variants;
          if (variants === null)
            throw new HTTPException(409, {
              message:
                "This variant was deleted elsewhere. Reload to see the component as it is.",
              cause: { code: "CONFLICT" },
            });
          const draft = checked(
            {
              ...base,
              ...change,
              ...(tree ? { tree } : {}),
              ...(variants ? { variants } : {}),
            },
            "That change can't be saved",
          );
          if (tree)
            await checkNesting(
              tx,
              { ...before, name: name ?? before.name },
              draft.tree,
            );
          const [saved] = await tx
            .update(components)
            .set({
              ...(name !== undefined ? { name } : {}),
              draft,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(eq(components.id, id))
            .returning();
          return saved;
        }),
      );
      if (!row) throw notFound();
      return shown(row);
    },

    /**
     * Makes a variant the draft's main (PRD 109's Apply): live pages change
     * only once the component is published, and its versions keep the main
     * it had. `baseUpdatedAt` works as an update's does.
     */
    async applyVariant(
      actorId: string,
      id: string,
      variantId: string,
      baseUpdatedAt?: string,
    ) {
      const row = await db.transaction(async (tx) => {
        const before = await find(id, tx, true);
        checkBase(before, baseUpdatedAt);
        const next = applyVariant(before.draft as ComponentData, variantId);
        if (!next)
          throw new HTTPException(404, {
            message: "That variant isn't on the component any more",
          });
        const [saved] = await tx
          .update(components)
          .set({
            draft: checked(next, "That variant can't be applied"),
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(eq(components.id, id))
          .returning();
        return saved;
      });
      if (!row) throw notFound();
      return shown(row);
    },

    /**
     * Publishes the draft, with `variants` (draft ones) made ready. `alongside`
     * publishes more in the same transaction: the draft forms its layers
     * show (PRD 88).
     */
    async publish(
      actorId: string,
      id: string,
      variants: readonly string[],
      alongside?: (tx: Transaction, draft: ComponentData) => Promise<void>,
    ) {
      await db.transaction(async (tx) => {
        // The component before its forms, the order a page's publish takes
        // them in, so the two never wait on each other.
        const row = await find(id, tx, true);
        if (alongside) await alongside(tx, row.draft as ComponentData);
        await publishWithin(tx, actorId, [{ id, variants }]);
      });
      forget();
      return shown(await find(id));
    },

    publishWithin,
    forget,
    forgetUsage,

    /**
     * Detach all and delete: every instance, in every page's draft and
     * published copy, translation, template, split test variant and
     * audience's content, becomes plain layers first (the draft's look in
     * drafts, the published one's on live copies), then the component is
     * marked deleted. Each page and translation it rewrites moves on, so an
     * editor open on one gets the usual "changed elsewhere" prompt.
     */
    async remove(actorId: string, id: string): Promise<ComponentDeleted> {
      for (let attempt = 1; ; attempt += 1) {
        try {
          const deleted = await db.transaction((tx) =>
            removeWithin(tx, actorId, id),
          );
          forget();
          return deleted;
        } catch (error) {
          if (!(error instanceof HoldersMoved)) throw error;
          if (attempt >= 3)
            throw new HTTPException(409, {
              message:
                "Pages using it kept changing while it was being deleted. Try again.",
            });
        }
      }
    },

    async versions(
      id: string,
    ): Promise<{ versions: ComponentVersionSummary[] }> {
      await find(id);
      const rows = await db
        .select({
          id: versions.id,
          number: versions.number,
          name: versions.name,
          createdAt: versions.createdAt,
          publishedBy: user.name,
        })
        .from(versions)
        .leftJoin(user, eq(user.id, versions.publishedBy))
        .where(eq(versions.componentId, id))
        .orderBy(desc(versions.number));
      return {
        versions: rows.map((row) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
          publishedBy: row.publishedBy ?? null,
        })),
      };
    },

    async version(id: string, versionId: string): Promise<ComponentVersion> {
      await find(id);
      const [row] = await db
        .select({
          id: versions.id,
          number: versions.number,
          name: versions.name,
          createdAt: versions.createdAt,
          snapshot: versions.snapshot,
          publishedBy: user.name,
        })
        .from(versions)
        .leftJoin(user, eq(user.id, versions.publishedBy))
        .where(and(eq(versions.id, versionId), eq(versions.componentId, id)));
      if (!row)
        throw new HTTPException(404, { message: "That version doesn't exist" });
      const snapshot = row.snapshot as ComponentData;
      return {
        id: row.id,
        number: row.number,
        name: row.name,
        createdAt: row.createdAt.toISOString(),
        publishedBy: row.publishedBy ?? null,
        tree: snapshot.tree,
        props: snapshot.props,
        variants: snapshot.variants,
      };
    },

    /**
     * Copies a version into the draft; live pages change with a publish.
     * Draft variants made since stay, as drafts: one named like a restored
     * variant is renamed ("Dark 2"), and a restore that would pass the
     * variant limit is refused rather than drop any.
     *
     * With `media` (PRD 131) the version is taken through each Replace
     * everywhere made since it was published, as a page's version is: the
     * draft gets the file each of its files' uses went to, a file it uses
     * that's in the bin comes back, and `media` in the answer says so,
     * with the addresses of files deleted since. One transaction: the
     * replacements are read after waiting out a replace under way and
     * before anything is locked (there's no base to check a restore
     * against, so this is what stops one saving the first file back), the
     * bin and the missing files are read from the draft as saved, and the
     * binned files come back with it or not at all.
     */
    async restore(
      actorId: string,
      id: string,
      versionId: string,
      { media }: { media?: RestoringMedia } = {},
    ) {
      const stored = await this.version(id, versionId);
      let report: MediaRestored | undefined;
      let version = stored;
      const row = await db.transaction(async (tx) => {
        await media?.awaitReplaces(tx);
        const carried = await media?.restoredWith(
          {
            tree: stored.tree,
            props: stored.props,
            variants: stored.variants,
          },
          new Date(stored.createdAt),
          tx,
        );
        if (carried) version = { ...stored, ...carried.value };
        // A component deleted for good since leaves its instance out.
        const tree = await settled(tx, version.tree, { update: id });
        const before = await find(id, tx, true);
        const restoredIds = new Set(version.variants.map((each) => each.id));
        const kept = (before.draft as ComponentData).variants.filter(
          (variant) => variant.draft && !restoredIds.has(variant.id),
        );
        const total = version.variants.length + kept.length;
        if (total > componentLimits.variants)
          throw new HTTPException(400, {
            message: `Restoring version ${version.number} would give it ${total} variants, and a component has up to ${componentLimits.variants}. Delete ${total - componentLimits.variants} of its draft variants first.`,
          });
        const variants = [...version.variants];
        for (const variant of kept)
          variants.push(
            variantNameIssue(variant.name, variants)
              ? { ...variant, name: freeName(variant.name, variants) }
              : variant,
          );
        const draft = checked(
          { tree, props: version.props, variants },
          `Version ${version.number} can't be restored`,
        );
        await checkNesting(tx, before, draft.tree);
        const [saved] = await tx
          .update(components)
          .set({ draft, updatedBy: actorId, updatedAt: now() })
          .where(eq(components.id, id))
          .returning();
        if (media && carried && saved) {
          // From the draft as saved: an instance of a deleted component
          // in it has become that component's layers.
          const standing = await media.standing(saved.draft, tx);
          report = {
            replaced: carried.replaced,
            // The draft uses them now, so they leave the bin with it.
            unbinned: await media.unbin(standing.binned, tx),
            missing: standing.missing,
          };
        }
        return saved;
      });
      if (!row) throw notFound();
      if (report?.unbinned.length) media?.usageChanged();
      return {
        component: await shown(row),
        number: version.number,
        media: report,
      };
    },

    /**
     * Published components, as live pages render them; kept ten seconds. A
     * deleted one's last published copy is here too, for an instance still
     * on a live copy somewhere.
     *
     * Another process may publish components with the pages that hold them
     * (the site patch runs beside the server and adds or updates the
     * sample components in the transaction that writes those pages, PRD 78
     * part A2), so a page just read is checked against the kept copies:
     *
     * - `need`, the ids it holds: when one isn't among them, they're read
     *   again rather than the page drawing without it. Ids a read made
     *   after the page was read doesn't find don't exist: they're kept,
     *   with every other such id met, so they aren't read again for, and
     *   each later read looks for them too (one published since is found).
     * - `since`, when it was published: when that's after the kept copies
     *   were read, or within `grace` before, they're read again once for
     *   it, as they may be older than what it was published with.
     */
    live(
      tx?: Transaction,
      need?: ReadonlySet<string>,
      since?: number,
    ): Promise<LiveComponents> {
      // Inside a transaction, as it sees them, and not kept.
      if (tx) return readLive(tx);
      const kept = keptLive();
      const fresh =
        since !== undefined &&
        since > kept.at - grace &&
        !kept.after.has(since);
      if (!need?.size && !fresh) return kept.value;
      return kept.value.then((found) => {
        const missing = [...(need ?? [])].filter((id) => !found.has(id));
        // Read again, unless these copies were read after a page held the
        // ones missing: then they don't exist, and reading again for every
        // visitor wouldn't find them.
        if (!fresh && missing.every((id) => kept.missing.has(id))) return found;
        return readKept(
          [...kept.missing, ...missing],
          since === undefined ? kept.after : [...kept.after, since],
        ).value;
      });
    },

    /**
     * Deletes for good, with its versions, each component deleted over a
     * week ago that no row holds an instance of any more (no page or
     * translation, draft or published, page version, template, split test
     * variant or audience) and no one has met in a save for a week (its
     * presence rows). The rows are scanned once for the whole run; then each
     * is locked, checked for presence and deleted in its own transaction,
     * and audited as the cleanup as soon as that commits.
     *
     * A run looks at `limit` at most, those never looked at first, oldest
     * deleted first; one still held is marked and left a day before it's
     * looked at again, so the same ones aren't scanned every hour and the
     * rest get their turn. One that fails is logged and marked the same
     * way, so it can't stop the run or hold up the ones behind it. One run
     * at a time across the servers: null when another holds the lock.
     */
    async purge({
      limit = purgeBatch,
    }: {
      limit?: number;
    } = {}): Promise<{ id: string; name: string }[] | null> {
      return db.transaction(async (gate) => {
        // Held until this transaction ends, on its connection; the work
        // below runs on others.
        const { rows } = await gate.execute<{ claimed: boolean }>(
          sql`select pg_try_advisory_xact_lock(78, hashtext('component-purge')) as claimed`,
        );
        if (!rows[0]?.claimed) return null;
        const at = now();
        const before = new Date(at.getTime() - purgeAfter);
        const deletedLongAgo = and(
          isNotNull(components.deletedAt),
          lt(components.deletedAt, before),
        );
        const candidates = await db
          .select({ id: components.id, name: components.name })
          .from(components)
          .where(
            and(
              deletedLongAgo,
              or(
                isNull(components.purgeCheckedAt),
                lt(
                  components.purgeCheckedAt,
                  new Date(at.getTime() - purgeRecheck),
                ),
              ),
            ),
          )
          .orderBy(
            sql`${components.purgeCheckedAt} asc nulls first`,
            components.deletedAt,
            components.id,
          )
          .limit(limit);
        if (candidates.length === 0) return [];
        const mark = async (ids: string[]) => {
          try {
            await db
              .update(components)
              .set({ purgeCheckedAt: at })
              .where(inArray(components.id, ids));
          } catch (error) {
            logger?.error(
              {
                componentIds: ids,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "Marking deleted components as looked at failed; the next run looks at them again",
            );
          }
        };
        // Outside the transactions below: once a deleted component's
        // instances are gone from every row, none comes back, since every
        // write turns a deleted component's instances into layers
        // (settle.ts).
        let held: Set<string>;
        try {
          held = await heldAmong(
            db,
            candidates.map((candidate) => candidate.id),
          );
        } catch (error) {
          logger?.error(
            {
              componentIds: candidates.map((candidate) => candidate.id),
              errorName: error instanceof Error ? error.name : "Error",
            },
            "Looking for what holds deleted components failed; they're left a day",
          );
          await mark(candidates.map((candidate) => candidate.id));
          return [];
        }
        const done: { id: string; name: string }[] = [];
        for (const candidate of candidates) {
          const id = candidate.id;
          let gone: boolean;
          try {
            gone = await db.transaction(async (tx) => {
              // The row first: a save that meets one of its instances
              // locks it too (settle.ts), so it waits for this, then finds
              // no row and is refused.
              const [row] = await tx
                .select({ id: components.id })
                .from(components)
                .where(and(eq(components.id, id), deletedLongAgo))
                .for("update");
              if (!row) return false;
              // A save met one of its instances this week: an editor tab
              // may still hold it.
              const [seen] = await tx
                .select({ id: presence.componentId })
                .from(presence)
                .where(
                  and(
                    eq(presence.componentId, id),
                    sql`greatest(${presence.seenAt}, ${presence.editingAt}) > ${before.toISOString()}`,
                  ),
                )
                .limit(1);
              if (seen || held.has(id)) {
                await tx
                  .update(components)
                  .set({ purgeCheckedAt: at })
                  .where(eq(components.id, id));
                return false;
              }
              // Its versions and presence go with it (ON DELETE CASCADE).
              await tx.delete(components).where(eq(components.id, id));
              return true;
            });
          } catch (error) {
            logger?.error(
              {
                componentId: id,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "Purging a deleted component failed; it's left a day",
            );
            await mark([id]);
            continue;
          }
          if (!gone) continue;
          done.push(candidate);
          forget();
          await audit?.record({
            ...componentCleanupActor,
            action: "component.purged",
            targetType: "component",
            targetId: id,
            targetLabel: candidate.name,
          });
        }
        return done;
      });
    },

    /**
     * The components a page's tree uses, those inside them too (part B2),
     * for a publish with the page: `used`, their `drafts`, and `parts`, each
     * with the draft variants shown of it, on the page or by an instance
     * inside another one's draft.
     */
    async usedOn(content: PageContent, executor: Executor = db) {
      const { ids: used, drafts } = await nestedDrafts(
        componentIdsIn(content),
        (wanted) => this.drafts(wanted, executor),
      );
      const shown = variantsShownIn([
        content,
        ...[...drafts.values()].map((data) => data.tree),
      ]);
      return {
        used,
        drafts,
        parts: (ids: Iterable<string>): ComponentPart[] =>
          [...ids].map((id) => ({ id, variants: [...(shown.get(id) ?? [])] })),
      };
    },

    /**
     * Components' drafts with their names, for previews of a page's draft
     * and its words to translate. A deleted one's is its last published
     * copy, as an instance of it becomes.
     */
    async drafts(
      ids?: Iterable<string>,
      executor: Executor = db,
    ): Promise<Map<string, NamedComponent>> {
      const wanted = ids ? [...ids] : undefined;
      if (wanted?.length === 0) return new Map();
      const rows = await executor
        .select({
          id: components.id,
          name: components.name,
          draft: components.draft,
          published: components.published,
          deletedAt: components.deletedAt,
        })
        .from(components)
        .where(wanted ? inArray(components.id, wanted) : undefined);
      return new Map(
        rows.flatMap((row) => {
          const data =
            (row.deletedAt && dataOf(row.published)) || dataOf(row.draft);
          return data ? [[row.id, { ...data, name: row.name }] as const] : [];
        }),
      );
    },
  };
}
export type Components = ReturnType<typeof createComponents>;
