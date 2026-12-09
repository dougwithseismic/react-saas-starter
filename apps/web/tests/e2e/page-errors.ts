import { type Page, test } from "@playwright/test";

/*
 * WebKit reports a fetch that a navigation cut off as "Fetch API cannot
 * load <url> due to access control checks.", raised as a page error. The
 * support bubble asks /api/support/me on every page it shows on, so a test
 * that moves on quickly can catch one mid-flight. That's the browser, not
 * the page: a request to the site's own origin can't fail a CORS check.
 * So it's ignored only for the site's own /api/; the same message for
 * another origin (a real CORS failure) still fails the test.
 *
 * As a page error the URL can arrive with its scheme cut off
 * ("/127.0.0.1:8660/api/support/me due to …"), so it's read as a host and
 * a path either way.
 */
export function cancelledApiFetch(page: Page, message: string) {
  const url = /(\S+) due to access control checks\.$/.exec(message)?.[1];
  const parts =
    url && /^(?:[a-z][a-z0-9+.-]*:)?\/*([^/\s]+)(\/\S*)$/i.exec(url);
  if (!parts) return false;
  const [, host, path] = parts;
  const hosts = [page.url(), test.info().project.use.baseURL].flatMap(
    (each) => {
      try {
        return each ? [new URL(each).host] : [];
      } catch {
        return [];
      }
    },
  );
  return !!path?.startsWith("/api/") && !!host && hosts.includes(host);
}
