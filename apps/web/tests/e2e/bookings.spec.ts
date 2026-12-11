import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminBooking,
  type AdminBookingCredit,
  type AdminBookingList,
  type AdminBookingPackage,
  type AdminBookingType,
  type BookingAvailability,
  type BookingCalendar,
  type BookingPage,
  type BookingTypeList,
  bookingClock,
  bookingDayWords,
  bookingWhenWords,
  defaultBookingWeekly,
  formatPrice,
  type PublicBooking,
  type PublicBookingPackage,
  readOnlyMessage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";
import { stubShell } from "./shell";

// Paid one-to-one sessions (PRD 153, part A), against a stubbed API. A
// booker in New York opens /book, picks a session and reads its times in
// their own time zone (the host is in London), changes the zone and back,
// and books a free session with their name and email, landing on the
// booking's page with the meeting link and calendar links. A paid one says
// plainly when someone else took the time first, holds the next one while
// Stripe's form takes the payment, and the booking's page waits for the
// webhook. A booking moves to another time (a time just taken is refused)
// and is cancelled with its refund said. Admin → Bookings lists them with
// the tab in the address and cancels one; the read-only demo changes
// nothing. Packages of sessions (part B2): sold on /book (signed in to
// buy), booked from with no checkout, and run from Admin → Bookings →
// Packages with each buyer's sessions. The slot race, holds, payments,
// credits, emails and the demo's masking are tested against a database in
// apps/server.
test.use({ timezoneId: "America/New_York" });

const zone = "America/New_York";
const host = "Europe/London";
const now = new Date().toISOString();
const minute = 60_000;
const day = 86_400_000;
// Three weeks ahead, from midnight UTC: 14:00 and 14:30 in London, and
// 03:00 London the next day, which is still the evening before in New York.
const base = Math.floor(Date.now() / day) * day + 21 * day;
const iso = (at: number) => new Date(at).toISOString();
const slots = [
  iso(base + 14 * 60 * minute),
  iso(base + 14.5 * 60 * minute),
  iso(base + day + 3 * 60 * minute),
  iso(base + 2 * day + 15 * 60 * minute),
];
const [first, second, late, later] = slots as [string, string, string, string];

const intro = {
  slug: "intro-call",
  title: "Intro call",
  description: "Thirty minutes to see whether we're a fit.",
  minutes: 30,
  price: 0,
};
const strategy = {
  slug: "strategy-session",
  title: "Strategy session",
  description: "An hour on your pricing and your next launch.",
  minutes: 60,
  price: 12000,
};
const types: BookingTypeList = {
  types: [intro, strategy],
  packages: [],
  currency: "gbp",
};
const fivePack: PublicBookingPackage = {
  id: "pk_five",
  title: "Five strategy sessions",
  sessions: 5,
  price: 50000,
  expiryDays: 90,
  type: { slug: strategy.slug, title: strategy.title, minutes: 60 },
};
const pageOf = (
  type: typeof intro,
  changes: Partial<BookingPage> = {},
): BookingPage => ({
  type,
  currency: "gbp",
  hostTimeZone: host,
  slots,
  payable: true,
  credits: [],
  ...changes,
});
const booking = (changes: Partial<PublicBooking> = {}): PublicBooking => {
  const startsAt = changes.startsAt ?? second;
  const minutes = changes.minutes ?? intro.minutes;
  return {
    title: intro.title,
    minutes,
    startsAt,
    endsAt: iso(new Date(startsAt).getTime() + minutes * minute),
    status: "confirmed",
    cancelReason: null,
    name: "Ada Lovelace",
    email: "ada@example.com",
    timeZone: zone,
    hostTimeZone: host,
    price: 0,
    currency: "gbp",
    meetingUrl: "https://meet.example.test/ada",
    calendar: "/api/bookings/bk1.sig/ics",
    changeUntil: iso(new Date(startsAt).getTime() - day),
    reservedUntil: null,
    confirming: false,
    typeHref: "/book/intro-call",
    credit: null,
    ...changes,
  };
};

const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    if (!cancelledApiFetch(page, error.message)) errors.push(error.message);
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** A visitor, signed out, on the site's own header. */
async function visitor(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  const header = siteTemplate.find((entry) => entry.slug === "site-header");
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: null,
          path: "/",
          header: header && {
            slug: "site-header",
            title: "Header",
            description: "",
            content: templateContent(header),
            publishedAt: now,
          },
          footer: null,
          experiments: [],
        },
      }),
  );
  await page.route("**/api/book", (route) => route.fulfill({ json: types }));
}

