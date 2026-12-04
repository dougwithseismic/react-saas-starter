/*
 * Overlays in the admin (PRD 79, part C; PRD 88). An overlay is a page
 * under `overlays/`, so editing, publishing, unpublishing and deleting one
 * are the page routes; this lists them, makes new ones from the gallery's
 * starters, shows a draft on a page for "Preview on page", and gathers what
 * the publish checks need. Part C adds managing them: pause and resume,
 * duplicate, change the link name, results, and Test it.
 */
import {
  type AnalyticsWindow,
  defaultFormScreen,
  type ExperimentSegment,
  experimentLimits,
  isOverlaySlug,
  type OverlayChecks,
  type OverlayCreate,
  type OverlayGoal,
  type OverlayLinkedElsewhere,
  type OverlayLinkers,
  type OverlayPausedLinks,
  type OverlayRenameResult,
  type OverlayResults,
  type OverlayRules,
  type OverlaySiteRulesInput,
  type OverlaySummary,
  type OverlayTestResult,
  overlayCreateSchema,
  overlayGoalOf,
  overlayName,
  overlayNamesIn,
  overlayPriorityOrder,
  overlayRelinked,
  overlaySettingsOf,
  overlaySlugFor,
  overlayStarterContent,
  overlayStarterDestinations,
  overlayStarterForm,
  overlayStarterInfo,
  overlayStarterSettings,
  overlayTargetCovers,
  overlayTargets,
  overlayTitleFor,
  overlayWithPause,
  type PageContent,
  pageContentInputSchema,
  pageHasAddress,
  pageLimits,
  pagePath,
  type SerializedTree,
  type SiteOverlay,
  type SiteVisitor,
  segmentValueLabel,
  siteLanguage,
  slugFromPath,
  wrapChildrenInSplitTest,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  ne,
  not,
  or,
  type SQLWrapper,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { organizationSubscriptions } from "../billing/queries.js";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import { copyName, type Experiments } from "../experiments/service.js";
import { withoutSplitTests } from "../experiments/tree.js";
import type { Destinations } from "../forms/destinations.js";
import { type Forms, unchosenDownloads } from "../forms/service.js";
import { refuseUnsafeLinks } from "../pages/links.js";
import { draftState, type Pages } from "../pages/service.js";
import type { SiteSettingsStore } from "../seo/settings.js";
import {
  type DiscountLookup,
  freeDeliveryTo,
  hasOrdered,
  usableDiscounts,
} from "../store/promos.js";
import { overlayCounts, weekCounts } from "./results.js";
import {
  inPlaceOverlays,
  overlayByName,
  overlayPages,
  overlaysInLanguage,
  publishedOverlays,
  type SiteFacts,
  withDiscountCodes,
  withoutStaleFacts,
} from "./site.js";

const { pages } = schema;
type Row = typeof pages.$inferSelect;
type Extras = Pick<OverlaySummary, "scheduledAt" | "goal" | "week">;
const noExtras: Extras = {
  scheduledAt: null,
  goal: "announce",
  week: { shows: 0, conversions: 0 },
};

/**
 * Each overlay's last 7 days, read for its kind: a paywall's (PRD 94) from
 * paywall_shown and paywall_converted, the rest from their overlay events.
 */
async function weeksOf(db: Database) {
  const [overlays, paywalls] = await Promise.all([
    weekCounts(db, "overlay"),
    weekCounts(db, "paywall"),
  ]);
  return (row: Row): Extras["week"] => {
    const kind = overlaySettingsOf(row.content)?.kind;
    const week = (kind === "paywall" ? paywalls : overlays).get(row.id);
    return week
      ? { shows: week.shows, conversions: week.conversions }
      : noExtras.week;
  };
}

function summary(row: Row, extras: Extras = noExtras): OverlaySummary {
  return {
    id: row.id,
    name: overlayName(row.slug),
    title: row.title,
    ...draftState(row),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    settings: overlaySettingsOf(row.content),
    ...extras,
  };
}

/** How long the published overlays read for visitors are kept. */
const liveTtl = 10_000;

const notFound = () =>
  new HTTPException(404, { message: "That overlay doesn't exist" });

/** Of these forms, the ones that ask for an email (an overlay's goal). */
async function emailForms(db: Database, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await db
    .select({ id: schema.forms.id })
    .from(schema.forms)
    .where(
      and(
        inArray(schema.forms.id, ids),
        sql`jsonb_path_exists(${schema.forms.draft}, '$.steps[*].fields[*] ? (@.type == "email")')`,
      ),
    );
  return new Set(rows.map((row) => row.id));
}

/** The goal of each of these overlays, by id. */
async function goalsOf(db: Database, rows: Pick<Row, "id" | "content">[]) {
  const email = await emailForms(db, [
    ...new Set(rows.flatMap((row) => formIdsIn(row.content))),
  ]);
  return new Map<string, OverlayGoal>(
    rows.map((row) => [row.id, overlayGoalOf(row.content, email)]),
  );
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

/** Content that may link to the overlay `name`: a cheap text match first. */
function linksTo(name: string, ...columns: SQLWrapper[]) {
  const pattern = `%"#overlay-${name}"%`;
  return or(...columns.map((column) => sql`${column}::text like ${pattern}`));
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

type RulesStore = Pick<
  SiteSettingsStore,
  "current" | "saveOverlayRules" | "saveOverlayOrder"
>;

export function createOverlays(
  db: Database,
  {
    pages: pageService,
    forms,
    settings,
    experiments,
    destinations,
    discountCodes = usableDiscounts(db),
    siteFacts = {},
  }: {
    pages: Pick<Pages, "create" | "get" | "update">;
    forms: Pick<Forms, "create" | "get" | "remove">;
    /**
     * Where a starter's new form sends its answers (PRD 95): what makes its
     * thank-you true, like the newsletter's confirmation email.
     */
    destinations?: Pick<Destinations, "create">;
    /** The site-wide rules and priority (PRD 88, part B). */
    settings?: RulesStore;
    /** Test it (PRD 88, part C): a split test of an overlay's content. */
    experiments?: Pick<Experiments, "create" | "remove">;
    /** The store's codes that work now, for Discount code blocks (PRD 95, part C). */
    discountCodes?: DiscountLookup;
    /**
     * The changelog's newest date and the Social proof counts (PRD 95,
     * part B): an overlay with nothing to say isn't opened by a link either.
     */
    siteFacts?: SiteFacts;
  },
) {
  /** An overlay's row, refused when it isn't one. */
  const overlayRow = async (id: string) => {
    const [row] = await db
      .select()
      .from(pages)
      .where(and(eq(pages.id, id), overlayPages));
    if (!row) throw notFound();
    return row;
  };
  /** Its list entry, with its schedule, goal and last 7 days. */
  const summaryOf = async (row: Row): Promise<OverlaySummary> => {
    const [schedule, weeks, goals] = await Promise.all([
      db
        .select({ runAt: schema.pageSchedules.runAt })
        .from(schema.pageSchedules)
        .where(
          and(
            eq(schema.pageSchedules.pageId, row.id),
            eq(schema.pageSchedules.action, "publish"),
          ),
        ),
      weeksOf(db),
      goalsOf(db, [row]),
    ]);
    return summary(row, {
      scheduledAt: schedule[0]?.runAt.toISOString() ?? null,
      goal: goals.get(row.id) ?? "announce",
      week: weeks(row),
    });
  };
  /**
   * Sets the paused state on the draft and the live copy together, in one
   * transaction (PRD 88, part C). Neither counts as an edit: the draft's
   * time stays, so nothing new waits to publish and an open editor goes
   * on saving.
   */
  const setPause = async (
    id: string,
    pause: { paused: boolean; pausedLinks: OverlayPausedLinks },
  ) => {
    const row = await db.transaction(async (tx) => {
      const [found] = await tx
        .select()
        .from(pages)
        .where(and(eq(pages.id, id), overlayPages))
        .for("update");
      if (!found) throw notFound();
      if (!overlaySettingsOf(found.content))
        throw new HTTPException(400, {
          message:
            "This overlay has no settings. Open it in the editor to fix it.",
        });
      if (pause.paused && !found.published)
        throw new HTTPException(409, {
          message:
            "Only a live overlay can pause. Publish it, or leave it as a draft.",
        });
      const [saved] = await tx
        .update(pages)
        .set({
          content: overlayWithPause(found.content, pause),
          published: found.published && {
            ...found.published,
            content: overlayWithPause(found.published.content, pause),
          },
        })
        .where(eq(pages.id, id))
        .returning();
      return saved;
    });
    if (!row) throw notFound();
    forget();
    return summaryOf(row);
  };
  const order = async () =>
    settings ? (await settings.current()).overlayRules.order : [];
  /**
   * The published overlays, in the page's language when it's translated
   * (PRD 88, part C), and the saved order. Not those with stale news or no
   * count to show (PRD 95, part B), nor a code that doesn't work (part C),
   * as the pages leave them out.
   */
  const readLive = async (language?: string) => {
    const [rows, saved] = await Promise.all([publishedOverlays(db), order()]);
    const translated = siteLanguage(language ?? "")
      ? await overlaysInLanguage(db, rows, language)
      : rows;
    const shown = await withoutStaleFacts(translated, siteFacts, new Date());
    return [await withDiscountCodes(shown, discountCodes), saved] as const;
  };
  /**
   * readLive, read at most once every `liveTtl` per language: each doc or
   * answer a crawler fetches asks for its in-place overlays (PRD 106), and
   * each would reload every overlay. Forgotten with the site's rendered
   * pages after a change (forget), and by this service's own writes.
   */
  const cache = new Map<
    string,
    { at: number; read: ReturnType<typeof readLive> }
  >();
  const live = (language?: string) => {
    const key = siteLanguage(language ?? "") ? (language ?? "") : "";
    const now = Date.now();
    const found = cache.get(key);
    if (found && now - found.at <= liveTtl) return found.read;
    const entry = { at: now, read: readLive(language) };
    cache.set(key, entry);
    entry.read.catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
    });
    return entry.read;
  };
  const forget = () => cache.clear();
  /**
   * The pages, parts and other overlays whose draft or live copy link to
   * it, by title. Inside a rename they're locked until it's done (with the
   * overlay itself, all by id: see `rename`), so a save at the same moment
   * waits for it and then meets its new updatedAt.
   */
  const linking = async (id: string, name: string, tx?: Tx) => {
    const links = linksTo(name, pages.content, pages.published);
    const locked = tx
      ? (
          await tx
            .select({ id: pages.id })
            .from(pages)
            .where(or(eq(pages.id, id), links))
            .orderBy(asc(pages.id))
            .for("update")
        ).map((row) => row.id)
      : null;
    if (locked?.length === 0) return [];
    const rows = await (tx ?? db)
      .select({
        id: pages.id,
        slug: pages.slug,
        title: pages.title,
        content: pages.content,
        published: pages.published,
      })
      .from(pages)
      .where(
        and(
          ne(pages.id, id),
          links,
          locked ? inArray(pages.id, locked) : undefined,
        ),
      )
      .orderBy(asc(pages.title));
    return rows.filter((page) =>
      overlayNamesIn([page.content, page.published?.content]).has(name),
    );
  };
  /**
   * What visitors see with no publish step that links to it: page tests'
   * variants (whatever the test's status, so an applied winner can't bring
   * the old name back) and the content audiences are shown (PRD 49).
   * Locked inside a rename, by id, then read in the order they're listed.
   */
  const linkingElsewhere = async (id: string, name: string, tx?: Tx) => {
    const { experiments, experimentVariants: variants, pageRules } = schema;
    const variantLinks = and(
      ne(experiments.pageId, id),
      linksTo(name, variants.content, variants.base),
    );
    const ruleLinks = and(
      ne(pageRules.pageId, id),
      linksTo(name, pageRules.content),
    );
    const lockedVariants = tx
      ? (
          await tx
            .select({ id: variants.id })
            .from(variants)
            .innerJoin(experiments, eq(experiments.id, variants.experimentId))
            .where(variantLinks)
            .orderBy(asc(variants.id))
            .for("update", { of: variants })
        ).map((row) => row.id)
      : null;
    const lockedRules = tx
      ? (
          await tx
            .select({ id: pageRules.id })
            .from(pageRules)
            .where(ruleLinks)
            .orderBy(asc(pageRules.id))
            .for("update")
        ).map((row) => row.id)
      : null;
    const variantQuery = (tx ?? db)
      .select({
        id: variants.id,
        experimentId: experiments.id,
        experiment: experiments.name,
        page: pages.title,
        content: variants.content,
        base: variants.base,
      })
      .from(variants)
      .innerJoin(experiments, eq(experiments.id, variants.experimentId))
      .innerJoin(pages, eq(pages.id, experiments.pageId))
      .where(
        and(
          variantLinks,
          lockedVariants ? inArray(variants.id, lockedVariants) : undefined,
        ),
      )
      .orderBy(asc(pages.title), asc(experiments.name), asc(variants.position));
    const ruleQuery = (tx ?? db)
      .select({
        id: pageRules.id,
        pageId: pageRules.pageId,
        page: pages.title,
        segment: pageRules.segment,
        value: pageRules.value,
        label: pageRules.label,
        content: pageRules.content,
      })
      .from(pageRules)
      .innerJoin(pages, eq(pages.id, pageRules.pageId))
      .where(
        and(
          ruleLinks,
          lockedRules ? inArray(pageRules.id, lockedRules) : undefined,
        ),
      )
      .orderBy(asc(pages.title), asc(pageRules.segment), asc(pageRules.value));
    const [variantRows, ruleRows] = tx
      ? [
          lockedVariants?.length ? await variantQuery : [],
          lockedRules?.length ? await ruleQuery : [],
        ]
      : await Promise.all([variantQuery, ruleQuery]);
    const links = (...trees: unknown[]) => overlayNamesIn(trees).has(name);
    return {
      variants: variantRows.filter((row) => links(row.content, row.base)),
      rules: ruleRows.filter((row) => links(row.content)),
    };
  };
  /** Each test once, then each audience, as the rename dialog lists them. */
  const elsewhereEntries = ({
    variants,
    rules,
  }: Awaited<
    ReturnType<typeof linkingElsewhere>
  >): OverlayLinkedElsewhere[] => [
    ...[
      ...new Map(
        variants.map((row) => [
          row.experimentId,
          {
            id: row.experimentId,
            kind: "test" as const,
            title: `${row.experiment} on ${row.page}`,
          },
        ]),
      ).values(),
    ],
    ...rules.map((row) => ({
      id: row.pageId,
      kind: "audience" as const,
      title: `${row.page}: ${row.label} for ${segmentValueLabel(
        row.segment as ExperimentSegment,
        row.value,
      )}`,
    })),
  ];
  const rulesOf = async (
    saved: Awaited<ReturnType<RulesStore["current"]>>,
  ): Promise<OverlayRules> => {
    const ids = (
      await db
        .select({ id: pages.id })
        .from(pages)
        .where(overlayPages)
        .orderBy(asc(pages.createdAt), pages.id)
    ).map((row) => row.id);
    // The order as it stands: ids still there, then the rest, oldest first.
    const known = new Set(ids);
    const listed = saved.overlayRules.order.filter((id) => known.has(id));
    return {
      quiet: saved.overlayRules.quiet,
      minutes: saved.overlayRules.minutes,
      timeZone: saved.timeZone,
      order: [...listed, ...ids.filter((id) => !listed.includes(id))],
      updatedAt: saved.updatedAt?.toISOString() ?? null,
    };
  };
  return {
    /** Forgets the published overlays read for visitors (live). */
    forget,
    /**
     * Every overlay in priority order (PRD 88, part B): Admin → Overlays'
     * order first, then the rest, oldest first.
     */
    async list(): Promise<OverlaySummary[]> {
      const [rows, saved, schedules, weeks] = await Promise.all([
        db
          .select()
          .from(pages)
          .where(overlayPages)
          .orderBy(asc(pages.createdAt), pages.id),
        order(),
        // Scheduled to publish (PRD 81, part B), for the Scheduled status.
        db
          .select({
            pageId: schema.pageSchedules.pageId,
            runAt: schema.pageSchedules.runAt,
          })
          .from(schema.pageSchedules)
          .where(eq(schema.pageSchedules.action, "publish")),
        weeksOf(db),
      ]);
      const goals = await goalsOf(db, rows);
      const scheduled = new Map(
        schedules.map((item) => [item.pageId, item.runAt.toISOString()]),
      );
      return overlayPriorityOrder(rows, saved).map((row) =>
        summary(row, {
          scheduledAt: scheduled.get(row.id) ?? null,
          goal: goals.get(row.id) ?? "announce",
          week: weeks(row),
        }),
      );
    },

    /** One overlay's list entry. */
    async summary(id: string): Promise<OverlaySummary> {
      return summaryOf(await overlayRow(id));
    },

    /**
     * Pauses a live overlay (PRD 88, part C): what opens it by itself and
     * its teaser stop on the live site at once, without a publish. Links
     * to it still open it, unless `links` is "off".
     */
    pause: (id: string, links: OverlayPausedLinks = "open") =>
      setPause(id, { paused: true, pausedLinks: links }),
    /** Resumes it: its triggers run again as published. */
    resume: (id: string) =>
      setPause(id, { paused: false, pausedLinks: "open" }),

    /**
     * A copy of an overlay as a new draft (PRD 88, part C), under a name
     * and link of its own, with its draft's layers and settings, not
     * paused. A section under test keeps its original; its form is shared.
     */
    async duplicate(actorId: string, id: string): Promise<OverlaySummary> {
      const source = await overlayRow(id);
      const taken = await db
        .select({ slug: pages.slug, title: pages.title })
        .from(pages)
        .where(overlayPages);
      const title = overlayTitleFor(
        copyName(source.title, pageLimits.title),
        taken.map((row) => row.title),
      );
      const content = overlayWithPause(
        withoutSplitTests(source.content as PageContent),
        { paused: false, pausedLinks: "open" },
      );
      const page = await pageService.create(
        actorId,
        {
          title,
          slug: overlaySlugFor(title, new Set(taken.map((row) => row.slug))),
        },
        { description: source.description, content },
      );
      return this.summary(page.id);
    },

    /**
     * The pages, parts and other overlays whose draft or live copy links
     * to it, for Change the link name (PRD 88, part C).
     */
    async linkers(id: string): Promise<OverlayLinkers> {
      const row = await overlayRow(id);
      const name = overlayName(row.slug);
      const [found, elsewhere] = await Promise.all([
        linking(id, name),
        linkingElsewhere(id, name),
      ]);
      return {
        elsewhere: elsewhereEntries(elsewhere),
        pages: found.map((page) => ({
          id: page.id,
          title: page.title,
          path: pageHasAddress(page.slug) ? pagePath(page.slug) : null,
          draft: overlayNamesIn([page.content]).has(name),
          live: overlayNamesIn([page.published?.content]).has(name),
        })),
      };
    },

    /**
     * A new link name (PRD 88, part C): the overlay answers to
     * `#overlay-<name>` from now on, and every draft that linked to the
     * old one (pages, parts, other overlays, their translations) links to
     * the new one, as an edit by `actorId`: each shows unpublished changes,
     * and an editor opened before it is refused rather than saving the old
     * name back. Says which of those are live, so their visitors' links
     * keep the old name until they're published. Page tests' variants and
     * audiences' content have no publish step, so they follow at once, and
     * so does a component's published copy (its draft as an edit).
     */
    async rename(
      actorId: string,
      id: string,
      to: string,
    ): Promise<OverlayRenameResult> {
      const row = await overlayRow(id);
      const from = overlayName(row.slug);
      if (to === from)
        throw new HTTPException(400, {
          message: "That's its link name already",
        });
      const slug = `overlays/${to}`;
      const result = await db
        .transaction(async (tx) => {
          // Rows are locked in the one order a component delete takes them
          // in too, so the two never wait on each other in a circle: pages
          // by id (this overlay's and every one linking to it), then
          // translations, then components (site_components by id), then
          // split tests' variants and audiences by id.
          const linked = await linking(id, from, tx);
          const [clash] = await tx
            .select({ id: pages.id })
            .from(pages)
            .where(eq(pages.slug, slug));
          if (clash)
            throw new HTTPException(409, {
              message: "Another overlay has that link name. Choose another.",
            });
          await tx.update(pages).set({ slug }).where(eq(pages.id, id));
          const at = new Date();
          const edited = { updatedBy: actorId, updatedAt: at };
          const rewritten: { id: string; title: string }[] = [];
          const publish: { id: string; title: string }[] = [];
          for (const page of linked) {
            const draft = overlayRelinked(page.content, from, to);
            if (draft.changed) {
              await tx
                .update(pages)
                .set({ content: draft.content, ...edited })
                .where(eq(pages.id, page.id));
              rewritten.push({ id: page.id, title: page.title });
            }
            if (overlayNamesIn([page.published?.content]).has(from))
              publish.push({ id: page.id, title: page.title });
          }
          // Translations' drafts too (PRD 54).
          const copies = await tx
            .select({
              pageId: schema.pageTranslations.pageId,
              language: schema.pageTranslations.language,
              content: schema.pageTranslations.content,
              published: schema.pageTranslations.published,
              title: pages.title,
            })
            .from(schema.pageTranslations)
            .innerJoin(pages, eq(pages.id, schema.pageTranslations.pageId))
            .where(
              linksTo(
                from,
                schema.pageTranslations.content,
                schema.pageTranslations.published,
              ),
            )
            .orderBy(
              asc(schema.pageTranslations.pageId),
              asc(schema.pageTranslations.language),
            )
            .for("update", { of: schema.pageTranslations });
          for (const copy of copies) {
            const label = `${copy.title} (${siteLanguage(copy.language)?.name ?? copy.language})`;
            const draft = overlayRelinked(copy.content, from, to);
            if (draft.changed) {
              await tx
                .update(schema.pageTranslations)
                .set({ content: draft.content, ...edited })
                .where(
                  and(
                    eq(schema.pageTranslations.pageId, copy.pageId),
                    eq(schema.pageTranslations.language, copy.language),
                  ),
                );
              rewritten.push({ id: copy.pageId, title: label });
            }
            if (overlayNamesIn([copy.published?.content]).has(from))
              publish.push({ id: copy.pageId, title: label });
          }
          // Components (PRD 78): every instance shows its main's links, so
          // the published copy follows at once, on every live page, and the
          // draft as an edit by `actorId`, so an editor opened before it is
          // refused rather than saving the old name back.
          const { siteComponents } = schema;
          const held = await tx
            .select({
              id: siteComponents.id,
              name: siteComponents.name,
              draft: siteComponents.draft,
              published: siteComponents.published,
              deletedAt: siteComponents.deletedAt,
            })
            .from(siteComponents)
            // A deleted one's kept copy follows too: an old page version
            // restored gets its layers.
            .where(
              linksTo(from, siteComponents.draft, siteComponents.published),
            )
            .orderBy(asc(siteComponents.id))
            .for("update");
          for (const component of held) {
            const draft = overlayRelinked(component.draft, from, to);
            const published = overlayRelinked(component.published, from, to);
            if (!draft.changed && !published.changed) continue;
            await tx
              .update(siteComponents)
              .set({
                published: published.content,
                ...(draft.changed ? { draft: draft.content, ...edited } : {}),
              })
              .where(eq(siteComponents.id, component.id));
            if (!component.deletedAt)
              rewritten.push({
                id: component.id,
                title: `${component.name} (component)`,
              });
          }
          // Tests' variants and audiences' content: visitors see them with
          // no publish step, so they follow now rather than keep a link
          // that no longer opens anything.
          const elsewhere = await linkingElsewhere(id, from, tx);
          for (const variant of elsewhere.variants)
            await tx
              .update(schema.experimentVariants)
              .set({
                content: overlayRelinked(variant.content, from, to).content,
                base: overlayRelinked(variant.base, from, to).content,
                updatedAt: at,
              })
              .where(eq(schema.experimentVariants.id, variant.id));
          for (const rule of elsewhere.rules)
            await tx
              .update(schema.pageRules)
              .set({ content: overlayRelinked(rule.content, from, to).content })
              .where(eq(schema.pageRules.id, rule.id));
          return {
            rewritten,
            publish,
            relinked: elsewhereEntries(elsewhere),
          };
        })
        .catch((error: unknown) => {
          // Taken by another rename at the same moment.
          if ((error as { code?: string }).code === "23505")
            throw new HTTPException(409, {
              message: "Another overlay has that link name. Choose another.",
            });
          throw error;
        });
      forget();
      return { overlay: await this.summary(id), ...result };
    },

    /**
     * Its results over the last `days` (PRD 88, part C), counted as Admin
     * → Analytics counts, with the forms in its draft for its answers.
     */
    async results(id: string, days: AnalyticsWindow): Promise<OverlayResults> {
      const row = await overlayRow(id);
      const ids = formIdsIn(row.content);
      const [counts, forms] = await Promise.all([
        overlayCounts(db, row.id, days),
        ids.length
          ? db
              .select({ id: schema.forms.id, name: schema.forms.name })
              .from(schema.forms)
              .where(inArray(schema.forms.id, ids))
          : [],
      ]);
      return {
        id: row.id,
        title: row.title,
        name: overlayName(row.slug),
        ...counts,
        forms: ids.flatMap(
          (formId) => forms.find((form) => form.id === formId) ?? [],
        ),
      };
    },

    /**
     * Test it (PRD 88, part C): its content becomes a draft split test of
     * two arms, the original and a copy to change, with the goal "Acted on
     * this overlay". Nothing runs until it's published and started.
     */
    async test(actorId: string, id: string): Promise<OverlayTestResult> {
      if (!experiments)
        throw new HTTPException(503, { message: "Experiments are off" });
      const row = await overlayRow(id);
      const tree = row.content as SerializedTree;
      const refuse = (error: unknown): never => {
        throw new HTTPException(409, {
          message:
            error instanceof Error
              ? `It can't be tested: ${error.message.charAt(0).toLowerCase()}${error.message.slice(1)}.`
              : "It can't be tested",
        });
      };
      // Checked before the test is made, so a refusal leaves nothing.
      try {
        wrapChildrenInSplitTest(tree, "ROOT", {
          id: "check",
          arms: [
            { key: "a", name: "Control" },
            { key: "b", name: "Variant B" },
          ],
        });
      } catch (error) {
        refuse(error);
      }
      // A paywall (PRD 94) is tested on the subscriptions it starts.
      const paywall = overlaySettingsOf(tree)?.kind === "paywall";
      const suffix = paywall ? " paywall test" : " overlay test";
      const experiment = await experiments.create(actorId, {
        name: `${row.title.slice(0, experimentLimits.name - suffix.length)}${suffix}`,
        hypothesis: paywall
          ? "A new version of this paywall gets more of the visitors who see it to subscribe."
          : "A new version of this overlay gets more of the visitors who see it to act on it.",
        kind: "block",
        pageId: row.id,
        goal: paywall
          ? { type: "subscribe" }
          : {
              type: "events",
              match: "any",
              events: [
                {
                  name: "overlay_converted",
                  filter: { op: "equals", value: row.id },
                },
              ],
            },
        allocation: "split",
        reward: "conversions",
        context: null,
        arms: ["Variant B"],
      });
      try {
        const { tree: wrapped } = wrapChildrenInSplitTest(tree, "ROOT", {
          id: experiment.id,
          arms: experiment.variants.map(({ key, name }) => ({ key, name })),
        });
        // A link the site refuses is the overlay's to fix: a 400 that says
        // which, as a save would.
        refuseUnsafeLinks(wrapped);
        await refuseUnsafeInstanceLinks(db, wrapped);
        const checked = pageContentInputSchema.safeParse(wrapped);
        if (!checked.success)
          throw new HTTPException(409, {
            message:
              checked.error.issues[0]?.message ??
              "The test doesn't fit in the overlay",
          });
        await pageService.update(actorId, row.id, { content: checked.data });
      } catch (error) {
        // No test without its split test in the overlay.
        await experiments.remove(experiment.id).catch(() => undefined);
        throw error;
      }
      return { experiment: { id: experiment.id, name: experiment.name } };
    },

    /** The site-wide rules: quiet time, the time zone and the priority order. */
    async rules(): Promise<OverlayRules> {
      if (!settings)
        throw new HTTPException(503, { message: "Site settings are off" });
      return rulesOf(await settings.current());
    },
    async saveRules(
      actorId: string,
      input: OverlaySiteRulesInput,
    ): Promise<OverlayRules> {
      if (!settings)
        throw new HTTPException(503, { message: "Site settings are off" });
      const saved = await settings.saveOverlayRules(actorId, input);
      forget();
      return rulesOf(saved);
    },
    /** A new priority order; ids that aren't overlays are refused. */
    async saveOrder(actorId: string, ids: string[]): Promise<OverlayRules> {
      if (!settings)
        throw new HTTPException(503, { message: "Site settings are off" });
      const known = new Set(
        (await db.select({ id: pages.id }).from(pages).where(overlayPages)).map(
          (row) => row.id,
        ),
      );
      const unknown = ids.find((id) => !known.has(id));
      if (unknown)
        throw new HTTPException(400, {
          message:
            "That list has an overlay that doesn't exist any more. Reload and try again.",
        });
      const saved = await settings.saveOverlayOrder(actorId, ids);
      forget();
      return rulesOf(saved);
    },

    /**
     * A published overlay by name, for a link to it on a page that doesn't
     * carry it; null for none (or only a draft).
     */
    async published(
      name: string,
      language?: string,
    ): Promise<SiteOverlay | null> {
      const [rows, saved] = await live(language);
      return overlayByName(rows, name, saved);
    },

    /**
     * The in-place overlays (PRD 95) for an address the site's pages don't
     * answer, like a doc or an answer (PRD 106): what its pages put there,
     * highest priority first, in its language.
     */
    async inPlaceAt(path: string, language?: string): Promise<SiteOverlay[]> {
      const [rows, saved] = await live(language);
      // Only those that name it: a doc or an answer isn't one of the
      // site's pages, so an overlay set for every page isn't drawn there.
      return inPlaceOverlays(rows, slugFromPath(path), saved, { named: true });
    },

    /**
     * The visitor flags only the server knows, for overlay rules: signed
     * in, and their active organisation's plan and trial. Never who they are.
     */
    async account(
      session: {
        session: { activeOrganizationId?: string | null };
      } | null,
    ): Promise<Pick<SiteVisitor, "signedIn" | "plan" | "trial">> {
      if (!session) return { signedIn: false, plan: null, trial: false };
      const organizationId = session.session.activeOrganizationId;
      if (!organizationId) return { signedIn: true, plan: null, trial: false };
      const { current, plan } = await organizationSubscriptions(
        db,
        organizationId,
      );
      return {
        signedIn: true,
        plan,
        trial: current?.status === "trialing",
      };
    },

    /**
     * The store's visitor flags (PRD 95, part C): whether they've ordered,
     * and the order total that ships free where they are. Never what.
     */
    async shopper(
      user: { id: string; email: string; emailVerified: boolean } | null,
      country: string | null,
    ): Promise<Pick<SiteVisitor, "ordered" | "freeDelivery">> {
      const [ordered, freeDelivery] = await Promise.all([
        hasOrdered(db, user),
        freeDeliveryTo(db, country),
      ]);
      return { ordered, freeDelivery };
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
        byAgent,
      }: {
        /** Hears of the draft form made for it, once the overlay is made. */
        madeForm?: (form: { id: string; name: string }) => void;
        /** An agent's draft (PRD 59), marked until a person edits or publishes it. */
        byAgent?: boolean;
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
      const starterSettings = overlayStarterSettings(starter);
      // A starter's pages ("Pricing nudge" on /pricing, a content upgrade
      // on /blog/* and /guides/*) that this site doesn't have are left
      // out; with none left it shows on every page instead.
      const slugs = await pageSlugs(db);
      const present = (targets: string[]) => {
        const missing = new Set(missingTargets(targets, slugs));
        return targets.filter((target) => !missing.has(target));
      };
      const { pages: starterPages } = starterSettings;
      const include = present(starterPages.include);
      starterSettings.pages =
        starterPages.show === "only" && include.length === 0
          ? { show: "all", include: [], exclude: [] }
          : {
              ...starterPages,
              include,
              exclude: present(starterPages.exclude),
            };
      starterSettings.audience = {
        ...starterSettings.audience,
        conditions: starterSettings.audience.conditions.filter(
          (item) =>
            item.type !== "page" ||
            item.op !== "is" ||
            item.not ||
            !missingTargets(item.values, slugs).length,
        ),
      };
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
          // Asked once, in an overlay: its Thank you offers no Send another,
          // which would count a second NPS score from the same visitor.
          {
            success: defaultFormScreen("success", definition.settings, {
              again: false,
            }),
          },
        );
        form = { id: made.id, name: made.name, made: true };
        const steps = overlayStarterDestinations(starter);
        if (steps.length && destinations)
          try {
            for (const config of steps)
              await destinations.create(made.id, { config }, actorId);
          } catch (error) {
            await forms.remove(made.id).catch(() => undefined);
            throw error;
          }
      }
      // A Countdown in it is on the site's clock.
      const zone = settings
        ? await settings
            .current()
            .then((saved) => saved.timeZone)
            .catch(() => "UTC")
        : "UTC";
      const content = overlayStarterContent(starter, {
        title: name,
        formId: form?.id,
        settings: starterSettings,
        zone,
      });
      const page = await pageService
        .create(
          actorId,
          {
            title: name,
            slug: overlaySlugFor(name, new Set(taken.map((row) => row.slug))),
          },
          { content, byAgent },
        )
        .catch(async (error: unknown) => {
          // No overlay, so no new form left behind without one.
          if (form?.made) await forms.remove(form.id).catch(() => undefined);
          throw error;
        });
      if (form?.made) madeForm?.({ id: form.id, name: form.name });
      return this.summary(page.id);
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
        priority: 0,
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
      const [unchosen, found] = await Promise.all([
        unchosenDownloads(db, ids),
        ids.length
          ? db
              .select({
                id: schema.forms.id,
                name: schema.forms.name,
                status: schema.forms.status,
              })
              .from(schema.forms)
              .where(inArray(schema.forms.id, ids))
          : [],
      ]);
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
                ...(unchosen.has(form.id) ? { unchosenDownload: true } : {}),
              }
            : { id: formId, name: "", status: "missing" as const };
        }),
      };
    },
  };
}
export type Overlays = ReturnType<typeof createOverlays>;
