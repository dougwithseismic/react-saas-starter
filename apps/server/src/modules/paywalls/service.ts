/*
 * Members-only content (PRD 94), for the admin, agents and the site: who
 * gets into a page, the paywalls and the pages they lock, what a paywall
 * earned, and a checkout started from one. Locking itself happens where
 * content is answered (pages.site, a test's variant, an audience's content,
 * a preview) through `seal`.
 */
import {
  type AccessRule,
  type AnalyticsWindow,
  type AnswerAccess,
  accessRuleKind,
  accessRuleKindLabels,
  answerLock,
  asksForEmail,
  everyoneViewer,
  isOverlaySlug,
  isUnlockRule,
  type LockCheck,
  type LockedPageList,
  lockContent,
  lockedBlockCount,
  lockedBlockName,
  lockLifted,
  type MeterSettings,
  overlaySettingsOf,
  type PageAccessCheck,
  type PageAccessSetting,
  type PageContent,
  type PageLock,
  type PageSale,
  type PageUnlockData,
  type PageUnlockState,
  type PaywallCheckoutInput,
  type PaywallOverview,
  type PaywallPayer,
  pageHasAddress,
  pageSlugSchema,
  passes,
  paywallMetadataKeys,
  paywallPayerCodes,
  paywallResumeParam,
  paywallReturnParam,
  readAccessRule,
  readAnswerAccess,
  readPageAccess,
  ruleSentence,
  type SitePaywall,
  withMeterNote,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  isNotNull,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv, Session } from "../../lib/context.js";
import { payingWorkspace } from "../billing/queries.js";
import type { Billing } from "../billing/service.js";
import { overlayPages } from "../overlays/site.js";
import type { Pages } from "../pages/service.js";
import {
  pageProductOf,
  sellPage,
  soldCount,
  stopSellingPage,
} from "../store/page-sales.js";
import type { Viewers } from "./access.js";
import { courseIdAt } from "./attribution.js";
import { assertRuleProducts } from "./product-locks.js";
import type { Readers } from "./readers.js";
import { paywallCounts, paywallEarnings, paywallWeeks } from "./results.js";
import {
  anyLocks,
  asksEmail,
  defaultPaywallId,
  lockOf,
  meterOpen,
  paywallsFor,
  paywallsIn,
  sealTrees,
} from "./site.js";

const { pages, pageFolderAccess } = schema;

/**
 * A page's address without a paywall's return or resume params, or null
 * when what's left isn't a page of the site: `/.//evil.com` reads as
 * `//evil.com` once the dot goes.
 */
export function withoutPaywallParams(path: string) {
  const url = new URL(path, "http://site.invalid");
  url.searchParams.delete(paywallReturnParam);
  url.searchParams.delete(paywallResumeParam);
  const clean = `${url.pathname}${url.search}`;
  return url.origin === "http://site.invalid" && /^\/(?!\/)/.test(clean)
    ? clean
    : null;
}

type EarnedRow = {
  id: string;
  title: string;
  deleted: boolean;
  shows: number;
  clicks: number;
  conversions: number;
  mrr: { currency: string; amount: number }[];
  sales: { currency: string; amount: number }[];
  joined: number;
};

/**
 * Paywalls since deleted, as one row: nothing is left to tell them apart
 * by, so two rows of "A deleted paywall" would only puzzle. Merges only:
 * `byEarnings` orders the rows after.
 */
export function oneDeletedRow(rows: EarnedRow[]): EarnedRow[] {
  const gone = rows.filter((row) => row.deleted);
  if (gone.length < 2) return rows;
  const sum = (key: "mrr" | "sales") => {
    const by = new Map<string, number>();
    for (const row of gone)
      for (const each of row[key])
        by.set(each.currency, (by.get(each.currency) ?? 0) + each.amount);
    return [...by]
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => b.amount - a.amount);
  };
  const total = (key: "shows" | "clicks" | "conversions" | "joined") =>
    gone.reduce((sum, row) => sum + row[key], 0);
  return [
    ...rows.filter((row) => !row.deleted),
    {
      id: "deleted",
      title: "Paywalls since deleted",
      deleted: true,
      shows: total("shows"),
      clicks: total("clicks"),
      conversions: total("conversions"),
      mrr: sum("mrr"),
      sales: sum("sales"),
      joined: total("joined"),
    },
  ];
}

