import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  expect,
  type Locator,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import {
  type EventCard,
  type EventRegistration,
  type EventsList,
  type EventTickets,
  eventPageSlugs,
  eventPath,
  type PublicEvent,
  type PublicTicket,
  type PublicTicketTier,
  registrationHref,
  type SiteEvents,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";

// Events for anyone (PRD 147, part A), against a stubbed API. A visitor
// finds events on /events, filters them by category and online or in
// person (in the address, fetched with it) and opens one: when, where,
// hosts, agenda, questions, the refund policy and Add to calendar. They
// register with a name and an email, land on their registration's page and
// cancel it; a full event takes them onto the waitlist with their place; an
// email that's already registered gets its link again and sees nothing
// else; an old link says so. An event selling tickets (part B1) shows them
// in place of registration: a paid one prices the button, an access code
// reveals a hidden tier, free ones come at once with each one's page, and
// the ticket's page shows its QR code. Capacity, the waitlist's order, the
// signed tokens, emails, holds, payments, the sitemap and structured data
// are tested against a database in apps/server.
const day = 86_400_000;
const hour = 3_600_000;
const now = Date.now();
const at = (offset: number) => new Date(now + offset).toISOString();

const meetup: EventCard = {
  id: "ev_meetup",
  slug: "founders-meetup",
  title: "Founders' evening meetup",
  summary: "Three short talks, then drinks and time to meet everyone.",
  cover: null,
  startsAt: at(7 * day),
  endsAt: at(7 * day + 3 * hour),
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  where: "The Old Library",
  category: "Meetup",
  tags: [],
  full: false,
  href: eventPath("founders-meetup"),
};
const workshop: EventCard = {
  ...meetup,
  id: "ev_workshop",
  slug: "pricing-workshop",
  title: "Pricing workshop",
  summary: "Ninety minutes on pricing, online.",
  startsAt: at(14 * day),
  endsAt: at(14 * day + 90 * 60_000),
  place: "online",
  where: "",
  category: "Workshop",
  href: eventPath("pricing-workshop"),
};
const retro: EventCard = {
  ...meetup,
  id: "ev_retro",
  slug: "launch-retro",
  title: "Launch week retro",
  startsAt: at(-20 * day),
  endsAt: at(-20 * day + hour),
  status: "ended",
  href: eventPath("launch-retro"),
};

const detailed = (card: EventCard, change: Partial<PublicEvent> = {}) =>
  ({
    ...card,
    audience: "anyone",
    description: "Three founders talk about **one thing they'd change**.",
    doorsOpenAt: at(7 * day - 30 * 60_000),
    venue: {
      name: "The Old Library",
      address: "12 High Street, London",
      mapUrl: "https://maps.example.test/old-library",
      directions: "Ring the bell at the side door.",
      accessibility: "Step-free entrance on the ground floor.",
    },
    online: null,
    hosts: [{ name: "Alex Chen", line: "Founder, Northwind", photo: null }],
    agenda: [
      { time: "18:30", title: "Three talks", details: "Ten minutes each." },
    ],
    faqs: [{ question: "Is it free?", answer: "Yes, just register." }],
    refundPolicy: "It's free. Cancel from your email if you can't come.",
    capacity: 60,
    going: 24,
    placesLeft: 36,
    registration: { open: true, reason: null },
    tickets: null,
    replay: null,
    repeats: null,
    calendar: {
      ics: `/api/events/${card.slug}/ics`,
      google: "https://calendar.google.com/calendar/render?action=TEMPLATE",
      outlook: "https://outlook.live.com/calendar/0/deeplink/compose",
    },
    updatedAt: card.startsAt,
    ...change,
  }) satisfies PublicEvent;

function systemPage(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: "2026-12-01T00:00:00.000Z",
  };
}

const sitePage = (path: string, events: SiteEvents): SitePage => ({
  page: systemPage(
    events.kind === "list" ? eventPageSlugs.list : eventPageSlugs.event,
  ),
  header: null,
  footer: null,
  path,
  events,
});

/** The list as /api/events answers it, filtered like the server does. */
function listFor(query: URLSearchParams): EventsList {
  const category = query.get("category");
  const format = query.get("format");
  const upcoming = [meetup, workshop].filter(
    (each) =>
      (!category || each.category === category) &&
      (!format ||
        each.place === "hybrid" ||
        (format === "online") === (each.place === "online")),
  );
  return {
    upcoming,
    past: [retro],
    categories: ["Meetup", "Workshop"],
  };
}

