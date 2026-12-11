import { isDeepStrictEqual } from "node:util";
import {
  communitySettingsSchema,
  contentEditorAdminPublishMessage,
  contentEditorCode,
  contentEditorPublish,
  contentEditorSave,
  contentIssue,
  defaultCommunitySettings,
  defaultSiteLanguages,
  type FolderAccess,
  foldersOver,
  isCommunityPageSlug,
  lessonAddress,
  type OverlaySiteRulesInput,
  type Page,
  type PageContent,
  type PageScheduleAction,
  type PageSummary,
  type PageUpdate,
  type PublicPage,
  pageHasAddress,
  pagePath,
  pageSlugSchema,
  passwordFolderOf,
  readPageAccess,
  type SiteCodeInput,
  type SiteLanguagesInput,
  siteLanguage,
  storiesAwaitingApproval,
  withoutEditorKeys,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  type SQLWrapper,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import {
  createLessonLocks,
  type LessonLockMap,
  type LessonLocks,
  lessonLockOf,
} from "../courses/locks.js";
import type { SiteFacts } from "../overlays/site.js";
import { createFolderAccess } from "../paywalls/access.js";
import { lockOf } from "../paywalls/site.js";
import { type DiscountLookup, usableDiscounts } from "../store/promos.js";
import type { PageGate } from "./gate.js";

export type PageRow = typeof schema.pages.$inferSelect;

/**
 * Runs inside a page's publish, after its checks and before it goes live:
 * what throws stops the publish, and what it wrote is undone with it.
 */
export type PublishAlongside = (
  tx: Transaction,
  content: PageContent,
) => Promise<unknown>;

/** A scheduled publish or unpublish that one by hand replaced (PRD 81, part B). */
export type ScheduleCleared = (schedule: {
  pageId: string;
  action: PageScheduleAction;
  at: string;
  failed: boolean;
}) => void;

/**
 * The folders with a password of their own (PRD 80, part H), by address,
 * with each password's hash.
 */
export type FolderPasswords = ReadonlyMap<string, string>;

/** How long a server keeps the folders with a password before reading them again. */
export const folderPasswordsTtl = 10_000;

export const contentEditorRefusal = (message: string) =>
  new HTTPException(403, { message, cause: { code: contentEditorCode } });

/**
 * Refuses a content editor's pictures (PRD 83, part B) unless each is a
 * public image in the media library, not in its bin: not a PDF or a video
 * where a picture goes.
 */
export async function refuseOutsidePictures(tx: Transaction, ids: string[]) {
  if (!ids.length) return;
  const found = await tx
    .select({ id: schema.mediaAssets.id })
    .from(schema.mediaAssets)
    .where(
      and(
        inArray(schema.mediaAssets.id, ids),
        isNull(schema.mediaAssets.deletedAt),
        eq(schema.mediaAssets.visibility, "public"),
        eq(schema.mediaAssets.kind, "image"),
      ),
    );
  if (found.length < ids.length)
    throw contentEditorRefusal(contentIssue("pictures").message);
}

/**
 * Refuses a content editor's save (PRD 83, part B) unless it changes only
 * words and pictures in the draft it replaces: the row is locked, so the
 * draft read here is the one the save overwrites.
 */
export async function refuseBeyondContent(
  tx: Transaction,
  id: string,
  input: Omit<PageUpdate, "baseUpdatedAt">,
) {
  const [current] = await tx
    .select({
      title: schema.pages.title,
      slug: schema.pages.slug,
      description: schema.pages.description,
      content: schema.pages.content,
      headCode: schema.pages.headCode,
      shareImage: schema.pages.shareImage,
      noindex: schema.pages.noindex,
      inSiteSearch: schema.pages.inSiteSearch,
    })
    .from(schema.pages)
    .where(eq(schema.pages.id, id));
  if (!current) return;
  const { issue, pictures } = contentEditorSave(current, input);
  if (issue) throw contentEditorRefusal(issue.message);
  await refuseOutsidePictures(tx, pictures);
}

/**
 * Refuses a content editor's publish (PRD 83, part B) unless the page is
 * live already, an agent didn't draft it, and its draft differs from the
 * live page in words and pictures alone: anything more is an admin's to
 * publish. `current` is the locked row, as it would go live.
 */
export async function refuseBeyondContentPublish(
  tx: Transaction,
  current: PageRow & { content: Record<string, unknown> },
) {
  const { may, pictures } = contentEditorPublish(
    current,
    current.publishedAt ? current.published : null,
  );
  if (!may || current.agentDraftedAt !== null)
    throw contentEditorRefusal(contentEditorAdminPublishMessage);
  await refuseOutsidePictures(tx, pictures);
}

/** The earliest of some instants (ISO), or null when there are none. */
export function earliest(instants: readonly (string | null | undefined)[]) {
  let first: string | null = null;
  for (const each of instants)
    if (each && (first === null || Date.parse(each) < Date.parse(first)))
      first = each;
  return first;
}

/**
 * The password a page asks for: its own, else the deepest folder's over it
 * (PRD 80, part H), else none.
 */
export function gateIn(
  page: Pick<PageRow, "id" | "slug" | "passwordHash">,
  folders: FolderPasswords,
): PageGate | null {
  if (page.passwordHash)
    return { scope: "page", id: page.id, passwordHash: page.passwordHash };
  const folder = passwordFolderOf(page.slug, folders);
  const passwordHash = folder === null ? undefined : folders.get(folder);
  return folder !== null && passwordHash
    ? { scope: "folder", id: folder, passwordHash }
    : null;
}

/**
 * Whether the column is folder `folder`'s own address or inside it, however
 * deep; with `inside`, only inside. `folder` is an address or a column.
 */
export function inFolderSql(
  column: SQLWrapper,
  folder: string | SQLWrapper,
  { inside = false } = {},
) {
  const prefix =
    typeof folder === "string" ? `${folder}/` : sql`${folder} || '/'`;
  const under = sql`starts_with(${column}, ${prefix})`;
  return inside ? under : sql`(${column} = ${folder} or ${under})`;
}

export const notFound = () =>
  new HTTPException(404, { message: "That page doesn't exist" });

export type Published = NonNullable<PageRow["published"]>;
export type Draft = {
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
 * draft has changed since. A save after publishing counts only if the draft
 * no longer matches the live copy: saving without a change, or changing
 * something and changing it back, leaves nothing to publish.
 */
export function draftState(row: Draft) {
  return {
    status: row.published ? ("published" as const) : ("draft" as const),
    hasUnpublishedChanges: draftChanged(row),
  };
}

function draftChanged(row: Draft) {
  if (!row.publishedAt) return true;
  if (row.updatedAt.getTime() <= row.publishedAt.getTime()) return false;
  if (!row.published) return true;
  // A layer locked or renamed in the editor changes nothing visitors see.
  const visible = (copy: { content: unknown }) => ({
    ...copy,
    content: withoutEditorKeys(copy.content),
  });
  return !isDeepStrictEqual(
    visible(publishedCopy(row, row.updatedAt).published),
    visible(row.published),
  );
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

/** The deepest folder over a page that sets access (PRD 94), if any. */
function accessFolderOf(slug: string, folders: FolderAccess) {
  const over = foldersOver(slug);
  for (let at = over.length - 1; at >= 0; at--) {
    const folder = over[at] as string;
    const access = folders.get(folder);
    if (access) return { folder, access };
  }
  return null;
}

export function summary(
  row: PageRow,
  folders: FolderPasswords,
  access: FolderAccess = new Map(),
): PageSummary {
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
    passwordFolder: passwordFolderOf(row.slug, folders),
    keepOpen: row.keepOpen,
    // Who gets in (PRD 94): its own setting, and its folder's.
    access: readPageAccess(row.access),
    accessFolder: accessFolderOf(row.slug, access),
  };
}

export function detail(
  row: PageRow,
  folders: FolderPasswords,
  access: FolderAccess = new Map(),
): Page {
  return {
    ...summary(row, folders, access),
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

export async function withSlugCheck<T>(work: () => Promise<T>) {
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

export function publicPage(row: PageRow): PublicPage {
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
 * it has them. Its translations share them. A password-protected page (its
 * own password or its folder's) is always noindex, so it stays out of the
 * sitemap and `llms.txt` too.
 */
export function pageSeo({ published }: PageRow, protectedPage: boolean) {
  return {
    ...(published?.shareImage ? { shareImage: published.shareImage } : {}),
    ...(published?.noindex || protectedPage ? { noindex: true } : {}),
  };
}

/**
 * What a visitor without a protected page's password gets in its place: the
 * root's settings (its header style, its background), none of its content.
 */
export function lockedPage(slug: string, row: PageRow): PublicPage {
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

export type CreatePagesOptions = {
  /**
   * Site settings: the languages (PRD 54), and the custom code every live
   * page carries (PRD 80).
   */
  languages?: () => Promise<
    SiteLanguagesInput & {
      code?: SiteCodeInput;
      // Overlays' quiet time and priority, and the site's time zone
      // (PRD 88, part B).
      overlayRules?: OverlaySiteRulesInput & { order: string[] };
      timeZone?: string;
    }
  >;
  now?: () => Date;
  /**
   * Courses' lessons (PRD 99): a lesson's lock, in place of the page's
   * own, for every answer that seals.
   */
  lessons?: LessonLocks;
  /**
   * What growth blocks in overlays show (PRD 95, part B): an overlay with
   * What's new past its window, or Social proof without its count, is
   * left out. Without them, none is.
   */
  siteFacts?: SiteFacts;
  /**
   * The store's codes that work now (PRD 95, part C): an overlay's
   * Discount code shows one, and an overlay whose code doesn't is left
   * out.
   */
  discountCodes?: DiscountLookup;
  /** The app's `page.published` event (PRD 105), inside the publish. */
  onPublished?: (
    tx: Transaction,
    page: {
      id: string;
      slug: string;
      title: string;
      publishedAt: Date | null;
    },
    actorId: string,
  ) => Promise<unknown>;
};

export function createPagesRuntime(
  db: Database,
  {
    languages = async () => defaultSiteLanguages,
    now = () => new Date(),
    lessons = createLessonLocks(db),
    onPublished,
    siteFacts = {},
    discountCodes = usableDiscounts(db),
  }: CreatePagesOptions = {},
) {
  const { pages, pageRedirects, pageTranslations, pageFolderPasswords } =
    schema;

  /** A page's lock: a lesson's (PRD 99), else its own or its folder's. */
  const pageLock = (
    row: { id: string; slug: string; access: unknown },
    access: FolderAccess,
    lessonLocks: LessonLockMap,
  ) => lessonLockOf(row, lessonLocks) ?? lockOf(row, access, now());

  /** Whether any of these pages is a course's lesson (PRD 99). */
  async function lessonAmong(
    tx: Pick<Database, "select">,
    ids: readonly string[],
  ) {
    if (ids.length === 0) return false;
    const [row] = await tx
      .select({ id: schema.courseLessons.id })
      .from(schema.courseLessons)
      .where(inArray(schema.courseLessons.pageId, [...ids]))
      .limit(1);
    return Boolean(row);
  }

  const lessonsMove =
    "A lesson keeps its course's address. Change the course's address in Admin → Courses.";

  /**
   * The folders with a password of their own (PRD 80, part H), read at
   * most every ten seconds: every page render asks, and most sites have
   * none. This server's own changes forget them at once; another server's
   * show within the ten seconds. `fresh` reads them again now, for the
   * admin's list.
   */
  let folderCache: { at: number; read: Promise<FolderPasswords> } | null = null;
  function folderPasswords({ fresh = false } = {}) {
    if (
      !fresh &&
      folderCache &&
      Date.now() - folderCache.at < folderPasswordsTtl
    )
      return folderCache.read;
    const entry = {
      at: Date.now(),
      read: db
        .select({
          folder: pageFolderPasswords.folder,
          passwordHash: pageFolderPasswords.passwordHash,
        })
        .from(pageFolderPasswords)
        .orderBy(pageFolderPasswords.folder)
        .then(
          (rows): FolderPasswords =>
            new Map(rows.map((row) => [row.folder, row.passwordHash])),
        ),
    };
    folderCache = entry;
    entry.read.catch(() => {
      if (folderCache === entry) folderCache = null;
    });
    return entry.read;
  }

  /** Forgets the folders with a password, once a change to them is saved. */
  const forgetFolderPasswords = () => {
    folderCache = null;
  };

  /** The password a page asks for (PRD 80, parts C and H), if any. */
  const gateFor = async (page: Pick<PageRow, "id" | "slug" | "passwordHash">) =>
    gateIn(page, page.passwordHash ? new Map() : await folderPasswords());

  /** The folders that set access (PRD 94), kept like the passwords. */
  const folderAccess = createFolderAccess(db);

  const pageDetail = async (row: PageRow) =>
    detail(row, await folderPasswords(), await folderAccess.read());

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

  // Every address under the community's (PRD 102) shows the community, so
  // a page there would never be seen. /community itself is reserved like
  // the app's other addresses; this covers one an admin moved it to.
  async function checkCommunityBase(slug: string | undefined) {
    if (!slug || isCommunityPageSlug(slug) || !pageHasAddress(slug)) return;
    const [row] = await db
      .select({ path: schema.communitySettings.path })
      .from(schema.communitySettings)
      .where(eq(schema.communitySettings.id, "community"));
    const { path: base } =
      communitySettingsSchema.safeParse(row ?? {}).data ??
      defaultCommunitySettings;
    const path = pagePath(slug);
    if (path !== base && !path.startsWith(`${base}/`)) return;
    throw new HTTPException(409, {
      message: `${base} is the community's address (Site settings → Community), so a page can't live there or under it. Choose another address.`,
    });
  }

  async function checkAddress(slug: string | undefined) {
    await checkLanguagePrefix(slug);
    await checkCommunityBase(slug);
  }

  async function find(id: string) {
    const [row] = await db.select().from(pages).where(eq(pages.id, id));
    if (!row) throw notFound();
    return row;
  }

  /**
   * Links to a published page keep working after it moves: its old address
   * answers 301. A draft had no visitors to keep, the header, footer and
   * not-found page have no address of their own, and an address the app
   * has reserved since goes to the app.
   */
  async function keepOldAddresses(
    tx: Transaction,
    before: { id: string; slug: string; publishedAt: Date | null }[],
  ) {
    // Not one the app has reserved since (the store's /shop/…, PRD 93):
    // moving the page out of the way hands the address to the app. A
    // lesson's is its course's old one (PRD 99), which it keeps.
    const kept = before.filter(
      (page) =>
        page.publishedAt &&
        pageHasAddress(page.slug) &&
        (pageSlugSchema.safeParse(page.slug).success ||
          lessonAddress(page.slug) !== null),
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
   * What the published page at this address asks for, for the server's page
   * requests: its own password or its folder's (PRD 80, parts C and H).
   */
  async function gate(slug: string): Promise<PageGate | null> {
    const [[row], folders] = await Promise.all([
      db
        .select({
          id: pages.id,
          slug: pages.slug,
          passwordHash: pages.passwordHash,
        })
        .from(pages)
        .where(and(eq(pages.slug, slug), isNotNull(pages.publishedAt))),
      folderPasswords(),
    ]);
    return row ? gateIn(row, folders) : null;
  }

  return {
    db,
    pages,
    pageRedirects,
    pageTranslations,
    pageFolderPasswords,
    languages,
    now,
    lessons,
    onPublished,
    siteFacts,
    discountCodes,
    pageLock,
    lessonAmong,
    lessonsMove,
    folderPasswords,
    forgetFolderPasswords,
    gateFor,
    folderAccess,
    pageDetail,
    checkAddress,
    find,
    keepOldAddresses,
    gate,
  };
}

export type PagesRuntime = ReturnType<typeof createPagesRuntime>;
