import { expect, type Page, test } from "@playwright/test";
import {
  type CommunityNotification,
  type CommunityPreferences,
  communityAddress,
  communityPageSlug,
  type MembersHome,
  type MembersHomeSite,
  membersHomePageSlug,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { apart, overlaps } from "./boxes";
import { stubShell } from "./shell";

// The site as an installed app (PRD 102, part D), against a stubbed API.
// Opened from a phone's home screen, a tab bar leads to members' home,
// the community, courses, the notifications (with the unread count) and
// the member's profile. In a phone's browser, "Add to home screen" waits
// for a third visit and stays away once dismissed. Offline, a page the
// service worker never kept shows the offline page with the member's
// last lesson. Push without the server's keys is in community.spec.ts;
// what's pushed, to whom and once, against a database in apps/server.
const now = "2026-12-04T09:00:00.000Z";
const phone = { width: 390, height: 844 };

const fromTemplate = (slug: string) => {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
};

const membersPage: SitePage = {
  page: fromTemplate(membersHomePageSlug),
  header: null,
  footer: null,
  path: "/home",
};
const communityPage = (path: string): SitePage => ({
  page: fromTemplate(communityPageSlug),
  header: null,
  footer: null,
  path,
  community: {
    path: "/community",
    at: communityAddress("/community", path) ?? { view: "home" },
  },
});

const home: MembersHome = {
  path: "/home",
  member: { name: "Sam Rivera", email: "sam@example.com" },
  continue: null,
  courses: [],
  included: [],
  downloads: [],
  membership: null,
  orders: [],
  email: {
    address: "sam@example.com",
    verified: true,
    status: null,
    topics: null,
    available: [],
  },
  offers: { courses: [], products: [], newsletter: false },
};

const note = (id: string, actor: string): CommunityNotification => ({
  id,
  kind: "reply",
  detail: null,
  space: "General",
  actors: [actor],
  count: 1,
  title: "Launch week notes",
  excerpt: "",
  href: `/community/general/post_1#reply-${id}`,
  read: false,
  at: now,
});

const preferences: CommunityPreferences = {
  path: "/community",
  readOnly: false,
  email: {
    digest: "weekly",
    mentionEmails: true,
    replyEmails: true,
    eventEmails: true,
    messageEmails: true,
  },
  spaces: [],
  sending: false,
  suppressed: false,
};

const session = {
  session: {
    id: "session_e2e",
    userId: "user_e2e",
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  },
  user: {
    id: "user_e2e",
    name: "Sam Rivera",
    email: "sam@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: "user",
    createdAt: now,
    updatedAt: now,
  },
};

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short by a reload as an access-control
    // failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** A signed-in member's site: members' home and the community. */
async function site(page: Page) {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session }),
  );
  const settings: MembersHomeSite = {
    path: "/home",
    landing: "home",
    ready: true,
  };
  await page.route("**/api/site/members-home", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route("**/api/members/home", (route) =>
    route.fulfill({ json: home }),
  );
  // Not saved yet: Profile is where they make it, on their home.
  await page.route("**/api/members/profile", (route) =>
    route.fulfill({
      json: {
        saved: false,
        handle: "sam-rivera",
        displayName: "Sam Rivera",
        ownDisplayName: "",
        accountName: "Sam Rivera",
        avatar: null,
        bio: "",
        location: "",
        links: [],
        visibility: "members",
        memberSince: "2026-08-01T09:00:00.000Z",
        handleFreeAt: null,
        readOnly: false,
      },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path =
        new URL(route.request().url()).searchParams.get("path") ?? "/";
      return route.fulfill({
        json: path.startsWith("/community") ? communityPage(path) : membersPage,
      });
    },
  );
  const notes = [note("n1", "Bo Lind"), note("n2", "Cy Park")];
  await page.route(
    (url) => url.pathname.startsWith("/api/community"),
    (route) => {
      const path = new URL(route.request().url()).pathname.replace(
        /^\/api\/community/,
        "",
      );
      const json = (body: unknown) => route.fulfill({ json: body });
      if (path === "/notifications/count")
        // One notification and one unread message: the badge counts both.
        return json({
          unread: 1,
          messages: 1,
          active: true,
          path: "/community",
        });
      if (path === "/notifications")
        return json({
          notifications: notes,
          unread: 2,
          settings: "/community/settings",
        });
      if (path === "/preferences") return json(preferences);
      if (path === "/push") return json({ enabled: false, publicKey: null });
      if (path === "")
        return json({
          path: "/community",
          signedIn: true,
          readOnly: false,
          groups: [],
          spaces: [],
          freshCount: 0,
          queue: null,
          lastVisitAt: null,
          join: null,
        });
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not found" } },
      });
    },
  );
}

/** As if opened from the home screen: display-mode standalone. */
const standalone = `(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query) =>
    query.includes("display-mode: standalone")
      ? real("(min-width: 0px)")
      : real(query);
})();`;

const tabBar = (page: Page) => page.getByRole("navigation", { name: "App" });

/** The site page has counted this browser's visit: the nth. */
const visitCounted = (page: Page, nth: string) =>
  expect
    .poll(() => page.evaluate(() => localStorage.getItem("site-visits")))
    .toBe(nth);