/** A visitor, signed out, with the events' API stubbed. */
async function visitor(page: Page, event: PublicEvent) {
  const asked: string[] = [];
  await page.context().route(
    (url) => url.pathname === "/api/events",
    (route: Route) => {
      // The analytics' own POST /api/events.
      if (route.request().method() !== "GET")
        return route.fulfill({ status: 204 });
      const query = new URL(route.request().url()).searchParams;
      asked.push(query.toString());
      return route.fulfill({ json: listFor(query) });
    },
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(
        new URL(route.request().url()).searchParams.get("path") ?? "/",
        "http://site",
      ).pathname;
      return route.fulfill({
        json: path.startsWith("/events/")
          ? sitePage(path, { kind: "event", event, preview: false })
          : sitePage("/events", {
              kind: "list",
              list: listFor(new URLSearchParams()),
            }),
      });
    },
  );
  await page.route(
    (url) => url.pathname === `/api/events/${event.slug}`,
    (route) => route.fulfill({ json: event }),
  );
  return asked;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    if (!cancelledApiFetch(page, error.message)) errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/**
 * With SHOTS_DIR set (a UX pass): the page at 1440 and at 390, named by
 * width, then back to the size it had.
 */
async function shots(page: Page, name: string, at?: Locator) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const was = page.viewportSize();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width < 992 ? 844 : 900 });
    await at?.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(dir, `${name}-${width}.png`) });
  }
  if (was) await page.setViewportSize(was);
}

const registration = (
  event: PublicEvent,
  token: string,
  change: Partial<EventRegistration> = {},
): EventRegistration => ({
  id: `reg_${token}`,
  name: "Ana Reyes",
  email: "ana@example.com",
  status: "going",
  position: null,
  join: null,
  stream: null,
  event,
  canCancel: true,
  href: registrationHref(event.slug, token),
  ...change,
});

test("a visitor finds events on /events, filters them in the address and opens one", async ({
  page,
}) => {
  const event = detailed(meetup);
  const asked = await visitor(page, event);
  await page.goto("/events");
  await expect(
    page.getByRole("heading", { name: "Events", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: meetup.title })).toHaveAttribute(
    "href",
    meetup.href,
  );
  await expect(page.getByRole("link", { name: workshop.title })).toBeVisible();
  const past = page.getByRole("region", { name: "Past events" });
  await expect(past.getByRole("link", { name: retro.title })).toBeVisible();

  // A category, then online: each in the address and fetched with it.
  const chips = page.getByRole("list", { name: "Categories" });
  await chips.getByRole("link", { name: "Workshop" }).click();
  await expect(page).toHaveURL(/\/events\?category=Workshop$/);
  await expect.poll(() => asked).toContain("category=Workshop");
  await expect(page.getByText("1 event coming up matches")).toBeVisible();
  await expect(page.getByRole("link", { name: meetup.title })).toHaveCount(0);

  await page.getByLabel("Online or in person").selectOption("in_person");
  await expect(page).toHaveURL(/category=Workshop&format=in_person/);
  await expect(page.getByText("Nothing coming up matches.")).toBeVisible();
  await page.getByRole("button", { name: "Show every event" }).click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole("link", { name: meetup.title })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  // The event's page: when, where, who, what happens, and the calendar.
  await page.getByRole("link", { name: meetup.title }).click();
  await expect(page).toHaveURL(meetup.href);
  await expect(
    page.getByRole("heading", { name: meetup.title, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("12 High Street, London")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open the map" }),
  ).toHaveAttribute("href", "https://maps.example.test/old-library");
  await expect(page.getByText("one thing they'd change")).toBeVisible();
  await expect(page.getByText("Alex Chen")).toBeVisible();
  await expect(page.getByText("Three talks")).toBeVisible();
  await expect(page.getByText("Ring the bell at the side door.")).toBeVisible();
  await page.getByText("Is it free?").click();
  await expect(page.getByText("Yes, just register.")).toBeVisible();
  await expect(page.getByText(event.refundPolicy)).toBeVisible();
  await expect(page.getByText("36 places left")).toBeVisible();
  // The site's form reset leaves the registration fields their border.
  expect(
    await page
      .getByLabel("Name", { exact: true })
      .evaluate((input) => getComputedStyle(input).borderTopWidth),
  ).toBe("1px");
  await expect(
    page.getByRole("link", { name: "Calendar file" }),
  ).toHaveAttribute("href", `/api/events/${meetup.slug}/ics`);
  // The template's breadcrumb: a layer set to <nav>, back to the list.
  await expect(
    page.getByRole("main").getByRole("navigation").getByRole("link", {
      name: "Events",
      exact: true,
    }),
  ).toHaveAttribute("href", "/events");
  expect(await overflowsSideways(page)).toBe(false);

  // On a phone, Register jumps to the form under the details.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Register", exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeInViewport();
  expect(await overflowsSideways(page)).toBe(false);
});

test("a visitor registers, lands on their registration and cancels it", async ({
  page,
}) => {
  const event = detailed(meetup);
  await visitor(page, event);
  const token = "tok_ana_0123456789abcdef";
  const sent: Record<string, unknown>[] = [];
  const cancels: string[] = [];
  await page.route(`**/api/events/${event.slug}/register`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { result: "registered", registration: registration(event, token) },
    });
  });
  await page.route(`**/api/event-registrations/${token}`, (route) => {
    if (route.request().method() === "DELETE") {
      cancels.push(token);
      return route.fulfill({
        json: registration(event, token, {
          status: "cancelled",
          canCancel: false,
        }),
      });
    }
    return route.fulfill({ json: registration(event, token) });
  });
  await page.goto(meetup.href);
  const form = page.getByRole("complementary", { name: "Registration" });

  // Checked before it's sent.
  await form.getByRole("button", { name: "Register" }).click();
  await expect(form.getByText("Enter your name")).toBeVisible();
  expect(sent).toEqual([]);

  await form.getByLabel("Name", { exact: true }).fill("Ana Reyes");
  await form.getByLabel("Email", { exact: true }).fill("ana@example.com");
  await form.getByLabel("Also send me the newsletter").check();
  await form.getByRole("button", { name: "Register" }).click();
  await expect
    .poll(() => sent)
    .toEqual([
      expect.objectContaining({
        name: "Ana Reyes",
        email: "ana@example.com",
        newsletter: true,
        consent: "Also send me the newsletter",
      }),
    ]);
  // Its own address, to keep: the link in the confirmation.
  await expect(page).toHaveURL(
    `${meetup.href}?registration=${encodeURIComponent(token)}`,
  );
  await expect(form.getByRole("status")).toHaveText("You're going");
  await expect(
    form.getByText("we emailed your confirmation and calendar file"),
  ).toBeVisible();

  // Cancelling asks first, then gives the place back.
  await form.getByRole("button", { name: "Cancel my registration" }).click();
  await form.getByRole("button", { name: "Keep my place" }).click();
  expect(cancels).toEqual([]);
  await form.getByRole("button", { name: "Cancel my registration" }).click();
  await form.getByRole("button", { name: "Yes, cancel" }).click();
  await expect.poll(() => cancels).toEqual([token]);
  await expect(form.getByRole("status")).toHaveText(
    "Your registration is cancelled",
  );
  await expect(
    form.getByRole("button", { name: "Register again" }),
  ).toBeVisible();

  // Opening the link again shows the same registration.
  await page.reload();
  await expect(form.getByRole("status")).toHaveText("You're going");
});

