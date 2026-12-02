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
  type ComponentCreate,
  type ComponentData,
  type ComponentDeleted,
  type ComponentElsewhere,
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
  type NamedComponent,
  nothingElsewhere,
  type PageContent,
  pageHasAddress,
  pagePath,
  publishedCopy,
  readyVariants,
  type SiteComponent,
  sameTree,
  tidyComponent,
  unsafeComponentLink,
  variantNameIssue,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { componentIdsInTrees } from "./live.js";
import { dataOf } from "./settle.js";

const {
  siteComponents: components,
  siteComponentVersions: versions,
  siteComponentPresence: presence,
  pages,
  pageTranslations,
  pageTemplates,
  experiments,
  experimentVariants,
  pageRules,
  user,
} = schema;
type Row = typeof components.$inferSelect;
type Executor = Database | Transaction;

/** How long a server keeps the published components before reading them again. */
const ttl = 10_000;

/** A published component as live pages render it, with when it went live. */
export type LiveComponent = ComponentData & { publishedAt: Date };
export type LiveComponents = ReadonlyMap<string, LiveComponent>;

/** A component to publish, with its draft variants to publish with it. */
export type ComponentPart = { id: string; variants?: readonly string[] };

/** Components publishing with a page, each with the draft variants it shows. */
export const partsShownOn = (
  content: PageContent,
  ids: Iterable<string>,
): ComponentPart[] =>
  [...ids].map((id) => ({
    id,
    variants: Object.keys(instancesByVariant(content, id)),
  }));

const notFound = () =>
  new HTTPException(404, { message: "That component doesn't exist" });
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

