import { isSitePath, type PageCode, siteCodeMarkers } from "@repo/contracts";
import { useEffect } from "react";
import { onRevoked } from "../../lib/consent";

/*
 * Custom code on the live site (PRD 80). A full page load gets it from the
 * server, between comments (see composePage). Moving between site pages in
 * the app swaps the page's head code, and adds the site's code once when the
 * visitor arrived on a page that didn't have it. Moving on to the app loads
 * it afresh, so the code never runs there.
 */

/** The comment opening a marked block in `parent`, and the one closing it. */
function block(parent: ParentNode, name: string) {
  let open: Comment | null = null;
  for (const node of parent.childNodes) {
    if (node.nodeType !== Node.COMMENT_NODE) continue;
    const text = (node as Comment).data;
    if (text === name) open = node as Comment;
    else if (text === `/${name}` && open)
      return { open, close: node as Comment };
  }
  return null;
}

function remove(parent: ParentNode, name: string) {
  const found = block(parent, name);
  if (!found) return;
  let node = found.open.nextSibling;
  while (node && node !== found.close) {
    const next = node.nextSibling;
    node.remove();
    node = next;
  }
  found.open.remove();
  found.close.remove();
}

// A contextual fragment runs its scripts once added, as a page load would;
// HTML set through innerHTML never runs them.
function add(parent: ParentNode, name: string, html: string) {
  if (!html) return;
  parent.append(
    document.createComment(name),
    document.createRange().createContextualFragment(html),
    document.createComment(`/${name}`),
  );
}

/**
 * Before a move to one of the app's screens: when site code has run in this
 * document, load the screen afresh instead, without it. Resolves never, so
 * the app doesn't draw in the meantime.
 */
export function leaveSiteCode(location: { pathname: string; href: string }) {
  if (typeof document === "undefined" || isSitePath(location.pathname)) return;
  if (!ran()) return;
  window.location.assign(location.href);
  return new Promise<never>(() => {});
}

/** Whether site code has run in this document; only a reload takes it back. */
function ran() {
  return !!(
    block(document.head, siteCodeMarkers.siteHead) ||
    block(document.head, siteCodeMarkers.pageHead) ||
    block(document.body, siteCodeMarkers.siteBodyEnd)
  );
}
// A no after a yes (PRD 80, part D): code that ran (analytics tags, chat
// widgets) can't be stopped, so the page loads again without it.
if (typeof document !== "undefined") onRevoked(ran);

/**
 * `allowed` is the cookie banner's answer (PRD 80, part D): with opt-in on,
 * the server leaves the code out and it's added here after a yes.
 */
export function useSiteCode(code: PageCode | undefined, allowed = true) {
  const { siteHead = "", siteBodyEnd = "", pageHead = "" } = code ?? {};
  // The site's code stays once it's run: it's the same on every page.
  useEffect(() => {
    if (!allowed) return;
    if (!block(document.head, siteCodeMarkers.siteHead))
      add(document.head, siteCodeMarkers.siteHead, siteHead);
    if (!block(document.body, siteCodeMarkers.siteBodyEnd))
      add(document.body, siteCodeMarkers.siteBodyEnd, siteBodyEnd);
  }, [siteHead, siteBodyEnd, allowed]);
  // The page's own code: the server's on the first page, then added for
  // each page and taken away when the visitor moves on.
  useEffect(() => {
    if (!allowed) return;
    if (!block(document.head, siteCodeMarkers.pageHead))
      add(document.head, siteCodeMarkers.pageHead, pageHead);
    return () => remove(document.head, siteCodeMarkers.pageHead);
  }, [pageHead, allowed]);
}
