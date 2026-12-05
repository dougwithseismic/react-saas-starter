import { expect, type Page, test } from "@playwright/test";
import {
  type AccessRule,
  lockedPageNode,
  overlayStarterContent,
  overlayStarterSettings,
  type PageComponentName,
  type PageContent,
  type PageMeter,
  type PaywallOverview,
  type SitePaywall,
  type SiteStatus,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Free reads, "Free with your email" and early access (PRD 94, part B),
// against a stubbed API. A visitor: a page opened with a free read says
// so and counts down; the next one is sealed with the month's real count
// and when it starts again; a copy sealed without asking the meter is
// asked for once more; an address opens an email-locked page at once, and
// an account whose address isn't verified is asked to verify it first; an
// early-access lock says when it opens. An admin: Admin → Paywalls, and a
// page's free reads and early access set on the site's clock. What the
// server counts, seals and opens is tested against a database in
// apps/server (tests/integration/paywall-meter.test.ts).
const now = "2026-12-01T10:00:00.000Z";
const resets = "2027-01-01T00:00:00.000Z";

const node = (
  name: PageComponentName,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  isCanvas = false,
) => ({
  type: { resolvedName: name },
  isCanvas,
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

const keepReading: SitePaywall = (() => {
  const settings = overlayStarterSettings("paywall-keep-reading");
  return {
    id: "page_pw_in",
    name: "page_pw_in",
    title: "Keep reading",
    settings,
    content: overlayStarterContent("paywall-keep-reading", {
      title: "Keep reading",
      settings,
    }),
  };
})();

const words =
  "Most of the growth came from customers who moved to a yearly plan, and churn fell for the third quarter running.";

/** A section with a heading and a paragraph. */
function section(content: PageContent, id: string, heading: string) {
  content[id] = node("Section", {}, "ROOT", [`${id}-h`, `${id}-p`], true);
  content[`${id}-h`] = node(
    "Text",
    { text: heading, tag: "h2", preset: "h2" },
    id,
  );
  content[`${id}-p`] = node("Text", { text: words, tag: "p" }, id);
}

/**
 * A guide as the server sends it: whole, with the free-read note where
 * its paywall would be (`read`); or its first section and the page's
 * sealed lock (with `meter` when free reads apply, `opensAt` for early
 * access); or whole, for a visitor who passes.
 */
function guide(
  title: string,
  shown: "read" | "sealed" | "open",
  lock: { rule: AccessRule; meter?: boolean; opensAt?: string } = {
    rule: { paid: true },
    meter: true,
  },
): PageContent {
  const content: PageContent = { ROOT: node("Page", {}, null, [], true) };
  section(content, "intro", title);
  content.ROOT?.nodes.push("intro");
  if (shown === "sealed") {
    content[lockedPageNode] = node(
      "Locked",
      {
        rule: lock.rule,
        paywall: keepReading.id,
        otherwise: "paywall",
        sealed: true,
        page: true,
        ...(lock.meter ? { meter: true } : {}),
        ...(lock.opensAt ? { opensAt: lock.opensAt } : {}),
      },
      "ROOT",
      [],
      true,
    );
    content.ROOT?.nodes.push(lockedPageNode);
    return content;
  }
  if (shown === "read") {
    content[lockedPageNode] = node(
      "Locked",
      {
        rule: lock.rule,
        paywall: keepReading.id,
        otherwise: "paywall",
        metered: true,
      },
      "ROOT",
    );
    content.ROOT?.nodes.push(lockedPageNode);
  }
  section(content, "members", "The members' part");
  content.ROOT?.nodes.push("members");
  return content;
}

type Answer = {
  content: PageContent;
  meter?: PageMeter;
  paywalls?: SitePaywall[];
  timeZone?: string;
};

/** The site's pages by path; each request gets its path's next answer. */
async function site(page: Page, answers: Record<string, Answer[]>) {
  const asked: string[] = [];
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      asked.push(path ?? "");
      const list = answers[path ?? ""] ?? [];
      const answer = list.length > 1 ? (list.shift() as Answer) : list[0];
      if (!answer) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({
        json: {
          page: {
            slug: (path ?? "/").slice(1),
            title: "Guide",
            description: "",
            content: answer.content,
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: true,
          signedIn: false,
          timeZone: answer.timeZone ?? "UTC",
          ...(answer.paywalls ? { paywalls: answer.paywalls } : {}),
          ...(answer.meter ? { meter: answer.meter } : {}),
        },
      });
    },
  );
  return { asked };
}

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

test("a page read with a free read says so and counts down; past the last, it's sealed", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await site(page, {
    "/guide-one": [
      {
        content: guide("Pricing guide", "read"),
        meter: { limit: 3, used: 2, left: 1, resets, opened: true },
      },
    ],
    "/guide-four": [
      {
        content: guide("Churn guide", "sealed"),
        meter: { limit: 3, used: 3, left: 0, resets, opened: false },
        paywalls: [keepReading],
      },
    ],
  });

  await page.goto("/guide-one");
  const note = page.locator("aside.site-meter-note");
  await expect(note).toContainText("You're reading this with a free read.");
  await expect(note).toContainText("1 of 3 free reads left this month.");
  // All of it, the note where the paywall would be.
  await expect(
    page.getByRole("heading", { name: "The members' part" }),
  ).toBeVisible();
  // What opens it for good, folded away.
  await expect(note.getByRole("link", { name: /^Choose / })).toBeHidden();
  await note.getByText("Read everything").click();
  await expect(
    note.getByRole("link", { name: /^Choose / }).first(),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  // The next page is past the month's reads: sealed, with the real count
  // and when it starts again.
  await page.goto("/guide-four");
  await expect(
    page.getByText(
      "You've used your 3 free reads this month. Free reads start again on 1 January.",
    ),
  ).toBeVisible();
  const wall = page.getByRole("region", { name: "Keep reading" });
  await expect(wall).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "The members' part" }),
  ).toHaveCount(0);
  await expect(page.locator("aside.site-meter-note")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("a copy sealed without asking the meter is asked for again, once", async ({
  page,
}) => {
  // The first answer is the shared copy a crawler gets (no meter); the
  // browser's own uses a read.
  const { asked } = await site(page, {
    "/guide-two": [
      { content: guide("Pricing guide", "sealed"), paywalls: [keepReading] },
      {
        content: guide("Pricing guide", "read"),
        meter: { limit: 3, used: 1, left: 2, resets, opened: true },
      },
    ],
  });
  await page.goto("/guide-two");
  await expect(
    page.getByRole("heading", { name: "The members' part" }),
  ).toBeVisible();
  await expect(page.locator("aside.site-meter-note")).toContainText(
    "2 of 3 free reads left this month.",
  );
  // No loop: one more ask, and that's all.
  await page.waitForTimeout(500);
  expect(asked.filter((path) => path === "/guide-two")).toHaveLength(2);
});

test("Free with your email opens the page at once and says to confirm", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const sent: Record<string, unknown>[] = [];
  await site(page, {
    "/members-guide": [
      {
        content: guide("Members guide", "sealed", { rule: { email: true } }),
        paywalls: [keepReading],
      },
      { content: guide("Members guide", "open", { rule: { email: true } }) },
    ],
  });
  await page.route("**/api/site/paywall-email", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        state: "open",
        confirmed: false,
        result: "sent",
        joined: true,
        link: "sent",
      },
    });
  });
  await page.goto("/members-guide");
  const wall = page.getByRole("region", { name: "Keep reading" });
  await expect(wall).toBeVisible();
  // The email, the consent line, and a button that waits for consent.
  const email = wall.getByRole("textbox", { name: "Your email" });
  const submit = wall.getByRole("button", { name: "Read on free" });
  await expect(submit).toBeDisabled();
  await email.fill("reader@example.com");
  await wall
    .getByRole("checkbox", {
      name: "Send me email from this site. I can unsubscribe at any time.",
    })
    .check();
  await expect(submit).toBeEnabled();
  // A person takes a moment; the server counts the time as a bot check.
  await page.waitForTimeout(1600);
  await submit.click();

  await expect(
    page.getByRole("heading", { name: "The members' part" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "You're in. Confirm your email from your inbox" }),
  ).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    email: "reader@example.com",
    consent: "Send me email from this site. I can unsubscribe at any time.",
    path: "/members-guide",
    paywall: keepReading.id,
    nickname: "",
  });
  expect(Number(sent[0]?.elapsedMs)).toBeGreaterThan(1500);
  expect(await overflowsSideways(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("signed in with an address not verified yet, it asks to verify first", async ({
  page,
}) => {
  await site(page, {
    "/members-guide": [
      {
        content: guide("Members guide", "sealed", { rule: { email: true } }),
        paywalls: [keepReading],
      },
    ],
  });
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_ada",
          userId: "user_ada",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_ada",
          name: "Ada",
          email: "ada@example.com",
          emailVerified: false,
          onboardedAt: now,
          role: "user",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  const sent: unknown[] = [];
  await page.route("**/api/site/paywall-email", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        state: "verify",
        confirmed: false,
        result: "sent",
        joined: false,
        link: "none",
      },
    });
  });
  const verifications: unknown[] = [];
  await page.route("**/api/auth/send-verification-email", (route) => {
    verifications.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: true } });
  });
  await page.goto("/members-guide");
  const wall = page.getByRole("region", { name: "Keep reading" });
  // Signed in, it's the account's address: no field for one.
  await expect(wall).toContainText(
    "With ada@example.com. We'll ask you to confirm it first.",
  );
  await expect(wall.getByRole("textbox", { name: "Your email" })).toHaveCount(
    0,
  );
  await wall.getByRole("checkbox").check();
  await page.waitForTimeout(1600);
  await wall.getByRole("button", { name: "Read on free" }).click();
  await expect(wall).toContainText(
    "Confirm your email address (ada@example.com) first, then you can read on free.",
  );
  expect(sent[0]).not.toHaveProperty("email");
  await wall.getByRole("button", { name: "Send the confirmation" }).click();
  await expect(wall).toContainText(
    "Sent. Open the link in the email to ada@example.com",
  );
  expect(verifications[0]).toMatchObject({ email: "ada@example.com" });
  await expect(
    page.getByRole("heading", { name: "The members' part" }),
  ).toHaveCount(0);
});