test("opened from the home screen on a phone, the tab bar leads to each part", async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await page.addInitScript(standalone);
  await site(page);
  await page.goto("/home");
  const bar = tabBar(page);
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link")).toHaveCount(5);
  for (const name of [
    "Home",
    "Community",
    "Courses",
    "Notifications, 2 unread",
    "Profile",
  ])
    await expect(bar.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(
    bar.getByRole("link", { name: "Home", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(bar.getByRole("link", { name: "Profile" })).toHaveAttribute(
    "href",
    "/home",
  );
  // The page keeps room for it.
  expect(
    await page.evaluate(() => getComputedStyle(document.body).paddingBottom),
  ).not.toBe("0px");
  expect(await overflowsSideways(page)).toBe(false);

  await bar.getByRole("link", { name: /^Notifications/ }).click();
  await expect(page).toHaveURL(/\/community\/settings$/);
  await expect(
    page.getByRole("heading", { level: 2, name: "Recent" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Bo Lind replied/ }),
  ).toBeVisible();
  await expect(
    bar.getByRole("link", { name: /^Notifications/ }),
  ).toHaveAttribute("aria-current", "page");
  expect(await overflowsSideways(page)).toBe(false);

  await bar.getByRole("link", { name: "Community" }).click();
  await expect(page).toHaveURL(/\/community$/);
  await expect(bar.getByRole("link", { name: "Community" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("in a phone's browser, there's no tab bar and the install prompt waits for a third visit", async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await site(page);
  // A browser's own offer to install, as Chrome makes it.
  const offer = `(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.__installPrompted = true; };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  })();`;

  await page.goto("/home");
  await page.evaluate(offer);
  await visitCounted(page, "1");
  await expect(tabBar(page)).toHaveCount(0);
  const prompt = page.getByRole("complementary", {
    name: "Add this site to your home screen",
  });
  // The first visit: nothing.
  await expect(prompt).toHaveCount(0);

  // Their third visit.
  await page.evaluate(() => {
    localStorage.setItem("site-visits", "2");
    localStorage.removeItem("site-visit");
  });
  await page.reload();
  await page.evaluate(offer);
  await visitCounted(page, "3");
  await expect(prompt).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  // The support bubble rises above the card rather than hiding under it,
  // and a toast stacks above the bubble.
  const bubble = page.locator("button.support-launcher");
  await expect(bubble).toBeVisible();
  await expect.poll(() => overlaps(bubble, prompt)).toBe(false);
  await page.evaluate(() => {
    // A toast, as Sonner lays one out at the foot of a phone.
    const toaster = document.createElement("section");
    toaster.dataset.sonnerToaster = "";
    toaster.dataset.yPosition = "bottom";
    toaster.style.cssText =
      "position: fixed; left: 16px; right: 16px; bottom: 16px; height: 64px";
    document.body.append(toaster);
  });
  await apart(bubble, page.locator("[data-sonner-toaster]"));
  await prompt.getByRole("button", { name: "Install" }).click();
  await expect(prompt).toHaveCount(0);
  expect(await page.evaluate(() => "__installPrompted" in window)).toBe(true);

  // Without the browser's offer, iPhone and iPad get Safari's steps;
  // "Not now" keeps it away.
  await page.reload();
  if (test.info().project.name === "mobile") {
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText("Add to Home Screen");
    await prompt.getByRole("button", { name: "Not now" }).click();
    await expect(prompt).toHaveCount(0);
    await page.reload();
    await page.evaluate(offer);
    await expect(tabBar(page)).toHaveCount(0);
    await expect(prompt).toHaveCount(0);
  } else await expect(prompt).toHaveCount(0);
});

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" });

  test("a page the app never kept shows the offline page with the last lesson", async ({
    page,
    context,
  }) => {
    // Playwright drives service workers' network in Chromium only.
    test.skip(test.info().project.name !== "desktop", "Chromium only");
    await site(page);
    await page.goto("/home");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      localStorage.setItem(
        "offline-lesson",
        JSON.stringify({
          title: "Price on value",
          course: "Growth for challengers",
          path: "/courses/growth/price",
          text: "Set the price on value.\nAsk what it saves them.",
          at: Date.now(),
        }),
      );
    });
    // The worker answers this page's next navigations.
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
      .toBe(true);

    // Leave the app before the network goes. Offline, the dev server's
    // live-reload socket drops and Vite's client reloads the page it's on,
    // which raced the navigation below ("interrupted by another
    // navigation") or left it hanging. A blank page has nothing to reload.
    await page.goto("about:blank");
    await context.setOffline(true);
    await page.goto("/courses/never-opened");
    await expect(
      page.getByRole("heading", { level: 1, name: "You're offline" }),
    ).toBeVisible();
    const lesson = page.getByRole("region", { name: "Price on value" });
    await expect(lesson).toContainText("Growth for challengers");
    await expect(lesson.getByText("Ask what it saves them.")).toBeVisible();
    await expect(
      lesson.getByRole("link", { name: "Open it when you're back online" }),
    ).toHaveAttribute("href", "/courses/growth/price");
    expect(await overflowsSideways(page)).toBe(false);
    await context.setOffline(false);
  });
});
