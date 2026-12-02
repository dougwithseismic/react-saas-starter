/*
 * Reusable components (PRD 78). Each row holds a draft the editor shows
 * (draft variants included) and the published copy live pages render, set
 * only by a publish. Pages hold instances by id; what visitors get has them
 * expanded into plain layers by the server (live.ts), so the HTML is the
 * same as for layers placed by hand. Every publish is kept as a version,
 * and a component is only ever deleted with every instance detached first.
 */
import {
  type ComponentCreate,
  type ComponentData,
  type ComponentDeleted,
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
  instancesByVariant,
  type PageContent,
  pageHasAddress,
  pagePath,
  publishedCopy,
  type SiteComponent,
  sameTree,
  tidyComponent,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  ne,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const {
  siteComponents: components,
  siteComponentVersions: versions,
  pages,
  pageTranslations,
  pageTemplates,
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

const notFound = () =>
  new HTTPException(404, { message: "That component doesn't exist" });

/** A stored copy, read leniently: a row that no longer parses renders nothing. */
function dataOf(value: unknown): ComponentData | null {
  const parsed = componentDataSchema.safeParse(value);
  return parsed.success ? (parsed.data as ComponentData) : null;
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

export function createComponents(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  let liveCache: { at: number; value: Promise<LiveComponents> } | null = null;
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
  async function find(id: string, tx: Executor = db, lock = false) {
    const query = tx.select().from(components).where(eq(components.id, id));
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
          except ? ne(components.id, except) : undefined,
        ),
      )
      .limit(1);
    if (taken)
      throw new HTTPException(409, {
        message: `There's a component called ${name} already. Pick another name.`,
      });
  }

  /** Pages whose draft or published copy holds an instance, by component. */
  async function usage(): Promise<Map<string, ComponentUsage[]>> {
    const [rows, copies] = await Promise.all([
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
    return byComponent;
  }

  /**
   * Publishes components' drafts inside `tx`: each one's published copy
   * (with `variants`, its draft variants named to go live too), a version,
   * and the variants made ready in the draft as well.
   */
  async function publishWithin(
    tx: Transaction,
    actorId: string,
    ids: readonly string[],
    variants: readonly string[] = [],
  ) {
    const done: { id: string; name: string }[] = [];
    for (const id of ids) {
      const row = await find(id, tx, true);
      const draft = row.draft as ComponentData;
      const ready = draft.variants.map((variant) =>
        variant.draft && variants.includes(variant.id)
          ? { ...variant, draft: false }
          : variant,
      );
      const copy = publishedCopy({ ...draft, variants: ready });
      const at = now();
      await tx
        .update(components)
        .set({
          draft: { ...draft, variants: ready },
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
    forget();
    return done;
  }

  return {
    forget,

    /** Every component's draft, with the pages it's used on. */
    async list(): Promise<ComponentList> {
      const [rows, used] = await Promise.all([
        db.select().from(components).orderBy(components.name),
        usage(),
      ]);
      const names = await namesOf(rows.map((row) => row.updatedBy));
      return {
        components: rows.map((row) => ({
          ...detail(row, names),
          usage: used.get(row.id) ?? [],
        })),
      };
    },

    async get(id: string): Promise<SiteComponent> {
      return shown(await find(id));
    },

    async create(actorId: string, input: ComponentCreate) {
      const parsed = componentDataSchema.parse({
        tree: input.tree,
        props: input.props ?? [],
        variants: input.variants ?? [],
      }) as ComponentData;
      const { data } = tidyComponent(parsed);
      const at = now();
      const row = await db.transaction(async (tx) => {
        const [{ total } = { total: 0 }] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(components);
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
      });
      if (!row) throw new Error("The component was not created");
      return shown(row);
    },

    /**
     * Saves a change to the draft; props and overrides whose layer is gone
     * are dropped. A draft saved elsewhere since `baseUpdatedAt` is refused.
     */
    async update(
      actorId: string,
      id: string,
      { baseUpdatedAt, name, ...change }: ComponentUpdate,
    ) {
      const row = await db.transaction(async (tx) => {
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
        const merged = { ...(before.draft as ComponentData), ...change };
        const { data } = tidyComponent(
          componentDataSchema.parse(merged) as ComponentData,
        );
        const [saved] = await tx
          .update(components)
          .set({
            ...(name !== undefined ? { name } : {}),
            draft: data,
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(eq(components.id, id))
          .returning();
        return saved;
      });
      if (!row) throw notFound();
      // A rename shows on live pages' instances at once only through the
      // layers panel; what visitors see changes with a publish.
      return shown(row);
    },

    async publish(actorId: string, id: string, variants: readonly string[]) {
      await db.transaction((tx) => publishWithin(tx, actorId, [id], variants));
      return shown(await find(id));
    },

    publishWithin,

    /**
     * Detach all and delete: every instance, in every page's draft and
     * published copy, translation, template, split test variant and
     * audience's content, becomes plain layers first (the draft's look in
     * drafts, the published one's on live copies), then the component goes.
     */
    async remove(id: string): Promise<ComponentDeleted> {
      return db.transaction(async (tx) => {
        const row = await find(id, tx, true);
        const draft = new Map([[id, row.draft as ComponentData]]);
        const published = dataOf(row.published);
        const live = new Map(published ? [[id, published]] : []);
        const only = new Set([id]);
        let instances = 0;
        const detach = (tree: unknown, from: Map<string, ComponentData>) => {
          if (!tree || countInstances(tree as PageContent, id) === 0)
            return tree;
          return expandInstances(tree as PageContent, from, {
            drafts: from === draft,
            only,
          });
        };
        const touched = new Map<string, string>();
        const pageRows = await tx
          .select()
          .from(pages)
          .where(
            sql`(${holdsInstances(pages.content)} or ${holdsInstances(pages.published)})`,
          );
        for (const page of pageRows) {
          instances += countInstances(page.content as PageContent, id);
          const content = detach(page.content, draft);
          const copy = page.published
            ? detach(page.published.content, live)
            : undefined;
          if (content === page.content && copy === page.published?.content)
            continue;
          touched.set(page.id, page.title);
          // Neither copy changes how it looks, so neither is newer.
          await tx
            .update(pages)
            .set({
              content: content as Record<string, unknown>,
              ...(page.published && copy !== page.published.content
                ? {
                    published: {
                      ...page.published,
                      content: copy as Record<string, unknown>,
                    },
                  }
                : {}),
            })
            .where(eq(pages.id, page.id));
        }
        const copies = await tx
          .select()
          .from(pageTranslations)
          .where(
            sql`(${holdsInstances(pageTranslations.content)} or ${holdsInstances(pageTranslations.published)})`,
          );
        for (const copy of copies) {
          const content = detach(copy.content, draft);
          const liveCopy = copy.published
            ? detach(copy.published.content, live)
            : undefined;
          if (content === copy.content && liveCopy === copy.published?.content)
            continue;
          await tx
            .update(pageTranslations)
            .set({
              content: content as Record<string, unknown>,
              ...(copy.published
                ? {
                    published: {
                      ...copy.published,
                      content: liveCopy as Record<string, unknown>,
                    },
                  }
                : {}),
            })
            .where(
              and(
                eq(pageTranslations.pageId, copy.pageId),
                eq(pageTranslations.language, copy.language),
              ),
            );
        }
        for (const template of await tx
          .select({ id: pageTemplates.id, content: pageTemplates.content })
          .from(pageTemplates)
          .where(holdsInstances(pageTemplates.content))) {
          const content = detach(template.content, draft);
          if (content !== template.content)
            await tx
              .update(pageTemplates)
              .set({ content: content as Record<string, unknown> })
              .where(eq(pageTemplates.id, template.id));
        }
        for (const variant of await tx
          .select({
            id: experimentVariants.id,
            content: experimentVariants.content,
            base: experimentVariants.base,
          })
          .from(experimentVariants)
          .where(
            sql`(${holdsInstances(experimentVariants.content)} or ${holdsInstances(experimentVariants.base)})`,
          )) {
          // Running tests show the live look; their base is the page as
          // visitors saw it.
          await tx
            .update(experimentVariants)
            .set({
              content: detach(variant.content, live) as Record<string, unknown>,
              base: detach(variant.base, live) as Record<string, unknown>,
            })
            .where(eq(experimentVariants.id, variant.id));
        }
        for (const rule of await tx
          .select({ id: pageRules.id, content: pageRules.content })
          .from(pageRules)
          .where(holdsInstances(pageRules.content))) {
          await tx
            .update(pageRules)
            .set({ content: detach(rule.content, live) })
            .where(eq(pageRules.id, rule.id));
        }
        await tx.delete(components).where(eq(components.id, id));
        forget();
        return {
          pages: [...touched]
            .map(([pageId, title]) => ({ id: pageId, title }))
            .sort((a, b) => a.title.localeCompare(b.title)),
          instances,
        };
      });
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

    /** Copies a version into the draft; live pages change with a publish. */
    async restore(actorId: string, id: string, versionId: string) {
      const version = await this.version(id, versionId);
      const row = await db.transaction(async (tx) => {
        const before = await find(id, tx, true);
        // Draft variants made since stay, as drafts, so none is lost.
        const restored = version.variants.map((variant) => variant.id);
        const drafts = (before.draft as ComponentData).variants.filter(
          (variant) => variant.draft && !restored.includes(variant.id),
        );
        const { data } = tidyComponent({
          tree: version.tree,
          props: version.props,
          variants: [...version.variants, ...drafts].slice(
            0,
            componentLimits.variants,
          ),
        });
        const [saved] = await tx
          .update(components)
          .set({ draft: data, updatedBy: actorId, updatedAt: now() })
          .where(eq(components.id, id))
          .returning();
        return saved;
      });
      if (!row) throw notFound();
      return { component: await shown(row), number: version.number };
    },

    /** Published components, as live pages render them; kept ten seconds. */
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

    /** Every component's draft, for previews of a page's draft. */
    async drafts(ids?: Iterable<string>): Promise<Map<string, ComponentData>> {
      const wanted = ids ? [...ids] : undefined;
      if (wanted?.length === 0) return new Map();
      const rows = await db
        .select({ id: components.id, draft: components.draft })
        .from(components)
        .where(wanted ? inArray(components.id, wanted) : undefined);
      return new Map(
        rows.flatMap((row) => {
          const data = dataOf(row.draft);
          return data ? [[row.id, data] as const] : [];
        }),
      );
    },
  };
}
export type Components = ReturnType<typeof createComponents>;
