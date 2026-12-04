import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// Audience (PRD 35) with the API stubbed: the forms' states, the email links'
// pages and Admin → Audience. Spam checks, tokens, consent and authorization
// are tested against a database in apps/server.
const now = "2026-11-20T10:00:00.000Z";
const template = (slug: string) => {
  const page = siteTemplate.find((item) => item.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: "",
    content: templateContent(page),
    publishedAt: now,
  };
};

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

/** A public page from the site template, with the template's footer. */
async function sitePage(page: BrowserPage, slug: string | null) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: slug
            ? template(slug)
            : {
                slug: "pricing",
                title: "Pricing",
                description: "Pricing",
                content: starterPageContent("Pricing"),
                publishedAt: now,
              },
          header: null,
          footer: template("site-footer"),
        },
      }),
  );
}

test("the footer signup confirms in place, names the address and lets you fix it", async ({
  page,
}) => {
  await sitePage(page, null);
  const posts: Record<string, unknown>[] = [];
  let result = "sent";
  await page.route("**/api/audience/subscribe", async (route) => {
    posts.push(route.request().postDataJSON());
    await new Promise((resolve) => setTimeout(resolve, 300));
    return route.fulfill({ json: { result } });
  });
  await page.goto("/pricing");
  const footer = page.getByRole("contentinfo");
  const email = footer.getByLabel("Email address");
  await email.scrollIntoViewIfNeeded();

  // A typo is caught before anything is sent.
  await email.fill("ada@example");
  await email.press("Enter");
  await expect(footer.getByText(/valid email/i)).toBeVisible();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  expect(posts).toHaveLength(0);

  await email.fill("Ada@Example.com");
  await footer.getByRole("button", { name: "Subscribe" }).click();
  await expect(footer.getByRole("button", { name: "Sending" })).toBeVisible();
  await expect(footer.getByText("Check your inbox")).toBeFocused();
  await expect(footer.getByText("ada@example.com")).toBeVisible();
  expect(posts[0]).toMatchObject({
    email: "ada@example.com",
    source: "footer",
    nickname: "",
  });
  expect(String(posts[0]?.consent)).toContain("unsubscribe");
  expect(page.url()).toContain("/pricing");

  // Fixing the address brings the form back with what was typed.
  await footer.getByRole("button", { name: "Wrong address? Fix it" }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue("Ada@Example.com");
  result = "already";
  await email.fill("grace@example.com");
  await email.press("Enter");
  await expect(footer.getByText("You're already subscribed")).toBeVisible();
});

test("a failed signup keeps the address and says why", async ({ page }) => {
  await sitePage(page, null);
  await page.route("**/api/audience/subscribe", (route) =>
    route.fulfill({
      status: 429,
      json: { message: "Too many requests; try again shortly" },
    }),
  );
  await page.goto("/pricing");
  const footer = page.getByRole("contentinfo");
  const email = footer.getByLabel("Email address");
  await email.fill("ada@example.com");
  await email.press("Enter");
  await expect(footer.getByText(/Wait a few minutes/)).toBeVisible();
  await expect(email).toHaveValue("ada@example.com");
});

test("the contact form validates inline, keeps the message on error and says what happens next", async ({
  page,
}) => {
  await sitePage(page, "contact");
  let fail = true;
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/audience/contact", (route) => {
    posts.push(route.request().postDataJSON());
    if (fail) return route.fulfill({ status: 503, body: "" });
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/contact");
  const form = page.getByRole("main");
  const send = form.getByRole("button", { name: "Send message" });
  await send.click();
  const name = form.getByRole("textbox", { name: /Full name/ });
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter your name")).toBeVisible();
  expect(posts).toHaveLength(0);

  // Errors clear as they're fixed.
  await name.fill("Ada Lovelace");
  await expect(page.getByText("Enter your name")).toBeHidden();
  await form
    .getByRole("textbox", { name: /Email address/ })
    .fill("ada@example.com");
  await form
    .getByRole("textbox", { name: /Message/ })
    .fill("We'd like a demo.");
  await form.getByRole("checkbox").check();
  await send.click();
  await expect(page.getByRole("alert")).toContainText("wasn't sent");
  await expect(form.getByRole("textbox", { name: /Message/ })).toHaveValue(
    "We'd like a demo.",
  );

  fail = false;
  await send.click();
  await expect(
    page.getByRole("heading", { name: /Thanks, Ada/ }),
  ).toBeFocused();
  await expect(page.getByText(/within a working day/)).toBeVisible();
  expect(posts.at(-1)).toMatchObject({
    name: "Ada Lovelace",
    email: "ada@example.com",
    message: "We'd like a demo.",
    page: "/contact",
  });
  await page.getByRole("button", { name: "Send another message" }).click();
  await expect(name).toBeFocused();
});

test("the guides page's gated download emails the checklist", async ({
  page,
}) => {
  await sitePage(page, "guides");
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/audience/downloads/request", (route) => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/guides");
  const form = page.locator("form", {
    has: page.getByRole("button", { name: "Email me the checklist" }),
  });
  await form.getByLabel("Email address").fill("ada@example.com");
  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Email me the checklist" }).click();
  await expect(page.getByText("ada@example.com")).toBeVisible();
  expect(posts[0]).toMatchObject({
    slug: "launch-checklist",
    email: "ada@example.com",
    source: "download:launch-checklist",
  });
  expect(String(posts[0]?.consent)).toContain("new guides");
});