function changed(row: Row) {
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

/** How a split test that holds a component counts, by its status. */
const testKind = (status: string): keyof ComponentElsewhere =>
  status === "draft" ? "draftTests" : "liveTests";

export function createComponents(
  db: Database,
  {
    now = () => new Date(),
    logger,
  }: { now?: () => Date; logger?: Pick<Logger, "error"> } = {},
) {
  let liveCache: { at: number; value: Promise<LiveComponents> } | null = null;
  /** Live pages read the components again; call it once a change commits. */
  const forget = () => {
    liveCache = null;
  };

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
   * Where each component shows: the pages whose draft or published copy
   * holds an instance, and the split tests, audiences and templates that
   * do.
   */
  async function usage(): Promise<{
    pages: Map<string, ComponentUsage[]>;
    elsewhere: Map<string, ComponentElsewhere>;
  }> {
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

  /**
   * Publishes components' drafts inside `tx`, in id order (so two publishes
   * sharing components can't deadlock): each one's published copy, with the
   * draft variants named in its part made ready, and a version. Props and
   * overrides whose layer is gone are dropped from the draft here, not on
   * saves, so an undo in the editor brings them back. The caller forgets
   * the live components once `tx` commits.
   */
  async function publishWithin(
    tx: Transaction,
    actorId: string,
    parts: readonly ComponentPart[],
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
      const { data: tidied } = tidyComponent(
        readyVariants(row.draft as ComponentData, [...(wanted.get(id) ?? [])]),
      );
      const draft = checked(tidied, `${row.name} can't be published`);
      const copy = publishedCopy(draft);
      const at = now();
      await tx
        .update(components)
        .set({
          draft,
          published: copy,
          publishedAt: at,
          publishedBy: actorId,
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
      return {
        components: rows.map((row) => ({
          ...detail(row, names),
          usage: used.pages.get(row.id) ?? [],
          elsewhere: used.elsewhere.get(row.id) ?? nothingElsewhere,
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
          const [created] = await tx
            .insert(components)
            .values({
              id: crypto.randomUUID(),
              name: input.name,
              draft: data,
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
      { baseUpdatedAt, name, ...change }: ComponentUpdate,
    ) {
      const row = await withNameCheck(name ?? "", () =>
        db.transaction(async (tx) => {
          const before = await find(id, tx, true);
          if (
            baseUpdatedAt &&
            new Date(baseUpdatedAt).getTime() !== before.updatedAt.getTime()
          )
            throw new HTTPException(409, {
              message:
                "This component changed elsewhere since you opened it. Reload to see it.",
              cause: { code: "CONFLICT" },
            });
          if (name !== undefined) await checkName(tx, name, id);
          const draft = checked(
            { ...(before.draft as ComponentData), ...change },
            "That change can't be saved",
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
        if (alongside)
          await alongside(tx, (await find(id, tx)).draft as ComponentData);
        await publishWithin(tx, actorId, [{ id, variants }]);
      });
      forget();
      return shown(await find(id));
    },

    publishWithin,
    forget,

    /**
     * Detach all and delete: every instance, in every page's draft and
     * published copy, translation, template, split test variant and
     * audience's content, becomes plain layers first (the draft's look in
     * drafts, the published one's on live copies), then the component is
     * marked deleted. Each page and translation it rewrites moves on, so an
     * editor open on one gets the usual "changed elsewhere" prompt.
     */
    async remove(actorId: string, id: string): Promise<ComponentDeleted> {
      const deleted = await db.transaction(async (tx) => {
        // Pages and translations first, then the component: the order a
        // page publish locks them in.
        const pageRows = await tx
          .select()
          .from(pages)
          .where(holdsComponent(id, pages.content, pages.published))
          .orderBy(pages.id)
          .for("update");
        const copies = await tx
          .select()
          .from(pageTranslations)
          .where(
            holdsComponent(
              id,
              pageTranslations.content,
              pageTranslations.published,
            ),
          )
          .orderBy(pageTranslations.pageId, pageTranslations.language)
          .for("update");
        const row = await find(id, tx, true);
        const draft = new Map([[id, row.draft as ComponentData]]);
        const published = dataOf(row.published);
        const live = new Map(published ? [[id, published]] : []);
        const only = new Set([id]);
        const at = now();
        let instances = 0;
        const detach = <T>(tree: T, from: Map<string, ComponentData>): T => {
          if (!tree || countInstances(tree as PageContent, id) === 0)
            return tree;
          return expandInstances(tree as PageContent, from, {
            drafts: from === draft,
            only,
          }) as T;
        };
        // A page's or translation's change: the draft moves on as an edit,
        // the live copy as it was published. Null when neither held one.
        const detachCopy = <
          P extends { content: Record<string, unknown> },
        >(copy: {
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
            ...(draftMoved
              ? { content, updatedBy: actorId, updatedAt: at }
              : {}),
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
          .where(holdsComponent(id, pageTemplates.content))) {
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
            holdsComponent(
              id,
              experimentVariants.content,
              experimentVariants.base,
            ),
          )) {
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
          .where(holdsComponent(id, pageRules.content))) {
          const content = detach(rule.content, rule.live ? live : draft);
          if (content === rule.content) continue;
          elsewhere.audiences += 1;
          await tx
            .update(pageRules)
            .set({ content })
            .where(eq(pageRules.id, rule.id));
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
        };
      });
      forget();
      return deleted;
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
     */
    async restore(actorId: string, id: string, versionId: string) {
      const version = await this.version(id, versionId);
      const row = await db.transaction(async (tx) => {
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
          { tree: version.tree, props: version.props, variants },
          `Version ${version.number} can't be restored`,
        );
        const [saved] = await tx
          .update(components)
          .set({ draft, updatedBy: actorId, updatedAt: now() })
          .where(eq(components.id, id))
          .returning();
        return saved;
      });
      if (!row) throw notFound();
      return { component: await shown(row), number: version.number };
    },

    /**
     * Published components, as live pages render them; kept ten seconds. A
     * deleted one's last published copy is here too, for an instance still
     * on a live copy somewhere.
     */
    live(): Promise<LiveComponents> {
      if (!liveCache || Date.now() - liveCache.at > ttl) {
        const value = db
          .select({
            id: components.id,
            published: components.published,
            publishedAt: components.publishedAt,
          })
          .from(components)
          .where(isNotNull(components.published))
          .then(
            (rows) =>
              new Map(
                rows.flatMap((row) => {
                  const data = dataOf(row.published);
                  if (!data)
                    logger?.error(
                      { componentId: row.id },
                      "A published component doesn't parse, so live pages leave its instances out",
                    );
                  return data && row.publishedAt
                    ? [[row.id, { ...data, publishedAt: row.publishedAt }]]
                    : [];
                }),
              ),
          );
        const current = { at: Date.now(), value };
        value.catch(() => {
          if (liveCache === current) liveCache = null;
        });
        liveCache = current;
      }
      return liveCache.value;
    },

    /**
     * Components' drafts with their names, for previews of a page's draft
     * and its words to translate. A deleted one's is its last published
     * copy, as an instance of it becomes.
     */
    async drafts(ids?: Iterable<string>): Promise<Map<string, NamedComponent>> {
      const wanted = ids ? [...ids] : undefined;
      if (wanted?.length === 0) return new Map();
      const rows = await db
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
