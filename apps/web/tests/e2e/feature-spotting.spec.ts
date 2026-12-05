import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  featureHref,
  liveSummary,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// Feature spotting (PRD 106): `?spot=1`, the footer's switch or the
// Features menu's outlines each feature on the page, names it with a link
// to its page, counts and lists them in a bar, and Escape or Turn off ends
// it, without moving anything on the page. The site's header and footer
// come from the template, around a plain page. The API is stubbed.
const now = "2026-12-02T10:00:00.000Z";
const part = (slug: string, title: string) => {
  const page = siteTemplate.find((row) => row.slug === slug);
  return (
    page && {
      slug,
      title,
      description: "",
      content: templateContent(page),
      publishedAt: now,
    }
  );
};

/** The template's footer, with Feature spotting off. */
function footerWithoutSpotting() {
  const footer = part("site-footer", "Footer");
  if (!footer) return footer;
  const content = structuredClone(footer.content) as Record<
    string,
    { type: { resolvedName: string }; props: Record<string, unknown> }
  >;
  for (const node of Object.values(content))
    if (node.type.resolvedName === "SiteFooter") node.props.spotting = false;
  return { ...footer, content };
}

async function site(
  page: BrowserPage,
  path = "/pricing",
  {
    spotting = true,
    asking = false,
  }: {
    spotting?: boolean;
    /** The cookie banner asks first, as a site that asks before tracking. */
    asking?: boolean;
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (asking) {
    await page.route("**/api/site/consent", (route) =>
      route.fulfill({
        json: { mode: "opt-in", regional: false, required: true },
      }),
    );
    // The server writes the mode into every page; the dev server doesn't.
    await page.route(
      (url) => url.pathname === "/pricing",
      async (route) => {
        if (route.request().resourceType() !== "document")
          return route.fallback();
        const response = await route.fetch();
        const html = (await response.text()).replace(
          "</head>",
          '<meta name="site-consent" content="opt-in"></head>',
        );
        return route.fulfill({ response, body: html });
      },
    );
  }
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "Pricing",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: part("site-header", "Header"),
          footer: spotting
            ? part("site-footer", "Footer")
            : footerWithoutSpotting(),
        },
      }),
  );
  await page.goto(path);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  return errors;
}

/**
 * Keeps the page's view transitions, and returns a wait for them to end.
 * The dev server draws site pages in the browser, so the first load cross-
 * fades in (production renders them on the server and skips it: see
 * main.tsx). While a transition plays, its overlay takes every press, so a
 * hand-made hit test waits for it; Playwright's clicks wait on their own.
 */
async function watchTransitions(page: BrowserPage) {
  await page.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    const playing: Promise<unknown>[] = [];
    Object.assign(window, { __transitions: playing });
    document.startViewTransition = ((update) => {
      const transition = start(update);
      playing.push(transition.finished.catch(() => undefined));
      return transition;
    }) as typeof document.startViewTransition;
  });
  return () =>
    page.evaluate(async () => {
      await Promise.all(
        (window as unknown as { __transitions?: Promise<unknown>[] })
          .__transitions ?? [],
      );
    });
}

// The footer's sign-up card is the Audience feature.
const audience = liveSummary("audience");
const bar = (page: BrowserPage) =>
  page.getByRole("region", { name: "Feature spotting" });
/** Where an element is on the page, wherever it's scrolled to. */
const onPage = (page: BrowserPage, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      x: box.left + window.scrollX,
      y: box.top + window.scrollY,
      width: box.width,
      height: box.height,
    };
  });