test("early access says when the page opens to everyone, on the site's clock", async ({
  page,
}) => {
  await site(page, {
    "/launch-notes": [
      {
        content: guide("Launch notes", "sealed", {
          rule: { paid: true },
          opensAt: "2026-12-15T09:00:00.000Z",
        }),
        paywalls: [keepReading],
        timeZone: "Europe/London",
      },
    ],
  });
  await page.goto("/launch-notes");
  await expect(
    page.getByText(
      "Members first. Open to everyone from 09:00 GMT on 15 December 2026.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Keep reading" }),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

/* Admin ------------------------------------------------------------------ */

const status: SiteStatus = {
  mode: "live",
  launchAt: null,
  backBy: null,
  timeZone: "Europe/London",
  changedAt: null,
  changedBy: null,
  pages: { comingSoon: null, maintenance: null },
  open: [],
  rendering: true,
};

async function admin(page: Page) {
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_grace",
          userId: "user_grace",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_grace",
          name: "Grace",
          email: "grace@example.com",
          emailVerified: true,
          onboardedAt: now,
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({ json: status }),
  );
}

function overview(reads: number): PaywallOverview {
  return {
    pages: [
      {
        id: "page_guide",
        slug: "guides/pricing",
        title: "Pricing guide",
        status: "published",
        access: {
          rule: { paid: true },
          paywall: null,
          visible: 1,
          meter: true,
        },
        from: "page",
        folder: null,
        blocks: 0,
        rule: "Any paid plan: any of our paid plans",
      },
    ],
    folders: [],
    sections: [],
    answers: [
      {
        id: "answer_one",
        slug: "how-much",
        question: "How much does it cost?",
        status: "published",
        access: {
          rule: { email: true },
          paywall: null,
          opensAt: "2026-12-15T09:00:00.000Z",
        },
        rule: "Email: your email",
        meter: false,
        opensAt: "2026-12-15T09:00:00.000Z",
      },
    ],
    defaultPaywall: null,
    meter: {
      reads,
      timeZone: "Europe/London",
      month: "2026-12",
      resets,
      locks: 1,
      used: 0,
      readers: 0,
    },
    earnings: {
      days: 30,
      shows: 0,
      clicks: 0,
      conversions: 0,
      trials: 0,
      mrr: [],
      sales: [],
      paywalls: [],
      pages: [],
    },
    emails: { joined: 0, confirmed: 0 },
  };
}

test("Admin → Paywalls lists what's locked and sets the free reads", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await admin(page);
  let reads = 3;
  const saved: unknown[] = [];
  await page.route("**/api/admin/paywalls/overview", (route) =>
    route.fulfill({ json: overview(reads) }),
  );
  await page.route("**/api/admin/paywalls/meter", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { reads } });
    const body = route.request().postDataJSON() as { reads: number };
    saved.push(body);
    reads = body.reads;
    return route.fulfill({ json: body });
  });
  await page.goto("/admin/paywalls");
  await expect(
    page.getByRole("heading", { name: "Paywalls", exact: true }),
  ).toBeVisible();
  // What's locked, with its lead-ins in words, on the site's clock.
  const locks = page.getByRole("region", { name: "What's locked" });
  await expect(locks).toContainText("Pricing guide");
  await expect(locks).toContainText("Free reads count");
  await expect(locks).toContainText("How much does it cost?");
  await expect(locks).toContainText(
    "Open to everyone from 09:00 GMT on 15 December 2026",
  );
  // Nothing happened yet: said so, nothing invented.
  await expect(
    page.getByText("No paywall has shown in the last 30 days."),
  ).toBeVisible();
  await expect(
    page.getByText("No one has given their email on a paywall yet."),
  ).toBeVisible();

  const freeReads = page.getByRole("region", { name: "Free reads" });
  await expect(freeReads).toContainText(
    "Months start on the 1st in Europe/London.",
  );
  const field = freeReads.getByRole("spinbutton", {
    name: "Free reads a month",
  });
  await expect(field).toHaveValue("3");
  const save = freeReads.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await field.fill("31");
  await expect(freeReads).toContainText("Choose 0 to 30.");
  await expect(save).toBeDisabled();
  await field.fill("5");
  await save.click();
  await expect(
    page.getByText("Visitors get 5 free reads a month"),
  ).toBeVisible();
  expect(saved).toEqual([{ reads: 5 }]);
  await field.fill("0");
  await expect(freeReads).toContainText(
    "0 turns free reads off: locked pages open only by their rule.",
  );
  expect(await overflowsSideways(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("Admin → Paywalls fits a phone, long names and all", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await admin(page);
  const long =
    "The complete and unabridged guide to pricing a subscription business in its first year";
  const unbroken =
    "averyveryverylongtitlewithnospacesatallthatkeepsongoingandgoing";
  const data = overview(3);
  data.pages = [
    { ...data.pages[0], title: long } as PaywallOverview["pages"][number],
    {
      ...data.pages[0],
      id: "page_unbroken",
      slug: "guides/unbroken",
      title: unbroken,
    } as PaywallOverview["pages"][number],
  ];
  data.answers = [
    {
      ...data.answers[0],
      question: `${long}, and what should it cost when the market moves?`,
    } as PaywallOverview["answers"][number],
  ];
  data.earnings = {
    ...data.earnings,
    shows: 1200,
    clicks: 300,
    conversions: 13,
    // A store sale too (PRD 94, part C): the tables gain a column and
    // still fit.
    sales: [{ currency: "eur", amount: 4_900 }],
    paywalls: [
      {
        id: "default",
        title: "The plain message (no paywall published)",
        deleted: false,
        shows: 1200,
        clicks: 300,
        conversions: 12,
        mrr: [{ currency: "usd", amount: 22_800 }],
        sales: [],
        joined: 40,
      },
      {
        id: "pw_long",
        title: `${long} paywall`,
        deleted: false,
        shows: 10,
        clicks: 2,
        conversions: 1,
        mrr: [],
        sales: [{ currency: "eur", amount: 4_900 }],
        joined: 0,
      },
    ],
    pages: [
      {
        path: `/guides/${unbroken}/${unbroken}`,
        conversions: 13,
        mrr: [{ currency: "usd", amount: 22_800 }],
        sales: [{ currency: "eur", amount: 4_900 }],
      },
    ],
  };
  data.emails = { joined: 40, confirmed: 31 };
  await page.route("**/api/admin/paywalls/overview", (route) =>
    route.fulfill({ json: data }),
  );
  await page.goto("/admin/paywalls");
  await expect(
    page.getByRole("region", { name: "What's locked" }),
  ).toContainText(unbroken);
  await expect(
    page.getByText("40 addresses given on paywalls, 31 confirmed since."),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "What it earns" }),
  ).toContainText("Store sales");
  // Every table fits its own box: nothing scrolls sideways inside it.
  const tables = page.locator('[data-slot="table-container"]');
  await expect(tables).toHaveCount(3);
  const widths = await tables.evaluateAll((boxes) =>
    boxes.map((box) => ({ scroll: box.scrollWidth, client: box.clientWidth })),
  );
  for (const { scroll, client } of widths)
    expect(scroll).toBeLessThanOrEqual(client + 1);
  expect(await overflowsSideways(page)).toBe(false);
});
