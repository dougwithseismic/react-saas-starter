import {
  backendPath,
  type ImportRedirect,
  importOldPath,
  type PageRedirect,
  pageHasAddress,
  pagePath,
  reservedPaths,
  slugFromPath,
} from "@repo/contracts";
import { and, desc, eq, ne } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { PagesRuntime } from "./service-shared.js";

export function createPagesRedirects(runtime: PagesRuntime) {
  const { db, pages, pageRedirects, languages, find } = runtime;

  /** Old addresses of pages, newest first, with where each now goes. */
  async function redirects(): Promise<PageRedirect[]> {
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
  }

  /**
   * Old addresses of published pages and the address each answers 301
   * with, for the server's page requests.
   */
  async function redirectMap() {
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
  }

  /**
   * Redirects an imported page's old address to it (PRD 66): the path of
   * the address it was imported from. It answers 301 once the page is
   * published. Refused when the address is the page's own, another page's,
   * one the app or the API routes itself, a file, or already redirects to
   * another page.
   */
  async function redirectImport(id: string): Promise<ImportRedirect> {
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
  }

  async function removeRedirect(fromPath: string) {
    const [row] = await db
      .delete(pageRedirects)
      .where(eq(pageRedirects.fromPath, fromPath))
      .returning({ from: pageRedirects.fromPath });
    if (!row)
      throw new HTTPException(404, {
        message: "That redirect doesn't exist",
      });
  }

  return {
    redirects,
    redirectMap,
    redirectImport,
    removeRedirect,
  };
}