/** Stripe.js, standing in for Stripe's embedded form. */
async function stubStripe(page: BrowserPage) {
  await page.route("https://js.stripe.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Stripe = Object.assign(function () {
        return {
          createEmbeddedCheckoutPage: async ({ clientSecret }) => ({
            mount(host) {
              const form = document.createElement("div");
              form.setAttribute("data-testid", "stripe-form");
              form.textContent = "Stripe's form for " + clientSecret;
              host.appendChild(form);
            },
            destroy() {},
          }),
        };
      }, { version: "endive" });`,
    }),
  );
}

const taken = {
  status: 409,
  json: {
    error: {
      code: "CONFLICT",
      message: "That time has just gone. Choose another from the times shown.",
      requestId: "req_e2e",
    },
  },
};

test("a booker reads the times in their own time zone, books a free session and lands on its page", async ({
  page,
}) => {
  await visitor(page);
  await page.route("**/api/book/intro-call", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: pageOf(intro) })
      : route.fallback(),
  );
  const sent: unknown[] = [];
  await page.route("**/api/book/intro-call", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { kind: "booked", href: "/bookings/bk1.sig" },
    });
  });
  await page.route("**/api/bookings/bk1.sig", (route) =>
    route.fulfill({ json: booking() }),
  );

  await page.goto("/book");
  await expect(
    page.getByRole("heading", { name: "Book a session", level: 1 }),
  ).toBeVisible();
  const card = (title: string) =>
    page.getByRole("listitem").filter({ hasText: title });
  await expect(card(intro.title)).toContainText("30 minutes");
  await expect(card(intro.title)).toContainText("Free");
  await expect(card(strategy.title)).toContainText(
    formatPrice(strategy.price, "gbp"),
  );
  await page.getByRole("link", { name: "Intro call", exact: true }).click();
  await expect(page).toHaveURL(/\/book\/intro-call$/);
  await expect(
    page.getByRole("heading", { name: "Intro call", level: 1 }),
  ).toBeVisible();

  // The browser's zone to begin with, the host's said beside it.
  const zones = page.getByLabel("Times in");
  await expect(zones).toHaveValue(zone);
  await expect(
    page.getByText("Your host is on Europe/London time."),
  ).toBeVisible();
  // In New York, London's 03:00 is the evening before: three times that day.
  const firstDay = bookingDayWords(first, zone);
  await expect(
    page.getByRole("button", { name: `${firstDay}, 3 times` }),
  ).toHaveAttribute("aria-pressed", "true");
  const times = page.locator(".bk-time");
  await expect(times).toHaveText(
    [first, second, late].map((slot) => bookingClock(slot, zone)),
  );
  // In London the same instants read later, and the last falls a day on.
  await zones.selectOption(host);
  await expect(times).toHaveText(
    [first, second].map((slot) => bookingClock(slot, host)),
  );
  await expect(
    page.getByRole("button", {
      name: `${bookingDayWords(late, host)}, 1 time`,
    }),
  ).toBeVisible();
  await expect(page.getByText(/Your host is on/)).toHaveCount(0);
  await zones.selectOption(zone);

  await page
    .getByRole("button", { name: bookingClock(second, zone), exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your details", level: 2 }),
  ).toBeVisible();
  const end = iso(new Date(second).getTime() + intro.minutes * minute);
  await expect(
    page.getByText(bookingWhenWords({ startsAt: second, endsAt: end }, zone)),
  ).toBeVisible();
  // Asked for what's missing, before anything is sent.
  await page.getByRole("button", { name: "Book it" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter your name");
  expect(sent).toHaveLength(0);
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Your email").fill("ada@example.com");
  await page
    .getByLabel(/Anything to share beforehand/)
    .fill("Pricing for a second product.");
  await page.getByRole("button", { name: "Book it" }).click();

  await expect(page).toHaveURL(/\/bookings\/bk1\.sig$/);
  expect(sent).toEqual([
    expect.objectContaining({
      startsAt: second,
      name: "Ada Lovelace",
      email: "ada@example.com",
      note: "Pricing for a second product.",
      timeZone: zone,
      elapsedMs: expect.any(Number),
    }),
  ]);
  expect(sent[0]).not.toHaveProperty("nickname");
  await expect(
    page.getByText("You're booked. We've emailed ada@example.com."),
  ).toBeVisible();
  await expect(
    page.getByText(bookingWhenWords({ startsAt: second, endsAt: end }, zone)),
  ).toBeVisible();
  await expect(
    page.getByText(
      `${bookingClock(second, host)} for your host (Europe/London)`,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Join the call" }),
  ).toHaveAttribute("href", "https://meet.example.test/ada");
  await expect(
    page.getByRole("link", { name: "Calendar file" }),
  ).toHaveAttribute("href", "/api/bookings/bk1.sig/ics");
  await expect(
    page.getByRole("link", { name: "Google Calendar" }),
  ).toHaveAttribute("href", /^https:\/\/calendar\.google\.com\//);
  expect(await overflowsSideways(page)).toBe(false);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await overflowsSideways(page)).toBe(false);
});

test("a paid session says when the time was just taken, holds the next while Stripe's form takes the payment, and its page waits for the payment", async ({
  page,
}) => {
  await visitor(page);
  await stubStripe(page);
  // Someone takes the first time while the booker fills in the form.
  let gone = false;
  await page.route("**/api/book/strategy-session", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: pageOf(strategy, {
          slots: gone ? slots.filter((slot) => slot !== first) : slots,
        }),
      });
    const body = route.request().postDataJSON() as { startsAt: string };
    if (body.startsAt === first) {
      gone = true;
      return route.fulfill(taken);
    }
    return route.fulfill({
      json: {
        kind: "pay",
        href: "/bookings/bk2.sig",
        clientSecret: "cs_test_booking",
        publishableKey: "pk_test_e2e",
        reservedUntil: iso(Date.now() + 15 * minute),
        total: strategy.price,
        currency: "gbp",
      },
    });
  });
  const price = formatPrice(strategy.price, "gbp");
  const fill = async () => {
    await page.getByLabel("Your name").fill("Ada Lovelace");
    await page.getByLabel("Your email").fill("ada@example.com");
    await page.getByRole("button", { name: `Pay ${price} and book` }).click();
  };

  await page.goto("/book/strategy-session");
  await page
    .getByRole("button", { name: bookingClock(first, zone), exact: true })
    .click();
  await fill();
  await expect(page.getByRole("alert")).toHaveText(
    "That time has just gone. Choose another from the times shown.",
  );
  // The times reload without the one that went.
  await expect(
    page.getByRole("button", { name: bookingClock(first, zone), exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Your details" })).toHaveCount(
    0,
  );

  await page
    .getByRole("button", { name: bookingClock(second, zone), exact: true })
    .click();
  await fill();
  const dialog = page.getByRole("dialog", { name: strategy.title });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("stripe-form")).toHaveText(
    "Stripe's form for cs_test_booking",
  );
  await expect(dialog.getByText(/held for you until \d\d:\d\d/)).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await dialog.getByRole("button", { name: "Close the payment form" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(/^Your time is held until \d\d:\d\d\.$/),
  ).toBeVisible();
  await page.getByRole("button", { name: `Pay ${price}` }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close the payment form" }).click();

  // Stripe sends the booker to the booking's page; it waits for the webhook.
  let asked = 0;
  await page.route("**/api/bookings/bk2.sig", (route) => {
    asked += 1;
    return route.fulfill({
      json: booking({
        title: strategy.title,
        minutes: strategy.minutes,
        price: strategy.price,
        calendar: "/api/bookings/bk2.sig/ics",
        typeHref: "/book/strategy-session",
        ...(asked <= 2
          ? {
              status: "held",
              meetingUrl: null,
              calendar: null,
              changeUntil: null,
              // Then the checkout went through, waiting for the webhook.
              reservedUntil: asked === 1 ? iso(Date.now() + 15 * minute) : null,
              confirming: asked === 2,
            }
          : {}),
      }),
    });
  });
  await page.getByRole("link", { name: "Your booking's page" }).click();
  await expect(page).toHaveURL(/\/bookings\/bk2\.sig$/);
  await expect(
    page.getByText(/Waiting for your payment to go through\./),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Join the call" })).toHaveCount(
    0,
  );
  await expect(
    page.getByText(/Your payment went through and we're confirming it\./),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByText("You're booked. We've emailed ada@example.com."),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("link", { name: "Join the call" })).toBeVisible();
});

test("a booker moves their booking to another open time, then cancels it and is told about the refund", async ({
  page,
}) => {
  await visitor(page);
  let current = booking({
    title: strategy.title,
    minutes: strategy.minutes,
    price: strategy.price,
    startsAt: first,
    typeHref: "/book/strategy-session",
  });
  await page.route("**/api/bookings/bk3.sig", (route) =>
    route.fulfill({ json: current }),
  );
  // Someone books the 14:30 between the list and the move.
  let secondGone = false;
  await page.route("**/api/bookings/bk3.sig/slots", (route) => {
    const open = slots.filter(
      (slot) => slot !== current.startsAt && !(secondGone && slot === second),
    );
    return route.fulfill({ json: { slots: open, hostTimeZone: host } });
  });
  const moves: unknown[] = [];
  await page.route("**/api/bookings/bk3.sig/move", (route) => {
    const body = route.request().postDataJSON() as { startsAt: string };
    moves.push(body);
    if (body.startsAt === second) {
      secondGone = true;
      return route.fulfill(taken);
    }
    current = {
      ...current,
      startsAt: body.startsAt,
      endsAt: iso(
        new Date(body.startsAt).getTime() + strategy.minutes * minute,
      ),
    };
    return route.fulfill({ json: current });
  });
  const cancels: unknown[] = [];
  await page.route("**/api/bookings/bk3.sig/cancel", (route) => {
    cancels.push(route.request().postDataJSON());
    current = {
      ...current,
      status: "cancelled",
      cancelReason: "You cancelled this booking.",
      meetingUrl: null,
      calendar: null,
      changeUntil: null,
    };
    return route.fulfill({ json: current });
  });

  await page.goto("/bookings/bk3.sig");
  await expect(
    page.getByRole("heading", { name: strategy.title, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText(/^You can move or cancel it here until \d\d:\d\d on /),
  ).toBeVisible();

  await page.getByRole("button", { name: "Move it" }).click();
  const move = page.getByRole("region", { name: "Move it" });
  await expect(
    move.getByRole("heading", { name: "Choose a new time" }),
  ).toBeVisible();
  await expect(
    move.getByRole("button", { name: "Move it to this time" }),
  ).toBeDisabled();
  await move
    .getByRole("button", { name: bookingClock(second, zone), exact: true })
    .click();
  await move.getByRole("button", { name: "Move it to this time" }).click();
  await expect(move.getByRole("alert")).toHaveText(
    "That time has just gone. Choose another from the times shown.",
  );
  await expect(
    move.getByRole("button", { name: bookingClock(second, zone), exact: true }),
  ).toHaveCount(0);
  // The next open time is on another day.
  await move
    .getByRole("button", {
      name: new RegExp(`^${bookingDayWords(later, zone)}`),
    })
    .click();
  await move
    .getByRole("button", { name: bookingClock(later, zone), exact: true })
    .click();
  await move.getByRole("button", { name: "Move it to this time" }).click();
  await expect(move).toBeHidden();
  expect(moves).toEqual([{ startsAt: second }, { startsAt: later }]);
  await expect(
    page.getByText(
      bookingWhenWords(
        {
          startsAt: later,
          endsAt: iso(new Date(later).getTime() + strategy.minutes * minute),
        },
        zone,
      ),
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Cancel it" }).click();
  const cancel = page.getByRole("region", { name: "Cancel it" });
  await expect(
    cancel.getByText(
      `Cancel your booking and get ${formatPrice(strategy.price, "gbp")} back to the card you paid with.`,
      { exact: false },
    ),
  ).toBeVisible();
  await cancel.getByRole("button", { name: "Keep it" }).click();
  await expect(cancel).toBeHidden();
  expect(cancels).toHaveLength(0);
  await page.getByRole("button", { name: "Cancel it" }).click();
  await page.getByRole("button", { name: "Yes, cancel my booking" }).click();
  await expect(page.getByText("You cancelled this booking.")).toBeVisible();
  expect(cancels).toEqual([{ reason: "" }]);
  await expect(page.getByRole("link", { name: "Join the call" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Move it" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Choose a new time" }),
  ).toHaveAttribute("href", "/book/strategy-session");
  expect(await overflowsSideways(page)).toBe(false);
});

test("an old or broken booking link says so", async ({ page }) => {
  await visitor(page);
  await page.route("**/api/bookings/nope.sig", (route) =>
    route.fulfill({
      status: 404,
      json: {
        error: { code: "NOT_FOUND", message: "This link isn't a booking" },
      },
    }),
  );
  await page.route("**/api/book/gone", (route) =>
    route.fulfill({
      status: 404,
      json: {
        error: {
          code: "NOT_FOUND",
          message: "That booking type isn't open for bookings",
        },
      },
    }),
  );
  await page.goto("/bookings/nope.sig");
  await expect(page.getByText("This link isn't a booking.")).toBeVisible();
  await page.goto("/book/gone");
  await expect(
    page.getByText("This session isn't open for booking."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "See the sessions" }),
  ).toHaveAttribute("href", "/book");
});

/* Admin → Bookings ------------------------------------------------------ */

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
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
          email: "grace@example.com",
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
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 9,
        publishedPages: 8,
      },
    }),
  );
}

const adminRow = (changes: Partial<AdminBooking> = {}): AdminBooking => ({
  id: "bk_ada",
  title: strategy.title,
  startsAt: first,
  endsAt: iso(new Date(first).getTime() + 60 * minute),
  status: "confirmed",
  cancelReason: null,
  name: "Ada Lovelace",
  email: "ada@example.com",
  timeZone: zone,
  note: "Pricing for a second product.",
  price: strategy.price,
  orderId: "ord_1042",
  orderNumber: 1042,
  createdAt: now,
  creditId: null,
  packageTitle: null,
  creditBack: false,
  ...changes,
});
const adminType = (changes: Partial<AdminBookingType>): AdminBookingType => ({
  id: "bt_intro",
  slug: intro.slug,
  title: intro.title,
  description: intro.description,
  minutes: 30,
  price: 0,
  meetingUrl: "https://meet.example.test/host",
  bufferMinutes: 0,
  noticeMinutes: 240,
  horizonDays: 30,
  cutoffHours: 24,
  status: "active",
  position: 0,
  upcoming: 0,
  productId: null,
  reminders: [1440, 60],
  remindHost: false,
  ...changes,
});
const noCalendar: BookingCalendar = {
  connected: false,
  address: null,
  syncedAt: null,
  triedAt: null,
  error: null,
  busy: 0,
  skipped: 0,
  next: [],
  everyMinutes: 15,
};
const connectedCalendar = (
  changes: Partial<BookingCalendar> = {},
): BookingCalendar => ({
  connected: true,
  address: "calendar.example.test/…",
  syncedAt: now,
  triedAt: now,
  error: null,
  busy: 3,
  skipped: 0,
  next: [
    { startsAt: first, endsAt: iso(new Date(first).getTime() + 60 * minute) },
  ],
  everyMinutes: 15,
  ...changes,
});

const adminPackage = (
  changes: Partial<AdminBookingPackage> = {},
): AdminBookingPackage => ({
  id: "pk_five",
  title: "Five strategy sessions",
  typeId: "bt_strategy",
  typeTitle: strategy.title,
  minutes: 60,
  sessions: 5,
  price: 50000,
  expiryDays: 90,
  status: "active",
  position: 0,
  buyers: 1,
  creditsLeft: 3,
  productId: "prod_pk_five",
  ...changes,
});
const adminCredit = (
  changes: Partial<AdminBookingCredit> = {},
): AdminBookingCredit => ({
  id: "bc_ada",
  name: "Ada Lovelace",
  email: "ada@example.com",
  state: "active",
  sessions: 5,
  used: 2,
  added: 0,
  voided: 0,
  left: 3,
  expiresAt: iso(Date.now() + 80 * day),
  boughtAt: now,
  orderId: "ord_1050",
  orderNumber: 1050,
  ...changes,
});

async function stubAdmin(
  page: BrowserPage,
  {
    calendar: saved = noCalendar,
    buyer = adminCredit(),
  }: { calendar?: BookingCalendar; buyer?: AdminBookingCredit } = {},
) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  let cancelled = false;
  let calendar = saved;
  let credit = buyer;
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/bookings"),
    (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== "GET")
        sent.push({
          method: request.method(),
          path: url.pathname,
          body: request.postDataJSON(),
        });
      if (url.pathname === "/api/admin/bookings") {
        const list: AdminBookingList =
          url.searchParams.get("when") === "past"
            ? {
                bookings: [
                  adminRow({
                    id: "bk_alan",
                    name: "Alan Turing",
                    email: "alan@example.com",
                    title: intro.title,
                    price: 0,
                    note: "",
                    orderId: null,
                    orderNumber: null,
                    status: "cancelled",
                    cancelReason: "booker",
                  }),
                ],
                currency: "gbp",
                hostTimeZone: host,
              }
            : {
                bookings: cancelled ? [] : [adminRow()],
                currency: "gbp",
                hostTimeZone: host,
              };
        return route.fulfill({ json: list });
      }
      if (url.pathname === "/api/admin/bookings/bk_ada/cancel") {
        cancelled = true;
        return route.fulfill({ json: { ok: true } });
      }
      if (url.pathname === "/api/admin/bookings/types") {
        if (request.method() === "POST")
          return route.fulfill({
            json: adminType({
              id: "bt_new",
              title: "Deep dive",
              slug: "deep-dive",
            }),
          });
        return route.fulfill({
          json: {
            types: [
              adminType({}),
              adminType({
                id: "bt_strategy",
                slug: strategy.slug,
                title: strategy.title,
                minutes: 60,
                price: strategy.price,
                upcoming: 1,
                productId: "prod_strategy",
              }),
            ],
            currency: "gbp",
            checkout: true,
          },
        });
      }
      // Packages of sessions (part B2), and one's buyers.
      if (url.pathname === "/api/admin/bookings/packages") {
        if (request.method() === "POST")
          return route.fulfill({
            json: adminPackage({ id: "pk_new", title: "Three intro calls" }),
          });
        return route.fulfill({
          json: { packages: [adminPackage()], currency: "gbp", checkout: true },
        });
      }
      if (url.pathname === "/api/admin/bookings/packages/pk_five")
        return route.fulfill({
          json: {
            package: adminPackage(),
            buyers: [credit],
            currency: "gbp",
          },
        });
      if (url.pathname === "/api/admin/bookings/credits/bc_ada/adjust") {
        credit = { ...credit, added: credit.added + 1, left: credit.left + 1 };
        return route.fulfill({
          json: {
            package: adminPackage({ creditsLeft: credit.left }),
            buyers: [credit],
            currency: "gbp",
          },
        });
      }
      if (url.pathname === "/api/admin/bookings/availability") {
        const availability: BookingAvailability = {
          timeZone: host,
          weekly: defaultBookingWeekly,
          notifyEmail: "",
          timeOff: [],
        };
        return route.fulfill({ json: availability });
      }
      // The host's calendar (part B): its address never comes back.
      if (url.pathname === "/api/admin/bookings/calendar") {
        // Two of its events couldn't be read: left out, and said so.
        if (request.method() === "PUT")
          calendar = connectedCalendar({ skipped: 2 });
        if (request.method() === "DELETE") calendar = noCalendar;
        return route.fulfill({ json: calendar });
      }
      if (url.pathname === "/api/admin/bookings/calendar/sync") {
        calendar = connectedCalendar({
          skipped: 2,
          triedAt: iso(Date.now()),
          error: "Your calendar's server answered HTTP 500. We'll try again.",
        });
        return route.fulfill({ json: calendar });
      }
      return route.fulfill({ status: 404, json: { error: { message: "No" } } });
    },
  );
  return sent;
}

test("Admin → Bookings lists bookings, cancels one, and keeps types and hours in tabs in the address", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  const sent = await stubAdmin(page);
  await page.goto("/admin/bookings");
  await expect(page.getByText("Ada Lovelace")).toBeVisible();
  await expect(page.getByText("ada@example.com")).toBeVisible();
  await expect(page.getByText(/Order #1042/)).toBeVisible();
  await expect(page.getByText("Times in London time")).toBeVisible();
  await expect(
    page.getByText(
      `${bookingDayWords(first, host)}, ${bookingClock(first, host)} to`,
      { exact: false },
    ),
  ).toBeVisible();
  if (!isMobile) await expect(page.getByText("Confirmed")).toBeVisible();

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Cancel this booking?",
  });
  await expect(confirm.getByText(/money back in full/)).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel the booking" }).click();
  await expect(
    page.getByText("Cancelled and refunded. The booker has been emailed."),
  ).toBeVisible();
  expect(sent).toEqual([
    {
      method: "POST",
      path: "/api/admin/bookings/bk_ada/cancel",
      body: { reason: "" },
    },
  ]);
  await expect(
    page.getByText("No bookings to come. They show here as people book."),
  ).toBeVisible();

  await page.getByRole("radio", { name: "Past and cancelled" }).click();
  await expect(page).toHaveURL(/when=past/);
  await expect(page.getByText("Alan Turing")).toBeVisible();
  if (!isMobile) await expect(page.getByText("By the booker")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toHaveCount(0);

  await page.getByRole("radio", { name: "Types" }).click();
  await expect(page).toHaveURL(/tab=types/);
  await expect(page.getByText("1 to come")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open Strategy session's booking page" }),
  ).toHaveAttribute("href", "/book/strategy-session");
  await page.getByRole("button", { name: "New type" }).click();
  const dialog = page.getByRole("dialog", { name: "New booking type" });
  // A new type reminds a day and an hour before; up to three.
  await expect(dialog.getByLabel("1 day before")).toBeChecked();
  await expect(dialog.getByLabel("1 hour before")).toBeChecked();
  await expect(dialog.getByLabel("2 hours before")).not.toBeChecked();
  await dialog.getByLabel("1 week before").check();
  await expect(dialog.getByLabel("2 hours before")).toBeDisabled();
  await dialog.getByLabel("1 hour before").uncheck();
  await dialog.getByLabel("Remind me too").check();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByText("Give it a title")).toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("Deep dive");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(sent.at(-1)).toEqual({
    method: "POST",
    path: "/api/admin/bookings/types",
    body: expect.objectContaining({
      title: "Deep dive",
      slug: "",
      minutes: 30,
      price: 0,
      noticeMinutes: 240,
      status: "active",
      reminders: [1440, 10080],
      remindHost: true,
    }),
  });

  await page.getByRole("radio", { name: "Hours" }).click();
  await expect(page).toHaveURL(/tab=hours/);
  await expect(page.getByRole("checkbox", { name: "Monday" })).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Saturday" }),
  ).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Friday" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Hours saved. The booking pages show them now."),
  ).toBeVisible();
  expect(sent.at(-1)).toEqual({
    method: "PUT",
    path: "/api/admin/bookings/availability",
    body: expect.objectContaining({
      timeZone: host,
      weekly: { ...defaultBookingWeekly, "5": [] },
    }),
  });

  // The host's calendar: connected by its private address, which never
  // shows again; a failed read says why and keeps the busy times.
  const secret =
    "https://calendar.example.test/calendar/ical/host/private-e2e/basic.ics";
  await page.getByLabel("Private address").fill("calendar.example.test");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText(/Use the full address/)).toBeVisible();
  await page.getByLabel("Private address").fill(secret);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(
    page.getByText("Connected. 3 busy times come off your open times."),
  ).toBeVisible();
  expect(sent.at(-1)).toEqual({
    method: "PUT",
    path: "/api/admin/bookings/calendar",
    body: { url: secret },
  });
  await expect(page.getByText("calendar.example.test/…")).toBeVisible();
  await expect(page.getByText(/3 busy times to come/)).toBeVisible();
  await expect(page.getByText(/^Busy /)).toBeVisible();
  await expect(
    page.getByText(
      /2 events in your calendar couldn't be read, so their times are still open to book\./,
    ),
  ).toBeVisible();
  await expect(page.getByText("private-e2e")).toHaveCount(0);
  await page.getByRole("button", { name: "Read now" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "still count" }),
  ).toContainText("Your calendar's server answered HTTP 500.");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Remove your calendar?" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(page.getByLabel("Private address")).toBeVisible();
  expect(sent.slice(-2).map((each) => each.method)).toEqual(["POST", "DELETE"]);
  expect(await overflowsSideways(page)).toBe(false);
});

const shellReadOnly =
  "This is a read-only account: look at anything, but changes won't save.";

test("the read-only demo reads Admin → Bookings and changes nothing", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  const sent = await stubAdmin(page, {
    calendar: connectedCalendar({ address: "Hidden in the demo" }),
    buyer: adminCredit({ name: "A. L.", email: "a•••@e•••.com" }),
  });
  await page.goto("/admin/bookings");
  await expect(page.getByText("Ada Lovelace")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toHaveCount(0);
  await page.goto("/admin/bookings?tab=types");
  // The shell's read-only banner says so, not a line of the page's own.
  await expect(page.getByText(shellReadOnly)).toBeVisible();
  await expect(page.getByText("can't change these")).toHaveCount(0);
  await expect(page.getByText("Strategy session")).toBeVisible();
  await expect(page.getByRole("button", { name: "New type" })).toHaveCount(0);
  await page.goto("/admin/bookings?tab=hours");
  await expect(page.getByRole("checkbox", { name: "Monday" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  // The calendar reads as connected, its address hidden, with nothing to
  // change.
  await expect(page.getByText("Hidden in the demo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Read now" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Replace the address" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Private address")).toHaveCount(0);
  await page.goto("/admin/bookings?tab=types");
  await page.getByRole("button", { name: "Intro call" }).click();
  await expect(
    page.getByRole("dialog").getByLabel("1 day before"),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  // Packages: read in full, every control off and saying why.
  await page.goto("/admin/bookings?tab=packages");
  await expect(page.getByText(shellReadOnly)).toBeVisible();
  const add = page.getByRole("button", { name: "New package" });
  await expect(add).toBeDisabled();
  await expect(add).toHaveAttribute("title", readOnlyMessage);
  await page
    .getByRole("button", { name: "Change Five strategy sessions" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Five strategy sessions" });
  await expect(dialog.getByLabel("Name")).toBeDisabled();
  await expect(dialog.getByLabel("Name")).toHaveAttribute(
    "title",
    readOnlyMessage,
  );
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  // The footer's Close, not the corner's, which has the same name.
  await dialog.getByRole("button", { name: "Close" }).first().click();
  await expect(dialog).toBeHidden();
  // Its buyers come masked from the server, as initials and a hidden email.
  await page.getByRole("button", { name: /^Five strategy sessions/ }).click();
  await expect(page).toHaveURL(/package=pk_five/);
  await expect(page.getByText("A. L.")).toBeVisible();
  await expect(page.getByText(/a•••@e•••\.com/)).toBeVisible();
  const more = page.getByRole("button", {
    name: "Add a session to A. L.'s package",
  });
  await expect(more).toBeDisabled();
  await expect(more).toHaveAttribute("title", readOnlyMessage);
  expect(sent).toEqual([]);
});

test("Admin → Bookings → Packages adds a package, opens its buyers and adds a session", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubAdmin(page);
  await page.goto("/admin/bookings");
  await page.getByRole("radio", { name: "Packages" }).click();
  await expect(page).toHaveURL(/tab=packages/);
  await expect(page.getByText("Five strategy sessions")).toBeVisible();
  await expect(page.getByText("5 × 1 hour of Strategy session")).toBeVisible();
  await expect(page.getByText("1 bought · 3 left")).toBeVisible();
  await expect(page.getByText("On sale")).toBeVisible();

  await page.getByRole("button", { name: "New package" }).click();
  const dialog = page.getByRole("dialog", { name: "New package" });
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByText("Give it a name")).toBeVisible();
  await dialog.getByLabel("Name").fill("Three strategy sessions");
  await dialog.getByRole("combobox").click();
  // A free session needs no package: listed, but not chosen.
  await expect(
    page.getByRole("option", { name: "Intro call (free, so no package)" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("option", { name: "Strategy session" }).click();
  await dialog.getByLabel("Sessions").fill("3");
  await expect(dialog.getByText("3 × 1 hour")).toBeVisible();
  await dialog.getByLabel("Price").fill("300");
  await dialog.getByLabel(/Lasts, in days from purchase/).fill("60");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(sent.at(-1)).toEqual({
    method: "POST",
    path: "/api/admin/bookings/packages",
    body: {
      title: "Three strategy sessions",
      typeId: "bt_strategy",
      sessions: 3,
      price: 30000,
      expiryDays: 60,
      status: "active",
    },
  });

  // A package opens to its buyers, in the address.
  await page.getByRole("button", { name: /^Five strategy sessions/ }).click();
  await expect(page).toHaveURL(/package=pk_five/);
  const row = page.getByRole("row").filter({ hasText: "Ada Lovelace" });
  await expect(row).toContainText("3 of 5 left");
  await expect(row).toContainText("2 booked");
  await expect(row).toContainText("Order #1050");
  await row
    .getByRole("button", { name: "Add a session to Ada Lovelace's package" })
    .click();
  await expect(
    page.getByText("Added a session for Ada Lovelace."),
  ).toBeVisible();
  await expect(row).toContainText("4 of 6 left");
  await expect(row).toContainText("1 added");
  expect(sent.at(-1)).toEqual({
    method: "POST",
    path: "/api/admin/bookings/credits/bc_ada/adjust",
    body: { change: 1 },
  });
  await page.getByRole("link", { name: "All packages" }).click();
  await expect(page).not.toHaveURL(/package=/);
  expect(await overflowsSideways(page)).toBe(false);
});

test("/book sells packages to a signed-in buyer, and a booker with sessions left books from their package with no checkout", async ({
  page,
}) => {
  await visitor(page);
  await page.route("**/api/book", (route) =>
    route.fulfill({ json: { ...types, packages: [fivePack] } }),
  );
  await page.goto("/book");
  const pack = page.getByRole("listitem").filter({ hasText: fivePack.title });
  await expect(pack).toContainText("5 × 1 hour");
  await expect(pack).toContainText(formatPrice(fivePack.price, "gbp"));
  await expect(pack).toContainText("Lasts 90 days from purchase");
  // Signed out, buying goes to sign-in and back.
  await expect(
    pack.getByRole("link", { name: `Sign in to buy ${fivePack.title}` }),
  ).toHaveAttribute("href", /\/sign-in\?redirect=%2Fbook/);
  expect(await overflowsSideways(page)).toBe(false);

  // Signed in: Stripe's form opens for the package.
  await stubStripe(page);
  await page.unroute("**/api/auth/get-session*");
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
          name: "Ada Lovelace",
          email: "ada@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "user",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  const bought: string[] = [];
  await page.route("**/api/book/packages/pk_five", (route) => {
    bought.push(route.request().method());
    return route.fulfill({
      json: {
        clientSecret: "cs_pack_secret",
        publishableKey: "pk_test_e2e",
        total: fivePack.price,
        currency: "gbp",
        href: "/account?tab=orders",
      },
    });
  });
  await page.reload();
  await pack
    .getByRole("button", {
      name: `Buy ${fivePack.title} for ${formatPrice(fivePack.price, "gbp")}`,
    })
    .click();
  const pay = page.getByRole("dialog", { name: fivePack.title });
  await expect(pay.getByTestId("stripe-form")).toHaveText(
    "Stripe's form for cs_pack_secret",
  );
  expect(bought).toEqual(["POST"]);
  await pay.getByRole("button", { name: "Close the payment form" }).click();

  // With sessions left, the session's page books from the package.
  const sent: unknown[] = [];
  await page.route("**/api/book/strategy-session", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: pageOf(strategy, {
          credits: [
            {
              id: "bc_ada",
              title: fivePack.title,
              left: 3,
              expiresAt: null,
            },
          ],
        }),
      });
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { kind: "booked", href: "/bookings/bk2.sig" },
    });
  });
  await page.route("**/api/bookings/bk2.sig", (route) =>
    route.fulfill({
      json: booking({
        title: strategy.title,
        minutes: 60,
        typeHref: "/book/strategy-session",
        credit: { title: fivePack.title, back: false, returns: true },
      }),
    }),
  );
  await page.goto("/book/strategy-session");
  await expect(
    page.getByText(/You have 3 sessions left from your package/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: bookingClock(second, zone), exact: true })
    .click();
  await expect(
    page.getByRole("radio", { name: /From your Five strategy sessions/ }),
  ).toBeChecked();
  // Name and email come from the account.
  await expect(page.getByLabel("Your name")).toHaveValue("Ada Lovelace");
  await expect(page.getByLabel("Your email")).toHaveValue("ada@example.com");
  await page.getByRole("button", { name: "Book it from your package" }).click();
  await expect(page).toHaveURL(/\/bookings\/bk2\.sig$/);
  expect(sent).toEqual([
    expect.objectContaining({ startsAt: second, creditId: "bc_ada" }),
  ]);
  await expect(
    page.getByText(`A session from your ${fivePack.title}`),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel it" }).click();
  await expect(
    page.getByText(
      `Cancel your booking and the session goes back to your ${fivePack.title}, to book another time.`,
      { exact: false },
    ),
  ).toBeVisible();
});
