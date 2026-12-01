/*
 * Small steps the Grow, Sell, Teach and Run recipes share (PRD 104).
 */
import type { Director } from "../director";

/**
 * Signs out off camera, so the public site shows as a visitor sees it,
 * without the admin's Edit page button. Only the browser forgets the
 * session (the server keeps it), so signedInAgain can bring it back.
 */
export async function asVisitor(d: Director) {
  return d.recorder.offCamera(async () => {
    const cookies = await d.page.context().cookies();
    await d.page.context().clearCookies();
    return cookies;
  });
}

/** Puts back, off camera, the cookies asVisitor took away. */
export async function signedInAgain(
  d: Director,
  cookies: Awaited<ReturnType<typeof asVisitor>>,
) {
  await d.recorder.offCamera(() => d.page.context().addCookies(cookies));
}

/**
 * Pastes text where the cursor is, as a paste would: all at once, where
 * typing would take seconds.
 */
export async function paste(d: Director, text: string) {
  await d.page.keyboard.insertText(text);
  await d.hold(300);
}

/** Waits off camera for a public page's entrance animation to finish. */
export async function revealed(d: Director, ms = 900) {
  await d.recorder.offCamera(() => d.hold(ms));
}

/**
 * A site page's id by its address, read off camera (ids differ per run).
 * It asks from the page, so the request goes where the browser's goes.
 */
export async function pageId(d: Director, slug: string) {
  return d.recorder.offCamera(async () => {
    const pages = await d.page.evaluate(async () => {
      const response = await fetch("/api/admin/pages");
      const body = (await response.json()) as {
        pages: { id: string; slug: string }[];
      };
      return body.pages;
    });
    const found = pages.find((each) => each.slug === slug);
    if (!found) throw new Error(`No page at /${slug}`);
    return found.id;
  });
}