/**
 * The earnings table's order, whatever was merged: most conversions, then
 * shows, then addresses given (a paywall with no events of its own).
 */
export const byEarnings = (a: EarnedRow, b: EarnedRow) =>
  b.conversions - a.conversions || b.shows - a.shows || b.joined - a.joined;

const notFound = (message = "There's no page with that id") =>
  new HTTPException(404, { message });

export function createPaywalls(
  db: Database,
  {
    pages: pageService,
    viewers,
    billing,
    readers,
    storeCurrency = async () => "usd",
    now = () => new Date(),
  }: {
    pages: Pick<Pages, "folderAccess" | "lockOf" | "address" | "closedLocks">;
    viewers: Viewers;
    billing?: Pick<Billing, "startCheckout">;
    // Free reads and "Free with your email" (part B).
    readers?: Pick<Readers, "meter" | "settings" | "setSettings" | "stats">;
    /** The store's currency, which "Unlock this page" is priced in (part C). */
    storeCurrency?: () => Promise<string>;
    now?: () => Date;
  },
) {
  /**
   * A page that can carry a lock, its row held for the change: the header,
   * footer, overlays and system pages can't.
   */
  async function lockablePage(tx: Transaction, pageId: string) {
    const [row] = await tx
      .select({
        id: pages.id,
        slug: pages.slug,
        title: pages.title,
        description: pages.description,
        access: pages.access,
      })
      .from(pages)
      .where(eq(pages.id, pageId))
      .for("update");
    if (!row) throw notFound();
    if (!pageHasAddress(row.slug))
      throw new HTTPException(400, {
        message:
          "The header, footer, overlays and system pages can't be locked. Lock the pages they're on instead.",
      });
    return row;
  }

  /**
   * Content as this visitor may see it: the page's own lock (or its
   * folder's) and every Locked block in it. Used for answers that carry a
   * page's content outside the page's own: a test's variant, an audience's
   * content, a preview. `preview` shows the locked state unless an admin
   * picks a Viewing as.
   */
  async function seal(
    c: Context<AppEnv>,
    where: { id: string } | { slug: string },
    content: PageContent,
    { preview = false }: { preview?: boolean } = {},
  ) {
    const lock: PageLock | null = await pageService.lockOf(where);
    if (!anyLocks(lock, [content]))
      return { content, paywalls: [] as SitePaywall[] };
    const viewer = await viewers.of(c, {
      preview,
      email: asksForEmail(lock, [content]),
      // Only a course's lessons unlock at a level; page rules don't.
      level: !!lock?.course,
    });
    // A page this visitor opened with a free read this month (part B)
    // shows them its variant as it showed them the page: open, with the
    // note. Only looking: the page's own answer used the read.
    const { opened } = preview
      ? { opened: false }
      : await meterOpen(
          lock,
          viewer,
          readers &&
            (async () =>
              readers.meter(c, await pageIdOf(where), { use: false })),
        );
    const { contents, sealed } = sealTrees(
      viewer,
      opened ? null : lock,
      [content],
      now(),
    );
    // The paywalls its sealed locks show, each pointed at its own as the
    // page's are, so the browser finds them by id.
    const paywalls = sealed.length
      ? await paywallsFor(db, sealed, await publishedRows())
      : [];
    const shown = contents[0] as PageContent;
    return {
      content: opened && lock ? withMeterNote(shown, lock) : shown,
      paywalls,
    };
  }

  /** A page's id, for its free reads. */
  async function pageIdOf(where: { id: string } | { slug: string }) {
    if ("id" in where) return where.id;
    const [row] = await db
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.slug, where.slug));
    return row?.id ?? where.slug;
  }

  /**
   * The paywall a lock outside a page shows (an answer's, part B, and a
   * coded page's): its own when published, else the default, else the
   * first published one. An email lock without its own shows the plain
   * email message (null).
   */
  async function paywallFor(id: string | null, rule?: AccessRule) {
    const all = await publishedPaywalls();
    const byId = new Map(all.map((paywall) => [paywall.id, paywall]));
    const own = id ? byId.get(id) : undefined;
    if (own || asksEmail(rule)) return own ?? null;
    return byId.get((await defaultPaywallId(db)) ?? "") ?? all[0] ?? null;
  }

  /** The published overlays, oldest first, for the paywalls among them. */
  function publishedRows() {
    return db
      .select({ id: pages.id, slug: pages.slug, published: pages.published })
      .from(pages)
      .where(and(overlayPages, isNotNull(pages.publishedAt)))
      .orderBy(asc(pages.createdAt), asc(pages.slug));
  }

  /** The published paywalls, oldest first. */
  async function publishedPaywalls() {
    return paywallsIn(await publishedRows());
  }

  /**
   * A "Bought a product" rule (part C) names products the store has: one
   * deleted since would lock everyone out with nothing to buy.
   */
  const assertProducts = (rule: AccessRule | null | undefined) =>
    assertRuleProducts(db, rule);

  /**
   * Refuses a paywall id that isn't a paywall. A draft one is allowed: the
   * editor says visitors see another until it's published.
   */
  async function assertPaywall(id: string | null) {
    if (!id) return;
    const [row] = await db
      .select({ slug: pages.slug, content: pages.content })
      .from(pages)
      .where(eq(pages.id, id));
    if (
      !row ||
      !isOverlaySlug(row.slug) ||
      overlaySettingsOf(row.content)?.kind !== "paywall"
    )
      throw new HTTPException(400, {
        message:
          "That isn't a paywall. Choose one from Admin → Overlays, or leave it on the site's default.",
      });
  }

  /**
   * Whether anything at the address is still locked for this visitor: the
   * page in its language with its own lock, its folder's and its blocks,
   * and the header and footer, sealed as the page's render seals them.
   */
  async function accessCheck(
    c: Context<AppEnv>,
    path: string,
  ): Promise<PageAccessCheck> {
    const viewer = await viewers.of(c);
    const at = await pageService.address(path);
    const closed = at
      ? await pageService.closedLocks(at.slug, {
          language: at.language,
          viewer,
        })
      : [];
    return { open: closed.length === 0, signedIn: viewer.signedIn, closed };
  }

  /**
   * Whether the visitor passes a coded page's `<Locked>` rule, with the
   * paywall to show when they don't (its own when published, else the
   * default, else the first published one). Nothing is cut: a coded page
   * ships its locked parts in its bundle, so they're for upsells, not
   * secrets; the docs say so.
   */
  async function lockCheck(
    c: Context<AppEnv>,
    input: { rule: AccessRule; paywall: string | null },
  ): Promise<LockCheck> {
    const viewer = await viewers.of(c, {
      email: asksEmail(input.rule),
      level: false,
    });
    const open = passes(input.rule, viewer);
    if (open) return { open, signedIn: viewer.signedIn, paywall: null };
    return {
      open,
      signedIn: viewer.signedIn,
      paywall: await paywallFor(input.paywall, input.rule),
    };
  }

  /**
   * The workspace a paywall's checkout bills: one the person manages (owns
   * or administers) without an open subscription, their active one first.
   * Without one, why not: they manage none, or each already pays (with
   * that workspace's billing page, to change plans in).
   */
  async function payer(session: Session): Promise<PaywallPayer> {
    const active = (session.session as { activeOrganizationId?: string | null })
      .activeOrganizationId;
    return payingWorkspace(db, session.user.id, active);
  }

  return {
    seal,
    accessCheck,
    lockCheck,
    publishedPaywalls,
    paywallFor,
    payer,

    /** A page test's variant, sealed as its page is (PRD 94). */
    async sealVariant(
      c: Context<AppEnv>,
      experimentId: string,
      content: PageContent,
    ) {
      const [row] = await db
        .select({ pageId: schema.experiments.pageId })
        .from(schema.experiments)
        .where(eq(schema.experiments.id, experimentId));
      // A variant whose page is gone shows to nobody: seal it as everyone.
      if (!row?.pageId)
        return {
          content: lockContent(content, everyoneViewer, null).content,
          paywalls: [] as SitePaywall[],
        };
      return seal(c, { id: row.pageId }, content);
    },

    /**
     * A preview link's draft, sealed: the locked state, unless an admin
     * opening it picks a Viewing as; with the paywalls its locks show.
     */
    async sealPreview<
      T extends {
        page: { slug: string; content: PageContent };
        header: { content: PageContent } | null;
        footer: { content: PageContent } | null;
      },
    >(c: Context<AppEnv>, preview: T) {
      const lock = await pageService.lockOf({ slug: preview.page.slug });
      const trees = [
        preview.page.content,
        preview.header?.content,
        preview.footer?.content,
      ];
      if (!anyLocks(lock, trees)) return preview;
      const viewer = await viewers.of(c, { preview: true });
      const { contents, sealed } = sealTrees(viewer, lock, trees);
      const paywalls = await paywallsFor(db, sealed, await publishedRows());
      return {
        ...preview,
        page: { ...preview.page, content: contents[0] as PageContent },
        header: preview.header && {
          ...preview.header,
          content: contents[1] as PageContent,
        },
        footer: preview.footer && {
          ...preview.footer,
          content: contents[2] as PageContent,
        },
        paywalled: true,
        ...(paywalls.length ? { paywalls } : {}),
      };
    },

    /** Every paywall overlay (drafts too), for the admin and agents. */
    async paywalls() {
      const [rows, weeks, fallback] = await Promise.all([
        db
          .select()
          .from(pages)
          .where(overlayPages)
          .orderBy(asc(pages.createdAt), asc(pages.id)),
        paywallWeeks(db),
        defaultPaywallId(db),
      ]);
      const list = rows.flatMap((row) => {
        const settings = overlaySettingsOf(
          (row.published as { content?: unknown } | null)?.content ??
            row.content,
        );
        if (settings?.kind !== "paywall") return [];
        const display = settings.paywall.display;
        return [
          {
            id: row.id,
            title: row.title,
            status: row.publishedAt
              ? ("published" as const)
              : ("draft" as const),
            display:
              display === "page" ? ("page" as const) : ("inline" as const),
            namesPlan: JSON.stringify(
              (row.published as { content?: unknown } | null)?.content ??
                row.content,
            ).includes("{plan}"),
            week: weeks.get(row.id) ?? { shows: 0, clicks: 0, conversions: 0 },
            updatedAt: row.updatedAt.toISOString(),
          },
        ];
      });
      // The default, or the first published one when none is chosen. A
      // draft default is marked so; until it's published, visitors see the
      // first published one (the editor says so).
      const firstLive = list.find((item) => item.status === "published");
      const chosen = list.find((item) => item.id === fallback) ?? firstLive;
      return list.map((item) => ({
        ...item,
        isDefault: item.id === chosen?.id,
      }));
    },

    /** Every page a lock decides, and the folders that set access. */
    async locked(): Promise<LockedPageList> {
      const [rows, folders, fallback] = await Promise.all([
        db
          .select({
            id: pages.id,
            slug: pages.slug,
            title: pages.title,
            access: pages.access,
            content: pages.content,
            publishedAt: pages.publishedAt,
          })
          .from(pages)
          .orderBy(asc(pages.slug)),
        pageService.folderAccess.read({ fresh: true }),
        defaultPaywallId(db),
      ]);
      const list = rows
        .filter((row) => pageHasAddress(row.slug))
        .flatMap((row) => {
          const lock = lockOf(row, folders);
          const blocks = lockedBlockCount(row.content);
          if (!lock && blocks === 0) return [];
          const access: PageAccessSetting | null = lock
            ? {
                rule: lock.rule,
                paywall: lock.paywall,
                visible: lock.visible,
                ...(lock.meter ? { meter: true } : {}),
                ...(lock.opensAt ? { opensAt: lock.opensAt } : {}),
              }
            : null;
          return [
            {
              id: row.id,
              slug: row.slug,
              title: row.title,
              status: row.publishedAt
                ? ("published" as const)
                : ("draft" as const),
              access,
              from: lock ? lock.from.scope : null,
              folder:
                lock && lock.from.scope === "folder" ? lock.from.folder : null,
              blocks,
              rule: lock?.rule
                ? `${accessRuleKindLabels[accessRuleKind(lock.rule)]}: ${ruleSentence(lock.rule)}`
                : `${blocks} Locked block${blocks === 1 ? "" : "s"}`,
            },
          ];
        });
      return {
        pages: list,
        folders: [...folders.entries()].map(([folder, access]) => ({
          folder,
          access,
        })),
        defaultPaywall: fallback,
      };
    },

    /**
     * Sets who gets into a page, at once (not a draft change), or with null
     * makes it follow its folder again. Returns what it was, for the audit.
     */
    async setPageAccess(
      actorId: string,
      pageId: string,
      access: PageAccessSetting | null,
    ) {
      await Promise.all([
        assertPaywall(access?.paywall ?? null),
        assertProducts(access?.rule),
      ]);
      return db.transaction(async (tx) => {
        const before = await lockablePage(tx, pageId);
        await tx
          .update(pages)
          .set({ access, updatedBy: actorId })
          .where(eq(pages.id, pageId));
        // "Unlock this page" ends when the lock stops naming the page's
        // own product (part C): it's taken off sale.
        await stopSellingPage(
          tx,
          actorId,
          pageId,
          access?.rule && "products" in access.rule ? access.rule.products : [],
          now(),
        );
        return {
          slug: before.slug,
          before: readPageAccess(before.access),
          after: access,
        };
      });
    },

    /**
     * "Unlock this page" (part C): puts the page on sale at a price (its
     * own store product, made the first time) and locks it to buyers of
     * that product, with the paywall, what shows above it and early access
     * as any lock has them, in one go. Never free reads: a read opens the
     * whole page, so they'd give away what's sold, and a lock switched
     * here from one that had them drops them. Returns what it was, for the
     * audit.
     */
    async setPageUnlock(
      actorId: string,
      pageId: string,
      input: PageUnlockData,
    ) {
      const { price, meter: _freeReads, ...rest } = input;
      await assertPaywall(rest.paywall ?? null);
      return db.transaction(async (tx) => {
        const before = await lockablePage(tx, pageId);
        const productId = await sellPage(tx, actorId, before, price, now());
        const access: PageAccessSetting = {
          ...rest,
          rule: { products: [productId] },
        };
        await tx
          .update(pages)
          .set({ access, updatedBy: actorId })
          .where(eq(pages.id, pageId));
        return {
          slug: before.slug,
          before: readPageAccess(before.access),
          after: access,
          productId,
          price,
        };
      });
    },

    /** A page's own product and whether the page is sold now (part C). */
    async pageUnlock(pageId: string): Promise<PageUnlockState> {
      const [[page], own, currency] = await Promise.all([
        db
          .select({ access: pages.access })
          .from(pages)
          .where(eq(pages.id, pageId)),
        pageProductOf(db, pageId),
        storeCurrency(),
      ]);
      if (!page) throw notFound();
      if (!own) return { unlock: null, currency };
      const sold = await soldCount(db, own.id);
      return {
        unlock: {
          productId: own.id,
          price: own.price,
          status: own.status as PageSale["status"],
          selling:
            own.status === "active" &&
            isUnlockRule(readPageAccess(page.access)?.rule, own.id),
          sold,
        },
        currency,
      };
    },

    /**
     * Sets a folder's access, or removes it with null. A folder inside a
     * locked one can be set to Everyone (`rule: null`), which opens it.
     * Returns what it was, for the audit.
     */
    async setFolderAccess(
      actorId: string,
      folder: string,
      access: PageAccessSetting | null,
    ) {
      await Promise.all([
        assertPaywall(access?.paywall ?? null),
        assertProducts(access?.rule),
      ]);
      if (!pageSlugSchema.safeParse(folder).success)
        throw new HTTPException(400, { message: "Choose a folder" });
      const [previous] = await db
        .select({ access: pageFolderAccess.access })
        .from(pageFolderAccess)
        .where(eq(pageFolderAccess.folder, folder));
      // A folder exists while a page is in it.
      const [any] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(sql`starts_with(${pages.slug}, ${`${folder}/`})`)
        .limit(1);
      if (!any) throw notFound("There's no folder with that address");
      if (access === null)
        await db
          .delete(pageFolderAccess)
          .where(eq(pageFolderAccess.folder, folder));
      else
        await db
          .insert(pageFolderAccess)
          .values({ folder, access, updatedBy: actorId, updatedAt: now() })
          .onConflictDoUpdate({
            target: pageFolderAccess.folder,
            set: { access, updatedBy: actorId, updatedAt: now() },
          });
      pageService.folderAccess.forget();
      return {
        folder,
        before: previous ? readPageAccess(previous.access) : null,
        after: access,
      };
    },

    /**
     * Chooses the site's default paywall, or clears it with null. Returns
     * what it was, for the audit.
     */
    async setDefault(paywall: string | null) {
      await assertPaywall(paywall);
      const [row] = await db
        .select({
          id: schema.siteSettings.id,
          before: schema.siteSettings.defaultPaywall,
        })
        .from(schema.siteSettings)
        .limit(1);
      if (row)
        await db
          .update(schema.siteSettings)
          .set({ defaultPaywall: paywall ?? "" })
          .where(eq(schema.siteSettings.id, row.id));
      else
        await db
          .insert(schema.siteSettings)
          .values({ id: "site", defaultPaywall: paywall ?? "" });
      return { paywall, before: row?.before || null };
    },

    /**
     * Sets who can read an answer's explanation (part B), at once, or with
     * null opens it to everyone. Returns what it was, for the audit.
     */
    async setAnswerAccess(answerId: string, access: AnswerAccess | null) {
      await Promise.all([
        assertPaywall(access?.paywall ?? null),
        assertProducts(access?.rule),
      ]);
      const [before] = await db
        .select({ slug: schema.answers.slug, access: schema.answers.access })
        .from(schema.answers)
        .where(eq(schema.answers.id, answerId));
      if (!before) throw notFound("There's no answer with that id");
      await db
        .update(schema.answers)
        .set({ access })
        .where(eq(schema.answers.id, answerId));
      return {
        slug: before.slug,
        before: readAnswerAccess(before.access),
        after: access,
      };
    },

    /** The free reads a month (part B): 0 when they're off or unset. */
    async meterSettings(): Promise<MeterSettings> {
      return readers ? readers.settings({ fresh: true }) : { reads: 0 };
    },

    /** Sets the free reads a month (part B); returns what they were. */
    async setMeter(next: MeterSettings) {
      if (!readers)
        throw new HTTPException(503, { message: "Free reads are off" });
      return readers.setSettings(next);
    },

    /**
     * Admin → Paywalls (part B): everything a lock decides (pages and
     * folders, sections with a Locked block, answers), each with its rule
     * and lead-ins; the meter and this month's free reads; and what the
     * paywalls earned in the last 30 days, from their own events.
     */
    async overview(): Promise<PaywallOverview> {
      const [list, all, rows, answerRows, settings, stats, earnings] =
        await Promise.all([
          this.locked(),
          this.paywalls(),
          db
            .select({
              id: pages.id,
              slug: pages.slug,
              title: pages.title,
              content: pages.content,
              publishedAt: pages.publishedAt,
            })
            .from(pages)
            .orderBy(asc(pages.slug)),
          db
            .select({
              id: schema.answers.id,
              slug: schema.answers.slug,
              question: schema.answers.question,
              status: schema.answers.status,
              access: schema.answers.access,
            })
            .from(schema.answers)
            .where(isNotNull(schema.answers.access))
            .orderBy(asc(schema.answers.slug)),
          readers?.settings() ?? { reads: 0 },
          readers?.stats(),
          paywallEarnings(db, now()),
        ]);
      const sections = rows
        .filter((row) => pageHasAddress(row.slug))
        .flatMap((row) => {
          const tree = (row.content ?? {}) as PageContent;
          const blocks = Object.entries(tree).flatMap(([id, node]) => {
            if (node?.type?.resolvedName !== lockedBlockName) return [];
            const props = (node.props ?? {}) as Record<string, unknown>;
            const rule = readAccessRule(props.rule);
            const opensAt =
              typeof props.opensAt === "string" && props.opensAt
                ? props.opensAt
                : null;
            return [
              {
                id,
                rule: rule
                  ? `${accessRuleKindLabels[accessRuleKind(rule)]}: ${ruleSentence(rule)}`
                  : "Paid plans",
                hides: props.otherwise === "hide",
                opensAt,
              },
            ];
          });
          if (blocks.length === 0) return [];
          return [
            {
              pageId: row.id,
              slug: row.slug,
              title: row.title,
              status: row.publishedAt
                ? ("published" as const)
                : ("draft" as const),
              blocks,
            },
          ];
        });
      const answers = answerRows.flatMap((row) => {
        const access = readAnswerAccess(row.access);
        if (!access) return [];
        return [
          {
            id: row.id,
            slug: row.slug,
            question: row.question,
            status:
              row.status === "published"
                ? ("published" as const)
                : ("draft" as const),
            access,
            rule: `${accessRuleKindLabels[accessRuleKind(access.rule)]}: ${ruleSentence(access.rule)}`,
            meter: access.meter === true,
            opensAt: access.opensAt ?? null,
          },
        ];
      });
      const titles = new Map(all.map((paywall) => [paywall.id, paywall.title]));
      const joinedBy = stats?.joinedBy ?? new Map<string, number>();
      const at = now();
      return {
        ...list,
        sections,
        answers,
        meter: {
          reads: settings.reads,
          timeZone: stats?.timeZone ?? "UTC",
          month: stats?.month ?? at.toISOString().slice(0, 7),
          resets: stats?.resets ?? at.toISOString(),
          // Published locks a free read opens now (early-access ones until
          // their date): a folder once, however many pages it locks, and
          // pages and answers with their own.
          locks:
            new Set(
              list.pages
                .filter(
                  (page) =>
                    page.status === "published" &&
                    page.access?.rule &&
                    page.access.meter &&
                    !lockLifted(page.access.opensAt, at),
                )
                .map((page) =>
                  page.from === "folder"
                    ? `folder:${page.folder}`
                    : `page:${page.id}`,
                ),
            ).size +
            answerRows.filter(
              (row) =>
                row.status === "published" && answerLock(row.access, at)?.meter,
            ).length,
          used: stats?.used ?? 0,
          readers: stats?.readers ?? 0,
        },
        earnings: {
          days: 30,
          shows: earnings.shows,
          clicks: earnings.clicks,
          conversions: earnings.conversions,
          trials: earnings.trials,
          mrr: earnings.mrr,
          sales: earnings.sales,
          paywalls: oneDeletedRow(
            [
              ...earnings.paywalls,
              // A paywall addresses were given on with no events of its own
              // counted (an ad blocker stops those, not the form).
              ...[...joinedBy.keys()]
                .filter(
                  (id) => !earnings.paywalls.some((each) => each.id === id),
                )
                .map((id) => ({
                  id,
                  shows: 0,
                  clicks: 0,
                  conversions: 0,
                  mrr: [],
                  sales: [],
                })),
            ].map((each) => ({
              id: each.id,
              title:
                titles.get(each.id) ??
                (each.id === "default"
                  ? "The plain message (no paywall published)"
                  : "A deleted paywall"),
              deleted: each.id !== "default" && !titles.has(each.id),
              shows: each.shows,
              clicks: each.clicks,
              conversions: each.conversions,
              mrr: each.mrr,
              sales: each.sales,
              joined: joinedBy.get(each.id) ?? 0,
            })),
          ).sort(byEarnings),
          pages: earnings.pages,
        },
        emails: {
          joined: stats?.joined ?? 0,
          confirmed: stats?.confirmed ?? 0,
        },
      };
    },

    /** A paywall's results in the window. */
    async results(id: string, days: AnalyticsWindow) {
      const [row] = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(eq(pages.id, id));
      if (!row || !isOverlaySlug(row.slug))
        throw notFound("There's no paywall with that id");
      return paywallCounts(db, id, days, now());
    },

    /**
     * A checkout from a paywall for the signed-in visitor, billed to the
     * workspace `payer` picks; a 409 with NO_WORKSPACE or
     * ALREADY_SUBSCRIBED when there's none. It comes back to the page with
     * ?paywall=done, and carries the paywall (or "default" for the plain
     * message shown while none is published), page, device and source, and
     * the course it's on (PRD 135), for the webhook's paywall_converted.
     */
    async checkout(session: Session, input: PaywallCheckoutInput) {
      if (!billing)
        throw new HTTPException(503, { message: "Billing is switched off" });
      // Back to the page it was on, without a checkout's own params.
      const path = withoutPaywallParams(input.path);
      if (!path)
        throw new HTTPException(400, { message: "Choose a page of the site" });
      // Who pays, and the course whose page or lesson it's on (PRD 135),
      // by its id, so the subscription stays the course's whatever its
      // address becomes.
      const [paying, course] = await Promise.all([
        payer(session),
        courseIdAt(db, path),
      ]);
      if (paying.reason || !paying.workspace)
        throw new HTTPException(409, {
          message:
            paying.reason === "already-subscribed" && paying.workspace
              ? `${paying.workspace.name} already has a subscription. Change its plan in billing.`
              : "You need a workspace of your own to subscribe. Name one, and you'll come straight back here.",
          cause: { code: paywallPayerCodes[paying.reason ?? "no-workspace"] },
        });
      const url = await billing.startCheckout(
        paying.workspace.id,
        { id: session.user.id, email: session.user.email },
        input.plan,
        {
          interval: input.interval,
          language: input.language,
          from: {
            path,
            metadata: {
              [paywallMetadataKeys.paywall]: input.paywall ?? "default",
              [paywallMetadataKeys.path]: path.split("?")[0] ?? "/",
              ...(course ? { [paywallMetadataKeys.course]: course } : {}),
              ...(input.device
                ? { [paywallMetadataKeys.device]: input.device }
                : {}),
              ...(input.source
                ? { [paywallMetadataKeys.source]: input.source.slice(0, 40) }
                : {}),
            },
          },
        },
      );
      return { url };
    },
  };
}
export type Paywalls = ReturnType<typeof createPaywalls>;
