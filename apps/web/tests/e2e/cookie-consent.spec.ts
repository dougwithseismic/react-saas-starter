import { expect, type Page, test } from "@playwright/test";
import { type SiteConsentInput, starterPageContent } from "@repo/contracts";

// The cookie banner (PRD 80, part D). The API is stubbed; the server's side
// (no visitor id until a yes, the meta tag, code held out of the HTML) is
// tested in apps/server.
const now = "2026-11-30T10:00:00.000Z";

async function site(
  page: Page,
  consent: SiteConsentInput,
  { tag = true }: { tag?: boolean } = {},
) {
  const events: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/events")
      events.push(request.url());
  });
  // The server writes the mode into every page (renderer.ts), off included;
  // the dev server doesn't, so add it the same way.
  const meta = `<meta name="site-consent" content="${consent.mode}${consent.regional ? " regional" : ""}">`;
  await page.route(
    (url) => url.pathname === "/pricing",
    async (route) => {
      if (route.request().resourceType() !== "document")
        return route.fallback();
      const response = await route.fetch();
      const html = (await response.text()).replace(
        "</head>",
        `${tag ? meta : ""}</head>`,
      );
      return route.fulfill({ response, body: html });
    },
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/experiments/assign", (route) =>
    route.fulfill({ json: { assignments: {} } }),
  );
  // What the server does: keeps the answer in a cookie.
  const answers: unknown[] = [];
  await page.route("**/api/site/consent", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { choice: string };
      answers.push(body);
      await page.context().addCookies([
        {
          name: "site_consent",
          value: body.choice,
          url: new URL(page.url()).origin,
        },
      ]);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      json: {
        mode: consent.mode,
        regional: consent.regional,
        required: consent.mode !== "off",
      },
    });
  });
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
          header: null,
          footer: null,
          code: {
            siteHead:
              "<script>window.siteRuns = (window.siteRuns || 0) + 1</script>",
            siteBodyEnd: "",
            pageHead: "",
          },
          site: {
            name: "Starter",
            shareImage: "",
            googleVerification: "",
            consent,
          },
        },
      }),
  );
  return { events, answers };
}

const siteRuns = (page: Page) =>
  page.evaluate(() => (window as { siteRuns?: number }).siteRuns);
// The first-party queue sends when the page hides.
const flush = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("pagehide")));

test("asking first: nothing is tracked and no code runs until the visitor accepts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { events, answers } = await site(page, {
    mode: "opt-in",
    regional: false,
    text: "",
    policyUrl: "/privacy",
  });
  await page.goto("/pricing");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Is that OK?");
  await expect(
    banner.getByRole("link", { name: "Cookie policy" }),
  ).toHaveAttribute("href", "/privacy");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await flush(page);
  await page.waitForTimeout(300);
  expect(events).toEqual([]);
  expect(await siteRuns(page)).toBeUndefined();

  await banner.getByRole("button", { name: "Accept" }).click();
  await expect(banner).toBeHidden();
  expect(answers).toEqual([{ choice: "yes" }]);
  await expect.poll(() => siteRuns(page)).toBe(1);
  await flush(page);
  await expect.poll(() => events.length).toBeGreaterThan(0);

  // Remembered: no banner on the next visit, and the code runs once.
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(banner).toBeHidden();
  await expect.poll(() => siteRuns(page)).toBe(1);
  expect(errors).toEqual([]);
});

test("the banner's wrapper lets the page show through, whichever stylesheet loads last", async ({
  page,
}) => {
  await site(page, {
    mode: "opt-in",
    regional: false,
    text: "",
    policyUrl: "",
  });
  await page.goto("/pricing");
  await expect(page.getByRole("region", { name: "Cookies" })).toBeVisible();
  // A production build can load the site's own sheet after the banner's,
  // and .site paints the page's colour in the same layer: the wrapper
  // across the foot of the window must still be see-through.
  await page.addStyleTag({
    content: "@layer components { .site { background: rgb(255, 255, 255); } }",
  });
  const behind = await page.evaluate(() => {
    const root = document.querySelector(".site-consent-root");
    return root ? getComputedStyle(root).backgroundColor : null;
  });
  expect(behind).toBe("rgba(0, 0, 0, 0)");
});

test("declining is one click, is remembered, and a Cookie settings link asks again", async ({
  page,
}) => {
  const { events, answers } = await site(page, {
    mode: "opt-in",
    regional: false,
    text: "We'd like to count visits. OK?",
    policyUrl: "",
  });
  await page.goto("/pricing");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toContainText("We'd like to count visits. OK?");
  await expect(banner.getByRole("link")).toHaveCount(0);
  await banner.getByRole("button", { name: "Decline" }).click();
  await expect(banner).toBeHidden();
  expect(answers).toEqual([{ choice: "no" }]);

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(banner).toBeHidden();
  await flush(page);
  await page.waitForTimeout(300);
  expect(events).toEqual([]);
  expect(await siteRuns(page)).toBeUndefined();

  // A footer's "Cookie settings" link.
  await page.evaluate(() => {
    const link = document.createElement("a");
    link.href = "#cookie-settings";
    link.textContent = "Cookie settings";
    document.querySelector("main")?.append(link);
  });
  await page.getByRole("link", { name: "Cookie settings" }).click();
  await expect(banner).toContainText("You declined cookies on this site.");
  await expect(banner.getByRole("button", { name: "Accept" })).toBeFocused();
  await expect(page).not.toHaveURL(/#cookie-settings/);
  await page.keyboard.press("Escape");
  await expect(banner).toBeHidden();
  await page.getByRole("link", { name: "Cookie settings" }).click();
  await banner.getByRole("button", { name: "Accept" }).click();
  await expect.poll(() => siteRuns(page)).toBe(1);

  // A no after a yes: code that ran can't be stopped, so the page loads
  // again without it.
  await page.getByRole("link", { name: "Cookie settings" }).click();
  await expect(banner).toContainText("You accepted cookies on this site.");
  await Promise.all([
    page.waitForEvent("load"),
    banner.getByRole("button", { name: "Decline" }).click(),
  ]);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(banner).toBeHidden();
  expect(await siteRuns(page)).toBeUndefined();
  expect(answers.at(-1)).toEqual({ choice: "no" });
});

test("a page without the consent tag waits for the server's answer", async ({
  page,
}) => {
  const { events } = await site(
    page,
    { mode: "opt-in", regional: false, text: "", policyUrl: "" },
    { tag: false },
  );
  await page.goto("/pricing");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toContainText("Is that OK?");
  await flush(page);
  await page.waitForTimeout(300);
  expect(events).toEqual([]);
  expect(await siteRuns(page)).toBeUndefined();
});

test("a notice tells visitors once and tracks from the start", async ({
  page,
}) => {
  const { answers } = await site(page, {
    mode: "notice",
    regional: false,
    text: "",
    policyUrl: "",
  });
  await page.goto("/pricing");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toContainText("We use cookies");
  await expect(banner.getByRole("button", { name: "Decline" })).toHaveCount(0);
  await expect.poll(() => siteRuns(page)).toBe(1);
  await banner.getByRole("button", { name: "OK" }).click();
  await expect(banner).toBeHidden();
  // Kept as seen: never a yes if the site later asks first.
  expect(answers).toEqual([{ choice: "seen" }]);
});
