import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type BookingPage,
  type BookingPagePreview,
  bookingClock,
  bookingPageSlugs,
  inlineMarkdownFormat,
  type PageContent,
  type PublicBooking,
  type SiteBooking,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// A booking type's page designed like any page (PRD 156, part D), against
// a stubbed API. Once the site's Booking type page is published, /book/
// <slug> is drawn from it: the template's reads as the page always did
// (All sessions, the type's name, its length, price and description beside
// the open times) and books through the same form, and a design's layers
// fill in from the type, its Host block among them, and another type's
// link starts its form afresh. In the editor the page previews any type
// (an admin's hidden ones too) with made-up times; a Host
// with no host shows faded with why; Insert has the blocks in a Booking
// group. The booking path itself (slots, holds, the rate limit) is tested
// in bookings.spec.ts and against a database in apps/server.
test.use({ timezoneId: "Europe/London" });

const now = "2026-12-10T10:00:00.000Z";
const zone = "Europe/London";
const day = 86_400_000;
const base = Math.floor(Date.now() / day) * day + 14 * day;
const slots = [10, 11, 14].map((hour) =>
  new Date(base + hour * 3_600_000).toISOString(),
);
const [, second] = slots as [string, string, string];

const intro: SiteBooking = {
  type: {
    slug: "intro-call",
    title: "Intro call",
    description: "Thirty minutes to see whether we're a fit.",
    minutes: 30,
    price: 0,
  },
  currency: "GBP",
  meeting: "Google Meet",
  host: { name: "Sam Rivera", photo: null, href: "/members/sam" },
};
const secret: SiteBooking = {
  type: {
    slug: "secret-session",
    title: "Secret session",
    description: "",
    minutes: 90,
    price: 12000,
  },
  currency: "GBP",
  meeting: "",
  host: null,
  preview: true,
};
const deepDive: SiteBooking = {
  type: {
    slug: "deep-dive",
    title: "Deep dive",
    description: "Ninety minutes on one problem.",
    minutes: 90,
    price: 20000,
  },
  currency: "GBP",
  meeting: "Zoom",
  host: null,
};

const timesOf = (booking: SiteBooking): BookingPage => ({
  type: booking.type,
  currency: booking.currency,
  hostTimeZone: zone,
  slots,
  payable: true,
  credits: [],
});
const booked: PublicBooking = {
  title: intro.type.title,
  minutes: 30,
  startsAt: second,
  endsAt: new Date(new Date(second).getTime() + 30 * 60_000).toISOString(),
  status: "confirmed",
  cancelReason: null,
  name: "Ada Lovelace",
  email: "ada@example.com",
  timeZone: zone,
  hostTimeZone: zone,
  price: 0,
  currency: "gbp",
  meetingUrl: "https://meet.example.test/ada",
  calendar: "/api/bookings/bk1.sig/ics",
  changeUntil: new Date(new Date(second).getTime() - day).toISOString(),
  reservedUntil: null,
  confirming: false,
  typeHref: "/book/intro-call",
  credit: null,
};

const typePage = (() => {
  const found = siteTemplate.find(
    (each) => each.slug === bookingPageSlugs.type,
  );
  if (!found) throw new Error("No Booking type page in the template");
  return found;
})();

const node = (
  type: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  name?: string,
) => ({
  type: { resolvedName: type },
  isCanvas: nodes.length > 0,
  props,
  displayName: type,
  custom: name ? { displayName: name } : {},
  parent,
  hidden: false,
  nodes,
  linkedNodes: {},
});

/** A design of its own: a line of fields, the host, the times bare. */
const designed = {
  ROOT: node("Page", {}, null, ["title", "line", "host", "times"]),
  title: node(
    "Text",
    { text: "{booking.title}", tag: "h1" },
    "ROOT",
    [],
    "Name",
  ),
  line: node(
    "Text",
    { text: "{booking.length} on {booking.meeting}, {booking.price}" },
    "ROOT",
    [],
    "Facts",
  ),
  host: node("BookingHost", {}, "ROOT", [], "Host"),
  times: node("BookingTimes", { about: false }, "ROOT", [], "Times"),
} as unknown as PageContent;

const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );

/** A visitor, signed out: each type's page (intro-call's) drawn as `design`. */
async function visit(
  page: BrowserPage,
  design: unknown,
  types: SiteBooking[] = [intro],
) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const booking = types.find((each) => path === `/book/${each.type.slug}`);
      if (!booking)
        return route.fulfill({ status: 404, json: { error: "Not found" } });
      return route.fulfill({
        json: {
          header: null,
          footer: null,
          experiments: [],
          path,
          page: {
            slug: typePage.slug,
            title: typePage.title,
            description: "",
            content: design,
            publishedAt: now,
          },
          booking,
        },
      });
    },
  );
  const sent: unknown[] = [];
  for (const booking of types)
    await page.route(`**/api/book/${booking.type.slug}`, (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: timesOf(booking) });
      sent.push(route.request().postDataJSON());
      return route.fulfill({
        json: { kind: "booked", href: "/bookings/bk1.sig" },
      });
    });
  await page.route("**/api/bookings/bk1.sig", (route) =>
    route.fulfill({ json: booked }),
  );
  return { sent };
}

test("the template's Booking type page reads as the booking page did and books the same way", async ({
  page,
}) => {
  const { sent } = await visit(page, templateContent(typePage));
  await page.goto("/book/intro-call");
  await expect(
    page.getByRole("heading", { level: 1, name: intro.type.title }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Intro call/);
  await expect(
    page.getByRole("link", { name: "All sessions" }),
  ).toHaveAttribute("href", "/book");
  // The type's length, price and description beside its times.
  const facts = page.locator(".bk-type-facts");
  await expect(facts).toContainText("30 minutes");
  await expect(facts).toContainText("Free");
  await expect(page.getByText(intro.type.description)).toBeVisible();
  await expect(page.getByLabel("Times in")).toHaveValue(zone);
  const times = page.locator(".bk-time");
  await expect(times).toHaveText(slots.map((slot) => bookingClock(slot, zone)));
  expect(await noSideScroll(page)).toBe(true);

  // The same form books it.
  await page
    .getByRole("button", { name: bookingClock(second, zone), exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your details", level: 2 }),
  ).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Your email").fill("ada@example.com");
  await page.getByRole("button", { name: "Book it" }).press("Enter");
  await expect(page).toHaveURL(/\/bookings\/bk1\.sig$/);
  expect(sent).toEqual([
    expect.objectContaining({
      startsAt: second,
      name: "Ada Lovelace",
      email: "ada@example.com",
    }),
  ]);
  await expect(
    page.getByText("You're booked. We've emailed ada@example.com."),
  ).toBeVisible();
});

test("a designed Booking type page fills its layers in from the type, with its host", async ({
  page,
}) => {
  await visit(page, designed);
  await page.goto("/book/intro-call");
  await expect(
    page.getByRole("heading", { level: 1, name: intro.type.title }),
  ).toBeVisible();
  await expect(
    page.getByText("30 minutes on Google Meet, Free", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Sam Rivera/ })).toHaveAttribute(
    "href",
    "/members/sam",
  );
  // Times without the length and description beside them.
  await expect(page.locator(".bk-time").first()).toBeVisible();
  await expect(page.getByText(intro.type.description)).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

test("another type's link starts its form afresh", async ({ page }) => {
  // The template's page with links to both types above it.
  const content = templateContent(typePage) as Record<
    string,
    { nodes?: string[] }
  >;
  const linked = {
    ...content,
    ROOT: { ...content.ROOT, nodes: ["types", ...(content.ROOT?.nodes ?? [])] },
    types: node(
      "Text",
      {
        text: [intro, deepDive]
          .map(({ type }) => `[${type.title}](/book/${type.slug})`)
          .join(" · "),
        format: inlineMarkdownFormat,
        tag: "p",
      },
      "ROOT",
    ),
  };
  await visit(page, linked, [intro, deepDive]);
  const linkTo = (booking: SiteBooking) =>
    page
      .getByRole("main")
      .getByRole("link", { name: booking.type.title, exact: true });
  const pick = async (name: string) => {
    await page
      .getByRole("button", { name: bookingClock(second, zone), exact: true })
      .click();
    await page.getByLabel("Your name").fill(name);
  };
  const fresh = async (booking: SiteBooking) => {
    await expect(
      page.getByRole("heading", { level: 1, name: booking.type.title }),
    ).toBeVisible();
    // No time picked and nothing typed: the form is this type's own.
    await expect(page.locator(".bk-time").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Your details", level: 2 }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Your name")).toHaveCount(0);
  };

  await page.goto("/book/intro-call");
  await pick("Ada Lovelace");
  await linkTo(deepDive).click();
  await expect(page).toHaveURL(/\/book\/deep-dive$/);
  await fresh(deepDive);
  await expect(page.locator(".bk-type-facts")).toContainText("£200.00");

  // Back to a type whose times are already loaded, so nothing waits to
  // draw them: still a form of its own, not the one left on the other.
  await pick("Grace Hopper");
  await linkTo(intro).click();
  await expect(page).toHaveURL(/\/book\/intro-call$/);
  await fresh(intro);
});

/* The editor ------------------------------------------------------------- */

const design = {
  id: "page_booking_type",
  slug: bookingPageSlugs.type,
  title: "Booking type",
  description: "",
  status: "published" as const,
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  content: designed,
  access: null,
  accessFolder: null,
};

async function admin(page: BrowserPage) {
  // Whatever the editor asks that this test doesn't answer finds nothing.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await stubShell(page);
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
          onboardedAt: now,
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) =>
    route.fulfill({ json: design }),
  );
  const asked: (string | null)[] = [];
  await page.route("**/api/admin/bookings/page-preview*", (route) => {
    const type = new URL(route.request().url()).searchParams.get("type");
    asked.push(type);
    const preview: BookingPagePreview = {
      items: [
        { ...intro.type, id: "bt_intro", status: "active" },
        { ...secret.type, id: "bt_secret", status: "hidden" },
      ].map(({ id, slug, title, status }) => ({
        id,
        slug,
        title,
        status: status as "active" | "hidden",
      })),
      shown: type === secret.type.slug ? secret : intro,
    };
    return route.fulfill({ json: preview });
  });
  // The editor's times are made up: none are asked for.
  const timesAsked: string[] = [];
  await page.route(/\/api\/book\/[^/?]+$/, (route) => {
    timesAsked.push(route.request().url());
    return route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  return { asked, timesAsked };
}

test("an admin designs the Booking type page with any type, hidden ones too, and finds the booking blocks in Insert", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const { asked, timesAsked } = await admin(page);
  await page.goto(`/admin/pages/${design.id}/edit`);
  // The first spec to open the editor may wait for the dev server to
  // build it.
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");

  // The first open type fills the design in, its host and made-up times.
  await expect(
    page.getByRole("button", { name: `Previewing: ${intro.type.title}` }),
  ).toBeVisible();
  await expect(
    canvas.getByText("30 minutes on Google Meet, Free", { exact: true }),
  ).toBeVisible();
  await expect(canvas.getByText("Sam Rivera")).toBeVisible();
  await expect(canvas.locator(".bk-time").first()).toBeVisible();
  await expect(canvas.locator("[data-field-hidden]")).toHaveCount(0);

  // Previewing the hidden one: no host or meeting link, so the Host block
  // and the line are faded with why, and the address keeps the choice.
  await page
    .getByRole("button", { name: `Previewing: ${intro.type.title}` })
    .click();
  await page
    .getByRole("combobox", { name: "Search booking types" })
    .fill("secret");
  await page.getByRole("option", { name: /^Secret session/ }).click();
  await expect(page).toHaveURL(/[?&]type=secret-session/);
  await expect(
    canvas.getByRole("heading", { name: secret.type.title }),
  ).toBeVisible();
  await expect(
    canvas
      .getByText(
        "Secret session is hidden: visitors can't open its page or book it.",
      )
      .first(),
  ).toBeVisible();
  await expect(
    canvas.locator('[data-field-hidden][title^="Hidden on the site"]').first(),
  ).toBeVisible();
  await expect(canvas.getByText(/has no host/).first()).toBeVisible();
  expect(asked).toContain(secret.type.slug);

  // The made-up one, to design with.
  await page
    .getByRole("button", { name: `Previewing: ${secret.type.title}` })
    .click();
  await page.getByRole("option", { name: /^Sample booking type/ }).click();
  await expect(page).toHaveURL(/[?&]type=_sample/);
  await expect(
    page.getByRole("button", { name: "Previewing: Sample booking type" }),
  ).toBeVisible();
  expect(timesAsked).toEqual([]);

  // Insert has the booking type's blocks in their own group.
  await page.getByRole("tab", { name: "Insert" }).click();
  for (const name of ["Times", "Host"])
    await expect(
      page.getByRole("button", { name: new RegExp(`^${name}\\b`) }).first(),
    ).toBeVisible();
});