test("?spot=1 outlines the features on the page, lists them, and Escape turns it off without moving the page", async ({
  page,
  isMobile,
}) => {
  test.skip(!audience, "The catalogue lists Audience as live");
  const errors = await site(page, "/pricing?spot=1");
  await expect(bar(page)).toBeVisible();
  await expect(bar(page).getByRole("status")).toContainText(/\d+ features?/);
  await expect(page.locator(".spot-box").first()).toBeAttached();
  const on = await onPage(page, "h1");
  const label = page.locator(".spot-label", { hasText: audience?.name });
  if (isMobile) {
    // On a phone the names would cover what they mark: the list says.
    await expect(label).toBeHidden();
  } else {
    await expect(label).toBeVisible();
    await expect(label).toHaveAttribute(
      "href",
      audience ? featureHref(audience) : "",
    );
  }

  await bar(page).getByRole("button", { name: "List them" }).click();
  const list = bar(page).getByRole("list");
  await expect(list.getByRole("link", { name: "Page editor" })).toBeVisible();
  await expect(
    list.getByRole("link", { name: audience?.name ?? "" }),
  ).toHaveAttribute("href", audience ? featureHref(audience) : "");
  // Show takes the page to it; on a phone the sheet closes so it's seen.
  await list
    .getByRole("listitem")
    .filter({ hasText: audience?.name ?? "" })
    .getByRole("button", { name: /^Show/ })
    .click();
  await expect(page.locator(`[data-spot="audience"]`)).toBeInViewport();
  if (isMobile) await expect(list).toBeHidden();

  // Escape closes the list first, then turns spotting off.
  if (await list.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(bar(page)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  await expect(page.locator(".spot-box")).toHaveCount(0);
  await expect(page).toHaveURL(/\/pricing$/);
  // The outlines were drawn over the page: nothing on it moved.
  expect(await onPage(page, "h1")).toEqual(on);
  expect(errors).toEqual([]);
});

test("the footer's What's built in? switch turns it on and off in the address", async ({
  page,
}) => {
  const errors = await site(page);
  const toggle = page
    .locator(".site-footer")
    .getByRole("switch", { name: "What's built in?" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // Nothing of it loads until it's on.
  await expect(bar(page)).toHaveCount(0);

  await toggle.click();
  await expect(page).toHaveURL(/\?spot=1$/);
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(bar(page)).toBeVisible();
  // The bar never covers the end of the page: there's room under it.
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const switchBox = await toggle.boundingBox();
  const barBox = await bar(page).boundingBox();
  expect(switchBox && barBox && switchBox.y + switchBox.height).toBeLessThan(
    barBox?.y ?? 0,
  );

  // The list button names the list, there while it's folded away.
  const list = bar(page).getByRole("button", { name: "List them" });
  const listId = await list.getAttribute("aria-controls");
  await expect(page.locator(`[id="${listId}"]`)).toBeAttached();
  await expect(page.locator(`[id="${listId}"]`)).toBeHidden();

  await bar(page).getByRole("button", { name: "Turn off" }).click();
  await expect(bar(page)).toBeHidden();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // Focus goes back to the switch that turned it on.
  await expect(toggle).toBeFocused();
  expect(errors).toEqual([]);
});

test("a site whose footer has spotting off offers no switch, and ?spot=1 turns nothing on", async ({
  page,
}) => {
  const errors = await site(page, "/pricing?spot=1", { spotting: false });
  await expect(page.locator(".site-footer")).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "What's built in?" }),
  ).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator(".spot-box")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the drawer's switch turns it on and closes the drawer over the outlines", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The drawer is the phone's menu");
  const errors = await site(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Features" }).click();
  const toggle = page
    .locator("header")
    .getByRole("switch", { name: "What's built in?" });
  await toggle.click();
  await expect(page).toHaveURL(/\?spot=1$/);
  await expect(page.getByRole("button", { name: "Open menu" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(bar(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("on a 360px phone the bar's count and buttons fit on one row", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The narrowest phone");
  await page.setViewportSize({ width: 360, height: 740 });
  const errors = await site(page, "/pricing?spot=1");
  await expect(bar(page).getByRole("status")).toContainText(/\d+ features?/);
  const fit = await bar(page)
    .locator(".spot-bar-row")
    .evaluate((row) => {
      const box = row.getBoundingClientRect();
      const parts = [...row.children].map((child) =>
        child.getBoundingClientRect(),
      );
      return {
        inside: box.left >= 0 && box.right <= window.innerWidth,
        oneRow: parts.every(
          (part) => Math.abs(part.top - (parts[0]?.top ?? 0)) < 12,
        ),
        noOverflow: [...row.querySelectorAll("p, button")].every(
          (part) => part.scrollWidth <= part.clientWidth + 1,
        ),
        tall: box.height,
      };
    });
  expect(fit).toEqual({
    inside: true,
    oneRow: true,
    noOverflow: true,
    tall: expect.any(Number),
  });
  expect(fit.tall).toBeLessThan(64);
  expect(errors).toEqual([]);
});

test("while the cookie banner asks, the bar rises above its card, so both stay in reach", async ({
  page,
  isMobile,
}) => {
  // A laptop's width, where the corner card would meet the centred bar.
  if (!isMobile) await page.setViewportSize({ width: 1024, height: 800 });
  const transitionsEnded = await watchTransitions(page);
  const errors = await site(page, "/pricing?spot=1", { asking: true });
  const cookies = page.getByRole("region", { name: "Cookies" });
  await expect(cookies).toBeVisible();
  await expect(bar(page).getByRole("status")).toContainText(/\d+ features?/);
  // Both show while the first load still cross-fades in, when nothing on
  // the page takes a press.
  await transitionsEnded();
  const clear = await page.evaluate(() => {
    const card = document.querySelector(".site-consent");
    const row = document.querySelector(".spot-bar-row");
    if (!card || !row) return null;
    const hit = (element: Element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return !!top && (top === element || element.contains(top));
    };
    return {
      above:
        row.getBoundingClientRect().bottom <=
        card.getBoundingClientRect().top + 1,
      answers: [...card.querySelectorAll("button")].every(hit),
      bar: [...row.querySelectorAll("button")].every(hit),
    };
  });
  expect(clear).toEqual({ above: true, answers: true, bar: true });
  // Once answered, the bar goes back to the foot of the window.
  await cookies.getByRole("button", { name: "Decline" }).click();
  await expect(cookies).toBeHidden();
  await expect
    .poll(() =>
      page
        .locator(".spot-bar")
        .evaluate(
          (element) =>
            window.innerHeight - element.getBoundingClientRect().bottom,
        ),
    )
    .toBeLessThan(40);
  expect(errors).toEqual([]);
});

test("something new in the changelog marks the menu that holds it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The drawer shows it beside the menu's name");
  await page.route("**/api/changelog", (route) =>
    route.fulfill({
      json: {
        days: [
          {
            date: new Date().toISOString().slice(0, 10),
            entries: [
              { title: "Something", kind: "New", points: [], tryIt: null },
            ],
          },
        ],
      },
    }),
  );
  const errors = await site(page);
  await expect(
    page.getByRole("button", { name: /^Resources\s*\(something new in it\)$/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("the Features menu turns it on, and its Escape closes the menu before spotting", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The drawer replaces the mega menu on phones");
  const errors = await site(page);
  const features = page.getByRole("button", { name: "Features" });
  await features.click();
  await expect(features).toHaveAttribute("aria-expanded", "true");
  const toggle = page
    .locator(".nav-fm")
    .getByRole("switch", { name: "What's built in?" });
  await expect(toggle).toBeInViewport();
  await toggle.click();
  await expect(page).toHaveURL(/\?spot=1$/);
  await expect(bar(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(features).toHaveAttribute("aria-expanded", "false");
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  expect(errors).toEqual([]);
});
