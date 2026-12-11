import {
  type AccessViewer,
  designSourceOf,
  foldersOver,
  homeSlug,
  type PageContent,
  pageHasAddress,
  pagePath,
  siteParts,
  slugInRenamedFolder,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  ne,
  not,
  sql,
  type Transaction,
} from "@repo/db";
import { hashPassword } from "better-auth/crypto";
import { HTTPException } from "hono/http-exception";
import { sealTrees } from "../paywalls/site.js";
import { type PageGate, pagePasswordMatches } from "./gate.js";
import {
  inFolderSql,
  notFound,
  type PagesRuntime,
  type Published,
} from "./service-shared.js";

export function createPagesAccess(runtime: PagesRuntime) {
  const {
    db,
    pages,
    pageTranslations,
    pageFolderPasswords,
    now,
    lessons,
    pageLock,
    forgetFolderPasswords,
    folderAccess,
    pageDetail,
    gate,
  } = runtime;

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

  /**
   * A page's lock (its own or its folder's) by id or slug, for answers
   * outside the page's own: a test's variant, an audience's content, a
   * preview. Null when it's open or there's no such page.
   */
  async function lockOf(where: { id: string } | { slug: string }) {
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
  }

  /**
   * The locks still closed for this viewer at a page's address (PRD 94):
   * the page as published in its language, with its own lock or its
   * folder's, and the header and footer, sealed as `site` seals them.
   * Node ids, `locked-page` for the page's own; hidden blocks count.
   */
  async function closedLocks(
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
        .where(inArray(pages.slug, [slug, siteParts.header, siteParts.footer])),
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
  }

  /**
   * Sets the page's password (PRD 80, part C), or removes it with null.
   * Not a draft change: it takes effect at once, and changing it signs
   * every visitor out.
   */
  async function setPassword(
    actorId: string,
    id: string,
    password: string | null,
  ) {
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
  }

  /**
   * Sets a folder's password (PRD 80, part H), or removes it with null.
   * Every page in the folder asks for it, unless it has its own or a
   * folder inside has one. Not a draft: it takes effect at once, and
   * changing it signs every visitor out.
   */
  async function setFolderPassword(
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
  }

  /**
   * What the page with this slug asks for, when the password is right: its
   * own, or its folder's, whose cookie then opens every page that asks for
   * it.
   */
  async function unlock(
    slug: string,
    password: string,
  ): Promise<PageGate | null> {
    const found = await gate(slug);
    return found && (await pagePasswordMatches(found, password)) ? found : null;
  }

  return {
    dropEmptyFolderPasswords,
    renameFolderPasswords,
    lockOf,
    closedLocks,
    setPassword,
    setFolderPassword,
    unlock,
  };
}
