import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// The free tools, around the template's header, footer and contact page (the
// tools read their Book a call settings from it). The API is stubbed.
const now = "2026-11-28T10:00:00.000Z";
const template = (slug: string) => {
  const page = siteTemplate.find((item) => item.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return page;
};
const stored = (page: ReturnType<typeof template>) => ({
  slug: page.slug,
  title: page.title,
  description: page.description ?? "",
  content: templateContent(page),
  publishedAt: now,
});

/** The contact page, with a Cal.com link set on its Book a call section. */
function contactWith(href: string) {
  const contact = template("contact");
  return {
    ...contact,
    sections: contact.sections.map((section) =>
      section.block === "BookCall"
        ? { ...section, props: { ...section.props, href } }
        : section,
    ),
  };
}

async function site(page: BrowserPage, calendar = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: stored(contactWith(calendar)),
          header: stored(template("site-header")),
          footer: stored(template("site-footer")),
          experiments: [],
        },
      }),
  );
  await page.route("https://cal.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Calendar</p>" }),
  );
  return errors;
}

const summary = (page: BrowserPage) =>
  page.locator(".tools-layout-result p:not(.sr-only)");
const headline = (page: BrowserPage) =>
  page.locator(".tools-layout-result .tools-headline");

test("the index shows each tool with an answer and opens it", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/tools");
  await expect(
    page.getByRole("heading", { level: 1, name: /Do the maths/ }),
  ).toBeVisible();
  await expect(page.getByText("4 weeks", { exact: true })).toBeVisible();
  await expect(page.getByText("$53.3K", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: /What will your MRR be/ }).click();
  await expect(page).toHaveURL(/\/tools\/saas-revenue-calculator$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "SaaS revenue calculator" }),
  ).toBeVisible();
  await expect(headline(page)).toHaveText("$53.3K");
  expect(errors).toEqual([]);
});

test("typing updates the result and replaces the URL", async ({ page }) => {
  const errors = await site(page);
  // A page to go back to. Leave it only once it has rendered: going on while
  // its loader still waits for the contact page cancels that request, which
  // WebKit reports as a page error ("… due to access control checks").
  await page.goto("/tools");
  await expect(
    page.getByRole("heading", { level: 1, name: /Do the maths/ }),
  ).toBeVisible();
  await page.goto("/tools/ab-test-sample-size");
  await expect(headline(page)).toHaveText("4 weeks");
  // Defaults stay out of the address until something changes.
  await expect(page).toHaveURL(/\/tools\/ab-test-sample-size$/);
  const before = await page.evaluate(() => history.length);

  const daily = page.getByRole("textbox", {
    name: "Visitors a day to the page",
  });
  await daily.fill("250");
  await expect(headline(page)).toHaveText("16 weeks");
  await expect(page).toHaveURL(/daily=250/);
  await daily.fill("4000");
  await expect(headline(page)).toHaveText("1 week");
  await expect(summary(page)).toContainText("At 4,000 visitors a day");

  await page.getByRole("radio", { name: "3" }).click();
  await expect(page.getByRole("radio", { name: "3" })).toBeChecked();
  await expect(page).toHaveURL(/variants=3/);
  expect(await page.evaluate(() => history.length)).toBe(before);

  // Back leaves the tool instead of stepping through keystrokes.
  await page.goBack();
  await expect(page).toHaveURL(/\/tools$/);
  expect(errors).toEqual([]);
});

test("a link opens the exact result, and a broken one still works", async ({
  page,
}) => {
  await site(page);
  await page.goto(
    "/tools/saas-revenue-calculator?price=99&visitors=2000&conversion=5&churn=0",
  );
  await expect(summary(page)).toContainText("with no churn");
  await expect(
    page.getByRole("textbox", { name: "Price a month" }),
  ).toHaveValue("99");

  await page.goto("/tools/ab-test-sample-size?rate=lots&lift=900");
  await expect(headline(page)).toBeVisible();
  await expect(page).toHaveURL(/rate=3&lift=100/);
});

test("copy link copies the full result address", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Clipboard permissions are Chromium's");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await site(page);
  await page.goto("/tools/ab-test-sample-size?daily=500");
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(
    /\/tools\/ab-test-sample-size\?rate=3&lift=20&daily=500&variants=2$/,
  );
});

test("email me this sends the result's inputs and can subscribe too", async ({
  page,
}) => {
  await site(page);
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/audience/tools/email", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/tools/ab-test-sample-size?daily=500");
  const toggle = page.getByRole("button", { name: "Email me this" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const field = page.getByRole("textbox", {
    name: "Email address for your result",
  });
  await page.getByRole("button", { name: "Send it" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await field.fill("ada@example.com");
  await page.getByRole("checkbox", { name: /new tools and guides/ }).check();
  await page.screenshot({ path: test.info().outputPath("email-form.png") });
  await page.getByRole("button", { name: "Send it" }).click();
  await expect(page.getByText("On its way", { exact: true })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    slug: "ab-test-sample-size",
    query: "rate=3&lift=20&daily=500&variants=2",
    email: "ada@example.com",
    consent: expect.stringContaining("new tools and guides"),
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: test.info().outputPath("email-sent.png") });
});

test("without a booking link, the fallback carries the result", async ({
  page,
}) => {
  await site(page);
  await page.goto("/tools/ab-test-sample-size");
  const write = page.getByRole("link", { name: "Write to us" });
  await expect(write).toBeVisible();
  await expect(
    page.getByText(/Your result comes with the request/),
  ).toBeVisible();
  // Keep the mailto: from leaving the page, then read what it would send.
  await page.evaluate(() =>
    window.addEventListener("click", (event) => event.preventDefault()),
  );
  await write.click();
  const href = decodeURIComponent((await write.getAttribute("href")) ?? "");
  expect(href).toMatch(/^mailto:/);
  expect(href).toContain("Each version needs 13,914 visitors");
  expect(href).toContain("Booked from http");
});

test("with a booking link, the calendar opens in the page with notes", async ({
  page,
}) => {
  await site(page, "https://cal.com/team/30min");
  await page.goto("/tools/saas-revenue-calculator");
  await page.getByRole("button", { name: /Pick a time/ }).click();
  const frame = page.locator('iframe[title="Book a call"]');
  await expect(frame).toBeVisible();
  const src = new URL((await frame.getAttribute("src")) ?? "");
  expect(src.origin + src.pathname).toBe("https://cal.com/team/30min");
  expect(src.searchParams.get("notes")).toMatch(
    /^SaaS revenue calculator: 200 new customers a month/,
  );
  await page.getByRole("button", { name: "Close the calendar" }).click();
  await expect(frame).toBeHidden();
});
