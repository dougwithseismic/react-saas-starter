import {
  backendPath,
  defaultSiteLanguages,
  type ImportRedirect,
  importOldPath,
  localisedPath,
  type Page,
  type PageContent,
  type PageCreate,
  type PageMove,
  type PageRedirect,
  type PageSummary,
  type PageUpdate,
  type PublicPage,
  pageAlternates,
  pageHasAddress,
  pageLimits,
  pagePath,
  pageSlugSchema,
  reservedPaths,
  type SiteCodeInput,
  type SiteLanguagesInput,
  type SitePage,
  siteLanguage,
  siteParts,
  siteTemplate,
  slugFromPath,
  splitLanguage,
  starterPageContent,
  storiesAwaitingApproval,
  templateContent,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  ne,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { hashPassword } from "better-auth/crypto";
import { HTTPException } from "hono/http-exception";
import { copyName, runningExperimentIds } from "../experiments/service.js";
import {
  locks,
  type PageAllows,
  type PageGate,
  pagePasswordMatches,
} from "./gate.js";

type Row = typeof schema.pages.$inferSelect;

const notFound = () =>
  new HTTPException(404, { message: "That page doesn't exist" });

type Published = NonNullable<Row["published"]>;
type Draft = {
  title: string;
  description: string;
  content: Record<string, unknown>;
  // Pages only (PRD 80); a translation shares its page's head code, share
  // image and noindex.
  headCode?: string;
  shareImage?: string;
  noindex?: boolean;
  inSiteSearch?: boolean;
  published: Published | null;
  publishedAt: Date | null;
  updatedAt: Date;
};

/**
 * Whether a page (or a translation, PRD 54) is published, and whether its
 * draft has changed since.
 */
export function draftState(row: Draft) {
  return {
    status: row.published ? ("published" as const) : ("draft" as const),
    hasUnpublishedChanges:
      !row.publishedAt || row.updatedAt.getTime() > row.publishedAt.getTime(),
  };
}

/** A case study goes public only once its client has said yes. */
export function assertStoriesApproved(content: unknown) {
  const waiting = storiesAwaitingApproval(content as PageContent);
  if (waiting > 0)
    throw new HTTPException(409, {
      message:
        waiting === 1
          ? "The case study on this page isn't approved by its client yet. Turn on Client approved in its settings once they've agreed."
          : `${waiting} case studies on this page aren't approved by their clients yet. Turn on Client approved in each one's settings once they've agreed.`,
    });
}

/** The draft as visitors will see it, published now. */
export function publishedCopy(row: Draft, now: Date) {
  return {
    published: {
      title: row.title,
      description: row.description,
      content: row.content,
      ...(row.headCode ? { headCode: row.headCode } : {}),
      ...(row.shareImage ? { shareImage: row.shareImage } : {}),
      ...(row.noindex ? { noindex: true } : {}),
      ...(row.inSiteSearch === false ? { inSiteSearch: false as const } : {}),
    },
    // Never earlier than the last edit, so the draft reads as published.
    publishedAt: new Date(Math.max(now.getTime(), row.updatedAt.getTime())),
  };
}

function summary(row: Row): PageSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    ...draftState(row),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
    draftedByAgent: row.agentDraftedAt !== null,
    importedFrom: row.importedFrom,
    passwordProtected: row.passwordHash !== null,
  };
}

function detail(row: Row): Page {
  return {
    ...summary(row),
    description: row.description,
    content: row.content as PageContent,
    headCode: row.headCode,
    shareImage: row.shareImage,
    noindex: row.noindex,
    inSiteSearch: row.inSiteSearch,
  };
}

// Postgres reports a taken slug as a unique violation on pages_slug_unique.
function isSlugTaken(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  const target = cause ?? (error as { code?: string; constraint?: string });
  return target?.code === "23505" && target.constraint === "pages_slug_unique";
}
async function withSlugCheck<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (isSlugTaken(error))
      throw new HTTPException(409, {
        message: "Another page already uses that address",
      });
    throw error;
  }
}

function publicPage(row: Row): PublicPage {
  if (!row.published || !row.publishedAt) throw notFound();
  return {
    slug: row.slug,
    title: row.published.title,
    description: row.published.description,
    content: row.published.content as PageContent,
    publishedAt: row.publishedAt.toISOString(),
  };
}