test.describe("the email links' pages", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/auth/get-session*", (route) =>
      route.fulfill({ contentType: "application/json", body: "null" }),
    );
  });

  test("confirming says you're subscribed and is noindex", async ({ page }) => {
    await page.route("**/api/audience/confirm", (route) =>
      route.fulfill({
        json: {
          email: "ada@example.com",
          status: "confirmed",
          confirmedNow: true,
        },
      }),
    );
    await page.goto("/email/confirm?token=abcdefghijklmnopqrstuvwxyz");
    await expect(
      page.getByRole("heading", { name: "You're subscribed" }),
    ).toBeVisible();
    await expect(page.getByText("ada@example.com")).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(
      page.getByRole("link", { name: "Go to the site" }),
    ).toBeVisible();
    // Sent with a tool's result: the next step is that result, and only a
    // tool's address is ever followed.
    await page.goto(
      `/email/confirm?token=abcdefghijklmnopqrstuvwxyz&next=${encodeURIComponent("/tools/ab-test-sample-size?daily=500")}`,
    );
    await expect(
      page.getByRole("link", { name: "Open your result" }),
    ).toHaveAttribute("href", "/tools/ab-test-sample-size?daily=500");
    await page.goto(
      `/email/confirm?token=abcdefghijklmnopqrstuvwxyz&next=${encodeURIComponent("https://evil.example/tools/x")}`,
    );
    await expect(
      page.getByRole("link", { name: "Go to the site" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Open your result" }),
    ).toHaveCount(0);
  });

  test("unsubscribing happens on arrival and can be undone", async ({
    page,
  }) => {
    const calls: string[] = [];
    for (const action of ["unsubscribe", "resubscribe"])
      await page.route(`**/api/audience/${action}`, (route) => {
        calls.push(action);
        return route.fulfill({
          json: {
            email: "ada@example.com",
            status: action === "unsubscribe" ? "unsubscribed" : "confirmed",
          },
        });
      });
    await page.goto("/email/unsubscribe?token=abcdefghijklmnopqrstuvwxyz");
    await expect(
      page.getByRole("heading", { name: "You're unsubscribed" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Resubscribe/ }).click();
    await expect(
      page.getByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    expect(calls).toEqual(["unsubscribe", "resubscribe"]);
  });

  test("a download link opens the file; a broken one says so", async ({
    page,
  }) => {
    await page.route("**/api/audience/downloads/open", (route) =>
      route.fulfill({
        json: {
          title: "The launch checklist",
          description: "The checks we run.",
          url: "/downloads/launch-checklist.html",
          confirmed: false,
        },
      }),
    );
    await page.goto("/email/download?token=abcdefghijklmnopqrstuvwxyz");
    await expect(
      page.getByRole("link", { name: "Open The launch checklist" }),
    ).toHaveAttribute("href", "/downloads/launch-checklist.html");

    await page.goto("/email/download");
    await expect(
      page.getByRole("heading", { name: "This link doesn't work" }),
    ).toBeVisible();
  });
});

/** Admin → Audience's session and overview, for an admin or the demo. */
async function audienceAdmin(page: BrowserPage, role: "admin" | "viewer") {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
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
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 0,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  const daily = Array.from({ length: 30 }, (_, index) => ({
    day: new Date(Date.UTC(2026, 9, 30 + index)).toISOString().slice(0, 10),
    confirmed: index % 4,
    enquiries: index % 3 === 0 ? 1 : 0,
    downloads: index % 5,
  }));
  await page.route("**/api/admin/audience/overview", (route) =>
    route.fulfill({
      json: {
        totals: {
          confirmed: 42,
          pending: 3,
          unsubscribed: 2,
          newEnquiries: 2,
          enquiries: 9,
          downloadRequests: 20,
          downloadsOpened: 15,
        },
        daily,
        sources: ["footer", "blog"],
        email: {
          confirmation: false,
          download: true,
          enquiry: true,
          paywallLink: true,
          settings: ["AWS_SES_REGION", "EMAIL_FROM"],
        },
      },
    }),
  );
}

test("an admin reads the audience, filters subscribers and works through enquiries", async ({
  page,
}) => {
  await audienceAdmin(page, "admin");
  const subscriber = {
    id: "sub_1",
    email: "ada@example.com",
    status: "confirmed",
    source: "footer",
    consentText: "One email when a new version ships.",
    consentAt: now,
    firstPage: "/pricing",
    referrer: null,
    utmSource: "newsletter",
    utmMedium: null,
    utmCampaign: null,
    utmTerm: null,
    utmContent: null,
    createdAt: now,
    confirmedAt: now,
    unsubscribedAt: null,
    downloads: 1,
    // What they told the site in forms (PRD 95, part B).
    properties: {
      heard_from: {
        label: "A podcast or YouTube",
        value: "podcast",
        typed: false,
        formId: "form_1",
        at: now,
      },
      role: {
        label: "Marketing",
        value: "marketing",
        typed: false,
        formId: "form_2",
        at: now,
      },
    },
  };
  const subscriberQueries: URLSearchParams[] = [];
  await page.route("**/api/admin/audience/subscribers?*", (route) => {
    subscriberQueries.push(new URL(route.request().url()).searchParams);
    return route.fulfill({
      json: { subscribers: [subscriber], total: 1, page: 1, pageSize: 50 },
    });
  });
  const enquiry = (id: string, name: string) => ({
    id,
    name,
    email: `${name.toLowerCase()}@example.com`,
    company: null,
    website: null,
    topic: "Demo",
    message: `Hello from ${name}.`,
    page: "/contact",
    status: "new",
    createdAt: now,
    handledAt: null,
  });
  let handled = false;
  const enquiries = () => [
    handled
      ? { ...enquiry("enq_1", "Ada"), status: "handled", handledAt: now }
      : enquiry("enq_1", "Ada"),
    enquiry("enq_2", "Grace"),
  ];
  await page.route("**/api/admin/audience/enquiries?*", (route) =>
    route.fulfill({
      json: { enquiries: enquiries(), total: 2, page: 1, pageSize: 50 },
    }),
  );
  const patches: unknown[] = [];
  await page.route("**/api/admin/audience/enquiries/enq_1", (route) => {
    patches.push(route.request().postDataJSON());
    handled = true;
    return route.fulfill({ json: enquiries()[0] });
  });

  await page.goto("/admin/audience");
  await expect(page.getByText("Email isn't set up")).toBeVisible();
  await expect(page.getByText("Signups can't be confirmed.")).toBeVisible();
  // The settings for the provider chosen (SES here), not always Resend's.
  await expect(page.getByText("AWS_SES_REGION")).toBeVisible();
  await expect(page.getByText("EMAIL_FROM")).toBeVisible();
  await expect(page.getByText("RESEND_API_KEY")).toHaveCount(0);
  await expect(page.getByText("42", { exact: true })).toBeVisible();
  await expect(page.getByText("75% opened the link")).toBeVisible();
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
    "href",
    "/api/admin/audience/subscribers/export",
  );

  // Filtering puts the filter in the URL, the request and the export.
  await page.getByRole("button", { name: "All sources" }).click();
  await page.getByRole("menuitemradio", { name: "footer" }).click();
  await expect(page).toHaveURL(/source=footer/);
  await expect
    .poll(() => subscriberQueries.at(-1)?.get("source"))
    .toBe("footer");
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
    "href",
    "/api/admin/audience/subscribers/export?source=footer",
  );

  await page.getByRole("row", { name: /ada@example.com/ }).click();
  await expect(
    page.getByText("“One email when a new version ships.”"),
  ).toBeVisible();
  // The tag, not the admin menu's Newsletter link.
  await expect(page.getByText("newsletter", { exact: true })).toBeVisible();
  // What they told us in forms, by the question's key.
  const told = page.locator('[data-slot="panel-section"]', {
    hasText: "What they told us",
  });
  await expect(told.getByText("Heard from")).toBeVisible();
  await expect(told.getByText("A podcast or YouTube")).toBeVisible();
  await expect(told.getByText("Role")).toBeVisible();
  await expect(told.getByText("Marketing")).toBeVisible();

  // Enquiries: mark one handled and the next one opens.
  await page.getByRole("button", { name: "Close details" }).click();
  await page.getByRole("radio", { name: /Enquiries/ }).click();
  await expect(page).toHaveURL(/tab=enquiries/);
  await page.getByRole("row", { name: /Ada/ }).click();
  await expect(page.getByText("Hello from Ada.").last()).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Reply by email" }),
  ).toHaveAttribute("href", /^mailto:ada@example\.com\?subject=Re%3A%20Demo/);
  await page
    .getByRole("button", { name: "Mark handled and open the next" })
    .click();
  await expect(page).toHaveURL(/selected=enq_2/);
  expect(patches).toEqual([{ status: "handled" }]);
});

test("the read-only demo sees why it can't export the audience", async ({
  page,
}) => {
  await audienceAdmin(page, "viewer");
  await page.route("**/api/admin/audience/subscribers?*", (route) =>
    route.fulfill({
      json: { subscribers: [], total: 0, page: 1, pageSize: 50 },
    }),
  );
  const exports: string[] = [];
  await page.route("**/api/admin/audience/*/export*", (route) => {
    exports.push(route.request().url());
    return route.fulfill({ status: 403, json: {} });
  });

  await page.goto("/admin/audience");
  // The server refuses a viewer's export (PRD 114), so there's no download
  // to follow: a disabled button, and the reason on hover and focus.
  const button = page.getByRole("button", { name: "Export CSV" });
  await expect(button).toBeDisabled();
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
  await page.locator('[data-export="read-only"]').hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "Only admins can export: this read-only account shows people masked.",
  );
  expect(exports).toEqual([]);
});