test("a full event takes a waitlist; a registered email gets its link again; an old link says so", async ({
  page,
}) => {
  const event = detailed(meetup, { placesLeft: 0, going: 60, full: true });
  await visitor(page, event);
  let answer: "registered" | "already" = "already";
  await page.route(`**/api/events/${event.slug}/register`, (route) =>
    route.fulfill({
      json:
        answer === "already"
          ? { result: "already", registration: null }
          : {
              result: "registered",
              registration: registration(event, "tok_bo_waiting", {
                name: "Bo Lind",
                email: "bo@example.com",
                status: "waitlist",
                position: 2,
              }),
            },
    }),
  );
  await page.route("**/api/event-registrations/tok_bo_waiting", (route) =>
    route.fulfill({
      json: registration(event, "tok_bo_waiting", {
        name: "Bo Lind",
        email: "bo@example.com",
        status: "waitlist",
        position: 2,
      }),
    }),
  );
  await page.route("**/api/event-registrations/tok_old", (route) =>
    route.fulfill({
      status: 404,
      json: { error: { message: "This link doesn't work any more" } },
    }),
  );

  // An old link.
  await page.goto(`${meetup.href}?registration=tok_old`);
  const form = page.getByRole("complementary", { name: "Registration" });
  await expect(
    form.getByText("This registration link doesn't work any more"),
  ).toBeVisible();
  await form.getByRole("link", { name: "Back to the event" }).click();
  await expect(page).toHaveURL(meetup.href);

  // Full: the button says so.
  await expect(form.getByText(/It's full\. Join the waitlist/)).toBeVisible();
  await form.getByLabel("Name", { exact: true }).fill("Ana Reyes");
  await form.getByLabel("Email", { exact: true }).fill("ana@example.com");
  await form.getByRole("button", { name: "Join the waitlist" }).click();
  // Already registered: the link goes to that email, and nothing shows.
  await expect(form.getByText("Check your email")).toBeVisible();
  await expect(
    form.getByText("ana@example.com is already registered"),
  ).toBeVisible();
  await form.getByRole("button", { name: "Use another email" }).click();

  answer = "registered";
  await form.getByLabel("Name", { exact: true }).fill("Bo Lind");
  await form.getByLabel("Email", { exact: true }).fill("bo@example.com");
  await form.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(form.getByRole("status")).toHaveText(
    "You're on the waitlist, number 2",
  );
  await expect(
    form.getByText("we'll email bo@example.com if a place frees up"),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

const tier = (change: Partial<PublicTicketTier>): PublicTicketTier => ({
  id: "tier_community",
  name: "Community",
  description: "",
  price: 0,
  payWhatYouWant: false,
  minPerOrder: 1,
  maxPerOrder: 4,
  remaining: 30,
  state: "on_sale",
  opensAt: null,
  closesAt: null,
  hidden: false,
  members: null,
  approval: false,
  ...change,
});

test("a visitor buys tickets on the event's page and opens one", async ({
  page,
}) => {
  const community = tier({ description: "For members of local groups." });
  const standard = tier({
    id: "tier_standard",
    name: "Standard",
    price: 2500,
    description: "Lunch included.",
    remaining: 6,
  });
  const speaker = tier({ id: "tier_speaker", name: "Speaker", hidden: true });
  const sale: EventTickets = {
    currency: "gbp",
    tiers: [community, standard],
    checkout: "on",
    hiddenTiers: true,
    takesCodes: true,
    soldOut: false,
    from: 0,
    to: 2500,
    fee: null,
    groupDiscount: null,
    questions: [],
    discount: null,
    codeIssue: null,
    transfers: true,
    cancellation: null,
    waitlist: false,
    offer: null,
  };
  const event = detailed(meetup, {
    registration: { open: false, reason: null },
    tickets: sale,
  });
  await visitor(page, event);
  await page.route(
    (url) => url.pathname === `/api/events/${meetup.slug}/tickets`,
    (route) => {
      const code = new URL(route.request().url()).searchParams.get("code");
      return route.fulfill({
        json: {
          tickets:
            code?.toUpperCase() === "TALK"
              ? { ...sale, tiers: [...sale.tiers, speaker] }
              : sale,
        },
      });
    },
  );
  const sent: unknown[] = [];
  await page.route(`**/api/events/${meetup.slug}/checkout`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        kind: "free",
        tickets: [
          { name: "Ana Reyes", tier: "Community", href: "/tickets/t1.sig" },
          { name: "Sam Lee", tier: "Community", href: "/tickets/t2.sig" },
        ],
      },
    });
  });

  await page.goto(meetup.href);
  const tiers = page.getByRole("list", { name: "Tickets" });
  await expect(tiers.getByText("Community", { exact: true })).toBeVisible();
  await expect(tiers.getByText("Lunch included.")).toBeVisible();
  await expect(tiers.getByText("£25.00")).toBeVisible();
  // No free registration form while it sells tickets.
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
  const submit = page.getByRole("button", { name: "Choose your tickets" });
  await expect(submit).toBeDisabled();

  // A paid ticket prices the button.
  await page.getByRole("button", { name: "One more Standard" }).click();
  await expect(page.getByRole("button", { name: "Pay £25.00" })).toBeVisible();
  await page.getByRole("button", { name: "One fewer Standard" }).click();

  // An access code reveals the speakers' tier.
  await page.getByRole("button", { name: "Have a code?" }).click();
  await page.getByLabel("Code", { exact: true }).fill("talk");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(tiers.getByText("Speaker", { exact: true })).toBeVisible();

  // Two free tickets, the second named for someone else.
  await page.getByRole("button", { name: "One more Community" }).click();
  await page.getByRole("button", { name: "One more Community" }).click();
  await page.getByLabel("Your name").fill("Ana Reyes");
  await page.getByLabel("Your email").fill("ana@example.com");
  await page.getByLabel(/Name who each ticket is for/).check();
  await page.getByLabel("Ticket 2: name").fill("Sam Lee");
  await page.getByLabel("Ticket 2: email").fill("sam@example.com");
  expect(await overflowsSideways(page)).toBe(false);
  await shots(page, "tickets-choose", page.getByLabel("Ticket 2: email"));
  await page.getByRole("button", { name: "Get your tickets" }).click();

  const issued = page.getByRole("status").filter({
    hasText: "You have your tickets",
  });
  await expect(issued).toBeVisible();
  await expect(
    issued.getByRole("link", { name: "Community · Ana Reyes" }),
  ).toHaveAttribute("href", "/tickets/t1.sig");
  await expect(
    issued.getByRole("link", { name: "Community · Sam Lee" }),
  ).toBeVisible();
  await shots(page, "tickets-issued", issued);
  expect(sent).toEqual([
    expect.objectContaining({
      lines: [{ tierId: community.id, quantity: 2 }],
      buyer: { name: "Ana Reyes", email: "ana@example.com" },
      attendees: [
        { name: "", email: "", answers: {} },
        { name: "Sam Lee", email: "sam@example.com", answers: {} },
      ],
      code: "talk",
    }),
  ]);

  // The ticket's page: who, which, when, where and the QR code.
  const ticket: PublicTicket = {
    id: "t1",
    code: "K7QX-29PD",
    status: "valid",
    voidReason: null,
    approvalUntil: null,
    name: "Ana Reyes",
    email: "ana@example.com",
    tier: "Community",
    price: 0,
    currency: "gbp",
    event: {
      title: meetup.title,
      slug: meetup.slug,
      href: meetup.href,
      startsAt: meetup.startsAt,
      endsAt: meetup.endsAt,
      timeZone: meetup.timeZone,
      status: "upcoming",
      place: "in_person",
      venue: {
        name: "The Old Library",
        address: "12 High Street, London",
        mapUrl: "https://maps.example.test/old-library",
      },
      doorsOpenAt: event.doorsOpenAt,
      refundPolicy: event.refundPolicy,
      calendar: event.calendar,
    },
    join: null,
    qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="2" height="2"/></svg>',
    href: "/tickets/t1.sig",
    fee: 0,
    answers: [],
    questions: [],
    editable: true,
    transferable: true,
    cancellation: null,
    cancelHours: null,
  };
  await page.route("**/api/tickets/t1.sig", (route) =>
    route.fulfill({ json: ticket }),
  );
  await page.goto("/tickets/t1.sig");
  await expect(
    page.getByRole("heading", { name: meetup.title, level: 1 }),
  ).toBeVisible();
  await expect(page.getByAltText("QR code for ticket K7QX-29PD")).toBeVisible();
  await expect(page.getByText("K7QX-29PD").first()).toBeVisible();
  await expect(page.getByText("Ana Reyes")).toBeVisible();
  await expect(page.getByText("12 High Street, London")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await shots(page, "ticket-page");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await overflowsSideways(page)).toBe(false);
});

test("ticket options: a code and the group discount priced with the fee, questions asked, and a ticket changed, passed on or cancelled", async ({
  page,
}) => {
  const standard = tier({ id: "tier_standard", name: "Standard", price: 2000 });
  const vip = tier({ id: "tier_vip", name: "VIP", price: 5000 });
  const sale: EventTickets = {
    currency: "gbp",
    tiers: [standard, vip],
    checkout: "on",
    hiddenTiers: false,
    takesCodes: true,
    soldOut: false,
    from: 2000,
    to: 5000,
    fee: { fixed: 100, percent: 2.5 },
    groupDiscount: { minTickets: 3, percentOff: 10 },
    questions: [
      {
        id: "diet",
        label: "Dietary needs",
        kind: "choice",
        options: ["None", "Vegetarian", "Vegan"],
        required: true,
        per: "ticket",
      },
      {
        id: "company",
        label: "Company",
        kind: "text",
        options: [],
        required: false,
        per: "order",
      },
    ],
    discount: null,
    codeIssue: null,
    transfers: true,
    cancellation: { hoursBefore: 48 },
    waitlist: false,
    offer: null,
  };
  const event = detailed(meetup, {
    registration: { open: false, reason: null },
    tickets: sale,
  });
  await visitor(page, event);
  await page.route(
    (url) => url.pathname === `/api/events/${meetup.slug}/tickets`,
    (route) => {
      const code = new URL(route.request().url()).searchParams.get("code");
      return route.fulfill({
        json: {
          tickets:
            code?.toUpperCase() === "VIP20"
              ? {
                  ...sale,
                  discount: {
                    code: "VIP20",
                    kind: "percent",
                    value: 20,
                    tierIds: [vip.id],
                    minimum: null,
                  },
                }
              : { ...sale, codeIssue: "That code isn't valid" },
        },
      });
    },
  );
  const sent: unknown[] = [];
  await page.route(`**/api/events/${meetup.slug}/checkout`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        kind: "free",
        tickets: [{ name: "Ana Reyes", tier: "VIP", href: "/tickets/t9.sig" }],
      },
    });
  });

  await page.goto(meetup.href);
  const tiers = page.getByRole("list", { name: "Tickets" });
  // Each price with its booking fee, and the group discount said.
  await expect(tiers.getByText("£20.00 + £1.50 booking fee")).toBeVisible();
  await expect(tiers.getByText("£50.00 + £2.25 booking fee")).toBeVisible();
  await expect(
    page.getByText("10% off every ticket when you buy 3 or more."),
  ).toBeVisible();

  // A code that isn't one says so.
  await page.getByRole("button", { name: "Have a code?" }).click();
  await page.getByLabel("Code", { exact: true }).fill("nope");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("alert")).toHaveText("That code isn't valid");
  await page.getByLabel("Code", { exact: true }).fill("vip20");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("20% off VIP")).toBeVisible();

  // One of each: 20% off the VIP, and each ticket's fee.
  await page.getByRole("button", { name: "One more VIP" }).click();
  await page.getByRole("button", { name: "One more Standard" }).click();
  const sum = page.locator(".ev-sum");
  await expect(sum).toContainText("2 tickets£70.00");
  await expect(sum).toContainText("VIP20−£10.00");
  await expect(sum).toContainText("Booking fees£3.75");
  await expect(page.getByRole("button", { name: "Pay £63.75" })).toBeVisible();

  // Three Standard instead: the group's 10% beats a code that isn't for them.
  await page.getByRole("button", { name: "One fewer VIP" }).click();
  await page.getByRole("button", { name: "One more Standard" }).click();
  await page.getByRole("button", { name: "One more Standard" }).click();
  await expect(sum).toContainText("Group discount, 10% off−£6.00");
  await expect(page.getByText("VIP20 is for VIP tickets.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay £58.50" })).toBeVisible();
  await page.getByRole("button", { name: "One fewer Standard" }).click();
  await page.getByRole("button", { name: "One fewer Standard" }).click();
  await page.getByRole("button", { name: "One fewer Standard" }).click();

  // The questions: the order's once, the first ticket's, a spare named later.
  await page.getByRole("button", { name: "One more VIP" }).click();
  await page.getByRole("button", { name: "One more VIP" }).click();
  await page.getByLabel("Your name").fill("Ana Reyes");
  await page.getByLabel("Your email").fill("ana@example.com");
  await page.getByLabel("Company (optional)").fill("Acme");
  await expect(page.getByText(/Not sure who's coming\?/)).toBeVisible();
  await page.getByRole("button", { name: "Pay £84.50" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Ticket 1: Answer “Dietary needs”",
  );
  await page.getByLabel(/^Ticket 1: Dietary needs/).selectOption("Vegan");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByText(/You can cancel a ticket from its page until 2 days before/),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await shots(page, "tickets-options", page.locator(".ev-sum"));
  await page.getByRole("button", { name: "Pay £84.50" }).click();
  await expect(page.getByText("You have your ticket")).toBeVisible();
  expect(sent).toEqual([
    expect.objectContaining({
      lines: [{ tierId: vip.id, quantity: 2 }],
      attendees: [
        { name: "", email: "", answers: { diet: "Vegan" } },
        { name: "", email: "", answers: {} },
      ],
      answers: { company: "Acme" },
      code: "vip20",
    }),
  ]);

  // The ticket's page: its answers, and what its holder can do.
  let ticket: PublicTicket = {
    id: "t9",
    code: "Q2W3-E4R5",
    status: "valid",
    voidReason: null,
    approvalUntil: null,
    name: "Ana Reyes",
    email: "ana@example.com",
    tier: "VIP",
    price: 4000,
    currency: "gbp",
    event: {
      title: meetup.title,
      slug: meetup.slug,
      href: meetup.href,
      startsAt: meetup.startsAt,
      endsAt: meetup.endsAt,
      timeZone: meetup.timeZone,
      status: "upcoming",
      place: "in_person",
      venue: { name: "The Old Library", address: "12 High Street", mapUrl: "" },
      doorsOpenAt: null,
      refundPolicy: "",
      calendar: event.calendar,
    },
    join: null,
    qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="2" height="2"/></svg>',
    href: "/tickets/t9.sig",
    fee: 225,
    answers: [
      { id: "diet", label: "Dietary needs", value: "Vegan" },
      { id: "company", label: "Company", value: "Acme" },
    ],
    questions: [sale.questions[0] as PublicTicket["questions"][number]],
    editable: true,
    transferable: true,
    cancellation: { until: "2026-12-20T18:00:00.000Z", refund: 4000 },
    cancelHours: 48,
  };
  const changes: { method: string; path: string; body: unknown }[] = [];
  await page.route("**/api/tickets/t9.sig**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET") return route.fulfill({ json: ticket });
    changes.push({
      method: request.method(),
      path,
      body: request.postDataJSON(),
    });
    if (path.endsWith("/transfer"))
      return route.fulfill({ json: { sentTo: "lin@example.com" } });
    if (path.endsWith("/cancel")) {
      ticket = {
        ...ticket,
        status: "void",
        voidReason: "This ticket was cancelled.",
        cancellation: null,
      };
      return route.fulfill({ json: { refund: 4000, currency: "gbp" } });
    }
    ticket = {
      ...ticket,
      name: "Ana R.",
      answers: [
        { id: "diet", label: "Dietary needs", value: "Vegetarian" },
        { id: "company", label: "Company", value: "Acme" },
      ],
    };
    return route.fulfill({ json: ticket });
  });
  await page.goto("/tickets/t9.sig");
  await expect(page.getByText("Vegan")).toBeVisible();
  await expect(page.getByText(/You can cancel it until/)).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await shots(page, "ticket-manage");

  // Change the name and the answer.
  await page
    .getByRole("button", { name: "Change the name or answers" })
    .click();
  await page.getByLabel("Who it's for").fill("Ana R.");
  await page.getByLabel("Dietary needs").selectOption("Vegetarian");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Vegetarian")).toBeVisible();
  expect(changes.at(-1)).toEqual({
    method: "PATCH",
    path: "/api/tickets/t9.sig",
    body: { name: "Ana R.", answers: { diet: "Vegetarian" } },
  });

  // Cancel: asked to be sure, with what comes back.
  await page.getByRole("button", { name: "Cancel it" }).click();
  await expect(
    page.getByText(/get £40\.00 back .*the £2\.25 booking fee isn't refunded/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep it" }).click();

  // Send it on: this page says where it went.
  await page.getByRole("button", { name: "Send to someone else" }).click();
  await page.getByLabel("Their name").fill("Lin Wei");
  await page.getByLabel("Their email").fill("lin@example.com");
  await shots(page, "ticket-send", page.getByLabel("Their email"));
  await page.getByRole("button", { name: "Send the ticket" }).click();
  await expect(
    page.getByText(
      "Sent to lin@example.com. This link doesn't open the ticket any more.",
    ),
  ).toBeVisible();
  expect(changes.at(-1)).toEqual({
    method: "POST",
    path: "/api/tickets/t9.sig/transfer",
    body: { name: "Lin Wei", email: "lin@example.com" },
  });

  // Cancelling, from a fresh look at it.
  await page.reload();
  await page.getByRole("button", { name: "Cancel it" }).click();
  await page.getByRole("button", { name: "Yes, cancel my ticket" }).click();
  await expect(page.getByText("This ticket was cancelled.")).toBeVisible();
  expect(changes.at(-1)?.path).toBe("/api/tickets/t9.sig/cancel");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await overflowsSideways(page)).toBe(false);

  // An old link, once it was passed on.
  await page.route("**/api/tickets/old.sig", (route) =>
    route.fulfill({
      status: 410,
      json: {
        error: {
          code: "GONE",
          message:
            "This ticket was passed on to someone else, so this link doesn't open it any more.",
        },
      },
    }),
  );
  await page.goto("/tickets/old.sig");
  await expect(
    page.getByText(/This ticket was passed on to someone else/),
  ).toBeVisible();
});

