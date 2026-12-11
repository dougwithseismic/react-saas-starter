import { isDeepStrictEqual } from "node:util";
import {
  type AccessViewer,
  anyPageSlugSchema,
  asksForEmail,
  backendPath,
  communitySettingsSchema,
  contentEditorAdminPublishMessage,
  contentEditorCode,
  contentEditorPublish,
  contentEditorSave,
  contentIssue,
  coursePageSlugs,
  defaultCommunitySettings,
  defaultSiteLanguages,
  designSourceOf,
  designSources,
  everyoneViewer,
  type FolderAccess,
  foldersOver,
  formIdsIn,
  hasLockedBlocks,
  homeSlug,
  type ImportRedirect,
  importOldPath,
  inFolder,
  isCommunityPageSlug,
  isMembersPageSlug,
  isModePageSlug,
  isNewsletterPageSlug,
  isOverlaySlug,
  lessonAddress,
  localisedPath,
  nextLockLift,
  type OverlaySiteRulesInput,
  overlayLockedMessage,
  type Page,
  type PageBulk,
  type PageBulkResult,
  type PageContent,
  type PageCreate,
  type PageMeter,
  type PageMove,
  type PageRedirect,
  type PageScheduleAction,
  type PageSummary,
  type PageUpdate,
  type PublicPage,
  pageAlternates,
  pageHasAddress,
  pageLimits,
  pagePath,
  pageSlugSchema,
  passwordFolderOf,
  readPageAccess,
  reservedPaths,
  type SiteCodeInput,
  type SiteLanguagesInput,
  type SitePage,
  siteLanguage,
  siteParts,
  slugFromPath,
  slugInRenamedFolder,
  splitLanguage,
  starterPageContent,
  storePageSlugs,
  storiesAwaitingApproval,
  withMeterNote,
  withoutEditorKeys,
  withSampleComponents,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  ne,
  not,
  or,
  type SQL,
  type SQLWrapper,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { hashPassword } from "better-auth/crypto";
import { HTTPException } from "hono/http-exception";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import {
  installSampleComponents,
  readySampleComponents,
} from "../components/samples.js";
import { settleDeleted } from "../components/settle.js";
import {
  createLessonLocks,
  type LessonLockMap,
  type LessonLocks,
  lessonLockOf,
} from "../courses/locks.js";
import { copyName, runningExperimentIds } from "../experiments/service.js";
import { withoutSplitTests } from "../experiments/tree.js";
import {
  assertOverlaySettings,
  carriedOverlays,
  inPlaceOverlays,
  keepOverlayPause,
  overlayPages,
  overlaysInLanguage,
  publishedOverlays,
  type SiteFacts,
  withDiscountCodes,
  withoutStaleFacts,
} from "../overlays/site.js";
import {
  createFolderAccess,
  dropEmptyFolderAccess,
  renameFolderAccess,
} from "../paywalls/access.js";
import {
  anyLocks,
  lockOf,
  meterOpen,
  paywallsFor,
  sealTrees,
} from "../paywalls/site.js";
import { type DiscountLookup, usableDiscounts } from "../store/promos.js";
import {
  locks,
  type PageAllows,
  type PageGate,
  pagePasswordMatches,
} from "./gate.js";
import { refuseUnsafeLinks } from "./links.js";
import {
  publishedTemplateRow,
  templatePagesNow,
  templatePoint,
  templateRows,
} from "./template-patch.js";
import { recordFirstVersions, recordVersion } from "./versions.js";

type Row = typeof schema.pages.$inferSelect;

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
type FolderPasswords = ReadonlyMap<string, string>;
/** How long a server keeps the folders with a password before reading them again. */
const folderPasswordsTtl = 10_000;

const contentEditorRefusal = (message: string) =>
  new HTTPException(403, { message, cause: { code: contentEditorCode } });

/**
 * Refuses a content editor's pictures (PRD 83, part B) unless each is a
 * public image in the media library, not in its bin: not a PDF or a video
 * where a picture goes.
 */
async function refuseOutsidePictures(tx: Transaction, ids: string[]) {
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
async function refuseBeyondContent(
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
async function refuseBeyondContentPublish(
  tx: Transaction,
  current: Row & { content: Record<string, unknown> },
) {
  const { may, pictures } = contentEditorPublish(
    current,
    current.publishedAt ? current.published : null,
  );
  if (!may || current.agentDraftedAt !== null)
    throw contentEditorRefusal(contentEditorAdminPublishMessage);
  await refuseOutsidePictures(tx, pictures);
}

/**
 * The password a page asks for: its own, else the deepest folder's over it
 * (PRD 80, part H), else none.
 */
/** The earliest of some instants (ISO), or null when there are none. */
function earliest(instants: readonly (string | null | undefined)[]) {
  let first: string | null = null;
  for (const each of instants)
    if (each && (first === null || Date.parse(each) < Date.parse(first)))
      first = each;
  return first;
}

function gateIn(
  page: Pick<Row, "id" | "slug" | "passwordHash">,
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
function inFolderSql(
  column: SQLWrapper,
  folder: string | SQLWrapper,
  { inside = false } = {},
) {
  const prefix =
    typeof folder === "string" ? `${folder}/` : sql`${folder} || '/'`;
  const under = sql`starts_with(${column}, ${prefix})`;
  return inside ? under : sql`(${column} = ${folder} or ${under})`;
}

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

function summary(
  row: Row,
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

function detail(
  row: Row,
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
 * it has them. Its translations share them. A password-protected page (its
 * own password or its folder's) is always noindex, so it stays out of the
 * sitemap and `llms.txt` too.
 */
function pageSeo({ published }: Row, protectedPage: boolean) {
  return {
    ...(published?.shareImage ? { shareImage: published.shareImage } : {}),
    ...(published?.noindex || protectedPage ? { noindex: true } : {}),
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
    lessons = createLessonLocks(db),
    onPublished,
    siteFacts = {},
    discountCodes = usableDiscounts(db),
  }: {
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
  } = {},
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
   * The published screens and layouts of the forms in some content (PRD
   * 87): a link on a Thank you screen, or on a button between a form's
   * fields, can open an overlay as a page's can.
   */
  async function formScreensIn(contents: unknown[]): Promise<unknown[]> {
    const ids = [...formIdsIn(contents)].slice(0, 20);
    if (!ids.length) return [];
    const rows = await db
      .select({
        screens: schema.forms.publishedScreens,
        layout: schema.forms.publishedLayout,
      })
      .from(schema.forms)
      .where(
        and(inArray(schema.forms.id, ids), ne(schema.forms.status, "draft")),
      );
    return rows.flatMap((row) => [
      ...(row.screens && typeof row.screens === "object"
        ? Object.values(row.screens)
        : []),
      ...(row.layout && typeof row.layout === "object" ? [row.layout] : []),
    ]);
  }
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
  const gateFor = async (page: Pick<Row, "id" | "slug" | "passwordHash">) =>
    gateIn(page, page.passwordHash ? new Map() : await folderPasswords());
  /** The folders that set access (PRD 94), kept like the passwords. */
  const folderAccess = createFolderAccess(db);
  const pageDetail = async (row: Row) =>
    detail(row, await folderPasswords(), await folderAccess.read());
  /**
   * A folder exists while a page is inside it, so its password goes when
   * the last one leaves or is deleted: a page made there later is open
   * until someone asks for a password again. `slugs` are the addresses
   * pages left; only the folders over them are checked.
   */
  async function dropEmptyFolderPasswords(
    tx: Database | Transaction,
    slugs: string[],
  ) {
    const left = new Set(
      slugs.flatMap((slug) => foldersOver(slug).slice(0, -1)),
    );
    if (left.size === 0) return;
    await tx
      .delete(pageFolderPasswords)
      .where(
        and(
          inArray(pageFolderPasswords.folder, [...left]),
          sql`not exists (select 1 from ${pages} where ${inFolderSql(pages.slug, pageFolderPasswords.folder, { inside: true })})`,
        ),
      );
  }
  /**
   * Carries a renamed folder's password, and those of the folders inside
   * it, to the new name (PRD 80, part H). Refused when a password would
   * take another folder's place, or a page of the folder didn't move with
   * it and so would be left without its password.
   */
  async function renameFolderPasswords(
    tx: Transaction,
    actorId: string,
    { from, to }: { from: string; to: string },
  ) {
    const moving = await tx
      .select()
      .from(pageFolderPasswords)
      .where(inFolderSql(pageFolderPasswords.folder, from))
      .for("update");
    if (moving.length === 0) return;
    const [left] = await tx
      .select({ slug: pages.slug })
      .from(pages)
      .where(
        and(
          inFolderSql(pages.slug, from),
          not(inFolderSql(pages.slug, to)),
          // The home page is in no folder, so a "home" folder leaves it.
          ne(pages.slug, homeSlug),
        ),
      )
      .limit(1);
    if (left)
      throw new HTTPException(409, {
        message: `${pagePath(left.slug)} was added to ${pagePath(from)}/ since the list loaded. Reload and rename the folder again.`,
      });
    const renamed = moving.map((row) => ({
      ...row,
      folder: slugInRenamedFolder(row.folder, from, to),
      updatedBy: actorId,
      updatedAt: now(),
    }));
    const [clash] = await tx
      .select({ folder: pageFolderPasswords.folder })
      .from(pageFolderPasswords)
      .where(
        and(
          inArray(
            pageFolderPasswords.folder,
            renamed.map((row) => row.folder),
          ),
          not(inFolderSql(pageFolderPasswords.folder, from)),
        ),
      )
      .limit(1);
    if (clash)
      throw new HTTPException(409, {
        message: `${pagePath(clash.folder)}/ asks for its own password. Remove it, or ${pagePath(from)}/'s, before renaming.`,
      });
    await tx
      .delete(pageFolderPasswords)
      .where(inFolderSql(pageFolderPasswords.folder, from));
    await tx.insert(pageFolderPasswords).values(renamed);
  }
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
      /**
       * What a copy keeps of its page's settings (PRD 80, part G), or a
       * template of its saved ones (part H).
       */
      settings?: Partial<
        Pick<
          Row,
          | "headCode"
          | "shareImage"
          | "noindex"
          | "inSiteSearch"
          | "passwordHash"
          | "access"
        >
      >;
    } = {},
  ) {
    await checkAddress(input.slug);
    // However it arrives (an agent's draft, an import, a copy), a page's
    // links are checked as a save checks them.
    refuseUnsafeLinks(draft.content);
    await refuseUnsafeInstanceLinks(db, draft.content);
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
            // A template or copy holding an instance of a deleted
            // component starts with its layers (PRD 78).
            content: draft.content
              ? await settleDeleted(tx, draft.content, { savedBy: actorId })
              : starterPageContent(input.title),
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
    return pageDetail(row);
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
  /**
   * A publish or unpublish, by hand or on schedule, does what the page's
   * scheduled one of the same kind would have (PRD 81, part B), so that
   * one goes: a publish scheduled for Monday mustn't put the weekend's
   * edits live after Friday's publish by hand. A failed one goes too.
   */
  async function clearSchedule(
    tx: Database | Transaction,
    id: string,
    action: PageScheduleAction,
    cleared?: ScheduleCleared,
  ) {
    const { pageSchedules } = schema;
    const [gone] = await tx
      .delete(pageSchedules)
      .where(
        and(eq(pageSchedules.pageId, id), eq(pageSchedules.action, action)),
      )
      .returning({
        runAt: pageSchedules.runAt,
        failedAt: pageSchedules.failedAt,
      });
    if (gone)
      cleared?.({
        pageId: id,
        action,
        at: gone.runAt.toISOString(),
        failed: gone.failedAt !== null,
      });
  }
  // Visitors see the draft as it is now; later edits stay in the draft.
  // Each publish is kept as a version (PRD 81, part A). A scheduled publish
  // (part B) runs inside the transaction that holds its schedule.
  // `alongside` publishes more with it, in the same transaction: the draft
  // forms on it (PRD 88, part A), and `parts`, the components it publishes
  // (PRD 78), locked for that before anything else here reads them.
  async function publish(
    actorId: string,
    id: string,
    within?: Transaction,
    cleared?: ScheduleCleared,
    alongside?: PublishAlongside,
    parts: readonly string[] = [],
    // A content editor's publish (PRD 83, part B).
    contentOnly = false,
  ) {
    const work = async (tx: Transaction) => {
      const [found] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, id))
        .for("update");
      if (!found) throw notFound();
      // An instance of a deleted component goes live as plain layers, its
      // last published look (PRD 78), and the draft has them too. The
      // components it publishes are locked for writing here, in id order
      // with the ones it only shows: never read-locked first and then
      // asked for more, which two publishes of one would wait on forever.
      const current = {
        ...found,
        content: await settleDeleted(tx, found.content, { update: parts }),
      };
      // Checked on the draft as it would go live, against the live page.
      if (contentOnly) await refuseBeyondContentPublish(tx, current);
      assertStoriesApproved(current.content);
      // An overlay has its settings (PRD 79, part C).
      assertOverlaySettings(current.slug, current.content);
      await alongside?.(tx, current.content as PageContent);
      const at = now();
      const copy = publishedCopy(current, at);
      const [row] = await tx
        .update(pages)
        .set({
          ...copy,
          content: current.content,
          agentDraftedAt: null,
          updatedBy: actorId,
        })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      await recordVersion(tx, current, copy.published, { actorId, at });
      await clearSchedule(tx, id, "publish", cleared);
      await onPublished?.(tx, row, actorId);
      return row;
    };
    return within ? within.transaction(work) : db.transaction(work);
  }
  async function unpublish(
    actorId: string,
    id: string,
    within?: Transaction,
    cleared?: ScheduleCleared,
  ) {
    const work = async (tx: Transaction) => {
      const [row] = await tx
        .update(pages)
        .set({ published: null, publishedAt: null, updatedBy: actorId })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      await clearSchedule(tx, id, "unpublish", cleared);
      return row;
    };
    return within ? within.transaction(work) : db.transaction(work);
  }
  /**
   * Locks what deleting a page cascades to, before the delete, in the one
   * order every write that meets components takes rows in (a component's
   * delete and an overlay's rename too): the page, its translations, its
   * split tests, their variants, then its audiences, each by key. The
   * cascade on its own takes the variants before the translations, so a
   * component delete holding the translations and waiting on a variant
   * could wait in a circle with it.
   */
  async function lockForDelete(tx: Transaction, id: string) {
    const { experiments, experimentVariants, pageRules } = schema;
    await tx
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.id, id))
      .for("update");
    await tx
      .select({ language: pageTranslations.language })
      .from(pageTranslations)
      .where(eq(pageTranslations.pageId, id))
      .orderBy(pageTranslations.language)
      .for("update");
    const tests = (
      await tx
        .select({ id: experiments.id })
        .from(experiments)
        .where(eq(experiments.pageId, id))
        .orderBy(experiments.id)
        .for("update")
    ).map((test) => test.id);
    if (tests.length > 0)
      await tx
        .select({ id: experimentVariants.id })
        .from(experimentVariants)
        .where(inArray(experimentVariants.experimentId, tests))
        .orderBy(experimentVariants.id)
        .for("update");
    await tx
      .select({ id: pageRules.id })
      .from(pageRules)
      .where(
        tests.length > 0
          ? or(eq(pageRules.pageId, id), inArray(pageRules.experimentId, tests))
          : eq(pageRules.pageId, id),
      )
      .orderBy(pageRules.id)
      .for("update");
  }

  /**
   * `design`: a Designs tab deleting a design (PRD 155, part C; PRD 156,
   * part A2), which checks it may go and names the items moving to the
   * default in the delete's own transaction, with the page locked.
   */
  async function remove(
    id: string,
    { design }: { design?: (tx: Transaction) => Promise<void> } = {},
  ) {
    await db.transaction(async (tx) => {
      // The coming soon and maintenance pages (PRD 92) are what visitors
      // see while the site isn't live: edited, never deleted.
      const [found] = await tx
        .select({ slug: pages.slug })
        .from(pages)
        .where(eq(pages.id, id));
      if (found && isModePageSlug(found.slug))
        throw new HTTPException(400, {
          message:
            "The coming soon and maintenance pages can't be deleted. Edit them instead.",
        });
      // The store's pages show every product and category (PRD 93).
      // Designs says so itself (they're each kind's first design).
      if (
        found &&
        !design &&
        (Object.values(storePageSlugs) as string[]).includes(found.slug)
      )
        throw new HTTPException(400, {
          message:
            "The store's Product and Category pages can't be deleted. Edit them instead.",
        });
      // The courses' pages show every course (PRD 99). Designs says so
      // itself of the Course page (it's courses' first design, PRD 156).
      if (
        found &&
        !design &&
        (Object.values(coursePageSlugs) as string[]).includes(found.slug)
      )
        throw new HTTPException(400, {
          message:
            "The Course and Courses pages can't be deleted. Edit them instead.",
        });
      // The newsletter's pages show every post and the archive (PRD 100).
      if (found && isNewsletterPageSlug(found.slug))
        throw new HTTPException(400, {
          message:
            "The newsletter's Post and Archive pages can't be deleted. Edit them instead.",
        });
      // Members' home is every member's own page, and the Member's page
      // shows every member's profile (PRD 101).
      if (found && isMembersPageSlug(found.slug))
        throw new HTTPException(400, {
          message:
            "Members' home and the Member's page can't be deleted. Edit them instead.",
        });
      // The community's page shows every address under it (PRD 102).
      if (found && isCommunityPageSlug(found.slug))
        throw new HTTPException(400, {
          message: "The community's page can't be deleted. Edit it instead.",
        });
      // A design's events, products or categories move to the default
      // when it goes, and its Designs tab says which (PRD 155, part C;
      // PRD 156, part A2).
      const source = found && designSourceOf(found.slug);
      if (source && !design) {
        const { one, many, area } = designSources[source];
        throw new HTTPException(400, {
          message: `Delete ${one} designs in Admin → ${area} → Designs, which says which ${many} move to the default.`,
        });
      }
      if (found && design) await design(tx);
      await lockForDelete(tx, id);
      const [row] = await tx
        .delete(pages)
        .where(eq(pages.id, id))
        .returning({ slug: pages.slug });
      if (!row) throw notFound();
      // Its folder may have no pages left (PRD 80, part H).
      await dropEmptyFolderPasswords(tx, [row.slug]);
      await dropEmptyFolderAccess(tx, [row.slug]);
    });
    forgetFolderPasswords();
    folderAccess.forget();
    lessons.forget();
  }

  return {
    /** The site's languages, as Site settings has them. */
    languages,
    /**
     * Every page, and the folders with a password of their own (PRD 80,
     * part H). Overlays (PRD 79, part C) have their own list.
     */
    async list() {
      const [rows, folders, schedules, access] = await Promise.all([
        db
          .select()
          .from(pages)
          .where(not(overlayPages))
          .orderBy(desc(pages.updatedAt), pages.id),
        folderPasswords({ fresh: true }),
        db
          .select({
            pageId: schema.pageSchedules.pageId,
            action: schema.pageSchedules.action,
            runAt: schema.pageSchedules.runAt,
            failedAt: schema.pageSchedules.failedAt,
          })
          .from(schema.pageSchedules),
        folderAccess.read({ fresh: true }),
      ]);
      // What each page has scheduled (PRD 81, part B).
      const scheduled = new Map<string, NonNullable<PageSummary["schedule"]>>();
      for (const item of schedules) {
        const entry = scheduled.get(item.pageId) ?? {
          publishAt: null,
          unpublishAt: null,
          failed: false,
        };
        if (item.action === "publish")
          entry.publishAt = item.runAt.toISOString();
        else entry.unpublishAt = item.runAt.toISOString();
        if (item.failedAt) entry.failed = true;
        scheduled.set(item.pageId, entry);
      }
      return {
        pages: rows.map((row) => {
          const schedule = scheduled.get(row.id);
          return {
            ...summary(row, folders, access),
            ...(schedule ? { schedule } : {}),
          };
        }),
        folderPasswords: [...folders.keys()],
      };
    },
    async get(id: string) {
      return pageDetail(await find(id));
    },
    create,
    /**
     * Saves the draft. `byPerson` marks an edit from the admin, which clears
     * "Drafted by an agent"; agents' writes leave it.
     *
     * `inside` is for a save that has work of its own to do in the same
     * transaction (a version being restored, versions.ts): `first` runs
     * before the page is locked and gives what to save in place of
     * `input`, which has passed this save's link checks (it may change
     * what `input` holds, never add a link); `last` runs once the draft is
     * written, with the row as saved. Either throwing undoes the save.
     */
    async update(
      actorId: string,
      id: string,
      { baseUpdatedAt, ...input }: PageUpdate,
      {
        byPerson = false,
        contentOnly = false,
        inside,
      }: {
        byPerson?: boolean;
        /**
         * A content editor's save (PRD 83, part B): refused unless it
         * changes only words and pictures in the draft it replaces.
         */
        contentOnly?: boolean;
        inside?: {
          first?: (
            tx: Transaction,
            input: Omit<PageUpdate, "baseUpdatedAt">,
          ) => Promise<Omit<PageUpdate, "baseUpdatedAt">>;
          last?: (tx: Transaction, saved: Row) => Promise<void>;
        };
      } = {},
    ) {
      await checkAddress(input.slug);
      // Every write of a page's tree, the editor's and an agent tool's
      // alike, refuses a link the site doesn't allow.
      refuseUnsafeLinks(input.content);
      await refuseUnsafeInstanceLinks(db, input.content);
      let moved = false;
      const [row] = await withSlugCheck(() =>
        db.transaction(async (tx) => {
          if (inside?.first) input = await inside.first(tx, input);
          const [before] = await tx
            .select({
              slug: pages.slug,
              publishedAt: pages.publishedAt,
              updatedAt: pages.updatedAt,
              // An overlay's stored settings, for its paused state.
              overlay: sql<unknown>`${pages.content} #> '{ROOT,props,overlay}'`,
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
          // A content editor's, against the draft it replaces: after the
          // check above, so a draft that moved underneath reads as that,
          // not as their change.
          if (contentOnly) await refuseBeyondContent(tx, id, input);
          // An instance of a deleted component (an old version restored,
          // an editor open from before the delete) is saved as plain
          // layers, never put back (PRD 78).
          if (input.content)
            input.content = await settleDeleted(tx, input.content, {
              savedBy: actorId,
            });
          // Pause and Resume (PRD 88, part C) own an overlay's paused
          // state: a save from an editor opened before either keeps it.
          if (input.content)
            input.content = keepOverlayPause(
              before.slug,
              before.overlay,
              input.content,
            );
          // An overlay can't hold a Locked block (PRD 94), known by its
          // address: content sent without its settings is refused too.
          if (
            input.content &&
            isOverlaySlug(before.slug) &&
            hasLockedBlocks(input.content)
          )
            throw new HTTPException(400, { message: overlayLockedMessage });
          moved = input.slug !== undefined && input.slug !== before.slug;
          // The header, footer and not-found page are found by their
          // slugs: none of them moves, and no page takes their place.
          if (moved && !pageHasAddress(before.slug))
            throw new HTTPException(400, {
              message:
                "The header, footer and not-found page keep their addresses.",
            });
          if (moved && input.slug && !pageHasAddress(input.slug))
            throw new HTTPException(400, {
              message: `${pagePath(input.slug)} is kept for the header, footer, not-found page and overlays.`,
            });
          if (moved && (await lessonAmong(tx, [id])))
            throw new HTTPException(400, { message: lessonsMove });
          if (moved && input.slug) {
            // The new address is this page's now, not an old one's.
            await tx
              .delete(pageRedirects)
              .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
            await keepOldAddresses(tx, [{ ...before, id }]);
          }
          const saved = await tx
            .update(pages)
            .set({
              ...input,
              ...(byPerson ? { agentDraftedAt: null } : {}),
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(eq(pages.id, id))
            .returning();
          // Its old folder may have no pages left (PRD 80, part H).
          if (moved) {
            await dropEmptyFolderPasswords(tx, [before.slug]);
            await dropEmptyFolderAccess(tx, [before.slug]);
          }
          if (saved[0] && inside?.last) await inside.last(tx, saved[0]);
          return saved;
        }),
      );
      if (!row) throw notFound();
      if (moved) {
        forgetFolderPasswords();
        folderAccess.forget();
      }
      return pageDetail(row);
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
    /**
     * `within` runs it inside a scheduled publish's transaction (PRD 81,
     * part B); `cleared` hears of the scheduled publish it replaced;
     * `alongside` publishes more in the same transaction (PRD 88, part A).
     */
    async publish(
      actorId: string,
      id: string,
      {
        within,
        cleared,
        alongside,
        components = [],
        contentOnly = false,
      }: {
        within?: Transaction;
        cleared?: ScheduleCleared;
        alongside?: PublishAlongside;
        /** The components `alongside` publishes with it (PRD 78). */
        components?: readonly string[];
        /**
         * A content editor's publish (PRD 83, part B): refused unless the
         * page is live and its draft differs only in words and pictures.
         */
        contentOnly?: boolean;
      } = {},
    ) {
      return pageDetail(
        await publish(
          actorId,
          id,
          within,
          cleared,
          alongside,
          components,
          contentOnly,
        ),
      );
    },
    async unpublish(
      actorId: string,
      id: string,
      {
        within,
        cleared,
      }: { within?: Transaction; cleared?: ScheduleCleared } = {},
    ) {
      return pageDetail(await unpublish(actorId, id, within, cleared));
    },
    remove,
    /**
     * One action on several pages, each on its own (PRD 80, part G): one
     * failing leaves the rest done.
     */
    async bulk(
      actorId: string,
      { ids, action }: PageBulk,
      { cleared }: { cleared?: ScheduleCleared } = {},
    ): Promise<PageBulkResult> {
      const result: PageBulkResult = { done: [], failed: [] };
      for (const id of new Set(ids)) {
        try {
          if (action === "delete") await remove(id);
          else if (action === "publish")
            await publish(actorId, id, undefined, cleared);
          else await unpublish(actorId, id, undefined, cleared);
          result.done.push(id);
        } catch (error) {
          if (!(error instanceof HTTPException)) throw error;
          result.failed.push({ id, message: error.message });
        }
      }
      return result;
    },
    /**
     * New addresses for several pages in one go, all or none (PRD 80, part
     * G): into a folder, or a folder renamed. Pages may trade addresses. A
     * renamed folder's password goes with it, and a folder left without
     * pages loses its own (part H).
     */
    async move(
      actorId: string,
      { moves, folder }: PageMove,
      {
        lessons: movingLessons = false,
      }: {
        /** A course's new address moves its lessons (PRD 99). */
        lessons?: boolean;
      } = {},
    ) {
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
          message: `${pagePath(kept)} is kept for the header, footer, not-found page and overlays.`,
        });
      for (const slug of slugs) await checkAddress(slug);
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
          if (!movingLessons && (await lessonAmong(tx, ids)))
            throw new HTTPException(400, { message: lessonsMove });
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
          const moved = await tx
            .update(pages)
            .set({
              slug: sql`case ${pages.id} ${to} end`,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(inArray(pages.id, ids))
            .returning();
          if (folder) await renameFolderPasswords(tx, actorId, folder);
          // A folder's access goes with it too (PRD 94).
          if (folder) await renameFolderAccess(tx, actorId, folder, now());
          await dropEmptyFolderPasswords(
            tx,
            before.map((row) => row.slug),
          );
          await dropEmptyFolderAccess(
            tx,
            before.map((row) => row.slug),
          );
          return moved;
        }),
      );
      // Read again: a renamed folder's password went with it, and an
      // emptied one's is gone.
      folderAccess.forget();
      const [folders, access] = await Promise.all([
        folderPasswords({ fresh: true }),
        folderAccess.read({ fresh: true }),
      ]);
      return {
        pages: rows.map((row) => summary(row, folders, access)),
        folderPasswords: [...folders.keys()],
      };
    },
    /**
     * A new draft with the page's draft: its words, sections, head code,
     * share image, search settings and password. Translations, tests (a
     * section under test keeps its original) and the published copy stay
     * with the original.
     */
    async duplicate(actorId: string, id: string) {
      const source = await find(id);
      if (await lessonAmong(db, [id]))
        throw new HTTPException(400, {
          message: "Add a lesson to its course in Admin → Courses instead.",
        });
      const designSource = designSourceOf(source.slug);
      if (designSource) {
        const { one, area } = designSources[designSource];
        throw new HTTPException(400, {
          message: `Duplicate ${one} designs in Admin → ${area} → Designs, so the copy is a design too.`,
        });
      }
      if (!pageHasAddress(source.slug))
        throw new HTTPException(400, {
          message: "The header, footer and not-found page can't be copied.",
        });
      // A copy that lands outside the folder whose password the page asks
      // for (/blog's copy is /blog-copy) keeps that password as its own,
      // so a duplicate never opens what the page kept private (PRD 80,
      // part H).
      const folderGate = source.passwordHash ? null : await gateFor(source);
      const passwordHash = (slug: string) =>
        folderGate && !inFolder(slug, folderGate.id)
          ? folderGate.passwordHash
          : source.passwordHash;
      // Who gets in (PRD 94) is kept the same way: the page's own setting,
      // or, for a copy that lands outside the folder whose access the page
      // follows, that folder's as its own.
      const followed = readPageAccess(source.access)
        ? null
        : await (async () => {
            const folders = await folderAccess.read();
            const folder = foldersOver(source.slug)
              .reverse()
              .find((each) => folders.has(each));
            return folder ? { folder, access: folders.get(folder) } : null;
          })();
      const access = (slug: string) =>
        followed && !foldersOver(slug).includes(followed.folder)
          ? followed.access
          : source.access;
      // Room for "-copy-99" within an address's 200 characters.
      const trimmed = source.slug
        .replace(/-copy(?:-\d+)?$/, "")
        .slice(0, 190)
        .replace(/[-/]+$/, "");
      // A page kept at an address reserved since (/shop/sale, PRD 93) is
      // copied to the top level (/sale-copy): a new page can't go there.
      const base = pageSlugSchema.safeParse(`${trimmed}-copy`).success
        ? trimmed
        : (trimmed.split("/").at(-1) ?? trimmed);
      if (!pageSlugSchema.safeParse(`${base}-copy`).success)
        throw new HTTPException(400, {
          message: `The app uses ${pagePath(trimmed)}'s address, so it can't be copied. Move it first.`,
        });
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
              content: withoutSplitTests(source.content as PageContent),
              settings: {
                headCode: source.headCode,
                shareImage: source.shareImage,
                noindex: source.noindex,
                inSiteSearch: source.inSiteSearch,
                passwordHash: passwordHash(slug),
                access: access(slug),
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
      const [rows, folders, copies, access, cachedLocks] = await Promise.all([
        db.select().from(pages),
        folderPasswords(),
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
        folderAccess.read(),
        lessons.read(),
      ]);
      const lessonLocks = await lessons.of(rows, cachedLocks);
      const byPage = new Map<string, typeof copies>();
      for (const copy of copies)
        if (copy.published)
          byPage.set(copy.pageId, [...(byPage.get(copy.pageId) ?? []), copy]);
      const order = (language: string) =>
        site.languages.indexOf(language as never);
      // Every published tree of a row: its own and its translations'.
      const treesOf = (row: Row) => [
        (row.published as Published | null)?.content,
        ...(byPage.get(row.id) ?? []).map(
          (copy) => (copy.published as Published).content,
        ),
      ];
      // A Locked block in the header or footer, in any language, decides
      // what a visitor sees on every page (PRD 94).
      const partsLock = rows.some(
        (row) =>
          (row.slug === siteParts.header || row.slug === siteParts.footer) &&
          anyLocks(null, treesOf(row)),
      );
      // When an early-access lock in the header or footer lifts (part B).
      const at = now();
      const partsLift = nextLockLift(
        rows
          .filter(
            (row) =>
              row.slug === siteParts.header || row.slug === siteParts.footer,
          )
          .flatMap(treesOf),
        at,
      );
      return rows
        .filter(
          (row) => row.published && row.publishedAt && pageHasAddress(row.slug),
        )
        .map((row) => {
          // Members-only content (PRD 94): search, the sitemap's readers and
          // the llms files get what everyone sees, never what's locked.
          const lock = pageLock(row, access, lessonLocks);
          // A lesson that isn't a free preview (PRD 99) isn't indexed.
          const lesson = lessonLockOf(row, lessonLocks);
          const asEveryone = (content: PageContent) =>
            sealTrees(everyoneViewer, lock, [content])
              .contents[0] as PageContent;
          const translations = (byPage.get(row.id) ?? [])
            .sort((a, b) => order(a.language) - order(b.language))
            .map((copy) => ({
              language: copy.language,
              title: (copy.published as Published).title,
              description: (copy.published as Published).description,
              content: asEveryone(
                (copy.published as Published).content as PageContent,
              ),
              updatedAt: (copy.publishedAt as Date).toISOString(),
            }));
          // Its own password or its folder's (PRD 80, parts C and H).
          const asksForPassword = gateIn(row, folders) !== null;
          const own = publicPage(row);
          return {
            ...own,
            content: asEveryone(own.content),
            // Whether a lock decides what a visitor sees here: its own or
            // its folder's, or a Locked block on it, in a translation of
            // it, or in the header or footer.
            locked: partsLock || anyLocks(lock, treesOf(row)),
            // Part B: whether its lock lets visitors use a free read, and
            // the next moment an early-access lock on it lifts (its own or
            // its folder's, a Locked block's, the header's or footer's),
            // when what's kept of it must be read again.
            metered: !!lock?.rule && lock.meter === true && !lesson,
            lifts: earliest([
              lock?.opensAt ?? null,
              nextLockLift(treesOf(row), at),
              partsLift,
            ]),
            ...pageSeo(row, asksForPassword || lesson !== undefined),
            asksForPassword,
            // Its translations too (PRD 80, part F). A draft course's
            // lessons (PRD 99) aren't found either.
            inSiteSearch:
              row.published?.inSiteSearch !== false && !lesson?.hidden,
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
        orDefault = false,
        allows,
        viewer,
        meter,
        productId = null,
      }: {
        language?: string | null;
        // A system page shown in a language it isn't translated into (a
        // course's page, PRD 99 part C2): its default copy, with the
        // header and footer in the language where they have it.
        orDefault?: boolean;
        // The product the store's product page shows (PRD 93, part D2), so
        // that product's own page test runs on it.
        productId?: string | null;
        // Whether this visitor may see a password-protected page (PRD 80,
        // part C). Without it, none may.
        allows?: PageAllows;
        // Who's looking, asked only when something on the page is locked
        // (PRD 94), with whether a lock asks for an email. Without it,
        // they're seen as everyone: signed out.
        viewer?: (needs?: { email?: boolean }) => Promise<AccessViewer>;
        // Free reads (PRD 94, part B): asked, with the page's id, only when
        // its lock allows one and doesn't pass the visitor. Uses a read on
        // it, or says they're used up; null when the meter doesn't apply
        // (a bot, an admin, free reads off). Without it, nobody gets one.
        meter?: (target: string) => Promise<PageMeter | null>;
      } = {},
    ): Promise<SitePage> {
      if (slug === siteParts.header || slug === siteParts.footer)
        throw notFound();
      const [rows, site, folders, access, cachedLocks] = await Promise.all([
        db
          .select()
          .from(pages)
          .where(
            inArray(pages.slug, [slug, siteParts.header, siteParts.footer]),
          ),
        languages(),
        folderPasswords(),
        folderAccess.read(),
        lessons.read(),
      ]);
      const lessonLocks = await lessons.of(rows, cachedLocks);
      const find = (wanted: string) =>
        rows.find((row) => row.slug === wanted && row.published);
      const page = find(slug);
      if (!page) throw notFound();
      if (language && !site.languages.includes(language as never))
        throw notFound();
      const addressed = pageHasAddress(slug);
      const published = isNotNull(pageTranslations.publishedAt);
      // Its own password or its folder's (PRD 80, parts C and H).
      const gate = gateIn(page, folders);
      const [translated, copies, locked, overlayRows] = await Promise.all([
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
        locks(gate, allows),
        // In the page's language where they're translated (PRD 88, part C).
        publishedOverlays(db)
          .then((rows) => overlaysInLanguage(db, rows, language))
          .then((rows) => withDiscountCodes(rows, discountCodes)),
      ]);
      const inLanguage = (row: Row) => {
        const copy = copies.find((item) => item.pageId === row.id);
        return copy?.published ? { ...row, ...copy } : null;
      };
      const shown = language
        ? (inLanguage(page) ?? (orDefault ? page : null))
        : page;
      if (!shown) throw notFound();
      // The header and footer, in the page's language where they have it.
      const parts = [find(siteParts.header), find(siteParts.footer)];
      const [unsealedHeader = null, unsealedFooter = null] = parts.map((row) =>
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
      // Members-only content (PRD 94): what this visitor doesn't pass is
      // cut out of the page (its own lock or its folder's, and its Locked
      // blocks) and the header and footer, before anything reads them.
      const unsealed = publicPage(shown);
      const lock = addressed ? pageLock(page, access, lessonLocks) : null;
      const trees = [
        unsealed.content,
        unsealedHeader?.content,
        unsealedFooter?.content,
      ];
      const paywalled = anyLocks(lock, trees);
      const who =
        paywalled && !locked
          ? ((await viewer?.({ email: asksForEmail(lock, trees) })) ??
            everyoneViewer)
          : everyoneViewer;
      // Free reads (part B): a read opens the lock as for a member, with a
      // note where its paywall would be.
      const { read } = locked
        ? { read: null }
        : await meterOpen(lock, who, meter && (() => meter(page.id)));
      const sealing = sealTrees(
        who,
        locked || read?.opened ? null : lock,
        trees,
        now(),
      );
      const sealed = locked ? [] : sealing.sealed;
      const [openedContent, headerContent, footerContent] = sealing.contents;
      const sealedContent =
        read?.opened && lock
          ? withMeterNote(openedContent as PageContent, lock)
          : openedContent;
      const header = unsealedHeader && {
        ...unsealedHeader,
        content: headerContent as PageContent,
      };
      const footer = unsealedFooter && {
        ...unsealedFooter,
        content: footerContent as PageContent,
      };
      const paywalls = await paywallsFor(db, sealed, overlayRows);
      const paywallParts = {
        ...(paywalled
          ? {
              paywalled: true,
              signedIn: who.signedIn,
              timeZone: site.timeZone || "UTC",
            }
          : {}),
        ...(paywalls.length ? { paywalls } : {}),
        ...(read ? { meter: read } : {}),
      };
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
      const shownPage = {
        ...unsealed,
        content: sealedContent as PageContent,
        // A lesson that isn't a free preview (PRD 99) isn't indexed.
        ...pageSeo(
          page,
          gate !== null || lessonLockOf(page, lessonLocks) !== undefined,
        ),
      };
      // In-place overlays (PRD 95): the page draws each where it sits, in
      // whichever version of the page the visitor gets.
      // Not those with stale news or no count to show (PRD 95, part B).
      const shownOverlays = await withoutStaleFacts(
        overlayRows,
        siteFacts,
        now(),
      );
      const inPlace = addressed
        ? inPlaceOverlays(shownOverlays, slug, site.overlayRules?.order ?? [])
        : [];
      const inPlaceParts = inPlace.length ? { inPlace } : {};
      // Highest priority first, with the site-wide rules (PRD 88, part B).
      const carry = (contents: unknown[]) =>
        carriedOverlays(
          shownOverlays,
          slug,
          contents,
          site.overlayRules?.order ?? [],
        );
      const overlayRules = {
        quiet: site.overlayRules?.quiet ?? "off",
        minutes: site.overlayRules?.minutes ?? 10,
        timeZone: site.timeZone ?? "UTC",
      } as const;
      // Overlays it shows, or that a link on it opens (PRD 79, part C),
      // its forms' screens and layouts included (PRD 87).
      const shownContents = [
        shownPage.content,
        header?.content,
        footer?.content,
        ...inPlace.map((overlay) => overlay.content),
      ];
      const contents = overlayRows.length
        ? [
            ...shownContents,
            ...(await formScreensIn([
              ...shownContents,
              ...carry(shownContents).map((overlay) => overlay.content),
            ])),
          ]
        : shownContents;
      if (language) {
        const overlays = carry(contents);
        return {
          ...pageCode,
          page: shownPage,
          header,
          footer,
          experiments: [],
          personalised: false,
          ...localised,
          ...(overlays.length ? { overlays, overlayRules } : {}),
          ...paywallParts,
          ...inPlaceParts,
        };
      }
      const [experiments, rules] = await Promise.all([
        // Ids only, so the response stays the same for every visitor. A
        // section under test inside an overlay counts too.
        // A section under test in a paywall counts too (PRD 94).
        runningExperimentIds(
          db,
          page.id,
          [
            ...contents,
            ...carry(contents).map((overlay) => overlay.content),
            ...paywalls.map((paywall) => paywall.content),
          ],
          productId,
        ),
        // Its audiences' content matters only with overlays to find in it.
        overlayRows.length
          ? db
              .select({ content: schema.pageRules.content })
              .from(schema.pageRules)
              .where(eq(schema.pageRules.pageId, page.id))
          : db
              .select({ content: sql<null>`null` })
              .from(schema.pageRules)
              .where(eq(schema.pageRules.pageId, page.id))
              .limit(1),
      ]);
      // A test's variant or an audience's content can link an overlay too.
      const variants =
        experiments.length && overlayRows.length
          ? await db
              .select({ content: schema.experimentVariants.content })
              .from(schema.experimentVariants)
              .where(
                inArray(schema.experimentVariants.experimentId, experiments),
              )
          : [];
      const overlays = carry([
        ...contents,
        ...variants.map((row) => row.content),
        ...rules.map((row) => row.content),
      ]);
      return {
        ...localised,
        ...pageCode,
        ...(overlays.length ? { overlays, overlayRules } : {}),
        page: shownPage,
        header,
        footer,
        experiments,
        personalised: rules.length > 0,
        ...paywallParts,
        ...inPlaceParts,
      };
    },
    /**
     * The other trees a published page can show a visitor in place of its
     * own: its running tests' variants and its audiences' content, as
     * everyone sees them (Locked blocks cut out). The glossary reads their
     * terms (PRD 96), so a variant's mentions link too.
     */
    async alternateContents(slug: string, experiments: readonly string[]) {
      const [variants, rules] = await Promise.all([
        experiments.length
          ? db
              .select({ content: schema.experimentVariants.content })
              .from(schema.experimentVariants)
              .where(
                inArray(schema.experimentVariants.experimentId, [
                  ...experiments,
                ]),
              )
          : [],
        db
          .select({ content: schema.pageRules.content })
          .from(schema.pageRules)
          .innerJoin(pages, eq(pages.id, schema.pageRules.pageId))
          .where(eq(pages.slug, slug)),
      ]);
      return sealTrees(
        everyoneViewer,
        null,
        [...variants, ...rules].map((row) => row.content as PageContent | null),
      ).contents.filter((content): content is PageContent => Boolean(content));
    },
    /**
     * The page slug and language at a public address (`/fr/pricing` is the
     * French pricing page, PRD 54), or null when it can't be a page's.
     */
    async address(path: string) {
      const at = splitLanguage(path, (await languages()).languages);
      const slug = pageSlugSchema.safeParse(slugFromPath(at.path));
      if (slug.success) return { slug: slug.data, language: at.language };
      // A page made before the app reserved its address (the store's /shop
      // and /products, PRD 93) keeps answering there, in front of whatever
      // took the address since. Only one that has an address of its own:
      // never the header, an overlay or a system page.
      const kept = anyPageSlugSchema.safeParse(slugFromPath(at.path));
      if (!kept.success || !pageHasAddress(kept.data)) return null;
      const [row] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.slug, kept.data))
        .limit(1);
      return row ? { slug: kept.data, language: at.language } : null;
    },
    /**
     * Whether the page with this slug is published, a system page without
     * an address of its own included (the Booking type page, PRD 156 D).
     */
    async isPublished(slug: string) {
      const [row] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.slug, slug), isNotNull(pages.publishedAt)))
        .limit(1);
      return !!row;
    },
    /**
     * What the published page with this slug asks for, if anything (PRD 80,
     * parts C and H).
     */
    gate,
    gateFor,
    /** Forgets the folders with a password, after an admin change elsewhere. */
    forgetFolderPasswords,
    /** The folders that set access (PRD 94). */
    folderAccess,
    /**
     * A page's lock (its own or its folder's) by id or slug, for answers
     * outside the page's own: a test's variant, an audience's content, a
     * preview. Null when it's open or there's no such page.
     */
    async lockOf(where: { id: string } | { slug: string }) {
      const [[row], access, cachedLocks] = await Promise.all([
        db
          .select({ id: pages.id, slug: pages.slug, access: pages.access })
          .from(pages)
          .where(
            "id" in where ? eq(pages.id, where.id) : eq(pages.slug, where.slug),
          ),
        folderAccess.read(),
        lessons.read(),
      ]);
      if (!row) return null;
      return pageLock(row, access, await lessons.of([row], cachedLocks));
    },
    /** Courses' lessons' locks (PRD 99), to forget after a course's change. */
    lessons,
    /**
     * The locks still closed for this viewer at a page's address (PRD 94):
     * the page as published in its language, with its own lock or its
     * folder's, and the header and footer, sealed as `site` seals them.
     * Node ids, `locked-page` for the page's own; hidden blocks count.
     */
    async closedLocks(
      slug: string,
      {
        language = null,
        viewer,
      }: { language?: string | null; viewer: AccessViewer },
    ): Promise<string[]> {
      if (!pageHasAddress(slug)) return [];
      const [rows, access, cachedLocks] = await Promise.all([
        db
          .select({
            id: pages.id,
            slug: pages.slug,
            access: pages.access,
            published: pages.published,
          })
          .from(pages)
          .where(
            inArray(pages.slug, [slug, siteParts.header, siteParts.footer]),
          ),
        folderAccess.read(),
        lessons.read(),
      ]);
      const page = rows.find((row) => row.slug === slug && row.published);
      if (!page) return [];
      const lessonLocks = await lessons.of(rows, cachedLocks);
      const copies = language
        ? await db
            .select({
              pageId: pageTranslations.pageId,
              published: pageTranslations.published,
            })
            .from(pageTranslations)
            .where(
              and(
                inArray(
                  pageTranslations.pageId,
                  rows.map((row) => row.id),
                ),
                eq(pageTranslations.language, language),
                isNotNull(pageTranslations.publishedAt),
              ),
            )
        : [];
      // In the language where it's translated; the page must be.
      const contentOf = (row: (typeof rows)[number], own: boolean) => {
        const copy = copies.find((item) => item.pageId === row.id);
        const published = (copy?.published ??
          (own && language ? null : row.published)) as Published | null;
        return (published?.content ?? null) as PageContent | null;
      };
      const part = (wanted: string) => {
        const row = rows.find((item) => item.slug === wanted);
        return row ? contentOf(row, false) : null;
      };
      const content = contentOf(page, true);
      if (!content) return [];
      const { sealed, hidden } = sealTrees(
        viewer,
        pageLock(page, access, lessonLocks),
        [content, part(siteParts.header), part(siteParts.footer)],
      );
      return [...sealed.map((lock) => lock.node), ...hidden];
    },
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
      // Design pages (events, products, categories, courses) can, locking
      // every item drawn with them.
      if (!pageHasAddress(found.slug) && !designSourceOf(found.slug))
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
      return pageDetail(row);
    },
    /**
     * Sets a folder's password (PRD 80, part H), or removes it with null.
     * Every page in the folder asks for it, unless it has its own or a
     * folder inside has one. Not a draft: it takes effect at once, and
     * changing it signs every visitor out.
     */
    async setFolderPassword(
      actorId: string,
      folder: string,
      password: string | null,
    ) {
      if (password === null) {
        await db
          .delete(pageFolderPasswords)
          .where(eq(pageFolderPasswords.folder, folder));
        forgetFolderPasswords();
        return;
      }
      const passwordHash = await hashPassword(password);
      await db.transaction(async (tx) => {
        const [inside] = await tx
          .select({ id: pages.id })
          .from(pages)
          .where(inFolderSql(pages.slug, folder, { inside: true }))
          .limit(1)
          .for("share");
        if (!inside)
          throw new HTTPException(404, {
            message: `No pages are in ${pagePath(folder)}/ any more. Reload the list.`,
          });
        const at = now();
        await tx
          .insert(pageFolderPasswords)
          .values({ folder, passwordHash, updatedBy: actorId, updatedAt: at })
          .onConflictDoUpdate({
            target: pageFolderPasswords.folder,
            set: { passwordHash, updatedBy: actorId, updatedAt: at },
          });
      });
      forgetFolderPasswords();
    },
    /**
     * What the page with this slug asks for, when the password is right: its
     * own, or its folder's, whose cookie then opens every page that asks for
     * it.
     */
    async unlock(slug: string, password: string): Promise<PageGate | null> {
      const found = await gate(slug);
      return found && (await pagePasswordMatches(found, password))
        ? found
        : null;
    },
    /**
     * Adds the site template's pages, published, or only those with the
     * slugs in `only` (the store's system pages, PRD 93). Pages whose
     * address is already taken are left alone, so it never overwrites
     * anyone's work, and so are those in `leave` (a showcase whose form
     * can't be added, PRD 106). The whole template comes with its sample
     * components (PRD 78, part A2), which the about page's cards are
     * instances of: a missing one is added first, never one an admin
     * deleted, each add or update audited as the admin (`actorEmail`) in the
     * same transaction, and a page holds instances only of the ones whose
     * live copy is the template's. An older template's copy used on pages
     * that aren't the template's now is kept if the template's drops
     * something it had (`used`).
     */
    async installTemplate(
      actorId: string,
      {
        only,
        actorEmail = "",
        leave = [],
      }: {
        only?: readonly string[];
        actorEmail?: string;
        leave?: readonly string[];
      } = {},
    ) {
      const at = now();
      const template = only
        ? templateRows().filter((page) => only.includes(page.slug))
        : templateRows();
      const chosen = template.filter((page) => !leave.includes(page.slug));
      const left = template
        .filter((page) => leave.includes(page.slug))
        .map((page) => page.slug);
      if (!chosen.length)
        return {
          created: [],
          skipped: left,
          components: [],
          updated: [],
          used: [],
        };
      const rowsFor = (ready: ReadonlySet<string>) =>
        chosen.map((page) => ({
          ...publishedTemplateRow(
            { ...page, content: withSampleComponents(page.content, ready) },
            at,
          ),
          updatedBy: actorId,
        }));
      const { created, components, updated, used } = await db.transaction(
        async (tx) => {
          const samples = only
            ? {
                ready: await readySampleComponents(tx),
                added: [],
                updated: [],
                kept: [],
              }
            : await installSampleComponents(tx, {
                apply: true,
                at,
                actorId,
                // Pages it doesn't write: only those that are the
                // template's now already fit its components.
                owned: await templatePagesNow(tx),
                audit: {
                  actorId,
                  actorEmail,
                  details: { templateInstall: true, templatePoint },
                },
              });
          // An address, or a showcase's id, that's taken stays as it is.
          const inserted = await tx
            .insert(pages)
            .values(rowsFor(samples.ready))
            .onConflictDoNothing()
            .returning({
              id: pages.id,
              slug: pages.slug,
              published: pages.published,
            });
          // Published as they're added: each starts its history (PRD 81).
          await recordFirstVersions(tx, inserted, { actorId, at });
          return {
            created: inserted,
            components: samples.added,
            updated: samples.updated,
            used: samples.kept.flatMap((kept) =>
              kept.reason === "used"
                ? [{ name: kept.name, places: kept.places ?? [] }]
                : [],
            ),
          };
        },
      );
      return {
        created: created.map((row) => row.slug),
        skipped: [
          ...chosen
            .map((page) => page.slug)
            .filter((slug) => !created.some((row) => row.slug === slug)),
          ...left,
        ],
        /** The sample components it added, by name. */
        components,
        /** The older copies of them it brought up to the template, by name. */
        updated,
        /**
         * Older copies it left alone, used on the site's own pages (named),
         * which the template's copy would have broken.
         */
        used,
      };
    },
  };
}
export type Pages = ReturnType<typeof createPages>;