/**
 * A page's own share image and noindex as published (PRD 80), set only when
 * it has them. Its translations share them. A password-protected page is
 * always noindex, so it stays out of the sitemap and `llms.txt` too.
 */
function pageSeo({ published, passwordHash }: Row) {
  return {
    ...(published?.shareImage ? { shareImage: published.shareImage } : {}),
    ...(published?.noindex || passwordHash ? { noindex: true } : {}),
  };
}

/**
 * What a visitor without a protected page's password gets in its place: the
 * root's settings (its header style, its background), none of its content.
 */
function lockedPage(slug: string, row: Row): PublicPage {
  const content = (row.published?.content ?? {}) as PageContent;
  return {
    slug,
    title: "Private page",
    description: "",
    content: content.ROOT
      ? { ROOT: { ...content.ROOT, nodes: [], linkedNodes: {} } }
      : {},
    publishedAt: (row.publishedAt ?? new Date(0)).toISOString(),
    noindex: true,
  };
}

export function createPages(
  db: Database,
  {
    languages = async () => defaultSiteLanguages,
    now = () => new Date(),
  }: {
    /**
     * Site settings: the languages (PRD 54), and the custom code every live
     * page carries (PRD 80).
     */
    languages?: () => Promise<SiteLanguagesInput & { code?: SiteCodeInput }>;
    now?: () => Date;
  } = {},
) {
  const { pages, pageRedirects, pageTranslations } = schema;
  // The site's other languages own their prefixes: no page address may
  // start with one.
  async function checkLanguagePrefix(slug: string | undefined) {
    if (!slug) return;
    const first = slug.split("/")[0] ?? "";
    if (!(await languages()).languages.includes(first as never)) return;
    throw new HTTPException(409, {
      message: `/${first} is where the ${siteLanguage(first)?.name ?? first} pages live. Choose another address.`,
    });
  }
  async function find(id: string) {
    const [row] = await db.select().from(pages).where(eq(pages.id, id));
    if (!row) throw notFound();
    return row;
  }
  /**
   * Links to a published page keep working after it moves: its old address
   * answers 301. A draft had no visitors to keep, and the header, footer and
   * not-found page have no address of their own.
   */
  async function keepOldAddresses(
    tx: Transaction,
    before: { id: string; slug: string; publishedAt: Date | null }[],
  ) {
    const kept = before.filter(
      (page) => page.publishedAt && pageHasAddress(page.slug),
    );
    if (!kept.length) return;
    await tx
      .insert(pageRedirects)
      .values(
        kept.map((page) => ({
          fromPath: pagePath(page.slug),
          pageId: page.id,
        })),
      )
      .onConflictDoUpdate({
        target: pageRedirects.fromPath,
        set: { pageId: sql`excluded.page_id`, createdAt: now() },
      });
  }
  /**
   * A new draft page: the starter hero, or the content given. An agent's
   * draft (PRD 59) is marked until a person edits or publishes it.
   */
  async function create(
    actorId: string,
    input: PageCreate,
    draft: {
      description?: string;
      content?: PageContent;
      byAgent?: boolean;
      /** The old site's address an agent imported it from (PRD 66). */
      importedFrom?: string;
      /** What a copy keeps of its page's settings (PRD 80, part G). */
      settings?: Pick<
        Row,
        "headCode" | "shareImage" | "noindex" | "inSiteSearch" | "passwordHash"
      >;
    } = {},
  ) {
    await checkLanguagePrefix(input.slug);
    const at = now();
    const [row] = await withSlugCheck(() =>
      db.transaction(async (tx) => {
        // An import never changes what's on the site (PRD 66): an old
        // address that redirects keeps working. A person's new page takes
        // the address over from the redirect.
        if (draft.importedFrom) {
          const [moved] = await tx
            .select({ title: pages.title })
            .from(pageRedirects)
            .innerJoin(pages, eq(pages.id, pageRedirects.pageId))
            .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
          if (moved)
            throw new HTTPException(409, {
              message: `${pagePath(input.slug)} redirects to "${moved.title}". Use another address.`,
            });
        }
        await tx
          .delete(pageRedirects)
          .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
        return tx
          .insert(pages)
          .values({
            id: crypto.randomUUID(),
            slug: input.slug,
            title: input.title,
            description: draft.description ?? "",
            content: draft.content ?? starterPageContent(input.title),
            agentDraftedAt: draft.byAgent ? at : null,
            importedFrom: draft.importedFrom ?? null,
            ...draft.settings,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
      }),
    );
    if (!row) throw new Error("The page was not created");
    return detail(row);
  }

  /** The protected page at this address, for the server's page requests. */
  async function gate(slug: string): Promise<PageGate | null> {
    const [row] = await db
      .select({ id: pages.id, passwordHash: pages.passwordHash })
      .from(pages)
      .where(and(eq(pages.slug, slug), isNotNull(pages.publishedAt)));
    return row?.passwordHash
      ? { id: row.id, passwordHash: row.passwordHash }
      : null;
  }

  return {
    /** The site's languages, as Site settings has them. */
    languages,
    async list() {
      const rows = await db
        .select()
        .from(pages)
        .orderBy(desc(pages.updatedAt), pages.id);
      return rows.map(summary);
    },
    async get(id: string) {
      return detail(await find(id));
    },
    create,
    /**
     * Saves the draft. `byPerson` marks an edit from the admin, which clears
     * "Drafted by an agent"; agents' writes leave it.
     */
    async update(
      actorId: string,
      id: string,
      { baseUpdatedAt, ...input }: PageUpdate,
      { byPerson = false }: { byPerson?: boolean } = {},
    ) {
      await checkLanguagePrefix(input.slug);
      const [row] = await withSlugCheck(() =>
        db.transaction(async (tx) => {
          const [before] = await tx
            .select({
              slug: pages.slug,
              publishedAt: pages.publishedAt,
              updatedAt: pages.updatedAt,
            })
            .from(pages)
            .where(eq(pages.id, id))
            .for("update");
          if (!before) return [];
          // Saved elsewhere since this editor loaded it (an agent's split
          // test, another tab): refused, so nothing is lost silently.
          if (
            baseUpdatedAt &&
            new Date(baseUpdatedAt).getTime() !== before.updatedAt.getTime()
          )
            throw new HTTPException(409, {
              message:
                "This page changed elsewhere since you opened it. Reload to see it.",
              cause: { code: "CONFLICT" },
            });
          const moved = input.slug && input.slug !== before.slug;
          // The header, footer and not-found page are found by their
          // slugs: none of them moves, and no page takes their place.
          if (moved && !pageHasAddress(before.slug))
            throw new HTTPException(400, {
              message:
                "The header, footer and not-found page keep their addresses.",
            });
          if (moved && input.slug && !pageHasAddress(input.slug))
            throw new HTTPException(400, {
              message: `${pagePath(input.slug)} is kept for the header, footer and not-found page.`,
            });
          if (moved && input.slug) {
            // The new address is this page's now, not an old one's.
            await tx
              .delete(pageRedirects)
              .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
            await keepOldAddresses(tx, [{ ...before, id }]);
          }
          return tx
            .update(pages)
            .set({
              ...input,
              ...(byPerson ? { agentDraftedAt: null } : {}),
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(eq(pages.id, id))
            .returning();
        }),
      );
      if (!row) throw notFound();
      return detail(row);
    },
    /** Old addresses of pages, newest first, with where each now goes. */
    async redirects(): Promise<PageRedirect[]> {
      const rows = await db
        .select({
          from: pageRedirects.fromPath,
          slug: pages.slug,
          title: pages.title,
          createdAt: pageRedirects.createdAt,
        })
        .from(pageRedirects)
        .innerJoin(pages, eq(pages.id, pageRedirects.pageId))
        .orderBy(desc(pageRedirects.createdAt));
      return rows.map((row) => ({
        from: row.from,
        to: pagePath(row.slug),
        title: row.title,
        createdAt: row.createdAt.toISOString(),
      }));
    },
    /**
     * Old addresses of published pages and the address each answers 301
     * with, for the server's page requests.
     */
    async redirectMap() {
      const rows = await db
        .select({
          from: pageRedirects.fromPath,
          slug: pages.slug,
          publishedAt: pages.publishedAt,
        })
        .from(pageRedirects)
        .innerJoin(pages, eq(pages.id, pageRedirects.pageId));
      return new Map(
        rows
          .filter((row) => row.publishedAt)
          .map((row) => [row.from, pagePath(row.slug)] as const),
      );
    },
    /**
     * Redirects an imported page's old address to it (PRD 66): the path of
     * the address it was imported from. It answers 301 once the page is
     * published. Refused when the address is the page's own, another page's,
     * one the app or the API routes itself, a file, or already redirects to
     * another page.
     */
    async redirectImport(id: string): Promise<ImportRedirect> {
      const row = await find(id);
      const from = row.importedFrom ? importOldPath(row.importedFrom) : null;
      if (!from)
        throw new HTTPException(400, {
          message: "This page wasn't imported from another site",
        });
      const to = pagePath(row.slug);
      const refuse = (message: string) => new HTTPException(409, { message });
      if (!pageHasAddress(row.slug))
        throw refuse("The header, footer and not-found page have no address");
      if (from === to)
        throw refuse(
          `The page already lives at ${to}, the old address. No redirect is needed.`,
        );
      const first = from.split("/")[1]?.toLowerCase() ?? "";
      if (
        from === "/" ||
        (reservedPaths as readonly string[]).includes(first) ||
        backendPath.test(from) ||
        (await languages()).languages.includes(first as never) ||
        /\.[a-z0-9]{1,8}$/i.test(from)
      )
        throw refuse(
          `${from} can't redirect here: the site uses that address itself. Redirect it on the old host instead.`,
        );
      const [taken] = await db
        .select({ title: pages.title })
        .from(pages)
        // A case-only difference (/Pricing to /pricing) is this page's own.
        .where(and(eq(pages.slug, slugFromPath(from)), ne(pages.id, id)));
      if (taken)
        throw refuse(
          `"${taken.title}" lives at ${from}. Move or delete it before redirecting the old address here.`,
        );
      // Never takes over another page's redirect; saving it again is fine.
      const [added] = await db
        .insert(pageRedirects)
        .values({ fromPath: from, pageId: id })
        .onConflictDoNothing({ target: pageRedirects.fromPath })
        .returning({ pageId: pageRedirects.pageId });
      if (!added) {
        const [current] = await db
          .select({ pageId: pageRedirects.pageId, title: pages.title })
          .from(pageRedirects)
          .innerJoin(pages, eq(pages.id, pageRedirects.pageId))
          .where(eq(pageRedirects.fromPath, from));
        if (current && current.pageId !== id)
          throw refuse(
            `${from} already redirects to "${current.title}". Stop that redirect in Site settings first.`,
          );
      }
      return { from, to };
    },
    async removeRedirect(fromPath: string) {
      const [row] = await db
        .delete(pageRedirects)
        .where(eq(pageRedirects.fromPath, fromPath))
        .returning({ from: pageRedirects.fromPath });
      if (!row)
        throw new HTTPException(404, {
          message: "That redirect doesn't exist",
        });
    },
    // Visitors see the draft as it is now; later edits stay in the draft.
    async publish(actorId: string, id: string) {
      const current = await find(id);
      assertStoriesApproved(current.content);
      const [row] = await db
        .update(pages)
        .set({
          ...publishedCopy(current, now()),
          agentDraftedAt: null,
          updatedBy: actorId,
        })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    async unpublish(actorId: string, id: string) {
      const [row] = await db
        .update(pages)
        .set({ published: null, publishedAt: null, updatedBy: actorId })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    async remove(id: string) {
      const [row] = await db
        .delete(pages)
        .where(eq(pages.id, id))
        .returning({ id: pages.id });
      if (!row) throw notFound();
    },
    /**
     * New addresses for several pages in one go, all or none (PRD 80, part
     * G): into a folder, or a folder renamed. Pages may trade addresses.
     */
    async move(actorId: string, { moves }: PageMove) {
      const ids = moves.map((move) => move.id);
      const slugs = moves.map((move) => move.slug);
      if (new Set(ids).size !== ids.length)
        throw new HTTPException(400, { message: "A page is listed twice." });
      if (new Set(slugs).size !== slugs.length)
        throw new HTTPException(409, {
          message: "Two pages can't have the same address.",
        });
      const kept = slugs.find((slug) => !pageHasAddress(slug));
      if (kept)
        throw new HTTPException(400, {
          message: `${pagePath(kept)} is kept for the header, footer and not-found page.`,
        });
      for (const slug of slugs) await checkLanguagePrefix(slug);
      const rows = await withSlugCheck(() =>
        db.transaction(async (tx) => {
          const before = await tx
            .select({
              id: pages.id,
              slug: pages.slug,
              title: pages.title,
              publishedAt: pages.publishedAt,
            })
            .from(pages)
            .where(inArray(pages.id, ids))
            .for("update");
          if (before.length !== ids.length) throw notFound();
          const fixed = before.find((row) => !pageHasAddress(row.slug));
          if (fixed)
            throw new HTTPException(400, {
              message: `"${fixed.title}" has no address of its own to move.`,
            });
          // Each page leaves its address first, for one no address can be,
          // so pages can trade places.
          await tx
            .update(pages)
            .set({ slug: sql`'~' || ${pages.id}` })
            .where(inArray(pages.id, ids));
          await keepOldAddresses(tx, before);
          // The new addresses are these pages' now, not old ones'.
          await tx
            .delete(pageRedirects)
            .where(inArray(pageRedirects.fromPath, slugs.map(pagePath)));
          const to = sql.join(
            moves.map(({ id, slug }) => sql`when ${id} then ${slug}`),
            sql` `,
          );
          return tx
            .update(pages)
            .set({
              slug: sql`case ${pages.id} ${to} end`,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(inArray(pages.id, ids))
            .returning();
        }),
      );
      return rows.map(summary);
    },
    /**
     * A new draft with the page's draft: its words, sections, head code,
     * share image, search settings and password. Translations, tests and
     * the published copy stay with the original.
     */
    async duplicate(actorId: string, id: string) {
      const source = await find(id);
      if (!pageHasAddress(source.slug))
        throw new HTTPException(400, {
          message: "The header, footer and not-found page can't be copied.",
        });
      // Room for "-copy-99" within an address's 200 characters.
      const base = source.slug
        .replace(/-copy(?:-\d+)?$/, "")
        .slice(0, 190)
        .replace(/[-/]+$/, "");
      // Someone copying the same page at the same moment takes the next one.
      for (let attempt = 0; ; attempt++) {
        const taken = new Set(
          (
            await db
              .select({ slug: pages.slug })
              .from(pages)
              .where(
                or(
                  eq(pages.slug, `${base}-copy`),
                  like(pages.slug, `${base}-copy-%`),
                ),
              )
          ).map((row) => row.slug),
        );
        let slug = `${base}-copy`;
        for (let n = 2; taken.has(slug); n++) slug = `${base}-copy-${n}`;
        try {
          return await create(
            actorId,
            { slug, title: copyName(source.title, pageLimits.title) },
            {
              description: source.description,
              content: source.content as PageContent,
              settings: {
                headCode: source.headCode,
                shareImage: source.shareImage,
                noindex: source.noindex,
                inSiteSearch: source.inSiteSearch,
                passwordHash: source.passwordHash,
              },
            },
          );
        } catch (error) {
          const clash = error instanceof HTTPException && error.status === 409;
          if (!clash || attempt >= 2) throw error;
        }
      }
    },
    /** A page whose address is one of these codes or starts with one. */
    async pageUnder(prefixes: string[]) {
      if (prefixes.length === 0) return null;
      const [row] = await db
        .select({ slug: pages.slug, title: pages.title })
        .from(pages)
        .where(
          or(
            ...prefixes.flatMap((prefix): SQL[] => [
              eq(pages.slug, prefix),
              like(pages.slug, `${prefix}/%`),
            ]),
          ),
        )
        .orderBy(pages.slug)
        .limit(1);
      return row ?? null;
    },
    /**
     * Every published page with an address of its own (not the header,
     * footer or not-found page), for the sitemap and the llms files, with
     * its published translations into the site's languages (PRD 54).
     */
    async publishedPages() {
      const site = await languages();
      const [rows, copies] = await Promise.all([
        db.select().from(pages),
        site.languages.length === 0
          ? []
          : db
              .select({
                pageId: pageTranslations.pageId,
                language: pageTranslations.language,
                published: pageTranslations.published,
                publishedAt: pageTranslations.publishedAt,
              })
              .from(pageTranslations)
              .where(
                and(
                  inArray(pageTranslations.language, site.languages),
                  isNotNull(pageTranslations.publishedAt),
                ),
              ),
      ]);
      const byPage = new Map<string, typeof copies>();
      for (const copy of copies)
        if (copy.published)
          byPage.set(copy.pageId, [...(byPage.get(copy.pageId) ?? []), copy]);
      const order = (language: string) =>
        site.languages.indexOf(language as never);
      return rows
        .filter(
          (row) => row.published && row.publishedAt && pageHasAddress(row.slug),
        )
        .map((row) => {
          const translations = (byPage.get(row.id) ?? [])
            .sort((a, b) => order(a.language) - order(b.language))
            .map((copy) => ({
              language: copy.language,
              title: (copy.published as Published).title,
              description: (copy.published as Published).description,
              content: (copy.published as Published).content as PageContent,
              updatedAt: (copy.publishedAt as Date).toISOString(),
            }));
          return {
            ...publicPage(row),
            ...pageSeo(row),
            passwordProtected: row.passwordHash !== null,
            // Its translations too (PRD 80, part F).
            inSiteSearch: row.published?.inSiteSearch !== false,
            updatedAt: (row.publishedAt as Date).toISOString(),
            translations,
            alternates: pageAlternates(
              row.slug,
              site.defaultLanguage,
              translations.map((copy) => copy.language),
            ),
          };
        })
        .sort((a, b) => a.slug.localeCompare(b.slug));
    },
    /**
     * A published page with the site's shared header and footer. With a
     * language (PRD 54), the page's published translation into it, and the
     * header and footer's where they have one.
     */
    async site(
      slug: string,
      {
        language = null,
        allows,
      }: {
        language?: string | null;
        // Whether this visitor may see a password-protected page (PRD 80,
        // part C). Without it, none may.
        allows?: PageAllows;
      } = {},
    ): Promise<SitePage> {
      if (slug === siteParts.header || slug === siteParts.footer)
        throw notFound();
      const [rows, site] = await Promise.all([
        db
          .select()
          .from(pages)
          .where(
            inArray(pages.slug, [slug, siteParts.header, siteParts.footer]),
          ),
        languages(),
      ]);
      const find = (wanted: string) =>
        rows.find((row) => row.slug === wanted && row.published);
      const page = find(slug);
      if (!page) throw notFound();
      if (language && !site.languages.includes(language as never))
        throw notFound();
      const addressed = pageHasAddress(slug);
      const published = isNotNull(pageTranslations.publishedAt);
      const [translated, copies, locked] = await Promise.all([
        // The languages the page is published in, for the switcher.
        addressed && site.languages.length > 0
          ? db
              .select({ language: pageTranslations.language })
              .from(pageTranslations)
              .where(
                and(
                  eq(pageTranslations.pageId, page.id),
                  inArray(pageTranslations.language, site.languages),
                  published,
                ),
              )
          : [],
        // This language's copies of the page, header and footer.
        language
          ? db
              .select({
                pageId: pageTranslations.pageId,
                published: pageTranslations.published,
                publishedAt: pageTranslations.publishedAt,
              })
              .from(pageTranslations)
              .where(
                and(
                  inArray(
                    pageTranslations.pageId,
                    rows.map((row) => row.id),
                  ),
                  eq(pageTranslations.language, language),
                  published,
                ),
              )
          : [],
        locks(page, allows),
      ]);
      const inLanguage = (row: Row) => {
        const copy = copies.find((item) => item.pageId === row.id);
        return copy?.published ? { ...row, ...copy } : null;
      };
      const shown = language ? inLanguage(page) : page;
      if (!shown) throw notFound();
      // The header and footer, in the page's language where they have it.
      const parts = [find(siteParts.header), find(siteParts.footer)];
      const [header = null, footer = null] = parts.map((row) =>
        row ? publicPage((language && inLanguage(row)) || row) : null,
      );
      // Every language the page is published in, when there's more than one.
      const alternates = pageAlternates(
        slug,
        site.defaultLanguage,
        site.languages.filter((code) =>
          translated.some((row) => row.language === code),
        ),
      );
      const localised = {
        language: language ?? site.defaultLanguage,
        path: localisedPath(language, slug),
        ...(alternates.length > 1 ? { alternates } : {}),
      };
      // A translated page is never in a test or shown to an audience: its
      // variants would be in the default language.
      // Custom code (PRD 80): the site's, and the page's own as published.
      // Asking for the password, only the site's (analytics, chat).
      const code = {
        siteHead: site.code?.headCode ?? "",
        siteBodyEnd: site.code?.bodyEndCode ?? "",
        pageHead: locked ? "" : (page.published?.headCode ?? ""),
      };
      const pageCode = Object.values(code).some(Boolean) ? { code } : {};
      if (locked)
        return {
          ...localised,
          ...pageCode,
          page: lockedPage(slug, page),
          header,
          footer,
          experiments: [],
          personalised: false,
          locked: true,
        };
      if (language)
        return {
          ...pageCode,
          page: { ...publicPage(shown), ...pageSeo(page) },
          header,
          footer,
          experiments: [],
          personalised: false,
          ...localised,
        };
      return {
        ...localised,
        ...pageCode,
        page: { ...publicPage(shown), ...pageSeo(page) },
        header,
        footer,
        // Ids only, so the response stays the same for every visitor.
        experiments: await runningExperimentIds(
          db,
          page.id,
          [page, ...parts].map((row) => row?.published?.content),
        ),
        personalised:
          (
            await db
              .select({ id: schema.pageRules.id })
              .from(schema.pageRules)
              .where(eq(schema.pageRules.pageId, page.id))
              .limit(1)
          ).length > 0,
      };
    },
    /**
     * The page slug and language at a public address (`/fr/pricing` is the
     * French pricing page, PRD 54), or null when it can't be a page's.
     */
    async address(path: string) {
      const at = splitLanguage(path, (await languages()).languages);
      const slug = pageSlugSchema.safeParse(slugFromPath(at.path));
      return slug.success ? { slug: slug.data, language: at.language } : null;
    },
    /** The protected page with this slug, if it is one (PRD 80, part C). */
    gate,
    /**
     * Sets the page's password (PRD 80, part C), or removes it with null.
     * Not a draft change: it takes effect at once, and changing it signs
     * every visitor out.
     */
    async setPassword(actorId: string, id: string, password: string | null) {
      const [found] = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(eq(pages.id, id));
      if (!found) throw notFound();
      // The header and footer are shown with every page, and the not-found
      // page at every missing address: none of them can ask for a password.
      if (!pageHasAddress(found.slug))
        throw new HTTPException(400, {
          message:
            "The header, footer and not-found page can't ask for a password.",
        });
      const [row] = await db
        .update(pages)
        .set({
          passwordHash: password ? await hashPassword(password) : null,
          updatedBy: actorId,
        })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    /** The protected page with this slug when the password is its own. */
    async unlock(slug: string, password: string): Promise<PageGate | null> {
      const found = await gate(slug);
      return found && (await pagePasswordMatches(found, password))
        ? found
        : null;
    },
    /**
     * Adds the site template's pages, published. Pages whose address is
     * already taken are left alone, so it never overwrites anyone's work.
     */
    async installTemplate(actorId: string) {
      const at = now();
      const rows = siteTemplate.map((page) => {
        const content = templateContent(page);
        return {
          id: crypto.randomUUID(),
          slug: page.slug,
          title: page.title,
          description: page.description,
          content,
          published: {
            title: page.title,
            description: page.description,
            content,
          },
          publishedAt: at,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        };
      });
      const created = await db
        .insert(pages)
        .values(rows)
        .onConflictDoNothing({ target: pages.slug })
        .returning({ slug: pages.slug });
      return {
        created: created.map((row) => row.slug),
        skipped: rows
          .map((row) => row.slug)
          .filter((slug) => !created.some((row) => row.slug === slug)),
      };
    },
  };
}
export type Pages = ReturnType<typeof createPages>;