test("part B2b: a members' tier, a ticket that needs the host's yes, and buying them", async ({
  page,
}) => {
  const members = tier({
    id: "tier_members",
    name: "Members",
    members: { label: "For members of Builders", you: false },
  });
  const guests = tier({
    id: "tier_guests",
    name: "Guest list",
    approval: true,
  });
  const standard = tier({ id: "tier_standard", name: "Standard", price: 1000 });
  const sale: EventTickets = {
    currency: "gbp",
    tiers: [members, guests, standard],
    checkout: "on",
    hiddenTiers: false,
    takesCodes: false,
    soldOut: false,
    from: 0,
    to: 1000,
    fee: null,
    groupDiscount: null,
    questions: [],
    discount: null,
    codeIssue: null,
    transfers: true,
    cancellation: null,
    waitlist: false,
    offer: null,
  };
  await visitor(
    page,
    detailed(meetup, {
      registration: { open: false, reason: null },
      tickets: sale,
    }),
  );
  const sent: unknown[] = [];
  await page.route(`**/api/events/${meetup.slug}/checkout`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { kind: "requested", count: 1, until: "2026-12-16T18:00:00.000Z" },
    });
  });

  await page.goto(meetup.href);
  const tiers = page.getByRole("list", { name: "Tickets" });
  // Whose a members' tier is, and signing in to buy it.
  const membersRow = tiers.getByRole("listitem").filter({ hasText: "Members" });
  await expect(membersRow.getByText("For members of Builders")).toBeVisible();
  await expect(
    membersRow.getByRole("button", { name: "One more Members" }),
  ).toHaveCount(0);
  await expect(
    membersRow.getByRole("link", { name: "Sign in" }),
  ).toHaveAttribute(
    "href",
    `/sign-in?redirect=${encodeURIComponent(meetup.href)}`,
  );
  await expect(tiers.getByText("Needs the host's yes")).toBeVisible();

  // Asked for on their own.
  await page.getByRole("button", { name: "One more Guest list" }).click();
  await page.getByRole("button", { name: "One more Standard" }).click();
  await page.getByLabel("Your name").fill("Ana Reyes");
  await page.getByLabel("Your email").fill("ana@example.com");
  await page.getByRole("button", { name: "Ask for 2 tickets" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Tickets that need the host's yes are bought on their own",
  );
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "One fewer Standard" }).click();
  await expect(
    page.getByText(/The host says yes or no within 7 days/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ask for a ticket" }).click();
  await expect(page.getByText("Your request is with the host")).toBeVisible();
  await expect(
    page.getByText(/we'll email your ticket to ana@example.com/),
  ).toBeVisible();
  expect(sent).toEqual([
    expect.objectContaining({ lines: [{ tierId: guests.id, quantity: 1 }] }),
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await overflowsSideways(page)).toBe(false);
});

test("part B2b: sold out, a visitor joins the waitlist; its email's link keeps a place to buy or pass on", async ({
  page,
}) => {
  const standard = tier({ id: "tier_standard", name: "Standard" });
  const soldOut: EventTickets = {
    currency: "gbp",
    tiers: [{ ...standard, state: "sold_out", remaining: 0 }],
    checkout: "on",
    hiddenTiers: false,
    takesCodes: false,
    soldOut: true,
    from: 0,
    to: 0,
    fee: null,
    groupDiscount: null,
    questions: [],
    discount: null,
    codeIssue: null,
    transfers: true,
    cancellation: null,
    waitlist: true,
    offer: null,
  };
  const kept: EventTickets = {
    ...soldOut,
    tiers: [{ ...standard, remaining: 1 }],
    waitlist: false,
    offer: {
      state: "offered",
      tierId: standard.id,
      name: "Fay Lin",
      email: "fay@example.com",
      until: "2026-12-10T18:00:00.000Z",
      words: "A place has freed up, and it's kept for you.",
    },
  };
  await visitor(
    page,
    detailed(meetup, {
      registration: { open: false, reason: null },
      tickets: soldOut,
    }),
  );
  // Once they've passed it on, their link's place is over.
  const passedOn: EventTickets = {
    ...soldOut,
    offer: {
      ...(kept.offer as NonNullable<EventTickets["offer"]>),
      state: "over",
      until: null,
      words:
        "You've left the waitlist: any place kept for you goes to the next in line.",
    },
  };
  const left: string[] = [];
  await page.route(
    (url) => url.pathname === `/api/events/${meetup.slug}/tickets`,
    (route) => {
      const offer = new URL(route.request().url()).searchParams.get("offer");
      return route.fulfill({
        json: {
          tickets: offer !== "tok123" ? soldOut : left.length ? passedOn : kept,
        },
      });
    },
  );
  const joined: unknown[] = [];
  await page.route(`**/api/events/${meetup.slug}/tickets/waitlist`, (route) => {
    joined.push(route.request().postDataJSON());
    return route.fulfill({ json: { result: "joined" } });
  });
  const sent: unknown[] = [];
  await page.route(`**/api/events/${meetup.slug}/checkout`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        kind: "free",
        tickets: [
          { name: "Fay Lin", tier: "Standard", href: "/tickets/t1.sig" },
        ],
      },
    });
  });
  await page.route("**/api/tickets/waitlist/*/leave", (route) => {
    left.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { left: true } });
  });

  await page.goto(meetup.href);
  await expect(page.getByText("Sold out.")).toBeVisible();
  const line = page.locator(".ev-waitlist");
  await line.getByLabel("Your name").fill("Fay Lin");
  await line.getByLabel("Your email").fill(" fay@example.com ");
  await line.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByText("You're on the waitlist")).toBeVisible();
  expect(joined).toEqual([
    expect.objectContaining({ name: "Fay Lin", email: "fay@example.com" }),
  ]);

  // The offer's link: their place, kept, to buy.
  await page.goto(`${meetup.href}?offer=tok123`);
  await expect(
    page.getByText(
      /A place has freed up, and it's kept for you\. It's kept until/,
    ),
  ).toBeVisible();
  await expect(page.getByText("Kept for you", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Fay Lin");
  await page.getByRole("button", { name: "Get your ticket" }).click();
  await expect(
    page.getByText("Fay Lin", { exact: false }).first(),
  ).toBeVisible();
  expect(sent).toEqual([
    expect.objectContaining({
      lines: [{ tierId: standard.id, quantity: 1 }],
      offer: "tok123",
    }),
  ]);

  // Or passed on.
  await page.goto(`${meetup.href}?offer=tok123`);
  await page.getByRole("button", { name: "No thanks, pass it on" }).click();
  await expect(
    page.getByText(
      "You've left the waitlist: any place kept for you goes to the next in line.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "No thanks, pass it on" }),
  ).toHaveCount(0);
  expect(left).toEqual(["/api/tickets/waitlist/tok123/leave"]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await overflowsSideways(page)).toBe(false);
});
